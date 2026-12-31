import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Film, Loader2, Maximize2, Music2, RotateCcw, VolumeX, X } from 'lucide-react';
import { unisono, MusicVideoResult } from '../unisono';
import { cn } from '../lib/utils';

export interface MusicVideoStageProps {
	track: { id: string; title: string; artist: string; artwork?: string; duration?: number } | null;
	isPlaying: boolean;
	currentTime: number;
	mode: 'focus' | 'modal';
	onClose?: () => void;
	onExpandFocus?: () => void;
}

// Module-level cache keyed by track.id so toggling between modal and Focus never re-fetches.
// Negative ("not found") entries expire after 25s so transient network/probe glitches never stick.
const MV_POSITIVE_TTL_MS = 25 * 60 * 1000;
const MV_NEGATIVE_TTL_MS = 25 * 1000;
const MV_CACHE_MAX_ENTRIES = 40;
const mvCache = new Map<string, { value: MusicVideoResult | null; expiresAt: number }>();
const mvInFlight = new Map<string, Promise<MusicVideoResult | null>>();

function setCachedMv(trackId: string, value: MusicVideoResult | null): void {
	if (mvCache.size >= MV_CACHE_MAX_ENTRIES && !mvCache.has(trackId)) {
		const oldestKey = mvCache.keys().next().value;
		if (oldestKey !== undefined) mvCache.delete(oldestKey);
	}
	mvCache.set(trackId, {
		value,
		expiresAt: Date.now() + (value ? MV_POSITIVE_TTL_MS : MV_NEGATIVE_TTL_MS),
	});
}

function getCachedMv(trackId: string): { hit: boolean; value: MusicVideoResult | null } {
	const entry = mvCache.get(trackId);
	if (!entry) return { hit: false, value: null };
	if (entry.expiresAt <= Date.now()) {
		mvCache.delete(trackId);
		return { hit: false, value: null };
	}
	return { hit: true, value: entry.value };
}

function fetchMusicVideoCached(
	trackId: string,
	title: string,
	artist: string,
	forceRefresh = false
): Promise<MusicVideoResult | null> {
	if (forceRefresh) {
		mvCache.delete(trackId);
		mvInFlight.delete(trackId);
	} else {
		const cached = getCachedMv(trackId);
		if (cached.hit) {
			return Promise.resolve(cached.value);
		}
		const existing = mvInFlight.get(trackId);
		if (existing) return existing;
	}

	const req = unisono.providers
		.findMusicVideo(title, artist, forceRefresh)
		.then(result => {
			const value = result ?? null;
			setCachedMv(trackId, value);
			return value;
		})
		.catch(() => null)
		.finally(() => {
			mvInFlight.delete(trackId);
		});

	mvInFlight.set(trackId, req);
	return req;
}

