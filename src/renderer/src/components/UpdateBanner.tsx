import { useEffect, useState } from 'react';
import { Download, RefreshCw, Sparkles, X } from 'lucide-react';
import { unisono, type UpdateCheckResult, type UpdateProgressEvent } from '../unisono';

/**
 * Spotify / Discord style in-app self-update bar.
 * Checks GitHub Releases on startup; lets the user download and auto-install
 * the new version without leaving Unisono.
 */
export function UpdateBanner() {
	const [info, setInfo] = useState<UpdateCheckResult | null>(null);
	const [progress, setProgress] = useState<UpdateProgressEvent | null>(null);
	const [dismissed, setDismissed] = useState(false);
	const [busy, setBusy] = useState(false);
	const [errorMsg, setErrorMsg] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		const unsub = unisono.updater.onProgress(ev => {
			if (cancelled) return;
			setProgress(ev);
			if (ev.status === 'ready') {
				setBusy(false);
			} else if (ev.status === 'error') {
				setBusy(false);
				setErrorMsg(ev.error || 'Ошибка загрузки обновления');
			}
		});

		const timer = window.setTimeout(async () => {
			try {
				const cfg = await unisono.updater.getConfig();
				if (!cfg.autoCheck || !cfg.repo || cancelled) return;
				const res = await unisono.updater.check();
				if (!cancelled && res.hasUpdate) {
					setInfo(res);
					if (res.downloadedPath) {
						setProgress({
							status: 'ready',
							percent: 100,
							downloadedBytes: res.assetSizeBytes,
							totalBytes: res.assetSizeBytes,
							downloadedPath: res.downloadedPath,
						});
					}
				}
			} catch {
				// Silent on startup network error
			}
		}, 4500);

		const onManualAvailable = (e: Event) => {
			const detail = (e as CustomEvent<UpdateCheckResult>).detail;
			if (detail?.hasUpdate) {
				setDismissed(false);
				setInfo(detail);
			}
		};
		window.addEventListener('unisono:updater:available', onManualAvailable);

		return () => {
			cancelled = true;
			window.clearTimeout(timer);
			unsub();
			window.removeEventListener('unisono:updater:available', onManualAvailable);
		};
	}, []);

	if (dismissed || !info || !info.hasUpdate) return null;

	const isReady = progress?.status === 'ready' || Boolean(info.downloadedPath);
	const isDownloading = busy || progress?.status === 'downloading';

	const handleDownloadAndInstall = async () => {
		setErrorMsg(null);
		if (isReady) {
			const res = await unisono.updater.install();
			if (!res.ok && res.error) setErrorMsg(res.error);
			return;
		}
		setBusy(true);
		const res = await unisono.updater.download();
		if (!res.ok) {
			setBusy(false);
			if (res.error) setErrorMsg(res.error);
		}
	};

	return (
		<div className="fixed top-12 left-1/2 -translate-x-1/2 z-50 w-[min(560px,calc(100vw-32px))] rounded-2xl border border-accent/45 bg-card/95 backdrop-blur-xl shadow-2xl px-4 py-2.5 flex items-center gap-3 text-xs">
			<div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
				<Sparkles className="h-4 w-4" />
			</div>
			<div className="min-w-0 flex-1">
				<div className="font-semibold text-foreground truncate">
					Доступно обновление Unisono v{info.latestVersion}
				</div>
				{isDownloading ? (
					<div className="mt-1 space-y-1">
						<div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
							<div
								className="h-full bg-accent transition-all duration-200"
								style={{ width: `${Math.max(4, progress?.percent ?? 4)}%` }}
							/>
						</div>
						<div className="text-[10px] text-muted-foreground">
							Скачивание обновления... {progress?.percent ?? 0}%
						</div>
					</div>
				) : errorMsg ? (
					<div className="text-[11px] text-red-400 truncate">{errorMsg}</div>
				) : (
					<div className="text-[11px] text-muted-foreground truncate">
						{isReady
							? 'Готово к установке — Unisono сам обновится и перезапустится'
							: 'Нажми, чтобы скачать и установить прямо в приложении'}
					</div>
				)}
			</div>
			<button
				type="button"
				disabled={isDownloading}
				onClick={() => void handleDownloadAndInstall()}
				className="px-3 py-1.5 rounded-xl bg-accent text-accent-foreground font-semibold hover:opacity-90 disabled:opacity-60 transition-opacity inline-flex items-center gap-1.5 shrink-0"
			>
				{isDownloading ? (
					<RefreshCw className="h-3.5 w-3.5 animate-spin" />
				) : (
					<Download className="h-3.5 w-3.5" />
				)}
				<span>{isReady ? 'Установить и перезапустить' : 'Обновить сейчас'}</span>
			</button>
			<button
				type="button"
				aria-label="Скрыть уведомление"
				onClick={() => setDismissed(true)}
				className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
			>
				<X className="h-3.5 w-3.5" />
			</button>
		</div>
	);
}
