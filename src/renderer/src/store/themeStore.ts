import { create } from 'zustand';

export type ThemeFamily = 'Базовые' | 'Культовые' | 'SpicetifyCat' | 'Comfy' | 'Bloom' | 'Rhythia';
export type ThemeLayoutMode = 'fluent' | 'bento' | 'neoglass' | 'island' | 'dock' | 'studio';
export type LayoutOverride = ThemeLayoutMode | 'auto';

export const LAYOUT_MODE_META: Record<
	ThemeLayoutMode,
	{ label: string; short: string; description: string }
> = {
	fluent: {
		label: 'Fluent 2 • Mica',
		short: 'Fluent',
		description: 'Классическая 3-колоночная сетка Windows 11 и плеер-бар на всю ширину снизу',
	},
	bento: {
		label: 'Bento Modular',
		short: 'Bento',
		description: 'Плеер-карточка сверху и модульная сетка из скруглённых плиток с зазорами 10px',
	},
	neoglass: {
		label: 'Neo-Glass • Капсула',
		short: 'Neo-Glass',
		description: 'Верхняя парящая навигация без сайдбара и неоновая стеклянная капсула снизу',
	},
	island: {
		label: 'Dynamic Island',
		short: 'Island',
		description: 'Тонкий 48px icon rail слева, без нижней панели — интерактивный остров сверху',
	},
	dock: {
		label: 'Floating Dock',
		short: 'Dock',
		description: 'Максимум воздуха: парящий нижний док навигации и компактная плеер-капсула сверху',
	},
	studio: {
		label: 'Studio Deck',
		short: 'Studio',
		description:
			'Компактная верхняя навигация и широкая студийная дека плеера снизу с усиленным спектром',
	},
};

export type FocusStyleMode =
	'center' | 'vinyl' | 'split' | 'clock' | 'mv' | 'poster' | 'spectrum' | 'kinetic';

export const FOCUS_STYLE_META: Record<
	FocusStyleMode,
	{ label: string; short: string; description: string }
> = {
	center: {
		label: 'Center Glow',
		short: 'Центр',
		description: 'Классическая обложка по центру с мягким свечением',
	},
	vinyl: {
		label: 'Vinyl Spin',
		short: 'Винил',
		description: 'Вращающаяся виниловая пластинка с тонармом',
	},
	split: {
		label: 'Split Stage',
		short: 'Сцена',
		description: 'Двухколоночный караоке-режим: обложка слева, текст справа',
	},
	clock: {
		label: 'Ambient Clock',
		short: 'Часы',
		description: 'Минималистичный скринсейвер с крупными часами и капсулой трека',
	},
	mv: {
		label: 'Music Video (Клип)',
		short: 'Клип',
		description: 'Официальный клип с YouTube, синхронизированный со звуком плеера',
	},
	poster: {
		label: 'Editorial Poster',
		short: 'Постер',
		description: 'Минималистичная стеклянная карточка-постер в духе Hi-Fi обложки',
	},
	spectrum: {
		label: 'Radial Spectrum',
		short: 'Спектр',
		description: 'Живой круговой аудио-спектр, пульсирующий вокруг обложки в такт басу',
	},
	kinetic: {
		label: 'Kinetic Lyrics',
		short: 'Кинетика',
		description: 'Крупная выразительная типографика синхронизированного текста на весь экран',
	},
};

export type UiAnimationPreset = 'spring' | 'smooth' | 'off';

export const UI_ANIMATION_META: Record<UiAnimationPreset, { label: string; description: string }> =
	{
		spring: {
			label: 'Пружинная (Живая)',
			description: 'Упругий переезд таблетки навигации и сочные микро-анимации кнопок',
		},
		smooth: {
			label: 'Плавная (Спокойная)',
			description: 'Мягкие переходы без отскока — комфортно для глаз',
		},
		off: {
			label: 'Отключена',
			description: 'Мгновенные переключения без лишних анимаций',
		},
	};

export type StartupAnimationMode =
	| 'acoustic'
	| 'bento-snap'
	| 'cover-bloom'
	| 'spectrum-rise'
	| 'vinyl-spin'
	| 'cyber-scan'
	| 'sonic-rings'
	| 'none';

export const STARTUP_ANIMATION_META: Record<
	StartupAnimationMode,
	{ label: string; description: string }
> = {
	acoustic: {
		label: 'Акустический импульс',
		description: 'Плавный старт с расходящейся звуковой волной',
	},
	'bento-snap': {
		label: 'Сборка Bento',
		description: 'Панели интерфейса динамично встают на свои места',
	},
	'cover-bloom': {
		label: 'Сияние обложки',
		description: 'Мягкое световое раскрытие в оттенках темы',
	},
	'spectrum-rise': {
		label: 'Восход спектра',
		description: '24 стеклянные полосы эквалайзера с пиками и отражением',
	},
	'vinyl-spin': {
		label: 'Виниловый запуск',
		description: 'Вращающаяся пластинка с обложкой трека и световым рывком',
	},
	'cyber-scan': {
		label: 'Неоновый скан',
		description: 'Голографический лазерный скан с логотипом UNISONO',
	},
	'sonic-rings': {
		label: 'Звуковые кольца',
		description: 'Каскад неоновых акустических колец от центра экрана',
	},
	none: { label: 'Отключена', description: 'Мгновенный запуск без заставки' },
};

export interface ThemePresetMeta {
	id: string;
	label: string;
	family: ThemeFamily;
	layoutMode: ThemeLayoutMode;
	description: string;
	isLight?: boolean;
	palette: {
		main: string;
		sidebar: string;
		card: string;
		text: string;
		subtext: string;
		accent: string;
		accentActive: string;
		accentFg: string;
		border: string;
	};
}

export type ThemePreset = string;

