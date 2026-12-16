import { app, net, BrowserWindow } from 'electron';
import path from 'path';
import fs from 'fs';
import { promisify } from 'util';

export interface LyricsResult {
	syncedLyrics?: string;
	plainLyrics?: string;
	source?: string;
	error?: string;
}

export interface LyricsSearchMatch {
	artist: string;
	title: string;
	matchedLine: string;
	score: number;
	source: string;
}

const LRC_LIB_BASE_URL = 'https://lrclib.net';
const CACHE_PATH = path.join(app.getPath('userData'), '.unisono-lyrics-cache.json');
const OFFSETS_PATH = path.join(app.getPath('userData'), '.unisono-lyrics-offsets.json');

const CHROME_VER = process.versions.chrome || '130.0.0.0';
const USER_AGENT = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_VER} Safari/537.36`;

interface LyricsCache {
	[key: string]: LyricsResult & { timestamp: number };
}

interface LyricsOffset {
	[key: string]: number;
}

interface QueryCandidate {
	artist: string;
	title: string;
}

let lyricsCache: LyricsCache = {};
let lyricsOffsets: LyricsOffset = {};

const fsReadFile = promisify(fs.readFile);
const fsExists = promisify(fs.exists);
const fsReaddir = promisify(fs.readdir);

async function electronFetch(
	url: string,
	options?: { headers?: Record<string, string>; timeoutMs?: number }
): Promise<Response> {
	const controller = new AbortController();
	const timeoutMs = options?.timeoutMs ?? 4200;
	const timer = setTimeout(() => controller.abort(), timeoutMs);

	try {
		const headers: Record<string, string> = {
			'User-Agent': USER_AGENT,
			'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
			...(options?.headers ?? {}),
		};
		return await net.fetch(url, {
			headers,
			signal: controller.signal,
		});
	} finally {
		clearTimeout(timer);
	}
}

function loadCache(): void {
	try {
		if (fs.existsSync(CACHE_PATH)) {
			const data = fs.readFileSync(CACHE_PATH, 'utf-8');
			lyricsCache = JSON.parse(data) as LyricsCache;
		}
	} catch {
		lyricsCache = {};
	}
}

function saveCache(): void {
	try {
		fs.writeFileSync(CACHE_PATH, JSON.stringify(lyricsCache, null, 2), 'utf-8');
	} catch {
		// Ignore cache errors
	}
}

function loadOffsets(): void {
	try {
		if (fs.existsSync(OFFSETS_PATH)) {
			const data = fs.readFileSync(OFFSETS_PATH, 'utf-8');
			lyricsOffsets = JSON.parse(data) as LyricsOffset;
		}
	} catch {
		lyricsOffsets = {};
	}
}

function saveOffsets(): void {
	try {
		fs.writeFileSync(OFFSETS_PATH, JSON.stringify(lyricsOffsets, null, 2), 'utf-8');
	} catch {
		// Ignore offset errors
	}
}

function getCacheKey(artist: string, title: string): string {
	return `v3|${artist.trim().toLowerCase()}|${title.trim().toLowerCase()}`;
}

function getOffsetKey(artist: string, title: string): string {
	return `v2|${artist.trim().toLowerCase()}|${title.trim().toLowerCase()}`;
}

const CACHE_TTL = 7 * 24 * 60 * 60 * 1000;

function getCachedLyrics(key: string): LyricsResult | null {
	loadCache();
	const cached = lyricsCache[key];
	if (
		cached &&
		cached.source !== 'musixmatch' &&
		Date.now() - cached.timestamp < CACHE_TTL &&
		(cached.syncedLyrics || cached.plainLyrics)
	) {
		return {
			syncedLyrics: cached.syncedLyrics,
			plainLyrics: cached.plainLyrics,
			source: cached.source,
		};
	}
	return null;
}

function setCachedLyrics(key: string, lyrics: LyricsResult): void {
	if (!lyrics.syncedLyrics && !lyrics.plainLyrics) return;
	loadCache();
	lyricsCache[key] = { ...lyrics, timestamp: Date.now() };
	saveCache();
}

export function loadLyricsOffset(artist: string, title: string): number {
	loadOffsets();
	const v3Key = getCacheKey(artist, title);
	if (typeof lyricsOffsets[v3Key] === 'number') return lyricsOffsets[v3Key];
	const legacyKey = getOffsetKey(artist, title);
	return lyricsOffsets[legacyKey] || 0;
}

export function saveLyricsOffset(artist: string, title: string, offsetMs: number): void {
	loadOffsets();
	const key = getCacheKey(artist, title);
	lyricsOffsets[key] = offsetMs;
	saveOffsets();
}

// ============================================================================
// Normalization & matching
// ============================================================================

const JUNK_BRACKETS_RE =
	/\s*[([](?:[^)\]]*(?:official|audio|video|lyric|lyrics|mv|clip|клип|премьера|без диалогов|slowed|reverb|sped up|nightcore|remix|edit|version|remaster|live|acoustic|instrumental|explicit|clean|hd|hq|4k|prod\.?|feat\.?|ft\.?)[^)\]]*)[)\]]/gi;

const FEAT_TAIL_RE = /\s+(?:feat\.?|ft\.?|featuring|with|при уч\.?)\s+.+$/i;

function cleanTrackTitle(raw: string): string {
	return raw
		.replace(JUNK_BRACKETS_RE, ' ')
		.replace(FEAT_TAIL_RE, '')
		.replace(/\s*\|\s*.+$/, '')
		.replace(/\s+/g, ' ')
		.trim();
}

function cleanArtistName(raw: string): string {
	return raw
		.replace(/\s*-\s*Topic$/i, '')
		.replace(/VEVO$/i, '')
		.replace(/\s*\(Official\)$/i, '')
		.replace(/\s+/g, ' ')
		.trim();
}

function extractPrimaryArtist(artist: string): string {
	const parts = artist.split(/\s*(?:,|&|\/|\+|×|\bx\b|\bfeat\.?\b|\bft\.?\b)\s*/i);
	return (parts[0] || artist).trim();
}

function normalizeForMatch(str: string): string {
	return str
		.toLowerCase()
		.replace(/ё/g, 'е')
		.replace(/[^\p{L}\p{N}\s]/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function isUnknownArtistName(raw: string): boolean {
	const norm = normalizeForMatch(cleanArtistName(raw));
	return (
		!norm ||
		norm === 'unknown' ||
		norm === 'unknown artist' ||
		norm === 'various artists' ||
		norm === 'неизвестный исполнитель'
	);
}

function tokenizeStrict(str: string): string[] {
	const all = normalizeForMatch(str).split(' ').filter(Boolean);
	const longTokens = all.filter(t => t.length >= 2);
	return longTokens.length > 0 ? longTokens : all;
}

function splitArtistParts(raw: string): string[] {
	return raw
		.split(/\s*(?:,|&|\/|\+|×|\bx\b|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|при\s+уч\.?)\s*/i)
		.map(p => normalizeForMatch(cleanArtistName(p)))
		.filter(p => p.length > 0 && p !== 'unknown artist' && p !== 'unknown');
}

function computeArtistScore(targetArtist: string, candArtist: string): number {
	if (isUnknownArtistName(targetArtist)) return 0.75;
	const normTarget = normalizeForMatch(cleanArtistName(targetArtist));
	const normCand = normalizeForMatch(cleanArtistName(candArtist));
	if (!normCand) return 0;

	const compactTarget = normTarget.replace(/\s+/g, '');
	const compactCand = normCand.replace(/\s+/g, '');
	if (normTarget === normCand || compactTarget === compactCand) return 1.0;

	const targetParts = splitArtistParts(targetArtist);
	const candParts = splitArtistParts(candArtist);

	// Exact match on any individual artist part (handles collaborations like "A, B" vs "A")
	for (const tp of targetParts) {
		const tpc = tp.replace(/\s+/g, '');
		for (const cp of candParts) {
			const cpc = cp.replace(/\s+/g, '');
			if (tp === cp || (tpc.length >= 3 && tpc === cpc)) return 1.0;
		}
	}

	// Symmetric token overlap for multi-word artist names (never matches single-word "Luna" to "Luna Rose")
	for (const tp of targetParts) {
		const tTokens = tokenizeStrict(tp);
		if (tTokens.length < 2) continue;
		const tSet = new Set(tTokens);
		for (const cp of candParts) {
			const cTokens = tokenizeStrict(cp);
			if (cTokens.length < 2) continue;
			const cSet = new Set(cTokens);
			const hits = tTokens.filter(t => cSet.has(t)).length;
			const targetCov = hits / tSet.size;
			const candCov = hits / cSet.size;
			if (targetCov >= 0.8 && candCov >= 0.8) return 0.9;
		}
	}

	return 0;
}

function computeTitleScore(targetTitle: string, candTitle: string): number {
	const normTargetTitle = normalizeForMatch(cleanTrackTitle(targetTitle));
	const normCandTitle = normalizeForMatch(cleanTrackTitle(candTitle));
	if (!normTargetTitle || !normCandTitle) return 0;

	if (normTargetTitle === normCandTitle) return 1.0;

	const compactTarget = normTargetTitle.replace(/\s+/g, '');
	const compactCand = normCandTitle.replace(/\s+/g, '');
	if (compactTarget.length >= 3 && compactTarget === compactCand) return 0.98;

	const tTokens = tokenizeStrict(normTargetTitle);
	const cTokens = tokenizeStrict(normCandTitle);
	if (tTokens.length === 0 || cTokens.length === 0) return 0;

	const tSet = new Set(tTokens);
	const cSet = new Set(cTokens);
	let hits = 0;
	for (const t of tSet) {
		if (cSet.has(t)) hits++;
	}

	const targetCov = hits / tSet.size;
	const candCov = hits / cSet.size;

	if (targetCov === 1 && candCov >= 0.7) return 0.9;
	if (candCov === 1 && targetCov >= 0.7) return 0.88;
	if (targetCov >= 0.8 && candCov >= 0.8) return 0.84;

	return 0;
}

function computeMatchScore(
	targetArtist: string,
	targetTitle: string,
	candArtist: string,
	candTitle: string
): number {
	const titleScore = computeTitleScore(targetTitle, candTitle);
	if (titleScore < 0.8) return 0;

	const hasTargetArtist = !isUnknownArtistName(targetArtist);
	const artistScore = computeArtistScore(targetArtist, candArtist);

	// Жёсткое правило: если исполнитель известен, чужого артиста не пропускаем никогда
	if (hasTargetArtist && artistScore < 0.85) {
		return 0;
	}

	return titleScore * 0.55 + artistScore * 0.45;
}

const COMBINED_LABEL_NOISE = new Set([
	'lyrics',
	'lyric',
	'lrc',
	'genius',
	'official',
	'audio',
	'video',
	'annotated',
	'by',
	'текст',
	'песни',
	'пісні',
	'слова',
	'клип',
	'кліп',
]);

function computeCombinedLabelScore(
	targetArtist: string,
	targetTitle: string,
	combinedLabel: string
): number {
	const cleanedLabel = combinedLabel
		.replace(/\s*\|\s*genius(?:\s+lyrics)?$/i, '')
		.replace(/\s+lyrics$/i, '')
		.trim();
	if (!cleanedLabel) return 0;

	// 1. Try structured "Artist - Title" / "Artist – Title" / "Title by Artist" split first
	const byMatch = cleanedLabel.match(/^(.+?)\s+by\s+(.+)$/i);
	if (byMatch) {
		const score = computeMatchScore(targetArtist, targetTitle, byMatch[2], byMatch[1]);
		if (score >= 0.82) return score;
	}
	const dashMatch = cleanedLabel.match(/^(.+?)\s*[\-—–]\s+(.+)$/);
	if (dashMatch) {
		const forward = computeMatchScore(targetArtist, targetTitle, dashMatch[1], dashMatch[2]);
		if (forward >= 0.82) return forward;
		const reversed = computeMatchScore(targetArtist, targetTitle, dashMatch[2], dashMatch[1]);
		if (reversed >= 0.82) return reversed;
	}

	// 2. Fallback for flat URL slugs like "Luna-rose-вдячність"
	const normLabel = normalizeForMatch(cleanedLabel);
	const normTitle = normalizeForMatch(cleanTrackTitle(targetTitle));
	if (!normLabel || !normTitle) return 0;

	const labelTokens = tokenizeStrict(normLabel).filter(t => !COMBINED_LABEL_NOISE.has(t));
	const labelTokenSet = new Set(labelTokens);
	const compactLabel = labelTokens.join('');

	const titleTokens = tokenizeStrict(normTitle);
	if (titleTokens.length === 0) return 0;

	const titleMatched = titleTokens.every(t => labelTokenSet.has(t));
	if (!titleMatched) return 0;

	const matchedTokens = new Set<string>(titleTokens);
	const hasTargetArtist = !isUnknownArtistName(targetArtist);

	if (hasTargetArtist) {
		const artistParts = splitArtistParts(targetArtist);
		let artistMatched = false;
		for (const part of artistParts) {
			const pTokens = tokenizeStrict(part);
			const pCompact = pTokens.join('');
			if (pTokens.length > 0 && pTokens.every(t => labelTokenSet.has(t))) {
				artistMatched = true;
				for (const t of pTokens) matchedTokens.add(t);
				break;
			}
			if (pCompact.length >= 4 && compactLabel.includes(pCompact)) {
				artistMatched = true;
				break;
			}
		}
		if (!artistMatched) return 0;
	}

	const leftover = labelTokens.filter(t => !matchedTokens.has(t));
	const maxAllowedExtra = Math.max(1, Math.floor(titleTokens.length * 0.5));
	if (leftover.length > maxAllowedExtra) return 0;

	return 0.9;
}

function buildQueryCandidates(rawArtist: string, rawTitle: string): QueryCandidate[] {
	const list: QueryCandidate[] = [];
	const seen = new Set<string>();

	const push = (artist: string, title: string): void => {
		const a = artist.trim();
		const t = title.trim();
		if (!t) return;
		const key = `${a.toLowerCase()}|${t.toLowerCase()}`;
		if (seen.has(key)) return;
		seen.add(key);
		list.push({ artist: a, title: t });
	};

	const baseArtist = cleanArtistName(rawArtist);
	const baseTitle = cleanTrackTitle(rawTitle);
	const hasKnownArtist = !isUnknownArtistName(baseArtist);

	const dashMatch = rawTitle.match(/^(.+?)\s+[-—–]\s+(.+)$/);
	if (dashMatch) {
		const left = cleanTrackTitle(dashMatch[1]);
		const right = cleanTrackTitle(dashMatch[2]);
		if (hasKnownArtist) {
			// Only split on dash if one side actually matches the known artist (e.g. "Artist - Song")
			if (computeArtistScore(baseArtist, left) >= 0.85 && right) {
				push(baseArtist, right);
			} else if (computeArtistScore(baseArtist, right) >= 0.85 && left) {
				push(baseArtist, left);
			}
		} else {
			const rightPrimary = extractPrimaryArtist(right);
			const leftPrimary = extractPrimaryArtist(left);
			if (right.includes(',') || /\bx\b|×/i.test(right)) {
				push(rightPrimary, left);
			}
			push(leftPrimary, right);
			push(rightPrimary, left);
		}
	}

	push(baseArtist, baseTitle);

	const primaryArtist = extractPrimaryArtist(baseArtist);
	if (primaryArtist !== baseArtist) {
		push(primaryArtist, baseTitle);
	}

	return list.slice(0, 3);
}

function decodeHtmlEntities(input: string): string {
	return input
		.replace(/&amp;/g, '&')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#x27;|&#39;|&apos;/g, "'")
		.replace(/&nbsp;/g, ' ')
		.replace(/&#(\d+);/g, (_m, dec: string) => String.fromCharCode(Number(dec)))
		.replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

function hasLrcTimestamps(text?: string): boolean {
	if (!text) return false;
	return /\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/.test(text);
}

function cleanPlainLyrics(text: string): string {
	return text
		.replace(/\r\n/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

function stripLrcTimestamps(lrc: string): string {
	return cleanPlainLyrics(
		lrc
			.split('\n')
			.map(line => line.replace(/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g, '').trim())
			.filter(line => !/^\[(ti|ar|al|by|offset|re|ve):/i.test(line))
			.join('\n')
	);
}

// ============================================================================
// 1. Local .lrc / .txt
// ============================================================================

async function searchLocalLrcFiles(artist: string, title: string): Promise<LyricsResult | null> {
	const userDataPath = app.getPath('userData');
	const possibleDirs = [path.join(userDataPath, 'lrc'), path.join(userDataPath, 'lyrics')];
	const normTitle = normalizeForMatch(cleanTrackTitle(title));
	if (!normTitle) return null;

	try {
		for (const dir of possibleDirs) {
			if (!(await fsExists(dir))) continue;
			const files = await fsReaddir(dir);
			for (const file of files) {
				const lower = file.toLowerCase();
				if (!lower.endsWith('.lrc') && !lower.endsWith('.txt')) continue;
				const baseName = path.basename(file, path.extname(file));
				const score = computeCombinedLabelScore(artist, title, baseName);
				if (score < 0.82) continue;
				const content = await fsReadFile(path.join(dir, file), 'utf-8');
				if (hasLrcTimestamps(content)) {
					return {
						syncedLyrics: content,
						plainLyrics: stripLrcTimestamps(content),
						source: 'local',
					};
				}
				const plain = cleanPlainLyrics(content);
				if (plain.length > 20) return { plainLyrics: plain, source: 'local' };
			}
		}
	} catch {
		// Ignore
	}
	return null;
}

// ============================================================================
// 2. LRCLIB
// ============================================================================

interface LrcLibItem {
	trackName?: string;
	artistName?: string;
	syncedLyrics?: string | null;
	plainLyrics?: string | null;
	instrumental?: boolean;
}

async function fetchFromLrcLib(candidate: QueryCandidate): Promise<LyricsResult | null> {
	const headers = { Accept: 'application/json' };
	if (candidate.artist) {
		try {
			const url = `${LRC_LIB_BASE_URL}/api/get?artist_name=${encodeURIComponent(candidate.artist)}&track_name=${encodeURIComponent(candidate.title)}`;
			const res = await electronFetch(url, { headers, timeoutMs: 5000 });
			if (res.ok) {
				const data = (await res.json()) as LrcLibItem;
				const exactScore = computeMatchScore(
					candidate.artist,
					candidate.title,
					data.artistName || '',
					data.trackName || ''
				);
				if (!data.instrumental && exactScore >= 0.82 && (data.syncedLyrics || data.plainLyrics)) {
					return {
						syncedLyrics: data.syncedLyrics || undefined,
						plainLyrics: data.plainLyrics || undefined,
						source: 'lrclib',
					};
				}
			}
		} catch {
			// Fall through
		}
	}

	try {
		const q = candidate.artist ? `${candidate.artist} ${candidate.title}` : candidate.title;
		const res = await electronFetch(`${LRC_LIB_BASE_URL}/api/search?q=${encodeURIComponent(q)}`, {
			headers,
			timeoutMs: 5500,
		});
		if (!res.ok) return null;
		const items = (await res.json()) as LrcLibItem[];
		if (!Array.isArray(items) || items.length === 0) return null;

		let best: { item: LrcLibItem; score: number } | null = null;
		for (const item of items) {
			if (item.instrumental || (!item.syncedLyrics && !item.plainLyrics)) continue;
			const baseScore = computeMatchScore(
				candidate.artist,
				candidate.title,
				item.artistName || '',
				item.trackName || ''
			);
			if (baseScore < 0.82) continue;
			const total = baseScore + (item.syncedLyrics ? 0.15 : 0);
			if (!best || total > best.score) best = { item, score: total };
		}
		if (!best) return null;
		return {
			syncedLyrics: best.item.syncedLyrics || undefined,
			plainLyrics: best.item.plainLyrics || undefined,
			source: 'lrclib',
		};
	} catch {
		return null;
	}
}

// ============================================================================
// 4. NetEase & KuGou
// ============================================================================

interface NetEaseSearchResponse {
	result?: { songs?: Array<{ id: number; name: string; artists?: Array<{ name: string }> }> };
}

async function fetchFromNetEase(candidate: QueryCandidate): Promise<LyricsResult | null> {
	try {
		const q = candidate.artist ? `${candidate.artist} ${candidate.title}` : candidate.title;
		const headers = { Referer: 'https://music.163.com/', Cookie: 'appver=2.2.1;' };
		const searchRes = await electronFetch(
			`https://music.163.com/api/search/get/web?csrf_token=&s=${encodeURIComponent(q)}&type=1&offset=0&total=true&limit=6`,
			{ headers, timeoutMs: 5000 }
		);
		if (!searchRes.ok) return null;
		const songs = ((await searchRes.json()) as NetEaseSearchResponse).result?.songs;
		if (!songs?.length) return null;

		let best: { id: number; score: number } | null = null;
		for (const song of songs) {
			const score = computeMatchScore(
				candidate.artist,
				candidate.title,
				(song.artists || []).map(a => a.name).join(', '),
				song.name
			);
			if (score >= 0.82 && (!best || score > best.score)) best = { id: song.id, score };
		}
		if (!best) return null;

		const lyricRes = await electronFetch(
			`https://music.163.com/api/song/lyric?id=${best.id}&lv=1&kv=1&tv=-1`,
			{ headers, timeoutMs: 5000 }
		);
		if (!lyricRes.ok) return null;
		const rawLrc = ((await lyricRes.json()) as { lrc?: { lyric?: string } }).lrc?.lyric?.trim();
		if (!rawLrc || rawLrc.includes('纯音乐，请欣赏')) return null;

		if (hasLrcTimestamps(rawLrc)) {
			return { syncedLyrics: rawLrc, plainLyrics: stripLrcTimestamps(rawLrc), source: 'netease' };
		}
		const plain = cleanPlainLyrics(rawLrc);
		return plain.length > 30 ? { plainLyrics: plain, source: 'netease' } : null;
	} catch {
		return null;
	}
}

