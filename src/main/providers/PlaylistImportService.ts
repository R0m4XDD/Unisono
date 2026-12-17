import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import type { UnifiedTrack } from '../../shared/types';
import type { ProviderRegistry } from './ProviderRegistry';

export interface ImportedUrlResult {
	kind: 'track' | 'playlist';
	source: 'youtube' | 'soundcloud' | 'spotify';
	name: string;
	cover?: string;
	tracks: UnifiedTrack[];
}

export interface ImportUrlProgressEvent {
	importId?: string;
	phase: 'fetching' | 'resolving' | 'saving' | 'done' | 'error';
	source: 'youtube' | 'soundcloud' | 'spotify';
	playlistName?: string;
	cover?: string;
	current: number;
	total: number;
	trackTitle?: string;
	message?: string;
}

export type ImportProgressCallback = (event: ImportUrlProgressEvent) => void;

const REQUEST_TIMEOUT_MS = 6000;
const SEARCH_RESOLVE_TIMEOUT_MS = 5500;
const MAX_YT_PLAYLIST_TRACKS = 50;
const MAX_SC_PLAYLIST_TRACKS = 50;
const MAX_SPOTIFY_PLAYLIST_TRACKS = 60;
const SPOTIFY_RESOLVE_BATCH_SIZE = 5;

const BROWSER_UA =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

type JsonObject = Record<string, unknown>;

function asRecord(value: unknown): JsonObject | null {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as JsonObject)
		: null;
}

