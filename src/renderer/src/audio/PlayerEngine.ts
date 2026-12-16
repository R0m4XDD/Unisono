import { PitchShifterNode, computeEffectivePlayback } from './PitchShifterNode';

export type RepeatMode = 'off' | 'all' | 'one';

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export type VibePresetId =
	'off' | 'slowed-reverb' | 'nightcore' | 'bass-boost' | 'lofi' | 'spatial';

export type AcousticSpaceId = 'off' | 'next-room' | 'night-car' | 'metro' | 'arena';

export interface DspStudioState {
	vibePreset: VibePresetId;
	spacePreset: AcousticSpaceId;
	nightMode: boolean;
	monoMode: boolean;
	karaokeMode?: boolean;
	autoNormalize?: boolean;
	balance: number; // -1 (left) .. 0 (center) .. +1 (right)
	tempo?: number; // 0.5 .. 1.5 (default 1.0)
	tempoOverride?: boolean; // true when user explicitly overrides vibe speed
	pitchSemitones?: number; // -6 .. +6 (default 0)
	preservePitch?: boolean; // default true
}

export interface EqualizerState {
	enabled: boolean;
	gains: number[];
	preamp: number;
	limiterEnabled: boolean;
}

type AudioContextWithSink = AudioContext & {
	setSinkId?: (sinkId: string) => Promise<void>;
};

type AudioElementWithSink = HTMLAudioElement & {
	setSinkId?: (sinkId: string) => Promise<void>;
	preservesPitch?: boolean;
	webkitPreservesPitch?: boolean;
};

function createSpaceImpulseBuffer(
	ctx: AudioContext,
	preset: 'slowed-hall' | 'next-room' | 'night-car' | 'metro' | 'arena'
): AudioBuffer {
	const sr = ctx.sampleRate;
	const cfg: Record<
		typeof preset,
		{ duration: number; decay: number; damping: number; preDelayMs: number; stereoWidth: number }
	> = {
		'slowed-hall': { duration: 2.6, decay: 2.3, damping: 0.42, preDelayMs: 22, stereoWidth: 0.9 },
		'next-room': { duration: 1.15, decay: 3.1, damping: 0.72, preDelayMs: 14, stereoWidth: 0.55 },
		'night-car': { duration: 0.42, decay: 4.5, damping: 0.55, preDelayMs: 4, stereoWidth: 0.7 },
		metro: { duration: 2.4, decay: 2.0, damping: 0.25, preDelayMs: 36, stereoWidth: 0.95 },
		arena: { duration: 3.3, decay: 1.85, damping: 0.35, preDelayMs: 48, stereoWidth: 1.0 },
	};
	const c = cfg[preset];
	const len = Math.max(1, Math.floor(sr * c.duration));
	const preDelaySamples = Math.floor((c.preDelayMs / 1000) * sr);
	const buffer = ctx.createBuffer(2, len, sr);

	for (let ch = 0; ch < 2; ch++) {
		const data = buffer.getChannelData(ch);
		let lp = 0;
		const alpha = 1 - c.damping;
		for (let i = 0; i < len; i++) {
			if (i < preDelaySamples) {
				data[i] = 0;
				continue;
			}
			const t = (i - preDelaySamples) / Math.max(1, len - preDelaySamples);
			const env = Math.pow(1 - t, c.decay);
			const noise = (Math.random() * 2 - 1) * (ch === 0 ? 1 : c.stereoWidth);
			lp = lp + alpha * (noise - lp);
			// Early slapback reflection for metro/arena character
			let extra = 0;
			if (preset === 'metro' && i === preDelaySamples + Math.floor(sr * 0.085)) extra = 0.45;
			if (preset === 'arena' && i === preDelaySamples + Math.floor(sr * 0.12)) extra = 0.35;
			data[i] = lp * env + extra;
		}
	}
	return buffer;
}

export interface TrackSource {
	providerId: string;
	trackId: string;
	streamUrl?: string;
	quality?: string;
	/** @deprecated Legacy persisted field; use trackId. */
	providerTrackId?: string;
}

export interface Track {
	id: string;
	title: string;
	artist: string;
	album?: string;
	duration: number;
	url: string;
	artwork?: string;
	sources?: TrackSource[];
	isWave?: boolean;
}

export interface PlayerConfig {
	volume: number;
	shuffle: boolean;
	repeat: RepeatMode;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type EventCallback = (...args: any[]) => void;

class EventEmitter {
	private listeners: Map<string, EventCallback[]> = new Map();

	on(event: string, callback: EventCallback): this {
		if (!this.listeners.has(event)) {
			this.listeners.set(event, []);
		}
		this.listeners.get(event)!.push(callback);
		return this;
	}

	off(event: string, callback: EventCallback): this {
		const callbacks = this.listeners.get(event);
		if (callbacks) {
			const index = callbacks.indexOf(callback);
			if (index > -1) {
				callbacks.splice(index, 1);
			}
		}
		return this;
	}

	emit(
		event: string,
		...args: // eslint-disable-next-line @typescript-eslint/no-explicit-any
		any[]
	): this {
		const callbacks = this.listeners.get(event);
		if (callbacks) {
			callbacks.forEach(cb => cb(...args));
		}
		return this;
	}

