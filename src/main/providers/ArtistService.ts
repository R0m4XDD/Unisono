import { app, net } from 'electron';
import fs from 'fs';
import path from 'path';
import { UnifiedTrack, TrackSource } from '../../shared/types';
import type { ProviderRegistry } from './ProviderRegistry';

export interface ArtistAlbum {
	id: string;
	title: string;
	cover?: string;
	releaseDate?: string;
	recordType?: string;
	trackCount?: number;
	source?: 'apple' | 'deezer' | 'tracks';
}

export interface AlbumDetails {
	id: string;
	title: string;
	artist: string;
	cover?: string;
	releaseDate?: string;
	recordType?: string;
	source: 'apple' | 'deezer' | 'tracks';
	tracks: UnifiedTrack[];
	totalDurationSec: number;
}

export interface RelatedArtist {
	name: string;
	picture?: string;
	fans?: number;
}

export interface ArtistProfile {
	name: string;
	picture?: string;
	fans?: number;
	albumCount?: number;
	verified?: boolean;
	topTracks: UnifiedTrack[];
	allTracks: UnifiedTrack[];
	albums: ArtistAlbum[];
	relatedArtists: RelatedArtist[];
	sources: string[];
	totalDurationSec: number;
}

interface DeezerArtist {
	id: number;
	name: string;
	picture_xl?: string;
	picture_big?: string;
	picture_medium?: string;
	nb_album?: number;
	nb_fan?: number;
}

interface DeezerTrackItem {
	id: number;
	title: string;
	duration?: number;
	rank?: number;
	artist?: { name?: string };
	album?: {
		id?: number;
		title?: string;
		cover_big?: string;
		cover_medium?: string;
	};
}

interface DeezerAlbumItem {
	id: number;
	title: string;
	cover_big?: string;
	cover_medium?: string;
	release_date?: string;
	record_type?: string;
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const profileCache = new Map<string, { data: ArtistProfile; ts: number }>();

function normalizeStr(s: string): string {
	return s
		.toLowerCase()
		.replace(/ё/g, 'е')
		.replace(/[^\p{L}\p{N}\s]/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function normalizeTitleKey(raw: string): string {
	return normalizeStr(
		raw
			.replace(
				/\s*[([][^)\]]*(?:official|audio|video|lyric|mv|clip|visualizer|remaster|explicit|clean|single|prod\.?|feat\.?|ft\.?)[^)\]]*[)\]]/gi,
				' '
			)
			.replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, '')
	);
}

function stripArtistPrefixFromTitle(raw: string, targetNorm?: string): string {
	const trimmed = raw.trim();
	const targetCompact = (targetNorm || '').replace(/\s+/g, '');
	if (!targetNorm) return trimmed;

	// Strip leading "Artist - Track" or "CoArtist & Artist - Track"
	const dashMatch = trimmed.match(/^([^\-—–|]{2,70})\s*[\-—–|]\s+(.+)$/);
	if (dashMatch?.[1] && dashMatch?.[2]) {
		const leftParts = dashMatch[1]
			.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bx\b|\+)\s*/i)
			.map(p => normalizeStr(p))
			.filter(Boolean);
		const leftNorm = normalizeStr(dashMatch[1]);
		if (
			leftNorm === targetNorm ||
			leftNorm.replace(/\s+/g, '') === targetCompact ||
			leftParts.some(p => p === targetNorm || p.replace(/\s+/g, '') === targetCompact)
		) {
			return dashMatch[2].trim();
		}
	}

	// Strip trailing "Track - Artist"
	const tailMatch = trimmed.match(/^(.+?)\s*[\-—–|]\s+([^\-—–|]{2,45})$/);
	if (tailMatch?.[1] && tailMatch?.[2]) {
		const rightNorm = normalizeStr(tailMatch[2]);
		if (rightNorm === targetNorm || rightNorm.replace(/\s+/g, '') === targetCompact) {
			return tailMatch[1].trim();
		}
	}

	return trimmed;
}

function normalizeArtistTitleKey(raw: string, targetNorm?: string): string {
	const stripped = stripArtistPrefixFromTitle(raw, targetNorm);
	return normalizeTitleKey(stripped);
}

function normalizeAlbumKey(raw: string): string {
	return normalizeStr(
		cleanReleaseTitle(raw)
			.replace(
				/\s*[([][^)\]]*(?:feat\.?|ft\.?|single|ep|deluxe|explicit|clean|remaster)[^)\]]*[)\]]/gi,
				' '
			)
			.replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, '')
	);
}

const UNOFFICIAL_VARIANT_RE =
	/(?<![\p{L}\p{N}])(?:slowed|reverb|реверб|замедлен\p{L}*|ускорен\p{L}*|speed\s*up|sped\s*up|speedup|nightcore|найткор|night\s*core|8d|16d|loop|1\s*hour|10\s*hours|remix|ремикс|rmx|mashup|мэшап|bootleg|bass\s*boost\p{L}*|chopped|screwed|pitched|cover|кавер|guitar|на\s+гитаре|на\s+гітарі|piano|пианино|acoustic|акустик\p{L}*|unplugged|live|лайв|концерт|concert|выступление|karaoke|караоке|instrumental|инструментал|минус|minus|без\s+слов|no\s+vocals|acapella|акапелла|type\s*beat|snippet|сниппет|отрывок|тизер|teaser|demo|демо|tik\s*tok|reupload|перезалив)(?![\p{L}\p{N}])/iu;

function isUnofficialVariantTitle(raw: string): boolean {
	return UNOFFICIAL_VARIANT_RE.test(raw);
}

function isTrackDurationCompatible(a?: number, b?: number): boolean {
	if (!a || !b || a <= 0 || b <= 0) return true;
	const minDur = Math.min(a, b);
	const maxDur = Math.max(a, b);
	if (maxDur >= 75 && minDur < maxDur * 0.68) return false;
	return Math.abs(a - b) <= 25;
}

async function fetchJson<T>(url: string, timeoutMs = 5000): Promise<T | null> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const res = await net.fetch(url, {
			headers: { Accept: 'application/json' },
			signal: controller.signal,
		});
		if (!res.ok) return null;
		return (await res.json()) as T;
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}

function isPlaceholderPicture(url?: string): boolean {
	if (!url) return true;
	const lower = url.toLowerCase();
	return (
		lower.includes('dzcdn.net/images/artist/') ||
		lower.includes('/images/artist//') ||
		lower.includes('d41d8cd98f00b204e9800998ecf8427e') ||
		lower.includes('default_avatar') ||
		lower.includes('avatar_default') ||
		lower.includes('default-user') ||
		lower.includes('no-avatar') ||
		lower.includes('placeholder') ||
		lower.includes('avatars-000000000000') ||
		lower.includes('apple-music') ||
		lower.includes('apple_music') ||
		lower.includes('/assets/meta/')
	);
}

function cleanPicture(url?: string): string | undefined {
	return isPlaceholderPicture(url) ? undefined : url;
}

function isVariousOrCompilationArtist(name?: string): boolean {
	if (!name) return false;
	return /^(?:various\s+artists?|разные\s+исполнители|сборник|compilation)$/i.test(name.trim());
}

function matchesTargetArtistName(
	rawArtistName: string | undefined,
	targetNorm: string,
	targetCompact: string
): boolean {
	if (!rawArtistName || isVariousOrCompilationArtist(rawArtistName)) return false;
	const parts = rawArtistName
		.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bx\b)\s*/i)
		.map(p => normalizeStr(p))
		.filter(Boolean);
	return parts.some(p => p === targetNorm || p.replace(/\s+/g, '') === targetCompact);
}

function trackBelongsToArtist(track: UnifiedTrack, targetNorm: string): boolean {
	if (!targetNorm) return true;
	const targetCompact = targetNorm.replace(/\s+/g, '');

	const artistMatch = (track.artists || []).some(a => {
		const n = normalizeStr(a);
		if (!n) return false;
		const nCompact = n.replace(/\s+/g, '');
		if (n === targetNorm || nCompact === targetCompact) return true;
		// Совпадение по отдельным исполнителям внутри строки (feat / & / ,)
		return a
			.split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b/i)
			.map(part => normalizeStr(part))
			.some(part => part === targetNorm || part.replace(/\s+/g, '') === targetCompact);
	});
	if (artistMatch) return true;

	// В названии трека допускаем только формат "Artist - Track" или "feat. Artist"
	const dashMatch = track.title.match(/^([^\-—–|]{2,45})\s*[\-—–]\s+.+/);
	if (dashMatch?.[1]) {
		const leftNorm = normalizeStr(dashMatch[1]);
		if (leftNorm === targetNorm || leftNorm.replace(/\s+/g, '') === targetCompact) return true;
	}
	const featMatch = track.title.match(/(?:feat\.?|ft\.?|featuring)\s+([^)\]]+)/i);
	if (featMatch?.[1]) {
		const featNorm = normalizeStr(featMatch[1]);
		if (featNorm.includes(targetNorm)) return true;
	}
	return false;
}

function mergeSources(a?: TrackSource[], b?: TrackSource[]): TrackSource[] {
	const out: TrackSource[] = [];
	const seen = new Set<string>();
	for (const src of [...(a ?? []), ...(b ?? [])]) {
		const id = src.trackId || src.providerTrackId || '';
		const key = `${src.providerId}:${id}`;
		if (!seen.has(key)) {
			seen.add(key);
			out.push(src);
		}
	}
	return out;
}

