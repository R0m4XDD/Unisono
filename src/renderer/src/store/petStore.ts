import { create } from 'zustand';
import { useListeningStatsStore } from './listeningStatsStore';

export type PetSpecies = 'uni' | 'cat' | 'amur' | 'knopa' | 'bunny' | 'dog' | 'spider' | 'custom';
export type PetSelectionMode = 'auto' | 'manual';
export type HideSpot = 'cover-left' | 'cover-right' | 'dock-edge' | 'focus-peek';
export type PetAccessory = 'none' | 'shades' | 'crown' | 'halo' | 'legend';

export interface PetLevelTier {
	level: number;
	minMinutes: number;
	title: string;
	accessory: PetAccessory;
	accessoryLabel: string;
}

export const PET_LEVEL_TIERS: PetLevelTier[] = [
	{
		level: 1,
		minMinutes: 0,
		title: 'Новичок бита',
		accessory: 'none',
		accessoryLabel: 'Без аксессуара',
	},
	{
		level: 2,
		minMinutes: 15,
		title: 'Кибер-слушатель',
		accessory: 'shades',
		accessoryLabel: 'Пиксельные очки',
	},
	{
		level: 3,
		minMinutes: 60,
		title: 'Король плейлистов',
		accessory: 'crown',
		accessoryLabel: 'Золотая корона',
	},
	{
		level: 4,
		minMinutes: 180,
		title: 'Звуковой дух',
		accessory: 'halo',
		accessoryLabel: 'Неоновый нимб',
	},
	{
		level: 5,
		minMinutes: 360,
		title: 'Легенда Unisono',
		accessory: 'legend',
		accessoryLabel: 'Неоновые крылья',
	},
];

export function computePetLevel(totalMinutes: number): {
	level: number;
	title: string;
	nextMinMinutes: number | null;
	progressPct: number;
	unlockedAccessories: PetAccessory[];
} {
	let current = PET_LEVEL_TIERS[0];
	for (const tier of PET_LEVEL_TIERS) {
		if (totalMinutes >= tier.minMinutes) current = tier;
	}
	const nextTier = PET_LEVEL_TIERS.find(t => t.level === current.level + 1) ?? null;
	const progressPct = nextTier
		? Math.max(
				0,
				Math.min(
					100,
					Math.round(
						((totalMinutes - current.minMinutes) / (nextTier.minMinutes - current.minMinutes)) * 100
					)
				)
			)
		: 100;
	const unlockedAccessories = PET_LEVEL_TIERS.filter(t => totalMinutes >= t.minMinutes).map(
		t => t.accessory
	);
	return {
		level: current.level,
		title: current.title,
		nextMinMinutes: nextTier ? nextTier.minMinutes : null,
		progressPct,
		unlockedAccessories,
	};
}

export interface TrackHint {
	title?: string;
	artist?: string;
	album?: string;
	isPlaying?: boolean;
}

interface PersistedPetState {
	enabled: boolean;
	selectionMode: PetSelectionMode;
	selectedSpecies: PetSpecies;
	resolvedSpecies: Exclude<PetSpecies, 'custom'> | 'custom';
	autoLocked: boolean;
	customPngName: string;
	customPngExternalUrl: string;
	firstLaunchDismissed: boolean;
	hideAndSeekEnabled: boolean;
	autoHideOnIdle: boolean;
	isHiding: boolean;
	hideSpot: HideSpot;
	cursorEnabled: boolean;
	lastReply: string | null;
	accessory: PetAccessory;
}

export const SPECIES_DISPLAY_NAMES: Record<Exclude<PetSpecies, 'custom'>, string> = {
	uni: 'Уни',
	cat: 'Котик',
	amur: 'Амурчек',
	knopa: 'Кнопка',
	bunny: 'Зайчик',
	dog: 'Собачка',
	spider: 'Паучок',
};