	removeAllListeners(): this {
		this.listeners.clear();
		return this;
	}
}

function isHlsUrl(url: string): boolean {
	try {
		const lowerUrl = url.toLowerCase();
		if (lowerUrl.includes('.m3u8') || lowerUrl.includes('application/vnd.apple.mpegurl')) {
			return true;
		}
		const decoded = decodeURIComponent(lowerUrl);
		return decoded.includes('.m3u8') || decoded.includes('/hls/');
	} catch {
		return false;
	}
}

interface HlsInstance {
	destroy(): void;
	loadSource(url: string): void;
	attachMedia(el: HTMLMediaElement): void;
	on?(
		event: string,
		callback: // eslint-disable-next-line @typescript-eslint/no-explicit-any
		(...args: any[]) => void
	): void;
}

export class PlayerEngine extends EventEmitter {
	private audio: AudioElementWithSink;
	private gainNode: GainNode | null = null;
	private pitchShifterNode: PitchShifterNode | null = null;
	private preampNode: GainNode | null = null;
	private eqFilters: BiquadFilterNode[] = [];
	private vibeBassNode: BiquadFilterNode | null = null;
	private vibeHighpassNode: BiquadFilterNode | null = null;
	private vibeLowpassNode: BiquadFilterNode | null = null;
	private vibePresenceNode: BiquadFilterNode | null = null;
	private dryGainNode: GainNode | null = null;
	private wetGainNode: GainNode | null = null;
	private convolverNode: ConvolverNode | null = null;
	private reverbSumNode: GainNode | null = null;
	private monoBusNode: GainNode | null = null;
	private karaokeDryGain: GainNode | null = null;
	private karaokeWetGain: GainNode | null = null;
	private karaokeSumNode: GainNode | null = null;
	private balancePannerNode: StereoPannerNode | null = null;
	private spatialLfoOsc: OscillatorNode | null = null;
	private spatialLfoGain: GainNode | null = null;
	private nightCompNode: DynamicsCompressorNode | null = null;
	private limiterNode: DynamicsCompressorNode | null = null;
	private irCache: Map<string, AudioBuffer> = new Map();
	private activeIrKey: string | null = null;
	private sleepFadeMultiplier: number = 1;
	private duckMultiplier: number = 1;
	private crossfadeSeconds: number = 0;
	private crossfadeMultiplier: number = 1;
	private smartCueEnabled: boolean = false;
	private smartCueSilenceTicks: number = 0;
	private smartCueSkippedIntroForTrack: string | null = null;
	private smartCueSkippedOutroForTrack: string | null = null;
	private outputDeviceId: string = 'default';
	private eqState: EqualizerState = {
		enabled: false,
		gains: new Array(EQ_FREQUENCIES.length).fill(0),
		preamp: 0,
		limiterEnabled: true,
	};
	private dspState: DspStudioState = {
		vibePreset: 'off',
		spacePreset: 'off',
		nightMode: false,
		monoMode: false,
		karaokeMode: false,
		balance: 0,
		tempo: 1,
		tempoOverride: false,
		pitchSemitones: 0,
		preservePitch: true,
	};
	private analyser: AnalyserNode | null = null;
	private mediaSource: MediaElementAudioSourceNode | null = null;
	private audioContext: AudioContextWithSink | null = null;
	private queue: Track[] = [];
	private currentIndex: number = -1;
	private isPlaying: boolean = false;
	private isMutedPrivate: boolean = false;
	private volume: number = 0.8;
	private shuffle: boolean = false;
	private repeat: RepeatMode = 'off';
	private lastPosition: number = 0;
	private pendingSeek: number | null = null;
	private hls: HlsInstance | null = null;
	private intendedPlaying: boolean = false;
	private isSwitchingSource: boolean = false;
	private loadSeq: number = 0;
	private lastErrorSeq: number = -1;
	private startupWatchdog: ReturnType<typeof setTimeout> | null = null;

	constructor() {
		super();
		this.audio = new Audio();
		this.audio.crossOrigin = 'anonymous';
		this.setupEventListeners();
		this.audio.onerror = () => {
			console.error(
				'[PlayerEngine] Audio error:',
				this.audio.error?.code,
				this.audio.error?.message,
				this.audio.src
			);
		};
		this.loadConfig();
	}

	private applyPendingSeek(): void {
		if (this.pendingSeek === null) return;
		const dur =
			Number.isFinite(this.audio.duration) && this.audio.duration > 0 ? this.audio.duration : 0;
		const target =
			dur > 0 ? Math.max(0, Math.min(this.pendingSeek, dur)) : Math.max(0, this.pendingSeek);
		this.audio.currentTime = target;
		this.lastPosition = target;
		this.pendingSeek = null;
		this.emit('timeUpdate', target, dur);
	}

	private setupEventListeners(): void {
		this.audio.addEventListener('loadstart', () => {
			this.emit('readyStateChange', true);
		});

		this.audio.addEventListener('loadedmetadata', () => {
			this.applyPlaybackSpeed();
			this.applyPendingSeek();
			if (Number.isFinite(this.audio.duration) && this.audio.duration > 0) {
				this.emit('timeUpdate', this.audio.currentTime || 0, this.audio.duration);
			}
		});

		this.audio.addEventListener('canplay', () => {
			this.applyPendingSeek();
			this.emit('readyStateChange', true);
			if ((this.isPlaying || this.intendedPlaying) && this.audio.paused) {
				this.audio.play().catch(e => {
					if (e && (e as { name?: string }).name === 'AbortError') return;
					console.error('[PlayerEngine] Auto-play failed:', e);
				});
			}
		});

		this.audio.addEventListener('canplaythrough', () => {
			this.emit('readyStateChange', true);
		});

		this.audio.addEventListener('playing', () => {
			this.isSwitchingSource = false;
			this.clearStartupWatchdog();
			this.isPlaying = true;
			this.intendedPlaying = true;
			this.emit('play');
			this.updateMediaSession();
		});

		this.audio.addEventListener('pause', () => {
			if (this.audio.ended) return;
			// Ignore synthetic pause events fired by Chromium while swapping audio.src / loading a new track
			if (
				this.isSwitchingSource ||
				(this.intendedPlaying && this.audio.readyState < 2 && this.audio.currentTime === 0)
			) {
				return;
			}
			this.intendedPlaying = false;
			this.isPlaying = false;
			this.clearStartupWatchdog();
			if (this.pendingSeek === null) {
				this.lastPosition = this.audio.currentTime;
			}
			this.emit('pause');
		});

		this.audio.addEventListener('ended', () => {
			this.clearStartupWatchdog();
			this.handleTrackEnd();
		});

		this.audio.addEventListener('timeupdate', () => {
			if (this.pendingSeek !== null) return;
			if (this.audio.currentTime > 0.1) {
				this.clearStartupWatchdog();
				this.isSwitchingSource = false;
			}
			this.lastPosition = this.audio.currentTime;
			this.updateCrossfadeEnvelope(this.audio.currentTime, this.audio.duration || 0);
			this.checkSmartCueSilence(this.audio.currentTime, this.audio.duration || 0);
			this.emit('timeUpdate', this.audio.currentTime, this.audio.duration || 0);
		});

		this.audio.addEventListener('error', (e: Event) => {
			const audioEl = e.target as HTMLAudioElement;
			const error = audioEl?.error;
			// Ignore spurious errors when src was intentionally cleared during destroy()
			if (!audioEl?.src) return;
			this.isSwitchingSource = false;
			this.clearStartupWatchdog();
			console.error('[PlayerEngine] Audio error:', {
				code: error?.code,
				message: error?.message,
				src: audioEl?.src,
			});
			this.emitErrorOnce(error);
		});
	}

	private loadConfig(): void {
		try {
			const saved = localStorage.getItem('player-config');
			if (saved) {
				const config: PlayerConfig = JSON.parse(saved);
				this.volume = config.volume;
				this.shuffle = config.shuffle;
				this.repeat = config.repeat;
			}
		} catch (e) {
			console.warn('Failed to load player config', e);
		}
	}

	private saveConfig(): void {
		const config: PlayerConfig = {
			volume: this.volume,
			shuffle: this.shuffle,
			repeat: this.repeat,
		};
		try {
			localStorage.setItem('player-config', JSON.stringify(config));
		} catch (e) {
			console.warn('Failed to save player config', e);
		}
	}