function pickBetterCover(a?: string, b?: string): string | undefined {
	if (a && a.length > 0) return a;
	return b;
}

function parseAudienceNumber(raw: string): number {
	let s = raw.trim().replace(/\u00a0/g, ' ');
	if (/млрд/i.test(s)) s = s.replace(/млрд\.?/gi, 'b');
	if (/т[ыи]с/i.test(s)) s = s.replace(/т[ыи]с\.?/gi, 'k');
	if (/млн/i.test(s)) s = s.replace(/млн\.?/gi, 'm');

	const unitMatch = s.match(/([kKmMbB])$/);
	const unit = unitMatch ? unitMatch[1].toLowerCase() : '';
	let numPart = unit ? s.slice(0, -1).trim() : s;

	if (unit) {
		numPart = numPart.replace(/\s+/g, '').replace(',', '.');
	} else if (/^\d{1,3}(?:[,.\s]\d{3})+$/.test(numPart)) {
		// Разделители тысяч: "2,645" или "2 645" или "1.250.000"
		numPart = numPart.replace(/[,\.\s]/g, '');
	} else {
		numPart = numPart.replace(/\s+/g, '').replace(',', '.');
	}

	const num = parseFloat(numPart);
	if (!Number.isFinite(num) || num <= 0) return 0;
	if (unit === 'b') return Math.round(num * 1_000_000_000);
	if (unit === 'm') return Math.round(num * 1_000_000);
	if (unit === 'k') return Math.round(num * 1_000);
	return Math.round(num);
}

async function fetchLastFmListeners(artistName: string): Promise<number> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 3500);
	try {
		const slug = encodeURIComponent(artistName.trim()).replace(/%20/g, '+');
		const res = await net.fetch(`https://www.last.fm/music/${slug}`, {
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
				Accept: 'text/html',
			},
			signal: controller.signal,
		});
		if (!res.ok) return 0;
		const html = await res.text();

		// <abbr class="intabbr js-abbreviated-counter" title="12,345">12.3K</abbr>
		const abbrMatch = html.match(/header-metadata-tnew-display[\s\S]{0,250}?title="([\d,\.\s]+)"/i);
		if (abbrMatch?.[1]) {
			const n = parseAudienceNumber(abbrMatch[1]);
			if (n > 0 && n < 500_000_000) return n;
		}
		const metaMatch = html.match(/(\d[\d\s,.]*\s*(?:[kKmM])?)\s+listeners/i);
		if (metaMatch?.[1]) {
			const n = parseAudienceNumber(metaMatch[1]);
			if (n > 0 && n < 500_000_000) return n;
		}
		return 0;
	} catch {
		return 0;
	} finally {
		clearTimeout(timer);
	}
}

async function fetchWebListeners(artistName: string): Promise<number> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 3500);
	try {
		const q = encodeURIComponent(`site:open.spotify.com/artist "${artistName}"`);
		const res = await net.fetch(`https://html.duckduckgo.com/html/?q=${q}`, {
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
				Accept: 'text/html',
			},
			signal: controller.signal,
		});
		if (!res.ok) return 0;
		const html = await res.text();
		const re =
			/(\d[\d\s,.]*\s*(?:[kKmM]|тыс\.?|млн\.?)?)\s*(?:monthly listeners|listeners|слушателей(?:\s+за\s+месяц)?)/gi;
		let best = 0;
		let m: RegExpExecArray | null;
		while ((m = re.exec(html)) !== null) {
			const parsed = parseAudienceNumber(m[1]);
			if (parsed > best && parsed < 500_000_000) {
				best = parsed;
			}
		}
		return best;
	} catch {
		return 0;
	} finally {
		clearTimeout(timer);
	}
}

async function fetchExtraAudienceCount(artistName: string): Promise<number> {
	const [lfm, web] = await Promise.all([
		fetchLastFmListeners(artistName),
		fetchWebListeners(artistName),
	]);
	return Math.max(lfm, web);
}

const CYRILLIC_RE = /[а-яёіїєґ]/i;
const CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

interface ItunesArtistLookup {
	artistId?: number;
	artistName?: string;
	artistLinkUrl?: string;
}

interface ItunesSongItem {
	wrapperType?: string;
	kind?: string;
	artistId?: number;
	trackId?: number;
	trackName?: string;
	artistName?: string;
	artistLinkUrl?: string;
	collectionId?: number;
	collectionName?: string;
	collectionArtistName?: string;
	artworkUrl100?: string;
	trackTimeMillis?: number;
	releaseDate?: string;
}

interface ItunesAlbumItem {
	wrapperType?: string;
	collectionType?: string;
	collectionId?: number;
	collectionName?: string;
	artistName?: string;
	artworkUrl100?: string;
	trackCount?: number;
	releaseDate?: string;
}

function classifyRecordType(title: string, trackCount?: number): 'album' | 'ep' | 'single' {
	const t = title.toLowerCase();
	if (/\bep\b|[-–—(\[\s]ep[\)\]\s]?$/i.test(t)) return 'ep';
	if (/\bsingle\b|-\s*single$/i.test(t)) return 'single';
	if (typeof trackCount === 'number') {
		if (trackCount >= 7) return 'album';
		if (trackCount >= 3) return 'ep';
		return 'single';
	}
	return 'single';
}

function cleanReleaseTitle(title: string): string {
	return title.replace(/\s*[-–—]\s*(Single|EP)$/i, '').trim() || title;
}

async function fetchAppleMusicArtistAvatar(artistLinkUrl?: string): Promise<string | undefined> {
	if (!artistLinkUrl || !artistLinkUrl.startsWith('https://music.apple.com/')) return undefined;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 4500);
	try {
		const res = await net.fetch(artistLinkUrl, {
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
				Accept: 'text/html,application/xhtml+xml',
			},
			signal: controller.signal,
		});
		if (!res.ok) return undefined;
		const html = await res.text();

		// Берём портрет ТОЛЬКО из главного мета-тега страницы артиста (og:image / twitter:image),
		// чтобы никогда не цеплять чужие фото из карусели «Похожие артисты» внизу страницы.
		const metaMatch =
			html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
			html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) ||
			html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
		const url = metaMatch?.[1]?.trim();
		if (!url || isPlaceholderPicture(url)) return undefined;
		// Принимаем только реальный загруженный портрет артиста (AMCArtistImages).
		// Если на Apple Music у артиста нет портрета (og:image — обложка релиза), возвращаем undefined,
		// чтобы сработал приоритет №2 (официальный портрет канала на YouTube Music).
		if (!/AMCArtistImages/i.test(url)) return undefined;
		const basePortrait = url.replace(/\/\d+x\d+[a-z]*\.(?:jpg|jpeg|png|webp)$/i, '');
		return `${basePortrait}/600x600cc.jpg`;
	} catch {
		return undefined;
	} finally {
		clearTimeout(timer);
	}
}

interface YouTubeMusicArtistMeta {
	picture?: string;
	subscribers?: number;
	topSongPlays?: Record<string, number>;
}

const YTM_PLAY_COUNT_RE =
	/(\d[\d\s\u00a0,.]*(?:\s*(?:[kKmMbB]|т[ыи]с\.?|млн\.?|млрд\.?))?)\s*(?:відтворен\p{L}*|прослуховуван\p{L}*|прослушиван\p{L}*|просмотр\p{L}*|перегляд\p{L}*|plays?|views?)/iu;

interface YtmFlexColumn {
	musicResponsiveListItemFlexColumnRenderer?: {
		text?: { runs?: Array<{ text?: string }> };
	};
}

interface YtmListItemRenderer {
	flexColumns?: YtmFlexColumn[];
}

interface YtmShelfRenderer {
	contents?: Array<{ musicResponsiveListItemRenderer?: YtmListItemRenderer }>;
	bottomEndpoint?: {
		browseEndpoint?: {
			browseId?: string;
			params?: string;
		};
	};
}

function parseYtmPlayCountFromColumns(cols: string[]): number {
	// Skip column 0 (track title) so titles containing numbers are never misread as play counts
	for (let i = 1; i < cols.length; i++) {
		const segments = cols[i].split('•');
		for (const seg of segments) {
			const m = seg.match(YTM_PLAY_COUNT_RE);
			if (m?.[1]) {
				const count = parseAudienceNumber(m[1]);
				if (count >= 100) return count;
			}
		}
	}
	return 0;
}

function collectYtmListItemPlays(
	item: YtmListItemRenderer | undefined,
	out: Record<string, number>
): void {
	if (!item?.flexColumns || item.flexColumns.length < 2) return;
	const cols = item.flexColumns.map(fc =>
		(fc.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [])
			.map(r => r.text || '')
			.join('')
			.trim()
	);
	const rawTitle = cols[0];
	if (!rawTitle) return;
	const playCount = parseYtmPlayCountFromColumns(cols);
	if (playCount < 100) return;
	const key = normalizeTitleKey(rawTitle);
	if (!key) return;
	if (!out[key] || playCount > out[key]) {
		out[key] = playCount;
	}
}

