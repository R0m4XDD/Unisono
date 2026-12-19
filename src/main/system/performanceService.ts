import { app, BrowserWindow, ipcMain, session } from 'electron';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';

export interface PerformanceConfig {
	enabled: boolean;
	disableHardwareAcceleration: boolean;
	hibernateUiInTray: boolean;
	lowCpuPriority: boolean;
	pauseDiscordRpc: boolean;
	autoOnGame: boolean;
	autoHideToTrayOnGame: boolean;
}

export interface PerformanceConfigState extends PerformanceConfig {
	runtimeActive: boolean;
	hwAccelDisabledInProcess: boolean;
	restartRequired: boolean;
}

export interface PerformanceMetrics {
	totalRamMb: number;
	gpuRamMb: number;
	rendererRamMb: number;
	processCount: number;
	cpuPriority: 'below_normal' | 'normal';
	hwAccelDisabled: boolean;
	runtimeActive: boolean;
}

const CONFIG_PATH = path.join(os.homedir(), '.unisono-performance.json');

const DEFAULT_CONFIG: PerformanceConfig = {
	enabled: false,
	disableHardwareAcceleration: false,
	hibernateUiInTray: true,
	lowCpuPriority: true,
	pauseDiscordRpc: true,
	autoOnGame: true,
	autoHideToTrayOnGame: false,
};

let configLoaded = false;
let currentConfig: PerformanceConfig = { ...DEFAULT_CONFIG };
let hwAccelDisabledAtBoot = false;
let runtimeActive = false;
let currentPriority: 'below_normal' | 'normal' = 'normal';
let getMainWindowRef: (() => BrowserWindow | null) | null = null;
let hideToTrayRef: (() => void) | null = null;
let handlersRegistered = false;
const listeners = new Set<() => void>();

export function normalizePerformanceConfig(raw: unknown): PerformanceConfig {
	if (!raw || typeof raw !== 'object') {
		return { ...DEFAULT_CONFIG };
	}
	const rec = raw as Record<string, unknown>;
	return {
		enabled: Boolean(rec.enabled),
		disableHardwareAcceleration: Boolean(rec.disableHardwareAcceleration),
		hibernateUiInTray:
			typeof rec.hibernateUiInTray === 'boolean'
				? rec.hibernateUiInTray
				: DEFAULT_CONFIG.hibernateUiInTray,
		lowCpuPriority:
			typeof rec.lowCpuPriority === 'boolean' ? rec.lowCpuPriority : DEFAULT_CONFIG.lowCpuPriority,
		pauseDiscordRpc:
			typeof rec.pauseDiscordRpc === 'boolean'
				? rec.pauseDiscordRpc
				: DEFAULT_CONFIG.pauseDiscordRpc,
		autoOnGame: typeof rec.autoOnGame === 'boolean' ? rec.autoOnGame : DEFAULT_CONFIG.autoOnGame,
		autoHideToTrayOnGame: Boolean(rec.autoHideToTrayOnGame),
	};
}

function loadConfigFromDisk(): PerformanceConfig {
	try {
		if (!existsSync(CONFIG_PATH)) return { ...DEFAULT_CONFIG };
		const parsed = JSON.parse(readFileSync(CONFIG_PATH, 'utf-8')) as unknown;
		return normalizePerformanceConfig(parsed);
	} catch {
		return { ...DEFAULT_CONFIG };
	}
}

function saveConfigToDisk(cfg: PerformanceConfig): void {
	try {
		writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, '\t'), 'utf-8');
	} catch (err) {
		console.error('[Performance] Failed to save config:', err);
	}
}

function ensureConfigLoaded(): void {
	if (configLoaded) return;
	configLoaded = true;
	currentConfig = loadConfigFromDisk();
}

function emitChanged(): void {
	const state = getPerformanceConfigState();
	const win = getMainWindowRef?.();
	if (win && !win.isDestroyed()) {
		win.webContents.send('unisono:performance:configChange', state);
	}
	for (const cb of listeners) {
		try {
			cb();
		} catch {
			// ignore
		}
	}
}

export function onPerformanceChanged(cb: () => void): () => void {
	listeners.add(cb);
	return () => listeners.delete(cb);
}

/**
 * Must be called synchronously BEFORE app.whenReady().
 * Completely disables Chromium's GPU process when Zero-VRAM mode is enabled.
 */
export function applyEarlyPerformanceFlags(): boolean {
	ensureConfigLoaded();
	if (currentConfig.disableHardwareAcceleration) {
		try {
			app.disableHardwareAcceleration();
			app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
			app.commandLine.appendSwitch('renderer-process-limit', '1');
			hwAccelDisabledAtBoot = true;
			console.log('[Performance] Hardware acceleration disabled at boot (0 MB VRAM mode)');
		} catch (err) {
			console.warn('[Performance] Failed to disable hardware acceleration:', err);
		}
	}
	return hwAccelDisabledAtBoot;
}

function applyProcessPriority(lower: boolean): void {
	const targetPrio = lower
		? os.constants.priority.PRIORITY_BELOW_NORMAL
		: os.constants.priority.PRIORITY_NORMAL;

	const pids = new Set<number>([process.pid]);
	try {
		if (app.isReady()) {
			for (const metric of app.getAppMetrics()) {
				if (typeof metric.pid === 'number' && metric.pid > 0) {
					pids.add(metric.pid);
				}
			}
		}
	} catch {
		// ignore
	}

	for (const pid of pids) {
		try {
			os.setPriority(pid, targetPrio);
		} catch {
			// Process may have exited or denied priority change
		}
	}

	currentPriority = lower ? 'below_normal' : 'normal';
}

