import { MusicProvider, UnifiedTrack, ProviderStatus, ProviderId } from '../../shared/types';
import { getProxyUrl } from '../proxy/streamProxy';
import { onNetworkProxyChanged } from '../network/NetworkProxyService';
import { YouTubeMusicProvider } from './YouTubeMusicProvider';
import { SoundCloudProvider } from './SoundCloudProvider';
import { filterAndRankTracks } from './deduplicator';

interface DeezerTrack {
	id: number;
	title: string;
	artist: { name: string; id: number };
	contributors?: Array<{ name?: string }>;
	album: { title: string; cover_big: string; cover_xl?: string };
	duration: number;
	isrc?: string;
	preview?: string;
}

interface DeezerSearchResponse {
	data?: DeezerTrack[];
	total?: number;
	error?: { type?: string; message?: string; code?: number };
}

const STREAM_CACHE_TTL_MS = 30 * 60 * 1000;
const SEARCH_CACHE_TTL_MS = 2 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 6000;
const RESULT_LIMIT = 35;
const FETCH_LIMIT = 50;

// Variants to exclude from studio matching (only if not present in original track title)
const VARIANT_KEYWORDS = [
	'slowed',
	'reverb',
	'реверб',
	'замедлен',
	'ускорен',
	'speed up',
	'sped up',
	'speedup',
	'nightcore',
	'найткор',
	'night core',
	'8d',
	'16d',
	'loop',
	'1 hour',
	'10 hours',
	'extended',
	'remix',
	'ремикс',
	'rmx',
	'remaster',
	'mashup',
	'мэшап',
	'bootleg',
	'bass boost',
	'bassboost',
	'chopped',
	'screwed',
	'pitched',
	'cover',
	'кавер',
	'guitar',
	'на гитаре',
	'на гітарі',
	'piano',
	'пианино',
	'acoustic',
	'акустика',
	'unplugged',
	'live',
	'лайв',
	'концерт',
	'concert',
	'выступление',
	'karaoke',
	'караоке',
	'instrumental',
	'инструментал',
	'минус',
	'minus',
	'без слов',
	'no vocals',
	'acapella',
	'акапелла',
	'type beat',
	'snippet',
	'сниппет',
	'отрывок',
	'тизер',
	'teaser',
	'demo',
	'демо',
	'tiktok',
	'tik tok',
	'fandub',
	'fan dub',
	'фандаб',
	'дубляж',
	'перепев',
	'перепевка',
	'на русском',
	'rus cover',
	'russian cover',
	'english cover',
	'eng cover',
	'vocal cover',
	'drum cover',
	'bass cover',
	'violin cover',
	'cover by',
	'covered by',
	'кавер от',
	'utattemita',
	'歌ってみた',
	'jersey club',
	'lofi',
	'lo-fi',
	'phonk',
	'hardstyle',
	'eurobeat',
	'8-bit',
	'8bit',
	'chiptune',
	'orchestral',
	'first take',
	'edit',
];

function containsKeywordWord(haystack: string, keyword: string): boolean {
	const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
	const re = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu');
	return re.test(haystack);
}

function hasBannedVariant(candidateMeta: string, originalTitleLower: string): boolean {
	for (const kw of VARIANT_KEYWORDS) {
		if (containsKeywordWord(candidateMeta, kw) && !containsKeywordWord(originalTitleLower, kw)) {
			return true;
		}
	}
	return false;
}

const CJK_SINGLE_CHAR_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

function extractMatchTokens(raw: string, stripParentheses = true): string[] {
	const cleaned = stripParentheses ? raw.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ') : raw;
	return cleaned
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/ё/g, 'е')
		.split(/[^\p{L}\p{N}]+/u)
		.filter(t => t.length >= 2 || (t.length === 1 && CJK_SINGLE_CHAR_RE.test(t)));
}

function normalizeQuery(query: string): string {
	return query.trim().toLowerCase();
}

export class DeezerProvider implements MusicProvider {
	id: ProviderId = 'deezer';
	name = 'Deezer';
	capabilities = { search: true, stream: true, library: false, lyrics: false };

	private status: 'online' | 'degraded' | 'offline' = 'online';
	private ytMusic: YouTubeMusicProvider;
	private soundCloud: SoundCloudProvider;
	private streamCache: Map<string, { url: string; expiresAt: number }> = new Map();
	private pendingStreams: Map<string, Promise<string>> = new Map();
	private searchCache: Map<string, { tracks: UnifiedTrack[]; expiresAt: number }> = new Map();

