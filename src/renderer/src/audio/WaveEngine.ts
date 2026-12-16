import { Track } from './PlayerEngine';
import { unisono } from '../unisono';
import { UnifiedTrack, WaveMode } from '../../../shared/types';
import { useBlacklistStore, isTrackBlacklisted } from '../store/blacklistStore';

export type WaveFeedbackType = 'complete' | 'early_skip' | 'like' | 'dislike';

interface HistoryEntry {
	id: string;
	artist: string;
	playedAt: number;
}

interface PersistedWaveProfile {
	dislikedIds: string[];
	artistWeights: Record<string, number>;
	recentHistory: HistoryEntry[];
}

interface SessionAnchor {
	track: Track;
	weight: number;
	addedAt: number;
}

const PROFILE_STORAGE_KEY = 'unisono-wave-profile-v1';
const WAVE_MODE_STORAGE_KEY = 'unisono-wave-mode';
const ONLINE_PROVIDERS = new Set(['ytmusic', 'soundcloud', 'spotify', 'deezer']);
const TRACK_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 дней
const FAMILIAR_COOLDOWN_MS = 2 * 60 * 60 * 1000; // 2 часа в режиме "Любимое"
const MAX_HISTORY_ITEMS = 500;
const NOISE_TAGS_REGEX =
	/\s*[\(\[](?:slowed(?:\s*\+\s*reverb)?|speed\s*up|sped\s*up|extended(?:\s*version)?|bass\s*boosted|remix|reverb|nightcore)[^\)\]]*[\)\]]\s*/gi;

function normalizeKey(value: string): string {
	return value
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s]/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function primaryArtistKey(artist: string): string {
	const first = artist.split(/,|&|feat\.?|ft\.?|×|x\s/i)[0] ?? artist;
	return normalizeKey(first);
}

function isLongMixOrNoise(track: UnifiedTrack): boolean {
	const title = (track.title || '').toLowerCase();
	const bad = ['1 hour', '2 hour', 'compilation', 'megamix', 'medley', 'full album', 'mashup'];
	if (bad.some(word => title.includes(word))) return true;
	return track.duration > 600;
}

function buildFallbackQuery(track: Track): string {
	const title = (track.title || '').replace(/\s+/g, ' ').trim();
	const sep = title.match(/^(.+?)\s+[-–—]{1,2}\s+(.+)$/);
	if (sep) {
		const extracted = sep[1].replace(NOISE_TAGS_REGEX, ' ').trim();
		if (extracted.length > 0) return extracted;
	}
	const cleaned = title.replace(NOISE_TAGS_REGEX, ' ').trim();
	return cleaned.length > 0 ? cleaned : (track.artist || '').trim();
}

function unifiedToWaveTrack(t: UnifiedTrack): Track {
	return {
		id: t.id,
		title: t.title,
		artist: t.artists.join(', '),
		album: t.album,
		duration: t.duration,
		url: '',
		artwork: t.cover,
		sources: (t.sources ?? []).filter(s => ONLINE_PROVIDERS.has(s.providerId)),
		isWave: true,
	};
}

export class WaveEngine {
	private profile: PersistedWaveProfile;
	private sessionArtistDrift: Map<string, number> = new Map();
	private sessionAnchors: SessionAnchor[] = [];
	private recentSessionArtists: string[] = [];

	constructor() {
		this.profile = this.loadProfile();
	}

	private loadProfile(): PersistedWaveProfile {
		try {
			const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
			if (!raw) {
				return { dislikedIds: [], artistWeights: {}, recentHistory: [] };
			}
			const parsed = JSON.parse(raw) as Partial<PersistedWaveProfile>;
			return {
				dislikedIds: Array.isArray(parsed.dislikedIds) ? parsed.dislikedIds : [],
				artistWeights:
					parsed.artistWeights && typeof parsed.artistWeights === 'object'
						? parsed.artistWeights
						: {},
				recentHistory: Array.isArray(parsed.recentHistory) ? parsed.recentHistory : [],
			};
		} catch {
			return { dislikedIds: [], artistWeights: {}, recentHistory: [] };
		}
	}

