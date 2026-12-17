import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
	Home,
	Search,
	Library,
	Settings,
	ListMusic,
	Heart,
	Music,
	ChevronDown,
	BarChart3,
	Radio,
	Trash2,
	Check,
	X,
} from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import { useLibraryStore } from '@renderer/store/libraryStore';
import { unisono } from '../../unisono';
import type { Playlist } from '../../../../shared/types';

const NAV_ITEMS = [
	{ name: 'Главная', href: '/', icon: Home },
	{ name: 'Поиск', href: '/search', icon: Search },
	{ name: 'Медиатека', href: '/library', icon: Library },
	{ name: 'Статистика', href: '/stats', icon: BarChart3 },
	{ name: 'Джем', href: '/jam', icon: Radio },
	{ name: 'Настройки', href: '/settings', icon: Settings },
];

export function TopNavCapsule({
	placement = 'top',
}: {
	placement?: 'top' | 'dock' | 'studio';
} = {}): React.ReactElement {
	const location = useLocation();
	const navigate = useNavigate();
	const [playlists, setPlaylists] = useState<Playlist[]>([]);
	const [openPlaylists, setOpenPlaylists] = useState(false);
	const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
	const deletePlaylistStore = useLibraryStore(s => s.deletePlaylist);
	const menuRef = useRef<HTMLDivElement>(null);
	const navRef = useRef<HTMLElement>(null);
	const itemRefs = useRef<Record<string, HTMLElement | null>>({});
	const [pillStyle, setPillStyle] = useState<{ left: number; width: number; opacity: number }>({
		left: 0,
		width: 0,
		opacity: 0,
	});

	useEffect(() => {
		const load = (): void => {
			unisono.playlists
				.list()
				.then(setPlaylists)
				.catch(() => undefined);
		};
		load();
		window.addEventListener('unisono:library:mutated', load);
		window.addEventListener('unisono:library:synced', load);
		return () => {
			window.removeEventListener('unisono:library:mutated', load);
			window.removeEventListener('unisono:library:synced', load);
		};
	}, []);

	useEffect(() => {
		if (!openPlaylists) return;
		const onOutside = (e: MouseEvent): void => {
			if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
				setOpenPlaylists(false);
			}
		};
		document.addEventListener('mousedown', onOutside);
		return () => document.removeEventListener('mousedown', onOutside);
	}, [openPlaylists]);

	const isPlaylistRoute = location.pathname.startsWith('/playlist/');
	const activeNavKey = isPlaylistRoute
		? '__playlists__'
		: (NAV_ITEMS.find(item =>
				item.href === '/' ? location.pathname === '/' : location.pathname.startsWith(item.href)
			)?.href ?? null);

	useLayoutEffect(() => {
		const measureOffsetLeft = (node: HTMLElement, ancestor: HTMLElement): number => {
			let left = 0;
			let cur: HTMLElement | null = node;
			while (cur && cur !== ancestor) {
				left += cur.offsetLeft;
				cur = cur.offsetParent as HTMLElement | null;
			}
			return left;
		};

		const updatePill = (): void => {
			if (!activeNavKey) {
				setPillStyle(prev => (prev.opacity === 0 ? prev : { ...prev, opacity: 0 }));
				return;
			}
			const el = itemRefs.current[activeNavKey];
			const nav = navRef.current;
			if (!el || !nav) {
				setPillStyle(prev => (prev.opacity === 0 ? prev : { ...prev, opacity: 0 }));
				return;
			}
			// Используем offsetLeft / offsetWidth вместо getBoundingClientRect,
			// чтобы CSS transform: scale(...) при анимации открытия окна не сдвигал таблетку!
			const left = measureOffsetLeft(el, nav);
			const width = el.offsetWidth;
			setPillStyle(prev =>
				prev.left === left && prev.width === width && prev.opacity === 1
					? prev
					: { left, width, opacity: 1 }
			);
		};

		updatePill();
		const rafId = window.requestAnimationFrame(updatePill);
		const settleTimer = window.setTimeout(updatePill, 180);

		const ro = new ResizeObserver(updatePill);
		if (navRef.current) ro.observe(navRef.current);
		Object.values(itemRefs.current).forEach(node => {
			if (node) ro.observe(node);
		});

		const fontsReady =
			typeof document !== 'undefined' && 'fonts' in document ? document.fonts.ready : null;
		let alive = true;
		if (fontsReady) {
			void fontsReady.then(() => {
				if (alive) updatePill();
			});
		}

		window.addEventListener('resize', updatePill);
		return () => {
			alive = false;
			window.cancelAnimationFrame(rafId);
			window.clearTimeout(settleTimer);
			ro.disconnect();
			window.removeEventListener('resize', updatePill);
		};
	}, [activeNavKey, openPlaylists, placement]);

	const isDock = placement === 'dock';
	const isStudio = placement === 'studio';

	return (
		<div
			className={cn(
				'unisono-top-nav-wrap flex items-center justify-center px-3 shrink-0 z-30',
				isDock ? 'pt-1 pb-2.5' : isStudio ? 'pt-1.5 pb-1' : 'pt-1.5 pb-1'
			)}
		>
			<nav
				ref={navRef}
				className={cn(
					'unisono-top-nav relative flex items-center gap-1 px-2 py-1.5 border border-white/15 bg-card/65 backdrop-blur-2xl shadow-[0_10px_30px_rgba(0,0,0,0.35)]',
					isDock ? 'rounded-2xl px-2.5 py-2 shadow-[0_16px_42px_rgba(0,0,0,0.5)]' : 'rounded-full',
					isStudio && 'w-full max-w-4xl justify-center rounded-xl py-1'
				)}
			>
				{/* Плавная переезжающая таблетка активного пункта */}
				<span
					aria-hidden="true"
					className={cn(
						'unisono-sliding-pill pointer-events-none absolute left-0 top-1.5 bottom-1.5 bg-accent/25 border border-accent/60 shadow-[0_0_18px_rgba(var(--accent),0.32)]',
						isDock
							? 'rounded-xl top-2 bottom-2'
							: isStudio
								? 'rounded-lg top-1 bottom-1'
								: 'rounded-full'
					)}
					style={{
						transform: `translate3d(${pillStyle.left}px, 0, 0)`,
						width: `${pillStyle.width}px`,
						opacity: pillStyle.opacity,
					}}
				/>

				{NAV_ITEMS.map(item => (
					<NavLink
						key={item.href}
						to={item.href}
						end
						ref={el => {
							itemRefs.current[item.href] = el;
						}}
						className={({ isActive }) =>
							cn(
								'unisono-nav-item relative z-10 flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium transition-colors border border-transparent',
								isDock ? 'rounded-xl' : isStudio ? 'rounded-lg' : 'rounded-full',
								isActive
									? 'text-foreground font-semibold'
									: 'text-muted-foreground hover:text-foreground hover:bg-white/10'
							)
						}
					>
						<item.icon size={15} />
						<span>{item.name}</span>
					</NavLink>
				))}

				<div ref={menuRef} className="relative z-10">
					<button
						type="button"
						ref={el => {
							itemRefs.current['__playlists__'] = el;
						}}
						onClick={() => setOpenPlaylists(v => !v)}
						className={cn(
							'flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium transition-colors border border-transparent',
							isDock ? 'rounded-xl' : isStudio ? 'rounded-lg' : 'rounded-full',
							isPlaylistRoute || openPlaylists
								? 'text-foreground font-semibold'
								: 'text-muted-foreground hover:text-foreground hover:bg-white/10'
						)}
					>
						<ListMusic size={15} />
						<span>Плейлисты</span>
						<ChevronDown
							size={12}
							className={cn('transition-transform', openPlaylists && 'rotate-180')}
						/>
					</button>

					{openPlaylists && (
						<div
							className={cn(
								'absolute right-0 w-60 rounded-2xl border border-white/15 bg-card/90 backdrop-blur-2xl shadow-2xl p-1.5 z-50 max-h-72 overflow-y-auto',
								isDock ? 'bottom-full mb-2.5' : 'top-full mt-2'
							)}
						>
							{playlists.length > 0 ? (
								playlists.map(p => {
									const active = location.pathname === `/playlist/${p.id}`;
									const isSystem = p.id === 'favorites' || Boolean(p.isSystem);
									const isConfirming = confirmDeleteId === p.id;
									return (
										<div
											key={p.id}
											className={cn(
												'group flex items-center gap-1 rounded-xl text-xs transition-colors',
												active
													? 'bg-accent/20 text-foreground font-semibold'
													: 'text-foreground/85 hover:bg-white/10'
											)}
										>
											<button
												type="button"
												onClick={() => {
													navigate(`/playlist/${p.id}`);
													setOpenPlaylists(false);
													setConfirmDeleteId(null);
												}}
												className="flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2 text-left"
											>
												{p.id === 'favorites' ? (
													<Heart size={13} className="text-accent shrink-0" />
												) : (
													<Music size={13} className="text-muted-foreground shrink-0" />
												)}
												<span className="truncate">{p.name}</span>
											</button>
											{!isSystem &&
												(isConfirming ? (
													<div className="flex items-center gap-0.5 pr-1.5 shrink-0">
														<button
															type="button"
															onClick={e => {
																e.stopPropagation();
																void (async () => {
																	if (location.pathname === `/playlist/${p.id}`) {
																		navigate('/');
																	}
																	await deletePlaylistStore(p.id);
																	setPlaylists(prev => prev.filter(item => item.id !== p.id));
																	setConfirmDeleteId(null);
																	window.dispatchEvent(new CustomEvent('unisono:library:mutated'));
																})();
															}}
															className="p-1 rounded-lg bg-rose-500/20 text-rose-300 hover:bg-rose-500/35 transition-colors"
															title="Подтвердить удаление"
															aria-label="Подтвердить удаление плейлиста"
														>
															<Check size={12} />
														</button>
														<button
															type="button"
															onClick={e => {
																e.stopPropagation();
																setConfirmDeleteId(null);
															}}
															className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-white/10 transition-colors"
															title="Отмена"
															aria-label="Отменить удаление"
														>
															<X size={12} />
														</button>
													</div>
												) : (
													<button
														type="button"
														onClick={e => {
															e.stopPropagation();
															setConfirmDeleteId(p.id);
														}}
														className="p-1.5 mr-1 rounded-lg opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-rose-400 hover:bg-rose-500/15 transition-all shrink-0"
														title={`Удалить «${p.name}»`}
														aria-label={`Удалить плейлист ${p.name}`}
													>
														<Trash2 size={12} />
													</button>
												))}
										</div>
									);
								})
							) : (
								<div className="px-3 py-4 text-center text-xs text-muted-foreground">
									Нет плейлистов
								</div>
							)}
						</div>
					)}
				</div>
			</nav>
		</div>
	);
}