	constructor(ytMusic?: YouTubeMusicProvider, soundCloud?: SoundCloudProvider) {
		this.ytMusic = ytMusic ?? new YouTubeMusicProvider();
		this.soundCloud = soundCloud ?? new SoundCloudProvider(this.ytMusic);
		onNetworkProxyChanged(() => {
			this.streamCache.clear();
		});
	}

	async getStatus(): Promise<ProviderStatus> {
		return this.status;
	}

	async search(query: string): Promise<UnifiedTrack[]> {
		const cacheKey = normalizeQuery(query);
		const cached = this.searchCache.get(cacheKey);
		if (cached && cached.expiresAt > Date.now()) {
			this.status = 'online';
			return this.clone(cached.tracks);
		}

		const tracks = await this.fetchSearch(query);

		this.status = 'online';
		this.searchCache.set(cacheKey, { tracks, expiresAt: Date.now() + SEARCH_CACHE_TTL_MS });
		console.log(`[DeezerProvider] Found ${tracks.length} results for "${query}"`);
		return this.clone(tracks);
	}

	private clone(tracks: UnifiedTrack[]): UnifiedTrack[] {
		return tracks.map(track => ({
			...track,
			artists: [...track.artists],
			sources: track.sources.map(source => ({ ...source })),
		}));
	}

	private async fetchDeezerQuery(q: string, limit: number): Promise<DeezerTrack[]> {
		const url = new URL('https://api.deezer.com/search');
		url.searchParams.set('q', q);
		url.searchParams.set('limit', String(limit));

		console.log(`[DeezerProvider] Fetching: ${url.toString()}`);

		const controller = new AbortController();
		const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

		let data: DeezerSearchResponse;
		try {
			const response = await fetch(url.toString(), {
				headers: {
					'User-Agent':
						'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
					Accept: 'application/json',
				},
				signal: controller.signal,
			});

			if (!response.ok) {
				throw new Error(`Deezer API error: HTTP ${response.status}`);
			}

			data = (await response.json()) as DeezerSearchResponse;
		} catch (error) {
			if (controller.signal.aborted) {
				throw new Error(`Deezer API request timed out after ${REQUEST_TIMEOUT_MS}ms`);
			}
			throw error;
		} finally {
			clearTimeout(timeoutId);
		}

		if (data.error) {
			throw new Error(
				`Deezer API error: ${data.error.message || data.error.type || 'unknown'}` +
					(data.error.code ? ` (code ${data.error.code})` : '')
			);
		}

		if (!Array.isArray(data.data)) {
			throw new Error('Deezer API returned unexpected payload (missing data array)');
		}

		return data.data;
	}

	private async fetchSearch(query: string): Promise<UnifiedTrack[]> {
		const trimmed = query.trim();
		const isShortArtistLikeQuery =
			trimmed.length >= 3 &&
			trimmed.split(/\s+/).length <= 3 &&
			!trimmed.includes(' - ') &&
			!trimmed.includes(':');

		const [generalItems, artistItems] = await Promise.all([
			this.fetchDeezerQuery(trimmed, FETCH_LIMIT),
			isShortArtistLikeQuery
				? this.fetchDeezerQuery(`artist:"${trimmed.replace(/"/g, '')}"`, 25).catch(
						() => [] as DeezerTrack[]
					)
				: Promise.resolve([] as DeezerTrack[]),
		]);

		const tracks: UnifiedTrack[] = [];
		const seenIds = new Set<string>();
		for (const item of [...artistItems, ...generalItems]) {
			if (!item) continue;
			const id = String(item.id);
			if (seenIds.has(id)) continue;
			seenIds.add(id);
			tracks.push({
				id,
				providerId: 'deezer',
				title: item.title,
				artists: [item.artist?.name ?? 'Unknown Artist'],
				album: item.album?.title ?? '',
				duration: item.duration ?? 0,
				cover: item.album?.cover_xl || item.album?.cover_big,
				isrc: item.isrc,
				sources: [
					{
						providerId: 'deezer',
						trackId: id,
						quality: 'high',
					},
				],
			});
		}

		return filterAndRankTracks(tracks, query).slice(0, RESULT_LIMIT);
	}

