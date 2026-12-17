import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import {
	ArrowLeft,
	Play,
	Pause,
	Shuffle,
	BadgeCheck,
	Users,
	Disc3,
	Music2,
	Clock,
	ListPlus,
	FolderPlus,
	Search,
	ChevronDown,
	ChevronUp,
	Music,
	Headphones,
	UserPlus,
	UserCheck,
	Ban,
} from 'lucide-react';
import usePlayerStore, { Track } from '../store/playerStore';
import { useFollowedArtistsStore } from '../store/followedArtistsStore';
import { useListeningStatsStore } from '../store/listeningStatsStore';
import {
	useBlacklistStore,
	isArtistBlacklisted,
	normalizeBlacklistText,
} from '../store/blacklistStore';
import { useLibraryStore } from '@renderer/store/libraryStore';
import { useEffectiveLayout } from '@renderer/store/themeStore';
import { unisono, ArtistProfile } from '../unisono';
import { UnifiedTrack, TrackSource } from '../../../shared/types';
import { formatTime } from '../components/layout/PlayerBar';
import { ArtistLinks, splitArtists } from '../components/ArtistLinks';
import { cn } from '../lib/utils';

const PLAY_PRIORITY = ['ytmusic', 'soundcloud', 'deezer', 'spotify', 'local'];

interface SimplePlaylist {
	id: string;
	name: string;
}

function getArtistInitials(name: string): string {
	const words = name.trim().split(/\s+/).filter(Boolean);
	if (words.length === 0) return '?';
	if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
	return (words[0][0] + words[1][0]).toUpperCase();
}

