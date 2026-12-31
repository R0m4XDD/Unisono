import { discordRpc, type DiscordPresencePayload } from './discord/rpc';
import {
	app,
	BrowserWindow,
	ipcMain,
	shell,
	screen,
	globalShortcut,
	clipboard,
	nativeImage,
	protocol,
} from 'electron';
import path from 'path';
import os from 'os';
import { readFileSync, writeFileSync } from 'fs';
import { WindowState } from '../shared/types';
import { registerLibraryHandlers, setupMediaProtocol } from './library/ipc';
import { folderWatcher } from './library/folderWatcher';
import { isDbAvailable } from './db';
import { initProviders } from './providers/ProviderRegistry';
import { startStreamProxy, stopStreamProxy } from './proxy/streamProxy';
import {
	startRemoteServer,
	stopRemoteServer,
	getRemoteServerInfo,
	regenerateRemoteToken,
	updateRemotePlayerState,
	setRemoteCommandHandler,
	type RemotePlayerState,
} from './remote/remoteServer';
import {
	configureGameWatcher,
	getGameWatcherStatus,
	setGameWatcherListener,
	stopGameWatcher,
} from './system/gameWatcher';
import {
	initAppTray,
	registerTrayHandlers,
	destroyAppTray,
	isTrayOnlyEnabled,
	isWindowHiddenToTray,
	isAppQuittingNow,
	markAppQuitting,
	notifyWindowHiddenState,
	shouldStartHiddenInTray,
} from './system/trayService';
import {
	applyEarlyPerformanceFlags,
	initPerformanceService,
	registerPerformanceHandlers,
	stopPerformanceService,
} from './system/performanceService';
import { registerUpdaterHandlers } from './updater/AppUpdaterService';
import {
	initNetworkProxy,
	registerNetworkProxyHandlers,
	stopNetworkProxy,
} from './network/NetworkProxyService';

// Register custom local media scheme with streaming + Web Audio CORS privileges before app is ready
protocol.registerSchemesAsPrivileged([
	{
		scheme: 'unisono-media',
		privileges: {
			standard: true,
			secure: true,
			supportFetchAPI: true,
			stream: true,
			bypassCSP: true,
			corsEnabled: true,
		},
	},
]);

// Enable Windows SMTC (System Media Transport Controls) for Wallpaper Engine & Windows media flyout
app.commandLine.appendSwitch('enable-features', 'HardwareMediaKeyHandling,MediaSessionService');
applyEarlyPerformanceFlags();

let mainWindow: BrowserWindow | null = null;
let miniWindow: BrowserWindow | null = null;
let hudWindow: BrowserWindow | null = null;
let gameOverlayWindow: BrowserWindow | null = null;
let gameOverlayReady = false;
let overlayHideTimer: NodeJS.Timeout | null = null;
let overlayDestroyTimer: NodeJS.Timeout | null = null;
let hudDestroyTimer: NodeJS.Timeout | null = null;
let pendingHudPayload: ShortcutHudPayload | null = null;
let hudLoadListenerAttached = false;
let lastThumbarKey: string | null = null;

// Ephemeral in-memory session partition for HUD / Game Overlay / Mini-Player.
// Isolates auxiliary renderers from mainWindow's DOMStorage so localStorage writes
// never broadcast Mojo StorageAreaObserver payloads into background windows.
const AUX_WINDOW_PARTITION = 'unisono-aux-ephemeral';
const HUD_IDLE_DESTROY_MS = 25_000;
const OVERLAY_IDLE_DESTROY_MS = 45_000;

interface TaskbarIcons {
	prev: Electron.NativeImage;
	play: Electron.NativeImage;
	pause: Electron.NativeImage;
	next: Electron.NativeImage;
}

let cachedTaskbarIcons: TaskbarIcons | null = null;

function createBitmapIcon(drawPixel: (x: number, y: number) => boolean): Electron.NativeImage {
	const size = 16;
	const buf = Buffer.alloc(size * size * 4, 0);
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			if (drawPixel(x, y)) {
				const idx = (y * size + x) * 4;
				// BGRA pure white opaque pixel
				buf[idx] = 255;
				buf[idx + 1] = 255;
				buf[idx + 2] = 255;
				buf[idx + 3] = 255;
			}
		}
	}
	return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function getTaskbarIcons(): TaskbarIcons {
	if (cachedTaskbarIcons) return cachedTaskbarIcons;

	const prev = createBitmapIcon((x, y) => {
		if (y < 3 || y > 12) return false;
		if (x >= 2 && x <= 3) return true;
		const d = Math.abs(y - 7.5);
		return x >= Math.round(4.5 + d * 1.65) && x <= 13;
	});

	const play = createBitmapIcon((x, y) => {
		if (y < 2 || y > 13) return false;
		const d = Math.abs(y - 7.5);
		return x >= 4 && x <= Math.round(13 - d * 1.45);
	});

	const pause = createBitmapIcon((x, y) => {
		if (y < 2 || y > 13) return false;
		return (x >= 3 && x <= 6) || (x >= 9 && x <= 12);
	});

	const next = createBitmapIcon((x, y) => {
		if (y < 3 || y > 12) return false;
		if (x >= 12 && x <= 13) return true;
		const d = Math.abs(y - 7.5);
		return x >= 2 && x <= Math.round(10.5 - d * 1.65);
	});

	cachedTaskbarIcons = { prev, play, pause, next };
	return cachedTaskbarIcons;
}

