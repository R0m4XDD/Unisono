import { create } from 'zustand';
import {
	playerEngine,
	type VibePresetId,
	type AcousticSpaceId,
	type DspStudioState,
} from '../audio/PlayerEngine';
import { clampPitchSemitones, clampTempo } from '../audio/PitchShifterNode';
import { ambientMixerEngine, type AmbientLevels } from '../audio/AmbientMixerEngine';

export type { VibePresetId, AcousticSpaceId, AmbientLevels };

export interface TrackCueBookmark {
	id: string;
	time: number;
	label: string;
}

export const VIBE_PRESET_META: Record<
	VibePresetId,
	{ label: string; short: string; description: string }
> = {
	off: {
		label: 'Оригинал',
		short: 'Выкл',
		description: 'Чистое звучание без вайб-эффектов',
	},
	'slowed-reverb': {
		label: 'Slowed + Reverb',
		short: 'Slowed',
		description: 'Замедление 0.84x с глубоким атмосферным залом',
	},
	nightcore: {
		label: 'Nightcore',
		short: 'Nightcore',
		description: 'Ускорение 1.22x с яркими высокими частотами',
	},
	'bass-boost': {
		label: 'Bass Boost',
		short: 'Bass+',
		description: 'Плотный суббас +7.5 дБ с защитой от хрипов',
	},
	lofi: {
		label: 'Lo-Fi Radio',
		short: 'Lo-Fi',
		description: 'Тёплый винтажный радио-фильтр 280 Гц – 3.4 кГц',
	},
	spatial: {
		label: '3D / Spatial',
		short: '3D',
		description: 'Плавное объёмное панорамирование вокруг слушателя',
	},
};

export const ACOUSTIC_SPACE_META: Record<AcousticSpaceId, { label: string; description: string }> =
	{
		off: {
			label: 'Без пространства',
			description: 'Прямой студийный сигнал',
		},
		'next-room': {
			label: 'Соседняя комната',
			description: 'Приглушённый бас с тусовки за стеной',
		},
		'night-car': {
			label: 'Ночная машина',
			description: 'Плотное тёплое звучание салона авто',
		},
		metro: {
			label: 'Подземный переход',
			description: 'Глубокое эхо и отражения пустого перехода',
		},
		arena: {
			label: 'Арена / Стадион',
			description: 'Масштабный концертный зал с длинным хвостом',
		},
	};

export const AMBIENT_CHANNEL_META: Array<{
	key: keyof AmbientLevels;
	label: string;
	description: string;
}> = [
	{ key: 'rain', label: 'Ночной дождь', description: 'Мягкий шум дождя по стеклу' },
	{ key: 'vinyl', label: 'Винил', description: 'Тёплый аналоговый треск пластинки' },
	{ key: 'storm', label: 'Гроза', description: 'Глубокий далёкий раскат грома' },
	{ key: 'city', label: 'Ночной город / кафе', description: 'Приглушённый гул ночного мегаполиса' },
];

export type GameOverlayPosition = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';

const STORAGE_KEY = 'unisono-audio-studio-v1';

interface PersistedStudioState extends DspStudioState {
	karaokeMode: boolean;
	autoNormalize: boolean;
	tempo: number;
	tempoOverride: boolean;
	pitchSemitones: number;
	preservePitch: boolean;
	smartCueEnabled: boolean;
	edgeControlsEnabled: boolean;
	volumeStepPercent: number;
	outputDeviceId: string;
	ambient: AmbientLevels;
	bookmarksByTrack: Record<string, TrackCueBookmark[]>;
	crossfadeSeconds: number;
	ghostMode: boolean;
	gameOverlayEnabled: boolean;
	gameOverlayPosition: GameOverlayPosition;
	gameOverlayDurationSec: number;
	clipboardWatchEnabled: boolean;
	gameRulesEnabled: boolean;
	gameEcoMode: boolean;
	manualEcoMode: boolean;
	gameAutoDuck: boolean;
	gameDuckPercent: number;
	customGameProcesses: string[];
}

