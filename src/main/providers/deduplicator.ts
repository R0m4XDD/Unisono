import { UnifiedTrack, TrackSource, sourceTrackId } from '../../shared/types';

/**
 * Normalizes free text for duplicate matching: lowercase, strips bracketed
 * suffixes (feat/official/remaster/etc.), punctuation and collapses spaces.
 */
export function normalizeString(value: string): string {
	return value
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/ё/g, 'е')
		.replace(/\([^)]*feat\.[^)]*\)/gi, '')
		.replace(/\([^)]*official[^)]*\)/gi, '')
		.replace(/\([^)]*audio[^)]*\)/gi, '')
		.replace(/\([^)]*video[^)]*\)/gi, '')
		.replace(/\([^)]*remaster[^)]*\)/gi, '')
		.replace(/\[[^\]]*\]/g, '')
		.replace(/\([^)]*\)/g, '')
		.replace(/[^\p{L}\p{N}\s]/gu, '')
		.replace(/\s+/g, ' ')
		.trim();
}

export function normalizeTitle(title: string): string {
	return normalizeString(title);
}

export function normalizeArtist(artist: string): string {
	return normalizeString(artist);
}

/**
 * Duplicate key: normalized artist(s) + normalized title.
 */
export function trackKey(title: string, artists: string[]): string {
	const artistKey = artists.map(normalizeArtist).sort().join(',');
	return `${artistKey}|${normalizeTitle(title)}`;
}

function sourceKey(source: TrackSource): string {
	return `${source.providerId}:${sourceTrackId(source)}`;
}

function unionSources(existing: TrackSource[], incoming: TrackSource[]): TrackSource[] {
	const merged = existing.map(source => ({ ...source }));
	const seen = new Set(merged.map(sourceKey));

	for (const source of incoming) {
		if (!source) continue;
		const id = sourceTrackId(source);
		if (!source.providerId || !id) continue;
		const key = sourceKey(source);
		if (seen.has(key)) continue;
		seen.add(key);
		merged.push({ ...source });
	}

	return merged;
}

function cloneTrack(track: UnifiedTrack): UnifiedTrack {
	return {
		...track,
		artists: [...track.artists],
		sources: track.sources.map(source => ({ ...source })),
	};
}

/**
 * Merges duplicate tracks coming from different providers.
 * - Tracks are considered duplicates when normalized artist + title match.
 * - On a match, ALL unique sources are unioned, so the merged track can be
 *   streamed from either service and appears under both provider tabs.
 * - Unique tracks (e.g. Deezer-only) are always preserved.
 */
export function mergeTracks(tracks: UnifiedTrack[]): UnifiedTrack[] {
	const byKey = new Map<string, UnifiedTrack>();
	const result: UnifiedTrack[] = [];

	for (const track of tracks) {
		if (!track) continue;

		const key = trackKey(track.title, track.artists);
		const existing = byKey.get(key);

		if (existing) {
			existing.sources = unionSources(existing.sources, track.sources);
			if (!existing.cover && track.cover) existing.cover = track.cover;
			if (!existing.album && track.album) existing.album = track.album;
			if (!existing.isrc && track.isrc) existing.isrc = track.isrc;
			continue;
		}

		const unique = cloneTrack(track);
		result.push(unique);
		byKey.set(key, unique);
	}

	return result;
}

/**
 * Splits a free-text query into meaningful tokens (letters/numbers, >= 2 chars).
 */
export function tokenizeQuery(query: string): string[] {
	return query
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter(token => token.length >= 2);
}

function trackHaystack(track: UnifiedTrack): string {
	return `${track.title} ${track.artists.join(' ')}`.toLowerCase();
}

/**
 * Soft relevance filter: keeps a track unless NONE of the query tokens appears
 * in its artist or title. Very short tokens (< 2 chars) are ignored, and an
 * empty token list keeps everything. This only drops obviously unrelated items.
 */
export function trackMatchesQuery(track: UnifiedTrack, query: string): boolean {
	const tokens = tokenizeQuery(query);
	if (tokens.length === 0) return true;

	const haystack = trackHaystack(track);
	if (tokens.some(token => haystack.includes(token))) return true;

	const compactQuery = query.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
	if (compactQuery.length >= 2) {
		const compactHaystack = haystack.replace(/[^\p{L}\p{N}]+/gu, '');
		if (compactHaystack.includes(compactQuery)) return true;
	}
	return false;
}

/**
 * Relevance score used for ranking. Exact artist/title matches get the largest
 * boost so tracks of the requested artist surface above re-uploads and
 * accidental matches.
 */
const INSTRUMENTAL_PENALTY_RE =
	/\b(instrumental|minus|karaoke|backing\s*track|type\s*beat|free\s*beat|beat\s*only|acapella|a\s*cappella|8d|slowed|reverb|sped\s*up|nightcore)\b|(?:\b|\s)(минус\w*|караоке|инструментал\w*)(?:\b|\s|$)/i;

