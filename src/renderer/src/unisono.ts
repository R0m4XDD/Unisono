export type ShortcutAction =
	'play-pause' | 'next' | 'prev' | 'volume-up' | 'volume-down' | 'toggle-like' | 'toggle-mini';

export interface ShortcutHudPayload {
	kind: 'play' | 'pause' | 'next' | 'prev' | 'volume' | 'like' | 'unlike' | 'mini';
	label: string;
	title?: string;
	artist?: string;
	artwork?: string;
	volume?: number;
}

export interface GameOverlayToastPayload {
	title: string;
	artist: string;
	artwork?: string;
	isPlaying: boolean;
	durationMs?: number;
	position?: 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';
}

export interface MiniPlayerState {
	title: string;
	artist: string;
	artwork: string;
	isPlaying: boolean;
	currentTime: number;
	duration: number;
	isFavorite: boolean;
}

export interface MiniPlayerCommand {
	type: 'play-pause' | 'next' | 'prev' | 'toggle-like' | 'seek' | 'request-state';
	value?: number;
}

export interface RemoteQueueItem {
	index: number;
	id: string;
	title: string;
	artist: string;
	artwork?: string;
	duration: number;
}

export interface RemotePlayerState {
	title: string;
	artist: string;
	album: string;
	artwork: string;
	isPlaying: boolean;
	currentTime: number;
	duration: number;
	volume: number;
	isMuted: boolean;
	isFavorite: boolean;
	shuffle: boolean;
	repeat: 'off' | 'all' | 'one';
	queue: RemoteQueueItem[];
	currentIndex: number;
	updatedAt: number;
}

export interface RemoteCommand {
	type:
		| 'play-pause'
		| 'play'
		| 'pause'
		| 'next'
		| 'prev'
		| 'toggle-like'
		| 'toggle-shuffle'
		| 'cycle-repeat'
		| 'seek'
		| 'volume'
		| 'play-queue-index';
	value?: number;
}

export interface GameWatcherStatus {
	enabled: boolean;
	activeGame: string | null;
	customProcesses: string[];
}

export interface LyricsTranslateResult {
	detectedLang: string;
	translations: string[];
	romanizations: string[];
}

export interface RemoteServerInfo {
	running: boolean;
	port: number;
	lanIp: string;
	lanUrl: string;
	localUrl: string;
	obsUrl: string;
	apiUrl: string;
	token: string;
	clientsCount: number;
}

// Type declarations for the unisono API exposed by preload
// This module provides type-safe access to window.unisono

import {
	WindowState,
	Track,
	Folder,
	LibraryScanProgress,
	UnifiedTrack,
	ProviderCapabilities,
	ProviderStatus,
	Playlist,
	StreamingFavorite as SharedStreamingFavorite,
	MusicVideoResult as SharedMusicVideoResult,
} from '../../shared/types';

// Re-export shared types for renderer consumers
export type StreamingFavorite = SharedStreamingFavorite;
export type MusicVideoResult = SharedMusicVideoResult;

export interface ImportedUrlResult {
	kind: 'track' | 'playlist';
	source: 'youtube' | 'soundcloud' | 'spotify';
	name: string;
	cover?: string;
	tracks: UnifiedTrack[];
}

export interface ImportUrlProgressEvent {
	importId?: string;
	phase: 'fetching' | 'resolving' | 'saving' | 'done' | 'error';
	source: 'youtube' | 'soundcloud' | 'spotify';
	playlistName?: string;
	cover?: string;
	current: number;
	total: number;
	trackTitle?: string;
	message?: string;
}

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

