import { useEffect } from 'react';
import usePlayerStore from '../store/playerStore';
import { useAudioStudioStore } from '../store/audioStudioStore';
import { unisono } from '../unisono';

export function TrayBridge(): null {
	const currentTrack = usePlayerStore(s => s.currentTrack);
	const isPlaying = usePlayerStore(s => s.isPlaying);
	const togglePlay = usePlayerStore(s => s.togglePlay);
	const nextTrack = usePlayerStore(s => s.nextTrack);
	const prevTrack = usePlayerStore(s => s.prevTrack);
	const setTrayHiddenEco = useAudioStudioStore(s => s.setTrayHiddenEco);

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
					setTrayHiddenEco(true);
				}
			})
			.catch(() => undefined);

		const unsubCmd = unisono.tray.onCommand(cmd => {
			if (cmd === 'toggle-play') togglePlay();
			else if (cmd === 'next') nextTrack();
			else if (cmd === 'prev') prevTrack();
		});
		const unsubHidden = unisono.tray.onHiddenChange(hidden => {
			setTrayHiddenEco(hidden);
		});
		return () => {
			mounted = false;
			unsubCmd();
			unsubHidden();
			setTrayHiddenEco(false);
		};
	}, [togglePlay, nextTrack, prevTrack, setTrayHiddenEco]);

	return null;
}