function extractSongPlaysFromYtmTree(
	node: unknown,
	out: Record<string, number>,
	shelves?: YtmShelfRenderer[]
): void {
	if (!node || typeof node !== 'object') return;
	if (Array.isArray(node)) {
		for (const entry of node) {
			extractSongPlaysFromYtmTree(entry, out, shelves);
		}
		return;
	}

	const rec = node as Record<string, unknown>;
	if (rec.musicShelfRenderer && typeof rec.musicShelfRenderer === 'object') {
		const shelf = rec.musicShelfRenderer as YtmShelfRenderer;
		if (shelves) shelves.push(shelf);
		for (const entry of shelf.contents ?? []) {
			collectYtmListItemPlays(entry.musicResponsiveListItemRenderer, out);
		}
	}
	if (
		rec.musicResponsiveListItemRenderer &&
		typeof rec.musicResponsiveListItemRenderer === 'object'
	) {
		collectYtmListItemPlays(rec.musicResponsiveListItemRenderer as YtmListItemRenderer, out);
	}

	for (const val of Object.values(rec)) {
		if (val && typeof val === 'object') {
			extractSongPlaysFromYtmTree(val, out, shelves);
		}
	}
}

const YTM_CLIENT_CONTEXT = {
	client: {
		clientName: 'WEB_REMIX',
		clientVersion: '1.20241001.01.00',
		hl: 'uk',
		gl: 'UA',
	},
};

async function searchYouTubeMusicChannelIds(query: string, signal: AbortSignal): Promise<string[]> {
	const res = await net.fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			'User-Agent':
				'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
		},
		body: JSON.stringify({ context: YTM_CLIENT_CONTEXT, query }),
		signal,
	});
	if (!res.ok) return [];
	const text = await res.text();
	const ids = new Set<string>();
	const re = /"browseId":"(UC[a-zA-Z0-9_-]{22})"/g;
	let m: RegExpExecArray | null;
	while ((m = re.exec(text)) !== null) {
		ids.add(m[1]);
		if (ids.size >= 4) break;
	}
	return [...ids];
}

async function inspectYouTubeMusicChannel(
	browseId: string,
	targetNorm: string,
	targetCompact: string,
	signal: AbortSignal
): Promise<YouTubeMusicArtistMeta | null> {
	const res = await net.fetch('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			'User-Agent':
				'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
		},
		body: JSON.stringify({ context: YTM_CLIENT_CONTEXT, browseId }),
		signal,
	});
	if (!res.ok) return null;
	const json = (await res.json()) as {
		header?: {
			musicImmersiveHeaderRenderer?: {
				title?: { runs?: Array<{ text?: string }> };
				subscriptionButton?: {
					subscribeButtonRenderer?: {
						subscriberCountText?: { runs?: Array<{ text?: string }> };
					};
				};
				thumbnail?: {
					musicThumbnailRenderer?: {
						thumbnail?: { thumbnails?: Array<{ url?: string }> };
					};
				};
			};
			musicVisualHeaderRenderer?: {
				title?: { runs?: Array<{ text?: string }> };
				subscriptionButton?: {
					subscribeButtonRenderer?: {
						subscriberCountText?: { runs?: Array<{ text?: string }> };
					};
				};
				thumbnail?: {
					musicThumbnailRenderer?: {
						thumbnail?: { thumbnails?: Array<{ url?: string }> };
					};
				};
			};
		};
		contents?: unknown;
	};

	const header =
		json.header?.musicImmersiveHeaderRenderer || json.header?.musicVisualHeaderRenderer;
	const rawTitle = header?.title?.runs?.[0]?.text?.trim() || '';
	if (!rawTitle) return null;

	const titleNorm = normalizeStr(rawTitle);
	const titleCompact = titleNorm.replace(/\s+/g, '');
	if (titleNorm !== targetNorm && titleCompact !== targetCompact) {
		return null;
	}

	const thumbs = header?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
	const rawThumb = thumbs[thumbs.length - 1]?.url;
	let picture: string | undefined;
	if (rawThumb && !isPlaceholderPicture(rawThumb)) {
		picture = rawThumb.replace(/=w\d+-h\d+[^"'\s]*$/i, '=w600-h600-p-l90-rj');
	}

	const subText =
		header?.subscriptionButton?.subscribeButtonRenderer?.subscriberCountText?.runs?.[0]?.text || '';
	const subscribers = subText ? parseAudienceNumber(subText) : 0;

	const topSongPlays: Record<string, number> = {};
	const shelves: YtmShelfRenderer[] = [];
	extractSongPlaysFromYtmTree(json.contents, topSongPlays, shelves);

	// Optional follow-up: expand the "Top songs" shelf playlist to get play counts for up to ~50 songs
	const songsEndpoint = shelves
		.map(s => s.bottomEndpoint?.browseEndpoint)
		.find(ep => Boolean(ep?.browseId));
	if (songsEndpoint?.browseId && !signal.aborted) {
		try {
			const expandedRes = await net.fetch(
				'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
				{
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						'User-Agent':
							'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
					},
					body: JSON.stringify({
						context: YTM_CLIENT_CONTEXT,
						browseId: songsEndpoint.browseId,
						...(songsEndpoint.params ? { params: songsEndpoint.params } : {}),
					}),
					signal,
				}
			);
			if (expandedRes.ok) {
				const expandedJson = (await expandedRes.json()) as { contents?: unknown };
				extractSongPlaysFromYtmTree(expandedJson.contents, topSongPlays);
			}
		} catch {
			// Keep the initial shelf's topSongPlays if the optional expansion fails or times out
		}
	}

	return {
		picture,
		subscribers: subscribers > 0 ? subscribers : undefined,
		topSongPlays: Object.keys(topSongPlays).length > 0 ? topSongPlays : undefined,
	};
}

async function fetchYouTubeMusicArtistMeta(
	artistName: string,
	sampleTrack?: string
): Promise<YouTubeMusicArtistMeta> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 7000);
	try {
		const targetNorm = normalizeStr(artistName);
		const targetCompact = targetNorm.replace(/\s+/g, '');
		if (!targetNorm) return {};

		const queries: string[] = [];
		if (sampleTrack) queries.push(`${artistName} ${sampleTrack}`);
		queries.push(artistName);

		const triedIds = new Set<string>();
		for (const q of queries) {
			const ids = await searchYouTubeMusicChannelIds(q, controller.signal);
			const freshIds = ids.filter(id => !triedIds.has(id)).slice(0, 3);
			if (freshIds.length === 0) continue;
			for (const id of freshIds) triedIds.add(id);

			const inspected = await Promise.all(
				freshIds.map(id =>
					inspectYouTubeMusicChannel(id, targetNorm, targetCompact, controller.signal).catch(
						() => null
					)
				)
			);
			const matchedWithPlaysAndPic = inspected.find(
				item => item && item.picture && item.topSongPlays
			);
			if (matchedWithPlaysAndPic) return matchedWithPlaysAndPic;
			const matchedWithPic = inspected.find(item => item && item.picture);
			if (matchedWithPic) return matchedWithPic;
			const matchedWithPlays = inspected.find(item => item && item.topSongPlays);
			if (matchedWithPlays) return matchedWithPlays;
			const matchedAny = inspected.find(item => item !== null);
			if (matchedAny) return matchedAny;
		}
		return {};
	} catch {
		return {};
	} finally {
		clearTimeout(timer);
	}
}

