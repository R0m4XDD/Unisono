import {
	MusicProvider,
	UnifiedTrack,
	ProviderStatus,
	ProviderId,
	MusicVideoResult,
} from '../../shared/types';
import { Ytdl, chooseFormat, SearchType, Quality } from '@distube/ytdl-core';
import { getProxyUrl, probeStreamUrl } from '../proxy/streamProxy';
import { onNetworkProxyChanged } from '../network/NetworkProxyService';
import { filterAndRankTracks } from './deduplicator';

interface YouTubeMusicProviderOptions {
	maxVideoDuration?: number;
	requestTimeout?: number;
}

interface MvCandidate {
	id: string;
	title: string;
	channel: string;
	duration: number;
	thumbnail?: string;
	score: number;
}

interface YtdlVideoFormatLike {
	url?: string;
	hasVideo?: boolean;
	hasAudio?: boolean;
	container?: string;
	mimeType?: string;
	height?: number;
	isHLS?: boolean;
}

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const RESULT_LIMIT = 35;

function normalizeMvText(raw: string): string {
	return raw
		.toLowerCase()
		.replace(/ё/g, 'е')
		.replace(/[^\p{L}\p{N}\s]/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function cleanTrackTitleForMv(raw: string): string {
	return raw
		.replace(
			/\s*[([][^)\]]*(?:official|audio|video|lyric|mv|clip|remaster|explicit|clean|prod\.?|feat\.?|ft\.?)[^)\]]*[)\]]/gi,
			' '
		)
		.replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, '')
		.replace(/\s+/g, ' ')
		.trim();
}

function extractTokens(raw: string): string[] {
	const norm = normalizeMvText(raw);
	if (!norm) return [];
	const parts = norm.split(' ').filter(Boolean);
	const longParts = parts.filter(t => t.length >= 2);
	return longParts.length > 0 ? longParts : parts;
}

function pickBestVideoFormat(formats: YtdlVideoFormatLike[]): YtdlVideoFormatLike | null {
	const videoFormats = formats.filter(f => Boolean(f.hasVideo) && Boolean(f.url));
	if (videoFormats.length === 0) return null;

	const directFormats = videoFormats.filter(
		f => !f.isHLS && !(f.url || '').toLowerCase().includes('.m3u8')
	);
	const pool = directFormats.length > 0 ? directFormats : videoFormats;

	const isMp4 = (f: YtdlVideoFormatLike): boolean =>
		f.container === 'mp4' || (f.mimeType || '').toLowerCase().includes('video/mp4');
	const isAvc = (f: YtdlVideoFormatLike): boolean =>
		(f.mimeType || '').toLowerCase().includes('avc1');
	const isWebm = (f: YtdlVideoFormatLike): boolean =>
		f.container === 'webm' || (f.mimeType || '').toLowerCase().includes('video/webm');
	const heightOf = (f: YtdlVideoFormatLike): number =>
		typeof f.height === 'number' ? f.height : 0;

	const sortByHeightDesc = (arr: YtdlVideoFormatLike[]): YtdlVideoFormatLike[] =>
		[...arr].sort((a, b) => heightOf(b) - heightOf(a));

	// Tier 1: Hardware-friendly H.264 MP4 up to 720p (smooth low-CPU playback)
	const mp4Avc720 = sortByHeightDesc(
		pool.filter(f => isMp4(f) && isAvc(f) && heightOf(f) > 0 && heightOf(f) <= 720)
	);
	if (mp4Avc720[0]) return mp4Avc720[0];

	// Tier 2: Any MP4 up to 720p
	const mp4720 = sortByHeightDesc(
		pool.filter(f => isMp4(f) && heightOf(f) > 0 && heightOf(f) <= 720)
	);
	if (mp4720[0]) return mp4720[0];

	// Tier 3: WebM up to 720p
	const webm720 = sortByHeightDesc(
		pool.filter(f => isWebm(f) && heightOf(f) > 0 && heightOf(f) <= 720)
	);
	if (webm720[0]) return webm720[0];

	// Tier 4: Any MP4/WebM (prefer lowest height above 720p, e.g. 1080p over 4K)
	const mp4OrWebm = [...pool.filter(f => isMp4(f) || isWebm(f))].sort((a, b) => {
		const ha = heightOf(a) || 9999;
		const hb = heightOf(b) || 9999;
		return ha - hb;
	});
	if (mp4OrWebm[0]) return mp4OrWebm[0];

	// Tier 5: Any playable video format with URL
	return pool[0] ?? null;
}

export class YouTubeMusicProvider implements MusicProvider {
	id: ProviderId = 'ytmusic';
	name = 'YouTube Music';
	capabilities = {
		search: true,
		stream: true,
		library: false,
		lyrics: false,
	};

