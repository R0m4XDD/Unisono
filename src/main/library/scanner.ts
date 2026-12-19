import { parseFile } from 'music-metadata';
import {
	addFolder as addFolderToDb,
	upsertTrack,
	removeTrack,
	getFolders as getDbFolders,
	removeFolder as removeFolderFromDb,
	searchTracks as searchTracksDb,
	getTracks as getDbTracks,
	getTrackByPath as getDbTrackByPath,
	Track,
	Folder,
} from '../db';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { libraryCleanupConfig } from './libraryCleanupConfig';

export interface DbTrack {
	id: string;
	title: string;
	artist: string;
	album: string | null | undefined;
	duration: number;
	filePath: string;
	coverDataUrl: string | null | undefined;
	bitrate: number | null | undefined;
	addedAt: string;
}

export interface ScanResult {
	tracksAdded: number;
	tracksUpdated: number;
	foldersAdded: number;
	errors: string[];
}

export interface ScanProgress {
	folder: string;
	processed: number;
	total: number;
}

export const SUPPORTED_AUDIO_EXTENSIONS = new Set([
	'.mp3',
	'.flac',
	'.wav',
	'.ogg',
	'.m4a',
	'.opus',
	'.aac',
	'.wma',
]);

export function isSupportedAudioFile(filePath: string): boolean {
	const ext = path.extname(filePath).toLowerCase();
	return SUPPORTED_AUDIO_EXTENSIONS.has(ext);
}

export function normalizeFsPath(p: string): string {
	return path.resolve(p).toLowerCase();
}

export function isPathInsideFolder(filePath: string, folderPath: string): boolean {
	const normFile = normalizeFsPath(filePath);
	const normFolder = normalizeFsPath(folderPath);
	const prefix = normFolder.endsWith(path.sep) ? normFolder : `${normFolder}${path.sep}`;
	return normFile.startsWith(prefix);
}

export function addFolder(folderPath: string): Folder {
	const existing = getDbFolders().find(
		f => normalizeFsPath(f.path) === normalizeFsPath(folderPath)
	);
	if (existing) {
		return existing;
	}
	const id = crypto.randomUUID();
	const now = new Date().toISOString();
	addFolderToDb({ id, path: folderPath, addedAt: now });
	return { id, path: folderPath, addedAt: now };
}

export function getFolders(): Folder[] {
	return getDbFolders();
}

export function removeFolder(folderPath: string): boolean {
	return removeFolderFromDb(folderPath);
}

export async function scanFolder(
	folderPath: string,
	onProgress?: (progress: ScanProgress) => void
): Promise<ScanResult> {
	const result: ScanResult = {
		tracksAdded: 0,
		tracksUpdated: 0,
		foldersAdded: 0,
		errors: [],
	};

	const fileCount = countAudioFiles(folderPath);
	let processed = 0;

	if (!fs.existsSync(folderPath)) {
		result.errors.push(`Folder does not exist: ${folderPath}`);
		return result;
	}

	const now = new Date().toISOString();

	const existingFolder = getFolders().find(f => f.path === folderPath);
	if (!existingFolder) {
		addFolder(folderPath);
		result.foldersAdded++;
	}

	const files = listAudioFiles(folderPath);

	for (const filePath of files) {
		processed++;
		if (onProgress) {
			onProgress({ folder: folderPath, processed, total: fileCount });
		}

		if (libraryCleanupConfig.isPathIgnored(filePath)) {
			continue;
		}
		try {
			const track = await parseTrack(filePath, now);
			const minDur = libraryCleanupConfig.getMinDurationSec();
			if (track && (minDur <= 0 || track.duration >= minDur)) {
				upsertTrack(track);
				result.tracksAdded++;
			}
		} catch (error) {
			result.errors.push(
				`Failed to scan ${filePath}: ${error instanceof Error ? error.message : String(error)}`
			);
		}
	}

	return result;
}

export interface IncrementalSyncResult {
	folderPath: string;
	added: number;
	removed: number;
	errors: string[];
}

