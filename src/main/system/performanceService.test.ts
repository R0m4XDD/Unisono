import { describe, it, expect } from 'vitest';
import { formatMetricsFromAppMetrics, normalizePerformanceConfig } from './performanceService';
import { DEFAULT_GAME_PROCESSES } from './gameWatcher';

describe('Performance Service (Max Performance / Gaming Mode)', () => {
	it('normalizes partial or invalid config safely with sensible defaults', () => {
		expect(normalizePerformanceConfig(null)).toEqual({
			enabled: false,
			disableHardwareAcceleration: false,
			hibernateUiInTray: true,
			lowCpuPriority: true,
			pauseDiscordRpc: true,
			autoOnGame: true,
			autoHideToTrayOnGame: false,
		});

		expect(
			normalizePerformanceConfig({
				enabled: true,
				disableHardwareAcceleration: true,
				autoHideToTrayOnGame: true,
				pauseDiscordRpc: false,
			})
		).toMatchObject({
			enabled: true,
			disableHardwareAcceleration: true,
			autoHideToTrayOnGame: true,
			pauseDiscordRpc: false,
			hibernateUiInTray: true,
			lowCpuPriority: true,
		});
	});

	it('aggregates Electron process RAM metrics accurately', () => {
		const res = formatMetricsFromAppMetrics(
			[
				{ type: 'Browser', memory: { workingSetSize: 65 * 1024 } },
				{ type: 'Tab', memory: { workingSetSize: 120 * 1024 } },
				{ type: 'GPU', memory: { workingSetSize: 180 * 1024 } },
				{ type: 'Utility', memory: { workingSetSize: 25 * 1024 } },
			],
			{
				cpuPriority: 'below_normal',
				hwAccelDisabled: false,
				runtimeActive: true,
			}
		);

		expect(res.totalRamMb).toBe(390);
		expect(res.gpuRamMb).toBe(180);
		expect(res.rendererRamMb).toBe(120);
		expect(res.processCount).toBe(4);
		expect(res.cpuPriority).toBe('below_normal');
		expect(res.runtimeActive).toBe(true);
	});

	it('includes Neverness to Everness in DEFAULT_GAME_PROCESSES', () => {
		expect(DEFAULT_GAME_PROCESSES).toContain('ht-win64-shipping.exe');
		expect(DEFAULT_GAME_PROCESSES).toContain('nte.exe');
	});
});