export interface LyricsSearchHit {
	artist: string;
	title: string;
	matchedLine: string;
	score: number;
	source: string;
	track?: UnifiedTrack;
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

export interface RelatedArtist {
	name: string;
	picture?: string;
	fans?: number;
}

export interface ArtistProfileHint {
	trackTitle?: string;
	source?: string;
	sourceTrackId?: string;
	providerArtistId?: string;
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

export interface WatchFoldersStatus {
	enabled: boolean;
	watchedFolders: string[];
	lastEventAt: number | null;
}

export interface WatchFoldersUpdateEvent {
	folderPath: string;
	added: number;
	removed: number;
	timestamp: number;
}

// Define the full API type
interface UnisonoAPI {
	getInfo: () => Promise<{ name: string; version: string; platform: string; arch: string }>;
	minimize: () => Promise<{ ok: boolean; error?: string }>;
	toggleMaximize: () => Promise<{ ok: boolean; error?: string }>;
	close: () => Promise<{ ok: boolean; error?: string }>;
	getWindowState: () => Promise<WindowState>;
	onStateChange: (cb: (state: WindowState) => void) => () => void;
	miniPlayer?: {
		toggle: () => Promise<{ open: boolean }>;
		close: () => Promise<{ ok: boolean }>;
		focusMain: () => Promise<{ ok: boolean }>;
		sendState: (state: MiniPlayerState) => void;
		onState: (cb: (state: MiniPlayerState) => void) => () => void;
		sendCommand: (cmd: MiniPlayerCommand) => void;
		onCommand: (cb: (cmd: MiniPlayerCommand) => void) => () => void;
	};
	onMediaCommand: (cb: (action: 'play-pause' | 'next' | 'prev') => void) => () => void;
	onShortcutCommand?: (cb: (action: ShortcutAction) => void) => () => void;
	hud?: {
		show: (payload: ShortcutHudPayload) => void;
		onShow: (cb: (payload: ShortcutHudPayload) => void) => () => void;
	};
	overlay?: {
		showToast: (payload: GameOverlayToastPayload) => Promise<boolean>;
		onData: (cb: (payload: GameOverlayToastPayload) => void) => () => void;
		onHotkey: (cb: () => void) => () => void;
	};
	updateTaskbar?: (payload: { progress: number; isPlaying: boolean; hasTrack: boolean }) => void;
	clipboard?: {
		readText: () => Promise<string>;
	};
	jam?: {
		onDeepLink: (cb: (code: string) => void) => () => void;
	};
	remote?: {
		getInfo: () => Promise<RemoteServerInfo>;
		setEnabled: (enabled: boolean) => Promise<RemoteServerInfo>;
		regenerateToken: () => Promise<RemoteServerInfo>;
		sendState: (state: RemotePlayerState) => void;
		onCommand: (cb: (cmd: RemoteCommand) => void) => () => void;
	};
	gameWatcher?: {
		getStatus: () => Promise<GameWatcherStatus>;
		configure: (enabled: boolean, customProcesses?: string[]) => Promise<GameWatcherStatus>;
		onStatus: (cb: (status: GameWatcherStatus) => void) => () => void;
		onDuckToggle: (cb: () => void) => () => void;
		onEcoToggle?: (cb: () => void) => () => void;
	};
	library: {
		selectFolder: () => Promise<{ ok: boolean; folder?: Folder; error?: string }>;
		getFolders: () => Promise<Folder[]>;
		removeFolder: (folderPath: string) => Promise<{ ok: boolean }>;
		scanFolder: (
			folderPath: string,
			_onProgress?: (progress: LibraryScanProgress) => void
		) => Promise<{ ok: boolean; result?: Record<string, unknown>; error?: string }>;
		getTracks: () => Promise<Track[]>;
		searchTracks: (query: string) => Promise<Track[]>;
		deleteTrack: (
			trackId: string,
			options?: { deleteFile?: boolean; ignorePath?: boolean }
		) => Promise<{ ok: boolean; trashed?: boolean; error?: string }>;
		deleteTracks?: (
			trackIds: string[],
			options?: { deleteFiles?: boolean; ignorePaths?: boolean }
		) => Promise<LibraryBulkDeleteResult>;
		getCleanupConfig?: () => Promise<LibraryCleanupConfig>;
		setMinDuration?: (seconds: number) => Promise<LibraryCleanupConfig>;
		purgeShortTracks?: (
			minSeconds: number
		) => Promise<{ ok: boolean; removed: number; config: LibraryCleanupConfig }>;
		clearIgnored?: () => Promise<LibraryCleanupConfig>;
		getWatchStatus?: () => Promise<WatchFoldersStatus>;
		setWatchEnabled?: (enabled: boolean) => Promise<WatchFoldersStatus>;
		syncAllFolders?: () => Promise<{ totalAdded: number; totalRemoved: number }>;
		onUpdated?: (cb: (ev: WatchFoldersUpdateEvent) => void) => () => void;
	};
	providers: {
		list: () => Promise<
			Array<{
				id: string;
				name: string;
				capabilities: ProviderCapabilities;
				enabled: boolean;
				status: ProviderStatus;
			}>
		>;
		toggle: (providerId: string, enabled: boolean) => Promise<boolean>;
		searchAll: (query: string) => Promise<UnifiedTrack[]>;
		getStream: (providerId: string, trackId: string, forceRefresh?: boolean) => Promise<string>;
		getLibrary: () => Promise<UnifiedTrack[]>;
		getRelated: (providerId: string, trackId: string) => Promise<UnifiedTrack[]>;
		findMusicVideo: (
			title: string,
			artist: string,
			forceRefresh?: boolean
		) => Promise<MusicVideoResult | null>;
		getArtistProfile: (artistName: string, hint?: ArtistProfileHint) => Promise<ArtistProfile>;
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
		) => Promise<AlbumDetails>;
		searchArtists: (query: string) => Promise<
			Array<{
				name: string;
				picture?: string;
				fans?: number;
				source: 'deezer' | 'soundcloud' | 'apple' | 'tracks';
				providerArtistId?: string;
			}>
		>;
		importUrl?: (url: string, importId?: string) => Promise<ImportedUrlResult | null>;
		onImportProgress?: (cb: (ev: ImportUrlProgressEvent) => void) => () => void;
	};
	playlists: {
		list: () => Promise<Playlist[]>;
		create: (name: string) => Promise<Playlist>;
		rename: (playlistId: string, name: string) => Promise<boolean>;
		delete: (playlistId: string) => Promise<boolean>;
		addTrack: (playlistId: string, track: UnifiedTrack) => Promise<boolean>;
		removeTrack: (playlistId: string, trackId: string) => Promise<boolean>;
		getTracks: (playlistId: string) => Promise<UnifiedTrack[]>;
		reorderTracks: (playlistId: string, trackIds: string[]) => Promise<boolean>;
		moveTrack: (
			trackId: string,
			fromPlaylistId: string,
			toPlaylistId: string,
			newPosition?: number
		) => Promise<boolean>;
		reorder: (playlistIds: string[]) => Promise<boolean>;
		update: (
			playlistId: string,
			updates: { name?: string; description?: string; coverDataUrl?: string | null }
		) => Promise<Playlist | null>;
		get: (playlistId: string) => Promise<Playlist | null>;
	};

	favorites: {
		list: () => Promise<UnifiedTrack[]>;
		toggle: (trackId: string, track?: UnifiedTrack) => Promise<boolean>;
		isFavorite: (trackId: string) => Promise<boolean>;
		addStreaming: (favorite: StreamingFavorite) => Promise<void>;
	};

