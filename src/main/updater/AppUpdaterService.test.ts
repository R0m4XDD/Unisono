import { describe, it, expect, vi } from 'vitest';

vi.mock('electron', () => ({
	app: {
		getVersion: () => '1.6.8',
		getPath: () => 'C:\\Temp',
		quit: vi.fn(),
		exit: vi.fn(),
	},
	BrowserWindow: {
		getAllWindows: () => [],
	},
	ipcMain: {
		handle: vi.fn(),
	},
	shell: {
		openExternal: vi.fn(),
	},
}));

vi.mock('../network/NetworkProxyService', () => ({
	getUpstreamProxyAgent: () => undefined,
}));

import { buildWindowsUpdateVbScript, escapeVbsString } from './AppUpdaterService';

describe('Windows silent updater VBScript helper', () => {
	it('escapes double quotes properly for VBScript string literals', () => {
		expect(escapeVbsString('C:\\My "Music"\\Unisono')).toBe('C:\\My ""Music""\\Unisono');
	});

	it('generates hidden NSIS install command with exact /S /D= target and no cmd pipes', () => {
		const script = buildWindowsUpdateVbScript({
			installerPath: 'C:\\Users\\rtyt\\AppData\\Local\\Temp\\Unisono-Update-1.6.8.exe',
			targetExePath: 'G:\\Unisono\\Unisono.exe',
			fallbackExePath: 'C:\\Users\\rtyt\\AppData\\Local\\Programs\\Unisono\\Unisono.exe',
			installDir: 'G:\\Unisono',
			exeName: 'Unisono.exe',
			logPath: 'C:\\Users\\rtyt\\AppData\\Local\\Temp\\unisono-updater-last.log',
		});

		expect(script).toContain('installDir = "G:\\Unisono"');
		expect(script).toContain('targetExe = "G:\\Unisono\\Unisono.exe"');
		expect(script).toContain('sh.Run("""" & installer & """ /S /D=" & installDir, 0, True)');
		expect(script).toContain('sh.Run """" & targetExe & """", 1, False');
		expect(script).not.toContain('tasklist');
		expect(script).not.toContain('find /I');
	});
});
