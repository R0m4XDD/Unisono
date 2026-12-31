import { app, net, BrowserWindow, session } from 'electron';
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

export interface ManualLyricsCandidate {
	id: string;
	title: string;
	artist: string;
	source: 'lrclib' | 'netease' | 'kugou' | 'genius';
	hasSynced: boolean;
	duration?: number;
	url?: string;
	providerId?: string;
	syncedLyrics?: string;
	plainLyrics?: string;
}

const LRC_LIB_BASE_URL = 'https://lrclib.net';
const CACHE_PATH = path.join(app.getPath('userData'), '.unisono-lyrics-cache.json');
const OFFSETS_PATH = path.join(app.getPath('userData'), '.unisono-lyrics-offsets.json');

const CHROME_VER = process.versions.chrome || '130.0.0.0';
const USER_AGENT = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_VER} Safari/537.36`;

interface LyricsCache {
	[key: string]: LyricsResult & { timestamp: number; pinned?: boolean };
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
	const timeoutMs = options?.timeoutMs ?? 3000;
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

function getCachedLyrics(key: string): (LyricsResult & { pinned?: boolean }) | null {
	loadCache();
	const cached = lyricsCache[key];
	if (
		cached &&
		cached.source !== 'musixmatch' &&
		(cached.pinned || Date.now() - cached.timestamp < CACHE_TTL) &&
		(cached.syncedLyrics || cached.plainLyrics)
	) {
		return {
			syncedLyrics: cached.syncedLyrics,
			plainLyrics: cached.plainLyrics,
			source: cached.source,
			pinned: cached.pinned,
		};
	}
	return null;
}

function setCachedLyrics(key: string, lyrics: LyricsResult, pinned = false): void {
	if (!lyrics.syncedLyrics && !lyrics.plainLyrics) return;
	loadCache();
	lyricsCache[key] = {
		...lyrics,
		timestamp: Date.now(),
		...(pinned ? { pinned: true } : {}),
	};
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
	/\s*[([](?:[^)\]]*(?:official|audio|video|lyric|lyrics|mv|clip|клип|кліп|премьера|без диалогов|slowed|reverb|speed\s*up|sped\s*up|speedup|nightcore|daycore|remix|rmx|edit|version|ver\.?|remaster|live|acoustic|instrumental|explicit|clean|hd|hq|4k|prod\.?|produced|feat\.?|ft\.?|type\s*beat|reupload|snippet|teaser|demo|loop|ускор|замедл|сниппет|перезалив|оригинал)[^)\]]*)[)\]]/gi;

const ALL_BRACKETS_RE = /\s*(?:\([^)]*\)|\[[^\]]*\]|\{[^}]*\}|【[^】]*】|《[^》]*》)/g;
const FEAT_TAIL_RE = /\s+(?:feat\.?|ft\.?|featuring|with|w\/|при\s+уч\.?)\s+.+$/i;
const PROD_TAIL_RE = /\s*\b(?:prod\.?|produced)\s*(?:by\s+)?[^([|\n]+$/i;
const HASHTAG_RE = /#[\p{L}\p{N}_-]+/gu;
const EMOJI_RE = /[\p{Extended_Pictographic}\uFE0F]/gu;
const INVISIBLE_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

const VARIANT_GUARD_RE =
	/\b(?:speed\s*up|sped\s*up|speedup|slowed|reverb|nightcore|daycore|remix|rmx|live|acoustic|instrumental|cover|karaoke|snippet|demo|loop)\b|ускор|замедл|ремикс|кавер|минус|лайв|сниппет/i;

const EMBEDDED_ARTIST_NOISE_RE =
	/\b(?:official|audio|video|lyric|lyrics|mv|clip|slowed|reverb|speed|sped|up|nightcore|daycore|remix|rmx|edit|version|ver|remaster|live|acoustic|instrumental|explicit|clean|hd|hq|4k|prod|produced|by|reupload|snippet|teaser|demo|loop|bonus|track|deluxe|album|ep|lp|mixtape|original|cover|karaoke|bass|boost|8d|16d|type|beat|music|channel|archive|vault|unreleased|part|pt|vol|v\d+)\b|клип|кліп|ускор|замедл|ремикс|кавер|сниппет|перезалив|оригинал|премьера/i;

function stripDecorations(raw: string): string {
	return raw
		.replace(INVISIBLE_RE, '')
		.replace(/\u00A0/g, ' ')
		.replace(EMOJI_RE, ' ')
		.replace(HASHTAG_RE, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function splitCamelCase(raw: string): string {
	return raw
		.replace(/([a-zа-яёіїєґ])([A-ZА-ЯЁІЇЄҐ])/g, '$1 $2')
		.replace(/([A-ZА-ЯЁІЇЄҐ]+)([A-ZА-ЯЁІЇЄҐ][a-zа-яёіїєґ])/g, '$1 $2')
		.replace(/\s+/g, ' ')
		.trim();
}

function trimEdgePunct(raw: string): string {
	return raw.replace(/^[\s\-—–+~•·:/,;]+|[\s\-—–+~•·:/,;]+$/g, '').trim();
}

function cleanTrackTitle(raw: string): string {
	const cleaned = stripDecorations(raw)
		.replace(JUNK_BRACKETS_RE, ' ')
		.replace(PROD_TAIL_RE, '')
		.replace(FEAT_TAIL_RE, '')
		.replace(/\s*\|\s*.+$/, '')
		.replace(/\s+/g, ' ');
	return trimEdgePunct(cleaned);
}

function cleanTrackTitleStrict(raw: string): string {
	const base = stripDecorations(raw);
	const withoutBrackets = base.replace(ALL_BRACKETS_RE, ' ');
	const chosen =
		withoutBrackets.replace(/[^\p{L}\p{N}]/gu, '').length >= 2 ? withoutBrackets : base;
	const cleaned = chosen
		.replace(/\s*\|\s*.+$/, '')
		.replace(PROD_TAIL_RE, '')
		.replace(/\s+\+\s+.+$/, '')
		.replace(FEAT_TAIL_RE, '')
		.replace(/\s+/g, ' ');
	return trimEdgePunct(cleaned) || cleanTrackTitle(raw);
}

function cleanArtistName(raw: string): string {
	return stripDecorations(raw)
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
	return stripDecorations(str)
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

function extractEmbeddedArtistsFromTitle(rawTitle: string, baseArtist: string): string[] {
	const chunks: string[] = [];
	const bracketRe = /[([{【《]([^)\]}】》]+)[)\]}】》]/g;
	let m: RegExpExecArray | null;
	while ((m = bracketRe.exec(rawTitle)) !== null) {
		if (m[1]) chunks.push(m[1]);
	}

	const withoutBrackets = stripDecorations(rawTitle).replace(ALL_BRACKETS_RE, ' ');
	const featMatch = withoutBrackets.match(
		/(?:feat\.?|ft\.?|featuring|with|w\/|при\s+уч\.?)\s+(.+)$/i
	);
	if (featMatch?.[1]) chunks.push(featMatch[1]);
	const plusMatch = withoutBrackets.match(/\s+\+\s+(.+)$/);
	if (plusMatch?.[1]) chunks.push(plusMatch[1]);

	const baseNorm = normalizeForMatch(baseArtist);
	const seen = new Set<string>();
	const results: string[] = [];

	for (const rawChunk of chunks) {
		const cleanedChunk = stripDecorations(rawChunk)
			.replace(/\b(?:prod\.?|produced)\s*(?:by\s+)?[^+&,/;|]+/gi, ' ')
			.replace(/\b(?:feat\.?|ft\.?|featuring|with|w\/|при\s+уч\.?)\b/gi, ' ');

		const parts = cleanedChunk.split(/\s*(?:\+|&|,|;|\/|\||×)\s*/);
		for (const part of parts) {
			const candidate = trimEdgePunct(part).replace(/\s+/g, ' ');
			if (candidate.length < 2 || candidate.length > 42) continue;
			if (/^(?:19|20)\d{2}$/.test(candidate)) continue;
			if (EMBEDDED_ARTIST_NOISE_RE.test(candidate)) continue;
			const norm = normalizeForMatch(candidate);
			if (!norm || norm.length < 2 || /^d+$/.test(norm)) continue;
			if (
				baseNorm &&
				(norm === baseNorm || norm.replace(/\s+/g, '') === baseNorm.replace(/\s+/g, ''))
			) {
				continue;
			}
			if (seen.has(norm)) continue;
			seen.add(norm);
			results.push(candidate);
		}
	}

	// Предпочитаем кандидатов, которые стояли ближе к "+" или "feat." (обычно там реальный артист, а не тег релиза)
	return results.slice(0, 4).reverse();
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

	for (const tp of targetParts) {
		const tpc = tp.replace(/\s+/g, '');
		for (const cp of candParts) {
			const cpc = cp.replace(/\s+/g, '');
			if (tp === cp || (tpc.length >= 3 && tpc === cpc)) return 1.0;
		}
	}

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

function scoreNormalizedTitlePair(normTargetTitle: string, normCandTitle: string): number {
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

function computeTitleScore(targetTitle: string, candTitle: string): number {
	const primary = scoreNormalizedTitlePair(
		normalizeForMatch(cleanTrackTitle(targetTitle)),
		normalizeForMatch(cleanTrackTitle(candTitle))
	);
	if (primary >= 0.8) return primary;

	// Не склеиваем оригинал и ремикс/speed up/slowed через агрессивную очистку скобок
	const targetVariant = VARIANT_GUARD_RE.test(targetTitle);
	const candVariant = VARIANT_GUARD_RE.test(candTitle);
	if (targetVariant !== candVariant) return primary;

	const strict = scoreNormalizedTitlePair(
		normalizeForMatch(cleanTrackTitleStrict(targetTitle)),
		normalizeForMatch(cleanTrackTitleStrict(candTitle))
	);
	return Math.max(primary, strict * 0.95);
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
	const cleanedLabel = stripDecorations(combinedLabel)
		.replace(/\s*\|\s*genius(?:\s+lyrics)?$/i, '')
		.replace(/\s+lyrics$/i, '')
		.trim();
	if (!cleanedLabel) return 0;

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

	const normLabel = normalizeForMatch(cleanedLabel);
	const normTitle = normalizeForMatch(cleanTrackTitleStrict(targetTitle));
	if (!normLabel || !normTitle) return 0;

	const labelTokens = tokenizeStrict(normLabel).filter(t => !COMBINED_LABEL_NOISE.has(t));
	const labelTokenSet = new Set(labelTokens);
	const compactLabel = labelTokens.join('');

	const titleTokens = tokenizeStrict(normTitle);
	if (titleTokens.length === 0) return 0;

	const titleMatched =
		titleTokens.every(t => labelTokenSet.has(t)) ||
		(titleTokens.join('').length >= 4 && compactLabel.includes(titleTokens.join('')));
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
		const a = cleanArtistName(artist);
		const t = trimEdgePunct(title);
		if (!t) return;
		const key = `${a.toLowerCase()}|${t.toLowerCase()}`;
		if (seen.has(key)) return;
		seen.add(key);
		list.push({ artist: a, title: t });
	};

	const baseArtist = cleanArtistName(rawArtist);
	const softTitle = cleanTrackTitle(rawTitle);
	const strictTitle = cleanTrackTitleStrict(rawTitle);
	const camelTitle = splitCamelCase(strictTitle);
	const primaryArtist = extractPrimaryArtist(baseArtist);
	const embeddedArtists = extractEmbeddedArtistsFromTitle(rawTitle, baseArtist);
	const hasKnownArtist = !isUnknownArtistName(baseArtist);

	// 1. Основной запрос (самый строгий — для нормальных треков)
	push(baseArtist, softTitle);
	if (strictTitle && strictTitle !== softTitle) {
		push(baseArtist, strictTitle);
	}
	if (camelTitle && camelTitle !== strictTitle) {
		push(baseArtist, camelTitle);
	}
	if (primaryArtist && primaryArtist !== baseArtist) {
		push(primaryArtist, strictTitle || softTitle);
	}

	// 2. Вторичные запросы: извлечённые артисты из скобок / + / feat. (например "Cowboy Cliqua" + "Flower Touch")
	for (const emb of embeddedArtists) {
		push(emb, strictTitle || softTitle);
		if (camelTitle && camelTitle !== strictTitle) {
			push(emb, camelTitle);
		}
	}

	// 3. Разделение по тире (на случай перезалива "РеальныйАртист - Название" при чужом имени канала)
	const titleNoDecor = stripDecorations(rawTitle);
	const dashMatch = titleNoDecor.match(/^(.+?)\s+[-—–]\s+(.+)$/);
	if (dashMatch) {
		const left = cleanTrackTitleStrict(dashMatch[1]);
		const right = cleanTrackTitleStrict(dashMatch[2]);
		if (hasKnownArtist) {
			if (computeArtistScore(baseArtist, left) >= 0.85 && right) {
				push(baseArtist, right);
			} else if (computeArtistScore(baseArtist, right) >= 0.85 && left) {
				push(baseArtist, left);
			} else if (
				left.length >= 2 &&
				left.length <= 36 &&
				right.length >= 2 &&
				!EMBEDDED_ARTIST_NOISE_RE.test(left)
			) {
				push(extractPrimaryArtist(left), right);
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

	return list.slice(0, 6);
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
			const res = await electronFetch(url, { headers, timeoutMs: 2800 });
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
			timeoutMs: 3000,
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
			{ headers, timeoutMs: 2800 }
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
			{ headers, timeoutMs: 2800 }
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
			{ timeoutMs: 2800 }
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
			{ timeoutMs: 2800 }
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

function buildGeniusSlugUrls(artist: string, title: string): string[] {
	const a = artist.trim();
	const t = title.trim();
	if (!a || !t) return [];
	const slugify = (s: string): string =>
		transliterateCyrillic(s.normalize('NFKC'))
			.replace(/['’ʼ"]/g, '')
			.replace(/&/g, 'and')
			.replace(/[^a-z0-9]+/gi, '-')
			.replace(/^-+|-+$/g, '');
	const variants = [t, splitCamelCase(t)];
	const urls: string[] = [];
	const seen = new Set<string>();
	for (const vt of variants) {
		const slug = slugify(`${a}-${vt}`).toLowerCase();
		if (!slug || slug.length < 3 || seen.has(slug)) continue;
		seen.add(slug);
		const capitalized = slug.charAt(0).toUpperCase() + slug.slice(1);
		urls.push(`https://genius.com/${encodeURIComponent(capitalized)}-lyrics`);
	}
	return urls;
}