const windowOpacityTimers = new WeakMap<BrowserWindow, NodeJS.Timeout>();
const animatingWindowBounds = new WeakSet<BrowserWindow>();
const savedPreAnimBounds = new WeakMap<BrowserWindow, Electron.Rectangle>();

interface WindowTransitionOpts {
	fromOpacity: number;
	toOpacity: number;
	durationMs: number;
	scaleFrom?: number;
	scaleTo?: number;
	offsetYFrom?: number;
	offsetYTo?: number;
	easing?: 'out' | 'in';
	restoreBoundsAtEnd?: boolean;
}

function animateWindowTransition(win: BrowserWindow, opts: WindowTransitionOpts): Promise<void> {
	return new Promise(resolve => {
		if (win.isDestroyed()) {
			resolve();
			return;
		}
		const prev = windowOpacityTimers.get(win);
		if (prev) {
			clearInterval(prev);
			windowOpacityTimers.delete(win);
		}

		const canAnimateBounds =
			!win.isMaximized() &&
			!win.isFullScreen() &&
			(opts.scaleFrom !== undefined ||
				opts.scaleTo !== undefined ||
				opts.offsetYFrom !== undefined ||
				opts.offsetYTo !== undefined);

		const baseBounds = savedPreAnimBounds.get(win) ?? win.getBounds();
		if (canAnimateBounds) {
			savedPreAnimBounds.set(win, baseBounds);
			animatingWindowBounds.add(win);
			try {
				win.setMinimumSize(1, 1);
			} catch {
				// ignore
			}
		}

		const sFrom = opts.scaleFrom ?? 1;
		const sTo = opts.scaleTo ?? 1;
		const yFrom = opts.offsetYFrom ?? 0;
		const yTo = opts.offsetYTo ?? 0;
		const safeFrom = Math.max(0, Math.min(1, opts.fromOpacity));
		const safeTo = Math.max(0, Math.min(1, opts.toOpacity));
		const start = Date.now();

		const applyFrame = (eased: number): void => {
			const nextOpacity = safeFrom + (safeTo - safeFrom) * eased;
			win.setOpacity(nextOpacity);
			if (canAnimateBounds) {
				const scale = sFrom + (sTo - sFrom) * eased;
				const dy = yFrom + (yTo - yFrom) * eased;
				const w = Math.max(320, Math.round(baseBounds.width * scale));
				const h = Math.max(240, Math.round(baseBounds.height * scale));
				const x = Math.round(baseBounds.x + (baseBounds.width - w) / 2);
				const y = Math.round(baseBounds.y + (baseBounds.height - h) / 2 + dy);
				win.setBounds({ x, y, width: w, height: h }, false);
			}
		};

		try {
			applyFrame(0);
		} catch {
			animatingWindowBounds.delete(win);
			resolve();
			return;
		}

		const finish = (): void => {
			animatingWindowBounds.delete(win);
			if (!win.isDestroyed()) {
				try {
					if (canAnimateBounds && opts.restoreBoundsAtEnd) {
						win.setBounds(baseBounds, false);
					}
					if (canAnimateBounds) {
						win.setMinimumSize(960, 600);
					}
				} catch {
					// ignore
				}
			}
			if (opts.toOpacity >= 0.99) {
				savedPreAnimBounds.delete(win);
			}
			resolve();
		};

		const timer = setInterval(() => {
			if (win.isDestroyed()) {
				clearInterval(timer);
				windowOpacityTimers.delete(win);
				animatingWindowBounds.delete(win);
				resolve();
				return;
			}
			const elapsed = Date.now() - start;
			const t = Math.min(1, elapsed / Math.max(1, opts.durationMs));
			const eased = opts.easing === 'in' ? t * t * t : 1 - Math.pow(1 - t, 3);
			try {
				applyFrame(eased);
			} catch {
				clearInterval(timer);
				windowOpacityTimers.delete(win);
				finish();
				return;
			}
			if (t >= 1) {
				clearInterval(timer);
				windowOpacityTimers.delete(win);
				finish();
			}
		}, 16);
		windowOpacityTimers.set(win, timer);
	});
}

let hudHideTimer: NodeJS.Timeout | null = null;

interface ShortcutHudPayload {
	kind: 'play' | 'pause' | 'next' | 'prev' | 'volume' | 'like' | 'unlike' | 'mini';
	label: string;
	title?: string;
	artist?: string;
	artwork?: string;
	volume?: number;
}

function ensureHudWindow(): BrowserWindow | null {
	if (!mainWindow || mainWindow.isDestroyed()) return null;
	if (hudWindow && !hudWindow.isDestroyed()) return hudWindow;

	const wa = screen.getPrimaryDisplay().workArea;
	const width = 340;
	const height = 84;

	hudWindow = new BrowserWindow({
		width,
		height,
		x: Math.round(wa.x + (wa.width - width) / 2),
		y: wa.y + 22,
		resizable: false,
		movable: false,
		frame: false,
		transparent: true,
		alwaysOnTop: true,
		skipTaskbar: true,
		focusable: false,
		hasShadow: false,
		show: false,
		backgroundColor: '#00000000',
		webPreferences: {
			preload: path.join(__dirname, '../preload/index.cjs'),
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: true,
			backgroundThrottling: true,
			partition: AUX_WINDOW_PARTITION,
		},
	});

	hudWindow.setAlwaysOnTop(true, 'screen-saver');
	hudWindow.setIgnoreMouseEvents(true, { forward: true });

	const rawUrl = mainWindow.webContents.getURL();
	const baseUrl = rawUrl.split('#')[0].split('?')[0];
	hudLoadListenerAttached = false;
	void hudWindow.loadURL(`${baseUrl}?hud=1`);

	hudWindow.on('closed', () => {
		hudWindow = null;
		pendingHudPayload = null;
		hudLoadListenerAttached = false;
		if (hudHideTimer) {
			clearTimeout(hudHideTimer);
			hudHideTimer = null;
		}
		if (hudDestroyTimer) {
			clearTimeout(hudDestroyTimer);
			hudDestroyTimer = null;
		}
	});

	return hudWindow;
}

