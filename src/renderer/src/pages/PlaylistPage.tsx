import React, { useState, useEffect, useCallback, useRef } from 'react';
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
	const playFromList = usePlayerStore(s => s.playFromList);
	const currentTrack = usePlayerStore(s => s.currentTrack);

	const {
		tracks,
		setTracks,
		removeTrackOptimistic,
		reorderTracksOptimistic,
		reorderPlaylistTracks,
		updatePlaylistMeta,
		draggedTrackId,
		setDraggedTrackId,
		dragOverTrackId,
		setDragOverTrackId,
		dragInsertIndex,
		setDragInsertIndex,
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

	const handleDragStart = (e: React.DragEvent, trackId: string) => {
		e.dataTransfer.effectAllowed = 'move';
		e.dataTransfer.setData('application/x-track-id', trackId);
		setDraggedTrackId(trackId);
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

	const handleDragOver = (e: React.DragEvent, index: number) => {
		e.preventDefault();
		e.stopPropagation();

		const hasTrackId = e.dataTransfer.types.includes('application/x-track-id');
		const hasJson =
			e.dataTransfer.types.includes('application/json') ||
			e.dataTransfer.types.includes('text/plain');

		if (hasTrackId) {
			e.dataTransfer.dropEffect = 'move';
			setDragOverTrackId(e.dataTransfer.getData('application/x-track-id'));

			const target = e.currentTarget as HTMLElement;
			const rect = target.getBoundingClientRect();
			const midY = rect.top + rect.height / 2;
			if (e.clientY < midY) {
				setDragInsertIndex(index);
			} else {
				setDragInsertIndex(index + 1);
			}
		} else if (hasJson) {
			e.dataTransfer.dropEffect = 'copy';
			setDragInsertIndex(null);
		}
	};

	const handleDragLeave = () => {
		setDragOverTrackId(null);
		setDragInsertIndex(null);
	};

	const handleDrop = async (e: React.DragEvent, dropIndex: number) => {
		e.preventDefault();
		e.stopPropagation();

		const draggedId = e.dataTransfer.getData('application/x-track-id');
		if (draggedId) {
			if (draggedId !== tracks[dropIndex]?.id) {
				const newTrackIds = tracks.map(t => t.id).filter(id => id !== draggedId);
				newTrackIds.splice(dropIndex, 0, draggedId);

				reorderTracksOptimistic(newTrackIds);
				await reorderPlaylistTracks(playlist!.id, newTrackIds);
			}
			setDraggedTrackId(null);
			setDragOverTrackId(null);
			setDragInsertIndex(null);
			return;
		}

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

		setDraggedTrackId(null);
		setDragOverTrackId(null);
		setDragInsertIndex(null);
	};

	const handleDragEnd = () => {
		setDraggedTrackId(null);
		setDragOverTrackId(null);
		setDragInsertIndex(null);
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
	};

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
		<img src={playlist.coverDataUrl} alt="" className="w-24 h-24 rounded-lg object-cover" />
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
	) : (
		<div className="w-24 h-24 rounded-lg bg-muted flex items-center justify-center border border-white/15">
			<Music size={24} className="text-muted-foreground" />
		</div>
	);

	const editButton = !isSystemPlaylist ? (
		<button
			onClick={handleEditClick}
			className="p-2 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground ml-2"
			aria-label="Edit playlist"
		>
			<Edit2 size={20} />
		</button>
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
						onClick={handlePlayAll}
						className="flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
					>
						<Play size={16} />
						<span>Воспроизвести все</span>
					</button>
				</div>
			</div>

			<div className="divide-y divide-border">
				{tracks.map((track, index) => {
					const isPlaying = currentTrack?.id === track.id;
					const isDragged = draggedTrackId === track.id;
					const isDragOver = dragOverTrackId === track.id;
					const showInsertBefore = dragInsertIndex === index;
					const showInsertAfter = dragInsertIndex === index + 1;

					return (
						<div
							key={track.id}
							draggable={!isSystemPlaylist}
							onDragStart={e => handleDragStart(e, track.id)}
							onDragOver={e => handleDragOver(e, index)}
							onDragLeave={handleDragLeave}
							onDrop={e => handleDrop(e, index)}
							onDragEnd={handleDragEnd}
							onClick={() => handleTrackPlay(track, index)}
							className={cn(
								'flex items-center gap-3 p-3 hover:bg-muted/30 cursor-pointer transition-colors group',
								isPlaying && 'bg-accent/10',
								isDragged && 'opacity-50',
								isDragOver && 'bg-accent/10'
							)}
						>
							{!isSystemPlaylist && (
								<button
									draggable={false}
									className="p-1 text-muted-foreground hover:text-foreground cursor-grab active:grabbing opacity-0 group-hover:opacity-60 hover:text-foreground"
									aria-label="Drag to reorder"
								>
									<GripVertical size={20} />
								</button>
							)}

							{showInsertBefore && (
								<div
									className="absolute left-0 right-0 top-0 h-0.5 bg-accent"
									style={{ transform: 'translateY(-50%)' }}
								/>
							)}
							{showInsertAfter && (
								<div
									className="absolute left-0 right-0 bottom-0 h-0.5 bg-accent"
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
			<div className="flex-1 overflow-y-auto p-6">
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
		</>
	);
}
