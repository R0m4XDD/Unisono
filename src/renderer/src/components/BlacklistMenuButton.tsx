import React, { useEffect, useRef, useState } from 'react';
import { Ban, UserX, Music } from 'lucide-react';
import { useBlacklistStore, getPrimaryArtistDisplay } from '../store/blacklistStore';
import { cn } from '../lib/utils';

interface BlacklistMenuButtonProps {
	track: { id: string; title: string; artist?: string; artists?: string[] };
	onHidden?: (kind: 'track' | 'artist') => void;
	openDirection?: 'up' | 'down';
	className?: string;
	iconSize?: number;
}

export function BlacklistMenuButton({
	track,
	onHidden,
	openDirection = 'up',
	className,
	iconSize = 15,
}: BlacklistMenuButtonProps): React.ReactElement {
	const [open, setOpen] = useState(false);
	const ref = useRef<HTMLDivElement>(null);
	const hideTrack = useBlacklistStore(s => s.hideTrack);
	const hideArtist = useBlacklistStore(s => s.hideArtist);

	const primaryArtist = getPrimaryArtistDisplay(
		track.artists && track.artists.length > 0 ? track.artists : track.artist
	);

	useEffect(() => {
		if (!open) return;
		const onOutside = (e: MouseEvent): void => {
			if (ref.current && !ref.current.contains(e.target as Node)) {
				setOpen(false);
			}
		};
		document.addEventListener('mousedown', onOutside);
		return () => document.removeEventListener('mousedown', onOutside);
	}, [open]);

	return (
		<div className="relative inline-block" ref={ref}>
			<button
				type="button"
				onClick={e => {
					e.stopPropagation();
					e.preventDefault();
					setOpen(v => !v);
				}}
				onMouseDown={e => {
					e.stopPropagation();
					e.preventDefault();
				}}
				className={cn(
					'p-1.5 rounded-lg hover:bg-muted/70 text-muted-foreground hover:text-rose-400 transition-colors shrink-0',
					className
				)}
				aria-label="Скрыть трек или артиста"
				title="Скрыть трек или артиста (блэклист)"
			>
				<Ban size={iconSize} />
			</button>

			{open && (
				<div
					className={cn(
						'absolute right-0 z-[9999] w-56 bg-popover border border-border rounded-xl shadow-2xl py-1',
						openDirection === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
					)}
				>
					<button
						type="button"
						onClick={e => {
							e.stopPropagation();
							hideTrack(track);
							setOpen(false);
							onHidden?.('track');
						}}
						onMouseDown={e => e.stopPropagation()}
						className="w-full px-3 py-2 text-left text-xs text-foreground hover:bg-muted transition-colors flex items-center gap-2"
					>
						<Music size={13} className="text-rose-400 shrink-0" />
						<span className="truncate">Скрыть этот трек</span>
					</button>
					{primaryArtist && primaryArtist.toLowerCase() !== 'unknown artist' && (
						<button
							type="button"
							onClick={e => {
								e.stopPropagation();
								hideArtist(primaryArtist);
								setOpen(false);
								onHidden?.('artist');
							}}
							onMouseDown={e => e.stopPropagation()}
							className="w-full px-3 py-2 text-left text-xs text-foreground hover:bg-muted transition-colors flex items-center gap-2"
						>
							<UserX size={13} className="text-rose-400 shrink-0" />
							<span className="truncate">Скрыть артиста «{primaryArtist}»</span>
						</button>
					)}
				</div>
			)}
		</div>
	);
}