function showShortcutHud(payload: ShortcutHudPayload): void {
	if (hudDestroyTimer) {
		clearTimeout(hudDestroyTimer);
		hudDestroyTimer = null;
	}
	const win = ensureHudWindow();
	if (!win || win.isDestroyed()) return;

	const wa = screen.getPrimaryDisplay().workArea;
	const width = 340;
	win.setPosition(Math.round(wa.x + (wa.width - width) / 2), wa.y + 22);

	const dispatch = (nextPayload: ShortcutHudPayload): void => {
		if (win.isDestroyed()) return;
		if (hudDestroyTimer) {
			clearTimeout(hudDestroyTimer);
			hudDestroyTimer = null;
		}
		if (!win.isVisible()) {
			win.showInactive();
		}
		win.webContents.send('unisono:hud:show', nextPayload);
		if (hudHideTimer) clearTimeout(hudHideTimer);
		hudHideTimer = setTimeout(() => {
			if (hudWindow && !hudWindow.isDestroyed()) {
				hudWindow.hide();
			}
			if (hudDestroyTimer) clearTimeout(hudDestroyTimer);
			hudDestroyTimer = setTimeout(() => {
				hudDestroyTimer = null;
				if (hudWindow && !hudWindow.isDestroyed() && !hudWindow.isVisible()) {
					hudWindow.destroy();
					hudWindow = null;
				}
			}, HUD_IDLE_DESTROY_MS);
		}, 2150);
	};

	if (win.webContents.isLoadingMainFrame()) {
		pendingHudPayload = payload;
		if (!hudLoadListenerAttached) {
			hudLoadListenerAttached = true;
			win.webContents.once('did-finish-load', () => {
				hudLoadListenerAttached = false;
				const latest = pendingHudPayload;
				pendingHudPayload = null;
				if (latest) dispatch(latest);
			});
		}
	} else {
		pendingHudPayload = null;
		dispatch(payload);
	}
}

type OverlayCorner = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';

interface GameOverlayToastPayload {
	title: string;
	artist: string;
	artwork?: string;
	isPlaying: boolean;
	durationMs?: number;
	position?: OverlayCorner;
}

const GAME_OVERLAY_WIDTH = 320;
const GAME_OVERLAY_HEIGHT = 84;
const GAME_OVERLAY_MARGIN = 18;

function getGameOverlayCoords(position: OverlayCorner = 'top-right'): { x: number; y: number } {
	const wa = screen.getPrimaryDisplay().workArea;
	const x =
		position === 'top-left' || position === 'bottom-left'
			? wa.x + GAME_OVERLAY_MARGIN
			: wa.x + wa.width - GAME_OVERLAY_WIDTH - GAME_OVERLAY_MARGIN;
	const y =
		position === 'bottom-left' || position === 'bottom-right'
			? wa.y + wa.height - GAME_OVERLAY_HEIGHT - GAME_OVERLAY_MARGIN
			: wa.y + GAME_OVERLAY_MARGIN;
	return { x: Math.round(x), y: Math.round(y) };
}

function ensureGameOverlayWindow(position: OverlayCorner = 'top-right'): BrowserWindow | null {
	if (!mainWindow || mainWindow.isDestroyed()) return null;
	if (gameOverlayWindow && !gameOverlayWindow.isDestroyed()) return gameOverlayWindow;

	const { x, y } = getGameOverlayCoords(position);
	gameOverlayReady = false;

	gameOverlayWindow = new BrowserWindow({
		width: GAME_OVERLAY_WIDTH,
		height: GAME_OVERLAY_HEIGHT,
		x,
		y,
		resizable: false,
		frame: false,
		transparent: true,
		hasShadow: false,
		focusable: false,
		skipTaskbar: true,
		alwaysOnTop: true,
		show: false,
		backgroundColor: '#00000000',
		webPreferences: {
			preload: path.join(__dirname, '../preload/index.cjs'),
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: true,
			backgroundThrottling: true,
			partition: AUX_WINDOW_PARTITION,
		},
	});

	gameOverlayWindow.setAlwaysOnTop(true, 'screen-saver');
	gameOverlayWindow.setIgnoreMouseEvents(true, { forward: true });

	gameOverlayWindow.webContents.once('did-finish-load', () => {
		gameOverlayReady = true;
	});

	const rawUrl = mainWindow.webContents.getURL();
	const baseUrl = rawUrl.split('#')[0].split('?')[0];
	void gameOverlayWindow.loadURL(`${baseUrl}?overlay=1`);

	gameOverlayWindow.on('closed', () => {
		gameOverlayWindow = null;
		gameOverlayReady = false;
		if (overlayHideTimer) {
			clearTimeout(overlayHideTimer);
			overlayHideTimer = null;
		}
		if (overlayDestroyTimer) {
			clearTimeout(overlayDestroyTimer);
			overlayDestroyTimer = null;
		}
	});

	return gameOverlayWindow;
}