export const THEME_PRESETS: ThemePresetMeta[] = [
	// === БАЗОВЫЕ ===
	{
		id: 'default-dark',
		label: 'Default Dark',
		family: 'Базовые',
		layoutMode: 'fluent',
		description: 'Спокойная тёмная палитра в макете Fluent Mica',
		palette: {
			main: '#0f1117',
			sidebar: '#13161f',
			card: '#181b24',
			text: '#f3f4f6',
			subtext: '#9ca3af',
			accent: '#60a5fa',
			accentActive: '#3b82f6',
			accentFg: '#ffffff',
			border: '#2e3440',
		},
	},
	{
		id: 'spicetify-glass',
		label: 'Spicetify Glass',
		family: 'Базовые',
		layoutMode: 'neoglass',
		description: 'Живой фон от обложки трека и плавающая стеклянная капсула',
		palette: {
			main: '#10131c',
			sidebar: '#131722',
			card: '#181d2a',
			text: '#f3f4f6',
			subtext: '#a0acc6',
			accent: '#818cf8',
			accentActive: '#6366f1',
			accentFg: '#ffffff',
			border: '#3e4860',
		},
	},
	{
		id: 'midnight-oled',
		label: 'Midnight OLED',
		family: 'Базовые',
		layoutMode: 'island',
		description: 'Глубокий чёрный фон (#050507) с контрастными рамками',
		palette: {
			main: '#050507',
			sidebar: '#08080b',
			card: '#0c0c0f',
			text: '#f9fafb',
			subtext: '#9ca3af',
			accent: '#60a5fa',
			accentActive: '#3b82f6',
			accentFg: '#ffffff',
			border: '#303640',
		},
	},

	// === SPICETIFYCAT (Яркие/атмосферные -> Capsule) ===
	{
		id: 'cat-purple',
		label: 'Cat Purple',
		family: 'SpicetifyCat',
		layoutMode: 'neoglass',
		description: 'Неоново-фиолетовый акцент и парящая стеклянная капсула плеера',
		palette: {
			main: '#130f21',
			sidebar: '#18132b',
			card: '#211a3b',
			text: '#f7f3ff',
			subtext: '#b8add4',
			accent: '#B693CE',
			accentActive: '#9d74ba',
			accentFg: '#140f24',
			border: '#4a3b73',
		},
	},
	{
		id: 'cat-summer-sky',
		label: 'Cat Summer Sky',
		family: 'SpicetifyCat',
		layoutMode: 'neoglass',
		description: 'Закатно-янтарный акцент на глубоком сумеречном стекле',
		palette: {
			main: '#121622',
			sidebar: '#171c2b',
			card: '#1f263a',
			text: '#f5f7fc',
			subtext: '#aeb8cf',
			accent: '#e2a16c',
			accentActive: '#cf8951',
			accentFg: '#1a120b',
			border: '#3c4766',
		},
	},
	{
		id: 'cat-nyancat',
		label: 'NyanCat',
		family: 'SpicetifyCat',
		layoutMode: 'neoglass',
		description: 'Радужная полоса прогресса и парящая розовая стеклянная капсула',
		palette: {
			main: '#141024',
			sidebar: '#19142e',
			card: '#231c40',
			text: '#fff5fc',
			subtext: '#c7b5d6',
			accent: '#EDA1DB',
			accentActive: '#dc82c7',
			accentFg: '#1b1026',
			border: '#523c75',
		},
	},
	{
		id: 'cat-stray',
		label: 'Cat Stray',
		family: 'SpicetifyCat',
		layoutMode: 'neoglass',
		description: 'Кибер-уют в духе Stray: глубокий сине-бирюзовый и тёплое золото',
		palette: {
			main: '#11161b',
			sidebar: '#151c22',
			card: '#1c252e',
			text: '#f4f7f9',
			subtext: '#a4b4c0',
			accent: '#e1b72d',
			accentActive: '#c9a01e',
			accentFg: '#171306',
			border: '#374857',
		},
	},
	{
		id: 'cat-love-is-war',
		label: 'Love is War',
		family: 'SpicetifyCat',
		layoutMode: 'neoglass',
		description: 'Контрастный карминово-малиновый неон и тёмное стекло',
		palette: {
			main: '#170e14',
			sidebar: '#1f121b',
			card: '#2b1825',
			text: '#fff2f6',
			subtext: '#ccaab6',
			accent: '#ed2f68',
			accentActive: '#b5145a',
			accentFg: '#ffffff',
			border: '#5c2b42',
		},
	},

	// === RHYTHIA (Яркий неон -> Capsule) ===
	{
		id: 'rhythia-base',
		label: 'Rhythia Gold',
		family: 'Rhythia',
		layoutMode: 'neoglass',
		description: 'Обсидиановое стекло с золотым свечением и капсульным плеером',
		palette: {
			main: '#16131D',
			sidebar: '#120F18',
			card: '#221E2C',
			text: '#FFFFFF',
			subtext: '#B9B4C7',
			accent: '#D9A925',
			accentActive: '#E6B83A',
			accentFg: '#141006',
			border: '#3c364d',
		},
	},
	{
		id: 'rhythia-purple',
		label: 'Rhythia Astral',
		family: 'Rhythia',
		layoutMode: 'island',
		description: 'Астральный фиолетово-неоновый градиент и стеклянная капсула',
		palette: {
			main: '#15111E',
			sidebar: '#100D17',
			card: '#221B30',
			text: '#FFFFFF',
			subtext: '#C0B7D4',
			accent: '#B65FC4',
			accentActive: '#9d49ab',
			accentFg: '#ffffff',
			border: '#4a3763',
		},
	},
	{
		id: 'rhythia-slate',
		label: 'Rhythia Slate',
		family: 'Rhythia',
		layoutMode: 'bento',
		description: 'Спокойная стальная палитра Rhythia в макете Fluent Mica',
		palette: {
			main: '#151721',
			sidebar: '#10121A',
			card: '#212433',
			text: '#F4F6FF',
			subtext: '#AEB4CC',
			accent: '#7A86B8',
			accentActive: '#636FA1',
			accentFg: '#ffffff',
			border: '#3d435e',
		},
	},

	// === BLOOM (Windows 11 Fluent Mica -> Fluent) ===
	{
		id: 'bloom-dark',
		label: 'Bloom Dark',
		family: 'Bloom',
		layoutMode: 'fluent',
		description: 'Флагманский Fluent Mica с мятно-изумрудным акцентом (#00FFA1)',
		palette: {
			main: '#14141a',
			sidebar: '#121316',
			card: '#22222a',
			text: '#ffffff',
			subtext: '#909090',
			accent: '#00ffa1',
			accentActive: '#00d988',
			accentFg: '#000000',
			border: '#34363d',
		},
	},
	{
		id: 'bloom-dark-fluent',
		label: 'Bloom Dark Fluent',
		family: 'Bloom',
		layoutMode: 'fluent',
		description: 'Классический Windows 11 Dark с голубым акцентом (#00BEFD)',
		palette: {
			main: '#272727',
			sidebar: '#202020',
			card: '#323232',
			text: '#ffffff',
			subtext: '#9a9a9a',
			accent: '#00befd',
			accentActive: '#009fd4',
			accentFg: '#000000',
			border: '#3c3c3c',
		},
	},
	{
		id: 'bloom-comfy',
		label: 'Bloom Comfy',
		family: 'Bloom',
		layoutMode: 'bento',
		description: 'Глубокий сине-графитовый Fluent с небесным акцентом',
		palette: {
			main: '#23283d',
			sidebar: '#1a202e',
			card: '#1e2233',
			text: '#ffffff',
			subtext: '#aaaaaa',
			accent: '#35b8f3',
			accentActive: '#229ed6',
			accentFg: '#000000',
			border: '#333b4d',
		},
	},
	{
		id: 'bloom-darkgreen',
		label: 'Bloom Dark Green',
		family: 'Bloom',
		layoutMode: 'fluent',
		description: 'Тёмно-хвойный Mica и пастельно-мятный акцент',
		palette: {
			main: '#1B2421',
			sidebar: '#161f1b',
			card: '#141a16',
			text: '#bfffe8',
			subtext: '#7ca697',
			accent: '#BBF1DD',
			accentActive: '#9adbc3',
			accentFg: '#0b1411',
			border: '#33433d',
		},
	},
	{
		id: 'bloom-coffee',
		label: 'Bloom Coffee',
		family: 'Bloom',
		layoutMode: 'bento',
		description: 'Тёплый кофейный Fluent с кремовым акцентом',
		palette: {
			main: '#533a28',
			sidebar: '#3a291d',
			card: '#6a5139',
			text: '#fff7e5',
			subtext: '#e0d3b8',
			accent: '#f0ddc2',
			accentActive: '#dec4a0',
			accentFg: '#1f150e',
			border: '#8a7566',
		},
	},
	{
		id: 'bloom-violet',
		label: 'Bloom Violet',
		family: 'Bloom',
		layoutMode: 'bento',
		description: 'Бархатный фиолетово-лавандовый Windows 11 Fluent',
		palette: {
			main: '#362c48',
			sidebar: '#271f33',
			card: '#453a59',
			text: '#f1e9ff',
			subtext: '#cac3d9',
			accent: '#be98d9',
			accentActive: '#a77cc7',
			accentFg: '#13101a',
			border: '#6f5e80',
		},
	},
	{
		id: 'bloom-darkmono',
		label: 'Bloom Dark Mono',
		family: 'Bloom',
		layoutMode: 'island',
		description: 'Строгий монохромный графит с неоново-зелёным индикатором',
		palette: {
			main: '#121212',
			sidebar: '#191919',
			card: '#1c1c1c',
			text: '#ffffff',
			subtext: '#909090',
			accent: '#00ffa1',
			accentActive: '#00d988',
			accentFg: '#000000',
			border: '#3c3c3c',
		},
	},
	{
		id: 'bloom-light',
		label: 'Bloom Light',
		family: 'Bloom',
		layoutMode: 'fluent',
		description: 'Светлый Windows 11 Fluent с фирменным синим акцентом',
		isLight: true,
		palette: {
			main: '#f9f9f9',
			sidebar: '#F3F3F3',
			card: '#ffffff',
			text: '#1B1B1B',
			subtext: '#6d6d6d',
			accent: '#006bba',
			accentActive: '#005596',
			accentFg: '#ffffff',
			border: '#e0e0e0',
		},
	},

	// === COMFY (Автораспределение: яркие/атмосферные -> Capsule, спокойные/матовые -> Fluent) ===
	{
		id: 'comfy-comfy',
		label: 'Comfy',
		family: 'Comfy',
		layoutMode: 'bento',
		description: 'Уютный тёмный сине-графитовый фон с мягким индиго (#7289DA)',
		palette: {
			main: '#23283D',
			sidebar: '#1E2233',
			card: '#161A2B',
			text: '#FFFFFF',
			subtext: '#B9BBBE',
			accent: '#7289DA',
			accentActive: '#5C6FB1',
			accentFg: '#ffffff',
			border: '#383D50',
		},
	},
	{
		id: 'comfy-spotify',
		label: 'Comfy Spotify',
		family: 'Comfy',
		layoutMode: 'fluent',
		description: 'Классическая чёрно-зелёная палитра в макете Fluent',
		palette: {
			main: '#121212',
			sidebar: '#0a0a0a',
			card: '#1e1e1e',
			text: '#FFFFFF',
			subtext: '#B3B3B3',
			accent: '#1DB954',
			accentActive: '#1ED760',
			accentFg: '#000000',
			border: '#2A2A2A',
		},
	},
	{
		id: 'comfy-catppuccin-mocha',
		label: 'Catppuccin Mocha',
		family: 'Comfy',
		layoutMode: 'bento',
		description: 'Атмосферный Catppuccin Mocha в стеклянном капсульном макете',
		palette: {
			main: '#181825',
			sidebar: '#1E1E2E',
			card: '#292A38',
			text: '#CDD6F4',
			subtext: '#BAC2DE',
			accent: '#CBA6F7',
			accentActive: '#89B4FA',
			accentFg: '#181825',
			border: '#45475A',
		},
	},
	{
		id: 'comfy-catppuccin-macchiato',
		label: 'Catppuccin Macchiato',
		family: 'Comfy',
		layoutMode: 'bento',
		description: 'Глубокий вечерний Catppuccin Macchiato',
		palette: {
			main: '#181926',
			sidebar: '#24273A',
			card: '#292A39',
			text: '#CAD3F5',
			subtext: '#B8C0E0',
			accent: '#8AADF4',
			accentActive: '#7DC4E4',
			accentFg: '#181926',
			border: '#494D64',
		},
	},
	{
		id: 'comfy-catppuccin-frappe',
		label: 'Catppuccin Frappé',
		family: 'Comfy',
		layoutMode: 'bento',
		description: 'Мягкий приглушённый Catppuccin Frappé',
		palette: {
			main: '#292C3C',
			sidebar: '#303446',
			card: '#373B4D',
			text: '#C6D0F5',
			subtext: '#B5BFE2',
			accent: '#8CAAEE',
			accentActive: '#85C1DC',
			accentFg: '#232634',
			border: '#51576D',
		},
	},
	{
		id: 'comfy-catppuccin-latte',
		label: 'Catppuccin Latte',
		family: 'Comfy',
		layoutMode: 'bento',
		description: 'Светлый пастельный Catppuccin Latte',
		isLight: true,
		palette: {
			main: '#E6E9EF',
			sidebar: '#EFF1F5',
			card: '#DCE0E6',
			text: '#4C4F69',
			subtext: '#5C5F77',
			accent: '#1E66F5',
			accentActive: '#209FB5',
			accentFg: '#ffffff',
			border: '#BCC0CC',
		},
	},
	{
		id: 'comfy-rose-pine',
		label: 'Rosé Pine',
		family: 'Comfy',
		layoutMode: 'bento',
		description: 'Сумеречный Rosé Pine с розовым золотом и парящей капсулой',
		palette: {
			main: '#1F1D2E',
			sidebar: '#191724',
			card: '#2D2B3C',
			text: '#E0DEF4',
			subtext: '#908CAA',
			accent: '#EBBCBA',
			accentActive: '#EA9A97',
			accentFg: '#191724',
			border: '#403D52',
		},
	},
	{
		id: 'comfy-rose-pine-moon',
		label: 'Rosé Pine Moon',
		family: 'Comfy',
		layoutMode: 'bento',
		description: 'Лунная версия Rosé Pine с тёплым коралловым акцентом',
		palette: {
			main: '#2A273F',
			sidebar: '#232136',
			card: '#37344C',
			text: '#E0DEF4',
			subtext: '#908CAA',
			accent: '#EA9A97',
			accentActive: '#EBBCBA',
			accentFg: '#232136',
			border: '#44415A',
		},
	},
	{
		id: 'comfy-rose-pine-dawn',
		label: 'Rosé Pine Dawn',
		family: 'Comfy',
		layoutMode: 'bento',
		description: 'Светлый кремовый Rosé Pine Dawn',
		isLight: true,
		palette: {
			main: '#FFFAF3',
			sidebar: '#FAF4ED',
			card: '#F3EEEB',
			text: '#575279',
			subtext: '#797593',
			accent: '#D7827E',
			accentActive: '#B4637A',
			accentFg: '#ffffff',
			border: '#DFDAD9',
		},
	},
	{
		id: 'comfy-nord',
		label: 'Nord',
		family: 'Comfy',
		layoutMode: 'fluent',
		description: 'Арктическая палитра Nord в спокойном Fluent-макете',
		palette: {
			main: '#2E3440',
			sidebar: '#262B35',
			card: '#363D4C',
			text: '#ECEFF4',
			subtext: '#B2BCCC',
			accent: '#88C0D0',
			accentActive: '#718CAD',
			accentFg: '#1D2128',
			border: '#434C5E',
		},
	},
	{
		id: 'comfy-everforest',
		label: 'Everforest',
		family: 'Comfy',
		layoutMode: 'fluent',
		description: 'Тёплый лесной Everforest с оливково-зелёным акцентом',
		palette: {
			main: '#272E33',
			sidebar: '#2E383C',
			card: '#34393D',
			text: '#D3C6AA',
			subtext: '#9AA79D',
			accent: '#A7C080',
			accentActive: '#AEC984',
			accentFg: '#1E2326',
			border: '#495156',
		},
	},
	{
		id: 'comfy-kanagawa',
		label: 'Kanagawa',
		family: 'Comfy',
		layoutMode: 'fluent',
		description: 'Бумажно-пергаментная японская палитра Kanagawa',
		isLight: true,
		palette: {
			main: '#F2EBBC',
			sidebar: '#E7DBA0',
			card: '#E6DFB7',
			text: '#545464',
			subtext: '#6e6e80',
			accent: '#43242B',
			accentActive: '#39395D',
			accentFg: '#F2EBBC',
			border: '#D5CEA3',
		},
	},
	{
		id: 'comfy-houjicha',
		label: 'Houjicha',
		family: 'Comfy',
		layoutMode: 'bento',
		description: 'Жареный зелёный чай: тёплый терракотовый фон и шалфей',
		palette: {
			main: '#473F3C',
			sidebar: '#514741',
			card: '#59524F',
			text: '#EFE5DF',
			subtext: '#B59F92',
			accent: '#6E916F',
			accentActive: '#86AF87',
			accentFg: '#ffffff',
			border: '#78645C',
		},
	},
	{
		id: 'comfy-kitty',
		label: 'Comfy Kitty',
		family: 'Comfy',
		layoutMode: 'neoglass',
		description: 'Яркая малиново-розовая тема Kitty со стеклянной капсулой',
		palette: {
			main: '#2A1220',
			sidebar: '#361729',
			card: '#451E35',
			text: '#FFFFFF',
			subtext: '#FFDDDC',
			accent: '#FF6BB5',
			accentActive: '#DE4B90',
			accentFg: '#240815',
			border: '#753359',
		},
	},
	{
		id: 'comfy-lunar',
		label: 'Lunar',
		family: 'Comfy',
		layoutMode: 'bento',
		description: 'Лунный графит с электрическим синим акцентом',
		palette: {
			main: '#161616',
			sidebar: '#202020',
			card: '#292929',
			text: '#F3F3F3',
			subtext: '#CECECE',
			accent: '#3281EA',
			accentActive: '#0284E8',
			accentFg: '#ffffff',
			border: '#383838',
		},
	},
	{
		id: 'comfy-deep',
		label: 'Deep',
		family: 'Comfy',
		layoutMode: 'bento',
		description: 'Глубокая океанская бездна с бирюзовым акцентом',
		palette: {
			main: '#040614',
			sidebar: '#0F111A',
			card: '#0C1520',
			text: '#74C7B3',
			subtext: '#4F9A87',
			accent: '#106165',
			accentActive: '#4F9A87',
			accentFg: '#ffffff',
			border: '#162836',
		},
	},
	{
		id: 'comfy-velvet',
		label: 'Velvet',
		family: 'Comfy',
		layoutMode: 'bento',
		description: 'Тёмный бархат с винно-бордовыми акцентами',
		palette: {
			main: '#1E1E1E',
			sidebar: '#161616',
			card: '#272021',
			text: '#E69AA2',
			subtext: '#AD434E',
			accent: '#81333B',
			accentActive: '#A23F49',
			accentFg: '#ffffff',
			border: '#3A2628',
		},
	},
	{
		id: 'comfy-yami',
		label: 'Yami',
		family: 'Comfy',
		layoutMode: 'neoglass',
		description: 'Ночной обсидиан с неоново-розовым свечением (#F7407B)',
		palette: {
			main: '#0A0A10',
			sidebar: '#0D0D14',
			card: '#191923',
			text: '#E4E4EC',
			subtext: '#A8A8B8',
			accent: '#F7407B',
			accentActive: '#d92b64',
			accentFg: '#ffffff',
			border: '#2B2A3D',
		},
	},
	{
		id: 'comfy-hikari',
		label: 'Hikari',
		family: 'Comfy',
		layoutMode: 'neoglass',
		description: 'Ультратёмный фиолет с пурпурным неоном и стеклянной капсулой',
		palette: {
			main: '#090612',
			sidebar: '#0F0A1C',
			card: '#1F132D',
			text: '#CDBBF9',
			subtext: '#8A7EA8',
			accent: '#C056F5',
			accentActive: '#90128B',
			accentFg: '#ffffff',
			border: '#3E2659',
		},
	},
	{
		id: 'comfy-mono',
		label: 'Mono',
		family: 'Comfy',
		layoutMode: 'fluent',
		description: 'Чистый чёрно-белый минимализм в стиле Fluent',
		palette: {
			main: '#171717',
			sidebar: '#101010',
			card: '#262626',
			text: '#FFFFFF',
			subtext: '#B9BBBE',
			accent: '#FFFFFF',
			accentActive: '#C5C5C5',
			accentFg: '#101010',
			border: '#3B3B3B',
		},
	},
	{
		id: 'comfy-sunset',
		label: 'Sunset',
		family: 'Comfy',
		layoutMode: 'neoglass',
		description: 'Тёмный графит с тёплым закатно-золотым неоном',
		palette: {
			main: '#171512',
			sidebar: '#12100D',
			card: '#27241E',
			text: '#FEF3BB',
			subtext: '#D9C882',
			accent: '#FFCE3F',
			accentActive: '#FF8300',
			accentFg: '#171408',
			border: '#474032',
		},
	},
	{
		id: 'comfy-neon',
		label: 'Neon',
		family: 'Comfy',
		layoutMode: 'island',
		description: 'Холодный стальной неон и циановая подсветка',
		palette: {
			main: '#12161A',
			sidebar: '#0E1216',
			card: '#1D242B',
			text: '#EAFFFF',
			subtext: '#9AB8C7',
			accent: '#00AFDB',
			accentActive: '#588BAE',
			accentFg: '#081820',
			border: '#334857',
		},
	},
	{
		id: 'comfy-forest',
		label: 'Forest',
		family: 'Comfy',
		layoutMode: 'fluent',
		description: 'Спокойный хвойно-мятный оттенок на графитовом фоне',
		palette: {
			main: '#171717',
			sidebar: '#101010',
			card: '#262626',
			text: '#D5DDDE',
			subtext: '#B2C5B3',
			accent: '#B2C5B3',
			accentActive: '#8FA891',
			accentFg: '#121713',
			border: '#3C5148',
		},
	},
	{
		id: 'comfy-sakura',
		label: 'Sakura',
		family: 'Comfy',
		layoutMode: 'neoglass',
		description: 'Нежные лепестки сакуры на стекле с парящей капсулой',
		palette: {
			main: '#1A1418',
			sidebar: '#140F12',
			card: '#292026',
			text: '#FFDCDC',
			subtext: '#FCB4CA',
			accent: '#FCB4CA',
			accentActive: '#F25477',
			accentFg: '#241016',
			border: '#593A47',
		},
	},
	{
		id: 'comfy-vaporwave',
		label: 'Vaporwave',
		family: 'Comfy',
		layoutMode: 'island',
		description: 'Ретро-синтвейв: электрический циан (#01CDFE) и неон',
		palette: {
			main: '#11131E',
			sidebar: '#0D0E18',
			card: '#1B1E2E',
			text: '#EAFFFF',
			subtext: '#8CE6FF',
			accent: '#01CDFE',
			accentActive: '#F706CF',
			accentFg: '#071821',
			border: '#2B4C59',
		},
	},
	{
		id: 'winamp-y2k',
		label: 'Y2K / Winamp Cyber-Retro',
		family: 'Культовые',
		layoutMode: 'studio',
		description: 'Кибер-ретро дека 2000-х с кислотно-зелёным спектром и CRT-контрастом',
		palette: {
			main: '#0E1114',
			sidebar: '#14191F',
			card: '#192028',
			text: '#DCFCE7',
			subtext: '#86EFAC',
			accent: '#22C55E',
			accentActive: '#4ADE80',
			accentFg: '#052E16',
			border: '#2D4238',
		},
	},
	{
		id: 'oled-stealth',
		label: 'OLED Pure Black (Stealth)',
		family: 'Культовые',
		layoutMode: 'island',
		description: 'Абсолютный чёрный #000000 для OLED-экранов с тонкими контурами',
		palette: {
			main: '#000000',
			sidebar: '#040406',
			card: '#08080C',
			text: '#F8FAFC',
			subtext: '#94A3B8',
			accent: '#38BDF8',
			accentActive: '#7DD3FC',
			accentFg: '#020617',
			border: '#1C1E26',
		},
	},
	{
		id: 'vhs-tape',
		label: 'VHS / Tape Deck',
		family: 'Культовые',
		layoutMode: 'studio',
		description: 'Тёплая аналоговая кассетная дека с янтарными LED и мягкими сканлайнами',
		palette: {
			main: '#120E0C',
			sidebar: '#1A1310',
			card: '#231915',
			text: '#FEF3C7',
			subtext: '#FDBA74',
			accent: '#F97316',
			accentActive: '#FB923C',
			accentFg: '#1C0D05',
			border: '#442C20',
		},
	},
	{
		id: 'frutiger-aero',
		label: 'Frutiger Aero Glass',
		family: 'Культовые',
		layoutMode: 'dock',
		description: 'Глянцевое аква-стекло, небесные блики и свежесть эпохи Vista / 7',
		palette: {
			main: '#0A2233',
			sidebar: '#0E2E45',
			card: '#133B57',
			text: '#ECFEFF',
			subtext: '#A5F3FC',
			accent: '#22D3EE',
			accentActive: '#67E8F9',
			accentFg: '#083344',
			border: '#2A6B8F',
		},
	},
];