	async getRelated(trackId: string): Promise<UnifiedTrack[]> {
		try {
			const track = await this.fetchTrackDetails(trackId);
			const artistId = track?.artist?.id;
			if (!artistId) return [];

			const relResp = await fetch(`https://api.deezer.com/artist/${artistId}/related?limit=5`, {
				headers: { Accept: 'application/json' },
			});
			if (!relResp.ok) return [];
			const relJson = (await relResp.json()) as { data?: Array<{ id: number }> };
			const artistIds = (relJson.data ?? []).slice(0, 4).map(a => a.id);
			if (artistIds.length === 0) return [];

			const topLists = await Promise.allSettled(
				artistIds.map(async id => {
					const r = await fetch(`https://api.deezer.com/artist/${id}/top?limit=5`, {
						headers: { Accept: 'application/json' },
					});
					if (!r.ok) return [] as DeezerTrack[];
					const j = (await r.json()) as DeezerSearchResponse;
					return Array.isArray(j.data) ? j.data : [];
				})
			);

			const tracks: UnifiedTrack[] = [];
			const seen = new Set<string>();
			for (const res of topLists) {
				if (res.status !== 'fulfilled') continue;
				for (const item of res.value) {
					if (!item || seen.has(String(item.id))) continue;
					seen.add(String(item.id));
					tracks.push({
						id: String(item.id),
						providerId: 'deezer',
						title: item.title,
						artists: [item.artist?.name ?? 'Unknown Artist'],
						album: item.album?.title ?? '',
						duration: item.duration ?? 0,
						cover: item.album?.cover_xl || item.album?.cover_big,
						isrc: item.isrc,
						sources: [{ providerId: 'deezer', trackId: String(item.id), quality: 'high' }],
					});
				}
			}
			return tracks;
		} catch (error) {
			console.warn(`[DeezerProvider] getRelated failed for ${trackId}:`, error);
			return [];
		}
	}

	async getStream(trackId: string, forceRefresh = false): Promise<string> {
		const now = Date.now();

		if (forceRefresh) {
			this.streamCache.delete(trackId);
			this.pendingStreams.delete(trackId);
		} else {
			const cached = this.streamCache.get(trackId);
			if (cached && cached.expiresAt > now) {
				console.log(`[DeezerProvider] Cache hit for trackId: ${trackId}`);
				return cached.url;
			}

			if (this.pendingStreams.has(trackId)) {
				console.log(`[DeezerProvider] Returning pending promise for trackId: ${trackId}`);
				return this.pendingStreams.get(trackId)!;
			}
		}

		const promise = this.fetchStream(trackId, forceRefresh);
		this.pendingStreams.set(trackId, promise);

		try {
			const url = await promise;
			// Never cache 30s preview URLs so turning on VPN / proxy immediately unlocks full tracks!
			if (!url.includes('unisono_preview=1') && !url.includes('cdns-preview')) {
				this.streamCache.set(trackId, { url, expiresAt: now + STREAM_CACHE_TTL_MS });
			}
			this.pendingStreams.delete(trackId);
			return url;
		} catch (error) {
			this.pendingStreams.delete(trackId);
			throw error;
		}
	}

