import { create } from 'zustand';
import { useThemeStore, type LayoutOverride } from './themeStore';
import { useEqStore, EQ_PRESETS } from './eqStore';
import { usePerformanceStore } from './performanceStore';
import { useAudioStudioStore, type VibePresetId, type AcousticSpaceId } from './audioStudioStore';
import usePlayerStore from './playerStore';

export type ProfileIconId = 'gamepad' | 'moon' | 'briefcase' | 'headphones' | 'sparkles';

export interface UnisonoProfileSnapshot {
	themePreset?: string;
	layoutOverride?: LayoutOverride;
	eq: {
		enabled: boolean;
		presetId: string;
		autoEqId: string | null;
		gains: number[];
		preamp: number;
		limiterEnabled: boolean;
	};
	dsp: {
		vibePreset: VibePresetId;
		spacePreset: AcousticSpaceId;
		nightMode: boolean;
		monoMode: boolean;
		karaokeMode: boolean;
		autoNormalize: boolean;
		tempo: number;
		pitchSemitones: number;
		preservePitch: boolean;
	};
	manualEcoMode: boolean;
	volume?: number;
	volumeStepPercent?: number;
}

export interface UnisonoProfile {
	id: string;
	name: string;
	description: string;
	icon: ProfileIconId;
	isBuiltIn?: boolean;
	snapshot: UnisonoProfileSnapshot;
}

const STORAGE_KEY = 'unisono-profiles-v1';

const flatPreset = EQ_PRESETS.find(p => p.id === 'flat') ?? {
	gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
	preamp: 0,
};
const nightPreset = EQ_PRESETS.find(p => p.id === 'night') ?? {
	gains: [-3, -2, 0, 1.5, 2, 2, 1, -1, -2.5, -4],
	preamp: 0,
};

export const BUILTIN_PROFILES: UnisonoProfile[] = [
	{
		id: 'builtin-gaming',
		name: 'Игры',
		description: 'Максимум производительности, чистый звук без эффектов',
		icon: 'gamepad',
		isBuiltIn: true,
		snapshot: {
			eq: {
				enabled: false,
				presetId: 'flat',
				autoEqId: null,
				gains: [...flatPreset.gains],
				preamp: flatPreset.preamp,
				limiterEnabled: true,
			},
			dsp: {
				vibePreset: 'off',
				spacePreset: 'off',
				nightMode: false,
				monoMode: false,
				karaokeMode: false,
				autoNormalize: true,
				tempo: 1,
				pitchSemitones: 0,
				preservePitch: true,
			},
			manualEcoMode: true,
		},
	},
	{
		id: 'builtin-night',
		name: 'Ночь',
		description: 'Мягкий ночной звук, ночной EQ и автонормализация',
		icon: 'moon',
		isBuiltIn: true,
		snapshot: {
			eq: {
				enabled: true,
				presetId: 'night',
				autoEqId: null,
				gains: [...nightPreset.gains],
				preamp: nightPreset.preamp,
				limiterEnabled: true,
			},
			dsp: {
				vibePreset: 'off',
				spacePreset: 'off',
				nightMode: true,
				monoMode: false,
				karaokeMode: false,
				autoNormalize: true,
				tempo: 1,
				pitchSemitones: 0,
				preservePitch: true,
			},
			manualEcoMode: false,
		},
	},
	{
		id: 'builtin-work',
		name: 'Работа',
		description: 'Ровный фоновый звук и автонормализация',
		icon: 'briefcase',
		isBuiltIn: true,
		snapshot: {
			eq: {
				enabled: false,
				presetId: 'flat',
				autoEqId: null,
				gains: [...flatPreset.gains],
				preamp: flatPreset.preamp,
				limiterEnabled: true,
			},
			dsp: {
				vibePreset: 'off',
				spacePreset: 'off',
				nightMode: false,
				monoMode: false,
				karaokeMode: false,
				autoNormalize: true,
				tempo: 1,
				pitchSemitones: 0,
				preservePitch: true,
			},
			manualEcoMode: false,
		},
	},
	{
		id: 'builtin-audiophile',
		name: 'Аудиофил',
		description: 'Flat + лимитер, без DSP-примесей, Eco выкл',
		icon: 'headphones',
		isBuiltIn: true,
		snapshot: {
			eq: {
				enabled: false,
				presetId: 'flat',
				autoEqId: null,
				gains: [...flatPreset.gains],
				preamp: flatPreset.preamp,
				limiterEnabled: true,
			},
			dsp: {
				vibePreset: 'off',
				spacePreset: 'off',
				nightMode: false,
				monoMode: false,
				karaokeMode: false,
				autoNormalize: false,
				tempo: 1,
				pitchSemitones: 0,
				preservePitch: true,
			},
			manualEcoMode: false,
		},
	},
];

interface PersistedProfiles {
	customProfiles: UnisonoProfile[];
	activeProfileId: string | null;
}

function loadPersisted(): PersistedProfiles {
	if (typeof window === 'undefined') {
		return { customProfiles: [], activeProfileId: null };
	}
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return { customProfiles: [], activeProfileId: null };
		const parsed = JSON.parse(raw) as Partial<PersistedProfiles>;
		const customProfiles = Array.isArray(parsed.customProfiles)
			? parsed.customProfiles.filter((p): p is UnisonoProfile =>
					Boolean(p && typeof p.id === 'string' && typeof p.name === 'string' && p.snapshot)
				)
			: [];
		const activeProfileId =
			typeof parsed.activeProfileId === 'string' ? parsed.activeProfileId : null;
		return { customProfiles, activeProfileId };
	} catch {
		return { customProfiles: [], activeProfileId: null };
	}
}