function asArray(value: unknown): unknown[] {
	return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function asNumber(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function parseDurationText(raw: string): number {
	const cleaned = raw.trim();
	if (!cleaned) return 0;
	const parts = cleaned.split(':').map(part => Number.parseInt(part, 10));
	if (parts.some(n => !Number.isFinite(n) || n < 0)) return 0;
	if (parts.length === 2) return parts[0] * 60 + parts[1];
	if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
	return 0;
}

function upgradeGoogleThumbnail(url: string): string {
	if (!url) return '';
	if (url.includes('googleusercontent.com')) {
		return url.replace(/=w\d+-h\d+[^&]*/i, '=w544-h544-l90-rj');
	}
	return url;
}

function extractTokens(raw: string): string[] {
	return raw
		.toLowerCase()
		.replace(/ё/g, 'е')
		.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
		.split(/[^\p{L}\p{N}]+/u)
		.filter(t => t.length >= 2);
}

const VARIANT_RULES: Array<{ key: string; re: RegExp }> = [
	{ key: 'speedup', re: /\b(?:speed\s*up|sped\s*up|speedup|spedup|fast\s*version)\b|ускор/i },
	{ key: 'slowed', re: /\b(?:slowed|slow\s*down|reverb|slow\s*\+\s*reverb)\b|замедл/i },
	{ key: 'nightcore', re: /\b(?:nightcore|daycore|anti[-\s]?nightcore)\b/i },
	{ key: 'remix', re: /\b(?:remix|rmx|bootleg|flip|mashup|megamix|vip\s*mix)\b|ремикс/i },
	{ key: 'pitch', re: /\b(?:pitched|8d|16d|bass\s*boost(?:ed)?|chopped|screwed)\b/i },
	{ key: 'live', re: /\b(?:live|concert|unplugged|tiny\s*desk)\b|концерт|лайв/i },
	{
		key: 'cover',
		re: /\b(?:cover|tribute|karaoke|instrumental|acapella|a\s*capella)\b|кавер|минус|караоке/i,
	},
	{
		key: 'snippet',
		re: /\b(?:snippet|teaser|preview|demo|loop|1\s*hour|10\s*hours)\b|сниппет|тизер/i,
	},
];

const EXTRA_VERSION_RE = /\b(?:v\d+|edit|mix|version|ver\.?)\b/i;

function pickBestSearchMatch(
	candidates: UnifiedTrack[],
	targetTitle: string,
	targetArtist: string,
	targetDurationSec = 0
): UnifiedTrack | null {
	if (candidates.length === 0) return null;

	const titleTokens = extractTokens(targetTitle);
	const titleTokenSet = new Set(titleTokens);
	const artistTokens = extractTokens(targetArtist);
	const artistTokenSet = new Set(artistTokens);

	let best: UnifiedTrack = candidates[0];
	let bestScore = -Infinity;

	for (const candidate of candidates) {
		const candTitleTokens = extractTokens(candidate.title);
		const candTitleSet = new Set(candTitleTokens);
		const candAllSet = new Set(
			extractTokens(`${candidate.title} ${(candidate.artists ?? []).join(' ')}`)
		);

		const titleHits = titleTokens.filter(t => candTitleSet.has(t)).length;
		const titleRatio = titleTokens.length > 0 ? titleHits / titleTokens.length : 0.5;

		const artistHits = artistTokens.filter(t => candAllSet.has(t)).length;
		const artistRatio = artistTokens.length > 0 ? artistHits / artistTokens.length : 0.5;

		const hasDirectStream = candidate.sources.some(
			s => s.providerId === 'ytmusic' || s.providerId === 'soundcloud'
		);

		// Штраф за Speed Up / Slowed / Nightcore / Remix / Cover и т.п., если в оригинале их не было
		let variantScore = 0;
		for (const rule of VARIANT_RULES) {
			const targetHas = rule.re.test(targetTitle);
			const candHas = rule.re.test(candidate.title);
			if (!targetHas && candHas) {
				variantScore -= 90;
			} else if (targetHas && candHas) {
				variantScore += 25;
			} else if (targetHas && !candHas) {
				variantScore -= 25;
			}
		}

		// Штраф за лишние пометки вроде v2 / edit, если в оригинале их нет
		if (!EXTRA_VERSION_RE.test(targetTitle) && EXTRA_VERSION_RE.test(candidate.title)) {
			variantScore -= 25;
		}

		// Небольшой штраф за лишние слова в названии кандидата
		const extraTitleTokens = candTitleTokens.filter(
			t => !titleTokenSet.has(t) && !artistTokenSet.has(t)
		).length;
		const extraPenalty = Math.min(20, extraTitleTokens * 4);

		// Бонус/штраф по длительности (ускоренные и замедленные версии сильно расходятся по секундам)
		let durationScore = 0;
		if (targetDurationSec > 20 && candidate.duration > 20) {
			const diff = Math.abs(candidate.duration - targetDurationSec);
			if (diff <= 6) durationScore = 22;
			else if (diff <= 14) durationScore = 10;
			else if (diff >= 22) durationScore = -35;
		}

		const score =
			titleRatio * 60 +
			artistRatio * 35 +
			(hasDirectStream ? 15 : 0) +
			variantScore +
			durationScore -
			extraPenalty;

		if (score > bestScore) {
			bestScore = score;
			best = candidate;
		}
	}

	return best;
}

async function searchWithTimeout(
	registry: ProviderRegistry,
	query: string,
	timeoutMs = SEARCH_RESOLVE_TIMEOUT_MS
): Promise<UnifiedTrack[]> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		return await Promise.race([
			registry.searchAll(query, controller.signal),
			new Promise<UnifiedTrack[]>(resolve => setTimeout(() => resolve([]), timeoutMs)),
		]);
	} catch {
		return [];
	} finally {
		clearTimeout(timer);
	}
}

async function fetchText(
	url: string,
	init: RequestInit = {},
	timeoutMs = REQUEST_TIMEOUT_MS
): Promise<string | null> {
	try {
		const res = await fetch(url, {
			...init,
			signal: AbortSignal.timeout(timeoutMs),
		});
		if (!res.ok) return null;
		return await res.text();
	} catch {
		return null;
	}
}

async function fetchJson(
	url: string,
	init: RequestInit = {},
	timeoutMs = REQUEST_TIMEOUT_MS
): Promise<unknown> {
	try {
		const res = await fetch(url, {
			...init,
			signal: AbortSignal.timeout(timeoutMs),
		});
		if (!res.ok) return null;
		return (await res.json()) as unknown;
	} catch {
		return null;
	}
}

// ---------------------------------------------------------------------------
// YouTube / YouTube Music
// ---------------------------------------------------------------------------

function extractRunsText(container: unknown): string {
	const rec = asRecord(container);
	if (!rec) return '';
	const simpleText = asString(rec['simpleText']);
	if (simpleText) return simpleText;
	const runs = asArray(rec['runs']);
	return runs
		.map(r => asString(asRecord(r)?.['text']))
		.filter(Boolean)
		.join('')
		.trim();
}

