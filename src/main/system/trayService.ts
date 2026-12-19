import { app, BrowserWindow, ipcMain, Menu, nativeImage, Tray } from 'electron';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';
import {
	isMaxPerformanceEnabled,
	onPerformanceChanged,
	setPerformanceConfig,
} from './performanceService';

export type TrayCommand = 'toggle-play' | 'next' | 'prev';

export interface TrayConfigState {
	enabled: boolean;
	startInTray: boolean;
	openAtLogin: boolean;
	hidden: boolean;
	isPackaged: boolean;
}

export interface TrayConfigPatch {
	enabled?: boolean;
	startInTray?: boolean;
	openAtLogin?: boolean;
}

export interface TrayTrackState {
	title: string;
	artist: string;
	isPlaying: boolean;
}

interface PersistedTrayConfig {
	enabled: boolean;
	startInTray: boolean;
	openAtLogin: boolean;
}

const CONFIG_FILENAME = 'unisono-tray-config.json';

let tray: Tray | null = null;
let configLoaded = false;
let trayOnlyEnabled = false;
let startInTrayEnabled = false;
let openAtLoginEnabled = false;
let windowHiddenToTray = false;
let isAppQuitting = false;
let currentTrackState: TrayTrackState = { title: '', artist: '', isPlaying: false };
let getMainWindowRef: (() => BrowserWindow | null) | null = null;
let showWindowRef: (() => void) | null = null;
let hideWindowRef: (() => void) | null = null;
let handlersRegistered = false;
let perfTraySubscribed = false;

export function normalizeTrayConfig(raw: unknown): PersistedTrayConfig {
	if (!raw || typeof raw !== 'object') {
		return { enabled: false, startInTray: false, openAtLogin: false };
	}
	const rec = raw as Record<string, unknown>;
	return {
		enabled: Boolean(rec.enabled),
		startInTray: Boolean(rec.startInTray),
		openAtLogin: Boolean(rec.openAtLogin),
	};
}

export function hasHiddenLaunchArg(argv: readonly string[]): boolean {
	return argv.some(arg => arg === '--hidden' || arg === '--tray' || arg === '--start-in-tray');
}

export function formatTrayTrackLabel(state: TrayTrackState): string {
	const title = state.title.trim();
	const artist = state.artist.trim();
	if (!title) return 'Unisono — нет активного трека';
	const prefix = state.isPlaying ? '▶ ' : '⏸ ';
	const full = artist ? `${artist} — ${title}` : title;
	const clipped = full.length > 48 ? `${full.slice(0, 47)}…` : full;
	return `${prefix}${clipped}`;
}

export function formatTrayTooltip(state: TrayTrackState): string {
	const title = state.title.trim();
	const artist = state.artist.trim();
	if (!title) return 'Unisono';
	const status = state.isPlaying ? 'Играет' : 'Пауза';
	const full = artist ? `${artist} — ${title}` : title;
	const clipped = full.length > 80 ? `${full.slice(0, 79)}…` : full;
	return `Unisono (${status}): ${clipped}`;
}

function getConfigPath(): string {
	return path.join(app.getPath('userData'), CONFIG_FILENAME);
}

function loadConfigFromDisk(): PersistedTrayConfig {
	try {
		const filePath = getConfigPath();
		if (!existsSync(filePath)) {
			return { enabled: false, startInTray: false, openAtLogin: false };
		}
		const parsed = JSON.parse(readFileSync(filePath, 'utf-8')) as unknown;
		return normalizeTrayConfig(parsed);
	} catch {
		return { enabled: false, startInTray: false, openAtLogin: false };
	}
}

function ensureConfigLoaded(): void {
	if (configLoaded) return;
	configLoaded = true;
	const loaded = loadConfigFromDisk();
	trayOnlyEnabled = loaded.enabled;
	startInTrayEnabled = loaded.startInTray;
	openAtLoginEnabled = loaded.openAtLogin;

	if (app.isPackaged && (process.platform === 'win32' || process.platform === 'darwin')) {
		try {
			const sysLogin = app.getLoginItemSettings();
			if (typeof sysLogin?.openAtLogin === 'boolean') {
				openAtLoginEnabled = sysLogin.openAtLogin;
			}
		} catch {
			// Fallback to persisted value
		}
	}
}