export async function syncFolderIncremental(folderPath: string): Promise<IncrementalSyncResult> {
	const result: IncrementalSyncResult = {
		folderPath,
		added: 0,
		removed: 0,
		errors: [],
	};

	if (!fs.existsSync(folderPath)) {
		return result;
	}

	const diskFiles = listAudioFiles(folderPath);
	const diskPathMap = new Map<string, string>();
	for (const filePath of diskFiles) {
		diskPathMap.set(normalizeFsPath(filePath), filePath);
	}

	const dbTracks = getDbTracks().filter(
		t =>
			Boolean(t.filePath && t.filePath.trim().length > 0) &&
			isPathInsideFolder(t.filePath, folderPath)
	);
	const existingNormPaths = new Set<string>();

	for (const track of dbTracks) {
		const norm = normalizeFsPath(track.filePath);
		if (!diskPathMap.has(norm) && !fs.existsSync(track.filePath)) {
			removeTrack(track.id);
			result.removed++;
		} else {
			const needsMetaRefresh =
				isGenericTrackName(track.title) ||
				(isUnknownLocalArtist(track.artist) && !track.coverDataUrl);
			if (!needsMetaRefresh) {
				existingNormPaths.add(norm);
			}
		}
	}

	const now = new Date().toISOString();
	for (const [normPath, filePath] of diskPathMap.entries()) {
		if (existingNormPaths.has(normPath)) continue;
		if (libraryCleanupConfig.isPathIgnored(filePath)) continue;
		try {
			const stat = fs.statSync(filePath);
			// Skip zero-byte files that may still be copying
			if (!stat.isFile() || stat.size === 0) continue;
			const track = await parseTrack(filePath, now);
			const minDur = libraryCleanupConfig.getMinDurationSec();
			if (track && (minDur <= 0 || track.duration >= minDur)) {
				upsertTrack(track);
				result.added++;
			}
		} catch (error) {
			result.errors.push(
				`Failed to parse ${filePath}: ${error instanceof Error ? error.message : String(error)}`
			);
		}
	}

	return result;
}

function countAudioFiles(dir: string): number {
	if (!fs.existsSync(dir)) return 0;

	let count = 0;
	let entries: fs.Dirent[] = [];
	try {
		entries = fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		return 0;
	}

	for (const entry of entries) {
		const fullPath = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			count += countAudioFiles(fullPath);
		} else if (entry.isFile()) {
			if (isSupportedAudioFile(entry.name)) {
				count++;
			}
		}
	}

	return count;
}

function listAudioFiles(dir: string): string[] {
	if (!fs.existsSync(dir)) return [];

	const files: string[] = [];
	let entries: fs.Dirent[] = [];
	try {
		entries = fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		return [];
	}

	for (const entry of entries) {
		const fullPath = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			files.push(...listAudioFiles(fullPath));
		} else if (entry.isFile()) {
			if (isSupportedAudioFile(entry.name)) {
				files.push(fullPath);
			}
		}
	}

	return files;
}

const GENERIC_TRACK_NAME_RE =
	/^(?:audio|track|song|music|bgm|sound|output|recording|untitled|stream|preview|media|file|audio_?file|track[\s_-]*\d+|\d{1,3})$/i;

const UNKNOWN_ARTIST_RE =
	/^(?:unknown|unknown\s+artist|various\s+artists|неизвестный\s+исполнитель|без\s+исполнителя)$/i;

const COVER_CANDIDATE_NAMES = [
	'bg.png',
	'bg.jpg',
	'bg.jpeg',
	'bg.webp',
	'cover.jpg',
	'cover.jpeg',
	'cover.png',
	'cover.webp',
	'folder.jpg',
	'folder.jpeg',
	'folder.png',
	'folder.webp',
	'front.jpg',
	'front.png',
	'artwork.jpg',
	'artwork.png',
	'background.jpg',
	'background.png',
	'background.jpeg',
	'thumb.jpg',
	'thumb.png',
];

const MAX_LOCAL_COVER_BYTES = 6 * 1024 * 1024;

