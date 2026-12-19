import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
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
	CheckSquare,
	Square,
	Filter,
	RotateCcw,
	X,
	AlertTriangle,
} from 'lucide-react';
import { cn } from '../lib/utils';
import usePlayerStore, { Track } from '../store/playerStore';
import { unisono, type WatchFoldersStatus, type LibraryCleanupConfig } from '../unisono';
import { Folder } from '../../../shared/types';

type ViewMode = 'tracks' | 'albums' | 'artists';

interface AlbumView {
	name: string;
	artist: string;
	tracks: Track[];
	coverArt?: string;
}

const MIN_DURATION_OPTIONS = [
	{ sec: 0, label: 'Все' },
	{ sec: 5, label: '≥ 5с' },
	{ sec: 10, label: '≥ 10с' },
	{ sec: 15, label: '≥ 15с' },
	{ sec: 30, label: '≥ 30с' },
	{ sec: 60, label: '≥ 60с' },
];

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
	const [cleanupConfig, setCleanupConfig] = useState<LibraryCleanupConfig>({
		minDurationSec: 0,
		ignoredCount: 0,
	});
	const [syncingAll, setSyncingAll] = useState(false);
	const [watchNotice, setWatchNotice] = useState<string | null>(null);

	// Поиск, массовое выделение и безопасное удаление
	const [searchQuery, setSearchQuery] = useState('');
	const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
	const [confirmBulkTrash, setConfirmBulkTrash] = useState(false);
	const [confirmSingleTrashId, setConfirmSingleTrashId] = useState<string | null>(null);
	const [cleanupBusy, setCleanupBusy] = useState(false);
	const lastClickedIndexRef = useRef<number | null>(null);
	const noticeTimerRef = useRef<number | undefined>(undefined);

	const setQueue = usePlayerStore(s => s.setQueue);
	const currentTrack = usePlayerStore(s => s.currentTrack);

	const showNotice = useCallback((msg: string, ms = 4500) => {
		setWatchNotice(msg);
		if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
		noticeTimerRef.current = window.setTimeout(() => setWatchNotice(null), ms);
	}, []);

	const reloadLibrary = useCallback(async () => {
		try {
			const [foldersData, tracksData, statusData, cleanupData] = await Promise.all([
				unisono.library.getFolders(),
				unisono.library.getTracks(),
				unisono.library.getWatchStatus(),
				unisono.library.getCleanupConfig(),
			]);
			const localTracks = tracksData.filter(isLocalTrack);
			setFolders(foldersData);
			setTracks(localTracks);
			setWatchStatus(statusData);
			setCleanupConfig(cleanupData);
			const validIds = new Set(localTracks.map(t => t.id));
			setSelectedIds(prev => {
				const next = new Set<string>();
				prev.forEach(id => {
					if (validIds.has(id)) next.add(id);
				});
				return next;
			});
		} catch (e) {
			console.error('Failed to load library:', e);
		}
	}, []);

	// Load folders, tracks and subscribe to Watch Folders events
	useEffect(() => {
		void reloadLibrary();
		const unsub = unisono.library.onUpdated(ev => {
			void reloadLibrary();
			const folderName = ev.folderPath.split(/[\\/]/).filter(Boolean).pop() || ev.folderPath;
			const parts: string[] = [];
			if (ev.added > 0) parts.push(`+${ev.added} новых`);
			if (ev.removed > 0) parts.push(`−${ev.removed} удалено`);
			if (parts.length > 0) {
				showNotice(`Папка «${folderName}»: ${parts.join(', ')}`, 5000);
			}
		});
		return () => {
			unsub();
			if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
		};
	}, [reloadLibrary, showNotice]);

	const filteredTracks = useMemo(() => {
		const q = searchQuery.trim().toLowerCase();
		if (!q) return tracks;
		return tracks.filter(t => {
			const fp = (t as Track & { filePath?: string }).filePath || '';
			return (
				t.title.toLowerCase().includes(q) ||
				t.artist.toLowerCase().includes(q) ||
				(t.album || '').toLowerCase().includes(q) ||
				fp.toLowerCase().includes(q)
			);
		});
	}, [tracks, searchQuery]);

	const shortThresholdForQuickSelect =
		cleanupConfig.minDurationSec > 0 ? cleanupConfig.minDurationSec : 15;
	const shortTracksCount = useMemo(
		() => tracks.filter(t => (t.duration || 0) < shortThresholdForQuickSelect).length,
		[tracks, shortThresholdForQuickSelect]
	);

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
				showNotice(`Синхронизация завершена: ${parts.join(', ')}`, 5000);
			} else {
				showNotice('Новых файлов в отслеживаемых папках не найдено', 3500);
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
			await reloadLibrary();
		}
	};

	const handleScanFolder = async (folderPath: string) => {
		setScanStatus({ running: true, processed: 0, total: 0, folder: folderPath });

		try {
			const result = await unisono.library.scanFolder(folderPath);
			if (result.ok) {
				await reloadLibrary();
			} else {
				console.error('Scan failed:', result.error);
			}
		} catch (error) {
			console.error('Scan error:', error);
		} finally {
			setScanStatus(null);
		}
	};

	const toggleSelectTrack = (trackId: string, index: number, e: React.MouseEvent) => {
		e.stopPropagation();
		setConfirmBulkTrash(false);
		setSelectedIds(prev => {
			const next = new Set(prev);
			if (e.shiftKey && lastClickedIndexRef.current !== null) {
				const from = Math.min(lastClickedIndexRef.current, index);
				const to = Math.max(lastClickedIndexRef.current, index);
				const shouldSelect = !prev.has(trackId);
				for (let i = from; i <= to; i++) {
					const item = filteredTracks[i];
					if (!item) continue;
					if (shouldSelect) next.add(item.id);
					else next.delete(item.id);
				}
			} else {
				if (next.has(trackId)) next.delete(trackId);
				else next.add(trackId);
			}
			return next;
		});
		lastClickedIndexRef.current = index;
	};

	const allFilteredSelected =
		filteredTracks.length > 0 && filteredTracks.every(t => selectedIds.has(t.id));

	const handleToggleSelectAllFiltered = () => {
		setConfirmBulkTrash(false);
		if (allFilteredSelected) {
			setSelectedIds(prev => {
				const next = new Set(prev);
				filteredTracks.forEach(t => next.delete(t.id));
				return next;
			});
		} else {
			setSelectedIds(prev => {
				const next = new Set(prev);
				filteredTracks.forEach(t => next.add(t.id));
				return next;
			});
		}
	};

	const handleSelectShortTracks = () => {
		setConfirmBulkTrash(false);
		const ids = tracks.filter(t => (t.duration || 0) < shortThresholdForQuickSelect).map(t => t.id);
		if (ids.length === 0) {
			showNotice(`Треков короче ${shortThresholdForQuickSelect} сек не найдено`, 3000);
			return;
		}
		setSelectedIds(new Set(ids));
		showNotice(`Выбрано коротких треков (< ${shortThresholdForQuickSelect}с): ${ids.length}`, 3500);
	};

	const handleDeleteSingleTrack = async (
		track: Track,
		deleteFile: boolean,
		e: React.MouseEvent
	) => {
		e.stopPropagation();
		if (cleanupBusy) return;

		if (deleteFile && confirmSingleTrashId !== track.id) {
			setConfirmSingleTrashId(track.id);
			return;
		}

		setCleanupBusy(true);
		setConfirmSingleTrashId(null);
		try {
			const res = await unisono.library.deleteTrack(track.id, {
				deleteFile,
				ignorePath: !deleteFile,
			});
			if (res.ok) {
				setTracks(prev => prev.filter(t => t.id !== track.id));
				window.dispatchEvent(new CustomEvent('unisono:library:mutated'));
				setSelectedIds(prev => {
					const next = new Set(prev);
					next.delete(track.id);
					return next;
				});
				const cfg = await unisono.library.getCleanupConfig();
				setCleanupConfig(cfg);
				showNotice(
					deleteFile
						? `Файл «${track.title}» отправлен в Корзину Windows`
						: `«${track.title}» убран из медиатеки (автоскан его не вернёт)`
				);
			} else if (res.error) {
				showNotice(res.error, 5000);
			}
		} catch (error) {
			console.error('Failed to delete local track:', error);
		} finally {
			setCleanupBusy(false);
		}
	};

	const handleBulkDelete = async (deleteFiles: boolean) => {
		if (cleanupBusy || selectedIds.size === 0) return;
		if (deleteFiles && !confirmBulkTrash) {
			setConfirmBulkTrash(true);
			return;
		}

		setCleanupBusy(true);
		setConfirmBulkTrash(false);
		const ids = [...selectedIds];
		try {
			const res = await unisono.library.deleteTracks(ids, {
				deleteFiles,
				ignorePaths: !deleteFiles,
			});
			await reloadLibrary();
			setSelectedIds(new Set());
			window.dispatchEvent(new CustomEvent('unisono:library:mutated'));
			if (deleteFiles) {
				showNotice(
					res.failed.length > 0
						? `Отправлено в Корзину: ${res.trashed}, ошибок: ${res.failed.length}`
						: `Отправлено в Корзину Windows: ${res.trashed} файл.`,
					5000
				);
			} else {
				showNotice(`Убрано из медиатеки: ${res.deleted} трек. (добавлены в игнор-лист)`, 5000);
			}
		} catch (error) {
			console.error('Failed to bulk delete tracks:', error);
		} finally {
			setCleanupBusy(false);
		}
	};

	const handleSetMinDuration = async (sec: number) => {
		if (cleanupBusy) return;
		setCleanupBusy(true);
		try {
			const cfg = await unisono.library.setMinDuration(sec);
			setCleanupConfig(cfg);
			showNotice(
				sec > 0
					? `Фильтр сканирования: только треки от ${sec} сек`
					: 'Фильтр длительности отключён (все файлы)',
				3500
			);
		} catch (e) {
			console.error('Failed to update min duration:', e);
		} finally {
			setCleanupBusy(false);
		}
	};

	const handlePurgeShortTracks = async () => {
		if (cleanupBusy) return;
		setCleanupBusy(true);
		try {
			const res = await unisono.library.purgeShortTracks(shortThresholdForQuickSelect);
			setCleanupConfig(res.config);
			await reloadLibrary();
			showNotice(
				res.removed > 0
					? `Удалено коротких треков (< ${shortThresholdForQuickSelect}с): ${res.removed}`
					: `Коротких треков (< ${shortThresholdForQuickSelect}с) не найдено`,
				4500
			);
		} catch (e) {
			console.error('Failed to purge short tracks:', e);
		} finally {
			setCleanupBusy(false);
		}
	};

	const handleClearIgnored = async () => {
		if (cleanupBusy) return;
		setCleanupBusy(true);
		try {
			const cfg = await unisono.library.clearIgnored();
			setCleanupConfig(cfg);
			showNotice('Список скрытых файлов очищен — нажми «Проверить сейчас», чтобы вернуть их', 5000);
		} catch (e) {
			console.error('Failed to clear ignored paths:', e);
		} finally {
			setCleanupBusy(false);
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

						<div className="flex items-center gap-1.5 flex-wrap">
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

					{/* Фильтр коротких звуков и скрытые файлы */}
					<div className="flex items-center justify-between gap-2 flex-wrap px-3 py-2 rounded-xl bg-muted/30 border border-border/60">
						<div className="flex items-center gap-1.5 flex-wrap">
							<Filter size={13} className="text-accent shrink-0" />
							<span className="text-xs text-muted-foreground mr-1">Мин. длина при скане:</span>
							{MIN_DURATION_OPTIONS.map(opt => (
								<button
									key={opt.sec}
									type="button"
									disabled={cleanupBusy}
									onClick={() => void handleSetMinDuration(opt.sec)}
									className={cn(
										'px-2 py-0.5 rounded-md text-[11px] border transition-colors',
										cleanupConfig.minDurationSec === opt.sec
											? 'bg-accent/20 border-accent text-foreground font-semibold'
											: 'bg-background/60 border-border/60 text-muted-foreground hover:text-foreground'
									)}
								>
									{opt.label}
								</button>
							))}
						</div>

						<div className="flex items-center gap-1.5 flex-wrap">
							{shortTracksCount > 0 && (
								<button
									type="button"
									disabled={cleanupBusy}
									onClick={() => void handlePurgeShortTracks()}
									className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] border border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 transition-colors"
									title={`Убрать из базы все треки короче ${shortThresholdForQuickSelect} сек и включить фильтр`}
								>
									<Trash size={12} />
									<span>
										Убрать короткие (&lt; {shortThresholdForQuickSelect}с: {shortTracksCount})
									</span>
								</button>
							)}
							{cleanupConfig.ignoredCount > 0 && (
								<button
									type="button"
									disabled={cleanupBusy}
									onClick={() => void handleClearIgnored()}
									className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] border border-border/60 bg-background/60 text-muted-foreground hover:text-foreground hover:border-accent/50 transition-colors"
									title="Очистить список скрытых файлов, чтобы их снова можно было добавить сканированием"
								>
									<RotateCcw size={12} />
									<span>Вернуть скрытые ({cleanupConfig.ignoredCount})</span>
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
										title="Пересканировать папку"
									>
										<Search size={14} className="text-muted-foreground" />
									</button>
									<button
										onClick={() => handleRemoveFolder(folder.path)}
										disabled={scanStatus?.running}
										className="p-1 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-destructive"
										aria-label={`Remove folder ${folder.path}`}
										title="Убрать папку из медиатеки"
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
					<div className="space-y-2">
						{tracks.length > 0 && (
							<div className="space-y-2 mb-3">
								{/* Поиск по локальным трекам и быстрый выбор */}
								<div className="flex items-center gap-2 flex-wrap">
									<div className="relative flex-1 min-w-[220px]">
										<Search
											size={14}
											className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
										/>
										<input
											type="text"
											value={searchQuery}
											onChange={e => setSearchQuery(e.target.value)}
											placeholder="Фильтр по названию, артисту или пути файла..."
											className="w-full pl-8 pr-8 py-1.5 rounded-lg bg-background/70 border border-border/70 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-accent"
										/>
										{searchQuery && (
											<button
												type="button"
												onClick={() => setSearchQuery('')}
												className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-muted-foreground hover:text-foreground"
												aria-label="Очистить фильтр"
											>
												<X size={13} />
											</button>
										)}
									</div>

									<button
										type="button"
										onClick={handleToggleSelectAllFiltered}
										className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border border-border/60 bg-background/60 text-foreground/85 hover:text-foreground hover:border-accent/50 transition-colors"
										title="Выбрать или снять все показанные треки (поддерживается Shift+клик)"
									>
										{allFilteredSelected ? (
											<CheckSquare size={13} className="text-accent" />
										) : (
											<Square size={13} />
										)}
										<span>
											{allFilteredSelected ? 'Снять всё' : `Выбрать всё (${filteredTracks.length})`}
										</span>
									</button>

									{shortTracksCount > 0 && (
										<button
											type="button"
											onClick={handleSelectShortTracks}
											className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border border-border/60 bg-background/60 text-foreground/85 hover:text-foreground hover:border-accent/50 transition-colors"
											title={`Выделить треки короче ${shortThresholdForQuickSelect} сек`}
										>
											<Clock size={13} />
											<span>Короткие (&lt; {shortThresholdForQuickSelect}с)</span>
										</button>
									)}
								</div>

								{/* Панель массовых действий */}
								{selectedIds.size > 0 && (
									<div className="flex items-center justify-between gap-2 flex-wrap px-3 py-2 rounded-xl bg-accent/15 border border-accent/40">
										<div className="flex items-center gap-2 text-xs font-medium text-foreground">
											<span>Выбрано: {selectedIds.size}</span>
											<button
												type="button"
												onClick={() => {
													setSelectedIds(new Set());
													setConfirmBulkTrash(false);
												}}
												className="text-muted-foreground hover:text-foreground underline"
											>
												Снять
											</button>
										</div>

										<div className="flex items-center gap-2 flex-wrap">
											<button
												type="button"
												disabled={cleanupBusy}
												onClick={() => void handleBulkDelete(false)}
												className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-card/90 border border-border/80 text-foreground hover:border-accent/60 transition-colors disabled:opacity-50"
												title="Удалить только из списка Unisono (файлы на диске останутся, автоскан их не вернёт)"
											>
												<Trash size={13} />
												<span>Убрать из медиатеки</span>
											</button>

											{confirmBulkTrash ? (
												<div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-500/20 border border-red-500/50">
													<AlertTriangle size={13} className="text-red-400" />
													<span className="text-xs text-red-200">
														Отправить {selectedIds.size} файл. в Корзину?
													</span>
													<button
														type="button"
														disabled={cleanupBusy}
														onClick={() => void handleBulkDelete(true)}
														className="px-2 py-0.5 rounded bg-red-500 text-white text-xs font-semibold hover:bg-red-600 transition-colors"
													>
														Да, в Корзину
													</button>
													<button
														type="button"
														onClick={() => setConfirmBulkTrash(false)}
														className="px-1.5 py-0.5 rounded text-xs text-foreground/80 hover:text-foreground"
													>
														Отмена
													</button>
												</div>
											) : (
												<button
													type="button"
													disabled={cleanupBusy}
													onClick={() => void handleBulkDelete(true)}
													className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-red-500/15 border border-red-500/35 text-red-400 hover:bg-red-500/25 transition-colors disabled:opacity-50"
													title="Переместить выбранные аудиофайлы в Корзину Windows"
												>
													<Trash2 size={13} />
													<span>В Корзину Windows</span>
												</button>
											)}
										</div>
									</div>
								)}
							</div>
						)}

						<div className="space-y-1">
							{filteredTracks.length > 0 ? (
								filteredTracks.map((track, index) => {
									const isSelected = selectedIds.has(track.id);
									const isConfirmingTrash = confirmSingleTrashId === track.id;
									return (
										<div
											key={track.id}
											className={cn(
												'group flex items-center gap-3 rounded-md p-2.5 cursor-pointer transition-colors border',
												isSelected
													? 'bg-accent/15 border-accent/35'
													: 'border-transparent hover:bg-muted/30'
											)}
											onClick={() => handlePlayTrack(track, index, filteredTracks)}
										>
											<button
												type="button"
												onClick={e => toggleSelectTrack(track.id, index, e)}
												className={cn(
													'p-1 rounded transition-colors shrink-0',
													isSelected
														? 'text-accent'
														: 'text-muted-foreground/60 hover:text-foreground'
												)}
												aria-label={`Выбрать ${track.title}`}
												title="Выбрать трек (Shift+клик — диапазон)"
											>
												{isSelected ? <CheckSquare size={16} /> : <Square size={16} />}
											</button>

											{track.artwork ? (
												<img
													src={track.artwork}
													alt={track.title}
													className="w-10 h-10 rounded-md object-cover shrink-0"
												/>
											) : (
												<div className="w-10 h-10 rounded-md bg-muted flex items-center justify-center shrink-0">
													<Music size={16} className="text-muted-foreground" />
												</div>
											)}
											<div className="flex-1 min-w-0">
												<p className="text-sm text-foreground truncate">{track.title}</p>
												<p className="text-xs text-muted-foreground truncate">{track.artist}</p>
											</div>
											{track.album && (
												<p className="text-xs text-muted-foreground truncate max-w-[120px] hidden sm:block">
													{track.album}
												</p>
											)}
											<div className="flex items-center gap-1 text-xs text-muted-foreground w-16 justify-end shrink-0">
												<Clock size={12} />
												<span>{formatDuration(track.duration)}</span>
											</div>

											<div
												className={cn(
													'flex items-center gap-1 shrink-0 transition-opacity',
													isConfirmingTrash ? 'opacity-100' : 'opacity-40 group-hover:opacity-100'
												)}
												onClick={e => e.stopPropagation()}
											>
												<button
													type="button"
													disabled={cleanupBusy}
													onClick={e => void handleDeleteSingleTrack(track, false, e)}
													className="p-1.5 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
													aria-label={`Убрать ${track.title} из медиатеки`}
													title="Убрать из медиатеки (файл останется на диске)"
												>
													<Trash size={14} />
												</button>

												{isConfirmingTrash ? (
													<div className="inline-flex items-center gap-1 pl-1.5 pr-1 py-0.5 rounded-lg bg-red-500/20 border border-red-500/50">
														<button
															type="button"
															disabled={cleanupBusy}
															onClick={e => void handleDeleteSingleTrack(track, true, e)}
															className="text-[11px] font-semibold text-red-300 hover:text-white px-1"
														>
															В Корзину?
														</button>
														<button
															type="button"
															onClick={() => setConfirmSingleTrashId(null)}
															className="p-0.5 text-muted-foreground hover:text-foreground"
															aria-label="Отмена"
														>
															<X size={12} />
														</button>
													</div>
												) : (
													<button
														type="button"
														disabled={cleanupBusy}
														onClick={e => void handleDeleteSingleTrack(track, true, e)}
														className="p-1.5 rounded-lg hover:bg-red-500/15 transition-colors text-muted-foreground hover:text-red-400"
														aria-label={`Отправить ${track.title} в Корзину Windows`}
														title="Отправить файл в Корзину Windows"
													>
														<Trash2 size={14} />
													</button>
												)}
											</div>
										</div>
									);
								})
							) : (
								<div className="text-center py-12 text-muted-foreground">
									{tracks.length > 0 ? (
										<p>Ничего не найдено по запросу «{searchQuery}»</p>
									) : (
										<>
											<p>Нет треков в библиотеке</p>
											<p className="text-sm mt-2">Добавьте папку с музыкой</p>
										</>
									)}
								</div>
							)}
						</div>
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