	lyrics: {
		get: (
			artist: string,
			title: string
		) => Promise<{
			syncedLyrics?: string;
			plainLyrics?: string;
			error?: string;
			offsetMs?: number;
		}>;
		getOffset: (artist: string, title: string) => Promise<number>;
		setOffset: (artist: string, title: string, offsetMs: number) => Promise<boolean>;
		searchByText: (snippet: string) => Promise<LyricsSearchHit[]>;
		searchCandidates?: (query: string) => Promise<ManualLyricsCandidate[]>;
		selectCandidate?: (
			candidate: ManualLyricsCandidate,
			targetArtist: string,
			targetTitle: string
		) => Promise<{
			syncedLyrics?: string;
			plainLyrics?: string;
			source?: string;
			error?: string;
			offsetMs?: number;
		}>;
		translate?: (
			lines: string[],
			targetLang?: 'ru' | 'uk' | 'en'
		) => Promise<LyricsTranslateResult>;
	};
	discord: {
		update: (payload: {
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
		}) => Promise<{ ok: boolean }>;
		clear: () => Promise<{ ok: boolean }>;
		setConfig: (
			enabled: boolean,
			clientId?: string
		) => Promise<{
			enabled: boolean;
			connected: boolean;
			clientId: string;
			username?: string;
			error?: string;
			autoAcceptJoinRequests?: boolean;
			partyActive?: boolean;
		}>;
		getStatus: () => Promise<{
			enabled: boolean;
			connected: boolean;
			clientId: string;
			username?: string;
			error?: string;
			autoAcceptJoinRequests?: boolean;
			partyActive?: boolean;
		}>;
		setAutoAccept?: (enabled: boolean) => Promise<{
			enabled: boolean;
			connected: boolean;
			clientId: string;
			username?: string;
			error?: string;
			autoAcceptJoinRequests?: boolean;
			partyActive?: boolean;
		}>;
		respondJoinRequest?: (userId: string, accept: boolean) => Promise<{ ok: boolean }>;
		onJoinRequest?: (cb: (req: DiscordJoinRequest) => void) => () => void;
	};
	cache?: {
		getStats: () => Promise<AudioCacheStats>;
		setConfig: (partial: {
			enabled?: boolean;
			maxSizeMb?: number;
			streamingEnabled?: boolean;
		}) => Promise<AudioCacheStats>;
		clear: () => Promise<AudioCacheStats>;
		hasKeys: (keys: string[]) => Promise<string[]>;
		openFolder: () => Promise<boolean>;
	};
	updater?: {
		getConfig: () => Promise<UpdaterConfigState>;
		setConfig: (partial: { repo?: string; autoCheck?: boolean }) => Promise<UpdaterConfigState>;
		check: () => Promise<UpdateCheckResult>;
		download: () => Promise<{ ok: boolean; path?: string; error?: string }>;
		install: () => Promise<{ ok: boolean; error?: string }>;
		onProgress: (cb: (ev: UpdateProgressEvent) => void) => () => void;
	};
	proxy?: {
		getConfig: () => Promise<NetworkProxyConfig>;
		setConfig: (partial: Partial<NetworkProxyConfig>) => Promise<NetworkProxyConfig>;
		test: (partial?: Partial<NetworkProxyConfig>) => Promise<NetworkProxyTestResult>;
		getStatus: () => Promise<NetworkRuntimeStatus>;
		refreshRemote: () => Promise<NetworkRuntimeStatus>;
	};
	performance?: {
		getConfig: () => Promise<PerformanceConfigState>;
		setConfig: (partial: Partial<PerformanceConfig>) => Promise<PerformanceConfigState>;
		setRuntimeActive: (
			active: boolean,
			reason?: 'manual' | 'game'
		) => Promise<PerformanceConfigState>;
		getMetrics: () => Promise<PerformanceMetrics>;
		freeMemory: () => Promise<PerformanceMetrics>;
		relaunch: () => Promise<void>;
		onConfigChange: (cb: (cfg: PerformanceConfigState) => void) => () => void;
	};
	tray?: {
		getConfig: () => Promise<TrayConfigState>;
		setConfig: (partial: TrayConfigPatch) => Promise<TrayConfigState>;
		hideToTray: () => Promise<{ ok: boolean }>;
		quit: () => Promise<{ ok: boolean }>;
		updateState: (state: TrayTrackState) => void;
		onCommand: (cb: (cmd: TrayCommand) => void) => () => void;
		onHiddenChange: (cb: (hidden: boolean) => void) => () => void;
		onConfigChanged: (cb: (cfg: TrayConfigState) => void) => () => void;
	};
}

export type TrayCommand = 'toggle-play' | 'next' | 'prev';

export interface TrayConfigPatch {
	enabled?: boolean;
	startInTray?: boolean;
	openAtLogin?: boolean;
}

export interface TrayConfigState {
	enabled: boolean;
	startInTray: boolean;
	openAtLogin: boolean;
	hidden: boolean;
	isPackaged: boolean;
}

export interface TrayTrackState {
	title: string;
	artist: string;
	isPlaying: boolean;
}

export type NetworkProxyProtocol = 'http' | 'socks5';
export type NetworkMode = 'direct' | 'dpi' | 'proxy' | 'hybrid';
export type DohProvider = 'cloudflare' | 'google';
export type EffectiveNetworkRoute =
	'direct' | 'dpi' | 'proxy' | 'remote-proxy' | 'hybrid-fallback-dpi';

export interface NetworkProxyConfig {
	mode: NetworkMode;
	enabled: boolean;
	protocol: NetworkProxyProtocol;
	host: string;
	port: number;
	username: string;
	password: string;
	dpiDohProvider: DohProvider;
	dpiChunkSize: number;
	remoteConfigUrl: string;
	remoteAuthToken: string;
	hybridFallbackToDpi: boolean;
}

export interface NetworkRuntimeStatus {
	mode: NetworkMode;
	effectiveRoute: EffectiveNetworkRoute;
	remoteLoaded: boolean;
	remoteLabel?: string;
	remoteEndpoint?: string;
	remoteUpdatedAt?: number;
	remoteError?: string;
	fallbackActive: boolean;
	fallbackReason?: string;
}

export interface NetworkProxyTestResult {
	ok: boolean;
	route?: EffectiveNetworkRoute;
	ip?: string;
	country?: string;
	city?: string;
	isp?: string;
	latencyMs: number;
	error?: string;
}

export interface PerformanceConfig {
	enabled: boolean;
	disableHardwareAcceleration: boolean;
	hibernateUiInTray: boolean;
	lowCpuPriority: boolean;
	pauseDiscordRpc: boolean;
	autoOnGame: boolean;
	autoHideToTrayOnGame: boolean;
}

export interface PerformanceConfigState extends PerformanceConfig {
	runtimeActive: boolean;
	hwAccelDisabledInProcess: boolean;
	restartRequired: boolean;
}

export interface PerformanceMetrics {
	totalRamMb: number;
	gpuRamMb: number;
	rendererRamMb: number;
	processCount: number;
	cpuPriority: 'below_normal' | 'normal';
	hwAccelDisabled: boolean;
	runtimeActive: boolean;
}

export interface UpdaterConfigState {
	repo: string;
	autoCheck: boolean;
	currentVersion: string;
}

export interface UpdateCheckResult {
	configured: boolean;
	repo: string;
	currentVersion: string;
	latestVersion: string | null;
	hasUpdate: boolean;
	releaseName: string | null;
	releaseNotes: string | null;
	releaseUrl: string | null;
	assetName: string | null;
	downloadUrl: string | null;
	assetSizeBytes: number;
	downloadedPath: string | null;
	error?: string;
}

export interface UpdateProgressEvent {
	status: 'downloading' | 'ready' | 'error';
	percent: number;
	downloadedBytes: number;
	totalBytes: number;
	downloadedPath?: string;
	error?: string;
}

export interface LibraryCleanupConfig {
	minDurationSec: number;
	ignoredCount: number;
}

export interface LibraryBulkDeleteResult {
	ok: boolean;
	deleted: number;
	trashed: number;
	failed: string[];
}

export interface AudioCacheStats {
	enabled: boolean;
	maxSizeMb: number;
	streamingEnabled: boolean;
	totalBytes: number;
	trackCount: number;
	cacheDir: string;
}

export interface DiscordJoinRequest {
	userId: string;
	username: string;
	globalName?: string;
	avatar?: string;
	autoAccepted: boolean;
}

function getAPI(): UnisonoAPI {
	const api = window.unisono as UnisonoAPI | undefined;
	if (!api) throw new Error('Unisono API not available');
	return api;
}

let librarySyncMuted = false;

export function setLibrarySyncMuted(muted: boolean): void {
	librarySyncMuted = muted;
}

function emitLibraryMutated(): void {
	if (!librarySyncMuted && typeof window !== 'undefined') {
		window.dispatchEvent(new CustomEvent('unisono:library:mutated'));
	}
}

async function withLibraryMutation<T>(promise: Promise<T>): Promise<T> {
	const res = await promise;
	emitLibraryMutated();
	return res;
}

export const unisono = {
	miniPlayer: {
		toggle: () => getAPI().miniPlayer?.toggle() ?? Promise.resolve({ open: false }),
		close: () => getAPI().miniPlayer?.close() ?? Promise.resolve({ ok: true }),
		focusMain: () => getAPI().miniPlayer?.focusMain() ?? Promise.resolve({ ok: true }),
		sendState: (state: MiniPlayerState) => getAPI().miniPlayer?.sendState(state),
		onState: (cb: (state: MiniPlayerState) => void) =>
			getAPI().miniPlayer?.onState(cb) ?? (() => undefined),
		sendCommand: (cmd: MiniPlayerCommand) => getAPI().miniPlayer?.sendCommand(cmd),
		onCommand: (cb: (cmd: MiniPlayerCommand) => void) =>
			getAPI().miniPlayer?.onCommand(cb) ?? (() => undefined),
	},
	getInfo: () => getAPI().getInfo(),
	minimize: () => getAPI().minimize(),
	toggleMaximize: () => getAPI().toggleMaximize(),
	close: () => getAPI().close(),
	getWindowState: () => getAPI().getWindowState(),
	onStateChange: (cb: (state: WindowState) => void) => getAPI().onStateChange(cb),
	onMediaCommand: (cb: (action: 'play-pause' | 'next' | 'prev') => void) =>
		getAPI().onMediaCommand(cb),
	onShortcutCommand: (cb: (action: ShortcutAction) => void) =>
		getAPI().onShortcutCommand?.(cb) ?? (() => undefined),
	hud: {
		show: (payload: ShortcutHudPayload) => getAPI().hud?.show(payload),
		onShow: (cb: (payload: ShortcutHudPayload) => void) =>
			getAPI().hud?.onShow(cb) ?? (() => undefined),
	},
	overlay: {
		showToast: (payload: GameOverlayToastPayload): Promise<boolean> =>
			getAPI().overlay?.showToast(payload) ?? Promise.resolve(false),
		onData: (cb: (payload: GameOverlayToastPayload) => void): (() => void) =>
			getAPI().overlay?.onData(cb) ?? (() => undefined),
		onHotkey: (cb: () => void): (() => void) => getAPI().overlay?.onHotkey(cb) ?? (() => undefined),
	},
	updateTaskbar: (payload: { progress: number; isPlaying: boolean; hasTrack: boolean }): void => {
		getAPI().updateTaskbar?.(payload);
	},
	clipboard: {
		readText: (): Promise<string> => getAPI().clipboard?.readText() ?? Promise.resolve(''),
	},
	jam: {
		onDeepLink: (cb: (code: string) => void): (() => void) =>
			getAPI().jam?.onDeepLink(cb) ?? (() => undefined),
	},
	remote: {
		getInfo: (): Promise<RemoteServerInfo> =>
			getAPI().remote?.getInfo() ??
			Promise.resolve({
				running: false,
				port: 9840,
				lanIp: '127.0.0.1',
				lanUrl: 'http://127.0.0.1:9840',
				localUrl: 'http://127.0.0.1:9840',
				obsUrl: 'http://127.0.0.1:9840/obs',
				apiUrl: 'http://127.0.0.1:9840/api',
				token: '',
				clientsCount: 0,
			}),
		setEnabled: (enabled: boolean): Promise<RemoteServerInfo> =>
			getAPI().remote?.setEnabled(enabled) ??
			Promise.resolve({
				running: false,
				port: 9840,
				lanIp: '127.0.0.1',
				lanUrl: 'http://127.0.0.1:9840',
				localUrl: 'http://127.0.0.1:9840',
				obsUrl: 'http://127.0.0.1:9840/obs',
				apiUrl: 'http://127.0.0.1:9840/api',
				token: '',
				clientsCount: 0,
			}),
		regenerateToken: (): Promise<RemoteServerInfo> =>
			getAPI().remote?.regenerateToken() ??
			Promise.resolve({
				running: false,
				port: 9840,
				lanIp: '127.0.0.1',
				lanUrl: 'http://127.0.0.1:9840',
				localUrl: 'http://127.0.0.1:9840',
				obsUrl: 'http://127.0.0.1:9840/obs',
				apiUrl: 'http://127.0.0.1:9840/api',
				token: '',
				clientsCount: 0,
			}),
		sendState: (state: RemotePlayerState): void => getAPI().remote?.sendState(state),
		onCommand: (cb: (cmd: RemoteCommand) => void): (() => void) =>
			getAPI().remote?.onCommand(cb) ?? (() => undefined),
	},
	gameWatcher: {
		getStatus: (): Promise<GameWatcherStatus> =>
			getAPI().gameWatcher?.getStatus() ??
			Promise.resolve({ enabled: false, activeGame: null, customProcesses: [] }),
		configure: (enabled: boolean, customProcesses?: string[]): Promise<GameWatcherStatus> =>
			getAPI().gameWatcher?.configure(enabled, customProcesses) ??
			Promise.resolve({ enabled: false, activeGame: null, customProcesses: [] }),
		onStatus: (cb: (status: GameWatcherStatus) => void): (() => void) =>
			getAPI().gameWatcher?.onStatus(cb) ?? (() => undefined),
		onDuckToggle: (cb: () => void): (() => void) =>
			getAPI().gameWatcher?.onDuckToggle(cb) ?? (() => undefined),
		onEcoToggle: (cb: () => void): (() => void) =>
			getAPI().gameWatcher?.onEcoToggle?.(cb) ?? (() => undefined),
	},

	library: {
		selectFolder: () => getAPI().library.selectFolder(),
		getFolders: () => getAPI().library.getFolders(),
		removeFolder: (folderPath: string) => getAPI().library.removeFolder(folderPath),
		scanFolder: (folderPath: string, _onProgress?: (progress: LibraryScanProgress) => void) =>
			getAPI().library.scanFolder(folderPath, _onProgress),
		getTracks: () => getAPI().library.getTracks(),
		searchTracks: (query: string) => getAPI().library.searchTracks(query),
		deleteTrack: (trackId: string, options?: { deleteFile?: boolean; ignorePath?: boolean }) =>
			getAPI().library.deleteTrack(trackId, options),
		deleteTracks: (
			trackIds: string[],
			options?: { deleteFiles?: boolean; ignorePaths?: boolean }
		): Promise<LibraryBulkDeleteResult> =>
			getAPI().library.deleteTracks?.(trackIds, options) ??
			Promise.resolve({ ok: false, deleted: 0, trashed: 0, failed: ['API unavailable'] }),
		getCleanupConfig: (): Promise<LibraryCleanupConfig> =>
			getAPI().library.getCleanupConfig?.() ??
			Promise.resolve({ minDurationSec: 0, ignoredCount: 0 }),
		setMinDuration: (seconds: number): Promise<LibraryCleanupConfig> =>
			getAPI().library.setMinDuration?.(seconds) ??
			Promise.resolve({ minDurationSec: seconds, ignoredCount: 0 }),
		purgeShortTracks: (
			minSeconds: number
		): Promise<{ ok: boolean; removed: number; config: LibraryCleanupConfig }> =>
			getAPI().library.purgeShortTracks?.(minSeconds) ??
			Promise.resolve({ ok: false, removed: 0, config: { minDurationSec: 0, ignoredCount: 0 } }),
		clearIgnored: (): Promise<LibraryCleanupConfig> =>
			getAPI().library.clearIgnored?.() ?? Promise.resolve({ minDurationSec: 0, ignoredCount: 0 }),
		getWatchStatus: (): Promise<WatchFoldersStatus> =>
			getAPI().library.getWatchStatus?.() ??
			Promise.resolve({ enabled: false, watchedFolders: [], lastEventAt: null }),
		setWatchEnabled: (enabled: boolean): Promise<WatchFoldersStatus> =>
			getAPI().library.setWatchEnabled?.(enabled) ??
			Promise.resolve({ enabled: false, watchedFolders: [], lastEventAt: null }),
		syncAllFolders: (): Promise<{ totalAdded: number; totalRemoved: number }> =>
			getAPI().library.syncAllFolders?.() ?? Promise.resolve({ totalAdded: 0, totalRemoved: 0 }),
		onUpdated: (cb: (ev: WatchFoldersUpdateEvent) => void): (() => void) =>
			getAPI().library.onUpdated?.(cb) ?? (() => undefined),
	},
	discord: {
		update: (payload: {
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
		}) => getAPI().discord.update(payload),
		clear: () => getAPI().discord.clear(),
		setConfig: (enabled: boolean, clientId?: string) =>
			getAPI().discord.setConfig(enabled, clientId),
		getStatus: () => getAPI().discord.getStatus(),
		setAutoAccept: (enabled: boolean) =>
			getAPI().discord.setAutoAccept?.(enabled) ??
			Promise.resolve({
				enabled: false,
				connected: false,
				clientId: '',
				autoAcceptJoinRequests: enabled,
			}),
		respondJoinRequest: (userId: string, accept: boolean) =>
			getAPI().discord.respondJoinRequest?.(userId, accept) ?? Promise.resolve({ ok: false }),
		onJoinRequest: (cb: (req: DiscordJoinRequest) => void): (() => void) =>
			getAPI().discord.onJoinRequest?.(cb) ?? (() => undefined),
	},

	providers: {
		list: () => getAPI().providers.list(),
		toggle: (providerId: string, enabled: boolean) =>
			getAPI().providers.toggle(providerId, enabled),
		searchAll: (query: string) => getAPI().providers.searchAll(query),
		getStream: (providerId: string, trackId: string, forceRefresh?: boolean) =>
			getAPI().providers.getStream(providerId, trackId, forceRefresh),
		getLibrary: () => getAPI().providers.getLibrary(),
		getRelated: (providerId: string, trackId: string) =>
			getAPI().providers.getRelated(providerId, trackId),
		findMusicVideo: (title: string, artist: string, forceRefresh?: boolean) =>
			getAPI().providers.findMusicVideo(title, artist, forceRefresh),
		getArtistProfile: (artistName: string, hint?: ArtistProfileHint) =>
			getAPI().providers.getArtistProfile(artistName, hint),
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
		) => getAPI().providers.getAlbumDetails(albumId, source, fallbackMeta),
		searchArtists: (query: string) => getAPI().providers.searchArtists(query),
		importUrl: (url: string, importId?: string): Promise<ImportedUrlResult | null> =>
			getAPI().providers.importUrl?.(url, importId) ?? Promise.resolve(null),
		onImportProgress: (cb: (ev: ImportUrlProgressEvent) => void): (() => void) =>
			getAPI().providers.onImportProgress?.(cb) ?? (() => undefined),
	},