const VALID_VIBES = new Set<string>([
	'off',
	'slowed-reverb',
	'nightcore',
	'bass-boost',
	'lofi',
	'spatial',
]);
const VALID_SPACES = new Set<string>(['off', 'next-room', 'night-car', 'metro', 'arena']);
const VALID_OVERLAY_POS = new Set<string>(['top-right', 'top-left', 'bottom-right', 'bottom-left']);

function loadInitialStudio(): PersistedStudioState {
	const fallback: PersistedStudioState = {
		vibePreset: 'off',
		spacePreset: 'off',
		nightMode: false,
		monoMode: false,
		karaokeMode: false,
		autoNormalize: true,
		tempo: 1,
		tempoOverride: false,
		pitchSemitones: 0,
		preservePitch: true,
		smartCueEnabled: false,
		edgeControlsEnabled: true,
		volumeStepPercent: 5,
		balance: 0,
		outputDeviceId: 'default',
		ambient: { rain: 0, vinyl: 0, storm: 0, city: 0 },
		bookmarksByTrack: {},
		crossfadeSeconds: 0,
		ghostMode: false,
		gameOverlayEnabled: true,
		gameOverlayPosition: 'top-right',
		gameOverlayDurationSec: 3,
		clipboardWatchEnabled: true,
		gameRulesEnabled: false,
		gameEcoMode: true,
		manualEcoMode: false,
		gameAutoDuck: true,
		gameDuckPercent: 30,
		customGameProcesses: [],
	};
	if (typeof window === 'undefined') return fallback;
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return fallback;
		const parsed = JSON.parse(raw) as Partial<PersistedStudioState>;
		const amb = parsed.ambient ?? fallback.ambient;
		return {
			vibePreset:
				parsed.vibePreset && VALID_VIBES.has(parsed.vibePreset)
					? (parsed.vibePreset as VibePresetId)
					: 'off',
			spacePreset:
				parsed.spacePreset && VALID_SPACES.has(parsed.spacePreset)
					? (parsed.spacePreset as AcousticSpaceId)
					: 'off',
			nightMode: Boolean(parsed.nightMode),
			monoMode: Boolean(parsed.monoMode),
			karaokeMode: Boolean(parsed.karaokeMode),
			autoNormalize: parsed.autoNormalize !== false,
			tempo: typeof parsed.tempo === 'number' ? clampTempo(parsed.tempo) : 1,
			tempoOverride: Boolean(parsed.tempoOverride),
			pitchSemitones:
				typeof parsed.pitchSemitones === 'number' ? clampPitchSemitones(parsed.pitchSemitones) : 0,
			preservePitch: parsed.preservePitch !== false,
			smartCueEnabled: Boolean(parsed.smartCueEnabled),
			edgeControlsEnabled: parsed.edgeControlsEnabled !== false,
			volumeStepPercent:
				typeof parsed.volumeStepPercent === 'number' && Number.isFinite(parsed.volumeStepPercent)
					? Math.max(1, Math.min(100, Math.round(parsed.volumeStepPercent)))
					: 5,
			balance:
				typeof parsed.balance === 'number' && Number.isFinite(parsed.balance)
					? Math.max(-1, Math.min(1, parsed.balance))
					: 0,
			outputDeviceId:
				typeof parsed.outputDeviceId === 'string' && parsed.outputDeviceId
					? parsed.outputDeviceId
					: 'default',
			ambient: {
				rain: Math.max(0, Math.min(100, Number(amb.rain) || 0)),
				vinyl: Math.max(0, Math.min(100, Number(amb.vinyl) || 0)),
				storm: Math.max(0, Math.min(100, Number(amb.storm) || 0)),
				city: Math.max(0, Math.min(100, Number(amb.city) || 0)),
			},
			bookmarksByTrack:
				parsed.bookmarksByTrack && typeof parsed.bookmarksByTrack === 'object'
					? parsed.bookmarksByTrack
					: {},
			crossfadeSeconds:
				typeof parsed.crossfadeSeconds === 'number' && Number.isFinite(parsed.crossfadeSeconds)
					? Math.max(0, Math.min(12, Math.round(parsed.crossfadeSeconds)))
					: 0,
			ghostMode: Boolean(parsed.ghostMode),
			gameOverlayEnabled: parsed.gameOverlayEnabled !== false,
			gameOverlayPosition:
				parsed.gameOverlayPosition && VALID_OVERLAY_POS.has(parsed.gameOverlayPosition)
					? (parsed.gameOverlayPosition as GameOverlayPosition)
					: 'top-right',
			gameOverlayDurationSec:
				typeof parsed.gameOverlayDurationSec === 'number' &&
				Number.isFinite(parsed.gameOverlayDurationSec)
					? Math.max(2, Math.min(6, Math.round(parsed.gameOverlayDurationSec)))
					: 3,
			clipboardWatchEnabled: parsed.clipboardWatchEnabled !== false,
			gameRulesEnabled: Boolean(parsed.gameRulesEnabled),
			gameEcoMode: parsed.gameEcoMode !== false,
			manualEcoMode: Boolean(parsed.manualEcoMode),
			gameAutoDuck: parsed.gameAutoDuck !== false,
			gameDuckPercent:
				typeof parsed.gameDuckPercent === 'number' && Number.isFinite(parsed.gameDuckPercent)
					? Math.max(10, Math.min(80, Math.round(parsed.gameDuckPercent)))
					: 30,
			customGameProcesses: Array.isArray(parsed.customGameProcesses)
				? parsed.customGameProcesses.filter(s => typeof s === 'string')
				: [],
		};
	} catch {
		return fallback;
	}
}

