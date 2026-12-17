import React, { useCallback, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Pin, Search, X } from 'lucide-react';
import { useNavigationStore, resolveRouteTitle } from '@renderer/store/navigationStore';
import { useLibraryStore } from '@renderer/store/libraryStore';
import { cn } from '@renderer/lib/utils';

export function NavigationTabsBar(): React.ReactElement | null {
	const location = useLocation();
	const navigate = useNavigate();
	const playlists = useLibraryStore(s => s.playlists);

	const history = useNavigationStore(s => s.history);
	const historyIndex = useNavigationStore(s => s.historyIndex);
	const tabs = useNavigationStore(s => s.tabs);
	const recordVisit = useNavigationStore(s => s.recordVisit);
	const stepBack = useNavigationStore(s => s.stepBack);
	const stepForward = useNavigationStore(s => s.stepForward);
	const pinTab = useNavigationStore(s => s.pinTab);
	const unpinTab = useNavigationStore(s => s.unpinTab);

	const basePath = location.pathname || '/';
	const currentPath = `${basePath}${location.search || ''}`;
	const currentTitle = resolveRouteTitle(currentPath, playlists);
	const canBack = historyIndex > 0;
	const canForward = historyIndex < history.length - 1;
	const currentPinned = tabs.some(t => t.path === currentPath);
	const isSearchQuery =
		basePath === '/search' && Boolean(new URLSearchParams(location.search).get('q')?.trim());

	useEffect(() => {
		recordVisit(currentPath);
	}, [currentPath, recordVisit]);

	const handleBack = useCallback(() => {
		const target = stepBack();
		if (target) navigate(target);
	}, [stepBack, navigate]);

	const handleForward = useCallback(() => {
		const target = stepForward();
		if (target) navigate(target);
	}, [stepForward, navigate]);

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent): void => {
			if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
			const target = e.target as HTMLElement | null;
			if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;
			if (e.key === 'ArrowLeft') {
				e.preventDefault();
				handleBack();
			} else if (e.key === 'ArrowRight') {
				e.preventDefault();
				handleForward();
			}
		};

		const onMouseUp = (e: MouseEvent): void => {
			if (e.button === 3) {
				e.preventDefault();
				handleBack();
			} else if (e.button === 4) {
				e.preventDefault();
				handleForward();
			}
		};

		const onNavEvent = (e: Event): void => {
			const dir = (e as CustomEvent<'back' | 'forward'>).detail;
			if (dir === 'back') handleBack();
			else if (dir === 'forward') handleForward();
		};

		window.addEventListener('keydown', onKeyDown);
		window.addEventListener('mouseup', onMouseUp);
		window.addEventListener('unisono:nav:history', onNavEvent);
		return () => {
			window.removeEventListener('keydown', onKeyDown);
			window.removeEventListener('mouseup', onMouseUp);
			window.removeEventListener('unisono:nav:history', onNavEvent);
		};
	}, [handleBack, handleForward]);

	if (basePath === '/focus') return null;

	return (
		<div className="flex items-center gap-2 px-3 py-1.5 border-b border-border/40 bg-card/55 backdrop-blur-md shrink-0 min-h-[38px]">
			{/* Назад / Вперёд */}
			<div className="flex items-center gap-0.5 shrink-0">
				<button
					type="button"
					disabled={!canBack}
					onClick={handleBack}
					className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/70 disabled:opacity-30 disabled:pointer-events-none transition-colors"
					title="Назад (Alt+← или кнопка мыши)"
					aria-label="Назад"
				>
					<ChevronLeft size={16} />
				</button>
				<button
					type="button"
					disabled={!canForward}
					onClick={handleForward}
					className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/70 disabled:opacity-30 disabled:pointer-events-none transition-colors"
					title="Вперёд (Alt+→ или кнопка мыши)"
					aria-label="Вперёд"
				>
					<ChevronRight size={16} />
				</button>
			</div>

			<div className="h-4 w-px bg-border/60 shrink-0" />

			{/* Быстрые вкладки */}
			<div className="flex items-center gap-1.5 flex-1 min-w-0 overflow-x-auto no-scrollbar">
				{tabs.length === 0 ? (
					<span className="text-xs text-muted-foreground truncate px-1">{currentTitle}</span>
				) : (
					tabs.map(tab => {
						const active = tab.path === currentPath;
						const isTabSearch = tab.path.startsWith('/search?');
						const displayLabel = isTabSearch ? tab.title.replace(/^Поиск:\s*/i, '') : tab.title;
						return (
							<div
								key={tab.id}
								className={cn(
									'group inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-lg text-xs border transition-colors shrink-0 max-w-[220px]',
									active
										? 'bg-accent/20 border-accent/45 text-foreground font-medium'
										: 'bg-background/50 border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted/60'
								)}
							>
								<button
									type="button"
									onClick={() => navigate(tab.path)}
									className="inline-flex items-center gap-1.5 min-w-0 text-left"
									title={tab.title}
								>
									{isTabSearch && <Search size={11} className="shrink-0 opacity-75" />}
									<span className="truncate">{displayLabel}</span>
								</button>
								<button
									type="button"
									onClick={e => {
										e.stopPropagation();
										unpinTab(tab.id);
									}}
									className="p-0.5 rounded hover:bg-white/15 text-muted-foreground hover:text-foreground opacity-65 group-hover:opacity-100 transition-opacity shrink-0"
									aria-label={`Закрыть вкладку ${tab.title}`}
								>
									<X size={11} />
								</button>
							</div>
						);
					})
				)}
			</div>

			{/* Закрепить / открепить текущую страницу или поисковый запрос */}
			<button
				type="button"
				onClick={() => {
					if (currentPinned) unpinTab(currentPath);
					else pinTab(currentPath, currentTitle);
				}}
				className={cn(
					'inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors shrink-0',
					currentPinned
						? 'bg-accent/15 border-accent/35 text-accent hover:bg-accent/25'
						: 'bg-background/60 border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted/60'
				)}
				title={
					currentPinned
						? 'Убрать из быстрых вкладок'
						: isSearchQuery
							? `Закрепить запрос «${currentTitle.replace(/^Поиск:\s*/i, '')}»`
							: 'Закрепить текущую страницу как вкладку'
				}
			>
				<Pin size={11} className={cn(currentPinned && 'fill-current')} />
				<span className="hidden md:inline">
					{currentPinned ? 'Закреплено' : isSearchQuery ? 'Закрепить запрос' : 'Закрепить'}
				</span>
			</button>
		</div>
	);
}
