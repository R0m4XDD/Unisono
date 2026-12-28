// Preload script: bridges contextBridge with typed API
// Only exposes the narrow unisono API, NOT raw ipcRenderer

// @ts-check

import {
	WindowState,
	Track,
	Folder,
	LibraryScanProgress,
	UnifiedTrack,
	ProviderCapabilities,
	ProviderStatus,
	Playlist,
	StreamingFavorite,
	MusicVideoResult,
} from '../shared/types';

import { contextBridge, ipcRenderer } from 'electron';

interface GameOverlayToastPayload {
	title: string;
	artist: string;
	artwork?: string;
	isPlaying: boolean;
	durationMs?: number;
	position?: 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';
}

interface ImportedUrlResult {
	kind: 'track' | 'playlist';
	source: 'youtube' | 'soundcloud' | 'spotify';
	name: string;
	cover?: string;
	tracks: UnifiedTrack[];
}

// Expose only the necessary API to the renderer process
contextBridge.exposeInMainWorld('unisono', {
	// App info
	getInfo: () => {
		return ipcRenderer.invoke('unisono:app:getInfo');
	},

	// Window controls
	minimize: () => {
		return ipcRenderer.invoke('unisono:window:minimize');
	},

	toggleMaximize: () => {
		return ipcRenderer.invoke('unisono:window:toggle-maximize');
	},

	close: () => {
		return ipcRenderer.invoke('unisono:window:close');
	},

	// Get initial window state
	getWindowState: () => {
		return ipcRenderer.invoke('unisono:window:get-state');
	},

	// Window state subscription
	onStateChange: (cb: (state: WindowState) => void) => {
		const listener = (_event: Electron.IpcRendererEvent, state: WindowState) => {
			cb(state);
		};
		ipcRenderer.on('unisono:window:state', listener);
		return () => {
			ipcRenderer.removeListener('unisono:window:state', listener);
		};
	},

	// Mini-player API
	miniPlayer: {
		toggle: () => ipcRenderer.invoke('unisono:mini:toggle'),
		close: () => ipcRenderer.invoke('unisono:mini:close'),
		focusMain: () => ipcRenderer.invoke('unisono:mini:focusMain'),
		sendState: (state: unknown) => ipcRenderer.send('unisono:mini:state', state),
		onState: (cb: (state: unknown) => void) => {
			const listener = (_event: Electron.IpcRendererEvent, state: unknown) => cb(state);
			ipcRenderer.on('unisono:mini:state', listener);
			return () => {
				ipcRenderer.removeListener('unisono:mini:state', listener);
			};
		},
		sendCommand: (cmd: { type: string; value?: number }) =>
			ipcRenderer.send('unisono:mini:command', cmd),
		onCommand: (cb: (cmd: { type: string; value?: number }) => void) => {
			const listener = (_event: Electron.IpcRendererEvent, cmd: { type: string; value?: number }) =>
				cb(cmd);
			ipcRenderer.on('unisono:mini:command', listener);
			return () => {
				ipcRenderer.removeListener('unisono:mini:command', listener);
			};
		},
	},

	// Shortcut HUD & Global commands
	onShortcutCommand: (cb: (action: string) => void) => {
		const listener = (_event: Electron.IpcRendererEvent, action: string) => cb(action);
		ipcRenderer.on('unisono:shortcut:command', listener);
		return () => {
			ipcRenderer.removeListener('unisono:shortcut:command', listener);
		};
	},

	hud: {
		show: (payload: unknown) => ipcRenderer.send('unisono:hud:show', payload),
		onShow: (cb: (payload: unknown) => void) => {
			const listener = (_event: Electron.IpcRendererEvent, payload: unknown) => cb(payload);
			ipcRenderer.on('unisono:hud:show', listener);
			return () => {
				ipcRenderer.removeListener('unisono:hud:show', listener);
			};
		},
	},

	// Click-through Gaming Overlay API
	overlay: {
		showToast: (payload: GameOverlayToastPayload): Promise<boolean> =>
			ipcRenderer.invoke('unisono:overlay:showToast', payload),
		onData: (cb: (payload: GameOverlayToastPayload) => void) => {
			const listener = (_event: Electron.IpcRendererEvent, payload: GameOverlayToastPayload) =>
				cb(payload);
			ipcRenderer.on('unisono:overlay:data', listener);
			return () => {
				ipcRenderer.removeListener('unisono:overlay:data', listener);
			};
		},
		onHotkey: (cb: () => void) => {
			const listener = () => cb();
			ipcRenderer.on('unisono:overlay:hotkey', listener);
			return () => {
				ipcRenderer.removeListener('unisono:overlay:hotkey', listener);
			};
		},
	},

	// Windows Taskbar progress + Thumbar buttons
	updateTaskbar: (payload: { progress: number; isPlaying: boolean; hasTrack: boolean }) =>
		ipcRenderer.send('unisono:window:updateTaskbar', payload),

	// Clipboard API
	clipboard: {
		readText: async (): Promise<string> => {
			return ipcRenderer.invoke('unisono:clipboard:readText');
		},
	},

	// Jam Room deep links (unisono://jam/<CODE>)
	jam: {
		onDeepLink: (cb: (code: string) => void) => {
			const listener = (_event: Electron.IpcRendererEvent, code: string) => cb(code);
			ipcRenderer.on('unisono:deeplink:jam', listener);
			return () => {
				ipcRenderer.removeListener('unisono:deeplink:jam', listener);
			};
		},
	},

	// Unified Local Server (Phone Remote, OBS Widget, REST/SSE API)
	remote: {
		getInfo: () => ipcRenderer.invoke('unisono:remote:getInfo'),
		setEnabled: (enabled: boolean) => ipcRenderer.invoke('unisono:remote:setEnabled', enabled),
		regenerateToken: () => ipcRenderer.invoke('unisono:remote:regenerateToken'),
		sendState: (state: unknown) => ipcRenderer.send('unisono:remote:state', state),
		onCommand: (cb: (cmd: { type: string; value?: number }) => void) => {
			const listener = (_event: Electron.IpcRendererEvent, cmd: { type: string; value?: number }) =>
				cb(cmd);
			ipcRenderer.on('unisono:remote:command', listener);
			return () => {
				ipcRenderer.removeListener('unisono:remote:command', listener);
			};
		},
	},

	// Game Process Auto-Rules & Push-to-Duck
	gameWatcher: {
		getStatus: () => ipcRenderer.invoke('unisono:game:getStatus'),
		configure: (enabled: boolean, customProcesses?: string[]) =>
			ipcRenderer.invoke('unisono:game:configure', enabled, customProcesses),
		onStatus: (
			cb: (status: {
				enabled: boolean;
				activeGame: string | null;
				customProcesses: string[];
			}) => void
		) => {
			const listener = (
				_event: Electron.IpcRendererEvent,
				status: { enabled: boolean; activeGame: string | null; customProcesses: string[] }
			) => cb(status);
			ipcRenderer.on('unisono:game:status', listener);
			return () => {
				ipcRenderer.removeListener('unisono:game:status', listener);
			};
		},
		onDuckToggle: (cb: () => void) => {
			const listener = () => cb();
			ipcRenderer.on('unisono:game:duckToggle', listener);
			return () => {
				ipcRenderer.removeListener('unisono:game:duckToggle', listener);
			};
		},
		onEcoToggle: (cb: () => void) => {
			const listener = () => cb();
			ipcRenderer.on('unisono:game:ecoToggle', listener);
			return () => {
				ipcRenderer.removeListener('unisono:game:ecoToggle', listener);
			};
		},
	},

	// Global media commands subscription
	onMediaCommand: (cb: (action: 'play-pause' | 'next' | 'prev') => void) => {
		const listener = (
			_event: Electron.IpcRendererEvent,
			action: 'play-pause' | 'next' | 'prev'
		) => {
			cb(action);
		};
		ipcRenderer.on('unisono:media:command', listener);
		return () => {
			ipcRenderer.removeListener('unisono:media:command', listener);
		};
	},

	// Library API
	library: {
		selectFolder: async () => {
			return ipcRenderer.invoke('unisono:library:selectFolder');
		},

		getFolders: async (): Promise<Folder[]> => {
			return ipcRenderer.invoke('unisono:library:getFolders');
		},

		removeFolder: async (folderPath: string): Promise<{ ok: boolean }> => {
			return ipcRenderer.invoke('unisono:library:removeFolder', folderPath);
		},

		scanFolder: async (
			folderPath: string,
			_onProgress?: (progress: LibraryScanProgress) => void
		): Promise<{ ok: boolean; result?: unknown; error?: string }> => {
			return ipcRenderer.invoke('unisono:library:scanFolder', folderPath);
		},

		getTracks: async (): Promise<Track[]> => {
			return ipcRenderer.invoke('unisono:library:getTracks');
		},

		getWatchStatus: async (): Promise<{
			enabled: boolean;
			watchedFolders: string[];
			lastEventAt: number | null;
		}> => {
			return ipcRenderer.invoke('unisono:library:getWatchStatus');
		},

		setWatchEnabled: async (
			enabled: boolean
		): Promise<{
			enabled: boolean;
			watchedFolders: string[];
			lastEventAt: number | null;
		}> => {
			return ipcRenderer.invoke('unisono:library:setWatchEnabled', enabled);
		},

		syncAllFolders: async (): Promise<{ totalAdded: number; totalRemoved: number }> => {
			return ipcRenderer.invoke('unisono:library:syncAllFolders');
		},

		onUpdated: (
			cb: (event: { folderPath: string; added: number; removed: number; timestamp: number }) => void
		) => {
			const listener = (
				_event: Electron.IpcRendererEvent,
				payload: { folderPath: string; added: number; removed: number; timestamp: number }
			) => cb(payload);
			ipcRenderer.on('unisono:library:updated', listener);
			return () => {
				ipcRenderer.removeListener('unisono:library:updated', listener);
			};
		},

		searchTracks: async (query: string): Promise<Track[]> => {
			return ipcRenderer.invoke('unisono:library:searchTracks', query);
		},

		deleteTrack: async (
			trackId: string,
			options?: { deleteFile?: boolean; ignorePath?: boolean }
		): Promise<{ ok: boolean; trashed?: boolean; error?: string }> => {
			return ipcRenderer.invoke('unisono:library:deleteTrack', trackId, options);
		},

		deleteTracks: async (
			trackIds: string[],
			options?: { deleteFiles?: boolean; ignorePaths?: boolean }
		): Promise<{ ok: boolean; deleted: number; trashed: number; failed: string[] }> => {
			return ipcRenderer.invoke('unisono:library:deleteTracks', trackIds, options);
		},

		getCleanupConfig: async (): Promise<{ minDurationSec: number; ignoredCount: number }> => {
			return ipcRenderer.invoke('unisono:library:getCleanupConfig');
		},

		setMinDuration: async (
			seconds: number
		): Promise<{ minDurationSec: number; ignoredCount: number }> => {
			return ipcRenderer.invoke('unisono:library:setMinDuration', seconds);
		},

		purgeShortTracks: async (
			minSeconds: number
		): Promise<{
			ok: boolean;
			removed: number;
			config: { minDurationSec: number; ignoredCount: number };
		}> => {
			return ipcRenderer.invoke('unisono:library:purgeShortTracks', minSeconds);
		},

		clearIgnored: async (): Promise<{ minDurationSec: number; ignoredCount: number }> => {
			return ipcRenderer.invoke('unisono:library:clearIgnored');
		},
	},

	// Providers API
	providers: {
		list: async (): Promise<
			Array<{
				id: string;
				name: string;
				capabilities: ProviderCapabilities;
				enabled: boolean;
				status: ProviderStatus;
			}>
		> => {
			return ipcRenderer.invoke('unisono:providers:list');
		},

		toggle: async (providerId: string, enabled: boolean): Promise<boolean> => {
			return ipcRenderer.invoke('unisono:providers:toggle', providerId, enabled);
		},

		searchAll: async (query: string): Promise<UnifiedTrack[]> => {
			return ipcRenderer.invoke('unisono:providers:searchAll', query);
		},
		getArtistProfile: (
			artistName: string,
			hint?: {
				trackTitle?: string;
				source?: string;
				sourceTrackId?: string;
				providerArtistId?: string;
			}
		) => ipcRenderer.invoke('unisono:providers:getArtistProfile', artistName, hint),
		searchArtists: (query: string) => ipcRenderer.invoke('unisono:providers:searchArtists', query),
		getAlbumDetails: (
			albumId: string,
			source: string,
			fallbackMeta?: {
				artist?: string;
				title?: string;
				cover?: string;
				releaseDate?: string;
				recordType?: string;
			}
		) => ipcRenderer.invoke('unisono:providers:getAlbumDetails', albumId, source, fallbackMeta),

		getStream: async (
			providerId: string,
			trackId: string,
			forceRefresh?: boolean
		): Promise<string> => {
			return ipcRenderer.invoke('unisono:providers:getStream', providerId, trackId, forceRefresh);
		},

		getLibrary: async (): Promise<UnifiedTrack[]> => {
			return ipcRenderer.invoke('unisono:providers:library');
		},

		getRelated: async (providerId: string, trackId: string): Promise<UnifiedTrack[]> => {
			return ipcRenderer.invoke('unisono:providers:getRelated', providerId, trackId);
		},

		findMusicVideo: async (
			title: string,
			artist: string,
			forceRefresh?: boolean
		): Promise<MusicVideoResult | null> => {
			return ipcRenderer.invoke('unisono:providers:findMusicVideo', title, artist, forceRefresh);
		},

		importUrl: async (url: string, importId?: string): Promise<ImportedUrlResult | null> => {
			return ipcRenderer.invoke('unisono:providers:importUrl', url, importId);
		},

		onImportProgress: (cb: (event: unknown) => void) => {
			const listener = (_event: Electron.IpcRendererEvent, payload: unknown) => cb(payload);
			ipcRenderer.on('unisono:providers:importProgress', listener);
			return () => {
				ipcRenderer.removeListener('unisono:providers:importProgress', listener);
			};
		},
	},

	// Playlists API
	playlists: {
		list: async (): Promise<Playlist[]> => {
			return ipcRenderer.invoke('unisono:playlists:list');
		},

		create: async (name: string): Promise<Playlist> => {
			return ipcRenderer.invoke('unisono:playlists:create', name);
		},

		rename: async (playlistId: string, name: string): Promise<boolean> => {
			return ipcRenderer.invoke('unisono:playlists:rename', playlistId, name);
		},

		delete: async (playlistId: string): Promise<boolean> => {
			return ipcRenderer.invoke('unisono:playlists:delete', playlistId);
		},

		addTrack: async (playlistId: string, track: UnifiedTrack): Promise<boolean> => {
			return ipcRenderer.invoke('unisono:playlists:addTrack', playlistId, track);
		},

		removeTrack: async (playlistId: string, trackId: string): Promise<boolean> => {
			return ipcRenderer.invoke('unisono:playlists:removeTrack', playlistId, trackId);
		},

		getTracks: async (playlistId: string): Promise<UnifiedTrack[]> => {
			return ipcRenderer.invoke('unisono:playlists:getTracks', playlistId);
		},

		reorderTracks: async (playlistId: string, trackIds: string[]): Promise<boolean> => {
			return ipcRenderer.invoke('unisono:playlists:reorderTracks', playlistId, trackIds);
		},

		moveTrack: async (
			trackId: string,
			fromPlaylistId: string,
			toPlaylistId: string,
			newPosition?: number
		): Promise<boolean> => {
			return ipcRenderer.invoke(
				'unisono:playlists:moveTrack',
				trackId,
				fromPlaylistId,
				toPlaylistId,
				newPosition
			);
		},

		reorder: async (playlistIds: string[]): Promise<boolean> => {
			return ipcRenderer.invoke('unisono:playlists:reorder', playlistIds);
		},

		update: async (
			playlistId: string,
			updates: { name?: string; description?: string; coverDataUrl?: string | null }
		): Promise<boolean> => {
			return ipcRenderer.invoke('unisono:playlists:update', playlistId, updates);
		},

		get: async (playlistId: string): Promise<Playlist | null> => {
			return ipcRenderer.invoke('unisono:playlists:get', playlistId);
		},
	},

	// Favorites API
	favorites: {
		list: async (): Promise<UnifiedTrack[]> => {
			return ipcRenderer.invoke('unisono:favorites:list');
		},

		toggle: async (trackId: string, track?: UnifiedTrack): Promise<boolean> => {
			return ipcRenderer.invoke('unisono:favorites:toggle', trackId, track);
		},

		isFavorite: async (trackId: string): Promise<boolean> => {
			return ipcRenderer.invoke('unisono:favorites:isFavorite', trackId);
		},

		addStreaming: async (favorite: StreamingFavorite): Promise<boolean> => {
			return ipcRenderer.invoke('unisono:favorites:addStreaming', favorite);
		},
	},

	// Lyrics API
	lyrics: {
		get: async (
			artist: string,
			title: string
		): Promise<{
			syncedLyrics?: string;
			plainLyrics?: string;
			error?: string;
			offsetMs?: number;
		}> => {
			return ipcRenderer.invoke('unisono:lyrics:get', artist, title);
		},
		setOffset: async (
			artist: string,
			title: string,
			offsetMs: number
		): Promise<{ ok: boolean }> => {
			return ipcRenderer.invoke('unisono:lyrics:setOffset', artist, title, offsetMs);
		},
		getOffset: async (artist: string, title: string): Promise<number> => {
			return ipcRenderer.invoke('unisono:lyrics:getOffset', artist, title);
		},
		searchCandidates: async (
			query: string
		): Promise<
			Array<{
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
			}>
		> => {
			return ipcRenderer.invoke('unisono:lyrics:searchCandidates', query);
		},
		selectCandidate: async (
			candidate: {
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
			},
			targetArtist: string,
			targetTitle: string
		): Promise<{
			syncedLyrics?: string;
			plainLyrics?: string;
			source?: string;
			error?: string;
			offsetMs?: number;
		}> => {
			return ipcRenderer.invoke(
				'unisono:lyrics:selectCandidate',
				candidate,
				targetArtist,
				targetTitle
			);
		},
		searchByText: async (
			snippet: string
		): Promise<
			Array<{
				artist: string;
				title: string;
				matchedLine: string;
				score: number;
				source: string;
				track?: UnifiedTrack;
			}>
		> => {
			return ipcRenderer.invoke('unisono:lyrics:searchByText', snippet);
		},
		translate: async (
			lines: string[],
			targetLang?: 'ru' | 'uk' | 'en'
		): Promise<{
			detectedLang: string;
			translations: string[];
			romanizations: string[];
		}> => {
			return ipcRenderer.invoke('unisono:lyrics:translate', lines, targetLang);
		},
	},

	// Discord Rich Presence + Party & Join API
	discord: {
		update: async (payload: {
			title: string;
			artist: string;
			album?: string;
			artwork?: string;
			isPlaying: boolean;
			currentTime: number;
			duration: number;
			jam?: {
				roomCode: string;
				partySize: number;
				partyMax: number;
				mode: 'jam' | 'dj';
			};
		}): Promise<{ ok: boolean }> => {
			return ipcRenderer.invoke('unisono:discord:update', payload);
		},
		clear: async (): Promise<{ ok: boolean }> => {
			return ipcRenderer.invoke('unisono:discord:clear');
		},
		setConfig: async (
			enabled: boolean,
			clientId?: string
		): Promise<{
			enabled: boolean;
			connected: boolean;
			clientId: string;
			username?: string;
			error?: string;
			autoAcceptJoinRequests?: boolean;
			partyActive?: boolean;
		}> => {
			return ipcRenderer.invoke('unisono:discord:setConfig', enabled, clientId);
		},
		getStatus: async (): Promise<{
			enabled: boolean;
			connected: boolean;
			clientId: string;
			username?: string;
			error?: string;
			autoAcceptJoinRequests?: boolean;
			partyActive?: boolean;
		}> => {
			return ipcRenderer.invoke('unisono:discord:getStatus');
		},
		setAutoAccept: async (
			enabled: boolean
		): Promise<{
			enabled: boolean;
			connected: boolean;
			clientId: string;
			username?: string;
			error?: string;
			autoAcceptJoinRequests?: boolean;
			partyActive?: boolean;
		}> => {
			return ipcRenderer.invoke('unisono:discord:setAutoAccept', enabled);
		},
		respondJoinRequest: async (userId: string, accept: boolean): Promise<{ ok: boolean }> => {
			return ipcRenderer.invoke('unisono:discord:respondJoinRequest', userId, accept);
		},
		onJoinRequest: (
			cb: (req: {
				userId: string;
				username: string;
				globalName?: string;
				avatar?: string;
				autoAccepted: boolean;
			}) => void
		) => {
			const listener = (
				_event: Electron.IpcRendererEvent,
				req: {
					userId: string;
					username: string;
					globalName?: string;
					avatar?: string;
					autoAccepted: boolean;
				}
			) => cb(req);
			ipcRenderer.on('unisono:discord:joinRequest', listener);
			return () => {
				ipcRenderer.removeListener('unisono:discord:joinRequest', listener);
			};
		},
	},

	// On-the-fly Offline Audio Cache API
	cache: {
		getStats: async (): Promise<{
			enabled: boolean;
			maxSizeMb: number;
			streamingEnabled: boolean;
			totalBytes: number;
			trackCount: number;
			cacheDir: string;
		}> => ipcRenderer.invoke('unisono:cache:getStats'),
		setConfig: async (partial: {
			enabled?: boolean;
			maxSizeMb?: number;
			streamingEnabled?: boolean;
		}): Promise<{
			enabled: boolean;
			maxSizeMb: number;
			streamingEnabled: boolean;
			totalBytes: number;
			trackCount: number;
			cacheDir: string;
		}> => ipcRenderer.invoke('unisono:cache:setConfig', partial),
		clear: async (): Promise<{
			enabled: boolean;
			maxSizeMb: number;
			streamingEnabled: boolean;
			totalBytes: number;
			trackCount: number;
			cacheDir: string;
		}> => ipcRenderer.invoke('unisono:cache:clear'),
		hasKeys: async (keys: string[]): Promise<string[]> =>
			ipcRenderer.invoke('unisono:cache:hasKeys', keys),
		openFolder: async (): Promise<boolean> => ipcRenderer.invoke('unisono:cache:openFolder'),
	},

	// Built-in GitHub Releases Self-Updater API
	updater: {
		getConfig: async () => ipcRenderer.invoke('unisono:updater:getConfig'),
		setConfig: async (partial: { repo?: string; autoCheck?: boolean }) =>
			ipcRenderer.invoke('unisono:updater:setConfig', partial),
		check: async () => ipcRenderer.invoke('unisono:updater:check'),
		download: async () => ipcRenderer.invoke('unisono:updater:download'),
		install: async () => ipcRenderer.invoke('unisono:updater:install'),
		onProgress: (cb: (ev: unknown) => void) => {
			const listener = (_event: Electron.IpcRendererEvent, ev: unknown) => cb(ev);
			ipcRenderer.on('unisono:updater:progress', listener);
			return () => {
				ipcRenderer.removeListener('unisono:updater:progress', listener);
			};
		},
	},

	// User-configured Network Proxy (HTTP/HTTPS, SOCKS5, DPI Bypass & Hybrid)
	proxy: {
		getConfig: async () => ipcRenderer.invoke('unisono:proxy:getConfig'),
		setConfig: async (partial: Record<string, unknown>) =>
			ipcRenderer.invoke('unisono:proxy:setConfig', partial),
		test: async (partial?: Record<string, unknown>) =>
			ipcRenderer.invoke('unisono:proxy:test', partial),
		getStatus: async () => ipcRenderer.invoke('unisono:proxy:getStatus'),
		refreshRemote: async () => ipcRenderer.invoke('unisono:proxy:refreshRemote'),
	},

	// Max Performance / Gaming Mode (0 MB VRAM, RAM trim, CPU priority)
	performance: {
		getConfig: async () => ipcRenderer.invoke('unisono:performance:getConfig'),
		setConfig: async (partial: Record<string, unknown>) =>
			ipcRenderer.invoke('unisono:performance:setConfig', partial),
		setRuntimeActive: async (active: boolean, reason?: 'manual' | 'game') =>
			ipcRenderer.invoke('unisono:performance:setRuntimeActive', active, reason),
		getMetrics: async () => ipcRenderer.invoke('unisono:performance:getMetrics'),
		freeMemory: async () => ipcRenderer.invoke('unisono:performance:freeMemory'),
		relaunch: async () => ipcRenderer.invoke('unisono:performance:relaunch'),
		onConfigChange: (cb: (cfg: unknown) => void) => {
			const handler = (_event: Electron.IpcRendererEvent, cfg: unknown) => cb(cfg);
			ipcRenderer.on('unisono:performance:configChange', handler);
			return () => ipcRenderer.removeListener('unisono:performance:configChange', handler);
		},
	},

	// System Tray & Tray-Only background mode API
	tray: {
		getConfig: async () => ipcRenderer.invoke('unisono:tray:getConfig'),
		setConfig: async (partial: {
			enabled?: boolean;
			startInTray?: boolean;
			openAtLogin?: boolean;
		}) => ipcRenderer.invoke('unisono:tray:setConfig', partial),
		hideToTray: async () => ipcRenderer.invoke('unisono:tray:hideToTray'),
		quit: async () => ipcRenderer.invoke('unisono:tray:quit'),
		updateState: (state: { title: string; artist: string; isPlaying: boolean }) => {
			ipcRenderer.send('unisono:tray:updateState', state);
		},
		onCommand: (cb: (cmd: 'toggle-play' | 'next' | 'prev') => void) => {
			const listener = (_event: Electron.IpcRendererEvent, cmd: 'toggle-play' | 'next' | 'prev') =>
				cb(cmd);
			ipcRenderer.on('unisono:tray:command', listener);
			return () => {
				ipcRenderer.removeListener('unisono:tray:command', listener);
			};
		},
		onHiddenChange: (cb: (hidden: boolean) => void) => {
			const listener = (_event: Electron.IpcRendererEvent, hidden: boolean) => cb(hidden);
			ipcRenderer.on('unisono:tray:hiddenChange', listener);
			return () => {
				ipcRenderer.removeListener('unisono:tray:hiddenChange', listener);
			};
		},
		onConfigChanged: (
			cb: (cfg: {
				enabled: boolean;
				startInTray: boolean;
				openAtLogin: boolean;
				hidden: boolean;
				isPackaged: boolean;
			}) => void
		) => {
			const listener = (
				_event: Electron.IpcRendererEvent,
				cfg: {
					enabled: boolean;
					startInTray: boolean;
					openAtLogin: boolean;
					hidden: boolean;
					isPackaged: boolean;
				}
			) => cb(cfg);
			ipcRenderer.on('unisono:tray:configChanged', listener);
			return () => {
				ipcRenderer.removeListener('unisono:tray:configChanged', listener);
			};
		},
	},
});
