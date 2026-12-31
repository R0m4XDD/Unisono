import { recordRecentTrack } from '../lib/recentHistory';
import { create } from 'zustand';
import { PlayerEngine, playerEngine, Track, TrackSource, RepeatMode } from '../audio/PlayerEngine';
import { waveEngine } from '../audio/WaveEngine';
import { getTrackBpm } from '../audio/bpmAnalyzer';
import { useAudioStudioStore } from './audioStudioStore';
import { useListeningStatsStore } from './listeningStatsStore';
import { useBlacklistStore, isTrackBlacklisted } from './blacklistStore';
import {
	createQueueSnapshot,
	pushQueueUndo,
	performQueueUndo,
	performQueueRedo,
	type QueueSnapshot,
} from './queueHistory';
import { unisono } from '../unisono';
import { UnifiedTrack, LyricsMode, WaveMode } from '../../../shared/types';

export type { Track, RepeatMode, LyricsMode, WaveMode };

const STREAM_SOURCE_PRIORITY = ['ytmusic', 'spotify', 'deezer', 'soundcloud', 'local'];
const PLAYBACK_SESSION_KEY = 'unisono-playback-session';
const PLAYBACK_TIME_KEY = 'unisono-playback-time';
const SESSION_TIME_SAVE_INTERVAL_MS = 10_000;
const WAVE_BUFFER_SIZE = 3;

interface PersistedPlaybackSession {
	currentTrack: Track | null;
	queue: Track[];
	currentIndex: number;
	currentTime: number;
	duration: number;
}

function sanitizeTrackForStorage(track: Track): Track {
	const keepUrl = typeof track.url === 'string' && track.url.startsWith('unisono-media://');
	return {
		...track,
		url: keepUrl ? track.url : '',
	};
}