	private getShuffleQueue(): Track[] {
		if (!this.shuffle || this.queue.length <= 1) {
			return [...this.queue];
		}
		const shuffled = [...this.queue];
		const currentIndex = shuffled.findIndex(t => t.id === this.queue[this.currentIndex]?.id);
		const current = shuffled.splice(currentIndex, 1)[0];
		for (let i = shuffled.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
		}
		return [current, ...shuffled];
	}

	private getNextIndex(): number {
		if (this.queue.length === 0) return -1;
		const effectiveQueue = this.getShuffleQueue();

		if (this.repeat === 'one') return this.currentIndex;
		const nextIndex = (this.currentIndex + 1) % effectiveQueue.length;
		if (this.repeat === 'all') return nextIndex;
		if (this.currentIndex < this.queue.length - 1) return this.currentIndex + 1;
		return -1;
	}

	private getPrevIndex(): number {
		if (this.queue.length === 0) return -1;
		if (this.currentIndex > 0) {
			const prevIndex = this.currentIndex - 1;
			return prevIndex >= 0 ? prevIndex : 0;
		}
		if (this.repeat === 'all') return this.queue.length - 1;
		return -1;
	}

	private handleTrackEnd(): void {
		if (this.repeat === 'one') {
			this.audio.currentTime = 0;
			this.lastPosition = 0;
			this.isPlaying = true;
			this.audio.play().catch(() => {});
			return;
		}

		this.emit('end');
	}

	private updateMediaSession(): void {
		const track = this.getCurrentTrack();
		if (!track) {
			try {
				navigator.mediaSession.metadata = null as unknown as MediaMetadata;
				navigator.mediaSession.setActionHandler('play', null);
				navigator.mediaSession.setActionHandler('pause', null);
				navigator.mediaSession.setActionHandler('previoustrack', null);
				navigator.mediaSession.setActionHandler('nexttrack', null);
				navigator.mediaSession.setPositionState(undefined);
			} catch {
				// Ignore
			}
			return;
		}

		const title = typeof track.title === 'string' ? track.title.trim() : 'Unknown Title';
		const artist = typeof track.artist === 'string' ? track.artist.trim() : 'Unknown Artist';
		const album = typeof track.album === 'string' ? track.album.trim() : '';

		const isValidArtworkUrl = (url: unknown): url is string => {
			if (typeof url !== 'string' || url.length === 0) return false;
			try {
				const parsed = new URL(url.trim());
				return parsed.protocol === 'http:' || parsed.protocol === 'https:';
			} catch {
				return false;
			}
		};

		const artwork: MediaImage[] =
			track.artwork && isValidArtworkUrl(track.artwork)
				? [
						{ src: track.artwork, sizes: '512x512', type: 'image/jpeg' },
						{ src: track.artwork, sizes: '256x256', type: 'image/jpeg' },
						{ src: track.artwork, sizes: '128x128', type: 'image/jpeg' },
					]
				: [];

		try {
			navigator.mediaSession.metadata = new MediaMetadata({ title, artist, album, artwork });
			navigator.mediaSession.setActionHandler('play', () => {
				if (!this.audio.paused) this.pause();
				else this.play();
			});
			navigator.mediaSession.setActionHandler('pause', () => this.pause());
			navigator.mediaSession.setActionHandler('previoustrack', () => this.prev());
			navigator.mediaSession.setActionHandler('nexttrack', () => this.next());
			navigator.mediaSession.setActionHandler('seekto', details => {
				if (details.seekTime !== undefined) {
					this.seek(details.seekTime);
				}
			});

			const duration = this.audio.duration || track.duration || 0;
			if (Number.isFinite(duration) && duration > 0) {
				navigator.mediaSession.setPositionState({
					position: Math.min(this.audio.currentTime || 0, duration),
					duration,
					playbackRate: this.audio.playbackRate || 1,
				} as unknown as MediaPositionState);
			}
		} catch (e) {
			console.error('[PlayerEngine] Failed to update media session:', e);
		}
	}

	private checkSmartCueSilence(cur: number, dur: number): void {
		if (
			!this.smartCueEnabled ||
			!this.isPlaying ||
			!this.analyser ||
			!Number.isFinite(dur) ||
			dur < 30
		) {
			this.smartCueSilenceTicks = 0;
			return;
		}
		const inIntro = cur > 0.6 && cur < 9;
		const inOutro = dur - cur < 10 && dur - cur > 1.2;
		if (!inIntro && !inOutro) {
			this.smartCueSilenceTicks = 0;
			return;
		}
		const buf = new Uint8Array(this.analyser.fftSize);
		this.analyser.getByteTimeDomainData(buf);
		let sumSq = 0;
		for (let i = 0; i < buf.length; i++) {
			const centered = (buf[i] - 128) / 128;
			sumSq += centered * centered;
		}
		const rms = Math.sqrt(sumSq / buf.length);
		if (rms < 0.008) {
			this.smartCueSilenceTicks += 1;
			const curTrackId = this.getCurrentTrack()?.id ?? '';
			if (
				inIntro &&
				this.smartCueSilenceTicks >= 3 &&
				this.smartCueSkippedIntroForTrack !== curTrackId
			) {
				this.smartCueSkippedIntroForTrack = curTrackId;
				this.smartCueSilenceTicks = 0;
				this.seek(Math.min(dur - 5, cur + 2));
			} else if (
				inOutro &&
				this.smartCueSilenceTicks >= 5 &&
				this.smartCueSkippedOutroForTrack !== curTrackId
			) {
				this.smartCueSkippedOutroForTrack = curTrackId;
				this.smartCueSilenceTicks = 0;
				this.handleTrackEnd();
			}
		} else {
			this.smartCueSilenceTicks = 0;
		}
	}

	private updateCrossfadeEnvelope(cur: number, dur: number): void {
		if (this.crossfadeSeconds <= 0 || !Number.isFinite(dur) || dur <= this.crossfadeSeconds * 2) {
			if (this.crossfadeMultiplier !== 1) {
				this.crossfadeMultiplier = 1;
				this.applyVolume();
			}
			return;
		}
		const fadeInWindow = Math.min(this.crossfadeSeconds * 0.65, 4);
		const fadeOutWindow = this.crossfadeSeconds;
		let mult = 1;
		if (cur < fadeInWindow) {
			mult = Math.max(0.08, cur / Math.max(0.2, fadeInWindow));
		} else if (dur - cur < fadeOutWindow) {
			mult = Math.max(0.06, (dur - cur) / Math.max(0.2, fadeOutWindow));
		}
		if (Math.abs(mult - this.crossfadeMultiplier) >= 0.025) {
			this.crossfadeMultiplier = mult;
			this.applyVolume();
		}
	}

