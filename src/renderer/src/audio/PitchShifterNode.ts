import type { VibePresetId } from './PlayerEngine';

export const TEMPO_MIN = 0.5;
export const TEMPO_MAX = 1.5;
export const PITCH_MIN_SEMITONES = -6;
export const PITCH_MAX_SEMITONES = 6;

const WINDOW_SECONDS = 0.08;
const MIN_DELAY_SECONDS = 0.006;
const MAX_DELAY_SECONDS = 0.25;
const LUT_SIZE = 4096;
const EDGE_GUARD = 0.015;

export function clampTempo(value: number): number {
	if (!Number.isFinite(value)) return 1;
	const clamped = Math.max(TEMPO_MIN, Math.min(TEMPO_MAX, value));
	return Math.round(clamped * 100) / 100;
}

export function clampPitchSemitones(value: number): number {
	if (!Number.isFinite(value)) return 0;
	const clamped = Math.max(PITCH_MIN_SEMITONES, Math.min(PITCH_MAX_SEMITONES, value));
	return Math.round(clamped * 2) / 2;
}

export function semitonesToRatio(semitones: number): number {
	return Math.pow(2, semitones / 12);
}

export interface PlaybackSpeedInput {
	vibePreset: VibePresetId;
	tempo?: number;
	tempoOverride?: boolean;
	pitchSemitones?: number;
	preservePitch?: boolean;
}

export interface EffectivePlayback {
	playbackRate: number;
	preservesPitch: boolean;
	pitchShiftSemitones: number;
	speedSource: 'manual' | 'vibe' | 'default';
}

export function computeEffectivePlayback(input: PlaybackSpeedInput): EffectivePlayback {
	const tempo = clampTempo(input.tempo ?? 1);
	const pitchSemitones = clampPitchSemitones(input.pitchSemitones ?? 0);
	const preservePitch = input.preservePitch !== false;
	const hasManualTempo = Boolean(input.tempoOverride) || Math.abs(tempo - 1) >= 0.005;
	const hasManualPitch = Math.abs(pitchSemitones) >= 0.05;

	let playbackRate = 1;
	let preservesPitch = preservePitch;
	let speedSource: EffectivePlayback['speedSource'] = 'default';

	if (hasManualTempo) {
		playbackRate = tempo;
		preservesPitch = preservePitch;
		speedSource =
			Math.abs(tempo - 1) >= 0.005 ||
			input.vibePreset === 'slowed-reverb' ||
			input.vibePreset === 'nightcore'
				? 'manual'
				: 'default';
	} else if (input.vibePreset === 'slowed-reverb') {
		playbackRate = 0.84;
		preservesPitch = false;
		speedSource = 'vibe';
	} else if (input.vibePreset === 'nightcore') {
		playbackRate = 1.22;
		preservesPitch = false;
		speedSource = 'vibe';
	}

	return {
		playbackRate,
		preservesPitch,
		pitchShiftSemitones: hasManualPitch ? pitchSemitones : 0,
		speedSource,
	};
}

export interface PitchModulatorParams {
	active: boolean;
	ratio: number;
	modFreqHz: number;
	modPlaybackRate: number;
	delayDepth: number;
}

export function computePitchModulatorParams(
	semitones: number,
	sampleRate: number
): PitchModulatorParams {
	const clamped = clampPitchSemitones(semitones);
	if (Math.abs(clamped) < 0.05 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
		return {
			active: false,
			ratio: 1,
			modFreqHz: 0,
			modPlaybackRate: 0,
			delayDepth: 0,
		};
	}

	const ratio = semitonesToRatio(clamped);
	const modFreqHz = Math.abs(1 - ratio) / WINDOW_SECONDS;
	const modPlaybackRate = (modFreqHz * LUT_SIZE) / sampleRate;
	// Pitch up (ratio > 1) requires downward-sloping delay; pitch down requires upward-sloping delay
	const delayDepth = ratio > 1 ? -WINDOW_SECONDS : WINDOW_SECONDS;

	return {
		active: true,
		ratio,
		modFreqHz,
		modPlaybackRate,
		delayDepth,
	};
}

export interface PitchModulationTables {
	rampA: Float32Array;
	rampB: Float32Array;
	winA: Float32Array;
	winB: Float32Array;
}

function evalGuardedSineWindow(phase: number): number {
	const p = ((phase % 1) + 1) % 1;
	if (p <= EDGE_GUARD || p >= 1 - EDGE_GUARD) return 0;
	const u = (p - EDGE_GUARD) / (1 - 2 * EDGE_GUARD);
	return Math.sin(Math.PI * u);
}

export function generatePitchModulationTables(size: number = LUT_SIZE): PitchModulationTables {
	const rampA = new Float32Array(size);
	const rampB = new Float32Array(size);
	const winA = new Float32Array(size);
	const winB = new Float32Array(size);

	for (let i = 0; i < size; i++) {
		const phaseA = i / size;
		const phaseB = (phaseA + 0.5) % 1;
		rampA[i] = phaseA - 0.5;
		rampB[i] = phaseB - 0.5;
		winA[i] = evalGuardedSineWindow(phaseA);
		winB[i] = evalGuardedSineWindow(phaseB);
	}

	return { rampA, rampB, winA, winB };
}

