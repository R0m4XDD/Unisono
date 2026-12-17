import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
	Home,
	Search,
	Library,
	Settings,
	Music,
	ChevronLeft,
	ChevronRight,
	Wifi,
	WifiOff,
	HelpCircle,
	Plus,
	X,
	Trash2,
	Heart,
	Pencil,
	BarChart3,
	Radio,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { unisono } from '../../unisono';
import { Playlist, UnifiedTrack } from '../../../../shared/types';
import { useLibraryStore } from '@renderer/store/libraryStore';

const SYSTEM_PLAYLIST_ID = 'favorites';

interface ProviderStatus {
	id: string;
	name: string;
	capabilities: {
		search: boolean;
		stream: boolean;
		library: boolean;
		lyrics: boolean;
	};
	enabled: boolean;
	status: 'online' | 'degraded' | 'offline';
}

const navigationItems = [
	{ name: 'Главная', href: '/', icon: Home },
	{ name: 'Поиск', href: '/search', icon: Search },
	{ name: 'Медиатека', href: '/library', icon: Library },
	{ name: 'Статистика', href: '/stats', icon: BarChart3 },
	{ name: 'Джем', href: '/jam', icon: Radio },
	{ name: 'Настройки', href: '/settings', icon: Settings },
];

interface SidebarProps {
	collapsed: boolean;
	onToggle: () => void;
	railMode?: boolean;
}

