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
				// Detached powershell.exe with windowsHide silently exits on Windows without executing -File.
				// A detached cmd.exe batch helper reliably waits for all Unisono.exe processes to exit,
				// runs NSIS silently into the exact existing install directory (/S /D=...),
				// relaunches Unisono.exe, and deletes itself.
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
				const helperPath = path.join(tempDir, `unisono-relaunch-${Date.now()}.cmd`);
				const logPath = path.join(tempDir, 'unisono-updater-last.log');
				const safeCmdVal = (p: string): string => p.replace(/%/g, '%%');

				const lines = [
					'@echo off',
					'chcp 65001 >nul 2>&1',
					`echo [%date% %time%] Starting Unisono update helper > "${safeCmdVal(logPath)}"`,
					`set "INSTALLER=${safeCmdVal(filePath)}"`,
					`set "TARGET_EXE=${safeCmdVal(exePath)}"`,
					`set "FALLBACK_EXE=${safeCmdVal(fallbackExe)}"`,
					`set "INSTALL_DIR=${safeCmdVal(installDir)}"`,
					`set "EXE_NAME=${safeCmdVal(exeName)}"`,
					'set /a TRIES=0',
					':waitloop',
					'tasklist /FI "IMAGENAME eq %EXE_NAME%" 2>nul | find /I "%EXE_NAME%" >nul',
					'if errorlevel 1 goto runinstall',
					'set /a TRIES+=1',
					'if %TRIES% GEQ 12 (',
					'  echo [%date% %time%] Force closing remaining %EXE_NAME% processes >> "' +
						safeCmdVal(logPath) +
						'"',
					'  taskkill /F /IM "%EXE_NAME%" >nul 2>&1',
					'  ping -n 2 127.0.0.1 >nul',
					'  goto runinstall',
					')',
					'ping -n 2 127.0.0.1 >nul',
					'goto waitloop',
					':runinstall',
					`echo [%date% %time%] Running installer /S /D=%INSTALL_DIR% >> "${safeCmdVal(logPath)}"`,
					'start "" /wait "%INSTALLER%" /S /D=%INSTALL_DIR%',
					`echo [%date% %time%] Installer exit=%ERRORLEVEL% >> "${safeCmdVal(logPath)}"`,
					'ping -n 2 127.0.0.1 >nul',
					'if exist "%TARGET_EXE%" (',
					`  echo [%date% %time%] Relaunching %TARGET_EXE% >> "${safeCmdVal(logPath)}"`,
					'  start "" "%TARGET_EXE%"',
					') else if exist "%FALLBACK_EXE%" (',
					`  echo [%date% %time%] Relaunching fallback %FALLBACK_EXE% >> "${safeCmdVal(logPath)}"`,
					'  start "" "%FALLBACK_EXE%"',
					')',
					'del /f /q "%INSTALLER%" >nul 2>&1',
					'del /f /q "%~f0" >nul 2>&1',
				];

				fs.writeFileSync(helperPath, lines.join('\r\n') + '\r\n', 'utf-8');
				const child = spawn(process.env['ComSpec'] || 'cmd.exe', ['/d', '/c', helperPath], {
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