	private applyVolume(): void {
		const linearVolume = this.isMutedPrivate ? 0 : this.volume;
		const curved =
			(linearVolume <= 0 ? 0 : Math.pow(linearVolume, 2.5)) *
			Math.max(0, Math.min(1, this.sleepFadeMultiplier)) *
			Math.max(0, Math.min(1, this.duckMultiplier)) *
			Math.max(0, Math.min(1, this.crossfadeMultiplier));
		if (this.mediaSource && this.gainNode && this.audioContext) {
			this.audio.volume = 1;
			this.gainNode.gain.setTargetAtTime(curved, this.audioContext.currentTime, 0.02);
		} else {
			this.audio.volume = curved;
		}
		this.emit('volumeChange', linearVolume, this.isMutedPrivate);
	}

	private applyPlaybackSpeed(): void {
		const effective = computeEffectivePlayback({
			vibePreset: this.dspState.vibePreset,
			tempo: this.dspState.tempo,
			tempoOverride: this.dspState.tempoOverride,
			pitchSemitones: this.dspState.pitchSemitones,
			preservePitch: this.dspState.preservePitch,
		});
		try {
			this.audio.preservesPitch = effective.preservesPitch;
			this.audio.webkitPreservesPitch = effective.preservesPitch;
			this.audio.playbackRate = effective.playbackRate;
		} catch {
			// Ignore playbackRate errors before audio is ready
		}
		this.pitchShifterNode?.setPitchSemitones(effective.pitchShiftSemitones);
		try {
			const dur = this.audio.duration;
			if (Number.isFinite(dur) && dur > 0) {
				navigator.mediaSession.setPositionState({
					position: Math.min(this.audio.currentTime || 0, dur),
					duration: dur,
					playbackRate: effective.playbackRate,
				} as unknown as MediaPositionState);
			}
		} catch {
			// Ignore MediaSession errors
		}
	}

	private getOrCreateIr(
		key: 'slowed-hall' | 'next-room' | 'night-car' | 'metro' | 'arena'
	): AudioBuffer | null {
		if (!this.audioContext) return null;
		const cached = this.irCache.get(key);
		if (cached) return cached;
		const buf = createSpaceImpulseBuffer(this.audioContext, key);
		this.irCache.set(key, buf);
		return buf;
	}

	private applyDspNodes(): void {
		this.applyPlaybackSpeed();
		if (!this.audioContext) return;
		const now = this.audioContext.currentTime;
		const { vibePreset, spacePreset, nightMode, monoMode, balance } = this.dspState;

		// 1. Tone shapers (Vibe + Space combined cleanly)
		let bassDb = 0;
		let hpFreq = 20;
		let lpFreq = 22000;
		let presenceFreq = 1800;
		let presenceDb = 0;

		if (vibePreset === 'bass-boost') {
			bassDb += 7.5;
		} else if (vibePreset === 'nightcore') {
			presenceFreq = 6500;
			presenceDb += 2.5;
		} else if (vibePreset === 'lofi') {
			hpFreq = Math.max(hpFreq, 280);
			lpFreq = Math.min(lpFreq, 3400);
			presenceFreq = 1100;
			presenceDb += 2.5;
		} else if (vibePreset === 'slowed-reverb') {
			bassDb += 2.5;
			lpFreq = Math.min(lpFreq, 13500);
		}

		if (spacePreset === 'next-room') {
			lpFreq = Math.min(lpFreq, 540);
			bassDb += 3.5;
		} else if (spacePreset === 'night-car') {
			bassDb += 4.5;
			lpFreq = Math.min(lpFreq, 6800);
			hpFreq = Math.max(hpFreq, 42);
		} else if (spacePreset === 'metro') {
			hpFreq = Math.max(hpFreq, 120);
			presenceFreq = 2400;
			presenceDb += 2;
		} else if (spacePreset === 'arena') {
			bassDb += 2;
			presenceFreq = 3200;
			presenceDb += 1.5;
		}

		const nyquistSafe = Math.max(4000, this.audioContext.sampleRate * 0.45);
		this.vibeBassNode?.gain.setTargetAtTime(bassDb, now, 0.03);
		this.vibeHighpassNode?.frequency.setTargetAtTime(Math.min(hpFreq, nyquistSafe), now, 0.03);
		this.vibeLowpassNode?.frequency.setTargetAtTime(Math.min(lpFreq, nyquistSafe), now, 0.03);
		this.vibePresenceNode?.frequency.setTargetAtTime(
			Math.min(presenceFreq, nyquistSafe),
			now,
			0.03
		);
		this.vibePresenceNode?.gain.setTargetAtTime(presenceDb, now, 0.03);

		// 2. Convolver Reverb (Space takes priority over Slowed+Reverb hall IR)
		let targetIr: 'slowed-hall' | 'next-room' | 'night-car' | 'metro' | 'arena' | null = null;
		let wet = 0;
		let dry = 1;

		if (spacePreset !== 'off') {
			targetIr = spacePreset;
			if (spacePreset === 'next-room') {
				dry = 0.55;
				wet = 0.65;
			} else if (spacePreset === 'night-car') {
				dry = 0.85;
				wet = 0.34;
			} else if (spacePreset === 'metro') {
				dry = 0.72;
				wet = 0.56;
			} else if (spacePreset === 'arena') {
				dry = 0.74;
				wet = 0.62;
			}
		} else if (vibePreset === 'slowed-reverb') {
			targetIr = 'slowed-hall';
			dry = 0.78;
			wet = 0.46;
		}

		if (targetIr && this.convolverNode) {
			if (this.activeIrKey !== targetIr) {
				const buf = this.getOrCreateIr(targetIr);
				if (buf) {
					this.convolverNode.buffer = buf;
					this.activeIrKey = targetIr;
				}
			}
		}
		this.dryGainNode?.gain.setTargetAtTime(dry, now, 0.04);
		this.wetGainNode?.gain.setTargetAtTime(wet, now, 0.04);

		// 3. 3D / Spatial gentle auto-orbit + L/R Balance
		const clampedBalance = Math.max(-1, Math.min(1, balance));
		this.balancePannerNode?.pan.setTargetAtTime(clampedBalance, now, 0.025);
		const spatialDepth = vibePreset === 'spatial' && !monoMode ? 0.48 : 0;
		this.spatialLfoGain?.gain.setTargetAtTime(spatialDepth, now, 0.08);

		// 4. Mono downmix & Real-time Vocal Remover (Karaoke mid-side cancellation)
		const karaokeOn = Boolean(this.dspState.karaokeMode);
		if (this.karaokeDryGain && this.karaokeWetGain) {
			this.karaokeDryGain.gain.setTargetAtTime(karaokeOn ? 0 : 1, now, 0.03);
			this.karaokeWetGain.gain.setTargetAtTime(karaokeOn ? 1 : 0, now, 0.03);
		}
		if (this.monoBusNode) {
			// Mono collapses L/R which would defeat karaoke mid-side if applied before; monoBus is after karaoke
			this.monoBusNode.channelCount = monoMode && !karaokeOn ? 1 : 2;
			this.monoBusNode.channelCountMode = monoMode && !karaokeOn ? 'explicit' : 'max';
		}

		// 5. Night Mode / Auto-Loudness Normalization dynamic compressor
		if (this.nightCompNode) {
			if (nightMode) {
				this.nightCompNode.threshold.setTargetAtTime(-24, now, 0.03);
				this.nightCompNode.knee.setTargetAtTime(18, now, 0.03);
				this.nightCompNode.ratio.setTargetAtTime(6, now, 0.03);
				this.nightCompNode.attack.setTargetAtTime(0.008, now, 0.03);
				this.nightCompNode.release.setTargetAtTime(0.22, now, 0.03);
			} else if (this.dspState.autoNormalize) {
				this.nightCompNode.threshold.setTargetAtTime(-16, now, 0.03);
				this.nightCompNode.knee.setTargetAtTime(16, now, 0.03);
				this.nightCompNode.ratio.setTargetAtTime(3.2, now, 0.03);
				this.nightCompNode.attack.setTargetAtTime(0.015, now, 0.03);
				this.nightCompNode.release.setTargetAtTime(0.3, now, 0.03);
			} else {
				this.nightCompNode.threshold.setTargetAtTime(0, now, 0.03);
				this.nightCompNode.knee.setTargetAtTime(0, now, 0.03);
				this.nightCompNode.ratio.setTargetAtTime(1, now, 0.03);
			}
		}

		// Re-evaluate limiter so Bass Boost always stays clip-free when limiter is on
		this.applyEqNodes();
	}