function findFirstByKey(node: unknown, targetKey: string, depth = 0): unknown {
	if (depth > 16 || !node || typeof node !== 'object') return null;
	if (Array.isArray(node)) {
		for (const item of node) {
			const found = findFirstByKey(item, targetKey, depth + 1);
			if (found !== null) return found;
		}
		return null;
	}
	const rec = node as JsonObject;
	if (targetKey in rec) return rec[targetKey];
	for (const value of Object.values(rec)) {
		const found = findFirstByKey(value, targetKey, depth + 1);
		if (found !== null) return found;
	}
	return null;
}

function collectByKey(node: unknown, targetKey: string, out: JsonObject[], depth = 0): void {
	if (depth > 20 || !node || typeof node !== 'object' || out.length >= MAX_YT_PLAYLIST_TRACKS * 2) {
		return;
	}
	if (Array.isArray(node)) {
		for (const item of node) {
			collectByKey(item, targetKey, out, depth + 1);
		}
		return;
	}
	const rec = node as JsonObject;
	if (targetKey in rec) {
		const match = asRecord(rec[targetKey]);
		if (match) out.push(match);
	}
	for (const value of Object.values(rec)) {
		collectByKey(value, targetKey, out, depth + 1);
	}
}

function extractYtPlaylistCover(data: JsonObject): string | undefined {
	const headerCandidates = [
		findFirstByKey(data, 'musicDetailHeaderRenderer'),
		findFirstByKey(data, 'musicResponsiveHeaderRenderer'),
		findFirstByKey(data, 'playlistHeaderRenderer'),
		findFirstByKey(data, 'microformatDataRenderer'),
	];
	for (const header of headerCandidates) {
		const h = asRecord(header);
		if (!h) continue;
		const thumbs = asArray(
			asRecord(asRecord(h['thumbnail'])?.['croppedSquareThumbnailRenderer'])?.['thumbnail']
				? asRecord(
						asRecord(asRecord(h['thumbnail'])?.['croppedSquareThumbnailRenderer'])?.['thumbnail']
					)?.['thumbnails']
				: asRecord(asRecord(h['thumbnail'])?.['musicThumbnailRenderer'])?.['thumbnail']
					? asRecord(
							asRecord(asRecord(h['thumbnail'])?.['musicThumbnailRenderer'])?.['thumbnail']
						)?.['thumbnails']
					: asRecord(h['thumbnail'])?.['thumbnails']
		);
		const last = asRecord(thumbs[thumbs.length - 1]);
		const url = upgradeGoogleThumbnail(asString(last?.['url']));
		if (url) return url;
	}
	return undefined;
}

function extractYtPlaylistTitle(data: JsonObject): string {
	const headerCandidates = [
		findFirstByKey(data, 'musicDetailHeaderRenderer'),
		findFirstByKey(data, 'musicResponsiveHeaderRenderer'),
		findFirstByKey(data, 'playlistHeaderRenderer'),
	];
	for (const header of headerCandidates) {
		const title = extractRunsText(asRecord(header)?.['title']);
		if (title) return title;
	}
	const micro = asRecord(findFirstByKey(data, 'microformatDataRenderer'));
	const microTitle = asString(micro?.['title']);
	if (microTitle) {
		return microTitle.replace(/\s*-\s*YouTube Music$/i, '').trim();
	}
	return 'YouTube Playlist';
}

