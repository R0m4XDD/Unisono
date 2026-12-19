import { Track } from '../audio/PlayerEngine';

export interface RecentHistoryTrack {
	id: string;
	title: string;
	artist: string;
	album?: string;
	duration: number;
	url: string;
	artwork?: string;
	sources?: Track['sources'];
	playedAt: number;
}

const STORAGE_KEY = 'unisono-recent-tracks-v1';
const EVENT_NAME = 'unisono:recent-history-updated';
const MAX_ITEMS = 30;

export function getRecentTracks(): RecentHistoryTrack[] {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? (parsed as RecentHistoryTrack[]) : [];
	} catch {
		return [];
	}
}

export function recordRecentTrack(track: Track): void {
	if (!track || !track.id || !track.title) return;
	try {
		const hasOnlineSources = Array.isArray(track.sources) && track.sources.length > 0;
		const entry: RecentHistoryTrack = {
			id: track.id,
			title: track.title,
			artist: track.artist || '',
			album: track.album,
			duration: Number.isFinite(track.duration) ? track.duration : 0,
			url: hasOnlineSources ? '' : track.url || '',
			artwork: track.artwork,
			sources: track.sources,
			playedAt: Date.now(),
		};

		const existing = getRecentTracks().filter(item => item.id !== track.id);
		const next = [entry, ...existing].slice(0, MAX_ITEMS);
		localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
		window.dispatchEvent(new CustomEvent(EVENT_NAME));
	} catch {
		// Ignore storage quota errors
	}
}

export function removeRecentTrack(trackId: string): void {
	if (!trackId) return;
	try {
		const next = getRecentTracks().filter(item => item.id !== trackId);
		localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
		window.dispatchEvent(new CustomEvent(EVENT_NAME));
	} catch {
		// Ignore
	}
}

export function clearRecentTracks(): void {
	try {
		localStorage.removeItem(STORAGE_KEY);
		window.dispatchEvent(new CustomEvent(EVENT_NAME));
	} catch {
		// Ignore
	}
}

export function subscribeRecentTracks(listener: () => void): () => void {
	window.addEventListener(EVENT_NAME, listener);
	return () => window.removeEventListener(EVENT_NAME, listener);
}