	private async initAudioContext(): Promise<void> {
		if (!this.audioContext) {
			const AudioContextImpl =
				window.AudioContext ||
				(window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
			this.audioContext = new AudioContextImpl();
			this.gainNode = this.audioContext.createGain();
			this.analyser = this.audioContext.createAnalyser();
			this.analyser.fftSize = 256;
			this.analyser.smoothingTimeConstant = 0.82;
			this.audio.crossOrigin = 'anonymous';

			try {
				this.mediaSource = this.audioContext.createMediaElementSource(this.audio);
				this.pitchShifterNode = new PitchShifterNode(this.audioContext);
				this.preampNode = this.audioContext.createGain();
				this.eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
					const filter = this.audioContext!.createBiquadFilter();
					filter.frequency.value = freq;
					if (idx === 0) {
						filter.type = 'lowshelf';
					} else if (idx === EQ_FREQUENCIES.length - 1) {
						filter.type = 'highshelf';
					} else {
						filter.type = 'peaking';
						filter.Q.value = 1.4;
					}
					filter.gain.value = 0;
					return filter;
				});
				this.vibeBassNode = this.audioContext.createBiquadFilter();
				this.vibeBassNode.type = 'lowshelf';
				this.vibeBassNode.frequency.value = 80;
				this.vibeBassNode.gain.value = 0;

				this.vibeHighpassNode = this.audioContext.createBiquadFilter();
				this.vibeHighpassNode.type = 'highpass';
				this.vibeHighpassNode.frequency.value = 20;
				this.vibeHighpassNode.Q.value = 0.7;

				this.vibeLowpassNode = this.audioContext.createBiquadFilter();
				this.vibeLowpassNode.type = 'lowpass';
				this.vibeLowpassNode.frequency.value = Math.min(22000, this.audioContext.sampleRate * 0.45);
				this.vibeLowpassNode.Q.value = 0.7;

				this.vibePresenceNode = this.audioContext.createBiquadFilter();
				this.vibePresenceNode.type = 'peaking';
				this.vibePresenceNode.frequency.value = 1800;
				this.vibePresenceNode.Q.value = 1.1;
				this.vibePresenceNode.gain.value = 0;

				this.dryGainNode = this.audioContext.createGain();
				this.dryGainNode.gain.value = 1;

				this.convolverNode = this.audioContext.createConvolver();
				this.wetGainNode = this.audioContext.createGain();
				this.wetGainNode.gain.value = 0;

				this.reverbSumNode = this.audioContext.createGain();

				// Real-time Karaoke / Vocal Remover (Side = L - R highpass + preserved sub-bass < 160Hz)
				this.karaokeDryGain = this.audioContext.createGain();
				this.karaokeDryGain.gain.value = 1;
				this.karaokeWetGain = this.audioContext.createGain();
				this.karaokeWetGain.gain.value = 0;
				this.karaokeSumNode = this.audioContext.createGain();

				const karaokeSplitter = this.audioContext.createChannelSplitter(2);
				const karaokeInvertR = this.audioContext.createGain();
				karaokeInvertR.gain.value = -1;
				const karaokeDiff = this.audioContext.createGain();
				karaokeDiff.gain.value = 0.85;
				const karaokeHp = this.audioContext.createBiquadFilter();
				karaokeHp.type = 'highpass';
				karaokeHp.frequency.value = 160;
				const karaokeBassLp = this.audioContext.createBiquadFilter();
				karaokeBassLp.type = 'lowpass';
				karaokeBassLp.frequency.value = 160;
				const karaokeBassGain = this.audioContext.createGain();
				karaokeBassGain.gain.value = 0.9;

				this.monoBusNode = this.audioContext.createGain();
				this.monoBusNode.channelInterpretation = 'speakers';

				this.balancePannerNode = this.audioContext.createStereoPanner();
				this.balancePannerNode.pan.value = 0;

				this.spatialLfoOsc = this.audioContext.createOscillator();
				this.spatialLfoOsc.type = 'sine';
				this.spatialLfoOsc.frequency.value = 0.16;
				this.spatialLfoGain = this.audioContext.createGain();
				this.spatialLfoGain.gain.value = 0;
				this.spatialLfoOsc.connect(this.spatialLfoGain);
				this.spatialLfoGain.connect(this.balancePannerNode.pan);
				this.spatialLfoOsc.start();

				this.nightCompNode = this.audioContext.createDynamicsCompressor();
				this.nightCompNode.threshold.value = 0;
				this.nightCompNode.ratio.value = 1;

				this.limiterNode = this.audioContext.createDynamicsCompressor();
				this.limiterNode.attack.value = 0.003;
				this.limiterNode.release.value = 0.15;

				let tail: AudioNode = this.mediaSource;
				tail.connect(this.pitchShifterNode.input);
				tail = this.pitchShifterNode.output;
				tail.connect(this.preampNode);
				tail = this.preampNode;
				for (const filter of this.eqFilters) {
					tail.connect(filter);
					tail = filter;
				}
				tail.connect(this.vibeBassNode);
				this.vibeBassNode.connect(this.vibeHighpassNode);
				this.vibeHighpassNode.connect(this.vibeLowpassNode);
				this.vibeLowpassNode.connect(this.vibePresenceNode);

				// Dry + Wet Convolver split
				this.vibePresenceNode.connect(this.dryGainNode);
				this.dryGainNode.connect(this.reverbSumNode);

				this.vibePresenceNode.connect(this.convolverNode);
				this.convolverNode.connect(this.wetGainNode);
				this.wetGainNode.connect(this.reverbSumNode);

				this.reverbSumNode.connect(this.karaokeDryGain);
				this.karaokeDryGain.connect(this.karaokeSumNode);

				this.reverbSumNode.connect(karaokeSplitter);
				karaokeSplitter.connect(karaokeDiff, 0);
				karaokeSplitter.connect(karaokeInvertR, 1);
				karaokeInvertR.connect(karaokeDiff);
				karaokeDiff.connect(karaokeHp);
				karaokeHp.connect(this.karaokeWetGain);

				this.reverbSumNode.connect(karaokeBassLp);
				karaokeBassLp.connect(karaokeBassGain);
				karaokeBassGain.connect(this.karaokeWetGain);
				this.karaokeWetGain.connect(this.karaokeSumNode);

				this.karaokeSumNode.connect(this.monoBusNode);
				this.monoBusNode.connect(this.balancePannerNode);
				this.balancePannerNode.connect(this.nightCompNode);
				this.nightCompNode.connect(this.limiterNode);
				this.limiterNode.connect(this.analyser);
				this.analyser.connect(this.gainNode);
				this.gainNode.connect(this.audioContext.destination);

				this.applyEqNodes();
				this.applyDspNodes();
				this.applyVolume();
				if (this.outputDeviceId && this.outputDeviceId !== 'default') {
					void this.applyOutputDeviceToNodes(this.outputDeviceId);
				}
			} catch (error) {
				console.warn(
					'[PlayerEngine] Failed to attach Web Audio DSP graph, using direct route:',
					error
				);
				if (this.mediaSource && this.gainNode && this.audioContext) {
					try {
						this.mediaSource.disconnect();
						this.mediaSource.connect(this.gainNode);
						this.gainNode.connect(this.audioContext.destination);
						this.applyVolume();
					} catch {
						this.mediaSource = null;
					}
				} else {
					this.mediaSource = null;
				}
			}

			this.audio.addEventListener('play', () => {
				if (this.audioContext && this.audioContext.state === 'suspended') {
					void this.audioContext.resume();
				}
			});
		}