const PRESET_MAP = new Map<string, ThemePresetMeta>(THEME_PRESETS.map(p => [p.id, p]));
const THEME_STORAGE_KEY = 'unisono-theme-preset';

function hexToRgbChannels(hex: string): string {
	const clean = hex.replace('#', '').trim();
	const full =
		clean.length === 3
			? clean
					.split('')
					.map(c => c + c)
					.join('')
			: clean;
	const num = parseInt(full, 16);
	if (Number.isNaN(num)) return '24 27 36';
	const r = (num >> 16) & 255;
	const g = (num >> 8) & 255;
	const b = num & 255;
	return `${r} ${g} ${b}`;
}

function mixRgb(hexA: string, hexB: string, weightB: number): string {
	const a = hexToRgbChannels(hexA).split(' ').map(Number);
	const b = hexToRgbChannels(hexB).split(' ').map(Number);
	const r = Math.round(a[0] * (1 - weightB) + b[0] * weightB);
	const g = Math.round(a[1] * (1 - weightB) + b[1] * weightB);
	const bl = Math.round(a[2] * (1 - weightB) + b[2] * weightB);
	return `${r} ${g} ${bl}`;
}

const LAYOUT_STORAGE_KEY = 'unisono-layout-override';
const VALID_LAYOUTS = new Set<string>([
	'auto',
	'fluent',
	'bento',
	'neoglass',
	'island',
	'dock',
	'studio',
]);
const STARTUP_ANIM_KEY = 'unisono-startup-anim';
const UI_ANIM_KEY = 'unisono-ui-anim';
const VALID_UI_ANIMS = new Set<string>(['spring', 'smooth', 'off']);
const FILM_GRAIN_KEY = 'unisono-film-grain';
const BORDER_GLOW_KEY = 'unisono-border-glow';
const FOCUS_STYLE_KEY = 'unisono-focus-style';
const VALID_FOCUS_STYLES = new Set<string>([
	'center',
	'vinyl',
	'split',
	'clock',
	'mv',
	'poster',
	'spectrum',
	'kinetic',
]);
const VALID_STARTUP_ANIMS = new Set<string>([
	'acoustic',
	'bento-snap',
	'cover-bloom',
	'spectrum-rise',
	'vinyl-spin',
	'cyber-scan',
	'sonic-rings',
	'none',
]);

