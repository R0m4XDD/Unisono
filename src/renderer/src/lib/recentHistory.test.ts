import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
	getRecentTracks,
	recordRecentTrack,
	removeRecentTrack,
	clearRecentTracks,
	subscribeRecentTracks,
} from './recentHistory';

describe('recentHistory', () => {
	let store: Map<string, string>;
	let listeners: Map<string, Set<() => void>>;

	beforeEach(() => {
		store = new Map<string, string>();
		listeners = new Map<string, Set<() => void>>();

		vi.stubGlobal('localStorage', {
			getItem: (key: string) => store.get(key) ?? null,
			setItem: (key: string, value: string) => {
				store.set(key, String(value));
			},
			removeItem: (key: string) => {
				store.delete(key);
			},
			clear: () => {
				store.clear();
			},
		});

		vi.stubGlobal('window', {
			addEventListener: (event: string, fn: () => void) => {
				if (!listeners.has(event)) listeners.set(event, new Set());
				listeners.get(event)!.add(fn);
			},
			removeEventListener: (event: string, fn: () => void) => {
				listeners.get(event)?.delete(fn);
			},
			dispatchEvent: (event: { type: string }) => {
				listeners.get(event.type)?.forEach(fn => fn());
				return true;
			},
		});
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('records, notifies subscribers, and removes a single track by id', () => {
		let updates = 0;
		const unsub = subscribeRecentTracks(() => {
			updates += 1;
		});

		recordRecentTrack({
			id: 't1',
			title: 'Track One',
			artist: 'Artist A',
			duration: 180,
			url: '',
		});
		recordRecentTrack({
			id: 't2',
			title: 'Track Two',
			artist: 'Artist B',
			duration: 210,
			url: '',
		});

		expect(getRecentTracks().map(t => t.id)).toEqual(['t2', 't1']);

		removeRecentTrack('t2');
		expect(getRecentTracks().map(t => t.id)).toEqual(['t1']);

		clearRecentTracks();
		expect(getRecentTracks()).toHaveLength(0);
		expect(updates).toBe(4);
		unsub();
	});
});