async function showGameOverlayToast(payload: GameOverlayToastPayload): Promise<boolean> {
	if (overlayDestroyTimer) {
		clearTimeout(overlayDestroyTimer);
		overlayDestroyTimer = null;
	}
	const win = ensureGameOverlayWindow(payload.position ?? 'top-right');
	if (!win || win.isDestroyed()) return false;

	if (!gameOverlayReady && win.webContents.isLoadingMainFrame()) {
		await new Promise<void>(resolve => {
			if (win.isDestroyed()) {
				resolve();
				return;
			}
			const timer = setTimeout(resolve, 4000);
			const finish = (): void => {
				clearTimeout(timer);
				resolve();
			};
			win.webContents.once('did-finish-load', finish);
			win.once('closed', finish);
		});
	}

	if (win.isDestroyed()) return false;

	if (overlayDestroyTimer) {
		clearTimeout(overlayDestroyTimer);
		overlayDestroyTimer = null;
	}
	const { x, y } = getGameOverlayCoords(payload.position ?? 'top-right');
	win.setPosition(x, y);
	win.webContents.send('unisono:overlay:data', payload);
	win.showInactive();

	if (overlayHideTimer) clearTimeout(overlayHideTimer);
	const hideAfterMs = (payload.durationMs ?? 3000) + 450;
	overlayHideTimer = setTimeout(() => {
		if (gameOverlayWindow && !gameOverlayWindow.isDestroyed()) {
			gameOverlayWindow.hide();
		}
		if (overlayDestroyTimer) clearTimeout(overlayDestroyTimer);
		overlayDestroyTimer = setTimeout(() => {
			overlayDestroyTimer = null;
			if (gameOverlayWindow && !gameOverlayWindow.isDestroyed() && !gameOverlayWindow.isVisible()) {
				gameOverlayWindow.destroy();
				gameOverlayWindow = null;
				gameOverlayReady = false;
			}
		}, OVERLAY_IDLE_DESTROY_MS);
	}, hideAfterMs);

	return true;
}

app.on('before-quit', () => {
	markAppQuitting();
	if (hudHideTimer) {
		clearTimeout(hudHideTimer);
		hudHideTimer = null;
	}
	if (hudDestroyTimer) {
		clearTimeout(hudDestroyTimer);
		hudDestroyTimer = null;
	}
	if (hudWindow && !hudWindow.isDestroyed()) {
		hudWindow.destroy();
		hudWindow = null;
	}
	if (overlayHideTimer) {
		clearTimeout(overlayHideTimer);
		overlayHideTimer = null;
	}
	if (overlayDestroyTimer) {
		clearTimeout(overlayDestroyTimer);
		overlayDestroyTimer = null;
	}
	if (gameOverlayWindow && !gameOverlayWindow.isDestroyed()) {
		gameOverlayWindow.destroy();
		gameOverlayWindow = null;
		gameOverlayReady = false;
	}
	stopRemoteServer();
	stopGameWatcher();
});

function toggleMiniPlayer(): { open: boolean } {
	if (miniWindow && !miniWindow.isDestroyed()) {
		miniWindow.close();
		miniWindow = null;
		return { open: false };
	}
	if (!mainWindow || mainWindow.isDestroyed()) {
		return { open: false };
	}

	const wa = screen.getPrimaryDisplay().workArea;
	const width = 340;
	const height = 112;

	miniWindow = new BrowserWindow({
		width,
		height,
		x: wa.x + wa.width - width - 20,
		y: wa.y + wa.height - height - 20,
		resizable: false,
		frame: false,
		transparent: true,
		hasShadow: false,
		alwaysOnTop: true,
		skipTaskbar: true,
		backgroundColor: '#00000000',
		webPreferences: {
			preload: path.join(__dirname, '../preload/index.cjs'),
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: true,
			backgroundThrottling: true,
			partition: AUX_WINDOW_PARTITION,
		},
	});

	miniWindow.setAlwaysOnTop(true, 'floating');
	const rawUrl = mainWindow.webContents.getURL();
	const baseUrl = rawUrl.split('#')[0].split('?')[0];
	void miniWindow.loadURL(`${baseUrl}?mini=1`);

	miniWindow.on('closed', () => {
		miniWindow = null;
	});

	return { open: true };
}

// Global error handler to prevent main process crash
process.on('uncaughtException', error => {
	console.error('Uncaught Exception in main process:', error);
	// Try to notify renderer if window exists
	if (mainWindow && !mainWindow.isDestroyed()) {
		mainWindow.webContents.send('unisono:error', {
			message: 'Unexpected error occurred',
			detail: error.message,
		});
	}
});