export function MusicVideoStage({
	track,
	isPlaying,
	currentTime,
	mode,
	onClose,
	onExpandFocus,
}: MusicVideoStageProps): React.ReactElement {
	const trackId = track?.id ?? '';
	const trackTitle = track?.title ?? '';
	const trackArtist = track?.artist ?? '';
	const trackArtwork = track?.artwork;

	const [mv, setMv] = useState<MusicVideoResult | null>(() => {
		if (!trackId) return null;
		const cached = getCachedMv(trackId);
		return cached.hit ? cached.value : null;
	});
	const [loading, setLoading] = useState<boolean>(() =>
		Boolean(trackId && !getCachedMv(trackId).hit)
	);
	const [videoError, setVideoError] = useState<boolean>(false);
	const [videoReady, setVideoReady] = useState<boolean>(false);
	const [streamVersion, setStreamVersion] = useState<number>(0);

	const videoRef = useRef<HTMLVideoElement | null>(null);
	const isPlayingRef = useRef<boolean>(isPlaying);
	const currentTimeRef = useRef<number>(currentTime);
	const autoRetryUsedRef = useRef<boolean>(false);

	isPlayingRef.current = isPlaying;
	currentTimeRef.current = currentTime;

	useEffect(() => {
		setVideoError(false);
		setVideoReady(false);
		autoRetryUsedRef.current = false;

		if (!trackId || !trackTitle) {
			setMv(null);
			setLoading(false);
			return;
		}

		const cached = getCachedMv(trackId);
		if (cached.hit) {
			setMv(cached.value);
			setLoading(false);
			return;
		}

		let cancelled = false;
		setMv(null);
		setLoading(true);

		fetchMusicVideoCached(trackId, trackTitle, trackArtist, false).then(result => {
			if (!cancelled) {
				setMv(result);
				setLoading(false);
			}
		});

		return () => {
			cancelled = true;
		};
	}, [trackId, trackTitle, trackArtist]);

	const handleReloadStream = useCallback(() => {
		if (!trackId || !trackTitle) return;
		setVideoError(false);
		setVideoReady(false);
		setLoading(true);
		void fetchMusicVideoCached(trackId, trackTitle, trackArtist, true).then(result => {
			setMv(result);
			setStreamVersion(v => v + 1);
			setLoading(false);
			if (!result) {
				setVideoError(true);
			}
		});
	}, [trackId, trackTitle, trackArtist]);

	const handleVideoError = useCallback(() => {
		if (!autoRetryUsedRef.current && trackId && trackTitle) {
			autoRetryUsedRef.current = true;
			console.warn(
				`[MusicVideoStage] Video playback error for "${trackTitle}", refreshing stream URL...`
			);
			setVideoReady(false);
			void fetchMusicVideoCached(trackId, trackTitle, trackArtist, true).then(result => {
				if (result) {
					setMv(result);
					setStreamVersion(v => v + 1);
					setVideoError(false);
				} else {
					setVideoError(true);
				}
			});
			return;
		}
		setVideoError(true);
	}, [trackId, trackTitle, trackArtist]);

	const syncVideoPlayback = (
		video: HTMLVideoElement,
		targetTime: number,
		shouldPlay: boolean
	): void => {
		const dur = video.duration;
		const hasValidDur = Number.isFinite(dur) && dur > 0;

		if (video.readyState >= 1 && !video.seeking && hasValidDur && targetTime < dur) {
			if (Math.abs(video.currentTime - targetTime) > 1.25) {
				try {
					video.currentTime = Math.max(0, targetTime);
				} catch {
					// Ignore seek errors while media buffer is still initializing
				}
			}
		}

		if (shouldPlay && (!hasValidDur || targetTime < dur - 0.1)) {
			if (video.paused) {
				void video.play().catch(() => undefined);
			}
		} else if (!video.paused) {
			video.pause();
		}
	};

	useEffect(() => {
		const video = videoRef.current;
		if (!video || !mv || videoError) return;
		syncVideoPlayback(video, currentTime, isPlaying);
	}, [currentTime, isPlaying, mv, videoError]);

	// Explicitly release decoded video frame buffers on unmount or source switch
	useEffect(() => {
		const video = videoRef.current;
		return () => {
			if (!video) return;
			try {
				video.pause();
				video.removeAttribute('src');
				video.load();
			} catch {
				// Ignore teardown errors
			}
		};
	}, [mv?.videoId, streamVersion]);

	const handleVideoMetadata = (): void => {
		const video = videoRef.current;
		if (!video) return;
		setVideoReady(true);
		syncVideoPlayback(video, currentTimeRef.current, isPlayingRef.current);
	};

	const isModal = mode === 'modal';

	return (
		<div
			className={cn(
				'relative w-full overflow-hidden bg-card/85 border border-border/60 text-foreground select-none',
				isModal
					? 'rounded-3xl shadow-2xl aspect-video max-h-[76vh]'
					: 'rounded-2xl shadow-xl aspect-video w-full h-full'
			)}
		>
			{/* Ambient blurred artwork background */}
			{trackArtwork && (
				<img
					src={trackArtwork}
					alt=""
					aria-hidden="true"
					className="absolute inset-0 w-full h-full object-cover scale-115 blur-3xl opacity-30 pointer-events-none"
					draggable={false}
				/>
			)}
			<div className="absolute inset-0 bg-gradient-to-t from-background/90 via-background/35 to-background/60 pointer-events-none" />

			{/* Video layer */}
			{mv && !videoError && (
				<video
					ref={videoRef}
					key={`${mv.videoId}-${streamVersion}`}
					src={mv.streamUrl}
					poster={mv.thumbnail || trackArtwork}
					muted
					playsInline
					preload="auto"
					onLoadedMetadata={handleVideoMetadata}
					onCanPlay={handleVideoMetadata}
					onError={handleVideoError}
					className={cn(
						'relative z-10 w-full h-full object-cover transition-opacity duration-500',
						videoReady ? 'opacity-100' : 'opacity-65'
					)}
				/>
			)}

			{/* Top overlay controls & sync badge */}
			<div className="absolute top-0 inset-x-0 z-20 flex items-center justify-between gap-2 p-3 sm:p-4 bg-gradient-to-b from-background/80 via-background/40 to-transparent">
				<div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-card/75 backdrop-blur-xl border border-border/50 text-[11px] font-medium text-foreground/90 min-w-0">
					<Film size={12} className="text-accent shrink-0" />
					<span className="truncate">Клип синхронизирован со звуком плеера</span>
					<VolumeX size={11} className="text-muted-foreground shrink-0 ml-0.5" />
				</div>

				{isModal && (onExpandFocus || onClose) && (
					<div className="flex items-center gap-1.5 shrink-0">
						{onExpandFocus && (
							<button
								type="button"
								onClick={onExpandFocus}
								className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-card/80 hover:bg-card border border-border/60 text-xs font-medium text-foreground transition-colors backdrop-blur-xl"
							>
								<Maximize2 size={13} className="text-accent" />
								<span>Открыть в Focus</span>
							</button>
						)}
						{onClose && (
							<button
								type="button"
								onClick={onClose}
								aria-label="Закрыть клип"
								title="Закрыть"
								className="p-1.5 rounded-full bg-card/80 hover:bg-card border border-border/60 text-muted-foreground hover:text-foreground transition-colors backdrop-blur-xl"
							>
								<X size={15} />
							</button>
						)}
					</div>
				)}
			</div>

			{/* Loading state */}
			{loading && (
				<div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 p-6 text-center">
					<div className="w-12 h-12 rounded-2xl bg-card/80 backdrop-blur-xl border border-border/60 flex items-center justify-center shadow-lg">
						<Loader2 size={22} className="text-accent animate-spin" />
					</div>
					<div className="space-y-1 max-w-sm">
						<p className="text-sm font-semibold text-foreground">Ищем официальный клип…</p>
						{track && (
							<p className="text-xs text-muted-foreground truncate">
								{track.artist} — {track.title}
							</p>
						)}
					</div>
				</div>
			)}

			{/* Fallback state when no MV found or stream failed */}
			{!loading && (!mv || videoError) && (
				<div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 p-6 text-center">
					<div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl overflow-hidden bg-muted/80 border border-border/60 shadow-2xl flex items-center justify-center">
						{trackArtwork ? (
							<img
								src={trackArtwork}
								alt={trackTitle}
								className="w-full h-full object-cover"
								draggable={false}
							/>
						) : (
							<Music2 size={32} className="text-muted-foreground" />
						)}
					</div>
					<div className="space-y-1 max-w-md">
						<p className="text-sm sm:text-base font-semibold text-foreground">
							{mv && videoError
								? 'Не удалось загрузить видеопоток клипа'
								: 'Официальный клип для этого трека не найден'}
						</p>
						{track && (
							<p className="text-xs text-muted-foreground truncate">
								{track.artist} — {track.title}
							</p>
						)}
					</div>
					{track && (
						<button
							type="button"
							onClick={handleReloadStream}
							className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-card/85 hover:bg-card border border-border/60 text-xs font-medium text-foreground transition-colors"
						>
							<RotateCcw size={13} className="text-accent" />
							<span>Повторить</span>
						</button>
					)}
				</div>
			)}

			{/* Bottom metadata bar when MV is active */}
			{!loading && mv && !videoError && (
				<div className="absolute bottom-0 inset-x-0 z-20 px-4 py-3 bg-gradient-to-t from-background/90 via-background/55 to-transparent pointer-events-none">
					<p className="text-xs sm:text-sm font-semibold text-foreground truncate">{mv.title}</p>
					{mv.channel && <p className="text-[11px] text-muted-foreground truncate">{mv.channel}</p>}
				</div>
			)}
		</div>
	);
}

export default MusicVideoStage;