		if (this.audioContext.state === 'suspended') {
			// Non-blocking resume so initialization never deadlocks when triggered via shortcut/taskbar
			void this.audioContext.resume().catch(() => undefined);
		}
	}

	private clearStartupWatchdog(): void {
		if (this.startupWatchdog) {
			clearTimeout(this.startupWatchdog);
			this.startupWatchdog = null;
		}
	}

	private armStartupWatchdog(seq: number): void {
		this.clearStartupWatchdog();
		this.startupWatchdog = setTimeout(() => {
			if (seq !== this.loadSeq || !this.intendedPlaying) return;
			if (!this.audio.paused && this.audio.currentTime > 0.1) return;
			console.warn('[PlayerEngine] Startup stall detected at 0:00 (12s), triggering recovery...');
			this.isSwitchingSource = false;
			this.isPlaying = false;
			this.emitErrorOnce(new Error('Audio startup stalled at 0:00'));
		}, 12000);
	}

	private emitErrorOnce(error: unknown): void {
		if (this.lastErrorSeq === this.loadSeq) return;
		this.lastErrorSeq = this.loadSeq;
		this.emit('error', error);
	}

	private destroyHls(): void {
		if (this.hls) {
			this.hls.destroy();
			this.hls = null;
		}
	}

	private async configureHls(url: string, seq: number): Promise<void> {
		try {
			const HlsModule = await import('hls.js');
			if (seq !== this.loadSeq) return;
			const Hls = // eslint-disable-next-line @typescript-eslint/no-explicit-any
				(HlsModule as any).default || HlsModule;

			if (!Hls.isSupported()) {
				this.audio.src = url;
				this.audio.load();
				return;
			}

			this.destroyHls();

			const hls = new Hls({
				enableWorker: true,
				lowLatencyMode: true,
				backBufferLength: 0,
			});

			this.hls = hls as unknown as HlsInstance;
			if (Hls.Events?.MANIFEST_PARSED) {
				hls.on(Hls.Events.MANIFEST_PARSED, () => {
					if (seq !== this.loadSeq) return;
					this.applyPendingSeek();
					if (this.isPlaying || this.intendedPlaying) {
						this.audio.play().catch(err => {
							if (err && (err as { name?: string }).name === 'AbortError') return;
							console.error('[PlayerEngine] HLS play failed:', err);
							this.isPlaying = false;
							this.emitErrorOnce(err);
						});
					}
				});
			}
			let hlsMediaRecovered = false;
			if (Hls.Events?.ERROR) {
				hls.on(
					Hls.Events.ERROR,
					(_event: unknown, data: { fatal?: boolean; type?: string; details?: string }) => {
						if (seq !== this.loadSeq || !data?.fatal) return;
						if (data.type === Hls.ErrorTypes?.MEDIA_ERROR && !hlsMediaRecovered) {
							hlsMediaRecovered = true;
							console.warn('[PlayerEngine] HLS fatal media error, recovering once:', data.details);
							hls.recoverMediaError();
							return;
						}
						console.error('[PlayerEngine] Fatal HLS error:', data.type, data.details);
						this.destroyHls();
						this.isSwitchingSource = false;
						this.clearStartupWatchdog();
						this.isPlaying = false;
						this.emitErrorOnce(
							new Error(`HLS fatal error: ${data.details || data.type || 'unknown'}`)
						);
					}
				);
			}
			hls.loadSource(url);
			hls.attachMedia(this.audio);
		} catch (e) {
			if (seq !== this.loadSeq) return;
			console.error('[PlayerEngine] Failed to configure HLS.js:', e);
			try {
				this.audio.src = url;
				this.audio.load();
			} catch (fallbackError) {
				console.error('[PlayerEngine] Fallback also failed:', fallbackError);
				this.isPlaying = false;
				this.emitErrorOnce(fallbackError);
			}
		}
	}

	private applyEqNodes(): void {
		if (!this.audioContext || !this.preampNode || this.eqFilters.length === 0) return;
		const now = this.audioContext.currentTime;
		const { enabled, gains, preamp, limiterEnabled } = this.eqState;

		const targetPreamp = enabled ? Math.pow(10, preamp / 20) : 1;
		this.preampNode.gain.setTargetAtTime(targetPreamp, now, 0.02);

		this.eqFilters.forEach((filter, idx) => {
			const db = enabled ? (gains[idx] ?? 0) : 0;
			filter.gain.setTargetAtTime(db, now, 0.02);
		});

		if (this.limiterNode) {
			const dspBoostActive =
				this.dspState.vibePreset === 'bass-boost' ||
				this.dspState.spacePreset !== 'off' ||
				this.dspState.nightMode;
			if ((enabled || dspBoostActive) && limiterEnabled) {
				this.limiterNode.threshold.setTargetAtTime(-1.5, now, 0.02);
				this.limiterNode.knee.setTargetAtTime(6, now, 0.02);
				this.limiterNode.ratio.setTargetAtTime(12, now, 0.02);
			} else {
				this.limiterNode.threshold.setTargetAtTime(0, now, 0.02);
				this.limiterNode.knee.setTargetAtTime(0, now, 0.02);
				this.limiterNode.ratio.setTargetAtTime(1, now, 0.02);
			}
		}
	}

