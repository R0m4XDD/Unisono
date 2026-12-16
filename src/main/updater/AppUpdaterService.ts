import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { spawn } from 'child_process';
import fs from 'fs';
import http from 'http';
import https from 'https';
import os from 'os';
import path from 'path';
import { URL } from 'url';
import { getUpstreamProxyAgent } from '../network/NetworkProxyService';

export interface UpdaterConfig {
	repo: string; // e.g. "username/unisono"
	autoCheck: boolean;
}

export interface UpdateCheckResult {
	configured: boolean;
	repo: string;
	currentVersion: string;
	latestVersion: string | null;
	hasUpdate: boolean;
	releaseName: string | null;
	releaseNotes: string | null;
	releaseUrl: string | null;
	assetName: string | null;
	downloadUrl: string | null;
	assetSizeBytes: number;
	downloadedPath: string | null;
	error?: string;
}

export interface UpdateProgressEvent {
	status: 'downloading' | 'ready' | 'error';
	percent: number;
	downloadedBytes: number;
	totalBytes: number;
	downloadedPath?: string;
	error?: string;
}

interface GitHubAsset {
	name?: string;
	browser_download_url?: string;
	size?: number;
}

interface GitHubReleaseResponse {
	tag_name?: string;
	name?: string;
	body?: string;
	html_url?: string;
	assets?: GitHubAsset[];
}

export const DEFAULT_GITHUB_REPO = 'R0m4XDD/Unisono';
const CONFIG_PATH = path.join(os.homedir(), '.unisono-updater.json');
const DEFAULT_CONFIG: UpdaterConfig = {
	repo: DEFAULT_GITHUB_REPO,
	autoCheck: true,
};

function extractVersionString(raw: string): string {
	const match = raw.trim().match(/(\d+(?:\.\d+){1,3})/);
	return match ? match[1] : '';
}

function parseSemver(raw: string): [number, number, number, number] {
	const extracted = extractVersionString(raw);
	if (!extracted) return [0, 0, 0, 0];
	const parts = extracted.split('.').map(n => {
		const parsed = Number.parseInt(n, 10);
		return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
	});
	return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 0];
}

function isNewerVersion(remote: string, current: string): boolean {
	const r = parseSemver(remote);
	const c = parseSemver(current);
	for (let i = 0; i < 4; i++) {
		if (r[i] > c[i]) return true;
		if (r[i] < c[i]) return false;
	}
	return false;
}

