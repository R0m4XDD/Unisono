export type ProviderId = 'ytmusic' | 'deezer' | 'soundcloud' | 'spotify' | 'local';

export interface AppInfo {
	name: string;
	version: string;
	platform: string;
	arch: string;
}

export interface WindowState {
	isMaximized: boolean;
	bounds: {
		width: number;
		height: number;
		x: number;
		y: number;
	};
}

/**
 * A single playable source of a track.
 * `trackId` is the id of the track inside the provider that owns the source.
 */
export interface TrackSource {
	providerId: string;
	trackId: string;
	streamUrl?: string;
	quality?: string;
	/**
	 * @deprecated Legacy persisted field. Kept optional so tracks saved by older
	 * builds (JSON library / favorites) keep working. Always prefer `trackId`.
	 */
	providerTrackId?: string;
}

/** Reads the provider track id regardless of legacy/new field naming. */
export function sourceTrackId(source: TrackSource | undefined | null): string {
	if (!source) return '';
	return source.trackId || source.providerTrackId || '';
}

export interface Track {
	id: string;
	title: string;
	artist: string;
	album?: string;
	duration: number;
	url: string;
	artwork?: string;
	bitrate?: number | null;
	filePath?: string;
	sources?: TrackSource[];
}

export interface ProviderCapabilities {
	search: boolean;
	stream: boolean;
	library: boolean;
	lyrics: boolean;
}

export type ProviderStatus = 'online' | 'degraded' | 'offline';

export interface MusicProvider {
	id: string;
	name: string;
	capabilities: ProviderCapabilities;
	getStatus(): Promise<ProviderStatus>;
	search(query: string, signal?: AbortSignal): Promise<UnifiedTrack[]>;
	getStream(trackId: string, forceRefresh?: boolean): Promise<string>;
	getRelated?(trackId: string): Promise<UnifiedTrack[]>;
	getLibrary?(): Promise<UnifiedTrack[]>;
}

/**
 * Unified search result produced by every provider.
 * Every track knows its origin provider and carries every playable source it
 * was found in, so duplicates from different services can be merged without
 * losing the ability to stream from any of them.
 */
export interface UnifiedTrack {
	id: string;
	providerId: ProviderId;
	isrc?: string;
	title: string;
	artists: string[];
	album?: string;
	duration: number;
	cover?: string;
	sources: TrackSource[];
	syncedLyrics?: string;
	plainLyrics?: string;
	playCount?: number;
}

export interface MusicVideoResult {
	videoId: string;
	title: string;
	channel: string;
	duration: number;
	thumbnail?: string;
	streamUrl: string;
}

export interface Folder {
	id: string;
	path: string;
	addedAt: string;
}

export interface Playlist {
	id: string;
	name: string;
	description?: string;
	coverDataUrl: string | null;
	createdAt: string;
	isSystem?: boolean;
	position: number;
	autoCovers?: string[];
}

export interface LibraryScanProgress {
	folder: string;
	processed: number;
	total: number;
}

export interface LibraryScanResult {
	tracksAdded: number;
	tracksUpdated: number;
	foldersAdded: number;
	errors: string[];
}

export interface StreamingFavorite {
	id: string;
	title: string;
	artists: string[];
	album?: string;
	duration: number;
	cover?: string;
	source: TrackSource;
	addedAt: string;
}

export type LyricsMode = 'word' | 'line' | 'off';
export type WaveMode = 'balanced' | 'familiar' | 'discovery';

export interface PlayerSettings {
	lyricsMode: LyricsMode;
	autoWave: boolean;
}
