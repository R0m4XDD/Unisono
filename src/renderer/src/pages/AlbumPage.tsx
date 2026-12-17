import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import {
	ArrowLeft,
	Play,
	Pause,
	Shuffle,
	Disc3,
	Music2,
	Clock,
	ListPlus,
	FolderPlus,
	Music,
} from 'lucide-react';
import usePlayerStore, { Track } from '../store/playerStore';
import { useLibraryStore } from '@renderer/store/libraryStore';
import { useEffectiveLayout } from '@renderer/store/themeStore';
import { unisono, AlbumDetails } from '../unisono';
import { UnifiedTrack, TrackSource } from '../../../shared/types';
import { formatTime } from '../components/layout/PlayerBar';
import { ArtistLinks } from '../components/ArtistLinks';
import { cn } from '../lib/utils';

const PLAY_PRIORITY = ['ytmusic', 'soundcloud', 'deezer', 'spotify', 'local'];

interface SimplePlaylist {
	id: string;
	name: string;
}

function formatTotalDuration(sec: number): string {
	const hrs = Math.floor(sec / 3600);
	const mins = Math.floor((sec % 3600) / 60);
	const remSec = sec % 60;
	if (hrs > 0) return `${hrs} ч ${mins} мин`;
	if (mins > 0) return `${mins} мин ${remSec} сек`;
	return `${remSec} сек`;
}

function recordTypeLabel(rt?: string): string {
	if (rt === 'album') return 'Альбом';
	if (rt === 'ep') return 'EP (мини-альбом)';
	if (rt === 'single') return 'Сингл';
	return 'Релиз';
}

function pickPlayableSource(sources?: TrackSource[]): TrackSource | undefined {
	if (!sources || sources.length === 0) return undefined;
	for (const p of PLAY_PRIORITY) {
		const found = sources.find(s => s.providerId === p && (s.trackId || s.providerTrackId));
		if (found) return found;
	}
	return sources.find(s => s.trackId || s.providerTrackId);
}

function PlaylistPicker({
	track,
	playlists,
	onRefresh,
}: {
	track: UnifiedTrack;
	playlists: SimplePlaylist[];
	onRefresh: () => Promise<void>;
}): React.ReactElement {
	const [open, setOpen] = useState(false);
	const [saving, setSaving] = useState<string | null>(null);
	const ref = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!open) return;
		const onDoc = (e: MouseEvent): void => {
			if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
		};
		document.addEventListener('mousedown', onDoc);
		return () => document.removeEventListener('mousedown', onDoc);
	}, [open]);

	const handleAdd = async (playlistId: string): Promise<void> => {
		setSaving(playlistId);
		try {
			await unisono.playlists.addTrack(playlistId, track);
			await onRefresh();
			await useLibraryStore.getState().loadPlaylists();
		} finally {
			setSaving(null);
			setOpen(false);
		}
	};

	const userPlaylists = playlists.filter(p => p.id !== 'favorites');

	return (
		<div className="relative inline-block" ref={ref}>
			<button
				type="button"
				onClick={e => {
					e.stopPropagation();
					setOpen(v => !v);
				}}
				className="p-1.5 rounded-lg hover:bg-muted/70 text-muted-foreground hover:text-foreground transition-colors"
				title="Добавить в плейлист"
				aria-label="Добавить в плейлист"
			>
				<FolderPlus size={15} />
			</button>
			{open && (
				<div className="absolute right-0 bottom-full mb-2 z-[9999] w-48 bg-popover border border-border rounded-xl shadow-2xl py-1 max-h-56 overflow-y-auto">
					{userPlaylists.length > 0 ? (
						userPlaylists.map(pl => (
							<button
								key={pl.id}
								type="button"
								onClick={e => {
									e.stopPropagation();
									void handleAdd(pl.id);
								}}
								className="w-full px-3 py-2 text-left text-xs text-foreground hover:bg-muted flex items-center justify-between gap-2"
							>
								<span className="truncate">{pl.name}</span>
								{saving === pl.id && <span className="text-accent text-[10px]">...</span>}
							</button>
						))
					) : (
						<p className="px-3 py-2 text-xs text-muted-foreground">Нет плейлистов</p>
					)}
				</div>
			)}
		</div>
	);
}

