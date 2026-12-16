import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
	Play,
	Pause,
	SkipBack,
	SkipForward,
	Heart,
	Volume2,
	VolumeX,
	Music,
	Focus,
	ChevronDown,
	ChevronUp,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import usePlayerStore from '../../store/playerStore';
import { useThemeStore } from '../../store/themeStore';
import { useEqStore } from '../../store/eqStore';
import { useAudioStudioStore, useHasActiveAudioFx } from '../../store/audioStudioStore';
import { unisono } from '../../unisono';
import { AudioVisualizer, useVisualizerMode } from '../AudioVisualizer';
import { EqualizerModal } from '../EqualizerPanel';
import { MusicVideoStage } from '../MusicVideoStage';
import { TrackCardExporterModal } from '../TrackCardExporterModal';
import { UnisonoActionDeck } from '../UnisonoActionDeck';
import { formatTime } from './PlayerBar';
import { cn } from '@renderer/lib/utils';
import type { UnifiedTrack } from '@shared/types';

function toProviderId(id?: string): UnifiedTrack['providerId'] {
	if (id === 'ytmusic' || id === 'deezer' || id === 'soundcloud' || id === 'local') {
		return id;
	}
	return 'ytmusic';
}

export function DynamicIslandPlayer(): React.ReactElement {
	const [expanded, setExpanded] = useState(false);
	const [isFavorite, setIsFavorite] = useState(false);
	const [mvOpen, setMvOpen] = useState(false);
	const [studioOpen, setStudioOpen] = useState(false);
	const [cardExportOpen, setCardExportOpen] = useState(false);
	const eqEnabled = useEqStore(s => s.enabled);
	const hasActiveFx = useHasActiveAudioFx();
	const ghostMode = useAudioStudioStore(s => s.ghostMode);
	const setGhostMode = useAudioStudioStore(s => s.setGhostMode);
	const addBookmark = useAudioStudioStore(s => s.addBookmark);
	const islandRef = useRef<HTMLDivElement>(null);
	const navigate = useNavigate();
	const [visualizerMode, , cycleVisualizer] = useVisualizerMode();

	const {
		currentTrack,
		isPlaying,
		currentTime,
		duration,
		volume,
		isMuted,
		togglePlay,
		nextTrack,
		prevTrack,
		seek,
		setVolume,
		toggleMute,
		notifyTrackLiked,
	} = usePlayerStore();

	useEffect(() => {
		if (!currentTrack) {
			setIsFavorite(false);
			return;
		}
		let mounted = true;
		unisono.favorites
			.isFavorite(currentTrack.id)
			.then(res => {
				if (mounted) setIsFavorite(res);
			})
			.catch(() => {
				if (mounted) setIsFavorite(false);
			});

		const onFavChanged = (e: Event): void => {
			const detail = (e as CustomEvent<{ trackId?: string; isFavorite?: boolean }>).detail;
			if (detail?.trackId === currentTrack.id && typeof detail.isFavorite === 'boolean') {
				setIsFavorite(detail.isFavorite);
			}
		};
		window.addEventListener('unisono:favorites:changed', onFavChanged);
		return () => {
			mounted = false;
			window.removeEventListener('unisono:favorites:changed', onFavChanged);
		};
	}, [currentTrack]);

	useEffect(() => {
		if (!expanded) return;
		const onOutside = (e: MouseEvent): void => {
			const target = e.target as HTMLElement | null;
			if (target?.closest('[data-unisono-deck-portal="1"]')) return;
			if (islandRef.current && !islandRef.current.contains(e.target as Node)) {
				setExpanded(false);
			}
		};
		document.addEventListener('mousedown', onOutside);
		return () => document.removeEventListener('mousedown', onOutside);
	}, [expanded]);

	const handleToggleLike = async (e: React.MouseEvent): Promise<void> => {
		e.stopPropagation();
		if (!currentTrack) return;
		const unified: UnifiedTrack = {
			id: currentTrack.id,
			providerId: toProviderId(currentTrack.sources?.[0]?.providerId),
			title: currentTrack.title,
			artists: [currentTrack.artist],
			album: currentTrack.album,
			duration: currentTrack.duration,
			cover: currentTrack.artwork,
			sources: currentTrack.sources || [],
		};
		try {
			const res = await unisono.favorites.toggle(currentTrack.id, unified);
			setIsFavorite(res);
			if (res) notifyTrackLiked(currentTrack);
		} catch (err) {
			console.error('DynamicIsland toggle favorite failed:', err);
		}
	};

	const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
	const displayVolume = isMuted ? 0 : volume;

	return (
		<div className="unisono-island-wrap relative flex justify-center pt-1.5 pb-1 px-3 shrink-0 z-40">
			<div
				ref={islandRef}
				className={cn(
					'unisono-dynamic-island relative overflow-hidden border border-white/15 bg-neutral-950/92 backdrop-blur-2xl shadow-[0_14px_40px_rgba(0,0,0,0.65)] transition-all duration-300 ease-out',
					expanded
						? 'w-[min(560px,calc(100vw-96px))] rounded-[26px] p-3.5'
						: 'w-[min(390px,calc(100vw-96px))] rounded-full px-3 py-1.5'
				)}
			>
				{expanded && (
					<AudioVisualizer
						variant="bar"
						className="absolute inset-x-0 bottom-0 h-16 w-full z-0 opacity-75"
					/>
				)}

				{/* Верхняя компактная строка (всегда видна) */}
				<div
					className="relative z-10 flex items-center gap-3 cursor-pointer"
					onClick={() => setExpanded(v => !v)}
				>
					<button
						type="button"
						onClick={e => {
							if (!currentTrack) return;
							e.stopPropagation();
							navigate('/focus');
						}}
						disabled={!currentTrack}
						title={currentTrack ? 'Открыть режим фокуса' : undefined}
						aria-label="Открыть режим фокуса"
						className={cn(
							'group relative rounded-xl overflow-hidden bg-muted shrink-0 transition-all duration-300 cursor-pointer disabled:cursor-default focus:outline-none',
							expanded ? 'w-12 h-12 hover:scale-105' : 'w-8 h-8 rounded-full hover:scale-105'
						)}
					>
						{currentTrack?.artwork ? (
							<img src={currentTrack.artwork} alt="" className="w-full h-full object-cover" />
						) : (
							<div className="w-full h-full flex items-center justify-center text-muted-foreground">
								<Music size={expanded ? 18 : 13} />
							</div>
						)}
						{currentTrack && (
							<span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
								<Focus size={expanded ? 15 : 11} />
							</span>
						)}
					</button>

					<div className="min-w-0 flex-1">
						<p className="text-xs font-semibold text-white truncate">
							{currentTrack?.title || 'Unisono готов'}
						</p>
						<p className="text-[11px] text-white/60 truncate">
							{currentTrack?.artist || 'Выберите трек'}
						</p>
					</div>

					<div className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
						<button
							type="button"
							onClick={() => void prevTrack()}
							className="p-1.5 rounded-full text-white/75 hover:text-white hover:bg-white/10 transition-colors"
							aria-label="Previous"
						>
							<SkipBack size={14} />
						</button>
						<button
							type="button"
							onClick={() => void togglePlay()}
							className="w-7 h-7 rounded-full bg-accent text-accent-foreground flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
							aria-label={isPlaying ? 'Pause' : 'Play'}
						>
							{isPlaying ? (
								<Pause size={13} fill="currentColor" />
							) : (
								<Play size={13} fill="currentColor" className="ml-0.5" />
							)}
						</button>
						<button
							type="button"
							onClick={() => void nextTrack('manual')}
							className="p-1.5 rounded-full text-white/75 hover:text-white hover:bg-white/10 transition-colors"
							aria-label="Next"
						>
							<SkipForward size={14} />
						</button>
						<button
							type="button"
							onClick={() => setExpanded(v => !v)}
							className="p-1 rounded-full text-white/55 hover:text-white transition-colors"
							aria-label={expanded ? 'Свернуть остров' : 'Развернуть остров'}
						>
							{expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
						</button>
					</div>
				</div>

				{/* Раскрытая часть Dynamic Island */}
				{expanded && (
					<div className="relative z-10 mt-3 space-y-2.5">
						<div className="flex items-center gap-2">
							<span className="text-[10px] text-white/60 tabular-nums w-8 text-right">
								{formatTime(currentTime)}
							</span>
							<div
								className="flex-1 h-1.5 rounded-full bg-white/15 overflow-hidden cursor-pointer"
								onClick={e => {
									const rect = e.currentTarget.getBoundingClientRect();
									const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
									seek(ratio * (duration || 0));
								}}
							>
								<div
									className="h-full bg-accent rounded-full transition-all duration-150"
									style={{ width: `${progressPercent}%` }}
								/>
							</div>
							<span className="text-[10px] text-white/60 tabular-nums w-8">
								{formatTime(duration || 0)}
							</span>
						</div>

						<div className="flex items-center justify-between gap-2 pt-0.5">
							<div className="flex items-center gap-1.5">
								<button
									type="button"
									onClick={e => void handleToggleLike(e)}
									disabled={!currentTrack}
									className={cn(
										'p-1.5 rounded-full hover:bg-white/10 transition-colors',
										isFavorite ? 'text-accent' : 'text-white/70 hover:text-white'
									)}
									title="В избранное"
								>
									<Heart size={14} fill={isFavorite ? 'currentColor' : 'none'} />
								</button>

								<UnisonoActionDeck
									hasTrack={Boolean(currentTrack)}
									currentTime={currentTime}
									eqOrFxActive={eqEnabled || hasActiveFx}
									visualizerMode={visualizerMode}
									mvOpen={mvOpen}
									ghostMode={ghostMode}
									variant="island"
									onOpenStudio={() => setStudioOpen(true)}
									onCycleVisualizer={cycleVisualizer}
									onOpenLyrics={() => window.dispatchEvent(new CustomEvent('unisono:openLyrics'))}
									onToggleMv={() => currentTrack && setMvOpen(v => !v)}
									onOpenFocus={() => navigate('/focus')}
									onToggleMiniPlayer={() => void unisono.miniPlayer.toggle()}
									onToggleGhostMode={() => setGhostMode(!ghostMode)}
									onOpenShareCard={() => currentTrack && setCardExportOpen(true)}
									onAddBookmark={() => currentTrack && addBookmark(currentTrack.id, currentTime)}
								/>
							</div>

							<div className="flex items-center gap-1.5">
								<button
									type="button"
									onClick={toggleMute}
									className="p-1 rounded-full text-white/70 hover:text-white"
									aria-label="Mute"
								>
									{isMuted || displayVolume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
								</button>
								<div
									className="w-20 h-1.5 rounded-full bg-white/15 cursor-pointer overflow-hidden"
									onClick={e => {
										const rect = e.currentTarget.getBoundingClientRect();
										const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
										setVolume(ratio);
									}}
								>
									<div
										className="h-full bg-accent rounded-full"
										style={{ width: `${displayVolume * 100}%` }}
									/>
								</div>
							</div>
						</div>
					</div>
				)}
			</div>
			<EqualizerModal open={studioOpen} onClose={() => setStudioOpen(false)} />
			<TrackCardExporterModal
				open={cardExportOpen}
				track={currentTrack}
				onClose={() => setCardExportOpen(false)}
			/>
			{mvOpen &&
				currentTrack &&
				createPortal(
					<div className="fixed bottom-16 right-5 z-[9980] w-[min(460px,calc(100vw-32px))] h-[276px] rounded-2xl overflow-hidden shadow-[0_24px_64px_rgba(0,0,0,0.75)] border border-white/15 bg-black/90 backdrop-blur-2xl">
						<MusicVideoStage
							track={currentTrack}
							isPlaying={isPlaying}
							currentTime={currentTime}
							mode="modal"
							onClose={() => setMvOpen(false)}
							onExpandFocus={() => {
								setMvOpen(false);
								useThemeStore.getState().setFocusStyle('mv');
								navigate('/focus');
							}}
						/>
					</div>,
					document.body
				)}
		</div>
	);
}