function persistStudio(state: PersistedStudioState): void {
	if (typeof window === 'undefined') return;
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
	} catch {
		// Ignore quota errors
	}
}

export type SleepTimerMode = 'off' | 'minutes' | 'end-of-track';

interface AudioStudioStore extends PersistedStudioState {
	sleepMode: SleepTimerMode;
	sleepEndsAt: number | null;
	sleepFinishTrack: boolean;
	sleepRemainingSec: number;
	ecoModeActive: boolean;
	trayHiddenEcoActive: boolean;
	activeGameName: string | null;

	setVibePreset: (preset: VibePresetId) => void;
	setSpacePreset: (space: AcousticSpaceId) => void;
	setNightMode: (enabled: boolean) => void;
	setMonoMode: (enabled: boolean) => void;
	setKaraokeMode: (enabled: boolean) => void;
	setAutoNormalize: (enabled: boolean) => void;
	setTempo: (tempo: number) => void;
	setPitchSemitones: (semitones: number) => void;
	setPreservePitch: (preservePitch: boolean) => void;
	resetPitchTempo: () => void;
	setSmartCueEnabled: (enabled: boolean) => void;
	setEdgeControlsEnabled: (enabled: boolean) => void;
	setVolumeStepPercent: (percent: number) => void;
	setBalance: (balance: number) => void;
	setOutputDeviceId: (deviceId: string) => Promise<void>;
	setAmbientChannel: (key: keyof AmbientLevels, value: number) => void;
	resetAmbient: () => void;
	resetDsp: () => void;

	startSleepTimer: (minutes: number, finishTrack?: boolean) => void;
	startSleepEndOfTrack: () => void;
	cancelSleepTimer: () => void;
	setSleepFinishTrack: (finishTrack: boolean) => void;

	addBookmark: (trackId: string, time: number, label?: string) => void;
	removeBookmark: (trackId: string, bookmarkId: string) => void;
	mergeRemoteBookmarks: (remote: Record<string, TrackCueBookmark[]>) => void;

	setCrossfadeSeconds: (seconds: number) => void;
	setGhostMode: (enabled: boolean) => void;
	setGameOverlayEnabled: (enabled: boolean) => void;
	setGameOverlayPosition: (pos: GameOverlayPosition) => void;
	setGameOverlayDurationSec: (sec: number) => void;
	setClipboardWatchEnabled: (enabled: boolean) => void;
	setGameRulesEnabled: (enabled: boolean) => void;
	setGameEcoMode: (enabled: boolean) => void;
	setManualEcoMode: (enabled: boolean) => void;
	setRuntimeGameState: (activeGameName: string | null, ecoModeActive: boolean) => void;
	setTrayHiddenEco: (active: boolean) => void;
	setGameAutoDuck: (enabled: boolean) => void;
	setGameDuckPercent: (pct: number) => void;
	setCustomGameProcesses: (list: string[]) => void;
}

const initial = loadInitialStudio();

