import { create } from 'zustand';

export type PixelWallpaperMode =
	| 'pixel-cat-rain'
	| 'pixel-cat-roof'
	| 'pixel-cyber-city'
	| 'pixel-synthwave'
	| 'pixel-campfire'
	| 'pixel-train'
	| 'pixel-space'
	| 'pixel-sakura';

export type WallpaperMode = 'off' | 'album' | PixelWallpaperMode | 'custom-url' | 'custom-file';

export interface PixelWallpaperPresetMeta {
	id: PixelWallpaperMode;
	title: string;
	sub: string;
	description: string;
}

export const PIXEL_WALLPAPER_PRESETS: PixelWallpaperPresetMeta[] = [
	{
		id: 'pixel-cat-rain',
		title: 'Котик под дождём',
		sub: 'Офлайн • Окно и дождь',
		description: 'Уютный подоконник, тёплый кофе, котик и ночной дождь за окном',
	},
	{
		id: 'pixel-cat-roof',
		title: 'Ночная крыша',
		sub: 'Офлайн • Звёзды и закат',
		description: 'Котик на крыше под пурпурным небом и падающей звездой',
	},
	{
		id: 'pixel-cyber-city',
		title: 'Кибер-город',
		sub: 'Офлайн • Неон и дождь',
		description: 'Неоновый мегаполис, дождь, светящиеся вывески и пролетающие машины',
	},
	{
		id: 'pixel-synthwave',
		title: 'Синтвейв-закат',
		sub: 'Офлайн • Ретро 3D-сетка',
		description: 'Ретро-солнце в полоску, движущаяся 3D-сетка и горы',
	},
	{
		id: 'pixel-campfire',
		title: 'Ночной костёр',
		sub: 'Офлайн • Хвойный лес',
		description: 'Хвойный лес, звёзды, мерцающее пламя и искры',
	},
	{
		id: 'pixel-train',
		title: 'Ночной поезд',
		sub: 'Офлайн • Окно вагона',
		description: 'Окно вагона, проносящиеся огни города, столбы и звёздное небо',
	},
	{
		id: 'pixel-space',
		title: 'Глубокий космос',
		sub: 'Офлайн • Планета и кометы',
		description: 'Планета с кольцами, туманность, звёзды и кометы',
	},
	{
		id: 'pixel-sakura',
		title: 'Ночная сакура',
		sub: 'Офлайн • Луна и лепестки',
		description: 'Луна, силуэт ветки сакуры и падающие лепестки',
	},
];

const VALID_MODES = new Set<WallpaperMode>([
	'off',
	'album',
	'pixel-cat-rain',
	'pixel-cat-roof',
	'pixel-cyber-city',
	'pixel-synthwave',
	'pixel-campfire',
	'pixel-train',
	'pixel-space',
	'pixel-sakura',
	'custom-url',
	'custom-file',
]);

export function isPixelWallpaperMode(mode: WallpaperMode): mode is PixelWallpaperMode {
	return mode.startsWith('pixel-');
}

export type CustomMediaType = 'image' | 'video';

interface PersistedWallpaperSettings {
	mode: WallpaperMode;
	customUrl: string;
	customMediaType: CustomMediaType;
	customFileName: string;
	blur: number;
	brightness: number;
	opacity: number;
	pixelated: boolean;
}

const STORAGE_KEY = 'unisono-live-wallpaper-v1';
const DB_NAME = 'unisono-wallpaper-db';
const STORE_NAME = 'files';
const FILE_KEY = 'custom-wallpaper';

const DEFAULT_SETTINGS: PersistedWallpaperSettings = {
	mode: 'pixel-cat-rain',
	customUrl: '',
	customMediaType: 'image',
	customFileName: '',
	blur: 0,
	brightness: 0.85,
	opacity: 0.85,
	pixelated: true,
};

function loadSettings(): PersistedWallpaperSettings {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return DEFAULT_SETTINGS;
		const parsed = JSON.parse(raw) as Partial<PersistedWallpaperSettings>;
		const loadedMode: WallpaperMode =
			parsed.mode && VALID_MODES.has(parsed.mode) ? parsed.mode : DEFAULT_SETTINGS.mode;
		return {
			mode: loadedMode,
			customUrl: typeof parsed.customUrl === 'string' ? parsed.customUrl : '',
			customMediaType: parsed.customMediaType === 'video' ? 'video' : 'image',
			customFileName: typeof parsed.customFileName === 'string' ? parsed.customFileName : '',
			blur: typeof parsed.blur === 'number' ? parsed.blur : DEFAULT_SETTINGS.blur,
			brightness:
				typeof parsed.brightness === 'number' ? parsed.brightness : DEFAULT_SETTINGS.brightness,
			opacity: typeof parsed.opacity === 'number' ? parsed.opacity : DEFAULT_SETTINGS.opacity,
			pixelated: typeof parsed.pixelated === 'boolean' ? parsed.pixelated : true,
		};
	} catch {
		return DEFAULT_SETTINGS;
	}
}

