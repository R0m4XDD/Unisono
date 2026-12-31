import { create } from 'zustand';
import type { Track } from '../audio/PlayerEngine';
import { getRecentTracks } from '../lib/recentHistory';

export interface PlayEventRecord {
	id: string;
	trackId: string;
	title: string;
	artist: string;
	artwork?: string;
	durationSec: number;
	listenedSec: number;
	playedAt: number;
	dayKey: string; // YYYY-MM-DD (local time)
	hour: number; // 0..23
	sources?: Track['sources'];
}

export type StatsRange = '7d' | '30d' | 'all';

const STORAGE_KEY = 'unisono-listening-stats-v1';
const MAX_EVENTS = 2500;

export function toLocalDayKey(ts: number): string {
	const d = new Date(ts);
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

function loadInitialEvents(): PlayEventRecord[] {
	if (typeof window === 'undefined') return [];
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (raw) {
			const parsed = JSON.parse(raw);
			if (Array.isArray(parsed) && parsed.length > 0) {
				return parsed as PlayEventRecord[];
			}
		}
	} catch {
		// Ignore parse errors
	}

	// Bootstrap gracefully from existing recentHistory so the page is rich from day one
	const recent = getRecentTracks();
	if (recent.length > 0) {
		const seeded: PlayEventRecord[] = recent.map((item, idx) => {
			const ts = item.playedAt || Date.now() - idx * 180_000;
			const d = new Date(ts);
			return {
				id: `seed_${item.id}_${ts}`,
				trackId: item.id,
				title: item.title,
				artist: item.artist || 'Неизвестный исполнитель',
				artwork: item.artwork,
				durationSec: item.duration || 180,
				listenedSec: Math.min(item.duration || 180, 150),
				playedAt: ts,
				dayKey: toLocalDayKey(ts),
				hour: d.getHours(),
				sources: item.sources,
			};
		});
		persistEvents(seeded);
		return seeded;
	}

	return [];
}

function persistEvents(events: PlayEventRecord[]): void {
	if (typeof window === 'undefined') return;
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(events.slice(0, MAX_EVENTS)));
	} catch {
		// Ignore quota errors
	}
}

interface ListeningStatsState {
	events: PlayEventRecord[];
	activeEventId: string | null;
	recordPlayStart: (track: Track) => void;
	addListenedSeconds: (trackId: string, deltaSec: number) => void;
	flushPersist: () => void;
	mergeRemoteEvents: (remote: PlayEventRecord[]) => number;
	clearStats: () => void;
}

const STATS_PERSIST_INTERVAL_MS = 60_000;
let lastPersistAt = 0;
let hasDirtyStats = false;