const COVER_LIVE_PENALTY_RE =
	/(?:^|[\s(\[|\-_/.,!?"'«»])(cover|кавер\w*|fandub|fan\s*dub|фандаб\w*|дубляж\w*|перепев\w*|на\s+русском|utattemita|歌ってみた|guitar|на\s+гитар\w*|на\s+гітар\w*|fingerstyle|piano\s+cover|live\b|лайв\b|концерт\w*|concert|acoustic|акустик\w*|репетиц\w*|unplugged|bootleg|reupload|перезалив\w*|remix|ремикс\w*|jersey\s*club|lofi|lo-fi|phonk|5x\s*loop|10x\s*loop|edit|snippet|сниппет\w*|unofficial\s*(?:mv|music\s*video|video)|lyrics?\s*video)(?:$|[\s)\]|\-_/.,!?"'«»])/i;

const VIDEO_EDIT_ARTIFACT_RE = /\|\||[♪♫♥❤]|(?:\b(?:720p|1080p|4k|60fps|cabr|cs\s*1\.6)\b)/i;

const CYRILLIC_CHAR_RE = /[а-яёіїєґ]/i;

export function relevanceScore(track: UnifiedTrack, query: string): number {
	const normalizedQuery = normalizeString(query);
	if (!normalizedQuery) return 0;

	const titleNorm = normalizeString(track.title);
	const artistNorms = track.artists.map(normalizeArtist).filter(Boolean);
	const artistJoined = artistNorms.join(' ');
	const haystack = trackHaystack(track);
	const tokens = tokenizeQuery(query);

	let score = 0;

	const compactQuery = normalizedQuery.replace(/\s+/g, '');
	const exactArtistMatch = artistNorms.some(
		artist => artist === normalizedQuery || artist.replace(/\s+/g, '') === compactQuery
	);
	const exactTitleMatch =
		titleNorm === normalizedQuery || titleNorm.replace(/\s+/g, '') === compactQuery;

	// Exact combined "artist + title" match (e.g. query "red eye панацея" matches artist="red eye", title="Панацея")
	const exactArtistPlusTitle = artistNorms.some(artist => {
		const fwd = `${artist} ${titleNorm}`.trim();
		const rev = `${titleNorm} ${artist}`.trim();
		return (
			fwd === normalizedQuery ||
			rev === normalizedQuery ||
			fwd.replace(/\s+/g, '') === compactQuery ||
			rev.replace(/\s+/g, '') === compactQuery
		);
	});

	if (exactArtistPlusTitle) {
		score += 210;
	}
	if (exactArtistMatch) {
		score += 135;
		// Regional relevance tiebreaker: local Cyrillic releases of an exact-match artist surface first
		if (CYRILLIC_CHAR_RE.test(track.title)) {
			score += 22;
		}
	}
	if (exactTitleMatch) {
		score += 110;
	}
	// Do NOT reward repeating the artist name at the start of a YouTube video title
	// (e.g. "sputn1k || Hypnotic ♪" must not outrank real catalog songs by sputn1k)
	if (!exactArtistMatch && titleNorm.startsWith(normalizedQuery)) {
		score += 24;
	}
	if (
		titleNorm.includes(normalizedQuery) ||
		artistNorms.some(artist => artist.includes(normalizedQuery))
	) {
		score += 18;
	}

	if (tokens.length > 0) {
		const matched = tokens.filter(token => haystack.includes(token)).length;
		score += matched * 4;
		if (matched === tokens.length) {
			score += 20;
		}

		// Structured match: query tokens split across BOTH artist and title
		if (tokens.length >= 2) {
			const artistHits = tokens.filter(token => artistJoined.includes(token)).length;
			const titleHits = tokens.filter(token => titleNorm.includes(token)).length;
			if (artistHits > 0 && titleHits > 0 && matched === tokens.length) {
				score += 55;
			}
		}
	}

	// Official streaming catalog (Spotify / Deezer) and multi-provider corroborated releases
	// must outrank lone YouTube video uploads or unverified fan re-uploads
	const sourceProviders = new Set((track.sources ?? []).map(s => s.providerId));
	const hasCatalogSource = sourceProviders.has('spotify') || sourceProviders.has('deezer');
	const hasYouTubeSource = sourceProviders.has('ytmusic');
	if (hasCatalogSource) {
		score += 38;
	} else if (hasYouTubeSource) {
		score += 14;
	}
	if (sourceProviders.size >= 2) {
		score += 18;
	}
	if (!hasCatalogSource && VIDEO_EDIT_ARTIFACT_RE.test(track.title)) {
		score -= 70;
	}
	if (
		track.providerId === 'soundcloud' &&
		tokens.length >= 2 &&
		!tokens.some(token => artistJoined.includes(token))
	) {
		// Unverified SoundCloud uploader whose username doesn't match the searched artist (likely fan cover/re-upload)
		score -= 42;
	}

	const qLower = query.toLowerCase();
	const wantsInstrumental =
		/\b(instrumental|minus|karaoke|beat)\b|минус|караоке|инструментал/i.test(qLower);
	if (!wantsInstrumental && INSTRUMENTAL_PENALTY_RE.test(haystack)) {
		score -= 55;
	}

	const wantsCoverOrLive =
		/\b(cover|fandub|live|acoustic|guitar|concert|remix|lofi|phonk|edit)\b|кавер|фандаб|перепев|дубляж|концерт|гитар|гітар|акустик|лайв|ремикс/i.test(
			qLower
		);
	if (!wantsCoverOrLive && COVER_LIVE_PENALTY_RE.test(haystack)) {
		score -= 75;
	}

	return score;
}

/**
 * Filters out obviously unrelated tracks and sorts the rest by relevance.
 * The sort is stable: equal-score tracks keep their original order.
 */
export function filterAndRankTracks(tracks: UnifiedTrack[], query: string): UnifiedTrack[] {
	const scored = tracks
		.map((track, index) => ({ track, index, score: relevanceScore(track, query) }))
		.filter(entry => trackMatchesQuery(entry.track, query));

	scored.sort((a, b) => b.score - a.score || a.index - b.index);

	return scored.map(entry => entry.track);
}
