import { describe, it, expect } from 'vitest';
import { AUTO_EQ_PRESETS, getAutoEqPresetById, searchAutoEqPresets } from './autoEqPresets';

describe('autoEqPresets catalog integrity', () => {
	it('has at least 45 presets with unique IDs and valid 10-band curves', () => {
		expect(AUTO_EQ_PRESETS.length).toBeGreaterThanOrEqual(45);
		const ids = new Set<string>();
		for (const preset of AUTO_EQ_PRESETS) {
			expect(ids.has(preset.id)).toBe(false);
			ids.add(preset.id);
			expect(preset.brand.trim().length).toBeGreaterThan(0);
			expect(preset.model.trim().length).toBeGreaterThan(0);
			expect(preset.gains).toHaveLength(10);
			for (const g of preset.gains) {
				expect(g).toBeGreaterThanOrEqual(-12);
				expect(g).toBeLessThanOrEqual(12);
			}
			expect(preset.preamp).toBeGreaterThanOrEqual(-12);
			expect(preset.preamp).toBeLessThanOrEqual(0);
		}
	});

	it('covers all requested popular brands and headphone classes', () => {
		const brands = new Set(AUTO_EQ_PRESETS.map(p => p.brand.toLowerCase()));
		for (const required of [
			'sony',
			'apple',
			'sennheiser',
			'beyerdynamic',
			'hyperx',
			'logitech',
			'razer',
		]) {
			expect(brands.has(required)).toBe(true);
		}
		expect(searchAutoEqPresets('earpods').length).toBeGreaterThan(0);
		expect(searchAutoEqPresets('iem').length).toBeGreaterThanOrEqual(5);
	});

	it('finds models by brand, model, alias and category filter', () => {
		expect(searchAutoEqPresets('xm5').some(p => p.id === 'sony-wh-1000xm5')).toBe(true);
		expect(searchAutoEqPresets('dt 770')[0]?.id).toBe('beyerdynamic-dt-770-pro');
		expect(searchAutoEqPresets('cloud 2').some(p => p.id === 'hyperx-cloud-2')).toBe(true);
		expect(searchAutoEqPresets('airpods pro 2')[0]?.id).toBe('apple-airpods-pro-2');

		const gamingOnly = searchAutoEqPresets('', 'gaming');
		expect(gamingOnly.length).toBeGreaterThan(0);
		expect(gamingOnly.every(p => p.category === 'gaming')).toBe(true);

		expect(searchAutoEqPresets('nonexistent-model-xyz')).toEqual([]);
	});

	it('resolves preset by id safely', () => {
		expect(getAutoEqPresetById('sony-wh-1000xm4')?.brand).toBe('Sony');
		expect(getAutoEqPresetById(null)).toBeUndefined();
		expect(getAutoEqPresetById('missing-id')).toBeUndefined();
	});
});