function loadPlaybackSession(): PersistedPlaybackSession | null {
	try {
		const raw = localStorage.getItem(PLAYBACK_SESSION_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Partial<PersistedPlaybackSession>;
		if (!parsed || !parsed.currentTrack || !parsed.currentTrack.id) return null;

		const queue = Array.isArray(parsed.queue)
			? parsed.queue.filter(t => t && typeof t.id === 'string').map(sanitizeTrackForStorage)
			: [];
		const currentTrack = sanitizeTrackForStorage(parsed.currentTrack);
		const finalQueue = queue.length > 0 ? queue : [currentTrack];
		const idx =
			typeof parsed.currentIndex === 'number' &&
			parsed.currentIndex >= 0 &&
			parsed.currentIndex < finalQueue.length
				? parsed.currentIndex
				: Math.max(
						0,
						finalQueue.findIndex(t => t.id === currentTrack.id)
					);
		let duration =
			typeof parsed.duration === 'number' && Number.isFinite(parsed.duration) && parsed.duration > 0
				? parsed.duration
				: currentTrack.duration || 0;
		let currentTime =
			typeof parsed.currentTime === 'number' &&
			Number.isFinite(parsed.currentTime) &&
			parsed.currentTime > 0
				? duration > 0
					? Math.min(parsed.currentTime, duration)
					: parsed.currentTime
				: 0;

		try {
			const rawTime = localStorage.getItem(PLAYBACK_TIME_KEY);
			if (rawTime) {
				const parsedTime = JSON.parse(rawTime) as {
					id?: string;
					currentTime?: number;
					duration?: number;
				};
				if (parsedTime && parsedTime.id === currentTrack.id) {
					if (
						typeof parsedTime.duration === 'number' &&
						Number.isFinite(parsedTime.duration) &&
						parsedTime.duration > 0
					) {
						duration = parsedTime.duration;
					}
					if (
						typeof parsedTime.currentTime === 'number' &&
						Number.isFinite(parsedTime.currentTime) &&
						parsedTime.currentTime >= 0
					) {
						currentTime =
							duration > 0 ? Math.min(parsedTime.currentTime, duration) : parsedTime.currentTime;
					}
				}
			}
		} catch {
			// Ignore malformed timestamp override
		}

		return {
			currentTrack,
			queue: finalQueue,
			currentIndex: idx,
			currentTime,
			duration,
		};
	} catch {
		return null;
	}
}

function savePlaybackPositionOnly(state: {
	currentTrack: Track | null;
	currentTime: number;
	duration: number;
}): void {
	try {
		if (!state.currentTrack) return;
		const payload = {
			id: state.currentTrack.id,
			currentTime: Number.isFinite(state.currentTime) ? Math.floor(state.currentTime) : 0,
			duration: Number.isFinite(state.duration)
				? Math.floor(state.duration)
				: Math.floor(state.currentTrack.duration || 0),
		};
		localStorage.setItem(PLAYBACK_TIME_KEY, JSON.stringify(payload));
	} catch {
		// Ignore storage errors
	}
}

function savePlaybackSession(state: {
	currentTrack: Track | null;
	queue: Track[];
	currentIndex: number;
	currentTime: number;
	duration: number;
}): void {
	try {
		if (!state.currentTrack) return;
		const payload: PersistedPlaybackSession = {
			currentTrack: sanitizeTrackForStorage(state.currentTrack),
			queue: state.queue.slice(0, 100).map(sanitizeTrackForStorage),
			currentIndex: state.currentIndex,
			currentTime: Number.isFinite(state.currentTime) ? state.currentTime : 0,
			duration: Number.isFinite(state.duration) ? state.duration : state.currentTrack.duration || 0,
		};
		localStorage.setItem(PLAYBACK_SESSION_KEY, JSON.stringify(payload));
		savePlaybackPositionOnly(state);
	} catch {
		// Ignore storage errors
	}
}

function pickPlayableSource(
	sources?: TrackSource[],
	preferredProvider?: string
): TrackSource | undefined {
	if (!sources || sources.length === 0) return undefined;

	if (preferredProvider && preferredProvider !== 'all' && preferredProvider !== 'local') {
		const preferred = sources.find(
			source =>
				source.providerId === preferredProvider && !!(source.trackId || source.providerTrackId)
		);
		if (preferred) return preferred;
	}

	for (const providerId of STREAM_SOURCE_PRIORITY) {
		const match = sources.find(
			source => source.providerId === providerId && !!(source.trackId || source.providerTrackId)
		);
		if (match) return match;
	}

	return sources.find(source => !!(source.trackId || source.providerTrackId));
}

function buildLocalMediaUrlFromFilePath(filePath: string): string {
	const normalized = filePath.replace(/\\/g, '/');
	return `unisono-media://local/?path=${encodeURIComponent(normalized)}`;
}

function getLocalFilePath(track: Track): string | null {
	const raw = (track as Track & { filePath?: string }).filePath;
	return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : null;
}

function isLocalMediaTrack(track: Track): boolean {
	if (
		typeof track.url === 'string' &&
		(track.url.startsWith('unisono-media://') || track.url.startsWith('file://'))
	) {
		return true;
	}
	if (getLocalFilePath(track)) return true;
	const sources = track.sources ?? [];
	return sources.length > 0 && sources.every(s => s.providerId === 'local');
}

function isStreamUrlExpired(url?: string): boolean {
	if (!url || typeof url !== 'string') return true;
	if (url.startsWith('unisono-media://') || url.includes('/cache?key=')) return false;
	try {
		const outer = new URL(url);
		const innerRaw = outer.searchParams.get('url') || url;
		const inner = new URL(innerRaw);
		const expStr = inner.searchParams.get('expire') || inner.searchParams.get('expires');
		if (!expStr) return false;
		const expSec = Number(expStr);
		if (!Number.isFinite(expSec) || expSec < 1_000_000_000) return false;
		return expSec * 1000 <= Date.now() + 60_000;
	} catch {
		return false;
	}
}

type PlayerState = {
	currentTrack: Track | null;
	queue: Track[];
	pinnedTrackIds: string[];
	queueSources: Map<string, UnifiedTrack['sources']>;
	currentIndex: number;
	isPlaying: boolean;
	currentTime: number;
	duration: number;
	volume: number;
	isMuted: boolean;
	shuffle: boolean;
	repeat: RepeatMode;
	initialized: boolean;
	autoWaveEnabled: boolean;
	waveMode: WaveMode;
	lyricsMode: LyricsMode;
	sessionPlayedTracks: Set<string>;
	queueUndoStack: QueueSnapshot[];
	queueRedoStack: QueueSnapshot[];

	initialize: () => Promise<void>;
	play: (track?: Track) => Promise<void>;
	playTrack: (track: Track) => Promise<void>;
	pause: () => void;
	togglePlay: () => Promise<void>;
	seek: (seconds: number) => void;
	setVolume: (volume: number) => void;
	toggleMute: () => void;
	setQueue: (tracks: Track[], startIndex?: number) => void;
	playFromList: (tracks: Track[], startIndex?: number, preferredProvider?: string) => void;
	playQueueIndex: (index: number) => Promise<void>;
	addToQueue: (track: Track) => void;
	removeFromQueue: (index: number) => void;
	clearQueue: () => void;
	reorderQueue: (fromIndex: number, toIndex: number) => void;
	sortQueueByBpm: (mode: 'asc' | 'desc' | 'wave') => void;
	undoQueue: () => { ok: boolean; label?: string };
	redoQueue: () => { ok: boolean; label?: string };
	pruneBlacklistedFromQueue: () => number;
	togglePinTrack: (trackId: string) => void;
	nextTrack: (reason?: 'manual' | 'ended') => Promise<void>;
	prevTrack: () => Promise<void>;
	dislikeCurrentTrack: () => Promise<void>;
	notifyTrackLiked: (track?: Track) => void;
	toggleShuffle: () => void;
	cycleRepeat: () => RepeatMode;
	next: () => void;
	prev: () => void;
	destroy: () => void;
	toggleAutoWave: () => void;
	setWaveMode: (mode: WaveMode) => void;
	setLyricsMode: (mode: LyricsMode) => void;
};

let engine: PlayerEngine | null = null;
let initPromise: Promise<void> | null = null;
let lastSessionSaveAt = 0;
let unloadListenerAttached = false;
let mediaCommandListenerAttached = false;
let prefetchedTrackId: string | null = null;
let wavePrefetchInFlight = false;
let lastWavePrefetchSeedId: string | null = null;

function loadAutoWaveEnabled(): boolean {
	try {
		const stored = localStorage.getItem('player-auto-wave-enabled');
		return stored !== null ? stored === 'true' : true;
	} catch {
		return true;
	}
}

function loadLyricsMode(): LyricsMode {
	try {
		const stored = localStorage.getItem('player-lyrics-mode');
		if (stored === 'word' || stored === 'line' || stored === 'off') {
			return stored;
		}
	} catch {
		// Ignore
	}
	return 'line';
}

function saveAutoWaveEnabled(enabled: boolean): void {
	try {
		localStorage.setItem('player-auto-wave-enabled', String(enabled));
	} catch {
		// Ignore
	}
}

function saveLyricsMode(mode: LyricsMode): void {
	try {
		localStorage.setItem('player-lyrics-mode', mode);
	} catch {
		// Ignore
	}
}

const restoredSession = loadPlaybackSession();

const usePlayerStore = create<PlayerState>((set, get) => {
	const persistNow = (): void => {
		lastSessionSaveAt = Date.now();
		savePlaybackSession(get());
	};

	const persistThrottled = (): void => {
		const now = Date.now();
		if (now - lastSessionSaveAt >= SESSION_TIME_SAVE_INTERVAL_MS) {
			lastSessionSaveAt = now;
			savePlaybackPositionOnly(get());
		}
	};

	const invalidateWaveTail = (): void => {
		lastWavePrefetchSeedId = null;
		const { queue, currentIndex } = get();
		if (currentIndex < 0 || currentIndex >= queue.length - 1) return;

		const hasWaveTail = queue.slice(currentIndex + 1).some(t => t.isWave);
		if (!hasWaveTail) return;

		const trimmed = [
			...queue.slice(0, currentIndex + 1),
			...queue.slice(currentIndex + 1).filter(t => !t.isWave),
		];
		set({ queue: trimmed });
		engine?.syncQueueState(trimmed, currentIndex);
		persistNow();
	};

	const initializeStore = async (): Promise<void> => {
		if (initPromise) return initPromise;

		initPromise = (async () => {
			if (!engine) {
				engine = playerEngine;
				await engine.initialize();

				let lastStatsTrackId: string | null = null;
				let lastStatsTime = 0;
				let recoveryTrackId: string | null = null;
				let recoveryAttempts = 0;
				let recoveryFailedProviders = new Set<string>();

				const inferProviderFromUrl = (url: string, track: Track): string | null => {
					const lower = (url || '').toLowerCase();
					if (lower.includes('googlevideo.com') || lower.includes('youtube.com')) return 'ytmusic';
					if (lower.includes('sndcdn.com') || lower.includes('soundcloud')) return 'soundcloud';
					if (lower.includes('dzcdn.net') || lower.includes('deezer')) return 'deezer';
					return pickPlayableSource(track.sources)?.providerId ?? null;
				};

				engine.on('play', () => {
					const activeId = get().currentTrack?.id ?? null;
					if (activeId && activeId === recoveryTrackId) {
						recoveryAttempts = 0;
					}
					set({ isPlaying: true });
				});

				engine.on('pause', () => {
					set({ isPlaying: false });
					persistNow();
					useListeningStatsStore.getState().flushPersist();
				});

				engine.on('mediaPlay', () => {
					if (!get().isPlaying) {
						void get().togglePlay();
					}
				});

				engine.on('mediaPause', () => {
					get().pause();
				});

				engine.on('mediaNext', () => {
					void get().nextTrack('manual');
				});

				engine.on('mediaPrev', () => {
					void get().prevTrack();
				});

				engine.on('end', async () => {
					await usePlayerStore.getState().nextTrack('ended');
				});

				engine.on('error', () => {
					const st = get();
					const failedTrack = st.currentTrack;
					if (!failedTrack) {
						set({ isPlaying: false });
						return;
					}
					if (isLocalMediaTrack(failedTrack)) {
						console.error(
							'[playerStore] Local track playback error — skipping online fallback for',
							failedTrack.title,
							failedTrack.url
						);
						set({ isPlaying: false });
						return;
					}
					if (recoveryTrackId !== failedTrack.id) {
						recoveryTrackId = failedTrack.id;
						recoveryAttempts = 0;
						recoveryFailedProviders = new Set<string>();
					}
					if (recoveryAttempts >= 3) {
						console.warn(
							'[playerStore] Stream recovery exhausted (3 attempts) for',
							failedTrack.title
						);
						set({ isPlaying: false });
						return;
					}
					recoveryAttempts += 1;
					const attemptNum = recoveryAttempts;
					const failedUrl = failedTrack.url || '';
					const failedProv = inferProviderFromUrl(failedUrl, failedTrack);
					const reqId = ++playRequestId;

					// Attempt 1: force-refresh primary source (alt YouTube format / IOS fallback)
					// Attempt 2: exclude failing provider and switch to next listed source (e.g. SoundCloud)
					// Attempt 3: cross-provider search fallback excluding failed providers
					if (attemptNum >= 2 && failedProv) {
						recoveryFailedProviders.add(failedProv);
					}
					const excludeProviders =
						attemptNum >= 2 && recoveryFailedProviders.size > 0
							? new Set(recoveryFailedProviders)
							: undefined;

					console.warn(
						`[playerStore] Audio playback error for "${failedTrack.title}" (attempt ${attemptNum}/3${excludeProviders ? `, skip=${[...excludeProviders].join(',')}` : ''}), refreshing stream...`
					);

					const trackForRecovery: Track =
						attemptNum >= 3
							? { ...failedTrack, url: '', sources: [] }
							: { ...failedTrack, url: '' };
					void buildTrackWithUrl(trackForRecovery, failedUrl, true, excludeProviders)
						.then(recovered => {
							if (!engine || reqId !== playRequestId) return;
							const mergedRecovered: Track = {
								...failedTrack,
								url: recovered.url,
							};
							const curState = get();
							const updatedQueue = [...curState.queue];
							const idx = updatedQueue.findIndex(t => t.id === mergedRecovered.id);
							if (idx >= 0) updatedQueue[idx] = mergedRecovered;
							set({
								queue: updatedQueue,
								currentTrack: mergedRecovered,
								currentTime: 0,
								duration: mergedRecovered.duration || 0,
							});
							engine.syncQueueState(updatedQueue, curState.currentIndex);
							engine.play(mergedRecovered);
							persistNow();
						})
						.catch(err => {
							console.error('[playerStore] Stream recovery failed:', err);
							if (reqId === playRequestId) {
								set({ isPlaying: false });
							}
						});
				});

				engine.on('trackChange', (track: unknown) => {
					const t = track as Track;
					lastStatsTrackId = t.id;
					lastStatsTime = 0;
					if (!useAudioStudioStore.getState().ghostMode) {
						waveEngine.recordPlayStart(t);
						recordRecentTrack(t);
						useListeningStatsStore.getState().recordPlayStart(t);
					}
					set(state => {
						state.sessionPlayedTracks.add(t.id);
						if (
							state.currentIndex >= 0 &&
							state.currentIndex < state.queue.length &&
							state.currentTrack?.id === t.id
						) {
							return {};
						}
						const newIndex = state.queue.findIndex(tr => tr.id === t.id);
						return {
							currentTrack: t,
							currentIndex: newIndex >= 0 ? newIndex : -1,
						};
					});
					persistNow();
				});

				engine.on('timeUpdate', (currentTime: unknown, duration: unknown) => {
					if (!engine?.getCurrentTrack()) return;
					const ct = Number.isFinite(currentTime as number) ? (currentTime as number) : 0;
					const dur =
						Number.isFinite(duration as number) && (duration as number) > 0
							? (duration as number)
							: get().duration;
					const activeTrack = engine.getCurrentTrack();
					if (
						activeTrack &&
						get().isPlaying &&
						!useAudioStudioStore.getState().ghostMode &&
						lastStatsTrackId === activeTrack.id
					) {
						const delta = ct - lastStatsTime;
						if (delta > 0 && delta <= 4) {
							useListeningStatsStore.getState().addListenedSeconds(activeTrack.id, delta);
						}
						lastStatsTime = ct;
					} else if (activeTrack) {
						lastStatsTrackId = activeTrack.id;
						lastStatsTime = ct;
					}
					set({
						currentTime: ct,
						duration: dur,
					});
					persistThrottled();
					prefetchNextIfNeeded(ct, dur);
				});

				engine.on('volumeChange', (volume: unknown, muted: unknown) => {
					set({
						volume: volume as number,
						isMuted: muted as boolean,
					});
				});

				if (!unloadListenerAttached && typeof window !== 'undefined') {
					unloadListenerAttached = true;
					window.addEventListener('beforeunload', () => {
						persistNow();
						useListeningStatsStore.getState().flushPersist();
					});
					document.addEventListener('visibilitychange', () => {
						if (document.visibilityState === 'hidden') {
							persistNow();
							useListeningStatsStore.getState().flushPersist();
						}
					});
				}

				if (!mediaCommandListenerAttached) {
					mediaCommandListenerAttached = true;
					try {
						unisono.onMediaCommand(action => {
							if (action === 'play-pause') {
								void get().togglePlay();
							} else if (action === 'next') {
								void get().nextTrack('manual');
							} else if (action === 'prev') {
								void get().prevTrack();
							}
						});
					} catch (e) {
						console.warn('[playerStore] onMediaCommand unavailable:', e);
					}
				}

				set({
					volume: engine.getVolume(),
					isMuted: engine.getMutedState(),
					shuffle: engine.getShuffle(),
					repeat: engine.getRepeat(),
					initialized: true,
					autoWaveEnabled: loadAutoWaveEnabled(),
					waveMode: waveEngine.loadMode(),
					lyricsMode: loadLyricsMode(),
					sessionPlayedTracks: new Set(),
				});
			}
		})();

		return initPromise;
	};

	let playRequestId = 0;

	const loadStreamUrl = async (
		providerId: string,
		trackId: string,
		forceRefresh = false
	): Promise<string> => {
		const streamUrl = await unisono.providers.getStream(providerId, trackId, forceRefresh);
		if (!streamUrl || typeof streamUrl !== 'string') {
			throw new Error(`Empty stream URL for ${providerId}:${trackId}`);
		}
		return streamUrl;
	};

	const buildTrackWithUrl = async (
		track: Track,
		excludeUrl?: string,
		forceRefresh = false,
		excludeProviders?: Set<string>,
		preferredProvider?: string
	): Promise<Track> => {
		if (isLocalMediaTrack(track)) {
			if (
				typeof track.url === 'string' &&
				(track.url.startsWith('unisono-media://') || track.url.startsWith('file://'))
			) {
				return track;
			}
			const localPath = getLocalFilePath(track);
			if (localPath) {
				return { ...track, url: buildLocalMediaUrlFromFilePath(localPath) };
			}
			throw new Error(
				`Локальный файл недоступен для «${track.title || track.id}» (Local track has no playable file path)`
			);
		}

		if (
			!forceRefresh &&
			track.url &&
			typeof track.url === 'string' &&
			track.url.length > 0 &&
			track.url !== excludeUrl &&
			!isStreamUrlExpired(track.url)
		) {
			return track;
		}

		// 1. Try all listed sources in priority order (never stop on the first failing source!)
		const candidateSources: TrackSource[] = [];
		const primary = pickPlayableSource(track.sources, preferredProvider);
		if (primary) candidateSources.push(primary);
		for (const src of track.sources ?? []) {
			if (!src || src === primary) continue;
			candidateSources.push(src);
		}

		let lastErr: unknown = null;
		for (const src of candidateSources) {
			const sid = src.trackId || src.providerTrackId;
			if (!src.providerId || !sid) continue;
			// Local files from another PC (e.g. via Jam/Connect) have empty url and cannot be played directly
			if (src.providerId === 'local' || excludeProviders?.has(src.providerId)) continue;
			try {
				const streamUrl = await loadStreamUrl(src.providerId, sid, forceRefresh);
				if (excludeUrl && streamUrl === excludeUrl) continue;
				return { ...track, url: streamUrl };
			} catch (err) {
				lastErr = err;
				console.warn(`[playerStore] Source ${src.providerId}:${sid} failed, trying fallback:`, err);
			}
		}

		// 2. Cross-provider search fallback by clean "artist title" (essential for Jam/Connect & failed direct streams!)
		const cleanFallbackTitle = (track.title || '')
			.replace(/【[^】]*】|\[[^\]]*\]/g, ' ')
			.replace(/\s+/g, ' ')
			.trim();
		const artistPart = (track.artist || '').trim();
		const titleAlreadyHasArtist =
			artistPart.length >= 2 && cleanFallbackTitle.toLowerCase().includes(artistPart.toLowerCase());
		const query = (
			titleAlreadyHasArtist
				? cleanFallbackTitle || track.title || ''
				: `${artistPart} ${cleanFallbackTitle || track.title || ''}`
		).trim();
		if (query.length >= 2) {
			try {
				const hits = await unisono.providers.searchAll(query);
				for (const hit of hits.slice(0, 6)) {
					for (const hitSrc of hit.sources ?? []) {
						const hitSid = hitSrc?.trackId || hitSrc?.providerTrackId;
						if (
							!hitSrc?.providerId ||
							!hitSid ||
							hitSrc.providerId === 'local' ||
							excludeProviders?.has(hitSrc.providerId)
						)
							continue;
						try {
							const streamUrl = await loadStreamUrl(hitSrc.providerId, hitSid, forceRefresh);
							if (excludeUrl && streamUrl === excludeUrl) continue;
							console.log(
								`[playerStore] Cross-provider fallback resolved "${track.title}" via ${hitSrc.providerId}:${hitSid}`
							);
							return { ...track, url: streamUrl };
						} catch (err) {
							lastErr = err;
						}
					}
				}
			} catch (err) {
				lastErr = err;
			}
		}

		throw lastErr instanceof Error
			? lastErr
			: new Error(`Не удалось загрузить аудиопоток для «${track.title || track.id}»`);
	};

	const prefetchNextIfNeeded = (currentTime: number, duration: number): void => {
		if (!Number.isFinite(duration) || duration <= 15) return;
		const remaining = duration - currentTime;
		if (remaining > 15 || remaining <= 0.5) return;

		const {
			queue,
			currentIndex,
			currentTrack,
			repeat,
			autoWaveEnabled,
			waveMode,
			sessionPlayedTracks,
		} = get();

		if (!currentTrack || queue.length === 0 || currentIndex < 0 || repeat === 'one') return;

		// Вариант 1: следующий трек уже в очереди, но без ссылки на стрим
		let nextIdx = -1;
		if (currentIndex + 1 < queue.length) {
			nextIdx = currentIndex + 1;
		} else if (repeat === 'all') {
			nextIdx = 0;
		}

		if (nextIdx >= 0) {
			const nextT = queue[nextIdx];
			if (nextT && !nextT.url && prefetchedTrackId !== nextT.id) {
				prefetchedTrackId = nextT.id;
				void buildTrackWithUrl(nextT)
					.then(resolved => {
						const st = get();
						const idx = st.queue.findIndex(t => t.id === resolved.id);
						if (idx >= 0 && !st.queue[idx].url) {
							const updated = [...st.queue];
							updated[idx] = resolved;
							set({ queue: updated });
							engine?.syncQueueState(updated, st.currentIndex);
						}
					})
					.catch(() => {
						if (prefetchedTrackId === nextT.id) prefetchedTrackId = null;
					});
			}
			return;
		}

		// Вариант 2: последний трек очереди + включена авто-волна — готовим волну заранее
		if (!autoWaveEnabled || repeat !== 'off') return;
		if (wavePrefetchInFlight || lastWavePrefetchSeedId === currentTrack.id) return;

		wavePrefetchInFlight = true;
		lastWavePrefetchSeedId = currentTrack.id;
		const seedId = currentTrack.id;

		void (async () => {
			try {
				const waveBatch = await waveEngine.getNextBatch({
					seedTrack: currentTrack,
					queue,
					sessionPlayedIds: sessionPlayedTracks,
					mode: waveMode,
					count: WAVE_BUFFER_SIZE,
				});
				if (waveBatch.length === 0) return;

				let resolvedFirst: Track | null = null;
				let resolvedIdx = 0;
				for (let i = 0; i < waveBatch.length; i++) {
					try {
						resolvedFirst = await buildTrackWithUrl(waveBatch[i]);
						resolvedIdx = i;
						break;
					} catch {
						// Пробуем следующий кандидат
					}
				}
				if (!resolvedFirst) return;

				const st = get();
				if (!st.autoWaveEnabled || st.currentTrack?.id !== seedId) return;
				if (st.currentIndex < st.queue.length - 1) return;

				const rest = waveBatch.slice(resolvedIdx + 1);
				const updatedQueue = [...st.queue, resolvedFirst, ...rest];
				set({ queue: updatedQueue });
				engine?.syncQueueState(updatedQueue, st.currentIndex);
				persistNow();
			} catch (e) {
				console.warn('[playerStore] Wave prefetch failed:', e);
			} finally {
				wavePrefetchInFlight = false;
			}
		})();
	};

	const resumeRestoredTrack = async (): Promise<void> => {
		const reqId = ++playRequestId;
		await initializeStore();
		if (!engine || reqId !== playRequestId) return;

		const state = get();
		const target = state.currentTrack;
		if (!target) return;

		const resumeSeconds = state.currentTime;
		const resolvedTrack = await buildTrackWithUrl(target);
		if (reqId !== playRequestId) return;
		const updatedQueue = [...state.queue];
		const targetIdx =
			state.currentIndex >= 0 && state.currentIndex < updatedQueue.length
				? state.currentIndex
				: updatedQueue.findIndex(t => t.id === target.id);

		if (targetIdx >= 0) {
			updatedQueue[targetIdx] = resolvedTrack;
		} else {
			updatedQueue.push(resolvedTrack);
		}
		const finalIdx = targetIdx >= 0 ? targetIdx : updatedQueue.length - 1;

		engine.syncQueueState(updatedQueue, finalIdx);
		set({
			queue: updatedQueue,
			currentIndex: finalIdx,
			currentTrack: resolvedTrack,
		});
		engine.play(resolvedTrack, resumeSeconds);
	};

	return {
		currentTrack: restoredSession?.currentTrack ?? null,
		queue: restoredSession?.queue ?? [],
		pinnedTrackIds: [],
		queueSources: new Map(),
		currentIndex: restoredSession?.currentIndex ?? -1,
		isPlaying: false,
		currentTime: restoredSession?.currentTime ?? 0,
		duration: restoredSession?.duration ?? 0,
		volume: 0.8,
		isMuted: false,
		shuffle: false,
		repeat: 'off',
		initialized: false,
		autoWaveEnabled: loadAutoWaveEnabled(),
		waveMode: waveEngine.loadMode(),
		lyricsMode: loadLyricsMode(),
		sessionPlayedTracks: new Set(),
		queueUndoStack: [],
		queueRedoStack: [],

		initialize: initializeStore,

		async play(track?: Track) {
			const reqId = track ? ++playRequestId : playRequestId;
			await initializeStore();
			if (!engine || (track && reqId !== playRequestId)) return;
			if (track) {
				let playable = track;
				if (!playable.url || typeof playable.url !== 'string' || playable.url.length === 0) {
					try {
						playable = await buildTrackWithUrl(track);
					} catch (e) {
						console.error('[playerStore] play: Failed to resolve stream URL for', track.title, e);
						return;
					}
					if (!engine || reqId !== playRequestId) return;
				}
				set(state => {
					const newQueue = state.queue.some(t => t.id === playable.id)
						? state.queue.map(t => (t.id === playable.id ? playable : t))
						: [...state.queue, playable];
					const newIndex = newQueue.findIndex(t => t.id === playable.id);
					return {
						queue: newQueue,
						currentIndex: newIndex,
						currentTrack: playable,
						currentTime: 0,
						duration: playable.duration || 0,
					};
				});
				engine.play(playable);
				persistNow();
				return;
			}

			const engineTrack = engine.getCurrentTrack();
			if (!engineTrack || !engineTrack.url) {
				await resumeRestoredTrack();
			} else {
				engine.play();
			}
		},

		async playTrack(track: Track) {
			const reqId = ++playRequestId;
			await initializeStore();
			if (!engine || reqId !== playRequestId) return;

			const trackWithUrl = await buildTrackWithUrl(track);
			if (!trackWithUrl || reqId !== playRequestId) return;

			set(state => {
				const newQueue = state.queue.some(t => t.id === track.id)
					? [...state.queue]
					: [...state.queue, trackWithUrl];
				const newIndex = newQueue.findIndex(t => t.id === trackWithUrl.id);
				newQueue[newIndex] = trackWithUrl;
				return {
					queue: newQueue,
					currentIndex: newIndex,
					currentTrack: trackWithUrl,
					currentTime: 0,
					duration: trackWithUrl.duration || 0,
				};
			});

			engine.play(trackWithUrl);
			persistNow();
		},

		pause() {
			if (!engine) return;
			engine.pause();
			persistNow();
		},

		async togglePlay() {
			await initializeStore();
			if (!engine) return;

			if (get().isPlaying) {
				engine.pause();
				persistNow();
				return;
			}

			const engineTrack = engine.getCurrentTrack();
			if ((!engineTrack || !engineTrack.url) && get().currentTrack) {
				await resumeRestoredTrack();
				return;
			}

			engine.togglePlay();
		},

		seek(seconds: number) {
			const dur = get().duration;
			const clamped = dur > 0 ? Math.max(0, Math.min(seconds, dur)) : Math.max(0, seconds);
			set({ currentTime: clamped });

			if (engine && engine.getCurrentTrack()?.url) {
				engine.seek(clamped);
			}
			if (typeof window !== 'undefined') {
				window.dispatchEvent(
					new CustomEvent('unisono:player:seek', { detail: { seconds: clamped } })
				);
			}
			persistNow();
		},

		setVolume(volume: number) {
			if (!engine) return;
			engine.setVolume(volume);
		},

		toggleMute() {
			if (!engine) return;
			engine.toggleMute();
		},

		async setQueue(tracks: Track[], startIndex: number = 0) {
			const reqId = ++playRequestId;
			await initializeStore();
			if (!engine || reqId !== playRequestId) return;

			const tracksWithUrls: Track[] = [];
			for (const track of tracks) {
				try {
					const trackWithUrl = await buildTrackWithUrl(track);
					tracksWithUrls.push(trackWithUrl);
				} catch (e) {
					console.error('[playerStore] setQueue: Failed to build track', track.id, track.title, e);
				}
			}

			if (tracksWithUrls.length === 0 || reqId !== playRequestId) return;

			engine.setQueue(tracksWithUrls, startIndex);
			set({
				queue: tracksWithUrls,
				currentIndex: startIndex >= tracksWithUrls.length ? -1 : startIndex,
				currentTrack: tracksWithUrls[startIndex] ?? null,
				currentTime: 0,
				sessionPlayedTracks: new Set(),
			});
			persistNow();
		},

		async playFromList(tracks: Track[], startIndex: number = 0, preferredProvider?: string) {
			const reqId = ++playRequestId;
			await initializeStore();
			if (!engine || reqId !== playRequestId) return;

			const updatedQueue = [...tracks];
			const target = tracks[startIndex];
			if (!target) return;

			try {
				const targetWithUrl = await buildTrackWithUrl(
					target,
					undefined,
					false,
					undefined,
					preferredProvider
				);
				if (reqId !== playRequestId) return;
				updatedQueue[startIndex] = targetWithUrl;
			} catch (e) {
				console.error(
					'[playerStore] playFromList: Failed to build target track',
					target.id,
					target.title,
					e
				);
				return;
			}

			set({
				queue: updatedQueue,
				currentIndex: startIndex,
				currentTrack: updatedQueue[startIndex],
				currentTime: 0,
				duration: updatedQueue[startIndex]?.duration || 0,
				sessionPlayedTracks: new Set(),
			});

			engine.syncQueueState(updatedQueue, startIndex);
			engine.play(updatedQueue[startIndex]);
			persistNow();
		},

		async playQueueIndex(index: number) {
			const reqId = ++playRequestId;
			await initializeStore();
			if (!engine || reqId !== playRequestId) return;

			const { queue } = get();
			if (index < 0 || index >= queue.length) return;

			const track = queue[index];
			if (!track) return;

			if (
				track.url &&
				typeof track.url === 'string' &&
				track.url.length > 0 &&
				!isStreamUrlExpired(track.url)
			) {
				engine.playFromList(queue, index);
				set({
					currentIndex: index,
					currentTrack: track,
					currentTime: 0,
					duration: track.duration || 0,
				});
				persistNow();
				return;
			}

			try {
				const trackWithUrl = await buildTrackWithUrl(track);
				if (reqId !== playRequestId) return;
				const updatedQueue = [...get().queue];
				updatedQueue[index] = trackWithUrl;
				engine.playFromList(updatedQueue, index);
				set({
					queue: updatedQueue,
					currentIndex: index,
					currentTrack: trackWithUrl,
					currentTime: 0,
					duration: trackWithUrl.duration || 0,
				});
				persistNow();
			} catch (e) {
				console.error('[playerStore] playQueueIndex: Failed to build track', track.id, e);
			}
		},

		addToQueue(track: Track) {
			if (engine) {
				engine.addToQueue(track);
			}
			set(state => ({
				queue: [...state.queue, track],
			}));
			persistNow();
		},

		removeFromQueue(index: number) {
			const prev = get();
			if (index < 0 || index >= prev.queue.length) return;
			const history = pushQueueUndo(
				prev.queueUndoStack,
				createQueueSnapshot(prev, 'Удаление из очереди')
			);
			if (engine) {
				engine.removeFromQueue(index);
			}
			set(state => {
				const currentTrack =
					state.currentIndex === index
						? null
						: state.currentIndex > index
							? { ...state.currentTrack! }
							: state.currentTrack;
				const newIndex = state.currentIndex > index ? state.currentIndex - 1 : state.currentIndex;
				const newQueue = [...state.queue];
				newQueue.splice(index, 1);
				return {
					queue: newQueue,
					currentIndex: newIndex,
					currentTrack,
					queueUndoStack: history.undoStack,
					queueRedoStack: history.redoStack,
				};
			});
			persistNow();
		},

		clearQueue() {
			const prev = get();
			if (prev.queue.length === 0) return;
			const history = pushQueueUndo(
				prev.queueUndoStack,
				createQueueSnapshot(prev, 'Очистка очереди')
			);
			playRequestId += 1;
			prefetchedTrackId = null;
			if (engine) {
				engine.pause();
				engine.syncQueueState([], -1);
			}
			set({
				queue: [],
				pinnedTrackIds: [],
				currentTrack: null,
				currentIndex: -1,
				isPlaying: false,
				currentTime: 0,
				duration: 0,
				queueUndoStack: history.undoStack,
				queueRedoStack: history.redoStack,
			});
			try {
				localStorage.removeItem(PLAYBACK_SESSION_KEY);
				localStorage.removeItem(PLAYBACK_TIME_KEY);
			} catch {
				// Ignore
			}
		},

		reorderQueue(fromIndex: number, toIndex: number) {
			const prev = get();
			const { queue, currentIndex } = prev;
			if (
				fromIndex === toIndex ||
				fromIndex < 0 ||
				toIndex < 0 ||
				fromIndex >= queue.length ||
				toIndex >= queue.length
			) {
				return;
			}
			const history = pushQueueUndo(
				prev.queueUndoStack,
				createQueueSnapshot(prev, 'Перемещение в очереди')
			);
			const nextQueue = [...queue];
			const [moved] = nextQueue.splice(fromIndex, 1);
			nextQueue.splice(toIndex, 0, moved);

			let nextIndex = currentIndex;
			if (currentIndex === fromIndex) {
				nextIndex = toIndex;
			} else if (fromIndex < currentIndex && toIndex >= currentIndex) {
				nextIndex = currentIndex - 1;
			} else if (fromIndex > currentIndex && toIndex <= currentIndex) {
				nextIndex = currentIndex + 1;
			}

			set({
				queue: nextQueue,
				currentIndex: nextIndex,
				queueUndoStack: history.undoStack,
				queueRedoStack: history.redoStack,
			});
			engine?.syncQueueState(nextQueue, nextIndex);
			persistNow();
		},

		undoQueue() {
			const prev = get();
			const res = performQueueUndo(prev.queueUndoStack, prev.queueRedoStack, prev);
			if (!res) return { ok: false };
			set({
				queue: res.target.queue,
				currentIndex: res.target.currentIndex,
				currentTrack: res.target.currentTrack,
				pinnedTrackIds: res.target.pinnedTrackIds,
				queueUndoStack: res.undoStack,
				queueRedoStack: res.redoStack,
			});
			engine?.syncQueueState(res.target.queue, res.target.currentIndex);
			persistNow();
			return { ok: true, label: res.target.label };
		},

		redoQueue() {
			const prev = get();
			const res = performQueueRedo(prev.queueUndoStack, prev.queueRedoStack, prev);
			if (!res) return { ok: false };
			set({
				queue: res.target.queue,
				currentIndex: res.target.currentIndex,
				currentTrack: res.target.currentTrack,
				pinnedTrackIds: res.target.pinnedTrackIds,
				queueUndoStack: res.undoStack,
				queueRedoStack: res.redoStack,
			});
			engine?.syncQueueState(res.target.queue, res.target.currentIndex);
			persistNow();
			return { ok: true, label: res.target.label };
		},

		pruneBlacklistedFromQueue() {
			const prev = get();
			const bl = useBlacklistStore.getState();
			if (prev.queue.length === 0) return 0;
			const kept: Track[] = [];
			let nextIndex = prev.currentIndex;
			let removedCount = 0;

			prev.queue.forEach((track, idx) => {
				const isCurrent = idx === prev.currentIndex;
				if (!isCurrent && isTrackBlacklisted(track, bl)) {
					removedCount += 1;
					if (idx < prev.currentIndex) {
						nextIndex -= 1;
					}
				} else {
					kept.push(track);
				}
			});

			if (removedCount === 0) return 0;
			const history = pushQueueUndo(
				prev.queueUndoStack,
				createQueueSnapshot(prev, 'Скрытие из очереди')
			);
			set({
				queue: kept,
				currentIndex: nextIndex,
				queueUndoStack: history.undoStack,
				queueRedoStack: history.redoStack,
			});
			engine?.syncQueueState(kept, nextIndex);
			persistNow();
			return removedCount;
		},

		togglePinTrack(trackId: string) {
			if (!trackId) return;
			set(state => {
				const exists = state.pinnedTrackIds.includes(trackId);
				const nextPinned = exists
					? state.pinnedTrackIds.filter(id => id !== trackId)
					: [...state.pinnedTrackIds, trackId];
				return { pinnedTrackIds: nextPinned };
			});
		},

		notifyTrackLiked(track?: Track) {
			const target = track ?? get().currentTrack;
			if (!target || useAudioStudioStore.getState().ghostMode) return;
			waveEngine.recordFeedback(target, 'like');
			invalidateWaveTail();
		},

		async dislikeCurrentTrack() {
			const { currentTrack } = get();
			if (!currentTrack) return;
			if (!useAudioStudioStore.getState().ghostMode) {
				waveEngine.recordFeedback(currentTrack, 'dislike');
				invalidateWaveTail();
			}
			await get().nextTrack('manual');
		},

		async nextTrack(reason: 'manual' | 'ended' = 'manual') {
			const reqId = ++playRequestId;
			await initializeStore();
			if (!engine || reqId !== playRequestId) return;

			const beforeState = get();
			const prevTrack = beforeState.currentTrack;

			if (prevTrack && !useAudioStudioStore.getState().ghostMode) {
				const played = beforeState.currentTime;
				const dur = beforeState.duration || prevTrack.duration || 0;
				if (reason === 'ended' || (dur > 0 && played / dur >= 0.75)) {
					waveEngine.recordFeedback(prevTrack, 'complete');
				} else if (reason === 'manual' && played > 0 && played < 15 && dur > 25) {
					waveEngine.recordFeedback(prevTrack, 'early_skip');
					invalidateWaveTail();
				}
			}

			const state = get();
			const {
				queue,
				currentIndex,
				repeat,
				currentTrack,
				autoWaveEnabled,
				waveMode,
				sessionPlayedTracks,
			} = state;

			if (queue.length === 0) return;

			const isEndOfQueue = repeat === 'off' && currentIndex >= queue.length - 1;
			const isSingleTrack = repeat === 'off' && queue.length <= 1;

			if ((isEndOfQueue || isSingleTrack) && currentTrack && autoWaveEnabled) {
				try {
					const waveBatch = await waveEngine.getNextBatch({
						seedTrack: currentTrack,
						queue,
						sessionPlayedIds: sessionPlayedTracks,
						mode: waveMode,
						count: WAVE_BUFFER_SIZE,
					});

					if (reqId !== playRequestId) return;
					if (waveBatch.length > 0) {
						let resolvedTrackToPlay: Track | null = null;
						let resolvedBatchIdx = 0;

						for (let i = 0; i < waveBatch.length; i++) {
							try {
								resolvedTrackToPlay = await buildTrackWithUrl(waveBatch[i]);
								if (reqId !== playRequestId) return;
								resolvedBatchIdx = i;
								break;
							} catch {
								// Пробуем следующий трек из буфера волны
							}
						}

						if (resolvedTrackToPlay) {
							const remainingWave = waveBatch.slice(resolvedBatchIdx + 1);
							const updatedQueue: Track[] = [...queue, resolvedTrackToPlay, ...remainingWave];
							const nextIndex = queue.length;

							set({
								queue: updatedQueue,
								currentIndex: nextIndex,
								currentTrack: resolvedTrackToPlay,
								currentTime: 0,
								duration: resolvedTrackToPlay.duration || 0,
							});

							engine.syncQueueState(updatedQueue, nextIndex);
							engine.play(resolvedTrackToPlay);
							persistNow();
							return;
						}
					}
				} catch (e) {
					console.error('[playerStore] nextTrack: WaveEngine failed:', e);
				}

				engine?.pause();
				return;
			}

			let targetIndex: number;
			if (repeat === 'one') {
				targetIndex = currentIndex;
			} else if (repeat === 'all') {
				targetIndex = (currentIndex + 1) % queue.length;
			} else {
				targetIndex = currentIndex + 1;
				if (targetIndex >= queue.length) {
					engine?.pause();
					return;
				}
			}

			let trackToPlay: Track | null = null;
			let actualIndex = targetIndex;
			const attemptedIndices = new Set<number>();

			for (let i = 0; i < queue.length; i++) {
				const idx = (targetIndex + i) % queue.length;
				if (attemptedIndices.has(idx)) break;
				attemptedIndices.add(idx);

				try {
					const trackWithUrl = await buildTrackWithUrl(queue[idx]);
					if (reqId !== playRequestId) return;
					if (trackWithUrl) {
						trackToPlay = trackWithUrl;
						if (idx !== targetIndex && idx !== currentIndex) {
							actualIndex = idx;
						}
						break;
					}
				} catch {
					// Skip failed track
				}
			}

			if (trackToPlay) {
				const updatedQueue = [...queue];
				updatedQueue[actualIndex] = trackToPlay;
				set({
					queue: updatedQueue,
					currentTrack: trackToPlay,
					currentIndex: actualIndex,
					currentTime: 0,
					duration: trackToPlay.duration || 0,
				});
				engine.syncQueueState(updatedQueue, actualIndex);
				engine.play(trackToPlay);
				persistNow();
			} else {
				engine?.pause();
			}
		},

		async prevTrack() {
			const reqId = ++playRequestId;
			await initializeStore();
			if (!engine || reqId !== playRequestId) return;

			const { queue, currentIndex, repeat } = get();
			if (queue.length === 0) return;

			const currentTime = engine.getCurrentTime();
			if (currentTime >= 3) {
				get().seek(0);
				return;
			}

			let prevIndex: number;
			if (currentIndex > 0) {
				prevIndex = currentIndex - 1;
			} else if (repeat === 'all') {
				prevIndex = queue.length - 1;
			} else {
				get().seek(0);
				return;
			}

			let trackToPlay: Track | null = null;
			let actualIndex = prevIndex;
			const attemptedIndices = new Set<number>();

			for (let i = 0; i < queue.length; i++) {
				const idx = (prevIndex - i + queue.length) % queue.length;
				if (attemptedIndices.has(idx)) break;
				attemptedIndices.add(idx);

				try {
					const trackWithUrl = await buildTrackWithUrl(queue[idx]);
					if (reqId !== playRequestId) return;
					if (trackWithUrl) {
						trackToPlay = trackWithUrl;
						if (idx !== prevIndex) {
							actualIndex = idx;
						}
						break;
					}
				} catch {
					// Skip failed track
				}
			}

			if (trackToPlay) {
				const updatedQueue = [...queue];
				updatedQueue[actualIndex] = trackToPlay;
				set({
					queue: updatedQueue,
					currentTrack: trackToPlay,
					currentIndex: actualIndex,
					currentTime: 0,
					duration: trackToPlay.duration || 0,
				});
				engine.syncQueueState(updatedQueue, actualIndex);
				engine.play(trackToPlay);
				persistNow();
			} else {
				engine?.pause();
			}
		},

		next() {
			void get().nextTrack('manual');
		},

		prev() {
			void get().prevTrack();
		},

		toggleShuffle() {
			const state = get();
			const nextShuffle = !state.shuffle;
			engine?.toggleShuffle();

			// Честный «Умный рандом» (Weighted Shuffle):
			// 1) Закреплённые треки (Pin in Queue) остаются зафиксированы сразу после текущего трека.
			// 2) Остальная очередь перемешивается так, чтобы один артист не шёл дважды подряд.
			if (nextShuffle && state.queue.length > 2) {
				const anchorIdx = Math.max(0, state.currentIndex);
				const head = state.queue.slice(0, anchorIdx + 1);
				const upcoming = state.queue.slice(anchorIdx + 1);
				const pinnedSet = new Set(state.pinnedTrackIds);
				const pinnedUpcoming = upcoming.filter(t => pinnedSet.has(t.id));
				const pool = upcoming.filter(t => !pinnedSet.has(t.id));

				// Fisher-Yates pre-shuffle
				for (let i = pool.length - 1; i > 0; i--) {
					const j = Math.floor(Math.random() * (i + 1));
					[pool[i], pool[j]] = [pool[j], pool[i]];
				}

				// Artist-spaced selection
				const spaced: Track[] = [];
				let lastArtist = (
					pinnedUpcoming[pinnedUpcoming.length - 1]?.artist ||
					state.currentTrack?.artist ||
					''
				)
					.trim()
					.toLowerCase();

				while (pool.length > 0) {
					const diffIdx = pool.findIndex(t => (t.artist || '').trim().toLowerCase() !== lastArtist);
					const pickIdx = diffIdx >= 0 ? diffIdx : 0;
					const [picked] = pool.splice(pickIdx, 1);
					spaced.push(picked);
					lastArtist = (picked.artist || '').trim().toLowerCase();
				}

				const nextQueue = [...head, ...pinnedUpcoming, ...spaced];
				set({ shuffle: nextShuffle, queue: nextQueue });
				engine?.syncQueueState(nextQueue, anchorIdx);
				persistNow();
				return;
			}

			set({ shuffle: nextShuffle });
		},

		sortQueueByBpm(mode: 'asc' | 'desc' | 'wave') {
			const state = get();
			if (state.queue.length <= 2) return;
			const anchorIdx = Math.max(0, state.currentIndex);
			const head = state.queue.slice(0, anchorIdx + 1);
			const upcoming = state.queue.slice(anchorIdx + 1);
			if (upcoming.length <= 1) return;

			const pinnedSet = new Set(state.pinnedTrackIds);
			const pinnedUpcoming = upcoming.filter(t => pinnedSet.has(t.id));
			const pool = upcoming.filter(t => !pinnedSet.has(t.id));

			const withBpm = pool.map(track => ({
				track,
				bpm: getTrackBpm(track).bpm,
			}));

			let sorted: Track[];
			if (mode === 'asc') {
				sorted = withBpm.sort((a, b) => a.bpm - b.bpm).map(x => x.track);
			} else if (mode === 'desc') {
				sorted = withBpm.sort((a, b) => b.bpm - a.bpm).map(x => x.track);
			} else {
				// DJ Energy Wave: warm-up (rising) -> high-energy peak -> smooth cool-down
				const asc = [...withBpm].sort((a, b) => a.bpm - b.bpm);
				const rise: Track[] = [];
				const fall: Track[] = [];
				asc.forEach((item, idx) => {
					if (idx % 2 === 0) {
						rise.push(item.track);
					} else {
						fall.unshift(item.track);
					}
				});
				sorted = [...rise, ...fall];
			}

			const history = pushQueueUndo(
				state.queueUndoStack,
				createQueueSnapshot(state, 'Сортировка по BPM')
			);
			const nextQueue = [...head, ...pinnedUpcoming, ...sorted];
			set({
				queue: nextQueue,
				queueUndoStack: history.undoStack,
				queueRedoStack: history.redoStack,
			});
			engine?.syncQueueState(nextQueue, anchorIdx);
			persistNow();
		},

		cycleRepeat(): RepeatMode {
			if (!engine) return 'off';
			const newRepeat = engine.cycleRepeat();
			set({ repeat: newRepeat });
			return newRepeat;
		},

		destroy() {
			persistNow();
			if (engine) {
				engine.destroy();
				engine = null;
				set({ isPlaying: false });
			}
		},

		toggleAutoWave() {
			const newState = !get().autoWaveEnabled;
			saveAutoWaveEnabled(newState);
			set({ autoWaveEnabled: newState });
			if (!newState) {
				invalidateWaveTail();
			}
		},

		setWaveMode(mode: WaveMode) {
			waveEngine.saveMode(mode);
			set({ waveMode: mode });
			invalidateWaveTail();
		},

		setLyricsMode(mode: LyricsMode) {
			saveLyricsMode(mode);
			set({ lyricsMode: mode });
		},
	};
});

export default usePlayerStore;
