import { create } from 'zustand';
import {
	unisono,
	type PerformanceConfig,
	type PerformanceConfigState,
	type PerformanceMetrics,
} from '../unisono';

const DEFAULT_STATE: PerformanceConfigState = {
	enabled: false,
	disableHardwareAcceleration: false,
	hibernateUiInTray: true,
	lowCpuPriority: true,
	pauseDiscordRpc: true,
	autoOnGame: true,
	autoHideToTrayOnGame: false,
	runtimeActive: false,
	hwAccelDisabledInProcess: false,
	restartRequired: false,
};

interface PerformanceStore {
	config: PerformanceConfigState;
	metrics: PerformanceMetrics | null;
	activeGame: string | null;
	suppressedAutoForGame: string | null;
	windowHidden: boolean;
	trayHidden: boolean;
	maxPerfEffective: boolean;
	uiHibernated: boolean;
	hydrated: boolean;

	hydrate: () => Promise<void>;
	applyConfigFromMain: (cfg: PerformanceConfigState) => void;
	updateConfig: (patch: Partial<PerformanceConfig>) => Promise<PerformanceConfigState>;
	setActiveGame: (game: string | null) => void;
	setSuppressedAutoForGame: (game: string | null) => void;
	setWindowHidden: (hidden: boolean) => void;
	setTrayHidden: (hidden: boolean) => void;
	refreshMetrics: () => Promise<void>;
	freeMemoryNow: () => Promise<void>;
}

function computeDerived(
	cfg: PerformanceConfigState,
	activeGame: string | null,
	suppressedAutoForGame: string | null,
	windowHidden: boolean,
	trayHidden: boolean
): { maxPerfEffective: boolean; uiHibernated: boolean } {
	const autoTriggered = Boolean(
		cfg.autoOnGame && activeGame && suppressedAutoForGame !== activeGame
	);
	const maxPerfEffective = Boolean(cfg.enabled || autoTriggered || trayHidden);
	const uiHibernated = Boolean(
		cfg.hibernateUiInTray && (trayHidden || (maxPerfEffective && windowHidden))
	);
	return { maxPerfEffective, uiHibernated };
}

export const usePerformanceStore = create<PerformanceStore>((set, get) => ({
	config: DEFAULT_STATE,
	metrics: null,
	activeGame: null,
	suppressedAutoForGame: null,
	windowHidden: false,
	trayHidden: false,
	maxPerfEffective: false,
	uiHibernated: false,
	hydrated: false,

	hydrate: async () => {
		try {
			const cfg = await unisono.performance.getConfig();
			const { activeGame, suppressedAutoForGame, windowHidden, trayHidden } = get();
			set({
				config: cfg,
				hydrated: true,
				...computeDerived(cfg, activeGame, suppressedAutoForGame, windowHidden, trayHidden),
			});
		} catch {
			set({ hydrated: true });
		}
	},

	applyConfigFromMain: cfg => {
		const { activeGame, suppressedAutoForGame, windowHidden, trayHidden } = get();
		const nextSuppressed = cfg.enabled ? null : suppressedAutoForGame;
		set({
			config: cfg,
			suppressedAutoForGame: nextSuppressed,
			...computeDerived(cfg, activeGame, nextSuppressed, windowHidden, trayHidden),
		});
	},

	updateConfig: async patch => {
		const saved = await unisono.performance.setConfig(patch);
		const { activeGame, suppressedAutoForGame, windowHidden, trayHidden } = get();
		const nextSuppressed = patch.enabled ? null : suppressedAutoForGame;
		set({
			config: saved,
			suppressedAutoForGame: nextSuppressed,
			...computeDerived(saved, activeGame, nextSuppressed, windowHidden, trayHidden),
		});
		return saved;
	},

	setActiveGame: game => {
		const { config, suppressedAutoForGame, windowHidden, trayHidden } = get();
		const nextSuppressed = game ? suppressedAutoForGame : null;
		set({
			activeGame: game,
			suppressedAutoForGame: nextSuppressed,
			...computeDerived(config, game, nextSuppressed, windowHidden, trayHidden),
		});
	},

	setSuppressedAutoForGame: game => {
		const { config, activeGame, windowHidden, trayHidden } = get();
		set({
			suppressedAutoForGame: game,
			...computeDerived(config, activeGame, game, windowHidden, trayHidden),
		});
	},

	setWindowHidden: hidden => {
		const { config, activeGame, suppressedAutoForGame, trayHidden } = get();
		set({
			windowHidden: hidden,
			...computeDerived(config, activeGame, suppressedAutoForGame, hidden, trayHidden),
		});
	},

	setTrayHidden: hidden => {
		const { config, activeGame, suppressedAutoForGame, windowHidden } = get();
		set({
			trayHidden: hidden,
			...computeDerived(config, activeGame, suppressedAutoForGame, windowHidden, hidden),
		});
	},

	refreshMetrics: async () => {
		try {
			const m = await unisono.performance.getMetrics();
			set({ metrics: m });
		} catch {
			// ignore
		}
	},

	freeMemoryNow: async () => {
		try {
			const m = await unisono.performance.freeMemory();
			set({ metrics: m });
		} catch {
			// ignore
		}
	},
}));
