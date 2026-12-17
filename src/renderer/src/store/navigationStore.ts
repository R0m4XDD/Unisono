import { create } from 'zustand';

export interface QuickTab {
	id: string;
	path: string;
	title: string;
}

const TABS_STORAGE_KEY = 'unisono-quick-tabs-v1';
const MAX_HISTORY = 60;
const MAX_TABS = 10;

function loadSavedTabs(): QuickTab[] {
	if (typeof window === 'undefined') return [];
	try {
		const raw = localStorage.getItem(TABS_STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw) as unknown;
		if (!Array.isArray(parsed)) return [];
		return parsed
			.filter((t): t is QuickTab =>
				Boolean(
					t && typeof t.id === 'string' && typeof t.path === 'string' && typeof t.title === 'string'
				)
			)
			.slice(0, MAX_TABS);
	} catch {
		return [];
	}
}

function saveTabs(tabs: QuickTab[]): void {
	if (typeof window === 'undefined') return;
	try {
		localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(tabs));
	} catch {
		// Ignore quota errors
	}
}

export function resolveRouteTitle(
	fullPath: string,
	playlists: Array<{ id: string; name: string }> = []
): string {
	const [pathnameRaw, searchRaw = ''] = fullPath.split('?');
	const pathname = pathnameRaw || '/';
	const params = new URLSearchParams(searchRaw);

	if (pathname === '/' || pathname === '') return 'Главная';
	if (pathname.startsWith('/search')) {
		const q = params.get('q')?.trim();
		if (q) return `Поиск: ${q}`;
		return 'Поиск';
	}
	if (pathname.startsWith('/library')) return 'Медиатека';
	if (pathname.startsWith('/settings')) return 'Настройки';
	if (pathname.startsWith('/stats')) return 'Статистика';
	if (pathname.startsWith('/jam')) return 'Джем';
	if (pathname.startsWith('/focus')) return 'Фокус';

	const plMatch = pathname.match(/^\/playlist\/(.+)$/);
	if (plMatch?.[1]) {
		const id = decodeURIComponent(plMatch[1]);
		if (id === 'favorites') return 'Избранное';
		const found = playlists.find(p => p.id === id);
		return found?.name || 'Плейлист';
	}

	const artistMatch = pathname.match(/^\/artist\/(.+)$/);
	if (artistMatch?.[1]) {
		try {
			return decodeURIComponent(artistMatch[1]);
		} catch {
			return artistMatch[1];
		}
	}

	if (pathname.startsWith('/album/')) return 'Альбом';
	return 'Страница';
}

interface NavigationState {
	history: string[];
	historyIndex: number;
	tabs: QuickTab[];
	recordVisit: (path: string) => void;
	stepBack: () => string | null;
	stepForward: () => string | null;
	canGoBack: () => boolean;
	canGoForward: () => boolean;
	pinTab: (path: string, title: string) => void;
	unpinTab: (idOrPath: string) => void;
	isPinned: (path: string) => boolean;
	resetHistory: (initialPath?: string) => void;
}

export const useNavigationStore = create<NavigationState>((set, get) => ({
	history: ['/'],
	historyIndex: 0,
	tabs: loadSavedTabs(),

	recordVisit: rawPath => {
		const path = rawPath || '/';
		const basePath = path.split('?')[0];
		if (basePath === '/focus') return;

		const { history, historyIndex } = get();
		const currentEntry = history[historyIndex] ?? '';
		if (currentEntry === path) return;

		// Не засоряем историю при наборе букв в строке поиска — обновляем текущий шаг
		if (currentEntry.split('?')[0] === '/search' && basePath === '/search') {
			const nextHistory = [...history];
			nextHistory[historyIndex] = path;
			set({ history: nextHistory });
			return;
		}

		const nextHistory = history.slice(0, historyIndex + 1);
		nextHistory.push(path);
		if (nextHistory.length > MAX_HISTORY) {
			nextHistory.shift();
		}
		set({
			history: nextHistory,
			historyIndex: nextHistory.length - 1,
		});
	},

	stepBack: () => {
		const { history, historyIndex } = get();
		if (historyIndex <= 0) return null;
		const nextIdx = historyIndex - 1;
		set({ historyIndex: nextIdx });
		return history[nextIdx] ?? null;
	},

	stepForward: () => {
		const { history, historyIndex } = get();
		if (historyIndex >= history.length - 1) return null;
		const nextIdx = historyIndex + 1;
		set({ historyIndex: nextIdx });
		return history[nextIdx] ?? null;
	},

	canGoBack: () => get().historyIndex > 0,

	canGoForward: () => {
		const { history, historyIndex } = get();
		return historyIndex < history.length - 1;
	},

	pinTab: (rawPath, rawTitle) => {
		const path = rawPath || '/';
		if (path.split('?')[0] === '/focus') return;
		const title = rawTitle.trim() || resolveRouteTitle(path);
		const current = get().tabs;
		const existing = current.find(t => t.path === path);
		if (existing) {
			if (existing.title !== title) {
				const updated = current.map(t => (t.path === path ? { ...t, title } : t));
				set({ tabs: updated });
				saveTabs(updated);
			}
			return;
		}
		const nextTabs: QuickTab[] = [
			...current.slice(-(MAX_TABS - 1)),
			{ id: `tab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, path, title },
		];
		set({ tabs: nextTabs });
		saveTabs(nextTabs);
	},

	unpinTab: idOrPath => {
		const nextTabs = get().tabs.filter(t => t.id !== idOrPath && t.path !== idOrPath);
		set({ tabs: nextTabs });
		saveTabs(nextTabs);
	},

	isPinned: path => get().tabs.some(t => t.path === path),

	resetHistory: (initialPath = '/') => {
		set({ history: [initialPath], historyIndex: 0 });
	},
}));