function parseYtResponsiveItem(item: JsonObject): UnifiedTrack | null {
	const playlistItemData = asRecord(item['playlistItemData']);
	let videoId = asString(playlistItemData?.['videoId']);

	if (!videoId) {
		const watchEndpoint = asRecord(findFirstByKey(item, 'watchEndpoint'));
		videoId = asString(watchEndpoint?.['videoId']);
	}
	if (!videoId) return null;

	const flexColumns = asArray(item['flexColumns']);
	const col0 = asRecord(asRecord(flexColumns[0])?.['musicResponsiveListItemFlexColumnRenderer']);
	const col1 = asRecord(asRecord(flexColumns[1])?.['musicResponsiveListItemFlexColumnRenderer']);

	const title = extractRunsText(col0?.['text']);
	if (!title) return null;

	const artistRuns = asArray(asRecord(col1?.['text'])?.['runs']);
	const artists: string[] = [];
	for (const runRaw of artistRuns) {
		const run = asRecord(runRaw);
		const text = asString(run?.['text']);
		if (!text) continue;
		if (text === '•' || text === '·') break;
		if (text === ',' || text === '&' || text === 'x') continue;
		const cleaned = text.replace(/\s*-\s*Topic$/i, '').trim();
		if (cleaned && !/^\d+:\d+$/.test(cleaned) && !/\bviews?\b|\bplays?\b/i.test(cleaned)) {
			artists.push(cleaned);
		}
	}

	const fixedColumns = asArray(item['fixedColumns']);
	const fixedCol0 = asRecord(
		asRecord(fixedColumns[0])?.['musicResponsiveListItemFixedColumnRenderer']
	);
	const durationText = extractRunsText(fixedCol0?.['text']);
	const duration = parseDurationText(durationText);

	const thumbnails = asArray(
		asRecord(asRecord(asRecord(item['thumbnail'])?.['musicThumbnailRenderer'])?.['thumbnail'])?.[
			'thumbnails'
		]
	);
	const lastThumb = asRecord(thumbnails[thumbnails.length - 1]);
	const cover =
		upgradeGoogleThumbnail(asString(lastThumb?.['url'])) ||
		`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

	return {
		id: videoId,
		providerId: 'ytmusic',
		title,
		artists: artists.length > 0 ? artists : ['Unknown Artist'],
		duration,
		cover,
		sources: [{ providerId: 'ytmusic', trackId: videoId, quality: 'audio' }],
	};
}

function parseYtPlaylistVideoRenderer(item: JsonObject): UnifiedTrack | null {
	const videoId = asString(item['videoId']);
	if (!videoId) return null;
	const title = extractRunsText(item['title']);
	if (!title) return null;
	const artistRaw = extractRunsText(item['shortBylineText']);
	const artist = artistRaw.replace(/\s*-\s*Topic$/i, '').trim() || 'Unknown Artist';
	const lengthSecStr = asString(item['lengthSeconds']);
	const duration = lengthSecStr
		? Number.parseInt(lengthSecStr, 10) || 0
		: parseDurationText(extractRunsText(item['lengthText']));
	const thumbnails = asArray(asRecord(item['thumbnail'])?.['thumbnails']);
	const lastThumb = asRecord(thumbnails[thumbnails.length - 1]);
	const cover =
		upgradeGoogleThumbnail(asString(lastThumb?.['url'])) ||
		`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

	return {
		id: videoId,
		providerId: 'ytmusic',
		title,
		artists: [artist],
		duration,
		cover,
		sources: [{ providerId: 'ytmusic', trackId: videoId, quality: 'audio' }],
	};
}

async function importYouTubePlaylist(
	listId: string,
	onProgress?: ImportProgressCallback
): Promise<ImportedUrlResult | null> {
	onProgress?.({
		phase: 'fetching',
		source: 'youtube',
		current: 0,
		total: 0,
		message: 'Загружаем плейлист YouTube...',
	});
	const browseId = listId.startsWith('VL') ? listId : `VL${listId}`;
	const raw = await fetchJson('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			'User-Agent': BROWSER_UA,
			Origin: 'https://music.youtube.com',
			Referer: 'https://music.youtube.com/',
		},
		body: JSON.stringify({
			context: {
				client: {
					clientName: 'WEB_REMIX',
					clientVersion: '1.20241120.01.00',
					hl: 'en',
					gl: 'US',
				},
			},
			browseId,
		}),
	});

	const data = asRecord(raw);
	if (!data) return null;

	const responsiveItems: JsonObject[] = [];
	collectByKey(data, 'musicResponsiveListItemRenderer', responsiveItems);

	const tracks: UnifiedTrack[] = [];
	const seen = new Set<string>();

	for (const item of responsiveItems) {
		const track = parseYtResponsiveItem(item);
		if (!track || seen.has(track.id)) continue;
		seen.add(track.id);
		tracks.push(track);
		if (tracks.length >= MAX_YT_PLAYLIST_TRACKS) break;
	}

	if (tracks.length === 0) {
		const fallbackItems: JsonObject[] = [];
		collectByKey(data, 'playlistVideoRenderer', fallbackItems);
		for (const item of fallbackItems) {
			const track = parseYtPlaylistVideoRenderer(item);
			if (!track || seen.has(track.id)) continue;
			seen.add(track.id);
			tracks.push(track);
			if (tracks.length >= MAX_YT_PLAYLIST_TRACKS) break;
		}
	}

	if (tracks.length === 0) return null;

	const playlistName = extractYtPlaylistTitle(data);
	const cover = extractYtPlaylistCover(data) || tracks.find(t => t.cover)?.cover;
	onProgress?.({
		phase: 'resolving',
		source: 'youtube',
		playlistName,
		cover,
		current: tracks.length,
		total: tracks.length,
	});
	return {
		kind: 'playlist',
		source: 'youtube',
		name: playlistName,
		cover,
		tracks,
	};
}