/**
 * Pure Web Audio API stereo-preserving dual-tap granular delay-line pitch shifter.
 * Uses a single 4-channel phase-locked modulation buffer for zero-click crossfading
 * and bit-transparent zero-latency dry bypass when pitch === 0 semitones.
 */
export class PitchShifterNode {
	public readonly input: GainNode;
	public readonly output: GainNode;

	private readonly ctx: AudioContext;
	private readonly dryGain: GainNode;
	private readonly wetGain: GainNode;
	private readonly delayA: DelayNode;
	private readonly delayB: DelayNode;
	private readonly tapGainA: GainNode;
	private readonly tapGainB: GainNode;
	private readonly depthGainA: GainNode;
	private readonly depthGainB: GainNode;
	private readonly modSource: AudioBufferSourceNode;
	private currentSemitones: number = 0;

	constructor(ctx: AudioContext) {
		this.ctx = ctx;
		this.input = ctx.createGain();
		this.output = ctx.createGain();

		this.dryGain = ctx.createGain();
		this.dryGain.gain.value = 1;

		this.wetGain = ctx.createGain();
		this.wetGain.gain.value = 0;

		const baseDelay = MIN_DELAY_SECONDS + WINDOW_SECONDS / 2;
		this.delayA = ctx.createDelay(MAX_DELAY_SECONDS);
		this.delayA.delayTime.value = baseDelay;

		this.delayB = ctx.createDelay(MAX_DELAY_SECONDS);
		this.delayB.delayTime.value = baseDelay;

		this.tapGainA = ctx.createGain();
		this.tapGainA.gain.value = 0;

		this.tapGainB = ctx.createGain();
		this.tapGainB.gain.value = 0;

		this.depthGainA = ctx.createGain();
		this.depthGainA.gain.value = 0;

		this.depthGainB = ctx.createGain();
		this.depthGainB.gain.value = 0;

		const tables = generatePitchModulationTables(LUT_SIZE);
		const modBuffer = ctx.createBuffer(4, LUT_SIZE, ctx.sampleRate);
		modBuffer.getChannelData(0).set(tables.rampA);
		modBuffer.getChannelData(1).set(tables.rampB);
		modBuffer.getChannelData(2).set(tables.winA);
		modBuffer.getChannelData(3).set(tables.winB);

		this.modSource = ctx.createBufferSource();
		this.modSource.buffer = modBuffer;
		this.modSource.loop = true;
		this.modSource.playbackRate.value = 0;

		const splitter = ctx.createChannelSplitter(4);
		this.modSource.connect(splitter);

		// Phase-locked delay modulation
		splitter.connect(this.depthGainA, 0);
		this.depthGainA.connect(this.delayA.delayTime);

		splitter.connect(this.depthGainB, 1);
		this.depthGainB.connect(this.delayB.delayTime);

		// Phase-locked equal-power crossfade envelopes
		splitter.connect(this.tapGainA.gain, 2);
		splitter.connect(this.tapGainB.gain, 3);

		// Dry bypass path
		this.input.connect(this.dryGain);
		this.dryGain.connect(this.output);

		// Wet dual-tap pitch-shifted path
		this.input.connect(this.delayA);
		this.delayA.connect(this.tapGainA);
		this.tapGainA.connect(this.wetGain);

		this.input.connect(this.delayB);
		this.delayB.connect(this.tapGainB);
		this.tapGainB.connect(this.wetGain);

		this.wetGain.connect(this.output);

		this.modSource.start();
	}

	public setPitchSemitones(semitones: number): void {
		const clamped = clampPitchSemitones(semitones);
		this.currentSemitones = clamped;
		const now = this.ctx.currentTime;
		const params = computePitchModulatorParams(clamped, this.ctx.sampleRate);

		if (!params.active) {
			this.dryGain.gain.setTargetAtTime(1, now, 0.025);
			this.wetGain.gain.setTargetAtTime(0, now, 0.025);
			this.modSource.playbackRate.setTargetAtTime(0, now, 0.03);
			this.depthGainA.gain.setTargetAtTime(0, now, 0.03);
			this.depthGainB.gain.setTargetAtTime(0, now, 0.03);
			return;
		}

		this.depthGainA.gain.setTargetAtTime(params.delayDepth, now, 0.02);
		this.depthGainB.gain.setTargetAtTime(params.delayDepth, now, 0.02);
		this.modSource.playbackRate.setTargetAtTime(params.modPlaybackRate, now, 0.02);
		this.dryGain.gain.setTargetAtTime(0, now, 0.025);
		this.wetGain.gain.setTargetAtTime(1, now, 0.025);
	}

	public getPitchSemitones(): number {
		return this.currentSemitones;
	}

	public dispose(): void {
		try {
			this.modSource.stop();
		} catch {
			// Ignore if already stopped
		}
		try {
			this.modSource.disconnect();
			this.input.disconnect();
			this.output.disconnect();
		} catch {
			// Ignore disconnect errors
		}
	}
}
