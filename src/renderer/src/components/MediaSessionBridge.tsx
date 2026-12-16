import { useEffect, useRef } from 'react';
import usePlayerStore from '../store/playerStore';

/**
 * Bridges Unisono playback state to the OS System Media Transport Controls (Windows SMTC)
 * via the standard Web Media Session API.
 * Enables Wallpaper Engine music widgets, Windows 11 Lock Screen / Volume Flyout cards,
 * and hardware media controls with live album art, progress, and playback actions.
 */
export function MediaSessionBridge(): null {
	const currentTrack = usePlayerStore(s => s.currentTrack);
	const isPlaying = usePlayerStore(s => s.isPlaying);
	const duration = usePlayerStore(s => s.duration);
	const currentTime = usePlayerStore(s => s.currentTime);
	const lastPosSyncRef = useRef<number>(0);

	// 1. Register Windows SMTC action handlers once
	useEffect(() => {
		if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
		const ms = navigator.mediaSession;

		const safeSetHandler = (
			action: MediaSessionAction,
			handler: MediaSessionActionHandler | null
		): void => {
			try {
				ms.setActionHandler(action, handler);
			} catch {
				// Unsupported action on this Electron/OS version
			}
		};

		safeSetHandler('play', () => {
			void usePlayerStore.getState().play();
		});
		safeSetHandler('pause', () => {
			usePlayerStore.getState().pause();
		});
		safeSetHandler('stop', () => {
			usePlayerStore.getState().pause();
		});
		safeSetHandler('previoustrack', () => {
			void usePlayerStore.getState().prev();
		});
		safeSetHandler('nexttrack', () => {
			void usePlayerStore.getState().next();
		});
		safeSetHandler('seekto', details => {
			if (typeof details?.seekTime === 'number' && Number.isFinite(details.seekTime)) {
				usePlayerStore.getState().seek(Math.max(0, details.seekTime));
			}
		});
		safeSetHandler('seekbackward', details => {
			const offset = typeof details?.seekOffset === 'number' ? details.seekOffset : 10;
			const ps = usePlayerStore.getState();
			ps.seek(Math.max(0, ps.currentTime - offset));
		});
		safeSetHandler('seekforward', details => {
			const offset = typeof details?.seekOffset === 'number' ? details.seekOffset : 10;
			const ps = usePlayerStore.getState();
			ps.seek(Math.min(ps.duration || ps.currentTime + offset, ps.currentTime + offset));
		});

		return () => {
			const actions: MediaSessionAction[] = [
				'play',
				'pause',
				'stop',
				'previoustrack',
				'nexttrack',
				'seekto',
				'seekbackward',
				'seekforward',
			];
			for (const action of actions) {
				safeSetHandler(action, null);
			}
		};
	}, []);

	// 2. Sync active track metadata + artwork to Windows SMTC / Wallpaper Engine
	useEffect(() => {
		if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
		const ms = navigator.mediaSession;

		if (!currentTrack) {
			ms.metadata = null;
			ms.playbackState = 'none';
			try {
				ms.setPositionState();
			} catch {
				// ignore
			}
			return;
		}

		const artUrl = currentTrack.artwork?.trim();
		const artwork: MediaImage[] = artUrl
			? [
					{ src: artUrl, sizes: '96x96', type: 'image/jpeg' },
					{ src: artUrl, sizes: '256x256', type: 'image/jpeg' },
					{ src: artUrl, sizes: '512x512', type: 'image/jpeg' },
				]
			: [];

		try {
			ms.metadata = new MediaMetadata({
				title: currentTrack.title || 'Unisono',
				artist: currentTrack.artist || 'Неизвестный исполнитель',
				album: currentTrack.album || 'Unisono',
				artwork,
			});
		} catch (err) {
			console.warn('[MediaSessionBridge] Failed to set metadata:', err);
		}
	}, [currentTrack]);

	// 3. Sync playbackState (playing / paused)
	useEffect(() => {
		if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
		navigator.mediaSession.playbackState = !currentTrack
			? 'none'
			: isPlaying
				? 'playing'
				: 'paused';
	}, [currentTrack, isPlaying]);

	// 4. Sync position state smoothly (throttled to ~2s or on duration/play change)
	useEffect(() => {
		if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
		if (!currentTrack) return;
		const safeDur =
			Number.isFinite(duration) && duration > 0
				? duration
				: Number.isFinite(currentTrack.duration) && currentTrack.duration > 0
					? currentTrack.duration
					: 0;
		if (safeDur <= 0) return;

		const now = Date.now();
		if (now - lastPosSyncRef.current < 1800 && isPlaying) return;
		lastPosSyncRef.current = now;

		const safePos = Math.max(0, Math.min(safeDur, Number.isFinite(currentTime) ? currentTime : 0));
		try {
			navigator.mediaSession.setPositionState({
				duration: safeDur,
				playbackRate: 1,
				position: safePos,
			});
		} catch {
			// Ignore transient position errors
		}
	}, [currentTrack, duration, currentTime, isPlaying]);

	return null;
}
