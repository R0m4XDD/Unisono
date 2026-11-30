import { app, BrowserWindow, ipcMain, shell, screen } from 'electron';
import path from 'path';
import os from 'os';
import { readFileSync, writeFileSync, existsSync } from 'fs';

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

// Window control handlers
ipcMain.handle('unisono:window:minimize', async () => {
	return {};
});

ipcMain.handle('unisono:window:toggle-maximize', async () => {
	return {};
});

ipcMain.handle('unisono:window:close', async () => {
	const win = BrowserWindow.getFocusedWindow();
	if (win) {
		win.close();
	}
	return {};
});

// Window state change subscription
let stateChangeCallbacks: Array<
	(state: {
		isMaximized: boolean;
		bounds: { width: number; height: number; x: number; y: number };
	}) => void
> = [];

ipcMain.handle('unisono:window:on-state-change', async (event, callback) => {
	stateChangeCallbacks.push(callback);

	// Send initial state
	const win = BrowserWindow.getFocusedWindow();
	if (win) {
		const state = {
			isMaximized: win.isMaximized(),
			bounds: {
				width: win.getBounds().width,
				height: win.getBounds().height,
				x: win.getBounds().x,
				y: win.getBounds().y,
			},
		};
		callback(state);
	}

	// Return cleanup function
	return () => {
		stateChangeCallbacks = stateChangeCallbacks.filter(cb => cb !== callback);
	};
});

// Handle will-navigate to prevent navigation to external URLs
ipcMain.on('will-navigate', (_event, url) => {
	shell.openExternal(url);
});

// Create the main window
function createWindow(): BrowserWindow {
	const win = new BrowserWindow({
		width: 1280,
		height: 800,
		minWidth: 960,
		minHeight: 600,
		frame: false,
		webPreferences: {
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: true,
			webSecurity: true,
		},
		titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
	});

	// Set up custom title bar
	setupCustomTitleBar(win);

	// Load the app
	win.loadFile('src/renderer/index.html');

	// Window state persistence
	win.on('resize', () => {
		const bounds = win.getBounds();
		const statePath = path.join(os.homedir(), '.unisono-window-state.json');
		try {
			const jsonFs = {
				writeFileSync,
				readFileSync,
				existsSync,
			};
			const state = {
				width: bounds.width,
				height: bounds.height,
				x: bounds.x,
				y: bounds.y,
			};
			jsonFs.writeFileSync(statePath, JSON.stringify(state));
		} catch {
			console.error('Failed to save window state');
		}
	});

	// Load saved window state
	const statePath = path.join(os.homedir(), '.unisono-window-state.json');
	try {
		const savedState = JSON.parse(readFileSync(statePath, 'utf-8')) as {
			width: number;
			height: number;
			x: number;
			y: number;
		};
		win.setBounds({
			width: savedState.width || 1280,
			height: savedState.height || 800,
			x: savedState.x || (getScreenWidth() - 1280) / 2,
			y: savedState.y || (getScreenHeight() - 800) / 2,
		});
	} catch {
		// Use defaults if no saved state
		win.setBounds({
			width: 1280,
			height: 800,
			x: (getScreenWidth() - 1280) / 2,
			y: (getScreenHeight() - 800) / 2,
		});
	}

	return win;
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

// Helper functions
function getScreenWidth(): number {
	return screen.getPrimaryDisplay().workAreaSize.width;
}

function getScreenHeight(): number {
	return screen.getPrimaryDisplay().workAreaSize.height;
}

// Handle single instance lock
const gotTheLock = app.requestSingleInstanceLock();
if (gotTheLock) {
	app.on('second-instance', () => {
		const win = BrowserWindow.getFocusedWindow();
		if (win) {
			win.show();
			win.focus();
		}
	});

	createWindow();
} else {
	app.quit();
}
