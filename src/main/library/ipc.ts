import path from 'path';
import { ipcMain, dialog, session, BrowserWindow, shell } from 'electron';
import { translateAndRomanizeLyrics } from '../providers/LyricsTranslationService';
import {
	closeDb,
	addPlaylist,
	removePlaylist,
	renamePlaylist as renamePlaylistInDb,
	getPlaylists,
	getPlaylistTracks,
	addPlaylistTrack,
	removePlaylistTrack,
	reorderPlaylistTracks,
	reorderPlaylists,
	movePlaylistTrack,
	updatePlaylist,
	PlaylistTrack,
	getAllTracks,
	getStreamingFavorites,
	isStreamingFavorite,
	addStreamingFavorite,
	removeStreamingFavorite,
	SYSTEM_PLAYLIST_ID,
	upsertTrack,
	saveDb,
	removeTrack,
	Track,
	normalizeTrackId,
} from '../db';
import {
	addFolder,
	getFolders,
	removeFolder,
	scanFolder,
	getTrackByUrl,
	dbTrackToTrack,
	buildLocalMediaUrl,
	purgeShortTracks,
} from './scanner';
import { folderWatcher } from './folderWatcher';
import { libraryCleanupConfig } from './libraryCleanupConfig';
import { UnifiedTrack, TrackSource, ProviderId } from '../../shared/types';
import {
	fetchLyrics,
	searchTracksByLyrics,
	searchLyricsCandidates,
	resolveAndCacheLyricsCandidate,
	type ManualLyricsCandidate,
} from '../providers/LyricsProvider';
import { getProviderRegistry } from '../providers/ProviderRegistry';
import crypto from 'crypto';

function normalizeProviderId(id: string): ProviderId {
	if (id === 'ytmusic' || id === 'deezer' || id === 'soundcloud' || id === 'local') {
		return id;
	}
	return 'ytmusic';
}

function toSharedSource(source: {
	providerId: string;
	trackId?: string;
	providerTrackId?: string;
	quality?: string;
}): TrackSource {
	const trackId = source.trackId || source.providerTrackId || '';
	return {
		providerId: source.providerId,
		trackId,
		quality: source.quality,
		...(source.providerTrackId ? { providerTrackId: source.providerTrackId } : {}),
	};
}

export interface LyricsResult {
	syncedLyrics?: string;
	plainLyrics?: string;
	error?: string;
}

