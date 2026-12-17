import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
	Shuffle,
	SkipBack,
	Play,
	Pause,
	SkipForward,
	Repeat,
	VolumeX,
	Volume1,
	Volume2,
	Heart,
	ThumbsDown,
	Music,
	Focus,
	BookmarkPlus,
	Moon,
	Timer,
} from 'lucide-react';
import usePlayerStore from '../../store/playerStore';
import { useThemeStore } from '../../store/themeStore';
import { useAudioStudioStore, useHasActiveAudioFx } from '../../store/audioStudioStore';
import { usePomodoroStore } from '../../store/pomodoroStore';
import { unisono } from '../../unisono';
import { useNavigate } from 'react-router-dom';
import type { UnifiedTrack } from '@shared/types';
import { AudioVisualizer, useVisualizerMode } from '../AudioVisualizer';
import { EqualizerModal } from '../EqualizerPanel';
import { MusicVideoStage } from '../MusicVideoStage';
import { TrackCardExporterModal } from '../TrackCardExporterModal';
import { UnisonoActionDeck } from '../UnisonoActionDeck';
import { useEqStore } from '../../store/eqStore';
import { buildArtistUrl } from '../ArtistLinks';

export const formatTime = (seconds: number): string => {
	const mins = Math.floor(seconds / 60);
	const secs = Math.floor(seconds % 60);
	return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
};

function toProviderId(id?: string): UnifiedTrack['providerId'] {
	if (id === 'ytmusic' || id === 'deezer' || id === 'soundcloud' || id === 'local') {
		return id;
	}
	return 'ytmusic';
}

function splitArtists(raw: string): string[] {
	const parts = raw
		.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|×)\s*/i)
		.map(p => p.trim())
		.filter(Boolean);
	return parts.length > 0 ? parts : [raw.trim()];
}