	playlists: {
		list: () => getAPI().playlists.list(),
		create: (name: string) => withLibraryMutation(getAPI().playlists.create(name)),
		rename: (playlistId: string, name: string) =>
			withLibraryMutation(getAPI().playlists.rename(playlistId, name)),
		delete: (playlistId: string) => withLibraryMutation(getAPI().playlists.delete(playlistId)),
		addTrack: (playlistId: string, track: UnifiedTrack) =>
			withLibraryMutation(getAPI().playlists.addTrack(playlistId, track)),
		removeTrack: (playlistId: string, trackId: string) =>
			withLibraryMutation(getAPI().playlists.removeTrack(playlistId, trackId)),
		getTracks: (playlistId: string) => getAPI().playlists.getTracks(playlistId),
		reorderTracks: (playlistId: string, trackIds: string[]) =>
			withLibraryMutation(getAPI().playlists.reorderTracks(playlistId, trackIds)),
		moveTrack: (
			trackId: string,
			fromPlaylistId: string,
			toPlaylistId: string,
			newPosition?: number
		) =>
			withLibraryMutation(
				getAPI().playlists.moveTrack(trackId, fromPlaylistId, toPlaylistId, newPosition)
			),
		reorder: (playlistIds: string[]) =>
			withLibraryMutation(getAPI().playlists.reorder(playlistIds)),
		update: (
			playlistId: string,
			updates: { name?: string; description?: string; coverDataUrl?: string | null }
		) => withLibraryMutation(getAPI().playlists.update(playlistId, updates)),
		get: (playlistId: string) => getAPI().playlists.get(playlistId),
	},

