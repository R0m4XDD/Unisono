import React, { useEffect, useState } from 'react';
import { EyeOff, Minimize2, Power, Rocket } from 'lucide-react';
import { unisono, type TrayConfigPatch, type TrayConfigState } from '../unisono';

export function TraySettingsCard(): React.ReactElement {
	const [cfg, setCfg] = useState<TrayConfigState>({
		enabled: false,
		startInTray: false,
		openAtLogin: false,
		hidden: false,
		isPackaged: true,
	});
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		let mounted = true;
		void unisono.tray
			.getConfig()
			.then(loaded => {
				if (mounted) setCfg(loaded);
			})
			.catch(() => undefined);

		const unsub = unisono.tray.onConfigChanged(next => {
			setCfg(next);
		});
		return () => {
			mounted = false;
			unsub();
		};
	}, []);

	const updateConfig = async (patch: TrayConfigPatch): Promise<void> => {
		setBusy(true);
		setCfg(prev => ({ ...prev, ...patch }));
		try {
			const res = await unisono.tray.setConfig(patch);
			setCfg(res);
		} finally {
			setBusy(false);
		}
	};

	return (
		<div className="p-3.5 rounded-xl bg-background/75 border border-border/70 space-y-3.5">
			{/* 1. Сворачивать в трей при закрытии */}
			<div className="flex items-start justify-between gap-3">
				<div className="min-w-0">
					<div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
						<Minimize2 size={14} className="text-accent shrink-0" />
						<span>Режим Tray-Only (сворачивать в трей при закрытии)</span>
					</div>
					<p className="text-xs text-foreground/70 mt-0.5">
						Кнопка закрытия прячет окно в системный трей и автоматически включает режим максимальной
						производительности («Только звук»). Музыка продолжает играть, управление доступно из
						трея и медиаклавиш.
					</p>
				</div>
				<label className="relative inline-flex items-center cursor-pointer shrink-0">
					<input
						type="checkbox"
						checked={cfg.enabled}
						disabled={busy}
						onChange={e => void updateConfig({ enabled: e.target.checked })}
						className="sr-only peer"
					/>
					<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
				</label>
			</div>

			{/* 2. Запускать сразу в трей */}
			<div className="flex items-start justify-between gap-3 pt-2.5 border-t border-border/50">
				<div className="min-w-0">
					<div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
						<EyeOff size={14} className="text-accent shrink-0" />
						<span>Запускать сразу в трей</span>
					</div>
					<p className="text-xs text-foreground/70 mt-0.5">
						При открытии Unisono стартует тихо в системном трее без всплывающего окна и сразу
						переходит в режим максимальной производительности до первого клика по иконке.
					</p>
				</div>
				<label className="relative inline-flex items-center cursor-pointer shrink-0">
					<input
						type="checkbox"
						checked={cfg.startInTray}
						disabled={busy}
						onChange={e => void updateConfig({ startInTray: e.target.checked })}
						className="sr-only peer"
					/>
					<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
				</label>
			</div>

			{/* 3. Автозапуск вместе с Windows */}
			<div className="flex items-start justify-between gap-3 pt-2.5 border-t border-border/50">
				<div className="min-w-0">
					<div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
						<Rocket size={14} className="text-accent shrink-0" />
						<span>Автозапуск вместе с Windows</span>
					</div>
					<p className="text-xs text-foreground/70 mt-0.5">
						Автоматически запускает Unisono при входе в систему
						{cfg.startInTray ? ' (сразу свёрнутым в трей)' : ''}.
						{!cfg.isPackaged ? ' В dev-режиме настройка применится в установленной сборке.' : ''}
					</p>
				</div>
				<label className="relative inline-flex items-center cursor-pointer shrink-0">
					<input
						type="checkbox"
						checked={cfg.openAtLogin}
						disabled={busy}
						onChange={e => void updateConfig({ openAtLogin: e.target.checked })}
						className="sr-only peer"
					/>
					<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
				</label>
			</div>

			<div className="flex flex-wrap items-center gap-2 pt-1">
				<button
					type="button"
					onClick={() => void unisono.tray.hideToTray()}
					className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-card/85 hover:bg-muted border border-border/70 text-foreground transition-colors"
				>
					<Minimize2 size={12} />
					<span>Свернуть в трей сейчас</span>
				</button>
				<button
					type="button"
					onClick={() => void unisono.tray.quit()}
					className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 transition-colors"
				>
					<Power size={12} />
					<span>Полностью выйти</span>
				</button>
			</div>
		</div>
	);
}
