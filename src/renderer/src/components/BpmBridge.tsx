import { useEffect, useRef } from 'react';
import usePlayerStore from '../store/playerStore';
import { playerEngine } from '../audio/PlayerEngine';
import { LiveBpmTracker, getTrackBpm, saveMeasuredBpm } from '../audio/bpmAnalyzer';

export const BPM_UPDATED_EVENT = 'unisono:bpm:updated';

export function BpmBridge() {
	const currentTrack = usePlayerStore(s => s.currentTrack);
	const isPlaying = usePlayerStore(s => s.isPlaying);
	const trackerRef = useRef<LiveBpmTracker>(new LiveBpmTracker());
	const savedForTrackRef = useRef<string | null>(null);

	useEffect(() => {
		trackerRef.current.reset();
		savedForTrackRef.current = null;
	}, [currentTrack?.id]);

	useEffect(() => {
		if (!isPlaying || !currentTrack) return;
		// Skip if we already measured this track previously
		if (getTrackBpm(currentTrack).measured) {
			savedForTrackRef.current = currentTrack.id;
			return;
		}

		const trackSnapshot = currentTrack;
		const interval = window.setInterval(() => {
			if (savedForTrackRef.current === trackSnapshot.id) {
				window.clearInterval(interval);
				return;
			}
			if (document.hidden) return;
			const analyser = playerEngine.getAnalyser();
			if (!analyser) return;

			const res = trackerRef.current.sample(analyser, performance.now());
			if (res.bpm !== null && res.locked) {
				savedForTrackRef.current = trackSnapshot.id;
				window.clearInterval(interval);
				saveMeasuredBpm(trackSnapshot, res.bpm);
				window.dispatchEvent(
					new CustomEvent(BPM_UPDATED_EVENT, {
						detail: { trackId: trackSnapshot.id, bpm: res.bpm, measured: true },
					})
				);
			}
		}, 50);

		return () => {
			window.clearInterval(interval);
		};
	}, [isPlaying, currentTrack]);

	return null;
}
