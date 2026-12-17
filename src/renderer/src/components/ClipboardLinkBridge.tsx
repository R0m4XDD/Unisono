import React, { useEffect, useRef, useState } from 'react';
import {
	Link2,
	Play,
	ListPlus,
	Download,
	X,
	Loader2,
	CheckCircle2,
	AlertCircle,
	ArrowUpRight,
	Music,
} from 'lucide-react';
import { unisono } from '../unisono';
import usePlayerStore, { type Track } from '../store/playerStore';
import { useAudioStudioStore } from '../store/audioStudioStore';
import { useImportToastStore } from '../store/importToastStore';
import type { UnifiedTrack } from '../../../shared/types';

function toPlayerTrack(ut: UnifiedTrack): Track {
	return {
		id: ut.id,
		title: ut.title,
		artist: ut.artists?.join(', ') || 'Неизвестный исполнитель',
		album: ut.album,
		duration: ut.duration,
		artwork: ut.cover,
		url: '',
		sources: ut.sources,
	};
}

interface DetectedClipUrl {
	url: string;
	source: 'YouTube' | 'SoundCloud' | 'Spotify';
	isPlaylist: boolean;
}

function detectMusicUrl(raw: string): DetectedClipUrl | null {
	const trimmed = raw.trim();
	if (!trimmed || trimmed.length > 500 || /\s/.test(trimmed)) return null;

	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		return null;
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

	const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
	const p = parsed.pathname;

	if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
		const hasList = Boolean(parsed.searchParams.get('list'));
		const hasVideo = Boolean(parsed.searchParams.get('v'));
		if (p.startsWith('/playlist') && hasList) {
			return { url: trimmed, source: 'YouTube', isPlaylist: true };
		}
		if ((p.startsWith('/watch') && hasVideo) || p.startsWith('/shorts/')) {
			return { url: trimmed, source: 'YouTube', isPlaylist: false };
		}
		return null;
	}

	if (host === 'youtu.be' && p.length > 1) {
		return { url: trimmed, source: 'YouTube', isPlaylist: false };
	}

	if (host === 'soundcloud.com' || host === 'm.soundcloud.com') {
		const parts = p.split('/').filter(Boolean);
		if (parts.length >= 2) {
			const isPlaylist = parts[1] === 'sets';
			return { url: trimmed, source: 'SoundCloud', isPlaylist };
		}
		return null;
	}

	if (host === 'open.spotify.com') {
		if (/^\/(intl-[a-z-]+\/)?(playlist|album)\/[A-Za-z0-9]+/.test(p)) {
			return { url: trimmed, source: 'Spotify', isPlaylist: true };
		}
		if (/^\/(intl-[a-z-]+\/)?track\/[A-Za-z0-9]+/.test(p)) {
			return { url: trimmed, source: 'Spotify', isPlaylist: false };
		}
		return null;
	}

	return null;
}

function formatSourceLabel(src: 'youtube' | 'soundcloud' | 'spotify'): string {
	if (src === 'spotify') return 'Spotify';
	if (src === 'soundcloud') return 'SoundCloud';
	return 'YouTube';
}

function pluralTracks(n: number): string {
	const mod10 = n % 10;
	const mod100 = n % 100;
	if (mod10 === 1 && mod100 !== 11) return 'трек';
	if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'трека';
	return 'треков';
}

