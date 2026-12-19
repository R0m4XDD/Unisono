import { app, shell } from 'electron';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import https from 'https';
import path from 'path';
import { URL } from 'url';
import { getUpstreamProxyAgent } from '../network/NetworkProxyService';

export interface AudioCacheConfig {
	enabled: boolean;
	maxSizeMb: number;
	streamingEnabled: boolean;
}

export interface AudioCacheEntry {
	key: string;
	fileName: string;
	contentType: string;
	sizeBytes: number;
	cachedAt: number;
	lastAccessedAt: number;
}

export interface AudioCacheStats {
	enabled: boolean;
	maxSizeMb: number;
	streamingEnabled: boolean;
	totalBytes: number;
	trackCount: number;
	cacheDir: string;
}

const DEFAULT_CONFIG: AudioCacheConfig = {
	enabled: true,
	maxSizeMb: 2048, // 2 GB default
	streamingEnabled: true,
};

const MAX_SINGLE_FILE_BYTES = 45 * 1024 * 1024; // 45 MB safety cap
const MIN_VALID_AUDIO_BYTES = 8 * 1024; // 8 KB minimum valid audio
const MAX_CONCURRENT_DOWNLOADS = 2;

const CHROME_UA =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const ANDROID_YT_UA = 'com.google.android.youtube/19.29.37 (Linux; U; Android 14) gzip';
const IOS_YT_UA = 'com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X)';

function hashCacheKey(rawKey: string): string {
	return crypto.createHash('sha256').update(rawKey).digest('hex').slice(0, 32);
}

function extFromContentType(contentType: string): string {
	const ct = contentType.toLowerCase();
	if (ct.includes('mpeg') || ct.includes('mp3')) return '.mp3';
	if (ct.includes('mp4') || ct.includes('m4a') || ct.includes('aac')) return '.m4a';
	if (ct.includes('webm')) return '.webm';
	if (ct.includes('ogg') || ct.includes('opus')) return '.ogg';
	if (ct.includes('flac')) return '.flac';
	if (ct.includes('wav')) return '.wav';
	return '.audio';
}

function buildDownloadHeaders(parsed: URL, minimal = false): Record<string, string> {
	const headers: Record<string, string> = { Accept: '*/*' };
	if (parsed.hostname.includes('googlevideo.com')) {
		const client = (parsed.searchParams.get('c') || '').toUpperCase();
		if (minimal) {
			headers['User-Agent'] = CHROME_UA;
		} else if (client.startsWith('ANDROID')) {
			headers['User-Agent'] = ANDROID_YT_UA;
		} else if (client.startsWith('IOS')) {
			headers['User-Agent'] = IOS_YT_UA;
		} else if (client === 'WEB_REMIX') {
			headers['User-Agent'] = CHROME_UA;
			headers['Origin'] = 'https://music.youtube.com';
			headers['Referer'] = 'https://music.youtube.com/';
		} else if (client.startsWith('WEB') || client.startsWith('TV')) {
			headers['User-Agent'] = CHROME_UA;
			headers['Origin'] = 'https://www.youtube.com';
			headers['Referer'] = 'https://www.youtube.com/';
		} else {
			headers['User-Agent'] = CHROME_UA;
		}
	} else if (parsed.hostname.includes('soundcloud.') || parsed.hostname.includes('sndcdn.com')) {
		headers['User-Agent'] = CHROME_UA;
		headers['Referer'] = 'https://soundcloud.com/';
		headers['Origin'] = 'https://soundcloud.com';
	} else {
		headers['User-Agent'] = CHROME_UA;
	}
	return headers;
}

class AudioCacheService {
	private cacheDir = '';
	private indexPath = '';
	private configPath = '';
	private initialized = false;
	private config: AudioCacheConfig = { ...DEFAULT_CONFIG };
	private entries = new Map<string, AudioCacheEntry>();
	private inFlight = new Set<string>();
	private activeDownloads = 0;

	private ensureInit(): void {
		if (this.initialized) return;
		this.initialized = true;
		this.cacheDir = path.join(app.getPath('userData'), 'unisono-audio-cache');
		this.indexPath = path.join(this.cacheDir, 'index.json');
		this.configPath = path.join(this.cacheDir, 'config.json');

		try {
			fs.mkdirSync(this.cacheDir, { recursive: true });
		} catch (err) {
			console.warn('[AudioCache] Failed to create cache dir:', err);
		}

		this.loadConfig();
		this.loadIndex();
	}