function buildGeniusSlugUrl(artist: string, title: string): string | null {
	return buildGeniusSlugUrls(artist, title)[0] ?? null;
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
			{ headers: { Accept: 'text/html' }, timeoutMs: 3000 }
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
				timeoutMs: 2800,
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
			{ headers: { Accept: 'application/json', Referer: 'https://genius.com/' }, timeoutMs: 2800 }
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
			timeoutMs: 3000,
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

const LYRICS_SESSION_PARTITION = 'unisono-lyrics-ephemeral';
let lyricsSessionConfigured = false;
let activeLyricsWindow: BrowserWindow | null = null;

function ensureSanitizedLyricsSession(): void {
	if (lyricsSessionConfigured) return;
	lyricsSessionConfigured = true;
	const ses = session.fromPartition(LYRICS_SESSION_PARTITION);
	ses.webRequest.onBeforeRequest((details, callback) => {
		const rt = details.resourceType;
		// Block all ad subframes, media, images, fonts, beacons to prevent Chromium from
		// spawning dozens of site-isolated ad-iframe processes per Genius lookup.
		if (
			rt === 'subFrame' ||
			rt === 'image' ||
			rt === 'media' ||
			rt === 'font' ||
			rt === 'object' ||
			rt === 'ping' ||
			rt === 'cspReport' ||
			rt === 'stylesheet'
		) {
			callback({ cancel: true });
			return;
		}
		try {
			const host = new URL(details.url).hostname.toLowerCase();
			const allowed =
				host === 'genius.com' ||
				host.endsWith('.genius.com') ||
				host.endsWith('.genius.it') ||
				host === 'challenges.cloudflare.com' ||
				host.endsWith('.cloudflare.com');
			if (!allowed) {
				callback({ cancel: true });
				return;
			}
		} catch {
			callback({ cancel: true });
			return;
		}
		callback({ cancel: false });
	});
}

function createSanitizedLyricsWindow(width: number, height: number): BrowserWindow {
	ensureSanitizedLyricsSession();
	// Guarantee at most 1 hidden lyrics BrowserWindow exists at any time
	if (activeLyricsWindow && !activeLyricsWindow.isDestroyed()) {
		try {
			activeLyricsWindow.destroy();
		} catch {
			// Ignore
		}
	}
	const win = new BrowserWindow({
		show: false,
		skipTaskbar: true,
		width,
		height,
		webPreferences: {
			sandbox: true,
			contextIsolation: true,
			nodeIntegration: false,
			images: false,
			webgl: false,
			partition: LYRICS_SESSION_PARTITION,
		},
	});
	win.webContents.setAudioMuted(true);
	win.webContents.setUserAgent(USER_AGENT);
	win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
	activeLyricsWindow = win;
	win.on('closed', () => {
		if (activeLyricsWindow === win) {
			activeLyricsWindow = null;
		}
	});
	return win;
}

async function fetchGeniusViaHiddenWindow(
	candidatesInput: QueryCandidate | QueryCandidate[]
): Promise<LyricsResult | null> {
	const candidates = (Array.isArray(candidatesInput) ? candidatesInput : [candidatesInput]).slice(
		0,
		2
	);
	if (candidates.length === 0) return null;

	let win: BrowserWindow | null = null;
	const deadline = Date.now() + 5500;
	try {
		const ddgSettled = await Promise.allSettled(candidates.map(c => findGeniusUrlViaDuckDuckGo(c)));

		win = createSanitizedLyricsWindow(1100, 800);

		const loadWithTimeout = async (url: string, ms: number): Promise<void> => {
			await Promise.race([
				win!.loadURL(url).catch(() => undefined),
				new Promise<void>(resolve => setTimeout(resolve, ms)),
			]);
		};

		const extractFromDom = async (cand: QueryCandidate): Promise<string> => {
			await waitForSelector(
				win!,
				'[data-lyrics-container="true"], [class*="Lyrics__Container"]',
				1900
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
			if (!verifyGeniusLabelMatches(payload?.pageLabel || '', cand)) {
				return '';
			}
			return cleanPlainLyrics(payload?.text || '');
		};

		for (let i = 0; i < candidates.length; i++) {
			if (Date.now() > deadline) break;
			const cand = candidates[i];
			const ddgItem = ddgSettled[i];
			const ddgUrl = ddgItem && ddgItem.status === 'fulfilled' ? ddgItem.value : null;
			const slugUrls = buildGeniusSlugUrls(cand.artist, cand.title);
			const directUrls = Array.from(
				new Set([ddgUrl, ...slugUrls].filter((u): u is string => Boolean(u)))
			);
			for (const url of directUrls) {
				if (Date.now() > deadline) break;
				console.log('[LyricsProvider] Genius BrowserWindow try:', url);
				await loadWithTimeout(url, 2600);
				const cleaned = await extractFromDom(cand);
				if (cleaned.length > 20) {
					return { plainLyrics: cleaned, source: 'genius-browser' };
				}
			}
		}

		// Финальный проход: страница поиска Genius внутри BrowserWindow для первых 2 кандидатов
		for (const cand of candidates.slice(0, 1)) {
			if (Date.now() > deadline - 1600) break;
			const q = cand.artist ? `${cand.artist} ${cand.title}` : cand.title;
			await loadWithTimeout(`https://genius.com/search?q=${encodeURIComponent(q)}`, 2500);
			await waitForSelector(win, 'a[href*="-lyrics"]', 1700);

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
				const score = computeCombinedLabelScore(cand.artist, cand.title, item.text);
				if (score >= 0.82 && score > bestScore) {
					bestScore = score;
					targetUrl = item.href;
				}
			}

			if (!targetUrl) continue;
			await loadWithTimeout(targetUrl, 2600);
			const cleaned = await extractFromDom(cand);
			if (cleaned.length > 20) {
				return { plainLyrics: cleaned, source: 'genius-browser-search' };
			}
		}

		return null;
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
			{ headers: { Accept: 'text/html' }, timeoutMs: 3200 }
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
			timeoutMs: 3200,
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
	const cached = getCachedLyrics(key);
	if (cached?.pinned) {
		console.log('[LyricsProvider] Pinned cache hit:', key, '| source:', cached.source);
		return {
			syncedLyrics: cached.syncedLyrics,
			plainLyrics: cached.plainLyrics,
			source: cached.source,
		};
	}

	const local = await searchLocalLrcFiles(artist, title);
	if (local) {
		setCachedLyrics(key, local);
		return local;
	}

	if (cached) {
		console.log('[LyricsProvider] Cache hit:', key, '| source:', cached.source);
		return {
			syncedLyrics: cached.syncedLyrics,
			plainLyrics: cached.plainLyrics,
			source: cached.source,
		};
	}

	const candidates = buildQueryCandidates(artist, title);
	if (candidates.length === 0) return { error: 'Lyrics not found' };

	console.log('[LyricsProvider] Searching:', { artist, title, candidates });
	const primary = candidates[0];
	const overallDeadline = Date.now() + 9500;

	const runSearch = async (): Promise<LyricsResult | null> => {
		// Phase 1: Все быстрые источники параллельно (~3 сек)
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
			return phase1.synced;
		}
		if (phase1.plain) {
			console.log('[LyricsProvider] Found plain via:', phase1.plain.source);
			return phase1.plain;
		}

		// Phase 2: Вторичные кандидаты (очищенное название / извлечённые артисты из скобок и +)
		const secondary = candidates.slice(1, 5);
		if (secondary.length > 0 && Date.now() < overallDeadline - 2200) {
			const phase2Promises: Promise<LyricsResult | null>[] = [];
			for (const alt of secondary) {
				phase2Promises.push(fetchFromLrcLib(alt));
				phase2Promises.push(fetchFromNetEase(alt));
				phase2Promises.push(fetchFromGeniusFast(alt));
			}
			const phase2 = pickBestResult(await Promise.allSettled(phase2Promises));
			const winner = phase2.synced || phase2.plain;
			if (winner) {
				console.log('[LyricsProvider] Found alt via:', winner.source);
				return winner;
			}
		}

		// Phase 3: Короткий фолбэк — Megalobiz + скрытый BrowserWindow для Genius
		// Если в кандидатах есть другой извлечённый артист (перезалив) — обязательно ставим его вторым!
		if (Date.now() < overallDeadline - 1500) {
			const altArtistCand = secondary.find(
				c => normalizeForMatch(c.artist) !== normalizeForMatch(primary.artist)
			);
			const browserCandidates = altArtistCand
				? [primary, altArtistCand]
				: [primary, ...(secondary[0] ? [secondary[0]] : [])];

			const phase3 = pickBestResult(
				await Promise.allSettled([
					fetchFromMegalobiz(primary),
					fetchGeniusViaHiddenWindow(browserCandidates),
				])
			);
			const finalWinner = phase3.synced || phase3.plain;
			if (finalWinner) {
				console.log('[LyricsProvider] Found fallback via:', finalWinner.source);
				return finalWinner;
			}
		}

		return null;
	};

	const found = await Promise.race<LyricsResult | null>([
		runSearch(),
		new Promise<null>(resolve => setTimeout(() => resolve(null), 10200)),
	]);

	if (found) {
		setCachedLyrics(key, found);
		return found;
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
			timeoutMs: 3000,
		}).then(async res => (res.ok ? ((await res.json()) as LrcLibItem[]) : [])),
		electronFetch(
			`https://genius.com/api/search/lyric?per_page=10&q=${encodeURIComponent(cleaned)}`,
			{
				headers: { Accept: 'application/json', Referer: 'https://genius.com/' },
				timeoutMs: 3000,
			}
		).then(async res => (res.ok ? ((await res.json()) as GeniusLyricSearchResponse) : null)),
		electronFetch(
			`https://genius.com/api/search/multi?per_page=8&q=${encodeURIComponent(cleaned)}`,
			{
				headers: { Accept: 'application/json', Referer: 'https://genius.com/' },
				timeoutMs: 3000,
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

// ============================================================================
// 8. Manual Lyrics Search & Binding (for messy titles / reuploads)
// ============================================================================

function parseGeniusCandidateFromLabel(
	rawLabel: string,
	url: string
): { artist: string; title: string } {
	const cleaned = decodeHtmlEntities(stripDecorations(rawLabel))
		.replace(/\s*\|\s*genius(?:\s+lyrics)?$/i, '')
		.replace(/\s+lyrics$/i, '')
		.replace(/\s+/g, ' ')
		.trim();

	const byMatch = cleaned.match(/^(.+?)\s+by\s+(.+)$/i);
	if (byMatch?.[1] && byMatch?.[2]) {
		return { title: byMatch[1].trim(), artist: byMatch[2].trim() };
	}
	const dashMatch = cleaned.match(/^(.+?)\s*[\-—–]\s+(.+)$/);
	if (dashMatch?.[1] && dashMatch?.[2]) {
		return { artist: dashMatch[1].trim(), title: dashMatch[2].trim() };
	}

	const slug = decodeURIComponent((url.split('genius.com/')[1] || '').replace(/-lyrics.*$/i, ''))
		.replace(/-/g, ' ')
		.trim();
	return {
		artist: 'Genius',
		title: cleaned || slug || 'Unknown',
	};
}

async function searchGeniusCandidatesViaDuckDuckGo(
	query: string
): Promise<ManualLyricsCandidate[]> {
	try {
		const q = `site:genius.com ${query} lyrics`;
		const res = await electronFetch(
			`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`,
			{ headers: { Accept: 'text/html' }, timeoutMs: 4500 }
		);
		if (!res.ok) return [];
		const html = await res.text();
		const out: ManualLyricsCandidate[] = [];
		const seen = new Set<string>();

		const anchorRe = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
		let m: RegExpExecArray | null;
		while ((m = anchorRe.exec(html)) !== null && out.length < 6) {
			let href = m[1] || '';
			if (href.includes('uddg=')) {
				const uddgMatch = href.match(/uddg=([^&]+)/i);
				if (uddgMatch?.[1]) {
					try {
						href = decodeURIComponent(uddgMatch[1]);
					} catch {
						// Ignore malformed redirect
					}
				}
			}
			if (!/^https?:\/\/genius\.com\/[^\s"']+?-lyrics/i.test(href)) continue;
			const cleanUrl = href.split('?')[0].split('#')[0];
			if (seen.has(cleanUrl)) continue;
			seen.add(cleanUrl);
			const textLabel = m[2].replace(/<[^>]+>/g, ' ').trim();
			const parsed = parseGeniusCandidateFromLabel(textLabel, cleanUrl);
			out.push({
				id: `genius:${cleanUrl}`,
				title: parsed.title,
				artist: parsed.artist,
				source: 'genius',
				hasSynced: false,
				url: cleanUrl,
			});
		}

		return out;
	} catch {
		return [];
	}
}

async function searchGeniusCandidatesInBrowser(query: string): Promise<ManualLyricsCandidate[]> {
	let win: BrowserWindow | null = null;
	try {
		win = createSanitizedLyricsWindow(1000, 750);

		await Promise.race([
			win
				.loadURL(`https://genius.com/search?q=${encodeURIComponent(query)}`)
				.catch(() => undefined),
			new Promise<void>(resolve => setTimeout(resolve, 5500)),
		]);
		await waitForSelector(win, 'a[href*="-lyrics"]', 3500);

		const rawHits = (await win.webContents.executeJavaScript(`
(() => {
const out = [];
const seen = new Set();
document.querySelectorAll('a[href*="-lyrics"]').forEach(a => {
const href = (a.href || '').split('?')[0].split('#')[0];
if (!href.includes('genius.com/') || seen.has(href)) return;
seen.add(href);
const titleEl = a.querySelector('.mini_card-title, [class*="title"]');
const artistEl = a.querySelector('.mini_card-subtitle, [class*="subtitle"], [class*="artist"]');
const lines = (a.innerText || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
out.push({
href,
title: (titleEl && titleEl.textContent || '').trim() || lines[0] || '',
artist: (artistEl && artistEl.textContent || '').trim() || lines[1] || '',
raw: (a.innerText || '').trim(),
});
});
return out.slice(0, 8);
})()
`)) as Array<{ href: string; title: string; artist: string; raw: string }>;

		return rawHits
			.filter(h => h.href)
			.map(h => {
				if (h.title && h.artist) {
					return {
						id: `genius:${h.href}`,
						title: h.title.trim(),
						artist: h.artist.replace(/^by\s+/i, '').trim(),
						source: 'genius' as const,
						hasSynced: false,
						url: h.href,
					};
				}
				const parsed = parseGeniusCandidateFromLabel(h.raw || h.title, h.href);
				return {
					id: `genius:${h.href}`,
					title: parsed.title,
					artist: parsed.artist,
					source: 'genius' as const,
					hasSynced: false,
					url: h.href,
				};
			});
	} catch {
		return [];
	} finally {
		if (win && !win.isDestroyed()) {
			win.destroy();
		}
	}
}

export async function searchLyricsCandidates(rawQuery: string): Promise<ManualLyricsCandidate[]> {
	const query = stripDecorations(rawQuery).trim();
	if (query.length < 2) return [];

	const headersJson = { Accept: 'application/json' };
	const [lrcRes, neRes, kgRes, genRes] = await Promise.allSettled([
		electronFetch(`${LRC_LIB_BASE_URL}/api/search?q=${encodeURIComponent(query)}`, {
			headers: headersJson,
			timeoutMs: 3000,
		}).then(async r =>
			r.ok ? ((await r.json()) as Array<LrcLibItem & { id?: number; duration?: number }>) : []
		),
		electronFetch(
			`https://music.163.com/api/search/get/web?csrf_token=&s=${encodeURIComponent(query)}&type=1&offset=0&total=true&limit=8`,
			{
				headers: { Referer: 'https://music.163.com/', Cookie: 'appver=2.2.1;' },
				timeoutMs: 2800,
			}
		).then(async r => (r.ok ? ((await r.json()) as NetEaseSearchResponse) : null)),
		electronFetch(
			`https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(query)}&duration=&hash=`,
			{ timeoutMs: 2800 }
		).then(async r => (r.ok ? ((await r.json()) as KuGouSearchResponse) : null)),
		electronFetch(`https://genius.com/api/search/multi?per_page=8&q=${encodeURIComponent(query)}`, {
			headers: { Accept: 'application/json', Referer: 'https://genius.com/' },
			timeoutMs: 4500,
		}).then(async r => (r.ok ? ((await r.json()) as GeniusSearchMultiResponse) : null)),
	]);

	const results: ManualLyricsCandidate[] = [];
	const seen = new Set<string>();
	const push = (item: ManualLyricsCandidate): void => {
		const k = `${item.source}|${normalizeForMatch(item.artist)}|${normalizeForMatch(item.title)}`;
		if (seen.has(k)) return;
		seen.add(k);
		results.push(item);
	};

	if (lrcRes.status === 'fulfilled' && Array.isArray(lrcRes.value)) {
		for (const item of lrcRes.value) {
			if (item.instrumental || (!item.syncedLyrics && !item.plainLyrics)) continue;
			if (!item.trackName || !item.artistName) continue;
			push({
				id: `lrclib:${item.id ?? `${item.artistName}-${item.trackName}`}`,
				title: item.trackName,
				artist: item.artistName,
				source: 'lrclib',
				hasSynced: Boolean(item.syncedLyrics),
				duration: typeof item.duration === 'number' ? Math.round(item.duration) : undefined,
				syncedLyrics: item.syncedLyrics || undefined,
				plainLyrics: item.plainLyrics || undefined,
			});
		}
	}

	let geniusCount = 0;
	if (genRes.status === 'fulfilled' && genRes.value?.response?.sections) {
		for (const section of genRes.value.response.sections) {
			if (section.type !== 'song' && section.type !== 'top_hit') continue;
			for (const hit of section.hits || []) {
				if (hit.type !== 'song' || !hit.result?.url || hit.result.lyrics_state === 'unreleased') {
					continue;
				}
				const title = hit.result.title || hit.result.title_with_featured || '';
				const artist = hit.result.artist_names || hit.result.primary_artist?.name || '';
				if (!title || !artist) continue;
				push({
					id: `genius:${hit.result.url}`,
					title,
					artist,
					source: 'genius',
					hasSynced: false,
					url: hit.result.url,
				});
				geniusCount++;
			}
		}
	}

	if (neRes.status === 'fulfilled' && neRes.value?.result?.songs) {
		for (const song of neRes.value.result.songs.slice(0, 6)) {
			if (!song.id || !song.name) continue;
			push({
				id: `netease:${song.id}`,
				title: song.name,
				artist: (song.artists || []).map(a => a.name).join(', ') || 'Unknown',
				source: 'netease',
				hasSynced: true,
				providerId: String(song.id),
			});
		}
	}

	if (kgRes.status === 'fulfilled' && kgRes.value?.candidates) {
		for (const item of kgRes.value.candidates.slice(0, 5)) {
			if (!item.id || !item.accesskey || !item.song) continue;
			push({
				id: `kugou:${item.id}`,
				title: item.song,
				artist: item.singer || 'Unknown',
				source: 'kugou',
				hasSynced: true,
				providerId: `${item.id}|${item.accesskey}`,
			});
		}
	}

	// Если Genius API заблокирован Cloudflare (403) — быстро добираем через DuckDuckGo или скрытый BrowserWindow
	if (geniusCount === 0) {
		const ddgHits = await searchGeniusCandidatesViaDuckDuckGo(query);
		if (ddgHits.length > 0) {
			for (const hit of ddgHits) push(hit);
		} else {
			const browserHits = await searchGeniusCandidatesInBrowser(query);
			for (const hit of browserHits) push(hit);
		}
	}

	const qTokens = tokenizeStrict(query);
	const scoreItem = (item: ManualLyricsCandidate): number => {
		const hay = normalizeForMatch(`${item.artist} ${item.title}`);
		const haySet = new Set(tokenizeStrict(hay));
		let hits = 0;
		for (const t of qTokens) {
			if (haySet.has(t) || hay.includes(t)) hits++;
		}
		const ratio = qTokens.length > 0 ? hits / qTokens.length : 0;
		const srcBonus = item.source === 'lrclib' ? 0.14 : item.source === 'genius' ? 0.1 : 0.04;
		return ratio + (item.hasSynced ? 0.15 : 0) + srcBonus;
	};

	return results.sort((a, b) => scoreItem(b) - scoreItem(a)).slice(0, 20);
}

async function fetchGeniusUrlNoStrictCheck(url: string): Promise<LyricsResult | null> {
	try {
		const res = await electronFetch(url, {
			headers: { Accept: 'text/html,application/xhtml+xml', Referer: 'https://genius.com/' },
			timeoutMs: 2800,
		});
		if (res.ok) {
			const plain = extractGeniusLyricsFromHtml(await res.text());
			if (plain) return { plainLyrics: plain, source: 'genius-manual' };
		}
	} catch {
		// Fall through to hidden BrowserWindow
	}

	let win: BrowserWindow | null = null;
	try {
		win = createSanitizedLyricsWindow(1100, 800);
		await Promise.race([
			win.loadURL(url).catch(() => undefined),
			new Promise<void>(resolve => setTimeout(resolve, 6500)),
		]);
		await waitForSelector(
			win,
			'[data-lyrics-container="true"], [class*="Lyrics__Container"]',
			4000
		);
		const text = (await win.webContents.executeJavaScript(`
(() => {
const nodes = Array.from(document.querySelectorAll('[data-lyrics-container="true"], [class*="Lyrics__Container"]'));
if (!nodes.length) return '';
return nodes.map(node => {
const clone = node.cloneNode(true);
clone.querySelectorAll('[data-exclude-from-selection="true"]').forEach(el => el.remove());
return (clone.innerText || '').trim();
}).filter(Boolean).join('\\n\\n');
})()
`)) as string;
		const plain = cleanPlainLyrics(text || '');
		return plain.length > 20 ? { plainLyrics: plain, source: 'genius-manual' } : null;
	} catch {
		return null;
	} finally {
		if (win && !win.isDestroyed()) {
			win.destroy();
		}
	}
}

export async function resolveAndCacheLyricsCandidate(
	candidate: ManualLyricsCandidate,
	targetArtist: string,
	targetTitle: string
): Promise<LyricsResult & { offsetMs: number }> {
	let result: LyricsResult | null = null;

	if (candidate.source === 'lrclib' && (candidate.syncedLyrics || candidate.plainLyrics)) {
		result = {
			syncedLyrics: candidate.syncedLyrics,
			plainLyrics: candidate.plainLyrics,
			source: 'lrclib-manual',
		};
	} else if (candidate.source === 'netease' && candidate.providerId) {
		try {
			const res = await electronFetch(
				`https://music.163.com/api/song/lyric?id=${encodeURIComponent(candidate.providerId)}&lv=1&kv=1&tv=-1`,
				{
					headers: { Referer: 'https://music.163.com/', Cookie: 'appver=2.2.1;' },
					timeoutMs: 3000,
				}
			);
			if (res.ok) {
				const rawLrc = ((await res.json()) as { lrc?: { lyric?: string } }).lrc?.lyric?.trim();
				if (rawLrc && !rawLrc.includes('纯音乐，请欣赏')) {
					result = hasLrcTimestamps(rawLrc)
						? {
								syncedLyrics: rawLrc,
								plainLyrics: stripLrcTimestamps(rawLrc),
								source: 'netease-manual',
							}
						: { plainLyrics: cleanPlainLyrics(rawLrc), source: 'netease-manual' };
				}
			}
		} catch {
			// Ignore
		}
	} else if (candidate.source === 'kugou' && candidate.providerId) {
		const [id, accesskey] = candidate.providerId.split('|');
		if (id && accesskey) {
			try {
				const dlRes = await electronFetch(
					`https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(id)}&accesskey=${encodeURIComponent(accesskey)}&fmt=lrc&charset=utf8`,
					{ timeoutMs: 3000 }
				);
				if (dlRes.ok) {
					const content = ((await dlRes.json()) as { content?: string }).content;
					if (content) {
						const decoded = Buffer.from(content, 'base64').toString('utf-8').trim();
						if (decoded.length > 20) {
							result = hasLrcTimestamps(decoded)
								? {
										syncedLyrics: decoded,
										plainLyrics: stripLrcTimestamps(decoded),
										source: 'kugou-manual',
									}
								: { plainLyrics: cleanPlainLyrics(decoded), source: 'kugou-manual' };
						}
					}
				}
			} catch {
				// Ignore
			}
		}
	} else if (candidate.source === 'genius' && candidate.url) {
		result = await fetchGeniusUrlNoStrictCheck(candidate.url);
	}

	const offsetMs = loadLyricsOffset(targetArtist, targetTitle);
	if (!result || (!result.syncedLyrics && !result.plainLyrics)) {
		return { error: 'Не удалось загрузить текст для выбранного варианта', offsetMs };
	}

	const key = getCacheKey(targetArtist, targetTitle);
	notFoundLyricsCache.delete(key);
	setCachedLyrics(key, result, true);
	return { ...result, offsetMs };
}