async function fetchItunesUaCatalog(artistName: string): Promise<{
	tracks: UnifiedTrack[];
	albums: ArtistAlbum[];
	isCyrillicCatalog: boolean;
	artistLinkUrl?: string;
	artistId?: number;
}> {
	try {
		const targetNorm = normalizeStr(artistName);
		const targetCompact = targetNorm.replace(/\s+/g, '');
		const [searchData, topSongsData] = await Promise.all([
			fetchJson<{ results?: ItunesArtistLookup[] }>(
				`https://itunes.apple.com/search?term=${encodeURIComponent(artistName)}&country=UA&media=music&entity=musicArtist&limit=10`,
				4500
			),
			fetchJson<{ results?: ItunesSongItem[] }>(
				`https://itunes.apple.com/search?term=${encodeURIComponent(artistName)}&country=UA&media=music&entity=song&limit=15`,
				4500
			),
		]);

		// Count how many top popular songs for this query belong to each iTunes artistId
		const topSongHitsByArtistId = new Map<number, number>();
		for (const s of topSongsData?.results ?? []) {
			if (s.wrapperType !== 'track' || s.kind !== 'song' || !s.artistId) continue;
			if (!matchesTargetArtistName(s.artistName, targetNorm, targetCompact)) continue;
			topSongHitsByArtistId.set(s.artistId, (topSongHitsByArtistId.get(s.artistId) ?? 0) + 1);
		}

		const matchingArtists = (searchData?.results ?? [])
			.filter(a => {
				if (!a.artistId || !a.artistName) return false;
				const n = normalizeStr(a.artistName);
				return n === targetNorm || n.replace(/\s+/g, '') === targetCompact;
			})
			.slice(0, 6);

		if (matchingArtists.length === 0) {
			return { tracks: [], albums: [], isCyrillicCatalog: false };
		}

		const lookups = await Promise.all(
			matchingArtists.map((artist, rankIndex) =>
				fetchJson<{ results?: ItunesSongItem[] }>(
					`https://itunes.apple.com/lookup?id=${artist.artistId!}&entity=song&country=UA&limit=50`,
					4500
				).then(res => ({
					res,
					artistId: artist.artistId!,
					artistLinkUrl: artist.artistLinkUrl,
					rankIndex,
				}))
			)
		);

		let bestSongs: ItunesSongItem[] = [];
		let bestScore = -Infinity;
		let bestIsCyrillic = false;
		let bestArtistLinkUrl: string | undefined;
		let bestArtistId: number | undefined;

		for (const { res, artistId, artistLinkUrl, rankIndex } of lookups) {
			const songs = (res?.results ?? []).filter(
				item =>
					item.wrapperType === 'track' && item.kind === 'song' && item.trackId && item.trackName
			);
			const artistMeta = (res?.results ?? []).find(item => item.wrapperType === 'artist');
			const resolvedLinkUrl = artistMeta?.artistLinkUrl || artistLinkUrl;
			if (songs.length === 0) continue;

			let cyrCount = 0;
			for (const s of songs) {
				if (CYRILLIC_RE.test(s.trackName || '')) cyrCount++;
			}

			const cyrRatio = cyrCount / songs.length;
			const isCyr = cyrCount >= 2 || (cyrCount >= 1 && cyrRatio >= 0.4);
			const topHits = topSongHitsByArtistId.get(artistId) ?? 0;

			// Rank by REAL Apple Music popularity (top-song dominance + search rank + catalog size).
			// Never penalize Japanese/Korean/global artists with Latin stage names (Ado, Eve, YOASOBI, etc.),
			// and keep regional Cyrillic bonus strictly as a gentle tiebreaker between similarly obscure homonyms.
			const rankBonus = Math.max(0, 6 - rankIndex) * 14;
			const score =
				topHits * 40 + rankBonus + Math.min(songs.length, 40) + (isCyr && topHits === 0 ? 12 : 0);
			if (score > bestScore) {
				bestScore = score;
				bestSongs = songs;
				bestIsCyrillic = isCyr;
				bestArtistLinkUrl = resolvedLinkUrl;
				bestArtistId = artistId;
			}
		}

		// Отдельно загружаем официальную дискографию (альбомы, EP, синглы) по artistId
		const albumsLookup = bestArtistId
			? await fetchJson<{ results?: ItunesAlbumItem[] }>(
					`https://itunes.apple.com/lookup?id=${bestArtistId}&entity=album&country=UA&limit=50`,
					4500
				)
			: null;

		const tracks: UnifiedTrack[] = [];
		const albumsMap = new Map<string, ArtistAlbum>();

		// Вычисляем самый ранний год кириллических релизов, чтобы отсечь старые чужие фиты однофамильцев
		// (например, Snowgoons — Kraftwerk (2010) или Hammer of The Last Two — Sounds of our time (2006))
		const cyrReleaseYears: number[] = [];
		if (bestIsCyrillic) {
			for (const al of albumsLookup?.results ?? []) {
				if (
					al.wrapperType === 'collection' &&
					al.collectionName &&
					CYRILLIC_RE.test(al.collectionName) &&
					al.releaseDate
				) {
					const yr = Number(al.releaseDate.slice(0, 4));
					if (Number.isFinite(yr) && yr > 1990) cyrReleaseYears.push(yr);
				}
			}
			for (const s of bestSongs) {
				if (s.trackName && CYRILLIC_RE.test(s.trackName) && s.releaseDate) {
					const yr = Number(s.releaseDate.slice(0, 4));
					if (Number.isFinite(yr) && yr > 1990) cyrReleaseYears.push(yr);
				}
			}
		}
		const earliestCyrYear = cyrReleaseYears.length > 0 ? Math.min(...cyrReleaseYears) : 0;

		for (const al of albumsLookup?.results ?? []) {
			if (al.wrapperType !== 'collection' || !al.collectionId || !al.collectionName) continue;
			if (al.collectionType && /compilation/i.test(al.collectionType)) continue;
			// Отсекаем чужие сборники и альбомы других артистов (например, Snowgoons / The Last Two / Various Artists)
			if (!matchesTargetArtistName(al.artistName, targetNorm, targetCompact)) continue;
			if (bestIsCyrillic && !CYRILLIC_RE.test(al.collectionName) && earliestCyrYear > 0) {
				const yr = al.releaseDate ? Number(al.releaseDate.slice(0, 4)) : 0;
				if (yr > 0 && yr < earliestCyrYear - 4) continue;
			}
			const cleanTitle = cleanReleaseTitle(al.collectionName);
			const alKey = normalizeAlbumKey(cleanTitle);
			if (!alKey || albumsMap.has(alKey)) continue;
			albumsMap.set(alKey, {
				id: String(al.collectionId),
				title: cleanTitle,
				cover: al.artworkUrl100?.replace('100x100bb', '600x600bb'),
				releaseDate: al.releaseDate ? al.releaseDate.slice(0, 10) : undefined,
				recordType: classifyRecordType(al.collectionName, al.trackCount),
				trackCount: al.trackCount,
				source: 'apple',
			});
		}

		for (const item of bestSongs) {
			// Отсекаем чужие треки, где артист попал только в чужой [feat. ...] на альбоме другого исполнителя
			// (например, Snowgoons — Kraftwerk 2010, Hammer of The Last Two — Sounds of our time 2006)
			if (!matchesTargetArtistName(item.artistName, targetNorm, targetCompact)) continue;
			if (bestIsCyrillic && !CYRILLIC_RE.test(item.trackName || '') && earliestCyrYear > 0) {
				const yr = item.releaseDate ? Number(item.releaseDate.slice(0, 4)) : 0;
				if (yr > 0 && yr < earliestCyrYear - 4) continue;
			}

			const trackId = String(item.trackId!);
			const duration = Math.floor((item.trackTimeMillis ?? 0) / 1000);
			const cover = item.artworkUrl100?.replace('100x100bb', '600x600bb');
			const artists = item.artistName
				? item.artistName.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b)\s*/i).filter(Boolean)
				: [artistName];

			tracks.push({
				id: `sp_${trackId}`,
				providerId: 'spotify',
				title: item.trackName!,
				artists,
				album: item.collectionName ? cleanReleaseTitle(item.collectionName) : undefined,
				duration,
				cover,
				sources: [{ providerId: 'spotify', trackId, quality: 'high' }],
			});

			// Добавляем альбом из песни только если это не сборник Various Artists и не альбом другого артиста
			const colArtistOk =
				!item.collectionArtistName ||
				matchesTargetArtistName(item.collectionArtistName, targetNorm, targetCompact);
			if (item.collectionName && colArtistOk) {
				const cleanTitle = cleanReleaseTitle(item.collectionName);
				const alKey = normalizeAlbumKey(cleanTitle);
				const yr = item.releaseDate ? Number(item.releaseDate.slice(0, 4)) : 0;
				const tooOldForeign =
					bestIsCyrillic &&
					!CYRILLIC_RE.test(cleanTitle) &&
					earliestCyrYear > 0 &&
					yr > 0 &&
					yr < earliestCyrYear - 4;
				if (alKey && !tooOldForeign && !albumsMap.has(alKey)) {
					albumsMap.set(alKey, {
						id: String(item.collectionId || alKey),
						title: cleanTitle,
						cover,
						releaseDate: item.releaseDate ? item.releaseDate.slice(0, 10) : undefined,
						recordType: classifyRecordType(item.collectionName),
						source: item.collectionId ? 'apple' : 'tracks',
					});
				}
			}
		}

		return {
			tracks,
			albums: [...albumsMap.values()],
			isCyrillicCatalog: bestIsCyrillic,
			artistLinkUrl: bestArtistLinkUrl,
			artistId: bestArtistId,
		};
	} catch {
		return { tracks: [], albums: [], isCyrillicCatalog: false };
	}
}

async function fetchSpotifyListenersWithTrack(
	artistName: string,
	sampleTrack: string
): Promise<number> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 3500);
	try {
		const q = encodeURIComponent(`site:open.spotify.com/artist "${artistName}" "${sampleTrack}"`);
		const res = await net.fetch(`https://html.duckduckgo.com/html/?q=${q}`, {
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
				Accept: 'text/html',
			},
			signal: controller.signal,
		});
		if (!res.ok) return 0;
		const html = await res.text();
		const re =
			/(\d[\d\s,.]*\s*(?:[kKmM]|тыс\.?|млн\.?)?)\s*(?:monthly listeners|listeners|слушателей(?:\s+за\s+месяц)?)/gi;
		let best = 0;
		let m: RegExpExecArray | null;
		while ((m = re.exec(html)) !== null) {
			const parsed = parseAudienceNumber(m[1]);
			if (parsed > best && parsed < 500_000_000) best = parsed;
		}
		return best;
	} catch {
		return 0;
	} finally {
		clearTimeout(timer);
	}
}

