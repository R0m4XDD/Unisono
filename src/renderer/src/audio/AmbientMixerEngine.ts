export interface AmbientLevels {
	rain: number; // 0..100
	vinyl: number; // 0..100
	storm: number; // 0..100
	city: number; // 0..100
}

type AudioContextWithSink = AudioContext & {
	setSinkId?: (sinkId: string) => Promise<void>;
};

/**
 * 100% offline procedural Web Audio ambient noise & texture synthesizer.
 * Starts lazily when any channel > 0 and suspends automatically when all channels are 0 (~0% CPU).
 */
class AmbientMixerEngine {
	private ctx: AudioContextWithSink | null = null;
	private rainGain: GainNode | null = null;
	private vinylGain: GainNode | null = null;
	private stormGain: GainNode | null = null;
	private cityGain: GainNode | null = null;
	private outputDeviceId = 'default';
	private levels: AmbientLevels = { rain: 0, vinyl: 0, storm: 0, city: 0 };

	private ensureGraph(): AudioContextWithSink | null {
		if (typeof window === 'undefined') return null;
		if (this.ctx) return this.ctx;

		const AudioCtx =
			window.AudioContext ||
			(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
		if (!AudioCtx) return null;

		const ctx = new AudioCtx() as AudioContextWithSink;
		this.ctx = ctx;

		// 1. RAIN: pink-filtered noise bed + airy high-mid raindrop shimmer
		const rainBuf = this.createPinkNoiseBuffer(ctx, 4);
		const rainSrc = ctx.createBufferSource();
		rainSrc.buffer = rainBuf;
		rainSrc.loop = true;

		const rainBp = ctx.createBiquadFilter();
		rainBp.type = 'bandpass';
		rainBp.frequency.value = 1450;
		rainBp.Q.value = 0.55;

		const rainShelf = ctx.createBiquadFilter();
		rainShelf.type = 'highshelf';
		rainShelf.frequency.value = 3800;
		rainShelf.gain.value = 3;

		const rainGain = ctx.createGain();
		rainGain.gain.value = 0;
		rainSrc.connect(rainBp);
		rainBp.connect(rainShelf);
		rainShelf.connect(rainGain);
		rainGain.connect(ctx.destination);
		rainSrc.start();
		this.rainGain = rainGain;

		// 2. VINYL: subtle warm floor hiss + authentic randomized crackle/pop buffer
		const vinylBuf = this.createVinylCrackleBuffer(ctx, 5);
		const vinylSrc = ctx.createBufferSource();
		vinylSrc.buffer = vinylBuf;
		vinylSrc.loop = true;

		const vinylHp = ctx.createBiquadFilter();
		vinylHp.type = 'highpass';
		vinylHp.frequency.value = 550;

		const vinylLp = ctx.createBiquadFilter();
		vinylLp.type = 'lowpass';
		vinylLp.frequency.value = 5200;

		const vinylGain = ctx.createGain();
		vinylGain.gain.value = 0;
		vinylSrc.connect(vinylHp);
		vinylHp.connect(vinylLp);
		vinylLp.connect(vinylGain);
		vinylGain.connect(ctx.destination);
		vinylSrc.start();
		this.vinylGain = vinylGain;

		// 3. STORM: deep rolling brown-noise thunder bed with slow swell LFO
		const stormBuf = this.createBrownNoiseBuffer(ctx, 6);
		const stormSrc = ctx.createBufferSource();
		stormSrc.buffer = stormBuf;
		stormSrc.loop = true;

		const stormLp = ctx.createBiquadFilter();
		stormLp.type = 'lowpass';
		stormLp.frequency.value = 210;

		const stormSwell = ctx.createGain();
		stormSwell.gain.value = 0.72;

		const stormLfo = ctx.createOscillator();
		stormLfo.type = 'sine';
		stormLfo.frequency.value = 0.11;
		const stormLfoDepth = ctx.createGain();
		stormLfoDepth.gain.value = 0.28;
		stormLfo.connect(stormLfoDepth);
		stormLfoDepth.connect(stormSwell.gain);
		stormLfo.start();

		const stormGain = ctx.createGain();
		stormGain.gain.value = 0;
		stormSrc.connect(stormLp);
		stormLp.connect(stormSwell);
		stormSwell.connect(stormGain);
		stormGain.connect(ctx.destination);
		stormSrc.start();
		this.stormGain = stormGain;

		// 4. NIGHT CITY / CAFE: warm muffled ambient room/distant traffic murmur
		const cityBuf = this.createBrownNoiseBuffer(ctx, 5);
		const citySrc = ctx.createBufferSource();
		citySrc.buffer = cityBuf;
		citySrc.loop = true;

		const cityHp = ctx.createBiquadFilter();
		cityHp.type = 'highpass';
		cityHp.frequency.value = 110;

		const cityLp = ctx.createBiquadFilter();
		cityLp.type = 'lowpass';
		cityLp.frequency.value = 720;

		const cityPeak = ctx.createBiquadFilter();
		cityPeak.type = 'peaking';
		cityPeak.frequency.value = 340;
		cityPeak.Q.value = 0.9;
		cityPeak.gain.value = 4;

		const cityGain = ctx.createGain();
		cityGain.gain.value = 0;
		citySrc.connect(cityHp);
		cityHp.connect(cityLp);
		cityLp.connect(cityPeak);
		cityPeak.connect(cityGain);
		cityGain.connect(ctx.destination);
		citySrc.start();
		this.cityGain = cityGain;

		if (this.outputDeviceId && this.outputDeviceId !== 'default') {
			void this.applySinkId(this.outputDeviceId);
		}

		return ctx;
	}

	private createPinkNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
		const len = Math.floor(ctx.sampleRate * seconds);
		const buf = ctx.createBuffer(2, len, ctx.sampleRate);
		for (let ch = 0; ch < 2; ch++) {
			const data = buf.getChannelData(ch);
			let b0 = 0;
			let b1 = 0;
			let b2 = 0;
			let b3 = 0;
			let b4 = 0;
			let b5 = 0;
			let b6 = 0;
			for (let i = 0; i < len; i++) {
				const white = Math.random() * 2 - 1;
				b0 = 0.99886 * b0 + white * 0.0555179;
				b1 = 0.99332 * b1 + white * 0.0750759;
				b2 = 0.969 * b2 + white * 0.153852;
				b3 = 0.8665 * b3 + white * 0.3104856;
				b4 = 0.55 * b4 + white * 0.5329522;
				b5 = -0.7616 * b5 - white * 0.016898;
				data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.07;
				b6 = white * 0.115926;
			}
		}
		return buf;
	}