export interface ThemeState {
	themePreset: ThemePreset;
	layoutOverride: LayoutOverride;
	startupAnimation: StartupAnimationMode;
	uiAnimation: UiAnimationPreset;
	filmGrain: number;
	ambientBorderGlow: boolean;
	focusStyle: FocusStyleMode;
	setThemePreset: (preset: ThemePreset) => void;
	setLayoutOverride: (mode: LayoutOverride) => void;
	setStartupAnimation: (mode: StartupAnimationMode) => void;
	setUiAnimation: (preset: UiAnimationPreset) => void;
	setFilmGrain: (value: number) => void;
	setAmbientBorderGlow: (enabled: boolean) => void;
	setFocusStyle: (mode: FocusStyleMode) => void;
	fontFamily: FontFamilyMode;
	customFont: string;
	customFontFileName: string;
	setFontFamily: (mode: FontFamilyMode) => void;
	setCustomFont: (name: string) => void;
	setCustomFontFile: (fileName: string, dataUrl: string) => void;
	clearCustomFontFile: () => void;
}

export const getLayoutOverride = (): LayoutOverride => {
	if (typeof window !== 'undefined') {
		const saved = localStorage.getItem(LAYOUT_STORAGE_KEY);
		if (saved && VALID_LAYOUTS.has(saved)) {
			return saved as LayoutOverride;
		}
	}
	return 'auto';
};