export async function getArtistProfile(
	artistName: string,
	registry: ProviderRegistry
): Promise<ArtistProfile> {
	const cleanName = artistName.trim();
	const cacheKey = normalizeStr(cleanName);

	const cached = profileCache.get(cacheKey);
	if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
		return cached.data;
	}

	// 1. Run Deezer artist search, iTunes UA catalog, ProviderRegistry searchAll & SoundCloud in parallel
	const [dzSearch, itunesCatalog, searchResults, extraAudienceRaw, scArtists] = await Promise.all([
		fetchJson<{ data?: DeezerArtist[] }>(
			`https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanName)}&limit=10`,
			5000
		),
		fetchItunesUaCatalog(cleanName),
		registry.searchAll(cleanName).catch(() => [] as UnifiedTrack[]),
		fetchExtraAudienceCount(cleanName),
		searchSoundCloudArtists(cleanName).catch(() => [] as ArtistSearchResult[]),
	]);

	const scMatch = scArtists.find(a => {
		const n = normalizeStr(a.name);
		return n === cacheKey || n.replace(/\s+/g, '') === cacheKey.replace(/\s+/g, '');
	});
	const extraAudience = Math.max(extraAudienceRaw, scMatch?.fans ?? 0);

	const itunesTitleKeys = new Set<string>(
		itunesCatalog.tracks.map(t => normalizeTitleKey(t.title)).filter(Boolean)
	);

	// Pick best matching Deezer artist by popularity & catalog overlap (never punish CJK/global artists!)
	const dzCandidates = dzSearch?.data || [];
	const cacheCompact = cacheKey.replace(/\s+/g, '');
	const exactDzCandidates = dzCandidates.filter(cand => {
		const candNorm = normalizeStr(cand.name);
		return candNorm === cacheKey || candNorm.replace(/\s+/g, '') === cacheCompact;
	});

	let dzArtist: DeezerArtist | null = null;
	let preloadedDzTop: DeezerTrackItem[] | null = null;

	if (
		exactDzCandidates.length > 1 ||
		(exactDzCandidates.length === 1 && itunesCatalog.isCyrillicCatalog)
	) {
		const inspected = await Promise.all(
			exactDzCandidates.slice(0, 4).map(async cand => {
				const topRes = await fetchJson<{ data?: DeezerTrackItem[] }>(
					`https://api.deezer.com/artist/${cand.id}/top?limit=25`,
					4500
				);
				const items = topRes?.data ?? [];
				let overlap = 0;
				let cyrCount = 0;
				for (const item of items) {
					const tk = normalizeTitleKey(item.title || '');
					if (tk && itunesTitleKeys.has(tk)) overlap++;
					if (CYRILLIC_RE.test(item.title || '')) cyrCount++;
				}
				return { cand, items, overlap, cyrCount };
			})
		);

		let bestDz: (typeof inspected)[number] | null = null;
		let bestDzScore = -Infinity;
		for (const entry of inspected) {
			const fanScore = Math.log10((entry.cand.nb_fan ?? 0) + 1) * 20;
			const score =
				entry.overlap * 50 + fanScore + (itunesCatalog.isCyrillicCatalog ? entry.cyrCount * 8 : 0);
			if (score > bestDzScore) {
				bestDzScore = score;
				bestDz = entry;
			}
		}

		// Skip foreign obscure homonym ONLY if iTunes confirmed a Cyrillic artist AND Deezer candidate has no overlap, no Cyrillic tracks, and low fan count (< 500)
		const isTinyUnrelatedForeignHomonym =
			bestDz &&
			itunesCatalog.isCyrillicCatalog &&
			bestDz.overlap === 0 &&
			bestDz.cyrCount === 0 &&
			(bestDz.cand.nb_fan ?? 0) < 500;
		if (bestDz && !isTinyUnrelatedForeignHomonym) {
			dzArtist = bestDz.cand;
			preloadedDzTop = bestDz.items;
		}
	} else if (exactDzCandidates.length === 1) {
		dzArtist = exactDzCandidates[0];
	} else {
		// Sort fuzzy fallback by fan count so famous artists win over tiny no-names
		const fuzzyMatches = dzCandidates
			.filter(cand => {
				const candNorm = normalizeStr(cand.name);
				return candNorm.includes(cacheKey) || cacheKey.includes(candNorm);
			})
			.sort((a, b) => (b.nb_fan ?? 0) - (a.nb_fan ?? 0));
		dzArtist = fuzzyMatches[0] ?? null;
	}

	// 2. If Deezer artist found, fetch full details, top tracks, albums & related in parallel
	let dzTopTracks: UnifiedTrack[] = [];
	const dzRankByKey = new Map<string, number>();
	let albums: ArtistAlbum[] = [];
	let relatedArtists: RelatedArtist[] = [];
	let fans: number | undefined;
	let albumCount: number | undefined;
	let resolvedName = cleanName;

	if (dzArtist) {
		resolvedName = dzArtist.name || cleanName;
		fans = dzArtist.nb_fan;
		albumCount = dzArtist.nb_album;

		const [fullArtist, topRes, albumsRes, relatedRes] = await Promise.all([
			fetchJson<DeezerArtist>(`https://api.deezer.com/artist/${dzArtist.id}`, 4500),
			preloadedDzTop
				? Promise.resolve({ data: preloadedDzTop })
				: fetchJson<{ data?: DeezerTrackItem[] }>(
						`https://api.deezer.com/artist/${dzArtist.id}/top?limit=25`,
						5000
					),
			fetchJson<{ data?: DeezerAlbumItem[] }>(
				`https://api.deezer.com/artist/${dzArtist.id}/albums?limit=20`,
				5000
			),
			fetchJson<{ data?: DeezerArtist[] }>(
				`https://api.deezer.com/artist/${dzArtist.id}/related?limit=8`,
				4500
			),
		]);

		if (fullArtist) {
			fans = fullArtist.nb_fan ?? fans;
			albumCount = fullArtist.nb_album ?? albumCount;
		}

		for (const item of topRes?.data || []) {
			if (typeof item.rank === 'number' && item.rank > 0) {
				const k = normalizeArtistTitleKey(item.title || '', normalizeStr(resolvedName));
				if (k && item.rank > (dzRankByKey.get(k) ?? 0)) {
					dzRankByKey.set(k, item.rank);
				}
			}
		}

		dzTopTracks = (topRes?.data || []).map(item => ({
			id: `deezer:${item.id}`,
			providerId: 'deezer',
			title: item.title,
			artists: [item.artist?.name || resolvedName],
			album: item.album?.title,
			duration: item.duration || 0,
			cover: item.album?.cover_big || item.album?.cover_medium,
			sources: [
				{
					providerId: 'deezer',
					trackId: String(item.id),
				},
			],
		}));

		const seenAlbumTitles = new Set<string>();
		albums = (albumsRes?.data || [])
			.filter(al => {
				if (al.record_type && /compile|compilation/i.test(al.record_type)) return false;
				const k = normalizeAlbumKey(al.title);
				if (!k || seenAlbumTitles.has(k)) return false;
				seenAlbumTitles.add(k);
				return true;
			})
			.map(al => ({
				id: String(al.id),
				title: cleanReleaseTitle(al.title),
				cover: al.cover_big || al.cover_medium,
				releaseDate: al.release_date,
				recordType: al.record_type,
				source: 'deezer' as const,
			}));

		relatedArtists = (relatedRes?.data || []).map(rel => ({
			name: rel.name,
			fans: rel.nb_fan,
		}));
	}

	// 3. Объединённый подтверждённый каталог (Deezer + iTunes UA) и отсев однофамильцев
	const targetNorm = normalizeStr(resolvedName);
	const targetCompactMain = targetNorm.replace(/\s+/g, '');
	const dzKnownTitles = new Set<string>(
		dzTopTracks.map(t => normalizeArtistTitleKey(t.title, targetNorm)).filter(Boolean)
	);

	// Объединённый подтверждённый каталог (Deezer + iTunes UA)
	const catalogTracks: UnifiedTrack[] = [...dzTopTracks];
	const catalogTitles = new Set<string>(dzKnownTitles);
	const catalogTitleHasVariant = new Set<string>(
		[...dzTopTracks, ...itunesCatalog.tracks]
			.filter(t => isUnofficialVariantTitle(t.title))
			.map(t => normalizeArtistTitleKey(t.title, targetNorm))
	);
	for (const itTrack of itunesCatalog.tracks) {
		const k = normalizeArtistTitleKey(itTrack.title, targetNorm);
		if (!k) continue;
		if (!catalogTitles.has(k)) {
			catalogTitles.add(k);
			catalogTracks.push(itTrack);
		}
	}

	// Определяем языковой профиль артиста по подтверждённому каталогу
	const cyrCatalogCount = catalogTracks.filter(t => CYRILLIC_RE.test(t.title)).length;
	const cjkCatalogCount = catalogTracks.filter(t => CJK_RE.test(t.title)).length;
	const isCyrillicArtist =
		catalogTracks.length >= 2 && cyrCatalogCount / catalogTracks.length >= 0.45;
	const hasCatalog = catalogTracks.length >= 3;

	const onlineTracks = searchResults.filter(t => {
		const hasOnline = (t.sources ?? []).some(s => s.providerId !== 'local');
		if (!hasOnline || !trackBelongsToArtist(t, targetNorm)) return false;

		const tk = normalizeArtistTitleKey(t.title, targetNorm);
		// Отсекаем неофициальные версии (nightcore / slowed / reverb / instrumental / concert / snippet / cover)
		// если сам артист не выпускал такую версию в официальном каталоге
		if (isUnofficialVariantTitle(t.title) && (!tk || !catalogTitleHasVariant.has(tk))) {
			return false;
		}

		// Если трек есть в официальном каталоге — всегда берём (он добавит YT/SC стрим!)
		if (tk && catalogTitles.has(tk)) return true;

		// Если у глобального/зарубежного артиста есть подтверждённый каталог БЕЗ единого кириллического трека (например, Ado, FLOW, Eve),
		// то случайные кириллические треки русскоязычных однофамильцев (вроде «Радио рейв» на 120 прослушиваний) вне каталога — всегда коллизия имён
		if (hasCatalog && cyrCatalogCount === 0 && CYRILLIC_RE.test(t.title)) {
			return false;
		}

		// Если в каталоге нет иероглифов и артист кириллический — чужие CJK треки отсекаем
		// (но никогда не выкидываем треки с прямым совпадением имени артиста у глобальных/японских звёзд вроде Ado!)
		if (
			isCyrillicArtist &&
			cjkCatalogCount === 0 &&
			(CJK_RE.test(t.title) || t.artists.some(a => CJK_RE.test(a)))
		) {
			return false;
		}

		// Если артист кириллический (UA/RU сцена) с латинским ником (например, red eye),
		// отсекаем чужие англоязычные/японские треки однофамильцев вне подтверждённого каталога (включая SoundCloud!)
		if (isCyrillicArtist && !CYRILLIC_RE.test(t.title)) {
			if (hasCatalog) return false;
			const isYouTubeOnly = (t.sources ?? []).every(s => s.providerId === 'ytmusic');
			if (isYouTubeOnly) return false;
		}

		return true;
	});

	// Map of normalized titleKey -> UnifiedTrack for strict deduplication while merging playable sources
	const byTitle = new Map<string, UnifiedTrack>();

	const isDirectArtistUpload = (t: UnifiedTrack): boolean =>
		(t.artists || []).some(a => matchesTargetArtistName(a, targetNorm, targetCompactMain));

	for (const track of onlineTracks) {
		const key = normalizeArtistTitleKey(track.title, targetNorm);
		if (!key) continue;
		const cleanedTitle = stripArtistPrefixFromTitle(track.title, targetNorm);
		const normalizedTrack: UnifiedTrack = {
			...track,
			title: cleanedTitle || track.title,
			artists: isDirectArtistUpload(track) ? track.artists : [resolvedName],
			sources: [...(track.sources ?? [])],
		};

		const existing = byTitle.get(key);
		if (!existing) {
			byTitle.set(key, normalizedTrack);
		} else {
			const incomingDirect = isDirectArtistUpload(track);
			const existingDirect = isDirectArtistUpload(existing);
			const durationOk = isTrackDurationCompatible(existing.duration, track.duration);

			if (incomingDirect && !existingDirect) {
				// Official artist upload replaces fan reupload as primary metadata
				byTitle.set(key, {
					...normalizedTrack,
					cover: pickBetterCover(normalizedTrack.cover, existing.cover),
					album: normalizedTrack.album || existing.album,
					sources: durationOk
						? mergeSources(normalizedTrack.sources, existing.sources)
						: normalizedTrack.sources,
				});
			} else if (durationOk) {
				existing.sources = mergeSources(existing.sources, track.sources);
				existing.cover = pickBetterCover(existing.cover, track.cover);
				if (!existing.duration && track.duration) existing.duration = track.duration;
				if (!existing.album && track.album) existing.album = track.album;
			}
		}
	}

	// Build ordered topTracks: подтверждённый каталог (iTunes UA + Deezer) обогащённый YT/SC стримами
	const topTracks: UnifiedTrack[] = [];
	const topKeys = new Set<string>();

	const orderedCatalog =
		itunesCatalog.tracks.length > dzTopTracks.length
			? [...itunesCatalog.tracks, ...dzTopTracks]
			: [...dzTopTracks, ...itunesCatalog.tracks];

	for (const catTrack of orderedCatalog) {
		const key = normalizeArtistTitleKey(catTrack.title, targetNorm);
		if (!key || topKeys.has(key)) continue;
		topKeys.add(key);

		const matched = byTitle.get(key);
		if (matched && isTrackDurationCompatible(catTrack.duration, matched.duration)) {
			const merged: UnifiedTrack = {
				...matched,
				title: catTrack.title || matched.title,
				artists: catTrack.artists?.length ? catTrack.artists : matched.artists,
				cover: pickBetterCover(catTrack.cover, matched.cover),
				album: catTrack.album || matched.album,
				duration: catTrack.duration || matched.duration,
				sources: mergeSources(matched.sources, catTrack.sources),
			};
			byTitle.set(key, merged);
			topTracks.push(merged);
		} else {
			byTitle.set(key, catTrack);
			topTracks.push(catTrack);
		}
	}

	// Добираем из проверенных onlineTracks (например, эксклюзивы SoundCloud) — только прямые релизы артиста
	for (const [key, track] of byTitle.entries()) {
		if (topTracks.length >= 10) break;
		if (!topKeys.has(key)) {
			topKeys.add(key);
			topTracks.push(track);
		}
	}

	const allTracks: UnifiedTrack[] = [...topTracks];
	const allKeys = new Set<string>(topKeys);
	for (const [key, track] of byTitle.entries()) {
		if (!allKeys.has(key)) {
			allKeys.add(key);
			allTracks.push(track);
		}
	}

	// Если iTunes UA подтвердил кириллического артиста, отфильтровываем из Deezer старые/чужие некириллические сборники однофамильцев
	if (isCyrillicArtist && itunesCatalog.albums.length > 0) {
		const itunesAlbumKeys = new Set<string>(
			itunesCatalog.albums.map(a => normalizeAlbumKey(a.title)).filter(Boolean)
		);
		const cyrYears = itunesCatalog.albums
			.filter(a => CYRILLIC_RE.test(a.title) && a.releaseDate)
			.map(a => Number(a.releaseDate!.slice(0, 4)))
			.filter(y => Number.isFinite(y) && y > 1990);
		const earliestCyrYear = cyrYears.length > 0 ? Math.min(...cyrYears) : 0;

		albums = albums.filter(al => {
			const k = normalizeAlbumKey(al.title);
			if (k && itunesAlbumKeys.has(k)) return true;
			if (CYRILLIC_RE.test(al.title)) return true;
			const yr = al.releaseDate ? Number(al.releaseDate.slice(0, 4)) : 0;
			if (earliestCyrYear > 0 && yr > 0 && yr < earliestCyrYear - 3) return false;
			return false;
		});
	}

	// Добавляем релизы из iTunes UA, если их нет в Deezer (дедупликация через normalizeAlbumKey)
	if (itunesCatalog.albums.length > 0) {
		const seenAl = new Set<string>(albums.map(a => normalizeAlbumKey(a.title)).filter(Boolean));
		for (const al of itunesCatalog.albums) {
			const k = normalizeAlbumKey(al.title);
			if (k && !seenAl.has(k)) {
				seenAl.add(k);
				albums.push(al);
			}
		}
	}

	if (albums.length === 0) {
		const seenAl = new Set<string>();
		for (const t of allTracks) {
			if (!t.album) continue;
			const k = normalizeStr(t.album);
			if (!k || seenAl.has(k)) continue;
			seenAl.add(k);
			albums.push({
				id: `al:${k}`,
				title: t.album,
				cover: t.cover,
				recordType: 'album',
				source: 'tracks',
			});
		}
	}

	// Сортируем дискографию: Альбомы -> EP -> Синглы, внутри — от новых к старым
	const typeRank = (rt?: string): number =>
		rt === 'album' ? 0 : rt === 'ep' ? 1 : rt === 'single' ? 2 : 3;
	albums.sort((a, b) => {
		const ra = typeRank(a.recordType);
		const rb = typeRank(b.recordType);
		if (ra !== rb) return ra - rb;
		return (b.releaseDate || '').localeCompare(a.releaseDate || '');
	});

	const sampleTitleForLookup = isCyrillicArtist
		? allTracks.find(t => CYRILLIC_RE.test(t.title))?.title || allTracks[0]?.title
		: catalogTracks[0]?.title || allTracks[0]?.title;

	// Параллельно забираем портрет артиста из Apple Music (приоритет №1, только главный og:image)
	// и официального канала YouTube Music (приоритет №2 + реальные подписчики + прослушивания треков). Deezer для аватарок не используется.
	const [appleAvatar, ytMeta] = await Promise.all([
		itunesCatalog.artistLinkUrl
			? fetchAppleMusicArtistAvatar(itunesCatalog.artistLinkUrl)
			: Promise.resolve(undefined),
		fetchYouTubeMusicArtistMeta(resolvedName, sampleTitleForLookup),
	]);

	// Прикрепляем реальные прослушивания из YouTube Music (только >= 100) и сортируем по популярности:
	// 1) реальные playCount по убыванию, 2) Deezer rank по убыванию, 3) исходный порядок каталога.
	const ytSongPlays = ytMeta.topSongPlays ?? {};
	const targetCompact = targetNorm.replace(/\s+/g, '');
	const resolveRealPlayCount = (track: UnifiedTrack): number | undefined => {
		const primaryKey = normalizeTitleKey(track.title);
		const direct = primaryKey ? ytSongPlays[primaryKey] : undefined;
		if (typeof direct === 'number' && direct >= 100) return direct;

		const dashMatch = track.title.match(/^([^\-—–|]{2,45})\s*[\-—–]\s+(.+)$/);
		if (dashMatch?.[1] && dashMatch?.[2]) {
			const leftNorm = normalizeStr(dashMatch[1]);
			if (leftNorm === targetNorm || leftNorm.replace(/\s+/g, '') === targetCompact) {
				const rightKey = normalizeTitleKey(dashMatch[2]);
				const viaRight = rightKey ? ytSongPlays[rightKey] : undefined;
				if (typeof viaRight === 'number' && viaRight >= 100) return viaRight;
			}
		}
		return undefined;
	};

	const enrichedAllTracks: UnifiedTrack[] = allTracks.map(track => {
		const playCount = resolveRealPlayCount(track);
		return playCount !== undefined ? { ...track, playCount } : track;
	});

	const indexedTracks = enrichedAllTracks.map((track, idx) => ({
		track,
		idx,
		playCount: track.playCount ?? 0,
		dzRank: dzRankByKey.get(normalizeArtistTitleKey(track.title, targetNorm)) ?? 0,
	}));

	indexedTracks.sort((a, b) => {
		if (a.playCount !== b.playCount) return b.playCount - a.playCount;
		if (a.dzRank !== b.dzRank) return b.dzRank - a.dzRank;
		return a.idx - b.idx;
	});

	const sortedAllTracks = indexedTracks.map(entry => entry.track);
	const sortedTopTracks = sortedAllTracks.slice(0, 10);

	// Защита от чужой цифры слушателей однофамильца (например, 138K у японского Red Eye вместо реальной аудитории)
	const ytSubscribers = ytMeta.subscribers ?? 0;
	let finalFans = Math.max(fans ?? 0, extraAudience, ytSubscribers) || undefined;
	if (
		isCyrillicArtist &&
		!CYRILLIC_RE.test(resolvedName) &&
		(fans ?? 0) < 200 &&
		extraAudience > 30000
	) {
		const verifiedFans = sampleTitleForLookup
			? await fetchSpotifyListenersWithTrack(resolvedName, sampleTitleForLookup)
			: 0;
		const trustedLocal = Math.max(
			verifiedFans,
			ytSubscribers < 30000 ? ytSubscribers : 0,
			scMatch?.fans && scMatch.fans < 30000 ? scMatch.fans : 0,
			fans ?? 0
		);
		finalFans = trustedLocal || undefined;
	}

	const sourceSet = new Set<string>();
	let totalDurationSec = 0;
	for (const t of sortedAllTracks) {
		totalDurationSec += t.duration || 0;
		for (const s of t.sources ?? []) {
			if (s.providerId !== 'local') sourceSet.add(s.providerId);
		}
	}

	const resolvedAvatar =
		cleanPicture(appleAvatar) ||
		cleanPicture(ytMeta.picture) ||
		cleanPicture(scMatch?.picture) ||
		sortedAllTracks.find(t => cleanPicture(t.cover))?.cover;

	const profile: ArtistProfile = {
		name: resolvedName,
		picture: resolvedAvatar,
		fans: finalFans,
		albumCount: Math.max(albumCount ?? 0, albums.length) || undefined,
		verified: Boolean(dzArtist && (finalFans ?? 0) >= 100),
		topTracks: sortedTopTracks,
		allTracks: sortedAllTracks,
		albums,
		relatedArtists,
		sources: Array.from(sourceSet),
		totalDurationSec,
	};

	profileCache.set(cacheKey, { data: profile, ts: Date.now() });
	return profile;
}

