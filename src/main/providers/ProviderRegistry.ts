import { getArtistProfile, searchArtists, getAlbumDetails } from './ArtistService';
import { importMusicUrl } from './PlaylistImportService';
import { audioCache, type AudioCacheConfig } from '../cache/AudioCacheService';
import { getCacheProxyUrl } from '../proxy/streamProxy';
import { ipcMain, app } from 'electron';
import path from 'path';
import fs from 'fs';
import os from 'os';
import type {
	Track,
	MusicProvider,
	UnifiedTrack,
	ProviderStatus,
	ProviderCapabilities,
	ProviderId,
	MusicVideoResult,
} from '../../shared/types';
import { mergeTracks, filterAndRankTracks } from './deduplicator';

const LIBRARY_PATH = path.join(app.getPath('userData'), 'unisono-library.json');
const SETTINGS_PATH = path.join(os.homedir(), '.unisono-providers.json');

interface LocalLibrary {
	tracks: Track[];
}

function normalizeQuery(query: string): string {
	return query.trim().toLowerCase();
}

// Converts a local library track into the unified library shape. This is only
// used by the "Медиатека" (local library), never by online search.
function localTrackToUnified(track: Track): UnifiedTrack {
	return {
		id: track.id,
		providerId: 'local',
		title: track.title,
		artists: [track.artist],
		album: track.album,
		duration: track.duration,
		cover: track.artwork,
		sources: [
			{
				providerId: 'local',
				trackId: track.id,
				streamUrl: track.url,
				quality: track.bitrate ? `${track.bitrate}kbps` : undefined,
			},
		],
	};
}

/**
 * Реестр музыкальных провайдеров
 * Управляет подключенными провайдерами, их состоянием и поиском.
 */
export class ProviderRegistry {
	private providers: Map<string, MusicProvider> = new Map();
	private enabledProviders: Set<string> = new Set();
	// Last successful results per query, per provider id. Used as a fallback when
	// a provider rejects/times out so its unique tracks are not silently dropped.
	private lastGoodByQuery: Map<string, Map<string, UnifiedTrack[]>> = new Map();

	constructor() {
		this.loadSettings();
		this.registerIpcHandlers();
	}

	private loadSettings(): void {
		try {
			if (fs.existsSync(SETTINGS_PATH)) {
				const data = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
				this.enabledProviders = new Set(data.enabled || []);
			}
		} catch (error) {
			console.error('Failed to load provider settings:', error);
		}
	}

	private saveSettings(): void {
		try {
			fs.writeFileSync(SETTINGS_PATH, JSON.stringify({ enabled: [...this.enabledProviders] }));
		} catch (error) {
			console.error('Failed to save provider settings:', error);
		}
	}

	register(provider: MusicProvider): void {
		this.providers.set(provider.id, provider);
		if (!this.enabledProviders.has(provider.id)) {
			this.enabledProviders.add(provider.id);
			this.saveSettings();
		}
	}

	unregister(providerId: string): void {
		this.providers.delete(providerId);
		this.enabledProviders.delete(providerId);
		this.saveSettings();
	}

	getAll(): MusicProvider[] {
		return [...this.providers.values()];
	}

	getEnabled(): MusicProvider[] {
		return [...this.providers.values()].filter(p => this.enabledProviders.has(p.id));
	}

	isEnabled(providerId: string): boolean {
		return this.enabledProviders.has(providerId);
	}

	async toggle(providerId: string, enabled: boolean): Promise<boolean> {
		if (!this.providers.has(providerId)) {
			return false;
		}
		if (enabled) {
			this.enabledProviders.add(providerId);
		} else {
			this.enabledProviders.delete(providerId);
		}
		this.saveSettings();
		return true;
	}

	async getStatuses(): Promise<Record<string, ProviderStatus>> {
		const statuses: Record<string, ProviderStatus> = {};
		const enabled = this.getEnabled();

		await Promise.all(
			enabled.map(async provider => {
				try {
					statuses[provider.id] = await provider.getStatus();
				} catch (error) {
					console.error(`Provider ${provider.id} status check failed:`, error);
					statuses[provider.id] = 'offline';
				}
			})
		);

		return statuses;
	}

