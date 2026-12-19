import { describe, it, expect, vi } from 'vitest';

vi.mock('../cache/AudioCacheService', () => ({
	audioCache: {
		isEnabled: vi.fn(() => false),
		storeCompleteBuffer: vi.fn(() => false),
	},
}));

vi.mock('../network/NetworkProxyService', () => ({
	getUpstreamProxyAgent: vi.fn(() => undefined),
}));

import {
	parseByteRange,
	mergeByteRanges,
	isRangeCovered,
	isFullyCovered,
} from './ProgressiveStreamManager';

describe('ProgressiveStreamManager range math', () => {
	it('parses open, closed, and suffix byte ranges', () => {
		expect(parseByteRange('bytes=0-')).toEqual({ start: 0 });
		expect(parseByteRange('bytes=100-500')).toEqual({ start: 100, end: 500 });
		expect(parseByteRange('bytes=100-9999', 1000)).toEqual({ start: 100, end: 999 });
		expect(parseByteRange('bytes=-200', 1000)).toEqual({ start: 800, end: 999 });
		expect(parseByteRange('invalid')).toBeNull();
	});

	it('merges overlapping and adjacent ranges cleanly', () => {
		const merged = mergeByteRanges([
			{ start: 500, end: 999 },
			{ start: 0, end: 499 },
			{ start: 200, end: 600 },
		]);
		expect(merged).toEqual([{ start: 0, end: 999 }]);
		expect(isRangeCovered(merged, 100, 800)).toBe(true);
		expect(isFullyCovered(merged, 1000)).toBe(true);
	});

	it('reports gaps as not fully covered', () => {
		const merged = mergeByteRanges([
			{ start: 0, end: 499 },
			{ start: 600, end: 999 },
		]);
		expect(merged).toEqual([
			{ start: 0, end: 499 },
			{ start: 600, end: 999 },
		]);
		expect(isRangeCovered(merged, 0, 650)).toBe(false);
		expect(isFullyCovered(merged, 1000)).toBe(false);
	});
});