	public setEqualizerState(state: EqualizerState): void {
		this.eqState = {
			enabled: state.enabled,
			gains: [...state.gains],
			preamp: state.preamp,
			limiterEnabled: state.limiterEnabled,
		};
		this.applyEqNodes();
	}

	public setDspState(state: DspStudioState): void {
		this.dspState = { ...state };
		this.applyDspNodes();
	}

	public setSleepFadeMultiplier(multiplier: number): void {
		this.sleepFadeMultiplier = Math.max(0, Math.min(1, multiplier));
		this.applyVolume();
	}

	public setDuckMultiplier(multiplier: number): void {
		this.duckMultiplier = Math.max(0.05, Math.min(1, multiplier));
		this.applyVolume();
	}

	public setCrossfadeSeconds(seconds: number): void {
		this.crossfadeSeconds = Math.max(0, Math.min(12, Math.round(seconds)));
		if (this.crossfadeSeconds === 0 && this.crossfadeMultiplier !== 1) {
			this.crossfadeMultiplier = 1;
			this.applyVolume();
		}
	}

	public setSmartCueEnabled(enabled: boolean): void {
		this.smartCueEnabled = Boolean(enabled);
		this.smartCueSilenceTicks = 0;
	}

	private async applyOutputDeviceToNodes(deviceId: string): Promise<boolean> {
		const sinkId = deviceId === 'default' ? '' : deviceId;
		let applied = false;
		if (this.audioContext && typeof this.audioContext.setSinkId === 'function') {
			try {
				await this.audioContext.setSinkId(sinkId);
				applied = true;
			} catch (err) {
				console.warn('[PlayerEngine] AudioContext.setSinkId failed:', err);
			}
		}
		if (!applied && typeof this.audio.setSinkId === 'function') {
			try {
				await this.audio.setSinkId(sinkId);
				applied = true;
			} catch (err) {
				console.warn('[PlayerEngine] HTMLAudioElement.setSinkId failed:', err);
			}
		}
		return applied;
	}

	public async setOutputDevice(deviceId: string): Promise<boolean> {
		this.outputDeviceId = deviceId || 'default';
		return this.applyOutputDeviceToNodes(this.outputDeviceId);
	}

	public async initialize(): Promise<void> {
		await this.initAudioContext();
		if (this.volume !== this.audio.volume) {
			this.applyVolume();
		}
	}

	public syncQueueState(tracks: Track[], currentIndex: number): void {
		this.queue = [...tracks];
		this.currentIndex = currentIndex;
	}

	public play(track?: Track, startTime?: number): void {
		if (track) {
			const seq = ++this.loadSeq;
			const existingIdx = this.queue.findIndex(t => t.id === track.id);
			if (existingIdx === -1) {
				this.queue.push(track);
				this.currentIndex = this.queue.length - 1;
			} else {
				this.queue[existingIdx] = track;
				this.currentIndex = existingIdx;
			}

			this.emit('trackChange', track);
			this.emit('readyStateChange', false);

			const targetPos =
				typeof startTime === 'number' && Number.isFinite(startTime) && startTime > 0
					? startTime
					: 0;
			this.lastPosition = targetPos;
			this.pendingSeek = targetPos > 0 ? targetPos : null;

			this.isSwitchingSource = true;
			this.intendedPlaying = true;
			this.isPlaying = true;
			this.destroyHls();
			this.armStartupWatchdog(seq);

			if (this.audioContext && this.audioContext.state === 'suspended') {
				void this.audioContext.resume().catch(() => undefined);
			}

			const hlsStream = isHlsUrl(track.url);
			if (hlsStream) {
				this.configureHls(track.url, seq).catch(e => {
					if (seq !== this.loadSeq) return;
					console.error('[PlayerEngine] HLS configuration error:', e);
					this.isSwitchingSource = false;
					this.clearStartupWatchdog();
					this.isPlaying = false;
					this.emitErrorOnce(e);
				});
			} else {
				this.audio.src = track.url;
				this.audio.load();
			}

			this.updateMediaSession();
			this.applyPlaybackSpeed();

			if (!hlsStream) {
				this.audio.play().catch(e => {
					if (seq !== this.loadSeq) return;
					if (e && (e as { name?: string }).name === 'AbortError') return;
					console.error('[PlayerEngine] Playback failed:', e);
					this.isSwitchingSource = false;
					this.clearStartupWatchdog();
					this.isPlaying = false;
					this.emitErrorOnce(e);
				});
			}

			setTimeout(() => {
				if (seq === this.loadSeq) {
					this.isSwitchingSource = false;
				}
			}, 450);
			return;
		}

		if (!this.getCurrentTrack()) {
			console.error('[PlayerEngine] play: no track to play');
			return;
		}

		// If the current <audio> element is in an errored/dead state, ask store to refresh the stream
		if (
			this.audio.error ||
			!this.audio.src ||
			(this.audio.readyState === 0 && this.audio.networkState === 3)
		) {
			this.loadSeq += 1;
			this.lastErrorSeq = -1;
			this.intendedPlaying = true;
			this.emitErrorOnce(this.audio.error ?? new Error('Audio source unavailable'));
			return;
		}

		if (this.pendingSeek !== null && this.audio.readyState >= 1) {
			this.applyPendingSeek();
		} else if (
			this.audio.readyState >= 1 &&
			Math.abs(this.audio.currentTime - this.lastPosition) > 0.5
		) {
			this.audio.currentTime = this.lastPosition;
		}

		const resumeSeq = this.loadSeq;
		this.intendedPlaying = true;
		this.isPlaying = true;
		if (this.audioContext && this.audioContext.state === 'suspended') {
			void this.audioContext.resume().catch(() => undefined);
		}
		this.audio.play().catch(e => {
			if (resumeSeq !== this.loadSeq) return;
			if (e && (e as { name?: string }).name === 'AbortError') return;
			console.error('[PlayerEngine] Resume playback failed:', e);
			this.isPlaying = false;
			this.lastErrorSeq = -1;
			this.emitErrorOnce(e);
		});
	}

	public pause(): void {
		this.intendedPlaying = false;
		this.isSwitchingSource = false;
		this.clearStartupWatchdog();
		if (this.pendingSeek === null) {
			this.lastPosition = this.audio.currentTime;
		}
		this.isPlaying = false;
		this.audio.pause();
	}