	/**
	 * Queries every enabled *online* provider in parallel, keeps every provider's
	 * results (nobody is silently dropped), then merges duplicates by artist +
	 * title so a track found in both services appears once with both streaming
	 * sources. The `local` provider is intentionally excluded: JSON-library and
	 * history tracks must only be searched inside "Медиатека", never mixed with
	 * online results ("Все", "YouTube Music", "Deezer").
	 */
	async searchAll(query: string, signal?: AbortSignal): Promise<UnifiedTrack[]> {
		const enabled = this.getEnabled().filter(provider => provider.id !== 'local');
		if (enabled.length === 0) return [];

		const queryKey = normalizeQuery(query);
		let queryCache = this.lastGoodByQuery.get(queryKey);
		if (!queryCache) {
			queryCache = new Map<string, UnifiedTrack[]>();
			this.lastGoodByQuery.set(queryKey, queryCache);
			this.trimResultCache();
		}

		const timeout = 8000;
		const settled = await Promise.allSettled(
			enabled.map(provider => this.withTimeout(provider.search(query, signal), timeout))
		);

		const allTracks: UnifiedTrack[] = [];
		const errors: string[] = [];

		for (let i = 0; i < settled.length; i++) {
			const result = settled[i];
			const provider = enabled[i];
			if (result.status === 'fulfilled') {
				const providerTracks = result.value.filter(
					track => !track.sources?.some(source => source.providerId === 'local')
				);
				allTracks.push(...providerTracks);
				queryCache.set(provider.id, providerTracks);
				console.log(
					`[searchAll] provider "${provider.id}" returned ${providerTracks.length} tracks`
				);
			} else {
				const error =
					result.reason instanceof Error ? result.reason.message : String(result.reason);
				errors.push(`${provider.id}: ${error}`);
				console.error(`Provider ${provider.id} search failed:`, error);

				const fallback = queryCache.get(provider.id);
				if (fallback && fallback.length > 0) {
					allTracks.push(...fallback);
					console.warn(
						`[searchAll] provider "${provider.id}" failed, using last-good ${fallback.length} tracks`
					);
				}
			}
		}

		if (errors.length > 0) {
			console.error('Provider search errors:', errors);
		}

		// Merge duplicates (keeping every unique source), then apply the final
		// soft relevance filter and ranking across all providers together.
		const merged = mergeTracks(allTracks);
		const ranked = filterAndRankTracks(merged, query);

		// Preserve all native SoundCloud results (including fan re-uploads matched by tags/description)
		const rankedScTrackIds = new Set<string>();
		for (const track of ranked) {
			for (const src of track.sources ?? []) {
				if (src.providerId === 'soundcloud' && src.trackId) {
					rankedScTrackIds.add(src.trackId);
				}
			}
		}
		for (const track of allTracks) {
			if (track.providerId !== 'soundcloud') continue;
			const scId = track.sources?.find(s => s.providerId === 'soundcloud')?.trackId ?? track.id;
			if (!rankedScTrackIds.has(scId)) {
				rankedScTrackIds.add(scId);
				ranked.push(track);
			}
		}

		const providerCounts: Record<string, number> = {};
		for (const track of ranked) {
			const ids = new Set((track.sources ?? []).map(source => source.providerId));
			for (const id of ids) {
				providerCounts[id] = (providerCounts[id] ?? 0) + 1;
			}
		}
		console.log(
			`[searchAll] query="${query}" total=${ranked.length} providers=${JSON.stringify(providerCounts)}`
		);

		return ranked;
	}

	private trimResultCache(): void {
		while (this.lastGoodByQuery.size > 30) {
			const oldestKey = this.lastGoodByQuery.keys().next().value;
			if (oldestKey === undefined) break;
			this.lastGoodByQuery.delete(oldestKey);
		}
	}

