/**
 * Line-by-line Lyrics Romanization (Romaji / Hangul / Pinyin / Translit) & Translation service.
 * Uses POST to Google Translate (dt=t&dt=rm) with numbered index markers 〔0〕..〔N〕 so lines
 * NEVER shift, respects Electron proxy via net.fetch, falls back across mirrors, and never
 * caches failed/empty translations.
 */

import { net } from 'electron';

export interface LyricsTranslateResult {
	detectedLang: string;
	translations: string[];
	romanizations: string[];
}

const REQUEST_TIMEOUT_MS = 14_000;
const CHUNK_MAX_CHARS = 700;
const CHUNK_MAX_LINES = 16;
const cache = new Map<string, LyricsTranslateResult>();

// Only show romanization under lines containing scripts that actually need romanization
const NEEDS_ROMANIZATION_RE =
	/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\u0e00-\u0e7f\u0600-\u06ff\u0590-\u05ff\u0370-\u03ff\u0900-\u097f]/;

const HIRAGANA_TABLE: Record<string, string> = {
	あ: 'a',
	い: 'i',
	う: 'u',
	え: 'e',
	お: 'o',
	か: 'ka',
	き: 'ki',
	く: 'ku',
	け: 'ke',
	こ: 'ko',
	さ: 'sa',
	し: 'shi',
	す: 'su',
	せ: 'se',
	そ: 'so',
	た: 'ta',
	ち: 'chi',
	つ: 'tsu',
	て: 'te',
	と: 'to',
	な: 'na',
	に: 'ni',
	ぬ: 'nu',
	ね: 'ne',
	の: 'no',
	は: 'ha',
	ひ: 'hi',
	ふ: 'fu',
	へ: 'he',
	ほ: 'ho',
	ま: 'ma',
	み: 'mi',
	む: 'mu',
	め: 'me',
	も: 'mo',
	や: 'ya',
	ゆ: 'yu',
	よ: 'yo',
	ら: 'ra',
	り: 'ri',
	る: 'ru',
	れ: 're',
	ろ: 'ro',
	わ: 'wa',
	を: 'wo',
	ん: 'n',
	が: 'ga',
	ぎ: 'gi',
	ぐ: 'gu',
	げ: 'ge',
	ご: 'go',
	ざ: 'za',
	じ: 'ji',
	ず: 'zu',
	ぜ: 'ze',
	ぞ: 'zo',
	だ: 'da',
	ぢ: 'ji',
	づ: 'zu',
	で: 'de',
	ど: 'do',
	ば: 'ba',
	び: 'bi',
	ぶ: 'bu',
	べ: 'be',
	ぼ: 'bo',
	ぱ: 'pa',
	ぴ: 'pi',
	ぷ: 'pu',
	ぺ: 'pe',
	ぽ: 'po',
	きゃ: 'kya',
	きゅ: 'kyu',
	きょ: 'kyo',
	しゃ: 'sha',
	しゅ: 'shu',
	しょ: 'sho',
	ちゃ: 'cha',
	ちゅ: 'chu',
	ちょ: 'cho',
	にゃ: 'nya',
	にゅ: 'nyu',
	にょ: 'nyo',
	ひゃ: 'hya',
	ひゅ: 'hyu',
	ひょ: 'hyo',
	みゃ: 'mya',
	みゅ: 'myu',
	みょ: 'myo',
	りゃ: 'rya',
	りゅ: 'ryu',
	りょ: 'ryo',
	ぎゃ: 'gya',
	ぎゅ: 'gyu',
	ぎょ: 'gyo',
	じゃ: 'ja',
	じゅ: 'ju',
	じょ: 'jo',
	びゃ: 'bya',
	びゅ: 'byu',
	びょ: 'byo',
	ぴゃ: 'pya',
	ぴゅ: 'pyu',
	ぴょ: 'pyo',
};

const HANGUL_INITIALS = [
	'g',
	'kk',
	'n',
	'd',
	'tt',
	'r',
	'm',
	'b',
	'pp',
	's',
	'ss',
	'',
	'j',
	'jj',
	'ch',
	'k',
	't',
	'p',
	'h',
];
const HANGUL_MEDIALS = [
	'a',
	'ae',
	'ya',
	'yae',
	'eo',
	'e',
	'yeo',
	'ye',
	'o',
	'wa',
	'wae',
	'oe',
	'yo',
	'u',
	'wo',
	'we',
	'wi',
	'yu',
	'eu',
	'ui',
	'i',
];
const HANGUL_FINALS = [
	'',
	'k',
	'k',
	'k',
	'n',
	'n',
	'n',
	't',
	'l',
	'k',
	'm',
	'p',
	'l',
	'l',
	'l',
	'l',
	'm',
	'p',
	'p',
	't',
	't',
	'ng',
	't',
	't',
	'k',
	't',
	'p',
	't',
];

