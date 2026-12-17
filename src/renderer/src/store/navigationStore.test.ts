import { describe, it, expect, beforeEach } from 'vitest';
import { useNavigationStore, resolveRouteTitle } from './navigationStore';

describe('navigationStore', () => {
	beforeEach(() => {
		useNavigationStore.setState({ history: ['/'], historyIndex: 0, tabs: [] });
	});

	it('tracks back and forward history accurately', () => {
		const st = useNavigationStore.getState();
		st.recordVisit('/search');
		st.recordVisit('/library');
		expect(useNavigationStore.getState().canGoBack()).toBe(true);
		expect(useNavigationStore.getState().canGoForward()).toBe(false);

		expect(useNavigationStore.getState().stepBack()).toBe('/search');
		expect(useNavigationStore.getState().canGoForward()).toBe(true);
		expect(useNavigationStore.getState().stepForward()).toBe('/library');
	});

	it('updates search query in place without flooding history', () => {
		const st = useNavigationStore.getState();
		st.recordVisit('/search?q=D');
		st.recordVisit('/search?q=DK');
		st.recordVisit('/artist/DK');

		expect(useNavigationStore.getState().history).toEqual(['/', '/search?q=DK', '/artist/DK']);
		expect(useNavigationStore.getState().stepBack()).toBe('/search?q=DK');
	});

	it('pins multiple search queries and routes without duplicates', () => {
		const st = useNavigationStore.getState();
		st.pinTab('/playlist/favorites', 'Избранное');
		st.pinTab('/playlist/favorites', 'Избранное');
		st.pinTab('/search?q=track1', 'Поиск: track1');
		st.pinTab('/search?q=track2', 'Поиск: track2');
		expect(useNavigationStore.getState().tabs).toHaveLength(3);
		expect(useNavigationStore.getState().isPinned('/search?q=track1')).toBe(true);

		useNavigationStore.getState().unpinTab('/playlist/favorites');
		expect(useNavigationStore.getState().tabs).toHaveLength(2);
	});

	it('resolves readable titles for known routes and search queries', () => {
		expect(resolveRouteTitle('/')).toBe('Главная');
		expect(resolveRouteTitle('/search')).toBe('Поиск');
		expect(
			resolveRouteTitle(
				'/search?q=%D0%94%D0%9A%20-%20%D0%BD%D0%B5%20%D0%B4%D0%BE%D1%81%D1%82%D0%BE%D0%B8%D0%BD%20%D0%B6%D0%B8%D0%B7%D0%BD%D0%B8'
			)
		).toBe('Поиск: ДК - не достоин жизни');
		expect(resolveRouteTitle('/playlist/favorites')).toBe('Избранное');
		expect(resolveRouteTitle('/playlist/abc', [{ id: 'abc', name: 'My Mix' }])).toBe('My Mix');
		expect(resolveRouteTitle('/artist/ONDA%20ANDAR?source=deezer&artistId=123')).toBe('ONDA ANDAR');
	});
});
