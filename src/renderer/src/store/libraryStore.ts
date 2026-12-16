import { create } from 'zustand';
import { unisono } from '../unisono';
import { Playlist, UnifiedTrack } from '../../../shared/types';

interface PlaylistState {
	// Playlists
	playlists: Playlist[];
	setPlaylists: (playlists: Playlist[] | ((prev: Playlist[]) => Playlist[])) => void;
	addPlaylist: (playlist: Playlist) => void;
	removePlaylist: (id: string) => void;
	updatePlaylistOptimistic: (id: string, updates: Partial<Playlist>) => void;

	// Current playlist tracks
	currentPlaylistId: string | null;
	setCurrentPlaylistId: (id: string | null) => void;
	tracks: UnifiedTrack[];
	setTracks: (tracks: UnifiedTrack[]) => void;
	addTrackOptimistic: (track: UnifiedTrack) => void;
	removeTrackOptimistic: (trackId: string) => void;
	reorderTracksOptimistic: (trackIds: string[]) => void;

	// Drag & drop state
	draggedTrackId: string | null;
	setDraggedTrackId: (id: string | null) => void;
	dragOverPlaylistId: string | null;
	setDragOverPlaylistId: (id: string | null) => void;
	dragOverTrackId: string | null;
	setDragOverTrackId: (id: string | null) => void;
	dragInsertIndex: number | null;
	setDragInsertIndex: (index: number | null) => void;

	// Playlist reordering
	draggedPlaylistId: string | null;
	setDraggedPlaylistId: (id: string | null) => void;
	dragOverPlaylistIndex: number | null;
	setDragOverPlaylistIndex: (index: number | null) => void;

	// Async actions
	loadPlaylists: () => Promise<void>;
	loadPlaylist: (id: string) => Promise<void>;
	createPlaylist: (name: string) => Promise<Playlist>;
	renamePlaylist: (id: string, name: string) => Promise<void>;
	deletePlaylist: (id: string) => Promise<void>;
	updatePlaylist: (
		id: string,
		updates: { name?: string; description?: string; coverDataUrl?: string | null }
	) => Promise<void>;
	reorderPlaylistTracks: (playlistId: string, trackIds: string[]) => Promise<void>;
	moveTrack: (
		trackId: string,
		fromPlaylistId: string,
		toPlaylistId: string,
		newPosition?: number
	) => Promise<void>;
	reorderPlaylists: (playlistIds: string[]) => Promise<void>;
	updatePlaylistMeta: (
		id: string,
		updates: { name?: string; description?: string; coverDataUrl?: string | null }
	) => Promise<void>;
}

export const useLibraryStore = create<PlaylistState>((set, get) => ({
	// Playlists
	playlists: [],
	setPlaylists: playlists =>
		set(state => ({
			playlists: typeof playlists === 'function' ? playlists(state.playlists) : playlists,
		})),
	addPlaylist: playlist => set(state => ({ playlists: [...state.playlists, playlist] })),
	removePlaylist: id => set(state => ({ playlists: state.playlists.filter(p => p.id !== id) })),
	updatePlaylistOptimistic: (id, updates) =>
		set(state => ({
			playlists: state.playlists.map(p => (p.id === id ? { ...p, ...updates } : p)),
		})),

	// Current playlist
	currentPlaylistId: null,
	setCurrentPlaylistId: id => set({ currentPlaylistId: id }),
	tracks: [],
	setTracks: tracks => set({ tracks }),
	addTrackOptimistic: track => set(state => ({ tracks: [...state.tracks, track] })),
	removeTrackOptimistic: trackId =>
		set(state => ({ tracks: state.tracks.filter(t => t.id !== trackId) })),
	reorderTracksOptimistic: trackIds =>
		set(state => {
			const trackMap = new Map(state.tracks.map(t => [t.id, t]));
			const reordered = trackIds.map(id => trackMap.get(id)!).filter(Boolean);
			// Keep any tracks not in the new order (shouldn't happen, but safety)
			const remaining = state.tracks.filter(t => !trackIds.includes(t.id));
			return { tracks: [...reordered, ...remaining] };
		}),

	// Drag & drop state
	draggedTrackId: null,
	setDraggedTrackId: id => set({ draggedTrackId: id }),
	dragOverPlaylistId: null,
	setDragOverPlaylistId: id => set({ dragOverPlaylistId: id }),
	dragOverTrackId: null,
	setDragOverTrackId: id => set({ dragOverTrackId: id }),
	dragInsertIndex: null,
	setDragInsertIndex: index => set({ dragInsertIndex: index }),

	// Playlist reordering
	draggedPlaylistId: null,
	setDraggedPlaylistId: id => set({ draggedPlaylistId: id }),
	dragOverPlaylistIndex: null,
	setDragOverPlaylistIndex: index => set({ dragOverPlaylistIndex: index }),

	// Async actions
	loadPlaylists: async () => {
		const playlists = await unisono.playlists.list();
		set({ playlists });
	},

	loadPlaylist: async (id: string) => {
		set({ currentPlaylistId: id, tracks: [] });
		const tracks = await unisono.playlists.getTracks(id);
		set({ tracks });
	},

	createPlaylist: async (name: string) => {
		const playlist = await unisono.playlists.create(name);
		set(state => ({ playlists: [...state.playlists, playlist] }));
		return playlist;
	},

	renamePlaylist: async (id: string, name: string) => {
		await unisono.playlists.rename(id, name);
		set(state => ({
			playlists: state.playlists.map(p => (p.id === id ? { ...p, name } : p)),
		}));
	},

	deletePlaylist: async (id: string) => {
		await unisono.playlists.delete(id);
		set(state => ({
			playlists: state.playlists.filter(p => p.id !== id),
		}));
	},

	updatePlaylist: async (
		id: string,
		updates: { name?: string; description?: string; coverDataUrl?: string | null }
	) => {
		await unisono.playlists.update(id, updates);
		set(state => ({
			playlists: state.playlists.map(p => (p.id === id ? { ...p, ...updates } : p)),
		}));
	},

	reorderPlaylistTracks: async (playlistId: string, trackIds: string[]) => {
		await unisono.playlists.reorderTracks(playlistId, trackIds);
		// Optimistic update handled by reorderTracksOptimistic
	},

	moveTrack: async (
		trackId: string,
		fromPlaylistId: string,
		toPlaylistId: string,
		newPosition?: number
	) => {
		await unisono.playlists.moveTrack(trackId, fromPlaylistId, toPlaylistId, newPosition);
	},

	reorderPlaylists: async (playlistIds: string[]) => {
		await unisono.playlists.reorder(playlistIds);
		// The store will be refreshed from server after this
		await get().loadPlaylists();
	},

	updatePlaylistMeta: async (
		id: string,
		updates: { name?: string; description?: string; coverDataUrl?: string | null }
	) => {
		await unisono.playlists.update(id, updates);
		set(state => ({
			playlists: state.playlists.map(p => (p.id === id ? { ...p, ...updates } : p)),
		}));
	},
}));