	public togglePlay(): void {
		if (this.isPlaying || !this.audio.paused) {
			this.pause();
		} else {
			this.play();
		}
	}

	public seek(seconds: number): void {
		const dur =
			Number.isFinite(this.audio.duration) && this.audio.duration > 0 ? this.audio.duration : 0;
		const clamped = dur > 0 ? Math.max(0, Math.min(seconds, dur)) : Math.max(0, seconds);

		this.lastPosition = clamped;

		if (this.audio.readyState >= 1) {
			this.audio.currentTime = clamped;
			this.pendingSeek = null;
		} else {
			this.pendingSeek = clamped;
		}

		this.emit('timeUpdate', clamped, dur);

		try {
			if (dur > 0) {
				navigator.mediaSession.setPositionState({
					duration: dur,
					position: clamped,
					playbackRate: this.audio.playbackRate || 1,
				} as unknown as MediaPositionState);
			}
		} catch {
			// Ignore MediaSession errors
		}
	}

	public setVolume(volume: number): void {
		this.volume = Math.max(0, Math.min(1, volume));
		this.isMutedPrivate = false;
		this.applyVolume();
		this.saveConfig();
	}

	public toggleMute(): void {
		this.isMutedPrivate = !this.isMutedPrivate;
		this.applyVolume();
	}

	public next(): void {
		if (this.queue.length === 0) return;

		const effectiveQueue = this.getShuffleQueue();
		const newIndex = this.getNextIndex();

		if (newIndex === -1) {
			this.pause();
			return;
		}

		this.currentIndex = newIndex;
		this.setTrack(effectiveQueue[newIndex]);
	}

	public prev(): void {
		if (this.queue.length === 0) return;

		const effectiveQueue = this.getShuffleQueue();

		if (this.audio.currentTime < 3 && this.currentIndex > 0) {
			const prevIndex = this.getPrevIndex();
			if (prevIndex >= 0) {
				this.currentIndex = prevIndex;
				this.setTrack(effectiveQueue[prevIndex]);
				this.audio.currentTime = 0;
				this.lastPosition = 0;
			} else {
				this.seek(0);
			}
		} else {
			this.seek(0);
		}
	}

	public setQueue(tracks: Track[], startIndex: number = 0): void {
		this.queue = [...tracks];
		this.currentIndex = startIndex >= tracks.length ? -1 : startIndex;
		this.lastPosition = 0;
		this.pendingSeek = null;

		if (this.currentIndex >= 0 && this.currentIndex < tracks.length) {
			this.setTrack(tracks[this.currentIndex]);
		}
	}

	public playFromList(tracks: Track[], startIndex: number = 0): void {
		this.queue = [...tracks];
		this.currentIndex = startIndex >= tracks.length ? -1 : startIndex;
		if (this.currentIndex >= 0 && this.currentIndex < this.queue.length) {
			this.play(this.queue[this.currentIndex]);
		}
	}

	public addToQueue(track: Track): void {
		this.queue.push(track);
	}

	public removeFromQueue(index: number): Track | undefined {
		if (index < 0 || index >= this.queue.length) return undefined;

		const removed = this.queue.splice(index, 1)[0];

		if (index === this.currentIndex) {
			this.currentIndex = -1;
		} else if (this.currentIndex > index) {
			this.currentIndex--;
		}

		if (this.queue.length === 0) {
			this.pause();
		}

		return removed;
	}

	public toggleShuffle(): void {
		this.shuffle = !this.shuffle;
		this.saveConfig();
	}

	public cycleRepeat(): RepeatMode {
		const modes: RepeatMode[] = ['off', 'all', 'one'];
		const currentIndex = modes.indexOf(this.repeat);
		this.repeat = modes[(currentIndex + 1) % modes.length];
		this.saveConfig();
		return this.repeat;
	}

	private setTrack(track: Track): void {
		const currentTrack = this.getCurrentTrack();
		if (currentTrack?.id === track.id && this.audio.src === track.url) return;

		const seq = ++this.loadSeq;
		this.emit('trackChange', track);
		this.emit('readyStateChange', false);

		this.lastPosition = 0;
		this.pendingSeek = null;
		this.isSwitchingSource = true;
		this.destroyHls();

		const hlsStream = isHlsUrl(track.url);
		if (hlsStream) {
			this.configureHls(track.url, seq).catch(e => {
				console.error('[PlayerEngine] HLS configuration error:', e);
			});
		} else {
			this.audio.src = track.url;
			this.audio.load();
		}

		if (this.isPlaying && !hlsStream) {
			this.intendedPlaying = true;
			this.armStartupWatchdog(seq);
			this.audio.play().catch(e => {
				if (seq !== this.loadSeq) return;
				if (e && (e as { name?: string }).name === 'AbortError') return;
				this.isPlaying = false;
				this.emitErrorOnce(e);
			});
		}

		setTimeout(() => {
			if (seq === this.loadSeq) this.isSwitchingSource = false;
		}, 450);

		this.updateMediaSession();
	}

	public getCurrentTrack(): Track | null {
		if (this.currentIndex < 0 || this.currentIndex >= this.queue.length) return null;
		return this.queue[this.currentIndex];
	}

	public getQueue(): Track[] {
		return [...this.queue];
	}

	public getCurrentTime(): number {
		return this.pendingSeek !== null ? this.pendingSeek : this.audio.currentTime;
	}

	public getDuration(): number {
		return this.audio.duration || 0;
	}

	public getVolume(): number {
		return this.volume;
	}

	public getMutedState(): boolean {
		return this.isMutedPrivate;
	}

	public getShuffle(): boolean {
		return this.shuffle;
	}

	public getRepeat(): RepeatMode {
		return this.repeat;
	}

	public getQueueIndex(): number {
		return this.currentIndex;
	}

	public getIsPlaying(): boolean {
		return this.isPlaying;
	}

	public getAnalyser(): AnalyserNode | null {
		if (!this.audioContext && (this.isPlaying || !this.audio.paused)) {
			void this.initAudioContext().catch(() => undefined);
		} else if (
			this.audioContext &&
			this.audioContext.state === 'suspended' &&
			(this.isPlaying || !this.audio.paused)
		) {
			void this.audioContext.resume().catch(() => undefined);
		}
		return this.analyser;
	}

	public isReady(): boolean {
		return this.audio.readyState >= 2;
	}

	public destroy(): void {
		this.intendedPlaying = false;
		this.isSwitchingSource = false;
		this.clearStartupWatchdog();
		this.destroyHls();
		this.pitchShifterNode?.dispose();
		this.pitchShifterNode = null;
		this.audio.pause();
		this.audio.src = '';
		this.removeAllListeners();
	}
}

export const playerEngine = new PlayerEngine();
