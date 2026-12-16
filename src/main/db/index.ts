import { app } from 'electron';
import path from 'path';
import fs from 'fs';

export interface TrackSource {
	providerId: string;
	trackId: string;
	quality?: string;
	/** @deprecated Legacy persisted field; use trackId. */
	providerTrackId?: string;
}

export interface Track {
	id: string;
	title: string;
	artist: string;
	album?: string;
	duration: number;
	filePath: string;
	coverDataUrl: string | null;
	bitrate: number | null;
	addedAt: string;
	sources?: TrackSource[];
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
}

export interface PlaylistTrack {
	playlistId: string;
	trackId: string;
	position: number;
}

export interface UnifiedTrack {
	id: string;
	title: string;
	artists: string[];
	album?: string;
	duration: number;
	cover?: string;
	sources: TrackSource[];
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

interface JsonDb {
	tracks: Track[];
	folders: Folder[];
	playlists: Playlist[];
	playlistTracks: PlaylistTrack[];
}

const DB_PATH = path.join(app.getPath('userData'), 'unisono-library.json');
const TEMP_PATH = path.join(app.getPath('userData'), 'unisono-library.json.tmp');

let jsonDb: JsonDb = { tracks: [], folders: [], playlists: [], playlistTracks: [] };
let isLoaded = false;

// System playlist constants - renamed to "Избранное" (Favorites)
export const SYSTEM_PLAYLIST_ID = 'favorites';
export const SYSTEM_PLAYLIST_NAME = 'Избранное';

function isLocalTrack(track: Track): boolean {
	// A track is local if it has a filePath or a source with providerId === 'local'
	return !!track.filePath || !!track.sources?.some(s => s.providerId === 'local');
}

/**
 * Normalizes a track ID by removing the 'favorite-' prefix if present.
 * Both "3432989261" and "favorite-3432989261" normalize to "3432989261".
 */
export function normalizeTrackId(trackId: string): string {
	return trackId.replace(/^favorite-/, '');
}

function loadDb(): void {
	if (isLoaded) return;

	try {
		if (fs.existsSync(DB_PATH)) {
			const data = fs.readFileSync(DB_PATH, 'utf-8');
			jsonDb = JSON.parse(data) as JsonDb;
		}
	} catch (error) {
		console.error('Failed to load database:', error);
		jsonDb = { tracks: [], folders: [], playlists: [], playlistTracks: [] };
	}

	// Migration: add missing fields to existing playlists
	for (const playlist of jsonDb.playlists) {
		if (playlist.position === undefined || playlist.position === null) {
			playlist.position = jsonDb.playlists.indexOf(playlist);
		}
		if (playlist.description === undefined) {
			playlist.description = '';
		}
	}

	// Clean ghost local tracks - remove tracks where file no longer exists
	jsonDb.tracks = jsonDb.tracks.filter(track => {
		if (!isLocalTrack(track)) return true; // Keep non-local tracks
		return fs.existsSync(track.filePath); // Only keep local tracks with existing files
	});

	// Also clean playlistTracks that reference deleted local tracks
	const validTrackIds = new Set(jsonDb.tracks.map(t => normalizeTrackId(t.id)));
	jsonDb.playlistTracks = jsonDb.playlistTracks.filter(pt => {
		const actualTrackId = normalizeTrackId(pt.trackId);
		return validTrackIds.has(actualTrackId);
	});

	// Ensure system "Избранное" playlist exists with fixed ID and isSystem flag
	const systemPlaylistIndex = jsonDb.playlists.findIndex(p => p.id === SYSTEM_PLAYLIST_ID);
	if (systemPlaylistIndex === -1) {
		const systemPlaylist: Playlist = {
			id: SYSTEM_PLAYLIST_ID,
			name: SYSTEM_PLAYLIST_NAME,
			description: '',
			coverDataUrl: null,
			createdAt: new Date().toISOString(),
			isSystem: true,
			position: 0,
		};
		jsonDb.playlists.unshift(systemPlaylist); // Always first
	} else if (!jsonDb.playlists[systemPlaylistIndex].isSystem) {
		// Migrate existing playlist to system
		jsonDb.playlists[systemPlaylistIndex].isSystem = true;
		jsonDb.playlists[systemPlaylistIndex].name = SYSTEM_PLAYLIST_NAME;
		jsonDb.playlists[systemPlaylistIndex].position = 0;
		// Move to first position
		const [systemPlaylist] = jsonDb.playlists.splice(systemPlaylistIndex, 1);
		jsonDb.playlists.unshift(systemPlaylist);
	} else if (systemPlaylistIndex !== 0) {
		// Ensure it's first
		const [systemPlaylist] = jsonDb.playlists.splice(systemPlaylistIndex, 1);
		jsonDb.playlists.unshift(systemPlaylist);
	}

	// Legacy cleanup: remove old 'liked-tracks' playlist if exists
	const legacyIndex = jsonDb.playlists.findIndex(p => p.id === 'liked-tracks');
	if (legacyIndex !== -1) {
		// Move tracks to system playlist before removing
		const legacyTracks = jsonDb.playlistTracks.filter(pt => pt.playlistId === 'liked-tracks');
		for (const pt of legacyTracks) {
			// Check if track already exists in system playlist
			const normalizedPid = normalizeTrackId(pt.trackId);
			const exists = jsonDb.playlistTracks.some(
				pt => pt.playlistId === SYSTEM_PLAYLIST_ID && normalizeTrackId(pt.trackId) === normalizedPid
			);
			if (!exists) {
				jsonDb.playlistTracks.push({ ...pt, playlistId: SYSTEM_PLAYLIST_ID });
			}
		}
		jsonDb.playlists.splice(legacyIndex, 1);
	}

	// Legacy cleanup: remove old 'favorites' playlist if exists (different from system)
	const legacyFavIndex = jsonDb.playlists.findIndex(p => p.id === 'favorites-old');
	if (legacyFavIndex !== -1) {
		// Move tracks to system playlist before removing
		const legacyTracks = jsonDb.playlistTracks.filter(pt => pt.playlistId === 'favorites-old');
		for (const pt of legacyTracks) {
			const normalizedPid = normalizeTrackId(pt.trackId);
			const exists = jsonDb.playlistTracks.some(
				pt => pt.playlistId === SYSTEM_PLAYLIST_ID && normalizeTrackId(pt.trackId) === normalizedPid
			);
			if (!exists) {
				jsonDb.playlistTracks.push({ ...pt, playlistId: SYSTEM_PLAYLIST_ID });
			}
		}
		jsonDb.playlists.splice(legacyFavIndex, 1);
	}

	// Ensure playlist positions are correct
	for (let i = 0; i < jsonDb.playlists.length; i++) {
		if (jsonDb.playlists[i].position !== i) {
			jsonDb.playlists[i].position = i;
		}
	}

	isLoaded = true;
}

export function saveDb(): void {
	try {
		const data = JSON.stringify(jsonDb, null, 2);
		fs.writeFileSync(TEMP_PATH, data, 'utf-8');
		fs.renameSync(TEMP_PATH, DB_PATH);
	} catch (error) {
		console.error('Failed to save database:', error);
	}
}

export function getDb(): void {
	loadDb();
}

export function useJsonStorage(): boolean {
	return true;
}

export function isDbAvailable(): boolean {
	return isLoaded;
}

export function getFolders(): Folder[] {
	loadDb();
	return [...jsonDb.folders];
}

export function getTracks(): Track[] {
	loadDb();
	// Return all tracks from the database (including streaming tracks with filePath === '')
	return [...jsonDb.tracks];
}

export function getAllTracks(): Track[] {
	loadDb();
	return [...jsonDb.tracks];
}

export function searchTracks(query: string): Track[] {
	loadDb();
	const searchExpr = query.toLowerCase();
	return jsonDb.tracks
		.filter(
			track => track.sources?.some(s => s.providerId === 'local') && fs.existsSync(track.filePath)
		)
		.filter(
			t =>
				t.title.toLowerCase().includes(searchExpr) ||
				t.artist.toLowerCase().includes(searchExpr) ||
				(t.album ?? '').toLowerCase().includes(searchExpr)
		);
}

export function addFolder(folder: Folder): Folder {
	loadDb();
	const existingIndex = jsonDb.folders.findIndex(f => f.id === folder.id);
	if (existingIndex >= 0) {
		jsonDb.folders[existingIndex] = folder;
	} else {
		jsonDb.folders.push(folder);
	}
	saveDb();
	return folder;
}

export function removeFolder(folderPath: string): boolean {
	loadDb();
	const index = jsonDb.folders.findIndex(f => f.path === folderPath);
	if (index > -1) {
		jsonDb.folders.splice(index, 1);
		saveDb();
		return true;
	}
	return false;
}

export function upsertTrack(track: Track): void {
	loadDb();
	const index = jsonDb.tracks.findIndex(t => t.id === track.id);
	if (index >= 0) {
		jsonDb.tracks[index] = track;
	} else {
		jsonDb.tracks.push(track);
	}
	saveDb();
}

export function removeTrack(trackId: string): boolean {
	loadDb();
	const index = jsonDb.tracks.findIndex(t => t.id === trackId);
	if (index < 0) return false;
	jsonDb.tracks.splice(index, 1);
	// Also remove from any playlist tracks
	jsonDb.playlistTracks = jsonDb.playlistTracks.filter(pt => {
		const actualTrackId = normalizeTrackId(pt.trackId);
		return actualTrackId !== trackId;
	});
	saveDb();
	return true;
}

export function getTrackByPath(filePath: string): Track | undefined {
	loadDb();
	return jsonDb.tracks.find(t => t.filePath === filePath);
}

export function getPlaylists(): Playlist[] {
	loadDb();
	// Ensure system playlist is always first, then sort user playlists by position
	const playlists = [...jsonDb.playlists];
	const systemIndex = playlists.findIndex(p => p.id === SYSTEM_PLAYLIST_ID);
	if (systemIndex > 0) {
		const [systemPlaylist] = playlists.splice(systemIndex, 1);
		playlists.unshift(systemPlaylist);
	}
	// Sort user playlists (non-system) by position
	const userPlaylists = playlists.filter(p => !p.isSystem).sort((a, b) => a.position - b.position);
	const systemPlaylist = playlists.find(p => p.isSystem);
	return systemPlaylist ? [systemPlaylist, ...userPlaylists] : userPlaylists;
}

export function addPlaylist(playlist: Playlist): void {
	loadDb();
	// Set position to end of user playlists
	const userPlaylists = jsonDb.playlists.filter(p => !p.isSystem);
	playlist.position = userPlaylists.length;
	jsonDb.playlists.push(playlist);
	saveDb();
}

export function removePlaylist(playlistId: string): boolean {
	loadDb();
	// Protect system playlists - cannot be deleted
	const playlist = jsonDb.playlists.find(p => p.id === playlistId);
	if (playlist?.isSystem || playlistId === SYSTEM_PLAYLIST_ID) {
		console.warn('Attempted to remove system playlist - denied');
		return false;
	}
	const initialLength = jsonDb.playlists.length;
	jsonDb.playlists = jsonDb.playlists.filter(p => p.id !== playlistId && !p.isSystem);
	jsonDb.playlistTracks = jsonDb.playlistTracks.filter(pt => pt.playlistId !== playlistId);
	// Reposition remaining playlists
	const userPlaylists = jsonDb.playlists
		.filter(p => !p.isSystem)
		.sort((a, b) => a.position - b.position);
	userPlaylists.forEach((p, i) => {
		p.position = i;
	});
	saveDb();
	return jsonDb.playlists.length < initialLength;
}

export function renamePlaylist(playlistId: string, name: string): boolean {
	loadDb();
	// Protect system playlists - cannot be renamed
	const playlist = jsonDb.playlists.find(p => p.id === playlistId);
	if (playlist?.isSystem || playlistId === SYSTEM_PLAYLIST_ID) {
		console.warn('Attempted to rename system playlist - denied');
		return false;
	}
	const index = jsonDb.playlists.findIndex(p => p.id === playlistId);
	if (index < 0) return false;
	jsonDb.playlists[index].name = name;
	saveDb();
	return true;
}

export function updatePlaylist(
	playlistId: string,
	updates: { name?: string; description?: string; coverDataUrl?: string | null }
): boolean {
	loadDb();
	// Protect system playlists - cannot change name
	const playlist = jsonDb.playlists.find(p => p.id === playlistId);
	if (playlist?.isSystem || playlistId === SYSTEM_PLAYLIST_ID) {
		if (updates.name !== undefined) {
			console.warn('Attempted to rename system playlist - denied');
			return false;
		}
	}
	const index = jsonDb.playlists.findIndex(p => p.id === playlistId);
	if (index < 0) return false;
	if (updates.name !== undefined) jsonDb.playlists[index].name = updates.name;
	if (updates.description !== undefined) jsonDb.playlists[index].description = updates.description;
	if (updates.coverDataUrl !== undefined)
		jsonDb.playlists[index].coverDataUrl = updates.coverDataUrl;
	saveDb();
	return true;
}

export function getPlaylistTracks(playlistId: string): PlaylistTrack[] {
	loadDb();
	return jsonDb.playlistTracks.filter(pt => pt.playlistId === playlistId);
}

export function addPlaylistTrack(playlistTrack: PlaylistTrack): void {
	loadDb();
	const existingIndex = jsonDb.playlistTracks.findIndex(
		pt => pt.playlistId === playlistTrack.playlistId && pt.trackId === playlistTrack.trackId
	);
	if (existingIndex >= 0) {
		jsonDb.playlistTracks[existingIndex] = playlistTrack;
	} else {
		jsonDb.playlistTracks.push(playlistTrack);
	}
	saveDb();
}

export function removePlaylistTrackByPosition(playlistId: string, index: number): boolean {
	loadDb();
	const playlistTracks = jsonDb.playlistTracks.filter(pt => pt.playlistId === playlistId);
	if (index < 0 || index >= playlistTracks.length) return false;
	// Find the actual index in the full array
	const trackToRemove = playlistTracks[index];
	const actualIndex = jsonDb.playlistTracks.findIndex(
		pt => pt.playlistId === playlistId && pt.trackId === trackToRemove.trackId
	);
	if (actualIndex < 0) return false;
	jsonDb.playlistTracks.splice(actualIndex, 1);
	saveDb();
	return true;
}

export function removePlaylistTrack(playlistId: string, trackId: string): boolean {
	loadDb();
	const index = jsonDb.playlistTracks.findIndex(
		pt => pt.playlistId === playlistId && pt.trackId === trackId
	);
	if (index < 0) return false;
	jsonDb.playlistTracks.splice(index, 1);
	saveDb();
	return true;
}

export function reorderPlaylistTracks(playlistId: string, trackIds: string[]): void {
	loadDb();
	// Update positions for all tracks in the playlist
	for (let i = 0; i < trackIds.length; i++) {
		const pt = jsonDb.playlistTracks.find(
			pt => pt.playlistId === playlistId && pt.trackId === trackIds[i]
		);
		if (pt) {
			pt.position = i;
		}
	}
	saveDb();
}

export function movePlaylistTrack(
	trackId: string,
	fromPlaylistId: string,
	toPlaylistId: string,
	newPosition?: number
): boolean {
	loadDb();
	// Find the track in the source playlist (normalize ID for lookup)
	const sourceIndex = jsonDb.playlistTracks.findIndex(
		pt =>
			pt.playlistId === fromPlaylistId && normalizeTrackId(pt.trackId) === normalizeTrackId(trackId)
	);
	if (sourceIndex < 0) return false;

	const playlistTrack = jsonDb.playlistTracks[sourceIndex];

	// Remove from source playlist
	jsonDb.playlistTracks.splice(sourceIndex, 1);

	// Reposition remaining tracks in source playlist
	const sourceTracks = jsonDb.playlistTracks.filter(pt => pt.playlistId === fromPlaylistId);
	sourceTracks.forEach((pt, i) => {
		pt.position = i;
	});

	// Add to destination playlist
	const targetTracks = jsonDb.playlistTracks.filter(pt => pt.playlistId === toPlaylistId);
	const insertPosition = newPosition !== undefined ? newPosition : targetTracks.length;

	const newPlaylistTrack: PlaylistTrack = {
		...playlistTrack,
		playlistId: toPlaylistId,
		position: insertPosition,
	};
	jsonDb.playlistTracks.push(newPlaylistTrack);

	// Reposition tracks in destination playlist
	const allTargetTracks = jsonDb.playlistTracks.filter(pt => pt.playlistId === toPlaylistId);
	allTargetTracks.sort((a, b) => a.position - b.position);
	allTargetTracks.forEach((pt, i) => {
		pt.position = i;
	});

	saveDb();
	return true;
}

export function reorderPlaylists(playlistIds: string[]): void {
	loadDb();
	const systemPlaylist = jsonDb.playlists.find(p => p.isSystem);

	// Create a map for quick lookup
	const playlistMap = new Map(jsonDb.playlists.map(p => [p.id, p]));

	// Assign new positions based on the provided order
	for (let i = 0; i < playlistIds.length; i++) {
		const playlist = playlistMap.get(playlistIds[i]);
		if (playlist && !playlist.isSystem) {
			playlist.position = i;
		}
	}

	// Ensure system playlist is at position 0
	if (systemPlaylist) {
		systemPlaylist.position = 0;
	}

	saveDb();
}

export function closeDb(): void {
	isLoaded = false;
}

// Streaming favorites management - keeps separate file for backwards compatibility
const FAVORITES_PATH = path.join(app.getPath('userData'), '.unisono-streaming-favorites.json');

let streamingFavorites: StreamingFavorite[] = [];
let streamingFavoritesLoaded = false;

function loadStreamingFavorites(): void {
	if (streamingFavoritesLoaded) return;

	try {
		if (fs.existsSync(FAVORITES_PATH)) {
			const data = fs.readFileSync(FAVORITES_PATH, 'utf-8');
			streamingFavorites = JSON.parse(data) as StreamingFavorite[];
		}
	} catch (error) {
		console.error('Failed to load streaming favorites:', error);
		streamingFavorites = [];
	}
	streamingFavoritesLoaded = true;
}

function saveStreamingFavorites(): void {
	try {
		const data = JSON.stringify(streamingFavorites, null, 2);
		fs.writeFileSync(FAVORITES_PATH, data, 'utf-8');
	} catch (error) {
		console.error('Failed to save streaming favorites:', error);
	}
}

export function getStreamingFavorites(): StreamingFavorite[] {
	loadStreamingFavorites();
	// Build from current in-memory array, also sync from main DB tracks
	const result: StreamingFavorite[] = [...streamingFavorites];

	// Also check for streaming tracks in the system favorites playlist that might not be in streamingFavorites
	const favoritesTracks = getPlaylistTracks(SYSTEM_PLAYLIST_ID);
	const allTracks = getAllTracks();
	const trackMap = new Map(allTracks.map(t => [normalizeTrackId(t.id), t]));

	for (const pt of favoritesTracks) {
		const actualTrackId = normalizeTrackId(pt.trackId);
		const track = trackMap.get(actualTrackId);
		if (track && !isLocalTrack(track)) {
			// This is a streaming favorite - check if already in result
			if (!result.find(f => normalizeTrackId(f.id) === actualTrackId)) {
				const sources = track.sources || [];
				const firstSource = sources[0];
				if (firstSource) {
					result.push({
						id: track.id,
						title: track.title,
						artists: [track.artist],
						album: track.album,
						duration: track.duration,
						cover: track.coverDataUrl ?? undefined,
						source: firstSource,
						addedAt: track.addedAt,
					});
				}
			}
		}
	}
	return result;
}

export function isStreamingFavorite(trackId: string): boolean {
	loadStreamingFavorites();
	return streamingFavorites.some(f => f.id === trackId);
}

export function addStreamingFavorite(favorite: StreamingFavorite): void {
	loadStreamingFavorites();
	const existingIndex = streamingFavorites.findIndex(f => f.id === favorite.id);
	if (existingIndex >= 0) {
		streamingFavorites[existingIndex] = favorite;
	} else {
		streamingFavorites.push(favorite);
	}
	saveStreamingFavorites();
}

export function removeStreamingFavorite(trackId: string): boolean {
	loadStreamingFavorites();
	const index = streamingFavorites.findIndex(f => f.id === trackId);
	if (index < 0) return false;
	streamingFavorites.splice(index, 1);
	saveStreamingFavorites();
	return true;
}

export function getStreamingFavorite(trackId: string): StreamingFavorite | undefined {
	loadStreamingFavorites();
	return streamingFavorites.find(f => f.id === trackId);
}