	private createBrownNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
		const len = Math.floor(ctx.sampleRate * seconds);
		const buf = ctx.createBuffer(2, len, ctx.sampleRate);
		for (let ch = 0; ch < 2; ch++) {
			const data = buf.getChannelData(ch);
			let lastOut = 0;
			for (let i = 0; i < len; i++) {
				const white = Math.random() * 2 - 1;
				lastOut = (lastOut + 0.02 * white) / 1.02;
				data[i] = lastOut * 2.2;
			}
		}
		return buf;
	}

	private createVinylCrackleBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
		const len = Math.floor(ctx.sampleRate * seconds);
		const buf = ctx.createBuffer(2, len, ctx.sampleRate);
		for (let ch = 0; ch < 2; ch++) {
			const data = buf.getChannelData(ch);
			for (let i = 0; i < len; i++) {
				// Soft analog tape/vinyl hiss floor
				let sample = (Math.random() * 2 - 1) * 0.015;
				// Sparse micro-crackles
				const r = Math.random();
				if (r < 0.00055) {
					sample += (Math.random() * 2 - 1) * (0.25 + Math.random() * 0.45);
				} else if (r < 0.0022) {
					sample += (Math.random() * 2 - 1) * 0.09;
				}
				data[i] = sample;
			}
		}
		return buf;
	}

	private async applySinkId(deviceId: string): Promise<void> {
		if (!this.ctx || typeof this.ctx.setSinkId !== 'function') return;
		try {
			await this.ctx.setSinkId(deviceId === 'default' ? '' : deviceId);
		} catch {
			// Ignore unsupported sinkId errors
		}
	}

	public setOutputDevice(deviceId: string): void {
		this.outputDeviceId = deviceId || 'default';
		void this.applySinkId(this.outputDeviceId);
	}

	public setLevels(next: AmbientLevels): void {
		this.levels = {
			rain: Math.max(0, Math.min(100, next.rain)),
			vinyl: Math.max(0, Math.min(100, next.vinyl)),
			storm: Math.max(0, Math.min(100, next.storm)),
			city: Math.max(0, Math.min(100, next.city)),
		};

		const anyActive =
			this.levels.rain > 0 ||
			this.levels.vinyl > 0 ||
			this.levels.storm > 0 ||
			this.levels.city > 0;

		if (!anyActive) {
			if (this.ctx) {
				const now = this.ctx.currentTime;
				this.rainGain?.gain.setTargetAtTime(0, now, 0.06);
				this.vinylGain?.gain.setTargetAtTime(0, now, 0.06);
				this.stormGain?.gain.setTargetAtTime(0, now, 0.06);
				this.cityGain?.gain.setTargetAtTime(0, now, 0.06);
				if (this.ctx.state === 'running') {
					window.setTimeout(() => {
						const stillOff =
							this.levels.rain === 0 &&
							this.levels.vinyl === 0 &&
							this.levels.storm === 0 &&
							this.levels.city === 0;
						if (stillOff && this.ctx?.state === 'running') {
							void this.ctx.suspend().catch(() => undefined);
						}
					}, 260);
				}
			}
			return;
		}

		const ctx = this.ensureGraph();
		if (!ctx) return;
		if (ctx.state === 'suspended') {
			void ctx.resume().catch(() => undefined);
		}

		const now = ctx.currentTime;
		// Musical loudness curve (quadratic scaling, balanced underneath music)
		const curve = (pct: number, maxGain: number): number => {
			if (pct <= 0) return 0;
			const norm = pct / 100;
			return norm * norm * maxGain;
		};

		this.rainGain?.gain.setTargetAtTime(curve(this.levels.rain, 0.36), now, 0.06);
		this.vinylGain?.gain.setTargetAtTime(curve(this.levels.vinyl, 0.34), now, 0.06);
		this.stormGain?.gain.setTargetAtTime(curve(this.levels.storm, 0.44), now, 0.06);
		this.cityGain?.gain.setTargetAtTime(curve(this.levels.city, 0.32), now, 0.06);
	}
}

export const ambientMixerEngine = new AmbientMixerEngine();
