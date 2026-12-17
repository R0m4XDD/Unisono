import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate } from 'react-router-dom';
import {
	Music,
	Play,
	Trash2,
	ChevronLeft,
	Clock,
	GripVertical,
	Edit2,
	X,
	Heart,
} from 'lucide-react';
import { cn } from '../lib/utils';
import usePlayerStore, { Track } from '../store/playerStore';
import { useLibraryStore } from '@renderer/store/libraryStore';
import { unisono } from '../unisono';
import { UnifiedTrack } from '../../../shared/types';

function formatDuration(seconds: number | undefined): string {
	if (!seconds || isNaN(seconds)) return '--:--';
	const mins = Math.floor(seconds / 60);
	const secs = Math.floor(seconds % 60);
	return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function unifiedToLazyTrack(unifiedTrack: UnifiedTrack): Track {
	return {
		id: unifiedTrack.id,
		title: unifiedTrack.title,
		artist: unifiedTrack.artists.join(', '),
		album: unifiedTrack.album,
		duration: unifiedTrack.duration,
		url: '',
		artwork: unifiedTrack.cover,
		sources: unifiedTrack.sources,
	};
}

interface EditPlaylistModalProps {
	playlist: {
		id: string;
		name: string;
		description?: string;
		coverDataUrl: string | null;
	};
	onClose: () => void;
	onSave: (updates: { name: string; description: string; coverDataUrl: string | null }) => void;
}

function EditPlaylistModal({ playlist, onClose, onSave }: EditPlaylistModalProps) {
	const [name, setName] = useState(playlist.name);
	const [description, setDescription] = useState(playlist.description || '');
	const [coverDataUrl, setCoverDataUrl] = useState<string | null>(playlist.coverDataUrl);
	const [coverPreview, setCoverPreview] = useState<string | null>(playlist.coverDataUrl);
	const fileInputRef = useRef<HTMLInputElement>(null);

	const handleCoverChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (file) {
			const reader = new FileReader();
			reader.onload = e => {
				const dataUrl = e.target?.result as string;
				setCoverDataUrl(dataUrl);
				setCoverPreview(dataUrl);
			};
			reader.readAsDataURL(file);
		}
	};

	const handleRemoveCover = () => {
		setCoverDataUrl(null);
		setCoverPreview(null);
		if (fileInputRef.current) fileInputRef.current.value = '';
	};

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		onSave({ name: name.trim(), description: description.trim(), coverDataUrl });
		onClose();
	};

	const coverPreviewElement = coverPreview ? (
		<div className="relative w-20 h-20 rounded overflow-hidden bg-muted">
			<img src={coverPreview} alt="Cover preview" className="w-full h-full object-cover" />
			<button
				type="button"
				onClick={handleRemoveCover}
				className="absolute top-1 right-1 p-1 rounded-full bg-black/50 text-white hover:bg-black/70"
			>
				<X size={14} />
			</button>
		</div>
	) : (
		<div className="w-20 h-20 rounded border-2 border-dashed border-border flex items-center justify-center bg-muted">
			<Music size={24} className="text-muted-foreground" />
		</div>
	);

	const coverActions = (
		<div className="flex flex-col gap-2">
			<input
				type="file"
				ref={fileInputRef}
				onChange={handleCoverChange}
				accept="image/*"
				className="hidden"
				id="cover-upload"
			/>
			<button
				type="button"
				onClick={() => fileInputRef.current?.click()}
				className="px-3 py-1.5 text-sm bg-muted border border-border rounded hover:bg-muted/50 transition-colors"
			>
				{coverPreview ? 'Заменить' : 'Загрузить'}
			</button>
			{coverPreview && (
				<button
					type="button"
					onClick={handleRemoveCover}
					className="px-3 py-1.5 text-sm text-destructive hover:text-destructive/70"
				>
					Удалить
				</button>
			)}
		</div>
	);

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
			<div className="bg-card rounded-lg border border-border w-full max-w-md mx-4 shadow-xl">
				<div className="flex items-center justify-between p-4 border-b border-border">
					<h2 className="text-lg font-semibold">Редактировать плейлист</h2>
					<button
						onClick={onClose}
						className="p-1 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
					>
						<X size={20} />
					</button>
				</div>
				<form onSubmit={handleSubmit} className="p-4 space-y-4">
					<div>
						<label className="block text-sm font-medium mb-1">Название</label>
						<input
							type="text"
							value={name}
							onChange={e => setName(e.target.value)}
							className="w-full px-3 py-2 bg-muted border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
							placeholder="Название плейлиста"
							required
						/>
					</div>
					<div>
						<label className="block text-sm font-medium mb-1">Описание</label>
						<textarea
							value={description}
							onChange={e => setDescription(e.target.value)}
							rows={3}
							className="w-full px-3 py-2 bg-muted border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
							placeholder="Описание плейлиста (необязательно)"
						/>
					</div>
					<div>
						<label className="block text-sm font-medium mb-2">Обложка</label>
						<div className="flex items-center gap-4">
							{coverPreviewElement}
							{coverActions}
						</div>
					</div>
					<div className="flex justify-end gap-2 pt-2">
						<button
							type="button"
							onClick={onClose}
							className="px-4 py-2 text-sm bg-muted border border-border rounded hover:bg-muted/50 transition-colors"
						>
							Отмена
						</button>
						<button
							type="submit"
							className="px-4 py-2 text-sm bg-primary text-primary-foreground rounded hover:bg-primary/90 transition-colors"
						>
							Сохранить
						</button>
					</div>
				</form>
			</div>
		</div>
	);
}