function extractYouTubeVideoId(url: URL): string {
	const host = url.hostname.toLowerCase();
	if (host === 'youtu.be') {
		return url.pathname.replace(/^\/+/, '').split('/')[0] ?? '';
	}
	const vParam = url.searchParams.get('v');
	if (vParam) return vParam.trim();

	const pathMatch = url.pathname.match(/^\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]{6,})/);
	return pathMatch?.[1] ?? '';
}

async function importYouTubeTrack(videoId: string): Promise<ImportedUrlResult | null> {
	if (!videoId) return null;
	const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
	const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;
	const raw = await fetchJson(oembedUrl, {
		headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
	});
	const data = asRecord(raw);
	if (!data) return null;

	const title = asString(data['title']);
	if (!title) return null;
	const rawAuthor = asString(data['author_name']);
	const artist = rawAuthor.replace(/\s*-\s*Topic$/i, '').trim() || 'Unknown Artist';
	const cover =
		asString(data['thumbnail_url']) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

	const track: UnifiedTrack = {
		id: videoId,
		providerId: 'ytmusic',
		title,
		artists: [artist],
		duration: 0,
		cover,
		sources: [{ providerId: 'ytmusic', trackId: videoId, quality: 'audio' }],
	};

	return {
		kind: 'track',
		source: 'youtube',
		name: title,
		tracks: [track],
	};
}

// ---------------------------------------------------------------------------
// Spotify
// ---------------------------------------------------------------------------