function saveSettings(s: PersistedWallpaperSettings): void {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
	} catch {
		// Ignore storage errors
	}
}

function openWallpaperDb(): Promise<IDBDatabase> {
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

async function saveFileBlob(blob: Blob): Promise<void> {
	const db = await openWallpaperDb();
	await new Promise<void>((resolve, reject) => {
		const tx = db.transaction(STORE_NAME, 'readwrite');
		tx.objectStore(STORE_NAME).put(blob, FILE_KEY);
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
	});
	db.close();
}

async function loadFileBlob(): Promise<Blob | null> {
	const db = await openWallpaperDb();
	const blob = await new Promise<Blob | null>((resolve, reject) => {
		const tx = db.transaction(STORE_NAME, 'readonly');
		const req = tx.objectStore(STORE_NAME).get(FILE_KEY);
		req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
		req.onerror = () => reject(req.error);
	});
	db.close();
	return blob;
}

export function detectMediaTypeFromUrl(url: string): CustomMediaType {
	const clean = url.split('?')[0].toLowerCase();
	if (clean.endsWith('.mp4') || clean.endsWith('.webm') || clean.endsWith('.ogg')) {
		return 'video';
	}
	return 'image';
}

export interface WallpaperState extends PersistedWallpaperSettings {
	customFileUrl: string | null;
	setMode: (mode: WallpaperMode) => void;
	setCustomUrl: (url: string) => void;
	setCustomFile: (file: File) => Promise<void>;
	hydrateCustomFile: () => Promise<void>;
	setBlur: (blur: number) => void;
	setBrightness: (brightness: number) => void;
	setOpacity: (opacity: number) => void;
	setPixelated: (pixelated: boolean) => void;
}

const initial = loadSettings();

export const useWallpaperStore = create<WallpaperState>((set, get) => {
	const persist = (patch: Partial<PersistedWallpaperSettings>) => {
		const st = get();
		const next: PersistedWallpaperSettings = {
			mode: patch.mode ?? st.mode,
			customUrl: patch.customUrl ?? st.customUrl,
			customMediaType: patch.customMediaType ?? st.customMediaType,
			customFileName: patch.customFileName ?? st.customFileName,
			blur: patch.blur ?? st.blur,
			brightness: patch.brightness ?? st.brightness,
			opacity: patch.opacity ?? st.opacity,
			pixelated: patch.pixelated ?? st.pixelated,
		};
		saveSettings(next);
		set(patch);
	};

	return {
		...initial,
		customFileUrl: null,

		setMode(mode) {
			const safeMode: WallpaperMode = VALID_MODES.has(mode) ? mode : 'off';
			if (safeMode === 'album' && get().blur === 0) {
				persist({ mode: safeMode, blur: 24, pixelated: false });
				return;
			}
			if (isPixelWallpaperMode(safeMode)) {
				persist({ mode: safeMode, blur: 0, pixelated: true });
				return;
			}
			persist({ mode: safeMode });
		},

		setCustomUrl(url) {
			const trimmed = url.trim();
			const mediaType = detectMediaTypeFromUrl(trimmed);
			persist({
				customUrl: trimmed,
				customMediaType: mediaType,
				mode: trimmed ? 'custom-url' : get().mode,
			});
		},

		async setCustomFile(file: File) {
			const prevUrl = get().customFileUrl;
			if (prevUrl) URL.revokeObjectURL(prevUrl);

			await saveFileBlob(file);
			const objectUrl = URL.createObjectURL(file);
			const mediaType: CustomMediaType = file.type.startsWith('video/') ? 'video' : 'image';
			set({ customFileUrl: objectUrl });
			persist({
				mode: 'custom-file',
				customMediaType: mediaType,
				customFileName: file.name,
			});
		},

		async hydrateCustomFile() {
			if (get().customFileUrl) return;
			try {
				const blob = await loadFileBlob();
				if (blob) {
					const objectUrl = URL.createObjectURL(blob);
					set({ customFileUrl: objectUrl });
				}
			} catch {
				// Ignore IndexedDB errors
			}
		},

		setBlur(blur) {
			persist({ blur });
		},

		setBrightness(brightness) {
			persist({ brightness });
		},

		setOpacity(opacity) {
			persist({ opacity });
		},

		setPixelated(pixelated) {
			persist({ pixelated });
		},
	};
});
