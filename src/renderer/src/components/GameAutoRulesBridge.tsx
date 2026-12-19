import { useCallback, useEffect, useState } from 'react';
import { useAudioStudioStore } from '../store/audioStudioStore';
import { usePerformanceStore } from '../store/performanceStore';
import { playerEngine } from '../audio/PlayerEngine';
import { unisono } from '../unisono';

export function GameAutoRulesBridge(): null {
	const gameRulesEnabled = useAudioStudioStore(s => s.gameRulesEnabled);
	const gameAutoDuck = useAudioStudioStore(s => s.gameAutoDuck);
	const gameDuckPercent = useAudioStudioStore(s => s.gameDuckPercent);
	const customGameProcesses = useAudioStudioStore(s => s.customGameProcesses);
	const setRuntimeGameState = useAudioStudioStore(s => s.setRuntimeGameState);
	const perfAutoOnGame = usePerformanceStore(s => s.config.autoOnGame);
	const setPerfActiveGame = usePerformanceStore(s => s.setActiveGame);

	const [activeGame, setActiveGame] = useState<string | null>(null);
	const [pushDucked, setPushDucked] = useState(false);

	// Configure main-process game watcher whenever user rules or auto-performance change
	useEffect(() => {
		const watcherNeeded = Boolean(gameRulesEnabled || perfAutoOnGame);
		void unisono.gameWatcher
			.configure(watcherNeeded, customGameProcesses)
			.then(st => {
				setActiveGame(st.activeGame);
				setPerfActiveGame(st.activeGame);
			})
			.catch(() => undefined);

		const unsubStatus = unisono.gameWatcher.onStatus(st => {
			setActiveGame(st.activeGame);
			setPerfActiveGame(st.activeGame);
		});
		return unsubStatus;
	}, [gameRulesEnabled, perfAutoOnGame, customGameProcesses, setPerfActiveGame]);

	const toggleMaxPerfByHotkey = useCallback(() => {
		const perf = usePerformanceStore.getState();
		if (perf.maxPerfEffective) {
			if (perf.config.enabled) {
				void perf.updateConfig({ enabled: false });
			}
			if (activeGame && perf.config.autoOnGame) {
				perf.setSuppressedAutoForGame(activeGame);
			}
			unisono.hud.show({
				kind: 'mini',
				label: 'Максимум производительности выключен',
			});
		} else {
			perf.setSuppressedAutoForGame(null);
			void perf.updateConfig({ enabled: true });
			unisono.hud.show({
				kind: 'mini',
				label: 'Максимум производительности включён',
			});
		}
	}, [activeGame]);

	// Push-to-Duck global hotkey (Alt+Shift+D)
	useEffect(() => {
		return unisono.gameWatcher.onDuckToggle(() => {
			setPushDucked(prev => {
				const next = !prev;
				unisono.hud.show({
					kind: 'volume',
					label: next ? 'Приглушено для войса (15%)' : 'Громкость восстановлена',
					volume: next ? 0.15 : playerEngine.getVolume(),
				});
				return next;
			});
		});
	}, []);

	// Max Performance global hotkey (Alt+Shift+E)
	useEffect(() => {
		return unisono.gameWatcher.onEcoToggle(toggleMaxPerfByHotkey);
	}, [toggleMaxPerfByHotkey]);

	// Max Performance in-app hotkey (Ctrl+Shift+E, layout-independent via e.code === 'KeyE')
	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent): void => {
			if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyE') {
				e.preventDefault();
				toggleMaxPerfByHotkey();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [toggleMaxPerfByHotkey]);

	// Apply Auto-Ducking multiplier & expose active game name
	useEffect(() => {
		const isGameActive = Boolean(gameRulesEnabled && activeGame);
		setRuntimeGameState(isGameActive ? activeGame : null);

		let duckMult = 1;
		if (pushDucked) {
			duckMult = 0.15;
		} else if (isGameActive && gameAutoDuck) {
			duckMult = Math.max(0.1, Math.min(0.9, gameDuckPercent / 100));
		}
		playerEngine.setDuckMultiplier(duckMult);

		return () => {
			playerEngine.setDuckMultiplier(1);
		};
	}, [
		gameRulesEnabled,
		activeGame,
		gameAutoDuck,
		gameDuckPercent,
		pushDucked,
		setRuntimeGameState,
	]);

	return null;
}