export function PlayerBar() {
	const [isLiking, setIsLiking] = useState(false);
	const [likeBurstTick, setLikeBurstTick] = useState(0);
	const [isFavorite, setIsFavorite] = useState(false);
	const progressRef = useRef<HTMLDivElement>(null);
	const navigate = useNavigate();
	const [visualizerMode, , cycleVisualizer] = useVisualizerMode();
	const [eqOpen, setEqOpen] = useState(false);
	const [mvOpen, setMvOpen] = useState(false);
	const [cardExportOpen, setCardExportOpen] = useState(false);
	const eqEnabled = useEqStore(s => s.enabled);
	const hasActiveFx = useHasActiveAudioFx();
	const bookmarksByTrack = useAudioStudioStore(s => s.bookmarksByTrack);
	const addBookmark = useAudioStudioStore(s => s.addBookmark);
	const removeBookmark = useAudioStudioStore(s => s.removeBookmark);
	const sleepMode = useAudioStudioStore(s => s.sleepMode);
	const sleepRemainingSec = useAudioStudioStore(s => s.sleepRemainingSec);
	const ghostMode = useAudioStudioStore(s => s.ghostMode);
	const setGhostMode = useAudioStudioStore(s => s.setGhostMode);
	const pomoPhase = usePomodoroStore(s => s.phase);
	const pomoRemainingSec = usePomodoroStore(s => s.remainingSec);

	const {
		currentTrack,
		isPlaying,
		currentTime,
		duration,
		volume,
		isMuted,
		shuffle,
		repeat,
		togglePlay,
		seek,
		setVolume,
		toggleMute,
		nextTrack,
		prevTrack,
		dislikeCurrentTrack,
		notifyTrackLiked,
		toggleShuffle,
		cycleRepeat,
	} = usePlayerStore();

	useEffect(() => {
		if (!currentTrack) {
			setIsFavorite(false);
			return;
		}
		let mounted = true;
		const syncFav = () => {
			unisono.favorites
				.isFavorite(currentTrack.id)
				.then(result => {
					if (mounted) setIsFavorite(result);
				})
				.catch(() => {
					if (mounted) setIsFavorite(false);
				});
		};
		syncFav();

		const onFavChanged = (e: Event) => {
			const detail = (e as CustomEvent<{ trackId?: string; isFavorite?: boolean }>).detail;
			if (detail?.trackId === currentTrack.id && typeof detail.isFavorite === 'boolean') {
				setIsFavorite(detail.isFavorite);
			}
		};
		window.addEventListener('unisono:favorites:changed', onFavChanged);
		window.addEventListener('unisono:library:synced', syncFav);
		return () => {
			mounted = false;
			window.removeEventListener('unisono:favorites:changed', onFavChanged);
			window.removeEventListener('unisono:library:synced', syncFav);
		};
	}, [currentTrack]);

	const handleToggleFavorite = async () => {
		if (!currentTrack) return;
		setIsLiking(true);
		try {
			const unifiedTrack: UnifiedTrack = {
				id: currentTrack.id,
				providerId: toProviderId(currentTrack.sources?.[0]?.providerId),
				title: currentTrack.title,
				artists: [currentTrack.artist],
				album: currentTrack.album,
				duration: currentTrack.duration,
				cover: currentTrack.artwork,
				sources: currentTrack.sources || [],
			};
			const result = await unisono.favorites.toggle(currentTrack.id, unifiedTrack);
			setIsFavorite(result);
			if (result) {
				setLikeBurstTick(t => t + 1);
				notifyTrackLiked(currentTrack);
			}
		} catch (e) {
			console.error('Failed to toggle favorite:', e);
		} finally {
			setIsLiking(false);
		}
	};

	const handleOpenLyricsTab = () => {
		window.dispatchEvent(new CustomEvent('unisono:openLyrics'));
	};

	const handleVolumeWheel = (e: React.WheelEvent<HTMLDivElement>) => {
		const step =
			Math.max(1, Math.min(100, useAudioStudioStore.getState().volumeStepPercent || 5)) / 100;
		const base = isMuted ? 0 : volume;
		const next = Math.round((base + (e.deltaY > 0 ? -step : step)) * 100) / 100;
		setVolume(Math.max(0, Math.min(1, next)));
	};

	const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
	const displayVolume = isMuted ? 0 : volume;

	return (
		<footer className="unisono-player-bar relative overflow-hidden h-20 w-full border-t border-white/10 bg-card grid grid-cols-[minmax(150px,240px)_minmax(200px,1fr)_minmax(150px,240px)] items-center gap-4 px-5">
			<AudioVisualizer
				variant="bar"
				className="absolute inset-x-0 bottom-0 h-14 w-full z-0 opacity-90"
			/>
			{/* LEFT: Cover, Title, Heart, Dislike */}
			<div className="relative z-10 flex items-center gap-3 min-w-0">
				<button
					type="button"
					onClick={() => currentTrack && navigate('/focus')}
					disabled={!currentTrack}
					title={currentTrack ? 'Открыть режим фокуса' : undefined}
					aria-label="Открыть режим фокуса"
					className="group relative w-11 h-11 shrink-0 rounded-xl bg-muted overflow-hidden shadow-md transition-transform hover:scale-105 active:scale-95 disabled:hover:scale-100 disabled:cursor-default cursor-pointer focus:outline-none focus:ring-2 focus:ring-accent/60"
				>
					{currentTrack?.artwork ? (
						<img
							src={currentTrack.artwork}
							alt={`${currentTrack.title} cover`}
							className="w-full h-full object-cover"
						/>
					) : (
						<div className="flex items-center justify-center w-full h-full text-muted-foreground">
							<Music size={18} />
						</div>
					)}
					{currentTrack && (
						<span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
							<Focus size={16} />
						</span>
					)}
				</button>
				<div className="min-w-0 flex-1">
					<p
						onClick={handleOpenLyricsTab}
						className="text-sm text-foreground font-medium truncate cursor-pointer hover:text-accent transition-colors"
						title="Открыть текст"
					>
						{currentTrack?.title || 'Нет трека'}
					</p>
					{currentTrack?.artist ? (
						<div
							className="text-muted-foreground text-xs truncate"
							title={`Открыть исполнителя: ${currentTrack.artist}`}
						>
							{splitArtists(currentTrack.artist).map((artistName, idx, arr) => (
								<React.Fragment key={`${artistName}-${idx}`}>
									<button
										type="button"
										onClick={() =>
											navigate(
												buildArtistUrl(artistName, {
													trackTitle: currentTrack.title,
													source: currentTrack.sources?.[0]?.providerId,
													sourceTrackId:
														currentTrack.sources?.[0]?.trackId ||
														currentTrack.sources?.[0]?.providerTrackId ||
														currentTrack.id,
												})
											)
										}
										className="hover:text-accent hover:underline cursor-pointer transition-colors"
									>
										{artistName}
									</button>
									{idx < arr.length - 1 && <span>, </span>}
								</React.Fragment>
							))}
						</div>
					) : (
						<p className="text-muted-foreground text-xs truncate">—</p>
					)}
				</div>
				<div className="flex items-center gap-0.5 shrink-0">
					<button
						onClick={handleToggleFavorite}
						disabled={isLiking || !currentTrack}
						className={`relative p-1.5 rounded-full hover:bg-muted/60 transition-all ${isFavorite ? 'text-accent' : 'text-muted-foreground hover:text-foreground'} ${!currentTrack ? 'opacity-40 cursor-not-allowed' : ''}`}
						aria-label={isFavorite ? 'Убрать из избранного' : 'В избранное'}
						title="В избранное"
					>
						{likeBurstTick > 0 && isFavorite && (
							<span key={likeBurstTick} className="unisono-heart-ring" />
						)}
						<Heart
							key={`pb-heart-${likeBurstTick}`}
							size={15}
							fill={isFavorite ? 'currentColor' : 'none'}
							className={likeBurstTick > 0 && isFavorite ? 'unisono-heart-pop' : undefined}
						/>
					</button>
					<button
						onClick={() => void dislikeCurrentTrack()}
						disabled={!currentTrack}
						className={`p-1.5 rounded-full hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors ${!currentTrack ? 'opacity-40 cursor-not-allowed' : ''}`}
						aria-label="Не предлагать"
						title="Дизлайк (пропустить в волне)"
					>
						<ThumbsDown size={14} />
					</button>
				</div>
			</div>

			{/* CENTER: Controls + Progress */}
			<div className="relative z-10 flex flex-col items-center justify-center gap-1.5 w-full max-w-[520px] justify-self-center">
				<div className="flex items-center justify-center gap-3.5">
					<button
						className="p-1.5 rounded-full hover:bg-muted/60 transition-colors"
						aria-label={shuffle ? 'Shuffle on' : 'Shuffle off'}
						onClick={toggleShuffle}
					>
						<Shuffle size={15} className={shuffle ? 'text-accent' : 'text-muted-foreground'} />
					</button>
					<button
						className="p-1.5 rounded-full hover:bg-muted/60 transition-colors"
						aria-label="Previous track"
						onClick={() => void prevTrack()}
					>
						<SkipBack size={17} className="text-muted-foreground hover:text-foreground" />
					</button>
					<button
						className="unisono-play-btn w-9 h-9 rounded-full flex items-center justify-center bg-accent text-accent-foreground hover:scale-105 active:scale-95 transition-transform"
						aria-label={isPlaying ? 'Pause' : 'Play'}
						onClick={() => void togglePlay()}
					>
						{isPlaying ? (
							<Pause size={17} fill="currentColor" />
						) : (
							<Play size={17} fill="currentColor" className="ml-0.5" />
						)}
					</button>
					<button
						className="p-1.5 rounded-full hover:bg-muted/60 transition-colors"
						aria-label="Next track"
						onClick={() => void nextTrack('manual')}
					>
						<SkipForward size={17} className="text-muted-foreground hover:text-foreground" />
					</button>
					<button
						className="p-1.5 rounded-full hover:bg-muted/60 transition-colors"
						aria-label="Repeat"
						onClick={cycleRepeat}
					>
						<Repeat
							size={15}
							className={
								repeat === 'one'
									? 'text-accent'
									: repeat === 'all'
										? 'text-accent/80'
										: 'text-muted-foreground'
							}
						/>
					</button>
				</div>

				<div className="flex items-center gap-2.5 w-full">
					<span className="text-[11px] text-muted-foreground tabular-nums w-9 text-right">
						{formatTime(currentTime)}
					</span>
					<div ref={progressRef} className="relative flex-1 cursor-pointer py-1.5">
						<div
							className="unisono-progress-track relative h-1.5 rounded-full bg-muted/60 overflow-hidden cursor-pointer"
							onClick={e => {
								const target = e.currentTarget as HTMLDivElement;
								const clickX = e.clientX - target.getBoundingClientRect().left;
								const width = target.offsetWidth;
								if (width > 0) {
									seek((clickX / width) * (duration || 0));
								}
							}}
						>
							<div
								className="unisono-progress-fill absolute inset-y-0 left-0 h-full bg-accent rounded-full transition-all duration-150"
								style={{ width: `${progressPercent}%` }}
							/>
						</div>
						{/* Таймкод-метки (закладки на любимый дроп/припев) */}
						{currentTrack &&
							duration > 0 &&
							(bookmarksByTrack[currentTrack.id] ?? []).map(bm => {
								const pct = Math.max(0, Math.min(100, (bm.time / duration) * 100));
								return (
									<button
										key={bm.id}
										type="button"
										onClick={e => {
											e.stopPropagation();
											seek(bm.time);
										}}
										onContextMenu={e => {
											e.preventDefault();
											e.stopPropagation();
											removeBookmark(currentTrack.id, bm.id);
										}}
										style={{ left: `${pct}%` }}
										title={`Метка ${bm.label} — клик: перейти, ПКМ: удалить`}
										aria-label={`Перейти к метке ${bm.label}`}
										className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rotate-45 rounded-[2px] bg-amber-300 border border-black/70 shadow-[0_0_8px_rgba(251,191,36,0.9)] hover:scale-125 transition-transform z-20"
									/>
								);
							})}
					</div>
					<span className="text-[11px] text-muted-foreground tabular-nums w-9 text-left">
						{formatTime(duration || 0)}
					</span>
					<button
						type="button"
						disabled={!currentTrack || duration <= 0}
						onClick={() => currentTrack && addBookmark(currentTrack.id, currentTime)}
						className="p-1 rounded-md text-muted-foreground/75 hover:text-amber-300 hover:bg-muted/50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
						title="Поставить таймкод-метку на текущую секунду (ПКМ по метке — удалить)"
						aria-label="Добавить таймкод-метку"
					>
						<BookmarkPlus size={13} />
					</button>
				</div>
			</div>

			{/* RIGHT: Focus, Lyrics, Inline Volume Slider */}
			<div
				className="relative z-10 flex items-center justify-end gap-2.5"
				onWheel={handleVolumeWheel}
			>
				{pomoPhase !== 'idle' && (
					<button
						type="button"
						onClick={() => setEqOpen(true)}
						className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-[10px] font-mono text-emerald-300 tabular-nums hover:bg-emerald-500/25 transition-colors"
						title={pomoPhase === 'focus' ? 'Pomodoro: Фокус' : 'Pomodoro: Перерыв'}
					>
						<Timer size={11} />
						<span>{formatTime(pomoRemainingSec)}</span>
					</button>
				)}
				{sleepMode !== 'off' && (
					<button
						type="button"
						onClick={() => setEqOpen(true)}
						className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent/20 border border-accent/45 text-[10px] font-mono text-accent tabular-nums hover:bg-accent/30 transition-colors"
						title="Сонный таймер активен — нажмите для настройки"
					>
						<Moon size={11} />
						<span>{formatTime(sleepRemainingSec)}</span>
					</button>
				)}
				<UnisonoActionDeck
					hasTrack={Boolean(currentTrack)}
					currentTime={currentTime}
					eqOrFxActive={eqEnabled || hasActiveFx}
					visualizerMode={visualizerMode}
					mvOpen={mvOpen}
					ghostMode={ghostMode}
					variant="bar"
					onOpenStudio={() => setEqOpen(true)}
					onCycleVisualizer={cycleVisualizer}
					onOpenLyrics={handleOpenLyricsTab}
					onToggleMv={() => currentTrack && setMvOpen(v => !v)}
					onOpenFocus={() => navigate('/focus')}
					onToggleMiniPlayer={() => void unisono.miniPlayer.toggle()}
					onToggleGhostMode={() => setGhostMode(!ghostMode)}
					onOpenShareCard={() => currentTrack && setCardExportOpen(true)}
					onAddBookmark={() => currentTrack && addBookmark(currentTrack.id, currentTime)}
				/>

				<div className="flex items-center gap-1.5">
					<button
						className="p-1.5 rounded-full hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors"
						aria-label="Mute"
						onClick={toggleMute}
						title={`Громкость: ${Math.round(displayVolume * 100)}%`}
					>
						{isMuted || displayVolume === 0 ? (
							<VolumeX size={16} />
						) : displayVolume < 0.5 ? (
							<Volume1 size={16} />
						) : (
							<Volume2 size={16} />
						)}
					</button>
					<div
						className="w-20 h-1.5 rounded-full bg-muted/60 cursor-pointer overflow-hidden hidden sm:block"
						onClick={e => {
							const rect = e.currentTarget.getBoundingClientRect();
							const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
							setVolume(ratio);
						}}
						title={`${Math.round(displayVolume * 100)}%`}
					>
						<div
							className="h-full bg-accent rounded-full transition-all duration-100"
							style={{ width: `${displayVolume * 100}%` }}
						/>
					</div>
				</div>
			</div>

			<EqualizerModal open={eqOpen} onClose={() => setEqOpen(false)} />
			<TrackCardExporterModal
				open={cardExportOpen}
				track={currentTrack}
				onClose={() => setCardExportOpen(false)}
			/>
			{mvOpen &&
				currentTrack &&
				createPortal(
					<div className="fixed bottom-24 right-5 z-[9980] w-[min(460px,calc(100vw-32px))] h-[276px] rounded-2xl overflow-hidden shadow-[0_24px_64px_rgba(0,0,0,0.75)] border border-white/15 bg-black/90 backdrop-blur-2xl">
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
		</footer>
	);
}
