import { ArtistLinks } from '../ArtistLinks';
import React, { useState, useEffect } from 'react';
import {
	Music,
	X,
	ChevronLeft,
	Trash2,
	Heart,
	ThumbsDown,
	Sparkles,
	Disc3,
	GripVertical,
	Pin,
	RefreshCw,
	Activity,
	HardDrive,
	ArrowUpNarrowWide,
	ArrowDownWideNarrow,
	Waves,
	Undo2,
	Redo2,
} from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import usePlayerStore, { Track } from '@renderer/store/playerStore';
import { KaraokeDisplay } from '../KaraokeDisplay';
import { BlacklistMenuButton } from '../BlacklistMenuButton';
import { MiniEqualizer } from '../ui/MiniEqualizer';
import { unisono } from '../../unisono';
import { getTrackBpm } from '../../audio/bpmAnalyzer';
import { BPM_UPDATED_EVENT } from '../BpmBridge';
import type { UnifiedTrack } from '@shared/types';

function toProviderId(id?: string): UnifiedTrack['providerId'] {
	if (id === 'ytmusic' || id === 'deezer' || id === 'soundcloud' || id === 'local') {
		return id;
	}
	return 'ytmusic';
}

export function RightPanel({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
	const [activeTab, setActiveTab] = useState<'now' | 'queue' | 'lyrics'>('now');
	const [width, setWidth] = useState<number>(320);
	const [isFavorite, setIsFavorite] = useState(false);
	const [likeBurstTick, setLikeBurstTick] = useState(0);
	const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
	const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
	const [altSourcesOpen, setAltSourcesOpen] = useState(false);
	const [altSourcesBusy, setAltSourcesBusy] = useState(false);
	const [altCandidates, setAltCandidates] = useState<UnifiedTrack[]>([]);
	const [switchingSourceId, setSwitchingSourceId] = useState<string | null>(null);
	const [bpmTick, setBpmTick] = useState(0);
	const [lastBpmSort, setLastBpmSort] = useState<'asc' | 'desc' | 'wave' | null>(null);

	const currentTrack = usePlayerStore(s => s.currentTrack);
	const isPlaying = usePlayerStore(s => s.isPlaying);
	const duration = usePlayerStore(s => s.duration);
	const queue = usePlayerStore(s => s.queue);
	const currentIndex = usePlayerStore(s => s.currentIndex);
	const pinnedTrackIds = usePlayerStore(s => s.pinnedTrackIds);
	const autoWaveEnabled = usePlayerStore(s => s.autoWaveEnabled);
	const waveMode = usePlayerStore(s => s.waveMode);
	const removeFromQueue = usePlayerStore(s => s.removeFromQueue);
	const clearQueue = usePlayerStore(s => s.clearQueue);
	const reorderQueue = usePlayerStore(s => s.reorderQueue);
	const sortQueueByBpm = usePlayerStore(s => s.sortQueueByBpm);
	const undoQueue = usePlayerStore(s => s.undoQueue);
	const redoQueue = usePlayerStore(s => s.redoQueue);
	const pruneBlacklistedFromQueue = usePlayerStore(s => s.pruneBlacklistedFromQueue);
	const queueUndoStack = usePlayerStore(s => s.queueUndoStack);
	const queueRedoStack = usePlayerStore(s => s.queueRedoStack);
	const togglePinTrack = usePlayerStore(s => s.togglePinTrack);
	const playQueueIndex = usePlayerStore(s => s.playQueueIndex);
	const play = usePlayerStore(s => s.play);
	const nextTrack = usePlayerStore(s => s.nextTrack);
	const dislikeCurrentTrack = usePlayerStore(s => s.dislikeCurrentTrack);
	const notifyTrackLiked = usePlayerStore(s => s.notifyTrackLiked);

	useEffect(() => {
		const onBpmUpdate = (): void => setBpmTick(t => t + 1);
		window.addEventListener(BPM_UPDATED_EVENT, onBpmUpdate);
		return () => window.removeEventListener(BPM_UPDATED_EVENT, onBpmUpdate);
	}, []);

	const currentBpmInfo = currentTrack ? getTrackBpm(currentTrack) : null;
	const isPlayingFromCache = Boolean(currentTrack?.url && currentTrack.url.includes('/cache?key='));
	const isPlayingPreview = Boolean(
		currentTrack &&
		((currentTrack.url &&
			(currentTrack.url.includes('unisono_preview=1') ||
				currentTrack.url.includes('cdns-preview'))) ||
			(duration > 0 && duration <= 31 && currentTrack.duration > 60))
	);
	void bpmTick;

	useEffect(() => {
		setAltSourcesOpen(false);
		setAltCandidates([]);
	}, [currentTrack?.id]);

	const handleFindAltSources = async (): Promise<void> => {
		if (!currentTrack) return;
		if (altSourcesOpen) {
			setAltSourcesOpen(false);
			return;
		}
		setAltSourcesOpen(true);
		setAltSourcesBusy(true);
		try {
			const results = await unisono.providers.searchAll(
				`${currentTrack.artist} ${currentTrack.title}`.trim()
			);
			setAltCandidates(results.slice(0, 6));
		} catch {
			setAltCandidates([]);
		} finally {
			setAltSourcesBusy(false);
		}
	};

	const handleSwitchToSource = async (
		providerId: string,
		trackId: string,
		overrideMeta?: { title?: string; artist?: string; artwork?: string; duration?: number }
	): Promise<void> => {
		if (!currentTrack || switchingSourceId) return;
		const key = `${providerId}:${trackId}`;
		setSwitchingSourceId(key);
		try {
			const streamUrl = await unisono.providers.getStream(providerId, trackId);
			if (!streamUrl) return;
			await play({
				...currentTrack,
				title: overrideMeta?.title || currentTrack.title,
				artist: overrideMeta?.artist || currentTrack.artist,
				artwork: overrideMeta?.artwork || currentTrack.artwork,
				duration: overrideMeta?.duration || currentTrack.duration,
				url: streamUrl,
			});
			setAltSourcesOpen(false);
		} catch (err) {
			console.warn('[RightPanel] Source switch failed:', err);
		} finally {
			setSwitchingSourceId(null);
		}
	};

	useEffect(() => {
		const onOpenLyrics = () => {
			if (collapsed) onToggle();
			setActiveTab('lyrics');
		};
		window.addEventListener('unisono:openLyrics', onOpenLyrics);
		return () => window.removeEventListener('unisono:openLyrics', onOpenLyrics);
	}, [collapsed, onToggle]);

	useEffect(() => {
		if (!currentTrack) {
			setIsFavorite(false);
			return;
		}
		let mounted = true;
		const syncFav = () => {
			unisono.favorites
				.isFavorite(currentTrack.id)
				.then(res => {
					if (mounted) setIsFavorite(res);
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
		try {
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
			const added = await unisono.favorites.toggle(currentTrack.id, unified);
			setIsFavorite(added);
			if (added) {
				setLikeBurstTick(t => t + 1);
				notifyTrackLiked(currentTrack);
			}
		} catch (e) {
			console.error('Failed to toggle favorite:', e);
		}
	};

	const handleResize = (e: React.MouseEvent) => {
		e.preventDefault();
		const startX = e.clientX;
		const startWidth = width;

		const handleMouseMove = (moveEvent: MouseEvent) => {
			const newWidth = Math.max(260, Math.min(480, startWidth - (moveEvent.clientX - startX)));
			setWidth(newWidth);
		};

		const handleMouseUp = () => {
			localStorage.setItem('right-panel-width', String(width));
			document.removeEventListener('mousemove', handleMouseMove);
			document.removeEventListener('mouseup', handleMouseUp);
		};

		document.addEventListener('mousemove', handleMouseMove);
		document.addEventListener('mouseup', handleMouseUp);
	};

	const actualWidth = collapsed ? 0 : width;

	const handleDeleteTrack = (index: number, e: React.MouseEvent) => {
		e.stopPropagation();
		removeFromQueue(index);
	};

	const handleDragStart = (track: Track, index: number) => (e: React.DragEvent<HTMLDivElement>) => {
		setDraggedIndex(index);
		const payload = JSON.stringify({ type: 'track', track });
		e.dataTransfer.setData('application/x-unisono-queue-index', String(index));
		e.dataTransfer.setData('application/json', payload);
		e.dataTransfer.setData('text/plain', payload);
		e.dataTransfer.effectAllowed = 'move';
	};

	const handleQueueDragOver = (index: number) => (e: React.DragEvent<HTMLDivElement>) => {
		if (draggedIndex === null) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = 'move';
		if (dragOverIndex !== index) {
			setDragOverIndex(index);
		}
	};

	const handleQueueDrop = (toIndex: number) => (e: React.DragEvent<HTMLDivElement>) => {
		e.preventDefault();
		const rawIdx = e.dataTransfer.getData('application/x-unisono-queue-index');
		const fromIndex = draggedIndex !== null ? draggedIndex : rawIdx !== '' ? Number(rawIdx) : -1;
		if (Number.isInteger(fromIndex) && fromIndex >= 0 && fromIndex !== toIndex) {
			reorderQueue(fromIndex, toIndex);
		}
		setDraggedIndex(null);
		setDragOverIndex(null);
	};

	const handleQueueDragEnd = () => {
		setDraggedIndex(null);
		setDragOverIndex(null);
	};

	const upNextTracks = currentIndex >= 0 ? queue.slice(currentIndex + 1, currentIndex + 5) : [];

	return (
		<>
			{collapsed && (
				<button
					onClick={onToggle}
					className="absolute right-2 top-1/2 -translate-y-1/2 z-20 rounded-full bg-card border border-border p-1.5 shadow-md hover:bg-muted transition-colors"
					aria-label="Expand panel"
				>
					<ChevronLeft size={16} />
				</button>
			)}

			<div
				data-collapsed={collapsed ? 'true' : 'false'}
				className="unisono-right-panel relative h-full flex-shrink-0 flex flex-col bg-card border-l border-border overflow-hidden"
				style={{
					width: actualWidth,
					transition: 'width 150ms ease-out',
				}}
			>
				<div
					className="unisono-resizer absolute left-[-4px] top-0 bottom-0 w-1 flex items-center justify-center cursor-col-resize z-10"
					style={{ backgroundColor: 'var(--border)' }}
					onMouseDown={handleResize}
				>
					<div className="flex flex-col items-center gap-1 p-1">
						<div className="w-1 h-3 rounded-full bg-muted" />
						<div className="w-1 h-3 rounded-full bg-muted" />
					</div>
				</div>

				{/* Pill Tabs Header */}
				<div className="p-3 pb-2 flex items-center justify-between gap-2">
					<div className="flex flex-1 bg-muted/40 p-1 rounded-full border border-border/30">
						{(['now', 'queue', 'lyrics'] as const).map(tab => (
							<button
								key={tab}
								onClick={() => setActiveTab(tab)}
								className={cn(
									'flex-1 px-2.5 py-1 rounded-full text-xs font-medium transition-all',
									activeTab === tab
										? 'bg-accent text-accent-foreground shadow-sm'
										: 'text-muted-foreground hover:text-foreground'
								)}
							>
								{tab === 'now' && 'Сейчас'}
								{tab === 'queue' && 'Очередь'}
								{tab === 'lyrics' && 'Текст'}
							</button>
						))}
					</div>
					<button
						onClick={onToggle}
						className="p-1.5 rounded-full hover:bg-muted/60 transition-colors"
						aria-label="Close panel"
					>
						<X size={15} className="text-muted-foreground hover:text-foreground" />
					</button>
				</div>

				<div className="flex-1 overflow-y-auto">
					{/* NOW PLAYING HERO TAB */}
					{activeTab === 'now' && (
						<div className="p-4 pt-2 flex flex-col gap-4">
							{currentTrack ? (
								<>
									{/* Wave status pill */}
									{autoWaveEnabled && (
										<div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-muted/35 border border-border/40 text-xs">
											<span className="flex items-center gap-1.5 text-muted-foreground">
												<Sparkles size={13} className="text-accent" />
												Волна:{' '}
												<strong className="text-foreground font-medium">
													{waveMode === 'balanced'
														? 'Баланс'
														: waveMode === 'familiar'
															? 'Любимое'
															: 'Открытия'}
												</strong>
											</span>
											{currentTrack.isWave && (
												<span className="text-[10px] px-1.5 py-0.5 rounded-full bg-accent/20 text-accent font-medium">
													Wave
												</span>
											)}
										</div>
									)}

									{/* Big glowing square cover */}
									<div
										className={cn(
											'unisono-hero-cover relative aspect-square w-full rounded-2xl overflow-hidden bg-muted/40',
											isPlaying && 'is-playing'
										)}
									>
										{currentTrack.artwork ? (
											<img
												key={currentTrack.id}
												src={currentTrack.artwork}
												alt={currentTrack.title}
												className="w-full h-full object-cover unisono-cover-enter"
											/>
										) : (
											<div className="w-full h-full flex items-center justify-center text-muted-foreground">
												<Disc3 size={56} className="opacity-40" />
											</div>
										)}
									</div>

									{/* Title, Artist, Like/Dislike */}
									<div className="flex items-start justify-between gap-3">
										<div className="min-w-0 flex-1">
											<h3 className="text-lg font-bold text-foreground leading-tight truncate">
												{currentTrack.title}
											</h3>
											<p className="text-sm text-muted-foreground truncate mt-0.5">
												<ArtistLinks
													artists={currentTrack.artist}
													trackTitle={currentTrack.title}
													source={currentTrack.sources?.[0]?.providerId}
													sourceTrackId={
														currentTrack?.sources?.[0]?.trackId ||
														currentTrack?.sources?.[0]?.providerTrackId ||
														currentTrack?.id
													}
												/>
											</p>
										</div>
										<div className="flex items-center gap-1 shrink-0 pt-0.5">
											<BlacklistMenuButton
												track={currentTrack}
												openDirection="down"
												iconSize={15}
												className="p-2 rounded-full"
												onHidden={() => {
													pruneBlacklistedFromQueue();
													void nextTrack('manual');
												}}
											/>
											<button
												onClick={() => void dislikeCurrentTrack()}
												className="p-2 rounded-full hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors"
												title="Не предлагать (пропустить)"
											>
												<ThumbsDown size={16} />
											</button>
											<button
												onClick={handleToggleFavorite}
												className={cn(
													'p-2 rounded-full hover:bg-muted/60 transition-colors',
													'relative',
													isFavorite ? 'text-accent' : 'text-muted-foreground hover:text-foreground'
												)}
												title={isFavorite ? 'Убрать из избранного' : 'В избранное'}
											>
												{likeBurstTick > 0 && isFavorite && (
													<span key={likeBurstTick} className="unisono-heart-ring" />
												)}
												<Heart
													key={`rp-heart-${likeBurstTick}`}
													size={17}
													fill={isFavorite ? 'currentColor' : 'none'}
													className={
														likeBurstTick > 0 && isFavorite ? 'unisono-heart-pop' : undefined
													}
												/>
											</button>
										</div>
									</div>

									{/* Переключатель источников (Source Switcher) + BPM & Offline Cache */}
									<div className="space-y-2">
										<div className="flex items-center gap-1.5 flex-wrap">
											{currentBpmInfo && (
												<span
													className={cn(
														'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border',
														currentBpmInfo.measured
															? 'bg-accent/15 border-accent/40 text-accent'
															: 'bg-muted/45 border-border/50 text-muted-foreground'
													)}
													title={
														currentBpmInfo.measured
															? 'Темп измерен в реальном времени по аудиопотоку'
															: 'Оценка темпа (уточняется во время воспроизведения)'
													}
												>
													<Activity
														size={10}
														className={cn(!currentBpmInfo.measured && isPlaying && 'animate-pulse')}
													/>
													{currentBpmInfo.measured ? '' : '~'}
													{currentBpmInfo.bpm} BPM
												</span>
											)}
											{isPlayingPreview && (
												<span
													className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 border border-amber-500/40 text-amber-400"
													title="YouTube Music и SoundCloud недоступны в вашей сети (например, без VPN в РФ), поэтому играет 30-секундное превью Deezer"
												>
													Превью 30с • нет доступа к YT/SC
												</span>
											)}
											{isPlayingFromCache && !isPlayingPreview && (
												<span
													className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 border border-emerald-500/35 text-emerald-400"
													title="Трек играет мгновенно из локального офлайн-кэша"
												>
													<HardDrive size={10} />
													Офлайн-кэш
												</span>
											)}
											{(currentTrack.sources ?? []).map(src => {
												const sid = src.trackId || src.providerTrackId || '';
												if (!sid) return null;
												const key = `${src.providerId}:${sid}`;
												const label =
													src.providerId === 'ytmusic'
														? 'YouTube'
														: src.providerId === 'soundcloud'
															? 'SoundCloud'
															: src.providerId === 'spotify'
																? 'Spotify'
																: src.providerId === 'deezer'
																	? 'Deezer'
																	: 'Локальный';
												return (
													<button
														key={key}
														type="button"
														disabled={switchingSourceId === key}
														onClick={() => void handleSwitchToSource(src.providerId, sid)}
														className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-muted/50 border border-border/50 text-foreground/80 hover:border-accent hover:text-accent transition-colors disabled:opacity-50"
														title={`Переключить поток на ${label}`}
													>
														{switchingSourceId === key ? '...' : label}
													</button>
												);
											})}
											<button
												type="button"
												onClick={() => void handleFindAltSources()}
												className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-accent/15 border border-accent/35 text-accent hover:bg-accent/25 transition-colors ml-auto"
												title="Найти другую версию или другой источник этого трека"
											>
												<RefreshCw
													size={10}
													className={altSourcesBusy ? 'animate-spin' : undefined}
												/>
												<span>Другой источник</span>
											</button>
										</div>

										{altSourcesOpen && (
											<div className="rounded-xl border border-border/60 bg-background/70 p-2 space-y-1">
												{altSourcesBusy ? (
													<p className="text-[11px] text-muted-foreground text-center py-2">
														Ищем альтернативные потоки...
													</p>
												) : altCandidates.length === 0 ? (
													<p className="text-[11px] text-muted-foreground text-center py-2">
														Альтернативы не найдены
													</p>
												) : (
													altCandidates.map(cand => {
														const firstSrc = cand.sources?.[0];
														const tid = firstSrc?.trackId || firstSrc?.providerTrackId || cand.id;
														const pid = firstSrc?.providerId || cand.providerId;
														const key = `${pid}:${tid}`;
														return (
															<button
																key={cand.id}
																type="button"
																disabled={switchingSourceId === key}
																onClick={() =>
																	void handleSwitchToSource(pid, tid, {
																		duration: cand.duration,
																	})
																}
																className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-muted/60 text-left transition-colors"
															>
																<div className="min-w-0 flex-1">
																	<p className="text-[11px] font-medium text-foreground truncate">
																		{cand.title}
																	</p>
																	<p className="text-[10px] text-muted-foreground truncate">
																		{cand.artists.join(', ')}
																	</p>
																</div>
																<span className="text-[9px] uppercase font-mono px-1.5 py-0.5 rounded bg-muted text-foreground/75 shrink-0">
																	{pid}
																</span>
															</button>
														);
													})
												)}
											</div>
										)}
									</div>

									{/* Up next mini card */}
									{upNextTracks.length > 0 && (
										<div className="rounded-xl bg-muted/25 border border-border/35 p-3">
											<div className="flex items-center justify-between mb-2">
												<span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
													Далее в очереди
												</span>
												<button
													onClick={() => setActiveTab('queue')}
													className="text-xs text-accent hover:underline"
												>
													Все ({queue.length})
												</button>
											</div>
											<div className="space-y-1.5">
												{upNextTracks.map((t, i) => {
													const realIdx = currentIndex + 1 + i;
													return (
														<div
															key={`${t.id}-${realIdx}`}
															onClick={() => void playQueueIndex(realIdx)}
															className="flex items-center gap-2.5 p-1.5 rounded-lg hover:bg-muted/40 cursor-pointer transition-colors"
														>
															<div className="w-8 h-8 rounded-md overflow-hidden bg-muted shrink-0">
																{t.artwork ? (
																	<img
																		src={t.artwork}
																		alt=""
																		className="w-full h-full object-cover"
																	/>
																) : (
																	<div className="w-full h-full flex items-center justify-center">
																		<Music size={12} className="text-muted-foreground" />
																	</div>
																)}
															</div>
															<div className="min-w-0 flex-1">
																<p className="text-xs font-medium text-foreground truncate">
																	{t.title}
																</p>
																<p className="text-[11px] text-muted-foreground truncate">
																	{t.artist}
																</p>
															</div>
														</div>
													);
												})}
											</div>
										</div>
									)}
								</>
							) : (
								<div className="text-center py-16 text-muted-foreground">
									<Disc3 size={40} className="mx-auto mb-3 opacity-30" />
									<p className="text-sm">Включите трек, чтобы увидеть обложку</p>
								</div>
							)}
						</div>
					)}

					{/* QUEUE TAB */}
					{activeTab === 'queue' && queue.length > 0 && (
						<div className="p-2 space-y-2">
							<div className="flex items-center justify-between gap-1.5 px-1.5 py-1 rounded-xl bg-muted/30 border border-border/40">
								<span className="text-[11px] font-medium text-muted-foreground pl-1">
									В очереди: <strong className="text-foreground">{queue.length}</strong>
								</span>
								<div className="flex items-center gap-1">
									<button
										type="button"
										disabled={queueUndoStack.length === 0}
										onClick={() => undoQueue()}
										className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/70 disabled:opacity-30 transition-colors"
										title={
											queueUndoStack.length > 0
												? `Отменить: ${queueUndoStack[queueUndoStack.length - 1].label} (Ctrl+Z)`
												: 'Нечего отменять (Ctrl+Z)'
										}
										aria-label="Отменить изменение очереди"
									>
										<Undo2 size={13} />
									</button>
									<button
										type="button"
										disabled={queueRedoStack.length === 0}
										onClick={() => redoQueue()}
										className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/70 disabled:opacity-30 transition-colors"
										title={
											queueRedoStack.length > 0
												? `Повторить: ${queueRedoStack[queueRedoStack.length - 1].label} (Ctrl+Shift+Z)`
												: 'Нечего повторять (Ctrl+Shift+Z)'
										}
										aria-label="Повторить изменение очереди"
									>
										<Redo2 size={13} />
									</button>
									<button
										type="button"
										onClick={() => {
											clearQueue();
											setLastBpmSort(null);
										}}
										className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-medium text-red-400 bg-red-500/10 border border-red-500/25 hover:bg-red-500/20 transition-colors"
										title="Удалить всю очередь разом (можно вернуть по Ctrl+Z)"
									>
										<Trash2 size={11} />
										<span>Очистить всё</span>
									</button>
								</div>
							</div>
							{queue.length > 2 && (
								<div className="flex items-center justify-between gap-1 px-1.5 py-1.5 rounded-xl bg-muted/35 border border-border/45">
									<span className="inline-flex items-center gap-1 text-[10px] font-semibold text-muted-foreground pl-1">
										<Activity size={11} className="text-accent" />
										BPM
									</span>
									<div className="flex items-center gap-1">
										<button
											type="button"
											onClick={() => {
												sortQueueByBpm('asc');
												setLastBpmSort('asc');
											}}
											className={cn(
												'inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-medium transition-colors',
												lastBpmSort === 'asc'
													? 'bg-accent text-accent-foreground'
													: 'bg-background/60 text-muted-foreground hover:text-foreground'
											)}
											title="Сортировать очередь по нарастанию темпа (BPM ↑)"
										>
											<ArrowUpNarrowWide size={11} />
											<span>Разгон</span>
										</button>
										<button
											type="button"
											onClick={() => {
												sortQueueByBpm('desc');
												setLastBpmSort('desc');
											}}
											className={cn(
												'inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-medium transition-colors',
												lastBpmSort === 'desc'
													? 'bg-accent text-accent-foreground'
													: 'bg-background/60 text-muted-foreground hover:text-foreground'
											)}
											title="Сортировать очередь по спаду темпа (BPM ↓)"
										>
											<ArrowDownWideNarrow size={11} />
											<span>Спад</span>
										</button>
										<button
											type="button"
											onClick={() => {
												sortQueueByBpm('wave');
												setLastBpmSort('wave');
											}}
											className={cn(
												'inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-medium transition-colors',
												lastBpmSort === 'wave'
													? 'bg-accent text-accent-foreground'
													: 'bg-background/60 text-muted-foreground hover:text-foreground'
											)}
											title="DJ-волна: разогрев → пик энергии → мягкий спад"
										>
											<Waves size={11} />
											<span>Волна</span>
										</button>
									</div>
								</div>
							)}
							<div className="space-y-1">
								{queue.map((track, index) => {
									const isCurrentIndex = index === currentIndex;
									const trackBpm = getTrackBpm(track);
									const isDragged = draggedIndex === index;
									const isDropTarget =
										dragOverIndex === index && draggedIndex !== null && draggedIndex !== index;
									const dropBefore = isDropTarget && draggedIndex !== null && draggedIndex > index;
									const dropAfter = isDropTarget && draggedIndex !== null && draggedIndex < index;
									return (
										<div
											key={`${track.id}-${index}`}
											draggable={true}
											onDragStart={handleDragStart(track, index)}
											onDragOver={handleQueueDragOver(index)}
											onDrop={handleQueueDrop(index)}
											onDragEnd={handleQueueDragEnd}
											className={cn(
												'group relative flex items-center gap-2 rounded-xl p-2 hover:bg-muted/35 cursor-grab active:cursor-grabbing transition-all select-none',
												isCurrentIndex && 'bg-accent/15 border border-accent/30',
												isDragged && 'opacity-45 scale-[0.98]',
												dropBefore && 'border-t-2 border-t-accent bg-accent/10',
												dropAfter && 'border-b-2 border-b-accent bg-accent/10'
											)}
											onClick={e => {
												e.stopPropagation();
												void playQueueIndex(index);
											}}
										>
											<span
												className="text-muted-foreground/45 group-hover:text-muted-foreground transition-colors shrink-0"
												title="Перетащите для изменения порядка"
											>
												<GripVertical size={14} />
											</span>

											<div className="relative w-9 h-9 rounded-lg overflow-hidden bg-muted flex-shrink-0">
												{track.artwork && (
													<img
														src={track.artwork}
														alt=""
														className="w-full h-full object-cover"
														draggable={false}
													/>
												)}
												{isCurrentIndex && (
													<div className="absolute inset-0 bg-black/50 flex items-center justify-center">
														<MiniEqualizer playing={isPlaying} />
													</div>
												)}
											</div>

											<span
												className={cn(
													'text-xs w-5 text-center',
													isCurrentIndex ? 'text-accent font-bold' : 'text-muted-foreground'
												)}
											>
												{isCurrentIndex ? '▶' : <Music size={13} className="mx-auto" />}
											</span>

											<div className="flex-1 min-w-0">
												<p
													className={cn(
														'text-sm truncate',
														isCurrentIndex ? 'text-accent font-medium' : 'text-foreground'
													)}
												>
													{track.title}
												</p>
												<p className="text-xs text-muted-foreground truncate">{track.artist}</p>
											</div>

											<span
												className={cn(
													'text-[10px] font-mono tabular-nums shrink-0 px-1.5 py-0.5 rounded-md',
													trackBpm.measured
														? 'text-accent bg-accent/10'
														: 'text-muted-foreground/70 bg-muted/40'
												)}
												title={trackBpm.measured ? 'Измеренный BPM' : 'Ориентировочный BPM'}
											>
												{trackBpm.measured ? '' : '~'}
												{trackBpm.bpm}
											</span>

											{!isCurrentIndex && (
												<button
													type="button"
													onClick={e => {
														e.stopPropagation();
														togglePinTrack(track.id);
													}}
													className={cn(
														'p-1.5 rounded-full transition-colors',
														pinnedTrackIds.includes(track.id)
															? 'text-accent bg-accent/15'
															: 'text-muted-foreground/50 hover:text-foreground hover:bg-muted'
													)}
													title={
														pinnedTrackIds.includes(track.id)
															? 'Открепить трек (сохраняет позицию при перемешивании)'
															: 'Закрепить в очереди (Pin in Queue)'
													}
													aria-label={`Закрепить ${track.title}`}
												>
													<Pin size={12} />
												</button>
											)}

											<button
												onClick={e => {
													e.stopPropagation();
													handleDeleteTrack(index, e);
												}}
												className="p-1.5 rounded-full hover:bg-muted transition-colors"
												aria-label={`Delete ${track.title}`}
											>
												<Trash2 size={13} className="text-muted-foreground" />
											</button>
										</div>
									);
								})}
							</div>
						</div>
					)}

					{activeTab === 'queue' && queue.length === 0 && (
						<div className="text-center py-12 px-4 text-muted-foreground text-sm space-y-3">
							<p>Очередь пуста</p>
							{queueUndoStack.length > 0 && (
								<button
									type="button"
									onClick={() => undoQueue()}
									className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-accent/15 border border-accent/45 text-accent text-xs font-semibold hover:bg-accent/25 transition-colors"
								>
									<Undo2 size={13} />
									<span>Вернуть очередь (Ctrl+Z)</span>
								</button>
							)}
						</div>
					)}

					{/* LYRICS TAB */}
					{activeTab === 'lyrics' && (
						<div className="h-full w-full">
							<KaraokeDisplay className="h-full" />
						</div>
					)}
				</div>
			</div>
		</>
	);
}