	favorites: {
		list: () => getAPI().favorites.list(),
		toggle: async (trackId: string, track?: UnifiedTrack) => {
			const added = await withLibraryMutation(getAPI().favorites.toggle(trackId, track));
			if (typeof window !== 'undefined') {
				window.dispatchEvent(
					new CustomEvent('unisono:favorites:changed', {
						detail: { trackId, isFavorite: added },
					})
				);
			}
			return added;
		},
		isFavorite: (trackId: string) => getAPI().favorites.isFavorite(trackId),
		addStreaming: (favorite: StreamingFavorite) =>
			withLibraryMutation(getAPI().favorites.addStreaming(favorite)),
	},

	lyrics: {
		get: (artist: string, title: string) => getAPI().lyrics.get(artist, title),
		getOffset: (artist: string, title: string) => getAPI().lyrics.getOffset(artist, title),
		setOffset: (artist: string, title: string, offsetMs: number) =>
			getAPI().lyrics.setOffset(artist, title, offsetMs),
		searchByText: (snippet: string) => getAPI().lyrics.searchByText(snippet),
		searchCandidates: (query: string): Promise<ManualLyricsCandidate[]> =>
			getAPI().lyrics.searchCandidates?.(query) ?? Promise.resolve([]),
		selectCandidate: (
			candidate: ManualLyricsCandidate,
			targetArtist: string,
			targetTitle: string
		): Promise<{
			syncedLyrics?: string;
			plainLyrics?: string;
			source?: string;
			error?: string;
			offsetMs?: number;
		}> =>
			getAPI().lyrics.selectCandidate?.(candidate, targetArtist, targetTitle) ??
			Promise.resolve({ error: 'API недоступен', offsetMs: 0 }),
		translate: (lines: string[], targetLang?: 'ru' | 'uk' | 'en'): Promise<LyricsTranslateResult> =>
			getAPI().lyrics.translate?.(lines, targetLang) ??
			Promise.resolve({ detectedLang: 'auto', translations: [], romanizations: [] }),
	},

