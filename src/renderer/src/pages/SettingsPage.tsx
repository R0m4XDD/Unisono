import { UpdaterSettingsCard } from '../components/UpdaterSettingsCard';
import { NetworkProxyCard } from '../components/NetworkProxyCard';
import { triggerStartupReplay } from '../components/StartupSplash';
import {
	getSupabaseClient,
	signInWithEmail,
	signUpWithEmail,
	signOutSupabase,
	pushLibraryToCloud,
	pullLibraryFromCloud,
} from '../lib/supabase';
import {
	loadDiscordSettings,
	saveDiscordSettings,
	DEFAULT_DISCORD_CLIENT_ID,
} from '../components/DiscordRpcBridge';
import React, { useState, useEffect } from 'react';
import {
	Wifi,
	WifiOff,
	Search,
	Play,
	Database,
	Music,
	HelpCircle,
	RotateCcw,
	Palette,
	Check,
	Image as ImageIcon,
	Upload,
	Link2,
	Sparkles,
	Gamepad2,
	Sliders,
	Cloud,
	Maximize2,
	X,
	Type,
	Ghost,
	Download,
	Loader2,
	Clipboard,
	Monitor,
	Smartphone,
	Copy,
	Terminal,
	Tv,
	HardDrive,
	FolderOpen,
	Trash2,
} from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import { EqualizerPanel } from '../components/EqualizerPanel';
import { BlacklistSettingsCard } from '../components/BlacklistSettingsCard';
import { ProfilesSettingsCard } from '../components/ProfilesSettingsCard';
import { TraySettingsCard } from '../components/TraySettingsCard';
import { PerformanceSettingsCard } from '../components/PerformanceSettingsCard';
import { QrCodeSvg } from '../components/QrCodeSvg';
import { unisono, type RemoteServerInfo, type AudioCacheStats } from '../unisono';
import {
	useThemeStore,
	THEME_PRESETS,
	ThemeFamily,
	LAYOUT_MODE_META,
	STARTUP_ANIMATION_META,
	UI_ANIMATION_META,
	FOCUS_STYLE_META,
	type StartupAnimationMode,
	type UiAnimationPreset,
	type FocusStyleMode,
	type LayoutOverride,
	FONT_FAMILY_META,
	type FontFamilyMode,
} from '../store/themeStore';
import { useWallpaperStore, PIXEL_WALLPAPER_PRESETS, WallpaperMode } from '../store/wallpaperStore';
import { usePetStore, PetSpecies, PET_LEVEL_TIERS, computePetLevel } from '../store/petStore';
import { useListeningStatsStore } from '../store/listeningStatsStore';
import usePlayerStore, { LyricsMode, WaveMode } from '../store/playerStore';
import { useAudioStudioStore, type GameOverlayPosition } from '../store/audioStudioStore';
import { useImportToastStore } from '../store/importToastStore';

interface ProviderInfo {
	id: string;
	name: string;
	capabilities: {
		search: boolean;
		stream: boolean;
		library: boolean;
		lyrics: boolean;
	};
	enabled: boolean;
	status: 'online' | 'degraded' | 'offline';
}

type SettingsTab =
	'all' | 'appearance' | 'personalization' | 'playback' | 'providers' | 'integrations';

const SETTINGS_TABS: Array<{
	id: SettingsTab;
	label: string;
	Icon: React.ComponentType<{ size?: string | number; className?: string }>;
}> = [
	{ id: 'all', label: 'Все', Icon: Sliders },
	{ id: 'appearance', label: 'Внешний вид', Icon: Palette },
	{ id: 'personalization', label: 'Обои и питомец', Icon: Sparkles },
	{ id: 'playback', label: 'Плеер', Icon: Music },
	{ id: 'providers', label: 'Провайдеры и сеть', Icon: Wifi },
	{ id: 'integrations', label: 'Интеграции', Icon: Cloud },
];

const FAMILY_FILTERS: Array<'Все' | ThemeFamily> = [
	'Все',
	'Культовые',
	'SpicetifyCat',
	'Comfy',
	'Bloom',
	'Rhythia',
	'Базовые',
];

const CARD_CLS =
	'unisono-settings-card rounded-2xl border border-border/80 bg-card/90 backdrop-blur-xl shadow-lg';