export function Sidebar({ collapsed: collapsedProp, onToggle, railMode = false }: SidebarProps) {
	const collapsed = railMode ? true : collapsedProp;
	const location = useLocation();
	const navigate = useNavigate();

	const [width, setWidth] = useState<number>(240);
	const [providers, setProviders] = useState<ProviderStatus[]>([]);
	const [showProvidersPopover, setShowProvidersPopover] = useState(false);

	const [creatingPlaylist, setCreatingPlaylist] = useState(false);
	const [newPlaylistName, setNewPlaylistName] = useState('');
	const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
	const [editPlaylistName, setEditPlaylistName] = useState('');
	const popoverRef = useRef<HTMLDivElement>(null);
	const createInputRef = useRef<HTMLInputElement>(null);
	const editInputRef = useRef<HTMLInputElement>(null);
	const navListRef = useRef<HTMLDivElement>(null);
	const navItemRefs = useRef<Record<string, HTMLElement | null>>({});
	const [navPill, setNavPill] = useState<{ top: number; height: number; opacity: number }>({
		top: 0,
		height: 0,
		opacity: 0,
	});
	const [showDeleteConfirm, setShowDeleteConfirm] = useState<string | null>(null);

	const playlists = useLibraryStore(s => s.playlists);
	const setPlaylists = useLibraryStore(s => s.setPlaylists);
	const setPlaylistsStore = setPlaylists;
	const reorderPlaylists = useLibraryStore(s => s.reorderPlaylists);
	const loadPlaylistsStore = useLibraryStore(s => s.loadPlaylists);

	// Live playlists sync (updates immediately on import, create, rename, delete)
	useEffect(() => {
		const refreshPlaylists = (): void => {
			void loadPlaylistsStore().catch(e => {
				console.error('Failed to load playlists:', e);
			});
		};
		refreshPlaylists();
		window.addEventListener('unisono:library:mutated', refreshPlaylists);
		window.addEventListener('unisono:library:synced', refreshPlaylists);
		return () => {
			window.removeEventListener('unisono:library:mutated', refreshPlaylists);
			window.removeEventListener('unisono:library:synced', refreshPlaylists);
		};
	}, [loadPlaylistsStore]);

	// Save width
	useEffect(() => {
		const savedWidth = localStorage.getItem('sidebar-width');
		if (savedWidth) {
			setWidth(parseInt(savedWidth, 10));
		}
	}, []);

	// Load providers
	useEffect(() => {
		const loadProviders = async () => {
			try {
				const data = await unisono.providers.list();
				setProviders(data);
			} catch (e) {
				console.error('Failed to load providers:', e);
			}
		};
		loadProviders();
	}, []);

	// Focus input when creating/renaming playlist
	useEffect(() => {
		if (creatingPlaylist && createInputRef.current) {
			createInputRef.current.focus();
		}
		if (editingPlaylistId && editInputRef.current) {
			editInputRef.current.focus();
		}
	}, [creatingPlaylist, editingPlaylistId]);

	const handleResize = (e: React.MouseEvent) => {
		e.preventDefault();
		const startX = e.clientX;
		const startWidth = width;

		const handleMouseMove = (moveEvent: MouseEvent) => {
			const newWidth = Math.max(160, Math.min(400, startWidth + moveEvent.clientX - startX));
			setWidth(newWidth);
		};

		const handleMouseUp = () => {
			localStorage.setItem('sidebar-width', String(width));
			document.removeEventListener('mousemove', handleMouseMove);
			document.removeEventListener('mouseup', handleMouseUp);
		};

		document.addEventListener('mousemove', handleMouseMove);
		document.addEventListener('mouseup', handleMouseUp);
	};

	const actualWidth = railMode ? 56 : collapsed ? 68 : width;

	const enabledCount = providers.filter(p => p.enabled).length;
	const onlineCount = providers.filter(p => p.enabled && p.status === 'online').length;

	const handleProviderToggle = async (providerId: string, enabled: boolean) => {
		try {
			await unisono.providers.toggle(providerId, enabled);
			const data = await unisono.providers.list();
			setProviders(data);
		} catch (e) {
			console.error('Failed to toggle provider:', e);
		}
	};

	const handleCreatePlaylist = async () => {
		if (!newPlaylistName.trim()) return;
		try {
			const playlist = await unisono.playlists.create(newPlaylistName.trim());
			setPlaylists([...playlists, playlist]);
			setPlaylistsStore([...playlists, playlist]);
			setNewPlaylistName('');
			setCreatingPlaylist(false);
		} catch (e) {
			console.error('Failed to create playlist:', e);
		}
	};

	const handleCancelCreatePlaylist = () => {
		setNewPlaylistName('');
		setCreatingPlaylist(false);
	};

	const handleStartEdit = (playlistId: string) => {
		const playlist = playlists.find(p => p.id === playlistId);
		if (playlist) {
			setEditingPlaylistId(playlistId);
			setEditPlaylistName(playlist.name);
		}
	};

	const handleEditPlaylist = async (playlistId: string) => {
		if (
			!editPlaylistName.trim() ||
			editPlaylistName === playlists.find(p => p.id === playlistId)?.name
		) {
			setEditingPlaylistId(null);
			return;
		}
		try {
			await unisono.playlists.rename(playlistId, editPlaylistName.trim());
			setPlaylists(prev =>
				prev.map(p => (p.id === playlistId ? { ...p, name: editPlaylistName.trim() } : p))
			);
			setPlaylistsStore(prev =>
				prev.map(p => (p.id === playlistId ? { ...p, name: editPlaylistName.trim() } : p))
			);
		} catch (e) {
			console.error('Failed to rename playlist:', e);
		}
		setEditingPlaylistId(null);
	};

	const handleDeletePlaylist = async (playlistId: string) => {
		setShowDeleteConfirm(playlistId);
	};

	const confirmDelete = async (playlistId: string) => {
		// Навигируем назад, если удаляем текущий плейлист
		if (location.pathname === `/playlist/${playlistId}`) {
			navigate('/');
		}
		await unisono.playlists.delete(playlistId);
		setPlaylists((prev: Playlist[]) => prev.filter((p: Playlist) => p.id !== playlistId));
		setPlaylistsStore((prev: Playlist[]) => prev.filter((p: Playlist) => p.id !== playlistId));
		setShowDeleteConfirm(null);
		window.dispatchEvent(new CustomEvent('unisono:library:mutated'));
	};

	const cancelDelete = () => {
		setShowDeleteConfirm(null);
	};

	const getStatusIcon = (status: ProviderStatus['status']) => {
		switch (status) {
			case 'online':
				return <Wifi size={12} className="text-green-500" />;
			case 'degraded':
				return <Wifi size={12} className="text-yellow-500" />;
			case 'offline':
				return <WifiOff size={12} className="text-red-500" />;
		}
	};

	const getStatusLabel = (status: ProviderStatus['status']) => {
		switch (status) {
			case 'online':
				return 'Online';
			case 'degraded':
				return 'Degraded';
			case 'offline':
				return 'Offline';
		}
	};

	// Drag & drop state for playlist reordering
	const {
		draggedPlaylistId,
		setDraggedPlaylistId,
		dragOverPlaylistIndex,
		setDragOverPlaylistIndex,
	} = useLibraryStore();

	const handlePlaylistDragStart = (e: React.DragEvent, playlistId: string) => {
		e.dataTransfer.effectAllowed = 'move';
		e.dataTransfer.setData('application/x-unisono-playlist', playlistId);
		setDraggedPlaylistId(playlistId);
	};

	const handlePlaylistDragOver = (e: React.DragEvent, index: number) => {
		e.preventDefault();
		e.stopPropagation();
		e.dataTransfer.dropEffect = 'move';
		setDragOverPlaylistIndex(index);
	};

	const handlePlaylistDragLeave = () => {
		setDragOverPlaylistIndex(null);
	};

	const handlePlaylistDrop = async (e: React.DragEvent, dropIndex: number) => {
		e.preventDefault();
		e.stopPropagation();
		const draggedId = e.dataTransfer.getData('application/x-unisono-playlist');
		if (!draggedId || draggedId === playlists[dropIndex]?.id) {
			setDragOverPlaylistIndex(null);
			setDraggedPlaylistId(null);
			return;
		}

		const newPlaylistIds = playlists
			.filter(p => p.id !== SYSTEM_PLAYLIST_ID && p.id !== draggedId)
			.map(p => p.id);
		newPlaylistIds.splice(dropIndex, 0, draggedId);

		await reorderPlaylists(newPlaylistIds);

		setDraggedPlaylistId(null);
		setDragOverPlaylistIndex(null);
	};

	const handlePlaylistDragEnd = () => {
		setDraggedPlaylistId(null);
		setDragOverPlaylistIndex(null);
	};

	// Unified track drag data reader
	const readTrackFromDrag = (e: React.DragEvent): UnifiedTrack | null => {
		const jsonData = e.dataTransfer.getData('application/json');
		const textData = e.dataTransfer.getData('text/plain');
		const raw = jsonData || textData;
		if (!raw) return null;

		try {
			const parsed = JSON.parse(raw);
			// Support { type: 'track', track } format or direct track object
			if (parsed && parsed.type === 'track' && parsed.track) {
				return parsed.track as UnifiedTrack;
			}
			// Backward compat: direct UnifiedTrack
			if (parsed && parsed.id && parsed.title && parsed.artists) {
				return parsed as UnifiedTrack;
			}
		} catch {
			// Ignore parse errors
		}
		return null;
	};

	// Drag state for track dropping on playlists
	const [trackDragOverPlaylistId, setTrackDragOverPlaylistId] = useState<string | null>(null);

	const handlePlaylistDragOverTrack = (e: React.DragEvent, playlistId: string) => {
		e.preventDefault();
		e.stopPropagation();
		e.dataTransfer.dropEffect = 'copy';
		setTrackDragOverPlaylistId(playlistId);
	};

	const handlePlaylistDropTrack = async (e: React.DragEvent, playlistId: string) => {
		e.preventDefault();
		e.stopPropagation();
		setTrackDragOverPlaylistId(null);
		const track = readTrackFromDrag(e);
		if (!track) return;

		try {
			await unisono.playlists.addTrack(playlistId, track);
			// Refresh playlists in store to reflect changes
			const updated = await unisono.playlists.list();
			setPlaylists(updated);
			setPlaylistsStore(updated);
			// Also refresh the playlist's tracks if this playlist is currently open
			const currentPlaylistId = location.pathname.match(/^\/playlist\/(.+)$/);
			if (currentPlaylistId && currentPlaylistId[1] === playlistId) {
				await useLibraryStore.getState().loadPlaylist(playlistId);
			}
		} catch (err) {
			console.error('Failed to add track to playlist:', err);
		}
	};

	const userPlaylists = playlists.filter(p => p.id !== SYSTEM_PLAYLIST_ID);
	const systemPlaylist = playlists.find(p => p.id === SYSTEM_PLAYLIST_ID);

	const activeNavHref =
		navigationItems.find(item =>
			item.href === '/' ? location.pathname === '/' : location.pathname.startsWith(item.href)
		)?.href ?? null;

	useLayoutEffect(() => {
		const update = (): void => {
			if (!activeNavHref) {
				setNavPill(prev => (prev.opacity === 0 ? prev : { ...prev, opacity: 0 }));
				return;
			}
			const el = navItemRefs.current[activeNavHref];
			const list = navListRef.current;
			if (!el || !list) return;
			setNavPill({
				top: el.offsetTop,
				height: el.offsetHeight,
				opacity: 1,
			});
		};
		update();
		const rafId = window.requestAnimationFrame(update);
		const settleTimer = window.setTimeout(update, 180);
		const ro = new ResizeObserver(update);
		if (navListRef.current) ro.observe(navListRef.current);
		let alive = true;
		if (typeof document !== 'undefined' && 'fonts' in document) {
			void document.fonts.ready.then(() => {
				if (alive) update();
			});
		}
		return () => {
			alive = false;
			window.cancelAnimationFrame(rafId);
			window.clearTimeout(settleTimer);
			ro.disconnect();
		};
	}, [activeNavHref, collapsed]);

	// Build navigation section
	const navigationSection = (
		<nav className={cn('flex-1 overflow-y-auto', railMode ? 'px-2 py-2.5' : 'p-2')}>
			<div ref={navListRef} className="relative space-y-1">
				<span
					aria-hidden="true"
					className={cn(
						'unisono-sliding-pill pointer-events-none absolute top-0 left-0 right-0 bg-accent shadow-[0_4px_16px_rgba(var(--accent),0.32)]',
						railMode ? 'rounded-xl' : 'rounded-md'
					)}
					style={{
						transform: `translate3d(0, ${navPill.top}px, 0)`,
						height: `${navPill.height}px`,
						opacity: navPill.opacity,
					}}
				/>
				{navigationItems.map(item => (
					<NavLink
						key={item.name}
						to={item.href}
						end
						ref={el => {
							navItemRefs.current[item.href] = el;
						}}
						className={({ isActive }) =>
							cn(
								'unisono-nav-item relative z-10 flex items-center gap-3 px-3 py-2 text-sm font-medium transition-colors',
								railMode ? 'w-full h-10 justify-center px-0 rounded-xl' : 'rounded-md',
								!isActive && 'hover:bg-muted/50',
								isActive
									? 'text-accent-foreground font-semibold'
									: 'text-foreground hover:text-foreground',
								collapsed && !railMode && 'justify-center px-0'
							)
						}
					>
						<item.icon size={20} className="shrink-0" />
						{!collapsed && <span>{item.name}</span>}
					</NavLink>
				))}
			</div>
		</nav>
	);

	// Create playlist inline input
	const creatingPlaylistElement =
		creatingPlaylist && !collapsed ? (
			<div className="flex items-center gap-2 px-2 py-1">
				<input
					ref={createInputRef}
					type="text"
					value={newPlaylistName}
					onChange={e => setNewPlaylistName(e.target.value)}
					onKeyDown={e => {
						if (e.key === 'Enter') handleCreatePlaylist();
						if (e.key === 'Escape') handleCancelCreatePlaylist();
					}}
					placeholder="Название плейлиста"
					className="flex-1 px-2 py-1 text-sm bg-muted border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
					autoFocus
				/>
				<button
					onClick={handleCreatePlaylist}
					className="p-1.5 rounded-full hover:bg-muted transition-colors text-accent"
					aria-label="Create"
				>
					<Plus size={14} />
				</button>
				<button
					onClick={handleCancelCreatePlaylist}
					className="p-1.5 rounded-full hover:bg-muted transition-colors text-muted-foreground"
					aria-label="Cancel"
				>
					<X size={14} />
				</button>
			</div>
		) : null;

	const systemPlaylistElement = systemPlaylist ? (
		<div
			key={systemPlaylist.id}
			data-playlist-id={systemPlaylist.id}
			draggable={false}
			onDragOver={e => {
				e.preventDefault();
				e.stopPropagation();
			}}
			onDragLeave={e => {
				e.preventDefault();
				e.stopPropagation();
			}}
			onDrop={e => {
				e.preventDefault();
				e.stopPropagation();
			}}
			className={cn(
				'relative flex items-center rounded-md text-sm transition-colors bg-accent/5',
				trackDragOverPlaylistId === systemPlaylist.id && 'bg-accent/20 ring-1 ring-accent'
			)}
		>
			<NavLink
				to={`/playlist/${systemPlaylist.id}`}
				className={({ isActive }) =>
					cn(
						'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
						'hover:bg-muted/50',
						'flex-1',
						isActive ? 'bg-accent text-accent-foreground' : 'text-foreground hover:text-foreground',
						collapsed && 'justify-center px-0'
					)
				}
			>
				<Heart
					size={16}
					className={cn(
						'shrink-0 transition-colors',
						location.pathname === `/playlist/${systemPlaylist.id}` ? 'text-white' : 'text-accent'
					)}
				/>
				{!collapsed && <span className="truncate font-medium">{systemPlaylist.name}</span>}
			</NavLink>
			{/* System playlist has no PlusCircle - only name and heart icon */}
		</div>
	) : null;

	const userPlaylistsElements = userPlaylists.map((playlist, index) => {
		const isActive = location.pathname === `/playlist/${playlist.id}`;
		const isEditing = editingPlaylistId === playlist.id;
		return (
			<div
				key={playlist.id}
				data-playlist-id={playlist.id}
				draggable={!isEditing}
				onDragStart={e => handlePlaylistDragStart(e, playlist.id)}
				onDragOver={e => {
					e.preventDefault();
					e.stopPropagation();
					handlePlaylistDragOver(e, index);
					handlePlaylistDragOverTrack(e, playlist.id);
				}}
				onDragLeave={handlePlaylistDragLeave}
				onDrop={async e => {
					e.preventDefault();
					e.stopPropagation();
					await handlePlaylistDrop(e, index);
					await handlePlaylistDropTrack(e, playlist.id);
				}}
				onDragEnd={handlePlaylistDragEnd}
				className={cn(
					'flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm transition-colors',
					'hover:bg-muted/50',
					isActive ? 'bg-accent text-accent-foreground font-semibold' : 'text-foreground',
					collapsed && 'justify-center px-0',
					draggedPlaylistId === playlist.id && 'opacity-50',
					trackDragOverPlaylistId === playlist.id && 'bg-accent/10 ring-1 ring-accent'
				)}
			>
				{isEditing && !collapsed ? (
					<input
						ref={editInputRef}
						type="text"
						defaultValue={playlist.name}
						autoFocus
						onClick={e => e.stopPropagation()}
						className="flex-1 min-w-0 px-2 py-1 text-sm bg-muted border border-border rounded-md text-foreground focus:outline-none focus:ring-2 focus:ring-accent"
						onKeyDown={e => {
							if (e.key === 'Enter') handleEditPlaylist(playlist.id);
							if (e.key === 'Escape') setEditingPlaylistId(null);
						}}
						onBlur={() => handleEditPlaylist(playlist.id)}
					/>
				) : (
					<div
						onClick={() => navigate(`/playlist/${playlist.id}`)}
						role="button"
						tabIndex={0}
						onKeyDown={e => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								navigate(`/playlist/${playlist.id}`);
							}
						}}
						className={cn(
							'flex items-center gap-2 min-w-0 flex-1 cursor-pointer',
							collapsed && 'justify-center px-0'
						)}
					>
						<Music size={16} className="shrink-0" />
						{!collapsed && <span className="truncate">{playlist.name}</span>}
					</div>
				)}
				{!collapsed && !isEditing && (
					<div className="flex items-center gap-1 shrink-0">
						{/* Edit button */}
						<button
							onClick={e => {
								e.stopPropagation();
								e.preventDefault();
								handleStartEdit(playlist.id);
							}}
							className="p-1 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
							aria-label="Редактировать"
						>
							<Pencil size={12} />
						</button>
						{/* Delete button */}
						<button
							onClick={e => {
								e.stopPropagation();
								e.preventDefault();
								handleDeletePlaylist(playlist.id);
							}}
							className="p-1 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-destructive"
							aria-label="Удалить"
						>
							<Trash2 size={12} />
						</button>
					</div>
				)}
			</div>
		);
	});

	// Delete confirmation modal
	const deleteConfirmModal = showDeleteConfirm ? (
		<div
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
			onMouseDown={() => setShowDeleteConfirm(null)}
		>
			<div
				className="bg-card border border-border rounded-lg p-4 w-80"
				onMouseDown={e => e.stopPropagation()}
			>
				<h3 className="text-sm font-medium text-foreground mb-2">Удалить плейлист?</h3>
				<p className="text-xs text-muted-foreground mb-4">Плейлист будет удалён навсегда.</p>
				<div className="flex justify-end gap-2">
					<button
						onClick={cancelDelete}
						className="px-3 py-1.5 text-sm bg-muted border border-border rounded hover:bg-muted/50"
					>
						Отмена
					</button>
					<button
						onClick={() => {
							confirmDelete(showDeleteConfirm);
						}}
						className="px-3 py-1.5 text-sm bg-danger text-danger-foreground rounded hover:bg-danger/90"
					>
						Удалить
					</button>
				</div>
			</div>
		</div>
	) : null;

	const dropIndicator =
		dragOverPlaylistIndex !== null && draggedPlaylistId ? (
			<div
				className="h-1 bg-accent mx-2"
				style={{
					transform:
						dragOverPlaylistIndex < playlists.findIndex(p => p.id === draggedPlaylistId)
							? 'translateY(-100%)'
							: 'translateY(0)',
					transition: 'transform 150ms ease',
				}}
			/>
		) : null;

	const playlistsSection = (
		<div className="mt-6">
			<div className="px-3 mb-2 flex items-center justify-between">
				<span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
					{!collapsed ? 'Плейлисты' : ''}
				</span>
				{!collapsed && !creatingPlaylist && (
					<button
						onClick={() => setCreatingPlaylist(true)}
						className="p-1 rounded-full hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
						aria-label="Create playlist"
						tabIndex={0}
						onKeyDown={e => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								setCreatingPlaylist(true);
							}
						}}
					>
						<Plus size={14} />
					</button>
				)}
			</div>
			<div className="space-y-1">
				{creatingPlaylistElement}
				{systemPlaylistElement}
				{userPlaylistsElements}
				{dropIndicator}
			</div>
		</div>
	);

	const providersPopover =
		showProvidersPopover && !collapsed ? (
			<div
				ref={popoverRef}
				className="absolute bottom-full left-0 right-0 mb-2 z-20 bg-card border border-border rounded-md shadow-lg p-2 min-w-[200px] animate-in fade-in-0 zoom-in-95 duration-150"
			>
				<div className="space-y-1 max-h-60 overflow-y-auto">
					{providers.length > 0 ? (
						providers.map(p => (
							<div key={p.id} className="flex items-center gap-2 p-2 rounded-md hover:bg-muted/50">
								{getStatusIcon(p.status)}
								<div className="flex-1 min-w-0">
									<p className="text-xs font-medium text-foreground truncate">{p.name}</p>
									<p className="text-[10px] text-muted-foreground truncate">
										{getStatusLabel(p.status)} • {p.capabilities.search && '🔍 '}
										{p.capabilities.stream && '▶ '}
										{p.capabilities.library && '📚 '}
										{p.capabilities.lyrics && '🎵 '}
									</p>
								</div>
								<label className="relative inline-flex items-center cursor-pointer">
									<input
										type="checkbox"
										checked={p.enabled}
										onChange={e => handleProviderToggle(p.id, e.target.checked)}
										className="sr-only peer"
									/>
									<div className="w-8 h-4 bg-gray-200 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-accent"></div>
								</label>
							</div>
						))
					) : (
						<div className="text-center py-4 text-muted-foreground text-xs">
							<HelpCircle size={16} className="mx-auto mb-1 opacity-50" />
							<p>Нет подключенных провайдеров</p>
						</div>
					)}
				</div>
			</div>
		) : null;

	const providerStatusSection = (
		<div className="border-t border-border p-3">
			<div className="relative">
				<button
					onClick={() => setShowProvidersPopover(!showProvidersPopover)}
					className={cn(
						'flex items-center gap-2 w-full px-2 py-1.5 rounded-md hover:bg-muted/50 transition-colors text-left',
						collapsed && 'justify-center px-0'
					)}
					aria-label="Providers"
				>
					<Wifi size={14} className="shrink-0 text-muted-foreground" />
					{!collapsed && (
						<>
							<span className="text-xs text-muted-foreground">Провайдеры:</span>
							<span className="text-xs font-medium text-foreground">
								{onlineCount}/{enabledCount}
							</span>
						</>
					)}
				</button>

				{providersPopover}
			</div>
		</div>
	);

	// UI elements used in the return statement
	const collapseButton = (
		<div
			className={cn(
				'flex items-center px-2 pt-2 pb-1 shrink-0',
				collapsed ? 'justify-center' : 'justify-end'
			)}
		>
			<button
				onClick={onToggle}
				className="flex items-center justify-center w-7 h-7 rounded-lg bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground border border-border/40 transition-colors"
				aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
				title={collapsed ? 'Развернуть меню' : 'Свернуть меню'}
			>
				{collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
			</button>
		</div>
	);

	const dragHandle = (
		<div
			className="unisono-resizer absolute right-0 top-0 bottom-0 w-1 flex items-center justify-center cursor-col-resize z-10"
			style={{ backgroundColor: 'var(--border)' }}
			onMouseDown={handleResize}
		>
			<div className="flex flex-col items-center gap-1 p-1">
				<div className="w-1 h-3 rounded-full bg-muted" />
				<div className="w-1 h-3 rounded-full bg-muted" />
				<div className="w-1 h-3 rounded-full bg-muted" />
			</div>
		</div>
	);

	return (
		<>
			<div
				data-collapsed={collapsed ? 'true' : 'false'}
				data-rail={railMode ? 'true' : 'false'}
				className="unisono-sidebar relative flex-shrink-0 flex flex-col bg-card border-r border-border overflow-hidden"
				style={{ width: actualWidth, transition: 'width 150ms ease-out' }}
			>
				{!railMode && collapseButton}
				{!railMode && dragHandle}
				{navigationSection}
				{playlistsSection}
				{providerStatusSection}
			</div>
			{deleteConfirmModal}
		</>
	);
}