export async function freePerformanceMemory(): Promise<PerformanceMetrics> {
	try {
		if (app.isReady()) {
			await session.defaultSession.clearCache();
			await session.defaultSession.clearCodeCaches({});
		}
	} catch {
		// ignore
	}

	const win = getMainWindowRef?.();
	if (win && !win.isDestroyed()) {
		try {
			win.webContents.setBackgroundThrottling(true);
		} catch {
			// ignore
		}
	}

	return getPerformanceMetrics();
}

export function formatMetricsFromAppMetrics(
	metrics: ReadonlyArray<{ type?: string; memory?: { workingSetSize?: number } }>,
	opts: {
		cpuPriority: 'below_normal' | 'normal';
		hwAccelDisabled: boolean;
		runtimeActive: boolean;
	}
): PerformanceMetrics {
	let totalKb = 0;
	let gpuKb = 0;
	let rendererKb = 0;

	for (const m of metrics) {
		const ws = m.memory?.workingSetSize ?? 0;
		totalKb += ws;
		const t = (m.type ?? '').toLowerCase();
		if (t === 'gpu') gpuKb += ws;
		if (t === 'tab' || t === 'renderer') rendererKb += ws;
	}

	return {
		totalRamMb: Math.round(totalKb / 1024),
		gpuRamMb: Math.round(gpuKb / 1024),
		rendererRamMb: Math.round(rendererKb / 1024),
		processCount: metrics.length,
		cpuPriority: opts.cpuPriority,
		hwAccelDisabled: opts.hwAccelDisabled,
		runtimeActive: opts.runtimeActive,
	};
}

export function getPerformanceMetrics(): PerformanceMetrics {
	let rawMetrics: ReadonlyArray<{ type?: string; memory?: { workingSetSize?: number } }> = [];
	try {
		if (app.isReady()) {
			rawMetrics = app.getAppMetrics();
		}
	} catch {
		rawMetrics = [];
	}

	return formatMetricsFromAppMetrics(rawMetrics, {
		cpuPriority: currentPriority,
		hwAccelDisabled: hwAccelDisabledAtBoot,
		runtimeActive,
	});
}

export function isMaxPerformanceEnabled(): boolean {
	ensureConfigLoaded();
	return currentConfig.enabled;
}

export function getPerformanceConfigState(): PerformanceConfigState {
	ensureConfigLoaded();
	return {
		...currentConfig,
		runtimeActive,
		hwAccelDisabledInProcess: hwAccelDisabledAtBoot,
		restartRequired: currentConfig.disableHardwareAcceleration !== hwAccelDisabledAtBoot,
	};
}

export async function setPerformanceRuntimeActive(
	active: boolean,
	reason?: 'manual' | 'game'
): Promise<PerformanceConfigState> {
	ensureConfigLoaded();
	const nextActive = Boolean(active);
	const wasActive = runtimeActive;
	runtimeActive = nextActive;

	applyProcessPriority(nextActive && currentConfig.lowCpuPriority);

	const win = getMainWindowRef?.();
	if (win && !win.isDestroyed()) {
		try {
			win.webContents.setBackgroundThrottling(true);
		} catch {
			// ignore
		}
	}

	if (nextActive && !wasActive) {
		void freePerformanceMemory();
		if (reason === 'game' && currentConfig.autoHideToTrayOnGame) {
			hideToTrayRef?.();
		}
	}

	emitChanged();
	return getPerformanceConfigState();
}

export async function setPerformanceConfig(
	partial: Partial<PerformanceConfig>
): Promise<PerformanceConfigState> {
	ensureConfigLoaded();
	const next = normalizePerformanceConfig({ ...currentConfig, ...partial });
	currentConfig = next;
	saveConfigToDisk(next);

	if (partial.enabled !== undefined) {
		runtimeActive = next.enabled;
	}

	applyProcessPriority(runtimeActive && next.lowCpuPriority);
	if (runtimeActive) {
		void freePerformanceMemory();
	}

	emitChanged();
	return getPerformanceConfigState();
}

export function initPerformanceService(opts: {
	getMainWindow: () => BrowserWindow | null;
	hideToTray?: () => void;
}): void {
	ensureConfigLoaded();
	getMainWindowRef = opts.getMainWindow;
	hideToTrayRef = opts.hideToTray ?? null;
	runtimeActive = currentConfig.enabled;
	if (runtimeActive && currentConfig.lowCpuPriority) {
		applyProcessPriority(true);
	}
}

export function stopPerformanceService(): void {
	if (currentPriority !== 'normal') {
		applyProcessPriority(false);
	}
}

export function registerPerformanceHandlers(): void {
	if (handlersRegistered) return;
	handlersRegistered = true;

	ipcMain.handle('unisono:performance:getConfig', () => getPerformanceConfigState());
	ipcMain.handle(
		'unisono:performance:setConfig',
		async (_event, partial: Partial<PerformanceConfig>) => setPerformanceConfig(partial ?? {})
	);
	ipcMain.handle(
		'unisono:performance:setRuntimeActive',
		async (_event, active: boolean, reason?: 'manual' | 'game') =>
			setPerformanceRuntimeActive(active, reason)
	);
	ipcMain.handle('unisono:performance:getMetrics', () => getPerformanceMetrics());
	ipcMain.handle('unisono:performance:freeMemory', async () => freePerformanceMemory());
	ipcMain.handle('unisono:performance:relaunch', () => {
		app.relaunch();
		app.exit(0);
	});
}
