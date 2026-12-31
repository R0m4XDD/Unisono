import React, { useEffect, useRef, useState } from 'react';
import {
	Play,
	Pause,
	SkipForward,
	SkipBack,
	Volume2,
	VolumeX,
	Heart,
	PictureInPicture2,
	Music,
} from 'lucide-react';
import { unisono, type ShortcutHudPayload } from '../unisono';

export function ShortcutHudWindow(): React.ReactElement | null {
	const [payload, setPayload] = useState<ShortcutHudPayload | null>(null);
	const [visible, setVisible] = useState(false);
	const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		document.documentElement.style.background = 'transparent';
		document.body.style.background = 'transparent';

		const unsubscribe = unisono.hud.onShow(next => {
			if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
			if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
			setPayload(next);
			setVisible(true);
			hideTimerRef.current = setTimeout(() => {
				setVisible(false);
				clearTimerRef.current = setTimeout(() => {
					setPayload(null);
				}, 260);
			}, 1800);
		});

		return () => {
			unsubscribe();
			if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
			if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
		};
	}, []);

	if (!payload) return null;

	const renderIcon = (): React.ReactElement => {
		switch (payload.kind) {
			case 'play':
				return <Play size={16} fill="currentColor" className="ml-0.5 text-accent" />;
			case 'pause':
				return <Pause size={16} fill="currentColor" className="text-accent" />;
			case 'next':
				return <SkipForward size={16} className="text-accent" />;
			case 'prev':
				return <SkipBack size={16} className="text-accent" />;
			case 'volume':
				return payload.volume === 0 ? (
					<VolumeX size={16} className="text-accent" />
				) : (
					<Volume2 size={16} className="text-accent" />
				);
			case 'like':
				return <Heart size={16} fill="currentColor" className="text-accent" />;
			case 'unlike':
				return <Heart size={16} className="text-white/70" />;
			case 'mini':
				return <PictureInPicture2 size={16} className="text-accent" />;
		}
	};

	const volPercent = typeof payload.volume === 'number' ? Math.round(payload.volume * 100) : null;

	return (
		<div className="w-screen h-screen flex items-center justify-center p-1 pointer-events-none select-none overflow-hidden">
			<div
				className={`w-full h-full rounded-2xl border border-white/15 bg-neutral-950/88 backdrop-blur-xl px-3.5 py-2.5 flex items-center gap-3 transition-all duration-200 ${
					visible ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 -translate-y-2 scale-95'
				}`}
			>
				{payload.artwork ? (
					<div className="relative w-11 h-11 rounded-xl overflow-hidden shrink-0 border border-white/10">
						<img src={payload.artwork} alt="" className="w-full h-full object-cover" />
						<div className="absolute inset-0 bg-black/35 flex items-center justify-center">
							{renderIcon()}
						</div>
					</div>
				) : (
					<div className="w-10 h-10 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center shrink-0">
						{payload.kind === 'mini' || payload.kind === 'volume' ? (
							renderIcon()
						) : (
							<Music size={16} className="text-accent" />
						)}
					</div>
				)}

				<div className="min-w-0 flex-1">
					<div className="flex items-center justify-between gap-2">
						<span className="text-xs font-semibold text-white/95 truncate">{payload.label}</span>
						{volPercent !== null && (
							<span className="text-[11px] font-medium tabular-nums text-white/70">
								{volPercent}%
							</span>
						)}
					</div>

					{volPercent !== null ? (
						<div className="mt-2 h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
							<div
								className="h-full rounded-full bg-accent transition-all duration-100"
								style={{ width: `${volPercent}%` }}
							/>
						</div>
					) : payload.title ? (
						<p className="text-[11px] text-white/65 truncate mt-0.5">
							{payload.title}
							{payload.artist ? ` — ${payload.artist}` : ''}
						</p>
					) : null}
				</div>
			</div>
		</div>
	);
}