export const useListeningStatsStore = create<ListeningStatsState>((set, get) => ({
	events: loadInitialEvents(),
	activeEventId: null,

	recordPlayStart: (track: Track) => {
		if (!track?.id || !track.title) return;
		const now = Date.now();
		const prev = get().events[0];
		// Avoid duplicate burst if the exact same track restarts within 8 seconds
		if (prev && prev.trackId === track.id && now - prev.playedAt < 8000) {
			set({ activeEventId: prev.id });
			return;
		}
		const d = new Date(now);
		const record: PlayEventRecord = {
			id: `play_${now}_${Math.random().toString(36).slice(2, 6)}`,
			trackId: track.id,
			title: track.title,
			artist: track.artist || 'Неизвестный исполнитель',
			artwork: track.artwork,
			durationSec: Number.isFinite(track.duration) && track.duration > 0 ? track.duration : 0,
			listenedSec: 5, // baseline start credit so short skips don't show 0s
			playedAt: now,
			dayKey: toLocalDayKey(now),
			hour: d.getHours(),
			sources: track.sources,
		};
		const next = [record, ...get().events].slice(0, MAX_EVENTS);
		set({ events: next, activeEventId: record.id });
		persistEvents(next);
		lastPersistAt = now;
		hasDirtyStats = false;
	},

	addListenedSeconds: (trackId: string, deltaSec: number) => {
		if (!trackId || !Number.isFinite(deltaSec) || deltaSec <= 0 || deltaSec > 10) return;
		const { events, activeEventId } = get();
		if (events.length === 0) return;
		const idx = activeEventId
			? events.findIndex(e => e.id === activeEventId && e.trackId === trackId)
			: events[0].trackId === trackId
				? 0
				: -1;
		if (idx < 0) return;

		const target = events[idx];
		const maxCap = target.durationSec > 0 ? Math.max(target.durationSec * 1.5, 600) : 900;
		const updated = [...events];
		updated[idx] = {
			...target,
			listenedSec: Math.min(maxCap, target.listenedSec + deltaSec),
		};
		set({ events: updated });
		hasDirtyStats = true;

		const now = Date.now();
		if (now - lastPersistAt >= STATS_PERSIST_INTERVAL_MS) {
			persistEvents(updated);
			lastPersistAt = now;
			hasDirtyStats = false;
		}
	},

	flushPersist: () => {
		if (!hasDirtyStats) return;
		persistEvents(get().events);
		lastPersistAt = Date.now();
		hasDirtyStats = false;
	},

	mergeRemoteEvents: (remote: PlayEventRecord[]) => {
		if (!Array.isArray(remote) || remote.length === 0) return 0;
		const existing = get().events;
		const seenIds = new Set<string>(existing.map(e => e.id));
		const seenBuckets = new Set<string>(
			existing.map(e => `${e.trackId}:${Math.floor(e.playedAt / 15000)}`)
		);
		const added: PlayEventRecord[] = [];
		for (const ev of remote) {
			if (!ev?.trackId || !ev.title || !Number.isFinite(ev.playedAt)) continue;
			const id = ev.id || `cloud_${ev.trackId}_${ev.playedAt}`;
			const bucket = `${ev.trackId}:${Math.floor(ev.playedAt / 15000)}`;
			if (seenIds.has(id) || seenBuckets.has(bucket)) continue;
			seenIds.add(id);
			seenBuckets.add(bucket);
			const d = new Date(ev.playedAt);
			added.push({
				id,
				trackId: ev.trackId,
				title: ev.title,
				artist: ev.artist || 'Неизвестный исполнитель',
				artwork: ev.artwork,
				durationSec: Number.isFinite(ev.durationSec) ? ev.durationSec : 0,
				listenedSec: Number.isFinite(ev.listenedSec) && ev.listenedSec > 0 ? ev.listenedSec : 60,
				playedAt: ev.playedAt,
				dayKey: ev.dayKey || toLocalDayKey(ev.playedAt),
				hour: Number.isFinite(ev.hour) ? ev.hour : d.getHours(),
				sources: ev.sources,
			});
		}
		if (added.length === 0) return 0;
		const merged = [...existing, ...added]
			.sort((a, b) => b.playedAt - a.playedAt)
			.slice(0, MAX_EVENTS);
		set({ events: merged });
		persistEvents(merged);
		return added.length;
	},

	clearStats: () => {
		set({ events: [], activeEventId: null });
		if (typeof window !== 'undefined') {
			try {
				localStorage.removeItem(STORAGE_KEY);
			} catch {
				// Ignore
			}
		}
	},
}));

export interface ComputedWrappedStats {
	totalPlays: number;
	totalMinutes: number;
	uniqueTracks: number;
	uniqueArtists: number;
	currentStreak: number;
	bestStreak: number;
	hourlyCounts: number[]; // length 24
	peakHour: number;
	vibeArchetype: { title: string; subtitle: string };
	topArtists: Array<{
		name: string;
		plays: number;
		minutes: number;
		artwork?: string;
	}>;
	topTracks: Array<{
		trackId: string;
		title: string;
		artist: string;
		artwork?: string;
		plays: number;
		minutes: number;
		durationSec: number;
		sources?: Track['sources'];
	}>;
}

