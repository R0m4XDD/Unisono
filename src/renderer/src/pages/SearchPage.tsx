import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
	Music,
	Play,
	Pause,
	Tag,
	ListPlus,
	FolderPlus,
	Search,
	X,
	Clock,
	Sparkles,
	Trash2,
	User,
} from 'lucide-react';
import usePlayerStore, { Track } from '../store/playerStore';
import { useLibraryStore } from '@renderer/store/libraryStore';
import { useSearchStore, SearchFilter } from '../store/searchStore';
import { useEffectiveLayout, type ThemeLayoutMode } from '@renderer/store/themeStore';
import { UnifiedTrack, TrackSource } from '../../../shared/types';
import { formatTime } from '../components/layout/PlayerBar';
import { unisono, type LyricsSearchHit } from '../unisono';
import { cn } from '../lib/utils';
import { ArtistLinks } from '../components/ArtistLinks';
import { BlacklistMenuButton } from '../components/BlacklistMenuButton';
import {
	useBlacklistStore,
	isTrackBlacklisted,
	isArtistBlacklisted,
} from '../store/blacklistStore';

const QUICK_TAGS = [
	{ tag: 'rock', label: 'Rock' },
	{ tag: 'pop', label: 'Pop' },
	{ tag: 'hip-hop', label: 'Hip-Hop' },
	{ tag: 'jazz', label: 'Jazz' },
	{ tag: 'electronic', label: 'Electronic' },
	{ tag: 'anime', label: 'Anime OST' },
];

const ONLINE_PRIORITY = ['ytmusic', 'deezer', 'soundcloud', 'spotify'];
const ALL_PRIORITY = ['ytmusic', 'deezer', 'soundcloud', 'spotify', 'local'];
const KNOWN_PROVIDERS = ['ytmusic', 'deezer', 'soundcloud', 'spotify', 'local'] as const;

interface ArtistHit {
	name: string;
	picture?: string;
	fans?: number;
	source: 'deezer' | 'soundcloud' | 'apple' | 'tracks';
	providerArtistId?: string;
}

function formatFansCount(n?: number, source?: ArtistHit['source']): string {
	if (!n || n <= 0) {
		if (source === 'soundcloud') return 'SoundCloud';
		if (source === 'apple') return 'Apple Music';
		return 'Исполнитель';
	}
	if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M слушателей`;
	if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K слушателей`;
	return `${n} слушателей`;
}

interface SimplePlaylist {
	id: string;
	name: string;
}

function pickPlayableSource(
	sources?: TrackSource[],
	filterMode?: SearchFilter
): TrackSource | undefined {
	if (!sources || sources.length === 0) return undefined;

	if (
		filterMode &&
		filterMode !== 'all' &&
		KNOWN_PROVIDERS.includes(filterMode as (typeof KNOWN_PROVIDERS)[number])
	) {
		const match = sources.find(source => source.providerId === filterMode);
		if (match) return match;
	}

	const priority =
		filterMode && filterMode !== 'all'
			? [filterMode, ...ONLINE_PRIORITY.filter(p => p !== filterMode)]
			: ALL_PRIORITY;

	for (const providerId of priority) {
		const match = sources.find(
			source => source.providerId === providerId && !!(source.trackId || source.providerTrackId)
		);
		if (match) return match;
	}

	return sources.find(source => !!(source.trackId || source.providerTrackId));
}

function pickDisplaySource(
	sources?: TrackSource[],
	filterMode?: SearchFilter
): TrackSource | undefined {
	if (!sources || sources.length === 0) return undefined;

	if (
		filterMode &&
		filterMode !== 'all' &&
		KNOWN_PROVIDERS.includes(filterMode as (typeof KNOWN_PROVIDERS)[number])
	) {
		const match = sources.find(source => source.providerId === filterMode);
		if (match) return match;
	}

	return sources.find(source => source.providerId !== 'local') ?? sources[0];
}

function getProviderName(providerId: string): string {
	const names: Record<string, string> = {
		ytmusic: 'YouTube Music',
		deezer: 'Deezer',
		soundcloud: 'SoundCloud',
		spotify: 'Spotify',
	};
	return names[providerId] || providerId;
}

function getProviderShortName(providerId: string): string {
	const names: Record<string, string> = {
		ytmusic: 'YT Music',
		deezer: 'Deezer',
		soundcloud: 'SoundCloud',
		spotify: 'Spotify',
	};
	return names[providerId] || providerId;
}

interface PlaylistDropdownButtonProps {
	track: UnifiedTrack;
	playlists: SimplePlaylist[];
	onRefreshPlaylists: () => Promise<void>;
	openDirection?: 'up' | 'down';
	buttonClassName?: string;
}