export function PlaylistPage() {
	const { id } = useParams<{ id: string }>();
	const navigate = useNavigate();
	const [playlist, setPlaylist] = useState<{
		id: string;
		name: string;
		description?: string;
		coverDataUrl: string | null;
		trackCount?: number;
	} | null>(null);
	const [loading, setLoading] = useState(true);
	const [showEditModal, setShowEditModal] = useState(false);
	const [showDeleteModal, setShowDeleteModal] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const playFromList = usePlayerStore(s => s.playFromList);
	const currentTrack = usePlayerStore(s => s.currentTrack);

	const {
		tracks,
		setTracks,
		removeTrackOptimistic,
		reorderTracksOptimistic,
		reorderPlaylistTracks,
		updatePlaylistMeta,
		deletePlaylist,
	} = useLibraryStore();

	interface Playlist {
		id: string;
		name: string;
		description?: string;
		coverDataUrl: string | null;
		trackCount?: number;
	}

	const loadPlaylist = useCallback(async () => {
		if (!id) return;

		setLoading(true);
		try {
			const playlists = await unisono.playlists.list();
			const found: Playlist | undefined = playlists.find(p => (p as Playlist).id === id);
			if (found) {
				setPlaylist(found);
				const playlistTracks = await unisono.playlists.getTracks(id);
				setTracks(playlistTracks);
			} else {
				navigate('/');
			}
		} catch (e) {
			console.error('Failed to load playlist:', e);
			navigate('/');
		} finally {
			setLoading(false);
		}
	}, [id, navigate, setTracks]);

	useEffect(() => {
		loadPlaylist();
	}, [loadPlaylist]);

	const handlePlayAll = useCallback(async () => {
		if (tracks.length === 0) return;
		const queue = tracks.map(unifiedToLazyTrack);
		await playFromList(queue, 0);
	}, [tracks, playFromList]);

	const handlePlayTrack = useCallback(
		async (_track: UnifiedTrack, index: number) => {
			if (tracks.length === 0) return;
			const queue = tracks.map(unifiedToLazyTrack);
			const startIdx = index >= 0 && index < queue.length ? index : 0;
			await playFromList(queue, startIdx);
		},
		[tracks, playFromList]
	);

	// Bug 2 Fix: Make track deletion visible and working for all playlists including favorites
	const handleRemoveTrack = async (trackId: string, e: React.MouseEvent) => {
		e.stopPropagation();
		if (!playlist) return;
		try {
			if (playlist.id === 'favorites') {
				await unisono.favorites.toggle(trackId);
			} else {
				await unisono.playlists.removeTrack(playlist.id, trackId);
			}
			removeTrackOptimistic(trackId);
			useLibraryStore.getState().loadPlaylists();
		} catch (e) {
			console.error('Failed to remove track from playlist:', e);
		}
	};

	const scrollContainerRef = useRef<HTMLDivElement>(null);
	const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
	const justDraggedRef = useRef(false);
	const [pointerDrag, setPointerDrag] = useState<{
		trackId: string;
		fromIndex: number;
		insertIndex: number;
		clientX: number;
		clientY: number;
		title: string;
		artist: string;
		cover?: string;
	} | null>(null);

	const handleTrackPointerDown = (
		e: React.PointerEvent<HTMLDivElement>,
		track: UnifiedTrack,
		index: number
	): void => {
		if (playlist?.id === 'favorites' || e.button !== 0) return;
		const targetEl = e.target as HTMLElement;
		const isHandle = Boolean(targetEl.closest('[data-drag-handle]'));
		if (!isHandle && targetEl.closest('button, a, input')) return;

		const startX = e.clientX;
		const startY = e.clientY;
		const threshold = isHandle ? 2 : 6;
		let active = false;
		let currentInsert = index;
		let rafId: number | null = null;
		let latestX = startX;
		let latestY = startY;

		const calcInsertIndex = (clientY: number): number => {
			const count = tracks.length;
			for (let i = 0; i < count; i++) {
				const row = rowRefs.current[i];
				if (!row) continue;
				const rect = row.getBoundingClientRect();
				if (clientY < rect.top + rect.height / 2) {
					return i;
				}
			}
			return count;
		};

		const commitVisual = (): void => {
			rafId = null;
			if (!active) return;

			// Мягкая автопрокрутка при подходе курсора к краям списка
			const scroller = scrollContainerRef.current;
			if (scroller) {
				const sRect = scroller.getBoundingClientRect();
				const edge = 56;
				if (latestY < sRect.top + edge) {
					scroller.scrollTop -= Math.max(4, Math.round((sRect.top + edge - latestY) * 0.35));
				} else if (latestY > sRect.bottom - edge) {
					scroller.scrollTop += Math.max(4, Math.round((latestY - (sRect.bottom - edge)) * 0.35));
				}
			}

			currentInsert = calcInsertIndex(latestY);
			setPointerDrag({
				trackId: track.id,
				fromIndex: index,
				insertIndex: currentInsert,
				clientX: latestX,
				clientY: latestY,
				title: track.title,
				artist: track.artists.join(', '),
				cover: track.cover,
			});
		};

		const onMove = (ev: PointerEvent): void => {
			latestX = ev.clientX;
			latestY = ev.clientY;
			if (!active) {
				if (Math.hypot(latestX - startX, latestY - startY) < threshold) return;
				active = true;
				justDraggedRef.current = true;
				document.body.style.userSelect = 'none';
				document.body.style.cursor = 'grabbing';
			}
			if (rafId === null) {
				rafId = window.requestAnimationFrame(commitVisual);
			}
		};

		const cleanup = (): void => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			window.removeEventListener('pointercancel', onCancel);
			if (rafId !== null) {
				window.cancelAnimationFrame(rafId);
				rafId = null;
			}
			document.body.style.userSelect = '';
			document.body.style.cursor = '';
			setPointerDrag(null);
			if (active) {
				window.setTimeout(() => {
					justDraggedRef.current = false;
				}, 80);
			}
		};

		const onCancel = (): void => {
			cleanup();
		};

		const onUp = (): void => {
			if (active && playlist) {
				const rawInsert = calcInsertIndex(latestY);
				const targetIdx = rawInsert > index ? rawInsert - 1 : rawInsert;
				if (targetIdx !== index && targetIdx >= 0 && targetIdx < tracks.length) {
					const newTrackIds = tracks.map(t => t.id).filter(tid => tid !== track.id);
					newTrackIds.splice(targetIdx, 0, track.id);
					// Мгновенное обновление UI + неблокирующее сохранение в БД
					reorderTracksOptimistic(newTrackIds);
					void reorderPlaylistTracks(playlist.id, newTrackIds);
				}
			}
			cleanup();
		};

		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
		window.addEventListener('pointercancel', onCancel);
	};

	const readTrackFromDrag = (e: React.DragEvent): UnifiedTrack | null => {
		const jsonData = e.dataTransfer.getData('application/json');
		const textData = e.dataTransfer.getData('text/plain');
		const raw = jsonData || textData;
		if (!raw) return null;

		try {
			const parsed = JSON.parse(raw);
			if (parsed && parsed.type === 'track' && parsed.track) {
				return parsed.track as UnifiedTrack;
			}
			if (parsed && parsed.id && parsed.title && parsed.artists) {
				return parsed as UnifiedTrack;
			}
		} catch {
			// Ignore parse errors
		}
		return null;
	};

	const handleExternalDragOver = (e: React.DragEvent): void => {
		const hasJson =
			e.dataTransfer.types.includes('application/json') ||
			e.dataTransfer.types.includes('text/plain');
		if (hasJson) {
			e.preventDefault();
			e.dataTransfer.dropEffect = 'copy';
		}
	};

	const handleExternalDrop = async (e: React.DragEvent): Promise<void> => {
		e.preventDefault();
		const track = readTrackFromDrag(e);
		if (track && playlist) {
			try {
				const result = await unisono.playlists.addTrack(playlist.id, track);
				if (result) {
					const updatedTracks = await unisono.playlists.getTracks(playlist.id);
					setTracks(updatedTracks);
				}
			} catch (err) {
				console.error('Failed to add external track:', err);
			}
		}
	};

	const handleEditClick = () => {
		if (!playlist) return;
		setShowEditModal(true);
	};

	const handleSaveEdit = async (updates: {
		name: string;
		description: string;
		coverDataUrl: string | null;
	}) => {
		await updatePlaylistMeta(playlist!.id, updates);
		setPlaylist(prev => (prev ? { ...prev, ...updates } : null));
		setShowEditModal(false);
		window.dispatchEvent(new CustomEvent('unisono:library:mutated'));
	};

	const handleConfirmDeletePlaylist = async () => {
		if (!playlist || deleting) return;
		setDeleting(true);
		try {
			await deletePlaylist(playlist.id);
			window.dispatchEvent(new CustomEvent('unisono:library:mutated'));
			setShowDeleteModal(false);
			navigate('/');
		} catch (e) {
			console.error('Failed to delete playlist:', e);
		} finally {
			setDeleting(false);
		}
	};

	const autoCoverGrid = useMemo(() => {
		const uniq: string[] = [];
		const seen = new Set<string>();
		for (const t of tracks) {
			if (t.cover && !seen.has(t.cover)) {
				seen.add(t.cover);
				uniq.push(t.cover);
				if (uniq.length >= 4) break;
			}
		}
		return uniq;
	}, [tracks]);

	if (loading) {
		return (
			<div className="flex-1 overflow-y-auto p-6 flex items-center justify-center">
				<div className="text-muted-foreground">Загрузка...</div>
			</div>
		);
	}

	if (!playlist) {
		return (
			<div className="flex-1 overflow-y-auto p-6 text-center">
				<p className="text-muted-foreground">Плейлист не найден</p>
			</div>
		);
	}

	const isSystemPlaylist = playlist.id === 'favorites';

	// Bug 1 Fix: Gradient cover with heart for system "Избранное" playlist, using theme colors

	const coverElement = playlist.coverDataUrl ? (
		<img
			src={playlist.coverDataUrl}
			alt=""
			className="w-24 h-24 rounded-lg object-cover shadow-lg border border-white/10"
		/>
	) : isSystemPlaylist ? (
		<div
			className="w-24 h-24 rounded-lg shadow-xl shadow-black/50 flex items-center justify-center"
			style={{
				background:
					'linear-gradient(135deg, rgb(var(--accent)), color-mix(in srgb, rgb(var(--accent)) 45%, hsl(var(--background))))',
			}}
		>
			<Heart size={36} className="text-white fill-white drop-shadow-md" />
		</div>
	) : autoCoverGrid.length >= 4 ? (
		<div className="w-24 h-24 rounded-lg overflow-hidden grid grid-cols-2 grid-rows-2 shadow-lg border border-white/10">
			{autoCoverGrid.map((src, idx) => (
				<img key={idx} src={src} alt="" className="w-full h-full object-cover" draggable={false} />
			))}
		</div>
	) : autoCoverGrid[0] ? (
		<img
			src={autoCoverGrid[0]}
			alt=""
			className="w-24 h-24 rounded-lg object-cover shadow-lg border border-white/10"
		/>
	) : (
		<div className="w-24 h-24 rounded-lg bg-muted flex items-center justify-center border border-white/15">
			<Music size={24} className="text-muted-foreground" />
		</div>
	);

	const editButton = !isSystemPlaylist ? (
		<div className="flex items-center gap-1 ml-2 shrink-0">
			<button
				type="button"
				onClick={handleEditClick}
				className="p-2 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
				aria-label="Редактировать плейлист"
				title="Редактировать плейлист"
			>
				<Edit2 size={18} />
			</button>
			<button
				type="button"
				onClick={() => setShowDeleteModal(true)}
				className="p-2 rounded-lg hover:bg-rose-500/15 transition-colors text-muted-foreground hover:text-rose-400"
				aria-label="Удалить плейлист"
				title="Удалить плейлист"
			>
				<Trash2 size={18} />
			</button>
		</div>
	) : null;

	const emptyState = (
		<div className="bg-card rounded-lg border border-border p-12 text-center">
			<Music size={48} className="mx-auto mb-4 text-muted-foreground/50" />
			<p className="text-muted-foreground">Плейлист пуст</p>
			{!isSystemPlaylist && (
				<p className="text-sm text-muted-foreground mt-2">
					Перетащите треки сюда из поиска или другого плейлиста
				</p>
			)}
		</div>
	);

	const handleTrackPlay = (track: UnifiedTrack, index: number) => {
		void handlePlayTrack(track, index);
	};

	const trackList = (
		<div className="bg-card rounded-lg border border-border overflow-hidden">
			<div className="p-4 border-b border-border flex items-center justify-between">
				<div className="flex items-center gap-3">
					<button
						type="button"
						onClick={handlePlayAll}
						disabled={tracks.length === 0}
						className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-accent/15 hover:bg-accent text-foreground hover:text-accent-foreground border border-accent/35 hover:border-accent shadow-sm hover:shadow-[0_0_20px_rgba(var(--accent),0.45)] active:scale-95 transition-all duration-150 text-sm font-semibold cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
					>
						<Play size={15} className="fill-current" />
						<span>Воспроизвести все</span>
					</button>
				</div>
			</div>

			<div className="divide-y divide-border">
				{tracks.map((track, index) => {
					const isPlaying = currentTrack?.id === track.id;
					const isDragged = pointerDrag?.trackId === track.id;
					const showInsertBefore =
						pointerDrag !== null &&
						pointerDrag.insertIndex === index &&
						pointerDrag.fromIndex !== index &&
						pointerDrag.fromIndex !== index - 1;
					const showInsertAfter =
						pointerDrag !== null &&
						index === tracks.length - 1 &&
						pointerDrag.insertIndex === tracks.length &&
						pointerDrag.fromIndex !== tracks.length - 1;

					return (
						<div
							key={track.id}
							ref={el => {
								rowRefs.current[index] = el;
							}}
							onPointerDown={e => handleTrackPointerDown(e, track, index)}
							onClick={() => {
								if (justDraggedRef.current) return;
								void handleTrackPlay(track, index);
							}}
							className={cn(
								'relative flex items-center gap-3 p-3 hover:bg-muted/30 cursor-pointer transition-colors group select-none',
								isPlaying && 'bg-accent/10',
								isDragged && 'opacity-35 bg-accent/5'
							)}
						>
							{!isSystemPlaylist && (
								<button
									type="button"
									data-drag-handle="true"
									draggable={false}
									className="p-1 text-muted-foreground hover:text-foreground cursor-grab active:grabbing opacity-0 group-hover:opacity-60 hover:text-foreground"
									aria-label="Drag to reorder"
								>
									<GripVertical size={20} />
								</button>
							)}

							{showInsertBefore && (
								<div
									className="pointer-events-none absolute left-2 right-2 top-0 h-0.5 rounded-full bg-accent shadow-[0_0_10px_rgba(var(--accent),0.9)] z-20"
									style={{ transform: 'translateY(-50%)' }}
								/>
							)}
							{showInsertAfter && (
								<div
									className="pointer-events-none absolute left-2 right-2 bottom-0 h-0.5 rounded-full bg-accent shadow-[0_0_10px_rgba(var(--accent),0.9)] z-20"
									style={{ transform: 'translateY(50%)' }}
								/>
							)}

							{track.cover ? (
								<img
									src={track.cover}
									alt={track.title}
									className="w-10 h-10 rounded-md object-cover"
									draggable={false}
								/>
							) : (
								<div className="w-10 h-10 rounded-md bg-muted flex items-center justify-center">
									<Music size={16} className="text-muted-foreground" />
								</div>
							)}
							<div className="flex-1 min-w-0">
								<p
									className={cn('text-sm truncate', isPlaying ? 'text-accent' : 'text-foreground')}
									onDoubleClick={() => handleTrackPlay(track, index)}
								>
									{track.title}
								</p>
								<p className="text-xs text-muted-foreground truncate">{track.artists.join(', ')}</p>
							</div>
							{track.album && (
								<p className="text-xs text-muted-foreground truncate max-w-[120px] hidden md:block">
									{track.album}
								</p>
							)}
							<div className="flex items-center gap-1 text-xs text-muted-foreground w-16 text-right">
								<Clock size={12} />
								<span>{formatDuration(track.duration)}</span>
							</div>
							<button
								onClick={e => {
									e.stopPropagation();
									handleRemoveTrack(track.id, e);
								}}
								className="p-1.5 rounded-full hover:bg-muted transition-colors text-muted-foreground hover:text-destructive opacity-60 group-hover:opacity-100 hover:text-destructive"
								aria-label={`Remove ${track.title} from playlist`}
							>
								<Trash2 size={14} />
							</button>
						</div>
					);
				})}
			</div>
		</div>
	);

	return (
		<>
			<div
				ref={scrollContainerRef}
				onDragOver={handleExternalDragOver}
				onDrop={e => void handleExternalDrop(e)}
				className="flex-1 overflow-y-auto p-6"
			>
				<div className="max-w-4xl mx-auto">
					<div className="flex items-center gap-4 mb-6">
						<button
							onClick={() => navigate(-1)}
							className="p-2 rounded-full hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
							aria-label="Back"
						>
							<ChevronLeft size={20} />
						</button>
						<div className="flex items-center gap-4 flex-1">
							{coverElement}
							<div className="flex-1 min-w-0">
								<h1 className="text-2xl font-bold text-foreground truncate">{playlist.name}</h1>
								{playlist.description && (
									<p className="text-sm text-muted-foreground truncate">{playlist.description}</p>
								)}
								<p className="text-sm text-muted-foreground">{tracks.length} треков</p>
							</div>
							{editButton}
						</div>
					</div>

					{tracks.length > 0 ? trackList : emptyState}
				</div>
			</div>

			{showEditModal && playlist && (
				<EditPlaylistModal
					playlist={playlist}
					onClose={() => setShowEditModal(false)}
					onSave={handleSaveEdit}
				/>
			)}

			{showDeleteModal && playlist && (
				<div
					className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
					onClick={() => !deleting && setShowDeleteModal(false)}
				>
					<div
						className="bg-card border border-border rounded-2xl p-5 w-full max-w-sm shadow-2xl space-y-4"
						onClick={e => e.stopPropagation()}
					>
						<div>
							<h3 className="text-base font-semibold text-foreground">Удалить плейлист?</h3>
							<p className="text-xs text-muted-foreground mt-1">
								Плейлист «{playlist.name}» будет удалён без возможности восстановления.
							</p>
						</div>
						<div className="flex justify-end gap-2">
							<button
								type="button"
								disabled={deleting}
								onClick={() => setShowDeleteModal(false)}
								className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-muted border border-border text-foreground hover:bg-muted/70 transition-colors"
							>
								Отмена
							</button>
							<button
								type="button"
								disabled={deleting}
								onClick={() => void handleConfirmDeletePlaylist()}
								className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-500 text-white hover:bg-rose-600 transition-colors disabled:opacity-50"
							>
								{deleting ? 'Удаляем...' : 'Удалить'}
							</button>
						</div>
					</div>
				</div>
			)}

			{pointerDrag &&
				createPortal(
					<div
						className="fixed top-0 left-0 z-[9999] pointer-events-none flex items-center gap-2.5 px-3 py-2 rounded-xl bg-card/95 border border-accent/70 shadow-[0_14px_36px_rgba(0,0,0,0.55)] backdrop-blur-xl max-w-[300px]"
						style={{
							transform: `translate3d(${Math.min(
								pointerDrag.clientX + 14,
								Math.max(8, window.innerWidth - 316)
							)}px, ${Math.max(
								8,
								Math.min(pointerDrag.clientY - 22, window.innerHeight - 64)
							)}px, 0)`,
						}}
					>
						{pointerDrag.cover ? (
							<img
								src={pointerDrag.cover}
								alt=""
								className="w-8 h-8 rounded-md object-cover shrink-0"
								draggable={false}
							/>
						) : (
							<div className="w-8 h-8 rounded-md bg-muted flex items-center justify-center shrink-0">
								<Music size={14} className="text-muted-foreground" />
							</div>
						)}
						<div className="min-w-0">
							<p className="text-xs font-semibold text-foreground truncate">{pointerDrag.title}</p>
							<p className="text-[10px] text-muted-foreground truncate">{pointerDrag.artist}</p>
						</div>
					</div>,
					document.body
				)}
		</>
	);
}