export function applyTheme(presetId: ThemePreset, override?: LayoutOverride): void {
	if (typeof document === 'undefined') return;
	const root = document.documentElement;
	const meta = PRESET_MAP.get(presetId) ?? THEME_PRESETS[0];
	const activeOverride = override ?? getLayoutOverride();
	const effectiveLayout: ThemeLayoutMode =
		activeOverride === 'auto' ? meta.layoutMode : activeOverride;

	root.setAttribute('data-skin', meta.id);
	root.setAttribute('data-layout', effectiveLayout);
	root.setAttribute('data-skin-tone', meta.isLight ? 'light' : 'dark');

	const p = meta.palette;
	root.style.setProperty('--background', hexToRgbChannels(p.main));
	root.style.setProperty('--card', hexToRgbChannels(p.card));
	root.style.setProperty('--popover', hexToRgbChannels(p.card));
	root.style.setProperty('--foreground', hexToRgbChannels(p.text));
	root.style.setProperty('--muted', mixRgb(p.card, p.text, 0.12));
	root.style.setProperty('--muted-foreground', hexToRgbChannels(p.subtext));
	root.style.setProperty('--border', hexToRgbChannels(p.border));
	root.style.setProperty('--accent', hexToRgbChannels(p.accent));
	root.style.setProperty('--accent-hover', hexToRgbChannels(p.accentActive));
	root.style.setProperty('--accent-foreground', hexToRgbChannels(p.accentFg));
	root.style.setProperty('--skin-sidebar', hexToRgbChannels(p.sidebar));
	root.style.setProperty('--skin-player', mixRgb(p.sidebar, p.card, 0.5));
}

