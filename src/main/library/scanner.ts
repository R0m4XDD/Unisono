import { parseFile } from 'music-metadata';
import {
	addFolder as addFolderToDb,
	upsertTrack,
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

const SUPPORTED_EXTENSIONS = new Set([
	'.mp3',
	'.flac',
	'.wav',
	'.ogg',
	'.m4a',
	'.opus',
	'.aac',
	'.wma',
]);

export function addFolder(folderPath: string): Folder {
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

		try {
			const track = await parseTrack(filePath, now);
			if (track) {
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

function countAudioFiles(dir: string): number {
	if (!fs.existsSync(dir)) return 0;

	let count = 0;
	const entries = fs.readdirSync(dir, { withFileTypes: true });

	for (const entry of entries) {
		const fullPath = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			count += countAudioFiles(fullPath);
		} else if (entry.isFile()) {
			const ext = path.extname(entry.name).toLowerCase();
			if (SUPPORTED_EXTENSIONS.has(ext)) {
				count++;
			}
		}
	}

	return count;
}

function listAudioFiles(dir: string): string[] {
	if (!fs.existsSync(dir)) return [];

	const files: string[] = [];
	const entries = fs.readdirSync(dir, { withFileTypes: true });

	for (const entry of entries) {
		const fullPath = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			files.push(...listAudioFiles(fullPath));
		} else if (entry.isFile()) {
			const ext = path.extname(entry.name).toLowerCase();
			if (SUPPORTED_EXTENSIONS.has(ext)) {
				files.push(fullPath);
			}
		}
	}

	return files;
}

async function parseTrack(filePath: string, addedAt: string): Promise<Track | null> {
	try {
		const metadata = await parseFile(filePath);

		const common = metadata.common;
		const title = common.title || path.basename(filePath, path.extname(filePath));
		const artist = common.artist || 'Unknown Artist';
		const album = common.album;
		const duration = Math.floor((metadata.format?.duration || 0) * 1000);
		const bitrate = metadata.format?.bitrate ? Math.floor(metadata.format.bitrate) : undefined;

		const coverDataUrl =
			common.picture && common.picture.length > 0
				? bufferToDataURL(common.picture[0].data, common.picture[0].format || 'image/jpeg')
				: undefined;

		const id = crypto.createHash('sha256').update(filePath).digest('hex');

		return {
			id,
			title,
			artist,
			album,
			duration,
			filePath,
			coverDataUrl: coverDataUrl ?? null,
			bitrate: bitrate ?? null,
			addedAt,
		};
	} catch (error) {
		throw error;
	}
}

function bufferToDataURL(buffer: Buffer | Uint8Array, mimeType: string): string {
	const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
	return `data:${mimeType};base64,${buf.toString('base64')}`;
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
		url: `unisono-media://${dbTrack.filePath}`,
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