	private options: YouTubeMusicProviderOptions;
	private status: 'online' | 'degraded' | 'offline' = 'online';
	private ytdl: Ytdl;
	private cache: Map<string, { url: string; expiresAt: number }> = new Map();
	private pendingRequests: Map<string, Promise<string>> = new Map();
	private mvCache: Map<string, { result: MusicVideoResult | null; expiresAt: number }> = new Map();
	private pendingMvRequests: Map<string, Promise<MusicVideoResult | null>> = new Map();

	constructor(options: YouTubeMusicProviderOptions = {}) {
		this.options = {
			maxVideoDuration: 480,
			requestTimeout: 10000,
			...options,
		};
		this.ytdl = this.createYtdlInstance();
		onNetworkProxyChanged(() => {
			this.cache.clear();
			this.mvCache.clear();
			this.rotateYtdlSession();
		});
	}

	private createYtdlInstance(): Ytdl {
		return new Ytdl({
			fetch: (input, init) => globalThis.fetch(input, init),
			timeoutMs: 8000,
		});
	}

	private rotateYtdlSession(): void {
		this.ytdl = this.createYtdlInstance();
	}

	async getStatus(): Promise<ProviderStatus> {
		return this.status;
	}

	async search(query: string): Promise<UnifiedTrack[]> {
		try {
			const [songSettled, videoSettled] = await Promise.allSettled([
				this.performYouTubeSearch(query, SearchType.Song),
				this.performYouTubeSearch(query, SearchType.Video),
			]);
			const songResults = songSettled.status === 'fulfilled' ? songSettled.value : [];
			const videoResults = videoSettled.status === 'fulfilled' ? videoSettled.value : [];
			if (
				songResults.length === 0 &&
				videoResults.length === 0 &&
				songSettled.status === 'rejected'
			) {
				throw songSettled.reason;
			}

			const allResults = [...songResults, ...videoResults];

			const seen = new Set<string>();
			const uniqueResults = allResults.filter(track => {
				if (seen.has(track.id)) return false;
				seen.add(track.id);
				return true;
			});

			// Soft relevance filter + ranking: drop only obviously unrelated
			// tracks and float exact artist/title matches to the top.
			const ranked = filterAndRankTracks(uniqueResults, query);
			const results = ranked.slice(0, RESULT_LIMIT);

			this.status = 'online';
			console.log(`[YouTubeMusicProvider] Found ${results.length} results for "${query}"`);
			return results;
		} catch (error) {
			this.status = 'offline';
			console.error('[YouTubeMusicProvider] Search failed:', error);
			throw error;
		}
	}

