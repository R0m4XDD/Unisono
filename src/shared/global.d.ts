// Global type declarations for window.unisono API
import { WindowState, Track, Folder, LibraryScanProgress, Playlist, UnifiedTrack } from './types';

declare global {
	interface Window {
		unisono: {
			getInfo: () => Promise<{
				name: string;
				version: string;
				platform: string;
				arch: string;
			}>;
			minimize: () => Promise<{ ok: boolean; error?: string }>;
			toggleMaximize: () => Promise<{ ok: boolean; error?: string }>;
			close: () => Promise<{ ok: boolean; error?: string }>;
			getWindowState: () => Promise<WindowState>;
			onStateChange: (
				cb: (state: WindowState) => void
			) => () => void;
			library: {
				selectFolder: () => Promise<{ ok: boolean; folder?: Folder; error?: string }>;
				getFolders: () => Promise<Folder[]>;
				removeFolder: (folderPath: string) => Promise<{ ok: boolean }>;
				scanFolder: (
					folderPath: string,
					onProgress?: (progress: LibraryScanProgress) => void,
				) => Promise<{ ok: boolean; result?: Record<string, unknown>; error?: string }>;
				getTracks: () => Promise<Track[]>;
				searchTracks: (query: string) => Promise<Track[]>;
			};
			providers: {
				list: () => Promise<Array<{
					id: string;
					name: string;
					capabilities: { search: boolean; stream: boolean; library: boolean; lyrics: boolean };
					enabled: boolean;
					status: 'online' | 'degraded' | 'offline';
				}>>;
				toggle: (providerId: string, enabled: boolean) => Promise<boolean>;
				searchAll: (query: string) => Promise<UnifiedTrack[]>;
		searchArtists: (query: string) => Promise<Array<{ name: string; picture?: string; fans?: number; source: 'deezer' | 'tracks' }>>;
				getStream: (providerId: string, trackId: string) => Promise<string>;
				getLibrary: () => Promise<UnifiedTrack[]>;
			};
			playlists: {
				list: () => Promise<Playlist[]>;
				create: (name: string) => Promise<Playlist>;
				rename: (playlistId: string, name: string) => Promise<boolean>;
				delete: (playlistId: string) => Promise<boolean>;
				addTrack: (playlistId: string, track: UnifiedTrack) => Promise<boolean>;
				removeTrack: (playlistId: string, trackId: string) => Promise<boolean>;
				getTracks: (playlistId: string) => Promise<UnifiedTrack[]>;
			};
			favorites: {
				list: () => Promise<UnifiedTrack[]>;
				toggle: (trackId: string) => Promise<boolean>;
				isFavorite: (trackId: string) => Promise<boolean>;
			};
			lyrics: {
				get: (artist: string, title: string) => Promise<{ syncedLyrics?: string; plainLyrics?: string; error?: string }>;
			};
		};
	}

	interface ImportMeta {
		env: {
			DEV: boolean;
			PROD: boolean;
			MODE: string;
			[key: string]: string | boolean | undefined;
		};
	}
}

export {};