export function ClipboardLinkBridge(): React.ReactElement | null {
	const clipboardWatchEnabled = useAudioStudioStore(s => s.clipboardWatchEnabled);
	const importToast = useImportToastStore(s => s.toast);
	const dismissImportToast = useImportToastStore(s => s.dismiss);
	const startImport = useImportToastStore(s => s.startImport);

	const [detected, setDetected] = useState<DetectedClipUrl | null>(null);
	const [busy, setBusy] = useState(false);
	const [statusMsg, setStatusMsg] = useState<string | null>(null);
	const lastSeenUrlRef = useRef<string>('');
	const autoHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		if (!clipboardWatchEnabled) {
			setDetected(null);
			return;
		}

		const clearTimer = (): void => {
			if (autoHideTimerRef.current) {
				clearTimeout(autoHideTimerRef.current);
				autoHideTimerRef.current = null;
			}
		};

		const checkClipboard = async (): Promise<void> => {
			try {
				const text = await unisono.clipboard.readText();
				const found = detectMusicUrl(text);
				if (!found || found.url === lastSeenUrlRef.current) return;
				lastSeenUrlRef.current = found.url;
				setStatusMsg(null);
				setDetected(found);
				clearTimer();
				autoHideTimerRef.current = setTimeout(() => {
					setDetected(curr => (curr?.url === found.url ? null : curr));
				}, 11000);
			} catch {
				// Ignore clipboard read errors
			}
		};

		const onFocus = (): void => {
			void checkClipboard();
		};

		window.addEventListener('focus', onFocus);
		return () => {
			window.removeEventListener('focus', onFocus);
			clearTimer();
		};
	}, [clipboardWatchEnabled]);

	const dismiss = (): void => {
		if (autoHideTimerRef.current) {
			clearTimeout(autoHideTimerRef.current);
			autoHideTimerRef.current = null;
		}
		setDetected(null);
		setStatusMsg(null);
	};

	const handleAction = async (mode: 'play' | 'queue' | 'import'): Promise<void> => {
		if (!detected || busy) return;
		if (autoHideTimerRef.current) {
			clearTimeout(autoHideTimerRef.current);
			autoHideTimerRef.current = null;
		}

		// Импорт плейлиста переносим в красивое фоновое угловое уведомление с прогресс-баром
		if (mode === 'import') {
			const targetUrl = detected.url;
			const srcMap: Record<DetectedClipUrl['source'], 'youtube' | 'soundcloud' | 'spotify'> = {
				YouTube: 'youtube',
				SoundCloud: 'soundcloud',
				Spotify: 'spotify',
			};
			const fallbackSource = srcMap[detected.source];
			dismiss();
			void startImport(targetUrl, { fallbackSource, autoNavigate: true });
			return;
		}

		setBusy(true);
		setStatusMsg('Ищем трек...');
		try {
			const res = await unisono.providers.importUrl(detected.url);
			if (!res || res.tracks.length === 0) {
				setStatusMsg('Не удалось загрузить трек(и) по этой ссылке');
				setBusy(false);
				return;
			}

			if (mode === 'play') {
				const tracks = res.tracks.map(toPlayerTrack);
				usePlayerStore.getState().playFromList(tracks, 0);
				dismiss();
				return;
			}

			if (mode === 'queue') {
				const store = usePlayerStore.getState();
				for (const tr of res.tracks) {
					store.addToQueue(toPlayerTrack(tr));
				}
				setStatusMsg(`Добавлено в очередь: ${res.tracks.length}`);
				window.setTimeout(dismiss, 1400);
				return;
			}
		} catch (err) {
			setStatusMsg(err instanceof Error ? err.message : 'Ошибка импорта ссылки');
		} finally {
			setBusy(false);
		}
	};

	if (!detected && !importToast) return null;

	return (
		<>
			{detected && (
				<div className="fixed bottom-24 left-4 z-[95] w-[356px] max-w-[calc(100vw-2rem)] rounded-2xl border border-border/80 bg-card/95 backdrop-blur-xl shadow-2xl p-3.5 text-foreground animate-in fade-in slide-in-from-bottom-2 duration-200">
					<div className="flex items-start justify-between gap-2">
						<div className="flex items-center gap-2 min-w-0">
							<div className="w-7 h-7 rounded-lg bg-accent/15 border border-accent/30 flex items-center justify-center shrink-0 text-accent">
								<Link2 size={14} />
							</div>
							<div className="min-w-0">
								<div className="flex items-center gap-1.5">
									<span className="text-xs font-semibold truncate">
										Ссылка из буфера ({detected.source})
									</span>
									<span className="text-[10px] px-1.5 py-0.5 rounded-md bg-accent/15 text-accent font-medium shrink-0">
										{detected.isPlaylist ? 'Плейлист' : 'Трек'}
									</span>
								</div>
								<p className="text-[11px] text-foreground/65 truncate mt-0.5">{detected.url}</p>
							</div>
						</div>
						<button
							type="button"
							onClick={dismiss}
							className="p-1 rounded-lg text-foreground/55 hover:text-foreground hover:bg-muted/60 transition-colors shrink-0"
							aria-label="Закрыть уведомление"
						>
							<X size={14} />
						</button>
					</div>

					{statusMsg && (
						<p className="text-[11px] text-accent mt-2 flex items-center gap-1.5">
							{busy && <Loader2 size={12} className="animate-spin shrink-0" />}
							<span className="truncate">{statusMsg}</span>
						</p>
					)}

					<div className="flex items-center gap-2 mt-3">
						{detected.isPlaylist ? (
							<>
								<button
									type="button"
									disabled={busy}
									onClick={() => void handleAction('import')}
									className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-accent text-accent-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50 transition-opacity"
								>
									<Download size={13} />
									<span>Импортировать</span>
								</button>
								<button
									type="button"
									disabled={busy}
									onClick={() => void handleAction('queue')}
									className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-background/80 border border-border/70 hover:bg-muted text-xs font-medium text-foreground disabled:opacity-50 transition-colors"
								>
									<ListPlus size={13} />
									<span>В очередь</span>
								</button>
							</>
						) : (
							<>
								<button
									type="button"
									disabled={busy}
									onClick={() => void handleAction('play')}
									className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-accent text-accent-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50 transition-opacity"
								>
									<Play size={13} fill="currentColor" />
									<span>Включить сейчас</span>
								</button>
								<button
									type="button"
									disabled={busy}
									onClick={() => void handleAction('queue')}
									className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-background/80 border border-border/70 hover:bg-muted text-xs font-medium text-foreground disabled:opacity-50 transition-colors"
								>
									<ListPlus size={13} />
									<span>В очередь</span>
								</button>
							</>
						)}
					</div>
				</div>
			)}

			{importToast && (
				<div className="fixed bottom-24 right-4 z-[96] w-[336px] max-w-[calc(100vw-2rem)] rounded-2xl border border-white/15 bg-card/90 backdrop-blur-2xl shadow-[0_18px_48px_rgba(0,0,0,0.48)] p-3.5 text-foreground overflow-hidden animate-in fade-in slide-in-from-bottom-3 duration-200">
					{/* Мягкий верхний блик акцента */}
					<div
						aria-hidden="true"
						className="pointer-events-none absolute inset-x-0 top-0 h-px opacity-80"
						style={{
							background:
								importToast.phase === 'done'
									? 'linear-gradient(90deg, transparent, rgb(74, 222, 128), transparent)'
									: importToast.phase === 'error'
										? 'linear-gradient(90deg, transparent, rgb(251, 113, 133), transparent)'
										: 'linear-gradient(90deg, transparent, rgb(var(--accent)), transparent)',
						}}
					/>

					<div className="flex items-start gap-3">
						{/* Миниатюра обложки или иконка статуса */}
						<div className="relative w-10 h-10 rounded-xl overflow-hidden shrink-0 border border-white/10 bg-background/70 flex items-center justify-center shadow-inner">
							{importToast.cover ? (
								<img
									src={importToast.cover}
									alt=""
									className="w-full h-full object-cover"
									draggable={false}
								/>
							) : (
								<Music size={16} className="text-muted-foreground" />
							)}
							{importToast.phase !== 'done' && importToast.phase !== 'error' && (
								<div className="absolute inset-0 bg-black/45 flex items-center justify-center">
									<Loader2 size={16} className="text-accent animate-spin" />
								</div>
							)}
							{importToast.phase === 'done' && (
								<div className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-card flex items-center justify-center">
									<CheckCircle2 size={14} className="text-emerald-400" />
								</div>
							)}
							{importToast.phase === 'error' && (
								<div className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-card flex items-center justify-center">
									<AlertCircle size={14} className="text-rose-400" />
								</div>
							)}
						</div>

						<div className="flex-1 min-w-0">
							<div className="flex items-center justify-between gap-2">
								<div className="flex items-center gap-1.5 min-w-0">
									<span className="text-xs font-semibold truncate">
										{importToast.phase === 'done'
											? 'Готово — импорт завершён'
											: importToast.phase === 'error'
												? 'Не удалось импортировать'
												: 'Импорт...'}
									</span>
									<span className="text-[10px] px-1.5 py-0.5 rounded-md bg-white/10 text-foreground/75 font-medium shrink-0">
										{formatSourceLabel(importToast.source)}
									</span>
								</div>
								<button
									type="button"
									onClick={dismissImportToast}
									className="p-1 -mr-1 -mt-1 rounded-lg text-foreground/50 hover:text-foreground hover:bg-white/10 transition-colors shrink-0"
									title="Закрыть"
									aria-label="Закрыть уведомление импорта"
								>
									<X size={13} />
								</button>
							</div>

							{importToast.phase === 'error' ? (
								<p className="text-[11px] text-rose-300/90 mt-1 line-clamp-2">
									{importToast.errorMessage}
								</p>
							) : importToast.phase === 'done' ? (
								<div className="flex items-center justify-between gap-2 mt-1">
									<p className="text-[11px] text-foreground/75 truncate">
										«{importToast.playlistName}»
										{typeof importToast.tracksCount === 'number' &&
											` • ${importToast.tracksCount} ${pluralTracks(importToast.tracksCount)}`}
									</p>
									{importToast.playlistId && (
										<button
											type="button"
											onClick={() => {
												window.location.hash = `#/playlist/${importToast.playlistId}`;
												dismissImportToast();
											}}
											className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-accent/20 hover:bg-accent/30 border border-accent/40 text-accent text-[11px] font-semibold transition-colors shrink-0"
										>
											<span>Открыть</span>
											<ArrowUpRight size={12} />
										</button>
									)}
								</div>
							) : (
								<>
									<div className="flex items-center justify-between gap-2 mt-0.5">
										<p className="text-[11px] text-foreground/80 font-medium truncate">
											{importToast.playlistName}
										</p>
										{importToast.total > 0 && (
											<span className="text-[10px] tabular-nums text-accent font-semibold shrink-0">
												{importToast.current}/{importToast.total}
											</span>
										)}
									</div>
									{importToast.trackTitle && (
										<p className="text-[10px] text-muted-foreground truncate mt-0.5">
											{importToast.trackTitle}
										</p>
									)}
								</>
							)}
						</div>
					</div>

					{/* Живая полоса прогресса */}
					{importToast.phase !== 'error' && (
						<div className="mt-3 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
							<div
								className={
									importToast.phase === 'done'
										? 'h-full rounded-full bg-emerald-400 transition-all duration-500 ease-out'
										: importToast.total === 0
											? 'h-full rounded-full bg-accent animate-pulse transition-all duration-300 ease-out'
											: 'h-full rounded-full bg-accent transition-all duration-300 ease-out'
								}
								style={{
									width: `${importToast.phase === 'done' ? 100 : Math.max(8, importToast.percent)}%`,
									boxShadow:
										importToast.phase === 'done'
											? '0 0 12px rgba(74, 222, 128, 0.55)'
											: '0 0 12px rgba(var(--accent), 0.65)',
								}}
							/>
						</div>
					)}
				</div>
			)}
		</>
	);
}