interface KuGouSearchResponse {
	candidates?: Array<{ id: string; accesskey: string; singer?: string; song?: string }>;
}

async function fetchFromKuGou(candidate: QueryCandidate): Promise<LyricsResult | null> {
	try {
		const q = candidate.artist ? `${candidate.artist} - ${candidate.title}` : candidate.title;
		const res = await electronFetch(
			`https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(q)}&duration=&hash=`,
			{ timeoutMs: 5000 }
		);
		if (!res.ok) return null;
		const candidates = ((await res.json()) as KuGouSearchResponse).candidates;
		if (!candidates?.length) return null;

		let best: { id: string; accesskey: string; score: number } | null = null;
		for (const item of candidates.slice(0, 6)) {
			const score = computeMatchScore(
				candidate.artist,
				candidate.title,
				item.singer || '',
				item.song || ''
			);
			if (score >= 0.82 && (!best || score > best.score)) {
				best = { id: item.id, accesskey: item.accesskey, score };
			}
		}
		if (!best) return null;

		const dlRes = await electronFetch(
			`https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(best.id)}&accesskey=${encodeURIComponent(best.accesskey)}&fmt=lrc&charset=utf8`,
			{ timeoutMs: 5000 }
		);
		if (!dlRes.ok) return null;
		const content = ((await dlRes.json()) as { content?: string }).content;
		if (!content) return null;
		const decoded = Buffer.from(content, 'base64').toString('utf-8').trim();
		return hasLrcTimestamps(decoded)
			? { syncedLyrics: decoded, plainLyrics: stripLrcTimestamps(decoded), source: 'kugou' }
			: null;
	} catch {
		return null;
	}
}