function savePersisted(data: PersistedProfiles): void {
	if (typeof window === 'undefined') return;
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
	} catch {
		// Ignore quota errors
	}
}

export function captureCurrentProfileSnapshot(): UnisonoProfileSnapshot {
	const theme = useThemeStore.getState();
	const eq = useEqStore.getState();
	const studio = useAudioStudioStore.getState();
	const player = usePlayerStore.getState();

	return {
		themePreset: theme.themePreset,
		layoutOverride: theme.layoutOverride,
		eq: {
			enabled: eq.enabled,
			presetId: eq.presetId,
			autoEqId: eq.autoEqId,
			gains: [...eq.gains],
			preamp: eq.preamp,
			limiterEnabled: eq.limiterEnabled,
		},
		dsp: {
			vibePreset: studio.vibePreset,
			spacePreset: studio.spacePreset,
			nightMode: studio.nightMode,
			monoMode: studio.monoMode,
			karaokeMode: studio.karaokeMode,
			autoNormalize: studio.autoNormalize,
			tempo: studio.tempo,
			pitchSemitones: studio.pitchSemitones,
			preservePitch: studio.preservePitch,
		},
		manualEcoMode: usePerformanceStore.getState().config.enabled,
		volume: Math.round((player.isMuted ? 0 : player.volume) * 100) / 100,
		volumeStepPercent: studio.volumeStepPercent,
	};
}

export function applyProfileSnapshot(snapshot: UnisonoProfileSnapshot): void {
	const theme = useThemeStore.getState();
	if (snapshot.themePreset) {
		theme.setThemePreset(snapshot.themePreset);
	}
	if (snapshot.layoutOverride) {
		theme.setLayoutOverride(snapshot.layoutOverride);
	}

	const eq = useEqStore.getState();
	eq.applySnapshot(snapshot.eq);

	const studio = useAudioStudioStore.getState();
	studio.setVibePreset(snapshot.dsp.vibePreset);
	studio.setSpacePreset(snapshot.dsp.spacePreset);
	studio.setNightMode(snapshot.dsp.nightMode);
	studio.setMonoMode(snapshot.dsp.monoMode);
	studio.setKaraokeMode(snapshot.dsp.karaokeMode);
	studio.setAutoNormalize(snapshot.dsp.autoNormalize);
	studio.setTempo(snapshot.dsp.tempo);
	studio.setPitchSemitones(snapshot.dsp.pitchSemitones);
	studio.setPreservePitch(snapshot.dsp.preservePitch);
	void usePerformanceStore.getState().updateConfig({ enabled: snapshot.manualEcoMode });
	if (typeof snapshot.volumeStepPercent === 'number') {
		studio.setVolumeStepPercent(snapshot.volumeStepPercent);
	}

	if (typeof snapshot.volume === 'number') {
		const player = usePlayerStore.getState();
		const clampedVol = Math.max(0, Math.min(1, snapshot.volume));
		player.setVolume(clampedVol);
	}
}

interface ProfilesStoreState {
	customProfiles: UnisonoProfile[];
	activeProfileId: string | null;
	getAllProfiles: () => UnisonoProfile[];
	applyProfile: (id: string) => boolean;
	saveCurrentAsProfile: (
		name: string,
		description?: string,
		icon?: ProfileIconId
	) => UnisonoProfile | null;
	updateCustomProfileFromCurrent: (id: string) => boolean;
	deleteCustomProfile: (id: string) => void;
}

const initial = loadPersisted();

export const useProfilesStore = create<ProfilesStoreState>((set, get) => ({
	customProfiles: initial.customProfiles,
	activeProfileId: initial.activeProfileId,

	getAllProfiles: () => [...BUILTIN_PROFILES, ...get().customProfiles],

	applyProfile: id => {
		const target = [...BUILTIN_PROFILES, ...get().customProfiles].find(p => p.id === id);
		if (!target) return false;
		applyProfileSnapshot(target.snapshot);
		set({ activeProfileId: target.id });
		savePersisted({ customProfiles: get().customProfiles, activeProfileId: target.id });
		return true;
	},

	saveCurrentAsProfile: (rawName, rawDesc, icon = 'sparkles') => {
		const name = rawName.trim();
		if (!name) return null;
		const profile: UnisonoProfile = {
			id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
			name,
			description: rawDesc?.trim() || 'Пользовательский профиль',
			icon,
			isBuiltIn: false,
			snapshot: captureCurrentProfileSnapshot(),
		};
		const nextCustom = [...get().customProfiles, profile];
		set({ customProfiles: nextCustom, activeProfileId: profile.id });
		savePersisted({ customProfiles: nextCustom, activeProfileId: profile.id });
		return profile;
	},

	updateCustomProfileFromCurrent: id => {
		const existing = get().customProfiles.find(p => p.id === id);
		if (!existing) return false;
		const nextCustom = get().customProfiles.map(p =>
			p.id === id ? { ...p, snapshot: captureCurrentProfileSnapshot() } : p
		);
		set({ customProfiles: nextCustom, activeProfileId: id });
		savePersisted({ customProfiles: nextCustom, activeProfileId: id });
		return true;
	},

	deleteCustomProfile: id => {
		const nextCustom = get().customProfiles.filter(p => p.id !== id);
		const nextActive = get().activeProfileId === id ? null : get().activeProfileId;
		set({ customProfiles: nextCustom, activeProfileId: nextActive });
		savePersisted({ customProfiles: nextCustom, activeProfileId: nextActive });
	},
}));