	private isNonMusicVideo(title: string, author: string): boolean {
		const t = title.toLowerCase();
		const a = author.toLowerCase();

		const badTitleRe =
			/(?:^|[\s(\[\-|:/.,!?"'«»#])(смотрит|реакци\w*|реакт|отреагировал|нарезк\w*|только\s+парт|разбор|обзор|интервью|подкаст\w*|стрим\w*|бэкстейдж|backstage|behind\s+the\s+scenes|making\s+of|reaction|reacts?\s+to|review|interview|podcast|highlights?|хайлайт\w*|compilation|подборка|влог|vlog|тизер|трейлер|trailer|teaser|анонс|пранк|prank|челлендж|challenge|shorts|пародия|мемы?|прикол\w*|лучшие\s+моменты|моменты\s+со\s+стрима|клипы\s+твич|streamers?|стример\w*|gameplay|геймплей|walkthrough|прохождение|let'?s\s*play|летсплей|domination|champion|tournament|турнир\w*|bmps|bgmi|pubg|cs2|csgo|cs:go|cs\s*1\.6|cabr|valorant|dota\s*2?|fortnite|minecraft|apex|warzone|faceit|esports?|киберспорт|scrims?|clutch|fragmovie|фрагмуви|мувик\w*|montage|amv|gmv|unofficial\s*(?:mv|music\s*video)|unboxing|распаковка|tutorial|туториал|гайд|guide|how\s+to|как\s+сделать|tier\s*list|тир\s*лист|full\s+movie|прямой\s+эфир|live\s+stream|episode|серия)(?:$|[\s)\]\-|:/.,!?"'«»#])/i;

		const gamingMatchRe =
			/\b(vs\.?\s+\d+|against\s+\d+|\d+\+\s*streamers?|1v\d|top\s+\d+\s+plays?)\b|\|\|\s*[^\n]*(?:♪|♫|♥|1080p|720p|4k)/i;

		const badAuthorRe =
			/(?:^|[\s\-_./|])(нарезк\w*|clips?|afk|highlights?|реакц\w*|streams?|shorts|vods?|twitch|моменты|gaming|esports?|plays|gameplay|tv)(?:$|[\s\-_./|])/i;

		return badTitleRe.test(t) || gamingMatchRe.test(t) || badAuthorRe.test(a);
	}

	private extractArtistForWave(title: string, author: string): string {
		const dashMatch = title.match(/^([^\-—–|]{2,40})\s*[\-—–]\s+.+/);
		if (dashMatch && dashMatch[1]) {
			const candidate = dashMatch[1].split(/,|&|feat\.?|ft\.?|x\s/i)[0].trim();
			if (candidate.length >= 2) return candidate;
		}
		return author
			.replace(/\s*-\s*Topic$/i, '')
			.replace(/VEVO$/i, '')
			.trim();
	}

	async findMusicVideo(
		title: string,
		artist: string,
		forceRefresh = false
	): Promise<MusicVideoResult | null> {
		const cleanTitle = cleanTrackTitleForMv(title);
		const allArtistNames = artist
			.split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b/i)
			.map(s => s.trim())
			.filter(Boolean);
		const cleanArtist = allArtistNames[0] || artist.trim();
		if (!cleanTitle) return null;

		const cacheKey = `${normalizeMvText(cleanArtist)}::${normalizeMvText(cleanTitle)}`;
		const now = Date.now();

		if (forceRefresh) {
			this.mvCache.delete(cacheKey);
			this.pendingMvRequests.delete(cacheKey);
		} else {
			const cached = this.mvCache.get(cacheKey);
			if (cached && cached.expiresAt > now) {
				return cached.result;
			}

			const pending = this.pendingMvRequests.get(cacheKey);
			if (pending) {
				return pending;
			}
		}

		const promise = Promise.race([
			this.resolveMusicVideo(
				title,
				cleanTitle,
				cleanArtist,
				allArtistNames.length > 0 ? allArtistNames : [cleanArtist]
			),
			new Promise<MusicVideoResult | null>(resolve => setTimeout(() => resolve(null), 18000)),
		]);

		this.pendingMvRequests.set(cacheKey, promise);

		try {
			const result = await promise;
			const ttl = result ? CACHE_TTL_MS : 60_000;
			this.mvCache.set(cacheKey, { result, expiresAt: Date.now() + ttl });
			return result;
		} catch (error) {
			console.warn(
				`[YouTubeMusicProvider] findMusicVideo failed for "${artist} - ${title}":`,
				error
			);
			return null;
		} finally {
			this.pendingMvRequests.delete(cacheKey);
		}
	}

	private scoreMvCandidate(
		rawOriginalTitle: string,
		cleanTitle: string,
		cleanArtist: string,
		allArtistNames: string[],
		candTitle: string,
		candChannel: string,
		duration: number,
		isVerifiedChannel: boolean,
		isOfficialArtistBadge: boolean,
		viewCount: number
	): number {
		if (!candTitle || duration < 60 || duration > 600) return -Infinity;
		if (this.isNonMusicVideo(candTitle, candChannel)) return -Infinity;

		const titleTokens = extractTokens(cleanTitle);
		if (titleTokens.length === 0) return -Infinity;

		const candTitleNorm = normalizeMvText(candTitle);
		const candChannelNorm = normalizeMvText(candChannel);
		const candCombined = `${candTitleNorm} ${candChannelNorm}`;

		const matchedTitleTokens = titleTokens.filter(tok => candTitleNorm.includes(tok)).length;
		const minRequiredTitleTokens =
			titleTokens.length === 1 ? 1 : Math.ceil(titleTokens.length * 0.6);
		if (matchedTitleTokens < minRequiredTitleTokens) return -Infinity;

		const stagePrefixSet = new Set([
			'mc',
			'мс',
			'dj',
			'джей',
			'lil',
			'mr',
			'ms',
			'the',
			'feat',
			'ft',
		]);
		const artistTokens = extractTokens(cleanArtist);
		const coreArtistTokens = artistTokens.filter(t => !stagePrefixSet.has(t));
		const effectiveArtistTokens = coreArtistTokens.length > 0 ? coreArtistTokens : artistTokens;

		let artistMatched = false;
		if (effectiveArtistTokens.length > 0) {
			const matchedArtist = effectiveArtistTokens.filter(tok => candCombined.includes(tok)).length;
			artistMatched = matchedArtist >= Math.ceil(effectiveArtistTokens.length * 0.5);
			if (!artistMatched) {
				// Also check secondary collaborators (e.g., "Дмитрий Маликов" on a collab video)
				const anyCollabMatch = allArtistNames.some(name => {
					const toks = extractTokens(name).filter(t => !stagePrefixSet.has(t));
					return (
						toks.length > 0 &&
						toks.filter(t => candCombined.includes(t)).length >= Math.ceil(toks.length * 0.5)
					);
				});
				if (!anyCollabMatch) return -Infinity;
				artistMatched = true;
			}
		}

		const tLower = candTitle.toLowerCase();
		const chLower = candChannel.toLowerCase();
		const origLower = rawOriginalTitle.toLowerCase();

		// Hard-block fan edits, gameplay recordings, wallpapers, AMV/GMV, TikTok edits, parodies, beats & screensavers
		const badMvTitleRe =
			/(?:^|[\s(\[\-|:/.,!?"'«»#])(gameplay|геймплей|osu!?|geometry\s*dash|roblox|minecraft|fortnite|valorant|cs2|csgo|cs:go|pubg|dota|gta|drift|дрифт|amv|gmv|mmv|mmd|gacha|пони|бурундук\w*|chipmunks?|fan\s*video|fan\s*made|edit|эдит|эдиты|tiktok|тикток|shorts|wallpaper|обои|screensaver|заставка|type\s*beat|тайп\s*бит|beat\s*prod|speed|sped\s*up|nightcore|8d\s+audio|bass\s*boosted|slowed\s*\+?\s*reverb|1\s*hour|10\s*hours|loop|full\s*album|playlist|плейлист|reaction|реакция|tutorial|гайд|unboxing|stream|стрим)(?:$|[\s)\]\-|:/.,!?"'«»#])/i;
		const badMvChannelRe =
			/(?:^|[\s\-_./|])(gameplay|gaming|gamer|edits?|amv|gmv|osu|roblox|minecraft|drift|nightcore|slowed|speed|lyrics?|lyric|karaoke|covers?|beats?|type\s*beat|tiktok|shorts|clips?|highlights?|tv|plays?|reupload)(?:$|[\s\-_./|])/i;
		if (badMvTitleRe.test(tLower) || badMvChannelRe.test(chLower)) return -Infinity;

		// Hard-block auto-generated Topic / plain audio / lyrics / karaoke uploads
		if (/-\s*topic$/i.test(chLower) || /\btopic\b/i.test(chLower)) return -Infinity;
		if (/\b(?:official\s+)?audio\b|аудио/i.test(tLower)) return -Infinity;
		if (/\blyrics?\b|текст\s+песни|лирик/i.test(tLower)) return -Infinity;
		if (/\b(karaoke|караоке)\b/i.test(tLower)) return -Infinity;
		if (
			/\b(cover|кавер|fandub|фандаб|перепев\w*)\b/i.test(tLower) &&
			!/\b(cover|кавер)\b/i.test(origLower)
		)
			return -Infinity;
		if (
			/\b(instrumental|минус|минусовка)\b/i.test(tLower) &&
			!/\b(instrumental|минус)\b/i.test(origLower)
		) {
			return -Infinity;
		}
		if (
			/\b(slowed|reverb|sped\s*up|nightcore)\b/i.test(tLower) &&
			!/\b(slowed|reverb|sped\s*up|nightcore)\b/i.test(origLower)
		) {
			return -Infinity;
		}

		let score = 10 + Math.round((matchedTitleTokens / titleTokens.length) * 20);
		if (artistMatched) score += 10;

		// Strong boosts for real music videos
		let hasExplicitMvTag = false;
		if (/official\s+music\s+video/i.test(tLower)) {
			score += 50;
			hasExplicitMvTag = true;
		} else if (/official\s+video/i.test(tLower) || /official\s+mv/i.test(tLower)) {
			score += 42;
			hasExplicitMvTag = true;
		} else if (/официальный\s+клип|офіційний\s+кліп|видеоклип|відеокліп/i.test(tLower)) {
			score += 46;
			hasExplicitMvTag = true;
		} else if (/music\s+video|video\s+clip|премьера\s+клипа|прем'?єра\s+кліпу/i.test(tLower)) {
			score += 34;
			hasExplicitMvTag = true;
		} else if (/(?:^|[\s(\[\-|])(клип|кліп|mv|m\/v)(?:$|[\s)\]\-|])/i.test(tLower)) {
			score += 28;
			hasExplicitMvTag = true;
		}

		const isVevo = /vevo$/i.test(chLower) || /\bvevo\b/i.test(chLower);
		const isArtistChannel = allArtistNames.some(name => {
			const toks = extractTokens(name).filter(t => !stagePrefixSet.has(t));
			if (toks.length === 0) return false;
			if (toks.every(tok => candChannelNorm.includes(tok))) return true;
			// Match distinctive surname/alias (e.g. "Хованский" in channel "Юрий Хованский")
			return toks.some(tok => tok.length >= 4 && candChannelNorm.includes(tok));
		});
		const isVerifiedOfficialUpload =
			(isVerifiedChannel || isOfficialArtistBadge) && viewCount >= 50_000;

		if (isVevo) score += 24;
		if (isOfficialArtistBadge) score += 26;
		else if (isVerifiedChannel) score += 14;
		if (isArtistChannel) score += 24;
		if (viewCount >= 1_000_000) score += 18;
		else if (viewCount >= 100_000) score += 10;

		// Require genuine MV evidence (explicit MV keyword, official/VEVO/artist channel, or verified high-view official upload).
		if (
			!hasExplicitMvTag &&
			!isVevo &&
			!isArtistChannel &&
			!isOfficialArtistBadge &&
			!isVerifiedOfficialUpload
		) {
			return -Infinity;
		}

		if (
			/\b(live|concert|концерт|выступление|acoustic|акустика)\b/i.test(tLower) &&
			!/\b(live|concert|концерт|acoustic|акустика)\b/i.test(origLower)
		) {
			score -= 35;
		}
		if (/\b(remix|ремикс)\b/i.test(tLower) && !/\b(remix|ремикс)\b/i.test(origLower)) {
			score -= 35;
		}
		if (/\b(visualizer|визуализатор)\b/i.test(tLower)) score -= 18;

		return score;
	}

	private async searchMvCandidates(
		query: string,
		rawOriginalTitle: string,
		cleanTitle: string,
		cleanArtist: string,
		allArtistNames: string[]
	): Promise<MvCandidate[]> {
		try {
			const results = await this.ytdl.search(query, {
				limit: 10,
				type: SearchType.Video,
				signal: AbortSignal.timeout(5500),
			});

			const candidates: MvCandidate[] = [];
			for (const video of results) {
				const id = video.id;
				if (!id) continue;
				const duration = ('lengthSeconds' in video ? video.lengthSeconds : undefined) ?? 0;
				const candTitle = (video.title || '').trim();
				const candChannel = (video.author?.name || '').trim();
				const isVerifiedChannel = Boolean(video.author?.verified);
				const badges = Array.isArray(video.author?.badges) ? video.author.badges : [];
				const isOfficialArtistBadge = badges.some(b =>
					String(b).toLowerCase().includes('official artist')
				);
				const viewCount =
					'viewCount' in video && typeof video.viewCount === 'number' ? video.viewCount : 0;

				const score = this.scoreMvCandidate(
					rawOriginalTitle,
					cleanTitle,
					cleanArtist,
					allArtistNames,
					candTitle,
					candChannel,
					duration,
					isVerifiedChannel,
					isOfficialArtistBadge,
					viewCount
				);
				if (score <= 0) continue;

				const thumbnail =
					video.thumbnails?.[video.thumbnails.length - 1]?.url || video.thumbnails?.[0]?.url;

				candidates.push({
					id,
					title: candTitle,
					channel: candChannel.replace(/\s*-\s*Topic$/i, '').trim() || cleanArtist,
					duration,
					thumbnail,
					score,
				});
			}

			candidates.sort((a, b) => b.score - a.score);
			return candidates;
		} catch (err) {
			console.warn(`[YouTubeMusicProvider] MV search failed for "${query}":`, err);
			return [];
		}
	}

	private async resolveMusicVideo(
		rawOriginalTitle: string,
		cleanTitle: string,
		cleanArtist: string,
		allArtistNames: string[]
	): Promise<MusicVideoResult | null> {
		const baseQuery = `${cleanArtist} ${cleanTitle}`.trim();
		const isCyrillic = /[а-яёіїєґ]/i.test(baseQuery);
		const firstQuery = isCyrillic ? `${baseQuery} клип` : `${baseQuery} official music video`;
		const secondQuery = isCyrillic ? `${baseQuery} official music video` : `${baseQuery} клип`;

		const primary = await this.searchMvCandidates(
			firstQuery,
			rawOriginalTitle,
			cleanTitle,
			cleanArtist,
			allArtistNames
		);

		let pool = primary;
		if (!primary[0] || primary[0].score < 60) {
			const fallback = await this.searchMvCandidates(
				secondQuery,
				rawOriginalTitle,
				cleanTitle,
				cleanArtist,
				allArtistNames
			);
			const byId = new Map<string, MvCandidate>();
			for (const cand of [...primary, ...fallback]) {
				const prev = byId.get(cand.id);
				if (!prev || cand.score > prev.score) {
					byId.set(cand.id, cand);
				}
			}
			pool = [...byId.values()].sort((a, b) => b.score - a.score);
		}

		// Require high confidence so only real music videos / official channel clips play
		const eligible = pool.filter(c => c.score >= 45).slice(0, 2);
		if (eligible.length === 0) return null;

		for (const winner of eligible) {
			for (let sessionAttempt = 0; sessionAttempt < 4; sessionAttempt++) {
				if (sessionAttempt > 0) {
					this.rotateYtdlSession();
				}
				try {
					const info = await this.ytdl.getInfo(winner.id);
					const chosen = pickBestVideoFormat(
						(info.formats ?? []) as unknown as YtdlVideoFormatLike[]
					);
					if (!chosen?.url) break;

					const alive = await probeStreamUrl(chosen.url, 2200);
					if (!alive) {
						console.warn(
							`[YouTubeMusicProvider] MV stream probe rejected for ${winner.id} (session ${sessionAttempt + 1}/4), rotating session...`
						);
						continue;
					}

					// Video streams bypass the 512KB audio chunk buffer so large clips never stall or exhaust RAM
					const streamUrl = await getProxyUrl(chosen.url, { direct: true });
					return {
						videoId: winner.id,
						title: winner.title,
						channel: winner.channel,
						duration: winner.duration,
						thumbnail: winner.thumbnail,
						streamUrl,
					};
				} catch (err) {
					console.warn(
						`[YouTubeMusicProvider] Failed to resolve video stream for ${winner.id} (session ${sessionAttempt + 1}/4):`,
						err
					);
				}
			}
		}

		return null;
	}

	async getRelated(trackId: string): Promise<UnifiedTrack[]> {
		try {
			const info = (await this.ytdl.getInfo(trackId)) as unknown as {
				videoDetails?: {
					title?: string;
					author?: { name?: string };
				};
				related_videos?: Array<{
					id?: string;
					title?: string;
					author?: { name?: string } | string;
					length_seconds?: number | string;
					thumbnails?: Array<{ url?: string }>;
				}>;
			};

			const sourceTitle = (info.videoDetails?.title || '').trim();
			const sourceAuthor = (info.videoDetails?.author?.name || '').trim();
			const sourceTitleLower = sourceTitle.toLowerCase();

			const related = info.related_videos ?? [];
			const filteredRelated: UnifiedTrack[] = [];
			const seen = new Set<string>([trackId]);
			const seenTitles = new Set<string>();

			const normKey = (s: string): string =>
				s
					.toLowerCase()
					.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
					.replace(/[^a-zа-яё0-9]+/gi, ' ')
					.trim();

			if (sourceTitle) {
				seenTitles.add(normKey(sourceTitle));
			}

			for (const item of related) {
				const id = item?.id;
				if (!id || seen.has(id)) continue;

				const duration = Number(item.length_seconds ?? 0);
				// Для авто-очереди режем шортсы (<45с) и длинные реакции/подкасты (>7 мин)
				if (!Number.isFinite(duration) || duration < 45 || duration > 420) continue;

				const title = (item.title || '').trim();
				const authorName =
					typeof item.author === 'string' ? item.author : item.author?.name || 'Unknown Artist';

				if (!title || this.isNonMusicVideo(title, authorName)) continue;

				const titleKey = normKey(title);
				// Пропускаем перезаливы / вырезки того же самого трека
				if (
					!titleKey ||
					seenTitles.has(titleKey) ||
					(sourceTitleLower.length >= 6 && title.toLowerCase().includes(sourceTitleLower))
				) {
					continue;
				}

				let cover = item.thumbnails?.[item.thumbnails.length - 1]?.url || item.thumbnails?.[0]?.url;
				if (cover && cover.includes('googleusercontent.com')) {
					cover = cover.replace(/=w\d+-h\d+/, '=w544-h544-l90-rj');
				}

				seen.add(id);
				seenTitles.add(titleKey);
				filteredRelated.push({
					id,
					providerId: 'ytmusic',
					title,
					artists: [authorName.replace(/\s*-\s*Topic$/i, '')],
					duration,
					cover,
					sources: [{ providerId: 'ytmusic', trackId: id, quality: 'audio' }],
				});

				if (filteredRelated.length >= 20) break;
			}

			// Добираем настоящие аудио-треки из YouTube Music (SearchType.Song) по артисту
			const songTracks: UnifiedTrack[] = [];
			const artistQuery = this.extractArtistForWave(sourceTitle, sourceAuthor);
			if (artistQuery.length >= 2) {
				try {
					const songs = await this.performYouTubeSearch(artistQuery, SearchType.Song);
					for (const song of songs) {
						if (!song.id || seen.has(song.id)) continue;
						if (song.duration > 0 && (song.duration < 45 || song.duration > 420)) continue;
						if (this.isNonMusicVideo(song.title, song.artists.join(' '))) continue;

						const key = normKey(song.title);
						if (!key || seenTitles.has(key)) continue;

						seen.add(song.id);
						seenTitles.add(key);
						songTracks.push(song);
						if (songTracks.length >= 15) break;
					}
				} catch (err) {
					console.warn('[YouTubeMusicProvider] Song wave enrichment failed:', err);
				}
			}

			// Приоритет — настоящие треки YouTube Music, затем чистые музыкальные похожие
			const merged = [...songTracks, ...filteredRelated].slice(0, 25);
			return merged;
		} catch (error) {
			console.warn(`[YouTubeMusicProvider] getRelated failed for ${trackId}:`, error);
			return [];
		}
	}

	async getStream(trackId: string, forceRefresh = false): Promise<string> {
		const now = Date.now();

		if (forceRefresh) {
			this.cache.delete(trackId);
			this.pendingRequests.delete(trackId);
		} else {
			const cached = this.cache.get(trackId);
			if (cached && cached.expiresAt > now) {
				console.log(`[YouTubeMusicProvider] Cache hit for trackId: ${trackId}`);
				return cached.url;
			}

			if (this.pendingRequests.has(trackId)) {
				console.log(`[YouTubeMusicProvider] Returning pending promise for trackId: ${trackId}`);
				return this.pendingRequests.get(trackId)!;
			}
		}

		const promise = Promise.race([
			this.fetchStream(trackId, forceRefresh),
			new Promise<string>((_, reject) =>
				setTimeout(() => reject(new Error(`YouTube stream timeout for ${trackId}`)), 15000)
			),
		]);
		this.pendingRequests.set(trackId, promise);

		try {
			const url = await promise;
			this.cache.set(trackId, { url, expiresAt: now + CACHE_TTL_MS });
			this.pendingRequests.delete(trackId);
			return url;
		} catch (error) {
			this.pendingRequests.delete(trackId);
			throw error;
		}
	}

	private async fetchInnertubeIosAudioUrl(
		trackId: string,
		preferWebm = false
	): Promise<{ url: string; mimeType: string } | null> {
		try {
			const res = await globalThis.fetch(
				'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
				{
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						'User-Agent':
							'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
					},
					body: JSON.stringify({
						videoId: trackId,
						context: {
							client: {
								clientName: 'IOS',
								clientVersion: '20.10.4',
								deviceMake: 'Apple',
								deviceModel: 'iPhone16,2',
								osName: 'iPhone',
								osVersion: '18.3.2.22D82',
								hl: 'en',
								gl: 'US',
							},
						},
						contentCheckOk: true,
						racyCheckOk: true,
					}),
					signal: AbortSignal.timeout(2500),
				}
			);
			if (!res.ok) return null;

			interface InnertubeFormat {
				url?: string;
				mimeType?: string;
				bitrate?: number;
				averageBitrate?: number;
			}
			const json = (await res.json()) as {
				playabilityStatus?: { status?: string };
				streamingData?: {
					adaptiveFormats?: InnertubeFormat[];
					formats?: InnertubeFormat[];
				};
			};
			if (json.playabilityStatus?.status && json.playabilityStatus.status !== 'OK') {
				return null;
			}

			const all = [
				...(json.streamingData?.adaptiveFormats ?? []),
				...(json.streamingData?.formats ?? []),
			].filter(f => Boolean(f.url) && (f.mimeType || '').startsWith('audio/'));
			if (all.length === 0) return null;

			const sortByBitrate = (arr: InnertubeFormat[]): InnertubeFormat[] =>
				[...arr].sort(
					(a, b) => (b.averageBitrate ?? b.bitrate ?? 0) - (a.averageBitrate ?? a.bitrate ?? 0)
				);

			const preferred = sortByBitrate(
				all.filter(f =>
					preferWebm
						? (f.mimeType || '').includes('audio/webm')
						: (f.mimeType || '').includes('audio/mp4')
				)
			);
			const chosen = preferred[0] ?? sortByBitrate(all)[0];
			if (!chosen?.url) return null;
			return { url: chosen.url, mimeType: chosen.mimeType || 'audio/mp4' };
		} catch {
			return null;
		}
	}

	private async fetchStream(trackId: string, preferAltFormat = false): Promise<string> {
		console.log(
			`[YouTubeMusicProvider] fetchStream called for trackId: ${trackId}${preferAltFormat ? ' (altFormat)' : ''}`
		);

		// YouTube A/B-buckets ~35% of anonymous Ytdl visitor sessions into 403 PO-token rejections.
		// Once we land on a clean Ytdl session, it stays healthy (100% 206) for all subsequent tracks.
		const maxSessionAttempts = 5;
		for (let sessionAttempt = 0; sessionAttempt < maxSessionAttempts; sessionAttempt++) {
			if (sessionAttempt > 0) {
				this.rotateYtdlSession();
			}

			const candidates: Array<{ url: string; mimeType: string; label: string }> = [];
			const seenUrls = new Set<string>();
			const pushCandidate = (url?: string, mimeType?: string, label = 'ytdl'): void => {
				if (!url || seenUrls.has(url)) return;
				seenUrls.add(url);
				candidates.push({ url, mimeType: mimeType || 'audio', label });
			};

			try {
				const info = await this.ytdl.getInfo(trackId);
				const nonHlsFormats = info.formats.filter(f => f && f.url && !f.isHLS);
				const formatPool = nonHlsFormats.length > 0 ? nonHlsFormats : info.formats;

				const bestMp4Audio = formatPool
					.filter(f => f.hasAudio && !f.hasVideo && (f.mimeType || '').includes('audio/mp4'))
					.sort((a, b) => (b.audioBitrate ?? 0) - (a.audioBitrate ?? 0))[0];
				const bestWebmAudio = formatPool
					.filter(f => f.hasAudio && !f.hasVideo && (f.mimeType || '').includes('audio/webm'))
					.sort((a, b) => (b.audioBitrate ?? 0) - (a.audioBitrate ?? 0))[0];

				const highestAudio = chooseFormat(formatPool, {
					quality: Quality.HighestAudio,
					filter: { hasAudio: true, hasVideo: false },
				});
				const anyAudio = chooseFormat(formatPool, {
					quality: Quality.HighestAudio,
					filter: { hasAudio: true },
				});

				if (preferAltFormat) {
					pushCandidate(bestWebmAudio?.url, bestWebmAudio?.mimeType, 'ytdl-webm');
					pushCandidate(bestMp4Audio?.url, bestMp4Audio?.mimeType, 'ytdl-mp4');
				} else {
					pushCandidate(highestAudio?.url, highestAudio?.mimeType, 'ytdl-best');
					pushCandidate(bestMp4Audio?.url, bestMp4Audio?.mimeType, 'ytdl-mp4');
					pushCandidate(bestWebmAudio?.url, bestWebmAudio?.mimeType, 'ytdl-webm');
				}
				pushCandidate(anyAudio?.url, anyAudio?.mimeType, 'ytdl-any');
			} catch (ytdlErr) {
				console.warn(
					`[YouTubeMusicProvider] ytdl.getInfo failed for ${trackId} (session ${sessionAttempt + 1}/${maxSessionAttempts}):`,
					ytdlErr
				);
				continue;
			}

			// On a flagged visitorData session every format returns 403, so probing 1 primary format
			// (2 on the very first attempt) lets us rotate to a clean session in ~300ms instead of stalling.
			const toCheck = sessionAttempt === 0 ? candidates.slice(0, 2) : candidates.slice(0, 1);
			for (const cand of toCheck) {
				const alive = await probeStreamUrl(cand.url, 2000);
				if (alive) {
					console.log(
						`[YouTubeMusicProvider] Got verified stream URL (${cand.label}, session ${sessionAttempt + 1}) for ${trackId} (${cand.mimeType})`
					);
					const proxyUrl = await getProxyUrl(cand.url);
					console.log(
						`[YouTubeMusicProvider] Returning proxy URL: ${proxyUrl.substring(0, 100)}...`
					);
					return proxyUrl;
				}
				console.warn(
					`[YouTubeMusicProvider] Stream probe rejected (${cand.label}, session ${sessionAttempt + 1}/${maxSessionAttempts}) for ${trackId}`
				);
			}
		}

		// Фолбэк: прямой Innertube IOS клиент (20.10.4)
		const iosStream = await this.fetchInnertubeIosAudioUrl(trackId, preferAltFormat);
		if (iosStream?.url) {
			const iosAlive = await probeStreamUrl(iosStream.url, 1500);
			if (iosAlive) {
				console.log(
					`[YouTubeMusicProvider] Got verified IOS fallback stream for ${trackId} (${iosStream.mimeType})`
				);
				const proxyUrl = await getProxyUrl(iosStream.url);
				console.log(`[YouTubeMusicProvider] Returning proxy URL: ${proxyUrl.substring(0, 100)}...`);
				return proxyUrl;
			}
		}

		throw new Error(`YouTube stream returned 403/unavailable for ${trackId}`);
	}

	private async performYouTubeSearch(
		query: string,
		searchType: SearchType
	): Promise<UnifiedTrack[]> {
		try {
			const searchResults = await this.ytdl.search(query, {
				limit: 40,
				type: searchType,
				signal: AbortSignal.timeout(5500),
			});

			const tracks: UnifiedTrack[] = [];
			const seenVideos = new Set<string>();

			for (const video of searchResults) {
				const videoId = video.id;
				if (!videoId || seenVideos.has(videoId)) continue;

				const duration = ('lengthSeconds' in video ? video.lengthSeconds : undefined) ?? 0;
				const maxDur =
					searchType === SearchType.Video ? 420 : (this.options.maxVideoDuration ?? 480);

				if (duration > maxDur) continue;
				if (searchType === SearchType.Video && duration > 0 && duration < 45) continue;

				const title = (video.title || 'Unknown Title').trim();
				const rawAuthor = (video.author?.name || 'Unknown Artist').trim();
				if (this.isNonMusicVideo(title, rawAuthor)) continue;
				const authors = rawAuthor.replace(/\s*-\s*Topic$/i, '').trim() || 'Unknown Artist';

				let thumbnail = video.thumbnails?.[0]?.url || video.author?.thumbnails?.[0]?.url;
				if (thumbnail && thumbnail.includes('googleusercontent.com')) {
					thumbnail = thumbnail.replace(/=w\d+-h\d+/, '=w544-h544-l90-rj');
				}

				const track: UnifiedTrack = {
					id: videoId,
					providerId: 'ytmusic',
					title,
					artists: [authors],
					duration,
					cover: thumbnail,
					sources: [
						{
							providerId: 'ytmusic',
							trackId: videoId,
							quality: 'audio',
						},
					],
				};

				seenVideos.add(videoId);
				tracks.push(track);

				if (tracks.length >= 40) break;
			}

			return tracks;
		} catch (error) {
			console.error('[YouTubeMusicProvider] Search failed:', error);
			return [];
		}
	}
}
