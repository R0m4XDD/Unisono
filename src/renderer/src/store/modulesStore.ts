import { create } from 'zustand';

export type UnisonoModuleId =
	| 'dspAudio'
	| 'ambientMixer'
	| 'gameOverlay'
	| 'petReactions'
	| 'ambientScreensaver'
	| 'obsBridge'
	| 'remoteControl'
	| 'rgbSync'
	| 'socialJam';

export interface ModulesState {
	enabled: Record<UnisonoModuleId, boolean>;
	toggleModule: (id: UnisonoModuleId) => void;
	setModule: (id: UnisonoModuleId, value: boolean) => void;
}

const STORAGE_KEY = 'unisono-modules-v1';

const DEFAULT_MODULES: Record<UnisonoModuleId, boolean> = {
	dspAudio: true,
	ambientMixer: true,
	gameOverlay: false,
	petReactions: true,
	ambientScreensaver: false,
	obsBridge: false,
	remoteControl: false,
	rgbSync: false,
	socialJam: false,
};

function loadModules(): Record<UnisonoModuleId, boolean> {
	if (typeof window === 'undefined') return { ...DEFAULT_MODULES };
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return { ...DEFAULT_MODULES };
		const parsed = JSON.parse(raw) as Partial<Record<UnisonoModuleId, boolean>>;
		return { ...DEFAULT_MODULES, ...parsed };
	} catch {
		return { ...DEFAULT_MODULES };
	}
}

export const useModulesStore = create<ModulesState>((set, get) => ({
	enabled: loadModules(),
	toggleModule: id => {
		const next = { ...get().enabled, [id]: !get().enabled[id] };
		if (typeof window !== 'undefined') {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
		}
		set({ enabled: next });
	},
	setModule: (id, value) => {
		const next = { ...get().enabled, [id]: value };
		if (typeof window !== 'undefined') {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
		}
		set({ enabled: next });
	},
}));