process.on('unhandledRejection', (reason, promise) => {
	console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

// Register media key shortcuts
function registerMediaShortcuts(): void {
	const sendCmd = (action: string): void => {
		const win = mainWindow;
		if (win && !win.isDestroyed()) {
			win.webContents.send('unisono:shortcut:command', action);
		}
	};

	const bindings: Array<[string, string]> = [
		['MediaPlayPause', 'play-pause'],
		['Alt+P', 'play-pause'],
		['MediaNextTrack', 'next'],
		['Alt+]', 'next'],
		['MediaPreviousTrack', 'prev'],
		['Alt+[', 'prev'],
		['Alt+=', 'volume-up'],
		['Alt+-', 'volume-down'],
		['Alt+B', 'toggle-like'],
		['Alt+M', 'toggle-mini'],
	];

	for (const [accelerator, action] of bindings) {
		try {
			const ok = globalShortcut.register(accelerator, () => sendCmd(action));
			if (!ok) {
				console.warn(`[Shortcuts] Не удалось зарегистрировать ${accelerator}`);
			}
		} catch (err) {
			console.warn(`[Shortcuts] Ошибка регистрации ${accelerator}:`, err);
		}
	}
}

function unregisterMediaShortcuts(): void {
	globalShortcut.unregisterAll();
}

// Helper functions
function getScreenWidth(): number {
	return screen.getPrimaryDisplay().workAreaSize.width;
}

function getScreenHeight(): number {
	return screen.getPrimaryDisplay().workAreaSize.height;
}

// Get window state for IPC
function getWindowState(win: BrowserWindow): WindowState {
	return {
		isMaximized: win.isMaximized(),
		bounds: win.getBounds(),
	};
}

// Check for database errors
function checkDbError(): { ok: boolean; error?: string } | null {
	if (!isDbAvailable()) {
		return { ok: false, error: 'Database not available - using JSON fallback' };
	}
	return null;
}

// Register IPC handlers (moved inside whenReady)
function registerIpcHandlers(): void {
	// Handle app.getInfo() request
	ipcMain.handle('unisono:app:getInfo', async () => {
		try {
			const response = {
				name: app.getName(),
				version: app.getVersion(),
				platform: process.platform,
				arch: process.arch,
			};
			return response;
		} catch (error) {
			console.error('Failed to get app info:', error);
			throw error;
		}
	});

	// Get current window state (for initial state)
	ipcMain.handle('unisono:window:get-state', async event => {
		const win = BrowserWindow.fromWebContents(event.sender);
		if (win) {
			return getWindowState(win);
		}
		return { isMaximized: false, bounds: { width: 1280, height: 800, x: 0, y: 0 } };
	});

	// Window control handlers
	ipcMain.handle('unisono:window:minimize', async event => {
		const win = BrowserWindow.fromWebContents(event.sender);
		if (!win || win.isDestroyed()) return { ok: false, error: 'Window not found' };
		win.minimize();
		return { ok: true };
	});

	ipcMain.handle('unisono:window:toggle-maximize', async event => {
		const win = BrowserWindow.fromWebContents(event.sender);
		if (!win || win.isDestroyed()) return { ok: false, error: 'Window not found' };
		if (win.isMaximized()) {
			win.unmaximize();
		} else {
			win.maximize();
		}
		return { ok: true, isMaximized: win.isMaximized() };
	});

	ipcMain.handle('unisono:window:close', async event => {
		const win = BrowserWindow.fromWebContents(event.sender);
		if (!win || win.isDestroyed()) return { ok: false, error: 'Window not found' };
		win.close();
		return { ok: true };
	});

	// Mini-player IPC
	ipcMain.handle('unisono:mini:toggle', () => toggleMiniPlayer());
	ipcMain.on('unisono:hud:show', (_event, payload: ShortcutHudPayload) => {
		showShortcutHud(payload);
	});
	ipcMain.handle('unisono:overlay:showToast', async (_event, payload: GameOverlayToastPayload) => {
		return showGameOverlayToast(payload);
	});
	ipcMain.on(
		'unisono:window:updateTaskbar',
		(_event, payload: { progress: number; isPlaying: boolean; hasTrack: boolean }) => {
			if (!mainWindow || mainWindow.isDestroyed()) return;
			const safeProgress = Number.isFinite(payload.progress) ? payload.progress : 0;
			mainWindow.setProgressBar(payload.hasTrack ? Math.max(0.01, Math.min(1, safeProgress)) : -1, {
				mode: !payload.hasTrack ? 'none' : payload.isPlaying ? 'normal' : 'paused',
			});

			if (process.platform === 'win32') {
				const thumbarKey = `${payload.hasTrack ? 1 : 0}:${payload.isPlaying ? 1 : 0}`;
				if (thumbarKey !== lastThumbarKey) {
					lastThumbarKey = thumbarKey;
					const icons = getTaskbarIcons();
					const sendMiniCmd = (type: 'prev' | 'play-pause' | 'next'): void => {
						if (mainWindow && !mainWindow.isDestroyed()) {
							mainWindow.webContents.send('unisono:mini:command', { type });
						}
					};
					const flags: Array<'enabled' | 'disabled'> = payload.hasTrack
						? ['enabled']
						: ['disabled'];
					mainWindow.setThumbarButtons([
						{
							tooltip: 'Предыдущий трек',
							icon: icons.prev,
							flags,
							click: () => sendMiniCmd('prev'),
						},
						{
							tooltip: payload.isPlaying ? 'Пауза' : 'Воспроизвести',
							icon: payload.isPlaying ? icons.pause : icons.play,
							flags,
							click: () => sendMiniCmd('play-pause'),
						},
						{
							tooltip: 'Следующий трек',
							icon: icons.next,
							flags,
							click: () => sendMiniCmd('next'),
						},
					]);
				}
			}
		}
	);
	ipcMain.handle('unisono:clipboard:readText', () => {
		try {
			return clipboard.readText() || '';
		} catch {
			return '';
		}
	});
	ipcMain.handle('unisono:remote:getInfo', () => getRemoteServerInfo());
	ipcMain.handle('unisono:remote:setEnabled', async (_event, enabled: boolean) => {
		if (enabled) {
			return startRemoteServer();
		}
		return stopRemoteServer();
	});
	ipcMain.handle('unisono:remote:regenerateToken', () => regenerateRemoteToken());
	ipcMain.on('unisono:remote:state', (_event, payload: RemotePlayerState) => {
		updateRemotePlayerState(payload);
	});
	ipcMain.handle('unisono:game:getStatus', () => getGameWatcherStatus());
	ipcMain.handle(
		'unisono:game:configure',
		(_event, enabled: boolean, customProcesses?: string[]) => {
			return configureGameWatcher(enabled, customProcesses);
		}
	);
	ipcMain.handle('unisono:mini:close', () => {
		if (miniWindow && !miniWindow.isDestroyed()) {
			miniWindow.close();
			miniWindow = null;
		}
		return { ok: true };
	});
	ipcMain.handle('unisono:mini:focusMain', () => {
		if (mainWindow && !mainWindow.isDestroyed()) {
			if (mainWindow.isMinimized()) mainWindow.restore();
			mainWindow.show();
			mainWindow.focus();
		}
		return { ok: true };
	});
	ipcMain.on('unisono:mini:state', (_event, payload) => {
		if (miniWindow && !miniWindow.isDestroyed()) {
			miniWindow.webContents.send('unisono:mini:state', payload);
		}
	});
	ipcMain.on('unisono:mini:command', (_event, cmd) => {
		if (mainWindow && !mainWindow.isDestroyed()) {
			mainWindow.webContents.send('unisono:mini:command', cmd);
		}
	});

	// Handle will-navigate to prevent navigation to external URLs
	ipcMain.on('will-navigate', (_event, url) => {
		shell.openExternal(url);
	});

	// Media action handlers (called from global shortcuts or media Session)
	ipcMain.on('unisono:media:play-pause', () => {
		mainWindow?.webContents.send('unisono:player:togglePlay');
	});

	ipcMain.on('unisono:media:next', () => {
		mainWindow?.webContents.send('unisono:player:nextTrack');
	});

	ipcMain.on('unisono:media:prev', () => {
		mainWindow?.webContents.send('unisono:player:prevTrack');
	});
}

let isShuttingDown = false;

function cleanupAuxiliaryAndServices(): void {
	destroyAppTray();
	folderWatcher.stop();
	if (hudHideTimer) {
		clearTimeout(hudHideTimer);
		hudHideTimer = null;
	}
	if (hudDestroyTimer) {
		clearTimeout(hudDestroyTimer);
		hudDestroyTimer = null;
	}
	if (overlayHideTimer) {
		clearTimeout(overlayHideTimer);
		overlayHideTimer = null;
	}
	if (overlayDestroyTimer) {
		clearTimeout(overlayDestroyTimer);
		overlayDestroyTimer = null;
	}
	if (miniWindow && !miniWindow.isDestroyed()) {
		miniWindow.destroy();
	}
	miniWindow = null;

	if (hudWindow && !hudWindow.isDestroyed()) {
		hudWindow.destroy();
	}
	hudWindow = null;

	if (gameOverlayWindow && !gameOverlayWindow.isDestroyed()) {
		gameOverlayWindow.destroy();
	}
	gameOverlayWindow = null;
	gameOverlayReady = false;

	if (isShuttingDown) return;
	isShuttingDown = true;

	try {
		unregisterMediaShortcuts();
	} catch {
		// ignore
	}
	try {
		stopGameWatcher();
	} catch {
		// ignore
	}
	try {
		stopStreamProxy();
	} catch {
		// ignore
	}
	try {
		stopNetworkProxy();
		stopPerformanceService();
	} catch {
		// ignore
	}
	try {
		void stopRemoteServer();
	} catch {
		// ignore
	}
	try {
		void discordRpc.destroy();
	} catch {
		// ignore
	}
}

// Create the main window
function createWindow(): BrowserWindow {
	mainWindow = new BrowserWindow({
		width: 1280,
		height: 800,
		minWidth: 960,
		minHeight: 600,
		show: false,
		opacity: 0,
		backgroundColor: '#0e0f14',
		frame: false,
		resizable: true,
		minimizable: true,
		maximizable: true,
		icon: path.join(
			__dirname,
			process.platform === 'win32' ? '../../resources/icon.ico' : '../../resources/icon.png'
		),
		webPreferences: {
			preload: path.join(__dirname, '../preload/index.cjs'),
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: true,
			webSecurity: true,
		},
		titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
	});

	mainWindow.on('app-command', (_e, cmd) => {
		if (!mainWindow || mainWindow.isDestroyed()) return;
		if (cmd === 'browser-backward') {
			void mainWindow.webContents.executeJavaScript(
				"window.dispatchEvent(new CustomEvent('unisono:nav:history', { detail: 'back' }))"
			);
		} else if (cmd === 'browser-forward') {
			void mainWindow.webContents.executeJavaScript(
				"window.dispatchEvent(new CustomEvent('unisono:nav:history', { detail: 'forward' }))"
			);
		}
	});

	let revealed = false;
	const revealMainWindow = (): void => {
		if (revealed || !mainWindow || mainWindow.isDestroyed()) return;
		revealed = true;
		mainWindow.setOpacity(0);
		mainWindow.show();
		mainWindow.focus();
		void animateWindowTransition(mainWindow, {
			fromOpacity: 0,
			toOpacity: 1,
			durationMs: 140,
			easing: 'out',
		});
	};

	const startHidden = shouldStartHiddenInTray(process.argv);
	if (startHidden) {
		revealed = true;
		mainWindow.webContents.once('did-finish-load', () => {
			notifyWindowHiddenState(true);
		});
	} else {
		mainWindow.once('ready-to-show', revealMainWindow);
		setTimeout(revealMainWindow, 1200);
	}

	// Load the app
	if (process.env['ELECTRON_RENDERER_URL']) {
		mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL']);
	} else {
		mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
	}

	// Custom title bar setup
	setupCustomTitleBar(mainWindow);

	// Window state persistence on resize
	mainWindow.on('resize', () => {
		// Don't save state if maximized or animating bounds
		if (mainWindow!.isMaximized() || animatingWindowBounds.has(mainWindow!)) {
			return;
		}
		const bounds = mainWindow!.getBounds();
		const statePath = path.join(os.homedir(), '.unisono-window-state.json');
		try {
			const state = {
				width: bounds.width,
				height: bounds.height,
				x: bounds.x,
				y: bounds.y,
			};
			writeFileSync(statePath, JSON.stringify(state));
		} catch {
			console.error('Failed to save window state');
		}
	});

	// Send window state on maximize/unmaximize
	mainWindow.on('maximize', () => {
		if (mainWindow && !mainWindow.isDestroyed()) {
			mainWindow.webContents.send('unisono:window:state', getWindowState(mainWindow));
		}
	});

	mainWindow.on('unmaximize', () => {
		if (mainWindow && !mainWindow.isDestroyed()) {
			mainWindow.webContents.send('unisono:window:state', getWindowState(mainWindow));
		}
	});

	mainWindow.on('restore', () => {
		if (mainWindow && !mainWindow.isDestroyed()) {
			mainWindow.setOpacity(1);
		}
	});

	mainWindow.on('show', () => {
		notifyWindowHiddenState(false);
		if (mainWindow && !mainWindow.isDestroyed() && mainWindow.getOpacity() < 0.99) {
			void animateWindowTransition(mainWindow, {
				fromOpacity: mainWindow.getOpacity(),
				toOpacity: 1,
				durationMs: 260,
				easing: 'out',
			});
		}
	});

	// Load saved window state (after window is created)
	const statePath = path.join(os.homedir(), '.unisono-window-state.json');
	try {
		const savedState = JSON.parse(readFileSync(statePath, 'utf-8')) as {
			width: number;
			height: number;
			x: number;
			y: number;
		};
		mainWindow.setBounds({
			width: savedState.width || 1280,
			height: savedState.height || 800,
			x: savedState.x || (getScreenWidth() - 1280) / 2,
			y: savedState.y || (getScreenHeight() - 800) / 2,
		});
	} catch {
		// Use defaults if no saved state
		mainWindow.setBounds({
			width: 1280,
			height: 800,
			x: (getScreenWidth() - 1280) / 2,
			y: (getScreenHeight() - 800) / 2,
		});
	}

	// Window closed handler
	// Intercept close when Tray-Only mode is active
	mainWindow.on('close', event => {
		if (isTrayOnlyEnabled() && !isAppQuittingNow() && mainWindow && !mainWindow.isDestroyed()) {
			event.preventDefault();
			mainWindow.hide();
			notifyWindowHiddenState(true);
		}
	});

	mainWindow.on('closed', () => {
		lastThumbarKey = null;
		mainWindow = null;
		cleanupAuxiliaryAndServices();
		for (const win of BrowserWindow.getAllWindows()) {
			if (!win.isDestroyed()) {
				win.destroy();
			}
		}
		if (process.platform !== 'darwin') {
			app.quit();
			// Safety net: guarantee no lingering keep-alive sockets or child handles leave a zombie process in Task Manager
			const forceExitTimer = setTimeout(() => {
				app.exit(0);
			}, 1200);
			forceExitTimer.unref();
		}
	});

	return mainWindow;
}

// Custom title bar setup
function setupCustomTitleBar(win: BrowserWindow): void {
	if (process.platform === 'darwin') {
		// macOS: use native title bar with hiddenInset
		return;
	}

	// Windows/Linux: simplified approach
	win.setAutoHideMenuBar(true);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
	app.quit();
} else {
	try {
		if (!app.isDefaultProtocolClient('unisono')) {
			app.setAsDefaultProtocolClient('unisono');
		}
	} catch {
		// Ignore protocol registration errors in dev mode
	}

	const dispatchJamDeepLink = (rawUrl?: string): void => {
		if (!rawUrl) return;
		const match = rawUrl.match(/unisono:\/\/jam\/([a-zA-Z0-9-]{4,20})/i);
		if (!match?.[1]) return;
		const code = match[1].toUpperCase();
		if (mainWindow && !mainWindow.isDestroyed()) {
			if (mainWindow.isMinimized()) mainWindow.restore();
			mainWindow.show();
			mainWindow.focus();
			mainWindow.webContents.send('unisono:deeplink:jam', code);
		}
	};

	app.on('second-instance', (_event, argv) => {
		if (mainWindow && !mainWindow.isDestroyed()) {
			if (mainWindow.isMinimized()) mainWindow.restore();
			mainWindow.show();
			mainWindow.focus();
		} else if (app.isReady() && !isShuttingDown) {
			createWindow();
		}
		const deepUrl = argv.find(arg => /^unisono:\/\/jam\//i.test(arg));
		if (deepUrl) dispatchJamDeepLink(deepUrl);
	});

	app.on('open-url', (event, url) => {
		event.preventDefault();
		dispatchJamDeepLink(url);
	});

	app
		.whenReady()
		.then(async () => {
			// Initialize user-configured local HTTP/SOCKS5 proxy before creating window or fetching data
			try {
				await initNetworkProxy();
			} catch (error) {
				console.error('Failed to initialize network proxy:', error);
			}

			// Create and show window first (before any async operations)
			createWindow();

			// Register built-in GitHub Releases self-updater & Network Proxy IPC handlers
			registerUpdaterHandlers();
			registerNetworkProxyHandlers();
			registerTrayHandlers();
			registerPerformanceHandlers();
			initAppTray({
				getMainWindow: () => mainWindow,
				showWindow: () => {
					if (!mainWindow || mainWindow.isDestroyed()) {
						if (app.isReady()) createWindow();
						return;
					}
					if (mainWindow.isMinimized()) mainWindow.restore();
					mainWindow.setOpacity(1);
					mainWindow.show();
					mainWindow.focus();
					notifyWindowHiddenState(false);
				},
				hideWindow: () => {
					if (mainWindow && !mainWindow.isDestroyed()) {
						mainWindow.hide();
						notifyWindowHiddenState(true);
					}
				},
			});

			initPerformanceService({
				getMainWindow: () => mainWindow,
				hideToTray: () => {
					if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
						mainWindow.hide();
						notifyWindowHiddenState(true);
					}
				},
			});

			// Register media key shortcuts
			registerMediaShortcuts();

			// Register global gaming overlay shortcut (Alt+Shift+O) & Push-to-Duck (Alt+Shift+D)
			try {
				const ok = globalShortcut.register('Alt+Shift+O', () => {
					if (mainWindow && !mainWindow.isDestroyed()) {
						mainWindow.webContents.send('unisono:overlay:hotkey');
					}
				});
				if (!ok) {
					console.warn('[Shortcuts] Failed to register Alt+Shift+O');
				}
			} catch (err) {
				console.warn('[Shortcuts] Error registering Alt+Shift+O:', err);
			}
			try {
				globalShortcut.register('Alt+Shift+D', () => {
					if (mainWindow && !mainWindow.isDestroyed()) {
						mainWindow.webContents.send('unisono:game:duckToggle');
					}
				});
			} catch (err) {
				console.warn('[Shortcuts] Error registering Alt+Shift+D:', err);
			}
			try {
				globalShortcut.register('Alt+Shift+E', () => {
					if (mainWindow && !mainWindow.isDestroyed()) {
						mainWindow.webContents.send('unisono:game:ecoToggle');
					}
				});
			} catch (err) {
				console.warn('[Shortcuts] Error registering Alt+Shift+E:', err);
			}

			setGameWatcherListener(status => {
				if (mainWindow && !mainWindow.isDestroyed()) {
					mainWindow.webContents.send('unisono:game:status', status);
				}
			});

			// Check for DB errors
			const dbError = checkDbError();
			if (dbError) {
				console.error('Database initialization failed:', dbError.error);
			}

			try {
				setupMediaProtocol();
			} catch (error) {
				console.error('Failed to setup media protocol:', error);
			}

			try {
				registerIpcHandlers();
			} catch (error) {
				console.error('Failed to register IPC handlers:', error);
			}

			try {
				registerLibraryHandlers();
				// Discord Rich Presence + Party & Join IPC
				discordRpc.setJoinHandler(roomCode => {
					dispatchJamDeepLink(`unisono://jam/${roomCode}`);
				});
				discordRpc.setJoinRequestHandler(req => {
					if (mainWindow && !mainWindow.isDestroyed()) {
						mainWindow.webContents.send('unisono:discord:joinRequest', req);
					}
				});
				ipcMain.handle(
					'unisono:discord:update',
					async (_event, payload: DiscordPresencePayload) => {
						await discordRpc.updatePresence(payload);
						return { ok: true };
					}
				);
				ipcMain.handle('unisono:discord:clear', async () => {
					await discordRpc.clearPresence();
					return { ok: true };
				});
				ipcMain.handle(
					'unisono:discord:setConfig',
					async (_event, enabled: boolean, clientId?: string) => {
						return discordRpc.setConfig(enabled, clientId);
					}
				);
				ipcMain.handle('unisono:discord:getStatus', async () => {
					return discordRpc.getStatus();
				});
				ipcMain.handle('unisono:discord:setAutoAccept', async (_event, enabled: boolean) => {
					return discordRpc.setAutoAcceptJoinRequests(enabled);
				});
				ipcMain.handle(
					'unisono:discord:respondJoinRequest',
					async (_event, userId: string, accept: boolean) => {
						const ok = await discordRpc.respondJoinRequest(userId, accept);
						return { ok };
					}
				);
			} catch (error) {
				console.error('Failed to register library handlers:', error);
			}

			// Initialize providers (non-blocking)
			try {
				initProviders();
				console.log('Providers initialized');
			} catch (error) {
				console.error('Failed to initialize providers:', error);
			}

			// Start the stream proxy server (non-blocking)
			try {
				const proxyPort = await startStreamProxy();
				console.log(`Stream proxy started on port ${proxyPort}`);
			} catch (error) {
				console.error('Failed to start stream proxy:', error);
			}

			// Start Unified Remote / OBS / Local API server
			setRemoteCommandHandler(cmd => {
				if (mainWindow && !mainWindow.isDestroyed()) {
					mainWindow.webContents.send('unisono:remote:command', cmd);
				}
			});
			try {
				const remoteInfo = await startRemoteServer();
				console.log(`Remote server ready at ${remoteInfo.lanUrl}`);
			} catch (error) {
				console.error('Failed to start remote server:', error);
			}

			app.on('activate', () => {
				if (BrowserWindow.getAllWindows().length === 0) createWindow();
			});

			// Cleanup media shortcuts, hidden windows and background servers on quit
			app.on('will-quit', () => {
				cleanupAuxiliaryAndServices();
			});
		})
		.catch(err => {
			console.error(err);
			app.quit();
		});
}

app.on('window-all-closed', () => {
	if (isWindowHiddenToTray()) return;
	if (process.platform !== 'darwin') app.quit();
});
