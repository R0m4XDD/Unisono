import { useEffect } from 'react';
import usePlayerStore from '../store/playerStore';
import { usePerformanceStore } from '../store/performanceStore';
import { unisono } from '../unisono';

export function TrayBridge(): null {
	const currentTrack = usePlayerStore(s => s.currentTrack);
	const isPlaying = usePlayerStore(s => s.isPlaying);
	const togglePlay = usePlayerStore(s => s.togglePlay);
	const nextTrack = usePlayerStore(s => s.nextTrack);
	const prevTrack = usePlayerStore(s => s.prevTrack);
	const setTrayHidden = usePerformanceStore(s => s.setTrayHidden);

	useEffect(() => {
		unisono.tray.updateState({
			title: currentTrack?.title ?? '',
			artist: currentTrack?.artist ?? '',
			isPlaying,
		});
	}, [currentTrack?.title, currentTrack?.artist, isPlaying]);

	useEffect(() => {
		let mounted = true;
		void unisono.tray
			.getConfig()
			.then(cfg => {
				if (mounted && cfg.hidden) {
					setTrayHidden(true);
				}
			})
			.catch(() => undefined);

		const unsubCmd = unisono.tray.onCommand(cmd => {
			if (cmd === 'toggle-play') togglePlay();
			else if (cmd === 'next') nextTrack();
			else if (cmd === 'prev') prevTrack();
		});
		const unsubHidden = unisono.tray.onHiddenChange(hidden => {
			setTrayHidden(hidden);
		});
		return () => {
			mounted = false;
			unsubCmd();
			unsubHidden();
			setTrayHidden(false);
		};
	}, [togglePlay, nextTrack, prevTrack, setTrayHidden]);

	return null;
}