const SPUTNIK_ARTIST_RE =
	/(?:^|[\s,;&/()\-—–[\]«»"'])(sputn1k|sputnik|спутник)(?:$|[\s,;&/()\-—–[\]«»"'])/i;

export function isSputnikTrack(hint?: { title?: string; artist?: string } | null): boolean {
	if (!hint) return false;
	const artist = (hint.artist ?? '').trim();
	if (artist && SPUTNIK_ARTIST_RE.test(artist)) return true;
	const title = (hint.title ?? '').trim();
	if (title && /(?:^|\b)(sputn1k)\b/i.test(title)) return true;
	return false;
}

const STORAGE_KEY = 'unisono-companion-pet-v1';
const DB_NAME = 'unisono-pet-db';
const STORE_NAME = 'sprites';
const PNG_KEY = 'custom-pet-png';

const DEFAULT_STATE: PersistedPetState = {
	enabled: true,
	selectionMode: 'auto',
	selectedSpecies: 'cat',
	resolvedSpecies: 'cat',
	autoLocked: false,
	customPngName: '',
	customPngExternalUrl: '',
	firstLaunchDismissed: false,
	hideAndSeekEnabled: true,
	autoHideOnIdle: false,
	isHiding: false,
	hideSpot: 'cover-right',
	cursorEnabled: true,
	lastReply: null,
	accessory: 'none',
};

const HIDE_SPOTS: HideSpot[] = ['cover-right', 'cover-left', 'dock-edge', 'focus-peek'];

const PHRASES_BY_SPECIES: Record<Exclude<PetSpecies, 'custom'>, string[]> = {
	amur: [
		'Хи-хи, спрятался в засаде — осторожно, сделаю кусь!',
		'Видишь белый пушистый хвост? Не трогай, а то укушу~',
		'Амурчек ушёл в ниндзя-режим, ищи разноцветные глазки!',
	],
	knopa: [
		'Мррр~ свернулась чёрным клубочком в тени, найдёшь?',
		'В темноте горят только жёлто-зелёные глазки ♪',
		'Спряталась подремать... погладишь — растянусь в рулетик~',
	],
	uni: [
		'Бип-буп~ Спрятался за волной эквалайзера, найдёшь?',
		'Ловлю частоту в тени обложки — ищи наушники!',
		'Звуковой дух ушёл в реверб... попробуй отыскать~',
	],
	cat: [
		'Мрр... спрячусь за обложкой, попробуй найди!',
		'Хвост чует хороший вайб. Не теряй меня~',
		'Тёплый бит — самое время для пряток!',
	],
	bunny: [
		'Прыг-скок! Зайчик ушёл в тень — ищи ушки!',
		'Ой, ушки торчат... ну-ка найди меня!',
		'Спокойный темп, можно и в прятки сыграть!',
	],
	dog: [
		'Гав! Слежу за битом из укрытия — найдёшь?',
		'Хвост виляет в такт! Прячусь в дымке~',
		'Держу ухо востро! Ищи меня у обложки!',
	],
	spider: [
		'Шшш... паучок плетёт нить в тени. Увидишь?',
		'Тёмный вайб мне по душе. Попробуй отыскать!',
		'Тихий шаг в дымке — я где-то рядом...',
	],
};

function loadPetState(): PersistedPetState {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return DEFAULT_STATE;
		const parsed = JSON.parse(raw) as Partial<PersistedPetState>;
		return {
			enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_STATE.enabled,
			selectionMode:
				parsed.selectionMode === 'manual' || parsed.selectionMode === 'auto'
					? parsed.selectionMode
					: DEFAULT_STATE.selectionMode,
			selectedSpecies: parsed.selectedSpecies ?? DEFAULT_STATE.selectedSpecies,
			resolvedSpecies: parsed.resolvedSpecies ?? DEFAULT_STATE.resolvedSpecies,
			autoLocked:
				typeof parsed.autoLocked === 'boolean'
					? parsed.autoLocked
					: Boolean(parsed.resolvedSpecies && parsed.firstLaunchDismissed),
			customPngName: typeof parsed.customPngName === 'string' ? parsed.customPngName : '',
			customPngExternalUrl:
				typeof parsed.customPngExternalUrl === 'string' ? parsed.customPngExternalUrl : '',
			firstLaunchDismissed: Boolean(parsed.firstLaunchDismissed),
			hideAndSeekEnabled:
				typeof parsed.hideAndSeekEnabled === 'boolean'
					? parsed.hideAndSeekEnabled
					: DEFAULT_STATE.hideAndSeekEnabled,
			autoHideOnIdle:
				typeof parsed.autoHideOnIdle === 'boolean'
					? parsed.autoHideOnIdle
					: DEFAULT_STATE.autoHideOnIdle,
			isHiding: Boolean(parsed.isHiding),
			hideSpot: parsed.hideSpot ?? DEFAULT_STATE.hideSpot,
			cursorEnabled:
				typeof parsed.cursorEnabled === 'boolean'
					? parsed.cursorEnabled
					: DEFAULT_STATE.cursorEnabled,
			lastReply: typeof parsed.lastReply === 'string' ? parsed.lastReply : null,
			accessory:
				parsed.accessory === 'shades' ||
				parsed.accessory === 'crown' ||
				parsed.accessory === 'halo' ||
				parsed.accessory === 'legend'
					? parsed.accessory
					: 'none',
		};
	} catch {
		return DEFAULT_STATE;
	}
}

function savePetState(s: PersistedPetState): void {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
	} catch {
		// Ignore storage quota errors
	}
}

function openPetDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, 1);
		req.onupgradeneeded = () => {
			if (!req.result.objectStoreNames.contains(STORE_NAME)) {
				req.result.createObjectStore(STORE_NAME);
			}
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

async function savePngBlob(blob: Blob): Promise<void> {
	const db = await openPetDb();
	await new Promise<void>((resolve, reject) => {
		const tx = db.transaction(STORE_NAME, 'readwrite');
		tx.objectStore(STORE_NAME).put(blob, PNG_KEY);
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
	});
	db.close();
}

async function loadPngBlob(): Promise<Blob | null> {
	const db = await openPetDb();
	const blob = await new Promise<Blob | null>((resolve, reject) => {
		const tx = db.transaction(STORE_NAME, 'readonly');
		const req = tx.objectStore(STORE_NAME).get(PNG_KEY);
		req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
		req.onerror = () => reject(req.error);
	});
	db.close();
	return blob;
}

export function pickSpeciesByMusic(hint?: TrackHint): Exclude<PetSpecies, 'custom'> {
	const text = `${hint?.title ?? ''} ${hint?.artist ?? ''} ${hint?.album ?? ''}`.toLowerCase();

	if (
		/onda andar|witch|dark|night|shadow|phantom|noir|hollow|crypt|hex|abyss|void|grim|spider|goth/.test(
			text
		)
	) {
		return text.includes('cat') || text.includes('kitty') || text.includes('meow')
			? 'cat'
			: 'spider';
	}

	if (
		/phonk|drift|bass|club|hard|fast|rage|hyper|rock|punk|metal|dance|party|dog|bark/.test(text)
	) {
		return 'dog';
	}

	if (
		/chill|lofi|lo-fi|ambient|sleep|dream|soft|piano|acoustic|calm|rain|bunny|rabbit/.test(text)
	) {
		return 'bunny';
	}

	const pool: Exclude<PetSpecies, 'custom'>[] = [
		'uni',
		'cat',
		'amur',
		'knopa',
		'bunny',
		'dog',
		'spider',
	];
	let hash = 0;
	for (let i = 0; i < text.length; i++) {
		hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
	}
	return pool[hash % pool.length];
}

export function pickSpeciesByListeningProfile(
	history: Array<{ title?: string; artist?: string; album?: string }>,
	fallbackHint?: TrackHint
): Exclude<PetSpecies, 'custom'> {
	const items = history.slice(0, 80).filter(h => Boolean(h?.title || h?.artist || h?.album));
	if (items.length === 0 && fallbackHint && (fallbackHint.title || fallbackHint.artist)) {
		return pickSpeciesByMusic(fallbackHint);
	}
	if (items.length === 0) {
		return 'cat';
	}

	const scores: Record<Exclude<PetSpecies, 'custom'>, number> = {
		uni: 0,
		cat: 0,
		amur: 0,
		knopa: 0,
		bunny: 0,
		dog: 0,
		spider: 0,
	};

	const rules: Array<{ species: Exclude<PetSpecies, 'custom'>; re: RegExp; weight: number }> = [
		{
			species: 'spider',
			re: /onda andar|sputn1k|sputnik|спутник|witch|dark|night|shadow|phantom|noir|hollow|crypt|hex|abyss|void|grim|spider|goth|post-punk|emo|dead|ghost|demon|pain|scared|curse/i,
			weight: 3,
		},
		{
			species: 'dog',
			re: /phonk|drift|bass|club|hard|fast|rage|hyper|rock|punk|metal|dance|party|rap|trap|drill|hip-hop|hip hop|workout|metalcore|nu metal|bark|dog/i,
			weight: 3,
		},
		{
			species: 'bunny',
			re: /chill|lofi|lo-fi|ambient|sleep|dream|soft|piano|acoustic|calm|rain|relax|jazz|soul|ballad|lullaby|indie|folk|bunny|rabbit/i,
			weight: 3,
		},
		{
			species: 'amur',
			re: /ado|yoasobi|anime|ost|j-pop|jpop|k-pop|kpop|opening|vocaloid|flow|bright|star|pop|summer|sun|sakura|tokyo|neon/i,
			weight: 3,
		},
		{
			species: 'knopa',
			re: /midnight|moon|velvet|black|noir|sad|cry|lonely|melanchol|ночь|тень|дожд|груст|луна|котик|кис|тиш/i,
			weight: 2.5,
		},
		{
			species: 'uni',
			re: /synth|electro|techno|house|trance|dnb|drum and bass|dubstep|cyberpunk|wave|retrowave|synthwave|future|glitch|edm|remix|instrumental/i,
			weight: 2.5,
		},
		{
			species: 'cat',
			re: /love|heart|warm|sweet|vibe|r&b|rnb|groove|funk|cat|kitty|meow|песн|любов|тепл|вайб/i,
			weight: 2,
		},
	];

	let combinedText = '';
	for (const item of items) {
		const text = `${item.title ?? ''} ${item.artist ?? ''} ${item.album ?? ''}`.toLowerCase();
		combinedText += ` ${text}`;
		for (const rule of rules) {
			if (rule.re.test(text)) {
				scores[rule.species] += rule.weight;
			}
		}
	}

	let bestSpecies: Exclude<PetSpecies, 'custom'> | null = null;
	let bestScore = 0;
	for (const [species, score] of Object.entries(scores) as Array<
		[Exclude<PetSpecies, 'custom'>, number]
	>) {
		if (score > bestScore) {
			bestScore = score;
			bestSpecies = species;
		}
	}

	if (bestSpecies && bestScore > 0) {
		return bestSpecies;
	}

	// Deterministic fallback across overall listening profile
	const pool: Exclude<PetSpecies, 'custom'>[] = [
		'uni',
		'cat',
		'amur',
		'knopa',
		'bunny',
		'dog',
		'spider',
	];
	let hash = 0;
	for (let i = 0; i < combinedText.length; i++) {
		hash = (hash * 31 + combinedText.charCodeAt(i)) >>> 0;
	}
	return pool[hash % pool.length];
}

function getListeningProfileHistory(): Array<{ title?: string; artist?: string }> {
	try {
		return useListeningStatsStore
			.getState()
			.events.slice(0, 80)
			.map(ev => ({ title: ev.title, artist: ev.artist }));
	} catch {
		return [];
	}
}

export interface PetState extends PersistedPetState {
	customPngUrl: string | null;
	smokeBurstTick: number;
	setEnabled: (enabled: boolean) => void;
	setSelectionMode: (mode: PetSelectionMode, hint?: TrackHint) => void;
	rerollAutoSpecies: (hint?: TrackHint) => void;
	setSpecies: (species: PetSpecies, hint?: TrackHint) => void;
	syncWithMusic: (hint?: TrackHint) => void;
	setCustomPng: (file: File) => Promise<void>;
	setCustomPngUrl: (url: string) => void;
	hydrateCustomPng: () => Promise<void>;
	dismissFirstLaunch: () => void;
	reopenFirstLaunch: () => void;
	setHideAndSeekEnabled: (v: boolean) => void;
	setAutoHideOnIdle: (v: boolean) => void;
	triggerHideAndSeek: (spot?: HideSpot) => void;
	revealFromHiding: (reply?: string) => void;
	setCursorEnabled: (enabled: boolean) => void;
	setReply: (reply: string | null) => void;
	setAccessory: (accessory: PetAccessory) => void;
}

const initial = loadPetState();

export const usePetStore = create<PetState>((set, get) => {
	const persist = (patch: Partial<PersistedPetState>) => {
		const st = get();
		const next: PersistedPetState = {
			enabled: patch.enabled ?? st.enabled,
			selectionMode: patch.selectionMode ?? st.selectionMode,
			selectedSpecies: patch.selectedSpecies ?? st.selectedSpecies,
			resolvedSpecies: patch.resolvedSpecies ?? st.resolvedSpecies,
			autoLocked: patch.autoLocked ?? st.autoLocked,
			customPngName: patch.customPngName ?? st.customPngName,
			customPngExternalUrl: patch.customPngExternalUrl ?? st.customPngExternalUrl,
			firstLaunchDismissed: patch.firstLaunchDismissed ?? st.firstLaunchDismissed,
			hideAndSeekEnabled: patch.hideAndSeekEnabled ?? st.hideAndSeekEnabled,
			autoHideOnIdle: patch.autoHideOnIdle ?? st.autoHideOnIdle,
			isHiding: patch.isHiding ?? st.isHiding,
			hideSpot: patch.hideSpot ?? st.hideSpot,
			cursorEnabled: patch.cursorEnabled ?? st.cursorEnabled,
			lastReply: patch.lastReply !== undefined ? patch.lastReply : st.lastReply,
			accessory: patch.accessory ?? st.accessory,
		};
		savePetState(next);
		set(patch);
	};

	return {
		...initial,
		customPngUrl: initial.customPngExternalUrl || null,
		smokeBurstTick: 0,

		setEnabled(enabled) {
			persist({ enabled, isHiding: enabled ? get().isHiding : false });
		},

		setSelectionMode(selectionMode, hint) {
			if (selectionMode === 'auto') {
				const history = getListeningProfileHistory();
				const picked = pickSpeciesByListeningProfile(history, hint);
				persist({
					selectionMode: 'auto',
					resolvedSpecies: picked,
					autoLocked: true,
					lastReply: `По твоему стилю музыки выбрал тебя: ${SPECIES_DISPLAY_NAMES[picked]}!`,
				});
				return;
			}
			const st = get();
			persist({
				selectionMode: 'manual',
				resolvedSpecies: st.selectedSpecies,
			});
		},

		rerollAutoSpecies(hint) {
			const history = getListeningProfileHistory();
			const picked = pickSpeciesByListeningProfile(history, hint);
			persist({
				selectionMode: 'auto',
				resolvedSpecies: picked,
				autoLocked: true,
				lastReply: `Обновил по твоему вкусу: ${SPECIES_DISPLAY_NAMES[picked]}!`,
			});
		},

		setSpecies(species, hint) {
			if (species === 'custom') {
				persist({
					selectionMode: 'manual',
					selectedSpecies: 'custom',
					resolvedSpecies: get().customPngUrl || get().customPngExternalUrl ? 'custom' : 'cat',
				});
				return;
			}
			void hint;
			const resolved = species;
			persist({
				selectionMode: 'manual',
				selectedSpecies: species,
				resolvedSpecies: resolved,
			});
		},

		syncWithMusic(hint) {
			const st = get();
			if (!st.enabled || st.selectionMode !== 'auto') return;
			// В авто-режиме питомец выбирается ОДИН РАЗ по общему вкусу и больше не прыгает на каждый трек
			if (st.autoLocked) return;
			const history = getListeningProfileHistory();
			if (history.length === 0 && !hint?.title && !hint?.artist) return;
			const picked = pickSpeciesByListeningProfile(history, hint);
			persist({
				resolvedSpecies: picked,
				autoLocked: true,
				lastReply: `Подобрал питомца под твой стиль: ${SPECIES_DISPLAY_NAMES[picked]}!`,
			});
		},

		async setCustomPng(file: File) {
			const prev = get().customPngUrl;
			if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);

			await savePngBlob(file);
			const url = URL.createObjectURL(file);
			set({ customPngUrl: url });
			persist({
				enabled: true,
				selectionMode: 'manual',
				selectedSpecies: 'custom',
				resolvedSpecies: 'custom',
				customPngName: file.name,
				customPngExternalUrl: '',
				isHiding: false,
				lastReply: `Загрузил спрайт: ${file.name}!`,
			});
		},

		setCustomPngUrl(rawUrl: string) {
			const trimmed = rawUrl.trim();
			const prev = get().customPngUrl;
			if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);

			if (!trimmed) {
				set({ customPngUrl: null });
				persist({
					customPngExternalUrl: '',
					customPngName: '',
					resolvedSpecies: get().selectedSpecies === 'custom' ? 'cat' : get().resolvedSpecies,
				});
				return;
			}

			set({ customPngUrl: trimmed });
			persist({
				enabled: true,
				selectionMode: 'manual',
				selectedSpecies: 'custom',
				resolvedSpecies: 'custom',
				customPngExternalUrl: trimmed,
				customPngName: 'URL',
				isHiding: false,
				lastReply: 'Применил спрайт по ссылке!',
			});
		},

		async hydrateCustomPng() {
			const ext = get().customPngExternalUrl;
			if (ext) {
				set({ customPngUrl: ext });
				if (get().selectedSpecies === 'custom') {
					persist({ resolvedSpecies: 'custom' });
				}
				return;
			}
			if (get().customPngUrl) return;
			try {
				const blob = await loadPngBlob();
				if (blob) {
					const url = URL.createObjectURL(blob);
					set({ customPngUrl: url });
					if (get().selectedSpecies === 'custom') {
						persist({ resolvedSpecies: 'custom' });
					}
				}
			} catch {
				// Ignore IndexedDB errors
			}
		},

		dismissFirstLaunch() {
			persist({ firstLaunchDismissed: true });
		},

		reopenFirstLaunch() {
			persist({ firstLaunchDismissed: false });
		},

		setHideAndSeekEnabled(hideAndSeekEnabled) {
			persist({ hideAndSeekEnabled, isHiding: hideAndSeekEnabled ? get().isHiding : false });
		},

		setAutoHideOnIdle(autoHideOnIdle) {
			persist({ autoHideOnIdle });
		},

		triggerHideAndSeek(forcedSpot) {
			const st = get();
			if (!st.enabled || !st.hideAndSeekEnabled) return;

			const candidates = HIDE_SPOTS.filter(s => s !== st.hideSpot);
			const nextSpot =
				forcedSpot ?? candidates[Math.floor(Math.random() * candidates.length)] ?? 'cover-right';

			const speciesKey: Exclude<PetSpecies, 'custom'> =
				st.resolvedSpecies === 'custom'
					? st.selectedSpecies === 'custom'
						? 'cat'
						: st.selectedSpecies
					: st.resolvedSpecies;

			const phrases = PHRASES_BY_SPECIES[speciesKey];
			const phrase = phrases[Math.floor(Math.random() * phrases.length)];

			set(prev => ({ smokeBurstTick: prev.smokeBurstTick + 1 }));
			persist({
				isHiding: true,
				hideSpot: nextSpot,
				lastReply: phrase,
			});
		},

		revealFromHiding(reply) {
			set(prev => ({ smokeBurstTick: prev.smokeBurstTick + 1 }));
			persist({
				isHiding: false,
				lastReply: reply ?? 'Нашёл! Я прямо тут~',
			});
		},

		setCursorEnabled(cursorEnabled) {
			persist({ cursorEnabled });
		},

		setReply(lastReply) {
			persist({ lastReply });
		},

		setAccessory(accessory) {
			persist({ accessory });
		},
	};
});
