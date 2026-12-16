import React, { useCallback, useMemo, useState } from 'react';
import {
	Sparkles,
	Play,
	Loader2,
	Music,
	X,
	RefreshCw,
	FolderPlus,
	Check,
	Compass,
	Repeat,
	HeartHandshake,
	Radio,
} from 'lucide-react';
import { useFollowedArtistsStore } from '../store/followedArtistsStore';
import { useListeningStatsStore } from '../store/listeningStatsStore';
import {
	useBlacklistStore,
	isArtistBlacklisted,
	isTrackBlacklisted,
} from '../store/blacklistStore';
import usePlayerStore, { type Track } from '../store/playerStore';
import { useLibraryStore } from '../store/libraryStore';
import type { RecentHistoryTrack } from '../lib/recentHistory';
import { unisono } from '../unisono';
import type { UnifiedTrack } from '../../../shared/types';
import { cn } from '../lib/utils';

interface MadeForYouMixDef {
	id: 'daily-follows' | 'vibe-flow' | 'discover' | 'on-repeat';
	title: string;
	badge: string;
	subtitle: string;
	gradient: string;
	accentText: string;
	covers: string[];
	seedArtists: string[];
	localPool: Track[];
	Icon: React.ComponentType<{ size?: string | number; className?: string }>;
}

function unifiedToPlayerTrack(u: UnifiedTrack): Track {
	return {
		id: u.id,
		title: u.title,
		artist: u.artists.join(', '),
		album: u.album,
		duration: u.duration,
		url: '',
		artwork: u.cover,
		sources: u.sources,
	};
}

function playerTrackToUnified(t: Track): UnifiedTrack {
	const firstProvider = t.sources?.[0]?.providerId;
	const providerId: UnifiedTrack['providerId'] =
		firstProvider === 'ytmusic' ||
		firstProvider === 'deezer' ||
		firstProvider === 'soundcloud' ||
		firstProvider === 'local'
			? firstProvider
			: 'ytmusic';
	return {
		id: t.id,
		providerId,
		title: t.title,
		artists: [t.artist],
		album: t.album,
		duration: t.duration,
		cover: t.artwork,
		sources: t.sources || [],
	};
}

function dedupeTracks(list: Track[]): Track[] {
	const seen = new Set<string>();
	const out: Track[] = [];
	for (const t of list) {
		const norm = `${(t.artist || '').toLowerCase().trim()}|${(t.title || '').toLowerCase().trim()}`;
		if (!t.title || seen.has(t.id) || seen.has(norm)) continue;
		seen.add(t.id);
		seen.add(norm);
		out.push(t);
	}
	return out;
}

function formatMixDuration(sec: number): string {
	if (!Number.isFinite(sec) || sec <= 0) return '';
	const m = Math.floor(sec / 60);
	const s = Math.floor(sec % 60);
	return `${m}:${s.toString().padStart(2, '0')}`;
}