export const getThemePreset = (): ThemePreset => {
	if (typeof window !== 'undefined') {
		const saved = localStorage.getItem(THEME_STORAGE_KEY);
		if (saved && PRESET_MAP.has(saved)) {
			return saved;
		}
	}
	return 'cat-purple';
};

export const getStartupAnimation = (): StartupAnimationMode => {
	if (typeof window !== 'undefined') {
		const saved = localStorage.getItem(STARTUP_ANIM_KEY);
		if (saved && VALID_STARTUP_ANIMS.has(saved)) return saved as StartupAnimationMode;
	}
	return 'acoustic';
};

export const getFilmGrain = (): number => {
	if (typeof window !== 'undefined') {
		const saved = Number(localStorage.getItem(FILM_GRAIN_KEY));
		if (!Number.isNaN(saved) && saved >= 0 && saved <= 100) return saved;
	}
	return 0;
};

export type FontFamilyMode =
	'unisono' | 'system' | 'rounded' | 'cyber' | 'editorial' | 'mono' | 'pixel' | 'hand' | 'custom';

export const FONT_FAMILY_META: Record<
	FontFamilyMode,
	{ label: string; description: string; stack: string }
> = {
	unisono: {
		label: 'Unisono Signature',
		description: 'Фирменный локальный шрифт Unisono (работает офлайн)',
		stack: "'Unisono Display', 'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif",
	},
	system: {
		label: 'Системный (Segoe UI)',
		description: 'Классический чистый интерфейс Windows 11',
		stack:
			"'Segoe UI Variable Display', 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif",
	},
	rounded: {
		label: 'Comfortaa • Округлый',
		description: 'Мягкий округлый шрифт с уютной геометрией',
		stack: "'Comfortaa', 'Trebuchet MS', 'Segoe UI', sans-serif",
	},
	cyber: {
		label: 'Russo One • Кибер',
		description: 'Массивный геометричный техно-стиль для заголовков и плеера',
		stack: "'Russo One', 'Bahnschrift', 'Franklin Gothic Medium', sans-serif",
	},
	editorial: {
		label: 'Playfair • Антиква',
		description: 'Элегантный журнальный стиль с классическими засечками',
		stack: "'Playfair Display', Georgia, 'Palatino Linotype', serif",
	},
	mono: {
		label: 'JetBrains Mono',
		description: 'Чёткий кодерский моноширинный шрифт терминала',
		stack: "'JetBrains Mono', 'Cascadia Mono', Consolas, 'Courier New', monospace",
	},
	pixel: {
		label: 'Press Start 2P • 8-bit',
		description: 'Ретро пиксельный аркадный шрифт (как в консольных играх)',
		stack: "'Press Start 2P', 'Lucida Console', 'Courier New', monospace",
	},
	hand: {
		label: 'Caveat • Рукописный',
		description: 'Живой художественный почерк с тёплым вайбом',
		stack: "'Caveat', 'Segoe Print', 'Segoe Script', cursive",
	},
	custom: {
		label: 'Свой шрифт с ПК',
		description: 'Любой установленный шрифт Windows или файл (.ttf / .otf / .woff2)',
		stack: "'Unisono Display', 'Segoe UI', system-ui, sans-serif",
	},
};

