import { useCallback, useEffect, useState } from 'react';
import { useAudioStudioStore } from '../store/audioStudioStore';
import { playerEngine } from '../audio/PlayerEngine';
import { unisono } from '../unisono';

export function GameAutoRulesBridge(): null {
	const gameRulesEnabled = useAudioStudioStore(s => s.gameRulesEnabled);
	const gameEcoMode = useAudioStudioStore(s => s.gameEcoMode);
	const manualEcoMode = useAudioStudioStore(s => s.manualEcoMode);
	const gameAutoDuck = useAudioStudioStore(s => s.gameAutoDuck);
	const gameDuckPercent = useAudioStudioStore(s => s.gameDuckPercent);
	const customGameProcesses = useAudioStudioStore(s => s.customGameProcesses);
	const setManualEcoMode = useAudioStudioStore(s => s.setManualEcoMode);
	const setRuntimeGameState = useAudioStudioStore(s => s.setRuntimeGameState);

	const [activeGame, setActiveGame] = useState<string | null>(null);
	const [pushDucked, setPushDucked] = useState(false);
	// Temporary override when user manually disables Eco via hotkey while an auto-detected game is still running
	const [autoEcoSuppressedForGame, setAutoEcoSuppressedForGame] = useState<string | null>(null);

	// Configure main-process game watcher whenever user rules change
	useEffect(() => {
		void unisono.gameWatcher
			.configure(gameRulesEnabled, customGameProcesses)
			.then(st => setActiveGame(st.activeGame))
			.catch(() => undefined);

		const unsubStatus = unisono.gameWatcher.onStatus(st => {
			setActiveGame(st.activeGame);
			if (!st.activeGame) {
				setAutoEcoSuppressedForGame(null);
			}
		});
		return unsubStatus;
	}, [gameRulesEnabled, customGameProcesses]);

	const toggleEcoByHotkey = useCallback(() => {
		const st = useAudioStudioStore.getState();
		const currentlyEco = st.ecoModeActive;
		if (currentlyEco) {
			if (st.manualEcoMode) {
				setManualEcoMode(false);
			}
			if (activeGame && st.gameRulesEnabled && st.gameEcoMode) {
				setAutoEcoSuppressedForGame(activeGame);
			}
			unisono.hud.show({
				kind: 'mini',
				label: 'Eco-режим выключен',
			});
		} else {
			setAutoEcoSuppressedForGame(null);
			setManualEcoMode(true);
			unisono.hud.show({
				kind: 'mini',
				label: 'Eco-режим включён (0% GPU)',
			});
		}
	}, [activeGame, setManualEcoMode]);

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

	// Eco Mode global hotkey (Alt+Shift+E)
	useEffect(() => {
		return unisono.gameWatcher.onEcoToggle(toggleEcoByHotkey);
	}, [toggleEcoByHotkey]);

	// Eco Mode in-app hotkey (Ctrl+Shift+E, layout-independent via e.code === 'KeyE')
	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent): void => {
			if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyE') {
				e.preventDefault();
				toggleEcoByHotkey();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [toggleEcoByHotkey]);

	// Apply Eco GPU Mode (manual OR auto-detected game) & Auto-Ducking multiplier
	useEffect(() => {
		const isGameActive = Boolean(gameRulesEnabled && activeGame);
		const autoEcoAllowed = isGameActive && gameEcoMode && autoEcoSuppressedForGame !== activeGame;
		const ecoActive = manualEcoMode || autoEcoAllowed;
		document.documentElement.classList.toggle('unisono-eco-mode', ecoActive);
		setRuntimeGameState(isGameActive ? activeGame : null, ecoActive);

		let duckMult = 1;
		if (pushDucked) {
			duckMult = 0.15;
		} else if (isGameActive && gameAutoDuck) {
			duckMult = Math.max(0.1, Math.min(0.9, gameDuckPercent / 100));
		}
		playerEngine.setDuckMultiplier(duckMult);

		return () => {
			document.documentElement.classList.remove('unisono-eco-mode');
			playerEngine.setDuckMultiplier(1);
		};
	}, [
		gameRulesEnabled,
		activeGame,
		gameEcoMode,
		manualEcoMode,
		autoEcoSuppressedForGame,
		gameAutoDuck,
		gameDuckPercent,
		pushDucked,
		setRuntimeGameState,
	]);

	return null;
}