export function registerLibraryHandlers(): void {
	ipcMain.handle('unisono:library:selectFolder', async () => {
		const result = await dialog.showOpenDialog({
			properties: ['openDirectory', 'dontAddToRecent'],
		});

		if (result.canceled || result.filePaths.length === 0) {
			return { ok: false, error: 'No folder selected' };
		}

		const folderPath = result.filePaths[0];
		const folder = addFolder(folderPath);
		folderWatcher.refreshWatchers();
		void folderWatcher.syncSingleFolder(folderPath);
		return { ok: true, folder };
	});

	ipcMain.handle('unisono:library:getFolders', async () => {
		return getFolders();
	});

	ipcMain.handle('unisono:library:removeFolder', async (_event, folderPath: string) => {
		const removed = removeFolder(folderPath);
		folderWatcher.refreshWatchers();
		return { ok: removed };
	});

	ipcMain.handle('unisono:library:getWatchStatus', async () => {
		return folderWatcher.getStatus();
	});

	ipcMain.handle('unisono:library:setWatchEnabled', async (_event, enabled: boolean) => {
		return folderWatcher.setEnabled(Boolean(enabled));
	});

	ipcMain.handle('unisono:library:syncAllFolders', async () => {
		return folderWatcher.syncAllFolders();
	});

	folderWatcher.onUpdate(ev => {
		for (const win of BrowserWindow.getAllWindows()) {
			if (!win.isDestroyed()) {
				win.webContents.send('unisono:library:updated', ev);
			}
		}
	});
	folderWatcher.start();

	ipcMain.handle('unisono:library:scanFolder', async (_event, folderPath: string) => {
		try {
			const result = await scanFolder(folderPath);

			return { ok: true, result };
		} catch (error) {
			return { ok: false, error: error instanceof Error ? error.message : String(error) };
		}
	});

	// Bug 2 Fix: Only return real local files, not streaming tracks
	ipcMain.handle('unisono:library:getTracks', async () => {
		const allDbTracks = getAllTracks();
		// Filter to only include tracks with valid filePath (real local files)
		return allDbTracks
			.filter(t => Boolean(t.filePath && t.filePath.trim().length > 0))
			.map(t => ({
				id: t.id,
				title: t.title,
				artist: t.artist,
				album: t.album ?? undefined,
				duration: t.duration,
				url: buildLocalMediaUrl(t.filePath),
				artwork: t.coverDataUrl ?? undefined,
				coverDataUrl: t.coverDataUrl ?? undefined,
				filePath: t.filePath || undefined,
				sources:
					t.sources && t.sources.length > 0
						? t.sources
						: [
								{
									providerId: 'local',
									trackId: t.id,
									quality: t.bitrate ? `${Math.round(t.bitrate / 1000)}kbps` : undefined,
								},
							],
				addedAt: t.addedAt,
				bitrate: t.bitrate,
			}));
	});

	ipcMain.handle('unisono:library:searchTracks', async (_event, query: string) => {
		if (!query || query.trim() === '') {
			return [];
		}
		// Filter to only include tracks with valid filePath (real local files)
		return getAllTracks()
			.filter(t => Boolean(t.filePath && t.filePath.trim().length > 0))
			.filter(t => t.sources?.some(s => s.providerId === 'local'))
			.filter(
				t =>
					t.title.toLowerCase().includes(query.toLowerCase()) ||
					t.artist.toLowerCase().includes(query.toLowerCase()) ||
					(t.album ?? '').toLowerCase().includes(query.toLowerCase())
			);
	});

	ipcMain.handle('unisono:library:getTrackByPath', async (_event, filePath: string) => {
		const dbTrack = getTrackByUrl(filePath);
		if (dbTrack) {
			return dbTrackToTrack(dbTrack);
		}
		return null;
	});

	// Delete single or multiple local tracks (from library or to Windows Recycle Bin)
	const deleteLocalTracksInternal = async (
		trackIds: string[],
		options?: { deleteFiles?: boolean; ignorePaths?: boolean }
	): Promise<{ ok: boolean; deleted: number; trashed: number; failed: string[] }> => {
		const uniqueIds = Array.from(
			new Set(trackIds.filter(id => typeof id === 'string' && id.trim()))
		);
		if (uniqueIds.length === 0) {
			return { ok: true, deleted: 0, trashed: 0, failed: [] };
		}

		const idSet = new Set(uniqueIds);
		const allTracks = getAllTracks();
		const targetTracks = allTracks.filter(t => idSet.has(t.id));
		const byId = new Map(targetTracks.map(t => [t.id, t]));

		const deleteFiles = Boolean(options?.deleteFiles);
		const ignorePaths = options?.ignorePaths !== false;
		const pathsToIgnore: string[] = [];
		const failed: string[] = [];
		let deleted = 0;
		let trashed = 0;

		for (const id of uniqueIds) {
			const track = byId.get(id);
			try {
				if (deleteFiles && track?.filePath) {
					const fsMod = await import('fs');
					if (fsMod.existsSync(track.filePath)) {
						try {
							await shell.trashItem(track.filePath);
							trashed++;
						} catch (trashErr) {
							console.warn('[Library] Failed to trash file:', track.filePath, trashErr);
							failed.push(track.title || track.filePath);
							continue;
						}
					}
				} else if (ignorePaths && track?.filePath) {
					pathsToIgnore.push(track.filePath);
				}
				removeTrack(id);
				deleted++;
			} catch (err) {
				console.error('[Library] Failed to delete track:', id, err);
				failed.push(track?.title || id);
			}
		}

		if (pathsToIgnore.length > 0) {
			libraryCleanupConfig.addIgnoredPaths(pathsToIgnore);
		}

		return { ok: failed.length === 0, deleted, trashed, failed };
	};

	ipcMain.handle(
		'unisono:library:deleteTrack',
		async (_event, trackId: string, options?: { deleteFile?: boolean; ignorePath?: boolean }) => {
			try {
				const res = await deleteLocalTracksInternal([trackId], {
					deleteFiles: Boolean(options?.deleteFile),
					ignorePaths: options?.ignorePath !== false,
				});
				return {
					ok: res.ok,
					trashed: res.trashed > 0,
					error: res.failed.length > 0 ? `Не удалось удалить: ${res.failed.join(', ')}` : undefined,
				};
			} catch (error) {
				console.error('Failed to delete local track:', error);
				return { ok: false, error: error instanceof Error ? error.message : String(error) };
			}
		}
	);

	ipcMain.handle(
		'unisono:library:deleteTracks',
		async (
			_event,
			trackIds: string[],
			options?: { deleteFiles?: boolean; ignorePaths?: boolean }
		) => {
			try {
				return await deleteLocalTracksInternal(Array.isArray(trackIds) ? trackIds : [], options);
			} catch (error) {
				console.error('Failed to bulk delete local tracks:', error);
				return {
					ok: false,
					deleted: 0,
					trashed: 0,
					failed: [error instanceof Error ? error.message : String(error)],
				};
			}
		}
	);

	ipcMain.handle('unisono:library:getCleanupConfig', async () => {
		return libraryCleanupConfig.getPublicConfig();
	});

	ipcMain.handle('unisono:library:setMinDuration', async (_event, seconds: number) => {
		return libraryCleanupConfig.setMinDurationSec(Number(seconds) || 0);
	});

	ipcMain.handle('unisono:library:purgeShortTracks', async (_event, minSeconds: number) => {
		const threshold = Math.max(1, Math.round(Number(minSeconds) || 0));
		const config = libraryCleanupConfig.setMinDurationSec(threshold);
		const res = purgeShortTracks(threshold);
		return { ok: true, removed: res.removed, config };
	});

	ipcMain.handle('unisono:library:clearIgnored', async () => {
		return libraryCleanupConfig.clearIgnoredPaths();
	});

	// Playlists IPC handlers
	const computeAutoCovers = (
		playlistId: string,
		coverDataUrl: string | null
	): string[] | undefined => {
		if (coverDataUrl || playlistId === SYSTEM_PLAYLIST_ID) return undefined;
		const pts = getPlaylistTracks(playlistId);
		if (pts.length === 0) return undefined;
		const allDbTracks = getAllTracks();
		const trackMap = new Map(allDbTracks.map(t => [normalizeTrackId(t.id), t]));
		const streamingFavorites = getStreamingFavorites();
		const streamingMap = new Map(streamingFavorites.map(sf => [normalizeTrackId(sf.id), sf]));
		const covers: string[] = [];
		const seen = new Set<string>();
		for (const pt of pts) {
			const tid = normalizeTrackId(pt.trackId);
			const cov = trackMap.get(tid)?.coverDataUrl || streamingMap.get(tid)?.cover || '';
			if (cov && !seen.has(cov)) {
				seen.add(cov);
				covers.push(cov);
				if (covers.length >= 4) break;
			}
		}
		return covers.length > 0 ? covers : undefined;
	};

	ipcMain.handle('unisono:playlists:list', async () => {
		return getPlaylists().map(p => ({
			...p,
			autoCovers: computeAutoCovers(p.id, p.coverDataUrl),
		}));
	});

	ipcMain.handle('unisono:playlists:create', async (_event, name: string) => {
		const id = crypto.randomUUID();
		const now = new Date().toISOString();
		// Get current user playlists count for position
		const playlists = getPlaylists();
		const userPlaylists = playlists.filter(p => !p.isSystem);
		const playlist = {
			id,
			name,
			description: '',
			coverDataUrl: null,
			createdAt: now,
			position: userPlaylists.length,
		};
		addPlaylist(playlist);
		return playlist;
	});

	ipcMain.handle('unisono:playlists:rename', async (_event, playlistId: string, name: string) => {
		// Protect system playlist
		const playlist = getPlaylists().find(p => p.id === playlistId);
		if (playlist?.isSystem) {
			return false;
		}
		return renamePlaylistInDb(playlistId, name);
	});

	ipcMain.handle('unisono:playlists:delete', async (_event, playlistId: string) => {
		// Protect system playlist
		const playlist = getPlaylists().find(p => p.id === playlistId);
		if (playlist?.isSystem) {
			console.warn('[ipc.ts] Attempted to delete system playlist - denied');
			return false;
		}
		removePlaylist(playlistId);
		return true;
	});

	ipcMain.handle(
		'unisono:playlists:addTrack',
		async (_event, playlistId: string, track: UnifiedTrack) => {
			console.log(`[ipc.ts] addTrack called: playlistId=${playlistId}, trackId=${track.id}`);

			// Protect system playlists - cannot add via this method
			const playlist = getPlaylists().find(p => p.id === playlistId);
			if (playlist?.isSystem) {
				console.warn(
					'[ipc.ts] Cannot add track to system playlist via addTrack - use favorites:toggle'
				);
				return false;
			}

			// First, ensure the track exists in the DB (for streaming tracks)
			// Convert UnifiedTrack to Track format and upsert
			const dbTrack: Track = {
				id: track.id,
				title: track.title,
				artist: track.artists.join(', '),
				album: track.album,
				duration: track.duration,
				filePath: '', // Streaming tracks don't have local file paths
				coverDataUrl: track.cover || null,
				bitrate: null,
				addedAt: new Date().toISOString(),
				sources:
					track.sources?.map(s => ({
						providerId: s.providerId,
						trackId: s.trackId || s.providerTrackId || '',
						providerTrackId: s.providerTrackId,
						quality: s.quality,
					})) || [],
			};
			upsertTrack(dbTrack);

			// Now add to playlist
			const existingTracks = getPlaylistTracks(playlistId);
			const position = existingTracks.length;
			const playlistTrack: PlaylistTrack = {
				playlistId,
				trackId: `favorite-${track.id}`,
				position,
			};
			addPlaylistTrack(playlistTrack);
			console.log(`[ipc.ts] Successfully added track to playlist: ${playlistId}`);
			return true;
		}
	);

	ipcMain.handle(
		'unisono:playlists:removeTrack',
		async (_event, playlistId: string, trackId: string) => {
			const playlistTracks = getPlaylistTracks(playlistId);
			const targetTrackId = trackId.startsWith('favorite-') ? trackId : `favorite-${trackId}`;
			const foundTrack = playlistTracks.find(pt => pt.trackId === targetTrackId);
			if (!foundTrack) return false;

			removePlaylistTrack(playlistId, targetTrackId);
			// Reorder remaining tracks
			const remainingTrackIds = playlistTracks
				.filter(pt => pt.trackId !== targetTrackId)
				.map(pt => pt.trackId);
			reorderPlaylistTracks(playlistId, remainingTrackIds);
			return true;
		}
	);

	ipcMain.handle('unisono:playlists:getTracks', async (_event, playlistId: string) => {
		const playlistTracks = getPlaylistTracks(playlistId);

		// Get all tracks from database to resolve track IDs
		const allDbTracks = getAllTracks();
		// Bug 1 Fix: Normalize track IDs when building the map
		const trackMap = new Map(allDbTracks.map(t => [normalizeTrackId(t.id), t]));

		// Also load streaming favorites for non-local tracks
		const streamingFavorites = getStreamingFavorites();
		const streamingMap = new Map(streamingFavorites.map(sf => [normalizeTrackId(sf.id), sf]));

		const unifiedTracks: UnifiedTrack[] = [];
		const seenTrackIds = new Set<string>();
		for (const pt of playlistTracks) {
			// Bug 1 Fix: Normalize ID by removing the favorite- prefix if present
			const actualTrackId = normalizeTrackId(pt.trackId);
			if (seenTrackIds.has(actualTrackId)) continue;
			seenTrackIds.add(actualTrackId);

			// Try local track first
			const track = trackMap.get(actualTrackId);
			if (track) {
				// Check if it's a local track (has file path and local source)
				const isLocal = !!track.filePath && track.sources?.some(s => s.providerId === 'local');
				if (isLocal) {
					// Use existing sources if present, only use 'local' provider if no sources and has filePath
					const trackSources: TrackSource[] =
						track.sources && track.sources.length > 0
							? track.sources.map(toSharedSource)
							: track.filePath
								? [
										{
											providerId: 'local',
											trackId: track.id,
											quality: track.bitrate ? `${track.bitrate}kbps` : undefined,
										},
									]
								: [];
					unifiedTracks.push({
						id: track.id,
						providerId: 'local',
						title: track.title,
						artists: [track.artist],
						album: track.album ?? undefined,
						duration: track.duration,
						cover: track.coverDataUrl ?? undefined,
						sources: trackSources,
					});
					continue;
				}
				// Non-local track with sources - treat as streaming
				const trackSources: TrackSource[] =
					track.sources && track.sources.length > 0
						? track.sources.map(toSharedSource)
						: [
								{
									providerId: 'local',
									trackId: track.id,
									quality: track.bitrate ? `${track.bitrate}kbps` : undefined,
								},
							];
				unifiedTracks.push({
					id: track.id,
					providerId: normalizeProviderId(trackSources[0]?.providerId ?? ''),
					title: track.title,
					artists: [track.artist],
					album: track.album ?? undefined,
					duration: track.duration,
					cover: track.coverDataUrl ?? undefined,
					sources: trackSources,
				});
				continue;
			}

			// Try streaming favorite
			const streamingFav = streamingMap.get(actualTrackId);
			if (streamingFav) {
				const source = toSharedSource(streamingFav.source);
				unifiedTracks.push({
					id: streamingFav.id,
					providerId: normalizeProviderId(source.providerId),
					title: streamingFav.title,
					artists: streamingFav.artists,
					album: streamingFav.album,
					duration: streamingFav.duration,
					cover: streamingFav.cover,
					sources: [source],
				});
				continue;
			}

			// Bug 1 Fix: Track not found in DB or streaming favorites - log warning
			console.warn(
				`[ipc.ts] Filtering out orphaned playlist track: ${actualTrackId} in playlist ${playlistId}`
			);
		}

		return unifiedTracks;
	});

	ipcMain.handle(
		'unisono:playlists:reorderTracks',
		async (_event, playlistId: string, trackIds: string[]) => {
			reorderPlaylistTracks(playlistId, trackIds);
			return true;
		}
	);

	ipcMain.handle(
		'unisono:playlists:moveTrack',
		async (
			_event,
			trackId: string,
			_fromPlaylistId: string,
			toPlaylistId: string,
			newPosition?: number
		) => {
			// For moving to system playlist, use different logic
			if (toPlaylistId === SYSTEM_PLAYLIST_ID) {
				// Get the track from the source
				// The trackId should have favorite- prefix for system operations
				return movePlaylistTrack(trackId, _fromPlaylistId, toPlaylistId, newPosition);
			}
			return movePlaylistTrack(trackId, _fromPlaylistId, toPlaylistId, newPosition);
		}
	);

	ipcMain.handle('unisono:playlists:reorder', async (_event, playlistIds: string[]) => {
		reorderPlaylists(playlistIds);
		return true;
	});

	ipcMain.handle(
		'unisono:playlists:update',
		async (
			_event,
			playlistId: string,
			updates: { name?: string; description?: string; coverDataUrl?: string | null }
		) => {
			return updatePlaylist(playlistId, updates);
		}
	);

	ipcMain.handle('unisono:playlists:get', async (_event, playlistId: string) => {
		const playlists = getPlaylists();
		const playlist = playlists.find(p => p.id === playlistId);
		if (!playlist) return null;
		return {
			id: playlist.id,
			name: playlist.name,
			description: playlist.description,
			coverDataUrl: playlist.coverDataUrl,
			autoCovers: computeAutoCovers(playlist.id, playlist.coverDataUrl),
			createdAt: playlist.createdAt,
			isSystem: playlist.isSystem,
			position: playlist.position,
		};
	});

	// Favorites IPC handlers
	ipcMain.handle('unisono:favorites:list', async () => {
		const playlists = getPlaylists();
		const favoritesPlaylist = playlists.find(p => p.id === SYSTEM_PLAYLIST_ID);

		const allTracks: UnifiedTrack[] = [];
		if (favoritesPlaylist) {
			const playlistTracks = getPlaylistTracks(favoritesPlaylist.id);
			const allDbTracks = getAllTracks();

			// Bug 1 Fix: Normalize track IDs when building the map
			const trackMap = new Map(allDbTracks.map(t => [normalizeTrackId(t.id), t]));

			// Also check streaming favorites
			const streamingFavorites = getStreamingFavorites();
			const streamingMap = new Map(streamingFavorites.map(sf => [normalizeTrackId(sf.id), sf]));

			for (const pt of playlistTracks) {
				// Bug 1 Fix: Normalize ID by removing the favorite- prefix if present
				const actualTrackId = normalizeTrackId(pt.trackId);

				// Try to find in main DB tracks
				const track = trackMap.get(actualTrackId);
				if (track) {
					// Use existing sources if present, only use 'local' provider if no sources and has filePath
					const trackSources: TrackSource[] =
						track.sources && track.sources.length > 0
							? track.sources.map(toSharedSource)
							: track.filePath
								? [
										{
											providerId: 'local',
											trackId: track.id,
											quality: track.bitrate ? `${track.bitrate}kbps` : undefined,
										},
									]
								: [];
					allTracks.push({
						id: track.id,
						providerId: normalizeProviderId(trackSources[0]?.providerId ?? ''),
						title: track.title,
						artists: [track.artist],
						album: track.album ?? undefined,
						duration: track.duration,
						cover: track.coverDataUrl ?? undefined,
						sources: trackSources,
					});
					continue;
				}

				// Try streaming favorites
				const streamingFav = streamingMap.get(actualTrackId);
				if (streamingFav) {
					const source = toSharedSource(streamingFav.source);
					allTracks.push({
						id: streamingFav.id,
						providerId: normalizeProviderId(source.providerId),
						title: streamingFav.title,
						artists: streamingFav.artists,
						album: streamingFav.album,
						duration: streamingFav.duration,
						cover: streamingFav.cover,
						sources: [source],
					});
					continue;
				}
			}
		}

		// Return all tracks from favorites
		return allTracks;
	});

	ipcMain.handle(
		'unisono:favorites:toggle',
		async (_event, trackId: string, track?: UnifiedTrack) => {
			const playlists = getPlaylists();
			const favoritesPlaylist = playlists.find(p => p.id === SYSTEM_PLAYLIST_ID);

			// Bug 1 Fix: Normalize track ID by removing prefix if present
			const normalizedTrackId = normalizeTrackId(trackId);
			const targetTrackId = trackId.startsWith('favorite-') ? trackId : `favorite-${trackId}`;

			// Check if already in "Избранное" playlist
			if (favoritesPlaylist) {
				const existingTracks = getPlaylistTracks(favoritesPlaylist.id);
				if (existingTracks.some(pt => normalizeTrackId(pt.trackId) === normalizedTrackId)) {
					// Remove from "Избранное" playlist
					const existingTrackId = existingTracks.find(
						pt => normalizeTrackId(pt.trackId) === normalizedTrackId
					);
					if (existingTrackId) {
						removePlaylistTrack(favoritesPlaylist.id, existingTrackId.trackId);
					}
					// Also remove from streaming favorites if present
					removeStreamingFavorite(normalizedTrackId);
					// Reorder remaining tracks
					const remainingTrackIds = existingTracks
						.filter(pt => normalizeTrackId(pt.trackId) !== normalizedTrackId)
						.map(pt => pt.trackId);
					reorderPlaylistTracks(favoritesPlaylist.id, remainingTrackIds);
					saveDb();
					return false;
				}
			}

			// Check streaming favorites (legacy)
			if (isStreamingFavorite(normalizedTrackId)) {
				removeStreamingFavorite(normalizedTrackId);
				return false;
			}

			// Not a favorite - add to "Избранное" playlist if we have track metadata
			if (track && favoritesPlaylist) {
				// Ensure track is in DB
				const dbTrack: Track = {
					id: track.id,
					title: track.title,
					artist: track.artists.join(', '),
					album: track.album,
					duration: track.duration,
					filePath: '',
					coverDataUrl: track.cover || null,
					bitrate: null,
					addedAt: new Date().toISOString(),
					sources:
						track.sources?.map(s => ({
							providerId: s.providerId,
							trackId: s.trackId || s.providerTrackId || '',
							providerTrackId: s.providerTrackId,
							quality: s.quality,
						})) || [],
				};
				upsertTrack(dbTrack);

				const position = getPlaylistTracks(favoritesPlaylist.id).length;
				const playlistTrack: PlaylistTrack = {
					playlistId: favoritesPlaylist.id,
					trackId: targetTrackId,
					position,
				};
				addPlaylistTrack(playlistTrack);
				// Also add to streaming favorites for consistency
				const now = new Date().toISOString();
				addStreamingFavorite({
					id: track.id,
					title: track.title,
					artists: track.artists,
					album: track.album,
					duration: track.duration,
					cover: track.cover,
					source: track.sources?.[0] || { providerId: 'unknown', trackId: track.id },
					addedAt: now,
				});
				saveDb();
				return true;
			}

			// No track metadata provided - add to streaming favorites
			if (track) {
				const now = new Date().toISOString();
				addStreamingFavorite({
					id: track.id,
					title: track.title,
					artists: track.artists,
					album: track.album,
					duration: track.duration,
					cover: track.cover,
					source: track.sources?.[0] || { providerId: 'unknown', trackId: track.id },
					addedAt: now,
				});
				return true;
			}

			// No track metadata provided - cannot add
			return false;
		}
	);

	ipcMain.handle(
		'unisono:favorites:addStreaming',
		async (
			_event,
			favorite: {
				id: string;
				title: string;
				artists: string[];
				album?: string;
				duration: number;
				cover?: string;
				source: {
					providerId: string;
					trackId?: string;
					providerTrackId?: string;
					quality?: string;
				};
			}
		) => {
			if (!favorite || !favorite.id) return false;

			const favoriteSource = toSharedSource(favorite.source);

			// Check if already a streaming favorite
			if (isStreamingFavorite(favorite.id)) {
				removeStreamingFavorite(favorite.id);
				return false;
			}

			// Add to DB as a streaming track (with empty filePath)
			const dbTrack: Track = {
				id: favorite.id,
				title: favorite.title,
				artist: favorite.artists.join(', '),
				album: favorite.album,
				duration: favorite.duration,
				filePath: '', // Streaming tracks don't have local file paths
				coverDataUrl: favorite.cover || null,
				bitrate: null,
				addedAt: new Date().toISOString(),
				sources: [favoriteSource],
			};
			upsertTrack(dbTrack);

			// Add to streaming favorites
			const now = new Date().toISOString();
			addStreamingFavorite({
				id: favorite.id,
				title: favorite.title,
				artists: favorite.artists,
				album: favorite.album,
				duration: favorite.duration,
				cover: favorite.cover,
				source: favoriteSource,
				addedAt: now,
			});

			// Also add to system playlist
			const playlists = getPlaylists();
			const favoritesPlaylist = playlists.find(p => p.id === SYSTEM_PLAYLIST_ID);
			if (favoritesPlaylist) {
				const position = getPlaylistTracks(favoritesPlaylist.id).length;
				const playlistTrack: PlaylistTrack = {
					playlistId: favoritesPlaylist.id,
					trackId: `favorite-${favorite.id}`,
					position,
				};
				addPlaylistTrack(playlistTrack);
			}

			saveDb();
			return true;
		}
	);

	ipcMain.handle('unisono:favorites:isFavorite', async (_event, trackId: string) => {
		const playlists = getPlaylists();
		const favoritesPlaylist = playlists.find(p => p.id === SYSTEM_PLAYLIST_ID);

		if (favoritesPlaylist) {
			const existingTracks = getPlaylistTracks(favoritesPlaylist.id);
			const normalizedTrackId = normalizeTrackId(trackId);

			// Check local playlist
			if (existingTracks.some(pt => normalizeTrackId(pt.trackId) === normalizedTrackId)) {
				return true;
			}
		}

		// Check streaming favorites
		if (isStreamingFavorite(normalizeTrackId(trackId))) {
			return true;
		}

		return false;
	});

	// Lyrics IPC handler
	ipcMain.handle('unisono:lyrics:get', async (_event, artist: string, title: string) => {
		try {
			const lyrics = await fetchLyrics(artist, title);
			const { loadLyricsOffset } = await import('../providers/LyricsProvider');
			const offset = loadLyricsOffset(artist, title);
			return { ...lyrics, offsetMs: offset };
		} catch (error) {
			console.error('Failed to fetch lyrics:', error);
			return { error: 'Failed to fetch lyrics' };
		}
	});

	// Lyrics offset handler
	ipcMain.handle(
		'unisono:lyrics:setOffset',
		async (_event, artist: string, title: string, offsetMs: number) => {
			try {
				const { saveLyricsOffset } = await import('../providers/LyricsProvider');
				saveLyricsOffset(artist, title, offsetMs);
				return { ok: true };
			} catch (error) {
				console.error('Failed to save lyrics offset:', error);
				return { ok: false, error: error instanceof Error ? error.message : String(error) };
			}
		}
	);

	ipcMain.handle('unisono:lyrics:getOffset', async (_event, artist: string, title: string) => {
		try {
			const { loadLyricsOffset } = await import('../providers/LyricsProvider');
			return loadLyricsOffset(artist, title);
		} catch (error) {
			console.error('Failed to load lyrics offset:', error);
			return 0;
		}
	});

	ipcMain.handle('unisono:lyrics:searchCandidates', async (_event, query: string) => {
		try {
			return await searchLyricsCandidates(query);
		} catch (error) {
			console.error('Failed to search lyrics candidates:', error);
			return [];
		}
	});

	ipcMain.handle(
		'unisono:lyrics:selectCandidate',
		async (_event, candidate: ManualLyricsCandidate, targetArtist: string, targetTitle: string) => {
			try {
				return await resolveAndCacheLyricsCandidate(candidate, targetArtist, targetTitle);
			} catch (error) {
				console.error('Failed to select lyrics candidate:', error);
				return { error: 'Не удалось загрузить текст', offsetMs: 0 };
			}
		}
	);

	ipcMain.handle('unisono:lyrics:searchByText', async (_event, snippet: string) => {
		try {
			const matches = await searchTracksByLyrics(snippet);
			if (matches.length === 0) return [];
			const registry = getProviderRegistry();
			const resolved = await Promise.all(
				matches.map(async match => {
					try {
						const found = await registry.searchAll(`${match.artist} ${match.title}`);
						return { ...match, track: found[0] };
					} catch {
						return match;
					}
				})
			);
			return resolved;
		} catch (error) {
			console.error('Failed to search tracks by lyrics:', error);
			return [];
		}
	});

	ipcMain.handle(
		'unisono:lyrics:translate',
		async (_event, lines: string[], targetLang?: 'ru' | 'uk' | 'en') => {
			try {
				return await translateAndRomanizeLyrics(lines, targetLang ?? 'ru');
			} catch (error) {
				console.error('Failed to translate/romanize lyrics:', error);
				return { detectedLang: 'auto', translations: [], romanizations: [] };
			}
		}
	);
}