function parseNextDataFromHtml(html: string): JsonObject | null {
	const match = html.match(/<script\s+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
	if (!match?.[1]) return null;
	try {
		return asRecord(JSON.parse(match[1]) as unknown);
	} catch {
		return null;
	}
}

function getSpotifyEmbedEntity(nextData: JsonObject): JsonObject | null {
	const props = asRecord(nextData['props']);
	const pageProps = asRecord(props?.['pageProps']);
	const state = asRecord(pageProps?.['state']);
	const data = asRecord(state?.['data']);
	return asRecord(data?.['entity']);
}

function pickLargestImageUrl(sourcesRaw: unknown): string | undefined {
	const list = asArray(sourcesRaw);
	let bestUrl = '';
	let bestW = -1;
	for (const itemRaw of list) {
		const item = asRecord(itemRaw);
		const url = asString(item?.['url']);
		if (!url) continue;
		const w = asNumber(item?.['width']);
		if (w >= bestW) {
			bestW = w;
			bestUrl = url;
		}
	}
	return bestUrl || undefined;
}

function extractSpotifyCoverFromEmbed(entity: JsonObject, html: string): string | undefined {
	const coverArt = asRecord(entity['coverArt']);
	const fromCoverArt = pickLargestImageUrl(coverArt?.['sources']);
	if (fromCoverArt) return fromCoverArt;

	const visualIdentity = asRecord(entity['visualIdentity']);
	const fromVisual = pickLargestImageUrl(visualIdentity?.['image']);
	if (fromVisual) return fromVisual;

	const fromImages = pickLargestImageUrl(entity['images']);
	if (fromImages) return fromImages;

	const ogMatch =
		html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
		html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
	if (ogMatch?.[1]) return ogMatch[1].trim();

	return undefined;
}

async function importSpotifyPlaylist(
	playlistId: string,
	registry: ProviderRegistry,
	onProgress?: ImportProgressCallback,
	collectionKind: 'playlist' | 'album' = 'playlist'
): Promise<ImportedUrlResult | null> {
	onProgress?.({
		phase: 'fetching',
		source: 'spotify',
		current: 0,
		total: 0,
		message: 'Читаем плейлист Spotify...',
	});

	const canonicalUrl = `https://open.spotify.com/${collectionKind}/${playlistId}`;
	const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(canonicalUrl)}`;

	const [html, oembedRaw] = await Promise.all([
		fetchText(`https://open.spotify.com/embed/${collectionKind}/${playlistId}`, {
			headers: {
				'User-Agent': BROWSER_UA,
				Accept: 'text/html,application/xhtml+xml',
			},
		}),
		fetchJson(oembedUrl, {
			headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
		}),
	]);
	if (!html) return null;

	const nextData = parseNextDataFromHtml(html);
	if (!nextData) return null;

	const entity = getSpotifyEmbedEntity(nextData);
	if (!entity) return null;

	const oembed = asRecord(oembedRaw);
	const playlistName =
		asString(entity['name']) || asString(oembed?.['title']) || 'Spotify Playlist';
	const spotifyCover =
		extractSpotifyCoverFromEmbed(entity, html) || asString(oembed?.['thumbnail_url']) || undefined;

	const rawTrackList = asArray(entity['trackList']);
	if (rawTrackList.length === 0) return null;

	const items: Array<{ title: string; artist: string; durationSec: number }> = [];
	for (const entryRaw of rawTrackList) {
		const entry = asRecord(entryRaw);
		const title = asString(entry?.['title']);
		const subtitle = asString(entry?.['subtitle']);
		if (!title) continue;
		const durationMs = asNumber(entry?.['duration']);
		const durationSec = durationMs > 1000 ? Math.round(durationMs / 1000) : Math.round(durationMs);
		items.push({ title, artist: subtitle, durationSec });
		if (items.length >= MAX_SPOTIFY_PLAYLIST_TRACKS) break;
	}

	if (items.length === 0) return null;

	onProgress?.({
		phase: 'resolving',
		source: 'spotify',
		playlistName,
		cover: spotifyCover,
		current: 0,
		total: items.length,
		message: `Найдено треков: ${items.length}`,
	});

	const tracks: UnifiedTrack[] = [];
	const seenIds = new Set<string>();
	let processedCount = 0;

	for (let i = 0; i < items.length; i += SPOTIFY_RESOLVE_BATCH_SIZE) {
		const batch = items.slice(i, i + SPOTIFY_RESOLVE_BATCH_SIZE);
		const settled = await Promise.all(
			batch.map(async item => {
				const query = item.artist ? `${item.artist} - ${item.title}` : item.title;
				const results = await searchWithTimeout(registry, query);
				const best = pickBestSearchMatch(results, item.title, item.artist, item.durationSec);
				processedCount += 1;
				onProgress?.({
					phase: 'resolving',
					source: 'spotify',
					playlistName,
					cover: spotifyCover,
					current: processedCount,
					total: items.length,
					trackTitle: item.artist ? `${item.artist} — ${item.title}` : item.title,
				});
				return best;
			})
		);

		for (const resolved of settled) {
			if (!resolved || seenIds.has(resolved.id)) continue;
			seenIds.add(resolved.id);
			tracks.push(resolved);
		}
	}

	if (tracks.length === 0) return null;

	return {
		kind: 'playlist',
		source: 'spotify',
		name: playlistName,
		cover: spotifyCover || tracks.find(t => t.cover)?.cover,
		tracks,
	};
}

async function importSpotifyTrack(
	trackId: string,
	registry: ProviderRegistry
): Promise<ImportedUrlResult | null> {
	const canonicalUrl = `https://open.spotify.com/track/${trackId}`;
	const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(canonicalUrl)}`;

	const [oembedRaw, embedHtml] = await Promise.all([
		fetchJson(oembedUrl, {
			headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
		}),
		fetchText(`https://open.spotify.com/embed/track/${trackId}`, {
			headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html,application/xhtml+xml' },
		}),
	]);

	const oembed = asRecord(oembedRaw);
	let title = asString(oembed?.['title']);
	let artist = asString(oembed?.['author_name']);

	if (embedHtml) {
		const nextData = parseNextDataFromHtml(embedHtml);
		const entity = nextData ? getSpotifyEmbedEntity(nextData) : null;
		if (entity) {
			if (!title) title = asString(entity['name']) || asString(entity['title']);
			if (!artist) {
				const entityArtists = asArray(entity['artists'])
					.map(a => asString(asRecord(a)?.['name']))
					.filter(Boolean);
				if (entityArtists.length > 0) {
					artist = entityArtists.join(', ');
				} else {
					artist = asString(entity['subtitle']);
				}
			}
		}
	}

	if (!title) return null;

	const query = artist ? `${artist} - ${title}` : title;
	const results = await searchWithTimeout(registry, query);
	const best = pickBestSearchMatch(results, title, artist);
	if (!best) return null;

	return {
		kind: 'track',
		source: 'spotify',
		name: best.title,
		tracks: [best],
	};
}