// ============================================================================
// 5. Genius (Fast net.fetch + DuckDuckGo exact URL + Real Chromium fallback)
// ============================================================================

interface GeniusSearchMultiResponse {
	response?: {
		sections?: Array<{
			type?: string;
			hits?: Array<{
				type?: string;
				result?: {
					title?: string;
					title_with_featured?: string;
					artist_names?: string;
					primary_artist?: { name?: string };
					url?: string;
					lyrics_state?: string;
				};
			}>;
		}>;
	};
}

const CYRILLIC_TO_LATIN: Record<string, string> = {
	а: 'a',
	б: 'b',
	в: 'v',
	г: 'h',
	ґ: 'g',
	д: 'd',
	е: 'e',
	є: 'ye',
	ё: 'yo',
	ж: 'zh',
	з: 'z',
	и: 'y',
	і: 'i',
	ї: 'yi',
	й: 'y',
	к: 'k',
	л: 'l',
	м: 'm',
	н: 'n',
	о: 'o',
	п: 'p',
	р: 'r',
	с: 's',
	т: 't',
	у: 'u',
	ф: 'f',
	х: 'kh',
	ц: 'ts',
	ч: 'ch',
	ш: 'sh',
	щ: 'shch',
	ъ: '',
	ы: 'y',
	ь: '',
	э: 'e',
	ю: 'yu',
	я: 'ya',
};