function getMimeType(filePath: string): string {
	const ext = filePath.split('.').pop()?.toLowerCase() || '';
	const mimeTypes: Record<string, string> = {
		'.mp3': 'audio/mpeg',
		'.flac': 'audio/flac',
		'.wav': 'audio/wav',
		'.ogg': 'audio/ogg',
		'.m4a': 'audio/mp4',
		'.opus': 'audio/opus',
		'.aac': 'audio/aac',
		'.wma': 'audio/wma',
	};
	return mimeTypes[ext] || 'application/octet-stream';
}

function resolveLocalMediaPath(rawUrl: string): string | null {
	try {
		const parsed = new URL(rawUrl);
		const queryPath = parsed.searchParams.get('path');
		if (queryPath && queryPath.trim().length > 0) {
			return path.normalize(queryPath.trim());
		}

		// Legacy fallback: unisono-media://G:/dir/file.wav or unisono-media:///G:/dir/file.wav
		let rawPath = decodeURIComponent(parsed.pathname || '');
		const host = decodeURIComponent(parsed.hostname || '');

		if (host && host.toLowerCase() !== 'local') {
			if (/^[a-zA-Z]$/.test(host)) {
				rawPath = `${host.toUpperCase()}:${rawPath}`;
			} else if (/^[a-zA-Z]:$/.test(host)) {
				rawPath = `${host}${rawPath}`;
			} else {
				rawPath = `${host}${rawPath}`;
			}
		} else if (/^\/[a-zA-Z]:/.test(rawPath)) {
			rawPath = rawPath.slice(1);
		} else if (rawPath.startsWith('/') && process.platform === 'win32') {
			rawPath = rawPath.slice(1);
		}

		return rawPath ? path.normalize(rawPath) : null;
	} catch {
		return null;
	}
}