	private async withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
		return new Promise((resolve, reject) => {
			const timeoutId = setTimeout(() => {
				reject(new Error(`Operation timed out after ${ms}ms`));
			}, ms);

			promise
				.then(result => {
					clearTimeout(timeoutId);
					resolve(result);
				})
				.catch(error => {
					clearTimeout(timeoutId);
					reject(error);
				});
		});
	}

	async getRelated(providerId: string, trackId: string): Promise<UnifiedTrack[]> {
		const provider = this.providers.get(providerId);
		if (!provider || !provider.getRelated) {
			return [];
		}
		try {
			return await this.withTimeout(provider.getRelated(trackId), 7000);
		} catch (error) {
			console.warn(`[ProviderRegistry] getRelated failed for ${providerId}:${trackId}:`, error);
			return [];
		}
	}

	async findMusicVideo(
		title: string,
		artist: string,
		forceRefresh = false
	): Promise<MusicVideoResult | null> {
		const provider = this.providers.get('ytmusic') as
			| (MusicProvider & {
					findMusicVideo?: (
						t: string,
						a: string,
						refresh?: boolean
					) => Promise<MusicVideoResult | null>;
			  })
			| undefined;

		if (provider?.findMusicVideo) {
			return provider.findMusicVideo(title, artist, forceRefresh);
		}

		try {
			const { YouTubeMusicProvider } = await import('./YouTubeMusicProvider');
			const yt = new YouTubeMusicProvider();
			this.register(yt);
			return yt.findMusicVideo(title, artist, forceRefresh);
		} catch (error) {
			console.warn('[ProviderRegistry] findMusicVideo failed:', error);
			return null;
		}
	}

	async getStream(providerId: string, trackId: string, forceRefresh = false): Promise<string> {
		const provider = this.providers.get(providerId);
		if (!provider) {
			throw new Error(`Provider ${providerId} not found`);
		}

		// Offline Audio Cache "on-the-fly" lookup (non-local streams)
		if (providerId !== 'local' && audioCache.isEnabled()) {
			const cacheKey = audioCache.makeKey(providerId, trackId);
			if (forceRefresh) {
				audioCache.deleteKey(cacheKey);
			} else if (audioCache.hasKey(cacheKey)) {
				console.log(`[AudioCache] HIT for ${cacheKey}`);
				return getCacheProxyUrl(cacheKey);
			}
		}

		const streamUrl = await provider.getStream(trackId, forceRefresh);

		// Kick off non-blocking background caching for instant offline replay
		// NEVER cache 30s preview clips (Deezer preview / SoundCloud snip)!
		const isPreviewStream =
			!streamUrl ||
			streamUrl.includes('unisono_preview=1') ||
			streamUrl.includes('cdns-preview') ||
			streamUrl.includes('dzcdn.net');
		if (providerId !== 'local' && !isPreviewStream) {
			const cacheKey = audioCache.makeKey(providerId, trackId);
			const isProxyStream =
				streamUrl.includes('/stream?url=') && !streamUrl.toLowerCase().includes('.m3u8');
			if (audioCache.isStreamingEnabled() && isProxyStream) {
				const sep = streamUrl.includes('?') ? '&' : '?';
				return `${streamUrl}${sep}key=${encodeURIComponent(cacheKey)}`;
			}
			if (audioCache.isEnabled()) {
				audioCache.cacheStreamInBackground(cacheKey, streamUrl);
			}
		}

		return streamUrl;
	}

	async getLibraryAll(): Promise<UnifiedTrack[]> {
		const enabled = this.getEnabled();
		const results = await Promise.allSettled(
			enabled.filter(p => p.capabilities.library && p.getLibrary).map(p => p.getLibrary!())
		);

		const allTracks: UnifiedTrack[] = [];
		for (const result of results) {
			if (result.status === 'fulfilled') {
				allTracks.push(...result.value);
			}
		}

		return mergeTracks(allTracks);
	}

	private registerIpcHandlers(): void {
		ipcMain.handle('unisono:providers:list', async () => {
			const providers = this.getAll();
			const statuses = await this.getStatuses();
			return providers.map(p => ({
				id: p.id,
				name: p.name,
				capabilities: p.capabilities,
				enabled: this.isEnabled(p.id),
				status: statuses[p.id] || 'offline',
			}));
		});

		ipcMain.handle(
			'unisono:providers:toggle',
			async (_event, providerId: string, enabled: boolean) => {
				return this.toggle(providerId, enabled);
			}
		);

		ipcMain.handle(
			'unisono:providers:getArtistProfile',
			async (
				_event,
				artistName: string,
				hint?: {
					trackTitle?: string;
					source?: string;
					sourceTrackId?: string;
					providerArtistId?: string;
				}
			) => {
				return getArtistProfile(artistName, this, hint);
			}
		);

		ipcMain.handle('unisono:providers:searchArtists', async (_event, query: string) => {
			return searchArtists(query);
		});

		ipcMain.handle(
			'unisono:providers:getAlbumDetails',
			async (
				_event,
				albumId: string,
				source: string,
				fallbackMeta?: {
					artist?: string;
					title?: string;
					cover?: string;
					releaseDate?: string;
					recordType?: string;
				}
			) => {
				return getAlbumDetails(albumId, source, this, fallbackMeta);
			}
		);

		ipcMain.handle('unisono:providers:searchAll', async (_event, query: string) => {
			return this.searchAll(query);
		});

		ipcMain.handle(
			'unisono:providers:getStream',
			async (_event, providerId: string, trackId: string, forceRefresh?: boolean) => {
				console.log(
					`[IPC] getStream called: providerId=${providerId}, trackId=${trackId}${forceRefresh ? ' (forceRefresh)' : ''}`
				);
				try {
					const streamUrl = await this.getStream(providerId, trackId, Boolean(forceRefresh));
					console.log(`[IPC] getStream success: ${streamUrl?.substring(0, 100)}...`);
					return streamUrl;
				} catch (error) {
					console.error(
						`[IPC] getStream error: providerId=${providerId}, trackId=${trackId}`,
						error
					);
					throw error;
				}
			}
		);

		ipcMain.handle(
			'unisono:providers:getRelated',
			async (_event, providerId: string, trackId: string) => {
				return this.getRelated(providerId, trackId);
			}
		);

		ipcMain.handle(
			'unisono:providers:findMusicVideo',
			async (_event, title: string, artist: string, forceRefresh?: boolean) => {
				return this.findMusicVideo(title, artist, Boolean(forceRefresh));
			}
		);

		ipcMain.handle('unisono:providers:library', async () => {
			return this.getLibraryAll();
		});

		ipcMain.handle('unisono:providers:importUrl', async (event, url: string, importId?: string) => {
			return importMusicUrl(url, this, progress => {
				try {
					if (!event.sender.isDestroyed()) {
						event.sender.send('unisono:providers:importProgress', {
							...progress,
							importId,
						});
					}
				} catch {
					// Ignore closed window
				}
			});
		});

		// On-the-fly Offline Audio Cache IPC
		ipcMain.handle('unisono:cache:getStats', async () => {
			return audioCache.getStats();
		});
		ipcMain.handle(
			'unisono:cache:setConfig',
			async (_event, partial: Partial<AudioCacheConfig>) => {
				return audioCache.setConfig(partial);
			}
		);
		ipcMain.handle('unisono:cache:clear', async () => {
			return audioCache.clearCache();
		});
		ipcMain.handle('unisono:cache:hasKeys', async (_event, keys: string[]) => {
			return audioCache.hasKeys(Array.isArray(keys) ? keys : []);
		});
		ipcMain.handle('unisono:cache:openFolder', async () => {
			return audioCache.openFolder();
		});
	}
}