export interface ArtistSearchResult {
	name: string;
	picture?: string;
	fans?: number;
	source: 'deezer' | 'soundcloud' | 'apple' | 'tracks';
}

let cachedScClientId: string | null = null;
let scClientIdFetchedAt = 0;

async function getSoundCloudClientId(): Promise<string | null> {
	const now = Date.now();
	if (cachedScClientId && now - scClientIdFetchedAt < 6 * 60 * 60 * 1000) {
		return cachedScClientId;
	}
	// Переиспользуем актуальный client_id из кэша SoundCloudProvider
	try {
		const cachePath = path.join(app.getPath('userData'), 'soundcloud-client-id.json');
		if (fs.existsSync(cachePath)) {
			const data = JSON.parse(fs.readFileSync(cachePath, 'utf-8')) as {
				clientId?: string;
				expiresAt?: number;
			};
			if (data.clientId && (data.expiresAt ?? 0) > now) {
				cachedScClientId = data.clientId;
				scClientIdFetchedAt = now;
				return cachedScClientId;
			}
		}
	} catch {
		// игнорируем ошибку чтения кэша
	}
	try {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 4500);
		const htmlRes = await net.fetch('https://soundcloud.com', {
			signal: controller.signal,
			headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0' },
		});
		clearTimeout(timer);
		if (!htmlRes.ok) return cachedScClientId;
		const html = await htmlRes.text();

		const scriptUrls = [...html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[0-9a-zA-Z-]+\.js/g)]
			.map(m => m[0])
			.reverse()
			.slice(0, 12);

		for (const scriptUrl of scriptUrls) {
			try {
				const c2 = new AbortController();
				const t2 = setTimeout(() => c2.abort(), 3000);
				const jsRes = await net.fetch(scriptUrl, { signal: c2.signal });
				clearTimeout(t2);
				if (!jsRes.ok) continue;
				const jsText = await jsRes.text();
				const match = jsText.match(/["']?client_id["']?\s*:\s*["']([a-zA-Z0-9]{15,45})["']/);
				if (match?.[1]) {
					cachedScClientId = match[1];
					scClientIdFetchedAt = now;
					return cachedScClientId;
				}
			} catch {
				// пробуем следующий бандл
			}
		}
	} catch {
		// игнорируем сетевую ошибку
	}
	return cachedScClientId;
}