	private loadConfig(): void {
		try {
			if (fs.existsSync(this.configPath)) {
				const raw = JSON.parse(
					fs.readFileSync(this.configPath, 'utf-8')
				) as Partial<AudioCacheConfig>;
				this.config = {
					enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_CONFIG.enabled,
					maxSizeMb:
						typeof raw.maxSizeMb === 'number' && Number.isFinite(raw.maxSizeMb)
							? Math.max(256, Math.min(10240, Math.round(raw.maxSizeMb)))
							: DEFAULT_CONFIG.maxSizeMb,
					streamingEnabled:
						typeof raw.streamingEnabled === 'boolean'
							? raw.streamingEnabled
							: DEFAULT_CONFIG.streamingEnabled,
				};
			}
		} catch {
			this.config = { ...DEFAULT_CONFIG };
		}
	}

	private saveConfig(): void {
		try {
			fs.writeFileSync(this.configPath, JSON.stringify(this.config, null, 2), 'utf-8');
		} catch (err) {
			console.warn('[AudioCache] Failed to save config:', err);
		}
	}

	private loadIndex(): void {
		this.entries.clear();
		try {
			if (!fs.existsSync(this.indexPath)) return;
			const raw = JSON.parse(fs.readFileSync(this.indexPath, 'utf-8')) as AudioCacheEntry[];
			if (!Array.isArray(raw)) return;
			let dirty = false;
			for (const entry of raw) {
				if (!entry || !entry.key || !entry.fileName) continue;
				const fullPath = path.join(this.cacheDir, entry.fileName);
				// Auto-purge previously cached Deezer 30s preview clips (~465 KB) so full tracks load
				const isPoisonedDeezerPreview =
					entry.key.startsWith('deezer:') && entry.sizeBytes > 0 && entry.sizeBytes < 550 * 1024;
				if (isPoisonedDeezerPreview) {
					try {
						if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
					} catch {
						// ignore
					}
					dirty = true;
					continue;
				}
				if (fs.existsSync(fullPath)) {
					this.entries.set(entry.key, entry);
				} else {
					dirty = true;
				}
			}
			if (dirty) this.saveIndex();
		} catch {
			this.entries.clear();
		}
	}

	private saveIndex(): void {
		try {
			const list = [...this.entries.values()];
			fs.writeFileSync(this.indexPath, JSON.stringify(list), 'utf-8');
		} catch (err) {
			console.warn('[AudioCache] Failed to save index:', err);
		}
	}

	public isEnabled(): boolean {
		this.ensureInit();
		return this.config.enabled;
	}

	public isStreamingEnabled(): boolean {
		this.ensureInit();
		return this.config.streamingEnabled;
	}

	public makeKey(providerId: string, trackId: string): string {
		return `${providerId}:${trackId}`;
	}

	public getCachedFile(
		rawKey: string
	): { filePath: string; contentType: string; sizeBytes: number } | null {
		this.ensureInit();
		if (!this.config.enabled) return null;
		const entry = this.entries.get(rawKey);
		if (!entry) return null;
		const filePath = path.join(this.cacheDir, entry.fileName);
		if (!fs.existsSync(filePath)) {
			this.entries.delete(rawKey);
			this.saveIndex();
			return null;
		}
		entry.lastAccessedAt = Date.now();
		this.saveIndex();
		return {
			filePath,
			contentType: entry.contentType || 'audio/mpeg',
			sizeBytes: entry.sizeBytes,
		};
	}

	public hasKey(rawKey: string): boolean {
		this.ensureInit();
		if (!this.config.enabled) return false;
		const entry = this.entries.get(rawKey);
		if (!entry) return false;
		return fs.existsSync(path.join(this.cacheDir, entry.fileName));
	}

	public hasKeys(keys: string[]): string[] {
		this.ensureInit();
		if (!this.config.enabled) return [];
		return keys.filter(k => this.hasKey(k));
	}

	public getStats(): AudioCacheStats {
		this.ensureInit();
		let totalBytes = 0;
		for (const entry of this.entries.values()) {
			totalBytes += entry.sizeBytes;
		}
		return {
			enabled: this.config.enabled,
			maxSizeMb: this.config.maxSizeMb,
			streamingEnabled: this.config.streamingEnabled,
			totalBytes,
			trackCount: this.entries.size,
			cacheDir: this.cacheDir,
		};
	}

	public setConfig(partial: Partial<AudioCacheConfig>): AudioCacheStats {
		this.ensureInit();
		if (typeof partial.enabled === 'boolean') {
			this.config.enabled = partial.enabled;
		}
		if (typeof partial.maxSizeMb === 'number' && Number.isFinite(partial.maxSizeMb)) {
			this.config.maxSizeMb = Math.max(256, Math.min(10240, Math.round(partial.maxSizeMb)));
		}
		if (typeof partial.streamingEnabled === 'boolean') {
			this.config.streamingEnabled = partial.streamingEnabled;
		}
		this.saveConfig();
		this.evictIfNeeded();
		return this.getStats();
	}

