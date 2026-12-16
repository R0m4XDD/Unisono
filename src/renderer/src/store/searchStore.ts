import { create } from 'zustand';
import { UnifiedTrack } from '../../../shared/types';

export type SearchFilter = 'all' | 'ytmusic' | 'deezer' | 'soundcloud' | 'spotify' | string;

interface SearchState {
	query: string;
	results: UnifiedTrack[];
	filterMode: SearchFilter;
	isLoading: boolean;
	error: string | null;
	history: string[];
	setQuery: (query: string) => void;
	setResults: (results: UnifiedTrack[]) => void;
	setFilterMode: (mode: SearchFilter) => void;
	setLoading: (loading: boolean) => void;
	setError: (error: string | null) => void;
	setHistory: (history: string[]) => void;
	addToHistory: (query: string) => void;
	removeFromHistory: (query: string) => void;
	clearHistory: () => void;
	reset: () => void;
}

const SEARCH_HISTORY_KEY = 'unisono-search-history';

function persistHistory(history: string[]): void {
	try {
		localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(history));
	} catch {
		// Ignore storage quota errors
	}
}

function loadInitialHistory(): string[] {
	try {
		const raw = localStorage.getItem(SEARCH_HISTORY_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed)
			? parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
			: [];
	} catch {
		return [];
	}
}

const initialState = {
	query: '',
	results: [] as UnifiedTrack[],
	filterMode: 'all' as SearchFilter,
	isLoading: false,
	error: null as string | null,
	history: loadInitialHistory(),
};

export const useSearchStore = create<SearchState>()((set, get) => ({
	...initialState,

	setQuery: (query: string) => set({ query }),

	setResults: (results: UnifiedTrack[]) => set({ results }),

	setFilterMode: (filterMode: SearchFilter) => set({ filterMode }),

	setLoading: (isLoading: boolean) => set({ isLoading }),

	setError: (error: string | null) => set({ error }),

	setHistory: (history: string[]) => {
		persistHistory(history);
		set({ history });
	},

	addToHistory: (query: string) => {
		const trimmed = query.trim();
		if (!trimmed) return;
		const { history } = get();
		const next = [trimmed, ...history.filter(h => h.toLowerCase() !== trimmed.toLowerCase())].slice(
			0,
			50
		);
		persistHistory(next);
		set({ history: next });
	},

	removeFromHistory: (query: string) => {
		const { history } = get();
		const next = history.filter(h => h !== query);
		persistHistory(next);
		set({ history: next });
	},

	clearHistory: () => {
		persistHistory([]);
		set({ history: [] });
	},

	reset: () => set({ ...initialState, history: loadInitialHistory() }),
}));