	cache: {
		getStats: (): Promise<AudioCacheStats> =>
			getAPI().cache?.getStats() ??
			Promise.resolve({
				enabled: false,
				maxSizeMb: 2048,
				streamingEnabled: true,
				totalBytes: 0,
				trackCount: 0,
				cacheDir: '',
			}),
		setConfig: (partial: {
			enabled?: boolean;
			maxSizeMb?: number;
			streamingEnabled?: boolean;
		}): Promise<AudioCacheStats> =>
			getAPI().cache?.setConfig(partial) ??
			Promise.resolve({
				enabled: false,
				maxSizeMb: 2048,
				streamingEnabled: true,
				totalBytes: 0,
				trackCount: 0,
				cacheDir: '',
			}),
		clear: (): Promise<AudioCacheStats> =>
			getAPI().cache?.clear() ??
			Promise.resolve({
				enabled: false,
				maxSizeMb: 2048,
				streamingEnabled: true,
				totalBytes: 0,
				trackCount: 0,
				cacheDir: '',
			}),
		hasKeys: (keys: string[]): Promise<string[]> =>
			getAPI().cache?.hasKeys(keys) ?? Promise.resolve([]),
		openFolder: (): Promise<boolean> => getAPI().cache?.openFolder() ?? Promise.resolve(false),
	},

