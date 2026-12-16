import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
	SlidersHorizontal,
	RotateCcw,
	ShieldCheck,
	X,
	Sparkles,
	CloudRain,
	Headphones,
	Moon,
	Volume2,
	RefreshCw,
	MicOff,
	Timer,
	Search,
	Check,
	Gauge,
	Music2,
} from 'lucide-react';
import { useEqStore, EQ_PRESETS, EQ_BAND_LABELS } from '../store/eqStore';
import {
	AUTO_EQ_PRESETS,
	AUTO_EQ_CATEGORY_LABELS,
	getAutoEqPresetById,
	searchAutoEqPresets,
	type AutoEqCategory,
} from '../audio/autoEqPresets';
import {
	TEMPO_MIN,
	TEMPO_MAX,
	PITCH_MIN_SEMITONES,
	PITCH_MAX_SEMITONES,
	computeEffectivePlayback,
} from '../audio/PitchShifterNode';
import { usePomodoroStore, POMODORO_PRESETS, type PomodoroPresetId } from '../store/pomodoroStore';
import {
	useAudioStudioStore,
	VIBE_PRESET_META,
	ACOUSTIC_SPACE_META,
	AMBIENT_CHANNEL_META,
	type VibePresetId,
	type AcousticSpaceId,
} from '../store/audioStudioStore';
import { cn } from '../lib/utils';

type StudioTab = 'vibe' | 'eq' | 'ambient' | 'output';

function formatCountdown(totalSec: number): string {
	const safe = Math.max(0, Math.floor(totalSec));
	const m = Math.floor(safe / 60);
	const s = safe % 60;
	return `${m}:${s < 10 ? '0' : ''}${s}`;
}

interface BandSliderProps {
	index: number;
	label: string;
	value: number;
	disabled: boolean;
	onChange: (db: number) => void;
}

function BandSlider({ label, value, disabled, onChange }: BandSliderProps): React.ReactElement {
	const trackRef = useRef<HTMLDivElement>(null);

	const updateFromClientY = (clientY: number): void => {
		const rect = trackRef.current?.getBoundingClientRect();
		if (!rect || rect.height <= 0) return;
		const ratio = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
		const db = Math.round((-12 + ratio * 24) * 2) / 2;
		onChange(db);
	};

	const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
		e.currentTarget.setPointerCapture(e.pointerId);
		updateFromClientY(e.clientY);
	};

	const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
		if (e.buttons !== 1) return;
		updateFromClientY(e.clientY);
	};

	const handleWheel = (e: React.WheelEvent<HTMLDivElement>): void => {
		e.preventDefault();
		const delta = e.deltaY < 0 ? 0.5 : -0.5;
		onChange(Math.max(-12, Math.min(12, value + delta)));
	};

	const pct = ((value + 12) / 24) * 100;
	const fillHeight = (Math.abs(value) / 12) * 50;

	return (
		<div className="flex flex-col items-center gap-1.5 select-none">
			<span
				className={cn(
					'text-[10px] font-mono tabular-nums h-3.5 transition-colors',
					value !== 0 && !disabled ? 'text-accent font-semibold' : 'text-muted-foreground'
				)}
			>
				{value > 0 ? `+${value}` : value}
			</span>

			<div
				ref={trackRef}
				role="slider"
				tabIndex={0}
				aria-label={`Частота ${label} Гц`}
				aria-valuemin={-12}
				aria-valuemax={12}
				aria-valuenow={value}
				onPointerDown={handlePointerDown}
				onPointerMove={handlePointerMove}
				onDoubleClick={() => onChange(0)}
				onWheel={handleWheel}
				onKeyDown={e => {
					if (e.key === 'ArrowUp') {
						e.preventDefault();
						onChange(Math.min(12, value + 0.5));
					} else if (e.key === 'ArrowDown') {
						e.preventDefault();
						onChange(Math.max(-12, value - 0.5));
					} else if (e.key === '0') {
						e.preventDefault();
						onChange(0);
					}
				}}
				title={`${label} Гц: ${value > 0 ? '+' : ''}${value} дБ (двойной клик — сброс)`}
				className="relative w-7 h-32 flex items-center justify-center cursor-ns-resize group"
			>
				{/* Rail */}
				<div className="relative w-1.5 h-full rounded-full bg-muted/70 overflow-hidden">
					{/* Zero tick */}
					<div className="absolute inset-x-0 top-1/2 h-px bg-foreground/25" />
					{/* Active fill from center */}
					<div
						className={cn(
							'absolute inset-x-0 rounded-full transition-[opacity] duration-150',
							disabled ? 'bg-muted-foreground/40' : 'bg-accent'
						)}
						style={
							value >= 0
								? { bottom: '50%', height: `${fillHeight}%` }
								: { top: '50%', height: `${fillHeight}%` }
						}
					/>
				</div>

				{/* Thumb */}
				<div
					className={cn(
						'absolute left-1/2 -translate-x-1/2 translate-y-1/2 w-3.5 h-3.5 rounded-full border-2 shadow-md transition-transform group-hover:scale-115 pointer-events-none',
						disabled
							? 'bg-muted border-border'
							: 'bg-background border-accent shadow-[0_0_10px_rgba(var(--accent),0.5)]'
					)}
					style={{ bottom: `${pct}%` }}
				/>
			</div>

			<span className="text-[10px] font-medium text-muted-foreground">{label}</span>
		</div>
	);
}