// LocalProvider — оборачивает локальную библиотеку.
export class LocalProvider implements MusicProvider {
	id: ProviderId = 'local';
	name = 'Локальная медиатека';
	capabilities: ProviderCapabilities = {
		search: false,
		stream: true,
		library: true,
		lyrics: false,
	};

	private loadLibrary(): LocalLibrary {
		try {
			if (!fs.existsSync(LIBRARY_PATH)) return { tracks: [] };
			const data = fs.readFileSync(LIBRARY_PATH, 'utf-8');
			return JSON.parse(data) as LocalLibrary;
		} catch (error) {
			console.error('[LocalProvider] Failed to load library:', error);
			return { tracks: [] };
		}
	}

	async getStatus(): Promise<ProviderStatus> {
		try {
			fs.accessSync(LIBRARY_PATH);
			return 'online';
		} catch {
			return 'degraded';
		}
	}

	async search(_query: string, _signal?: AbortSignal): Promise<UnifiedTrack[]> {
		// Local tracks are served exclusively through the "Медиатека" tab
		// (getLibrary + library IPC), never through online search.
		return [];
	}

	async getStream(trackId: string): Promise<string> {
		const library = this.loadLibrary();
		const track = library.tracks.find((t: Track) => t.id === trackId);

		if (!track) throw new Error('Track not found');
		return `unisono-media://${track.filePath}`;
	}

	async getLibrary(): Promise<UnifiedTrack[]> {
		const library = this.loadLibrary();
		return library.tracks.map(localTrackToUnified);
	}
}

// Singleton instance
let registryInstance: ProviderRegistry | null = null;

export function getProviderRegistry(): ProviderRegistry {
	if (!registryInstance) {
		registryInstance = new ProviderRegistry();
		registryInstance.register(new LocalProvider());
		// Share single YouTubeMusicProvider & SoundCloudProvider across all providers so a single
		// healthy Ytdl visitor session & SoundCloud client_id serves YT Music, Spotify, and Deezer!
		void Promise.all([
			import('./YouTubeMusicProvider'),
			import('./SoundCloudProvider'),
			import('./DeezerProvider'),
			import('./SpotifyProvider'),
		])
			.then(
				([
					{ YouTubeMusicProvider },
					{ SoundCloudProvider },
					{ DeezerProvider },
					{ SpotifyProvider },
				]) => {
					const ytMusic = new YouTubeMusicProvider();
					const soundCloud = new SoundCloudProvider(ytMusic);
					registryInstance!.register(ytMusic);
					registryInstance!.register(soundCloud);
					registryInstance!.register(new DeezerProvider(ytMusic, soundCloud));
					registryInstance!.register(new SpotifyProvider(ytMusic, soundCloud));
				}
			)
			.catch(err => {
				console.error('[ProviderRegistry] Failed to initialize online providers:', err);
			});
	}
	return registryInstance;
}

export function initProviders(): ProviderRegistry {
	return getProviderRegistry();
}
