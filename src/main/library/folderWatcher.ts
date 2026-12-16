import fs from 'fs';
import path from 'path';
import { app } from 'electron';
import {
	getFolders,
	isSupportedAudioFile,
	normalizeFsPath,
	syncFolderIncremental,
} from './scanner';

export interface WatchFoldersUpdateEvent {
	folderPath: string;
	added: number;
	removed: number;
	timestamp: number;
}

export interface WatchFoldersStatus {
	enabled: boolean;
	watchedFolders: string[];
	lastEventAt: number | null;
}

type UpdateListener = (event: WatchFoldersUpdateEvent) => void;

const DEBOUNCE_MS = 1400;
const PERIODIC_SWEEP_MS = 60_000;

interface WatchConfigFile {
	enabled: boolean;
}

class FolderWatcherService {
	private enabled: boolean = true;
	private configLoaded: boolean = false;
	private watchers: Map<string, { folderPath: string; watcher: fs.FSWatcher }> = new Map();
	private debounceTimers: Map<string, NodeJS.Timeout> = new Map();
	private syncInFlight: Set<string> = new Set();
	private sweepTimer: NodeJS.Timeout | null = null;
	private lastEventAt: number | null = null;
	private listeners: Set<UpdateListener> = new Set();

	private getConfigPath(): string {
		return path.join(app.getPath('userData'), 'watch-folders-config.json');
	}

	private loadConfig(): void {
		if (this.configLoaded) return;
		this.configLoaded = true;
		try {
			const cfgPath = this.getConfigPath();
			if (fs.existsSync(cfgPath)) {
				const raw = fs.readFileSync(cfgPath, 'utf-8');
				const parsed = JSON.parse(raw) as Partial<WatchConfigFile>;
				if (typeof parsed.enabled === 'boolean') {
					this.enabled = parsed.enabled;
				}
			}
		} catch (err) {
			console.warn('[FolderWatcher] Failed to read config, using default enabled=true:', err);
			this.enabled = true;
		}
	}

	private saveConfig(): void {
		try {
			const cfgPath = this.getConfigPath();
			fs.writeFileSync(cfgPath, JSON.stringify({ enabled: this.enabled }, null, 2), 'utf-8');
		} catch (err) {
			console.warn('[FolderWatcher] Failed to save config:', err);
		}
	}

	public onUpdate(listener: UpdateListener): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	private emitUpdate(event: WatchFoldersUpdateEvent): void {
		this.lastEventAt = event.timestamp;
		for (const listener of this.listeners) {
			try {
				listener(event);
			} catch (err) {
				console.warn('[FolderWatcher] Listener error:', err);
			}
		}
	}

	public start(): void {
		this.loadConfig();
		if (!this.enabled) return;
		this.refreshWatchers();
		this.ensureSweepTimer();
		// Non-blocking initial sync to catch files added while app was closed
		void this.syncAllFolders();
	}

	public stop(): void {
		if (this.sweepTimer) {
			clearInterval(this.sweepTimer);
			this.sweepTimer = null;
		}
		for (const timer of this.debounceTimers.values()) {
			clearTimeout(timer);
		}
		this.debounceTimers.clear();
		for (const entry of this.watchers.values()) {
			try {
				entry.watcher.close();
			} catch {
				// Ignore close errors
			}
		}
		this.watchers.clear();
	}

	public getStatus(): WatchFoldersStatus {
		this.loadConfig();
		return {
			enabled: this.enabled,
			watchedFolders: Array.from(this.watchers.values()).map(v => v.folderPath),
			lastEventAt: this.lastEventAt,
		};
	}

	public setEnabled(enabled: boolean): WatchFoldersStatus {
		this.loadConfig();
		this.enabled = Boolean(enabled);
		this.saveConfig();
		if (this.enabled) {
			this.refreshWatchers();
			this.ensureSweepTimer();
			void this.syncAllFolders();
		} else {
			this.stop();
		}
		return this.getStatus();
	}