function katakanaToHiragana(text: string): string {
	let out = '';
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		if (code >= 0x30a1 && code <= 0x30f6) {
			out += String.fromCharCode(code - 0x60);
		} else {
			out += text[i];
		}
	}
	return out;
}

function offlineRomanizeLine(line: string): string {
	// Hangul
	if (/[\uac00-\ud7a3]/.test(line)) {
		let res = '';
		for (const ch of line) {
			const code = ch.charCodeAt(0);
			if (code >= 0xac00 && code <= 0xd7a3) {
				const sIndex = code - 0xac00;
				const initial = Math.floor(sIndex / 588);
				const medial = Math.floor((sIndex % 588) / 28);
				const final = sIndex % 28;
				res += HANGUL_INITIALS[initial] + HANGUL_MEDIALS[medial] + HANGUL_FINALS[final];
			} else {
				res += ch;
			}
		}
		return res.trim();
	}

	// Hiragana / Katakana (only if line has no untranslatable Kanji that would look broken)
	if (/[\u3040-\u30ff]/.test(line) && !/[\u4e00-\u9fff]/.test(line)) {
		const hira = katakanaToHiragana(line);
		let res = '';
		for (let i = 0; i < hira.length; i++) {
			const ch = hira[i];
			if (ch === 'っ' && i + 1 < hira.length) {
				const nextPair = HIRAGANA_TABLE[hira.slice(i + 1, i + 3)] || HIRAGANA_TABLE[hira[i + 1]];
				if (nextPair) {
					res += nextPair[0];
					continue;
				}
			}
			const pair = hira.slice(i, i + 2);
			if (HIRAGANA_TABLE[pair]) {
				res += HIRAGANA_TABLE[pair];
				i++;
				continue;
			}
			if (HIRAGANA_TABLE[ch]) {
				res += HIRAGANA_TABLE[ch];
				continue;
			}
			res += ch === 'ー' ? '' : ch;
		}
		return res.trim();
	}

	return '';
}

