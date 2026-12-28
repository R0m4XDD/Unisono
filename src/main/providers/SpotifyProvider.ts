import { MusicProvider, UnifiedTrack, ProviderStatus, ProviderId } from '../../shared/types';
import { YouTubeMusicProvider } from './YouTubeMusicProvider';
import { SoundCloudProvider } from './SoundCloudProvider';
import { onNetworkProxyChanged } from '../network/NetworkProxyService';
import { filterAndRankTracks } from './deduplicator';

const ITUNES_SEARCH_URL = 'https://itunes.apple.com/search';
const RESULT_LIMIT = 40;
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const STREAM_CACHE_TTL_MS = 20 * 60 * 1000; // 20 minutes

const VARIANT_KEYWORDS = [
	'slowed',
	'reverb',
	'реверб',
	'замедлен',
	'ускорен',
	'speed up',
	'sped up',
	'speedup',
	'remix',
	'ремикс',
	'rmx',
	'nightcore',
	'найткор',
	'night core',
	'8d',
	'16d',
	'loop',
	'1 hour',
	'10 hours',
	'extended',
	'bass boost',
	'bassboost',
	'slowed down',
	'mashup',
	'мэшап',
	'bootleg',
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

interface TrackMetadata {
	title: string;
	artists: string[];
	duration: number;
}

interface ItunesTrackItem {
	wrapperType?: string;
	kind?: string;
	trackId?: number;
	trackName?: string;
	artistName?: string;
	collectionName?: string;
	artworkUrl100?: string;
	trackTimeMillis?: number;
}

interface ItunesArtistItem {
	wrapperType?: string;
	artistId?: number;
	artistName?: string;
}

interface ItunesArtistSearchResponse {
	resultCount: number;
	results: ItunesArtistItem[];
}

function normalizeArtistKey(raw: string): string {
	return raw
		.toLowerCase()
		.replace(/ё/g, 'е')
		.replace(/[^\p{L}\p{N}\s]/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

const ITUNES_HEADERS = {
	Accept: 'application/json',
	'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
};

interface ItunesSearchResponse {
	resultCount: number;
	results: ItunesTrackItem[];
}

interface StreamCacheEntry {
	url: string;
	expiresAt: number;
}

const trackMetadataCache = new Map<string, TrackMetadata>();

export class SpotifyProvider implements MusicProvider {
	id: ProviderId = 'spotify';
	name = 'Spotify';
	capabilities = { search: true, stream: true, library: false, lyrics: false };

	private status: 'online' | 'degraded' | 'offline' = 'online';
	private ytMusic: YouTubeMusicProvider;
	private soundCloud: SoundCloudProvider;
	private searchCache = new Map<string, { tracks: UnifiedTrack[]; expiresAt: number }>();
	private streamCache = new Map<string, StreamCacheEntry>();
	private pendingStreams = new Map<string, Promise<string>>();
	private rateLimitedUntil = 0;

	constructor(ytMusic?: YouTubeMusicProvider, soundCloud?: SoundCloudProvider) {
		this.ytMusic = ytMusic ?? new YouTubeMusicProvider();
		this.soundCloud = soundCloud ?? new SoundCloudProvider(this.ytMusic);
		onNetworkProxyChanged(() => {
			this.streamCache.clear();
		});
	}

	private withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
		return new Promise(resolve => {
			let settled = false;
			const timer = setTimeout(() => {
				if (!settled) {
					settled = true;
					resolve(fallback);
				}
			}, ms);
			promise
				.then(val => {
					if (!settled) {
						settled = true;
						clearTimeout(timer);
						resolve(val);
					}
				})
				.catch(() => {
					if (!settled) {
						settled = true;
						clearTimeout(timer);
						resolve(fallback);
					}
				});
		});
	}

	private async fetchDeezerCatalogFallback(query: string): Promise<UnifiedTrack[]> {
		try {
			const res = await fetch(
				`https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=${RESULT_LIMIT}`,
				{ headers: ITUNES_HEADERS, signal: AbortSignal.timeout(4500) }
			);
			if (!res.ok) return [];
			const data = (await res.json()) as {
				data?: Array<{
					id?: number;
					title?: string;
					duration?: number;
					artist?: { name?: string };
					album?: { title?: string; cover_xl?: string; cover_big?: string; cover_medium?: string };
				}>;
			};
			const tracks: UnifiedTrack[] = [];
			for (const item of data.data ?? []) {
				if (!item?.id || !item.title || !item.duration) continue;
				const trackId = `dzfb_${item.id}`;
				const artists = [item.artist?.name || 'Unknown Artist'];
				trackMetadataCache.set(trackId, {
					title: item.title,
					artists,
					duration: item.duration,
				});
				tracks.push({
					id: `sp_${trackId}`,
					providerId: 'spotify',
					title: item.title,
					artists,
					album: item.album?.title ?? '',
					duration: item.duration,
					cover: item.album?.cover_xl || item.album?.cover_big || item.album?.cover_medium,
					sources: [{ providerId: 'spotify', trackId, quality: 'high' }],
				});
			}
			return filterAndRankTracks(tracks, query).slice(0, RESULT_LIMIT);
		} catch {
			return [];
		}
	}

	async getStatus(): Promise<ProviderStatus> {
		return this.status;
	}

	private async fetchItunesSongs(url: string, timeoutMs = 5000): Promise<ItunesTrackItem[]> {
		const response = await fetch(url, {
			headers: ITUNES_HEADERS,
			signal: AbortSignal.timeout(timeoutMs),
		});
		if (response.status === 429) {
			this.rateLimitedUntil = Date.now() + 20_000;
			throw new Error('Catalog search failed: HTTP 429');
		}
		if (!response.ok) {
			throw new Error(`Catalog search failed: HTTP ${response.status}`);
		}
		const data = (await response.json()) as ItunesSearchResponse;
		return data.results ?? [];
	}

	private async fetchItunesArtistCatalogSongs(query: string): Promise<ItunesTrackItem[]> {
		if (Date.now() < this.rateLimitedUntil) return [];
		try {
			const targetNorm = normalizeArtistKey(query);
			const targetCompact = targetNorm.replace(/\s+/g, '');
			if (!targetNorm) return [];

			const artistUrl = `${ITUNES_SEARCH_URL}?term=${encodeURIComponent(query)}&country=UA&media=music&entity=musicArtist&limit=8`;
			const res = await fetch(artistUrl, {
				headers: ITUNES_HEADERS,
				signal: AbortSignal.timeout(3000),
			});
			if (res.status === 429) {
				this.rateLimitedUntil = Date.now() + 20_000;
				return [];
			}
			if (!res.ok) return [];
			const data = (await res.json()) as ItunesArtistSearchResponse;

			const matchingIds = (data.results ?? [])
				.filter(item => {
					if (!item.artistId || !item.artistName) return false;
					const norm = normalizeArtistKey(item.artistName);
					return norm === targetNorm || norm.replace(/\s+/g, '') === targetCompact;
				})
				.slice(0, 4)
				.map(item => item.artistId!);

			if (matchingIds.length === 0) return [];

			const lookupUrl = `https://itunes.apple.com/lookup?id=${matchingIds.join(',')}&entity=song&country=UA&limit=25`;
			return await this.fetchItunesSongs(lookupUrl, 5500);
		} catch {
			return [];
		}
	}

	async search(query: string): Promise<UnifiedTrack[]> {
		const trimmed = query.trim();
		const cacheKey = trimmed.toLowerCase();
		const cached = this.searchCache.get(cacheKey);
		if (cached && cached.expiresAt > Date.now()) {
			return cached.tracks;
		}
		if (Date.now() < this.rateLimitedUntil) {
			const fallbackTracks = await this.fetchDeezerCatalogFallback(trimmed);
			if (fallbackTracks.length > 0) {
				this.searchCache.set(cacheKey, {
					tracks: fallbackTracks,
					expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
				});
				this.status = 'online';
			}
			return fallbackTracks;
		}

		try {
			const generalUrl = `${ITUNES_SEARCH_URL}?term=${encodeURIComponent(trimmed)}&country=UA&media=music&entity=song&limit=${RESULT_LIMIT}`;
			const wordCount = trimmed.split(/\s+/).length;
			const isShortArtistLikeQuery =
				trimmed.length >= 3 && wordCount <= 3 && !trimmed.includes(' - ');

			// Keep iTunes requests fast (<= 5s) and fall back cleanly to Deezer catalog on 429/timeout
			const requests: Array<Promise<ItunesTrackItem[]>> = [this.fetchItunesSongs(generalUrl, 5000)];
			if (isShortArtistLikeQuery) {
				requests.push(this.fetchItunesArtistCatalogSongs(trimmed));
			}

			const settled = await Promise.allSettled(requests);
			if (settled[0].status === 'rejected') {
				const reason = settled[0].reason;
				console.warn(
					'[SpotifyProvider] iTunes search failed/rate-limited, using fast catalog fallback:',
					reason
				);
				const fallbackTracks = await this.fetchDeezerCatalogFallback(trimmed);
				if (fallbackTracks.length > 0) {
					this.searchCache.set(cacheKey, {
						tracks: fallbackTracks,
						expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
					});
					this.status = 'online';
					return fallbackTracks;
				}
				return [];
			}

			const combinedItems: ItunesTrackItem[] = [];
			for (const result of settled) {
				if (result.status === 'fulfilled') {
					combinedItems.push(...result.value);
				}
			}

			const tracks: UnifiedTrack[] = [];
			const seenTrackIds = new Set<string>();

			for (const item of combinedItems) {
				if (item.kind !== 'song' || !item.trackId || !item.trackName) continue;

				const durationSec = Math.floor((item.trackTimeMillis ?? 0) / 1000);
				if (durationSec <= 0) continue;

				const trackId = String(item.trackId);
				if (seenTrackIds.has(trackId)) continue;
				seenTrackIds.add(trackId);

				const artists = item.artistName
					? item.artistName.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b)\s*/i).filter(Boolean)
					: ['Unknown Artist'];
				const cover = item.artworkUrl100?.replace('100x100bb', '600x600bb');

				trackMetadataCache.set(trackId, {
					title: item.trackName,
					artists,
					duration: durationSec,
				});

				tracks.push({
					id: `sp_${trackId}`,
					providerId: 'spotify',
					title: item.trackName,
					artists,
					album: item.collectionName ?? '',
					duration: durationSec,
					cover,
					sources: [
						{
							providerId: 'spotify',
							trackId,
							quality: 'high',
						},
					],
				});
			}

			const ranked = filterAndRankTracks(tracks, query).slice(0, RESULT_LIMIT);
			this.searchCache.set(cacheKey, {
				tracks: ranked,
				expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
			});
			this.status = 'online';
			console.log(`[SpotifyProvider] Found ${ranked.length} tracks for "${query}"`);
			return ranked;
		} catch (error) {
			this.status = 'offline';
			console.error('[SpotifyProvider] Search failed:', error);
			throw error;
		}
	}

	private findBestMatch(
		searchResults: UnifiedTrack[],
		targetTitle: string,
		targetArtists: string[],
		targetDuration: number,
		engine: 'ytmusic' | 'soundcloud'
	): { track: UnifiedTrack; trackId: string; diff: number; score: number } | null {
		let bestMatch: UnifiedTrack | null = null;
		let bestScore = -Infinity;
		let bestDiff = Infinity;
		let relaxedMatch: UnifiedTrack | null = null;
		let relaxedScore = -Infinity;
		let relaxedDiff = Infinity;

		const originalTitleLower = targetTitle.toLowerCase();
		const titleTokens = extractMatchTokens(targetTitle);
		const artistTokens = extractMatchTokens(targetArtists.join(' '));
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

			// Keep tokens inside (...) and 【...】 on candidates so dual-language titles like
			// "【Ado】うっせぇわ (Usseewa)" or "逆光 (Backlight)" match cleanly!
			const candTokens = new Set(extractMatchTokens(candidateMeta, false));
			const titleHits = titleTokens.filter(t => candTokens.has(t)).length;
			const titleRatio = titleTokens.length > 0 ? titleHits / titleTokens.length : 1;
			if (titleTokens.length > 0 && titleRatio < 0.55) continue;

			const artistHits = artistTokens.filter(t => candTokens.has(t)).length;
			const artistRatio = artistTokens.length > 0 ? artistHits / artistTokens.length : 0.5;
			// Separate real artist/channel match from random uploaders typing the artist name into the title
			const channelTokens = new Set(extractMatchTokens((candidate.artists ?? []).join(' ')));
			const channelArtistHits = artistTokens.filter(t => channelTokens.has(t)).length;
			const channelArtistRatio =
				artistTokens.length > 0 ? channelArtistHits / artistTokens.length : 0.5;
			const isOfficialArtistChannel = artistTokens.length > 0 && channelArtistRatio >= 0.8;

			if (candidate.duration && targetDuration > 0) {
				if (candidate.duration < minAllowedDur) {
					continue;
				}
				if (candidate.duration > maxAllowedDur) {
					// Keep official artist full studio masters (<= 7 min) when catalog entry was a short TV/opening cut
					if (!(isOfficialArtistChannel && candidate.duration <= 420 && titleRatio >= 0.85)) {
						continue;
					}
				}
			}

			const durDiff =
				candidate.duration && targetDuration > 0
					? Math.abs(candidate.duration - targetDuration)
					: Infinity;
			const strongTitleAndDur = titleRatio >= 0.85 && durDiff <= 8;
			if (artistTokens.length > 0 && artistHits === 0 && !strongTitleAndDur) continue;

			// Penalize bloated fan titles with lots of extra unrelated words compared to clean studio titles
			const candTitleTokens = extractMatchTokens(candidate.title);
			const expectedTokens = new Set([...titleTokens, ...artistTokens]);
			const extraWordCount = candTitleTokens.filter(t => !expectedTokens.has(t)).length;
			const extraWordPenalty = extraWordCount > 2 ? Math.min(18, (extraWordCount - 2) * 3) : 0;

			// Official artist/Topic channels beat random cover/fandub re-uploaders decisively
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
					if (score > bestScore) {
						bestScore = score;
						bestDiff = diff;
						bestMatch = candidate;
					}
				} else if (diff <= Math.max(35, Math.round(targetDuration * 0.25)) && titleRatio >= 0.7) {
					const score = textScore - diff * 2.2 - 20;
					if (score > relaxedScore) {
						relaxedScore = score;
						relaxedDiff = diff;
						relaxedMatch = candidate;
					}
				} else if (isOfficialArtistChannel && candidate.duration <= 420 && titleRatio >= 0.85) {
					const score = textScore - 28;
					if (score > relaxedScore) {
						relaxedScore = score;
						relaxedDiff = diff;
						relaxedMatch = candidate;
					}
				}
			} else if (titleRatio >= 0.75 && artistRatio >= 0.5) {
				const score = textScore - 18;
				if (score > relaxedScore) {
					relaxedScore = score;
					relaxedDiff = -1;
					relaxedMatch = candidate;
				}
			}
		}

		const chosen =
			bestMatch && relaxedMatch && relaxedScore > bestScore + 15
				? relaxedMatch
				: (bestMatch ?? relaxedMatch);
		if (!chosen) return null;

		const pickedRelaxed = chosen === relaxedMatch && chosen !== bestMatch;
		const source = chosen.sources?.find(
			s => s.providerId === engine || s.providerId === 'ytmusic' || s.providerId === 'soundcloud'
		);
		const trackId = source?.trackId || source?.providerTrackId || chosen.id;

		return {
			track: chosen,
			trackId,
			diff: pickedRelaxed ? relaxedDiff : bestDiff,
			score: pickedRelaxed ? relaxedScore : bestScore,
		};
	}

	private async searchCandidate(
		provider: 'ytmusic' | 'soundcloud',
		searchQuery: string,
		originalTitle: string,
		originalArtists: string[],
		targetDuration: number
	): Promise<{
		provider: 'ytmusic' | 'soundcloud';
		track: UnifiedTrack;
		trackId: string;
		diff: number;
		score: number;
	} | null> {
		const providerInstance = provider === 'ytmusic' ? this.ytMusic : this.soundCloud;
		const searchResults = await providerInstance.search(searchQuery);
		const match = this.findBestMatch(
			searchResults,
			originalTitle,
			originalArtists,
			targetDuration,
			provider
		);
		if (match) return { provider, ...match };

		const primaryArtist = originalArtists[0] || '';
		const simpleQuery = `${primaryArtist} ${originalTitle}`.trim();
		if (simpleQuery && simpleQuery !== searchQuery) {
			const retryResults = await providerInstance.search(simpleQuery);
			const retryMatch = this.findBestMatch(
				retryResults,
				originalTitle,
				originalArtists,
				targetDuration,
				provider
			);
			if (retryMatch) return { provider, ...retryMatch };
		}
		return null;
	}

	async getStream(trackId: string, forceRefresh = false): Promise<string> {
		const cleanId = trackId.replace(/^sp_/, '');

		// 1. Check cache first
		const now = Date.now();
		if (forceRefresh) {
			this.streamCache.delete(cleanId);
			this.pendingStreams.delete(cleanId);
		} else {
			const cached = this.streamCache.get(cleanId);
			if (cached && cached.expiresAt > now) {
				console.log(`[SpotifyProvider] Cache hit for trackId: ${cleanId}`);
				return cached.url;
			}

			// Check for pending request
			if (this.pendingStreams.has(cleanId)) {
				console.log(`[SpotifyProvider] Returning pending promise for trackId: ${cleanId}`);
				return this.pendingStreams.get(cleanId)!;
			}
		}

		// Get track metadata
		let trackMeta = trackMetadataCache.get(cleanId);
		if (!trackMeta) {
			try {
				if (cleanId.startsWith('dzfb_')) {
					const dzId = cleanId.replace(/^dzfb_/, '');
					const dzRes = await fetch(`https://api.deezer.com/track/${encodeURIComponent(dzId)}`, {
						signal: AbortSignal.timeout(4500),
					});
					if (dzRes.ok) {
						const dzItem = (await dzRes.json()) as {
							title?: string;
							duration?: number;
							artist?: { name?: string };
						};
						if (dzItem?.title) {
							trackMeta = {
								title: dzItem.title,
								artists: [dzItem.artist?.name || 'Unknown Artist'],
								duration: dzItem.duration || 180,
							};
							trackMetadataCache.set(cleanId, trackMeta);
						}
					}
				} else {
					const lookupRes = await fetch(
						`https://itunes.apple.com/lookup?id=${encodeURIComponent(cleanId)}&country=UA`,
						{ signal: AbortSignal.timeout(4500) }
					);
					if (lookupRes.ok) {
						const lookupData = (await lookupRes.json()) as ItunesSearchResponse;
						const item = lookupData.results?.find(r => r.trackName);
						if (item?.trackName) {
							trackMeta = {
								title: item.trackName,
								artists: item.artistName
									? item.artistName.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b)\s*/i).filter(Boolean)
									: ['Unknown Artist'],
								duration: Math.floor((item.trackTimeMillis ?? 0) / 1000) || 180,
							};
							trackMetadataCache.set(cleanId, trackMeta);
						}
					}
				}
			} catch {
				// игнорируем сетевую ошибку
			}
		}
		if (!trackMeta) {
			throw new Error(`Track metadata not found in cache for ${trackId}`);
		}

		const originalTitle = trackMeta.title;
		const originalArtists = trackMeta.artists.join(' ');
		const targetDuration = trackMeta.duration;
		// Never put " - " in YouTube Music queries: YT Music misparses hyphens on Song search
		// (e.g. "Ado - Backlight" fails while "Ado Backlight" hits the exact studio master #1!)
		const searchQuery = `${originalArtists} ${originalTitle}`.trim();

		// 2. Fast-path parallel search: start immediately if YT Music returns a high-confidence official studio match
		const promise = (async (): Promise<string> => {
			const ytPromise = this.withTimeout(
				this.searchCandidate(
					'ytmusic',
					searchQuery,
					originalTitle,
					trackMeta.artists,
					targetDuration
				),
				8500,
				null
			);
			const scPromise = this.withTimeout(
				this.searchCandidate(
					'soundcloud',
					searchQuery,
					originalTitle,
					trackMeta.artists,
					targetDuration
				),
				8500,
				null
			);

			const ytMatch = await ytPromise;
			if (ytMatch && ytMatch.score >= 120) {
				try {
					const fastUrl = await this.ytMusic.getStream(ytMatch.trackId, forceRefresh);
					if (fastUrl) {
						console.log(
							`[SpotifyProvider] Fast-path studio match via ytmusic for "${searchQuery}" ("${ytMatch.track.title}", diff: ${ytMatch.diff}s, score: ${ytMatch.score.toFixed(1)})`
						);
						return fastUrl;
					}
				} catch (err) {
					console.warn(
						'[SpotifyProvider] Fast-path ytmusic stream failed, checking SoundCloud:',
						err
					);
				}
			}

			const scMatch = await scPromise;
			const candidates = [ytMatch, scMatch]
				.filter((c): c is NonNullable<typeof c> => c !== null)
				.sort((a, b) => b.score - a.score);

			for (const match of candidates) {
				try {
					const inst = match.provider === 'ytmusic' ? this.ytMusic : this.soundCloud;
					const streamUrl = await inst.getStream(match.trackId, forceRefresh);
					if (streamUrl) {
						console.log(
							`[SpotifyProvider] Resolved "${searchQuery}" via ${match.provider} ("${match.track.title}", diff: ${match.diff}s, score: ${match.score.toFixed(1)})`
						);
						return streamUrl;
					}
				} catch (error) {
					console.warn(`[SpotifyProvider] ${match.provider} resolution failed:`, error);
				}
			}

			throw new Error(`No playable stream found for Spotify track ${trackId}`);
		})();

		this.pendingStreams.set(cleanId, promise);

		try {
			const streamUrl = await promise;

			// Cache the result for 20 minutes
			this.streamCache.set(cleanId, { url: streamUrl, expiresAt: now + STREAM_CACHE_TTL_MS });
			this.pendingStreams.delete(cleanId);
			console.log(
				`[SpotifyProvider] Stream cached for ${cleanId} for ${STREAM_CACHE_TTL_MS / 60000} minutes`
			);
			return streamUrl;
		} catch (error) {
			this.pendingStreams.delete(cleanId);
			throw error;
		}
	}
}
