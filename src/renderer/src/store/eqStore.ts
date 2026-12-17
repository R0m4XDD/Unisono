import { create } from 'zustand';
import { playerEngine, EQ_FREQUENCIES } from '../audio/PlayerEngine';
import { getAutoEqPresetById } from '../audio/autoEqPresets';

export interface EqPreset {
	id: string;
	label: string;
	gains: number[];
	preamp: number;
}

export const EQ_BAND_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];

export const EQ_PRESETS: EqPreset[] = [
	{
		id: 'flat',
		label: 'Flat',
		gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
		preamp: 0,
	},
	{
		id: 'clean-bass',
		label: 'Чистый бас',
		gains: [5.5, 5, 3, 0.5, -0.5, 0, 1, 2, 2.5, 2],
		preamp: -1.5,
	},
	{
		id: 'bass-boost',
		label: 'Bass Boost',
		gains: [7.5, 6.5, 4.5, 2, 0, 0, 0.5, 1, 1.5, 1.5],
		preamp: -2.5,
	},
	{
		id: 'electronic',
		label: 'Electronic',
		gains: [5, 4.5, 2, 0, -1.5, 0.5, 2, 3.5, 4, 3.5],
		preamp: -1.5,
	},
	{
		id: 'rock',
		label: 'Rock',
		gains: [4, 3, 1.5, -1, -1.5, 0.5, 2.5, 3.5, 4, 3],
		preamp: -1,
	},
	{
		id: 'pop',
		label: 'Pop',
		gains: [-1, 1.5, 3, 3.5, 2, 0, -0.5, 1, 2, 2.5],
		preamp: -0.5,
	},
	{
		id: 'vocal',
		label: 'Вокал',
		gains: [-2, -1.5, -0.5, 1.5, 3.5, 4, 3, 1.5, 0.5, -1],
		preamp: -1,
	},
	{
		id: 'night',
		label: 'Ночной',
		gains: [-3, -2, 0, 1.5, 2, 2, 1, -1, -2.5, -4],
		preamp: 0,
	},
];

const EQ_STORAGE_KEY = 'unisono-eq-v1';

interface PersistedEq {
	enabled: boolean;
	presetId: string;
	autoEqId: string | null;
	gains: number[];
	preamp: number;
	limiterEnabled: boolean;
}

function clampDb(value: number): number {
	return Math.max(-12, Math.min(12, Math.round(value * 2) / 2));
}

function loadInitialEq(): PersistedEq {
	const fallback: PersistedEq = {
		enabled: false,
		presetId: 'flat',
		autoEqId: null,
		gains: new Array(EQ_FREQUENCIES.length).fill(0),
		preamp: 0,
		limiterEnabled: true,
	};
	if (typeof window === 'undefined') return fallback;
	try {
		const raw = localStorage.getItem(EQ_STORAGE_KEY);
		if (!raw) return fallback;
		const parsed = JSON.parse(raw) as Partial<PersistedEq>;
		const gains =
			Array.isArray(parsed.gains) && parsed.gains.length === EQ_FREQUENCIES.length
				? parsed.gains.map(v => clampDb(Number(v) || 0))
				: fallback.gains;
		const validAutoEqId =
			typeof parsed.autoEqId === 'string' && getAutoEqPresetById(parsed.autoEqId)
				? parsed.autoEqId
				: null;
		return {
			enabled: Boolean(parsed.enabled),
			presetId: typeof parsed.presetId === 'string' ? parsed.presetId : 'custom',
			autoEqId: validAutoEqId,
			gains,
			preamp: clampDb(Number(parsed.preamp) || 0),
			limiterEnabled: parsed.limiterEnabled !== false,
		};
	} catch {
		return fallback;
	}
}

function saveAndApply(state: PersistedEq): void {
	if (typeof window !== 'undefined') {
		try {
			localStorage.setItem(EQ_STORAGE_KEY, JSON.stringify(state));
		} catch {
			// Ignore storage quota errors
		}
	}
	playerEngine.setEqualizerState({
		enabled: state.enabled,
		gains: state.gains,
		preamp: state.preamp,
		limiterEnabled: state.limiterEnabled,
	});
}

interface EqStoreState extends PersistedEq {
	setEnabled: (enabled: boolean) => void;
	setBandGain: (index: number, db: number) => void;
	setPreamp: (db: number) => void;
	setLimiterEnabled: (enabled: boolean) => void;
	applyPreset: (presetId: string) => void;
	applyAutoEq: (autoEqId: string) => void;
	clearAutoEq: () => void;
	applySnapshot: (snapshot: {
		enabled: boolean;
		presetId: string;
		autoEqId: string | null;
		gains: number[];
		preamp: number;
		limiterEnabled: boolean;
	}) => void;
	reset: () => void;
}