export function computeWrappedStats(
	allEvents: PlayEventRecord[],
	range: StatsRange
): ComputedWrappedStats {
	const now = Date.now();
	const cutoff =
		range === '7d'
			? now - 7 * 24 * 60 * 60 * 1000
			: range === '30d'
				? now - 30 * 24 * 60 * 60 * 1000
				: 0;
	const events = cutoff > 0 ? allEvents.filter(e => e.playedAt >= cutoff) : allEvents;

	const hourlyCounts = new Array<number>(24).fill(0);
	const artistMap = new Map<
		string,
		{ name: string; plays: number; sec: number; artwork?: string }
	>();
	const trackMap = new Map<
		string,
		{
			trackId: string;
			title: string;
			artist: string;
			artwork?: string;
			plays: number;
			sec: number;
			durationSec: number;
			sources?: Track['sources'];
		}
	>();

	let totalSec = 0;
	for (const ev of events) {
		const sec = Math.max(5, ev.listenedSec || ev.durationSec || 60);
		totalSec += sec;
		if (ev.hour >= 0 && ev.hour < 24) {
			hourlyCounts[ev.hour] += 1;
		}

		const primaryArtist = (ev.artist || 'Неизвестный исполнитель')
			.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]
			.trim();
		const artistKey = primaryArtist.toLowerCase();
		const aPrev = artistMap.get(artistKey);
		if (aPrev) {
			aPrev.plays += 1;
			aPrev.sec += sec;
			if (!aPrev.artwork && ev.artwork) aPrev.artwork = ev.artwork;
		} else {
			artistMap.set(artistKey, {
				name: primaryArtist || 'Неизвестный исполнитель',
				plays: 1,
				sec,
				artwork: ev.artwork,
			});
		}

		const tPrev = trackMap.get(ev.trackId);
		if (tPrev) {
			tPrev.plays += 1;
			tPrev.sec += sec;
			if (!tPrev.artwork && ev.artwork) tPrev.artwork = ev.artwork;
		} else {
			trackMap.set(ev.trackId, {
				trackId: ev.trackId,
				title: ev.title,
				artist: ev.artist,
				artwork: ev.artwork,
				plays: 1,
				sec,
				durationSec: ev.durationSec,
				sources: ev.sources,
			});
		}
	}

	// Calculate streaks across ALL events
	const uniqueDays = [...new Set(allEvents.map(e => e.dayKey))].sort();
	let bestStreak = 0;
	let run = 0;
	let prevDateMs: number | null = null;
	for (const dayKey of uniqueDays) {
		const [y, m, d] = dayKey.split('-').map(Number);
		const ms = Date.UTC(y, m - 1, d);
		if (prevDateMs !== null && Math.round((ms - prevDateMs) / 86_400_000) === 1) {
			run += 1;
		} else {
			run = 1;
		}
		if (run > bestStreak) bestStreak = run;
		prevDateMs = ms;
	}

	let currentStreak = 0;
	const daySet = new Set(uniqueDays);
	const today = new Date();
	const todayKey = toLocalDayKey(today.getTime());
	const yesterdayKey = toLocalDayKey(today.getTime() - 86_400_000);
	const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
	if (!daySet.has(todayKey) && daySet.has(yesterdayKey)) {
		cursor.setDate(cursor.getDate() - 1);
	}
	while (daySet.has(toLocalDayKey(cursor.getTime()))) {
		currentStreak += 1;
		cursor.setDate(cursor.getDate() - 1);
	}

	let peakHour = 21;
	let maxHourVal = -1;
	hourlyCounts.forEach((count, hr) => {
		if (count > maxHourVal) {
			maxHourVal = count;
			peakHour = hr;
		}
	});

	const vibeArchetype =
		peakHour >= 22 || peakHour < 5
			? { title: 'Ночной меломан', subtitle: 'Пик прослушиваний — глубокая ночь и неон' }
			: peakHour >= 5 && peakHour < 11
				? { title: 'Утренний заряд', subtitle: 'Начинаешь день с правильного ритма' }
				: peakHour >= 11 && peakHour < 17
					? { title: 'Дневной поток', subtitle: 'Музыка держит фокус и темп весь день' }
					: { title: 'Вечерний вайб', subtitle: 'Главные треки звучат на закате и вечером' };

	const topArtists = [...artistMap.values()]
		.sort((a, b) => b.plays - a.plays || b.sec - a.sec)
		.slice(0, 8)
		.map(a => ({
			name: a.name,
			plays: a.plays,
			minutes: Math.max(1, Math.round(a.sec / 60)),
			artwork: a.artwork,
		}));

	const topTracks = [...trackMap.values()]
		.sort((a, b) => b.plays - a.plays || b.sec - a.sec)
		.slice(0, 10)
		.map(t => ({
			trackId: t.trackId,
			title: t.title,
			artist: t.artist,
			artwork: t.artwork,
			plays: t.plays,
			minutes: Math.max(1, Math.round(t.sec / 60)),
			durationSec: t.durationSec,
			sources: t.sources,
		}));

	return {
		totalPlays: events.length,
		totalMinutes: Math.round(totalSec / 60),
		uniqueTracks: trackMap.size,
		uniqueArtists: artistMap.size,
		currentStreak,
		bestStreak,
		hourlyCounts,
		peakHour,
		vibeArchetype,
		topArtists,
		topTracks,
	};
}