function syncEngines(st: PersistedStudioState): void {
	playerEngine.setDspState({
		vibePreset: st.vibePreset,
		spacePreset: st.spacePreset,
		nightMode: st.nightMode,
		monoMode: st.monoMode,
		karaokeMode: st.karaokeMode,
		autoNormalize: st.autoNormalize,
		balance: st.balance,
		tempo: st.tempo,
		tempoOverride: st.tempoOverride,
		pitchSemitones: st.pitchSemitones,
		preservePitch: st.preservePitch,
	});
	playerEngine.setCrossfadeSeconds(st.crossfadeSeconds);
	playerEngine.setSmartCueEnabled(st.smartCueEnabled);
	ambientMixerEngine.setLevels(st.ambient);
	if (st.outputDeviceId && st.outputDeviceId !== 'default') {
		void playerEngine.setOutputDevice(st.outputDeviceId);
		ambientMixerEngine.setOutputDevice(st.outputDeviceId);
	}
}

syncEngines(initial);

let sleepIntervalId: number | null = null;
let sleepTrackEndListenerAttached = false;

export const useAudioStudioStore = create<AudioStudioStore>((set, get) => {
	const extractPersisted = (): PersistedStudioState => {
		const s = get();
		return {
			vibePreset: s.vibePreset,
			spacePreset: s.spacePreset,
			nightMode: s.nightMode,
			monoMode: s.monoMode,
			karaokeMode: s.karaokeMode,
			autoNormalize: s.autoNormalize,
			tempo: s.tempo,
			tempoOverride: s.tempoOverride,
			pitchSemitones: s.pitchSemitones,
			preservePitch: s.preservePitch,
			smartCueEnabled: s.smartCueEnabled,
			edgeControlsEnabled: s.edgeControlsEnabled,
			volumeStepPercent: s.volumeStepPercent,
			balance: s.balance,
			outputDeviceId: s.outputDeviceId,
			ambient: s.ambient,
			bookmarksByTrack: s.bookmarksByTrack,
			crossfadeSeconds: s.crossfadeSeconds,
			ghostMode: s.ghostMode,
			gameOverlayEnabled: s.gameOverlayEnabled,
			gameOverlayPosition: s.gameOverlayPosition,
			gameOverlayDurationSec: s.gameOverlayDurationSec,
			clipboardWatchEnabled: s.clipboardWatchEnabled,
			gameRulesEnabled: s.gameRulesEnabled,
			gameEcoMode: s.gameEcoMode,
			manualEcoMode: s.manualEcoMode,
			gameAutoDuck: s.gameAutoDuck,
			gameDuckPercent: s.gameDuckPercent,
			customGameProcesses: s.customGameProcesses,
		};
	};

	const stopSleepLoop = () => {
		if (sleepIntervalId !== null) {
			window.clearInterval(sleepIntervalId);
			sleepIntervalId = null;
		}
		playerEngine.setSleepFadeMultiplier(1);
	};

	const ensureTrackEndHook = () => {
		if (sleepTrackEndListenerAttached) return;
		sleepTrackEndListenerAttached = true;
		playerEngine.on('end', () => {
			const s = get();
			if (s.sleepMode === 'end-of-track') {
				stopSleepLoop();
				set({ sleepMode: 'off', sleepEndsAt: null, sleepRemainingSec: 0 });
				// Give playerStore's end handler a microtask, then pause strictly at track boundary
				window.setTimeout(() => {
					playerEngine.pause();
					playerEngine.setSleepFadeMultiplier(1);
				}, 20);
			}
		});
	};

	const startSleepLoop = () => {
		stopSleepLoop();
		ensureTrackEndHook();
		sleepIntervalId = window.setInterval(() => {
			const s = get();
			if (s.sleepMode === 'off') {
				stopSleepLoop();
				return;
			}
			if (s.sleepMode === 'end-of-track') {
				const dur = playerEngine.getDuration();
				const cur = playerEngine.getCurrentTime();
				const rem = dur > 0 ? Math.max(0, Math.ceil(dur - cur)) : 0;
				set({ sleepRemainingSec: rem });
				if (dur > 0 && dur - cur <= 8 && dur - cur > 0) {
					playerEngine.setSleepFadeMultiplier(Math.max(0.05, (dur - cur) / 8));
				} else {
					playerEngine.setSleepFadeMultiplier(1);
				}
				return;
			}
			if (!s.sleepEndsAt) return;
			const msLeft = s.sleepEndsAt - Date.now();
			const secLeft = Math.max(0, Math.ceil(msLeft / 1000));
			set({ sleepRemainingSec: secLeft });

			if (msLeft <= 0) {
				if (s.sleepFinishTrack && playerEngine.getIsPlaying()) {
					// Switch to stop strictly at end of current track!
					set({ sleepMode: 'end-of-track', sleepEndsAt: null });
					playerEngine.setSleepFadeMultiplier(1);
				} else {
					playerEngine.pause();
					stopSleepLoop();
					set({ sleepMode: 'off', sleepEndsAt: null, sleepRemainingSec: 0 });
				}
				return;
			}

			// Smooth 12-second fade-out before stopping (only if not waiting for track end)
			if (!s.sleepFinishTrack && msLeft <= 12000) {
				playerEngine.setSleepFadeMultiplier(Math.max(0.04, msLeft / 12000));
			} else {
				playerEngine.setSleepFadeMultiplier(1);
			}
		}, 500);
	};

	return {
		...initial,
		ecoModeActive: initial.manualEcoMode,
		trayHiddenEcoActive: false,
		activeGameName: null,
		sleepMode: 'off',
		sleepEndsAt: null,
		sleepFinishTrack: true,
		sleepRemainingSec: 0,

		setVibePreset: vibePreset => {
			if (vibePreset === 'slowed-reverb' || vibePreset === 'nightcore') {
				set({ vibePreset, tempo: 1, tempoOverride: false });
			} else {
				set({ vibePreset });
			}
			const next = extractPersisted();
			persistStudio(next);
			playerEngine.setDspState(next);
		},

		setSpacePreset: spacePreset => {
			set({ spacePreset });
			const next = extractPersisted();
			persistStudio(next);
			playerEngine.setDspState(next);
		},

		setNightMode: nightMode => {
			set({ nightMode });
			const next = extractPersisted();
			persistStudio(next);
			playerEngine.setDspState(next);
		},

		setMonoMode: monoMode => {
			set({ monoMode });
			const next = extractPersisted();
			persistStudio(next);
			playerEngine.setDspState(next);
		},

		setKaraokeMode: karaokeMode => {
			set({ karaokeMode });
			const next = extractPersisted();
			persistStudio(next);
			playerEngine.setDspState(next);
		},

		setAutoNormalize: autoNormalize => {
			set({ autoNormalize });
			const next = extractPersisted();
			persistStudio(next);
			playerEngine.setDspState(next);
		},

		setTempo: tempo => {
			const clamped = clampTempo(tempo);
			const vibe = get().vibePreset;
			const isSpeedVibe = vibe === 'slowed-reverb' || vibe === 'nightcore';
			const tempoOverride = Math.abs(clamped - 1) >= 0.005 || isSpeedVibe;
			set({ tempo: clamped, tempoOverride });
			const next = extractPersisted();
			persistStudio(next);
			playerEngine.setDspState(next);
		},

		setPitchSemitones: semitones => {
			const clamped = clampPitchSemitones(semitones);
			set({ pitchSemitones: clamped });
			const next = extractPersisted();
			persistStudio(next);
			playerEngine.setDspState(next);
		},

		setPreservePitch: preservePitch => {
			set({ preservePitch });
			const next = extractPersisted();
			persistStudio(next);
			playerEngine.setDspState(next);
		},

		resetPitchTempo: () => {
			set({ tempo: 1, tempoOverride: false, pitchSemitones: 0, preservePitch: true });
			const next = extractPersisted();
			persistStudio(next);
			playerEngine.setDspState(next);
		},

		setSmartCueEnabled: smartCueEnabled => {
			set({ smartCueEnabled });
			playerEngine.setSmartCueEnabled(smartCueEnabled);
			persistStudio(extractPersisted());
		},

		setEdgeControlsEnabled: edgeControlsEnabled => {
			set({ edgeControlsEnabled });
			persistStudio(extractPersisted());
		},

		setVolumeStepPercent: percent => {
			const clamped = Math.max(1, Math.min(100, Math.round(percent)));
			set({ volumeStepPercent: clamped });
			persistStudio(extractPersisted());
		},

		setBalance: balance => {
			const clamped = Math.round(Math.max(-1, Math.min(1, balance)) * 20) / 20;
			set({ balance: clamped });
			const next = extractPersisted();
			persistStudio(next);
			playerEngine.setDspState(next);
		},

		setOutputDeviceId: async deviceId => {
			const cleanId = deviceId || 'default';
			set({ outputDeviceId: cleanId });
			persistStudio(extractPersisted());
			await playerEngine.setOutputDevice(cleanId);
			ambientMixerEngine.setOutputDevice(cleanId);
		},

		setAmbientChannel: (key, value) => {
			const clamped = Math.max(0, Math.min(100, Math.round(value)));
			const ambient = { ...get().ambient, [key]: clamped };
			set({ ambient });
			persistStudio(extractPersisted());
			ambientMixerEngine.setLevels(ambient);
		},

		resetAmbient: () => {
			const ambient: AmbientLevels = { rain: 0, vinyl: 0, storm: 0, city: 0 };
			set({ ambient });
			persistStudio(extractPersisted());
			ambientMixerEngine.setLevels(ambient);
		},

		resetDsp: () => {
			set({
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
			});
			const next = extractPersisted();
			persistStudio(next);
			playerEngine.setDspState(next);
		},

		startSleepTimer: (minutes, finishTrack) => {
			const safeMins = Math.max(1, Math.min(240, Math.round(minutes)));
			const endsAt = Date.now() + safeMins * 60 * 1000;
			set({
				sleepMode: 'minutes',
				sleepEndsAt: endsAt,
				sleepFinishTrack: finishTrack ?? get().sleepFinishTrack,
				sleepRemainingSec: safeMins * 60,
			});
			startSleepLoop();
		},

		startSleepEndOfTrack: () => {
			set({
				sleepMode: 'end-of-track',
				sleepEndsAt: null,
				sleepRemainingSec: Math.max(
					0,
					Math.ceil(playerEngine.getDuration() - playerEngine.getCurrentTime())
				),
			});
			startSleepLoop();
		},

		cancelSleepTimer: () => {
			stopSleepLoop();
			set({ sleepMode: 'off', sleepEndsAt: null, sleepRemainingSec: 0 });
		},

		setSleepFinishTrack: sleepFinishTrack => {
			set({ sleepFinishTrack });
		},

		addBookmark: (trackId, time, label) => {
			if (!trackId || !Number.isFinite(time) || time < 0) return;
			const cleanTime = Math.round(time * 10) / 10;
			const existing = get().bookmarksByTrack[trackId] ?? [];
			// Avoid near-duplicate bookmarks within 1.5 seconds
			if (existing.some(b => Math.abs(b.time - cleanTime) < 1.5)) return;
			const mins = Math.floor(cleanTime / 60);
			const secs = Math.floor(cleanTime % 60);
			const defaultLabel = `${mins}:${secs < 10 ? '0' : ''}${secs}`;
			const nextList = [
				...existing,
				{
					id: `cue_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
					time: cleanTime,
					label: label?.trim() || defaultLabel,
				},
			].sort((a, b) => a.time - b.time);
			set({
				bookmarksByTrack: {
					...get().bookmarksByTrack,
					[trackId]: nextList,
				},
			});
			persistStudio(extractPersisted());
		},

		removeBookmark: (trackId, bookmarkId) => {
			const existing = get().bookmarksByTrack[trackId];
			if (!existing) return;
			const filtered = existing.filter(b => b.id !== bookmarkId);
			const nextMap = { ...get().bookmarksByTrack };
			if (filtered.length === 0) {
				delete nextMap[trackId];
			} else {
				nextMap[trackId] = filtered;
			}
			set({ bookmarksByTrack: nextMap });
			persistStudio(extractPersisted());
		},

		setCrossfadeSeconds: seconds => {
			const clamped = Math.max(0, Math.min(12, Math.round(seconds)));
			set({ crossfadeSeconds: clamped });
			playerEngine.setCrossfadeSeconds(clamped);
			persistStudio(extractPersisted());
		},

		setGhostMode: ghostMode => {
			set({ ghostMode });
			persistStudio(extractPersisted());
		},

		setGameOverlayEnabled: gameOverlayEnabled => {
			set({ gameOverlayEnabled });
			persistStudio(extractPersisted());
		},

		setGameOverlayPosition: gameOverlayPosition => {
			set({ gameOverlayPosition });
			persistStudio(extractPersisted());
		},

		setGameOverlayDurationSec: sec => {
			const clamped = Math.max(2, Math.min(6, Math.round(sec)));
			set({ gameOverlayDurationSec: clamped });
			persistStudio(extractPersisted());
		},

		setClipboardWatchEnabled: clipboardWatchEnabled => {
			set({ clipboardWatchEnabled });
			persistStudio(extractPersisted());
		},

		setGameRulesEnabled: gameRulesEnabled => {
			set({ gameRulesEnabled });
			persistStudio(extractPersisted());
		},

		setGameEcoMode: gameEcoMode => {
			set({ gameEcoMode });
			persistStudio(extractPersisted());
		},

		setManualEcoMode: manualEcoMode => {
			set(s => ({
				manualEcoMode,
				ecoModeActive:
					manualEcoMode ||
					s.trayHiddenEcoActive ||
					Boolean(s.gameRulesEnabled && s.activeGameName && s.gameEcoMode),
			}));
			persistStudio(extractPersisted());
		},

		setRuntimeGameState: (activeGameName, ecoModeActive) => {
			set(s => ({
				activeGameName,
				ecoModeActive: ecoModeActive || s.manualEcoMode || s.trayHiddenEcoActive,
			}));
		},

		setTrayHiddenEco: active => {
			set(s => ({
				trayHiddenEcoActive: active,
				ecoModeActive:
					s.manualEcoMode ||
					active ||
					Boolean(s.gameRulesEnabled && s.activeGameName && s.gameEcoMode),
			}));
		},

		setGameAutoDuck: gameAutoDuck => {
			set({ gameAutoDuck });
			persistStudio(extractPersisted());
		},

		setGameDuckPercent: pct => {
			const clamped = Math.max(10, Math.min(80, Math.round(pct)));
			set({ gameDuckPercent: clamped });
			persistStudio(extractPersisted());
		},

		setCustomGameProcesses: list => {
			set({ customGameProcesses: list.map(s => s.trim()).filter(Boolean) });
			persistStudio(extractPersisted());
		},

		mergeRemoteBookmarks: remote => {
			if (!remote || typeof remote !== 'object') return;
			const current = { ...get().bookmarksByTrack };
			let changed = false;
			for (const [trackId, list] of Object.entries(remote)) {
				if (!trackId || !Array.isArray(list)) continue;
				const prev = current[trackId] ?? [];
				const seen = new Set(prev.map(b => `${Math.round(b.time)}:${b.label.toLowerCase()}`));
				const next = [...prev];
				for (const item of list) {
					if (!item || !Number.isFinite(item.time)) continue;
					const lbl = (item.label || 'Метка').trim();
					const sig = `${Math.round(item.time)}:${lbl.toLowerCase()}`;
					if (seen.has(sig)) continue;
					seen.add(sig);
					next.push({
						id: item.id || `bm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
						time: Math.max(0, item.time),
						label: lbl,
					});
					changed = true;
				}
				if (next.length > prev.length) {
					current[trackId] = next.sort((a, b) => a.time - b.time);
				}
			}
			if (changed) {
				set({ bookmarksByTrack: current });
				persistStudio(extractPersisted());
			}
		},
	};
});

export function useHasActiveAudioFx(): boolean {
	return useAudioStudioStore(
		s =>
			s.vibePreset !== 'off' ||
			s.spacePreset !== 'off' ||
			s.nightMode ||
			s.monoMode ||
			s.karaokeMode ||
			s.balance !== 0 ||
			s.tempo !== 1 ||
			s.pitchSemitones !== 0 ||
			!s.preservePitch ||
			s.ambient.rain > 0 ||
			s.ambient.vinyl > 0 ||
			s.ambient.storm > 0 ||
			s.ambient.city > 0 ||
			s.sleepMode !== 'off'
	);
}