function formatCompactNumber(num: number): string {
	if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
	if (num >= 1_000) return `${(num / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
	return String(num);
}

function formatTotalDuration(sec: number): string {
	const hrs = Math.floor(sec / 3600);
	const mins = Math.floor((sec % 3600) / 60);
	if (hrs > 0) return `${hrs} ч ${mins} мин`;
	return `${mins} мин`;
}

function getProviderLabel(id: string): string {
	const map: Record<string, string> = {
		ytmusic: 'YT Music',
		soundcloud: 'SoundCloud',
		deezer: 'Deezer',
		spotify: 'Spotify',
	};
	return map[id] || id;
}

function pickPlayableSource(sources?: TrackSource[], preferred?: string): TrackSource | undefined {
	if (!sources || sources.length === 0) return undefined;
	if (preferred && preferred !== 'all') {
		const exact = sources.find(s => s.providerId === preferred && (s.trackId || s.providerTrackId));
		if (exact) return exact;
	}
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

export function ArtistPage(): React.ReactElement {
	const { name = '' } = useParams<{ name: string }>();
	const artistQuery = decodeURIComponent(name);
	const [searchParams] = useSearchParams();
	const hintTrack = searchParams.get('track') || undefined;
	const hintSource = searchParams.get('source') || undefined;
	const hintTrackId = searchParams.get('trackId') || undefined;
	const hintArtistId = searchParams.get('artistId') || undefined;
	const navigate = useNavigate();
	const layoutMode = useEffectiveLayout();

	const [profile, setProfile] = useState<ArtistProfile | null>(null);
	const [loading, setLoading] = useState(true);
	const [showAllTop, setShowAllTop] = useState(false);
	const [trackFilter, setTrackFilter] = useState('');
	const [providerFilter, setProviderFilter] = useState<string>('all');
	const [discographyFilter, setDiscographyFilter] = useState<'all' | 'album' | 'ep' | 'single'>(
		'all'
	);
	const [avatarError, setAvatarError] = useState(false);
	const [fallbackCoverError, setFallbackCoverError] = useState(false);
	const [playlists, setPlaylists] = useState<SimplePlaylist[]>([]);

	const currentTrack = usePlayerStore(s => s.currentTrack);
	const isPlaying = usePlayerStore(s => s.isPlaying);
	const playFromList = usePlayerStore(s => s.playFromList);
	const addToQueue = usePlayerStore(s => s.addToQueue);
	const followedArtists = useFollowedArtistsStore(s => s.artists);
	const toggleFollow = useFollowedArtistsStore(s => s.toggleFollow);
	const updateArtistPicture = useFollowedArtistsStore(s => s.updateArtistPicture);
	const isFollowed = useMemo(() => {
		const target = (profile?.name || artistQuery).trim().toLowerCase().replace(/^#/, '');
		if (!target) return false;
		return followedArtists.some(a => a.id === target);
	}, [followedArtists, profile?.name, artistQuery]);
	const blacklistedArtists = useBlacklistStore(s => s.artists);
	const hideArtist = useBlacklistStore(s => s.hideArtist);
	const unhideArtist = useBlacklistStore(s => s.unhideArtist);
	const isBlacklisted = useMemo(() => {
		const target = (profile?.name || artistQuery).trim();
		if (!target) return false;
		return isArtistBlacklisted(target, { artists: blacklistedArtists, tracks: [] });
	}, [blacklistedArtists, profile?.name, artistQuery]);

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
		setShowAllTop(false);
		setTrackFilter('');
		setProviderFilter('all');
		setDiscographyFilter('all');
		setAvatarError(false);
		setFallbackCoverError(false);

		const normArtist = (v: string): string =>
			v
				.toLowerCase()
				.replace(/^#/, '')
				.replace(/[^a-zа-яёіїєґ0-9]+/gi, '');
		const targetNorm = normArtist(artistQuery);

		let resolvedHint:
			| { trackTitle?: string; source?: string; sourceTrackId?: string; providerArtistId?: string }
			| undefined =
			hintTrack || hintSource || hintTrackId || hintArtistId
				? {
						trackTitle: hintTrack,
						source: hintSource,
						sourceTrackId: hintTrackId,
						providerArtistId: hintArtistId,
					}
				: undefined;

		// Если URL без параметров — подтягиваем контекст из текущего трека (если это тот же артист)
		if (!resolvedHint) {
			const playing = usePlayerStore.getState().currentTrack;
			if (playing && splitArtists(playing.artist || '').some(a => normArtist(a) === targetNorm)) {
				const primarySrc = playing.sources?.[0];
				resolvedHint = {
					trackTitle: playing.title,
					source: primarySrc?.providerId,
					sourceTrackId: primarySrc?.trackId || primarySrc?.providerTrackId || playing.id,
				};
			}
		}
		if (!resolvedHint) {
			const events = useListeningStatsStore.getState().events;
			const recentMatch = events.find(ev =>
				splitArtists(ev.artist || '').some(a => normArtist(a) === targetNorm)
			);
			if (recentMatch?.title) {
				resolvedHint = { trackTitle: recentMatch.title };
			}
		}

		unisono.providers
			.getArtistProfile(artistQuery, resolvedHint)
			.then(data => {
				if (!cancelled) {
					setProfile(data);
					const bestPic = data.picture || data.topTracks?.[0]?.cover || data.allTracks?.[0]?.cover;
					if (data.name && bestPic) {
						updateArtistPicture(data.name, bestPic);
					}
				}
			})
			.catch(err => {
				console.error('[ArtistPage] Failed to load profile:', err);
				if (!cancelled) setProfile(null);
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});

		return () => {
			cancelled = true;
		};
	}, [artistQuery, hintTrack, hintSource, hintTrackId, hintArtistId, updateArtistPicture]);

	const buildResolvedTrack = useCallback(
		async (unified: UnifiedTrack): Promise<Track | null> => {
			const src = pickPlayableSource(unified.sources, providerFilter);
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
				console.warn('[ArtistPage] Primary source stream failed, delegating to fallback:', err);
				return null;
			}
		},
		[providerFilter]
	);

	const handlePlayFromList = useCallback(
		async (list: UnifiedTrack[], index: number) => {
			if (!list[index]) return;
			const queue: Track[] = list.map(t => ({
				id: t.id,
				title: t.title,
				artist: t.artists.join(', '),
				album: t.album,
				duration: t.duration,
				url: '',
				artwork: t.cover,
				sources: t.sources,
			}));
			const resolved = await buildResolvedTrack(list[index]);
			if (resolved) {
				queue[index] = resolved;
			}
			await playFromList(queue, index);
		},
		[buildResolvedTrack, playFromList]
	);

	const handleShuffleAll = useCallback(async () => {
		if (!profile || profile.allTracks.length === 0) return;
		const copy = [...profile.allTracks];
		for (let i = copy.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[copy[i], copy[j]] = [copy[j], copy[i]];
		}
		await handlePlayFromList(copy, 0);
	}, [profile, handlePlayFromList]);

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

	const filteredAllTracks = useMemo(() => {
		if (!profile) return [];
		const q = trackFilter.trim().toLowerCase();
		return profile.allTracks.filter(t => {
			if (providerFilter !== 'all') {
				const hasP = (t.sources ?? []).some(s => s.providerId === providerFilter);
				if (!hasP) return false;
			}
			if (q) {
				return t.title.toLowerCase().includes(q) || (t.album || '').toLowerCase().includes(q);
			}
			return true;
		});
	}, [profile, trackFilter, providerFilter]);

	const visibleTopTracks = useMemo(() => {
		if (!profile) return [];
		return showAllTop ? profile.topTracks : profile.topTracks.slice(0, 5);
	}, [profile, showAllTop]);

	const filteredAlbums = useMemo(() => {
		if (!profile) return [];
		if (discographyFilter === 'all') return profile.albums;
		return profile.albums.filter(al => (al.recordType || 'single') === discographyFilter);
	}, [profile, discographyFilter]);

	const heroPicture = useMemo(() => {
		if (!profile) return undefined;
		if (profile.picture && !avatarError) return profile.picture;
		if (fallbackCoverError) return undefined;
		return profile.allTracks.find(t => t.cover && t.cover !== profile.picture)?.cover;
	}, [profile, avatarError, fallbackCoverError]);

	const cardCls = cn(
		layoutMode === 'fluent' && 'rounded-xl bg-card/75 backdrop-blur-xl border border-border/55',
		(layoutMode === 'bento' || layoutMode === 'studio') &&
			'rounded-2xl bg-card/88 backdrop-blur-xl border border-border/60 shadow-md',
		(layoutMode === 'neoglass' || layoutMode === 'dock') &&
			'rounded-3xl bg-card/55 backdrop-blur-2xl border border-white/15 shadow-xl',
		layoutMode === 'island' &&
			'rounded-3xl bg-card/70 backdrop-blur-2xl border border-border/50 shadow-xl'
	);

	const renderTrackRow = (track: UnifiedTrack, idx: number, sourceList: UnifiedTrack[]) => {
		const active = currentTrack?.id === track.id && isPlaying;
		const badgeProvider = pickPlayableSource(track.sources, providerFilter)?.providerId || '';

		return (
			<div
				key={`${track.id}-${idx}`}
				onClick={() => void handlePlayFromList(sourceList, idx)}
				role="button"
				tabIndex={0}
				onKeyDown={e =>
					(e.key === 'Enter' || e.key === ' ') &&
					(e.preventDefault(), void handlePlayFromList(sourceList, idx))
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
							trackTitle={track.title}
							source={badgeProvider || track.sources?.[0]?.providerId}
							sourceTrackId={
								track?.sources?.[0]?.trackId || track?.sources?.[0]?.providerTrackId || track?.id
							}
						/>
						{track.album && <span className="opacity-65"> • {track.album}</span>}
					</div>
				</div>

				<div className="flex items-center gap-2 shrink-0">
					{typeof track.playCount === 'number' && track.playCount > 0 && (
						<span
							className="hidden md:inline-flex items-center gap-1 text-xs tabular-nums text-muted-foreground/85 min-w-[3.75rem] justify-end"
							title={`${track.playCount.toLocaleString('ru-RU')} прослушиваний`}
						>
							<Headphones size={12} className="opacity-70 shrink-0" />
							<span>{formatCompactNumber(track.playCount)}</span>
						</span>
					)}
					{badgeProvider && (
						<span className="hidden sm:inline text-[11px] px-2 py-0.5 rounded-md bg-muted/60 text-muted-foreground">
							{getProviderLabel(badgeProvider)}
						</span>
					)}
					{track.duration > 0 && (
						<span className="text-xs tabular-nums text-muted-foreground w-10 text-right">
							{formatTime(track.duration)}
						</span>
					)}
					<div className="flex items-center gap-0.5 opacity-75 group-hover:opacity-100">
						<PlaylistPicker track={track} playlists={playlists} onRefresh={refreshPlaylists} />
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
	};

	if (loading) {
		return (
			<div className={cn('flex-1 overflow-y-auto px-5 py-4', layoutMode === 'island' && 'pb-28')}>
				<div className="max-w-5xl mx-auto space-y-5 animate-pulse">
					<div className="h-56 rounded-3xl bg-card/60 border border-border/40" />
					<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
						{Array.from({ length: 4 }).map((_, i) => (
							<div key={i} className="h-20 rounded-2xl bg-card/50 border border-border/35" />
						))}
					</div>
					<div className="space-y-2">
						{Array.from({ length: 6 }).map((_, i) => (
							<div key={i} className="h-14 rounded-xl bg-card/45 border border-border/30" />
						))}
					</div>
				</div>
			</div>
		);
	}

	if (!profile) {
		return (
			<div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
				<Music2 size={36} className="text-muted-foreground/50 mb-3" />
				<p className="text-base font-semibold text-foreground">Не удалось загрузить артиста</p>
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
				{/* Back button */}
				<button
					type="button"
					onClick={() => navigate(-1)}
					className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-card/70 backdrop-blur-md border border-border/50 text-muted-foreground hover:text-foreground transition-colors"
				>
					<ArrowLeft size={14} />
					<span>Назад</span>
				</button>

				{/* Spotify-style Hero Banner */}
				<section className={cn(cardCls, 'relative overflow-hidden p-5 sm:p-7')}>
					{heroPicture && (
						<div className="absolute inset-0 pointer-events-none">
							<img
								src={heroPicture}
								alt=""
								aria-hidden="true"
								className="w-full h-full object-cover scale-115 blur-3xl opacity-30"
							/>
							<div className="absolute inset-0 bg-gradient-to-t from-background/90 via-background/55 to-background/35" />
						</div>
					)}

					<div className="relative z-10 flex flex-col sm:flex-row items-start sm:items-end gap-5">
						<div
							className={cn(
								'w-32 h-32 sm:w-40 sm:h-40 shrink-0 overflow-hidden bg-muted shadow-2xl border border-white/15',
								layoutMode === 'bento' ? 'rounded-2xl' : 'rounded-full'
							)}
						>
							{heroPicture ? (
								<img
									src={heroPicture}
									alt={profile.name}
									onError={() => {
										if (!avatarError && profile.picture && heroPicture === profile.picture) {
											setAvatarError(true);
										} else {
											setFallbackCoverError(true);
										}
									}}
									className="w-full h-full object-cover"
									draggable={false}
								/>
							) : (
								<div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-accent/80 via-accent/40 to-card text-accent-foreground">
									<span className="text-4xl sm:text-5xl font-black tracking-tight select-none drop-shadow-md">
										{getArtistInitials(profile.name)}
									</span>
								</div>
							)}
						</div>

						<div className="flex-1 min-w-0">
							<div className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400 mb-1.5">
								{profile.verified ? (
									<>
										<BadgeCheck size={16} className="fill-sky-400/20" />
										<span>Подтверждённый артист</span>
									</>
								) : (
									<span className="text-muted-foreground">Исполнитель</span>
								)}
							</div>

							<h1 className="text-3xl sm:text-5xl font-black tracking-tight text-foreground truncate">
								{profile.name}
							</h1>

							<div className="flex items-center flex-wrap gap-x-4 gap-y-1 mt-2.5 text-xs text-foreground/80">
								{typeof profile.fans === 'number' && profile.fans > 0 && (
									<span className="inline-flex items-center gap-1.5">
										<Users size={13} className="text-accent" />
										<strong>{formatCompactNumber(profile.fans)}</strong> слушателей
									</span>
								)}
								<span className="inline-flex items-center gap-1.5">
									<Music2 size={13} className="text-accent" />
									<strong>{profile.allTracks.length}</strong> треков
								</span>
								{typeof profile.albumCount === 'number' && profile.albumCount > 0 && (
									<span className="inline-flex items-center gap-1.5">
										<Disc3 size={13} className="text-accent" />
										<strong>{profile.albumCount}</strong> релизов
									</span>
								)}
								{profile.totalDurationSec > 0 && (
									<span className="inline-flex items-center gap-1.5 text-muted-foreground">
										<Clock size={13} />
										{formatTotalDuration(profile.totalDurationSec)}
									</span>
								)}
							</div>

							<div className="flex items-center flex-wrap gap-2.5 mt-5">
								<button
									type="button"
									disabled={profile.topTracks.length === 0}
									onClick={() => void handlePlayFromList(profile.topTracks, 0)}
									className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-accent text-accent-foreground text-xs font-bold shadow-lg hover:scale-[1.03] active:scale-95 transition-transform disabled:opacity-40"
								>
									<Play size={15} fill="currentColor" />
									<span>Слушать</span>
								</button>

								<button
									type="button"
									disabled={profile.allTracks.length === 0}
									onClick={() => void handleShuffleAll()}
									className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-card/80 border border-border/60 text-foreground text-xs font-semibold hover:border-accent/50 transition-colors disabled:opacity-40"
								>
									<Shuffle size={14} />
									<span>Перемешать</span>
								</button>

								<button
									type="button"
									onClick={() =>
										toggleFollow({
											name: profile.name,
											picture: heroPicture || undefined,
										})
									}
									className={cn(
										'inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-semibold border transition-all',
										isFollowed
											? 'bg-accent/20 border-accent text-accent hover:bg-accent/30'
											: 'bg-card/80 border-border/70 text-foreground hover:border-accent/60'
									)}
									title={
										isFollowed
											? 'Отписаться от исполнителя'
											: 'Подписаться — профиль появится на Главной и в «Собрано для вас»'
									}
								>
									{isFollowed ? <UserCheck size={14} /> : <UserPlus size={14} />}
									<span>{isFollowed ? 'Вы подписаны' : 'Подписаться'}</span>
								</button>

								<button
									type="button"
									onClick={() => {
										if (isBlacklisted) {
											unhideArtist(normalizeBlacklistText(profile.name));
										} else {
											hideArtist(profile.name);
										}
									}}
									className={cn(
										'inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-semibold border transition-all',
										isBlacklisted
											? 'bg-rose-500/20 border-rose-500/60 text-rose-300 hover:bg-rose-500/30'
											: 'bg-card/60 border-border/50 text-muted-foreground hover:text-rose-300 hover:border-rose-500/40'
									)}
									title={
										isBlacklisted
											? 'Вернуть артиста в поиск, Волну и рекомендации'
											: 'Скрыть артиста из поиска, Волны и рекомендаций'
									}
								>
									<Ban size={13} />
									<span>{isBlacklisted ? 'Скрыт' : 'Скрыть артиста'}</span>
								</button>

								<button
									type="button"
									onClick={() => navigate(`/search?q=${encodeURIComponent(profile.name)}`)}
									className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-card/60 border border-border/50 text-muted-foreground hover:text-foreground text-xs font-medium transition-colors"
								>
									<Search size={13} />
									<span>В поиске</span>
								</button>
							</div>
						</div>
					</div>
				</section>

				{/* Popular Tracks */}
				{visibleTopTracks.length > 0 && (
					<section className={cn(cardCls, 'p-4 sm:p-5 space-y-2')}>
						<div className="flex items-center justify-between mb-2">
							<h2 className="text-base font-bold text-foreground">Популярные треки</h2>
							{profile.topTracks.length > 5 && (
								<button
									type="button"
									onClick={() => setShowAllTop(v => !v)}
									className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-accent transition-colors"
								>
									<span>
										{showAllTop ? 'Свернуть' : `Показать все (${profile.topTracks.length})`}
									</span>
									{showAllTop ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
								</button>
							)}
						</div>
						<div className="space-y-0.5">
							{visibleTopTracks.map((track, idx) => renderTrackRow(track, idx, profile.topTracks))}
						</div>
					</section>
				)}

				{/* Discography / Releases */}
				{profile.albums.length > 0 && (
					<section className={cn(cardCls, 'p-4 sm:p-5 space-y-3')}>
						<div className="flex flex-wrap items-center justify-between gap-2">
							<h2 className="text-base font-bold text-foreground">
								Дискография ({filteredAlbums.length})
							</h2>
							<div className="flex items-center gap-1 flex-wrap">
								{(
									[
										['all', 'Все'],
										['album', 'Альбомы'],
										['ep', 'EP'],
										['single', 'Синглы'],
									] as const
								).map(([tabId, label]) => {
									const count =
										tabId === 'all'
											? profile.albums.length
											: profile.albums.filter(a => (a.recordType || 'single') === tabId).length;
									if (tabId !== 'all' && count === 0) return null;
									return (
										<button
											key={tabId}
											type="button"
											onClick={() => setDiscographyFilter(tabId)}
											className={cn(
												'px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors',
												discographyFilter === tabId
													? 'bg-accent text-accent-foreground border-accent'
													: 'bg-background/50 text-muted-foreground border-border/50 hover:text-foreground'
											)}
										>
											{label} ({count})
										</button>
									);
								})}
							</div>
						</div>
						<div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
							{filteredAlbums.map(album => {
								const params = new URLSearchParams();
								params.set('artist', profile.name);
								params.set('title', album.title);
								if (album.cover) params.set('cover', album.cover);
								if (album.recordType) params.set('type', album.recordType);
								if (album.releaseDate) params.set('date', album.releaseDate);
								const src = album.source || 'apple';
								return (
									<button
										key={`${src}-${album.id}`}
										type="button"
										onClick={() =>
											navigate(`/album/${src}/${encodeURIComponent(album.id)}?${params.toString()}`)
										}
										className="group text-left p-2.5 rounded-2xl bg-background/50 border border-border/40 hover:border-accent/45 hover:bg-background/80 transition-all"
									>
										<div className="aspect-square rounded-xl overflow-hidden bg-muted mb-2 shadow-md">
											{album.cover ? (
												<img
													src={album.cover}
													alt={album.title}
													className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
													draggable={false}
												/>
											) : (
												<div className="w-full h-full flex items-center justify-center">
													<Disc3 size={28} className="text-muted-foreground" />
												</div>
											)}
										</div>
										<p className="text-xs font-semibold text-foreground truncate">{album.title}</p>
										<p className="text-[11px] text-muted-foreground truncate mt-0.5">
											{album.releaseDate ? album.releaseDate.slice(0, 4) : ''}
											{album.releaseDate && album.recordType ? ' • ' : ''}
											{album.recordType === 'single'
												? 'Сингл'
												: album.recordType === 'ep'
													? 'EP'
													: album.recordType === 'album'
														? 'Альбом'
														: ''}
										</p>
									</button>
								);
							})}
						</div>
					</section>
				)}

				{/* All Tracks with local filter & source tabs */}
				<section className={cn(cardCls, 'p-4 sm:p-5 space-y-3')}>
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
						<h2 className="text-base font-bold text-foreground">
							Все треки ({filteredAllTracks.length})
						</h2>

						<div className="flex items-center gap-2 flex-wrap">
							<div className="relative">
								<Search
									size={13}
									className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
								/>
								<input
									type="text"
									value={trackFilter}
									onChange={e => setTrackFilter(e.target.value)}
									placeholder="Фильтр по названию..."
									className="pl-8 pr-3 py-1.5 text-xs rounded-full bg-background/70 border border-border/60 text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-accent w-48"
								/>
							</div>

							{profile.sources.length > 1 && (
								<div className="flex items-center gap-1">
									<button
										type="button"
										onClick={() => setProviderFilter('all')}
										className={cn(
											'px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors',
											providerFilter === 'all'
												? 'bg-accent text-accent-foreground border-accent'
												: 'bg-background/50 text-muted-foreground border-border/50 hover:text-foreground'
										)}
									>
										Все
									</button>
									{profile.sources.map(src => (
										<button
											key={src}
											type="button"
											onClick={() => setProviderFilter(src)}
											className={cn(
												'px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors',
												providerFilter === src
													? 'bg-accent text-accent-foreground border-accent'
													: 'bg-background/50 text-muted-foreground border-border/50 hover:text-foreground'
											)}
										>
											{getProviderLabel(src)}
										</button>
									))}
								</div>
							)}
						</div>
					</div>

					{filteredAllTracks.length > 0 ? (
						<div className="space-y-0.5">
							{filteredAllTracks.map((track, idx) => renderTrackRow(track, idx, filteredAllTracks))}
						</div>
					) : (
						<p className="text-xs text-muted-foreground text-center py-8">
							По этому фильтру треков не найдено
						</p>
					)}
				</section>

				{/* Related Artists */}
				{profile.relatedArtists.length > 0 && (
					<section className={cn(cardCls, 'p-4 sm:p-5 space-y-3')}>
						<h2 className="text-base font-bold text-foreground">Похожие артисты</h2>
						<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
							{profile.relatedArtists.map(rel => (
								<button
									key={rel.name}
									type="button"
									onClick={() => navigate(`/artist/${encodeURIComponent(rel.name)}`)}
									className="group flex flex-col items-center text-center p-3 rounded-2xl bg-background/50 border border-border/40 hover:border-accent/45 hover:bg-background/80 transition-all"
								>
									<div className="w-20 h-20 rounded-full overflow-hidden bg-muted mb-2.5 shadow-md">
										{rel.picture ? (
											<img
												src={rel.picture}
												alt={rel.name}
												className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
												draggable={false}
											/>
										) : (
											<div className="w-full h-full flex items-center justify-center">
												<Music2 size={24} className="text-muted-foreground" />
											</div>
										)}
									</div>
									<p className="text-xs font-semibold text-foreground truncate w-full">
										{rel.name}
									</p>
									{typeof rel.fans === 'number' && rel.fans > 0 && (
										<p className="text-[11px] text-muted-foreground mt-0.5">
											{formatCompactNumber(rel.fans)} слушателей
										</p>
									)}
								</button>
							))}
						</div>
					</section>
				)}
			</div>
		</div>
	);
}