export function escapeVbsString(value: string): string {
	return value.replace(/"/g, '""');
}

export function buildWindowsUpdateVbScript(params: {
	installerPath: string;
	targetExePath: string;
	fallbackExePath: string;
	installDir: string;
	exeName: string;
	logPath: string;
}): string {
	const vbsInstaller = escapeVbsString(params.installerPath);
	const vbsTargetExe = escapeVbsString(params.targetExePath);
	const vbsFallbackExe = escapeVbsString(params.fallbackExePath);
	const vbsInstallDir = escapeVbsString(params.installDir);
	const vbsExeName = escapeVbsString(params.exeName);
	const vbsLogPath = escapeVbsString(params.logPath);

	const lines = [
		'Option Explicit',
		'Dim sh, fso, wmi, procs, ts, installer, targetExe, fallbackExe, installDir, exeName, logPath, i, exitCode',
		'Set sh = CreateObject("WScript.Shell")',
		'Set fso = CreateObject("Scripting.FileSystemObject")',
		`installer = "${vbsInstaller}"`,
		`targetExe = "${vbsTargetExe}"`,
		`fallbackExe = "${vbsFallbackExe}"`,
		`installDir = "${vbsInstallDir}"`,
		`exeName = "${vbsExeName}"`,
		`logPath = "${vbsLogPath}"`,
		'',
		'Sub WriteLog(msg)',
		'  On Error Resume Next',
		'  Set ts = fso.OpenTextFile(logPath, 8, True)',
		'  ts.WriteLine "[" & Now & "] " & msg',
		'  ts.Close',
		'  Err.Clear',
		'End Sub',
		'',
		'On Error Resume Next',
		'Set ts = fso.OpenTextFile(logPath, 2, True)',
		'ts.WriteLine "[" & Now & "] Starting Unisono silent update helper"',
		'ts.Close',
		'Err.Clear',
		'',
		'Set wmi = GetObject("winmgmts:\\\\.\\root\\cimv2")',
		'For i = 1 To 16',
		'  Err.Clear',
		'  Set procs = wmi.ExecQuery("Select ProcessId From Win32_Process Where Name = \'" & exeName & "\'")',
		'  If Err.Number <> 0 Then',
		'    WScript.Sleep 1500',
		'    Exit For',
		'  End If',
		'  If procs.Count = 0 Then Exit For',
		'  WScript.Sleep 500',
		'Next',
		'',
		'Err.Clear',
		'Set procs = wmi.ExecQuery("Select ProcessId From Win32_Process Where Name = \'" & exeName & "\'")',
		'If Err.Number = 0 And procs.Count > 0 Then',
		'  WriteLog "Force closing remaining " & procs.Count & " process(es)"',
		'  sh.Run "taskkill /F /IM """ & exeName & """", 0, True',
		'  WScript.Sleep 700',
		'End If',
		'',
		'WriteLog "Running NSIS installer /S /D=" & installDir',
		'exitCode = sh.Run("""" & installer & """ /S /D=" & installDir, 0, True)',
		'WriteLog "Installer finished with exit=" & exitCode',
		'WScript.Sleep 900',
		'',
		'If fso.FileExists(targetExe) Then',
		'  WriteLog "Relaunching " & targetExe',
		'  sh.Run """" & targetExe & """", 1, False',
		'ElseIf fso.FileExists(fallbackExe) Then',
		'  WriteLog "Relaunching fallback " & fallbackExe',
		'  sh.Run """" & fallbackExe & """", 1, False',
		'Else',
		'  WriteLog "Target exe not found after install"',
		'End If',
		'',
		'WScript.Sleep 600',
		'If fso.FileExists(installer) Then fso.DeleteFile installer, True',
		'If fso.FileExists(WScript.ScriptFullName) Then fso.DeleteFile WScript.ScriptFullName, True',
	];

	return lines.join('\r\n') + '\r\n';
}

class AppUpdaterService {
	private config: UpdaterConfig = { ...DEFAULT_CONFIG };
	private latestResult: UpdateCheckResult | null = null;
	private downloadedInstallerPath: string | null = null;
	private isDownloading = false;

	constructor() {
		this.loadConfig();
	}

	private loadConfig(): void {
		try {
			if (fs.existsSync(CONFIG_PATH)) {
				const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')) as Partial<UpdaterConfig>;
				this.config = {
					repo: DEFAULT_GITHUB_REPO,
					autoCheck: typeof raw.autoCheck === 'boolean' ? raw.autoCheck : DEFAULT_CONFIG.autoCheck,
				};
			}
		} catch {
			this.config = { ...DEFAULT_CONFIG };
		}
	}

	private saveConfig(): void {
		try {
			fs.writeFileSync(CONFIG_PATH, JSON.stringify(this.config, null, 2), 'utf-8');
		} catch (err) {
			console.warn('[AppUpdater] Failed to save config:', err);
		}
	}

	public getConfig(): UpdaterConfig & { currentVersion: string } {
		return {
			...this.config,
			currentVersion: app.getVersion(),
		};
	}

	public setConfig(partial: Partial<UpdaterConfig>): UpdaterConfig & { currentVersion: string } {
		this.config.repo = DEFAULT_GITHUB_REPO;
		if (typeof partial.autoCheck === 'boolean') {
			this.config.autoCheck = partial.autoCheck;
		}
		this.saveConfig();
		return this.getConfig();
	}

	private emitProgress(payload: UpdateProgressEvent): void {
		for (const win of BrowserWindow.getAllWindows()) {
			if (!win.isDestroyed()) {
				win.webContents.send('unisono:updater:progress', payload);
			}
		}
	}

	public async checkForUpdates(): Promise<UpdateCheckResult> {
		const currentVersion = app.getVersion();
		const repo = DEFAULT_GITHUB_REPO;

		try {
			const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
				headers: {
					Accept: 'application/vnd.github+json',
					'User-Agent': `Unisono-Desktop/${currentVersion}`,
				},
				signal: AbortSignal.timeout(10_000),
			});

			if (res.status === 404) {
				return {
					configured: true,
					repo,
					currentVersion,
					latestVersion: currentVersion,
					hasUpdate: false,
					releaseName: null,
					releaseNotes: null,
					releaseUrl: `https://github.com/${repo}/releases`,
					assetName: null,
					downloadUrl: null,
					assetSizeBytes: 0,
					downloadedPath: null,
				};
			}

			if (!res.ok) {
				throw new Error(`GitHub API HTTP ${res.status}`);
			}

			const data = (await res.json()) as GitHubReleaseResponse;
			const tag = (data.tag_name || '').trim();
			const extractedFromTag = extractVersionString(tag) || extractVersionString(data.name || '');
			const latestVersion = extractedFromTag || currentVersion;
			const hasUpdate = Boolean(extractedFromTag) && isNewerVersion(latestVersion, currentVersion);

			const assets = Array.isArray(data.assets) ? data.assets : [];
			const exeAsset =
				assets.find(
					a =>
						typeof a.name === 'string' &&
						a.name.toLowerCase().endsWith('.exe') &&
						a.name.toLowerCase().includes('setup')
				) ??
				assets.find(
					a =>
						typeof a.name === 'string' &&
						a.name.toLowerCase().endsWith('.exe') &&
						!a.name.toLowerCase().includes('uninstaller')
				) ??
				null;

			const expectedFile = exeAsset?.name
				? path.join(app.getPath('temp'), `Unisono-Update-${latestVersion}.exe`)
				: null;
			const alreadyDownloaded =
				expectedFile && fs.existsSync(expectedFile) && fs.statSync(expectedFile).size > 5_000_000
					? expectedFile
					: null;

			if (alreadyDownloaded) {
				this.downloadedInstallerPath = alreadyDownloaded;
			}

			const result: UpdateCheckResult = {
				configured: true,
				repo,
				currentVersion,
				latestVersion,
				hasUpdate,
				releaseName: data.name || tag || null,
				releaseNotes: data.body?.trim().slice(0, 800) || null,
				releaseUrl: data.html_url || `https://github.com/${repo}/releases`,
				assetName: exeAsset?.name || null,
				downloadUrl: exeAsset?.browser_download_url || null,
				assetSizeBytes: exeAsset?.size ?? 0,
				downloadedPath: alreadyDownloaded,
			};
			this.latestResult = result;
			return result;
		} catch (err) {
			return {
				configured: true,
				repo,
				currentVersion,
				latestVersion: null,
				hasUpdate: false,
				releaseName: null,
				releaseNotes: null,
				releaseUrl: `https://github.com/${repo}/releases`,
				assetName: null,
				downloadUrl: null,
				assetSizeBytes: 0,
				downloadedPath: null,
				error: err instanceof Error ? err.message : 'Не удалось проверить обновления',
			};
		}
	}

	private downloadFileWithRedirects(
		targetUrl: string,
		destPath: string,
		redirectDepth = 0
	): Promise<string> {
		return new Promise((resolve, reject) => {
			if (redirectDepth > 6) {
				reject(new Error('Слишком много редиректов при скачивании обновления'));
				return;
			}

			const parsed = new URL(targetUrl);
			const client = parsed.protocol === 'https:' ? https : http;
			const proxyAgent = getUpstreamProxyAgent(parsed.protocol === 'https:');
			const req = client.get(
				parsed,
				{
					headers: {
						'User-Agent': `Unisono-Desktop/${app.getVersion()}`,
						Accept: 'application/octet-stream',
					},
					...(proxyAgent ? { agent: proxyAgent } : {}),
				},
				res => {
					const status = res.statusCode ?? 0;
					if (status >= 300 && status < 400 && res.headers.location) {
						res.resume();
						const nextUrl = new URL(res.headers.location, targetUrl).toString();
						this.downloadFileWithRedirects(nextUrl, destPath, redirectDepth + 1)
							.then(resolve)
							.catch(reject);
						return;
					}

					if (status < 200 || status >= 300) {
						res.resume();
						reject(new Error(`Ошибка скачивания обновления (HTTP ${status})`));
						return;
					}

					const totalBytes = Number.parseInt(res.headers['content-length'] || '0', 10) || 0;
					let downloadedBytes = 0;
					let lastEmit = 0;

					const tempPart = `${destPath}.part`;
					const out = fs.createWriteStream(tempPart);

					res.on('data', (chunk: Buffer) => {
						downloadedBytes += chunk.length;
						const now = Date.now();
						if (now - lastEmit >= 180) {
							lastEmit = now;
							const percent =
								totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
							this.emitProgress({
								status: 'downloading',
								percent,
								downloadedBytes,
								totalBytes,
							});
						}
					});

					res.pipe(out);

					out.on('finish', () => {
						out.close(() => {
							try {
								if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
								fs.renameSync(tempPart, destPath);
								this.emitProgress({
									status: 'ready',
									percent: 100,
									downloadedBytes,
									totalBytes: totalBytes || downloadedBytes,
									downloadedPath: destPath,
								});
								resolve(destPath);
							} catch (err) {
								reject(err);
							}
						});
					});

					out.on('error', err => {
						try {
							if (fs.existsSync(tempPart)) fs.unlinkSync(tempPart);
						} catch {
							// ignore
						}
						reject(err);
					});
				}
			);

			req.on('error', reject);
		});
	}

	public async downloadUpdate(): Promise<{ ok: boolean; path?: string; error?: string }> {
		if (this.isDownloading) {
			return { ok: false, error: 'Загрузка обновления уже идёт' };
		}

		const info = this.latestResult ?? (await this.checkForUpdates());
		if (!info.hasUpdate || !info.downloadUrl || !info.latestVersion) {
			if (info.releaseUrl) {
				await shell.openExternal(info.releaseUrl);
			}
			return { ok: false, error: 'Прямой .exe-файл в релизе не найден — открыта страница GitHub' };
		}

		const tempDir = app.getPath('temp');
		// Clean up obsolete older Unisono-Update-*.exe installers from temp
		try {
			for (const name of fs.readdirSync(tempDir)) {
				if (
					/^Unisono-Update-.*\.exe$/i.test(name) &&
					name !== `Unisono-Update-${info.latestVersion}.exe`
				) {
					fs.unlinkSync(path.join(tempDir, name));
				}
			}
		} catch {
			// ignore cleanup errors
		}

		const destPath = path.join(tempDir, `Unisono-Update-${info.latestVersion}.exe`);
		this.isDownloading = true;
		try {
			this.emitProgress({
				status: 'downloading',
				percent: 1,
				downloadedBytes: 0,
				totalBytes: info.assetSizeBytes,
			});
			const savedPath = await this.downloadFileWithRedirects(info.downloadUrl, destPath);
			this.downloadedInstallerPath = savedPath;
			return { ok: true, path: savedPath };
		} catch (err) {
			const msg = err instanceof Error ? err.message : 'Ошибка скачивания обновления';
			this.emitProgress({
				status: 'error',
				percent: 0,
				downloadedBytes: 0,
				totalBytes: 0,
				error: msg,
			});
			return { ok: false, error: msg };
		} finally {
			this.isDownloading = false;
		}
	}

	public installAndRestart(): { ok: boolean; error?: string } {
		const filePath = this.downloadedInstallerPath;
		if (!filePath || !fs.existsSync(filePath)) {
			return { ok: false, error: 'Установщик обновления не найден — скачайте его заново' };
		}

		try {
			if (process.platform === 'win32') {
				// Use Windows GUI-subsystem wscript.exe (never spawns a Windows Terminal or cmd console
				// and avoids tasklist|find pipe deadlocks on Windows 11).
				const exePath = process.execPath;
				const installDir = path.dirname(exePath);
				const exeName = path.basename(exePath) || 'Unisono.exe';
				const fallbackExe = path.join(
					process.env['LOCALAPPDATA'] || '',
					'Programs',
					'Unisono',
					'Unisono.exe'
				);
				const tempDir = app.getPath('temp');
				const helperPath = path.join(tempDir, `unisono-relaunch-${Date.now()}.vbs`);
				const logPath = path.join(tempDir, 'unisono-updater-last.log');

				const script = buildWindowsUpdateVbScript({
					installerPath: filePath,
					targetExePath: exePath,
					fallbackExePath: fallbackExe,
					installDir,
					exeName,
					logPath,
				});
				// Write UTF-16 LE with BOM so wscript.exe handles Cyrillic / Unicode paths safely
				const utf16Bom = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(script, 'utf16le')]);
				fs.writeFileSync(helperPath, utf16Bom);

				const wscriptExe = path.join(
					process.env['SystemRoot'] || 'C:\\Windows',
					'System32',
					'wscript.exe'
				);
				const child = spawn(wscriptExe, ['//nologo', '//B', helperPath], {
					detached: true,
					windowsHide: true,
					stdio: 'ignore',
				});
				child.unref();
			} else {
				const child = spawn(filePath, ['/S'], {
					detached: true,
					stdio: 'ignore',
				});
				child.unref();
			}

			setTimeout(() => {
				for (const win of BrowserWindow.getAllWindows()) {
					if (!win.isDestroyed()) win.destroy();
				}
				app.quit();
				setTimeout(() => app.exit(0), 600).unref();
			}, 300);
			return { ok: true };
		} catch (err) {
			return {
				ok: false,
				error: err instanceof Error ? err.message : 'Не удалось запустить установщик обновления',
			};
		}
	}
}

export const appUpdater = new AppUpdaterService();

export function registerUpdaterHandlers(): void {
	ipcMain.handle('unisono:updater:getConfig', () => appUpdater.getConfig());
	ipcMain.handle('unisono:updater:setConfig', (_e, partial: Partial<UpdaterConfig>) =>
		appUpdater.setConfig(partial)
	);
	ipcMain.handle('unisono:updater:check', () => appUpdater.checkForUpdates());
	ipcMain.handle('unisono:updater:download', () => appUpdater.downloadUpdate());
	ipcMain.handle('unisono:updater:install', () => appUpdater.installAndRestart());
}