// ---------------------------------------------------------------------------
// SoundCloud
// ---------------------------------------------------------------------------

function readCachedSoundCloudClientId(): string | null {
	try {
		const cachePath = path.join(app.getPath('userData'), 'soundcloud-client-id.json');
		if (!fs.existsSync(cachePath)) return null;
		const parsed = asRecord(JSON.parse(fs.readFileSync(cachePath, 'utf-8')) as unknown);
		const clientId = asString(parsed?.['clientId']);
		const expiresAt = asNumber(parsed?.['expiresAt']);
		if (clientId && expiresAt > Date.now()) {
			return clientId;
		}
		return null;
	} catch {
		return null;
	}
}

function mapSoundCloudTrack(item: JsonObject): UnifiedTrack | null {
	const idNum = asNumber(item['id']);
	const idStr = idNum > 0 ? String(idNum) : asString(item['id']);
	const title = asString(item['title']);
	if (!idStr || !title) return null;
	if (item['streamable'] === false) return null;

	const user = asRecord(item['user']);
	const artist = asString(user?.['username']) || 'Unknown Artist';
	const duration = Math.floor(asNumber(item['duration']) / 1000);
	const artwork = asString(item['artwork_url']);
	const avatar = asString(user?.['avatar_url']);
	const cover = artwork ? artwork.replace('-large', '-t500x500') : avatar || undefined;

	return {
		id: idStr,
		providerId: 'soundcloud',
		title,
		artists: [artist],
		album: '',
		duration,
		cover,
		sources: [
			{
				providerId: 'soundcloud',
				trackId: idStr,
				quality: 'high',
			},
		],
	};
}

async function importSoundCloudViaResolve(
	rawUrl: string,
	clientId: string,
	onProgress?: ImportProgressCallback
): Promise<ImportedUrlResult | null> {
	const resolveUrl = `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(rawUrl)}&client_id=${encodeURIComponent(clientId)}`;
	const resolvedRaw = await fetchJson(resolveUrl, {
		headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
	});
	const resolved = asRecord(resolvedRaw);
	if (!resolved) return null;

	const kind = asString(resolved['kind']);
	if (kind === 'track') {
		const track = mapSoundCloudTrack(resolved);
		if (!track) return null;
		return {
			kind: 'track',
			source: 'soundcloud',
			name: track.title,
			tracks: [track],
		};
	}

	if (kind === 'playlist') {
		const playlistName = asString(resolved['title']) || 'SoundCloud Playlist';
		const rawTracks = asArray(resolved['tracks']);
		const tracks: UnifiedTrack[] = [];
		const stubIds: string[] = [];

		for (const itemRaw of rawTracks) {
			if (tracks.length + stubIds.length >= MAX_SC_PLAYLIST_TRACKS) break;
			const item = asRecord(itemRaw);
			if (!item) continue;
			const mapped = mapSoundCloudTrack(item);
			if (mapped) {
				tracks.push(mapped);
			} else {
				const idNum = asNumber(item['id']);
				if (idNum > 0) stubIds.push(String(idNum));
			}
		}

		if (stubIds.length > 0) {
			const batchUrl = `https://api-v2.soundcloud.com/tracks?ids=${encodeURIComponent(stubIds.join(','))}&client_id=${encodeURIComponent(clientId)}`;
			const hydratedRaw = await fetchJson(batchUrl, {
				headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
			});
			for (const entryRaw of asArray(hydratedRaw)) {
				const entry = asRecord(entryRaw);
				if (!entry) continue;
				const mapped = mapSoundCloudTrack(entry);
				if (mapped) tracks.push(mapped);
				if (tracks.length >= MAX_SC_PLAYLIST_TRACKS) break;
			}
		}

		if (tracks.length === 0) return null;
		const rawArt = asString(resolved['artwork_url']);
		const scCover =
			(rawArt ? rawArt.replace('-large', '-t500x500') : undefined) ||
			tracks.find(t => t.cover)?.cover;
		onProgress?.({
			phase: 'resolving',
			source: 'soundcloud',
			playlistName,
			cover: scCover,
			current: tracks.length,
			total: tracks.length,
		});
		return {
			kind: 'playlist',
			source: 'soundcloud',
			name: playlistName,
			cover: scCover,
			tracks,
		};
	}

	return null;
}

