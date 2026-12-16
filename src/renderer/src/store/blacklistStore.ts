import { create } from 'zustand';

export interface BlacklistedArtist {
	key: string;
	name: string;
	addedAt: number;
}

export interface BlacklistedTrack {
	id: string;
	sig: string;
	title: string;
	artist: string;
	addedAt: number;
}

export interface BlacklistSnapshot {
	artists: BlacklistedArtist[];
	tracks: BlacklistedTrack[];
}

const STORAGE_KEY = 'unisono-blacklist-v1';

export function normalizeBlacklistText(value: string): string {
	return (value || '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s]/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

export function extractArtistTokens(artist: string | string[] | undefined): string[] {
	if (!artist) return [];
	const parts = Array.isArray(artist) ? artist : [artist];
	const tokens = new Set<string>();
	for (const part of parts) {
		if (!part) continue;
		const full = normalizeBlacklistText(part);
		if (full && full !== 'unknown artist') tokens.add(full);
		const split = part.split(/,|&|;|\bfeat\.?\b|\bft\.?\b|×|\s+x\s+/i);
		for (const item of split) {
			const norm = normalizeBlacklistText(item);
			if (norm && norm !== 'unknown artist') {
				tokens.add(norm);
			}
		}
	}
	return [...tokens];
}

export function getPrimaryArtistDisplay(artist: string | string[] | undefined): string {
	if (!artist) return '';
	const raw = Array.isArray(artist) ? artist[0] || '' : artist;
	const first = raw.split(/,|&|;|\bfeat\.?\b|\bft\.?\b|×|\s+x\s+/i)[0] ?? raw;
	return first.trim();
}

export function makeTrackSignature(artist: string | string[] | undefined, title: string): string {
	const artistStr = Array.isArray(artist) ? artist.join(' ') : artist || '';
	const normArtist = normalizeBlacklistText(getPrimaryArtistDisplay(artistStr) || artistStr);
	const normTitle = normalizeBlacklistText(title);
	return `${normArtist}|${normTitle}`;
}

export function isArtistBlacklisted(
	artist: string | string[] | undefined,
	state: BlacklistSnapshot
): boolean {
	if (state.artists.length === 0) return false;
	const tokens = extractArtistTokens(artist);
	if (tokens.length === 0) return false;
	const blockedKeys = new Set(state.artists.map(a => a.key));
	return tokens.some(tok => blockedKeys.has(tok));
}

export function isTrackBlacklisted(
	track: { id?: string; title?: string; artist?: string; artists?: string[] } | null | undefined,
	state: BlacklistSnapshot
): boolean {
	if (!track) return false;
	if (state.artists.length === 0 && state.tracks.length === 0) return false;

	const artistInput = track.artists && track.artists.length > 0 ? track.artists : track.artist;
	if (isArtistBlacklisted(artistInput, state)) {
		return true;
	}

	if (state.tracks.length === 0) return false;
	const trackId = (track.id || '').trim();
	const sig = makeTrackSignature(artistInput, track.title || '');
	return state.tracks.some(
		bt => (trackId.length > 0 && bt.id === trackId) || (sig !== '|' && bt.sig === sig)
	);
}

function loadInitialBlacklist(): BlacklistSnapshot {
	if (typeof window === 'undefined') return { artists: [], tracks: [] };
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return { artists: [], tracks: [] };
		const parsed = JSON.parse(raw) as Partial<BlacklistSnapshot>;
		const artists = Array.isArray(parsed.artists)
			? parsed.artists.filter((a): a is BlacklistedArtist =>
					Boolean(a && typeof a.key === 'string' && typeof a.name === 'string')
				)
			: [];
		const tracks = Array.isArray(parsed.tracks)
			? parsed.tracks.filter((t): t is BlacklistedTrack =>
					Boolean(t && typeof t.sig === 'string' && typeof t.title === 'string')
				)
			: [];
		return { artists, tracks };
	} catch {
		return { artists: [], tracks: [] };
	}
}

function persistBlacklist(snapshot: BlacklistSnapshot): void {
	if (typeof window === 'undefined') return;
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
	} catch {
		// Ignore quota errors
	}
}

interface BlacklistStore extends BlacklistSnapshot {
	hideArtist: (name: string) => boolean;
	unhideArtist: (key: string) => void;
	hideTrack: (track: { id: string; title: string; artist?: string; artists?: string[] }) => boolean;
	unhideTrack: (idOrSig: string) => void;
	clearAll: () => void;
}

const initial = loadInitialBlacklist();

export const useBlacklistStore = create<BlacklistStore>((set, get) => ({
	...initial,

	hideArtist: (rawName: string) => {
		const display = getPrimaryArtistDisplay(rawName) || rawName.trim();
		const key = normalizeBlacklistText(display);
		if (!key || key === 'unknown artist') return false;
		const prev = get().artists;
		if (prev.some(a => a.key === key)) return false;
		const artists = [{ key, name: display, addedAt: Date.now() }, ...prev];
		const tracks = get().tracks;
		set({ artists });
		persistBlacklist({ artists, tracks });
		return true;
	},

	unhideArtist: (key: string) => {
		const artists = get().artists.filter(a => a.key !== key);
		const tracks = get().tracks;
		set({ artists });
		persistBlacklist({ artists, tracks });
	},

	hideTrack: track => {
		if (!track || !track.title?.trim()) return false;
		const artistDisplay = Array.isArray(track.artists)
			? track.artists.join(', ')
			: track.artist || '';
		const sig = makeTrackSignature(track.artists ?? track.artist, track.title);
		const id = (track.id || sig).trim();
		const prev = get().tracks;
		if (prev.some(t => t.id === id || (sig !== '|' && t.sig === sig))) return false;
		const tracks = [
			{
				id,
				sig,
				title: track.title.trim(),
				artist: artistDisplay.trim() || 'Неизвестный артист',
				addedAt: Date.now(),
			},
			...prev,
		];
		const artists = get().artists;
		set({ tracks });
		persistBlacklist({ artists, tracks });
		return true;
	},

	unhideTrack: (idOrSig: string) => {
		const tracks = get().tracks.filter(t => t.id !== idOrSig && t.sig !== idOrSig);
		const artists = get().artists;
		set({ tracks });
		persistBlacklist({ artists, tracks });
	},

	clearAll: () => {
		set({ artists: [], tracks: [] });
		persistBlacklist({ artists: [], tracks: [] });
	},
}));
