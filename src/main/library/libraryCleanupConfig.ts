import fs from 'fs';
import os from 'os';
import path from 'path';
import { app } from 'electron';

export interface LibraryCleanupConfigData {
	minDurationSec: number;
	ignoredPaths: string[];
}

export interface LibraryCleanupConfigPublic {
	minDurationSec: number;
	ignoredCount: number;
}

const DEFAULT_DATA: LibraryCleanupConfigData = {
	minDurationSec: 0,
	ignoredPaths: [],
};

export function normalizeCleanupPath(p: string): string {
	return path.resolve(p).toLowerCase();
}

export function clampMinDurationSec(value: number): number {
	if (!Number.isFinite(value) || value <= 0) return 0;
	return Math.min(600, Math.round(value));
}

class LibraryCleanupConfigService {
	private configPath = '';
	private initialized = false;
	private minDurationSec = 0;
	private ignoredSet = new Set<string>();

	private resolveConfigPath(): string {
		try {
			const userData = app?.getPath?.('userData');
			if (userData) {
				return path.join(userData, 'unisono-library-cleanup.json');
			}
		} catch {
			// Fallback outside Electron runtime (e.g., unit tests)
		}
		return path.join(os.tmpdir(), 'unisono-library-cleanup.json');
	}

	private ensureInit(): void {
		if (this.initialized) return;
		this.initialized = true;
		this.configPath = this.resolveConfigPath();
		this.load();
	}

	private load(): void {
		try {
			if (!fs.existsSync(this.configPath)) return;
			const raw = JSON.parse(
				fs.readFileSync(this.configPath, 'utf8')
			) as Partial<LibraryCleanupConfigData>;
			this.minDurationSec = clampMinDurationSec(Number(raw.minDurationSec ?? 0));
			this.ignoredSet.clear();
			if (Array.isArray(raw.ignoredPaths)) {
				for (const item of raw.ignoredPaths) {
					if (typeof item === 'string' && item.trim().length > 0) {
						this.ignoredSet.add(normalizeCleanupPath(item));
					}
				}
			}
		} catch {
			this.minDurationSec = DEFAULT_DATA.minDurationSec;
			this.ignoredSet.clear();
		}
	}

	private save(): void {
		try {
			const payload: LibraryCleanupConfigData = {
				minDurationSec: this.minDurationSec,
				ignoredPaths: [...this.ignoredSet],
			};
			fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
			fs.writeFileSync(this.configPath, JSON.stringify(payload, null, 2), 'utf8');
		} catch (err) {
			console.warn('[LibraryCleanup] Failed to save config:', err);
		}
	}

	public getPublicConfig(): LibraryCleanupConfigPublic {
		this.ensureInit();
		return {
			minDurationSec: this.minDurationSec,
			ignoredCount: this.ignoredSet.size,
		};
	}

	public getMinDurationSec(): number {
		this.ensureInit();
		return this.minDurationSec;
	}

	public setMinDurationSec(seconds: number): LibraryCleanupConfigPublic {
		this.ensureInit();
		this.minDurationSec = clampMinDurationSec(seconds);
		this.save();
		return this.getPublicConfig();
	}

	public isPathIgnored(filePath: string): boolean {
		this.ensureInit();
		if (!filePath || this.ignoredSet.size === 0) return false;
		return this.ignoredSet.has(normalizeCleanupPath(filePath));
	}

	public addIgnoredPaths(paths: string[]): LibraryCleanupConfigPublic {
		this.ensureInit();
		let changed = false;
		for (const p of paths) {
			if (!p || !p.trim()) continue;
			const norm = normalizeCleanupPath(p);
			if (!this.ignoredSet.has(norm)) {
				this.ignoredSet.add(norm);
				changed = true;
			}
		}
		if (changed) this.save();
		return this.getPublicConfig();
	}

	public clearIgnoredPaths(): LibraryCleanupConfigPublic {
		this.ensureInit();
		if (this.ignoredSet.size > 0) {
			this.ignoredSet.clear();
			this.save();
		}
		return this.getPublicConfig();
	}

	public resetForTests(customPath?: string): void {
		this.initialized = true;
		this.configPath = customPath || this.resolveConfigPath();
		this.minDurationSec = 0;
		this.ignoredSet.clear();
	}
}

export const libraryCleanupConfig = new LibraryCleanupConfigService();