	updater: {
		getConfig: (): Promise<UpdaterConfigState> =>
			getAPI().updater?.getConfig() ??
			Promise.resolve({ repo: 'R0m4XDD/Unisono', autoCheck: true, currentVersion: '1.6.8' }),
		setConfig: (partial: { repo?: string; autoCheck?: boolean }): Promise<UpdaterConfigState> =>
			getAPI().updater?.setConfig(partial) ??
			Promise.resolve({ repo: 'R0m4XDD/Unisono', autoCheck: true, currentVersion: '1.6.8' }),
		check: (): Promise<UpdateCheckResult> =>
			getAPI().updater?.check() ??
			Promise.resolve({
				configured: true,
				repo: 'R0m4XDD/Unisono',
				currentVersion: '1.6.8',
				latestVersion: null,
				hasUpdate: false,
				releaseName: null,
				releaseNotes: null,
				releaseUrl: null,
				assetName: null,
				downloadUrl: null,
				assetSizeBytes: 0,
				downloadedPath: null,
			}),
		download: (): Promise<{ ok: boolean; path?: string; error?: string }> =>
			getAPI().updater?.download() ?? Promise.resolve({ ok: false, error: 'Updater unavailable' }),
		install: (): Promise<{ ok: boolean; error?: string }> =>
			getAPI().updater?.install() ?? Promise.resolve({ ok: false, error: 'Updater unavailable' }),
		onProgress: (cb: (ev: UpdateProgressEvent) => void): (() => void) =>
			getAPI().updater?.onProgress(cb) ?? (() => undefined),
	},

