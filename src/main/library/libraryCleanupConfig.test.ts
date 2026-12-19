import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('electron', () => ({
	app: {
		getPath: vi.fn(() => os.tmpdir()),
	},
}));

import {
	libraryCleanupConfig,
	clampMinDurationSec,
	normalizeCleanupPath,
} from './libraryCleanupConfig';

describe('libraryCleanupConfig', () => {
	let tempFile = '';

	beforeEach(() => {
		tempFile = path.join(
			os.tmpdir(),
			`unisono-cleanup-test-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
		);
		libraryCleanupConfig.resetForTests(tempFile);
	});

	afterEach(() => {
		try {
			if (tempFile && fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
		} catch {
			// ignore
		}
	});

	it('clamps minDurationSec into safe range', () => {
		expect(clampMinDurationSec(-5)).toBe(0);
		expect(clampMinDurationSec(14.6)).toBe(15);
		expect(clampMinDurationSec(9999)).toBe(600);
	});

	it('stores and clears ignored paths case-insensitively', () => {
		const sample = 'G:\\osu_Test_Songs\\100101 Test\\hitsound.wav';
		expect(libraryCleanupConfig.isPathIgnored(sample)).toBe(false);

		const afterAdd = libraryCleanupConfig.addIgnoredPaths([sample, sample.toUpperCase()]);
		expect(afterAdd.ignoredCount).toBe(1);
		expect(libraryCleanupConfig.isPathIgnored(sample.toLowerCase())).toBe(true);
		expect(normalizeCleanupPath(sample)).toBe(normalizeCleanupPath(sample.toUpperCase()));

		const afterClear = libraryCleanupConfig.clearIgnoredPaths();
		expect(afterClear.ignoredCount).toBe(0);
		expect(libraryCleanupConfig.isPathIgnored(sample)).toBe(false);
	});

	it('persists minDurationSec updates', () => {
		const res = libraryCleanupConfig.setMinDurationSec(15);
		expect(res.minDurationSec).toBe(15);
		expect(libraryCleanupConfig.getMinDurationSec()).toBe(15);
	});
});
