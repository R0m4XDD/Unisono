import { create } from 'zustand';

export interface FollowedArtist {
	id: string; // normalized lowercase key
	name: string;
	picture?: string;
	followedAt: number;
}

const STORAGE_KEY = 'unisono-followed-artists-v1';

export function normalizeArtistKey(name: string): string {
	return name.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, ' ');
}

function loadFollowed(): FollowedArtist[] {
	if (typeof window === 'undefined') return [];
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter((item): item is FollowedArtist =>
			Boolean(item && typeof item.id === 'string' && typeof item.name === 'string')
		);
	} catch {
		return [];
	}
}

function saveFollowed(items: FollowedArtist[]): void {
	if (typeof window === 'undefined') return;
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
	} catch {
		// Ignore storage quota errors
	}
}

interface FollowedArtistsState {
	artists: FollowedArtist[];
	isFollowing: (name: string) => boolean;
	followArtist: (artist: { name: string; picture?: string }) => void;
	unfollowArtist: (name: string) => void;
	toggleFollow: (artist: { name: string; picture?: string }) => boolean;
	updateArtistPicture: (name: string, picture?: string) => void;
	mergeRemoteArtists: (
		remote: Array<{ name: string; picture?: string; followedAt?: number }>
	) => number;
}

export const useFollowedArtistsStore = create<FollowedArtistsState>((set, get) => ({
	artists: loadFollowed(),

	isFollowing: (name: string) => {
		const key = normalizeArtistKey(name);
		if (!key) return false;
		return get().artists.some(a => a.id === key);
	},

	followArtist: ({ name, picture }) => {
		const cleanName = name.trim();
		const key = normalizeArtistKey(cleanName);
		if (!key) return;
		const existing = get().artists;
		if (existing.some(a => a.id === key)) {
			if (picture) get().updateArtistPicture(cleanName, picture);
			return;
		}
		const next: FollowedArtist[] = [
			{ id: key, name: cleanName, picture, followedAt: Date.now() },
			...existing,
		];
		saveFollowed(next);
		set({ artists: next });
	},

	unfollowArtist: (name: string) => {
		const key = normalizeArtistKey(name);
		if (!key) return;
		const next = get().artists.filter(a => a.id !== key);
		saveFollowed(next);
		set({ artists: next });
	},

	toggleFollow: ({ name, picture }) => {
		if (get().isFollowing(name)) {
			get().unfollowArtist(name);
			return false;
		}
		get().followArtist({ name, picture });
		return true;
	},

	updateArtistPicture: (name: string, picture?: string) => {
		if (!picture) return;
		const key = normalizeArtistKey(name);
		const existing = get().artists;
		const idx = existing.findIndex(a => a.id === key);
		if (idx < 0 || existing[idx].picture === picture) return;
		const next = [...existing];
		next[idx] = { ...next[idx], picture };
		saveFollowed(next);
		set({ artists: next });
	},

	mergeRemoteArtists: remote => {
		if (!Array.isArray(remote) || remote.length === 0) return 0;
		const byId = new Map<string, FollowedArtist>(get().artists.map(a => [a.id, a]));
		let added = 0;
		for (const item of remote) {
			const cleanName = typeof item?.name === 'string' ? item.name.trim() : '';
			const key = normalizeArtistKey(cleanName);
			if (!key) continue;
			const prev = byId.get(key);
			if (!prev) {
				byId.set(key, {
					id: key,
					name: cleanName,
					picture: item.picture,
					followedAt: Number.isFinite(item.followedAt) ? Number(item.followedAt) : Date.now(),
				});
				added++;
			} else if (!prev.picture && item.picture) {
				byId.set(key, { ...prev, picture: item.picture });
			}
		}
		if (added === 0 && byId.size === get().artists.length) return 0;
		const merged = Array.from(byId.values()).sort((a, b) => b.followedAt - a.followedAt);
		saveFollowed(merged);
		set({ artists: merged });
		return added;
	},
}));