async function searchSoundCloudArtists(query: string): Promise<ArtistSearchResult[]> {
	try {
		const clientId = await getSoundCloudClientId();
		if (!clientId) return [];

		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 4000);
		const url = `https://api-v2.soundcloud.com/search/users?q=${encodeURIComponent(query)}&client_id=${encodeURIComponent(clientId)}&limit=10`;
		const res = await net.fetch(url, { signal: controller.signal });
		clearTimeout(timer);
		if (!res.ok) return [];

		const data = (await res.json()) as {
			collection?: Array<{
				username?: string;
				avatar_url?: string;
				followers_count?: number;
				track_count?: number;
			}>;
		};

		const list: ArtistSearchResult[] = [];
		for (const u of data.collection ?? []) {
			const name = (u.username || '').trim();
			if (!name) continue;
			// Пропускаем пустые аккаунты-слушатели без треков и почти без подписчиков
			if ((u.track_count ?? 0) === 0 && (u.followers_count ?? 0) < 100) continue;

			const rawAvatar = u.avatar_url || '';
			const picture =
				rawAvatar && !rawAvatar.includes('default_avatar')
					? rawAvatar.replace(/-large\./, '-t500x500.')
					: undefined;

			list.push({
				name,
				picture,
				fans: typeof u.followers_count === 'number' ? u.followers_count : undefined,
				source: 'soundcloud',
			});
		}
		return list;
	} catch {
		return [];
	}
}

let appleArtistRateLimitedUntil = 0;

async function searchAppleMusicArtists(query: string): Promise<ArtistSearchResult[]> {
	if (Date.now() < appleArtistRateLimitedUntil) return [];
	try {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 4500);
		// Один точный запрос по artistTerm экономит лимит Apple iTunes API (защита от HTTP 429)
		const artistSongUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&country=UA&media=music&entity=song&attribute=artistTerm&limit=25`;
		const artistSongRes = await net.fetch(artistSongUrl, { signal: controller.signal });
		clearTimeout(timer);

		if (artistSongRes.status === 429) {
			appleArtistRateLimitedUntil = Date.now() + 20_000;
			return [];
		}
		if (!artistSongRes.ok) return [];

		const qCompact = query.toLowerCase().replace(/[^a-zа-яёіїєґ0-9]+/gi, '');
		const byName = new Map<string, ArtistSearchResult>();

		const songData = (await artistSongRes.json()) as {
			results?: Array<{ artistName?: string; artworkUrl100?: string }>;
		};
		for (const item of songData.results ?? []) {
			if (!item.artistName) continue;
			const parts = item.artistName
				.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b)\s*/i)
				.map(p => p.trim())
				.filter(Boolean);
			for (const name of parts) {
				const compact = name.toLowerCase().replace(/[^a-zа-яёіїєґ0-9]+/gi, '');
				if (!compact || (!compact.includes(qCompact) && !qCompact.includes(compact))) continue;
				const pic = item.artworkUrl100?.replace(/100x100bb/, '300x300bb');
				const prev = byName.get(compact);
				if (!prev) {
					byName.set(compact, { name, picture: pic, source: 'apple' });
				} else if (!prev.picture && pic) {
					byName.set(compact, { ...prev, picture: pic });
				}
			}
		}

		return [...byName.values()].slice(0, 10);
	} catch {
		return [];
	}
}

async function searchDeezerArtists(query: string): Promise<ArtistSearchResult[]> {
	try {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 4000);
		const url = `https://api.deezer.com/search/artist?q=${encodeURIComponent(query)}&limit=10`;
		const res = await net.fetch(url, { signal: controller.signal });
		clearTimeout(timer);
		if (!res.ok) return [];

		const data = (await res.json()) as {
			data?: Array<{
				name?: string;
				picture_medium?: string;
				picture_big?: string;
				picture?: string;
				nb_fan?: number;
			}>;
		};

		const byKey = new Map<string, ArtistSearchResult>();
		for (const item of data.data ?? []) {
			const name = (item.name || '').trim();
			if (!name) continue;
			const key = name.toLowerCase();
			// Deezer используется только для поиска и аудитории — аватарки берём с Apple Music / YT Music / SoundCloud
			const candidate: ArtistSearchResult = {
				name,
				fans: typeof item.nb_fan === 'number' ? item.nb_fan : undefined,
				source: 'deezer',
			};
			const prev = byKey.get(key);
			if (!prev || (candidate.fans ?? 0) > (prev.fans ?? 0)) {
				byKey.set(key, candidate);
			}
		}
		return [...byKey.values()];
	} catch {
		return [];
	}
}