const FONT_FAMILY_KEY = 'unisono-font-family';
const CUSTOM_FONT_KEY = 'unisono-custom-font';
const CUSTOM_FONT_FILE_KEY = 'unisono-custom-font-file';
const CUSTOM_FONT_DATA_KEY = 'unisono-custom-font-data';
const CUSTOM_FONT_FACE_NAME = 'Unisono Custom User Font';
const VALID_FONTS = new Set<string>([
	'unisono',
	'system',
	'rounded',
	'cyber',
	'editorial',
	'mono',
	'pixel',
	'hand',
	'custom',
]);
const LEGACY_FONT_MAP: Record<string, FontFamilyMode> = {
	rubik: 'rounded',
	grotesk: 'cyber',
};

export const getFontFamily = (): FontFamilyMode => {
	if (typeof window !== 'undefined') {
		const saved = localStorage.getItem(FONT_FAMILY_KEY);
		if (saved) {
			if (VALID_FONTS.has(saved)) return saved as FontFamilyMode;
			if (saved in LEGACY_FONT_MAP) return LEGACY_FONT_MAP[saved];
		}
	}
	return 'unisono';
};

export const getCustomFont = (): string => {
	if (typeof window !== 'undefined') {
		return localStorage.getItem(CUSTOM_FONT_KEY) || '';
	}
	return '';
};

export const getCustomFontFileName = (): string => {
	if (typeof window !== 'undefined') {
		return localStorage.getItem(CUSTOM_FONT_FILE_KEY) || '';
	}
	return '';
};

export const getCustomFontDataUrl = (): string => {
	if (typeof window !== 'undefined') {
		return localStorage.getItem(CUSTOM_FONT_DATA_KEY) || '';
	}
	return '';
};

function syncCustomFontFaceStyle(dataUrl: string): void {
	if (typeof document === 'undefined') return;
	const styleId = 'unisono-custom-font-face';
	let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
	if (!dataUrl) {
		if (styleEl) styleEl.remove();
		return;
	}
	if (!styleEl) {
		styleEl = document.createElement('style');
		styleEl.id = styleId;
		document.head.appendChild(styleEl);
	}
	styleEl.textContent = `@font-face { font-family: '${CUSTOM_FONT_FACE_NAME}'; src: url('${dataUrl}'); font-display: swap; }`;
}