function PlaylistDropdownButton({
	track,
	playlists,
	onRefreshPlaylists,
	openDirection = 'up',
	buttonClassName,
}: PlaylistDropdownButtonProps) {
	const [open, setOpen] = useState(false);
	const [addingId, setAddingId] = useState<string | null>(null);
	const containerRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!open) return;
		const handleClickOutside = (event: MouseEvent) => {
			if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
				setOpen(false);
			}
		};
		document.addEventListener('mousedown', handleClickOutside);
		return () => document.removeEventListener('mousedown', handleClickOutside);
	}, [open]);

	const handleAdd = async (playlistId: string) => {
		setAddingId(playlistId);
		try {
			await unisono.playlists.addTrack(playlistId, track);
			await onRefreshPlaylists();
			await useLibraryStore.getState().loadPlaylists();
			const currentPlaylistId = useLibraryStore.getState().currentPlaylistId;
			if (currentPlaylistId === playlistId) {
				await useLibraryStore.getState().loadPlaylist(playlistId);
			}
		} catch (e) {
			console.error('Failed to add to playlist:', e);
		} finally {
			setAddingId(null);
			setOpen(false);
		}
	};

	const userPlaylists = playlists.filter(pl => pl.id !== 'favorites');

	return (
		<div className="relative inline-block" ref={containerRef}>
			<button
				type="button"
				onClick={e => {
					e.stopPropagation();
					e.preventDefault();
					setOpen(prev => !prev);
				}}
				onMouseDown={e => {
					e.stopPropagation();
					e.preventDefault();
				}}
				disabled={addingId !== null}
				className={cn(
					'p-1.5 rounded-lg hover:bg-muted/70 text-muted-foreground hover:text-foreground transition-colors shrink-0',
					buttonClassName
				)}
				aria-label="Добавить в плейлист"
				title="Добавить в плейлист"
			>
				<FolderPlus size={15} />
			</button>

			{open && (
				<div
					className={cn(
						'absolute right-0 z-[9999] w-48 bg-popover border border-border rounded-xl shadow-2xl py-1 max-h-56 overflow-y-auto',
						openDirection === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
					)}
				>
					{userPlaylists.length > 0 ? (
						userPlaylists.map(pl => (
							<button
								key={pl.id}
								type="button"
								onClick={e => {
									e.stopPropagation();
									void handleAdd(pl.id);
								}}
								onMouseDown={e => e.stopPropagation()}
								className="w-full px-3 py-2 text-left text-xs text-foreground hover:bg-muted transition-colors flex items-center justify-between gap-2"
							>
								<span className="truncate">{pl.name}</span>
								{addingId === pl.id && (
									<span className="text-accent text-[10px] shrink-0">...</span>
								)}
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

interface SearchTrackRowProps {
	track: UnifiedTrack;
	index: number;
	isPlaying: boolean;
	onPlay: () => void;
	onAddToQueue: () => void;
	filterMode: SearchFilter;
	layoutMode: ThemeLayoutMode;
	playlists: SimplePlaylist[];
	onRefreshPlaylists: () => Promise<void>;
	compact?: boolean;
}

function SearchTrackRow({
	track,
	index,
	isPlaying,
	onPlay,
	onAddToQueue,
	filterMode,
	layoutMode,
	playlists,
	onRefreshPlaylists,
	compact = false,
}: SearchTrackRowProps) {
	const [imageFailed, setImageFailed] = useState(false);

	const handleDragStart = (e: React.DragEvent) => {
		const payload = JSON.stringify(track);
		e.dataTransfer.setData('application/json', payload);
		e.dataTransfer.setData('text/plain', payload);
		e.dataTransfer.effectAllowed = 'copy';
	};

	const providerId = pickDisplaySource(track.sources, filterMode)?.providerId || '';

	const rowClass = cn(
		'group relative flex items-center gap-3 w-full text-left cursor-pointer transition-all',
		layoutMode === 'fluent' &&
			cn(
				'px-3 py-2 rounded-lg border border-transparent hover:bg-foreground/[0.06]',
				isPlaying && 'bg-accent/10 border-accent/25'
			),
		(layoutMode === 'bento' || layoutMode === 'studio') &&
			cn(
				compact ? 'px-2.5 py-2 rounded-xl' : 'px-3 py-2.5 rounded-xl',
				'hover:bg-foreground/[0.06]',
				isPlaying && 'bg-accent/15'
			),
		(layoutMode === 'neoglass' || layoutMode === 'dock') &&
			cn(
				'px-3.5 py-2.5 rounded-2xl bg-card/55 backdrop-blur-xl border border-white/10 hover:bg-card/75 hover:border-accent/35 shadow-sm',
				isPlaying && 'border-accent/55 bg-accent/15'
			),
		layoutMode === 'island' &&
			cn(
				'px-3 py-2 rounded-full hover:bg-card/70 border border-transparent hover:border-border/50',
				isPlaying && 'bg-accent/15 border-accent/40'
			)
	);

	return (
		<div
			onClick={onPlay}
			className={rowClass}
			role="button"
			tabIndex={0}
			onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onPlay())}
			draggable={true}
			onDragStart={handleDragStart}
		>
			{/* Active accent bar for Fluent */}
			{layoutMode === 'fluent' && isPlaying && (
				<span className="absolute left-0.5 top-2 bottom-2 w-0.5 rounded-full bg-accent" />
			)}

			{/* Index column for Fluent */}
			{layoutMode === 'fluent' && (
				<span className="w-6 text-center text-xs tabular-nums text-muted-foreground shrink-0">
					{isPlaying ? (
						<span className="inline-block w-2 h-2 rounded-full bg-accent animate-pulse" />
					) : (
						index + 1
					)}
				</span>
			)}

			{/* Cover with hover play overlay */}
			<div
				className={cn(
					'relative shrink-0 overflow-hidden bg-muted flex items-center justify-center',
					compact ? 'w-9 h-9 rounded-lg' : 'w-10 h-10',
					layoutMode === 'island' ? 'rounded-full' : 'rounded-lg'
				)}
			>
				{track.cover && !imageFailed ? (
					<img
						src={track.cover}
						alt=""
						className="w-full h-full object-cover"
						draggable={false}
						onError={() => setImageFailed(true)}
					/>
				) : (
					<Music size={15} className="text-muted-foreground" />
				)}
				<div
					className={cn(
						'absolute inset-0 bg-black/50 flex items-center justify-center transition-opacity',
						isPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
					)}
				>
					{isPlaying ? (
						<Pause size={14} className="text-white fill-white" />
					) : (
						<Play size={14} className="text-white fill-white translate-x-0.5" />
					)}
				</div>
			</div>

			{/* Title & Artist */}
			<div className="flex-1 min-w-0">
				<p
					className={cn(
						'text-sm font-medium truncate',
						isPlaying ? 'text-accent' : 'text-foreground'
					)}
				>
					{track.title}
				</p>
				<div className="text-xs text-muted-foreground truncate">
					<ArtistLinks
						artists={track.artists}
						trackTitle={track.title}
						source={track.sources?.[0]?.providerId}
						sourceTrackId={
							track?.sources?.[0]?.trackId || track?.sources?.[0]?.providerTrackId || track?.id
						}
					/>
				</div>
			</div>

			{/* Right metadata & actions */}
			<div className="flex items-center gap-2 shrink-0">
				{providerId && !compact && (
					<span
						className={cn(
							'text-[11px] px-2 py-0.5 font-medium shrink-0',
							layoutMode === 'neoglass' || layoutMode === 'island'
								? 'rounded-full bg-white/10 text-foreground/80 border border-white/10'
								: 'rounded-md bg-muted/60 text-muted-foreground'
						)}
					>
						{getProviderShortName(providerId)}
					</span>
				)}

				{track.duration > 0 && (
					<span className="text-xs tabular-nums text-muted-foreground w-10 text-right shrink-0">
						{formatTime(track.duration)}
					</span>
				)}

				<div className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100 transition-opacity">
					<BlacklistMenuButton track={track} openDirection="up" />
					<PlaylistDropdownButton
						track={track}
						playlists={playlists}
						onRefreshPlaylists={onRefreshPlaylists}
						openDirection="up"
					/>
					<button
						type="button"
						onClick={e => {
							e.stopPropagation();
							e.preventDefault();
							onAddToQueue();
						}}
						onMouseDown={e => {
							e.stopPropagation();
							e.preventDefault();
						}}
						className="p-1.5 rounded-lg hover:bg-muted/70 text-muted-foreground hover:text-accent transition-colors shrink-0"
						aria-label="В очередь"
						title="В очередь"
					>
						<ListPlus size={15} />
					</button>
				</div>
			</div>
		</div>
	);
}

export function SearchPage() {
	const [searchParams] = useSearchParams();
	const navigate = useNavigate();
	const layoutMode = useEffectiveLayout();

	const {
		query,
		results,
		filterMode,
		history,
		isLoading,
		setQuery,
		setResults,
		setFilterMode,
		setHistory,
		setLoading,
		setError,
		addToHistory,
	} = useSearchStore();

	const inputRef = useRef<HTMLInputElement>(null);
	const [providerTabs, setProviderTabs] = useState<Array<{ id: string; name: string }>>([]);
	const [playlists, setPlaylists] = useState<SimplePlaylist[]>([]);
	const [artistResults, setArtistResults] = useState<ArtistHit[]>([]);
	const [lyricsHits, setLyricsHits] = useState<LyricsSearchHit[]>([]);
	const [lyricsLoading, setLyricsLoading] = useState(false);

	const currentTrack = usePlayerStore(state => state.currentTrack);
	const isPlaying = usePlayerStore(state => state.isPlaying);
	const playFromList = usePlayerStore(state => state.playFromList);
	const addToQueue = usePlayerStore(state => state.addToQueue);

	const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
	const requestSeqRef = useRef(0);
	const lastSearchedRef = useRef('');

	const refreshPlaylists = useCallback(async () => {
		try {
			const list = await unisono.playlists.list();
			setPlaylists(list);
		} catch {
			setPlaylists([]);
		}
	}, []);

	useEffect(() => {
		void refreshPlaylists();
	}, [refreshPlaylists]);

	useEffect(() => {
		let cancelled = false;
		unisono.providers
			.list()
			.then(list => {
				if (cancelled) return;
				setProviderTabs(
					list
						.filter(provider => provider.enabled && provider.id !== 'local')
						.map(provider => ({
							id: provider.id,
							name: provider.name,
						}))
				);
			})
			.catch(error => {
				console.error('[SearchPage] Failed to load providers:', error);
			});
		return () => {
			cancelled = true;
		};
	}, []);

	const tabs: Array<{ id: SearchFilter; name: string }> = [
		{ id: 'all', name: 'Все' },
		{ id: 'lyrics', name: 'По тексту' },
		...providerTabs,
	];

	const blacklistedArtists = useBlacklistStore(s => s.artists);
	const blacklistedTracks = useBlacklistStore(s => s.tracks);

	const { filteredResults, hiddenByBlacklistCount } = useMemo(() => {
		const bl = { artists: blacklistedArtists, tracks: blacklistedTracks };
		let hidden = 0;
		const visible: UnifiedTrack[] = [];
		for (const track of results) {
			const sources = track.sources ?? [];
			const matchesProvider =
				filterMode === 'all'
					? sources.some(source => source.providerId !== 'local')
					: sources.some(source => source.providerId === filterMode);
			if (!matchesProvider) continue;
			if (isTrackBlacklisted(track, bl)) {
				hidden += 1;
				continue;
			}
			visible.push(track);
		}
		return { filteredResults: visible, hiddenByBlacklistCount: hidden };
	}, [results, filterMode, blacklistedArtists, blacklistedTracks]);

	const mergedArtists = useMemo(() => {
		const bl = { artists: blacklistedArtists, tracks: blacklistedTracks };
		const qNorm = query.trim().toLowerCase().replace(/^#/, '');
		if (qNorm.length < 2) return [] as ArtistHit[];

		const map = new Map<string, ArtistHit>();
		for (const a of artistResults) {
			if (isArtistBlacklisted(a.name, bl)) continue;
			const key = a.name
				.trim()
				.toLowerCase()
				.replace(/^#/, '')
				.replace(/[^a-zа-яёіїєґ0-9]+/gi, '');
			if (key && !map.has(key)) map.set(key, a);
		}

		const trackCounts = new Map<string, { name: string; cover?: string; count: number }>();
		for (const track of filteredResults) {
			for (const rawArtist of track.artists ?? []) {
				const parts = rawArtist
					.split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b/i)
					.map(s => s.trim())
					.filter(s => s.length >= 2 && s.toLowerCase() !== 'unknown artist');
				for (const name of parts) {
					const cleanKey = name
						.toLowerCase()
						.replace(/^#/, '')
						.replace(/[^a-zа-яёіїєґ0-9]+/gi, '');
					const qCompact = qNorm.replace(/[^a-zа-яёіїєґ0-9]+/gi, '');
					if (!cleanKey || (!cleanKey.includes(qCompact) && !qCompact.includes(cleanKey))) continue;
					const prev = trackCounts.get(cleanKey);
					if (prev) {
						prev.count += 1;
						if (!prev.cover && track.cover) prev.cover = track.cover;
					} else {
						trackCounts.set(cleanKey, { name, cover: track.cover, count: 1 });
					}
				}
			}
		}

		for (const [key, info] of trackCounts.entries()) {
			if (!map.has(key)) {
				map.set(key, {
					name: info.name,
					picture: info.cover,
					source: 'tracks',
				});
			}
		}

		const qCompact = qNorm.replace(/[^a-zа-яёіїєґ0-9]+/gi, '');
		return [...map.values()]
			.sort((a, b) => {
				const ak = a.name.toLowerCase().replace(/^#/, '');
				const bk = b.name.toLowerCase().replace(/^#/, '');
				const ac = ak.replace(/[^a-zа-яёіїєґ0-9]+/gi, '');
				const bc = bk.replace(/[^a-zа-яёіїєґ0-9]+/gi, '');
				const aScore =
					ak === qNorm || (qCompact && ac === qCompact)
						? 3
						: ak.startsWith(qNorm) || (qCompact && ac.startsWith(qCompact))
							? 2
							: ak.includes(qNorm) || (qCompact && ac.includes(qCompact))
								? 1
								: 0;
				const bScore =
					bk === qNorm || (qCompact && bc === qCompact)
						? 3
						: bk.startsWith(qNorm) || (qCompact && bc.startsWith(qCompact))
							? 2
							: bk.includes(qNorm) || (qCompact && bc.includes(qCompact))
								? 1
								: 0;
				if (aScore !== bScore) return bScore - aScore;
				return (b.fans ?? 0) - (a.fans ?? 0);
			})
			.slice(0, 8);
	}, [artistResults, filteredResults, query, blacklistedArtists, blacklistedTracks]);

	const renderArtistsSection = () => {
		if (mergedArtists.length === 0) return null;
		return (
			<section className="mb-4">
				<div className="flex items-center justify-between mb-2 px-1">
					<h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
						Исполнители
					</h3>
				</div>
				<div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
					{mergedArtists.map(artist => (
						<button
							key={artist.name}
							type="button"
							onClick={() =>
								navigate(
									(() => {
										const p = new URLSearchParams();
										if (artist.source) p.set('source', artist.source);
										if (artist.providerArtistId) p.set('artistId', artist.providerArtistId);
										const qs = p.toString();
										return `/artist/${encodeURIComponent(artist.name)}${qs ? `?${qs}` : ''}`;
									})()
								)
							}
							className={cn(
								'group flex items-center gap-3 p-2.5 text-left transition-all cursor-pointer',
								layoutMode === 'fluent' &&
									'rounded-xl bg-card/75 border border-border/50 hover:border-accent/50 hover:bg-card',
								(layoutMode === 'bento' || layoutMode === 'studio') &&
									'rounded-2xl bg-card/85 border border-border/60 hover:border-accent/50',
								(layoutMode === 'neoglass' || layoutMode === 'dock') &&
									'rounded-2xl bg-card/55 backdrop-blur-xl border border-white/12 hover:border-accent/50 hover:bg-card/75',
								layoutMode === 'island' &&
									'rounded-full bg-card/70 backdrop-blur-xl border border-border/50 hover:border-accent/50 pr-4'
							)}
						>
							<div className="w-11 h-11 rounded-full overflow-hidden bg-muted shrink-0 border border-white/10 flex items-center justify-center">
								{artist.picture ? (
									<img
										src={artist.picture}
										alt={artist.name}
										className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
										draggable={false}
									/>
								) : (
									<User size={18} className="text-muted-foreground" />
								)}
							</div>
							<div className="min-w-0 flex-1">
								<p className="text-xs font-semibold text-foreground group-hover:text-accent truncate transition-colors">
									{artist.name}
								</p>
								<p className="text-[11px] text-muted-foreground truncate">
									{formatFansCount(artist.fans, artist.source)}
								</p>
							</div>
						</button>
					))}
				</div>
			</section>
		);
	};

	const displayBestMatch = filteredResults.length > 0 ? filteredResults[0] : null;
	const displayRemaining = filteredResults.slice(1);

	useEffect(() => {
		if (searchParams.get('q') !== query) {
			setQuery(searchParams.get('q') || '');
		}
		if (searchParams.get('mode') === 'lyrics' && filterMode !== 'lyrics') {
			setFilterMode('lyrics');
			setTimeout(() => inputRef.current?.focus(), 60);
		}
	}, [searchParams, query, setQuery, filterMode, setFilterMode]);

	useEffect(() => {
		try {
			const stored = localStorage.getItem('unisono-search-history');
			if (stored) {
				setHistory(JSON.parse(stored) as string[]);
			}
		} catch {
			setHistory([]);
		}
	}, [setHistory]);

	useEffect(() => {
		const trimmed = query.trim();
		if (filterMode !== 'lyrics') return;
		if (!trimmed) {
			setLyricsHits([]);
			setLyricsLoading(false);
			return;
		}

		let cancelled = false;
		const timer = setTimeout(async () => {
			setLyricsLoading(true);
			try {
				const hits = await unisono.lyrics.searchByText(trimmed);
				if (!cancelled) {
					setLyricsHits(hits);
					addToHistory(trimmed);
				}
			} catch (e) {
				console.error('[SearchPage] Lyrics search failed:', e);
				if (!cancelled) setLyricsHits([]);
			} finally {
				if (!cancelled) setLyricsLoading(false);
			}
		}, 550);

		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [query, filterMode, addToHistory]);

	useEffect(() => {
		if (filterMode === 'lyrics') return;
		const trimmed = query.trim();
		if (!trimmed) {
			lastSearchedRef.current = '';
			setResults([]);
			setArtistResults([]);
			return;
		}
		// Не перезапускаем поиск, если добавился только пробел в конце или повторный рендер того же запроса
		if (trimmed.toLowerCase() === lastSearchedRef.current) {
			return;
		}

		if (debounceTimerRef.current) {
			clearTimeout(debounceTimerRef.current);
		}

		debounceTimerRef.current = setTimeout(async () => {
			lastSearchedRef.current = trimmed.toLowerCase();
			const seq = ++requestSeqRef.current;
			setLoading(true);
			setError(null);
			try {
				const searchArtistsApi = (
					unisono.providers as unknown as {
						searchArtists?: (q: string) => Promise<ArtistHit[]>;
					}
				).searchArtists;
				const [allTracks, foundArtists] = await Promise.all([
					unisono.providers.searchAll(trimmed),
					searchArtistsApi
						? Promise.resolve()
								.then(() => searchArtistsApi(trimmed))
								.catch(() => [] as ArtistHit[])
						: Promise.resolve([] as ArtistHit[]),
				]);
				if (seq !== requestSeqRef.current) return;
				setResults(allTracks);
				setArtistResults(foundArtists);
				addToHistory(trimmed);
			} catch (e) {
				console.error('Search failed:', e);
				if (seq === requestSeqRef.current) {
					setError(e instanceof Error ? e.message : String(e));
				}
			} finally {
				if (seq === requestSeqRef.current) {
					setLoading(false);
				}
			}
		}, 520);

		return () => {
			if (debounceTimerRef.current) {
				clearTimeout(debounceTimerRef.current);
			}
		};
	}, [query, filterMode, setResults, addToHistory, setLoading, setError]);

	const updateSearchUrl = useCallback(
		(value: string) => {
			const params = new URLSearchParams(searchParams);
			if (value) {
				params.set('q', value);
				navigate(`/search?${params.toString()}`, { replace: true });
			} else {
				params.delete('q');
				navigate('/search', { replace: true });
			}
		},
		[navigate, searchParams]
	);

	const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		updateSearchUrl(e.target.value);
	};

	const buildTrackFromUnified = useCallback(
		async (unifiedTrack: UnifiedTrack): Promise<Track | null> => {
			const source = pickPlayableSource(unifiedTrack.sources, filterMode);
			const sourceTrackId = source?.trackId || source?.providerTrackId;
			if (!source?.providerId || !sourceTrackId) return null;

			try {
				const streamUrl = await unisono.providers.getStream(source.providerId, sourceTrackId);
				if (!streamUrl || typeof streamUrl !== 'string' || streamUrl.length === 0) return null;

				return {
					id: unifiedTrack.id,
					title: unifiedTrack.title,
					artist: unifiedTrack.artists.join(', '),
					album: unifiedTrack.album,
					duration: unifiedTrack.duration,
					url: streamUrl,
					artwork: unifiedTrack.cover,
					sources: unifiedTrack.sources,
				};
			} catch (err) {
				console.warn('[SearchPage] Primary source stream failed, delegating to fallback:', err);
				return null;
			}
		},
		[filterMode]
	);

	const handlePlayTrack = useCallback(
		async (track: UnifiedTrack, index: number, allResults: UnifiedTrack[]) => {
			const tracksForQueue: Track[] = allResults.map(t => ({
				id: t.id,
				title: t.title,
				artist: t.artists.join(', '),
				album: t.album,
				duration: t.duration,
				url: '',
				artwork: t.cover,
				sources: t.sources,
			}));

			const clickedTrack = await buildTrackFromUnified(track);
			if (clickedTrack) {
				tracksForQueue[index] = clickedTrack;
			}
			await playFromList(tracksForQueue, index);
		},
		[buildTrackFromUnified, playFromList]
	);

	const handleAddToQueue = useCallback(
		(track: UnifiedTrack) => {
			const trackForQueue: Track = {
				id: track.id,
				title: track.title,
				artist: track.artists.join(', '),
				album: track.album,
				duration: track.duration,
				url: '',
				artwork: track.cover,
				sources: track.sources,
			};
			addToQueue(trackForQueue);
		},
		[addToQueue]
	);

	const clearHistory = () => {
		localStorage.removeItem('unisono-search-history');
		useSearchStore.getState().clearHistory();
	};

	const removeHistoryItem = (item: string) => {
		const newHistory = history.filter(h => h !== item);
		localStorage.setItem('unisono-search-history', JSON.stringify(newHistory));
		useSearchStore.getState().removeFromHistory(item);
	};

	const isTrackPlaying = (trackId: string) => currentTrack?.id === trackId && isPlaying;

	const handleBestMatchDragStart = (e: React.DragEvent) => {
		if (!displayBestMatch) return;
		const payload = JSON.stringify(displayBestMatch);
		e.dataTransfer.setData('application/json', payload);
		e.dataTransfer.setData('text/plain', payload);
		e.dataTransfer.effectAllowed = 'copy';
	};

	const bestProvider = displayBestMatch
		? getProviderName(pickDisplaySource(displayBestMatch.sources, filterMode)?.providerId || '')
		: '';

	// =========================================================================
	// Sticky Search Header (styled per architecture)
	// =========================================================================
	const renderSearchHeader = () => {
		const wrapperClass = cn(
			'sticky top-0 z-30 transition-all',
			layoutMode === 'fluent' &&
				'bg-card/85 backdrop-blur-xl border-b border-border/50 px-5 py-3.5 -mx-5 mb-5',
			(layoutMode === 'bento' || layoutMode === 'studio') &&
				'bg-card/90 backdrop-blur-xl border border-border/60 rounded-2xl p-3.5 mb-4 shadow-lg',
			(layoutMode === 'neoglass' || layoutMode === 'dock') && 'pt-2 pb-4 mb-2',
			layoutMode === 'island' && 'pt-2 pb-4 mb-2 flex flex-col items-center'
		);

		const inputBoxClass = cn(
			'relative w-full',
			(layoutMode === 'neoglass' || layoutMode === 'dock') && 'max-w-2xl mx-auto',
			layoutMode === 'island' && 'max-w-xl mx-auto'
		);

		const inputClass = cn(
			'w-full pl-10 pr-10 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none transition-all',
			layoutMode === 'fluent' &&
				'py-2 rounded-lg bg-background/80 border border-border/70 focus:border-accent focus:ring-1 focus:ring-accent',
			(layoutMode === 'bento' || layoutMode === 'studio') &&
				'py-2.5 rounded-xl bg-background/75 border border-border/60 focus:border-accent',
			(layoutMode === 'neoglass' || layoutMode === 'dock') &&
				'py-3 rounded-full bg-card/75 backdrop-blur-2xl border border-white/15 shadow-[0_8px_32px_rgba(0,0,0,0.3)] focus:border-accent/70 focus:shadow-[0_0_24px_rgba(var(--accent),0.25)]',
			layoutMode === 'island' &&
				'py-2.5 rounded-full bg-card/80 backdrop-blur-2xl border border-border/60 shadow-xl focus:border-accent'
		);

		const tabsRowClass = cn(
			'flex items-center gap-1.5 overflow-x-auto pt-3',
			(layoutMode === 'neoglass' || layoutMode === 'island' || layoutMode === 'dock') &&
				'justify-center'
		);

		return (
			<div className={wrapperClass}>
				<div className={inputBoxClass}>
					<Search
						size={16}
						className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
					/>
					<input
						ref={inputRef}
						type="text"
						placeholder={
							filterMode === 'lyrics'
								? 'Введите 2–5 слов или строчку из песни...'
								: 'Найти трек, артиста или альбом...'
						}
						value={query}
						onChange={handleInputChange}
						className={inputClass}
					/>
					{(filterMode === 'lyrics' ? lyricsLoading : isLoading) ? (
						<div className="absolute right-3.5 top-1/2 -translate-y-1/2">
							<div className="w-4 h-4 border-2 border-accent border-t-transparent rounded-full animate-spin" />
						</div>
					) : (
						query && (
							<button
								type="button"
								onClick={() => {
									updateSearchUrl('');
									inputRef.current?.focus();
								}}
								className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
								aria-label="Очистить поиск"
							>
								<X size={14} />
							</button>
						)
					)}
				</div>

				<div className={tabsRowClass}>
					{tabs.map(tab => {
						const active = filterMode === tab.id;
						return (
							<button
								key={tab.id}
								type="button"
								onClick={() => setFilterMode(tab.id)}
								className={cn(
									'px-3 py-1 text-xs font-medium transition-all shrink-0',
									layoutMode === 'bento' ? 'rounded-xl border' : 'rounded-full border',
									active
										? 'bg-accent text-accent-foreground border-accent shadow-sm'
										: 'bg-card/65 backdrop-blur-md text-muted-foreground border-border/50 hover:text-foreground hover:border-accent/40'
								)}
							>
								{tab.name}
							</button>
						);
					})}
					{!isLoading && (filteredResults.length > 0 || hiddenByBlacklistCount > 0) && (
						<span className="ml-auto text-[11px] text-muted-foreground hidden sm:inline shrink-0 pl-2">
							Найдено: {filteredResults.length}
							{hiddenByBlacklistCount > 0 && (
								<button
									type="button"
									onClick={() => navigate('/settings')}
									className="ml-2 text-rose-400/90 hover:underline"
									title="Управление скрытыми артистами и треками в Настройках"
								>
									· скрыто: {hiddenByBlacklistCount}
								</button>
							)}
						</span>
					)}
				</div>
			</div>
		);
	};

	// =========================================================================
	// Empty State (History + Quick Tags)
	// =========================================================================
	const renderEmptyState = () => (
		<div
			className={cn(
				'space-y-5 pt-2',
				(layoutMode === 'neoglass' || layoutMode === 'island' || layoutMode === 'dock') &&
					'max-w-2xl mx-auto'
			)}
		>
			{history.length > 0 && (
				<section
					className={cn(
						'p-4 space-y-3',
						layoutMode === 'fluent' && 'rounded-xl bg-card/65 border border-border/50',
						(layoutMode === 'bento' || layoutMode === 'studio') &&
							'rounded-2xl bg-card/85 border border-border/60',
						(layoutMode === 'neoglass' || layoutMode === 'dock') &&
							'rounded-3xl bg-card/55 backdrop-blur-2xl border border-white/12',
						layoutMode === 'island' &&
							'rounded-3xl bg-card/65 backdrop-blur-xl border border-border/50'
					)}
				>
					<div className="flex items-center justify-between">
						<div className="flex items-center gap-2 text-xs font-semibold text-foreground">
							<Clock size={14} className="text-accent" />
							<span>Недавние запросы</span>
						</div>
						<button
							type="button"
							onClick={clearHistory}
							className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
						>
							<Trash2 size={12} />
							<span>Очистить</span>
						</button>
					</div>
					<div className="flex flex-wrap gap-2">
						{history.slice(0, 12).map(item => (
							<div
								key={item}
								className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full bg-background/60 border border-border/60 hover:border-accent/50 transition-colors"
							>
								<button
									type="button"
									onClick={() => updateSearchUrl(item)}
									className="text-xs text-foreground hover:text-accent transition-colors"
								>
									{item}
								</button>
								<button
									type="button"
									onClick={() => removeHistoryItem(item)}
									className="p-0.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60"
									aria-label={`Удалить ${item}`}
								>
									<X size={11} />
								</button>
							</div>
						))}
					</div>
				</section>
			)}

			<section
				className={cn(
					'p-4 space-y-3',
					layoutMode === 'fluent' && 'rounded-xl bg-card/65 border border-border/50',
					(layoutMode === 'bento' || layoutMode === 'studio') &&
						'rounded-2xl bg-card/85 border border-border/60',
					(layoutMode === 'neoglass' || layoutMode === 'dock') &&
						'rounded-3xl bg-card/55 backdrop-blur-2xl border border-white/12',
					layoutMode === 'island' &&
						'rounded-3xl bg-card/65 backdrop-blur-xl border border-border/50'
				)}
			>
				<div className="flex items-center gap-2 text-xs font-semibold text-foreground">
					<Tag size={14} className="text-accent" />
					<span>Быстрые теги</span>
				</div>
				<div className="flex flex-wrap gap-2">
					{QUICK_TAGS.map(tag => (
						<button
							key={tag.tag}
							type="button"
							onClick={() => updateSearchUrl(tag.tag)}
							className="px-3.5 py-1.5 rounded-full text-xs font-medium bg-background/60 border border-border/60 text-foreground/85 hover:bg-accent/15 hover:border-accent/50 hover:text-accent transition-all"
						>
							#{tag.label}
						</button>
					))}
				</div>
			</section>
		</div>
	);

	// =========================================================================
	// Loading Skeleton
	// =========================================================================
	const renderLoading = () => (
		<div className="space-y-3 animate-pulse">
			<div className="h-24 rounded-2xl bg-card/60 border border-border/40" />
			{Array.from({ length: 6 }).map((_, i) => (
				<div
					key={i}
					className="flex items-center gap-3 p-3 rounded-xl bg-card/50 border border-border/30"
				>
					<div className="w-10 h-10 rounded-lg bg-muted/60" />
					<div className="flex-1 space-y-1.5">
						<div className="h-3.5 w-1/3 rounded bg-muted/60" />
						<div className="h-3 w-1/5 rounded bg-muted/40" />
					</div>
				</div>
			))}
		</div>
	);

	// =========================================================================
	// Results per Architecture
	// =========================================================================
	const renderResults = () => {
		if (!displayBestMatch) {
			return (
				<div className="text-center py-14 rounded-2xl bg-card/60 backdrop-blur-xl border border-border/50">
					<Search size={28} className="mx-auto mb-2.5 text-muted-foreground/60" />
					<p className="text-sm font-medium text-foreground">Ничего не найдено</p>
					<p className="text-xs text-muted-foreground mt-1">
						Попробуйте изменить запрос или переключить вкладку провайдера
					</p>
				</div>
			);
		}

		// 1. FLUENT 2: Compact horizontal Best Match banner + structured full-width table
		if (layoutMode === 'fluent') {
			return (
				<div className="space-y-4">
					<div
						draggable={true}
						onDragStart={handleBestMatchDragStart}
						onClick={() => void handlePlayTrack(displayBestMatch, 0, filteredResults)}
						role="button"
						tabIndex={0}
						onKeyDown={e =>
							(e.key === 'Enter' || e.key === ' ') &&
							(e.preventDefault(), void handlePlayTrack(displayBestMatch, 0, filteredResults))
						}
						className="relative z-20 flex items-center gap-4 p-3.5 rounded-xl bg-card/80 backdrop-blur-xl border border-border/60 hover:border-accent/45 transition-all cursor-pointer"
					>
						<div className="w-20 h-20 rounded-lg overflow-hidden bg-muted shrink-0 shadow-md">
							{displayBestMatch.cover ? (
								<img
									src={displayBestMatch.cover}
									alt={displayBestMatch.title}
									className="w-full h-full object-cover"
									draggable={false}
								/>
							) : (
								<div className="w-full h-full flex items-center justify-center">
									<Music size={24} className="text-muted-foreground" />
								</div>
							)}
						</div>

						<div className="flex-1 min-w-0">
							<div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-accent mb-0.5">
								<Sparkles size={12} />
								<span>Лучший результат</span>
								{bestProvider && (
									<span className="text-muted-foreground font-normal">• {bestProvider}</span>
								)}
							</div>
							<h2 className="text-base font-bold text-foreground truncate">
								{displayBestMatch.title}
							</h2>
							<p className="text-xs text-muted-foreground truncate">
								<ArtistLinks
									artists={displayBestMatch.artists}
									trackTitle={displayBestMatch?.title}
									source={displayBestMatch?.sources?.[0]?.providerId}
									sourceTrackId={
										displayBestMatch?.sources?.[0]?.trackId ||
										displayBestMatch?.sources?.[0]?.providerTrackId ||
										displayBestMatch?.id
									}
								/>
								{displayBestMatch.duration > 0 && ` • ${formatTime(displayBestMatch.duration)}`}
							</p>
						</div>

						<div className="flex items-center gap-2 shrink-0">
							<button
								type="button"
								onClick={e => {
									e.stopPropagation();
									void handlePlayTrack(displayBestMatch, 0, filteredResults);
								}}
								className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 transition-opacity"
							>
								<Play size={14} fill="currentColor" />
								<span>Играть</span>
							</button>
							<PlaylistDropdownButton
								track={displayBestMatch}
								playlists={playlists}
								onRefreshPlaylists={refreshPlaylists}
								openDirection="down"
							/>
							<button
								type="button"
								onClick={e => {
									e.stopPropagation();
									handleAddToQueue(displayBestMatch);
								}}
								className="p-2 rounded-lg hover:bg-muted/70 text-muted-foreground hover:text-accent transition-colors"
								title="В очередь"
								aria-label="В очередь"
							>
								<ListPlus size={16} />
							</button>
						</div>
					</div>

					{displayRemaining.length > 0 && (
						<div className="rounded-xl bg-card/70 backdrop-blur-xl border border-border/50 p-2">
							<div className="flex items-center gap-3 px-3 py-1.5 text-[11px] font-medium text-muted-foreground border-b border-border/40 mb-1">
								<span className="w-6 text-center">#</span>
								<span className="flex-1">Трек</span>
								<span className="hidden sm:inline mr-8">Источник</span>
								<span className="w-10 text-right mr-14">Время</span>
							</div>
							<div className="space-y-0.5">
								{displayRemaining.map((track, idx) => (
									<SearchTrackRow
										key={track.id}
										track={track}
										index={idx}
										isPlaying={isTrackPlaying(track.id)}
										onPlay={() => void handlePlayTrack(track, idx + 1, filteredResults)}
										onAddToQueue={() => handleAddToQueue(track)}
										filterMode={filterMode}
										layoutMode={layoutMode}
										playlists={playlists}
										onRefreshPlaylists={refreshPlaylists}
									/>
								))}
							</div>
						</div>
					)}
				</div>
			);
		}

		// 2. BENTO MODULAR: 2-tile Hero (Best Match + Top 4) + full Bento card below
		if (layoutMode === 'bento') {
			const topFour = displayRemaining.slice(0, 4);
			const restTracks = displayRemaining.slice(4);

			return (
				<div className="space-y-3.5">
					<div className="grid grid-cols-1 xl:grid-cols-[300px_1fr] gap-3.5">
						{/* Left Bento Tile: Best Match */}
						<div
							draggable={true}
							onDragStart={handleBestMatchDragStart}
							className="relative z-20 flex flex-col justify-between p-4 rounded-2xl bg-card/90 backdrop-blur-xl border border-border/60 shadow-md"
						>
							<div className="flex items-start gap-3.5">
								<div className="w-20 h-20 rounded-xl overflow-hidden bg-muted shrink-0 shadow-lg">
									{displayBestMatch.cover ? (
										<img
											src={displayBestMatch.cover}
											alt={displayBestMatch.title}
											className="w-full h-full object-cover"
											draggable={false}
										/>
									) : (
										<div className="w-full h-full flex items-center justify-center">
											<Music size={24} className="text-muted-foreground" />
										</div>
									)}
								</div>
								<div className="min-w-0 flex-1">
									<span className="inline-block text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-md bg-accent/15 text-accent mb-1.5">
										Топ-совпадение
									</span>
									<h2 className="text-sm font-bold text-foreground line-clamp-2 leading-snug">
										{displayBestMatch.title}
									</h2>
									<p className="text-xs text-muted-foreground truncate mt-0.5">
										<ArtistLinks
											artists={displayBestMatch.artists}
											trackTitle={displayBestMatch?.title}
											source={displayBestMatch?.sources?.[0]?.providerId}
											sourceTrackId={
												displayBestMatch?.sources?.[0]?.trackId ||
												displayBestMatch?.sources?.[0]?.providerTrackId ||
												displayBestMatch?.id
											}
										/>
									</p>
								</div>
							</div>

							<div className="flex items-center gap-2 mt-4 pt-3 border-t border-border/50">
								<button
									type="button"
									onClick={() => void handlePlayTrack(displayBestMatch, 0, filteredResults)}
									className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 transition-opacity"
								>
									<Play size={14} fill="currentColor" />
									<span>Слушать</span>
								</button>
								<PlaylistDropdownButton
									track={displayBestMatch}
									playlists={playlists}
									onRefreshPlaylists={refreshPlaylists}
									openDirection="down"
									buttonClassName="border border-border/60 bg-background/50"
								/>
								<button
									type="button"
									onClick={() => handleAddToQueue(displayBestMatch)}
									className="p-1.5 rounded-lg border border-border/60 bg-background/50 hover:bg-muted text-muted-foreground hover:text-accent transition-colors"
									title="В очередь"
									aria-label="В очередь"
								>
									<ListPlus size={15} />
								</button>
							</div>
						</div>

						{/* Right Bento Tile: Top 4 matches */}
						{topFour.length > 0 && (
							<div className="p-3 rounded-2xl bg-card/85 backdrop-blur-xl border border-border/60 flex flex-col justify-center">
								<div className="text-[11px] font-semibold text-muted-foreground px-2.5 mb-1.5">
									Ближайшие треки
								</div>
								<div className="space-y-0.5">
									{topFour.map((track, idx) => (
										<SearchTrackRow
											key={track.id}
											track={track}
											index={idx}
											isPlaying={isTrackPlaying(track.id)}
											onPlay={() => void handlePlayTrack(track, idx + 1, filteredResults)}
											onAddToQueue={() => handleAddToQueue(track)}
											filterMode={filterMode}
											layoutMode={layoutMode}
											playlists={playlists}
											onRefreshPlaylists={refreshPlaylists}
											compact={true}
										/>
									))}
								</div>
							</div>
						)}
					</div>

					{/* Remaining tracks Bento Tile */}
					{restTracks.length > 0 && (
						<div className="p-3 rounded-2xl bg-card/85 backdrop-blur-xl border border-border/60 space-y-1">
							<div className="text-[11px] font-semibold text-muted-foreground px-2.5 pb-1">
								Все результаты ({restTracks.length})
							</div>
							{restTracks.map((track, idx) => (
								<SearchTrackRow
									key={track.id}
									track={track}
									index={idx + 4}
									isPlaying={isTrackPlaying(track.id)}
									onPlay={() => void handlePlayTrack(track, idx + 5, filteredResults)}
									onAddToQueue={() => handleAddToQueue(track)}
									filterMode={filterMode}
									layoutMode={layoutMode}
									playlists={playlists}
									onRefreshPlaylists={refreshPlaylists}
								/>
							))}
						</div>
					)}
				</div>
			);
		}

		// 3. NEO-GLASS: Ambient blurred-cover glass hero + floating frosted rows
		if (layoutMode === 'neoglass') {
			return (
				<div className="space-y-4">
					<div
						draggable={true}
						onDragStart={handleBestMatchDragStart}
						className="relative z-20 rounded-3xl border border-white/15 bg-card/55 backdrop-blur-2xl shadow-2xl p-4 sm:p-5"
					>
						{/* Ambient blurred backdrop clipped inside own layer so dropdowns stay free */}
						{displayBestMatch.cover && (
							<div className="absolute inset-0 rounded-3xl overflow-hidden pointer-events-none">
								<img
									src={displayBestMatch.cover}
									alt=""
									aria-hidden="true"
									className="w-full h-full object-cover scale-110 blur-3xl opacity-25"
								/>
								<div className="absolute inset-0 bg-gradient-to-r from-background/80 via-background/55 to-background/75" />
							</div>
						)}

						<div className="relative z-10 flex flex-col sm:flex-row sm:items-center gap-4">
							<div className="w-24 h-24 rounded-2xl overflow-hidden bg-muted shrink-0 shadow-[0_12px_32px_rgba(0,0,0,0.45)] border border-white/15">
								{displayBestMatch.cover ? (
									<img
										src={displayBestMatch.cover}
										alt={displayBestMatch.title}
										className="w-full h-full object-cover"
										draggable={false}
									/>
								) : (
									<div className="w-full h-full flex items-center justify-center">
										<Music size={28} className="text-muted-foreground" />
									</div>
								)}
							</div>

							<div className="flex-1 min-w-0">
								<span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-white/10 border border-white/15 text-foreground/90 mb-1.5">
									<Sparkles size={11} className="text-accent" />
									<span>Лучший результат</span>
									{bestProvider && <span className="opacity-70">• {bestProvider}</span>}
								</span>
								<h2 className="text-lg font-bold text-foreground truncate">
									{displayBestMatch.title}
								</h2>
								<p className="text-xs text-foreground/75 truncate mt-0.5">
									<ArtistLinks
										artists={displayBestMatch.artists}
										trackTitle={displayBestMatch?.title}
										source={displayBestMatch?.sources?.[0]?.providerId}
										sourceTrackId={
											displayBestMatch?.sources?.[0]?.trackId ||
											displayBestMatch?.sources?.[0]?.providerTrackId ||
											displayBestMatch?.id
										}
									/>
								</p>
							</div>

							<div className="flex items-center gap-2 shrink-0">
								<button
									type="button"
									onClick={() => void handlePlayTrack(displayBestMatch, 0, filteredResults)}
									className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-accent text-accent-foreground text-xs font-semibold shadow-[0_0_24px_rgba(var(--accent),0.45)] hover:scale-[1.03] active:scale-95 transition-transform"
								>
									<Play size={15} fill="currentColor" />
									<span>Воспроизвести</span>
								</button>
								<PlaylistDropdownButton
									track={displayBestMatch}
									playlists={playlists}
									onRefreshPlaylists={refreshPlaylists}
									openDirection="down"
									buttonClassName="rounded-full bg-white/10 border border-white/15"
								/>
								<button
									type="button"
									onClick={() => handleAddToQueue(displayBestMatch)}
									className="p-2 rounded-full bg-white/10 border border-white/15 hover:bg-white/20 text-foreground transition-colors"
									title="В очередь"
									aria-label="В очередь"
								>
									<ListPlus size={15} />
								</button>
							</div>
						</div>
					</div>

					{displayRemaining.length > 0 && (
						<div className="space-y-2">
							{displayRemaining.map((track, idx) => (
								<SearchTrackRow
									key={track.id}
									track={track}
									index={idx}
									isPlaying={isTrackPlaying(track.id)}
									onPlay={() => void handlePlayTrack(track, idx + 1, filteredResults)}
									onAddToQueue={() => handleAddToQueue(track)}
									filterMode={filterMode}
									layoutMode={layoutMode}
									playlists={playlists}
									onRefreshPlaylists={refreshPlaylists}
								/>
							))}
						</div>
					)}
				</div>
			);
		}

		// 4. DYNAMIC ISLAND: Sleek compact dark-glass card left (260px) + minimal floating list right
		return (
			<div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5 items-start">
				<div
					draggable={true}
					onDragStart={handleBestMatchDragStart}
					className="relative z-20 p-3.5 rounded-3xl bg-card/75 backdrop-blur-2xl border border-border/50 shadow-2xl"
				>
					<div
						onClick={() => void handlePlayTrack(displayBestMatch, 0, filteredResults)}
						role="button"
						tabIndex={0}
						onKeyDown={e =>
							(e.key === 'Enter' || e.key === ' ') &&
							(e.preventDefault(), void handlePlayTrack(displayBestMatch, 0, filteredResults))
						}
						className="group relative aspect-square rounded-2xl overflow-hidden bg-muted mb-3 cursor-pointer"
					>
						{displayBestMatch.cover ? (
							<img
								src={displayBestMatch.cover}
								alt={displayBestMatch.title}
								className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
								draggable={false}
							/>
						) : (
							<div className="w-full h-full flex items-center justify-center">
								<Music size={32} className="text-muted-foreground" />
							</div>
						)}
						<div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
							<div className="w-12 h-12 rounded-full bg-accent text-accent-foreground flex items-center justify-center shadow-xl">
								<Play size={20} fill="currentColor" className="translate-x-0.5" />
							</div>
						</div>
					</div>

					<h2 className="text-sm font-bold text-foreground truncate">{displayBestMatch.title}</h2>
					<p className="text-xs text-muted-foreground truncate mt-0.5">
						<ArtistLinks
							artists={displayBestMatch.artists}
							trackTitle={displayBestMatch?.title}
							source={displayBestMatch?.sources?.[0]?.providerId}
							sourceTrackId={
								displayBestMatch?.sources?.[0]?.trackId ||
								displayBestMatch?.sources?.[0]?.providerTrackId ||
								displayBestMatch?.id
							}
						/>
					</p>

					<div className="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-border/40">
						{bestProvider && (
							<span className="text-[11px] px-2.5 py-0.5 rounded-full bg-muted/60 text-muted-foreground truncate">
								{bestProvider}
							</span>
						)}
						<div className="flex items-center gap-1 ml-auto">
							<PlaylistDropdownButton
								track={displayBestMatch}
								playlists={playlists}
								onRefreshPlaylists={refreshPlaylists}
								openDirection="up"
								buttonClassName="rounded-full"
							/>
							<button
								type="button"
								onClick={() => handleAddToQueue(displayBestMatch)}
								className="p-1.5 rounded-full hover:bg-muted/70 text-muted-foreground hover:text-accent transition-colors"
								title="В очередь"
								aria-label="В очередь"
							>
								<ListPlus size={15} />
							</button>
						</div>
					</div>
				</div>

				<div className="p-2.5 rounded-3xl bg-card/55 backdrop-blur-xl border border-border/45 space-y-1">
					{displayRemaining.map((track, idx) => (
						<SearchTrackRow
							key={track.id}
							track={track}
							index={idx}
							isPlaying={isTrackPlaying(track.id)}
							onPlay={() => void handlePlayTrack(track, idx + 1, filteredResults)}
							onAddToQueue={() => handleAddToQueue(track)}
							filterMode={filterMode}
							layoutMode={layoutMode}
							playlists={playlists}
							onRefreshPlaylists={refreshPlaylists}
						/>
					))}
				</div>
			</div>
		);
	};

	const renderLyricsResults = () => {
		if (lyricsLoading) return renderLoading();
		const wordCount = query
			.trim()
			.split(/\s+/)
			.filter(w => w.length >= 2).length;
		if (wordCount < 2) {
			return (
				<div className="text-center py-14 rounded-2xl bg-card/60 backdrop-blur-xl border border-border/50">
					<Search size={28} className="mx-auto mb-2.5 text-muted-foreground/60" />
					<p className="text-sm font-medium text-foreground">Поиск по строчкам из текста</p>
					<p className="text-xs text-muted-foreground mt-1">
						Введите минимум 2 слова из припева или куплета — покажем только точные совпадения
					</p>
				</div>
			);
		}
		if (lyricsHits.length === 0) {
			return (
				<div className="text-center py-14 rounded-2xl bg-card/60 backdrop-blur-xl border border-border/50">
					<Search size={28} className="mx-auto mb-2.5 text-muted-foreground/60" />
					<p className="text-sm font-medium text-foreground">По этим строкам ничего не найдено</p>
					<p className="text-xs text-muted-foreground mt-1">
						Попробуйте уточнить фразу или проверить написание слов
					</p>
				</div>
			);
		}

		const playableTracks = lyricsHits
			.map(h => h.track)
			.filter((t): t is UnifiedTrack => Boolean(t));

		const highlightQueryWords = (text: string): React.ReactNode => {
			const words = query
				.trim()
				.toLowerCase()
				.split(/[\s,.;:!?'"«»()\-/]+/)
				.filter(w => w.length >= 2);
			if (words.length === 0) return text;
			const escaped = words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
			const re = new RegExp(`(${escaped.join('|')})`, 'gi');
			const parts = text.split(re);
			return parts.map((part, i) =>
				words.some(w => part.toLowerCase() === w) ? (
					<mark
						key={i}
						className="bg-accent/25 text-accent font-semibold rounded px-0.5 not-italic"
					>
						{part}
					</mark>
				) : (
					<React.Fragment key={i}>{part}</React.Fragment>
				)
			);
		};

		return (
			<div className="space-y-2.5">
				{lyricsHits.map((hit, idx) => {
					const track = hit.track;
					const playing = track ? isTrackPlaying(track.id) : false;
					const trackIdx = track ? playableTracks.findIndex(t => t.id === track.id) : -1;
					const matchPercent = Math.min(100, Math.round(hit.score * 100));
					const sourceLabel =
						hit.source === 'genius' ? 'Genius' : hit.source === 'lrclib' ? 'LRCLIB' : 'Кэш';
					return (
						<div
							key={`${hit.artist}-${hit.title}-${idx}`}
							onClick={() => {
								if (track && trackIdx >= 0) {
									void handlePlayTrack(track, trackIdx, playableTracks);
								} else {
									setFilterMode('all');
									updateSearchUrl(`${hit.artist} ${hit.title}`);
								}
							}}
							role="button"
							tabIndex={0}
							onKeyDown={e => {
								if (e.key === 'Enter' || e.key === ' ') {
									e.preventDefault();
									if (track && trackIdx >= 0) {
										void handlePlayTrack(track, trackIdx, playableTracks);
									} else {
										setFilterMode('all');
										updateSearchUrl(`${hit.artist} ${hit.title}`);
									}
								}
							}}
							className={cn(
								'group flex items-center gap-3.5 p-3 rounded-2xl bg-card/75 backdrop-blur-xl border cursor-pointer transition-all',
								playing
									? 'border-accent/50 bg-accent/15'
									: 'border-border/50 hover:border-accent/40 hover:bg-card'
							)}
						>
							<div className="relative w-12 h-12 rounded-xl overflow-hidden bg-muted shrink-0 flex items-center justify-center">
								{track?.cover ? (
									<img
										src={track.cover}
										alt=""
										className="w-full h-full object-cover"
										draggable={false}
									/>
								) : (
									<Music size={18} className="text-muted-foreground" />
								)}
								<div
									className={cn(
										'absolute inset-0 bg-black/50 flex items-center justify-center transition-opacity',
										playing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
									)}
								>
									{playing ? (
										<Pause size={16} className="text-white fill-white" />
									) : (
										<Play size={16} className="text-white fill-white translate-x-0.5" />
									)}
								</div>
							</div>

							<div className="flex-1 min-w-0">
								<div className="flex items-center gap-2">
									<p className={cn('text-sm font-semibold truncate', playing && 'text-accent')}>
										{hit.title}
									</p>
									<span className="shrink-0 px-1.5 py-0.5 rounded-md bg-accent/15 text-accent text-[10px] font-semibold">
										{matchPercent >= 99 ? 'Точная фраза' : `${matchPercent}%`}
									</span>
									<span className="shrink-0 px-1.5 py-0.5 rounded-md bg-muted/70 text-muted-foreground text-[10px]">
										{sourceLabel}
									</span>
								</div>
								<div className="text-xs text-muted-foreground truncate">
									<ArtistLinks
										artists={track?.artists ?? [hit.artist]}
										trackTitle={track?.title}
										source={track?.sources?.[0]?.providerId}
										sourceTrackId={
											track?.sources?.[0]?.trackId ||
											track?.sources?.[0]?.providerTrackId ||
											track?.id
										}
									/>
								</div>
								<p className="text-xs text-foreground/80 italic line-clamp-2 mt-1">
									«{highlightQueryWords(hit.matchedLine)}»
								</p>
							</div>

							{track && (
								<div className="flex items-center gap-1 shrink-0">
									<PlaylistDropdownButton
										track={track}
										playlists={playlists}
										onRefreshPlaylists={refreshPlaylists}
										openDirection="up"
									/>
									<button
										type="button"
										onClick={e => {
											e.stopPropagation();
											handleAddToQueue(track);
										}}
										className="p-1.5 rounded-lg hover:bg-muted/70 text-muted-foreground hover:text-accent transition-colors"
										title="В очередь"
										aria-label="В очередь"
									>
										<ListPlus size={15} />
									</button>
								</div>
							)}
						</div>
					);
				})}
			</div>
		);
	};

	return (
		<div
			className={cn('flex-1 overflow-y-auto px-5 pt-0', layoutMode === 'island' ? 'pb-28' : 'pb-8')}
		>
			<div className="max-w-5xl mx-auto">
				{renderSearchHeader()}
				{filterMode === 'lyrics' ? (
					query ? (
						renderLyricsResults()
					) : (
						renderEmptyState()
					)
				) : isLoading ? (
					renderLoading()
				) : query ? (
					<>
						{renderArtistsSection()}
						{renderResults()}
					</>
				) : (
					renderEmptyState()
				)}
			</div>
		</div>
	);
}