	proxy: {
		getConfig: (): Promise<NetworkProxyConfig> =>
			getAPI().proxy?.getConfig() ??
			Promise.resolve({
				mode: 'direct',
				enabled: false,
				protocol: 'http',
				host: '',
				port: 8080,
				username: '',
				password: '',
				dpiDohProvider: 'cloudflare',
				dpiChunkSize: 2,
				remoteConfigUrl: '',
				remoteAuthToken: '',
				hybridFallbackToDpi: true,
			}),
		setConfig: (partial: Partial<NetworkProxyConfig>): Promise<NetworkProxyConfig> =>
			getAPI().proxy?.setConfig(partial) ??
			Promise.resolve({
				mode: partial.mode ?? 'direct',
				enabled: (partial.mode ?? 'direct') !== 'direct',
				protocol: partial.protocol ?? 'http',
				host: partial.host ?? '',
				port: partial.port ?? 8080,
				username: partial.username ?? '',
				password: partial.password ?? '',
				dpiDohProvider: partial.dpiDohProvider ?? 'cloudflare',
				dpiChunkSize: partial.dpiChunkSize ?? 2,
				remoteConfigUrl: partial.remoteConfigUrl ?? '',
				remoteAuthToken: partial.remoteAuthToken ?? '',
				hybridFallbackToDpi: partial.hybridFallbackToDpi ?? true,
			}),
		test: (partial?: Partial<NetworkProxyConfig>): Promise<NetworkProxyTestResult> =>
			getAPI().proxy?.test(partial) ??
			Promise.resolve({ ok: false, latencyMs: 0, error: 'Недоступно в браузере' }),
		getStatus: (): Promise<NetworkRuntimeStatus> =>
			getAPI().proxy?.getStatus?.() ??
			Promise.resolve({
				mode: 'direct',
				effectiveRoute: 'direct',
				remoteLoaded: false,
				fallbackActive: false,
			}),
		refreshRemote: (): Promise<NetworkRuntimeStatus> =>
			getAPI().proxy?.refreshRemote?.() ??
			Promise.resolve({
				mode: 'direct',
				effectiveRoute: 'direct',
				remoteLoaded: false,
				fallbackActive: false,
			}),
	},
	performance: {
		getConfig: (): Promise<PerformanceConfigState> =>
			getAPI().performance?.getConfig?.() ??
			Promise.resolve({
				enabled: false,
				disableHardwareAcceleration: false,
				hibernateUiInTray: true,
				lowCpuPriority: true,
				pauseDiscordRpc: true,
				autoOnGame: true,
				autoHideToTrayOnGame: false,
				runtimeActive: false,
				hwAccelDisabledInProcess: false,
				restartRequired: false,
			}),
		setConfig: (partial: Partial<PerformanceConfig>): Promise<PerformanceConfigState> =>
			getAPI().performance?.setConfig?.(partial) ??
			Promise.resolve({
				enabled: Boolean(partial.enabled),
				disableHardwareAcceleration: Boolean(partial.disableHardwareAcceleration),
				hibernateUiInTray: partial.hibernateUiInTray ?? true,
				lowCpuPriority: partial.lowCpuPriority ?? true,
				pauseDiscordRpc: partial.pauseDiscordRpc ?? true,
				autoOnGame: partial.autoOnGame ?? true,
				autoHideToTrayOnGame: Boolean(partial.autoHideToTrayOnGame),
				runtimeActive: Boolean(partial.enabled),
				hwAccelDisabledInProcess: false,
				restartRequired: false,
			}),
		setRuntimeActive: (
			active: boolean,
			reason?: 'manual' | 'game'
		): Promise<PerformanceConfigState> =>
			getAPI().performance?.setRuntimeActive?.(active, reason) ??
			Promise.resolve({
				enabled: false,
				disableHardwareAcceleration: false,
				hibernateUiInTray: true,
				lowCpuPriority: true,
				pauseDiscordRpc: true,
				autoOnGame: true,
				autoHideToTrayOnGame: false,
				runtimeActive: active,
				hwAccelDisabledInProcess: false,
				restartRequired: false,
			}),
		getMetrics: (): Promise<PerformanceMetrics> =>
			getAPI().performance?.getMetrics?.() ??
			Promise.resolve({
				totalRamMb: 0,
				gpuRamMb: 0,
				rendererRamMb: 0,
				processCount: 0,
				cpuPriority: 'normal',
				hwAccelDisabled: false,
				runtimeActive: false,
			}),
		freeMemory: (): Promise<PerformanceMetrics> =>
			getAPI().performance?.freeMemory?.() ??
			Promise.resolve({
				totalRamMb: 0,
				gpuRamMb: 0,
				rendererRamMb: 0,
				processCount: 0,
				cpuPriority: 'normal',
				hwAccelDisabled: false,
				runtimeActive: false,
			}),
		relaunch: (): Promise<void> => getAPI().performance?.relaunch?.() ?? Promise.resolve(),
		onConfigChange: (cb: (cfg: PerformanceConfigState) => void): (() => void) =>
			getAPI().performance?.onConfigChange?.(cb) ?? (() => undefined),
	},

	tray: {
		getConfig: (): Promise<TrayConfigState> =>
			getAPI().tray?.getConfig() ??
			Promise.resolve({
				enabled: false,
				startInTray: false,
				openAtLogin: false,
				hidden: false,
				isPackaged: true,
			}),
		setConfig: (partial: TrayConfigPatch): Promise<TrayConfigState> =>
			getAPI().tray?.setConfig(partial) ??
			Promise.resolve({
				enabled: Boolean(partial.enabled),
				startInTray: Boolean(partial.startInTray),
				openAtLogin: Boolean(partial.openAtLogin),
				hidden: false,
				isPackaged: true,
			}),
		hideToTray: (): Promise<{ ok: boolean }> =>
			getAPI().tray?.hideToTray() ?? Promise.resolve({ ok: false }),
		quit: (): Promise<{ ok: boolean }> => getAPI().tray?.quit() ?? Promise.resolve({ ok: false }),
		updateState: (state: TrayTrackState): void => {
			getAPI().tray?.updateState(state);
		},
		onCommand: (cb: (cmd: TrayCommand) => void): (() => void) =>
			getAPI().tray?.onCommand(cb) ?? (() => undefined),
		onHiddenChange: (cb: (hidden: boolean) => void): (() => void) =>
			getAPI().tray?.onHiddenChange(cb) ?? (() => undefined),
		onConfigChanged: (cb: (cfg: TrayConfigState) => void): (() => void) =>
			getAPI().tray?.onConfigChanged(cb) ?? (() => undefined),
	},
};