function buildCurvePath(gains: number[], width: number, height: number): string {
	const midY = height / 2;
	const amp = height * 0.38;
	const stepX = width / (gains.length - 1);
	const points = gains.map((g, i) => ({
		x: i * stepX,
		y: midY - (g / 12) * amp,
	}));

	let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
	for (let i = 0; i < points.length - 1; i++) {
		const p0 = points[i];
		const p1 = points[i + 1];
		const cx = ((p0.x + p1.x) / 2).toFixed(1);
		d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
	}
	return d;
}

interface EqualizerPanelProps {
	onClose?: () => void;
	compact?: boolean;
	initialTab?: StudioTab;
}

export function EqualizerPanel({
	onClose,
	compact = false,
	initialTab = 'vibe',
}: EqualizerPanelProps): React.ReactElement {
	const [activeTab, setActiveTab] = useState<StudioTab>(initialTab);
	const [autoEqQuery, setAutoEqQuery] = useState('');
	const [autoEqCategory, setAutoEqCategory] = useState<AutoEqCategory | 'all'>('all');
	const [outputDevices, setOutputDevices] = useState<Array<{ deviceId: string; label: string }>>(
		[]
	);
	const [loadingDevices, setLoadingDevices] = useState(false);

	const {
		enabled,
		presetId,
		autoEqId,
		gains,
		preamp,
		limiterEnabled,
		setEnabled,
		setBandGain,
		setPreamp,
		setLimiterEnabled,
		applyPreset,
		applyAutoEq,
		clearAutoEq,
		reset,
	} = useEqStore();

	const {
		vibePreset,
		spacePreset,
		nightMode,
		monoMode,
		karaokeMode,
		autoNormalize,
		tempo,
		tempoOverride,
		pitchSemitones,
		preservePitch,
		smartCueEnabled,
		balance,
		outputDeviceId,
		ambient,
		sleepMode,
		sleepFinishTrack,
		sleepRemainingSec,
		setVibePreset,
		setSpacePreset,
		setNightMode,
		setMonoMode,
		setKaraokeMode,
		setAutoNormalize,
		setTempo,
		setPitchSemitones,
		setPreservePitch,
		resetPitchTempo,
		setSmartCueEnabled,
		setBalance,
		setOutputDeviceId,
		setAmbientChannel,
		resetAmbient,
		resetDsp,
		startSleepTimer,
		startSleepEndOfTrack,
		cancelSleepTimer,
		setSleepFinishTrack,
	} = useAudioStudioStore();

	const {
		preset: pomoPreset,
		phase: pomoPhase,
		running: pomoRunning,
		remainingSec: pomoRemainingSec,
		completedCycles: pomoCycles,
		autoMusicVibe: pomoAutoVibe,
		setPreset: setPomoPreset,
		setAutoMusicVibe: setPomoAutoVibe,
		start: startPomo,
		pause: pausePomo,
		reset: resetPomo,
		skipPhase: skipPomo,
	} = usePomodoroStore();

	const refreshOutputDevices = useCallback(async () => {
		if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
		setLoadingDevices(true);
		try {
			const devices = await navigator.mediaDevices.enumerateDevices();
			const outputs = devices
				.filter(d => d.kind === 'audiooutput')
				.map((d, idx) => ({
					deviceId: d.deviceId || 'default',
					label:
						d.label?.trim() ||
						(d.deviceId === 'default'
							? 'Системное устройство по умолчанию'
							: `Аудиовыход #${idx + 1}`),
				}));
			setOutputDevices(outputs);
		} catch {
			setOutputDevices([{ deviceId: 'default', label: 'Системное устройство по умолчанию' }]);
		} finally {
			setLoadingDevices(false);
		}
	}, []);

	useEffect(() => {
		if (activeTab === 'output') {
			void refreshOutputDevices();
		}
	}, [activeTab, refreshOutputDevices]);

	const activeAutoEq = useMemo(() => getAutoEqPresetById(autoEqId), [autoEqId]);
	const filteredAutoEq = useMemo(
		() => searchAutoEqPresets(autoEqQuery, autoEqCategory),
		[autoEqQuery, autoEqCategory]
	);
	const effectivePlayback = useMemo(
		() =>
			computeEffectivePlayback({
				vibePreset,
				tempo,
				tempoOverride,
				pitchSemitones,
				preservePitch,
			}),
		[vibePreset, tempo, tempoOverride, pitchSemitones, preservePitch]
	);

	const curveD = buildCurvePath(gains, 400, 64);
	const areaD = `${curveD} L 400 64 L 0 64 Z`;
	const hasAmbient = ambient.rain > 0 || ambient.vinyl > 0 || ambient.storm > 0 || ambient.city > 0;
	const hasManualPitchTempo =
		tempo !== 1 || tempoOverride || pitchSemitones !== 0 || !preservePitch;
	const hasVibeOrDsp =
		vibePreset !== 'off' ||
		spacePreset !== 'off' ||
		nightMode ||
		monoMode ||
		karaokeMode ||
		balance !== 0 ||
		hasManualPitchTempo;

	const tabs: Array<{
		id: StudioTab;
		label: string;
		Icon: React.ComponentType<{ size?: string | number; className?: string }>;
		dot?: boolean;
	}> = [
		{ id: 'vibe', label: 'Вайб & DSP', Icon: Sparkles, dot: hasVibeOrDsp },
		{ id: 'eq', label: 'Эквалайзер', Icon: SlidersHorizontal, dot: enabled },
		{ id: 'ambient', label: 'Эмбиент', Icon: CloudRain, dot: hasAmbient },
		{
			id: 'output',
			label: 'Вывод & Сон',
			Icon: Headphones,
			dot: sleepMode !== 'off' || outputDeviceId !== 'default',
		},
	];

	return (
		<div className={cn('space-y-3.5', compact ? 'text-xs' : 'text-sm')}>
			{/* Top header + studio tabs */}
			<div className="flex items-center justify-between gap-2 flex-wrap">
				<div className="flex items-center gap-2">
					<SlidersHorizontal size={16} className="text-accent" />
					<span className="text-sm font-semibold text-foreground">Unisono Audio Studio</span>
				</div>

				<div className="flex items-center gap-1.5">
					<button
						type="button"
						onClick={() => setLimiterEnabled(!limiterEnabled)}
						className={cn(
							'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors',
							limiterEnabled
								? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
								: 'bg-background/60 text-muted-foreground border-border/60 hover:text-foreground'
						)}
						title="Anti-Clipping Guard — защищает от хрипов и перегруза при высоком басе"
					>
						<ShieldCheck size={12} />
						<span>Лимитер</span>
					</button>

					{onClose && (
						<button
							type="button"
							onClick={onClose}
							className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
							aria-label="Закрыть Audio Studio"
						>
							<X size={15} />
						</button>
					)}
				</div>
			</div>

			{/* Studio tab bar */}
			<div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-background/65 border border-border/60">
				{tabs.map(({ id, label, Icon, dot }) => (
					<button
						key={id}
						type="button"
						onClick={() => setActiveTab(id)}
						className={cn(
							'relative flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-medium transition-all',
							activeTab === id
								? 'bg-accent text-accent-foreground shadow-sm'
								: 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
						)}
					>
						<Icon size={13} />
						<span className="truncate">{label}</span>
						{dot && activeTab !== id && (
							<span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
						)}
					</button>
				))}
			</div>

			{/* TAB 1: VIBE PRESETS, SPACES, NIGHT / MONO / BALANCE */}
			{activeTab === 'vibe' && (
				<div className="space-y-3.5">
					<div className="space-y-2">
						<div className="flex items-center justify-between">
							<span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
								Вайб-пресеты в 1 клик
							</span>
							{hasVibeOrDsp && (
								<button
									type="button"
									onClick={resetDsp}
									className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
								>
									<RotateCcw size={11} />
									<span>Сбросить DSP</span>
								</button>
							)}
						</div>
						<div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
							{(Object.keys(VIBE_PRESET_META) as VibePresetId[]).map(id => {
								const meta = VIBE_PRESET_META[id];
								const active = vibePreset === id;
								return (
									<button
										key={id}
										type="button"
										onClick={() => setVibePreset(id)}
										className={cn(
											'text-left rounded-xl border p-2.5 transition-all',
											active
												? 'border-accent bg-accent/18 shadow-sm'
												: 'border-border/60 bg-background/55 hover:border-foreground/35'
										)}
									>
										<div className="text-xs font-semibold text-foreground">{meta.label}</div>
										<div className="text-[10px] text-muted-foreground mt-0.5 leading-snug">
											{meta.description}
										</div>
									</button>
								);
							})}
						</div>
					</div>

					{/* Manual Tempo & Pitch */}
					<div className="space-y-2.5 pt-2 border-t border-border/45">
						<div className="flex items-center justify-between gap-2">
							<span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
								<Gauge size={13} className="text-accent" />
								<span>Темп и тональность (Pitch & Tempo)</span>
							</span>
							<div className="flex items-center gap-2">
								{effectivePlayback.speedSource === 'vibe' && (
									<span className="text-[10px] px-2 py-0.5 rounded-full bg-accent/15 text-accent border border-accent/35 font-mono">
										Вайб: {effectivePlayback.playbackRate.toFixed(2)}x
									</span>
								)}
								{hasManualPitchTempo && (
									<button
										type="button"
										onClick={resetPitchTempo}
										className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
									>
										<RotateCcw size={11} />
										<span>Сброс</span>
									</button>
								)}
							</div>
						</div>

						<div className="rounded-xl border border-border/60 bg-background/55 p-3 space-y-3">
							{/* Tempo slider */}
							<div className="space-y-1.5">
								<div className="flex items-center justify-between gap-2">
									<span className="text-xs font-semibold text-foreground">Темп (скорость)</span>
									<span
										className={cn(
											'text-xs font-mono tabular-nums font-semibold',
											effectivePlayback.playbackRate !== 1 ? 'text-accent' : 'text-muted-foreground'
										)}
									>
										{effectivePlayback.playbackRate.toFixed(2)}x
									</span>
								</div>
								<div className="flex items-center gap-2.5">
									<span className="text-[10px] font-mono text-muted-foreground w-8">
										{TEMPO_MIN.toFixed(1)}x
									</span>
									<input
										type="range"
										min={TEMPO_MIN}
										max={TEMPO_MAX}
										step={0.01}
										value={effectivePlayback.playbackRate}
										onChange={e => setTempo(parseFloat(e.target.value))}
										onDoubleClick={() => setTempo(1)}
										aria-label="Темп воспроизведения"
										title="Двойной клик — 1.00x"
										className="flex-1 accent-accent cursor-pointer h-1.5"
									/>
									<span className="text-[10px] font-mono text-muted-foreground w-8 text-right">
										{TEMPO_MAX.toFixed(1)}x
									</span>
								</div>
								<div className="flex items-center gap-1 flex-wrap">
									{[0.75, 0.85, 1, 1.15, 1.25].map(val => (
										<button
											key={val}
											type="button"
											onClick={() => setTempo(val)}
											className={cn(
												'px-2 py-0.5 rounded-md text-[10px] font-mono border transition-colors',
												Math.abs(effectivePlayback.playbackRate - val) < 0.005
													? 'bg-accent/20 text-accent border-accent/50 font-semibold'
													: 'bg-background/60 text-muted-foreground border-border/50 hover:text-foreground'
											)}
										>
											{val === 1 ? '1.0x' : `${val}x`}
										</button>
									))}
								</div>
							</div>

							{/* Pitch slider */}
							<div className="space-y-1.5 pt-2.5 border-t border-border/40">
								<div className="flex items-center justify-between gap-2">
									<span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
										<Music2 size={12} className="text-accent" />
										<span>Тональность (Pitch)</span>
									</span>
									<span
										className={cn(
											'text-xs font-mono tabular-nums font-semibold',
											pitchSemitones !== 0 ? 'text-accent' : 'text-muted-foreground'
										)}
									>
										{pitchSemitones > 0
											? `+${pitchSemitones} пт`
											: pitchSemitones < 0
												? `${pitchSemitones} пт`
												: '0 пт'}
									</span>
								</div>
								<div className="flex items-center gap-2.5">
									<span className="text-[10px] font-mono text-muted-foreground w-8">
										{PITCH_MIN_SEMITONES}
									</span>
									<input
										type="range"
										min={PITCH_MIN_SEMITONES}
										max={PITCH_MAX_SEMITONES}
										step={0.5}
										value={pitchSemitones}
										onChange={e => setPitchSemitones(parseFloat(e.target.value))}
										onDoubleClick={() => setPitchSemitones(0)}
										aria-label="Тональность в полутонах"
										title="Двойной клик — сбросить в 0 полутонов"
										className="flex-1 accent-accent cursor-pointer h-1.5"
									/>
									<span className="text-[10px] font-mono text-muted-foreground w-8 text-right">
										+{PITCH_MAX_SEMITONES}
									</span>
								</div>
								<div className="flex items-center gap-1 flex-wrap">
									{[-4, -2, 0, 2, 4].map(st => (
										<button
											key={st}
											type="button"
											onClick={() => setPitchSemitones(st)}
											className={cn(
												'px-2 py-0.5 rounded-md text-[10px] font-mono border transition-colors',
												pitchSemitones === st
													? 'bg-accent/20 text-accent border-accent/50 font-semibold'
													: 'bg-background/60 text-muted-foreground border-border/50 hover:text-foreground'
											)}
										>
											{st > 0 ? `+${st}` : st} пт
										</button>
									))}
								</div>
							</div>

							{/* PreservesPitch toggle */}
							<div className="flex items-center justify-between gap-2 pt-2.5 border-t border-border/40">
								<div>
									<div className="text-xs font-semibold text-foreground">
										Сохранять тональность при смене темпа
									</div>
									<div className="text-[10px] text-muted-foreground">
										{preservePitch
											? 'Темп и высота регулируются независимо друг от друга'
											: 'Режим ленты / винила: ускорение повышает, замедление понижает тон'}
									</div>
								</div>
								<button
									type="button"
									onClick={() => setPreservePitch(!preservePitch)}
									className={cn(
										'px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors shrink-0',
										preservePitch
											? 'bg-accent text-accent-foreground'
											: 'bg-muted/70 text-muted-foreground'
									)}
								>
									{preservePitch ? 'Независимо' : 'Винил'}
								</button>
							</div>
						</div>
					</div>

					<div className="space-y-2 pt-2 border-t border-border/45">
						<span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
							Виртуальные пространства (ConvolverNode)
						</span>
						<div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
							{(Object.keys(ACOUSTIC_SPACE_META) as AcousticSpaceId[]).map(id => {
								const meta = ACOUSTIC_SPACE_META[id];
								const active = spacePreset === id;
								return (
									<button
										key={id}
										type="button"
										onClick={() => setSpacePreset(id)}
										className={cn(
											'text-left rounded-xl border p-2.5 transition-all',
											active
												? 'border-accent bg-accent/18 shadow-sm'
												: 'border-border/60 bg-background/55 hover:border-foreground/35'
										)}
									>
										<div className="text-xs font-semibold text-foreground">{meta.label}</div>
										<div className="text-[10px] text-muted-foreground mt-0.5 leading-snug">
											{meta.description}
										</div>
									</button>
								);
							})}
						</div>
					</div>

					{/* Night Mode, Mono, Balance L/R */}
					<div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-border/45">
						<div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/55 px-3 py-2">
							<div>
								<div className="text-xs font-semibold text-foreground">Ночной компрессор</div>
								<div className="text-[10px] text-muted-foreground">
									Сглаживает резкие перепады баса
								</div>
							</div>
							<button
								type="button"
								onClick={() => setNightMode(!nightMode)}
								className={cn(
									'px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors',
									nightMode
										? 'bg-accent text-accent-foreground'
										: 'bg-muted/70 text-muted-foreground'
								)}
							>
								{nightMode ? 'Вкл' : 'Выкл'}
							</button>
						</div>

						<div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/55 px-3 py-2">
							<div>
								<div className="text-xs font-semibold text-foreground">Моно-режим</div>
								<div className="text-[10px] text-muted-foreground">Удобно в одном наушнике</div>
							</div>
							<button
								type="button"
								onClick={() => setMonoMode(!monoMode)}
								className={cn(
									'px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors',
									monoMode
										? 'bg-accent text-accent-foreground'
										: 'bg-muted/70 text-muted-foreground'
								)}
							>
								{monoMode ? 'Моно' : 'Стерео'}
							</button>
						</div>

						<div className="sm:col-span-2 flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/55 px-3 py-2">
							<div className="flex items-center gap-2">
								<MicOff size={14} className="text-accent shrink-0" />
								<div>
									<div className="text-xs font-semibold text-foreground">
										Караоке / Vocal Remover (в реальном времени)
									</div>
									<div className="text-[10px] text-muted-foreground">
										Подавляет центральный вокал (Mid-Side), сохраняя плотный бас
									</div>
								</div>
							</div>
							<button
								type="button"
								onClick={() => setKaraokeMode(!karaokeMode)}
								className={cn(
									'px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors shrink-0',
									karaokeMode ? 'bg-pink-500 text-white' : 'bg-muted/70 text-muted-foreground'
								)}
							>
								{karaokeMode ? 'Вкл' : 'Выкл'}
							</button>
						</div>

						<div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/55 px-3 py-2">
							<div>
								<div className="text-xs font-semibold text-foreground">Нормализация громкости</div>
								<div className="text-[10px] text-muted-foreground">
									Выравнивает тихие и громкие треки
								</div>
							</div>
							<button
								type="button"
								onClick={() => setAutoNormalize(!autoNormalize)}
								className={cn(
									'px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors shrink-0',
									autoNormalize
										? 'bg-accent text-accent-foreground'
										: 'bg-muted/70 text-muted-foreground'
								)}
							>
								{autoNormalize ? 'Вкл' : 'Выкл'}
							</button>
						</div>

						<div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/55 px-3 py-2">
							<div>
								<div className="text-xs font-semibold text-foreground">Smart Cue</div>
								<div className="text-[10px] text-muted-foreground">
									Пропуск пустой тишины в интро/аутро
								</div>
							</div>
							<button
								type="button"
								onClick={() => setSmartCueEnabled(!smartCueEnabled)}
								className={cn(
									'px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors shrink-0',
									smartCueEnabled
										? 'bg-accent text-accent-foreground'
										: 'bg-muted/70 text-muted-foreground'
								)}
							>
								{smartCueEnabled ? 'Вкл' : 'Выкл'}
							</button>
						</div>
					</div>

					<div className="flex items-center gap-3 rounded-xl border border-border/60 bg-background/55 px-3 py-2">
						<span className="text-[11px] font-medium text-muted-foreground shrink-0">
							Баланс L/R
						</span>
						<span className="text-[10px] font-mono text-muted-foreground">L</span>
						<input
							type="range"
							min={-1}
							max={1}
							step={0.05}
							value={balance}
							onChange={e => setBalance(parseFloat(e.target.value))}
							onDoubleClick={() => setBalance(0)}
							aria-label="Баланс каналов L/R"
							title="Двойной клик — центр"
							className="flex-1 accent-accent cursor-pointer h-1.5"
						/>
						<span className="text-[10px] font-mono text-muted-foreground">R</span>
						<span className="text-[11px] font-mono tabular-nums text-foreground/80 w-12 text-right shrink-0">
							{balance === 0
								? 'Центр'
								: balance < 0
									? `L ${Math.round(Math.abs(balance) * 100)}%`
									: `R ${Math.round(balance * 100)}%`}
						</span>
					</div>
				</div>
			)}

			{/* TAB 2: 10-BAND EQUALIZER */}
			{activeTab === 'eq' && (
				<div className="space-y-3">
					<div className="flex items-center justify-between gap-2">
						<div className="flex items-center gap-1.5 flex-wrap">
							{EQ_PRESETS.map(preset => {
								const active = presetId === preset.id;
								return (
									<button
										key={preset.id}
										type="button"
										onClick={() => applyPreset(preset.id)}
										className={cn(
											'px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-all',
											active
												? 'bg-accent/20 text-accent border-accent/55'
												: 'bg-background/50 text-muted-foreground border-border/50 hover:text-foreground hover:border-border'
										)}
									>
										{preset.label}
									</button>
								);
							})}
							{presetId === 'autoeq' && activeAutoEq && (
								<span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-accent/20 text-accent border border-accent/55">
									<Headphones size={11} />
									<span>
										{activeAutoEq.brand} {activeAutoEq.model}
									</span>
								</span>
							)}
							{presetId === 'custom' && (
								<span className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-accent/15 text-accent border border-accent/40">
									Свой
								</span>
							)}
						</div>

						<div className="flex items-center gap-1.5 shrink-0">
							<button
								type="button"
								onClick={reset}
								className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-background/60 border border-border/60 text-muted-foreground hover:text-foreground transition-colors"
								title="Сбросить полосы в 0 дБ"
							>
								<RotateCcw size={11} />
								<span>Сброс</span>
							</button>
							<button
								type="button"
								onClick={() => setEnabled(!enabled)}
								className={cn(
									'px-3 py-1 rounded-full text-xs font-semibold transition-colors',
									enabled
										? 'bg-accent text-accent-foreground shadow-sm'
										: 'bg-muted/70 text-muted-foreground hover:text-foreground'
								)}
							>
								{enabled ? 'Вкл' : 'Выкл'}
							</button>
						</div>
					</div>

					{/* Frequency curve preview */}
					<div className="relative h-16 w-full rounded-xl bg-background/55 border border-border/50 overflow-hidden">
						<svg
							viewBox="0 0 400 64"
							preserveAspectRatio="none"
							className={cn(
								'w-full h-full transition-opacity',
								enabled ? 'opacity-100' : 'opacity-40'
							)}
						>
							<defs>
								<linearGradient id="unisonoEqFill" x1="0" y1="0" x2="0" y2="1">
									<stop offset="0%" stopColor="rgb(var(--accent))" stopOpacity="0.38" />
									<stop offset="100%" stopColor="rgb(var(--accent))" stopOpacity="0.02" />
								</linearGradient>
							</defs>
							<line
								x1="0"
								y1="32"
								x2="400"
								y2="32"
								stroke="rgba(255,255,255,0.12)"
								strokeDasharray="4 4"
								strokeWidth="1"
							/>
							<path d={areaD} fill="url(#unisonoEqFill)" />
							<path
								d={curveD}
								fill="none"
								stroke="rgb(var(--accent))"
								strokeWidth="2.2"
								strokeLinecap="round"
							/>
						</svg>
						<span className="absolute left-2 top-1 text-[9px] font-mono text-muted-foreground/70">
							+12 dB
						</span>
						<span className="absolute left-2 bottom-1 text-[9px] font-mono text-muted-foreground/70">
							-12 dB
						</span>
					</div>

					{/* 10 vertical sliders */}
					<div className="grid grid-cols-10 gap-1 pt-1 px-1">
						{EQ_BAND_LABELS.map((label, idx) => (
							<BandSlider
								key={label}
								index={idx}
								label={label}
								value={gains[idx] ?? 0}
								disabled={!enabled}
								onChange={db => setBandGain(idx, db)}
							/>
						))}
					</div>

					{/* Preamp slider */}
					<div className="flex items-center gap-3 pt-2 border-t border-border/45">
						<span className="text-[11px] font-medium text-muted-foreground shrink-0">
							Предусилитель
						</span>
						<input
							type="range"
							min={-12}
							max={12}
							step={0.5}
							value={preamp}
							onChange={e => setPreamp(parseFloat(e.target.value))}
							onDoubleClick={() => setPreamp(0)}
							aria-label="Предусилитель (дБ)"
							title="Двойной клик — сбросить в 0 дБ"
							className="flex-1 accent-accent cursor-pointer h-1.5"
						/>
						<span className="text-[11px] font-mono tabular-nums text-foreground/80 w-12 text-right shrink-0">
							{preamp > 0 ? `+${preamp}` : preamp} дБ
						</span>
					</div>

					{/* AutoEQ — Built-in Headphone Correction Database */}
					<div className="space-y-2.5 pt-3 border-t border-border/45">
						<div className="flex items-center justify-between gap-2">
							<span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
								<Headphones size={13} className="text-accent" />
								<span>AutoEQ — коррекция наушников</span>
							</span>
							<span className="text-[10px] font-mono text-muted-foreground">
								{filteredAutoEq.length} из {AUTO_EQ_PRESETS.length} моделей
							</span>
						</div>

						{activeAutoEq && (
							<div className="flex items-center justify-between gap-2 rounded-xl border border-accent/55 bg-accent/14 px-3 py-2">
								<div className="min-w-0">
									<div className="text-xs font-semibold text-foreground truncate">
										Активен профиль: {activeAutoEq.brand} {activeAutoEq.model}
									</div>
									<div className="text-[10px] text-muted-foreground truncate">
										{activeAutoEq.target} · {activeAutoEq.note}
									</div>
								</div>
								<button
									type="button"
									onClick={clearAutoEq}
									className="px-2 py-1 rounded-lg text-[11px] font-medium bg-background/70 border border-border/60 text-muted-foreground hover:text-foreground shrink-0"
								>
									Сбросить
								</button>
							</div>
						)}

						{/* Search input */}
						<div className="relative">
							<Search
								size={13}
								className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
							/>
							<input
								type="text"
								value={autoEqQuery}
								onChange={e => setAutoEqQuery(e.target.value)}
								placeholder="Поиск модели: Sony XM5, AirPods, DT 770, Cloud II, IEM..."
								aria-label="Поиск наушников AutoEQ"
								className="w-full pl-8 pr-8 py-1.5 rounded-xl bg-background/65 border border-border/60 text-xs text-foreground placeholder:text-muted-foreground/75 focus:outline-none focus:border-accent/70 transition-colors"
							/>
							{autoEqQuery && (
								<button
									type="button"
									onClick={() => setAutoEqQuery('')}
									aria-label="Очистить поиск AutoEQ"
									className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
								>
									<X size={13} />
								</button>
							)}
						</div>

						{/* Category pills */}
						<div className="flex items-center gap-1 flex-wrap">
							{(Object.keys(AUTO_EQ_CATEGORY_LABELS) as Array<AutoEqCategory | 'all'>).map(cat => (
								<button
									key={cat}
									type="button"
									onClick={() => setAutoEqCategory(cat)}
									className={cn(
										'px-2.5 py-0.5 rounded-lg text-[10px] font-medium border transition-colors',
										autoEqCategory === cat
											? 'bg-accent/20 text-accent border-accent/55'
											: 'bg-background/50 text-muted-foreground border-border/50 hover:text-foreground'
									)}
								>
									{AUTO_EQ_CATEGORY_LABELS[cat]}
								</button>
							))}
						</div>

						{/* Headphone list */}
						<div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
							{filteredAutoEq.length > 0 ? (
								filteredAutoEq.map(item => {
									const isSelected = presetId === 'autoeq' && autoEqId === item.id;
									return (
										<button
											key={item.id}
											type="button"
											onClick={() => applyAutoEq(item.id)}
											className={cn(
												'w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border text-left transition-all',
												isSelected
													? 'border-accent bg-accent/18 shadow-sm'
													: 'border-border/55 bg-background/50 hover:border-foreground/30 hover:bg-background/75'
											)}
										>
											<div className="min-w-0 flex-1">
												<div className="flex items-center gap-1.5">
													<span className="text-xs font-semibold text-foreground truncate">
														{item.brand} {item.model}
													</span>
													<span className="text-[9px] px-1.5 py-0.5 rounded bg-muted/70 text-muted-foreground shrink-0">
														{AUTO_EQ_CATEGORY_LABELS[item.category]}
													</span>
												</div>
												<div className="text-[10px] text-muted-foreground truncate mt-0.5">
													{item.note}
												</div>
											</div>
											<span
												className={cn(
													'inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold shrink-0 transition-colors',
													isSelected
														? 'bg-accent text-accent-foreground'
														: 'bg-muted/60 text-foreground/80'
												)}
											>
												{isSelected ? (
													<>
														<Check size={11} />
														<span>Активно</span>
													</>
												) : (
													<span>Применить</span>
												)}
											</span>
										</button>
									);
								})
							) : (
								<div className="text-center py-4 text-xs text-muted-foreground rounded-xl border border-border/50 bg-background/40">
									Модель «{autoEqQuery}» не найдена — попробуй бренд или короткое название
								</div>
							)}
						</div>
					</div>
				</div>
			)}

			{/* TAB 3: OFFLINE AMBIENT MIXER */}
			{activeTab === 'ambient' && (
				<div className="space-y-3">
					<div className="flex items-center justify-between">
						<span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
							Офлайн-микшер эмбиента поверх музыки
						</span>
						{hasAmbient && (
							<button
								type="button"
								onClick={resetAmbient}
								className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
							>
								<RotateCcw size={11} />
								<span>Выключить всё</span>
							</button>
						)}
					</div>

					<div className="space-y-2.5">
						{AMBIENT_CHANNEL_META.map(ch => {
							const val = ambient[ch.key];
							return (
								<div
									key={ch.key}
									className={cn(
										'rounded-xl border px-3.5 py-2.5 space-y-1.5 transition-colors',
										val > 0 ? 'border-accent/50 bg-accent/10' : 'border-border/60 bg-background/55'
									)}
								>
									<div className="flex items-center justify-between gap-2">
										<div>
											<div className="text-xs font-semibold text-foreground">{ch.label}</div>
											<div className="text-[10px] text-muted-foreground">{ch.description}</div>
										</div>
										<span className="text-xs font-mono tabular-nums text-accent font-semibold w-10 text-right">
											{val}%
										</span>
									</div>
									<input
										type="range"
										min={0}
										max={100}
										step={5}
										value={val}
										onChange={e => setAmbientChannel(ch.key, Number(e.target.value))}
										aria-label={ch.label}
										className="w-full accent-accent cursor-pointer h-1.5"
									/>
								</div>
							);
						})}
					</div>
				</div>
			)}

			{/* TAB 4: OUTPUT DEVICE + SLEEP TIMER */}
			{activeTab === 'output' && (
				<div className="space-y-4">
					{/* Audio output device selector */}
					<div className="space-y-2">
						<div className="flex items-center justify-between">
							<span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
								<Volume2 size={13} className="text-accent" />
								<span>Устройство вывода</span>
							</span>
							<button
								type="button"
								onClick={() => void refreshOutputDevices()}
								disabled={loadingDevices}
								className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
							>
								<RefreshCw size={11} className={loadingDevices ? 'animate-spin' : undefined} />
								<span>Обновить</span>
							</button>
						</div>

						<div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
							{outputDevices.length > 0 ? (
								outputDevices.map(dev => {
									const active = outputDeviceId === dev.deviceId;
									return (
										<button
											key={dev.deviceId}
											type="button"
											onClick={() => void setOutputDeviceId(dev.deviceId)}
											className={cn(
												'w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs transition-all',
												active
													? 'border-accent bg-accent/18 text-foreground font-semibold'
													: 'border-border/60 bg-background/55 text-foreground/80 hover:border-foreground/35'
											)}
										>
											<span className="truncate">{dev.label}</span>
											{active && (
												<span className="text-[10px] px-2 py-0.5 rounded-full bg-accent text-accent-foreground shrink-0">
													Активно
												</span>
											)}
										</button>
									);
								})
							) : (
								<div className="text-xs text-muted-foreground px-3 py-2 rounded-xl bg-background/50 border border-border/50">
									Системное устройство по умолчанию
								</div>
							)}
						</div>
					</div>

					{/* Sleep Timer */}
					<div className="space-y-2.5 pt-3 border-t border-border/45">
						<div className="flex items-center justify-between">
							<span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
								<Moon size={13} className="text-accent" />
								<span>Сонный таймер с плавным затуханием</span>
							</span>
							{sleepMode !== 'off' && (
								<button
									type="button"
									onClick={cancelSleepTimer}
									className="text-[11px] text-rose-400 hover:text-rose-300 font-medium"
								>
									Отменить
								</button>
							)}
						</div>

						{sleepMode !== 'off' && (
							<div className="flex items-center justify-between rounded-xl border border-accent/50 bg-accent/15 px-3.5 py-2">
								<div className="text-xs font-medium text-foreground">
									{sleepMode === 'end-of-track'
										? 'Стоп строго в конце текущего трека'
										: 'Осталось до сна'}
								</div>
								<span className="font-mono text-sm font-bold text-accent tabular-nums">
									{formatCountdown(sleepRemainingSec)}
								</span>
							</div>
						)}

						<div className="flex items-center gap-1.5 flex-wrap">
							{[10, 15, 30, 45, 60].map(mins => (
								<button
									key={mins}
									type="button"
									onClick={() => startSleepTimer(mins)}
									className="px-3 py-1.5 rounded-xl border border-border/60 bg-background/60 hover:border-accent/60 hover:bg-accent/15 text-xs font-medium text-foreground transition-all"
								>
									{mins} мин
								</button>
							))}
							<button
								type="button"
								onClick={startSleepEndOfTrack}
								className={cn(
									'px-3 py-1.5 rounded-xl border text-xs font-medium transition-all',
									sleepMode === 'end-of-track'
										? 'border-accent bg-accent text-accent-foreground'
										: 'border-border/60 bg-background/60 hover:border-accent/60 text-foreground'
								)}
							>
								В конце трека
							</button>
						</div>

						<label className="flex items-center justify-between gap-2 rounded-xl border border-border/50 bg-background/45 px-3 py-2 cursor-pointer">
							<span className="text-[11px] text-foreground/85">
								Дослушивать текущий трек до конца (с мягким fade-out)
							</span>
							<input
								type="checkbox"
								checked={sleepFinishTrack}
								onChange={e => setSleepFinishTrack(e.target.checked)}
								className="accent-accent w-4 h-4 cursor-pointer"
							/>
						</label>
					</div>

					{/* Pomodoro Focus Timer */}
					<div className="space-y-2.5 pt-3 border-t border-border/45">
						<div className="flex items-center justify-between">
							<span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
								<Timer size={13} className="text-accent" />
								<span>Режим Pomodoro с музыкой</span>
							</span>
							<span className="text-[11px] font-mono text-muted-foreground">
								Циклов: {pomoCycles}
							</span>
						</div>

						<div className="flex items-center justify-between rounded-xl border border-border/60 bg-background/60 px-3.5 py-2.5">
							<div>
								<div className="text-xs font-semibold text-foreground">
									{pomoPhase === 'focus'
										? 'Фокус — работаем!'
										: pomoPhase === 'break'
											? 'Перерыв — отдыхаем'
											: 'Готов к запуску'}
								</div>
								<div className="text-[10px] text-muted-foreground">
									Пресет {POMODORO_PRESETS[pomoPreset].label}
								</div>
							</div>
							<span className="font-mono text-lg font-bold text-accent tabular-nums">
								{formatCountdown(pomoRemainingSec)}
							</span>
						</div>

						<div className="flex items-center gap-1.5 flex-wrap">
							{(Object.keys(POMODORO_PRESETS) as PomodoroPresetId[]).map(id => (
								<button
									key={id}
									type="button"
									onClick={() => setPomoPreset(id)}
									className={cn(
										'px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors',
										pomoPreset === id
											? 'border-accent bg-accent/20 text-foreground'
											: 'border-border/60 bg-background/60 text-muted-foreground hover:text-foreground'
									)}
								>
									{POMODORO_PRESETS[id].label}
								</button>
							))}
							<div className="ml-auto flex items-center gap-1.5">
								<button
									type="button"
									onClick={pomoRunning ? pausePomo : startPomo}
									className="px-3 py-1 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90"
								>
									{pomoRunning ? 'Пауза' : 'Старт'}
								</button>
								{pomoPhase !== 'idle' && (
									<>
										<button
											type="button"
											onClick={skipPomo}
											className="px-2.5 py-1 rounded-lg bg-background/70 border border-border/60 text-xs text-foreground hover:bg-muted"
										>
											Далее
										</button>
										<button
											type="button"
											onClick={resetPomo}
											className="px-2.5 py-1 rounded-lg bg-background/70 border border-border/60 text-xs text-muted-foreground hover:text-foreground"
										>
											Сброс
										</button>
									</>
								)}
							</div>
						</div>

						<label className="flex items-center justify-between gap-2 rounded-xl border border-border/50 bg-background/45 px-3 py-2 cursor-pointer">
							<span className="text-[11px] text-foreground/85">
								Авто-вайб (мягкий дождь в фокусе, чистый звук на перерыве)
							</span>
							<input
								type="checkbox"
								checked={pomoAutoVibe}
								onChange={e => setPomoAutoVibe(e.target.checked)}
								className="accent-accent w-4 h-4 cursor-pointer"
							/>
						</label>
					</div>
				</div>
			)}
		</div>
	);
}

interface EqualizerModalProps {
	open: boolean;
	onClose: () => void;
	initialTab?: StudioTab;
}

export function EqualizerModal({
	open,
	onClose,
	initialTab = 'vibe',
}: EqualizerModalProps): React.ReactElement | null {
	useEffect(() => {
		if (!open) return;
		const onKey = (e: KeyboardEvent): void => {
			if (e.key === 'Escape') onClose();
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [open, onClose]);

	if (!open || typeof document === 'undefined') return null;

	return createPortal(
		<div
			className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
			onClick={onClose}
		>
			<div
				className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl bg-card/95 backdrop-blur-2xl border border-border/70 shadow-2xl p-5"
				onClick={e => e.stopPropagation()}
			>
				<EqualizerPanel onClose={onClose} compact={true} initialTab={initialTab} />
			</div>
		</div>,
		document.body
	);
}