export function SettingsPage() {
	const [activeTab, setActiveTab] = useState<SettingsTab>('appearance');
	const [settingsAnimKey, setSettingsAnimKey] = useState(1);
	const [settingsQuery, setSettingsQuery] = useState('');
	const fontFamily = useThemeStore(s => s.fontFamily);
	const customFont = useThemeStore(s => s.customFont);
	const customFontFileName = useThemeStore(s => s.customFontFileName);
	const setFontFamily = useThemeStore(s => s.setFontFamily);
	const setCustomFont = useThemeStore(s => s.setCustomFont);
	const setCustomFontFile = useThemeStore(s => s.setCustomFontFile);
	const clearCustomFontFile = useThemeStore(s => s.clearCustomFontFile);
	const [customFontInput, setCustomFontInput] = useState(customFont);
	const [fontUploadError, setFontUploadError] = useState<string | null>(null);

	const handleCustomFontFileUpload = (e: React.ChangeEvent<HTMLInputElement>): void => {
		const file = e.target.files?.[0];
		e.target.value = '';
		if (!file) return;
		if (file.size > 4 * 1024 * 1024) {
			setFontUploadError('Файл слишком большой (максимум 4 МБ)');
			return;
		}
		setFontUploadError(null);
		const reader = new FileReader();
		reader.onload = () => {
			if (typeof reader.result === 'string') {
				try {
					setCustomFontFile(file.name, reader.result);
				} catch {
					setFontUploadError('Не удалось сохранить файл шрифта в localStorage');
				}
			}
		};
		reader.onerror = () => setFontUploadError('Ошибка чтения файла шрифта');
		reader.readAsDataURL(file);
	};

	const startupAnimation = useThemeStore(s => s.startupAnimation);
	useEffect(() => {
		if (startupAnimation !== 'none') {
			setSettingsAnimKey(k => k + 1);
		}
	}, [startupAnimation]);
	const setStartupAnimation = useThemeStore(s => s.setStartupAnimation);
	const uiAnimation = useThemeStore(s => s.uiAnimation);
	const setUiAnimation = useThemeStore(s => s.setUiAnimation);
	const focusStyle = useThemeStore(s => s.focusStyle);
	const setFocusStyle = useThemeStore(s => s.setFocusStyle);
	const filmGrain = useThemeStore(s => s.filmGrain);
	const setFilmGrain = useThemeStore(s => s.setFilmGrain);
	const ambientBorderGlow = useThemeStore(s => s.ambientBorderGlow);
	const setAmbientBorderGlow = useThemeStore(s => s.setAmbientBorderGlow);

	const [providers, setProviders] = useState<ProviderInfo[]>([]);
	const [refreshing, setRefreshing] = useState<string | null>(null);
	const [selectedFamily, setSelectedFamily] = useState<'Все' | ThemeFamily>('Все');
	const themePreset = useThemeStore(state => state.themePreset);
	const setThemePreset = useThemeStore(state => state.setThemePreset);
	const layoutOverride = useThemeStore(state => state.layoutOverride);
	const setLayoutOverride = useThemeStore(state => state.setLayoutOverride);
	const {
		enabled: petEnabled,
		selectionMode: petSelectionMode,
		selectedSpecies: petSpecies,
		resolvedSpecies: petResolved,
		customPngName: petPngName,
		customPngUrl: petPngUrl,
		customPngExternalUrl: petExternalUrl,
		hideAndSeekEnabled: petHideSeek,
		autoHideOnIdle: petAutoHide,
		accessory: petAccessory,
		setEnabled: setPetEnabled,
		setSelectionMode: setPetSelectionMode,
		rerollAutoSpecies: rerollPetAutoSpecies,
		setSpecies: setPetSpecies,
		setCustomPng: setPetCustomPng,
		setCustomPngUrl: setPetCustomPngUrl,
		reopenFirstLaunch: reopenPetFirstLaunch,
		setHideAndSeekEnabled: setPetHideSeek,
		setAutoHideOnIdle: setPetAutoHide,
		triggerHideAndSeek: triggerPetHide,
		setAccessory: setPetAccessory,
	} = usePetStore();
	const statsEvents = useListeningStatsStore(s => s.events);
	const totalListenedMinutes = Math.round(
		statsEvents.reduce((acc, ev) => acc + Math.max(5, ev.listenedSec || ev.durationSec || 60), 0) /
			60
	);
	const petLevelInfo = computePetLevel(totalListenedMinutes);
	const {
		mode: wpMode,
		customUrl: wpUrl,
		customFileName: wpFileName,
		blur: wpBlur,
		brightness: wpBrightness,
		opacity: wpOpacity,
		pixelated: wpPixelated,
		setMode: setWpMode,
		setCustomUrl: setWpUrl,
		setCustomFile: setWpFile,
		setBlur: setWpBlur,
		setBrightness: setWpBrightness,
		setOpacity: setWpOpacity,
		setPixelated: setWpPixelated,
	} = useWallpaperStore();
	const [wpUrlInput, setWpUrlInput] = useState(wpUrl);
	const [supaEmail, setSupaEmail] = useState('');
	const [supaPassword, setSupaPassword] = useState('');
	const [supaUserEmail, setSupaUserEmail] = useState<string | null>(null);
	const [supaBusy, setSupaBusy] = useState(false);
	const [supaMsg, setSupaMsg] = useState<string | null>(null);
	const [supaErr, setSupaErr] = useState<string | null>(null);

	const [remoteInfo, setRemoteInfo] = useState<RemoteServerInfo | null>(null);
	const [remoteBusy, setRemoteBusy] = useState(false);
	const [obsStyle, setObsStyle] = useState<'glass' | 'vinyl' | 'neon' | 'minimal'>('glass');
	const [obsHideOnPause, setObsHideOnPause] = useState(false);
	const [copiedRemoteField, setCopiedRemoteField] = useState<string | null>(null);
	const [cacheStats, setCacheStats] = useState<AudioCacheStats | null>(null);
	const [cacheBusy, setCacheBusy] = useState(false);

	useEffect(() => {
		let active = true;
		const refreshCache = (): void => {
			void unisono.cache
				.getStats()
				.then(stats => {
					if (active) setCacheStats(stats);
				})
				.catch(() => undefined);
		};
		refreshCache();
		const cacheTimer = window.setInterval(refreshCache, 6000);
		return () => {
			active = false;
			window.clearInterval(cacheTimer);
		};
	}, []);

	useEffect(() => {
		let active = true;
		const poll = (): void => {
			void unisono.remote
				.getInfo()
				.then(info => {
					if (active) setRemoteInfo(info);
				})
				.catch(() => undefined);
		};
		poll();
		const id = window.setInterval(poll, 4000);
		return () => {
			active = false;
			window.clearInterval(id);
		};
	}, []);

	const copyRemoteValue = async (key: string, value: string): Promise<void> => {
		try {
			await navigator.clipboard.writeText(value);
			setCopiedRemoteField(key);
			window.setTimeout(() => setCopiedRemoteField(null), 1600);
		} catch {
			// Ignore
		}
	};

	const computedObsUrl = remoteInfo
		? `${remoteInfo.obsUrl}?style=${obsStyle}${obsHideOnPause ? '&hideOnPause=1' : ''}`
		: 'http://127.0.0.1:9840/obs';

	const {
		crossfadeSeconds,
		ghostMode,
		gameOverlayEnabled,
		gameOverlayPosition,
		gameOverlayDurationSec,
		clipboardWatchEnabled,
		edgeControlsEnabled,
		gameRulesEnabled,
		gameAutoDuck,
		gameDuckPercent,
		customGameProcesses,
		setCrossfadeSeconds,
		setGhostMode,
		setGameOverlayEnabled,
		setGameOverlayPosition,
		setGameOverlayDurationSec,
		setClipboardWatchEnabled,
		volumeStepPercent,
		setVolumeStepPercent,
		setEdgeControlsEnabled,
		setGameRulesEnabled,
		setGameAutoDuck,
		setGameDuckPercent,
		setCustomGameProcesses,
	} = useAudioStudioStore();
	const [customGamesInput, setCustomGamesInput] = useState(customGameProcesses.join(', '));

	const [importUrlInput, setImportUrlInput] = useState('');
	const [importBusy, setImportBusy] = useState(false);
	const [importResult, setImportResult] = useState<{
		ok: boolean;
		text: string;
		playlistId?: string;
	} | null>(null);

	const handleImportPlaylistUrl = async (): Promise<void> => {
		const url = importUrlInput.trim();
		if (!url || importBusy) return;
		setImportBusy(true);
		setImportResult(null);
		try {
			const outcome = await useImportToastStore.getState().startImport(url);
			if (!outcome.ok) {
				setImportResult({
					ok: false,
					text:
						outcome.error ||
						'Не удалось распознать треки по этой ссылке. Проверь, что плейлист публичный (YouTube, SoundCloud или Spotify).',
				});
				return;
			}
			if (outcome.kind === 'track' && outcome.track) {
				const artistName = outcome.track.artists?.join(', ') || 'Неизвестный исполнитель';
				setImportResult({
					ok: true,
					text: `Включили трек «${outcome.track.title}» — ${artistName}`,
				});
				setImportUrlInput('');
				return;
			}
			setImportResult({
				ok: true,
				text: `Импортировано ${outcome.tracksCount ?? 0} треков в плейлист «${outcome.playlistName ?? 'Плейлист'}»`,
				playlistId: outcome.playlistId,
			});
			setImportUrlInput('');
		} catch (err) {
			setImportResult({
				ok: false,
				text: err instanceof Error ? err.message : 'Ошибка импорта ссылки',
			});
		} finally {
			setImportBusy(false);
		}
	};

	const handleTestGameOverlay = (): void => {
		const st = usePlayerStore.getState();
		const tr = st.currentTrack;
		void unisono.overlay.showToast({
			title: tr ? tr.title : 'Unisono Gaming Overlay',
			artist: tr ? tr.artist || 'Unisono' : 'Поверх игр без перехвата кликов (Alt+Shift+O)',
			artwork: tr?.artwork,
			isPlaying: tr ? st.isPlaying : true,
			durationMs: gameOverlayDurationSec * 1000,
			position: gameOverlayPosition,
		});
	};

	useEffect(() => {
		let mounted = true;
		const client = getSupabaseClient();
		void client.auth.getUser().then(({ data }) => {
			if (mounted) setSupaUserEmail(data.user?.email ?? null);
		});
		const { data: sub } = client.auth.onAuthStateChange((_event, session) => {
			if (mounted) setSupaUserEmail(session?.user?.email ?? null);
		});
		return () => {
			mounted = false;
			sub.subscription.unsubscribe();
		};
	}, []);

	const [discordCfg, setDiscordCfg] = useState(() => loadDiscordSettings());
	const [discordStatus, setDiscordStatus] = useState<{
		connected: boolean;
		username?: string;
		error?: string;
	}>({ connected: false });

	useEffect(() => {
		let active = true;
		const refresh = () => {
			void unisono.discord
				.getStatus()
				.then(st => {
					if (active)
						setDiscordStatus({ connected: st.connected, username: st.username, error: st.error });
				})
				.catch(() => {});
		};
		refresh();
		const id = window.setInterval(refresh, 5000);
		return () => {
			active = false;
			window.clearInterval(id);
		};
	}, []);

	const applyDiscordConfig = async (enabled: boolean, clientId: string) => {
		const cleanId = clientId.trim() || DEFAULT_DISCORD_CLIENT_ID;
		setDiscordCfg({ enabled, clientId: cleanId });
		saveDiscordSettings(enabled, cleanId);
		try {
			const st = await unisono.discord.setConfig(enabled, cleanId);
			setDiscordStatus({ connected: st.connected, username: st.username, error: st.error });
		} catch {
			// Ignore
		}
	};
	const [petUrlInput, setPetUrlInput] = useState(petExternalUrl);

	const autoWaveEnabled = usePlayerStore(s => s.autoWaveEnabled);
	const waveMode = usePlayerStore(s => s.waveMode);
	const lyricsMode = usePlayerStore(s => s.lyricsMode);
	const toggleAutoWave = usePlayerStore(s => s.toggleAutoWave);
	const setWaveMode = usePlayerStore(s => s.setWaveMode);
	const setLyricsMode = usePlayerStore(s => s.setLyricsMode);

	useEffect(() => {
		void loadProviders();
	}, []);

	const loadProviders = async () => {
		try {
			const data = await unisono.providers.list();
			setProviders(data);
		} catch (e) {
			console.error('Failed to load providers:', e);
		}
	};

	const handleToggle = async (providerId: string, enabled: boolean) => {
		try {
			await unisono.providers.toggle(providerId, enabled);
			await loadProviders();
		} catch (e) {
			console.error('Failed to toggle provider:', e);
		}
	};

	const handleRefresh = async (providerId: string) => {
		setRefreshing(providerId);
		try {
			await loadProviders();
		} finally {
			setRefreshing(null);
		}
	};

	const getStatusIcon = (status: ProviderInfo['status']) => {
		switch (status) {
			case 'online':
				return <Wifi size={16} className="text-green-500" />;
			case 'degraded':
				return <Wifi size={16} className="text-yellow-500" />;
			case 'offline':
				return <WifiOff size={16} className="text-red-500" />;
		}
	};

	const getStatusLabel = (status: ProviderInfo['status']) => {
		switch (status) {
			case 'online':
				return 'Online';
			case 'degraded':
				return 'Degraded';
			case 'offline':
				return 'Offline';
		}
	};

	const getStatusBadge = (status: ProviderInfo['status']) => {
		switch (status) {
			case 'online':
				return 'bg-green-500/20 text-green-400 border-green-500/30';
			case 'degraded':
				return 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30';
			case 'offline':
				return 'bg-red-500/20 text-red-400 border-red-500/30';
		}
	};

	const visiblePresets =
		selectedFamily === 'Все'
			? THEME_PRESETS
			: THEME_PRESETS.filter(p => p.family === selectedFamily);

	const q = settingsQuery.trim().toLowerCase();
	const showSection = (tab: Exclude<SettingsTab, 'all'>, keywords: string): boolean => {
		if (q.length > 0) {
			return keywords.toLowerCase().includes(q);
		}
		return activeTab === 'all' || activeTab === tab;
	};

	const hasAnyVisible =
		showSection(
			'appearance',
			'темы палитры культовые winamp y2k oled vhs tape frutiger aero архитектура fluent bento neoglass island studio dock внешний вид'
		) ||
		showSection(
			'appearance',
			'анимация открытия импульс сияние обложки спектр винил vinyl пластинка скан cyber лазер кольца sonic неон зерно film grain glow эффекты'
		) ||
		showSection('appearance', 'фокус режим focus mode винил vinyl сцена часы clock караоке') ||
		showSection(
			'appearance',
			'шрифт типографика текст font custom ttf otf woff unisono pixel hand'
		) ||
		showSection(
			'personalization',
			'живые обои wallpaper гифка видео котик пиксель офлайн кибер город синтвейв костёр костер поезд космос сакура synthwave cyber campfire train space sakura блюр яркость'
		) ||
		showSection('personalization', 'питомец pet уни котик собачка зайчик паучок найди меня png') ||
		showSection(
			'playback',
			'плеер авто-волна волна wave текст караоке слова строки воспроизведение эквалайзер eq бас preamp лимитер'
		) ||
		showSection('providers', 'провайдеры youtube soundcloud deezer spotify локальные стриминг') ||
		showSection(
			'integrations',
			'discord rich presence rpc статус облако supabase синхронизация аккаунт'
		);

	const animModeClass =
		startupAnimation === 'none'
			? ''
			: startupAnimation === 'bento-snap'
				? 'unisono-settings-anim--bento'
				: 'unisono-settings-anim--smooth';

	return (
		<div className="flex-1 overflow-y-auto p-6">
			<div key={settingsAnimKey} className={cn('max-w-4xl mx-auto pb-12', animModeClass)}>
				{/* Шапка настроек + поиск + вкладки */}
				<div className={`${CARD_CLS} p-4 mb-6 sticky top-0 z-20`}>
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
						<div>
							<h1 className="text-xl font-bold text-foreground tracking-tight">Настройки</h1>
							<p className="text-xs text-foreground/70">
								Оформление, Focus Mode, обои, питомец, провайдеры и облако
							</p>
						</div>
						<div className="relative w-full sm:w-64">
							<Search
								size={14}
								className="absolute left-3 top-1/2 -translate-y-1/2 text-foreground/60"
							/>
							<input
								type="text"
								value={settingsQuery}
								onChange={e => setSettingsQuery(e.target.value)}
								placeholder="Поиск по настройкам..."
								className="w-full pl-8 pr-8 py-1.5 text-xs rounded-xl bg-background/80 border border-border/80 text-foreground placeholder:text-foreground/50 focus:outline-none focus:border-accent"
							/>
							{settingsQuery && (
								<button
									type="button"
									onClick={() => setSettingsQuery('')}
									className="absolute right-2 top-1/2 -translate-y-1/2 text-foreground/60 hover:text-foreground"
									aria-label="Очистить поиск"
								>
									<X size={13} />
								</button>
							)}
						</div>
					</div>

					<div className="flex items-center gap-1.5 flex-wrap">
						{SETTINGS_TABS.map(({ id, label, Icon }) => {
							const active = q.length === 0 && activeTab === id;
							return (
								<button
									key={id}
									type="button"
									onClick={() => {
										setSettingsQuery('');
										setActiveTab(id);
										setSettingsAnimKey(k => k + 1);
									}}
									className={cn(
										'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all border',
										active
											? 'bg-accent text-accent-foreground border-accent shadow-sm'
											: 'bg-background/70 text-foreground/80 border-border/60 hover:text-foreground hover:bg-muted/80'
									)}
								>
									<Icon size={13} />
									<span>{label}</span>
								</button>
							);
						})}
					</div>
				</div>

				{!hasAnyVisible && (
					<div className={`${CARD_CLS} p-8 text-center`}>
						<p className="text-sm font-medium text-foreground">
							Ничего не найдено по запросу «{settingsQuery}»
						</p>
						<button
							type="button"
							onClick={() => setSettingsQuery('')}
							className="mt-3 px-3 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium"
						>
							Сбросить поиск
						</button>
					</div>
				)}

				<div className="space-y-5">
					{/* === ВНЕШНИЙ ВИД: Темы и архитектуры === */}
					{showSection(
						'appearance',
						'темы палитры архитектура fluent bento neoglass island dock studio внешний вид'
					) && (
						<div className={`${CARD_CLS} p-5`}>
							<div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
								<div className="flex items-center gap-2">
									<Palette size={18} className="text-accent" />
									<h2 className="text-sm font-semibold text-foreground">
										Unisono темы и архитектура
									</h2>
								</div>
								<span className="text-xs text-foreground/70">
									{THEME_PRESETS.length} схем • 6 макетов
								</span>
							</div>
							<p className="text-xs text-foreground/75 mb-4">
								Выбери архитектуру интерфейса (Fluent 2, Bento Modular, Neo-Glass, Dynamic Island,
								Floating Dock или Studio Deck) и любую из {THEME_PRESETS.length} цветовых палитр
							</p>

							<div
								data-layout-picker
								className="mb-4 p-3.5 rounded-xl bg-background/75 border border-border/70"
							>
								<div className="text-xs font-semibold text-foreground mb-2">
									Архитектура интерфейса
								</div>
								<div className="flex items-center gap-1.5 flex-wrap">
									{(
										[
											{ id: 'auto', label: 'Авто (по теме)' },
											{ id: 'fluent', label: 'Fluent 2' },
											{ id: 'bento', label: 'Bento Modular' },
											{ id: 'neoglass', label: 'Neo-Glass' },
											{ id: 'island', label: 'Dynamic Island' },
											{ id: 'dock', label: 'Floating Dock' },
											{ id: 'studio', label: 'Studio Deck' },
										] as Array<{ id: LayoutOverride; label: string }>
									).map(opt => {
										const active = layoutOverride === opt.id;
										return (
											<button
												key={opt.id}
												type="button"
												onClick={() => setLayoutOverride(opt.id)}
												className={cn(
													'px-3 py-1.5 rounded-lg text-xs transition-all border',
													active
														? 'bg-accent text-accent-foreground border-accent font-medium shadow-sm'
														: 'bg-card/80 text-foreground/80 border-border/60 hover:text-foreground hover:bg-muted'
												)}
											>
												{opt.label}
											</button>
										);
									})}
								</div>
							</div>

							<div className="flex items-center gap-1.5 flex-wrap mb-4">
								{FAMILY_FILTERS.map(fam => {
									const count =
										fam === 'Все'
											? THEME_PRESETS.length
											: THEME_PRESETS.filter(p => p.family === fam).length;
									const isSelected = selectedFamily === fam;
									return (
										<button
											key={fam}
											onClick={() => setSelectedFamily(fam)}
											className={cn(
												'px-3 py-1 rounded-full text-xs transition-all border',
												isSelected
													? 'bg-accent text-accent-foreground border-accent font-medium'
													: 'bg-background/70 text-foreground/80 border-border/60 hover:text-foreground'
											)}
										>
											{fam} ({count})
										</button>
									);
								})}
							</div>

							<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[460px] overflow-y-auto pr-1">
								{visiblePresets.map(preset => {
									const active = themePreset === preset.id;
									const swatches = [
										preset.palette.main,
										preset.palette.sidebar,
										preset.palette.card,
										preset.palette.accent,
									];
									return (
										<button
											key={preset.id}
											onClick={() => setThemePreset(preset.id)}
											className={cn(
												'rounded-xl border p-3 text-left transition-all hover:scale-[1.01] relative flex flex-col justify-between',
												active
													? 'border-accent bg-accent/20 shadow-sm'
													: 'border-border/70 bg-background/75 hover:border-foreground/40'
											)}
										>
											<div>
												<div className="flex items-center justify-between gap-2 mb-2">
													<div className="flex items-center gap-1.5">
														{swatches.map((hex, i) => (
															<span
																key={i}
																className="w-3.5 h-3.5 rounded-full border border-black/25 shadow-inner"
																style={{ backgroundColor: hex }}
															/>
														))}
													</div>
													<div className="flex items-center gap-1.5">
														<span className="text-[10px] px-1.5 py-0.5 rounded bg-muted/90 text-foreground/80">
															{LAYOUT_MODE_META[preset.layoutMode].label}
														</span>
														{active && (
															<span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-accent text-accent-foreground">
																<Check size={10} />
															</span>
														)}
													</div>
												</div>
												<div className="font-semibold text-sm text-foreground">{preset.label}</div>
												<div className="text-xs text-foreground/75 mt-1 leading-snug">
													{preset.description}
												</div>
											</div>
										</button>
									);
								})}
							</div>
						</div>
					)}

					{/* === ВНЕШНИЙ ВИД: Стиль Focus Mode === */}
					{showSection(
						'appearance',
						'фокус режим focus mode винил vinyl сцена часы clock караоке клип mv видео постер editorial спектр кинетика'
					) && (
						<div className={`${CARD_CLS} p-5`}>
							<div className="flex items-center gap-2 mb-1">
								<Maximize2 size={18} className="text-accent" />
								<h2 className="text-sm font-semibold text-foreground">
									Стиль режима фокуса (Focus Mode)
								</h2>
							</div>
							<p className="text-xs text-foreground/75 mb-4">
								Оформление полноэкранного плеера — также можно переключать на лету в самом Focus
								Mode
							</p>

							<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
								{(Object.keys(FOCUS_STYLE_META) as FocusStyleMode[]).map(mode => {
									const meta = FOCUS_STYLE_META[mode];
									const active = focusStyle === mode;
									return (
										<button
											key={mode}
											type="button"
											onClick={() => setFocusStyle(mode)}
											className={cn(
												'rounded-xl border p-3 text-left transition-all',
												active
													? 'border-accent bg-accent/20 shadow-sm'
													: 'border-border/70 bg-background/75 hover:border-foreground/40'
											)}
										>
											<div className="text-xs font-semibold text-foreground">{meta.label}</div>
											<div className="text-[11px] text-foreground/75 mt-1 leading-snug">
												{meta.description}
											</div>
										</button>
									);
								})}
							</div>
						</div>
					)}

					{/* === ВНЕШНИЙ ВИД: Анимации и визуальные эффекты === */}
					{showSection(
						'appearance',
						'анимация открытия импульс сияние обложки спектр винил vinyl пластинка скан cyber лазер кольца sonic неон зерно film grain glow эффекты'
					) && (
						<div className={`${CARD_CLS} p-5`}>
							<div className="flex items-center justify-between gap-2 mb-1">
								<h2 className="text-sm font-semibold text-foreground">
									Анимация открытия и визуальные эффекты
								</h2>
								<button
									type="button"
									onClick={() => triggerStartupReplay(startupAnimation)}
									className="px-3 py-1 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:opacity-90 transition-opacity"
								>
									Тест анимации
								</button>
							</div>
							<p className="text-xs text-foreground/75 mb-3">
								Эффект появления, сворачивания и закрытия окна Unisono, плёночное зерно и неоновая
								подсветка границ
							</p>

							<div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mb-4">
								{(Object.keys(STARTUP_ANIMATION_META) as StartupAnimationMode[]).map(mode => {
									const meta = STARTUP_ANIMATION_META[mode];
									const active = startupAnimation === mode;
									return (
										<button
											key={mode}
											type="button"
											onClick={() => {
												setStartupAnimation(mode);
												if (mode !== 'none') triggerStartupReplay(mode);
											}}
											className={cn(
												'rounded-xl border p-3 text-left transition-all',
												active
													? 'border-accent bg-accent/20'
													: 'border-border/70 bg-background/75 hover:border-foreground/40'
											)}
										>
											<div className="text-xs font-semibold text-foreground truncate">
												{meta.label}
											</div>
											<div className="text-[11px] text-foreground/75 line-clamp-2 mt-0.5">
												{meta.description}
											</div>
										</button>
									);
								})}
							</div>

							<div className="mb-4 pt-3 border-t border-border/70">
								<div className="text-xs font-semibold text-foreground mb-2">
									Плавность и микро-анимации интерфейса (таблетка вкладок)
								</div>
								<div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
									{(Object.keys(UI_ANIMATION_META) as UiAnimationPreset[]).map(preset => {
										const meta = UI_ANIMATION_META[preset];
										const active = uiAnimation === preset;
										return (
											<button
												key={preset}
												type="button"
												onClick={() => setUiAnimation(preset)}
												className={cn(
													'rounded-xl border p-2.5 text-left transition-all',
													active
														? 'border-accent bg-accent/20'
														: 'border-border/70 bg-background/75 hover:border-foreground/40'
												)}
											>
												<div className="text-xs font-semibold text-foreground">{meta.label}</div>
												<div className="text-[11px] text-foreground/70 mt-0.5 leading-snug">
													{meta.description}
												</div>
											</button>
										);
									})}
								</div>
							</div>

							<div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-border/70">
								<div className="space-y-1.5 rounded-xl bg-background/75 border border-border/70 px-3.5 py-2.5">
									<div className="flex items-center justify-between text-xs">
										<span className="text-foreground font-medium">
											Плёночное зерно (Film Grain)
										</span>
										<span className="text-foreground/75 font-mono">{filmGrain}%</span>
									</div>
									<input
										type="range"
										min={0}
										max={100}
										step={5}
										value={filmGrain}
										onChange={e => setFilmGrain(Number(e.target.value))}
										className="w-full accent-[rgb(var(--accent))]"
									/>
								</div>

								<div className="flex items-center justify-between gap-3 rounded-xl bg-background/75 border border-border/70 px-3.5 py-2.5">
									<div>
										<div className="text-xs font-semibold text-foreground">Ambient Border Glow</div>
										<div className="text-[11px] text-foreground/75">
											Неоновая обводка по краям окна
										</div>
									</div>
									<button
										type="button"
										onClick={() => setAmbientBorderGlow(!ambientBorderGlow)}
										className={cn(
											'px-3 py-1 rounded-full text-xs font-medium transition-colors',
											ambientBorderGlow
												? 'bg-accent text-accent-foreground'
												: 'bg-muted text-foreground/75'
										)}
									>
										{ambientBorderGlow ? 'Вкл' : 'Выкл'}
									</button>
								</div>
							</div>
						</div>
					)}

					{/* === ОБОИ И ПИТОМЕЦ: Живые обои === */}
					{showSection(
						'appearance',
						'шрифт типографика текст font custom ttf otf woff unisono pixel hand'
					) && (
						<section className="unisono-settings-card rounded-2xl border border-border/60 bg-card/70 p-4 sm:p-5 space-y-4">
							<div className="flex items-center justify-between gap-2 flex-wrap">
								<div className="flex items-center gap-2">
									<Type size={16} className="text-accent" />
									<h2 className="text-sm font-semibold text-foreground">Типографика и шрифт</h2>
								</div>
								<span className="text-[11px] text-foreground/60">
									Активен: {FONT_FAMILY_META[fontFamily]?.label ?? fontFamily}
								</span>
							</div>

							<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
								{(Object.keys(FONT_FAMILY_META) as FontFamilyMode[]).map(id => {
									const meta = FONT_FAMILY_META[id];
									const active = fontFamily === id;
									return (
										<button
											key={id}
											type="button"
											onClick={() => setFontFamily(id)}
											className={cn(
												'text-left rounded-xl border p-3 transition-all',
												active
													? 'border-accent bg-accent/15 shadow-sm'
													: 'border-border/60 bg-background/50 hover:bg-background/80'
											)}
										>
											<div
												className="text-sm font-semibold text-foreground truncate"
												style={{ fontFamily: meta.stack }}
											>
												{meta.label}
											</div>
											<div className="text-[11px] text-foreground/65 mt-0.5 line-clamp-2">
												{meta.description}
											</div>
										</button>
									);
								})}
							</div>

							{fontFamily === 'custom' && (
								<div className="rounded-xl border border-border/60 bg-background/50 p-3.5 space-y-3">
									<div className="space-y-1.5">
										<label className="text-xs font-medium text-foreground block">
											Название установленного шрифта в Windows
										</label>
										<div className="flex items-center gap-2">
											<input
												type="text"
												value={customFontInput}
												onChange={e => setCustomFontInput(e.target.value)}
												onKeyDown={e => {
													if (e.key === 'Enter') setCustomFont(customFontInput);
												}}
												placeholder="Например: Montserrat, Inter, Comfortaa..."
												className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-background/80 border border-border/80 text-foreground placeholder:text-foreground/45 focus:outline-none focus:border-accent"
											/>
											<button
												type="button"
												onClick={() => setCustomFont(customFontInput)}
												className="px-3 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:opacity-90 transition-opacity"
											>
												Применить
											</button>
										</div>
										<div className="flex items-center gap-1.5 flex-wrap pt-1">
											{['Montserrat', 'Inter', 'Comfortaa', 'Cascadia Code', 'Georgia'].map(
												name => (
													<button
														key={name}
														type="button"
														onClick={() => {
															setCustomFontInput(name);
															setCustomFont(name);
														}}
														className="px-2 py-0.5 rounded-md text-[11px] bg-muted/60 hover:bg-muted text-foreground/80 border border-border/50 transition-colors"
													>
														{name}
													</button>
												)
											)}
										</div>
									</div>

									<div className="pt-2 border-t border-border/50 flex items-center justify-between gap-2 flex-wrap">
										<div className="flex items-center gap-2 flex-wrap">
											<label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent/20 border border-accent/45 hover:bg-accent/30 text-xs font-medium text-foreground cursor-pointer transition-colors">
												<Upload size={13} />
												<span>Загрузить файл (.ttf / .otf / .woff2)</span>
												<input
													type="file"
													accept=".ttf,.otf,.woff,.woff2"
													onChange={handleCustomFontFileUpload}
													className="hidden"
												/>
											</label>
											{customFontFileName && (
												<span className="text-xs text-foreground/75 truncate max-w-[220px]">
													Файл: <strong className="text-foreground">{customFontFileName}</strong>
												</span>
											)}
										</div>
										{customFontFileName && (
											<button
												type="button"
												onClick={clearCustomFontFile}
												className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs text-foreground/75 hover:text-foreground bg-background/70 border border-border/60 transition-colors"
											>
												<RotateCcw size={12} />
												<span>Сбросить файл</span>
											</button>
										)}
									</div>

									{fontUploadError && <p className="text-xs text-rose-400">{fontUploadError}</p>}
								</div>
							)}

							<div className="rounded-xl border border-border/50 bg-background/40 px-3.5 py-2.5">
								<div className="text-[10px] uppercase tracking-wider text-foreground/50 mb-1">
									Предпросмотр
								</div>
								<div className="text-sm font-semibold text-foreground">
									Съешь же ещё этих мягких французских булок — Unisono 01:42 / 03:34
								</div>
							</div>
						</section>
					)}

					{showSection(
						'personalization',
						'живые обои wallpaper гифка видео котик пиксель офлайн кибер город синтвейв костёр костер поезд космос сакура synthwave cyber campfire train space sakura блюр яркость'
					) && (
						<div className={`${CARD_CLS} p-5`}>
							<div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
								<div className="flex items-center gap-2">
									<ImageIcon size={18} className="text-accent" />
									<h2 className="text-sm font-semibold text-foreground">Живые обои</h2>
								</div>
								<span className="text-xs text-foreground/70">
									8 сцен • Офлайн • Пиксель-арт • GIF / MP4
								</span>
							</div>
							<p className="text-xs text-foreground/75 mb-4">
								8 встроенных 100% офлайн пиксель-арт сцен без нагрузки на сеть или любая гифка/видео
							</p>

							<div className="mb-3">
								<div className="flex items-center justify-between mb-2">
									<span className="text-[11px] font-semibold uppercase tracking-wider text-foreground/65">
										Офлайн • Пиксель-арт ({PIXEL_WALLPAPER_PRESETS.length})
									</span>
									<span className="text-[11px] text-foreground/55">100% без интернета</span>
								</div>
								<div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
									{PIXEL_WALLPAPER_PRESETS.map(preset => (
										<button
											key={preset.id}
											type="button"
											onClick={() => setWpMode(preset.id)}
											title={preset.description}
											className={cn(
												'rounded-xl border p-2.5 text-left transition-all',
												wpMode === preset.id
													? 'border-accent bg-accent/20 shadow-sm'
													: 'border-border/70 bg-background/75 hover:border-foreground/40'
											)}
										>
											<div className="text-xs font-semibold text-foreground truncate">
												{preset.title}
											</div>
											<div className="text-[11px] text-foreground/70 truncate mt-0.5">
												{preset.sub}
											</div>
											<div className="text-[10px] text-foreground/55 line-clamp-2 mt-1 leading-snug">
												{preset.description}
											</div>
										</button>
									))}
								</div>
							</div>

							<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4 pt-3 border-t border-border/50">
								{(
									[
										{ id: 'album', title: 'Обложка трека', sub: 'Динамический фон' },
										{ id: 'custom-url', title: 'По ссылке', sub: 'GIF / WebP / MP4' },
										{
											id: 'custom-file',
											title: 'Файл с ПК',
											sub: wpFileName || 'Загрузить GIF/MP4',
										},
										{ id: 'off', title: 'Выкл', sub: 'Чистый градиент темы' },
									] as Array<{ id: WallpaperMode; title: string; sub: string }>
								).map(item => (
									<button
										key={item.id}
										type="button"
										onClick={() => setWpMode(item.id)}
										className={cn(
											'rounded-xl border p-2.5 text-left transition-all',
											wpMode === item.id
												? 'border-accent bg-accent/20'
												: 'border-border/70 bg-background/75 hover:border-foreground/40'
										)}
									>
										<div className="text-xs font-semibold text-foreground truncate">
											{item.title}
										</div>
										<div className="text-[11px] text-foreground/75 truncate mt-0.5">{item.sub}</div>
									</button>
								))}
							</div>

							{wpMode === 'custom-url' && (
								<div className="flex gap-2 mb-4">
									<div className="relative flex-1">
										<Link2
											size={14}
											className="absolute left-3 top-1/2 -translate-y-1/2 text-foreground/60"
										/>
										<input
											type="url"
											value={wpUrlInput}
											onChange={e => setWpUrlInput(e.target.value)}
											placeholder="Прямая ссылка на .gif, .webp, .mp4 или .webm..."
											className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-background/85 border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-accent"
										/>
									</div>
									<button
										onClick={() => setWpUrl(wpUrlInput)}
										className="px-3 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:opacity-90 transition-opacity"
									>
										Применить
									</button>
								</div>
							)}

							{wpMode === 'custom-file' && (
								<div className="mb-4">
									<label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-accent text-accent-foreground text-xs font-medium cursor-pointer hover:opacity-90 transition-opacity">
										<Upload size={14} />
										<span>
											{wpFileName ? `Заменить (${wpFileName})` : 'Выбрать GIF / MP4 / WebM'}
										</span>
										<input
											type="file"
											accept="image/gif,image/webp,image/png,image/jpeg,video/mp4,video/webm"
											className="hidden"
											onChange={e => {
												const f = e.target.files?.[0];
												if (f) void setWpFile(f);
											}}
										/>
									</label>
								</div>
							)}

							{wpMode !== 'off' && (
								<div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-3.5 rounded-xl bg-background/75 border border-border/70">
									<div>
										<div className="flex justify-between text-[11px] text-foreground/80 mb-1">
											<span>Прозрачность</span>
											<span className="font-mono">{Math.round(wpOpacity * 100)}%</span>
										</div>
										<input
											type="range"
											min={0.1}
											max={1}
											step={0.05}
											value={wpOpacity}
											onChange={e => setWpOpacity(parseFloat(e.target.value))}
											className="w-full accent-[rgb(var(--accent))]"
										/>
									</div>
									<div>
										<div className="flex justify-between text-[11px] text-foreground/80 mb-1">
											<span>Яркость</span>
											<span className="font-mono">{Math.round(wpBrightness * 100)}%</span>
										</div>
										<input
											type="range"
											min={0.2}
											max={1}
											step={0.05}
											value={wpBrightness}
											onChange={e => setWpBrightness(parseFloat(e.target.value))}
											className="w-full accent-[rgb(var(--accent))]"
										/>
									</div>
									<div>
										<div className="flex justify-between text-[11px] text-foreground/80 mb-1">
											<span>Блюр</span>
											<span className="font-mono">{wpBlur}px</span>
										</div>
										<input
											type="range"
											min={0}
											max={32}
											step={1}
											value={wpBlur}
											onChange={e => setWpBlur(parseInt(e.target.value, 10))}
											className="w-full accent-[rgb(var(--accent))]"
										/>
									</div>
									<label className="sm:col-span-3 flex items-center gap-2 text-xs text-foreground/85 cursor-pointer">
										<input
											type="checkbox"
											checked={wpPixelated}
											onChange={e => setWpPixelated(e.target.checked)}
											className="rounded accent-[rgb(var(--accent))]"
										/>
										<span>Чёткие пиксели (Pixel Art режим без мыла)</span>
									</label>
								</div>
							)}
						</div>
					)}

					{/* === ОБОИ И ПИТОМЕЦ: Пиксельный питомец === */}
					{showSection(
						'personalization',
						'питомец pet уни котик собачка зайчик паучок найди меня png'
					) && (
						<div className={`${CARD_CLS} p-5 min-w-0 max-w-full`}>
							<div className="flex items-center justify-between gap-2 mb-1">
								<div className="flex items-center gap-2 min-w-0">
									<Sparkles size={18} className="text-accent shrink-0" />
									<h2 className="text-sm font-semibold text-foreground">Пиксельный питомец</h2>
								</div>
								<button
									type="button"
									onClick={() => setPetEnabled(!petEnabled)}
									className={cn(
										'px-3 py-1 rounded-full text-xs font-medium transition-colors',
										petEnabled ? 'bg-accent text-accent-foreground' : 'bg-muted text-foreground/75'
									)}
								>
									{petEnabled ? 'Включён' : 'Выключен'}
								</button>
							</div>
							<p className="text-xs text-foreground/75 mb-4">
								Реагирует на музыку, ставит лайки по двойному клику и играет в «Найди меня» в дымке
							</p>

							<div className="flex flex-wrap gap-2 mb-3">
								<button
									type="button"
									onClick={() => setPetSelectionMode('auto')}
									className={cn(
										'px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors',
										petSelectionMode === 'auto'
											? 'border-accent bg-accent/20 text-foreground'
											: 'border-border/70 bg-background/75 text-foreground/80 hover:text-foreground'
									)}
								>
									Авто по стилю музыки (1 раз по вкусу)
								</button>
								{petSelectionMode === 'auto' && (
									<button
										type="button"
										onClick={() => rerollPetAutoSpecies()}
										className="px-3 py-1.5 rounded-xl text-xs font-medium border border-border/70 bg-background/75 text-foreground/85 hover:text-foreground hover:border-accent/50 transition-colors"
										title="Пересчитать питомца по твоей актуальной истории прослушиваний"
									>
										Перевыбрать по вкусу
									</button>
								)}
								<button
									type="button"
									onClick={() => setPetSelectionMode('manual')}
									className={cn(
										'px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors',
										petSelectionMode === 'manual'
											? 'border-accent bg-accent/20 text-foreground'
											: 'border-border/70 bg-background/75 text-foreground/80 hover:text-foreground'
									)}
								>
									Выбрать вручную
								</button>
							</div>

							<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
								{(
									[
										{ id: 'uni', label: 'Уни' },
										{ id: 'cat', label: 'Котик' },
										{ id: 'amur', label: 'Амурчек' },
										{ id: 'knopa', label: 'Кнопка' },
										{ id: 'bunny', label: 'Зайчик' },
										{ id: 'dog', label: 'Собачка' },
										{ id: 'spider', label: 'Паучок' },
										{ id: 'custom', label: petPngName ? `PNG (${petPngName})` : 'Свой PNG' },
									] as Array<{ id: PetSpecies; label: string }>
								).map(item => (
									<button
										key={item.id}
										type="button"
										onClick={() => {
											if (petSelectionMode === 'auto' && item.id !== 'custom') {
												setPetSelectionMode('manual');
											}
											setPetSpecies(item.id);
										}}
										className={cn(
											'rounded-xl border px-2.5 py-2 text-xs font-medium truncate transition-colors',
											(petSelectionMode === 'manual' && petSpecies === item.id) ||
												(petSelectionMode === 'auto' && petResolved === item.id)
												? 'border-accent bg-accent/20 text-foreground'
												: 'border-border/70 bg-background/75 text-foreground/80 hover:text-foreground'
										)}
									>
										{item.label}
									</button>
								))}
							</div>

							<div className="flex flex-wrap items-center gap-3 mb-4">
								<label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-background/80 border border-border/70 hover:bg-muted text-xs font-medium text-foreground cursor-pointer transition-colors">
									<Upload size={14} />
									<span>Загрузить свой пиксельный PNG</span>
									<input
										type="file"
										accept="image/png,image/webp,image/gif"
										className="hidden"
										onChange={e => {
											const f = e.target.files?.[0];
											if (f) {
												void setPetCustomPng(f);
												setPetUrlInput('');
											}
											e.target.value = '';
										}}
									/>
								</label>

								<button
									type="button"
									onClick={() => triggerPetHide()}
									className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent/20 border border-accent/45 text-xs font-medium text-foreground hover:bg-accent/30 transition-colors"
								>
									<Gamepad2 size={14} className="text-accent" />
									<span>Спрятать сейчас («Найди меня»)</span>
								</button>

								<button
									type="button"
									onClick={reopenPetFirstLaunch}
									className="text-xs text-foreground/75 hover:text-foreground underline"
								>
									Показать приветствие на Главной
								</button>
							</div>

							<div className="flex flex-wrap items-center gap-2 mb-4">
								{petPngUrl && (
									<div className="w-9 h-9 rounded-lg border border-border/70 bg-background/80 flex items-center justify-center overflow-hidden shrink-0">
										<img
											src={petPngUrl}
											alt="Custom pet"
											referrerPolicy="no-referrer"
											className="w-8 h-8 object-contain"
											style={{ imageRendering: 'pixelated' }}
										/>
									</div>
								)}
								<input
									type="url"
									value={petUrlInput}
									onChange={e => setPetUrlInput(e.target.value)}
									onKeyDown={e => {
										if (e.key === 'Enter' && petUrlInput.trim()) {
											setPetCustomPngUrl(petUrlInput);
										}
									}}
									placeholder="https://... (прямая ссылка на PNG / GIF / WebP)"
									className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg bg-background/85 border border-border/70 text-xs text-foreground placeholder:text-foreground/50 focus:outline-none focus:border-accent"
								/>
								<button
									type="button"
									onClick={() => setPetCustomPngUrl(petUrlInput)}
									className="px-3 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:opacity-90 transition-opacity"
								>
									Применить
								</button>
							</div>

							<div className="flex flex-wrap gap-4 text-xs text-foreground/85">
								<label className="flex items-center gap-2 cursor-pointer">
									<input
										type="checkbox"
										checked={petHideSeek}
										onChange={e => setPetHideSeek(e.target.checked)}
										className="rounded accent-[rgb(var(--accent))]"
									/>
									<span>Включить игру «Найди меня»</span>
								</label>
								<label className="flex items-center gap-2 cursor-pointer">
									<input
										type="checkbox"
										checked={petAutoHide}
										onChange={e => setPetAutoHide(e.target.checked)}
										className="rounded accent-[rgb(var(--accent))]"
									/>
									<span>Прятаться в дымке при долгой активности окна</span>
								</label>
							</div>

							{/* Прокачка питомца за часы прослушивания */}
							<div className="mt-4 pt-4 border-t border-border/50 space-y-3">
								<div className="flex items-center justify-between gap-2 flex-wrap">
									<div>
										<span className="text-xs font-semibold text-foreground">
											Прокачка питомца: Уровень {petLevelInfo.level} — {petLevelInfo.title}
										</span>
										<p className="text-[11px] text-foreground/65">
											Наслушано {totalListenedMinutes} мин
											{petLevelInfo.nextMinMinutes !== null
												? ` • до следующего уровня: ${Math.max(0, petLevelInfo.nextMinMinutes - totalListenedMinutes)} мин`
												: ' • Максимальный уровень!'}
										</p>
									</div>
									<span className="text-xs font-mono font-bold text-accent">
										{petLevelInfo.progressPct}%
									</span>
								</div>
								<div className="h-2 rounded-full bg-background/80 overflow-hidden border border-border/50">
									<div
										className="h-full bg-accent rounded-full transition-all duration-300"
										style={{ width: `${petLevelInfo.progressPct}%` }}
									/>
								</div>
								<div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
									{PET_LEVEL_TIERS.map(tier => {
										const unlocked = petLevelInfo.unlockedAccessories.includes(tier.accessory);
										const active = petAccessory === tier.accessory;
										return (
											<button
												key={tier.accessory}
												type="button"
												disabled={!unlocked}
												onClick={() => setPetAccessory(tier.accessory)}
												title={
													unlocked
														? tier.accessoryLabel
														: `Откроется на ${tier.minMinutes} мин прослушивания`
												}
												className={cn(
													'rounded-xl border px-2.5 py-2 text-left transition-all',
													active
														? 'border-accent bg-accent/20 text-foreground'
														: unlocked
															? 'border-border/70 bg-background/75 text-foreground/85 hover:border-foreground/40'
															: 'border-border/40 bg-background/40 text-foreground/40 cursor-not-allowed'
												)}
											>
												<div className="text-[10px] font-mono text-accent">Ур. {tier.level}</div>
												<div className="text-[11px] font-semibold truncate">
													{tier.accessoryLabel}
												</div>
												{!unlocked && (
													<div className="text-[9px] text-foreground/45 mt-0.5">
														{tier.minMinutes} мин
													</div>
												)}
											</button>
										);
									})}
								</div>
							</div>
						</div>
					)}

					{/* === ПЛЕЕР: Авто-волна и текст === */}
					{showSection(
						'playback',
						'плеер авто-волна волна wave текст караоке слова строки воспроизведение эквалайзер eq autoeq наушники бас preamp лимитер pitch tempo скорость тональность высота'
					) && (
						<div className={`${CARD_CLS} p-5`}>
							<h2 className="text-sm font-semibold text-foreground mb-3">Настройки плеера</h2>

							<div className="flex items-start gap-3 p-3.5 bg-background/75 border border-border/70 rounded-xl mb-4">
								<div className="flex-1">
									<span className="text-sm font-medium text-foreground block mb-1">
										Умная авто-волна
									</span>
									<p className="text-xs text-foreground/75">
										Подбирает похожие треки по окончании очереди с учётом лайков, дизлайков и скипов
									</p>
									{autoWaveEnabled && (
										<div className="flex gap-2 mt-3">
											{(['balanced', 'familiar', 'discovery'] as WaveMode[]).map(mode => (
												<button
													key={mode}
													onClick={() => setWaveMode(mode)}
													className={cn(
														'px-3 py-1 rounded-lg transition-all text-xs border',
														waveMode === mode
															? 'bg-accent text-accent-foreground border-accent font-medium'
															: 'bg-card/80 text-foreground/80 border-border/60 hover:text-foreground'
													)}
												>
													{mode === 'balanced' && 'Баланс'}
													{mode === 'familiar' && 'Любимое'}
													{mode === 'discovery' && 'Открытия'}
												</button>
											))}
										</div>
									)}
								</div>
								<label className="relative inline-flex items-center cursor-pointer">
									<input
										type="checkbox"
										checked={autoWaveEnabled}
										onChange={toggleAutoWave}
										className="sr-only peer"
									/>
									<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
								</label>
							</div>

							<div>
								<span className="text-sm font-medium text-foreground block mb-2">
									Режим текста по умолчанию
								</span>
								<div className="flex gap-2">
									{(['word', 'line', 'off'] as LyricsMode[]).map(mode => (
										<button
											key={mode}
											onClick={() => setLyricsMode(mode)}
											className={cn(
												'px-3 py-1.5 rounded-lg transition-all text-xs border',
												lyricsMode === mode
													? 'bg-accent text-accent-foreground border-accent font-medium'
													: 'bg-background/75 text-foreground/80 border-border/70 hover:text-foreground'
											)}
										>
											{mode === 'word' && 'По словам'}
											{mode === 'line' && 'По строкам'}
											{mode === 'off' && 'Выкл'}
										</button>
									))}
								</div>
							</div>

							<div className="mt-5 pt-5 border-t border-border/50">
								<EqualizerPanel />
							</div>
						</div>
					)}

					{/* === ПЛЕЕР: Чёрный список (Скрытые артисты и треки) === */}
					{showSection(
						'playback',
						'блэклист blacklist чёрный список черный список скрытые скрыть артисты треки игнор рекомендации волна'
					) && (
						<div className={`${CARD_CLS} p-5`}>
							<BlacklistSettingsCard />
						</div>
					)}

					{/* === ПЛЕЕР: Профили настроек === */}
					{showSection(
						'playback',
						'профили настроек пресеты игры ночь работа аудиофил производительность eco тема эквалайзер громкость'
					) && (
						<div className={`${CARD_CLS} p-5`}>
							<ProfilesSettingsCard />
						</div>
					)}

					{/* === ПЛЕЕР: Геймерский оверлей, кроссфейд, приватный режим и импорт === */}
					{showSection(
						'playback',
						'потоковая загрузка streaming range чанки кэш геймерский оверлей game overlay click-through игры alt+shift+o кроссфейд crossfade ghost mode приватный режим буфер обмена перехват ссылок импорт плейлист spotify youtube soundcloud taskbar панель задач трей tray tray-only сворачивать фон 0% gpu запуск в трее автозапуск windows старт'
					) && (
						<div className={`${CARD_CLS} p-5 space-y-4`}>
							<div className="flex items-center justify-between gap-2 flex-wrap">
								<div className="flex items-center gap-2">
									<Monitor size={18} className="text-accent" />
									<div>
										<h2 className="text-sm font-semibold text-foreground">
											Гейминг, оверлей и умные фичи
										</h2>
										<p className="text-xs text-foreground/70">
											Click-Through оверлей поверх игр, кроссфейд, приватная сессия и импорт ссылок
										</p>
									</div>
								</div>
								<span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-background/80 border border-border/70 text-foreground/75">
									Alt+Shift+O
								</span>
							</div>

							{/* Gaming Overlay */}
							<div className="p-3.5 rounded-xl bg-background/75 border border-border/70 space-y-3">
								<div className="flex items-start justify-between gap-3">
									<div>
										<span className="text-sm font-medium text-foreground block">
											Геймерский оверлей (Click-Through)
										</span>
										<p className="text-xs text-foreground/70">
											Показывает тост смены трека поверх окон и игр в Borderless-режиме, не
											перехватывает клики и фокус
										</p>
									</div>
									<label className="relative inline-flex items-center cursor-pointer shrink-0">
										<input
											type="checkbox"
											checked={gameOverlayEnabled}
											onChange={e => setGameOverlayEnabled(e.target.checked)}
											className="sr-only peer"
										/>
										<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
									</label>
								</div>

								<div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
									<div>
										<span className="text-[11px] text-foreground/75 block mb-1.5">Угол экрана</span>
										<div className="grid grid-cols-2 gap-1.5">
											{(
												[
													{ id: 'top-left', label: 'Сверху слева' },
													{ id: 'top-right', label: 'Сверху справа' },
													{ id: 'bottom-left', label: 'Снизу слева' },
													{ id: 'bottom-right', label: 'Снизу справа' },
												] as Array<{ id: GameOverlayPosition; label: string }>
											).map(pos => (
												<button
													key={pos.id}
													type="button"
													onClick={() => setGameOverlayPosition(pos.id)}
													className={cn(
														'px-2.5 py-1.5 rounded-lg text-[11px] border transition-colors text-left',
														gameOverlayPosition === pos.id
															? 'border-accent bg-accent/20 text-foreground font-medium'
															: 'border-border/70 bg-card/70 text-foreground/75 hover:text-foreground'
													)}
												>
													{pos.label}
												</button>
											))}
										</div>
									</div>

									<div className="flex flex-col justify-between gap-2">
										<div>
											<div className="flex justify-between text-[11px] text-foreground/75 mb-1">
												<span>Время показа</span>
												<span className="font-mono">{gameOverlayDurationSec} сек</span>
											</div>
											<input
												type="range"
												min={2}
												max={6}
												step={1}
												value={gameOverlayDurationSec}
												onChange={e => setGameOverlayDurationSec(parseInt(e.target.value, 10))}
												className="w-full accent-[rgb(var(--accent))]"
											/>
										</div>
										<button
											type="button"
											onClick={handleTestGameOverlay}
											className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent/20 border border-accent/45 hover:bg-accent/30 text-xs font-medium text-foreground transition-colors"
										>
											<Play size={12} fill="currentColor" className="text-accent" />
											<span>Тест оверлея</span>
										</button>
									</div>
								</div>
							</div>

							{/* Crossfade */}
							<div className="p-3.5 rounded-xl bg-background/75 border border-border/70">
								<div className="flex items-center justify-between text-sm font-medium text-foreground mb-1">
									<span>Кроссфейд треков</span>
									<span className="text-xs font-mono text-accent">
										{crossfadeSeconds === 0 ? 'Выкл' : `${crossfadeSeconds} сек`}
									</span>
								</div>
								<p className="text-xs text-foreground/70 mb-2.5">
									Плавное затухание в конце трека и мягкий вход следующего (0–12 сек)
								</p>
								<input
									type="range"
									min={0}
									max={12}
									step={1}
									value={crossfadeSeconds}
									onChange={e => setCrossfadeSeconds(parseInt(e.target.value, 10))}
									className="w-full accent-[rgb(var(--accent))]"
								/>
							</div>

							{/* Ghost Mode + Clipboard Interceptor */}
							<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
								<div className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-background/75 border border-border/70">
									<div className="min-w-0">
										<div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
											<Ghost size={14} className="text-accent shrink-0" />
											<span>Приватная сессия</span>
										</div>
										<p className="text-xs text-foreground/70 mt-0.5">
											Скрывает статус в Discord RPC и не записывает вкусы в Авто-волну
										</p>
									</div>
									<label className="relative inline-flex items-center cursor-pointer shrink-0">
										<input
											type="checkbox"
											checked={ghostMode}
											onChange={e => setGhostMode(e.target.checked)}
											className="sr-only peer"
										/>
										<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
									</label>
								</div>

								<div className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-background/75 border border-border/70">
									<div className="min-w-0">
										<div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
											<Clipboard size={14} className="text-accent shrink-0" />
											<span>Перехват ссылок</span>
										</div>
										<p className="text-xs text-foreground/70 mt-0.5">
											При возврате в окно предлагает включить или импортировать ссылку из буфера
										</p>
									</div>
									<label className="relative inline-flex items-center cursor-pointer shrink-0">
										<input
											type="checkbox"
											checked={clipboardWatchEnabled}
											onChange={e => setClipboardWatchEnabled(e.target.checked)}
											className="sr-only peer"
										/>
										<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
									</label>
								</div>

								<div className="sm:col-span-2 flex items-start justify-between gap-3 p-3.5 rounded-xl bg-background/75 border border-border/70">
									<div className="min-w-0">
										<div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
											<Sparkles size={14} className="text-accent shrink-0" />
											<span>Жесты по краям экрана (Edge Controls)</span>
										</div>
										<p className="text-xs text-foreground/70 mt-0.5">
											Курсор у левого/правого края окна + колёсико = громкость; клик колёсиком =
											пауза/плей (Shift + клик = следующий трек)
										</p>
									</div>
									<label className="relative inline-flex items-center cursor-pointer shrink-0">
										<input
											type="checkbox"
											checked={edgeControlsEnabled}
											onChange={e => setEdgeControlsEnabled(e.target.checked)}
											className="sr-only peer"
										/>
										<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
									</label>
								</div>

								{/* Шаг изменения громкости (колёсико + хоткеи) */}
								<div className="p-3.5 rounded-xl bg-background/75 border border-border/70 space-y-2.5">
									<div className="flex items-start justify-between gap-3">
										<div>
											<span className="text-sm font-medium text-foreground block">
												Шаг изменения громкости
											</span>
											<p className="text-xs text-foreground/70">
												На сколько процентов меняется звук от колёсика мыши и клавиш Alt+= / Alt+-
												(от 1% до 100%)
											</p>
										</div>
										<div className="flex items-center gap-1.5 shrink-0">
											<input
												type="number"
												min={1}
												max={100}
												value={volumeStepPercent}
												onChange={e => {
													const val = Number.parseInt(e.target.value, 10);
													if (Number.isFinite(val)) setVolumeStepPercent(val);
												}}
												aria-label="Шаг громкости в процентах"
												className="w-16 px-2 py-1 rounded-lg bg-card/90 border border-border/80 text-xs font-mono text-center text-foreground focus:outline-none focus:border-accent"
											/>
											<span className="text-xs font-mono text-muted-foreground">%</span>
										</div>
									</div>
									<div className="flex flex-wrap items-center gap-1.5">
										{[1, 2, 3, 5, 10, 25, 50, 100].map(stepVal => (
											<button
												key={stepVal}
												type="button"
												onClick={() => setVolumeStepPercent(stepVal)}
												className={cn(
													'px-2.5 py-1 rounded-lg text-xs font-mono transition-colors border',
													volumeStepPercent === stepVal
														? 'bg-accent text-accent-foreground border-accent font-semibold'
														: 'bg-card/80 text-foreground/80 border-border/70 hover:bg-muted'
												)}
											>
												±{stepVal}%
											</button>
										))}
									</div>
								</div>
							</div>

							{/* Системный трей и режим Tray-Only */}
							<TraySettingsCard />

							{/* Максимум производительности (Игровой режим) */}
							<PerformanceSettingsCard />

							{/* Потоковая загрузка треков (Range / чанки) */}
							<div className="p-3.5 rounded-xl bg-background/75 border border-border/70">
								<div className="flex items-start justify-between gap-3">
									<div>
										<div className="flex items-center gap-2">
											<span className="text-sm font-medium text-foreground">
												Потоковая загрузка треков (Range / чанки)
											</span>
											<span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-accent/15 text-accent">
												512 КБ
											</span>
										</div>
										<p className="text-xs text-foreground/70 mt-0.5">
											Подгружает аудио порциями с кэшированием на лету — быстрее старт и меньше
											трафика при перемотке или скипе. Отключи, если CDN или прокси режут
											Range-запросы
										</p>
									</div>
									<label className="relative inline-flex items-center cursor-pointer shrink-0">
										<input
											type="checkbox"
											checked={cacheStats?.streamingEnabled ?? true}
											disabled={cacheBusy}
											onChange={e => {
												const streamingEnabled = e.target.checked;
												setCacheBusy(true);
												void unisono.cache
													.setConfig({ streamingEnabled })
													.then(setCacheStats)
													.finally(() => setCacheBusy(false));
											}}
											className="sr-only peer"
										/>
										<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
									</label>
								</div>
							</div>

							{/* Локальный офлайн-кэш «на лету» */}
							<div className="p-3.5 rounded-xl bg-background/75 border border-border/70 space-y-3">
								<div className="flex items-start justify-between gap-3">
									<div>
										<div className="flex items-center gap-2">
											<HardDrive size={15} className="text-accent" />
											<span className="text-sm font-medium text-foreground">
												Локальный офлайн-кэш «на лету»
											</span>
											{cacheStats && (
												<span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-accent/15 text-accent">
													{cacheStats.trackCount} трек.
												</span>
											)}
										</div>
										<p className="text-xs text-foreground/70 mt-0.5">
											Автоматически сохраняет прослушанные треки на диск — повторный запуск 0 мс и
											работает без интернета
										</p>
									</div>
									<label className="relative inline-flex items-center cursor-pointer shrink-0">
										<input
											type="checkbox"
											checked={cacheStats?.enabled ?? true}
											disabled={cacheBusy}
											onChange={e => {
												const enabled = e.target.checked;
												setCacheBusy(true);
												void unisono.cache
													.setConfig({ enabled })
													.then(setCacheStats)
													.finally(() => setCacheBusy(false));
											}}
											className="sr-only peer"
										/>
										<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
									</label>
								</div>

								{cacheStats && (
									<>
										<div>
											<div className="flex items-center justify-between text-[11px] text-foreground/75 mb-1">
												<span>
													Занято:{' '}
													<strong className="text-foreground">
														{(cacheStats.totalBytes / 1024 / 1024).toFixed(1)} МБ
													</strong>{' '}
													из{' '}
													{cacheStats.maxSizeMb >= 1024
														? `${(cacheStats.maxSizeMb / 1024).toFixed(0)} ГБ`
														: `${cacheStats.maxSizeMb} МБ`}
												</span>
												<span className="font-mono text-muted-foreground">
													{Math.min(
														100,
														Math.round(
															(cacheStats.totalBytes /
																Math.max(1, cacheStats.maxSizeMb * 1024 * 1024)) *
																100
														)
													)}
													%
												</span>
											</div>
											<div className="h-2 rounded-full bg-muted/60 overflow-hidden">
												<div
													className="h-full rounded-full bg-accent transition-all duration-300"
													style={{
														width: `${Math.min(
															100,
															(cacheStats.totalBytes /
																Math.max(1, cacheStats.maxSizeMb * 1024 * 1024)) *
																100
														)}%`,
													}}
												/>
											</div>
										</div>

										<div className="flex flex-wrap items-center justify-between gap-2">
											<div className="flex flex-wrap items-center gap-1.5">
												<span className="text-[11px] text-foreground/70 mr-1">Лимит:</span>
												{[
													{ mb: 512, label: '512 МБ' },
													{ mb: 1024, label: '1 ГБ' },
													{ mb: 2048, label: '2 ГБ' },
													{ mb: 3072, label: '3 ГБ' },
													{ mb: 5120, label: '5 ГБ' },
												].map(opt => (
													<button
														key={opt.mb}
														type="button"
														disabled={cacheBusy}
														onClick={() => {
															setCacheBusy(true);
															void unisono.cache
																.setConfig({ maxSizeMb: opt.mb })
																.then(setCacheStats)
																.finally(() => setCacheBusy(false));
														}}
														className={cn(
															'px-2 py-1 rounded-lg text-[11px] border transition-colors',
															cacheStats.maxSizeMb === opt.mb
																? 'border-accent bg-accent/20 text-foreground font-semibold'
																: 'border-border/70 bg-card/70 text-foreground/75 hover:text-foreground'
														)}
													>
														{opt.label}
													</button>
												))}
											</div>

											<div className="flex items-center gap-1.5">
												<button
													type="button"
													onClick={() => void unisono.cache.openFolder()}
													className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-card/80 border border-border/70 hover:border-accent/50 text-[11px] text-foreground transition-colors"
												>
													<FolderOpen size={12} />
													<span>Папка</span>
												</button>
												<button
													type="button"
													disabled={cacheBusy || cacheStats.trackCount === 0}
													onClick={() => {
														setCacheBusy(true);
														void unisono.cache
															.clear()
															.then(setCacheStats)
															.finally(() => setCacheBusy(false));
													}}
													className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/15 border border-red-500/35 hover:bg-red-500/25 text-[11px] text-red-400 disabled:opacity-45 transition-colors"
												>
													<Trash2 size={12} />
													<span>Очистить</span>
												</button>
											</div>
										</div>
									</>
								)}
							</div>

							{/* Public Playlist / Track Importer */}
							<div className="p-3.5 rounded-xl bg-background/75 border border-border/70 space-y-2.5">
								<div>
									<span className="text-sm font-medium text-foreground block">
										Импорт плейлиста или трека одной ссылкой
									</span>
									<p className="text-xs text-foreground/70">
										Вставь публичную ссылку Spotify, YouTube / YouTube Music или SoundCloud
									</p>
								</div>
								<div className="flex flex-wrap gap-2">
									<div className="relative flex-1 min-w-[220px]">
										<Link2
											size={14}
											className="absolute left-3 top-1/2 -translate-y-1/2 text-foreground/55"
										/>
										<input
											type="url"
											value={importUrlInput}
											onChange={e => setImportUrlInput(e.target.value)}
											onKeyDown={e => {
												if (e.key === 'Enter') void handleImportPlaylistUrl();
											}}
											placeholder="https://open.spotify.com/playlist/... или youtube.com/playlist?list=..."
											className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-card/85 border border-border/80 text-xs text-foreground placeholder:text-foreground/45 focus:outline-none focus:border-accent"
										/>
									</div>
									<button
										type="button"
										disabled={importBusy || !importUrlInput.trim()}
										onClick={() => void handleImportPlaylistUrl()}
										className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50 transition-opacity"
									>
										{importBusy ? (
											<Loader2 size={13} className="animate-spin" />
										) : (
											<Download size={13} />
										)}
										<span>{importBusy ? 'Импорт...' : 'Импортировать'}</span>
									</button>
								</div>
								{importResult && (
									<div className="flex items-center justify-between gap-2 pt-1">
										<p
											className={cn('text-xs', importResult.ok ? 'text-green-400' : 'text-red-400')}
										>
											{importResult.text}
										</p>
										{importResult.playlistId && (
											<button
												type="button"
												onClick={() => {
													window.location.hash = `#/playlist/${importResult.playlistId}`;
												}}
												className="text-xs font-medium text-accent hover:underline shrink-0"
											>
												Открыть плейлист →
											</button>
										)}
									</div>
								)}
							</div>

							{/* Авто-правила под игры (Auto-Ducking + Push-to-Duck + список процессов) */}
							<div className="p-3.5 rounded-xl bg-background/75 border border-border/70 space-y-3">
								<div className="flex items-start justify-between gap-3">
									<div>
										<div className="flex items-center gap-2">
											<Gamepad2 size={15} className="text-accent" />
											<span className="text-sm font-medium text-foreground">
												Авто-правила под игры и Push-to-Duck
											</span>
											<span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-card/85 border border-border/60 text-foreground/75">
												Alt+Shift+D
											</span>
										</div>
										<p className="text-xs text-foreground/70 mt-0.5">
											При запуске CS2, Dota 2, Valorant, Neverness to Everness и др. автоматически
											приглушает музыку и активирует режим «Максимум производительности»;
											Alt+Shift+D мгновенно приглушает трек до 15% для войса
										</p>
									</div>
									<label className="relative inline-flex items-center cursor-pointer shrink-0">
										<input
											type="checkbox"
											checked={gameRulesEnabled}
											onChange={e => setGameRulesEnabled(e.target.checked)}
											className="sr-only peer"
										/>
										<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
									</label>
								</div>

								{gameRulesEnabled && (
									<div className="space-y-3 pt-1">
										<div className="flex flex-wrap gap-4 text-xs text-foreground/85">
											<label className="inline-flex items-center gap-2 cursor-pointer">
												<input
													type="checkbox"
													checked={gameAutoDuck}
													onChange={e => setGameAutoDuck(e.target.checked)}
													className="rounded accent-[rgb(var(--accent))]"
												/>
												<span>Приглушать громкость в игре ({gameDuckPercent}%)</span>
											</label>
										</div>

										{gameAutoDuck && (
											<input
												type="range"
												min={10}
												max={80}
												step={5}
												value={gameDuckPercent}
												onChange={e => setGameDuckPercent(parseInt(e.target.value, 10))}
												className="w-full accent-[rgb(var(--accent))]"
											/>
										)}

										<div className="flex items-center gap-2">
											<input
												type="text"
												value={customGamesInput}
												onChange={e => setCustomGamesInput(e.target.value)}
												placeholder="Свои .exe через запятую (например: witcher3.exe, stalker2.exe)"
												className="flex-1 px-3 py-1.5 rounded-lg bg-card/85 border border-border/80 text-xs text-foreground placeholder:text-foreground/45 focus:outline-none focus:border-accent"
											/>
											<button
												type="button"
												onClick={() =>
													setCustomGameProcesses(
														customGamesInput
															.split(',')
															.map(s => s.trim())
															.filter(Boolean)
													)
												}
												className="px-3 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:opacity-90"
											>
												Сохранить
											</button>
										</div>
									</div>
								)}
							</div>
						</div>
					)}

					{/* === ПРОВАЙДЕРЫ === */}
					{showSection(
						'providers',
						'провайдеры youtube soundcloud deezer spotify локальные стриминг'
					) && (
						<div className={`${CARD_CLS} overflow-hidden`}>
							<div className="p-4 border-b border-border/70">
								<h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
									<Wifi size={18} className="text-accent" />
									Музыкальные провайдеры
								</h2>
							</div>

							<div className="divide-y divide-border/70">
								{providers.length > 0 ? (
									providers.map(provider => (
										<div
											key={provider.id}
											className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
										>
											<div className="flex items-center gap-4 min-w-0 flex-1">
												<div
													className={cn(
														'w-10 h-10 rounded-lg flex items-center justify-center',
														provider.status === 'online'
															? 'bg-green-500/20'
															: provider.status === 'degraded'
																? 'bg-yellow-500/20'
																: 'bg-red-500/20'
													)}
												>
													{getStatusIcon(provider.status)}
												</div>
												<div className="min-w-0">
													<p className="font-semibold text-foreground truncate">{provider.name}</p>
													<p className="text-xs text-foreground/70">
														ID: <code className="font-mono text-xs">{provider.id}</code>
													</p>
													<div className="flex items-center gap-2 mt-1 flex-wrap">
														<span
															className={cn(
																'inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium border',
																getStatusBadge(provider.status)
															)}
														>
															{getStatusIcon(provider.status)}
															{getStatusLabel(provider.status)}
														</span>
														{provider.capabilities.search && (
															<span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs text-foreground/80 bg-background/75 border border-border/50">
																<Search size={10} />
																Поиск
															</span>
														)}
														{provider.capabilities.stream && (
															<span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs text-foreground/80 bg-background/75 border border-border/50">
																<Play size={10} />
																Стриминг
															</span>
														)}
														{provider.capabilities.library && (
															<span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs text-foreground/80 bg-background/75 border border-border/50">
																<Database size={10} />
																Библиотека
															</span>
														)}
														{provider.capabilities.lyrics && (
															<span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs text-foreground/80 bg-background/75 border border-border/50">
																<Music size={10} />
																Тексты
															</span>
														)}
													</div>
												</div>
											</div>

											<div className="flex items-center gap-3 flex-shrink-0">
												<button
													onClick={() => void handleRefresh(provider.id)}
													disabled={refreshing === provider.id}
													className="p-2 rounded-lg hover:bg-muted transition-colors text-foreground/75 hover:text-foreground"
													aria-label="Refresh status"
													title="Проверить статус"
												>
													<RotateCcw
														size={16}
														className={refreshing === provider.id ? 'animate-spin' : ''}
													/>
												</button>
												<label className="relative inline-flex items-center cursor-pointer">
													<input
														type="checkbox"
														checked={provider.enabled}
														onChange={e => void handleToggle(provider.id, e.target.checked)}
														className="sr-only peer"
													/>
													<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
												</label>
											</div>
										</div>
									))
								) : (
									<div className="p-8 text-center">
										<HelpCircle size={32} className="mx-auto mb-2 opacity-40" />
										<p className="text-foreground/70">Нет подключённых провайдеров</p>
									</div>
								)}
							</div>
						</div>
					)}

					{/* === СЕТЬ И ПРОКСИ (HTTP / SOCKS5) === */}
					{showSection(
						'providers',
						'сеть прокси proxy socks5 http https подключение ip порт логин пароль маршрут трафик dpi doh обход блокировок гибрид удаленный конфиг tls'
					) && (
						<NetworkProxyCard
							onProxyApplied={() => {
								void loadProviders();
							}}
						/>
					)}

					{/* === ИНТЕГРАЦИИ: Unisono Remote (QR) + OBS + Local API === */}
					{showSection(
						'integrations',
						'пульт remote qr телефон wifi локальный сервер obs стрим виджет browser source api stream deck smart home rest sse'
					) && (
						<div className={`${CARD_CLS} p-5 space-y-5`}>
							<div className="flex flex-wrap items-center justify-between gap-3">
								<div className="flex items-center gap-2.5">
									<Smartphone size={18} className="text-accent shrink-0" />
									<div>
										<h2 className="text-sm font-semibold text-foreground">
											Unisono Remote (QR-пульт), OBS и Локальное API
										</h2>
										<p className="text-xs text-foreground/75">
											Управление плеером с телефона по Wi-Fi, прозрачный виджет для OBS и REST/SSE
											API
										</p>
									</div>
								</div>

								<div className="flex items-center gap-2">
									<span
										className={cn(
											'text-xs px-2.5 py-1 rounded-full border',
											remoteInfo?.running
												? 'bg-green-500/15 text-green-400 border-green-500/30'
												: 'bg-background/75 text-foreground/70 border-border/70'
										)}
									>
										{remoteInfo?.running
											? `Порт ${remoteInfo.port} • ${remoteInfo.clientsCount} подкл.`
											: 'Выключен'}
									</span>
									<button
										type="button"
										disabled={remoteBusy}
										onClick={async () => {
											setRemoteBusy(true);
											try {
												const next = await unisono.remote.setEnabled(!remoteInfo?.running);
												setRemoteInfo(next);
											} finally {
												setRemoteBusy(false);
											}
										}}
										className={cn(
											'px-3 py-1.5 rounded-full text-xs font-medium transition-colors disabled:opacity-50',
											remoteInfo?.running
												? 'bg-accent text-accent-foreground'
												: 'bg-muted text-foreground/75 hover:text-foreground'
										)}
									>
										{remoteInfo?.running ? 'Включён' : 'Выключен'}
									</button>
								</div>
							</div>

							{remoteInfo?.running && (
								<>
									{/* Phone QR Remote */}
									<div className="grid grid-cols-1 md:grid-cols-[180px_1fr] gap-4 p-4 rounded-2xl bg-background/75 border border-border/70 items-center">
										<div className="flex flex-col items-center gap-1.5">
											<div className="p-2 rounded-2xl bg-white shadow-lg">
												<QrCodeSvg value={remoteInfo.lanUrl} size={148} />
											</div>
											<span className="text-[10px] text-foreground/65">
												Наведи камеру телефона (один Wi-Fi)
											</span>
										</div>

										<div className="space-y-3 min-w-0">
											<div>
												<span className="text-xs font-semibold text-foreground block">
													Пульт с телефона (Unisono Remote)
												</span>
												<p className="text-xs text-foreground/70 mt-0.5">
													Открой ссылку на смартфоне или отсканируй QR — работает без сворачивания
													игры и без установки приложений
												</p>
											</div>

											<div className="flex items-center gap-2">
												<code className="flex-1 truncate px-3 py-1.5 rounded-lg bg-card/85 border border-border/70 text-xs font-mono text-foreground">
													{remoteInfo.lanUrl}
												</code>
												<button
													type="button"
													onClick={() => void copyRemoteValue('lan', remoteInfo.lanUrl)}
													className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:opacity-90 shrink-0"
												>
													{copiedRemoteField === 'lan' ? <Check size={12} /> : <Copy size={12} />}
													<span>{copiedRemoteField === 'lan' ? 'Готово' : 'Копировать'}</span>
												</button>
											</div>

											<div className="flex items-center justify-between gap-2 flex-wrap text-xs">
												<span className="text-foreground/70">
													Токен безопасности:{' '}
													<code className="font-mono text-accent font-semibold">
														{remoteInfo.token}
													</code>
												</span>
												<button
													type="button"
													onClick={async () => {
														const next = await unisono.remote.regenerateToken();
														setRemoteInfo(next);
													}}
													className="inline-flex items-center gap-1 text-xs text-foreground/75 hover:text-foreground underline"
												>
													<RotateCcw size={11} />
													<span>Сменить токен</span>
												</button>
											</div>
										</div>
									</div>

									{/* OBS Browser Source Widget */}
									<div className="p-4 rounded-2xl bg-background/75 border border-border/70 space-y-3">
										<div className="flex items-center justify-between gap-2 flex-wrap">
											<div className="flex items-center gap-2">
												<Tv size={15} className="text-accent" />
												<span className="text-xs font-semibold text-foreground">
													OBS Studio Browser Source (прозрачный виджет)
												</span>
											</div>
											<span className="text-[11px] text-foreground/65">
												Рекомендуемый размер: 460 × 120 px
											</span>
										</div>

										<div className="flex flex-wrap items-center gap-2">
											{(
												[
													{ id: 'glass', label: 'Glass' },
													{ id: 'vinyl', label: 'Vinyl' },
													{ id: 'neon', label: 'Neon' },
													{ id: 'minimal', label: 'Minimal' },
												] as const
											).map(st => (
												<button
													key={st.id}
													type="button"
													onClick={() => setObsStyle(st.id)}
													className={cn(
														'px-2.5 py-1 rounded-lg border text-xs transition-colors',
														obsStyle === st.id
															? 'border-accent bg-accent/20 text-foreground font-medium'
															: 'border-border/70 bg-card/70 text-foreground/75 hover:text-foreground'
													)}
												>
													{st.label}
												</button>
											))}
											<label className="ml-auto inline-flex items-center gap-1.5 text-xs text-foreground/80 cursor-pointer">
												<input
													type="checkbox"
													checked={obsHideOnPause}
													onChange={e => setObsHideOnPause(e.target.checked)}
													className="rounded accent-[rgb(var(--accent))]"
												/>
												<span>Скрывать на паузе</span>
											</label>
										</div>

										<div className="flex items-center gap-2">
											<code className="flex-1 truncate px-3 py-1.5 rounded-lg bg-card/85 border border-border/70 text-xs font-mono text-foreground">
												{computedObsUrl}
											</code>
											<button
												type="button"
												onClick={() => void copyRemoteValue('obs', computedObsUrl)}
												className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-card/90 border border-border/80 hover:bg-muted text-xs font-medium text-foreground shrink-0"
											>
												{copiedRemoteField === 'obs' ? <Check size={12} /> : <Copy size={12} />}
												<span>
													{copiedRemoteField === 'obs' ? 'Скопировано' : 'Копировать OBS'}
												</span>
											</button>
										</div>
									</div>

									{/* Local REST / SSE API */}
									<div className="p-4 rounded-2xl bg-background/75 border border-border/70 space-y-2.5">
										<div className="flex items-center gap-2">
											<Terminal size={15} className="text-accent" />
											<span className="text-xs font-semibold text-foreground">
												Локальное API (Stream Deck / Smart Home / скрипты)
											</span>
										</div>
										<div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono">
											<div className="rounded-lg bg-card/80 border border-border/60 p-2.5">
												<div className="text-accent font-semibold">GET /api/status</div>
												<div className="text-foreground/65 font-sans mt-0.5">
													JSON текущего трека и очереди
												</div>
											</div>
											<div className="rounded-lg bg-card/80 border border-border/60 p-2.5">
												<div className="text-accent font-semibold">GET /events</div>
												<div className="text-foreground/65 font-sans mt-0.5">
													SSE-поток обновлений в реальном времени
												</div>
											</div>
											<div className="rounded-lg bg-card/80 border border-border/60 p-2.5">
												<div className="text-accent font-semibold">GET /api/cmd/play-pause</div>
												<div className="text-foreground/65 font-sans mt-0.5">
													play-pause, next, prev, toggle-like, volume
												</div>
											</div>
										</div>
										<div className="flex items-center gap-2">
											<code className="flex-1 truncate px-3 py-1.5 rounded-lg bg-card/85 border border-border/70 text-[11px] font-mono text-foreground/85">
												{`${remoteInfo.apiUrl}/cmd/play-pause?token=${remoteInfo.token}`}
											</code>
											<button
												type="button"
												onClick={() =>
													void copyRemoteValue(
														'api',
														`${remoteInfo.apiUrl}/cmd/play-pause?token=${remoteInfo.token}`
													)
												}
												className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-card/90 border border-border/80 hover:bg-muted text-xs font-medium text-foreground shrink-0"
											>
												{copiedRemoteField === 'api' ? <Check size={12} /> : <Copy size={12} />}
												<span>{copiedRemoteField === 'api' ? 'Готово' : 'Копировать'}</span>
											</button>
										</div>
									</div>
								</>
							)}
						</div>
					)}

					{/* === ИНТЕГРАЦИИ: Discord + Supabase === */}
					{showSection(
						'integrations',
						'discord rich presence rpc статус облако supabase синхронизация аккаунт'
					) && (
						<>
							<div className={`${CARD_CLS} p-5 space-y-4`}>
								<div className="flex flex-wrap items-center justify-between gap-3">
									<div>
										<h2 className="text-sm font-semibold text-foreground">Discord Rich Presence</h2>
										<p className="text-xs text-foreground/75">
											Показывает «Слушает Unisono» с обложкой и таймером трека
										</p>
									</div>
									<div className="flex items-center gap-2">
										<span
											className={cn(
												'text-xs px-2.5 py-1 rounded-full border',
												discordStatus.connected
													? 'bg-green-500/15 text-green-400 border-green-500/30'
													: 'bg-background/75 text-foreground/75 border-border/70'
											)}
										>
											{discordStatus.connected
												? `Подключен${discordStatus.username ? `: ${discordStatus.username}` : ''}`
												: 'Ожидание Discord...'}
										</span>
										<button
											type="button"
											onClick={() =>
												void applyDiscordConfig(!discordCfg.enabled, discordCfg.clientId)
											}
											className={cn(
												'px-3 py-1.5 rounded-full text-xs font-medium transition-colors',
												discordCfg.enabled
													? 'bg-accent text-accent-foreground'
													: 'bg-muted text-foreground/75 hover:text-foreground'
											)}
										>
											{discordCfg.enabled ? 'Включён' : 'Выключен'}
										</button>
									</div>
								</div>
							</div>

							<div className={`${CARD_CLS} p-5 space-y-4`}>
								<div className="flex flex-wrap items-center justify-between gap-2">
									<div>
										<h2 className="text-sm font-semibold text-foreground">
											Облачная синхронизация
										</h2>
										<p className="text-xs text-foreground/75">
											Синхронизация «Избранного» и плейлистов между устройствами
										</p>
									</div>
									{supaUserEmail && (
										<span className="text-xs px-2.5 py-1 rounded-full bg-green-500/15 text-green-400 border border-green-500/30">
											{supaUserEmail}
										</span>
									)}
								</div>

								{!supaUserEmail ? (
									<div className="flex flex-wrap items-center gap-2">
										<input
											type="email"
											value={supaEmail}
											onChange={e => setSupaEmail(e.target.value)}
											placeholder="Email"
											className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg bg-background/85 border border-border/70 text-xs text-foreground focus:outline-none focus:border-accent"
										/>
										<input
											type="password"
											value={supaPassword}
											onChange={e => setSupaPassword(e.target.value)}
											placeholder="Пароль"
											className="flex-1 min-w-[150px] px-3 py-1.5 rounded-lg bg-background/85 border border-border/70 text-xs text-foreground focus:outline-none focus:border-accent"
										/>
										<button
											type="button"
											disabled={supaBusy}
											onClick={async () => {
												setSupaBusy(true);
												setSupaErr(null);
												setSupaMsg(null);
												try {
													const u = await signInWithEmail(supaEmail.trim(), supaPassword);
													setSupaUserEmail(u.email ?? supaEmail.trim());
													setSupaMsg('Вход выполнен');
												} catch (e) {
													setSupaErr(e instanceof Error ? e.message : 'Ошибка входа');
												} finally {
													setSupaBusy(false);
												}
											}}
											className="px-3 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50"
										>
											Войти
										</button>
										<button
											type="button"
											disabled={supaBusy}
											onClick={async () => {
												setSupaBusy(true);
												setSupaErr(null);
												setSupaMsg(null);
												try {
													const res = await signUpWithEmail(supaEmail.trim(), supaPassword);
													if (res.user?.email && !res.needsEmailConfirm)
														setSupaUserEmail(res.user.email);
													setSupaMsg(
														res.needsEmailConfirm
															? 'Аккаунт создан — подтвердите email, если требуется'
															: 'Регистрация успешна'
													);
												} catch (e) {
													setSupaErr(e instanceof Error ? e.message : 'Ошибка регистрации');
												} finally {
													setSupaBusy(false);
												}
											}}
											className="px-3 py-1.5 rounded-lg bg-background/80 border border-border/70 hover:bg-muted text-xs font-medium text-foreground disabled:opacity-50"
										>
											Регистрация
										</button>
									</div>
								) : (
									<div className="flex flex-wrap items-center gap-2">
										<button
											type="button"
											disabled={supaBusy}
											onClick={async () => {
												setSupaBusy(true);
												setSupaErr(null);
												setSupaMsg(null);
												try {
													const res = await pushLibraryToCloud();
													setSupaMsg(
														`Выгружено: ${res.favoritesCount} избр., ${res.playlistsCount} плейлистов, ${res.followedCount} подписок, ${res.eventsCount} прослуш.`
													);
												} catch (e) {
													setSupaErr(e instanceof Error ? e.message : 'Ошибка выгрузки');
												} finally {
													setSupaBusy(false);
												}
											}}
											className="px-3 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50"
										>
											Выгрузить в облако
										</button>
										<button
											type="button"
											disabled={supaBusy}
											onClick={async () => {
												setSupaBusy(true);
												setSupaErr(null);
												setSupaMsg(null);
												try {
													const res = await pullLibraryFromCloud();
													setSupaMsg(
														`Загружено: ${res.favoritesCount} избр., ${res.playlistsCount} плейлистов, ${res.followedCount} подписок, ${res.eventsCount} прослуш.`
													);
												} catch (e) {
													setSupaErr(e instanceof Error ? e.message : 'Ошибка загрузки');
												} finally {
													setSupaBusy(false);
												}
											}}
											className="px-3 py-1.5 rounded-lg bg-background/80 border border-border/70 hover:bg-muted text-xs font-medium text-foreground disabled:opacity-50"
										>
											Загрузить из облака
										</button>
										<button
											type="button"
											disabled={supaBusy}
											onClick={async () => {
												setSupaBusy(true);
												setSupaErr(null);
												setSupaMsg(null);
												try {
													await signOutSupabase();
													setSupaUserEmail(null);
													setSupaMsg('Вышли из аккаунта');
												} catch (e) {
													setSupaErr(e instanceof Error ? e.message : 'Ошибка выхода');
												} finally {
													setSupaBusy(false);
												}
											}}
											className="px-3 py-1.5 rounded-lg bg-background/75 border border-border/70 hover:bg-muted text-xs text-foreground/80 hover:text-foreground disabled:opacity-50"
										>
											Выйти
										</button>
									</div>
								)}

								{supaMsg && <p className="text-xs text-green-400">{supaMsg}</p>}
								{supaErr && <p className="text-xs text-red-400">{supaErr}</p>}
							</div>
							<UpdaterSettingsCard />
						</>
					)}
				</div>
			</div>
		</div>
	);
}
