import React, { useEffect, useRef, useState } from 'react';
import { Music, Pause } from 'lucide-react';
import { unisono, type GameOverlayToastPayload } from '../unisono';

export function GameOverlayWindow(): React.ReactElement | null {
	const [payload, setPayload] = useState<GameOverlayToastPayload | null>(null);
	const [visible, setVisible] = useState(false);
	const [toastKey, setToastKey] = useState(0);
	const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		document.documentElement.style.background = 'transparent';
		document.body.style.background = 'transparent';
		document.documentElement.classList.remove('unisono-border-glow');
		const grain = document.getElementById('unisono-film-grain-overlay');
		if (grain) grain.style.display = 'none';

		const unsubscribe = unisono.overlay.onData(next => {
			if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
			if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
			setPayload(next);
			setToastKey(k => k + 1);
			setVisible(true);
			const duration = Math.max(1500, Math.min(8000, next.durationMs ?? 3000));
			hideTimerRef.current = setTimeout(
				() => {
					setVisible(false);
					clearTimerRef.current = setTimeout(() => {
						setPayload(null);
					}, 260);
				},
				Math.max(800, duration - 240)
			);
		});

		return () => {
			unsubscribe();
			if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
			if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
		};
	}, []);

	if (!payload) return null;

	const durationMs = Math.max(1500, Math.min(8000, payload.durationMs ?? 3000));
	const isRight = (payload.position ?? 'top-right').includes('right');

	return (
		<div className="w-screen h-screen flex items-center justify-center p-1.5 pointer-events-none select-none overflow-hidden">
			<div
				className={`relative w-full h-full rounded-2xl bg-[#0e0d18]/90 backdrop-blur-xl px-3.5 py-2.5 flex items-center gap-3 overflow-hidden transition-all duration-200 ${
					visible
						? 'opacity-100 translate-x-0 scale-100'
						: isRight
							? 'opacity-0 translate-x-4 scale-95'
							: 'opacity-0 -translate-x-4 scale-95'
				}`}
			>
				{/* Left accent bar */}
				<div className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-accent" />

				{/* Artwork */}
				<div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-white/10 ml-1">
					{payload.artwork ? (
						<img
							src={payload.artwork}
							alt=""
							referrerPolicy="no-referrer"
							className="w-full h-full object-cover"
						/>
					) : (
						<div className="w-full h-full flex items-center justify-center text-accent">
							<Music size={20} />
						</div>
					)}
				</div>

				{/* Track info */}
				<div className="min-w-0 flex-1 pr-1">
					<div className="flex items-center gap-2">
						<span className="text-[10px] font-semibold uppercase tracking-wider text-accent/90">
							Unisono
						</span>
						<span className="text-[10px] text-white/45">
							{payload.isPlaying ? 'Сейчас играет' : 'На паузе'}
						</span>
					</div>
					<p className="text-[13px] font-semibold text-white truncate leading-tight mt-0.5">
						{payload.title}
					</p>
					<p className="text-[11px] text-white/70 truncate leading-tight mt-0.5">
						{payload.artist}
					</p>
				</div>

				{/* Animated EQ bars or Pause icon */}
				<div className="shrink-0 flex items-center justify-center w-6 h-6">
					{payload.isPlaying ? (
						<div className="flex items-end gap-[2.5px] h-4">
							<span
								className={`w-[3px] rounded-full bg-accent h-2.5 ${visible ? 'animate-pulse' : ''}`}
							/>
							<span
								className={`w-[3px] rounded-full bg-accent h-4 ${visible ? 'animate-pulse' : ''}`}
								style={{ animationDelay: '150ms' }}
							/>
							<span
								className={`w-[3px] rounded-full bg-accent h-3 ${visible ? 'animate-pulse' : ''}`}
								style={{ animationDelay: '300ms' }}
							/>
						</div>
					) : (
						<Pause size={15} className="text-white/55" />
					)}
				</div>

				{/* Shrinking auto-hide countdown bar */}
				<div className="absolute left-0 right-0 bottom-0 h-[2.5px] bg-white/10 overflow-hidden">
					<div
						key={toastKey}
						className="h-full bg-accent origin-left"
						style={{
							animation: visible
								? `unisono-overlay-countdown ${durationMs}ms linear forwards`
								: 'none',
						}}
					/>
				</div>
			</div>
		</div>
	);
}
