import { describe, it, expect, vi } from 'vitest';

vi.mock('electron', () => ({
	app: {
		getPath: () => '.',
		quit: vi.fn(),
		isPackaged: true,
		setLoginItemSettings: vi.fn(),
		getLoginItemSettings: vi.fn(() => ({ openAtLogin: false })),
	},
	BrowserWindow: vi.fn(),
	ipcMain: { handle: vi.fn(), on: vi.fn() },
	Menu: { buildFromTemplate: vi.fn(() => ({})) },
	nativeImage: { createFromPath: vi.fn(), createEmpty: vi.fn() },
	Tray: vi.fn(),
}));

import {
	normalizeTrayConfig,
	hasHiddenLaunchArg,
	formatTrayTrackLabel,
	formatTrayTooltip,
} from './trayService';

describe('trayService helpers', () => {
	it('normalizes invalid or partial config safely', () => {
		expect(normalizeTrayConfig(null)).toEqual({
			enabled: false,
			startInTray: false,
			openAtLogin: false,
		});
		expect(normalizeTrayConfig({})).toEqual({
			enabled: false,
			startInTray: false,
			openAtLogin: false,
		});
		expect(normalizeTrayConfig({ enabled: true, startInTray: 1, openAtLogin: true })).toEqual({
			enabled: true,
			startInTray: true,
			openAtLogin: true,
		});
	});

	it('detects hidden launch CLI flags accurately', () => {
		expect(hasHiddenLaunchArg(['Unisono.exe'])).toBe(false);
		expect(hasHiddenLaunchArg(['Unisono.exe', '--hidden'])).toBe(true);
		expect(hasHiddenLaunchArg(['Unisono.exe', '--tray'])).toBe(true);
		expect(hasHiddenLaunchArg(['Unisono.exe', '--start-in-tray'])).toBe(true);
	});

	it('formats tray track label and tooltip cleanly', () => {
		expect(formatTrayTrackLabel({ title: '', artist: '', isPlaying: false })).toBe(
			'Unisono — нет активного трека'
		);
		expect(
			formatTrayTrackLabel({ title: 'de_survivor', artist: 'ONDA ANDAR', isPlaying: true })
		).toBe('▶ ONDA ANDAR — de_survivor');
		expect(
			formatTrayTooltip({ title: 'de_survivor', artist: 'ONDA ANDAR', isPlaying: false })
		).toBe('Unisono (Пауза): ONDA ANDAR — de_survivor');
	});

	it('truncates long track titles in tray menu label', () => {
		const longTitle = 'A'.repeat(60);
		const label = formatTrayTrackLabel({ title: longTitle, artist: 'Artist', isPlaying: true });
		expect(label.endsWith('…')).toBe(true);
		expect(label.length).toBeLessThanOrEqual(52);
	});
});
