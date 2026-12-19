import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Keyboard, X } from 'lucide-react';
import { useAudioStudioStore } from '../store/audioStudioStore';

interface HotkeyRow {
	keys: string[];
	label: string;
	hint?: string;
}

const GLOBAL_HOTKEYS: HotkeyRow[] = [
	{ keys: ['Alt', 'P'], label: 'Пауза / Воспроизведение', hint: 'или Media Play/Pause' },
	{ keys: ['Alt', ']'], label: 'Следующий трек', hint: 'или Media Next' },
	{ keys: ['Alt', '['], label: 'Предыдущий трек', hint: 'или Media Prev' },
	{ keys: ['Alt', '='], label: 'Громкость +5%' },
	{ keys: ['Alt', '-'], label: 'Громкость −5%' },
	{ keys: ['Alt', 'B'], label: 'Добавить / убрать из любимого' },
	{ keys: ['Alt', 'M'], label: 'Открыть / закрыть мини-плеер' },
	{ keys: ['Alt', 'Shift', 'E'], label: 'Включить / выключить «Максимум производительности»' },
	{ keys: ['Alt', 'Shift', 'D'], label: 'Приглушить звук до 15% (Push-to-Duck)' },
	{ keys: ['Alt', 'Shift', 'O'], label: 'Показать игровой оверлей' },
];

const APP_HOTKEYS: HotkeyRow[] = [
	{ keys: ['Space'], label: 'Пауза / Воспроизведение' },
	{ keys: ['Ctrl', 'K'], label: 'Быстрый поиск и команды' },
	{ keys: ['Ctrl', 'Z'], label: 'Отменить изменение очереди (Undo)' },
	{ keys: ['Ctrl', 'Shift', 'Z'], label: 'Повторить изменение очереди (Redo)' },
	{ keys: ['Ctrl', 'Shift', 'E'], label: 'Включить / выключить «Максимум производительности»' },
	{ keys: ['Esc'], label: 'Выйти из Focus Mode / закрыть окно' },
];

function KeyCap({ children }: { children: string }): React.ReactElement {
	return (
		<kbd className="inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-md border border-white/15 bg-white/10 text-[11px] font-semibold text-foreground shadow-sm">
			{children}
		</kbd>
	);
}

function HotkeyList({ rows }: { rows: HotkeyRow[] }): React.ReactElement {
	return (
		<div className="space-y-1.5">
			{rows.map(row => (
				<div
					key={row.keys.join('+')}
					className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 bg-white/[0.03] border border-white/[0.06]"
				>
					<div className="min-w-0">
						<p className="text-xs font-medium text-foreground truncate">
							{row.label.replace('5%', `${useAudioStudioStore.getState().volumeStepPercent}%`)}
						</p>
						{row.hint && <p className="text-[10px] text-muted-foreground">{row.hint}</p>}
					</div>
					<div className="flex items-center gap-1 shrink-0">
						{row.keys.map((k, idx) => (
							<React.Fragment key={k}>
								{idx > 0 && <span className="text-[10px] text-muted-foreground">+</span>}
								<KeyCap>{k}</KeyCap>
							</React.Fragment>
						))}
					</div>
				</div>
			))}
		</div>
	);
}

export function HotkeysHelpButton(): React.ReactElement {
	const [open, setOpen] = useState(false);

	useEffect(() => {
		if (!open) return;
		const onKeyDown = (e: KeyboardEvent): void => {
			if (e.key === 'Escape') {
				e.preventDefault();
				setOpen(false);
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [open]);

	return (
		<>
			<button
				type="button"
				onClick={() => setOpen(v => !v)}
				className="w-7 h-7 rounded-full flex items-center justify-center text-muted-foreground bg-muted/40 hover:bg-foreground/10 hover:text-foreground transition-colors"
				aria-label="Горячие клавиши"
				title="Горячие клавиши"
			>
				<AlertCircle size={15} />
			</button>

			{open &&
				createPortal(
					<div
						className="fixed inset-0 z-[200] flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
						onClick={() => setOpen(false)}
					>
						<div
							className="w-full max-w-[440px] rounded-2xl border border-white/15 bg-card/95 backdrop-blur-2xl shadow-[0_24px_64px_rgba(0,0,0,0.65)] overflow-hidden"
							onClick={e => e.stopPropagation()}
						>
							<div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
								<div className="flex items-center gap-2.5">
									<div className="w-7 h-7 rounded-lg bg-accent/15 text-accent flex items-center justify-center">
										<Keyboard size={15} />
									</div>
									<div>
										<h2 className="text-sm font-semibold text-foreground leading-tight">
											Горячие клавиши
										</h2>
										<p className="text-[11px] text-muted-foreground">
											Глобальные работают поверх игр и окон
										</p>
									</div>
								</div>
								<button
									type="button"
									onClick={() => setOpen(false)}
									className="w-7 h-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-white/10 transition-colors"
									aria-label="Закрыть"
								>
									<X size={15} />
								</button>
							</div>

							<div className="p-4 space-y-4 max-h-[75vh] overflow-y-auto">
								<div>
									<p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2 px-1">
										Глобальные (HUD поверх окон)
									</p>
									<HotkeyList rows={GLOBAL_HOTKEYS} />
								</div>

								<div>
									<p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2 px-1">
										Внутри Unisono
									</p>
									<HotkeyList rows={APP_HOTKEYS} />
								</div>
							</div>
						</div>
					</div>,
					document.body
				)}
		</>
	);
}
