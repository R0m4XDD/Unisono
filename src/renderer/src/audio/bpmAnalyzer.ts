import type { Track } from './PlayerEngine';

const BPM_STORAGE_KEY = 'unisono-track-bpm-v1';
const MAX_STORED_ENTRIES = 1200;

interface StoredBpmRecord {
	bpm: number;
	updatedAt: number;
}

let memoryMap: Record<string, StoredBpmRecord> | null = null;

function makeTrackBpmKey(track: Pick<Track, 'id' | 'artist' | 'title'>): string {
	const artist = (track.artist || '').trim().toLowerCase();
	const title = (track.title || '').trim().toLowerCase();
	if (artist && title) return `${artist}|${title}`;
	return track.id;
}

function loadBpmMap(): Record<string, StoredBpmRecord> {
	if (memoryMap) return memoryMap;
	try {
		const raw = localStorage.getItem(BPM_STORAGE_KEY);
		if (raw) {
			const parsed = JSON.parse(raw) as Record<string, StoredBpmRecord>;
			if (parsed && typeof parsed === 'object') {
				memoryMap = parsed;
				return memoryMap;
			}
		}
	} catch {
		// ignore storage errors
	}
	memoryMap = {};
	return memoryMap;
}

function persistBpmMap(): void {
	if (!memoryMap) return;
	try {
		const keys = Object.keys(memoryMap);
		if (keys.length > MAX_STORED_ENTRIES) {
			const sorted = keys.sort(
				(a, b) => (memoryMap![a]?.updatedAt ?? 0) - (memoryMap![b]?.updatedAt ?? 0)
			);
			const toRemove = sorted.slice(0, keys.length - MAX_STORED_ENTRIES);
			for (const k of toRemove) delete memoryMap[k];
		}
		localStorage.setItem(BPM_STORAGE_KEY, JSON.stringify(memoryMap));
	} catch {
		// ignore
	}
}

export function saveMeasuredBpm(track: Pick<Track, 'id' | 'artist' | 'title'>, bpm: number): void {
	const clean = Math.round(Math.max(60, Math.min(200, bpm)));
	const map = loadBpmMap();
	map[makeTrackBpmKey(track)] = { bpm: clean, updatedAt: Date.now() };
	persistBpmMap();
}