	private async fetchStream(deezerTrackId: string, forceRefresh = false): Promise<string> {
		console.log(`[DeezerProvider] fetchStream called for deezer trackId: ${deezerTrackId}`);

		const track = await this.fetchTrackDetails(deezerTrackId);
		if (!track) {
			throw new Error(`Track ${deezerTrackId} not found in Deezer`);
		}

		const contributorNames = Array.from(
			new Set(
				[track.artist?.name, ...(track.contributors ?? []).map(c => c?.name)]
					.map(n => (n || '').trim())
					.filter(Boolean)
			)
		);
		const primaryArtist = contributorNames[0] || 'Unknown Artist';
		const artistName = contributorNames.slice(0, 2).join(' ') || primaryArtist;
		// Space-separated query without " - " avoids YouTube Music hyphen search bugs
		const searchQuery = `${artistName} ${track.title}`.trim();
		const fallbackSimpleQuery = `${primaryArtist} ${track.title
			.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
			.replace(/\s+/g, ' ')
			.trim()}`.trim();
		const targetDuration = track.duration || 0;
		let bestMatch: UnifiedTrack | null = null;
		let bestDiff = Infinity;

		interface ScoredCandidate {
			engine: 'ytmusic' | 'soundcloud';
			track: UnifiedTrack;
			trackId: string;
			score: number;
			diff: number;
		}

		const scoreCandidates = (
			engine: 'ytmusic' | 'soundcloud',
			searchResults: UnifiedTrack[]
		): ScoredCandidate | null => {
			const originalTitleLower = track.title.toLowerCase();
			const titleTokens = extractMatchTokens(track.title);
			const artistTokens = extractMatchTokens(contributorNames.join(' ') || artistName);

			let localBest: UnifiedTrack | null = null;
			let localBestScore = -Infinity;
			let localBestDiff = Infinity;
			let relaxedBest: UnifiedTrack | null = null;
			let relaxedBestScore = -Infinity;
			let relaxedBestDiff = Infinity;

			const minAllowedDur =
				targetDuration >= 75 ? Math.max(45, Math.floor(targetDuration * 0.68)) : 0;
			const maxAllowedDur = targetDuration >= 45 ? Math.ceil(targetDuration * 1.45) : Infinity;

			for (const candidate of searchResults) {
				if (!candidate) continue;
				const candidateMeta =
					`${candidate.title} ${(candidate.artists ?? []).join(' ')}`.toLowerCase();

				if (hasBannedVariant(candidateMeta, originalTitleLower)) {
					continue;
				}

				const candTokens = new Set(extractMatchTokens(candidateMeta, false));
				const titleHits = titleTokens.filter(t => candTokens.has(t)).length;
				const titleRatio = titleTokens.length > 0 ? titleHits / titleTokens.length : 1;
				if (titleTokens.length > 0 && titleRatio < 0.55) continue;

				const artistHits = artistTokens.filter(t => candTokens.has(t)).length;
				const artistRatio = artistTokens.length > 0 ? artistHits / artistTokens.length : 0.5;
				const channelTokens = new Set(extractMatchTokens((candidate.artists ?? []).join(' ')));
				const channelArtistHits = artistTokens.filter(t => channelTokens.has(t)).length;
				const channelArtistRatio =
					artistTokens.length > 0 ? channelArtistHits / artistTokens.length : 0.5;
				const isOfficialArtistChannel = artistTokens.length > 0 && channelArtistRatio >= 0.8;

				// Reject cropped snippets (e.g. 1:09 cut of a 2:29 song) and extended/hour-long uploads
				if (candidate.duration && targetDuration > 0) {
					if (candidate.duration < minAllowedDur) {
						continue;
					}
					if (candidate.duration > maxAllowedDur) {
						if (!(isOfficialArtistChannel && candidate.duration <= 420 && titleRatio >= 0.85)) {
							continue;
						}
					}
				}

				const durDiff =
					candidate.duration && targetDuration > 0
						? Math.abs(candidate.duration - targetDuration)
						: Infinity;
				// Allow near-exact studio title + duration match even if uploader channel uses another alias/translit
				const strongTitleAndDur = titleRatio >= 0.85 && durDiff <= 8;
				if (artistTokens.length > 0 && artistHits === 0 && !strongTitleAndDur) continue;

				const candTitleTokens = extractMatchTokens(candidate.title);
				const expectedTokens = new Set([...titleTokens, ...artistTokens]);
				const extraWordCount = candTitleTokens.filter(t => !expectedTokens.has(t)).length;
				const extraWordPenalty = extraWordCount > 2 ? Math.min(18, (extraWordCount - 2) * 3) : 0;

				const channelBonus =
					artistTokens.length > 0
						? channelArtistHits > 0
							? 36 * channelArtistRatio
							: engine === 'soundcloud'
								? -34
								: -18
						: 0;
				const textScore =
					titleRatio * 65 +
					artistRatio * 35 +
					channelBonus -
					extraWordPenalty +
					(engine === 'ytmusic' ? 14 : 0);

				if (candidate.duration && targetDuration > 0) {
					const diff = durDiff;
					const strictMaxDiff = titleRatio >= 0.85 ? 24 : 15;
					if (diff <= strictMaxDiff) {
						const score = textScore - diff * 1.8;
						if (score > localBestScore) {
							localBestScore = score;
							localBestDiff = diff;
							localBest = candidate;
						}
					} else if (diff <= Math.max(35, Math.round(targetDuration * 0.25)) && titleRatio >= 0.7) {
						const score = textScore - diff * 2.2 - 20;
						if (score > relaxedBestScore) {
							relaxedBestScore = score;
							relaxedBestDiff = diff;
							relaxedBest = candidate;
						}
					} else if (isOfficialArtistChannel && candidate.duration <= 420 && titleRatio >= 0.85) {
						const score = textScore - 28;
						if (score > relaxedBestScore) {
							relaxedBestScore = score;
							relaxedBestDiff = diff;
							relaxedBest = candidate;
						}
					}
				} else if (titleRatio >= 0.75 && artistRatio >= 0.5) {
					const score = textScore - 18;
					if (score > relaxedBestScore) {
						relaxedBestScore = score;
						relaxedBestDiff = -1;
						relaxedBest = candidate;
					}
				}
			}

			const chosen =
				localBest && relaxedBest && relaxedBestScore > localBestScore + 15
					? relaxedBest
					: (localBest ?? relaxedBest);
			if (!chosen) return null;

			const pickedRelaxed = chosen === relaxedBest && chosen !== localBest;
			const src = chosen.sources?.find(s => s.providerId === engine);
			const tid = src?.trackId || src?.providerTrackId || (chosen.id as string);
			if (!tid) return null;

			return {
				engine,
				track: chosen,
				trackId: tid,
				score: pickedRelaxed ? relaxedBestScore : localBestScore,
				diff: pickedRelaxed ? relaxedBestDiff : localBestDiff,
			};
		};

		const pickBestFromEngine = async (
			engine: 'ytmusic' | 'soundcloud'
		): Promise<ScoredCandidate | null> => {
			const providerInst = engine === 'ytmusic' ? this.ytMusic : this.soundCloud;
			const firstResults = await providerInst.search(searchQuery);
			const firstPick = scoreCandidates(engine, firstResults);
			if (firstPick) return firstPick;

			if (fallbackSimpleQuery && fallbackSimpleQuery !== searchQuery) {
				const retryResults = await providerInst.search(fallbackSimpleQuery);
				return scoreCandidates(engine, retryResults);
			}
			return null;
		};

		const withCap = <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
			new Promise(resolve => {
				let done = false;
				const timer = setTimeout(() => {
					if (!done) {
						done = true;
						resolve(fallback);
					}
				}, ms);
				p.then(v => {
					if (!done) {
						done = true;
						clearTimeout(timer);
						resolve(v);
					}
				}).catch(() => {
					if (!done) {
						done = true;
						clearTimeout(timer);
						resolve(fallback);
					}
				});
			});

		// Search BOTH YouTube Music and SoundCloud in parallel; fast-path immediately on high-confidence YT Music studio match
		const ytPromise = withCap(pickBestFromEngine('ytmusic'), 8500, null);
		const scPromise = withCap(pickBestFromEngine('soundcloud'), 8500, null);

		const ytCand = await ytPromise;
		if (ytCand && ytCand.score >= 120) {
			try {
				const fastUrl = await this.ytMusic.getStream(ytCand.trackId, forceRefresh);
				if (fastUrl) {
					bestMatch = ytCand.track;
					bestDiff = ytCand.diff;
					console.log(
						`[DeezerProvider] Fast-path studio match via ytmusic for "${track.title}" (${ytCand.trackId}: "${ytCand.track.title}", diff: ${bestDiff}s, score: ${ytCand.score.toFixed(1)})`
					);
					return fastUrl;
				}
			} catch (err) {
				console.warn(`[DeezerProvider] Fast-path ytmusic failed for "${searchQuery}":`, err);
			}
		}

		const scCand = await scPromise;
		const candidates: ScoredCandidate[] = [ytCand, scCand].filter(
			(c): c is ScoredCandidate => c !== null
		);
		candidates.sort((a, b) => b.score - a.score);

		for (const cand of candidates) {
			try {
				const providerInst = cand.engine === 'ytmusic' ? this.ytMusic : this.soundCloud;
				const streamUrl = await providerInst.getStream(cand.trackId, forceRefresh);
				if (streamUrl) {
					bestMatch = cand.track;
					bestDiff = cand.diff;
					console.log(
						`[DeezerProvider] Resolved "${track.title}" via ${cand.engine} (${cand.trackId}: "${cand.track.title}", diff: ${bestDiff}s, score: ${cand.score.toFixed(1)})`
					);
					return streamUrl;
				}
			} catch (err) {
				console.warn(`[DeezerProvider] ${cand.engine} stream failed for "${searchQuery}":`, err);
			}
		}

		// Last-resort fallback: Deezer 30s preview tagged so AudioCache NEVER caches it and UI warns user!
		if (track.preview && !bestMatch) {
			console.warn(
				`[DeezerProvider] Both YT Music & SoundCloud unavailable — falling back to 30s preview for "${track.title}"`
			);
			const proxied = await getProxyUrl(track.preview);
			return `${proxied}${proxied.includes('?') ? '&' : '?'}unisono_preview=1`;
		}

		throw new Error(`No playable stream found for Deezer track ${deezerTrackId}`);
	}

	private async fetchTrackDetails(trackId: string): Promise<DeezerTrack | null> {
		const url = new URL(`https://api.deezer.com/track/${trackId}`);
		const controller = new AbortController();
		const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

		try {
			const response = await fetch(url.toString(), {
				headers: {
					'User-Agent':
						'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
					Accept: 'application/json',
				},
			});
			if (!response.ok) return null;
			return (await response.json()) as DeezerTrack;
		} catch (error) {
			console.error(`[DeezerProvider] fetchTrackDetails failed for ${trackId}:`, error);
			return null;
		} finally {
			clearTimeout(timeoutId);
		}
	}
}
