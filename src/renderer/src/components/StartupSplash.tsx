import React, { useEffect, useRef, useState } from 'react';
import { useThemeStore, type StartupAnimationMode } from '../store/themeStore';
import { usePerformanceStore } from '../store/performanceStore';
import usePlayerStore from '../store/playerStore';

export type WindowAnimDirection = 'open' | 'minimize' | 'close';

interface AnimEventDetail {
	mode: StartupAnimationMode;
	direction: WindowAnimDirection;
	onDone?: () => void;
}

const ANIM_EVENT = 'unisono:window-anim';
const OPEN_DURATION_MS = 780;
const EXIT_DURATION_MS = 300;

export function triggerStartupReplay(mode?: StartupAnimationMode): void {
	const activeMode = mode ?? useThemeStore.getState().startupAnimation;
	if (activeMode === 'none') return;
	window.dispatchEvent(
		new CustomEvent<AnimEventDetail>(ANIM_EVENT, {
			detail: { mode: activeMode, direction: 'open' },
		})
	);
}

export function playWindowExitAnimation(direction: 'minimize' | 'close'): Promise<void> {
	const mode = useThemeStore.getState().startupAnimation;
	if (mode === 'none' || usePerformanceStore.getState().maxPerfEffective) {
		return Promise.resolve();
	}

	return new Promise(resolve => {
		let settled = false;
		const finish = () => {
			if (settled) return;
			settled = true;
			resolve();
		};

		window.dispatchEvent(
			new CustomEvent<AnimEventDetail>(ANIM_EVENT, {
				detail: { mode, direction, onDone: finish },
			})
		);

		window.setTimeout(finish, EXIT_DURATION_MS + 60);
	});
}

// 24 симметричные стеклянные полосы эквалайзера (подъём к центру + музыкальный профиль)
const SPECTRUM_BARS = [
	0.22, 0.34, 0.48, 0.4, 0.62, 0.54, 0.78, 0.66, 0.88, 0.76, 0.96, 1.0, 1.0, 0.96, 0.76, 0.88, 0.66,
	0.78, 0.54, 0.62, 0.4, 0.48, 0.34, 0.22,
];

const SONIC_RINGS = [0, 1, 2, 3];