function deterministicHash(str: string): number {
	let h = 2166136261;
	for (let i = 0; i < str.length; i++) {
		h ^= str.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return Math.abs(h);
}

export function estimateTrackBpm(track: Pick<Track, 'id' | 'artist' | 'title' | 'album'>): number {
	const text = `${track.title || ''} ${track.artist || ''} ${track.album || ''}`.toLowerCase();
	const offset = (deterministicHash(makeTrackBpmKey(track)) % 13) - 6; // -6 .. +6

	if (
		/(nightcore|sped\s*up|speed\s*up|dnb|drum\s*&?\s*bass|jungle|hyperpop|hardstyle)/i.test(text)
	) {
		return Math.max(145, Math.min(182, 164 + offset));
	}
	if (/(slowed|reverb|chopped|screwed)/i.test(text)) {
		return Math.max(66, Math.min(92, 78 + offset));
	}
	if (/(lo-?fi|ambient|chill|sleep|rain|study|piano|acoustic|ballad|lullaby)/i.test(text)) {
		return Math.max(70, Math.min(96, 84 + offset));
	}
	if (/(phonk|drift|house|techno|trance|club|edm|dance|rave|dubstep|electro|disco)/i.test(text)) {
		return Math.max(118, Math.min(144, 128 + offset));
	}
	if (/(metal|punk|rock|grunge|alternative|indie)/i.test(text)) {
		return Math.max(112, Math.min(150, 130 + offset));
	}
	if (/(drill|trap|rap|hip-?hop|freestyle|cypher)/i.test(text)) {
		return Math.max(88, Math.min(144, 102 + offset * 2));
	}
	// Neutral pop/modern baseline 98..126 BPM
	return 112 + (deterministicHash(makeTrackBpmKey(track)) % 29) - 14;
}

export function getTrackBpm(track: Pick<Track, 'id' | 'artist' | 'title' | 'album'>): {
	bpm: number;
	measured: boolean;
} {
	const map = loadBpmMap();
	const stored = map[makeTrackBpmKey(track)];
	if (stored && stored.bpm >= 60 && stored.bpm <= 200) {
		return { bpm: stored.bpm, measured: true };
	}
	return { bpm: estimateTrackBpm(track), measured: false };
}

export class LiveBpmTracker {
	private energyHistory: number[] = [];
	private peakTimes: number[] = [];
	private lastPeakAt = 0;
	private lockedBpm: number | null = null;
	private freqBuf: Uint8Array<ArrayBuffer> | null = null;

	public reset(): void {
		this.energyHistory = [];
		this.peakTimes = [];
		this.lastPeakAt = 0;
		this.lockedBpm = null;
	}

	public sample(analyser: AnalyserNode, nowMs: number): { bpm: number | null; locked: boolean } {
		const binCount = analyser.frequencyBinCount;
		if (!this.freqBuf || this.freqBuf.length !== binCount) {
			this.freqBuf = new Uint8Array(binCount);
		}
		analyser.getByteFrequencyData(this.freqBuf);

		// Kick & low-mid punch energy (bins 1..14)
		const maxBin = Math.min(15, binCount);
		let sum = 0;
		for (let i = 1; i < maxBin; i++) {
			sum += this.freqBuf[i];
		}
		const energy = sum / Math.max(1, maxBin - 1);

		this.energyHistory.push(energy);
		if (this.energyHistory.length > 36) {
			this.energyHistory.shift();
		}

		if (this.energyHistory.length < 12) {
			return { bpm: this.lockedBpm, locked: this.lockedBpm !== null };
		}

		let avg = 0;
		for (let i = 0; i < this.energyHistory.length; i++) {
			avg += this.energyHistory[i];
		}
		avg /= this.energyHistory.length;

		// Onset detection threshold with 260ms refractory window (up to ~230 BPM)
		if (energy > avg * 1.24 && energy > 52 && nowMs - this.lastPeakAt >= 260) {
			this.lastPeakAt = nowMs;
			this.peakTimes.push(nowMs);
			if (this.peakTimes.length > 44) {
				this.peakTimes.shift();
			}

			if (this.peakTimes.length >= 10) {
				const candidate = this.computeBpmFromPeaks();
				if (candidate !== null) {
					if (this.peakTimes.length >= 16) {
						this.lockedBpm = candidate;
						return { bpm: candidate, locked: true };
					}
					return { bpm: candidate, locked: false };
				}
			}
		}

		return { bpm: this.lockedBpm, locked: this.lockedBpm !== null };
	}

	private computeBpmFromPeaks(): number | null {
		// Histogram of inter-onset intervals folded into [72, 172] BPM (2-BPM buckets)
		const buckets = new Map<number, { weight: number; sumBpm: number }>();
		const peaks = this.peakTimes;

		for (let i = 0; i < peaks.length; i++) {
			// Compare with up to 4 subsequent peaks to capture missed beats
			const limit = Math.min(peaks.length, i + 5);
			for (let j = i + 1; j < limit; j++) {
				const dtMs = peaks[j] - peaks[i];
				if (dtMs < 240 || dtMs > 2400) continue;
				let bpm = 60000 / dtMs;
				while (bpm < 72) bpm *= 2;
				while (bpm > 172) bpm /= 2;
				const bucketKey = Math.round(bpm / 2) * 2;
				// Favor musically natural 85..155 range slightly
				const weight = bpm >= 85 && bpm <= 155 ? 1.15 : 0.9;
				const prev = buckets.get(bucketKey);
				if (prev) {
					prev.weight += weight;
					prev.sumBpm += bpm * weight;
				} else {
					buckets.set(bucketKey, { weight, sumBpm: bpm * weight });
				}
			}
		}

		let bestKey = 0;
		let bestWeight = 0;
		let bestAvg = 0;
		for (const [key, entry] of buckets.entries()) {
			// Smooth with immediate neighbor buckets (+2/-2 BPM)
			const neighborPrev = buckets.get(key - 2)?.weight ?? 0;
			const neighborNext = buckets.get(key + 2)?.weight ?? 0;
			const combined = entry.weight + (neighborPrev + neighborNext) * 0.45;
			if (combined > bestWeight) {
				bestWeight = combined;
				bestKey = key;
				bestAvg = entry.sumBpm / entry.weight;
			}
		}

		if (bestKey <= 0 || bestWeight < 4) return null;
		return Math.round(bestAvg);
	}
}
