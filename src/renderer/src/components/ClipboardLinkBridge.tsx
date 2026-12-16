import React, { useEffect, useRef, useState } from 'react';
import { Link2, Play, ListPlus, Download, X, Loader2 } from 'lucide-react';
import { unisono } from '../unisono';
import usePlayerStore, { type Track } from '../store/playerStore';
import { useAudioStudioStore } from '../store/audioStudioStore';
import { useLibraryStore } from '../store/libraryStore';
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
	const path = parsed.pathname;

	if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
		const hasList = Boolean(parsed.searchParams.get('list'));
		const hasVideo = Boolean(parsed.searchParams.get('v'));
		if (path.startsWith('/playlist') && hasList) {
			return { url: trimmed, source: 'YouTube', isPlaylist: true };
		}
		if ((path.startsWith('/watch') && hasVideo) || path.startsWith('/shorts/')) {
			return { url: trimmed, source: 'YouTube', isPlaylist: false };
		}
		return null;
	}

	if (host === 'youtu.be' && path.length > 1) {
		return { url: trimmed, source: 'YouTube', isPlaylist: false };
	}

	if (host === 'soundcloud.com' || host === 'm.soundcloud.com') {
		const parts = path.split('/').filter(Boolean);
		if (parts.length >= 2) {
			const isPlaylist = parts[1] === 'sets';
			return { url: trimmed, source: 'SoundCloud', isPlaylist };
		}
		return null;
	}

	if (host === 'open.spotify.com') {
		if (/^\/(intl-[a-z-]+\/)?(playlist|album)\/[A-Za-z0-9]+/.test(path)) {
			return { url: trimmed, source: 'Spotify', isPlaylist: true };
		}
		if (/^\/(intl-[a-z-]+\/)?track\/[A-Za-z0-9]+/.test(path)) {
			return { url: trimmed, source: 'Spotify', isPlaylist: false };
		}
		return null;
	}

	return null;
}

export function ClipboardLinkBridge(): React.ReactElement | null {
	const clipboardWatchEnabled = useAudioStudioStore(s => s.clipboardWatchEnabled);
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
		setBusy(true);
		setStatusMsg(mode === 'import' ? 'Импортируем треки...' : 'Ищем трек...');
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

			// Import into a new playlist
			const playlistName = res.name?.trim() || `${detected.source} Импорт`;
			const playlist = await unisono.playlists.create(playlistName);
			for (const tr of res.tracks) {
				await unisono.playlists.addTrack(playlist.id, tr);
			}
			await useLibraryStore.getState().loadPlaylists();
			setStatusMsg(`Создан плейлист «${playlist.name}» (${res.tracks.length} треков)`);
			window.location.hash = `#/playlist/${playlist.id}`;
			window.setTimeout(dismiss, 1600);
		} catch (err) {
			setStatusMsg(err instanceof Error ? err.message : 'Ошибка импорта ссылки');
		} finally {
			setBusy(false);
		}
	};

	if (!detected) return null;

	return (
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
	);
}
