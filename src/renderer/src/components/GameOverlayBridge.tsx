import { useEffect, useRef } from 'react';
import usePlayerStore from '../store/playerStore';
import { useAudioStudioStore } from '../store/audioStudioStore';
import { unisono } from '../unisono';

export function GameOverlayBridge(): null {
	const currentTrack = usePlayerStore(s => s.currentTrack);
	const isPlaying = usePlayerStore(s => s.isPlaying);
	const currentTime = usePlayerStore(s => s.currentTime);
	const duration = usePlayerStore(s => s.duration);

	const gameOverlayEnabled = useAudioStudioStore(s => s.gameOverlayEnabled);
	const gameOverlayPosition = useAudioStudioStore(s => s.gameOverlayPosition);
	const gameOverlayDurationSec = useAudioStudioStore(s => s.gameOverlayDurationSec);

	const lastTrackIdRef = useRef<string | null>(null);
	const mountedRef = useRef(false);
	const lastTaskbarPushRef = useRef(0);
	const lastTaskbarKeyRef = useRef('');

	// Show click-through gaming overlay on track change
	useEffect(() => {
		const trackId = currentTrack?.id ?? null;
		if (!mountedRef.current) {
			mountedRef.current = true;
			lastTrackIdRef.current = trackId;
			return;
		}
		if (!trackId || trackId === lastTrackIdRef.current) return;
		lastTrackIdRef.current = trackId;

		if (!gameOverlayEnabled || !currentTrack) return;

		void unisono.overlay.showToast({
			title: currentTrack.title,
			artist: currentTrack.artist || 'Неизвестный исполнитель',
			artwork: currentTrack.artwork,
			isPlaying,
			durationMs: gameOverlayDurationSec * 1000,
			position: gameOverlayPosition,
		});
	}, [currentTrack, isPlaying, gameOverlayEnabled, gameOverlayPosition, gameOverlayDurationSec]);

	// Show overlay on demand via global Alt+Shift+O hotkey
	useEffect(() => {
		const unsubscribe = unisono.overlay.onHotkey(() => {
			const state = usePlayerStore.getState();
			const studio = useAudioStudioStore.getState();
			const track = state.currentTrack;
			void unisono.overlay.showToast({
				title: track ? track.title : 'Ничего не играет',
				artist: track ? track.artist || 'Unisono' : 'Выберите трек в Unisono',
				artwork: track?.artwork,
				isPlaying: state.isPlaying,
				durationMs: studio.gameOverlayDurationSec * 1000,
				position: studio.gameOverlayPosition,
			});
		});
		return unsubscribe;
	}, []);

	// Sync Windows Taskbar progress bar & thumbnail toolbar buttons
	useEffect(() => {
		const hasTrack = Boolean(currentTrack);
		const progress =
			hasTrack && duration > 0 && Number.isFinite(duration)
				? Math.max(0, Math.min(1, currentTime / duration))
				: 0;
		const stateKey = `${currentTrack?.id ?? 'none'}:${isPlaying ? '1' : '0'}`;
		const now = Date.now();

		if (stateKey !== lastTaskbarKeyRef.current || now - lastTaskbarPushRef.current >= 1000) {
			lastTaskbarKeyRef.current = stateKey;
			lastTaskbarPushRef.current = now;
			unisono.updateTaskbar({
				progress,
				isPlaying,
				hasTrack,
			});
		}
	}, [currentTrack, isPlaying, currentTime, duration]);

	return null;
}