export function StartupSplash() {
	const startupAnimation = useThemeStore(s => s.startupAnimation);
	const maxPerfEffective = usePerformanceStore(s => s.maxPerfEffective);
	const artwork = usePlayerStore(s => s.currentTrack?.artwork);

	const [active, setActive] = useState<{
		mode: StartupAnimationMode;
		direction: WindowAnimDirection;
		tick: number;
	} | null>(() =>
		startupAnimation === 'none' || usePerformanceStore.getState().maxPerfEffective
			? null
			: { mode: startupAnimation, direction: 'open', tick: 1 }
	);

	const timerRef = useRef<number | null>(null);
	const clearTimerRef = useRef<number | null>(null);
	const wasHiddenRef = useRef(false);

	// Для bento-snap анимируем реальные панели приложения через data-атрибут на <html>
	useEffect(() => {
		const rootEl = document.documentElement;
		if (active && active.mode === 'bento-snap') {
			const val = active.direction === 'open' ? 'bento-enter' : 'bento-exit';
			rootEl.removeAttribute('data-unisono-anim');
			// Принудительный reflow для перезапуска CSS-анимации при повторном клике «Тест»
			void rootEl.offsetWidth;
			rootEl.setAttribute('data-unisono-anim', val);
		} else {
			rootEl.removeAttribute('data-unisono-anim');
		}
		return () => {
			rootEl.removeAttribute('data-unisono-anim');
		};
	}, [active]);

	useEffect(() => {
		if (!active) return;
		if (maxPerfEffective) {
			setActive(null);
			return;
		}
		if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);

		const maxLifetime = active.direction === 'open' ? OPEN_DURATION_MS : EXIT_DURATION_MS + 180;
		clearTimerRef.current = window.setTimeout(() => {
			setActive(null);
		}, maxLifetime);

		return () => {
			if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
		};
	}, [active, maxPerfEffective]);

	useEffect(() => {
		const onAnim = (e: Event) => {
			const detail = (e as CustomEvent<AnimEventDetail>).detail;
			if (!detail || detail.mode === 'none' || usePerformanceStore.getState().maxPerfEffective) {
				detail?.onDone?.();
				return;
			}

			if (timerRef.current) window.clearTimeout(timerRef.current);
			if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
			if (detail.direction === 'minimize' || detail.direction === 'close') {
				wasHiddenRef.current = true;
			}

			setActive(prev => ({
				mode: detail.mode,
				direction: detail.direction,
				tick: (prev?.tick ?? 0) + 1,
			}));

			if (detail.direction === 'minimize' || detail.direction === 'close') {
				timerRef.current = window.setTimeout(() => {
					detail.onDone?.();
					// Always clear exit overlay — with Tray-Only mode, 'close' hides instead of quitting!
					clearTimerRef.current = window.setTimeout(() => setActive(null), 120);
				}, EXIT_DURATION_MS);
			}
		};

		const onVisibility = () => {
			if (!document.hidden && wasHiddenRef.current) {
				wasHiddenRef.current = false;
				const mode = useThemeStore.getState().startupAnimation;
				if (mode !== 'none' && !usePerformanceStore.getState().maxPerfEffective) {
					triggerStartupReplay(mode);
				} else {
					setActive(null);
				}
			}
		};

		const onFocus = () => {
			setActive(prev => (prev && prev.direction !== 'open' ? null : prev));
		};

		window.addEventListener(ANIM_EVENT, onAnim);
		document.addEventListener('visibilitychange', onVisibility);
		window.addEventListener('focus', onFocus);
		return () => {
			window.removeEventListener(ANIM_EVENT, onAnim);
			document.removeEventListener('visibilitychange', onVisibility);
			window.removeEventListener('focus', onFocus);
			if (timerRef.current) window.clearTimeout(timerRef.current);
			if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
		};
	}, []);

	// Для bento-snap фейковый оверлей не нужен — двигаются реальные панели
	if (!active || maxPerfEffective || active.mode === 'none' || active.mode === 'bento-snap') {
		return null;
	}

	const isExit = active.direction !== 'open';
	const dirClass = isExit ? 'is-exit' : 'is-enter';

	return (
		<div
			key={`${active.mode}-${active.direction}-${active.tick}`}
			className={`unisono-splash unisono-splash--${active.mode} ${dirClass}`}
			aria-hidden="true"
		>
			{active.mode === 'acoustic' && (
				<div className="unisono-splash-acoustic-wrap">
					<div className="unisono-splash-acoustic-curtain top" />
					<div className="unisono-splash-acoustic-glow" />
					<div className="unisono-splash-acoustic-pulse" />
					<div className="unisono-splash-acoustic-line" />
					<div className="unisono-splash-acoustic-brand">UNISONO</div>
					<div className="unisono-splash-acoustic-curtain bottom" />
				</div>
			)}

			{active.mode === 'cover-bloom' && (
				<div className="unisono-bloom-stage">
					<div
						className="unisono-bloom-backdrop"
						style={artwork ? { backgroundImage: `url("${artwork}")` } : undefined}
					/>
					<div className="unisono-bloom-scrim" />
					<div className="unisono-bloom-halo" />
					<div className="unisono-bloom-ring" />
					<div className="unisono-bloom-ring unisono-bloom-ring--outer" />
					<div className="unisono-bloom-card">
						{artwork ? (
							<img src={artwork} alt="" className="w-full h-full object-cover" />
						) : (
							<div className="unisono-bloom-card-fallback">UNISONO</div>
						)}
					</div>
					<div className="unisono-bloom-label">UNISONO</div>
				</div>
			)}

			{active.mode === 'spectrum-rise' && (
				<div className="unisono-spectrum-stage">
					<div className="unisono-spectrum-glow" />
					<div className="unisono-spectrum-wordmark">
						<span className="unisono-spectrum-title">UNISONO</span>
						<span className="unisono-spectrum-sub">AUDIO ENGINE</span>
					</div>
					<div className="unisono-splash-spectrum">
						{SPECTRUM_BARS.map((h, i) => {
							const distFromCenter = Math.abs(i - (SPECTRUM_BARS.length - 1) / 2);
							const delayMs = Math.round(distFromCenter * 14);
							const pct = `${Math.round(h * 100)}%`;
							return (
								<div key={i} className="unisono-splash-bar-col">
									<div className="unisono-splash-bar-wrap" style={{ height: pct }}>
										<div
											className="unisono-splash-peak"
											style={{ animationDelay: `${delayMs + 45}ms` }}
										/>
										<div
											className="unisono-splash-bar"
											style={{ animationDelay: `${delayMs}ms` }}
										/>
									</div>
								</div>
							);
						})}
					</div>
					<div className="unisono-spectrum-floor-line" />
					<div className="unisono-spectrum-reflection">
						{SPECTRUM_BARS.map((h, i) => {
							const distFromCenter = Math.abs(i - (SPECTRUM_BARS.length - 1) / 2);
							const delayMs = Math.round(distFromCenter * 14);
							return (
								<div key={i} className="unisono-splash-bar-col">
									<div
										className="unisono-splash-bar unisono-splash-bar--mirror"
										style={{
											height: `${Math.round(h * 100)}%`,
											animationDelay: `${delayMs}ms`,
										}}
									/>
								</div>
							);
						})}
					</div>
				</div>
			)}

			{active.mode === 'vinyl-spin' && (
				<div className="unisono-vinyl-stage">
					<div className="unisono-vinyl-backdrop" />
					<div className="unisono-vinyl-flash" />
					<div className="unisono-vinyl-splash-disc">
						<div className="unisono-vinyl-splash-grooves" />
						<div className="unisono-vinyl-splash-sheen" />
						<div className="unisono-vinyl-splash-ring" />
						<div className="unisono-vinyl-splash-label">
							{artwork ? (
								<img src={artwork} alt="" className="w-full h-full object-cover" />
							) : (
								<span className="unisono-vinyl-splash-brand">UNISONO</span>
							)}
							<div className="unisono-vinyl-splash-spindle" />
						</div>
					</div>
				</div>
			)}

			{active.mode === 'cyber-scan' && (
				<div className="unisono-cyber-stage">
					<div className="unisono-cyber-grid" />
					<div className="unisono-cyber-vignette" />
					<div className="unisono-cyber-beam" />
					<div className="unisono-cyber-center">
						<div className="unisono-cyber-wordmark" data-text="UNISONO">
							UNISONO
						</div>
						<div className="unisono-cyber-scanbar">
							<span className="unisono-cyber-scanbar-fill" />
						</div>
					</div>
				</div>
			)}

			{active.mode === 'sonic-rings' && (
				<div className="unisono-sonic-stage">
					<div className="unisono-sonic-glow" />
					{SONIC_RINGS.map(idx => (
						<div key={idx} className={`unisono-sonic-ring unisono-sonic-ring--${idx + 1}`} />
					))}
					<div className="unisono-sonic-core">
						<span className="unisono-sonic-core-dot" />
					</div>
				</div>
			)}
		</div>
	);
}
