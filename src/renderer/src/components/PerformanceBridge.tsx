import { useEffect, useRef } from 'react';
import { usePerformanceStore } from '../store/performanceStore';
import { unisono } from '../unisono';

export function PerformanceBridge(): null {
	const hydrate = usePerformanceStore(s => s.hydrate);
	const applyConfigFromMain = usePerformanceStore(s => s.applyConfigFromMain);
	const setWindowHidden = usePerformanceStore(s => s.setWindowHidden);
	const maxPerfEffective = usePerformanceStore(s => s.maxPerfEffective);
	const manualEnabled = usePerformanceStore(s => s.config.enabled);
	const activeGame = usePerformanceStore(s => s.activeGame);
	const lastSyncedRef = useRef<boolean | null>(null);

	useEffect(() => {
		void hydrate();

		const unsubCfg = unisono.performance.onConfigChange(cfg => {
			applyConfigFromMain(cfg);
		});

		const syncVisibility = (): void => {
			setWindowHidden(Boolean(document.hidden));
		};
		syncVisibility();
		document.addEventListener('visibilitychange', syncVisibility);

		const unsubTrayHidden = unisono.tray.onHiddenChange(hidden => {
			setWindowHidden(Boolean(hidden || document.hidden));
		});

		return () => {
			unsubCfg();
			unsubTrayHidden();
			document.removeEventListener('visibilitychange', syncVisibility);
			document.documentElement.classList.remove('unisono-max-perf');
		};
	}, [hydrate, applyConfigFromMain, setWindowHidden]);

	useEffect(() => {
		document.documentElement.classList.toggle('unisono-max-perf', maxPerfEffective);

		if (lastSyncedRef.current !== maxPerfEffective) {
			lastSyncedRef.current = maxPerfEffective;
			const reason: 'manual' | 'game' = !manualEnabled && activeGame ? 'game' : 'manual';
			void unisono.performance.setRuntimeActive(maxPerfEffective, reason).catch(() => undefined);
		}
	}, [maxPerfEffective, manualEnabled, activeGame]);

	return null;
}
