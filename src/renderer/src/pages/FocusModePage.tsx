import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
	X,
	Play,
	Pause,
	SkipBack,
	SkipForward,
	Repeat,
	Repeat1,
	Shuffle,
	VolumeX,
	Volume1,
	Volume2,
	Music,
	Sparkles,
	Eye,
	EyeOff,
	RotateCcw,
	ThumbsDown,
	Activity,
	Disc3,
	Columns2,
	Clock,
	Square,
	SlidersHorizontal,
	Film,
	Frame,
	Waves,
	Type,
	Languages,
	MicOff,
	Search,
	Edit3,
} from 'lucide-react';
import { EqualizerModal } from '../components/EqualizerPanel';
import { MusicVideoStage } from '../components/MusicVideoStage';
import { playerEngine } from '@renderer/audio/PlayerEngine';
import { useEqStore } from '../store/eqStore';
import { useAudioStudioStore, useHasActiveAudioFx } from '../store/audioStudioStore';
import { cn } from '@renderer/lib/utils';
import usePlayerStore from '@renderer/store/playerStore';
import { usePetStore } from '@renderer/store/petStore';
import { useThemeStore, type FocusStyleMode } from '@renderer/store/themeStore';
import { KaraokeDisplay, KaraokeLyricsStatus } from '@renderer/components/KaraokeDisplay';
import { MiniEqualizer } from '@renderer/components/ui/MiniEqualizer';
import {
	AudioVisualizer,
	useVisualizerMode,
	VISUALIZER_LABELS,
} from '@renderer/components/AudioVisualizer';
import { unisono } from '@renderer/unisono';
import { LyricsMode, WaveMode } from '@shared/types';

const IDLE_TIMEOUT_MS = 3000;

const FOCUS_STYLE_OPTIONS: Array<{
	id: FocusStyleMode;
	label: string;
	Icon: React.ComponentType<{ size?: string | number; className?: string }>;
}> = [
	{ id: 'center', label: 'Центр', Icon: Square },
	{ id: 'vinyl', label: 'Винил', Icon: Disc3 },
	{ id: 'split', label: 'Сцена', Icon: Columns2 },
	{ id: 'clock', label: 'Часы', Icon: Clock },
	{ id: 'mv', label: 'Клип', Icon: Film },
	{ id: 'poster', label: 'Постер', Icon: Frame },
	{ id: 'spectrum', label: 'Спектр', Icon: Waves },
	{ id: 'kinetic', label: 'Кинетика', Icon: Type },
];

function RadialSpectrumCanvas({ isPlaying }: { isPlaying: boolean }): React.ReactElement {
	const canvasRef = useRef<HTMLCanvasElement | null>(null);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		const size = 400;
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		canvas.width = size * dpr;
		canvas.height = size * dpr;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

		const bars = 64;
		const smooth = new Float32Array(bars);
		let freqBuf: Uint8Array<ArrayBuffer> | null = null;
		let rafId = 0;

		const getAccent = (): string => {
			const raw = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
			const nums = raw.match(/\d+/g);
			return nums && nums.length >= 3 ? `${nums[0]}, ${nums[1]}, ${nums[2]}` : '139, 92, 246';
		};

		const render = () => {
			ctx.clearRect(0, 0, size, size);
			const cx = size / 2;
			const cy = size / 2;
			const baseRadius = 112;
			const accent = getAccent();

			const analyser = playerEngine.getAnalyser();
			if (analyser && isPlaying) {
				if (!freqBuf || freqBuf.length !== analyser.frequencyBinCount) {
					freqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
				}
				analyser.getByteFrequencyData(freqBuf);
				for (let i = 0; i < bars; i++) {
					const idx = Math.floor((i / bars) * Math.min(freqBuf.length * 0.65, 160));
					const target = (freqBuf[idx] ?? 0) / 255;
					smooth[i] += (target - smooth[i]) * (target > smooth[i] ? 0.35 : 0.14);
				}
			} else {
				for (let i = 0; i < bars; i++) smooth[i] *= 0.88;
			}

			// Внутреннее неоновое кольцо
			ctx.beginPath();
			ctx.arc(cx, cy, baseRadius - 2, 0, Math.PI * 2);
			ctx.strokeStyle = `rgba(${accent}, 0.45)`;
			ctx.lineWidth = 2;
			ctx.stroke();

			for (let i = 0; i < bars; i++) {
				const angle = (i / bars) * Math.PI * 2 - Math.PI / 2;
				const amp = Math.max(0.05, smooth[i]);
				const barLen = 8 + amp * 74;
				const x0 = cx + Math.cos(angle) * baseRadius;
				const y0 = cy + Math.sin(angle) * baseRadius;
				const x1 = cx + Math.cos(angle) * (baseRadius + barLen);
				const y1 = cy + Math.sin(angle) * (baseRadius + barLen);

				ctx.beginPath();
				ctx.moveTo(x0, y0);
				ctx.lineTo(x1, y1);
				ctx.strokeStyle = `rgba(${accent}, ${0.35 + amp * 0.65})`;
				ctx.lineWidth = 4;
				ctx.lineCap = 'round';
				ctx.stroke();
			}

			rafId = requestAnimationFrame(render);
		};

		rafId = requestAnimationFrame(render);
		return () => cancelAnimationFrame(rafId);
	}, [isPlaying]);

	return (
		<canvas
			ref={canvasRef}
			className="w-[340px] h-[340px] sm:w-[400px] sm:h-[400px] pointer-events-none"
		/>
	);
}