export function MadeForYouSection({
	recentTracks,
	favorites,
}: {
	recentTracks: RecentHistoryTrack[];
	favorites: UnifiedTrack[];
}): React.ReactElement | null {
	const followedArtists = useFollowedArtistsStore(s => s.artists);
	const statsEvents = useListeningStatsStore(s => s.events);
	const blacklistedArtists = useBlacklistStore(s => s.artists);
	const blacklistedTracks = useBlacklistStore(s => s.tracks);
	const playFromList = usePlayerStore(s => s.playFromList);
	const loadPlaylists = useLibraryStore(s => s.loadPlaylists);

	const [cachedMixTracks, setCachedMixTracks] = useState<Record<string, Track[]>>({});
	const [loadingMixId, setLoadingMixId] = useState<string | null>(null);
	const [openMixId, setOpenMixId] = useState<string | null>(null);
	const [savingMixId, setSavingMixId] = useState<string | null>(null);
	const [savedMixId, setSavedMixId] = useState<string | null>(null);

	// Derive top artists & most-replayed tracks from listening stats + recent history + favorites + follows
	const tasteSignals = useMemo(() => {
		const blacklistState = { artists: blacklistedArtists, tracks: blacklistedTracks };
		const artistCounts = new Map<string, { name: string; score: number; cover?: string }>();
		const bumpArtist = (raw: string, weight: number, cover?: string): void => {
			const clean = raw.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
			if (!clean || clean.toLowerCase() === 'unknown artist') return;
			if (isArtistBlacklisted(clean, blacklistState)) return;
			const key = clean.toLowerCase();
			const prev = artistCounts.get(key);
			if (prev) {
				prev.score += weight;
				if (!prev.cover && cover) prev.cover = cover;
			} else {
				artistCounts.set(key, { name: clean, score: weight, cover });
			}
		};

		for (const fa of followedArtists) {
			bumpArtist(fa.name, 8, fa.picture);
		}
		for (const ev of statsEvents.slice(0, 400)) {
			bumpArtist(ev.artist, 2, ev.artwork);
		}
		for (const r of recentTracks.slice(0, 40)) {
			bumpArtist(r.artist, 1.5, r.artwork);
		}
		for (const fav of favorites.slice(0, 40)) {
			if (fav.artists?.[0]) bumpArtist(fav.artists[0], 3, fav.cover);
		}

		const rankedArtists = [...artistCounts.values()].sort((a, b) => b.score - a.score);

		// On Repeat tracks from listening stats
		const playCounts = new Map<string, { count: number; track: Track }>();
		for (const ev of statsEvents) {
			const prev = playCounts.get(ev.trackId);
			if (prev) {
				prev.count += 1;
			} else {
				playCounts.set(ev.trackId, {
					count: 1,
					track: {
						id: ev.trackId,
						title: ev.title,
						artist: ev.artist,
						duration: ev.durationSec,
						url: '',
						artwork: ev.artwork,
						sources: ev.sources,
					},
				});
			}
		}
		const repeatTracks = [...playCounts.values()]
			.sort((a, b) => b.count - a.count)
			.map(x => x.track)
			.filter(t => !isTrackBlacklisted(t, blacklistState))
			.slice(0, 20);

		const recentAsTracks: Track[] = recentTracks
			.map(r => ({
				id: r.id,
				title: r.title,
				artist: r.artist,
				album: r.album,
				duration: r.duration,
				url: r.url,
				artwork: r.artwork,
				sources: r.sources,
			}))
			.filter(t => !isTrackBlacklisted(t, blacklistState));

		const favAsTracks: Track[] = favorites
			.map(unifiedToPlayerTrack)
			.filter(t => !isTrackBlacklisted(t, blacklistState));

		return {
			rankedArtists,
			repeatTracks,
			recentAsTracks,
			favAsTracks,
		};
	}, [
		followedArtists,
		statsEvents,
		recentTracks,
		favorites,
		blacklistedArtists,
		blacklistedTracks,
	]);

	const mixes = useMemo<MadeForYouMixDef[]>(() => {
		const { rankedArtists, repeatTracks, recentAsTracks, favAsTracks } = tasteSignals;
		const hasAnyTaste =
			followedArtists.length > 0 ||
			rankedArtists.length > 0 ||
			recentAsTracks.length > 0 ||
			favAsTracks.length > 0;
		if (!hasAnyTaste) return [];

		const followNames = followedArtists.map(a => a.name);
		const topNames = rankedArtists.map(a => a.name);
		const pickNames = (primary: string[], fallback: string[]): string[] => {
			const merged = [...new Set([...primary, ...fallback])].slice(0, 5);
			return merged;
		};

		const mix1Artists = pickNames(followNames, topNames);
		const mix2Artists = pickNames(topNames.slice(1, 5), topNames);
		const discoverArtists = pickNames(
			[...followNames.slice(0, 2), ...topNames.slice(0, 4)],
			topNames
		);

		const collectCovers = (tracks: Track[], extra: Array<string | undefined> = []): string[] => {
			const urls = [...extra, ...tracks.map(t => t.artwork)].filter((u): u is string =>
				Boolean(u && u.trim().length > 0)
			);
			return [...new Set(urls)].slice(0, 4);
		};

		const formatSub = (names: string[], fallback: string): string => {
			if (names.length === 0) return fallback;
			if (names.length <= 2) return `${names.join(', ')} и похожие`;
			return `${names.slice(0, 3).join(', ')} и другие`;
		};

		const localMix1 = dedupeTracks([...favAsTracks, ...recentAsTracks]).slice(0, 18);
		const localRepeat = dedupeTracks([...repeatTracks, ...recentAsTracks, ...favAsTracks]).slice(
			0,
			20
		);

		return [
			{
				id: 'daily-follows',
				title: 'Микс дня #1',
				badge: followedArtists.length > 0 ? 'Подписки' : 'Для вас',
				subtitle: formatSub(mix1Artists, 'Ваши подписки и любимые артисты'),
				gradient: 'from-violet-600/80 via-fuchsia-600/65 to-indigo-900/90',
				accentText: 'text-fuchsia-200',
				covers: collectCovers(
					localMix1,
					followedArtists.map(a => a.picture)
				),
				seedArtists: mix1Artists.slice(0, 4),
				localPool: localMix1,
				Icon: HeartHandshake,
			},
			{
				id: 'vibe-flow',
				title: 'Вайб-поток',
				badge: 'Похожие',
				subtitle: formatSub(mix2Artists, 'Свежие треки в вашем настроении'),
				gradient: 'from-cyan-600/80 via-sky-600/65 to-slate-900/90',
				accentText: 'text-cyan-200',
				covers: collectCovers(
					recentAsTracks.slice(0, 8),
					rankedArtists.map(a => a.cover)
				),
				seedArtists: mix2Artists.slice(0, 3),
				localPool: dedupeTracks([...recentAsTracks.slice(0, 10), ...favAsTracks.slice(0, 8)]),
				Icon: Radio,
			},
			{
				id: 'discover',
				title: 'Открытия для вас',
				badge: 'Новое',
				subtitle:
					discoverArtists.length > 0
						? `Похоже на ${discoverArtists.slice(0, 2).join(' и ')}`
						: 'Новые треки по вашим вкусам',
				gradient: 'from-emerald-600/80 via-teal-600/65 to-zinc-900/90',
				accentText: 'text-emerald-200',
				covers: collectCovers(
					[...favAsTracks.slice(2, 6), ...recentAsTracks.slice(2, 6)],
					rankedArtists.slice(1).map(a => a.cover)
				),
				seedArtists: discoverArtists.slice(0, 3),
				localPool: [],
				Icon: Compass,
			},
			{
				id: 'on-repeat',
				title: 'На повторе',
				badge: 'Хиты',
				subtitle:
					localRepeat.length > 0
						? `${localRepeat.length} треков, к которым вы возвращаетесь`
						: 'Ваши самые частые прослушивания',
				gradient: 'from-amber-600/80 via-rose-600/65 to-neutral-900/90',
				accentText: 'text-amber-200',
				covers: collectCovers(localRepeat),
				seedArtists: topNames.slice(0, 3),
				localPool: localRepeat,
				Icon: Repeat,
			},
		];
	}, [tasteSignals, followedArtists]);

	const buildMixTracks = useCallback(
		async (mix: MadeForYouMixDef, forceRefresh = false): Promise<Track[]> => {
			if (!forceRefresh && cachedMixTracks[mix.id] && cachedMixTracks[mix.id].length > 0) {
				return cachedMixTracks[mix.id];
			}

			setLoadingMixId(mix.id);
			try {
				let gathered: Track[] = [];

				if (mix.id === 'on-repeat') {
					gathered = [...mix.localPool];
				} else if (mix.id === 'daily-follows') {
					// Fetch top tracks from followed & top artists + blend with favorites
					const artistQueries = mix.seedArtists.slice(0, 4);
					const fetched = await Promise.allSettled(
						artistQueries.map(artist => unisono.providers.searchAll(artist))
					);
					const fresh: Track[] = [];
					for (const res of fetched) {
						if (res.status === 'fulfilled') {
							fresh.push(...res.value.slice(0, 4).map(unifiedToPlayerTrack));
						}
					}
					gathered = dedupeTracks([...fresh, ...mix.localPool]).slice(0, 24);
				} else {
					// 'vibe-flow' & 'discover': pull real related tracks from user's seed tracks + artist queries
					const knownIds = new Set([...recentTracks.map(r => r.id), ...favorites.map(f => f.id)]);
					const seedTrack = [...recentTracks, ...favorites.map(unifiedToPlayerTrack)].find(t =>
						t.sources?.some(
							s =>
								(s.providerId === 'ytmusic' || s.providerId === 'soundcloud') &&
								(s.trackId || s.providerTrackId)
						)
					);

					const relatedBucket: Track[] = [];
					if (seedTrack) {
						const src = seedTrack.sources?.find(
							s =>
								(s.providerId === 'ytmusic' || s.providerId === 'soundcloud') &&
								(s.trackId || s.providerTrackId)
						);
						const sid = src?.trackId || src?.providerTrackId;
						if (src?.providerId && sid) {
							try {
								const rel = await unisono.providers.getRelated(src.providerId, sid);
								relatedBucket.push(...rel.map(unifiedToPlayerTrack));
							} catch {
								// Fallback to artist search below
							}
						}
					}

					if (relatedBucket.length < 10 && mix.seedArtists.length > 0) {
						const searchRes = await Promise.allSettled(
							mix.seedArtists.slice(0, 3).map(a => unisono.providers.searchAll(a))
						);
						for (const res of searchRes) {
							if (res.status === 'fulfilled') {
								relatedBucket.push(...res.value.slice(0, 6).map(unifiedToPlayerTrack));
							}
						}
					}

					const pool =
						mix.id === 'discover'
							? relatedBucket.filter(t => !knownIds.has(t.id))
							: [...relatedBucket, ...mix.localPool];

					gathered = dedupeTracks(
						pool.length >= 4 ? pool : [...relatedBucket, ...mix.localPool]
					).slice(0, 24);
				}

				// Filter out any blacklisted tracks/artists before caching
				const blState = useBlacklistStore.getState();
				gathered = gathered.filter(t => !isTrackBlacklisted(t, blState));

				// Light shuffle for freshness (except On Repeat which stays ranked)
				if (mix.id !== 'on-repeat' && gathered.length > 2) {
					for (let i = gathered.length - 1; i > 0; i--) {
						const j = Math.floor(Math.random() * (i + 1));
						[gathered[i], gathered[j]] = [gathered[j], gathered[i]];
					}
				}

				setCachedMixTracks(prev => ({ ...prev, [mix.id]: gathered }));
				return gathered;
			} finally {
				setLoadingMixId(null);
			}
		},
		[cachedMixTracks, recentTracks, favorites]
	);

	const handlePlayMix = async (mix: MadeForYouMixDef, startIndex = 0): Promise<void> => {
		const tracks = await buildMixTracks(mix);
		if (tracks.length === 0) return;

		const queue = [...tracks];
		const target = queue[startIndex];
		if (target && !target.url && target.sources && target.sources.length > 0) {
			for (const src of target.sources) {
				const sid = src.trackId || src.providerTrackId;
				if (src.providerId && sid) {
					try {
						const url = await unisono.providers.getStream(src.providerId, sid);
						if (url) {
							queue[startIndex] = { ...target, url };
							break;
						}
					} catch {
						// try next source
					}
				}
			}
		}

		await playFromList(queue, startIndex);
	};

	const handleOpenMix = async (mix: MadeForYouMixDef): Promise<void> => {
		setOpenMixId(mix.id);
		await buildMixTracks(mix);
	};

	const handleSaveAsPlaylist = async (mix: MadeForYouMixDef): Promise<void> => {
		const tracks = cachedMixTracks[mix.id];
		if (!tracks || tracks.length === 0) return;
		setSavingMixId(mix.id);
		try {
			const created = await unisono.playlists.create(`${mix.title} (${mix.badge})`);
			for (const t of tracks.slice(0, 20)) {
				await unisono.playlists.addTrack(created.id, playerTrackToUnified(t));
			}
			await loadPlaylists();
			setSavedMixId(mix.id);
			window.setTimeout(() => setSavedMixId(null), 2200);
		} catch (err) {
			console.error('[MadeForYou] Failed to save playlist:', err);
		} finally {
			setSavingMixId(null);
		}
	};

	if (mixes.length === 0) return null;

	const activeModalMix = mixes.find(m => m.id === openMixId) ?? null;
	const activeModalTracks = activeModalMix ? (cachedMixTracks[activeModalMix.id] ?? []) : [];

	return (
		<section className="mb-7">
			<div className="flex items-center justify-between gap-2 mb-3">
				<h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
					<Sparkles size={19} className="text-accent" />
					<span>Собрано для вас</span>
				</h2>
				<span className="text-[11px] text-muted-foreground">
					На основе подписок, истории и похожих артистов
				</span>
			</div>

			<div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
				{mixes.map(mix => {
					const isBusy = loadingMixId === mix.id;
					const Icon = mix.Icon;
					return (
						<div
							key={mix.id}
							onClick={() => void handleOpenMix(mix)}
							role="button"
							tabIndex={0}
							onKeyDown={e => {
								if (e.key === 'Enter' || e.key === ' ') {
									e.preventDefault();
									void handleOpenMix(mix);
								}
							}}
							className="group unisono-card-lift rounded-2xl border border-border/75 bg-card/80 backdrop-blur-md p-3 hover:border-accent/50 transition-all cursor-pointer flex flex-col justify-between"
						>
							<div
								className={cn(
									'relative aspect-square rounded-xl overflow-hidden mb-3 bg-gradient-to-br shadow-md',
									mix.gradient
								)}
							>
								{/* 2x2 Cover Mosaic or single cover */}
								{mix.covers.length >= 4 ? (
									<div className="grid grid-cols-2 grid-rows-2 w-full h-full opacity-80 group-hover:scale-105 transition-transform duration-300">
										{mix.covers.slice(0, 4).map((src, i) => (
											<img
												key={i}
												src={src}
												alt=""
												className="w-full h-full object-cover"
												draggable={false}
											/>
										))}
									</div>
								) : mix.covers.length > 0 ? (
									<img
										src={mix.covers[0]}
										alt=""
										className="w-full h-full object-cover opacity-75 group-hover:scale-105 transition-transform duration-300"
										draggable={false}
									/>
								) : (
									<div className="w-full h-full flex items-center justify-center">
										<Icon size={40} className="text-white/60" />
									</div>
								)}

								<div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />

								<span
									className={cn(
										'absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-black/55 backdrop-blur-md border border-white/15',
										mix.accentText
									)}
								>
									<Icon size={10} />
									<span>{mix.badge}</span>
								</span>

								<div className="absolute bottom-2.5 left-2.5 right-12">
									<div className="text-sm font-black text-white leading-tight drop-shadow">
										{mix.title}
									</div>
								</div>

								<button
									type="button"
									onClick={e => {
										e.stopPropagation();
										void handlePlayMix(mix, 0);
									}}
									disabled={isBusy}
									className="absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full bg-accent text-accent-foreground shadow-xl flex items-center justify-center opacity-95 group-hover:scale-110 active:scale-95 transition-transform"
									title={`Слушать ${mix.title}`}
									aria-label={`Слушать ${mix.title}`}
								>
									{isBusy ? (
										<Loader2 size={15} className="animate-spin" />
									) : (
										<Play size={15} fill="currentColor" className="translate-x-0.5" />
									)}
								</button>
							</div>

							<p className="text-xs text-muted-foreground line-clamp-2 leading-snug">
								{mix.subtitle}
							</p>
						</div>
					);
				})}
			</div>

			{/* Mix Tracklist Preview Modal */}
			{activeModalMix && (
				<div
					className="fixed inset-0 z-[9970] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
					onClick={() => setOpenMixId(null)}
				>
					<div
						className="w-full max-w-xl max-h-[82vh] flex flex-col rounded-3xl border border-border/80 bg-card/95 backdrop-blur-2xl shadow-2xl overflow-hidden"
						onClick={e => e.stopPropagation()}
					>
						<div
							className={cn(
								'p-5 bg-gradient-to-br flex items-center justify-between gap-4 border-b border-white/10',
								activeModalMix.gradient
							)}
						>
							<div className="min-w-0">
								<span className="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-black/45 text-white/90 mb-1.5">
									Собрано для вас • {activeModalMix.badge}
								</span>
								<h3 className="text-xl font-black text-white truncate">{activeModalMix.title}</h3>
								<p className="text-xs text-white/80 truncate mt-0.5">{activeModalMix.subtitle}</p>
							</div>
							<button
								type="button"
								onClick={() => setOpenMixId(null)}
								className="p-2 rounded-full bg-black/35 text-white/80 hover:text-white hover:bg-black/55 transition-colors shrink-0"
								aria-label="Закрыть"
							>
								<X size={16} />
							</button>
						</div>

						<div className="px-5 py-3 border-b border-border/50 flex items-center justify-between gap-2 flex-wrap">
							<div className="flex items-center gap-2">
								<button
									type="button"
									disabled={loadingMixId === activeModalMix.id || activeModalTracks.length === 0}
									onClick={() => void handlePlayMix(activeModalMix, 0)}
									className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-accent text-accent-foreground text-xs font-bold hover:opacity-90 disabled:opacity-45"
								>
									<Play size={13} fill="currentColor" />
									<span>Слушать всё</span>
								</button>
								<button
									type="button"
									disabled={savingMixId === activeModalMix.id || activeModalTracks.length === 0}
									onClick={() => void handleSaveAsPlaylist(activeModalMix)}
									className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-muted/60 border border-border/60 text-xs font-medium text-foreground hover:border-accent/50 disabled:opacity-45"
								>
									{savedMixId === activeModalMix.id ? (
										<>
											<Check size={13} className="text-emerald-400" />
											<span>Сохранено</span>
										</>
									) : (
										<>
											<FolderPlus size={13} />
											<span>В плейлисты</span>
										</>
									)}
								</button>
							</div>

							<button
								type="button"
								disabled={loadingMixId === activeModalMix.id}
								onClick={() => void buildMixTracks(activeModalMix, true)}
								className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-background/70 border border-border/60 text-xs text-muted-foreground hover:text-foreground transition-colors"
							>
								<RefreshCw
									size={12}
									className={cn(loadingMixId === activeModalMix.id && 'animate-spin')}
								/>
								<span>Обновить микс</span>
							</button>
						</div>

						<div className="flex-1 overflow-y-auto p-3 space-y-1">
							{loadingMixId === activeModalMix.id && activeModalTracks.length === 0 ? (
								<div className="flex flex-col items-center justify-center py-14 text-muted-foreground gap-2">
									<Loader2 size={24} className="animate-spin text-accent" />
									<span className="text-xs">Собираем персональный микс...</span>
								</div>
							) : activeModalTracks.length === 0 ? (
								<div className="text-center py-12 text-xs text-muted-foreground">
									Послушай ещё пару треков или подпишись на любимых артистов — микс сразу
									наполнится!
								</div>
							) : (
								activeModalTracks.map((track, idx) => (
									<button
										key={`${track.id}-${idx}`}
										type="button"
										onClick={() => void handlePlayMix(activeModalMix, idx)}
										className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-muted/50 transition-colors text-left group"
									>
										<span className="w-5 text-center text-[11px] text-muted-foreground tabular-nums">
											{idx + 1}
										</span>
										<div className="relative w-10 h-10 rounded-lg overflow-hidden bg-muted shrink-0">
											{track.artwork ? (
												<img src={track.artwork} alt="" className="w-full h-full object-cover" />
											) : (
												<div className="w-full h-full flex items-center justify-center">
													<Music size={14} className="text-muted-foreground" />
												</div>
											)}
											<div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
												<Play size={14} className="text-white fill-white" />
											</div>
										</div>
										<div className="min-w-0 flex-1">
											<p className="text-sm font-medium text-foreground truncate">{track.title}</p>
											<p className="text-xs text-muted-foreground truncate">{track.artist}</p>
										</div>
										{track.duration > 0 && (
											<span className="text-[11px] text-muted-foreground tabular-nums pr-1">
												{formatMixDuration(track.duration)}
											</span>
										)}
									</button>
								))
							)}
						</div>
					</div>
				</div>
			)}
		</section>
	);
}
