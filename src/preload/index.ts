// Preload script: bridges contextBridge with typed API
// Only exposes the narrow unisono API, NOT raw ipcRenderer

import { contextBridge, ipcRenderer } from 'electron';

// Expose only the necessary API to the renderer process
contextBridge.exposeInMainWorld('unisono', {
	// App info
	getInfo: (): Promise<{
		name: string;
		version: string;
		platform: string;
		arch: string;
	}> => {
		return ipcRenderer.invoke('unisono:app:getInfo');
	},

	// Window controls
	minimize: (): Promise<void> => {
		return ipcRenderer.invoke('unisono:window:minimize');
	},

	toggleMaximize: (): Promise<void> => {
		return ipcRenderer.invoke('unisono:window:toggle-maximize');
	},

	close: (): Promise<void> => {
		return ipcRenderer.invoke('unisono:window:close');
	},

	// Window state subscription
	onStateChange: (
		cb: (state: {
			isMaximized: boolean;
			bounds: {
				width: number;
				height: number;
				x: number;
				y: number;
			};
		}) => void
	): (() => void) => {
		return ipcRenderer.invoke('unisono:window:on-state-change', cb) as unknown as () => void;
	},
});

// Block direct ipcRenderer access
// This is enforced by contextIsolation: true and contextBridge.exposeInMainWorld
// The renderer only has access to the unisono API, not the raw ipcRenderer
