import React, { useEffect, useState } from 'react';
import {
	Cpu,
	Flame,
	Gamepad2,
	HardDrive,
	Loader2,
	RefreshCw,
	RotateCcw,
	Sparkles,
} from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import { usePerformanceStore } from '../store/performanceStore';
import { unisono } from '../unisono';

export function PerformanceSettingsCard(): React.ReactElement {
	const config = usePerformanceStore(s => s.config);
	const metrics = usePerformanceStore(s => s.metrics);
	const activeGame = usePerformanceStore(s => s.activeGame);
	const maxPerfEffective = usePerformanceStore(s => s.maxPerfEffective);
	const updateConfig = usePerformanceStore(s => s.updateConfig);
	const refreshMetrics = usePerformanceStore(s => s.refreshMetrics);
	const freeMemoryNow = usePerformanceStore(s => s.freeMemoryNow);

	const [busy, setBusy] = useState(false);
	const [freeing, setFreeing] = useState(false);
	const [statusMsg, setStatusMsg] = useState<string | null>(null);

	useEffect(() => {
		void refreshMetrics();
		const id = window.setInterval(() => {
			void refreshMetrics();
		}, 4000);
		return () => window.clearInterval(id);
	}, [refreshMetrics]);

	const toggleField = async (
		patch: Parameters<typeof updateConfig>[0],
		message?: string
	): Promise<void> => {
		setBusy(true);
		setStatusMsg(null);
		try {
			await updateConfig(patch);
			if (message) setStatusMsg(message);
			void refreshMetrics();
		} finally {
			setBusy(false);
		}
	};

	const handleFreeMemory = async (): Promise<void> => {
		setFreeing(true);
		setStatusMsg(null);
		try {
			await freeMemoryNow();
			setStatusMsg('Кэш Chromium и буферы очищены');
		} finally {
			setFreeing(false);
		}
	};

	return (
		<div className="p-3.5 rounded-xl bg-background/75 border border-border/70 space-y-3.5">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div className="space-y-0.5">
					<div className="flex flex-wrap items-center gap-2">
						<Flame size={15} className="text-accent shrink-0" />
						<span className="text-sm font-medium text-foreground">
							Максимум производительности (Игровой режим)
						</span>
						<span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-card/85 border border-border/60 text-foreground/75">
							Alt+Shift+E / Ctrl+Shift+E
						</span>
						<span
							className={cn(
								'px-2 py-0.5 rounded-full text-[10px] font-semibold border',
								maxPerfEffective
									? 'bg-green-500/15 text-green-400 border-green-500/30'
									: 'bg-background/80 text-foreground/65 border-border/70'
							)}
						>
							{maxPerfEffective
								? activeGame && !config.enabled
									? `Авто • ${activeGame}`
									: 'Активен'
								: 'Выключен'}
						</span>
					</div>
					<p className="text-xs text-foreground/70">
						Снижает потребление ОЗУ, VRAM и приоритет CPU до минимума, чтобы тяжёлые игры (включая
						Neverness to Everness) не теряли FPS
					</p>
				</div>

				<label className="relative inline-flex items-center cursor-pointer shrink-0">
					<input
						type="checkbox"
						disabled={busy}
						checked={config.enabled}
						onChange={e =>
							void toggleField(
								{ enabled: e.target.checked },
								e.target.checked
									? 'Включён режим максимальной производительности'
									: 'Ручной режим производительности выключен'
							)
						}
						className="sr-only peer"
					/>
					<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
				</label>
			</div>

			{/* Live RAM / GPU / CPU Telemetry */}
			<div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
				<div className="rounded-lg bg-card/75 border border-border/60 px-2.5 py-2">
					<div className="text-[10px] text-foreground/60 flex items-center gap-1">
						<HardDrive size={11} />
						<span>Всего RAM</span>
					</div>
					<div className="text-xs font-mono font-semibold text-foreground mt-0.5">
						{metrics ? `${metrics.totalRamMb} МБ` : '—'}
					</div>
				</div>
				<div className="rounded-lg bg-card/75 border border-border/60 px-2.5 py-2">
					<div className="text-[10px] text-foreground/60 flex items-center gap-1">
						<Sparkles size={11} />
						<span>GPU-процесс</span>
					</div>
					<div className="text-xs font-mono font-semibold text-foreground mt-0.5">
						{metrics ? (metrics.hwAccelDisabled ? '0 МБ (откл.)' : `${metrics.gpuRamMb} МБ`) : '—'}
					</div>
				</div>
				<div className="rounded-lg bg-card/75 border border-border/60 px-2.5 py-2">
					<div className="text-[10px] text-foreground/60 flex items-center gap-1">
						<Cpu size={11} />
						<span>Приоритет CPU</span>
					</div>
					<div className="text-xs font-medium text-foreground mt-0.5">
						{metrics?.cpuPriority === 'below_normal' ? 'Ниже обычного' : 'Обычный'}
					</div>
				</div>
				<div className="rounded-lg bg-card/75 border border-border/60 px-2.5 py-2">
					<div className="text-[10px] text-foreground/60 flex items-center gap-1">
						<Gamepad2 size={11} />
						<span>Игра</span>
					</div>
					<div className="text-xs font-medium text-foreground truncate mt-0.5">
						{activeGame || 'Не запущена'}
					</div>
				</div>
			</div>

			{/* Sub-options */}
			<div className="space-y-2.5 pt-1 border-t border-border/50">
				<div className="flex items-center justify-between gap-3">
					<div className="min-w-0">
						<div className="text-xs font-medium text-foreground">
							0 МБ VRAM: отключить аппаратное ускорение GPU
						</div>
						<p className="text-[11px] text-foreground/65">
							Полностью отключает GPU-процесс Chromium и освобождает видеопамять видеокарты. Требует
							перезапуска Unisono.
						</p>
					</div>
					<label className="relative inline-flex items-center cursor-pointer shrink-0">
						<input
							type="checkbox"
							disabled={busy}
							checked={config.disableHardwareAcceleration}
							onChange={e => void toggleField({ disableHardwareAcceleration: e.target.checked })}
							className="sr-only peer"
						/>
						<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
					</label>
				</div>

				{config.restartRequired && (
					<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-300">
						<span>Для применения режима GPU-ускорения нужно перезапустить Unisono.</span>
						<button
							type="button"
							onClick={() => void unisono.performance.relaunch()}
							className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-100 font-medium"
						>
							<RotateCcw size={12} />
							<span>Перезапустить сейчас</span>
						</button>
					</div>
				)}

				<div className="flex items-center justify-between gap-3">
					<div className="min-w-0">
						<div className="text-xs font-medium text-foreground">
							Режим «Только звук» при сворачивании / в трее
						</div>
						<p className="text-[11px] text-foreground/65">
							Выгружает тяжёлый интерфейс из памяти, пока окно скрыто. Музыка, хоткеи и трей
							работают, при открытии окна всё возвращается мгновенно.
						</p>
					</div>
					<label className="relative inline-flex items-center cursor-pointer shrink-0">
						<input
							type="checkbox"
							disabled={busy}
							checked={config.hibernateUiInTray}
							onChange={e => void toggleField({ hibernateUiInTray: e.target.checked })}
							className="sr-only peer"
						/>
						<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
					</label>
				</div>

				<div className="flex items-center justify-between gap-3">
					<div className="min-w-0">
						<div className="text-xs font-medium text-foreground">
							Понижать приоритет CPU для всех процессов Unisono
						</div>
						<p className="text-[11px] text-foreground/65">
							Выставляет приоритет «Ниже обычного», чтобы Windows всегда отдавала ядра процессора
							игре без микрофризов.
						</p>
					</div>
					<label className="relative inline-flex items-center cursor-pointer shrink-0">
						<input
							type="checkbox"
							disabled={busy}
							checked={config.lowCpuPriority}
							onChange={e => void toggleField({ lowCpuPriority: e.target.checked })}
							className="sr-only peer"
						/>
						<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
					</label>
				</div>

				<div className="flex items-center justify-between gap-3">
					<div className="min-w-0">
						<div className="text-xs font-medium text-foreground">
							Автоматически включать при запуске игры
						</div>
						<p className="text-[11px] text-foreground/65">
							Распознаёт Neverness to Everness, Valorant, CS2, Cyberpunk 2077, Genshin, Wuthering
							Waves и ваши игры из списка процессов.
						</p>
					</div>
					<label className="relative inline-flex items-center cursor-pointer shrink-0">
						<input
							type="checkbox"
							disabled={busy}
							checked={config.autoOnGame}
							onChange={e => void toggleField({ autoOnGame: e.target.checked })}
							className="sr-only peer"
						/>
						<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
					</label>
				</div>

				<div className="flex items-center justify-between gap-3">
					<div className="min-w-0">
						<div className="text-xs font-medium text-foreground">
							Автоматически прятать окно в трей при старте игры
						</div>
						<p className="text-[11px] text-foreground/65">
							Сразу активирует режим «Только звук» без лишних нажатий.
						</p>
					</div>
					<label className="relative inline-flex items-center cursor-pointer shrink-0">
						<input
							type="checkbox"
							disabled={busy || !config.autoOnGame}
							checked={config.autoHideToTrayOnGame}
							onChange={e => void toggleField({ autoHideToTrayOnGame: e.target.checked })}
							className="sr-only peer"
						/>
						<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
					</label>
				</div>

				<div className="flex items-center justify-between gap-3">
					<div className="min-w-0">
						<div className="text-xs font-medium text-foreground">
							Приостанавливать Discord RPC в режиме производительности
						</div>
						<p className="text-[11px] text-foreground/65">
							Убирает лишние фоновые IPC-обновления статуса во время игры.
						</p>
					</div>
					<label className="relative inline-flex items-center cursor-pointer shrink-0">
						<input
							type="checkbox"
							disabled={busy}
							checked={config.pauseDiscordRpc}
							onChange={e => void toggleField({ pauseDiscordRpc: e.target.checked })}
							className="sr-only peer"
						/>
						<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
					</label>
				</div>
			</div>

			{/* Manual memory trim */}
			<div className="flex flex-wrap items-center justify-between gap-2 pt-1">
				<button
					type="button"
					disabled={freeing}
					onClick={() => void handleFreeMemory()}
					className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-card/85 border border-border/70 hover:bg-muted text-xs font-medium text-foreground disabled:opacity-50"
				>
					{freeing ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
					<span>Очистить кэш и память сейчас</span>
				</button>

				{statusMsg && <span className="text-xs text-foreground/75">{statusMsg}</span>}
			</div>
		</div>
	);
}