function saveConfig(): void {
	const cfg: PersistedTrayConfig = {
		enabled: trayOnlyEnabled,
		startInTray: startInTrayEnabled,
		openAtLogin: openAtLoginEnabled,
	};
	try {
		writeFileSync(getConfigPath(), JSON.stringify(cfg, null, '\t'), 'utf-8');
	} catch (err) {
		console.error('[Tray] Failed to save tray config:', err);
	}
}

function syncLoginItemSettings(): void {
	if (process.platform !== 'win32' && process.platform !== 'darwin') return;
	if (!app.isPackaged) return;
	try {
		app.setLoginItemSettings({
			openAtLogin: openAtLoginEnabled,
			path: process.execPath,
			args: startInTrayEnabled ? ['--hidden'] : [],
		});
	} catch (err) {
		console.error('[Tray] Failed to update login item settings:', err);
	}
}

function resolveTrayIcon(): Electron.NativeImage {
	const candidates = [
		path.join(__dirname, '../../resources/icon.ico'),
		path.join(__dirname, '../../resources/icon.png'),
		path.join(process.resourcesPath, 'icon.ico'),
		path.join(process.resourcesPath, 'icon.png'),
	];
	for (const candidate of candidates) {
		if (existsSync(candidate)) {
			const img = nativeImage.createFromPath(candidate);
			if (!img.isEmpty()) {
				return process.platform === 'win32' ? img : img.resize({ width: 16, height: 16 });
			}
		}
	}
	return nativeImage.createEmpty();
}

function sendToRenderer(channel: string, payload: unknown): void {
	const win = getMainWindowRef?.();
	if (win && !win.isDestroyed()) {
		win.webContents.send(channel, payload);
	}
}

function rebuildTrayMenu(): void {
	if (!tray || tray.isDestroyed()) return;
	if (!perfTraySubscribed) {
		perfTraySubscribed = true;
		onPerformanceChanged(() => rebuildTrayMenu());
	}

	tray.setToolTip(formatTrayTooltip(currentTrackState));

	const menu = Menu.buildFromTemplate([
		{
			label: formatTrayTrackLabel(currentTrackState),
			enabled: false,
		},
		{ type: 'separator' },
		{
			label: windowHiddenToTray ? 'Показать Unisono' : 'Свернуть в трей',
			click: () => {
				if (windowHiddenToTray) {
					showWindowRef?.();
				} else {
					hideWindowRef?.();
				}
			},
		},
		{ type: 'separator' },
		{
			label: currentTrackState.isPlaying ? 'Пауза' : 'Воспроизвести',
			click: () => sendToRenderer('unisono:tray:command', 'toggle-play' as TrayCommand),
		},
		{
			label: 'Следующий трек',
			click: () => sendToRenderer('unisono:tray:command', 'next' as TrayCommand),
		},
		{
			label: 'Предыдущий трек',
			click: () => sendToRenderer('unisono:tray:command', 'prev' as TrayCommand),
		},
		{ type: 'separator' },
		{
			label: 'Режим Tray-Only (сворачивать при закрытии)',
			type: 'checkbox',
			checked: trayOnlyEnabled,
			click: item => {
				setTrayConfig({ enabled: item.checked });
			},
		},
		{
			label: 'Запускать сразу в трей',
			type: 'checkbox',
			checked: startInTrayEnabled,
			click: item => {
				setTrayConfig({ startInTray: item.checked });
			},
		},
		{
			label: 'Максимум производительности (игры)',
			type: 'checkbox',
			checked: isMaxPerformanceEnabled(),
			click: item => {
				void setPerformanceConfig({ enabled: item.checked });
			},
		},
		{ type: 'separator' },
		{
			label: 'Выйти из Unisono',
			click: () => {
				quitFromTray();
			},
		},
	]);

	tray.setContextMenu(menu);
}

export function shouldStartHiddenInTray(argv: readonly string[] = process.argv): boolean {
	ensureConfigLoaded();
	const hidden = startInTrayEnabled || hasHiddenLaunchArg(argv);
	if (hidden) {
		windowHiddenToTray = true;
	}
	return hidden;
}

export function getTrayConfigState(): TrayConfigState {
	ensureConfigLoaded();
	return {
		enabled: trayOnlyEnabled,
		startInTray: startInTrayEnabled,
		openAtLogin: openAtLoginEnabled,
		hidden: windowHiddenToTray,
		isPackaged: Boolean(app.isPackaged),
	};
}

export function isTrayOnlyEnabled(): boolean {
	ensureConfigLoaded();
	return trayOnlyEnabled;
}

export function isWindowHiddenToTray(): boolean {
	return windowHiddenToTray;
}