export function applyFontSettings(
	mode: FontFamilyMode,
	customName: string,
	customDataUrl?: string
): void {
	if (typeof document === 'undefined') return;
	const dataUrl = customDataUrl !== undefined ? customDataUrl : getCustomFontDataUrl();
	syncCustomFontFaceStyle(dataUrl);

	const root = document.documentElement;
	const cleanCustom = customName.trim().replace(/['"]/g, '');
	let stack: string;
	if (mode === 'custom') {
		if (dataUrl) {
			stack = `'${CUSTOM_FONT_FACE_NAME}', ${cleanCustom ? `"${cleanCustom}", ` : ''}'Segoe UI', system-ui, sans-serif`;
		} else if (cleanCustom) {
			stack = `"${cleanCustom}", 'Segoe UI', system-ui, sans-serif`;
		} else {
			stack = FONT_FAMILY_META.system.stack;
		}
	} else {
		stack = FONT_FAMILY_META[mode]?.stack ?? FONT_FAMILY_META.system.stack;
	}
	root.setAttribute('data-font', mode);
	root.style.setProperty('--unisono-font', stack);
	document.body.style.fontFamily = stack;
}

export const getFocusStyle = (): FocusStyleMode => {
	if (typeof window !== 'undefined') {
		const saved = localStorage.getItem(FOCUS_STYLE_KEY);
		if (saved === 'cassette') return 'poster';
		if (saved && VALID_FOCUS_STYLES.has(saved)) return saved as FocusStyleMode;
	}
	return 'center';
};

export const getAmbientBorderGlow = (): boolean => {
	if (typeof window !== 'undefined') {
		return localStorage.getItem(BORDER_GLOW_KEY) === 'true';
	}
	return false;
};

const initialPreset = getThemePreset();
const initialLayoutOverride = getLayoutOverride();
const initialFont = getFontFamily();
const initialCustomFont = getCustomFont();
const initialCustomFontFileName = getCustomFontFileName();
applyTheme(initialPreset, initialLayoutOverride);

function isOverlayWindow(): boolean {
	if (typeof window === 'undefined') return false;
	const search = window.location.search;
	return search.includes('mini=1') || search.includes('hud=1') || search.includes('overlay=1');
}

export function applyVisualEffects(filmGrain: number, borderGlow: boolean): void {
	if (typeof document === 'undefined') return;
	const root = document.documentElement;
	if (isOverlayWindow()) {
		root.classList.remove('unisono-border-glow');
		const existing = document.getElementById('unisono-film-grain-overlay');
		if (existing) existing.style.display = 'none';
		return;
	}
	root.classList.toggle('unisono-border-glow', borderGlow);

	const overlayId = 'unisono-film-grain-overlay';
	let overlay = document.getElementById(overlayId) as HTMLDivElement | null;
	const clamped = Math.max(0, Math.min(100, Math.round(filmGrain)));

	if (clamped <= 0) {
		if (overlay) overlay.style.display = 'none';
		return;
	}

	if (!overlay) {
		overlay = document.createElement('div');
		overlay.id = overlayId;
		overlay.className = 'unisono-film-grain';
		overlay.style.position = 'fixed';
		overlay.style.inset = '0';
		overlay.style.pointerEvents = 'none';
		overlay.style.zIndex = '44';
		document.body.appendChild(overlay);
	}
	overlay.style.display = 'block';
	overlay.style.opacity = String((clamped / 100) * 0.75);
}

export const getUiAnimation = (): UiAnimationPreset => {
	if (typeof window !== 'undefined') {
		const saved = localStorage.getItem(UI_ANIM_KEY);
		if (saved && VALID_UI_ANIMS.has(saved)) return saved as UiAnimationPreset;
	}
	return 'spring';
};

export function applyUiAnimation(preset: UiAnimationPreset): void {
	if (typeof document === 'undefined') return;
	document.documentElement.setAttribute('data-ui-anim', preset);
}

const initialFilmGrain = getFilmGrain();
const initialBorderGlow = getAmbientBorderGlow();
const initialUiAnim = getUiAnimation();
applyFontSettings(initialFont, initialCustomFont);
applyVisualEffects(initialFilmGrain, initialBorderGlow);
applyUiAnimation(initialUiAnim);

export const useThemeStore = create<ThemeState>((set, get) => ({
	themePreset: initialPreset,
	layoutOverride: initialLayoutOverride,
	startupAnimation: getStartupAnimation(),
	uiAnimation: initialUiAnim,
	filmGrain: getFilmGrain(),
	ambientBorderGlow: getAmbientBorderGlow(),
	focusStyle: getFocusStyle(),
	fontFamily: initialFont,
	customFont: initialCustomFont,
	customFontFileName: initialCustomFontFileName,

	setThemePreset: (preset: ThemePreset) => {
		const meta = PRESET_MAP.get(preset) ?? THEME_PRESETS[0];
		if (typeof window !== 'undefined') {
			localStorage.setItem(THEME_STORAGE_KEY, meta.id);
		}
		set({ themePreset: meta.id });
		applyTheme(meta.id, get().layoutOverride);
	},

	setLayoutOverride: (mode: LayoutOverride) => {
		if (typeof window !== 'undefined') {
			localStorage.setItem(LAYOUT_STORAGE_KEY, mode);
		}
		set({ layoutOverride: mode });
		applyTheme(get().themePreset, mode);
	},

	setStartupAnimation: (mode: StartupAnimationMode) => {
		if (typeof window !== 'undefined') {
			localStorage.setItem(STARTUP_ANIM_KEY, mode);
		}
		set({ startupAnimation: mode });
	},

	setUiAnimation: (preset: UiAnimationPreset) => {
		const next = VALID_UI_ANIMS.has(preset) ? preset : 'spring';
		if (typeof window !== 'undefined') {
			localStorage.setItem(UI_ANIM_KEY, next);
		}
		set({ uiAnimation: next });
		applyUiAnimation(next);
	},

	setFilmGrain: (value: number) => {
		const clamped = Math.max(0, Math.min(100, Math.round(value)));
		if (typeof window !== 'undefined') {
			localStorage.setItem(FILM_GRAIN_KEY, String(clamped));
		}
		set({ filmGrain: clamped });
		applyVisualEffects(clamped, get().ambientBorderGlow);
	},

	setAmbientBorderGlow: (enabled: boolean) => {
		if (typeof window !== 'undefined') {
			localStorage.setItem(BORDER_GLOW_KEY, String(enabled));
		}
		set({ ambientBorderGlow: enabled });
		applyVisualEffects(get().filmGrain, enabled);
	},

	setFocusStyle: (mode: FocusStyleMode) => {
		if (typeof window !== 'undefined') {
			localStorage.setItem(FOCUS_STYLE_KEY, mode);
		}
		set({ focusStyle: mode });
	},

	setFontFamily: (mode: FontFamilyMode) => {
		const nextMode = VALID_FONTS.has(mode) ? mode : 'unisono';
		if (typeof window !== 'undefined') {
			localStorage.setItem(FONT_FAMILY_KEY, nextMode);
		}
		set({ fontFamily: nextMode });
		applyFontSettings(nextMode, get().customFont);
	},

	setCustomFont: (name: string) => {
		const clean = name.trim();
		if (typeof window !== 'undefined') {
			localStorage.setItem(CUSTOM_FONT_KEY, clean);
			localStorage.setItem(FONT_FAMILY_KEY, 'custom');
		}
		set({ customFont: clean, fontFamily: 'custom' });
		applyFontSettings('custom', clean);
	},

	setCustomFontFile: (fileName: string, dataUrl: string) => {
		if (typeof window !== 'undefined') {
			localStorage.setItem(CUSTOM_FONT_FILE_KEY, fileName);
			localStorage.setItem(CUSTOM_FONT_DATA_KEY, dataUrl);
			localStorage.setItem(FONT_FAMILY_KEY, 'custom');
		}
		set({ customFontFileName: fileName, fontFamily: 'custom' });
		applyFontSettings('custom', get().customFont, dataUrl);
	},

	clearCustomFontFile: () => {
		if (typeof window !== 'undefined') {
			localStorage.removeItem(CUSTOM_FONT_FILE_KEY);
			localStorage.removeItem(CUSTOM_FONT_DATA_KEY);
		}
		set({ customFontFileName: '' });
		applyFontSettings(get().fontFamily, get().customFont, '');
	},
}));

export function useEffectiveLayout(): ThemeLayoutMode {
	const themePreset = useThemeStore(s => s.themePreset);
	const layoutOverride = useThemeStore(s => s.layoutOverride);
	if (layoutOverride !== 'auto') return layoutOverride;
	return (PRESET_MAP.get(themePreset) ?? THEME_PRESETS[0]).layoutMode;
}

export function getDynamicAccent(): string {
	if (typeof document === 'undefined') return '96 165 250';
	const root = document.documentElement;
	const accent = getComputedStyle(root).getPropertyValue('--dynamic-accent').trim();
	return accent || '96 165 250';
}