function transliterateCyrillic(input: string, altRussian = false): string {
	const lower = input.toLowerCase();
	let out = '';
	for (const ch of lower) {
		if (altRussian && ch === 'г') {
			out += 'g';
		} else if (altRussian && ch === 'и') {
			out += 'i';
		} else if (altRussian && ch === 'х') {
			out += 'h';
		} else if (ch in CYRILLIC_TO_LATIN) {
			out += CYRILLIC_TO_LATIN[ch];
		} else {
			out += ch;
		}
	}
	return out;
}

function buildGeniusSlugUrl(artist: string, title: string): string | null {
	const a = artist.trim();
	const t = title.trim();
	if (!a || !t) return null;
	const slugify = (s: string): string =>
		transliterateCyrillic(s.normalize('NFKC'))
			.replace(/['’ʼ"]/g, '')
			.replace(/&/g, 'and')
			.replace(/[^a-z0-9]+/gi, '-')
			.replace(/^-+|-+$/g, '');
	const slug = slugify(`${a}-${t}`).toLowerCase();
	if (!slug || slug.length < 3) return null;
	const capitalized = slug.charAt(0).toUpperCase() + slug.slice(1);
	return `https://genius.com/${encodeURIComponent(capitalized)}-lyrics`;
}

function extractGeniusPageLabelFromHtml(html: string): string {
	const ogMatch =
		html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
		html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
	if (ogMatch?.[1]) return decodeHtmlEntities(ogMatch[1]).trim();
	const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
	if (titleMatch?.[1]) return decodeHtmlEntities(titleMatch[1]).trim();
	return '';
}

function verifyGeniusLabelMatches(pageLabel: string, candidate: QueryCandidate): boolean {
	if (!pageLabel) return false;
	return computeCombinedLabelScore(candidate.artist, candidate.title, pageLabel) >= 0.82;
}

function extractGeniusLyricsFromHtml(html: string): string | null {
	const chunks: string[] = [];
	const openRe = /<div[^>]*data-lyrics-container="true"[^>]*>/gi;
	let match: RegExpExecArray | null;

	while ((match = openRe.exec(html)) !== null) {
		const startIdx = match.index + match[0].length;
		let depth = 1;
		let cursor = startIdx;
		const tagRe = /<\/?div\b[^>]*>/gi;
		tagRe.lastIndex = startIdx;

		let tagMatch: RegExpExecArray | null;
		while ((tagMatch = tagRe.exec(html)) !== null) {
			if (tagMatch[0].startsWith('</')) depth -= 1;
			else if (!tagMatch[0].endsWith('/>')) depth += 1;
			if (depth === 0) {
				cursor = tagMatch.index;
				break;
			}
		}

		if (depth === 0 && cursor > startIdx) {
			let fragment = html.slice(startIdx, cursor);
			fragment = fragment.replace(
				/<div[^>]*data-exclude-from-selection="true"[^>]*>[\s\S]*?<\/div>/gi,
				''
			);
			fragment = fragment
				.replace(/<br\s*\/?>/gi, '\n')
				.replace(/<\/p>/gi, '\n')
				.replace(/<[^>]+>/g, '');
			const decoded = decodeHtmlEntities(fragment).trim();
			if (decoded) chunks.push(decoded);
		}
	}

	if (chunks.length === 0) return null;
	const combined = cleanPlainLyrics(chunks.join('\n\n'));
	return combined.length > 20 ? combined : null;
}

async function findGeniusUrlViaDuckDuckGo(candidate: QueryCandidate): Promise<string | null> {
	try {
		const q = `site:genius.com ${candidate.artist} ${candidate.title} lyrics`;
		const res = await electronFetch(
			`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`,
			{ headers: { Accept: 'text/html' }, timeoutMs: 5500 }
		);
		if (!res.ok) return null;
		const html = await res.text();
		const urlMatches = html.match(/https?:\/\/genius\.com\/[^\s"'&<>]+-lyrics/gi) || [];
		const encodedMatches =
			html.match(/uddg=(https?%3A%2F%2Fgenius\.com%2F[^"'&<>]+-lyrics)/gi) || [];

		const urls = new Set<string>(urlMatches);
		for (const enc of encodedMatches) {
			try {
				urls.add(decodeURIComponent(enc.replace(/^uddg=/i, '')));
			} catch {
				// Ignore malformed URL
			}
		}

		let bestUrl: string | null = null;
		let bestScore = 0;
		for (const url of urls) {
			const slugPart = decodeURIComponent(url.split('genius.com/')[1] || '').replace(
				/-lyrics$/i,
				''
			);
			const score = Math.max(
				computeCombinedLabelScore(candidate.artist, candidate.title, slugPart),
				computeCombinedLabelScore(
					transliterateCyrillic(candidate.artist),
					transliterateCyrillic(candidate.title),
					slugPart
				),
				computeCombinedLabelScore(
					transliterateCyrillic(candidate.artist, true),
					transliterateCyrillic(candidate.title, true),
					slugPart
				)
			);
			if (score >= 0.82 && score > bestScore) {
				bestScore = score;
				bestUrl = url;
			}
		}
		return bestUrl;
	} catch {
		return null;
	}
}

async function fetchFromGeniusFast(candidate: QueryCandidate): Promise<LyricsResult | null> {
	const slugUrl = buildGeniusSlugUrl(candidate.artist, candidate.title);
	if (slugUrl) {
		try {
			const res = await electronFetch(slugUrl, {
				headers: { Accept: 'text/html,application/xhtml+xml', Referer: 'https://genius.com/' },
				timeoutMs: 5000,
			});
			if (res.ok) {
				const html = await res.text();
				const pageLabel = extractGeniusPageLabelFromHtml(html);
				if (verifyGeniusLabelMatches(pageLabel, candidate)) {
					const plain = extractGeniusLyricsFromHtml(html);
					if (plain) return { plainLyrics: plain, source: 'genius-slug' };
				}
			}
		} catch {
			// Continue
		}
	}

	try {
		const q = candidate.artist ? `${candidate.artist} ${candidate.title}` : candidate.title;
		const res = await electronFetch(
			`https://genius.com/api/search/multi?per_page=5&q=${encodeURIComponent(q)}`,
			{ headers: { Accept: 'application/json', Referer: 'https://genius.com/' }, timeoutMs: 5000 }
		);
		if (!res.ok) return null;
		const data = (await res.json()) as GeniusSearchMultiResponse;
		let bestUrl: string | null = null;
		let bestScore = 0;

		for (const section of data.response?.sections || []) {
			if (section.type !== 'song' && section.type !== 'top_hit') continue;
			for (const hit of section.hits || []) {
				if (hit.type !== 'song' || !hit.result?.url || hit.result.lyrics_state === 'unreleased') {
					continue;
				}
				const score = computeMatchScore(
					candidate.artist,
					candidate.title,
					hit.result.artist_names || hit.result.primary_artist?.name || '',
					hit.result.title || hit.result.title_with_featured || ''
				);
				if (score >= 0.82 && score > bestScore) {
					bestScore = score;
					bestUrl = hit.result.url;
				}
			}
		}
		if (!bestUrl) return null;

		const pageRes = await electronFetch(bestUrl, {
			headers: { Accept: 'text/html,application/xhtml+xml', Referer: 'https://genius.com/' },
			timeoutMs: 5500,
		});
		if (!pageRes.ok) return null;
		const html = await pageRes.text();
		const pageLabel = extractGeniusPageLabelFromHtml(html);
		if (pageLabel && !verifyGeniusLabelMatches(pageLabel, candidate)) return null;
		const plain = extractGeniusLyricsFromHtml(html);
		return plain ? { plainLyrics: plain, source: 'genius-api' } : null;
	} catch {
		return null;
	}
}

async function waitForSelector(
	win: BrowserWindow,
	selector: string,
	maxMs = 7000
): Promise<boolean> {
	const started = Date.now();
	while (Date.now() - started < maxMs) {
		if (win.isDestroyed()) return false;
		try {
			const found = (await win.webContents.executeJavaScript(
				`Boolean(document.querySelector(${JSON.stringify(selector)}))`
			)) as boolean;
			if (found) return true;
		} catch {
			return false;
		}
		await new Promise(resolve => setTimeout(resolve, 350));
	}
	return false;
}

async function fetchGeniusViaHiddenWindow(candidate: QueryCandidate): Promise<LyricsResult | null> {
	let win: BrowserWindow | null = null;
	try {
		const [ddgUrl] = await Promise.all([findGeniusUrlViaDuckDuckGo(candidate)]);
		const slugUrl = buildGeniusSlugUrl(candidate.artist, candidate.title);

		win = new BrowserWindow({
			show: false,
			width: 1100,
			height: 800,
			webPreferences: {
				sandbox: true,
				contextIsolation: true,
				nodeIntegration: false,
				partition: 'persist:unisono-lyrics',
			},
		});
		win.webContents.setAudioMuted(true);
		win.webContents.setUserAgent(USER_AGENT);

		const loadWithTimeout = async (url: string, ms: number): Promise<void> => {
			await Promise.race([
				win!.loadURL(url).catch(() => undefined),
				new Promise<void>(resolve => setTimeout(resolve, ms)),
			]);
		};

		const extractFromDom = async (): Promise<string> => {
			await waitForSelector(
				win!,
				'[data-lyrics-container="true"], [class*="Lyrics__Container"]',
				3800
			);
			const payload = (await win!.webContents.executeJavaScript(`
(() => {
const ogMeta = document.querySelector('meta[property="og:title"]');
const pageLabel = (ogMeta && ogMeta.getAttribute('content')) || document.title || '';
const nodes = Array.from(document.querySelectorAll('[data-lyrics-container="true"], [class*="Lyrics__Container"]'));
if (!nodes.length) return { pageLabel, text: '' };
const text = nodes.map(node => {
const clone = node.cloneNode(true);
clone.querySelectorAll('[data-exclude-from-selection="true"]').forEach(el => el.remove());
return (clone.innerText || '').trim();
}).filter(Boolean).join('\\n\\n');
return { pageLabel, text };
})()
`)) as { pageLabel: string; text: string };
			if (!verifyGeniusLabelMatches(payload?.pageLabel || '', candidate)) {
				return '';
			}
			return cleanPlainLyrics(payload?.text || '');
		};

		const directUrls = Array.from(
			new Set([ddgUrl, slugUrl].filter((u): u is string => Boolean(u)))
		);
		for (const url of directUrls) {
			console.log('[LyricsProvider] Genius BrowserWindow try:', url);
			await loadWithTimeout(url, 5000);
			const cleaned = await extractFromDom();
			if (cleaned.length > 20) {
				return { plainLyrics: cleaned, source: 'genius-browser' };
			}
		}

		// Final fallback: Genius search page inside BrowserWindow
		const q = candidate.artist ? `${candidate.artist} ${candidate.title}` : candidate.title;
		await loadWithTimeout(`https://genius.com/search?q=${encodeURIComponent(q)}`, 5000);
		await waitForSelector(win, 'a[href*="-lyrics"]', 3500);

		const links = (await win.webContents.executeJavaScript(`
(() => {
const out = [];
document.querySelectorAll('a[href*="-lyrics"]').forEach(a => {
const href = a.href || '';
const text = (a.innerText || '').trim();
if (href.includes('genius.com/') && text) out.push({ href, text });
});
return out.slice(0, 12);
})()
`)) as Array<{ href: string; text: string }>;

		let targetUrl: string | null = null;
		let bestScore = 0;
		for (const item of links) {
			const score = computeCombinedLabelScore(candidate.artist, candidate.title, item.text);
			if (score >= 0.82 && score > bestScore) {
				bestScore = score;
				targetUrl = item.href;
			}
		}

		if (!targetUrl) return null;
		await loadWithTimeout(targetUrl, 7500);
		const cleaned = await extractFromDom();
		return cleaned.length > 20 ? { plainLyrics: cleaned, source: 'genius-browser-search' } : null;
	} catch (err) {
		console.warn('[LyricsProvider] Genius BrowserWindow failed:', err);
		return null;
	} finally {
		if (win && !win.isDestroyed()) {
			win.destroy();
		}
	}
}

// ============================================================================
// 6. Megalobiz, AZLyrics, Lyrics.ovh
// ============================================================================

async function fetchFromMegalobiz(candidate: QueryCandidate): Promise<LyricsResult | null> {
	try {
		const q = candidate.artist ? `${candidate.artist} ${candidate.title}` : candidate.title;
		const res = await electronFetch(
			`https://www.megalobiz.com/search/all?qry=${encodeURIComponent(q)}`,
			{ headers: { Accept: 'text/html' }, timeoutMs: 6000 }
		);
		if (!res.ok) return null;
		const html = await res.text();
		const linkRegex = /<a[^>]+href="(\/lrc\/maker\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
		let bestHref: string | null = null;
		let bestScore = 0;
		let m: RegExpExecArray | null;
		while ((m = linkRegex.exec(html)) !== null) {
			const label = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' ').trim());
			const score = computeCombinedLabelScore(candidate.artist, candidate.title, label);
			if (score >= 0.82 && score > bestScore) {
				bestScore = score;
				bestHref = m[1];
			}
		}
		if (!bestHref) return null;
		const pageRes = await electronFetch(`https://www.megalobiz.com${bestHref}`, {
			headers: { Accept: 'text/html' },
			timeoutMs: 6000,
		});
		if (!pageRes.ok) return null;
		const lrcMatch = (await pageRes.text()).match(
			/<span[^>]+id="lrc_\d+_details"[^>]*>([\s\S]*?)<\/span>/i
		);
		if (!lrcMatch) return null;
		const lrc = decodeHtmlEntities(
			lrcMatch[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
		).trim();
		return hasLrcTimestamps(lrc)
			? { syncedLyrics: lrc, plainLyrics: stripLrcTimestamps(lrc), source: 'megalobiz' }
			: null;
	} catch {
		return null;
	}
}

async function fetchFromLyricsOvh(candidate: QueryCandidate): Promise<LyricsResult | null> {
	if (!candidate.artist || isUnknownArtistName(candidate.artist)) return null;
	try {
		const res = await electronFetch(
			`https://api.lyrics.ovh/v1/${encodeURIComponent(candidate.artist)}/${encodeURIComponent(candidate.title)}`,
			{ headers: { Accept: 'application/json' }, timeoutMs: 4500 }
		);
		if (!res.ok) return null;
		const data = (await res.json()) as { lyrics?: string };
		if (!data.lyrics) return null;
		// Lyrics.ovh frequently returns fuzzy/wrong songs without metadata; only accept if header confirms artist + title
		const headerMatch = data.lyrics.match(/^Paroles de la chanson\s+(.+?)\s+par\s+([^\r\n]+)/i);
		if (!headerMatch) return null;
		const headerScore = computeMatchScore(
			candidate.artist,
			candidate.title,
			headerMatch[2].trim(),
			headerMatch[1].trim()
		);
		if (headerScore < 0.82) return null;
		const plain = cleanPlainLyrics(data.lyrics.replace(/^Paroles de la chanson .+?\n+/i, ''));
		return plain.length > 25 ? { plainLyrics: plain, source: 'lyrics.ovh' } : null;
	} catch {
		return null;
	}
}

// ============================================================================
// Main fast parallel pipeline
// ============================================================================

function pickBestResult(settled: PromiseSettledResult<LyricsResult | null>[]): {
	synced: LyricsResult | null;
	plain: LyricsResult | null;
} {
	let synced: LyricsResult | null = null;
	let plain: LyricsResult | null = null;
	for (const item of settled) {
		if (item.status !== 'fulfilled' || !item.value) continue;
		if (!synced && item.value.syncedLyrics) synced = item.value;
		if (!plain && item.value.plainLyrics) plain = item.value;
	}
	return { synced, plain };
}

const pendingLyricsRequests = new Map<string, Promise<LyricsResult>>();
const notFoundLyricsCache = new Map<string, number>();
const NOT_FOUND_TTL_MS = 10 * 60 * 1000;

export async function fetchLyrics(artist: string, title: string): Promise<LyricsResult> {
	const key = getCacheKey(artist, title);

	const missedAt = notFoundLyricsCache.get(key);
	if (missedAt && Date.now() - missedAt < NOT_FOUND_TTL_MS) {
		return { error: 'Lyrics not found' };
	}

	const inFlight = pendingLyricsRequests.get(key);
	if (inFlight) {
		return inFlight;
	}

	const task = fetchLyricsInternal(key, artist, title).finally(() => {
		pendingLyricsRequests.delete(key);
	});
	pendingLyricsRequests.set(key, task);
	return task;
}

async function fetchLyricsInternal(
	key: string,
	artist: string,
	title: string
): Promise<LyricsResult> {
	const local = await searchLocalLrcFiles(artist, title);
	if (local) {
		setCachedLyrics(key, local);
		return local;
	}

	const cached = getCachedLyrics(key);
	if (cached) {
		console.log('[LyricsProvider] Cache hit:', key, '| source:', cached.source);
		return cached;
	}

	const candidates = buildQueryCandidates(artist, title);
	if (candidates.length === 0) return { error: 'Lyrics not found' };

	console.log('[LyricsProvider] Searching:', { artist, title, candidates });
	const primary = candidates[0];

	// Phase 1: All fast sources in parallel (~5s max)
	const phase1 = pickBestResult(
		await Promise.allSettled([
			fetchFromLrcLib(primary),
			fetchFromNetEase(primary),
			fetchFromKuGou(primary),
			fetchFromGeniusFast(primary),
			fetchFromLyricsOvh(primary),
		])
	);

	if (phase1.synced) {
		console.log('[LyricsProvider] Found synced via:', phase1.synced.source);
		setCachedLyrics(key, phase1.synced);
		return phase1.synced;
	}
	if (phase1.plain) {
		console.log('[LyricsProvider] Found plain via:', phase1.plain.source);
		setCachedLyrics(key, phase1.plain);
		return phase1.plain;
	}

	// Phase 2: Secondary candidates (if title had dashes / multiple artists)
	if (candidates.length > 1) {
		const alt = candidates[1];
		const phase2 = pickBestResult(
			await Promise.allSettled([
				fetchFromLrcLib(alt),
				fetchFromNetEase(alt),
				fetchFromGeniusFast(alt),
			])
		);
		const winner = phase2.synced || phase2.plain;
		if (winner) {
			console.log('[LyricsProvider] Found alt via:', winner.source);
			setCachedLyrics(key, winner);
			return winner;
		}
	}

	// Phase 3: Heavy fallback — Megalobiz + Real Chromium BrowserWindow for Genius
	const phase3 = pickBestResult(
		await Promise.allSettled([fetchFromMegalobiz(primary), fetchGeniusViaHiddenWindow(primary)])
	);

	const finalWinner = phase3.synced || phase3.plain;
	if (finalWinner) {
		console.log('[LyricsProvider] Found fallback via:', finalWinner.source);
		setCachedLyrics(key, finalWinner);
		return finalWinner;
	}

	console.log('[LyricsProvider] Not found for:', { artist, title });
	notFoundLyricsCache.set(key, Date.now());
	return { error: 'Lyrics not found' };
}

// ============================================================================
// 7. Strict Search By Lyrics Snippet
// ============================================================================

function findStrictSnippetInLyrics(
	rawLyrics: string,
	normSnippet: string,
	snippetTokens: string[]
): { score: number; matchedLine: string } | null {
	const plain = hasLrcTimestamps(rawLyrics) ? stripLrcTimestamps(rawLyrics) : rawLyrics;
	const lines = plain
		.split(/\r?\n/)
		.map(l => l.trim())
		.filter(Boolean);
	if (lines.length === 0) return null;

	const minTokenMatches =
		snippetTokens.length <= 2
			? snippetTokens.length
			: Math.max(2, Math.ceil(snippetTokens.length * 0.75));

	let best: { score: number; matchedLine: string } | null = null;

	for (let i = 0; i < lines.length; i++) {
		const window2 = i + 1 < lines.length ? `${lines[i]} / ${lines[i + 1]}` : lines[i];
		const window3 =
			i + 2 < lines.length ? `${lines[i]} / ${lines[i + 1]} / ${lines[i + 2]}` : window2;
		const normWindow2 = normalizeForMatch(window2);
		const normWindow3 = normalizeForMatch(window3);
		if (!normWindow2) continue;

		// Точное совпадение фразы подряд (в пределах 1–3 соседних строк)
		if (normWindow2.includes(normSnippet) || normWindow3.includes(normSnippet)) {
			const exactSingle = normalizeForMatch(lines[i]).includes(normSnippet);
			const exactDouble = normWindow2.includes(normSnippet);
			return {
				score: 1.0,
				matchedLine: exactSingle ? lines[i] : exactDouble ? window2 : window3,
			};
		}

		const windowTokens = new Set(tokenizeStrict(normWindow3));
		let hits = 0;
		for (const tok of snippetTokens) {
			if (windowTokens.has(tok)) hits++;
		}
		if (hits >= minTokenMatches) {
			const ratio = hits / snippetTokens.length;
			const matchedLine =
				tokenizeStrict(normWindow2).filter(t => snippetTokens.includes(t)).length >= minTokenMatches
					? window2
					: window3;
			if (!best || ratio > best.score) {
				best = { score: ratio * 0.92, matchedLine };
			}
		}
	}

	return best;
}

interface GeniusLyricSearchResponse {
	response?: {
		sections?: Array<{
			type?: string;
			hits?: Array<{
				type?: string;
				highlights?: Array<{ property?: string; value?: string }>;
				result?: {
					title?: string;
					artist_names?: string;
					primary_artist?: { name?: string };
				};
			}>;
		}>;
	};
}

export async function searchTracksByLyrics(snippet: string): Promise<LyricsSearchMatch[]> {
	const cleaned = snippet.trim();
	const normSnippet = normalizeForMatch(cleaned);
	const snippetTokens = Array.from(new Set(tokenizeStrict(normSnippet)));
	// Минимум 2 осмысленных слова, чтобы не ловить случайные совпадения по одному слову
	if (normSnippet.length < 5 || snippetTokens.length < 2) {
		return [];
	}

	const matches = new Map<string, LyricsSearchMatch>();
	const register = (hit: LyricsSearchMatch): void => {
		const artist = cleanArtistName(hit.artist);
		const title = cleanTrackTitle(hit.title);
		if (!artist || !title) return;
		const dedupeKey = `${normalizeForMatch(artist)}|${normalizeForMatch(title)}`;
		const prev = matches.get(dedupeKey);
		if (!prev || hit.score > prev.score) {
			matches.set(dedupeKey, { ...hit, artist, title });
		}
	};

	// 1. Локальный кэш текстов (мгновенно)
	loadCache();
	for (const [cacheKey, entry] of Object.entries(lyricsCache)) {
		const body = entry.plainLyrics || entry.syncedLyrics;
		if (!body) continue;
		const parts = cacheKey.split('|');
		const artist = parts.length >= 3 ? parts[1] : parts[0];
		const title = parts.length >= 3 ? parts[2] : parts[1];
		if (!artist || !title) continue;
		const found = findStrictSnippetInLyrics(body, normSnippet, snippetTokens);
		if (found) {
			register({
				artist,
				title,
				matchedLine: found.matchedLine,
				score: found.score,
				source: 'cache',
			});
		}
	}

	// 2. LRCLIB + Genius dedicated lyric search + Genius multi-search параллельно
	const [lrclibRes, geniusLyricRes, geniusRes] = await Promise.allSettled([
		electronFetch(`${LRC_LIB_BASE_URL}/api/search?q=${encodeURIComponent(cleaned)}`, {
			headers: { Accept: 'application/json' },
			timeoutMs: 5500,
		}).then(async res => (res.ok ? ((await res.json()) as LrcLibItem[]) : [])),
		electronFetch(
			`https://genius.com/api/search/lyric?per_page=10&q=${encodeURIComponent(cleaned)}`,
			{
				headers: { Accept: 'application/json', Referer: 'https://genius.com/' },
				timeoutMs: 5500,
			}
		).then(async res => (res.ok ? ((await res.json()) as GeniusLyricSearchResponse) : null)),
		electronFetch(
			`https://genius.com/api/search/multi?per_page=8&q=${encodeURIComponent(cleaned)}`,
			{
				headers: { Accept: 'application/json', Referer: 'https://genius.com/' },
				timeoutMs: 5500,
			}
		).then(async res => (res.ok ? ((await res.json()) as GeniusLyricSearchResponse) : null)),
	]);

	if (lrclibRes.status === 'fulfilled' && Array.isArray(lrclibRes.value)) {
		for (const item of lrclibRes.value) {
			const body = item.plainLyrics || item.syncedLyrics;
			if (!body || !item.artistName || !item.trackName) continue;
			const found = findStrictSnippetInLyrics(body, normSnippet, snippetTokens);
			if (found) {
				register({
					artist: item.artistName,
					title: item.trackName,
					matchedLine: found.matchedLine,
					score: found.score,
					source: 'lrclib',
				});
			}
		}
	}

	const processGeniusResponse = (payload: GeniusLyricSearchResponse | null): void => {
		if (!payload?.response?.sections) return;
		for (const section of payload.response.sections) {
			if (section.type !== 'lyric' && section.type !== 'top_hit') continue;
			for (const hit of section.hits ?? []) {
				const artist = hit.result?.artist_names || hit.result?.primary_artist?.name || '';
				const title = hit.result?.title || '';
				if (!artist || !title) continue;
				const lyricHighlight = (hit.highlights ?? [])
					.filter(h => h.property === 'lyrics' && h.value)
					.map(h => h.value!)
					.join('\n');
				if (!lyricHighlight) continue;
				const found = findStrictSnippetInLyrics(lyricHighlight, normSnippet, snippetTokens);
				if (found) {
					register({
						artist,
						title,
						matchedLine: found.matchedLine,
						score: found.score,
						source: 'genius',
					});
				}
			}
		}
	};

	if (geniusLyricRes.status === 'fulfilled') {
		processGeniusResponse(geniusLyricRes.value);
	}
	if (geniusRes.status === 'fulfilled') {
		processGeniusResponse(geniusRes.value);
	}

	return [...matches.values()].sort((a, b) => b.score - a.score).slice(0, 10);
}

export function getLyricsWithOffset(
	artist: string,
	title: string
): Promise<LyricsResult & { offsetMs: number }> {
	return fetchLyrics(artist, title).then(result => ({
		...result,
		offsetMs: loadLyricsOffset(artist, title),
	}));
}