async function importSoundCloudUrl(
	rawUrl: string,
	registry: ProviderRegistry,
	onProgress?: ImportProgressCallback
): Promise<ImportedUrlResult | null> {
	const cachedClientId = readCachedSoundCloudClientId();
	if (cachedClientId) {
		const resolved = await importSoundCloudViaResolve(rawUrl, cachedClientId, onProgress);
		if (resolved) return resolved;
	}

	const oembedUrl = `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(rawUrl)}`;
	const oembedRaw = await fetchJson(oembedUrl, {
		headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
	});
	const oembed = asRecord(oembedRaw);
	if (!oembed) return null;

	const rawTitle = asString(oembed['title']);
	const author = asString(oembed['author_name']);
	if (!rawTitle) return null;

	let cleanTitle = rawTitle;
	if (author) {
		const suffix = ` by ${author}`;
		if (cleanTitle.toLowerCase().endsWith(suffix.toLowerCase())) {
			cleanTitle = cleanTitle.slice(0, -suffix.length).trim();
		}
	}

	const query = author ? `${author} - ${cleanTitle}` : cleanTitle;
	const results = await searchWithTimeout(registry, query);
	const best = pickBestSearchMatch(results, cleanTitle, author);
	if (!best) return null;

	return {
		kind: 'track',
		source: 'soundcloud',
		name: best.title,
		tracks: [best],
	};
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

export async function importMusicUrl(
	rawUrl: string,
	registry: ProviderRegistry,
	onProgress?: ImportProgressCallback
): Promise<ImportedUrlResult | null> {
	try {
		const trimmed = rawUrl.trim();
		if (!trimmed) return null;

		let parsed: URL;
		try {
			parsed = new URL(trimmed);
		} catch {
			return null;
		}
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
			return null;
		}

		const host = parsed.hostname.toLowerCase();

		// 1. YouTube / YouTube Music
		if (
			host === 'youtube.com' ||
			host === 'www.youtube.com' ||
			host === 'm.youtube.com' ||
			host === 'music.youtube.com' ||
			host === 'youtu.be'
		) {
			const listId = parsed.searchParams.get('list')?.trim() ?? '';
			const videoId = extractYouTubeVideoId(parsed);

			if (listId) {
				const playlistResult = await importYouTubePlaylist(listId, onProgress);
				if (playlistResult) return playlistResult;
			}
			if (videoId) {
				return await importYouTubeTrack(videoId);
			}
			return null;
		}

		// 2. Spotify
		if (host === 'open.spotify.com' || host === 'play.spotify.com') {
			const collectionMatch = parsed.pathname.match(
				/^(?:\/intl-[a-z-]+)?\/(playlist|album)\/([a-zA-Z0-9]+)/i
			);
			if (collectionMatch?.[1] && collectionMatch?.[2]) {
				const colKind = collectionMatch[1].toLowerCase() === 'album' ? 'album' : 'playlist';
				return await importSpotifyPlaylist(collectionMatch[2], registry, onProgress, colKind);
			}

			const trackMatch = parsed.pathname.match(/^(?:\/intl-[a-z-]+)?\/track\/([a-zA-Z0-9]+)/i);
			if (trackMatch?.[1]) {
				return await importSpotifyTrack(trackMatch[1], registry);
			}
			return null;
		}

		// 3. SoundCloud
		if (
			host === 'soundcloud.com' ||
			host === 'www.soundcloud.com' ||
			host === 'm.soundcloud.com' ||
			host === 'on.soundcloud.com'
		) {
			return await importSoundCloudUrl(trimmed, registry, onProgress);
		}

		return null;
	} catch (error) {
		console.warn('[PlaylistImportService] Failed to import URL:', error);
		return null;
	}
}