export function isGenericTrackName(name?: string | null): boolean {
	const trimmed = (name || '').trim();
	if (!trimmed) return true;
	return GENERIC_TRACK_NAME_RE.test(trimmed);
}

export function isUnknownLocalArtist(artist?: string | null): boolean {
	const trimmed = (artist || '').trim();
	if (!trimmed) return true;
	return UNKNOWN_ARTIST_RE.test(trimmed);
}

export function buildLocalMediaUrl(filePath: string): string {
	const normalized = filePath.replace(/\\/g, '/');
	return `unisono-media://local/?path=${encodeURIComponent(normalized)}`;
}

export function parseFolderTitleArtist(rawFolderName: string): {
	artist?: string;
	title: string;
} {
	const cleaned = rawFolderName.trim();
	if (!cleaned) return { title: '' };
	// Убираем ведущий osu!-ID (например "100101 Aiobahn & DEMONDICE - Demon's Shot")
	const withoutOsuId = cleaned.replace(/^\d{3,}\s+/, '').trim() || cleaned;
	const dashMatch = withoutOsuId.match(/^(.+?)\s+[-–—]\s+(.+)$/);
	if (dashMatch?.[1] && dashMatch?.[2]) {
		return {
			artist: dashMatch[1].trim(),
			title: dashMatch[2].trim(),
		};
	}
	return { title: withoutOsuId };
}

export function resolveLocalTrackMetadata(
	filePath: string,
	common: { title?: string; artist?: string; album?: string }
): { title: string; artist: string; album?: string } {
	const fileBase = path.basename(filePath, path.extname(filePath)).trim();
	const parentDirName = path.basename(path.dirname(filePath)).trim();

	const tagTitle = (common.title || '').trim();
	const tagArtist = (common.artist || '').trim();

	const hasRealTagTitle = !isGenericTrackName(tagTitle);
	const hasRealTagArtist = !isUnknownLocalArtist(tagArtist);

	let title = hasRealTagTitle ? tagTitle : '';
	let artist = hasRealTagArtist ? tagArtist : '';

	if (!title) {
		if (!isGenericTrackName(fileBase)) {
			const fromFile = parseFolderTitleArtist(fileBase);
			title = fromFile.title || fileBase;
			if (!artist && fromFile.artist) {
				artist = fromFile.artist;
			}
		} else if (parentDirName) {
			const fromFolder = parseFolderTitleArtist(parentDirName);
			title = fromFolder.title || parentDirName;
			if (!artist && fromFolder.artist) {
				artist = fromFolder.artist;
			}
		}
	} else if (!artist && parentDirName) {
		const fromFolder = parseFolderTitleArtist(parentDirName);
		if (fromFolder.artist) {
			artist = fromFolder.artist;
		}
	}

	if (!title) {
		title = parentDirName || fileBase || 'Untitled';
	}
	if (!artist) {
		artist = 'Unknown Artist';
	}

	return {
		title,
		artist,
		album: common.album?.trim() || undefined,
	};
}

function getImageMimeByExt(filePath: string): string {
	const ext = path.extname(filePath).toLowerCase();
	if (ext === '.png') return 'image/png';
	if (ext === '.webp') return 'image/webp';
	return 'image/jpeg';
}

function findOsuBackgroundFilename(dir: string, entries: fs.Dirent[]): string | null {
	const osuEntry = entries.find(e => e.isFile() && e.name.toLowerCase().endsWith('.osu'));
	if (!osuEntry) return null;
	try {
		const raw = fs.readFileSync(path.join(dir, osuEntry.name), 'utf8');
		const match = raw.match(/^(?:0,0,|Background,)\s*"([^"]+\.(?:png|jpe?g|webp))"/im);
		return match?.[1] ? match[1].trim() : null;
	} catch {
		return null;
	}
}