const artistSearchCache = new Map<string, { data: ArtistSearchResult[]; ts: number }>();
const ARTIST_SEARCH_CACHE_TTL_MS = 2 * 60 * 1000;

export async function searchArtists(query: string): Promise<ArtistSearchResult[]> {
	const clean = query.trim();
	if (clean.length < 2) return [];

	const cacheKey = clean.toLowerCase();
	const cached = artistSearchCache.get(cacheKey);
	if (cached && Date.now() - cached.ts < ARTIST_SEARCH_CACHE_TTL_MS) {
		return cached.data;
	}

	const [scRes, appleRes, dzRes] = await Promise.allSettled([
		searchSoundCloudArtists(clean),
		searchAppleMusicArtists(clean),
		searchDeezerArtists(clean),
	]);

	const scList = scRes.status === 'fulfilled' ? scRes.value : [];
	const appleList = appleRes.status === 'fulfilled' ? appleRes.value : [];
	const dzList = dzRes.status === 'fulfilled' ? dzRes.value : [];

	const qLower = clean.toLowerCase().replace(/^#/, '');
	const qCompact = qLower.replace(/[^a-zа-яёіїєґ0-9]+/gi, '');

	// Приоритет объединения: SoundCloud -> Apple Music (UA) -> Deezer
	const merged = new Map<string, ArtistSearchResult>();
	for (const candidate of [...scList, ...appleList, ...dzList]) {
		const key = candidate.name.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, ' ');
		if (!key) continue;

		const prev = merged.get(key);
		if (!prev) {
			merged.set(key, candidate);
		} else {
			merged.set(key, {
				...prev,
				picture: prev.picture || candidate.picture,
				fans: Math.max(prev.fans ?? 0, candidate.fans ?? 0) || undefined,
			});
		}
	}

	const list = [...merged.values()];
	list.sort((a, b) => {
		const al = a.name.toLowerCase().replace(/^#/, '');
		const bl = b.name.toLowerCase().replace(/^#/, '');
		const ac = al.replace(/[^a-zа-яёіїєґ0-9]+/gi, '');
		const bc = bl.replace(/[^a-zа-яёіїєґ0-9]+/gi, '');

		const aScore =
			ac === qCompact ? 3 : ac.startsWith(qCompact) ? 2 : ac.includes(qCompact) ? 1 : 0;
		const bScore =
			bc === qCompact ? 3 : bc.startsWith(qCompact) ? 2 : bc.includes(qCompact) ? 1 : 0;
		if (aScore !== bScore) return bScore - aScore;

		return (b.fans ?? 0) - (a.fans ?? 0);
	});

	const top = list.slice(0, 10);
	artistSearchCache.set(cacheKey, { data: top, ts: Date.now() });
	return top;
}

const albumCache = new Map<string, { data: AlbumDetails; ts: number }>();

interface DeezerFullAlbumResponse {
	id?: number;
	title?: string;
	cover_xl?: string;
	cover_big?: string;
	cover_medium?: string;
	release_date?: string;
	record_type?: string;
	artist?: { name?: string };
	tracks?: {
		data?: Array<{
			id: number;
			title: string;
			duration?: number;
			artist?: { name?: string };
			contributors?: Array<{ name?: string }>;
		}>;
	};
}

export async function getAlbumDetails(
	albumId: string,
	source: string,
	registry: ProviderRegistry,
	fallbackMeta?: {
		artist?: string;
		title?: string;
		cover?: string;
		releaseDate?: string;
		recordType?: string;
	}
): Promise<AlbumDetails> {
	const src: 'apple' | 'deezer' | 'tracks' =
		source === 'deezer' ? 'deezer' : source === 'apple' ? 'apple' : 'tracks';
	const cacheKey = `${src}:${albumId}`;
	const cached = albumCache.get(cacheKey);
	if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
		return cached.data;
	}

	let title = fallbackMeta?.title || 'Альбом';
	let artist = fallbackMeta?.artist || '';
	let cover = fallbackMeta?.cover;
	let releaseDate = fallbackMeta?.releaseDate;
	let recordType = fallbackMeta?.recordType;
	let tracks: UnifiedTrack[] = [];

	if (src === 'apple' && /^\d+$/.test(albumId)) {
		const res = await fetchJson<{
			results?: Array<ItunesAlbumItem & ItunesSongItem & { trackNumber?: number }>;
		}>(
			`https://itunes.apple.com/lookup?id=${encodeURIComponent(albumId)}&entity=song&country=UA`,
			5500
		);
		const items = res?.results ?? [];
		const col = items.find(i => i.wrapperType === 'collection');
		if (col) {
			if (col.collectionName) title = cleanReleaseTitle(col.collectionName);
			if (col.artistName) artist = col.artistName;
			if (col.artworkUrl100) cover = col.artworkUrl100.replace('100x100bb', '600x600bb');
			if (col.releaseDate) releaseDate = col.releaseDate.slice(0, 10);
			recordType = classifyRecordType(col.collectionName || title, col.trackCount);
		}
		const songItems = items
			.filter(i => i.wrapperType === 'track' && i.kind === 'song' && i.trackId && i.trackName)
			.sort((a, b) => (a.trackNumber ?? 0) - (b.trackNumber ?? 0));

		tracks = songItems.map(item => {
			const trackId = String(item.trackId!);
			const trackCover = item.artworkUrl100?.replace('100x100bb', '600x600bb') || cover;
			const artists = item.artistName
				? item.artistName.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b)\s*/i).filter(Boolean)
				: artist
					? [artist]
					: ['Unknown Artist'];
			return {
				id: `sp_${trackId}`,
				providerId: 'spotify',
				title: item.trackName!,
				artists,
				album: title,
				duration: Math.floor((item.trackTimeMillis ?? 0) / 1000),
				cover: trackCover,
				sources: [{ providerId: 'spotify', trackId, quality: 'high' }],
			};
		});
	} else if (src === 'deezer' && /^\d+$/.test(albumId)) {
		const res = await fetchJson<DeezerFullAlbumResponse>(
			`https://api.deezer.com/album/${encodeURIComponent(albumId)}`,
			5500
		);
		if (res) {
			if (res.title) title = res.title;
			if (res.artist?.name) artist = res.artist.name;
			cover = res.cover_xl || res.cover_big || res.cover_medium || cover;
			if (res.release_date) releaseDate = res.release_date;
			if (res.record_type) recordType = res.record_type;

			tracks = (res.tracks?.data ?? []).map(item => {
				const contributors = Array.from(
					new Set(
						[
							item.artist?.name,
							...(item.contributors ?? []).map(c => c?.name),
							fallbackMeta?.artist,
						]
							.map(n => (n || '').trim())
							.filter(Boolean)
					)
				);
				return {
					id: `deezer:${item.id}`,
					providerId: 'deezer',
					title: item.title,
					artists: contributors.length > 0 ? contributors : [artist || 'Unknown Artist'],
					album: title,
					duration: item.duration || 0,
					cover,
					sources: [{ providerId: 'deezer', trackId: String(item.id), quality: 'high' }],
				};
			});
		}
	}

	// Fallback: если треки не загрузились по ID, ищем по "artist title" через ProviderRegistry
	if (tracks.length === 0 && (artist || title)) {
		const q = `${artist} ${title}`.trim();
		const found = await registry.searchAll(q).catch(() => [] as UnifiedTrack[]);
		const albumNorm = normalizeStr(title);
		const artistNorm = normalizeStr(artist);
		tracks = found.filter(t => {
			if (artistNorm && !trackBelongsToArtist(t, artistNorm)) return false;
			if (t.album && albumNorm && normalizeStr(t.album).includes(albumNorm)) return true;
			return normalizeStr(t.title).includes(albumNorm);
		});
		if (!cover && tracks.length > 0) {
			cover = tracks.find(t => t.cover)?.cover;
		}
	}

	const totalDurationSec = tracks.reduce((sum, t) => sum + (t.duration || 0), 0);
	const details: AlbumDetails = {
		id: albumId,
		title,
		artist,
		cover,
		releaseDate,
		recordType: recordType || classifyRecordType(title, tracks.length),
		source: src,
		tracks,
		totalDurationSec,
	};

	albumCache.set(cacheKey, { data: details, ts: Date.now() });
	return details;
}