	public refreshWatchers(): void {
		this.loadConfig();
		if (!this.enabled) {
			this.stop();
			return;
		}

		const folders = getFolders();
		const targetMap = new Map<string, string>();
		for (const folder of folders) {
			if (folder.path && fs.existsSync(folder.path)) {
				targetMap.set(normalizeFsPath(folder.path), folder.path);
			}
		}

		// Close removed watchers
		for (const [key, entry] of this.watchers.entries()) {
			if (!targetMap.has(key)) {
				try {
					entry.watcher.close();
				} catch {
					// Ignore
				}
				this.watchers.delete(key);
				const pending = this.debounceTimers.get(key);
				if (pending) {
					clearTimeout(pending);
					this.debounceTimers.delete(key);
				}
			}
		}

		// Open new watchers
		for (const [key, folderPath] of targetMap.entries()) {
			if (this.watchers.has(key)) continue;
			const watcher = this.createWatcher(key, folderPath);
			if (watcher) {
				this.watchers.set(key, { folderPath, watcher });
			}
		}
	}

	private createWatcher(key: string, folderPath: string): fs.FSWatcher | null {
		const handleEvent = (_eventType: string, filename: string | Buffer | null): void => {
			if (!this.enabled) return;
			if (filename) {
				const nameStr = filename.toString();
				const ext = path.extname(nameStr);
				// If it has a file extension that is clearly not audio (e.g. .tmp, .crdownload, .jpg), ignore
				if (ext && !isSupportedAudioFile(nameStr)) {
					return;
				}
			}
			this.scheduleSync(key, folderPath);
		};

		try {
			const watcher = fs.watch(folderPath, { recursive: true }, handleEvent);
			watcher.on('error', err => {
				console.warn(`[FolderWatcher] Watcher error on ${folderPath}:`, err);
				try {
					watcher.close();
				} catch {
					// Ignore
				}
				this.watchers.delete(key);
			});
			return watcher;
		} catch {
			// Fallback to non-recursive watch on platforms/FS that reject recursive: true
			try {
				const watcher = fs.watch(folderPath, handleEvent);
				watcher.on('error', () => {
					try {
						watcher.close();
					} catch {
						// Ignore
					}
					this.watchers.delete(key);
				});
				return watcher;
			} catch (err) {
				console.warn(`[FolderWatcher] Unable to watch ${folderPath}:`, err);
				return null;
			}
		}
	}

	private scheduleSync(key: string, folderPath: string): void {
		const existing = this.debounceTimers.get(key);
		if (existing) {
			clearTimeout(existing);
		}
		const timer = setTimeout(() => {
			this.debounceTimers.delete(key);
			void this.syncSingleFolder(folderPath);
		}, DEBOUNCE_MS);
		timer.unref();
		this.debounceTimers.set(key, timer);
	}

	private ensureSweepTimer(): void {
		if (this.sweepTimer) return;
		this.sweepTimer = setInterval(() => {
			if (!this.enabled) return;
			this.refreshWatchers();
			void this.syncAllFolders();
		}, PERIODIC_SWEEP_MS);
		this.sweepTimer.unref();
	}

	public async syncSingleFolder(folderPath: string): Promise<WatchFoldersUpdateEvent | null> {
		const key = normalizeFsPath(folderPath);
		if (this.syncInFlight.has(key)) return null;
		this.syncInFlight.add(key);
		try {
			const res = await syncFolderIncremental(folderPath);
			if (res.added > 0 || res.removed > 0) {
				const event: WatchFoldersUpdateEvent = {
					folderPath,
					added: res.added,
					removed: res.removed,
					timestamp: Date.now(),
				};
				this.emitUpdate(event);
				return event;
			}
			return null;
		} catch (err) {
			console.warn(`[FolderWatcher] Incremental sync error for ${folderPath}:`, err);
			return null;
		} finally {
			this.syncInFlight.delete(key);
		}
	}

	public async syncAllFolders(): Promise<{ totalAdded: number; totalRemoved: number }> {
		const folders = getFolders();
		let totalAdded = 0;
		let totalRemoved = 0;
		for (const folder of folders) {
			if (!folder.path || !fs.existsSync(folder.path)) continue;
			const ev = await this.syncSingleFolder(folder.path);
			if (ev) {
				totalAdded += ev.added;
				totalRemoved += ev.removed;
			}
		}
		return { totalAdded, totalRemoved };
	}
}

export const folderWatcher = new FolderWatcherService();
