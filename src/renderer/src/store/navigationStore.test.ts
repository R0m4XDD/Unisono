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

	it('pins and unpins quick tabs without duplicates', () => {
		const st = useNavigationStore.getState();
		st.pinTab('/playlist/favorites', 'Избранное');
		st.pinTab('/playlist/favorites', 'Избранное');
		expect(useNavigationStore.getState().tabs).toHaveLength(1);
		expect(useNavigationStore.getState().isPinned('/playlist/favorites')).toBe(true);

		useNavigationStore.getState().unpinTab('/playlist/favorites');
		expect(useNavigationStore.getState().tabs).toHaveLength(0);
	});

	it('resolves readable titles for known routes', () => {
		expect(resolveRouteTitle('/')).toBe('Главная');
		expect(resolveRouteTitle('/playlist/favorites')).toBe('Избранное');
		expect(resolveRouteTitle('/playlist/abc', [{ id: 'abc', name: 'My Mix' }])).toBe('My Mix');
		expect(resolveRouteTitle('/artist/ONDA%20ANDAR')).toBe('ONDA ANDAR');
	});
});