function cleanRomanization(raw: string): string {
	return raw
		.replace(/\r?\n/g, ' ')
		.replace(/\s+([,.!?;:])/g, '$1')
		.replace(/(['’])\s+([a-zA-Z])/g, '$1$2')
		.replace(/\s+/g, ' ')
		.trim();
}

function parseIndexedText(raw: string, expectedCount: number): string[] {
	const out = new Array<string>(expectedCount).fill('');
	if (!raw) return out;

	const markerRe = /[〔\[]\s*(\d{1,3})\s*[〕\]]/g;
	const matches: Array<{ idx: number; start: number; end: number }> = [];
	let m: RegExpExecArray | null;
	while ((m = markerRe.exec(raw)) !== null) {
		const idx = Number.parseInt(m[1], 10);
		if (idx >= 0 && idx < expectedCount) {
			matches.push({ idx, start: m.index, end: m.index + m[0].length });
		}
	}

	if (matches.length > 0) {
		for (let i = 0; i < matches.length; i++) {
			const cur = matches[i];
			const nextStart = i + 1 < matches.length ? matches[i + 1].start : raw.length;
			const segment = raw.slice(cur.end, nextStart).replace(/\r?\n/g, ' ').trim();
			if (segment && !out[cur.idx]) {
				out[cur.idx] = segment;
			}
		}
		return out;
	}

	// Fallback if markers were stripped completely: align by newline
	const byNl = raw
		.split('\n')
		.map(s => s.trim())
		.filter(Boolean);
	if (byNl.length === expectedCount) {
		return byNl;
	}
	return out;
}

async function postTranslateEndpoint(
	host: string,
	targetLang: string,
	payload: string
): Promise<unknown[]> {
	const url = `https://${host}/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&dt=rm`;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

	try {
		const fetchImpl = typeof net?.fetch === 'function' ? net.fetch.bind(net) : fetch;
		const res = await fetchImpl(url, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
			},
			body: `q=${encodeURIComponent(payload)}`,
			signal: controller.signal,
		});

		if (!res.ok) {
			throw new Error(`Translate HTTP ${res.status}`);
		}

		return (await res.json()) as unknown[];
	} finally {
		clearTimeout(timer);
	}
}

async function translateChunk(
	chunkLines: string[],
	targetLang: string
): Promise<{ detectedLang: string; translatedLines: string[]; romanizedLines: string[] }> {
	const taggedPayload = chunkLines
		.map((l, i) => `〔${i}〕 ${l.replace(/[〔〕]/g, ' ').trim() || '♪'}`)
		.join('\n');

	let data: unknown[];
	try {
		data = await postTranslateEndpoint('translate.googleapis.com', targetLang, taggedPayload);
	} catch {
		data = await postTranslateEndpoint('translate.google.com', targetLang, taggedPayload);
	}

	const detectedLang = typeof data[2] === 'string' ? data[2] : 'auto';
	const segments = Array.isArray(data[0]) ? data[0] : [];

	let translatedText = '';
	let romanizedText = '';

	for (const seg of segments) {
		if (!Array.isArray(seg)) continue;
		if (typeof seg[0] === 'string') {
			translatedText += seg[0];
		}
		// Google returns source transliteration/romaji in seg[3]
		if (typeof seg[3] === 'string' && seg[3].trim()) {
			romanizedText += (romanizedText ? ' ' : '') + seg[3];
		}
	}

	return {
		detectedLang,
		translatedLines: parseIndexedText(translatedText, chunkLines.length),
		romanizedLines: parseIndexedText(romanizedText, chunkLines.length).map(cleanRomanization),
	};
}

export async function translateAndRomanizeLyrics(
	lines: string[],
	targetLang: 'ru' | 'uk' | 'en' = 'ru'
): Promise<LyricsTranslateResult> {
	if (!Array.isArray(lines) || lines.length === 0) {
		return { detectedLang: 'auto', translations: [], romanizations: [] };
	}

	const cleanLines = lines.map(l => (typeof l === 'string' ? l.replace(/\r?\n/g, ' ').trim() : ''));
	const cacheKey = `${targetLang}::${cleanLines.length}::${cleanLines.slice(0, 6).join('|')}`;
	const cached = cache.get(cacheKey);
	if (cached) return cached;

	// Build compact line-preserving chunks <= CHUNK_MAX_CHARS & CHUNK_MAX_LINES
	const chunks: Array<{ start: number; lines: string[] }> = [];
	let curLines: string[] = [];
	let curLen = 0;
	let startIdx = 0;

	for (let i = 0; i < cleanLines.length; i++) {
		const line = cleanLines[i];
		if (
			curLines.length > 0 &&
			(curLines.length >= CHUNK_MAX_LINES || curLen + line.length + 8 > CHUNK_MAX_CHARS)
		) {
			chunks.push({ start: startIdx, lines: curLines });
			curLines = [];
			curLen = 0;
			startIdx = i;
		}
		curLines.push(line || '♪');
		curLen += line.length + 8;
	}
	if (curLines.length > 0) {
		chunks.push({ start: startIdx, lines: curLines });
	}

	const translations = new Array<string>(cleanLines.length).fill('');
	const romanizations = new Array<string>(cleanLines.length).fill('');
	let detectedLang = 'auto';
	let succeededChunks = 0;

	const processChunk = async (chunk: { start: number; lines: string[] }): Promise<void> => {
		try {
			const res = await translateChunk(chunk.lines, targetLang);
			succeededChunks++;
			if (detectedLang === 'auto' && res.detectedLang) {
				detectedLang = res.detectedLang;
			}
			const tParts = res.translatedLines;
			const rParts = res.romanizedLines;

			for (let i = 0; i < chunk.lines.length; i++) {
				const globalIdx = chunk.start + i;
				const orig = cleanLines[globalIdx];
				if (!orig || orig === '♪') continue;

				const tr = (tParts[i] || '').trim();
				if (tr && tr !== '♪' && tr.toLowerCase() !== orig.toLowerCase()) {
					translations[globalIdx] = tr;
				}

				// Only populate Romaji/translit for lines that actually contain non-Latin CJK/Hangul/etc. scripts
				if (NEEDS_ROMANIZATION_RE.test(orig)) {
					const rom = (rParts[i] || '').trim();
					if (rom && rom !== '♪' && rom.toLowerCase() !== orig.toLowerCase()) {
						romanizations[globalIdx] = rom;
					} else {
						const fallbackRom = offlineRomanizeLine(orig);
						if (fallbackRom && fallbackRom.toLowerCase() !== orig.toLowerCase()) {
							romanizations[globalIdx] = fallbackRom;
						}
					}
				}
			}
		} catch (err) {
			console.warn('[LyricsTranslationService] Chunk failed, using offline fallback:', err);
			for (let i = 0; i < chunk.lines.length; i++) {
				const globalIdx = chunk.start + i;
				const orig = cleanLines[globalIdx];
				if (!orig || !NEEDS_ROMANIZATION_RE.test(orig)) continue;
				const fallbackRom = offlineRomanizeLine(orig);
				if (fallbackRom && fallbackRom.toLowerCase() !== orig.toLowerCase()) {
					romanizations[globalIdx] = fallbackRom;
				}
			}
		}
	};

	// Process 2 chunks in parallel for fast response without triggering rate limits
	for (let i = 0; i < chunks.length; i += 2) {
		const batch = chunks.slice(i, i + 2);
		await Promise.all(batch.map(processChunk));
	}

	const result: LyricsTranslateResult = { detectedLang, translations, romanizations };
	// Only cache when translation/romanization actually succeeded so transient errors never poison the cache
	const hasAnyOutput =
		succeededChunks > 0 &&
		(translations.some(Boolean) || romanizations.some(Boolean) || detectedLang === targetLang);
	if (hasAnyOutput) {
		if (cache.size > 40) {
			const firstKey = cache.keys().next().value;
			if (firstKey !== undefined) cache.delete(firstKey);
		}
		cache.set(cacheKey, result);
	}
	return result;
}