export function AlbumPage(): React.ReactElement {
	const { source = 'apple', id = '' } = useParams<{ source: string; id: string }>();
	const [searchParams] = useSearchParams();
	const navigate = useNavigate();
	const layoutMode = useEffectiveLayout();

	const albumId = decodeURIComponent(id);
	const fallbackArtist = searchParams.get('artist') || undefined;
	const fallbackTitle = searchParams.get('title') || undefined;
	const fallbackCover = searchParams.get('cover') || undefined;
	const fallbackType = searchParams.get('type') || undefined;
	const fallbackDate = searchParams.get('date') || undefined;

	const [album, setAlbum] = useState<AlbumDetails | null>(null);
	const [loading, setLoading] = useState(true);
	const [coverFailed, setCoverFailed] = useState(false);
	const [playlists, setPlaylists] = useState<SimplePlaylist[]>([]);

	const currentTrack = usePlayerStore(s => s.currentTrack);
	const isPlaying = usePlayerStore(s => s.isPlaying);
	const playFromList = usePlayerStore(s => s.playFromList);
	const addToQueue = usePlayerStore(s => s.addToQueue);

	const refreshPlaylists = useCallback(async () => {
		try {
			setPlaylists(await unisono.playlists.list());
		} catch {
			setPlaylists([]);
		}
	}, []);

	useEffect(() => {
		void refreshPlaylists();
	}, [refreshPlaylists]);

	useEffect(() => {
		let cancelled = false;
		setLoading(true);
		setCoverFailed(false);

		unisono.providers
			.getAlbumDetails(albumId, source, {
				artist: fallbackArtist,
				title: fallbackTitle,
				cover: fallbackCover,
				recordType: fallbackType,
				releaseDate: fallbackDate,
			})
			.then(data => {
				if (!cancelled) setAlbum(data);
			})
			.catch(err => {
				console.error('[AlbumPage] Failed to load album:', err);
				if (!cancelled) setAlbum(null);
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});

		return () => {
			cancelled = true;
		};
	}, [albumId, source, fallbackArtist, fallbackTitle, fallbackCover, fallbackType, fallbackDate]);

	const buildResolvedTrack = useCallback(async (unified: UnifiedTrack): Promise<Track | null> => {
		const src = pickPlayableSource(unified.sources);
		const srcId = src?.trackId || src?.providerTrackId;
		if (!src?.providerId || !srcId) return null;

		try {
			const url = await unisono.providers.getStream(src.providerId, srcId);
			if (!url) return null;

			return {
				id: unified.id,
				title: unified.title,
				artist: unified.artists.join(', '),
				album: unified.album,
				duration: unified.duration,
				url,
				artwork: unified.cover,
				sources: unified.sources,
			};
		} catch (err) {
			console.warn('[AlbumPage] Primary source stream failed, delegating to fallback:', err);
			return null;
		}
	}, []);

	const handlePlayTrack = useCallback(
		async (tracks: UnifiedTrack[], index: number) => {
			if (!tracks[index]) return;
			const queue: Track[] = tracks.map(t => ({
				id: t.id,
				title: t.title,
				artist: t.artists.join(', '),
				album: t.album,
				duration: t.duration,
				url: '',
				artwork: t.cover,
				sources: t.sources,
			}));
			const resolved = await buildResolvedTrack(tracks[index]);
			if (resolved) {
				queue[index] = resolved;
			}
			await playFromList(queue, index);
		},
		[buildResolvedTrack, playFromList]
	);

	const handleShuffle = useCallback(async () => {
		if (!album || album.tracks.length === 0) return;
		const copy = [...album.tracks];
		for (let i = copy.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[copy[i], copy[j]] = [copy[j], copy[i]];
		}
		await handlePlayTrack(copy, 0);
	}, [album, handlePlayTrack]);

	const handleQueueTrack = useCallback(
		(track: UnifiedTrack) => {
			addToQueue({
				id: track.id,
				title: track.title,
				artist: track.artists.join(', '),
				album: track.album,
				duration: track.duration,
				url: '',
				artwork: track.cover,
				sources: track.sources,
			});
		},
		[addToQueue]
	);

	const cardCls = cn(
		layoutMode === 'fluent' && 'rounded-xl bg-card/75 backdrop-blur-xl border border-border/55',
		(layoutMode === 'bento' || layoutMode === 'studio') &&
			'rounded-2xl bg-card/88 backdrop-blur-xl border border-border/60 shadow-md',
		(layoutMode === 'neoglass' || layoutMode === 'dock') &&
			'rounded-3xl bg-card/55 backdrop-blur-2xl border border-white/15 shadow-xl',
		layoutMode === 'island' &&
			'rounded-3xl bg-card/70 backdrop-blur-2xl border border-border/50 shadow-xl'
	);

	if (loading) {
		return (
			<div className={cn('flex-1 overflow-y-auto px-5 py-4', layoutMode === 'island' && 'pb-28')}>
				<div className="max-w-5xl mx-auto space-y-5 animate-pulse">
					<div className="h-52 rounded-3xl bg-card/60 border border-border/40" />
					<div className="space-y-2">
						{Array.from({ length: 6 }).map((_, i) => (
							<div key={i} className="h-14 rounded-xl bg-card/45 border border-border/30" />
						))}
					</div>
				</div>
			</div>
		);
	}

	if (!album) {
		return (
			<div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
				<Disc3 size={36} className="text-muted-foreground/50 mb-3" />
				<p className="text-base font-semibold text-foreground">Не удалось загрузить релиз</p>
				<button
					type="button"
					onClick={() => navigate(-1)}
					className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-accent text-accent-foreground text-xs font-semibold"
				>
					<ArrowLeft size={14} />
					<span>Назад</span>
				</button>
			</div>
		);
	}

	return (
		<div
			className={cn('flex-1 overflow-y-auto px-5 py-4', layoutMode === 'island' ? 'pb-28' : 'pb-8')}
		>
			<div className="max-w-5xl mx-auto space-y-5">
				<button
					type="button"
					onClick={() => navigate(-1)}
					className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-card/70 backdrop-blur-md border border-border/50 text-muted-foreground hover:text-foreground transition-colors"
				>
					<ArrowLeft size={14} />
					<span>Назад</span>
				</button>

				{/* Album Hero Header */}
				<section className={cn(cardCls, 'relative overflow-hidden p-5 sm:p-7')}>
					{album.cover && !coverFailed && (
						<div className="absolute inset-0 pointer-events-none">
							<img
								src={album.cover}
								alt=""
								aria-hidden="true"
								className="w-full h-full object-cover scale-115 blur-3xl opacity-30"
							/>
							<div className="absolute inset-0 bg-gradient-to-t from-background/90 via-background/55 to-background/35" />
						</div>
					)}

					<div className="relative z-10 flex flex-col sm:flex-row items-start sm:items-end gap-5">
						<div className="w-36 h-36 sm:w-44 sm:h-44 shrink-0 rounded-2xl overflow-hidden bg-muted shadow-2xl border border-white/15">
							{album.cover && !coverFailed ? (
								<img
									src={album.cover}
									alt={album.title}
									onError={() => setCoverFailed(true)}
									className="w-full h-full object-cover"
									draggable={false}
								/>
							) : (
								<div className="w-full h-full flex items-center justify-center">
									<Disc3 size={48} className="text-muted-foreground" />
								</div>
							)}
						</div>

						<div className="flex-1 min-w-0">
							<span className="inline-block text-[11px] font-semibold uppercase tracking-wider text-accent mb-1">
								{recordTypeLabel(album.recordType)}
							</span>
							<h1 className="text-2xl sm:text-4xl font-black tracking-tight text-foreground truncate">
								{album.title}
							</h1>
							<div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-2 text-xs text-foreground/80">
								{album.artist && (
									<button
										type="button"
										onClick={() => navigate(`/artist/${encodeURIComponent(album.artist)}`)}
										className="font-semibold text-foreground hover:text-accent hover:underline transition-colors"
									>
										{album.artist}
									</button>
								)}
								{album.releaseDate && (
									<span className="text-muted-foreground">• {album.releaseDate.slice(0, 4)}</span>
								)}
								<span className="inline-flex items-center gap-1 text-muted-foreground">
									• <Music2 size={12} className="text-accent" />
									{album.tracks.length} треков
								</span>
								{album.totalDurationSec > 0 && (
									<span className="inline-flex items-center gap-1 text-muted-foreground">
										• <Clock size={12} />
										{formatTotalDuration(album.totalDurationSec)}
									</span>
								)}
							</div>

							<div className="flex items-center flex-wrap gap-2.5 mt-5">
								<button
									type="button"
									disabled={album.tracks.length === 0}
									onClick={() => void handlePlayTrack(album.tracks, 0)}
									className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-accent text-accent-foreground text-xs font-bold shadow-lg hover:scale-[1.03] active:scale-95 transition-transform disabled:opacity-40"
								>
									<Play size={15} fill="currentColor" />
									<span>Слушать</span>
								</button>
								<button
									type="button"
									disabled={album.tracks.length === 0}
									onClick={() => void handleShuffle()}
									className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-card/80 border border-border/60 text-foreground text-xs font-semibold hover:border-accent/50 transition-colors disabled:opacity-40"
								>
									<Shuffle size={14} />
									<span>Перемешать</span>
								</button>
							</div>
						</div>
					</div>
				</section>

				{/* Tracklist */}
				<section className={cn(cardCls, 'p-4 sm:p-5 space-y-2')}>
					{album.tracks.length > 0 ? (
						<div className="space-y-0.5">
							{album.tracks.map((track, idx) => {
								const active = currentTrack?.id === track.id && isPlaying;
								return (
									<div
										key={`${track.id}-${idx}`}
										onClick={() => void handlePlayTrack(album.tracks, idx)}
										role="button"
										tabIndex={0}
										onKeyDown={e =>
											(e.key === 'Enter' || e.key === ' ') &&
											(e.preventDefault(), void handlePlayTrack(album.tracks, idx))
										}
										className={cn(
											'group flex items-center gap-3 px-3 py-2 cursor-pointer transition-all',
											layoutMode === 'island' ? 'rounded-full' : 'rounded-xl',
											active
												? 'bg-accent/15 border border-accent/35'
												: 'border border-transparent hover:bg-foreground/[0.06]'
										)}
									>
										<span className="w-6 text-center text-xs tabular-nums text-muted-foreground shrink-0">
											{active ? (
												<span className="inline-block w-2 h-2 rounded-full bg-accent animate-pulse" />
											) : (
												idx + 1
											)}
										</span>

										<div className="relative w-10 h-10 rounded-lg overflow-hidden bg-muted shrink-0 flex items-center justify-center">
											{track.cover ? (
												<img
													src={track.cover}
													alt=""
													className="w-full h-full object-cover"
													draggable={false}
												/>
											) : (
												<Music size={15} className="text-muted-foreground" />
											)}
											<div
												className={cn(
													'absolute inset-0 bg-black/50 flex items-center justify-center transition-opacity',
													active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
												)}
											>
												{active ? (
													<Pause size={14} className="text-white fill-white" />
												) : (
													<Play size={14} className="text-white fill-white translate-x-0.5" />
												)}
											</div>
										</div>

										<div className="flex-1 min-w-0">
											<p
												className={cn(
													'text-sm font-medium truncate',
													active ? 'text-accent' : 'text-foreground'
												)}
											>
												{track.title}
											</p>
											<div className="text-xs text-muted-foreground truncate">
												<ArtistLinks
													artists={track.artists}
													trackTitle={track?.title}
													source={track?.sources?.[0]?.providerId}
													sourceTrackId={
														track?.sources?.[0]?.trackId ||
														track?.sources?.[0]?.providerTrackId ||
														track?.id
													}
												/>
											</div>
										</div>

										<div className="flex items-center gap-2 shrink-0">
											{track.duration > 0 && (
												<span className="text-xs tabular-nums text-muted-foreground w-10 text-right">
													{formatTime(track.duration)}
												</span>
											)}
											<div className="flex items-center gap-0.5 opacity-75 group-hover:opacity-100">
												<PlaylistPicker
													track={track}
													playlists={playlists}
													onRefresh={refreshPlaylists}
												/>
												<button
													type="button"
													onClick={e => {
														e.stopPropagation();
														handleQueueTrack(track);
													}}
													className="p-1.5 rounded-lg hover:bg-muted/70 text-muted-foreground hover:text-accent transition-colors"
													title="В очередь"
													aria-label="В очередь"
												>
													<ListPlus size={15} />
												</button>
											</div>
										</div>
									</div>
								);
							})}
						</div>
					) : (
						<p className="text-xs text-muted-foreground text-center py-10">
							В этом релизе пока не удалось загрузить список треков
						</p>
					)}
				</section>
			</div>
		</div>
	);
}