	public deleteKey(rawKey: string): void {
		this.ensureInit();
		const entry = this.entries.get(rawKey);
		if (!entry) return;
		try {
			const fullPath = path.join(this.cacheDir, entry.fileName);
			if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
		} catch {
			// ignore unlink error
		}
		this.entries.delete(rawKey);
		this.saveIndex();
		console.warn(`[AudioCache] Purged cached entry ${rawKey}`);
	}

	public clearCache(): AudioCacheStats {
		this.ensureInit();
		for (const entry of this.entries.values()) {
			try {
				const fullPath = path.join(this.cacheDir, entry.fileName);
				if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
			} catch {
				// ignore individual unlink errors
			}
		}
		this.entries.clear();
		this.saveIndex();
		return this.getStats();
	}

	public async openFolder(): Promise<boolean> {
		this.ensureInit();
		try {
			await shell.openPath(this.cacheDir);
			return true;
		} catch {
			return false;
		}
	}

	private evictIfNeeded(): void {
		const maxBytes = this.config.maxSizeMb * 1024 * 1024;
		let totalBytes = 0;
		for (const entry of this.entries.values()) {
			totalBytes += entry.sizeBytes;
		}
		if (totalBytes <= maxBytes) return;

		const sorted = [...this.entries.values()].sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);
		for (const entry of sorted) {
			if (totalBytes <= maxBytes) break;
			try {
				const fullPath = path.join(this.cacheDir, entry.fileName);
				if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
			} catch {
				// ignore
			}
			this.entries.delete(entry.key);
			totalBytes -= entry.sizeBytes;
		}
		this.saveIndex();
	}

	public storeCompleteBuffer(rawKey: string, contentType: string, data: Buffer): boolean {
		this.ensureInit();
		if (!this.config.enabled) return false;
		if (
			!rawKey ||
			!data ||
			data.length < MIN_VALID_AUDIO_BYTES ||
			data.length > MAX_SINGLE_FILE_BYTES
		) {
			return false;
		}
		if (this.entries.has(rawKey)) return true;

		const cleanCt = (contentType || 'audio/mpeg').split(';')[0].trim().toLowerCase();
		if (
			cleanCt.includes('mpegurl') ||
			cleanCt.includes('text/html') ||
			cleanCt.includes('application/json')
		) {
			return false;
		}

		const hash = hashCacheKey(rawKey);
		const ext = extFromContentType(cleanCt);
		const finalFileName = `${hash}${ext}`;
		const tempPath = path.join(this.cacheDir, `${hash}.stream.part`);
		const finalPath = path.join(this.cacheDir, finalFileName);

		try {
			fs.writeFileSync(tempPath, data);
			fs.renameSync(tempPath, finalPath);
			const now = Date.now();
			this.entries.set(rawKey, {
				key: rawKey,
				fileName: finalFileName,
				contentType: cleanCt || 'audio/mpeg',
				sizeBytes: data.length,
				cachedAt: now,
				lastAccessedAt: now,
			});
			this.evictIfNeeded();
			this.saveIndex();
			console.log(
				`[AudioCache] Stream-cached ${rawKey} (${(data.length / 1024 / 1024).toFixed(2)} MB)`
			);
			return true;
		} catch (err) {
			try {
				if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
			} catch {
				// ignore
			}
			console.warn('[AudioCache] Failed to commit streamed buffer:', err);
			return false;
		}
	}

	public cacheStreamInBackground(rawKey: string, sourceUrl: string): void {
		this.ensureInit();
		if (!this.config.enabled) return;
		if (!sourceUrl || sourceUrl.startsWith('unisono-media://')) return;
		if (this.entries.has(rawKey) || this.inFlight.has(rawKey)) return;
		if (this.activeDownloads >= MAX_CONCURRENT_DOWNLOADS) return;

		// Unwrap local stream proxy URL if wrapped
		let remoteUrl = sourceUrl;
		try {
			const parsed = new URL(sourceUrl);
			if (
				(parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
				parsed.pathname === '/stream'
			) {
				const inner = parsed.searchParams.get('url');
				if (inner) remoteUrl = inner;
			}
		} catch {
			return;
		}

		if (!/^https?:\/\//i.test(remoteUrl)) return;
		if (remoteUrl.toLowerCase().includes('.m3u8')) return;

		this.inFlight.add(rawKey);
		this.activeDownloads += 1;

		void this.downloadToCache(rawKey, remoteUrl, 0, false).finally(() => {
			this.inFlight.delete(rawKey);
			this.activeDownloads = Math.max(0, this.activeDownloads - 1);
		});
	}

	private downloadToCache(
		rawKey: string,
		targetUrl: string,
		redirectCount: number,
		minimalHeaders: boolean
	): Promise<void> {
		return new Promise(resolve => {
			if (redirectCount > 5) {
				resolve();
				return;
			}
			let parsed: URL;
			try {
				parsed = new URL(targetUrl);
			} catch {
				resolve();
				return;
			}

			const transport = parsed.protocol === 'http:' ? http : https;
			const proxyAgent = getUpstreamProxyAgent(parsed.protocol === 'https:');
			const req = transport.request(
				{
					hostname: parsed.hostname,
					port: parsed.port || (parsed.protocol === 'http:' ? 80 : 443),
					path: parsed.pathname + parsed.search,
					method: 'GET',
					headers: buildDownloadHeaders(parsed, minimalHeaders),
					timeout: 25000,
					...(proxyAgent ? { agent: proxyAgent } : {}),
				},
				res => {
					const status = res.statusCode ?? 0;
					const location = res.headers.location;
					if (location && [301, 302, 303, 307, 308].includes(status)) {
						res.resume();
						const nextUrl = new URL(location, targetUrl).toString();
						void this.downloadToCache(rawKey, nextUrl, redirectCount + 1, minimalHeaders).then(
							resolve
						);
						return;
					}

					if (status === 403 && parsed.hostname.includes('googlevideo.com') && !minimalHeaders) {
						res.resume();
						void this.downloadToCache(rawKey, targetUrl, redirectCount, true).then(resolve);
						return;
					}

					if (status < 200 || status >= 300) {
						res.resume();
						resolve();
						return;
					}

					const contentType = String(res.headers['content-type'] || 'audio/mpeg').toLowerCase();
					if (
						contentType.includes('mpegurl') ||
						contentType.includes('text/html') ||
						contentType.includes('application/json')
					) {
						res.resume();
						resolve();
						return;
					}

					const contentLength = Number(res.headers['content-length'] || 0);
					if (contentLength > MAX_SINGLE_FILE_BYTES) {
						res.resume();
						resolve();
						return;
					}

					const hash = hashCacheKey(rawKey);
					const ext = extFromContentType(contentType);
					const finalFileName = `${hash}${ext}`;
					const tempPath = path.join(this.cacheDir, `${hash}.part`);
					const finalPath = path.join(this.cacheDir, finalFileName);

					let receivedBytes = 0;
					let aborted = false;
					const out = fs.createWriteStream(tempPath);

					const cleanupPart = (): void => {
						try {
							if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
						} catch {
							// ignore
						}
					};

					res.on('data', (chunk: Buffer) => {
						receivedBytes += chunk.length;
						if (receivedBytes > MAX_SINGLE_FILE_BYTES) {
							aborted = true;
							res.destroy();
							out.destroy();
							cleanupPart();
							resolve();
						}
					});

					res.pipe(out);

					out.on('finish', () => {
						if (aborted) return;
						const truncated = contentLength > 0 && receivedBytes < Math.floor(contentLength * 0.98);
						if (receivedBytes < MIN_VALID_AUDIO_BYTES || truncated) {
							cleanupPart();
							resolve();
							return;
						}
						try {
							fs.renameSync(tempPath, finalPath);
							const now = Date.now();
							this.entries.set(rawKey, {
								key: rawKey,
								fileName: finalFileName,
								contentType: contentType.split(';')[0].trim() || 'audio/mpeg',
								sizeBytes: receivedBytes,
								cachedAt: now,
								lastAccessedAt: now,
							});
							this.evictIfNeeded();
							this.saveIndex();
							console.log(
								`[AudioCache] Cached ${rawKey} (${(receivedBytes / 1024 / 1024).toFixed(2)} MB)`
							);
						} catch {
							cleanupPart();
						}
						resolve();
					});

					out.on('error', () => {
						aborted = true;
						cleanupPart();
						resolve();
					});

					res.on('error', () => {
						aborted = true;
						out.destroy();
						cleanupPart();
						resolve();
					});
				}
			);

			req.on('timeout', () => {
				req.destroy();
				resolve();
			});
			req.on('error', () => {
				resolve();
			});
			req.end();
		});
	}
}

export const audioCache = new AudioCacheService();
