import { useEffect, useState } from 'react';
import { CheckCircle2, Download, RefreshCw, Sparkles } from 'lucide-react';
import { unisono, type UpdateCheckResult, type UpdateProgressEvent } from '../unisono';

export function UpdaterSettingsCard() {
	const [autoCheck, setAutoCheck] = useState(true);
	const [currentVersion, setCurrentVersion] = useState('1.6.1');
	const [checking, setChecking] = useState(false);
	const [downloading, setDownloading] = useState(false);
	const [progress, setProgress] = useState<UpdateProgressEvent | null>(null);
	const [result, setResult] = useState<UpdateCheckResult | null>(null);
	const [statusMsg, setStatusMsg] = useState<string | null>(null);
	const [errMsg, setErrMsg] = useState<string | null>(null);

	useEffect(() => {
		void unisono.updater.getConfig().then(cfg => {
			setAutoCheck(cfg.autoCheck);
			setCurrentVersion(cfg.currentVersion);
		});
		const unsub = unisono.updater.onProgress(ev => {
			setProgress(ev);
			if (ev.status === 'ready') {
				setDownloading(false);
				setStatusMsg('Обновление скачано и готово к установке!');
			} else if (ev.status === 'error') {
				setDownloading(false);
				setErrMsg(ev.error || 'Ошибка скачивания');
			}
		});
		return unsub;
	}, []);

	const handleCheck = async () => {
		setChecking(true);
		setErrMsg(null);
		setStatusMsg(null);
		try {
			const res = await unisono.updater.check();
			setResult(res);
			if (res.error) {
				setErrMsg(res.error);
			} else if (res.hasUpdate && res.latestVersion) {
				setStatusMsg(`Доступна новая версия v${res.latestVersion}!`);
				window.dispatchEvent(new CustomEvent('unisono:updater:available', { detail: res }));
			} else {
				setStatusMsg(`Установлена последняя версия (v${res.currentVersion})`);
			}
		} catch (e) {
			setErrMsg(e instanceof Error ? e.message : 'Не удалось проверить обновления');
		} finally {
			setChecking(false);
		}
	};

	const isReady = progress?.status === 'ready' || Boolean(result?.downloadedPath);

	const handleDownloadOrInstall = async () => {
		setErrMsg(null);
		if (isReady) {
			const res = await unisono.updater.install();
			if (!res.ok && res.error) setErrMsg(res.error);
			return;
		}
		setDownloading(true);
		const res = await unisono.updater.download();
		if (!res.ok) {
			setDownloading(false);
			if (res.error) setErrMsg(res.error);
		}
	};

	return (
		<div className="p-4 rounded-xl bg-background/75 border border-border/70 space-y-3">
			<div className="flex items-center justify-between gap-2">
				<div className="flex items-center gap-2">
					<Sparkles size={15} className="text-accent" />
					<span className="text-sm font-medium text-foreground">
						Встроенное автообновление (GitHub Releases)
					</span>
				</div>
				<span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-accent/15 text-accent">
					v{currentVersion}
				</span>
			</div>

			<p className="text-xs text-muted-foreground">
				Unisono автоматически проверяет новые релизы на GitHub, скачивает свежую версию и
				обновляется прямо внутри приложения.
			</p>

			<div className="flex flex-wrap items-center gap-2">
				<button
					type="button"
					disabled={checking || downloading}
					onClick={() => void handleCheck()}
					className="px-3.5 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5 transition-opacity"
				>
					<RefreshCw size={13} className={checking ? 'animate-spin' : undefined} />
					<span>{checking ? 'Проверяем...' : 'Проверить'}</span>
				</button>

				{result?.hasUpdate && (
					<button
						type="button"
						disabled={downloading}
						onClick={() => void handleDownloadOrInstall()}
						className="px-3.5 py-1.5 rounded-lg bg-background/90 border border-accent/60 text-accent text-xs font-semibold hover:bg-accent/10 disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors"
					>
						<Download size={13} />
						<span>
							{downloading
								? `Скачивание ${progress?.percent ?? 0}%...`
								: isReady
									? 'Установить и перезапустить'
									: `Обновить до v${result.latestVersion}`}
						</span>
					</button>
				)}
			</div>

			{downloading && (
				<div className="space-y-1">
					<div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
						<div
							className="h-full bg-accent transition-all duration-200"
							style={{ width: `${Math.max(4, progress?.percent ?? 4)}%` }}
						/>
					</div>
					<p className="text-[11px] text-muted-foreground">
						Загрузка обновления… {progress?.percent ?? 0}%
					</p>
				</div>
			)}

			{statusMsg && (
				<p className="text-xs text-emerald-400 inline-flex items-center gap-1.5">
					<CheckCircle2 size={13} className="shrink-0" />
					<span>{statusMsg}</span>
				</p>
			)}
			{errMsg && <p className="text-xs text-red-400">{errMsg}</p>}

			<label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none pt-0.5">
				<input
					type="checkbox"
					checked={autoCheck}
					onChange={e => {
						const next = e.target.checked;
						setAutoCheck(next);
						void unisono.updater.setConfig({ autoCheck: next });
					}}
					className="rounded border-border accent-accent"
				/>
				<span>Автоматически проверять обновления при запуске</span>
			</label>
		</div>
	);
}
