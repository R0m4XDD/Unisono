import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
	Music,
	FolderPlus,
	Search,
	Trash2,
	Clock,
	Play,
	Trash,
	RefreshCw,
	Eye,
	EyeOff,
} from 'lucide-react';
import { cn } from '../lib/utils';
import usePlayerStore, { Track } from '../store/playerStore';
import { unisono, type WatchFoldersStatus } from '../unisono';
import { Folder } from '../../../shared/types';

type ViewMode = 'tracks' | 'albums' | 'artists';

interface AlbumView {
	name: string;
	artist: string;
	tracks: Track[];
	coverArt?: string;
}

function formatDuration(seconds: number | undefined): string {
	if (!seconds || isNaN(seconds)) return '--:--';
	const mins = Math.floor(seconds / 60);
	const secs = Math.floor(seconds % 60);
	return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// Check if track is local (has source === 'local' or local media URL)
function isLocalTrack(track: Track): boolean {
	return (
		Boolean(track.sources?.some(s => s.providerId === 'local')) ||
		Boolean(track.url?.startsWith('file://')) ||
		Boolean(track.url?.startsWith('unisono-media://'))
	);
}

export function LibraryPage() {
	const [viewMode, setViewMode] = useState<ViewMode>('tracks');
	const [scanStatus, setScanStatus] = useState<{
		running: boolean;
		processed: number;
		total: number;
		folder?: string;
	} | null>(null);
	const [folders, setFolders] = useState<Folder[]>([]);
	const [tracks, setTracks] = useState<Track[]>([]);
	const [watchStatus, setWatchStatus] = useState<WatchFoldersStatus>({
		enabled: true,
		watchedFolders: [],
		lastEventAt: null,
	});
	const [syncingAll, setSyncingAll] = useState(false);
	const [watchNotice, setWatchNotice] = useState<string | null>(null);

	const setQueue = usePlayerStore(s => s.setQueue);
	const currentTrack = usePlayerStore(s => s.currentTrack);

	const reloadLibrary = useCallback(async () => {
		try {
			const [foldersData, tracksData, statusData] = await Promise.all([
				unisono.library.getFolders(),
				unisono.library.getTracks(),
				unisono.library.getWatchStatus(),
			]);
			setFolders(foldersData);
			setTracks(tracksData.filter(isLocalTrack));
			setWatchStatus(statusData);
		} catch (e) {
			console.error('Failed to load library:', e);
		}
	}, []);

	// Load folders, tracks and subscribe to Watch Folders events
	useEffect(() => {
		void reloadLibrary();
		let hideTimer: number | undefined;
		const unsub = unisono.library.onUpdated(ev => {
			void reloadLibrary();
			const folderName = ev.folderPath.split(/[\\/]/).filter(Boolean).pop() || ev.folderPath;
			const parts: string[] = [];
			if (ev.added > 0) parts.push(`+${ev.added} новых`);
			if (ev.removed > 0) parts.push(`−${ev.removed} удалено`);
			if (parts.length > 0) {
				setWatchNotice(`Папка «${folderName}»: ${parts.join(', ')}`);
				if (hideTimer) window.clearTimeout(hideTimer);
				hideTimer = window.setTimeout(() => setWatchNotice(null), 5000);
			}
		});
		return () => {
			unsub();
			if (hideTimer) window.clearTimeout(hideTimer);
		};
	}, [reloadLibrary]);

	// Computed collections - only from local tracks
	const albums: AlbumView[] = useMemo(() => {
		const albumMap = new Map<string, Track[]>();
		tracks.forEach(track => {
			if (!track.album) return;
			const key = track.album;
			if (!albumMap.has(key)) {
				albumMap.set(key, []);
			}
			albumMap.get(key)!.push(track);
		});

		return Array.from(albumMap.entries()).map(([name, albumTracks]) => ({
			name,
			artist: albumTracks[0]?.artist || 'Unknown Artist',
			tracks: albumTracks,
			coverArt: albumTracks[0]?.artwork,
		}));
	}, [tracks]);

	const artists = useMemo(() => {
		const artistMap = new Map<string, Track[]>();
		tracks.forEach(track => {
			const key = track.artist;
			if (!artistMap.has(key)) {
				artistMap.set(key, []);
			}
			artistMap.get(key)!.push(track);
		});

		return Array.from(artistMap.entries()).map(([name, artistTracks]) => ({
			name,
			tracks: artistTracks,
			coverArt: artistTracks.find(t => t.artwork)?.artwork,
		}));
	}, [tracks]);

	const handleAddFolder = async () => {
		const result = await unisono.library.selectFolder();
		if (result.ok && result.folder) {
			const folder: Folder = result.folder;
			setFolders(prev =>
				prev.some(f => f.path.toLowerCase() === folder.path.toLowerCase())
					? prev
					: [...prev, folder]
			);
			const status = await unisono.library.getWatchStatus();
			setWatchStatus(status);
		}
	};

	const handleToggleWatchFolders = async () => {
		try {
			const next = await unisono.library.setWatchEnabled(!watchStatus.enabled);
			setWatchStatus(next);
		} catch (e) {
			console.error('Failed to toggle watch folders:', e);
		}
	};

	const handleSyncAllFolders = async () => {
		if (syncingAll) return;
		setSyncingAll(true);
		try {
			const res = await unisono.library.syncAllFolders();
			await reloadLibrary();
			if (res.totalAdded > 0 || res.totalRemoved > 0) {
				const parts: string[] = [];
				if (res.totalAdded > 0) parts.push(`+${res.totalAdded} новых`);
				if (res.totalRemoved > 0) parts.push(`−${res.totalRemoved} удалено`);
				setWatchNotice(`Синхронизация завершена: ${parts.join(', ')}`);
				window.setTimeout(() => setWatchNotice(null), 5000);
			} else {
				setWatchNotice('Новых файлов в отслеживаемых папках не найдено');
				window.setTimeout(() => setWatchNotice(null), 3500);
			}
		} catch (e) {
			console.error('Failed to sync folders:', e);
		} finally {
			setSyncingAll(false);
		}
	};

	const handleRemoveFolder = async (folderPath: string) => {
		const result = await unisono.library.removeFolder(folderPath);
		if (result.ok) {
			setFolders(prev => prev.filter(f => f.path !== folderPath));
			const tracksData = await unisono.library.getTracks();
			const localTracks = tracksData.filter(isLocalTrack);
			setTracks(localTracks);
		}
	};

	const handleScanFolder = async (folderPath: string) => {
		setScanStatus({ running: true, processed: 0, total: 0, folder: folderPath });

		try {
			const result = await unisono.library.scanFolder(folderPath);
			if (result.ok) {
				const tracksData = await unisono.library.getTracks();
				const localTracks = tracksData.filter(isLocalTrack);
				setTracks(localTracks);
				setScanStatus(null);
			} else {
				console.error('Scan failed:', result.error);
				setScanStatus(null);
			}
		} catch (error) {
			console.error('Scan error:', error);
			setScanStatus(null);
		}

		const data = await unisono.library.getFolders();
		setFolders(data);
	};

	// Delete local track from library
	const handleDeleteLocalTrack = async (trackId: string, e: React.MouseEvent) => {
		e.stopPropagation();
		try {
			await unisono.library.deleteTrack(trackId);
			setTracks(prev => prev.filter(t => t.id !== trackId));
		} catch (error) {
			console.error('Failed to delete local track:', error);
		}
	};

	const handlePlayAlbum = (album: AlbumView) => {
		setQueue(album.tracks, 0);
	};

	const handlePlayArtist = (artist: { name: string; tracks: Track[]; coverArt?: string }) => {
		setQueue(artist.tracks, 0);
	};

	const handlePlayTrack = (track: Track, index: number, trackList: Track[]) => {
		setQueue(trackList, index);
	};

	return (
		<div className="flex-1 overflow-y-auto p-6">
			<div className="max-w-6xl mx-auto">
				<div className="flex items-center justify-between mb-6">
					<h1 className="text-2xl font-bold text-foreground">Медиатека</h1>

					<button
						onClick={handleAddFolder}
						className="flex items-center gap-2 px-3 py-2 text-sm rounded-md bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
					>
						<FolderPlus size={16} />
						<span>Добавить папку</span>
					</button>
				</div>

				{/* Folders section */}
				<div className="mb-6 space-y-2.5">
					<div className="flex items-center justify-between gap-2 flex-wrap">
						<div className="flex items-center gap-2">
							<h2 className="text-sm font-medium text-foreground">Папки (Watch Folders)</h2>
							<span
								className={cn(
									'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border',
									watchStatus.enabled
										? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
										: 'bg-muted/60 text-muted-foreground border-border/60'
								)}
							>
								<span
									className={cn(
										'w-1.5 h-1.5 rounded-full',
										watchStatus.enabled ? 'bg-emerald-400 animate-pulse' : 'bg-muted-foreground'
									)}
								/>
								{watchStatus.enabled ? 'Автоотслеживание вкл' : 'Автоотслеживание выкл'}
							</span>
						</div>

						<div className="flex items-center gap-1.5">
							<button
								type="button"
								onClick={() => void handleToggleWatchFolders()}
								className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border border-border/60 bg-background/60 text-foreground/85 hover:text-foreground hover:border-accent/50 transition-colors"
								title="Автоматически подхватывать новые аудиофайлы при добавлении в папки"
							>
								{watchStatus.enabled ? <Eye size={13} /> : <EyeOff size={13} />}
								<span>{watchStatus.enabled ? 'Отслеживать' : 'Включить слежение'}</span>
							</button>
							{folders.length > 0 && (
								<button
									type="button"
									onClick={() => void handleSyncAllFolders()}
									disabled={syncingAll}
									className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border border-border/60 bg-background/60 text-foreground/85 hover:text-foreground hover:border-accent/50 transition-colors disabled:opacity-50"
									title="Быстро проверить все папки на новые и удалённые файлы"
								>
									<RefreshCw size={13} className={syncingAll ? 'animate-spin' : undefined} />
									<span>Проверить сейчас</span>
								</button>
							)}
						</div>
					</div>

					{watchNotice && (
						<div className="px-3 py-2 rounded-xl bg-accent/15 border border-accent/40 text-xs text-foreground">
							{watchNotice}
						</div>
					)}

					{folders.length > 0 ? (
						<div className="flex flex-wrap gap-2">
							{folders.map(folder => (
								<div
									key={folder.id}
									className="flex items-center gap-2 px-3 py-1.5 text-sm rounded-md bg-muted/50 border border-border"
								>
									<span className="text-muted-foreground truncate max-w-[200px]">
										{folder.path}
									</span>
									{scanStatus?.running && scanStatus.folder === folder.path && (
										<span className="text-xs text-muted-foreground">
											({scanStatus.processed}/{scanStatus.total})
										</span>
									)}
									<button
										onClick={() => handleScanFolder(folder.path)}
										disabled={scanStatus?.running}
										className="ml-auto p-1 rounded hover:bg-muted transition-colors"
										aria-label={`Scan ${folder.path}`}
									>
										<Search size={14} className="text-muted-foreground" />
									</button>
									<button
										onClick={() => handleRemoveFolder(folder.path)}
										disabled={scanStatus?.running}
										className="p-1 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-destructive"
										aria-label={`Remove folder ${folder.path}`}
									>
										<Trash2 size={14} />
									</button>
								</div>
							))}
						</div>
					) : (
						<p className="text-sm text-muted-foreground">Папок не добавлено</p>
					)}
				</div>

				{/* Scan status */}
				{scanStatus?.running && (
					<div className="mb-4 p-3 rounded-md bg-muted/30 border border-border">
						<p className="text-sm text-muted-foreground">
							Сканируем: {scanStatus.folder} ({scanStatus.processed}/{scanStatus.total})
						</p>
						<div className="w-full h-1.5 bg-muted rounded overflow-hidden mt-1">
							<div
								className="h-full bg-primary transition-all duration-300"
								style={{
									width: `${scanStatus.total > 0 ? (scanStatus.processed / scanStatus.total) * 100 : 0}%`,
								}}
							/>
						</div>
					</div>
				)}

				{/* View tabs */}
				<div className="border-b border-border mb-4">
					<div className="flex gap-1">
						<button
							onClick={() => setViewMode('tracks')}
							className={cn(
								'px-4 py-2 text-sm font-medium border-b-2 transition-colors',
								viewMode === 'tracks'
									? 'border-b-2 border-accent text-accent'
									: 'border-transparent text-muted-foreground hover:text-foreground'
							)}
						>
							Треки ({tracks.length})
						</button>
						<button
							onClick={() => setViewMode('albums')}
							className={cn(
								'px-4 py-2 text-sm font-medium border-b-2 transition-colors',
								viewMode === 'albums'
									? 'border-b-2 border-accent text-accent'
									: 'border-transparent text-muted-foreground hover:text-foreground'
							)}
						>
							Альбомы ({albums.length})
						</button>
						<button
							onClick={() => setViewMode('artists')}
							className={cn(
								'px-4 py-2 text-sm font-medium border-b-2 transition-colors',
								viewMode === 'artists'
									? 'border-b-2 border-accent text-accent'
									: 'border-transparent text-muted-foreground hover:text-foreground'
							)}
						>
							Артисты ({artists.length})
						</button>
					</div>
				</div>

				{/* Content */}
				{viewMode === 'tracks' && (
					<div className="space-y-1">
						{tracks.length > 0 ? (
							tracks.map((track, index) => (
								<div
									key={track.id}
									className="flex items-center gap-3 rounded-md p-3 hover:bg-muted/30 cursor-pointer"
									onClick={() => handlePlayTrack(track, index, tracks)}
								>
									{track.artwork ? (
										<img
											src={track.artwork}
											alt={track.title}
											className="w-10 h-10 rounded-md object-cover"
										/>
									) : (
										<div className="w-10 h-10 rounded-md bg-muted flex items-center justify-center">
											<Music size={16} className="text-muted-foreground" />
										</div>
									)}
									<div className="flex-1 min-w-0">
										<p className="text-sm text-foreground truncate">{track.title}</p>
										<p className="text-xs text-muted-foreground truncate">{track.artist}</p>
									</div>
									{track.album && (
										<p className="text-xs text-muted-foreground truncate max-w-[120px]">
											{track.album}
										</p>
									)}
									<div className="flex items-center gap-1 text-xs text-muted-foreground w-16 text-right">
										<Clock size={12} />
										<span>{formatDuration(track.duration)}</span>
									</div>
									<button
										onClick={e => handleDeleteLocalTrack(track.id, e)}
										className="p-1.5 rounded-full hover:bg-muted transition-colors text-muted-foreground hover:text-destructive opacity-0 hover:opacity-100"
										aria-label={`Удалить ${track.title} из медиатеки`}
									>
										<Trash size={14} />
									</button>
								</div>
							))
						) : (
							<div className="text-center py-12 text-muted-foreground">
								<p>Нет треков в библиотеке</p>
								<p className="text-sm mt-2">Добавьте папку с музыкой</p>
							</div>
						)}
					</div>
				)}

				{viewMode === 'albums' && (
					<div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
						{albums.length > 0 ? (
							albums.map(album => {
								const isPlaying =
									currentTrack?.album === album.name && currentTrack?.artist === album.artist;
								return (
									<button
										key={album.name}
										onClick={() => handlePlayAlbum(album)}
										className="text-left p-3 rounded-md border border-border hover:bg-muted/30 transition-colors"
									>
										<div className="aspect-square bg-muted rounded-md overflow-hidden mb-2">
											{album.coverArt ? (
												<img
													src={album.coverArt}
													alt={album.name}
													className="w-full h-full object-cover"
												/>
											) : (
												<div className="w-full h-full flex items-center justify-center">
													<Music size={24} className="text-muted-foreground" />
												</div>
											)}
										</div>
										<p className="text-sm font-medium text-foreground truncate">{album.name}</p>
										<p className="text-xs text-muted-foreground truncate">{album.artist}</p>
										{isPlaying && <span className="text-xs text-accent">▶</span>}
									</button>
								);
							})
						) : (
							<div className="col-span-full text-center py-12 text-muted-foreground">
								<p>Нет альбомов</p>
							</div>
						)}
					</div>
				)}

				{viewMode === 'artists' && (
					<div className="space-y-2">
						{artists.length > 0 ? (
							artists.map(artist => {
								const playingTrackIds = new Set(artist.tracks.map(t => t.id));
								const isPlaying = playingTrackIds.has(currentTrack?.id || '');

								return (
									<button
										key={artist.name}
										onClick={() => handlePlayArtist(artist)}
										className="w-full flex items-center gap-3 p-3 rounded-md border border-border hover:bg-muted/30 transition-colors"
									>
										{artist.coverArt ? (
											<img
												src={artist.coverArt}
												alt={artist.name}
												className="w-10 h-10 rounded-full object-cover"
											/>
										) : (
											<div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center">
												<span className="text-xs font-medium text-muted-foreground">
													{artist.name[0]?.toUpperCase()}
												</span>
											</div>
										)}
										<div className="flex-1 text-left">
											<p className="text-sm font-medium text-foreground">{artist.name}</p>
											<p className="text-xs text-muted-foreground">{artist.tracks.length} треков</p>
										</div>
										{isPlaying && <Play size={16} className="text-accent" />}
									</button>
								);
							})
						) : (
							<div className="text-center py-12 text-muted-foreground">
								<p>Нет артистов</p>
							</div>
						)}
					</div>
				)}
			</div>
		</div>
	);
}
