import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import usePlayerStore from '../store/playerStore';
import { useAudioStudioStore } from '../store/audioStudioStore';

const EDGE_ZONE_PX = 20;

export function EdgeControlsBridge(): React.ReactElement | null {
	const edgeControlsEnabled = useAudioStudioStore(s => s.edgeControlsEnabled);
	const [hud, setHud] = useState<{ label: string; volume?: number } | null>(null);
	const hideTimerRef = useRef<number | null>(null);

	useEffect(() => {
		if (!edgeControlsEnabled) return;

		const flash = (label: string, volume?: number): void => {
			setHud({ label, volume });
			if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
			hideTimerRef.current = window.setTimeout(() => {
				setHud(null);
			}, 1100);
		};

		const isAtEdge = (clientX: number): boolean =>
			clientX <= EDGE_ZONE_PX || clientX >= window.innerWidth - EDGE_ZONE_PX;

		const onWheel = (e: WheelEvent): void => {
			if (!isAtEdge(e.clientX)) return;
			e.preventDefault();
			const st = usePlayerStore.getState();
			const base = st.isMuted ? 0 : st.volume;
			const next = Math.max(
				0,
				Math.min(
					1,
					Math.round(
						(base +
							(e.deltaY < 0
								? Math.max(
										1,
										Math.min(100, useAudioStudioStore.getState().volumeStepPercent || 5)
									) / 100
								: -(
										Math.max(
											1,
											Math.min(100, useAudioStudioStore.getState().volumeStepPercent || 5)
										) / 100
									))) *
							100
					) / 100
				)
			);
			st.setVolume(next);
			flash(next === 0 ? 'Без звука' : `Громкость ${Math.round(next * 100)}%`, next);
		};

		const onAuxClick = (e: MouseEvent): void => {
			if (e.button !== 1 || !isAtEdge(e.clientX)) return;
			e.preventDefault();
			const st = usePlayerStore.getState();
			if (e.shiftKey) {
				void st.nextTrack('manual');
				flash('Следующий трек');
			} else {
				const willPlay = !st.isPlaying;
				void st.togglePlay();
				flash(willPlay ? 'Воспроизведение' : 'Пауза');
			}
		};

		window.addEventListener('wheel', onWheel, { passive: false });
		window.addEventListener('auxclick', onAuxClick);
		return () => {
			window.removeEventListener('wheel', onWheel);
			window.removeEventListener('auxclick', onAuxClick);
			if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
		};
	}, [edgeControlsEnabled]);

	if (!hud) return null;

	return (
		<div className="pointer-events-none fixed top-14 right-4 z-[9995] flex items-center gap-2 rounded-full border border-border/80 bg-card/95 backdrop-blur-xl px-3.5 py-1.5 shadow-2xl text-xs font-medium text-foreground">
			{hud.volume === 0 ? (
				<VolumeX size={14} className="text-accent" />
			) : (
				<Volume2 size={14} className="text-accent" />
			)}
			<span>{hud.label}</span>
		</div>
	);
}