export function isAppQuittingNow(): boolean {
	return isAppQuitting;
}

export function markAppQuitting(): void {
	isAppQuitting = true;
}

export function notifyWindowHiddenState(hidden: boolean): void {
	if (windowHiddenToTray === hidden) return;
	windowHiddenToTray = hidden;
	rebuildTrayMenu();
	sendToRenderer('unisono:tray:hiddenChange', hidden);
}

export function setTrayConfig(partial: TrayConfigPatch): TrayConfigState {
	ensureConfigLoaded();
	const prevEnabled = trayOnlyEnabled;

	if (typeof partial.enabled === 'boolean') {
		trayOnlyEnabled = partial.enabled;
	}
	if (typeof partial.startInTray === 'boolean') {
		startInTrayEnabled = partial.startInTray;
	}
	if (typeof partial.openAtLogin === 'boolean') {
		openAtLoginEnabled = partial.openAtLogin;
	}

	saveConfig();
	if (typeof partial.openAtLogin === 'boolean' || typeof partial.startInTray === 'boolean') {
		syncLoginItemSettings();
	}

	if (prevEnabled && !trayOnlyEnabled && windowHiddenToTray) {
		showWindowRef?.();
	}

	rebuildTrayMenu();
	const state = getTrayConfigState();
	sendToRenderer('unisono:tray:configChanged', state);
	return state;
}

export function setTrayOnlyEnabled(enabled: boolean): TrayConfigState {
	return setTrayConfig({ enabled });
}

export function quitFromTray(): void {
	isAppQuitting = true;
	windowHiddenToTray = false;
	destroyAppTray();
	const win = getMainWindowRef?.();
	if (win && !win.isDestroyed()) {
		win.close();
	} else {
		app.quit();
	}
}

export function initAppTray(options: {
	getMainWindow: () => BrowserWindow | null;
	showWindow: () => void;
	hideWindow: () => void;
}): void {
	getMainWindowRef = options.getMainWindow;
	showWindowRef = options.showWindow;
	hideWindowRef = options.hideWindow;

	ensureConfigLoaded();
	if (openAtLoginEnabled) {
		syncLoginItemSettings();
	}

	if (tray && !tray.isDestroyed()) {
		rebuildTrayMenu();
		return;
	}

	try {
		tray = new Tray(resolveTrayIcon());
		tray.on('click', () => {
			const win = getMainWindowRef?.();
			if (!win || win.isDestroyed()) {
				showWindowRef?.();
				return;
			}
			if (windowHiddenToTray || !win.isVisible() || win.isMinimized()) {
				showWindowRef?.();
			} else if (trayOnlyEnabled) {
				hideWindowRef?.();
			} else {
				win.focus();
			}
		});
		tray.on('double-click', () => {
			showWindowRef?.();
		});
		rebuildTrayMenu();
	} catch (err) {
		console.error('[Tray] Failed to create system tray icon:', err);
	}
}

export function registerTrayHandlers(): void {
	if (handlersRegistered) return;
	handlersRegistered = true;

	ipcMain.handle('unisono:tray:getConfig', async (): Promise<TrayConfigState> => {
		return getTrayConfigState();
	});

	ipcMain.handle(
		'unisono:tray:setConfig',
		async (_event, partial: TrayConfigPatch): Promise<TrayConfigState> => {
			return setTrayConfig(partial ?? {});
		}
	);

	ipcMain.handle('unisono:tray:hideToTray', async (): Promise<{ ok: boolean }> => {
		hideWindowRef?.();
		return { ok: true };
	});

	ipcMain.handle('unisono:tray:quit', async (): Promise<{ ok: boolean }> => {
		quitFromTray();
		return { ok: true };
	});

	ipcMain.on('unisono:tray:updateState', (_event, state: Partial<TrayTrackState>) => {
		const next: TrayTrackState = {
			title: typeof state?.title === 'string' ? state.title : '',
			artist: typeof state?.artist === 'string' ? state.artist : '',
			isPlaying: Boolean(state?.isPlaying),
		};
		if (
			next.title === currentTrackState.title &&
			next.artist === currentTrackState.artist &&
			next.isPlaying === currentTrackState.isPlaying
		) {
			return;
		}
		currentTrackState = next;
		rebuildTrayMenu();
	});
}

export function destroyAppTray(): void {
	if (tray && !tray.isDestroyed()) {
		tray.destroy();
	}
	tray = null;
}
