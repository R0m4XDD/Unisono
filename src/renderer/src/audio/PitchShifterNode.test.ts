import { describe, it, expect } from 'vitest';
import {
	clampTempo,
	clampPitchSemitones,
	semitonesToRatio,
	computeEffectivePlayback,
	computePitchModulatorParams,
	generatePitchModulationTables,
} from './PitchShifterNode';

describe('Pitch & Tempo DSP helpers', () => {
	it('clamps tempo and pitch semitones accurately', () => {
		expect(clampTempo(0.1)).toBe(0.5);
		expect(clampTempo(2.5)).toBe(1.5);
		expect(clampTempo(0.844)).toBe(0.84);
		expect(clampTempo(Number.NaN)).toBe(1);

		expect(clampPitchSemitones(-20)).toBe(-6);
		expect(clampPitchSemitones(18)).toBe(6);
		expect(clampPitchSemitones(1.4)).toBe(1.5);
		expect(clampPitchSemitones(Number.NaN)).toBe(0);
	});

	it('computes exact musical pitch ratios', () => {
		expect(semitonesToRatio(0)).toBeCloseTo(1, 6);
		expect(semitonesToRatio(12)).toBeCloseTo(2, 6);
		expect(semitonesToRatio(-12)).toBeCloseTo(0.5, 6);
		expect(semitonesToRatio(7)).toBeCloseTo(1.498307, 5);
	});

	it('preserves vibe preset speed when manual tempo is untouched', () => {
		expect(
			computeEffectivePlayback({
				vibePreset: 'slowed-reverb',
				tempo: 1,
				tempoOverride: false,
				pitchSemitones: 0,
				preservePitch: true,
			})
		).toEqual({
			playbackRate: 0.84,
			preservesPitch: false,
			pitchShiftSemitones: 0,
			speedSource: 'vibe',
		});

		expect(
			computeEffectivePlayback({
				vibePreset: 'nightcore',
				tempo: 1,
				tempoOverride: false,
				pitchSemitones: 0,
				preservePitch: true,
			})
		).toEqual({
			playbackRate: 1.22,
			preservesPitch: false,
			pitchShiftSemitones: 0,
			speedSource: 'vibe',
		});
	});

	it('supports fully independent manual tempo and pitch', () => {
		expect(
			computeEffectivePlayback({
				vibePreset: 'off',
				tempo: 0.85,
				pitchSemitones: 2.5,
				preservePitch: true,
			})
		).toEqual({
			playbackRate: 0.85,
			preservesPitch: true,
			pitchShiftSemitones: 2.5,
			speedSource: 'manual',
		});

		// Vinyl-linked mode (preservesPitch = false)
		expect(
			computeEffectivePlayback({
				vibePreset: 'off',
				tempo: 0.9,
				pitchSemitones: 0,
				preservePitch: false,
			})
		).toEqual({
			playbackRate: 0.9,
			preservesPitch: false,
			pitchShiftSemitones: 0,
			speedSource: 'manual',
		});

		// Explicit manual 1.0x override while keeping Slowed+Reverb tone/hall
		expect(
			computeEffectivePlayback({
				vibePreset: 'slowed-reverb',
				tempo: 1,
				tempoOverride: true,
				pitchSemitones: -2,
				preservePitch: true,
			})
		).toEqual({
			playbackRate: 1,
			preservesPitch: true,
			pitchShiftSemitones: -2,
			speedSource: 'manual',
		});
	});

	it('computes accurate modulator params and bypasses at 0 semitones', () => {
		const bypassed = computePitchModulatorParams(0, 48000);
		expect(bypassed.active).toBe(false);
		expect(bypassed.modPlaybackRate).toBe(0);
		expect(bypassed.delayDepth).toBe(0);

		const up = computePitchModulatorParams(3, 48000);
		expect(up.active).toBe(true);
		expect(up.ratio).toBeCloseTo(Math.pow(2, 3 / 12), 6);
		expect(up.delayDepth).toBeLessThan(0);
		expect(up.modPlaybackRate).toBeGreaterThan(0);

		const down = computePitchModulatorParams(-3, 48000);
		expect(down.active).toBe(true);
		expect(down.ratio).toBeCloseTo(Math.pow(2, -3 / 12), 6);
		expect(down.delayDepth).toBeGreaterThan(0);
		expect(down.modPlaybackRate).toBeGreaterThan(0);
	});

	it('generates click-free equal-power modulation tables with zero guard at wrap boundary', () => {
		const { winA, winB, rampA, rampB } = generatePitchModulationTables(4096);
		// Wrap boundary must be strictly zeroed to prevent sawtooth reset clicks
		expect(winA[0]).toBe(0);
		expect(winA[4095]).toBe(0);
		expect(winB[2048]).toBe(0);
		expect(winB[2047]).toBe(0);

		// Ramps stay within [-0.5, +0.5]
		for (let i = 0; i < 4096; i++) {
			expect(rampA[i]).toBeGreaterThanOrEqual(-0.5);
			expect(rampA[i]).toBeLessThanOrEqual(0.5);
			expect(rampB[i]).toBeGreaterThanOrEqual(-0.5);
			expect(rampB[i]).toBeLessThanOrEqual(0.5);

			// Equal-power sum stays very close to 1 across the entire cycle
			const powerSum = winA[i] * winA[i] + winB[i] * winB[i];
			expect(powerSum).toBeGreaterThan(0.95);
			expect(powerSum).toBeLessThanOrEqual(1.01);
		}
	});
});