function nodeReadStreamToWebStream(
	nodeStream: import('fs').ReadStream
): ReadableStream<Uint8Array> {
	return new ReadableStream<Uint8Array>({
		start(controller) {
			nodeStream.on('data', (chunk: string | Buffer) => {
				try {
					const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
					controller.enqueue(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
				} catch {
					nodeStream.destroy();
				}
			});
			nodeStream.on('end', () => {
				try {
					controller.close();
				} catch {
					// Already closed
				}
			});
			nodeStream.on('error', err => {
				try {
					controller.error(err);
				} catch {
					// Already errored/closed
				}
			});
		},
		cancel() {
			nodeStream.destroy();
		},
	});
}

export function setupMediaProtocol(): void {
	const handler = async (request: Request): Promise<Response> => {
		const decodedPath = resolveLocalMediaPath(request.url);
		if (!decodedPath) {
			return new Response('Not Found', { status: 404 });
		}

		try {
			const fs = await import('fs');
			let stat: import('fs').Stats;
			try {
				stat = await fs.promises.stat(decodedPath);
			} catch {
				return new Response('File not found', { status: 404 });
			}
			if (!stat.isFile()) {
				return new Response('Not Found', { status: 404 });
			}

			const totalSize = stat.size;
			const mimeType = getMimeType(decodedPath);
			const baseHeaders: Record<string, string> = {
				'Content-Type': mimeType,
				'Accept-Ranges': 'bytes',
				'Access-Control-Allow-Origin': '*',
				'Cache-Control': 'no-cache',
			};

			const rangeHeader = request.headers.get('Range') || request.headers.get('range');
			if (rangeHeader) {
				const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
				if (!match || (!match[1] && !match[2])) {
					return new Response('Range Not Satisfiable', {
						status: 416,
						headers: { ...baseHeaders, 'Content-Range': `bytes */${totalSize}` },
					});
				}

				let start: number;
				let end: number;
				if (!match[1] && match[2]) {
					const suffix = parseInt(match[2], 10);
					start = Math.max(0, totalSize - suffix);
					end = totalSize - 1;
				} else {
					start = parseInt(match[1], 10);
					end = match[2] ? Math.min(parseInt(match[2], 10), totalSize - 1) : totalSize - 1;
				}

				if (
					!Number.isFinite(start) ||
					!Number.isFinite(end) ||
					start < 0 ||
					start >= totalSize ||
					start > end
				) {
					return new Response('Range Not Satisfiable', {
						status: 416,
						headers: { ...baseHeaders, 'Content-Range': `bytes */${totalSize}` },
					});
				}

				const chunkSize = end - start + 1;
				const headers = new Headers({
					...baseHeaders,
					'Content-Range': `bytes ${start}-${end}/${totalSize}`,
					'Content-Length': String(chunkSize),
				});

				if (request.method === 'HEAD') {
					return new Response(null, { status: 206, headers });
				}

				const stream = fs.createReadStream(decodedPath, { start, end });
				return new Response(nodeReadStreamToWebStream(stream), { status: 206, headers });
			}

			const headers = new Headers({
				...baseHeaders,
				'Content-Length': String(totalSize),
			});
			if (request.method === 'HEAD') {
				return new Response(null, { status: 200, headers });
			}

			const stream = fs.createReadStream(decodedPath);
			return new Response(nodeReadStreamToWebStream(stream), { status: 200, headers });
		} catch (error) {
			console.error('Media protocol error:', error);
			return new Response('Internal server error', { status: 500 });
		}
	};

	session.defaultSession.protocol.handle('unisono-media', handler);
	const defaultPart = session.fromPartition('default');
	if (defaultPart !== session.defaultSession) {
		defaultPart.protocol.handle('unisono-media', handler);
	}
}

export function closeLibrary(): void {
	closeDb();
}