function findFolderCoverDataUrl(audioFilePath: string): string | undefined {
	const dir = path.dirname(audioFilePath);
	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		return undefined;
	}

	const lowerMap = new Map<string, string>();
	for (const entry of entries) {
		if (entry.isFile()) {
			lowerMap.set(entry.name.toLowerCase(), entry.name);
		}
	}

	let coverFileName: string | undefined;
	for (const candidate of COVER_CANDIDATE_NAMES) {
		const hit = lowerMap.get(candidate);
		if (hit) {
			coverFileName = hit;
			break;
		}
	}

	if (!coverFileName) {
		const osuBg = findOsuBackgroundFilename(dir, entries);
		if (osuBg) {
			const hit = lowerMap.get(osuBg.toLowerCase());
			if (hit) coverFileName = hit;
		}
	}

	if (!coverFileName) return undefined;

	const fullCoverPath = path.join(dir, coverFileName);
	try {
		const stat = fs.statSync(fullCoverPath);
		if (!stat.isFile() || stat.size === 0 || stat.size > MAX_LOCAL_COVER_BYTES) {
			return undefined;
		}
		const buf = fs.readFileSync(fullCoverPath);
		return bufferToDataURL(buf, getImageMimeByExt(fullCoverPath));
	} catch {
		return undefined;
	}
}

async function parseTrack(filePath: string, addedAt: string): Promise<Track | null> {
	const metadata = await parseFile(filePath);
	const common = metadata.common;
	const resolved = resolveLocalTrackMetadata(filePath, {
		title: common.title,
		artist: common.artist,
		album: common.album,
	});
	const bitrate = metadata.format?.bitrate ? Math.floor(metadata.format.bitrate) : undefined;

	const coverDataUrl =
		common.picture && common.picture.length > 0
			? bufferToDataURL(common.picture[0].data, common.picture[0].format || 'image/jpeg')
			: findFolderCoverDataUrl(filePath);

	const id = crypto.createHash('sha256').update(filePath).digest('hex');

	return {
		id,
		title: resolved.title,
		artist: resolved.artist,
		album: resolved.album,
		duration: Math.round(metadata.format?.duration || 0),
		filePath,
		coverDataUrl: coverDataUrl ?? null,
		bitrate: bitrate ?? null,
		addedAt,
		sources: [
			{
				providerId: 'local',
				trackId: id,
				quality: bitrate ? `${Math.round(bitrate / 1000)}kbps` : undefined,
			},
		],
	};
}

function bufferToDataURL(buffer: Buffer | Uint8Array, mimeType: string): string {
	const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
	return `data:${mimeType};base64,${buf.toString('base64')}`;
}

export function purgeShortTracks(minDurationSec: number): { removed: number } {
	const threshold = Math.max(0, Math.round(minDurationSec));
	if (threshold <= 0) return { removed: 0 };
	const tracks = getDbTracks().filter(t => Boolean(t.filePath && t.filePath.trim().length > 0));
	let removed = 0;
	for (const track of tracks) {
		if ((track.duration || 0) < threshold) {
			removeTrack(track.id);
			removed++;
		}
	}
	return { removed };
}

export function searchTracks(query: string): DbTrack[] {
	return searchTracksDb(query) as unknown as DbTrack[];
}

export function getAllTracks(): DbTrack[] {
	return getDbTracks() as unknown as DbTrack[];
}

export function getTrackByUrl(filePath: string): DbTrack | undefined {
	const track = getDbTrackByPath(filePath);
	return track as unknown as DbTrack | undefined;
}

// Helper to convert DbTrack to UI Track (converts db format to UI format with url/artwork)
import type { Track as UnifiedTrack } from '../../shared/types';

export function dbTrackToTrack(dbTrack: DbTrack): UnifiedTrack {
	return {
		id: dbTrack.id,
		title: dbTrack.title,
		artist: dbTrack.artist,
		album: dbTrack.album ?? undefined,
		duration: dbTrack.duration,
		url: buildLocalMediaUrl(dbTrack.filePath),
		artwork: dbTrack.coverDataUrl ?? undefined,
		bitrate: dbTrack.bitrate ?? undefined,
		sources: [
			{
				providerId: 'local',
				trackId: dbTrack.id,
				quality: dbTrack.bitrate ? `${dbTrack.bitrate}kbps` : undefined,
			},
		],
	};
}
