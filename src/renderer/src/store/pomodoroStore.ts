import { create } from 'zustand';
import { useAudioStudioStore } from './audioStudioStore';
import usePlayerStore from './playerStore';

export type PomodoroPresetId = '25-5' | '50-10' | '15-3';
export type PomodoroPhase = 'idle' | 'focus' | 'break';

export const POMODORO_PRESETS: Record<
	PomodoroPresetId,
	{ label: string; focusMin: number; breakMin: number }
> = {
	'25-5': { label: '25 / 5 мин', focusMin: 25, breakMin: 5 },
	'50-10': { label: '50 / 10 мин', focusMin: 50, breakMin: 10 },
	'15-3': { label: '15 / 3 мин', focusMin: 15, breakMin: 3 },
};

function playPomodoroChime(isBreak: boolean): void {
	try {
		const AudioCtor =
			window.AudioContext ||
			(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
		if (!AudioCtor) return;
		const ctx = new AudioCtor();
		const now = ctx.currentTime;
		const notes = isBreak ? [523.25, 659.25, 783.99] : [440, 554.37, 659.25];
		notes.forEach((freq, i) => {
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = 'sine';
			const start = now + i * 0.11;
			osc.frequency.setValueAtTime(freq, start);
			gain.gain.setValueAtTime(0.001, start);
			gain.gain.exponentialRampToValueAtTime(0.06, start + 0.02);
			gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
			osc.connect(gain);
			gain.connect(ctx.destination);
			osc.start(start);
			osc.stop(start + 0.36);
		});
		window.setTimeout(() => {
			void ctx.close().catch(() => undefined);
		}, 900);
	} catch {
		// Ignore audio chime errors
	}
}

interface PomodoroState {
	preset: PomodoroPresetId;
	phase: PomodoroPhase;
	running: boolean;
	remainingSec: number;
	completedCycles: number;
	autoMusicVibe: boolean;
	setPreset: (preset: PomodoroPresetId) => void;
	setAutoMusicVibe: (enabled: boolean) => void;
	start: () => void;
	pause: () => void;
	reset: () => void;
	skipPhase: () => void;
}

let timerId: number | null = null;

function clearTick(): void {
	if (timerId !== null) {
		window.clearInterval(timerId);
		timerId = null;
	}
}

export const usePomodoroStore = create<PomodoroState>((set, get) => {
	const applyPhaseVibe = (phase: PomodoroPhase): void => {
		if (!get().autoMusicVibe) return;
		const studio = useAudioStudioStore.getState();
		const player = usePlayerStore.getState();
		if (phase === 'focus') {
			if (studio.ambient.rain === 0) studio.setAmbientChannel('rain', 20);
			if (player.currentTrack && !player.isPlaying) {
				void player.play();
			}
		} else if (phase === 'break') {
			if (studio.ambient.rain === 20) studio.setAmbientChannel('rain', 0);
			if (studio.vibePreset !== 'off') studio.setVibePreset('off');
		}
	};

	const switchPhase = (nextPhase: 'focus' | 'break', countComplete: boolean): void => {
		const cfg = POMODORO_PRESETS[get().preset];
		const sec = (nextPhase === 'focus' ? cfg.focusMin : cfg.breakMin) * 60;
		playPomodoroChime(nextPhase === 'break');
		set(s => ({
			phase: nextPhase,
			remainingSec: sec,
			completedCycles: countComplete ? s.completedCycles + 1 : s.completedCycles,
		}));
		applyPhaseVibe(nextPhase);
	};

	const ensureTickLoop = (): void => {
		clearTick();
		timerId = window.setInterval(() => {
			const s = get();
			if (!s.running || s.phase === 'idle') {
				clearTick();
				return;
			}
			if (s.remainingSec <= 1) {
				if (s.phase === 'focus') {
					switchPhase('break', true);
				} else {
					switchPhase('focus', false);
				}
				return;
			}
			set({ remainingSec: s.remainingSec - 1 });
		}, 1000);
	};

	return {
		preset: '25-5',
		phase: 'idle',
		running: false,
		remainingSec: 25 * 60,
		completedCycles: 0,
		autoMusicVibe: true,

		setPreset: preset => {
			clearTick();
			const cfg = POMODORO_PRESETS[preset];
			set({
				preset,
				phase: 'idle',
				running: false,
				remainingSec: cfg.focusMin * 60,
			});
		},

		setAutoMusicVibe: autoMusicVibe => set({ autoMusicVibe }),

		start: () => {
			const s = get();
			const nextPhase = s.phase === 'idle' ? 'focus' : s.phase;
			const cfg = POMODORO_PRESETS[s.preset];
			const nextSec = s.phase === 'idle' ? cfg.focusMin * 60 : s.remainingSec;
			set({ phase: nextPhase, remainingSec: nextSec, running: true });
			applyPhaseVibe(nextPhase);
			ensureTickLoop();
		},

		pause: () => {
			clearTick();
			set({ running: false });
		},

		reset: () => {
			clearTick();
			const cfg = POMODORO_PRESETS[get().preset];
			set({ phase: 'idle', running: false, remainingSec: cfg.focusMin * 60 });
		},

		skipPhase: () => {
			const s = get();
			if (s.phase === 'focus') {
				switchPhase('break', true);
			} else {
				switchPhase('focus', false);
			}
		},
	};
});
