import { MiniEqualizer } from '../components/ui/MiniEqualizer';
import {
	getRecentTracks,
	clearRecentTracks,
	subscribeRecentTracks,
	type RecentHistoryTrack,
} from '../lib/recentHistory';
import { cn } from '../lib/utils';
import { usePetStore } from '../store/petStore';
import { useFollowedArtistsStore } from '../store/followedArtistsStore';
import { MadeForYouSection } from '../components/MadeForYouSection';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Music, History, Play, LayoutList, Heart, Users, User } from 'lucide-react';
import usePlayerStore from '../store/playerStore';
import { unisono } from '../unisono';
import { Track } from '../audio/PlayerEngine';
import { UnifiedTrack } from '../../../shared/types';

function getGreeting(): string {
	const hour = new Date().getHours();
	if (hour < 6) return 'Доброй ночи';
	if (hour < 12) return 'Доброе утро';
	if (hour < 18) return 'Добрый день';
	return 'Добрый вечер';
}

// Helper to convert local track (already has URL)
function localTrackToTrack(track: Track): Track {
	return {
		id: track.id,
		title: track.title,
		artist: track.artist,
		album: track.album,
		duration: track.duration,
		url: track.url,
		artwork: track.artwork,
		sources: track.sources,
	};
}

function formatTrackDuration(sec: number): string {
	if (!Number.isFinite(sec) || sec <= 0) return '';
	const mins = Math.floor(sec / 60);
	const rem = Math.floor(sec % 60);
	return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export function HomePage() {
	const {
		enabled: petEnabled,
		firstLaunchDismissed,
		selectionMode: petSelectionMode,
		selectedSpecies,
		setSelectionMode,
		setSpecies,
		dismissFirstLaunch,
	} = usePetStore();
	const playFromList = usePlayerStore(s => s.playFromList);
	const currentTrack = usePlayerStore(s => s.currentTrack);
	const isPlaying = usePlayerStore(s => s.isPlaying);
	const followedArtists = useFollowedArtistsStore(s => s.artists);
	const navigate = useNavigate();
	const [greeting, setGreeting] = useState(getGreeting());
	const [favorites, setFavorites] = useState<UnifiedTrack[]>([]);
	const [playlists, setPlaylists] = useState<
		Array<{ id: string; name: string; coverDataUrl: string | null; autoCovers?: string[] }>
	>([]);
	const [localTracks, setLocalTracks] = useState<Track[]>([]);
	const [recentTracks, setRecentTracks] = useState<RecentHistoryTrack[]>(() => getRecentTracks());

	useEffect(() => {
		setRecentTracks(getRecentTracks());
		return subscribeRecentTracks(() => {
			setRecentTracks(getRecentTracks());
		});
	}, []);

	const handlePlayRecentTrack = useCallback(
		async (index: number) => {
			if (recentTracks.length === 0 || !recentTracks[index]) return;
			const tracksForQueue: Track[] = recentTracks.map(item => ({
				id: item.id,
				title: item.title,
				artist: item.artist,
				album: item.album,
				duration: item.duration,
				url: item.url,
				artwork: item.artwork,
				sources: item.sources,
			}));

			const target = tracksForQueue[index];
			if (!target.url && target.sources && target.sources.length > 0) {
				for (const src of target.sources) {
					if (src.providerId && src.providerTrackId) {
						try {
							const streamUrl = await unisono.providers.getStream(
								src.providerId,
								src.providerTrackId
							);
							if (streamUrl && typeof streamUrl === 'string' && streamUrl.length > 0) {
								tracksForQueue[index] = { ...target, url: streamUrl };
								break;
							}
						} catch {
							// Try next provider source
						}
					}
				}
			}

			await playFromList(tracksForQueue, index);
		},
		[recentTracks, playFromList]
	);

	useEffect(() => {
		const loadHomePageData = async () => {
			try {
				const favoritesData = await unisono.favorites.list();
				setFavorites(favoritesData);
			} catch (e) {
				console.error('Failed to load favorites:', e);
			}

			try {
				const playlistsData = await unisono.playlists.list();
				setPlaylists(playlistsData);
			} catch (e) {
				console.error('Failed to load playlists:', e);
			}

			try {
				const tracksData = await unisono.library.getTracks();
				setLocalTracks(tracksData);
			} catch (e) {
				console.error('Failed to load local tracks:', e);
			}
		};

		loadHomePageData();
		const onLibraryChanged = (): void => {
			void loadHomePageData();
		};
		window.addEventListener('unisono:library:mutated', onLibraryChanged);
		window.addEventListener('unisono:library:synced', onLibraryChanged);
		window.addEventListener('unisono:favorites:changed', onLibraryChanged);
		return () => {
			window.removeEventListener('unisono:library:mutated', onLibraryChanged);
			window.removeEventListener('unisono:library:synced', onLibraryChanged);
			window.removeEventListener('unisono:favorites:changed', onLibraryChanged);
		};
	}, []);

	useEffect(() => {
		const hour = new Date().getHours();
		if (hour < 6) setGreeting('Доброй ночи');
		else if (hour < 12) setGreeting('Доброе утро');
		else if (hour < 18) setGreeting('Добрый день');
		else setGreeting('Добрый вечер');
	}, []);

	// Handler for playing all favorites - delegates stream resolution with full fallback to playFromList
	const handlePlayFavorites = useCallback(async () => {
		if (favorites.length === 0) return;

		const tracksForQueue: Track[] = favorites.map(t => ({
			id: t.id,
			title: t.title,
			artist: t.artists.join(', '),
			album: t.album,
			duration: t.duration,
			url: '',
			artwork: t.cover,
			sources: t.sources,
		}));

		await playFromList(tracksForQueue, 0);
	}, [favorites, playFromList]);

	// Handler for playing a playlist - delegates stream resolution with full fallback to playFromList
	const handlePlayPlaylist = useCallback(
		async (tracks: UnifiedTrack[]) => {
			if (tracks.length === 0) return;

			const tracksForQueue: Track[] = tracks.map(t => ({
				id: t.id,
				title: t.title,
				artist: t.artists.join(', '),
				album: t.album,
				duration: t.duration,
				url: '',
				artwork: t.cover,
				sources: t.sources,
			}));

			await playFromList(tracksForQueue, 0);
		},
		[playFromList]
	);

	// Handler for navigating to playlist page
	const handleNavigateToPlaylist = useCallback(
		(playlistId: string) => {
			navigate(`/playlist/${playlistId}`);
		},
		[navigate]
	);

	const quickAccessItems = useMemo(() => {
		const items: {
			id: string;
			title: string;
			description: string;
			cover?: string;
			coverGrid?: string[];
			onClick: () => void | Promise<void>;
			playOnClick?: () => void | Promise<void>;
		}[] = [];

		// Favorites (Избранное) - only if there are favorites
		if (favorites.length > 0) {
			items.push({
				id: 'favorites',
				title: 'Избранное',
				description: `${favorites.length} треков`,
				// Use actual cover from first favorite
				cover: favorites[0]?.sources ? favorites[0]?.cover : favorites[0]?.cover,
				onClick: () => handlePlayFavorites(),
				playOnClick: handlePlayFavorites,
			});
		}

		// Recent playlists (up to 3) - exclude system playlists
		playlists
			.filter(p => p.id !== 'favorites')
			.slice(0, 3)
			.forEach(pl => {
				items.push({
					id: `playlist-${pl.id}`,
					title: pl.name,
					description: 'Плейлист',
					cover: pl.coverDataUrl ?? pl.autoCovers?.[0] ?? undefined,
					coverGrid:
						!pl.coverDataUrl && (pl.autoCovers?.length ?? 0) >= 4
							? pl.autoCovers!.slice(0, 4)
							: undefined,
					onClick: () => handleNavigateToPlaylist(pl.id),
					playOnClick: async () => {
						try {
							const tracks = await unisono.playlists.getTracks(pl.id);
							await handlePlayPlaylist(tracks);
						} catch (e) {
							console.error('Failed to play playlist:', e);
						}
					},
				});
			});

		// Fill remaining with local tracks (max 6 items total in quick access)
		const remaining = 6 - items.length;
		for (let i = 0; i < remaining; i++) {
			const localTrack = localTracks[i];
			if (localTrack) {
				items.push({
					id: `local-${localTrack.id}`,
					title: localTrack.title,
					description: localTrack.artist || 'Unknown',
					cover: localTrack.artwork,
					onClick: () => {
						playFromList([localTrackToTrack(localTrack)], 0);
					},
				});
			}
		}

		return items;
	}, [
		favorites,
		playlists,
		localTracks,
		handlePlayFavorites,
		handlePlayPlaylist,
		handleNavigateToPlaylist,
		playFromList,
	]);

	return (
		<div className="flex-1 overflow-y-auto p-4 pt-0">
			{petEnabled && !firstLaunchDismissed && (
				<div className="mb-6 rounded-2xl border border-accent/40 bg-card/85 backdrop-blur-md p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
					<div>
						<div className="text-xs font-semibold uppercase tracking-wider text-accent mb-1">
							Новый компаньон в Unisono
						</div>
						<h2 className="text-base font-bold text-foreground">
							Выбери своего пиксельного питомца
						</h2>
						<p className="text-xs text-muted-foreground mt-0.5">
							Гуляет по окну, мурчит от поглаживания и помогает управлять треками
						</p>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						<button
							type="button"
							onClick={() => {
								setSelectionMode('auto');
								dismissFirstLaunch();
							}}
							className={cn(
								'px-3 py-1.5 rounded-xl text-xs font-medium transition-colors',
								petSelectionMode === 'auto'
									? 'bg-accent text-accent-foreground'
									: 'bg-muted/60 text-foreground hover:bg-muted'
							)}
						>
							Пусть питомец сам выберет меня
						</button>
						{(
							[
								{ id: 'uni', label: 'Уни' },
								{ id: 'cat', label: 'Котик' },
								{ id: 'amur', label: 'Амурчек' },
								{ id: 'knopa', label: 'Кнопка' },
								{ id: 'bunny', label: 'Зайчик' },
								{ id: 'dog', label: 'Собачка' },
								{ id: 'spider', label: 'Паучок' },
							] as const
						).map(item => (
							<button
								key={item.id}
								type="button"
								onClick={() => {
									setSelectionMode('manual');
									setSpecies(item.id);
									dismissFirstLaunch();
								}}
								className={cn(
									'px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-colors',
									petSelectionMode === 'manual' && selectedSpecies === item.id
										? 'border-accent bg-accent/20 text-foreground'
										: 'border-border/60 bg-background/40 text-muted-foreground hover:text-foreground'
								)}
							>
								{item.label}
							</button>
						))}
						<button
							type="button"
							onClick={dismissFirstLaunch}
							className="px-2.5 py-1.5 rounded-xl text-xs text-muted-foreground hover:text-foreground"
						>
							Скрыть
						</button>
					</div>
				</div>
			)}
			<div className="max-w-4xl mx-auto">
				{/* Header with greeting */}
				<div className="mb-6">
					<h1 className="text-2xl font-bold text-foreground mb-2">{greeting}!</h1>
					<p className="text-muted-foreground text-sm">Предлагаем быстрый доступ</p>
				</div>

				{/* Quick Access Grid */}
				<div className="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
					{quickAccessItems.map(item => (
						<div
							key={item.id}
							onClick={() => item.onClick?.()}
							className="bg-card border border-border rounded-lg p-4 hover:shadow-lg transition-all duration-200 text-left relative cursor-pointer"
						>
							{/* Cover with play button overlay */}
							<div className="aspect-square bg-muted rounded-md overflow-hidden mb-3 relative">
								{item.coverGrid && item.coverGrid.length >= 4 ? (
									<div className="w-full h-full grid grid-cols-2 grid-rows-2">
										{item.coverGrid.map((src, cIdx) => (
											<img
												key={cIdx}
												src={src}
												alt=""
												className="w-full h-full object-cover"
												draggable={false}
											/>
										))}
									</div>
								) : item.cover ? (
									<img
										src={item.cover}
										alt={item.title}
										className="w-full h-full object-cover"
										draggable={false}
									/>
								) : (
									<Music size={24} className="mx-auto text-muted-foreground opacity-50" />
								)}
								{/* Play button overlay on cover */}
								<button
									onClick={e => {
										e.stopPropagation();
										e.preventDefault();
										item.playOnClick?.();
									}}
									className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 hover:opacity-100 transition-opacity duration-200"
									aria-label={`Play ${item.title}`}
									title={`Play ${item.title}`}
								>
									<Play size={32} className="text-white" />
								</button>
							</div>
							<div className="text-left">
								<p className="text-sm font-medium text-foreground truncate">{item.title}</p>
								<p className="text-xs text-muted-foreground truncate">{item.description}</p>
							</div>
						</div>
					))}
				</div>

				{/* Followed Artists Shelf (Direct links to Artist profiles) */}
				{followedArtists.length > 0 && (
					<section className="mb-7">
						<div className="flex items-center justify-between gap-2 mb-3">
							<h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
								<Users size={19} className="text-accent" />
								<span>Ваши подписки</span>
							</h2>
							<span className="text-xs text-muted-foreground">
								{followedArtists.length} исполнит.
							</span>
						</div>
						<div className="flex items-center gap-3 overflow-x-auto pb-2">
							{followedArtists.map(artist => (
								<button
									key={artist.id}
									type="button"
									onClick={() => navigate(`/artist/${encodeURIComponent(artist.name)}`)}
									className="group shrink-0 w-28 p-2.5 rounded-2xl border border-border/70 bg-card/70 hover:bg-card hover:border-accent/50 transition-all text-center flex flex-col items-center gap-2"
								>
									<div className="w-16 h-16 rounded-full overflow-hidden bg-muted border border-white/15 shadow-md flex items-center justify-center group-hover:scale-105 transition-transform">
										{artist.picture ? (
											<img
												src={artist.picture}
												alt={artist.name}
												className="w-full h-full object-cover"
												draggable={false}
											/>
										) : (
											<User size={22} className="text-muted-foreground" />
										)}
									</div>
									<span className="text-xs font-semibold text-foreground group-hover:text-accent truncate w-full transition-colors">
										{artist.name}
									</span>
								</button>
							))}
						</div>
					</section>
				)}

				{/* Made For You ("Собрано для вас") */}
				<MadeForYouSection recentTracks={recentTracks} favorites={favorites} />

				{/* Recently Played Section */}
				<div className="mb-6">
					<div className="flex items-center justify-between gap-2 mb-3">
						<h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
							<History size={20} />
							<span>Недавно прослушанные</span>
						</h2>
						{recentTracks.length > 0 && (
							<button
								type="button"
								onClick={() => clearRecentTracks()}
								className="text-xs text-muted-foreground hover:text-foreground transition-colors"
							>
								Очистить
							</button>
						)}
					</div>
					{recentTracks.length > 0 ? (
						<div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
							{recentTracks.slice(0, 10).map((item, idx) => (
								<button
									key={`${item.id}-${item.playedAt}`}
									type="button"
									onClick={() => void handlePlayRecentTrack(idx)}
									style={{ animationDelay: `${idx * 35}ms` }}
									className="group unisono-stagger-item unisono-card-lift w-full flex items-center gap-3 p-2.5 rounded-lg border border-border bg-card/60 hover:bg-muted/40 text-left"
								>
									<div className="relative w-11 h-11 rounded-md overflow-hidden bg-muted flex-shrink-0">
										{item.artwork ? (
											<img
												src={item.artwork}
												alt={item.title}
												className="w-full h-full object-cover"
												draggable={false}
											/>
										) : (
											<div className="w-full h-full flex items-center justify-center">
												<Music size={16} className="text-muted-foreground" />
											</div>
										)}
										{currentTrack?.id === item.id ? (
											<div className="absolute inset-0 bg-black/55 flex items-center justify-center">
												<MiniEqualizer playing={isPlaying} />
											</div>
										) : (
											<div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
												<Play size={16} className="text-white fill-white" />
											</div>
										)}
									</div>
									<div className="flex-1 min-w-0">
										<p className="text-sm font-medium text-foreground truncate">{item.title}</p>
										<p className="text-xs text-muted-foreground truncate">{item.artist}</p>
									</div>
									{item.duration > 0 && (
										<span className="text-xs text-muted-foreground tabular-nums pr-1">
											{formatTrackDuration(item.duration)}
										</span>
									)}
								</button>
							))}
						</div>
					) : (
						<div className="text-center py-8 text-muted-foreground">
							<p>История пока пуста</p>
						</div>
					)}
				</div>

				{/* Library Section */}
				<div>
					<h2 className="text-lg font-semibold text-foreground mb-3 flex items-center gap-2">
						<LayoutList size={20} />
						<span>В вашей библиотеке</span>
					</h2>

					{playlists.length > 0 ? (
						<div className="space-y-2">
							{playlists.map(pl => (
								<div
									key={pl.id}
									onClick={() => handleNavigateToPlaylist(pl.id)}
									className="unisono-card-lift w-full flex items-center gap-3 p-3 rounded-lg border border-border hover:bg-muted/30 cursor-pointer"
								>
									<div className="w-12 h-12 rounded-md overflow-hidden bg-muted flex-shrink-0">
										{pl.coverDataUrl ? (
											<img
												src={pl.coverDataUrl}
												alt={pl.name}
												className="w-full h-full object-cover"
												draggable={false}
											/>
										) : pl.autoCovers && pl.autoCovers.length >= 4 ? (
											<div className="w-full h-full grid grid-cols-2 grid-rows-2">
												{pl.autoCovers.slice(0, 4).map((src, cIdx) => (
													<img
														key={cIdx}
														src={src}
														alt=""
														className="w-full h-full object-cover"
														draggable={false}
													/>
												))}
											</div>
										) : pl.autoCovers && pl.autoCovers[0] ? (
											<img
												src={pl.autoCovers[0]}
												alt={pl.name}
												className="w-full h-full object-cover"
												draggable={false}
											/>
										) : pl.id.toLowerCase().includes('fav') ||
										  pl.name.trim().toLowerCase() === 'избранное' ||
										  pl.name.trim().toLowerCase() === 'favorites' ? (
											<div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-accent/35 via-accent/20 to-accent/10 text-accent">
												<Heart size={20} className="fill-current" />
											</div>
										) : (
											<div className="w-full h-full flex items-center justify-center">
												<Music size={16} className="text-muted-foreground" />
											</div>
										)}
									</div>
									<div className="flex-1 min-w-0">
										<p className="text-sm font-medium text-foreground truncate">{pl.name}</p>
										<p className="text-xs text-muted-foreground">Плейлист</p>
									</div>
									<div className="flex items-center gap-2">
										{/* Play button */}
										<button
											onClick={e => {
												e.stopPropagation();
												e.preventDefault();
												(async () => {
													try {
														const tracks = await unisono.playlists.getTracks(pl.id);
														await handlePlayPlaylist(tracks);
													} catch (e) {
														console.error('Failed to play playlist:', e);
													}
												})();
											}}
											className="p-1.5 rounded-full hover:bg-muted transition-colors text-muted-foreground hover:text-accent"
											aria-label={`Play ${pl.name}`}
											title={`Play ${pl.name}`}
										>
											<Play size={16} />
										</button>
									</div>
								</div>
							))}
						</div>
					) : (
						<div className="text-center py-8 text-muted-foreground">
							<p>Пока нет созданных плейлистов</p>
						</div>
					)}

					{/* Local folders */}
					{localTracks.length > 0 && (
						<div className="mt-6">
							<h3 className="text-sm font-medium text-foreground mb-2">Локальные файлы</h3>
							<p className="text-xs text-muted-foreground mb-3">
								{localTracks.length} треков в библиотеке
							</p>
						</div>
					)}
				</div>
			</div>
		</div>
	);
}