const initialEq = loadInitialEq();
playerEngine.setEqualizerState({
	enabled: initialEq.enabled,
	gains: initialEq.gains,
	preamp: initialEq.preamp,
	limiterEnabled: initialEq.limiterEnabled,
});

export const useEqStore = create<EqStoreState>((set, get) => ({
	...initialEq,

	setEnabled: (enabled: boolean) => {
		const next: PersistedEq = {
			enabled,
			presetId: get().presetId,
			autoEqId: get().autoEqId,
			gains: get().gains,
			preamp: get().preamp,
			limiterEnabled: get().limiterEnabled,
		};
		set({ enabled });
		saveAndApply(next);
	},

	setBandGain: (index: number, db: number) => {
		if (index < 0 || index >= EQ_FREQUENCIES.length) return;
		const gains = [...get().gains];
		gains[index] = clampDb(db);
		const next: PersistedEq = {
			enabled: true,
			presetId: 'custom',
			autoEqId: null,
			gains,
			preamp: get().preamp,
			limiterEnabled: get().limiterEnabled,
		};
		set(next);
		saveAndApply(next);
	},

	setPreamp: (db: number) => {
		const preamp = clampDb(db);
		const next: PersistedEq = {
			enabled: get().enabled,
			presetId: get().presetId,
			autoEqId: get().autoEqId,
			gains: get().gains,
			preamp,
			limiterEnabled: get().limiterEnabled,
		};
		set({ preamp });
		saveAndApply(next);
	},

	setLimiterEnabled: (limiterEnabled: boolean) => {
		const next: PersistedEq = {
			enabled: get().enabled,
			presetId: get().presetId,
			autoEqId: get().autoEqId,
			gains: get().gains,
			preamp: get().preamp,
			limiterEnabled,
		};
		set({ limiterEnabled });
		saveAndApply(next);
	},

	applyPreset: (presetId: string) => {
		const preset = EQ_PRESETS.find(p => p.id === presetId);
		if (!preset) return;
		const next: PersistedEq = {
			enabled: preset.id === 'flat' ? get().enabled : true,
			presetId: preset.id,
			autoEqId: null,
			gains: [...preset.gains],
			preamp: preset.preamp,
			limiterEnabled: get().limiterEnabled,
		};
		set(next);
		saveAndApply(next);
	},

	applyAutoEq: (autoEqId: string) => {
		const preset = getAutoEqPresetById(autoEqId);
		if (!preset) return;
		const next: PersistedEq = {
			enabled: true,
			presetId: 'autoeq',
			autoEqId: preset.id,
			gains: preset.gains.map(v => clampDb(v)),
			preamp: clampDb(preset.preamp),
			limiterEnabled: get().limiterEnabled,
		};
		set(next);
		saveAndApply(next);
	},

	clearAutoEq: () => {
		const next: PersistedEq = {
			enabled: get().enabled,
			presetId: 'flat',
			autoEqId: null,
			gains: new Array(EQ_FREQUENCIES.length).fill(0),
			preamp: 0,
			limiterEnabled: get().limiterEnabled,
		};
		set(next);
		saveAndApply(next);
	},

	applySnapshot: snapshot => {
		const gains =
			Array.isArray(snapshot.gains) && snapshot.gains.length === EQ_FREQUENCIES.length
				? snapshot.gains.map(v => clampDb(Number(v) || 0))
				: new Array(EQ_FREQUENCIES.length).fill(0);
		const validAutoEqId =
			typeof snapshot.autoEqId === 'string' && getAutoEqPresetById(snapshot.autoEqId)
				? snapshot.autoEqId
				: null;
		const next: PersistedEq = {
			enabled: Boolean(snapshot.enabled),
			presetId: typeof snapshot.presetId === 'string' ? snapshot.presetId : 'custom',
			autoEqId: validAutoEqId,
			gains,
			preamp: clampDb(Number(snapshot.preamp) || 0),
			limiterEnabled: snapshot.limiterEnabled !== false,
		};
		set(next);
		saveAndApply(next);
	},

	reset: () => {
		const next: PersistedEq = {
			enabled: get().enabled,
			presetId: 'flat',
			autoEqId: null,
			gains: new Array(EQ_FREQUENCIES.length).fill(0),
			preamp: 0,
			limiterEnabled: true,
		};
		set(next);
		saveAndApply(next);
	},
}));