function formatTime(seconds: number): string {
	if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
	const mins = Math.floor(seconds / 60);
	const secs = Math.floor(seconds % 60);
	return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function formatOffset(offsetMs: number): string {
	const sec = offsetMs / 1000;
	const num = Number.isInteger(sec) ? String(sec) : sec.toFixed(1);
	return `${offsetMs > 0 ? '+' : ''}${num} с`;
}

export function FocusModePage(): React.ReactElement {
	const [eqOpen, setEqOpen] = useState(false);
	const eqEnabled = useEqStore(s => s.enabled);
	const hasActiveFx = useHasActiveAudioFx();
	const navigate = useNavigate();

	const {
		currentTrack,
		isPlaying,
		togglePlay,
		seek,
		volume,
		setVolume,
		isMuted,
		toggleMute,
		currentTime,
		duration,
		toggleAutoWave,
		autoWaveEnabled,
		waveMode,
		setWaveMode,
		dislikeCurrentTrack,
		lyricsMode,
		setLyricsMode,
		nextTrack,
		prevTrack,
		cycleRepeat,
		toggleShuffle,
		repeat,
		shuffle,
	} = usePlayerStore();

	const focusStyle = useThemeStore(s => s.focusStyle);
	const setFocusStyle = useThemeStore(s => s.setFocusStyle);

	const [showControls, setShowControls] = useState(true);
	const [lyricsHidden, setLyricsHidden] = useState(false);
	const karaokeMode = useAudioStudioStore(s => s.karaokeMode);
	const setKaraokeMode = useAudioStudioStore(s => s.setKaraokeMode);
	const [showFocusRomaji, setShowFocusRomaji] = useState<boolean>(() => {
		try {
			return localStorage.getItem('unisono-lyrics-romaji') === '1';
		} catch {
			return false;
		}
	});
	const [showFocusTranslation, setShowFocusTranslation] = useState<boolean>(() => {
		try {
			return localStorage.getItem('unisono-lyrics-translate') === '1';
		} catch {
			return false;
		}
	});
	const [focusTargetLang, setFocusTargetLang] = useState<'ru' | 'uk' | 'en'>(() => {
		try {
			const saved = localStorage.getItem('unisono-lyrics-lang');
			return saved === 'uk' || saved === 'en' ? saved : 'ru';
		} catch {
			return 'ru';
		}
	});

	useEffect(() => {
		const syncPrefs = (): void => {
			try {
				setShowFocusRomaji(localStorage.getItem('unisono-lyrics-romaji') === '1');
				setShowFocusTranslation(localStorage.getItem('unisono-lyrics-translate') === '1');
				const lang = localStorage.getItem('unisono-lyrics-lang');
				setFocusTargetLang(lang === 'uk' || lang === 'en' ? lang : 'ru');
			} catch {
				// Ignore storage errors
			}
		};
		window.addEventListener('unisono:lyrics:prefs', syncPrefs);
		return () => window.removeEventListener('unisono:lyrics:prefs', syncPrefs);
	}, []);

	const toggleFocusRomaji = (): void => {
		const next = !showFocusRomaji;
		setShowFocusRomaji(next);
		try {
			localStorage.setItem('unisono-lyrics-romaji', next ? '1' : '0');
		} catch {
			// Ignore storage errors
		}
		window.dispatchEvent(new Event('unisono:lyrics:prefs'));
	};

	const toggleFocusTranslation = (): void => {
		const next = !showFocusTranslation;
		setShowFocusTranslation(next);
		try {
			localStorage.setItem('unisono-lyrics-translate', next ? '1' : '0');
		} catch {
			// Ignore storage errors
		}
		window.dispatchEvent(new Event('unisono:lyrics:prefs'));
	};

	const cycleFocusTargetLang = (): void => {
		const order: Array<'ru' | 'uk' | 'en'> = ['ru', 'uk', 'en'];
		const next = order[(order.indexOf(focusTargetLang) + 1) % order.length];
		setFocusTargetLang(next);
		try {
			localStorage.setItem('unisono-lyrics-lang', next);
		} catch {
			// Ignore storage errors
		}
		window.dispatchEvent(new Event('unisono:lyrics:prefs'));
	};

	const triggerFocusLyricsSearch = (): void => {
		setLyricsHidden(false);
		window.dispatchEvent(
			new CustomEvent('unisono:lyrics:openSearch', { detail: { variant: 'focus' } })
		);
	};

	const triggerFocusLyricsEditor = (): void => {
		setLyricsHidden(false);
		window.dispatchEvent(
			new CustomEvent('unisono:lyrics:openEditor', { detail: { variant: 'focus' } })
		);
	};
	const [visualizerMode, , cycleVisualizer] = useVisualizerMode();
	const [artworkError, setArtworkError] = useState(false);
	const [now, setNow] = useState(() => new Date());
	const {
		enabled: petEnabled,
		isHiding: petHiding,
		triggerHideAndSeek,
		revealFromHiding,
	} = usePetStore();
	const [offsetMs, setOffsetMs] = useState(0);
	const [lyricsStatus, setLyricsStatus] = useState<KaraokeLyricsStatus>({
		loading: true,
		hasLyrics: false,
		isSynced: false,
		offsetMs: 0,
	});

	const [isExiting, setIsExiting] = useState(false);
	const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		return () => {
			if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
		};
	}, []);

	useEffect(() => {
		if (focusStyle !== 'clock') return;
		setNow(new Date());
		const id = window.setInterval(() => setNow(new Date()), 1000);
		return () => window.clearInterval(id);
	}, [focusStyle]);

	const handleExitFocusMode = useCallback(() => {
		if (isExiting) return;
		setIsExiting(true);
		exitTimerRef.current = setTimeout(() => {
			if (window.history.length > 1) {
				navigate(-1);
			} else {
				navigate('/', { replace: true });
			}
		}, 220);
	}, [isExiting, navigate]);

	const resetIdleTimer = useCallback(() => {
		setShowControls(true);
		if (idleTimerRef.current) {
			clearTimeout(idleTimerRef.current);
		}
		idleTimerRef.current = setTimeout(() => {
			setShowControls(false);
		}, IDLE_TIMEOUT_MS);
	}, []);

	useEffect(() => {
		setOffsetMs(0);
		setArtworkError(false);
	}, [currentTrack?.id, currentTrack?.artwork]);

	useEffect(() => {
		resetIdleTimer();

		const handleActivity = (): void => {
			resetIdleTimer();
		};

		const handleKeyDown = (e: KeyboardEvent): void => {
			resetIdleTimer();
			if (e.key === 'Escape') {
				handleExitFocusMode();
				return;
			}
			const target = e.target as HTMLElement | null;
			const tagName = target?.tagName;
			if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'BUTTON') {
				return;
			}
			if (e.code === 'Space') {
				e.preventDefault();
				void togglePlay();
			} else if (e.key.toLowerCase() === 'm') {
				toggleMute();
			} else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
				e.preventDefault();
				const st = usePlayerStore.getState();
				const step =
					Math.max(1, Math.min(100, useAudioStudioStore.getState().volumeStepPercent || 5)) / 100;
				const base = st.isMuted ? 0 : st.volume;
				const delta = e.key === 'ArrowUp' ? step : -step;
				const next = Math.max(0, Math.min(1, Math.round((base + delta) * 100) / 100));
				st.setVolume(next);
			}
		};

		window.addEventListener('mousemove', handleActivity, { passive: true });
		window.addEventListener('mousedown', handleActivity, { passive: true });
		window.addEventListener('touchstart', handleActivity, { passive: true });
		window.addEventListener('keydown', handleKeyDown);

		return () => {
			if (idleTimerRef.current) {
				clearTimeout(idleTimerRef.current);
			}
			window.removeEventListener('mousemove', handleActivity);
			window.removeEventListener('mousedown', handleActivity);
			window.removeEventListener('touchstart', handleActivity);
			window.removeEventListener('keydown', handleKeyDown);
		};
	}, [resetIdleTimer, handleExitFocusMode, togglePlay, toggleMute]);

	const handleLyricsStatusChange = useCallback((status: KaraokeLyricsStatus) => {
		setLyricsStatus(status);
		setOffsetMs(status.offsetMs);
	}, []);

	const handleAdjustOffset = async (deltaMs: number): Promise<void> => {
		if (!currentTrack) return;
		const nextOffset = offsetMs + deltaMs;
		setOffsetMs(nextOffset);
		try {
			await unisono.lyrics.setOffset(currentTrack.artist, currentTrack.title, nextOffset);
		} catch (e) {
			console.error('Не удалось сохранить сдвиг текста:', e);
		}
	};

	const handleResetOffset = async (): Promise<void> => {
		if (!currentTrack) return;
		setOffsetMs(0);
		try {
			await unisono.lyrics.setOffset(currentTrack.artist, currentTrack.title, 0);
		} catch (e) {
			console.error('Не удалось сбросить сдвиг текста:', e);
		}
	};

	const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
	const displayVolume = isMuted ? 0 : Math.max(0, Math.min(1, volume));
	const volumePercent = Math.round(displayVolume * 100);
	const showLyricsColumn = focusStyle === 'split' && !lyricsHidden;

	const repeatTitle =
		repeat === 'one'
			? 'Повтор: один трек'
			: repeat === 'all'
				? 'Повтор: вся очередь'
				: 'Повтор выключен';

	const clockTime = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
	const clockDate = now
		.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })
		.toUpperCase();

	if (!currentTrack) {
		return createPortal(
			<div
				className="fixed inset-0 z-[9990] bg-[#09090d] flex items-center justify-center select-none"
				data-focus-mode="true"
			>
				<div className="text-center px-6">
					<div className="w-16 h-16 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mx-auto mb-4 text-white/60">
						<Music size={30} />
					</div>
					<p className="text-xl font-semibold text-white mb-1">Режим фокуса</p>
					<p className="text-sm text-white/60 mb-5">Сейчас ничего не воспроизводится</p>
					<button
						type="button"
						onClick={handleExitFocusMode}
						className="px-5 py-2.5 rounded-xl bg-white text-black font-medium text-sm hover:bg-white/90 transition-colors"
					>
						Вернуться в плеер
					</button>
					{petEnabled && (
						<div className="mt-3 flex items-center justify-center gap-2 text-xs text-muted-foreground">
							<button
								type="button"
								onClick={() => (petHiding ? revealFromHiding() : triggerHideAndSeek('focus-peek'))}
								className="px-3 py-1 rounded-full bg-accent/15 border border-accent/40 text-foreground hover:bg-accent/25 transition-colors"
							>
								{petHiding ? 'Найти питомца у трека' : 'Спрятать за треком («Найди меня»)'}
							</button>
						</div>
					)}
				</div>
			</div>,
			document.body
		);
	}

	return createPortal(
		<div
			data-focus-mode="true"
			data-focus-style={focusStyle}
			className={cn(
				'fixed inset-0 z-[9990] bg-[#08080c] overflow-hidden select-none',
				!showControls && 'cursor-none',
				isExiting && 'unisono-focus-out'
			)}
			onMouseMove={resetIdleTimer}
			onClick={resetIdleTimer}
		>
			{/* Плотный размытый фон из обложки трека */}
			<div className="absolute inset-0 overflow-hidden pointer-events-none bg-[#08080c]">
				{currentTrack.artwork && !artworkError ? (
					<img
						src={currentTrack.artwork}
						alt=""
						aria-hidden="true"
						referrerPolicy="no-referrer"
						onError={() => setArtworkError(true)}
						className={cn(
							'absolute inset-0 w-full h-full object-cover transition-all duration-700 unisono-cover-enter',
							isPlaying && 'unisono-focus-bg-breathe'
						)}
						style={{
							filter:
								focusStyle === 'clock'
									? 'blur(84px) brightness(0.32) saturate(1.5)'
									: 'blur(64px) brightness(0.36) saturate(1.45)',
							transform: 'scale(1.28)',
						}}
					/>
				) : (
					<div
						className="absolute inset-0 transition-all duration-700"
						style={{
							background: 'radial-gradient(circle at 30% 30%, #2a2140, #09090f 72%)',
						}}
					/>
				)}
				<div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/30 to-black/80" />
				<AudioVisualizer
					variant="focus"
					className={cn(
						'absolute inset-x-0 bottom-0 w-full',
						focusStyle === 'clock' ? 'h-32 opacity-70' : 'h-44 opacity-80'
					)}
				/>
			</div>

			{/* Верхняя полоса перетаскивания */}
			<div className="unisono-focus-drag absolute top-0 inset-x-0 h-6 z-20" />

			<div className="relative z-10 flex flex-col h-full w-full px-8 pt-7 pb-6">
				{/* Верхний HUD */}
				<div
					className={cn(
						'flex items-center justify-between gap-4 shrink-0 transition-opacity duration-500',
						showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
					)}
				>
					{/* Переключатель 4 стилей Focus Mode */}
					<div className="flex items-center gap-1 p-1 rounded-full bg-black/45 backdrop-blur-xl border border-white/15 shadow-xl">
						{FOCUS_STYLE_OPTIONS.map(({ id, label, Icon }) => (
							<button
								key={id}
								type="button"
								onClick={() => setFocusStyle(id)}
								className={cn(
									'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-all',
									focusStyle === id
										? 'bg-white text-black shadow-sm'
										: 'text-white/70 hover:text-white hover:bg-white/10'
								)}
								title={`Стиль: ${label}`}
							>
								<Icon size={13} />
								<span className="hidden md:inline">{label}</span>
							</button>
						))}
					</div>

					{/* Центр HUD: текст + визуализатор */}
					<div className="unisono-focus-hud-in flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-full bg-black/45 backdrop-blur-xl border border-white/15 shadow-xl">
						{(focusStyle === 'split' || focusStyle === 'kinetic') && (
							<>
								{(
									[
										['word', 'По словам'],
										['line', 'По строкам'],
										['off', 'Выкл'],
									] as [LyricsMode, string][]
								).map(([modeId, label]) => (
									<button
										key={modeId}
										type="button"
										onClick={() => setLyricsMode(modeId)}
										className={cn(
											'px-3 py-1 rounded-full text-xs font-medium transition-all',
											lyricsMode === modeId
												? 'bg-white text-black shadow-sm'
												: 'text-white/70 hover:text-white hover:bg-white/10'
										)}
									>
										{label}
									</button>
								))}

								{lyricsStatus.isSynced && !lyricsHidden && lyricsMode !== 'off' && (
									<>
										<div className="h-4 w-px bg-white/15 mx-1" />
										<button
											type="button"
											onClick={() => void handleAdjustOffset(-500)}
											className="px-2.5 py-1 rounded-full text-xs text-white/75 hover:text-white hover:bg-white/10 transition-colors"
											title="Сдвинуть текст на 0.5 с раньше"
										>
											-0.5 с
										</button>
										<button
											type="button"
											onClick={() => void handleAdjustOffset(500)}
											className="px-2.5 py-1 rounded-full text-xs text-white/75 hover:text-white hover:bg-white/10 transition-colors"
											title="Сдвинуть текст на 0.5 с позже"
										>
											+0.5 с
										</button>
										{offsetMs !== 0 && (
											<button
												type="button"
												onClick={() => void handleResetOffset()}
												className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs bg-white/15 text-white hover:bg-white/25 transition-colors"
												title="Сбросить сдвиг"
											>
												<RotateCcw size={12} />
												<span>{formatOffset(offsetMs)}</span>
											</button>
										)}
									</>
								)}

								<div className="h-4 w-px bg-white/15 mx-1" />

								<button
									type="button"
									onClick={() => setLyricsHidden(prev => !prev)}
									className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs text-white/80 hover:text-white hover:bg-white/10 transition-colors"
									title={lyricsHidden ? 'Показать текст песни' : 'Скрыть текст песни'}
								>
									{lyricsHidden ? <Eye size={14} /> : <EyeOff size={14} />}
									<span>{lyricsHidden ? 'Показать текст' : 'Скрыть текст'}</span>
								</button>

								<div className="h-4 w-px bg-white/15 mx-1" />
							</>
						)}

						<button
							type="button"
							onClick={() => setEqOpen(true)}
							title={
								eqEnabled || hasActiveFx
									? 'Audio Studio (активны DSP / Эквалайзер / Эмбиент)'
									: 'Audio Studio: Вайб, DSP, Эквалайзер, Эмбиент, Вывод и Сон'
							}
							className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
								eqEnabled || hasActiveFx
									? 'bg-accent/25 text-accent border border-accent/45'
									: 'text-white/75 hover:text-white hover:bg-white/10'
							}`}
						>
							<SlidersHorizontal size={13} />
							<span>DSP</span>
						</button>

						<button
							type="button"
							onClick={cycleVisualizer}
							className={cn(
								'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs transition-colors',
								visualizerMode === 'off'
									? 'text-white/60 hover:text-white hover:bg-white/10'
									: 'bg-white/15 text-white hover:bg-white/25'
							)}
							title={'Визуализатор: ' + VISUALIZER_LABELS[visualizerMode] + ' (нажмите для смены)'}
						>
							<Activity size={14} />
							<span>{VISUALIZER_LABELS[visualizerMode]}</span>
						</button>
					</div>

					<button
						type="button"
						onClick={handleExitFocusMode}
						className="w-10 h-10 rounded-full bg-black/45 hover:bg-white/20 text-white/85 hover:text-white backdrop-blur-xl border border-white/15 flex items-center justify-center transition-all shadow-lg shrink-0"
						title="Закрыть (Esc)"
						aria-label="Закрыть режим фокуса"
					>
						<X size={18} />
					</button>
				</div>

				{(focusStyle === 'split' || focusStyle === 'kinetic') && !lyricsHidden && (
					<div
						className={cn(
							'mt-2 flex justify-center shrink-0 transition-opacity duration-500',
							showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
						)}
					>
						<div className="inline-flex flex-wrap items-center justify-center gap-1 px-2.5 py-1 rounded-full bg-black/45 backdrop-blur-xl border border-white/15 shadow-lg">
							<button
								type="button"
								onClick={toggleFocusRomaji}
								className={cn(
									'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs transition-colors',
									showFocusRomaji
										? 'bg-accent/25 text-accent border border-accent/45 font-medium'
										: 'text-white/75 hover:text-white hover:bg-white/10'
								)}
								title="Ромадзи / транскрипция произношения"
							>
								<span className="font-mono text-[10px] font-bold">Aa</span>
								<span>Ромадзи</span>
							</button>
							<button
								type="button"
								onClick={toggleFocusTranslation}
								className={cn(
									'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs transition-colors',
									showFocusTranslation
										? 'bg-accent/25 text-accent border border-accent/45 font-medium'
										: 'text-white/75 hover:text-white hover:bg-white/10'
								)}
								title="Построчный перевод текста"
							>
								<Languages size={12} />
								<span>Перевод</span>
							</button>
							{showFocusTranslation && (
								<button
									type="button"
									onClick={cycleFocusTargetLang}
									className="px-2 py-1 rounded-full text-[10px] font-mono font-bold uppercase bg-white/15 hover:bg-white/25 text-white transition-colors"
									title="Переключить язык перевода (RU / UK / EN)"
								>
									{focusTargetLang}
								</button>
							)}
							<button
								type="button"
								onClick={() => setKaraokeMode(!karaokeMode)}
								className={cn(
									'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs transition-colors',
									karaokeMode
										? 'bg-pink-500/25 text-pink-200 border border-pink-400/45 font-medium'
										: 'text-white/75 hover:text-white hover:bg-white/10'
								)}
								title="Караоке / приглушить вокал"
							>
								<MicOff size={12} />
								<span>Караоке</span>
							</button>
							<div className="h-3.5 w-px bg-white/15 mx-0.5" />
							<button
								type="button"
								onClick={triggerFocusLyricsSearch}
								className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs text-white/75 hover:text-white hover:bg-white/10 transition-colors"
								title="Найти текст вручную"
							>
								<Search size={12} />
								<span>Найти текст</span>
							</button>
							<button
								type="button"
								onClick={triggerFocusLyricsEditor}
								className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs text-white/75 hover:text-white hover:bg-white/10 transition-colors"
								title="Вставить или отредактировать текст вручную"
							>
								<Edit3 size={12} />
								<span>Правка</span>
							</button>
						</div>
					</div>
				)}

				{/* Центральная сцена — зависит от выбранного стиля */}
				<div className="flex-1 min-h-0 flex items-center justify-center py-4">
					{focusStyle === 'vinyl' && (
						<div className="flex flex-col items-center justify-center text-center unisono-focus-stage-1">
							<div className="relative flex items-center justify-center w-[320px] h-[320px] xl:w-[360px] xl:h-[360px]">
								{/* Неоновый ореол */}
								<div
									className={cn(
										'absolute inset-4 rounded-full blur-3xl transition-all duration-700 pointer-events-none',
										isPlaying ? 'opacity-70 scale-105' : 'opacity-25 scale-90'
									)}
									style={{
										background:
											'radial-gradient(circle, color-mix(in srgb, rgb(var(--accent)) 70%, transparent) 0%, transparent 72%)',
									}}
								/>

								{/* Виниловая пластинка */}
								<div
									className={cn(
										'unisono-vinyl-disc relative w-full h-full rounded-full flex items-center justify-center shadow-[0_24px_70px_rgba(0,0,0,0.85)] border border-white/15',
										isPlaying ? 'is-spinning' : 'is-paused'
									)}
								>
									<div className="unisono-vinyl-grooves absolute inset-3 rounded-full pointer-events-none" />
									{/* Яблоко пластинки с обложкой */}
									<div className="relative w-[38%] h-[38%] rounded-full overflow-hidden border-[3px] border-black/80 shadow-inner bg-neutral-900">
										{currentTrack.artwork && !artworkError ? (
											<img
												src={currentTrack.artwork}
												alt={currentTrack.title}
												referrerPolicy="no-referrer"
												onError={() => setArtworkError(true)}
												className="w-full h-full object-cover"
											/>
										) : (
											<div className="w-full h-full flex items-center justify-center text-white/50">
												<Music size={28} />
											</div>
										)}
										<div className="absolute inset-0 m-auto w-3.5 h-3.5 rounded-full bg-[#09090d] border border-white/25" />
									</div>
								</div>

								{/* Металлический тонарм */}
								<div
									className={cn(
										'unisono-vinyl-tonearm pointer-events-none',
										isPlaying ? 'is-engaged' : 'is-rested'
									)}
									aria-hidden="true"
								>
									<div className="unisono-tonearm-pivot" />
									<div className="unisono-tonearm-rod" />
									<div className="unisono-tonearm-head" />
								</div>
							</div>

							<div className="mt-7 max-w-md px-2">
								<h1 className="text-2xl xl:text-3xl font-bold text-white tracking-tight truncate">
									{currentTrack.title}
								</h1>
								<div className="inline-flex items-center gap-2 max-w-full mt-1">
									<MiniEqualizer playing={isPlaying} className="shrink-0" />
									<p className="text-base text-white/70 truncate">{currentTrack.artist}</p>
								</div>
							</div>
						</div>
					)}

					{focusStyle === 'clock' && (
						<div className="flex flex-col items-center justify-center text-center unisono-focus-stage-1">
							<div
								className="text-[clamp(4.5rem,13vw,9.5rem)] font-extrabold tracking-tight text-white leading-none tabular-nums"
								style={{
									textShadow:
										'0 12px 48px rgba(0, 0, 0, 0.55), 0 0 60px color-mix(in srgb, rgb(var(--accent)) 35%, transparent)',
								}}
							>
								{clockTime}
							</div>
							<div className="mt-3 text-sm sm:text-base tracking-[0.26em] text-white/65 font-medium">
								{clockDate}
							</div>

							{/* Компактная капсула текущего трека */}
							<div className="mt-10 inline-flex items-center gap-3.5 pl-2 pr-5 py-2 rounded-full bg-black/45 backdrop-blur-xl border border-white/15 shadow-2xl max-w-md">
								<div className="w-10 h-10 rounded-full overflow-hidden shrink-0 border border-white/15 bg-white/5">
									{currentTrack.artwork && !artworkError ? (
										<img
											src={currentTrack.artwork}
											alt=""
											referrerPolicy="no-referrer"
											onError={() => setArtworkError(true)}
											className="w-full h-full object-cover"
										/>
									) : (
										<div className="w-full h-full flex items-center justify-center text-white/40">
											<Music size={16} />
										</div>
									)}
								</div>
								<div className="text-left min-w-0">
									<div className="text-sm font-semibold text-white truncate">
										{currentTrack.title}
									</div>
									<div className="text-xs text-white/65 truncate flex items-center gap-1.5">
										<MiniEqualizer playing={isPlaying} className="shrink-0" />
										<span className="truncate">{currentTrack.artist}</span>
									</div>
								</div>
							</div>
						</div>
					)}

					{focusStyle === 'mv' && (
						<div className="w-full max-w-5xl h-[62vh] max-h-[600px] flex items-center justify-center unisono-focus-stage-1">
							<MusicVideoStage
								track={currentTrack}
								isPlaying={isPlaying}
								currentTime={currentTime}
								mode="focus"
							/>
						</div>
					)}

					{focusStyle === 'poster' && (
						<div className="flex flex-col items-center justify-center unisono-focus-stage-1">
							<div className="relative w-[min(368px,86vw)] rounded-[30px] bg-white/[0.06] backdrop-blur-2xl border border-white/15 p-4 sm:p-5 shadow-[0_32px_90px_rgba(0,0,0,0.75)]">
								<div className="flex items-center justify-between text-[10px] tracking-[0.22em] uppercase text-white/55 font-medium mb-3 px-0.5">
									<span className="inline-flex items-center gap-1.5">
										<span
											className={cn(
												'w-1.5 h-1.5 rounded-full',
												isPlaying ? 'bg-accent animate-pulse' : 'bg-white/35'
											)}
										/>
										{isPlaying ? 'Now Playing' : 'Paused'}
									</span>
									<span className="font-mono tabular-nums text-white/45">
										{formatTime(currentTime)} / {formatTime(duration)}
									</span>
								</div>

								<div className="relative aspect-square w-full rounded-[22px] overflow-hidden bg-black/40 border border-white/10 shadow-2xl">
									{currentTrack.artwork && !artworkError ? (
										<img
											src={currentTrack.artwork}
											alt={currentTrack.title}
											referrerPolicy="no-referrer"
											onError={() => setArtworkError(true)}
											className={cn(
												'w-full h-full object-cover transition-transform duration-700 ease-out',
												isPlaying ? 'scale-[1.03]' : 'scale-100 opacity-90'
											)}
										/>
									) : (
										<div className="w-full h-full flex items-center justify-center text-white/35">
											<Music size={52} />
										</div>
									)}
								</div>

								<div className="mt-4 px-0.5 text-left">
									<h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight truncate">
										{currentTrack.title}
									</h1>
									<div className="flex items-center justify-between gap-3 mt-1">
										<p className="text-sm text-white/65 truncate">{currentTrack.artist}</p>
										<MiniEqualizer playing={isPlaying} className="shrink-0" />
									</div>
									{currentTrack.album && (
										<p className="text-[11px] text-white/40 truncate mt-1.5 uppercase tracking-wider">
											{currentTrack.album}
										</p>
									)}
									<div className="mt-3.5 h-1 w-full rounded-full bg-white/10 overflow-hidden">
										<div
											className="h-full rounded-full bg-accent transition-[width] duration-200"
											style={{ width: `${progressPercent}%` }}
										/>
									</div>
								</div>
							</div>
						</div>
					)}

					{focusStyle === 'spectrum' && (
						<div className="flex flex-col items-center justify-center text-center unisono-focus-stage-1">
							<div className="relative flex items-center justify-center">
								<RadialSpectrumCanvas isPlaying={isPlaying} />
								<div className="absolute w-44 h-44 sm:w-48 sm:h-48 rounded-full overflow-hidden border-2 border-accent/65 shadow-[0_0_45px_rgba(var(--accent),0.45)] bg-black/60">
									{currentTrack.artwork && !artworkError ? (
										<img
											src={currentTrack.artwork}
											alt={currentTrack.title}
											referrerPolicy="no-referrer"
											onError={() => setArtworkError(true)}
											className={cn(
												'w-full h-full object-cover transition-transform duration-500',
												isPlaying ? 'scale-105' : 'scale-100 opacity-85'
											)}
										/>
									) : (
										<div className="w-full h-full flex items-center justify-center text-white/40">
											<Music size={40} />
										</div>
									)}
								</div>
							</div>
							<div className="mt-4 max-w-md px-2">
								<h1 className="text-2xl xl:text-3xl font-bold text-white tracking-tight truncate">
									{currentTrack.title}
								</h1>
								<div className="inline-flex items-center gap-2 max-w-full mt-1">
									<MiniEqualizer playing={isPlaying} className="shrink-0" />
									<p className="text-base text-white/70 truncate">{currentTrack.artist}</p>
								</div>
							</div>
						</div>
					)}

					{focusStyle === 'kinetic' && (
						<div className="w-full max-w-4xl h-[62vh] max-h-[600px] flex flex-col items-center justify-between gap-4 unisono-focus-stage-1">
							<div className="inline-flex items-center gap-3 px-4 py-1.5 rounded-full bg-black/45 backdrop-blur-xl border border-white/15 shadow-lg max-w-md">
								<div className="w-7 h-7 rounded-full overflow-hidden bg-white/10 shrink-0">
									{currentTrack.artwork && !artworkError ? (
										<img
											src={currentTrack.artwork}
											alt=""
											referrerPolicy="no-referrer"
											className="w-full h-full object-cover"
										/>
									) : (
										<div className="w-full h-full flex items-center justify-center text-white/40">
											<Music size={12} />
										</div>
									)}
								</div>
								<span className="text-xs font-semibold text-white truncate">
									{currentTrack.title}
								</span>
								<span className="text-xs text-white/55 truncate">• {currentTrack.artist}</span>
							</div>

							<div
								className="flex-1 min-h-0 w-full overflow-hidden scale-[1.06] sm:scale-[1.12] origin-center"
								style={{
									maskImage:
										'linear-gradient(to bottom, transparent 0%, black 16%, black 84%, transparent 100%)',
									WebkitMaskImage:
										'linear-gradient(to bottom, transparent 0%, black 16%, black 84%, transparent 100%)',
								}}
							>
								<KaraokeDisplay
									variant="focus"
									showControls={false}
									mode={lyricsMode}
									onModeChange={setLyricsMode}
									externalOffsetMs={offsetMs}
									onStatusChange={handleLyricsStatusChange}
								/>
							</div>
						</div>
					)}

					{(focusStyle === 'center' || focusStyle === 'split') && (
						<div
							className={cn(
								'w-full max-w-6xl mx-auto transition-all duration-500',
								showLyricsColumn
									? 'grid grid-cols-[minmax(270px,360px)_minmax(340px,1fr)] gap-12 xl:gap-16 items-center'
									: 'flex flex-col items-center justify-center'
							)}
						>
							<div
								className={cn(
									'flex flex-col items-center text-center unisono-focus-stage-1',
									focusStyle === 'split' &&
										'p-6 rounded-3xl bg-black/35 backdrop-blur-xl border border-white/12 shadow-2xl'
								)}
							>
								<div
									className={cn(
										'relative transition-all duration-500',
										showLyricsColumn
											? 'w-64 h-64 xl:w-72 xl:h-72'
											: 'w-80 h-80 xl:w-[340px] xl:h-[340px]'
									)}
								>
									{currentTrack.artwork && !artworkError && (
										<img
											src={currentTrack.artwork}
											alt=""
											aria-hidden="true"
											referrerPolicy="no-referrer"
											className={cn(
												'absolute inset-0 w-full h-full object-cover rounded-2xl blur-2xl translate-y-3 pointer-events-none transition-all duration-700',
												isPlaying ? 'unisono-focus-glow' : 'opacity-25 scale-90'
											)}
										/>
									)}
									<div
										className={cn(
											'relative w-full h-full rounded-2xl overflow-hidden shadow-2xl border bg-white/5 transition-all duration-500',
											focusStyle === 'center' ? 'border-accent/60' : 'border-white/15'
										)}
										style={
											focusStyle === 'center'
												? {
														boxShadow:
															'0 20px 60px rgba(0, 0, 0, 0.7), 0 0 56px color-mix(in srgb, rgb(var(--accent)) 45%, transparent)',
													}
												: undefined
										}
									>
										{currentTrack.artwork && !artworkError ? (
											<img
												src={currentTrack.artwork}
												alt={`Обложка ${currentTrack.title}`}
												referrerPolicy="no-referrer"
												onError={() => setArtworkError(true)}
												className={cn(
													'w-full h-full object-cover unisono-cover-enter transition-all duration-500 ease-out',
													isPlaying ? 'scale-100 opacity-100' : 'scale-[0.94] opacity-80'
												)}
											/>
										) : (
											<div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-white/10 to-white/[0.02] text-white/40">
												<Music size={56} />
											</div>
										)}
									</div>
								</div>

								<div className="mt-6 max-w-sm xl:max-w-md px-2 w-full">
									<h1 className="text-2xl xl:text-3xl font-bold text-white tracking-tight truncate">
										{currentTrack.title}
									</h1>
									<div
										key={`focus-artist-${currentTrack.id}`}
										className="unisono-stagger-item inline-flex items-center gap-2 max-w-full mt-1"
									>
										<MiniEqualizer playing={isPlaying} className="shrink-0" />
										<p className="text-base text-white/70 truncate">{currentTrack.artist}</p>
									</div>
									{focusStyle === 'split' &&
										!lyricsHidden &&
										!lyricsStatus.loading &&
										!lyricsStatus.hasLyrics && (
											<p className="inline-block mt-3 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-xs text-white/50">
												Текст не найден
											</p>
										)}
								</div>
							</div>

							<div
								className={cn(
									'h-[58vh] max-h-[560px] w-full overflow-hidden',
									!showLyricsColumn && 'hidden'
								)}
								style={{
									maskImage:
										'linear-gradient(to bottom, transparent 0%, black 14%, black 86%, transparent 100%)',
									WebkitMaskImage:
										'linear-gradient(to bottom, transparent 0%, black 14%, black 86%, transparent 100%)',
								}}
							>
								<KaraokeDisplay
									variant="focus"
									showControls={false}
									mode={lyricsMode}
									onModeChange={setLyricsMode}
									externalOffsetMs={offsetMs}
									onStatusChange={handleLyricsStatusChange}
								/>
							</div>
						</div>
					)}
				</div>

				{/* Нижний плавающий стеклянный док */}
				<div
					className={cn(
						'shrink-0 flex justify-center transition-opacity duration-500',
						showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
					)}
				>
					<div className="unisono-focus-dock-in w-full max-w-2xl rounded-2xl bg-black/45 backdrop-blur-xl border border-white/15 px-6 py-3.5 shadow-2xl">
						<div className="flex items-center gap-3 mb-3">
							<span className="text-xs font-mono text-white/65 w-10 text-right tabular-nums">
								{formatTime(currentTime)}
							</span>

							<div
								className="relative flex-1 h-4 flex items-center group"
								onWheel={e => {
									const step =
										Math.max(
											1,
											Math.min(100, useAudioStudioStore.getState().volumeStepPercent || 5)
										) / 100;
									const base = isMuted ? 0 : volume;
									const next = Math.round((base + (e.deltaY > 0 ? -step : step)) * 100) / 100;
									setVolume(Math.max(0, Math.min(1, next)));
								}}
							>
								<div className="w-full h-1.5 rounded-full bg-white/20 overflow-hidden">
									<div
										className="h-full bg-white rounded-full transition-[width] duration-150"
										style={{ width: `${progressPercent}%` }}
									/>
								</div>
								<div
									className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-white shadow opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
									style={{ left: `${progressPercent}%` }}
								/>
								<input
									type="range"
									min={0}
									max={duration > 0 ? duration : 1}
									step={0.1}
									value={Math.min(currentTime, duration > 0 ? duration : 0)}
									onChange={e => seek(parseFloat(e.target.value))}
									aria-label="Перемотка трека"
									className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
								/>
							</div>

							<span className="text-xs font-mono text-white/65 w-10 text-left tabular-nums">
								{formatTime(duration)}
							</span>
						</div>

						<div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
							<div className="flex items-center justify-start gap-1.5">
								<button
									type="button"
									onClick={toggleAutoWave}
									className={cn(
										'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-all',
										autoWaveEnabled
											? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30 hover:bg-emerald-500/30'
											: 'bg-white/5 text-white/65 border-white/10 hover:text-white hover:bg-white/10'
									)}
									title={autoWaveEnabled ? 'Авто-волна включена' : 'Включить авто-волну'}
									aria-label={autoWaveEnabled ? 'Выключить авто-волну' : 'Включить авто-волну'}
								>
									<Sparkles size={14} />
									<span>Волна</span>
								</button>

								{autoWaveEnabled && (
									<button
										type="button"
										onClick={() => {
											const order: WaveMode[] = ['balanced', 'familiar', 'discovery'];
											const next = order[(order.indexOf(waveMode) + 1) % order.length];
											setWaveMode(next);
										}}
										className="px-2 py-1.5 rounded-xl text-xs bg-white/5 hover:bg-white/15 text-white/75 hover:text-white border border-white/10 transition-colors"
										title="Сменить характер волны (Баланс / Любимое / Открытия)"
									>
										{waveMode === 'familiar'
											? 'Любимое'
											: waveMode === 'discovery'
												? 'Открытия'
												: 'Баланс'}
									</button>
								)}

								<button
									type="button"
									onClick={() => void dislikeCurrentTrack()}
									className="p-1.5 rounded-xl text-white/55 hover:text-rose-400 hover:bg-rose-500/15 border border-transparent hover:border-rose-400/20 transition-all"
									title="Не нравится (пропустить и больше не предлагать)"
									aria-label="Не нравится"
								>
									<ThumbsDown size={15} />
								</button>
							</div>

							<div className="flex items-center justify-center gap-2">
								<button
									type="button"
									onClick={toggleShuffle}
									className={cn(
										'p-2 rounded-full transition-colors hover:bg-white/10',
										shuffle ? 'text-white' : 'text-white/55 hover:text-white'
									)}
									title={shuffle ? 'Перемешивание включено' : 'Перемешать очередь'}
									aria-label="Перемешать"
								>
									<Shuffle size={17} />
								</button>

								<button
									type="button"
									onClick={() => void prevTrack()}
									className="p-2 rounded-full text-white/80 hover:text-white hover:bg-white/10 transition-colors"
									title="Предыдущий трек"
									aria-label="Предыдущий трек"
								>
									<SkipBack size={19} />
								</button>

								<button
									type="button"
									onClick={() => void togglePlay()}
									className="w-11 h-11 rounded-full bg-white text-black hover:scale-105 active:scale-95 transition-transform flex items-center justify-center shadow-lg"
									title={isPlaying ? 'Пауза (Пробел)' : 'Воспроизвести (Пробел)'}
									aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
								>
									{isPlaying ? (
										<Pause size={20} fill="currentColor" />
									) : (
										<Play size={20} fill="currentColor" className="translate-x-0.5" />
									)}
								</button>

								<button
									type="button"
									onClick={() => void nextTrack()}
									className="p-2 rounded-full text-white/80 hover:text-white hover:bg-white/10 transition-colors"
									title="Следующий трек"
									aria-label="Следующий трек"
								>
									<SkipForward size={19} />
								</button>

								<button
									type="button"
									onClick={cycleRepeat}
									className={cn(
										'p-2 rounded-full transition-colors hover:bg-white/10',
										repeat !== 'off' ? 'text-white' : 'text-white/55 hover:text-white'
									)}
									title={repeatTitle}
									aria-label={repeatTitle}
								>
									{repeat === 'one' ? <Repeat1 size={17} /> : <Repeat size={17} />}
								</button>
							</div>

							<div className="flex items-center justify-end gap-2">
								<button
									type="button"
									onClick={toggleMute}
									className="p-2 rounded-full text-white/75 hover:text-white hover:bg-white/10 transition-colors"
									title={isMuted ? 'Включить звук (M)' : 'Выключить звук (M)'}
									aria-label={isMuted ? 'Включить звук' : 'Выключить звук'}
								>
									{isMuted || displayVolume === 0 ? (
										<VolumeX size={18} />
									) : displayVolume < 0.5 ? (
										<Volume1 size={18} />
									) : (
										<Volume2 size={18} />
									)}
								</button>

								<div className="relative w-24 h-4 flex items-center group">
									<div className="w-full h-1.5 rounded-full bg-white/20 overflow-hidden">
										<div
											className="h-full bg-white rounded-full"
											style={{ width: `${volumePercent}%` }}
										/>
									</div>
									<div
										className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-white shadow pointer-events-none"
										style={{ left: `${volumePercent}%` }}
									/>
									<input
										type="range"
										min={0}
										max={1}
										step={0.01}
										value={displayVolume}
										onChange={e => setVolume(parseFloat(e.target.value))}
										aria-label="Громкость"
										className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
									/>
								</div>

								<span className="text-xs font-mono text-white/60 w-8 text-right tabular-nums">
									{volumePercent}%
								</span>
							</div>
						</div>
					</div>
				</div>
			</div>

			<EqualizerModal open={eqOpen} onClose={() => setEqOpen(false)} />
		</div>,
		document.body
	);
}