	private saveProfile(): void {
		try {
			localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(this.profile));
		} catch {
			// Ignore storage errors
		}
	}

	public loadMode(): WaveMode {
		try {
			const saved = localStorage.getItem(WAVE_MODE_STORAGE_KEY);
			if (saved === 'balanced' || saved === 'familiar' || saved === 'discovery') {
				return saved;
			}
		} catch {
			// Ignore
		}
		return 'balanced';
	}

	public saveMode(mode: WaveMode): void {
		try {
			localStorage.setItem(WAVE_MODE_STORAGE_KEY, mode);
		} catch {
			// Ignore
		}
	}

	public recordPlayStart(track: Track): void {
		const artistKey = primaryArtistKey(track.artist || '');
		if (artistKey) {
			this.recentSessionArtists.push(artistKey);
			if (this.recentSessionArtists.length > 8) {
				this.recentSessionArtists.shift();
			}
		}

		const now = Date.now();
		this.profile.recentHistory = [
			...this.profile.recentHistory.filter(h => h.id !== track.id),
			{ id: track.id, artist: artistKey, playedAt: now },
		].slice(-MAX_HISTORY_ITEMS);
		this.saveProfile();
	}

	public recordFeedback(track: Track, type: WaveFeedbackType): void {
		const artistKey = primaryArtistKey(track.artist || '');
		const currentSession = this.sessionArtistDrift.get(artistKey) ?? 0;
		const currentLongTerm = this.profile.artistWeights[artistKey] ?? 0;

		if (type === 'like') {
			if (artistKey) {
				this.sessionArtistDrift.set(artistKey, Math.min(12, currentSession + 3.0));
				this.profile.artistWeights[artistKey] = Math.min(20, currentLongTerm + 2.0);
			}
			this.pushAnchor(track, 3.0);
		} else if (type === 'complete') {
			if (artistKey) {
				this.sessionArtistDrift.set(artistKey, Math.min(12, currentSession + 1.2));
				this.profile.artistWeights[artistKey] = Math.min(20, currentLongTerm + 0.8);
			}
			this.pushAnchor(track, 1.5);
		} else if (type === 'early_skip') {
			if (artistKey) {
				this.sessionArtistDrift.set(artistKey, Math.max(-10, currentSession - 2.0));
				this.profile.artistWeights[artistKey] = Math.max(-10, currentLongTerm - 0.8);
			}
			this.sessionAnchors = this.sessionAnchors.filter(a => a.track.id !== track.id);
		} else if (type === 'dislike') {
			if (!this.profile.dislikedIds.includes(track.id)) {
				this.profile.dislikedIds.push(track.id);
			}
			if (artistKey) {
				this.sessionArtistDrift.set(artistKey, Math.max(-12, currentSession - 4.5));
				this.profile.artistWeights[artistKey] = Math.max(-12, currentLongTerm - 3.0);
			}
			this.sessionAnchors = this.sessionAnchors.filter(a => a.track.id !== track.id);
		}

		this.saveProfile();
	}

	private pushAnchor(track: Track, weight: number): void {
		this.sessionAnchors = [
			...this.sessionAnchors.filter(a => a.track.id !== track.id),
			{ track, weight, addedAt: Date.now() },
		]
			.sort((a, b) => b.weight - a.weight || b.addedAt - a.addedAt)
			.slice(0, 5);
	}

	private async fetchNativeCandidates(seed: Track): Promise<UnifiedTrack[]> {
		const sources = seed.sources ?? [];
		const requests: Array<Promise<UnifiedTrack[]>> = [];

		const scSource = sources.find(s => s.providerId === 'soundcloud');
		if (scSource?.trackId || scSource?.providerTrackId) {
			requests.push(
				unisono.providers.getRelated('soundcloud', scSource.trackId || scSource.providerTrackId!)
			);
		}

		const ytSource = sources.find(s => s.providerId === 'ytmusic');
		if (ytSource?.trackId || ytSource?.providerTrackId) {
			requests.push(
				unisono.providers.getRelated('ytmusic', ytSource.trackId || ytSource.providerTrackId!)
			);
		}

		const dzSource = sources.find(s => s.providerId === 'deezer');
		if (dzSource?.trackId || dzSource?.providerTrackId) {
			requests.push(
				unisono.providers.getRelated('deezer', dzSource.trackId || dzSource.providerTrackId!)
			);
		}

		const results: UnifiedTrack[] = [];
		if (requests.length > 0) {
			const settled = await Promise.allSettled(requests);
			for (const res of settled) {
				if (res.status === 'fulfilled' && Array.isArray(res.value)) {
					results.push(...res.value);
				}
			}
		}

		// Фолбэк на поиск, если нативные рекомендации пустые
		if (results.length < 4) {
			try {
				const artistQuery = (seed.artist || '').trim();
				const query =
					artistQuery && artistQuery.toLowerCase() !== 'unknown artist'
						? artistQuery
						: buildFallbackQuery(seed);
				if (query) {
					const searched = await unisono.providers.searchAll(query);
					results.push(...searched);
				}
			} catch {
				// Ignore fallback error
			}
		}

		return results;
	}

	public async getNextBatch(params: {
		seedTrack: Track;
		queue: Track[];
		sessionPlayedIds: Set<string>;
		mode: WaveMode;
		count?: number;
	}): Promise<Track[]> {
		const { seedTrack, queue, sessionPlayedIds, mode, count = 3 } = params;

		// Выбираем до 2 якорных треков: текущий + лучший позитивный якорь сессии
		const seeds: Track[] = [seedTrack];
		const extraAnchor = this.sessionAnchors.find(a => a.track.id !== seedTrack.id)?.track;
		if (extraAnchor) {
			seeds.push(extraAnchor);
		}

		const candidatePromises = seeds.map(s => this.fetchNativeCandidates(s));
		const settled = await Promise.allSettled(candidatePromises);

		const rawCandidates: Array<{
			track: UnifiedTrack;
			rankIndex: number;
			fromFavorites?: boolean;
		}> = [];
		for (const res of settled) {
			if (res.status === 'fulfilled') {
				res.value.forEach((t, idx) => rawCandidates.push({ track: t, rankIndex: idx }));
			}
		}

		// В режиме "Любимое" подмешиваем треки из Избранного
		if (mode === 'familiar') {
			try {
				const favs = await unisono.favorites.list();
				favs.forEach((t, idx) =>
					rawCandidates.push({ track: t, rankIndex: idx, fromFavorites: true })
				);
			} catch {
				// Ignore
			}
		}

		const now = Date.now();
		const cooldownMs = mode === 'familiar' ? FAMILIAR_COOLDOWN_MS : TRACK_COOLDOWN_MS;
		const dislikedSet = new Set(this.profile.dislikedIds);
		const queueIdSet = new Set(queue.map(t => t.id));
		const queueTitleSet = new Set(queue.map(t => normalizeKey(`${t.artist} ${t.title}`)));
		const cooldownIdSet = new Set(
			this.profile.recentHistory.filter(h => now - h.playedAt < cooldownMs).map(h => h.id)
		);

		const seenCandidateIds = new Set<string>();
		const blacklistSnapshot = useBlacklistStore.getState();
		const scored: Array<{ track: UnifiedTrack; score: number; artistKey: string }> = [];

		for (const item of rawCandidates) {
			const t = item.track;
			if (!t || !t.id || seenCandidateIds.has(t.id)) continue;
			seenCandidateIds.add(t.id);

			if (dislikedSet.has(t.id)) continue;
			if (isTrackBlacklisted(t, blacklistSnapshot)) continue;
			if (queueIdSet.has(t.id) || sessionPlayedIds.has(t.id)) continue;
			if (isLongMixOrNoise(t)) continue;

			const hasOnline = (t.sources ?? []).some(s => ONLINE_PROVIDERS.has(s.providerId));
			if (!hasOnline) continue;

			const titleSig = normalizeKey(`${t.artists.join(' ')} ${t.title}`);
			if (queueTitleSet.has(titleSig)) continue;

			const isRecentlyPlayed = cooldownIdSet.has(t.id);
			if (isRecentlyPlayed && mode !== 'familiar') continue;

			const artistKey = primaryArtistKey(t.artists[0] || '');
			const sessionWeight = this.sessionArtistDrift.get(artistKey) ?? 0;
			const longTermWeight = this.profile.artistWeights[artistKey] ?? 0;

			// Базовый скор от позиции в нативных рекомендациях (чем выше, тем лучше)
			let score =
				Math.max(0.5, 6 - item.rankIndex * 0.22) + (t.providerId === 'soundcloud' ? 2.5 : 0);

			// Short-term drift (быстрая подстройка сессии) + long-term профиль
			score += sessionWeight * 1.4 + longTermWeight * 0.45;

			// Модификаторы характера волны
			if (mode === 'familiar') {
				if (item.fromFavorites) score += 4.0;
				if (longTermWeight > 0) score += 2.0;
			} else if (mode === 'discovery') {
				if (longTermWeight > 0 || isRecentlyPlayed) score -= 2.5;
				if (longTermWeight === 0 && sessionWeight === 0) score += 2.5;
			} else {
				// Баланс: лёгкий контролируемый шум (exploration ~25%)
				score += (Math.random() - 0.35) * 2.2;
			}

			// Штраф за недавнее повторение артиста в текущей сессии
			const recentIdx = this.recentSessionArtists.lastIndexOf(artistKey);
			if (recentIdx !== -1) {
				const distanceFromEnd = this.recentSessionArtists.length - 1 - recentIdx;
				if (distanceFromEnd === 0) score -= 8.0;
				else if (distanceFromEnd <= 2) score -= 4.5;
				else if (distanceFromEnd <= 4) score -= 2.0;
			}

			scored.push({ track: t, score, artistKey });
		}

		// Финальный ре-ранкер: сортируем по скору и не ставим одного артиста подряд в буфере
		scored.sort((a, b) => b.score - a.score);

		const picked: Track[] = [];
		const pickedArtists = new Set<string>();

		for (const cand of scored) {
			if (picked.length >= count) break;
			if (cand.artistKey && pickedArtists.has(cand.artistKey) && scored.length > count * 2) {
				continue;
			}
			picked.push(unifiedToWaveTrack(cand.track));
			if (cand.artistKey) pickedArtists.add(cand.artistKey);
		}

		// Если после строгой диверсификации недобрали до count — добираем лучшими оставшимися
		if (picked.length < count) {
			const pickedIds = new Set(picked.map(t => t.id));
			for (const cand of scored) {
				if (picked.length >= count) break;
				if (pickedIds.has(cand.track.id)) continue;
				picked.push(unifiedToWaveTrack(cand.track));
				pickedIds.add(cand.track.id);
			}
		}

		if (picked.length === 0 && rawCandidates.length > 0) {
			for (const item of rawCandidates) {
				const t = item.track;
				if (!t || !t.id || dislikedSet.has(t.id) || queueIdSet.has(t.id)) continue;
				if (isTrackBlacklisted(t, blacklistSnapshot)) continue;
				const hasOnline = (t.sources ?? []).some(s => ONLINE_PROVIDERS.has(s.providerId));
				if (!hasOnline) continue;
				picked.push(unifiedToWaveTrack(t));
				if (picked.length >= count) break;
			}
		}

		console.log(
			`[WaveEngine] seed="${seedTrack.title}" raw=${rawCandidates.length} picked=${picked.length}`
		);
		return picked;
	}
}

export const waveEngine = new WaveEngine();
