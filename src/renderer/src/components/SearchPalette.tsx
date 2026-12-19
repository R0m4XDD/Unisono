import React, { useState, useEffect, useMemo } from 'react';
import { Dialog, DialogContent } from './ui/Dialog';
import usePlayerStore from '../store/playerStore';
import { useSearchStore } from '../store/searchStore';
import { useAudioStudioStore } from '../store/audioStudioStore';
import { usePerformanceStore } from '../store/performanceStore';
import { usePomodoroStore } from '../store/pomodoroStore';
import { useThemeStore } from '../store/themeStore';
import type { Track, TrackSource } from '../../../shared/types';
import { formatTime } from './layout/PlayerBar';
import { unisono } from '../unisono';
import { cn } from '../lib/utils';
import {
	Music,
	Search,
	Command,
	Sparkles,
	Radio,
	BarChart3,
	Focus,
	Settings,
	Ghost,
	MicOff,
	Timer,
	Moon,
	Palette,
	PictureInPicture2,
	Activity,
	FileText,
	Trash2,
} from 'lucide-react';

interface SearchPaletteProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	inputRef: React.RefObject<HTMLInputElement>;
	onSubmit: (query: string) => void;
}

interface QuickCommand {
	id: string;
	label: string;
	hint: string;
	keywords: string;
	Icon: React.ComponentType<{ size?: string | number; className?: string }>;
	run: () => void;
}

export function SearchPalette({ open, onOpenChange, inputRef, onSubmit }: SearchPaletteProps) {
	const [localQuery, setLocalQuery] = useState('');
	const [selectedIdx, setSelectedIdx] = useState(0);
	const [allLocalTracks, setAllLocalTracks] = useState<Track[]>([]);
	const [loading, setLoading] = useState(false);

	const play = usePlayerStore(state => state.play);
	const setQuery = useSearchStore(state => state.setQuery);
	const addToHistory = useSearchStore(state => state.addToHistory);

	useEffect(() => {
		if (!open) return;
		let alive = true;
		setSelectedIdx(0);
		setLoading(true);
		void unisono.library
			.getTracks()
			.then(tracks => {
				if (!alive) return;
				const realLocalTracks = tracks.filter((t: Track) =>
					t.sources?.some((s: TrackSource) => s.providerId === 'local')
				);
				setAllLocalTracks(realLocalTracks);
			})
			.catch(() => undefined)
			.finally(() => {
				if (alive) setLoading(false);
			});
		return () => {
			alive = false;
		};
	}, [open]);

	const searchInputRef = inputRef as React.MutableRefObject<HTMLInputElement | null>;

	useEffect(() => {
		if (open) {
			const timer = setTimeout(() => {
				searchInputRef.current?.focus();
			}, 0);
			return () => clearTimeout(timer);
		}
		return undefined;
	}, [open, searchInputRef]);

	const closeModal = (): void => {
		setLocalQuery('');
		onOpenChange(false);
	};

	const quickCommands = useMemo<QuickCommand[]>(
		() => [
			{
				id: 'nav-lyrics-search',
				label: 'Поиск трека по строчке из текста (TikTok)',
				hint: 'Поиск',
				keywords: 'текст строчка слова тикток tiktok lyrics phrase найти песню',
				Icon: FileText,
				run: () => {
					useSearchStore.getState().setFilterMode('lyrics');
					window.location.hash = '#/search?mode=lyrics';
				},
			},
			{
				id: 'queue-bpm-asc',
				label: 'Очередь: отсортировать по BPM ↑ (Разгон)',
				hint: 'Очередь',
				keywords: 'bpm темп очередь разгон сортировка dj',
				Icon: Activity,
				run: () => {
					usePlayerStore.getState().sortQueueByBpm('asc');
				},
			},
			{
				id: 'queue-bpm-wave',
				label: 'Очередь: DJ-волна по BPM (Разогрев → Пик → Спад)',
				hint: 'Очередь',
				keywords: 'bpm волна dj энергия очередь сортировка',
				Icon: Activity,
				run: () => {
					usePlayerStore.getState().sortQueueByBpm('wave');
				},
			},
			{
				id: 'queue-clear',
				label: 'Очередь: очистить всю очередь разом',
				hint: 'Очередь',
				keywords: 'очистить удалить очередь clear queue сброс',
				Icon: Trash2,
				run: () => {
					usePlayerStore.getState().clearQueue();
				},
			},
			{
				id: 'toggle-eco-mode',
				label: 'Максимум производительности: включить / выключить',
				hint: 'Alt+Shift+E',
				keywords:
					'производительность performance fps gpu vram ram игры eco эко экономия отключить обои анимации',
				Icon: Moon,
				run: () => {
					const perf = usePerformanceStore.getState();
					const next = !perf.maxPerfEffective;
					perf.setSuppressedAutoForGame(next ? null : perf.activeGame);
					void perf.updateConfig({ enabled: next });
					unisono.hud.show({
						kind: 'mini',
						label: next
							? 'Максимум производительности включён'
							: 'Максимум производительности выключен',
					});
				},
			},
			{
				id: 'nav-stats',
				label: 'Открыть Личный Wrapped и Календарь',
				hint: 'Статистика',
				keywords: 'wrapped статистика календарь дневник stats',
				Icon: BarChart3,
				run: () => {
					window.location.hash = '#/stats';
				},
			},
			{
				id: 'nav-jam',
				label: 'Открыть Джем-комнаты (Совместное прослушивание)',
				hint: 'Джем',
				keywords: 'джем jam комната друзья realtime',
				Icon: Radio,
				run: () => {
					window.location.hash = '#/jam';
				},
			},
			{
				id: 'nav-focus',
				label: 'Перейти в Focus Mode',
				hint: 'Фокус',
				keywords: 'focus фокус режим экран клип',
				Icon: Focus,
				run: () => {
					window.location.hash = '#/focus';
				},
			},
			{
				id: 'nav-settings',
				label: 'Открыть Настройки',
				hint: 'Настройки',
				keywords: 'settings настройки темы qr obs',
				Icon: Settings,
				run: () => {
					window.location.hash = '#/settings';
				},
			},
			{
				id: 'toggle-karaoke',
				label: 'Переключить Караоке / Vocal Remover',
				hint: 'DSP',
				keywords: 'караоке karaoke vocal remover минус вокал',
				Icon: MicOff,
				run: () => {
					const st = useAudioStudioStore.getState();
					st.setKaraokeMode(!st.karaokeMode);
				},
			},
			{
				id: 'vibe-slowed',
				label: 'Вайб: Slowed + Reverb',
				hint: 'Audio Studio',
				keywords: 'slowed reverb замедленный вайб dsp',
				Icon: Sparkles,
				run: () => {
					const st = useAudioStudioStore.getState();
					st.setVibePreset(st.vibePreset === 'slowed-reverb' ? 'off' : 'slowed-reverb');
				},
			},
			{
				id: 'vibe-nightcore',
				label: 'Вайб: Nightcore',
				hint: 'Audio Studio',
				keywords: 'nightcore найткор ускорение вайб dsp',
				Icon: Sparkles,
				run: () => {
					const st = useAudioStudioStore.getState();
					st.setVibePreset(st.vibePreset === 'nightcore' ? 'off' : 'nightcore');
				},
			},
			{
				id: 'vibe-bass',
				label: 'Вайб: Bass Boost',
				hint: 'Audio Studio',
				keywords: 'bass boost бас буст dsp',
				Icon: Sparkles,
				run: () => {
					const st = useAudioStudioStore.getState();
					st.setVibePreset(st.vibePreset === 'bass-boost' ? 'off' : 'bass-boost');
				},
			},
			{
				id: 'toggle-ghost',
				label: 'Переключить Приватную сессию (Ghost Mode)',
				hint: 'Приватность',
				keywords: 'ghost приватная сессия инкогнито discord',
				Icon: Ghost,
				run: () => {
					const st = useAudioStudioStore.getState();
					st.setGhostMode(!st.ghostMode);
				},
			},
			{
				id: 'start-pomo',
				label: 'Запустить таймер Pomodoro (25 / 5 мин)',
				hint: 'Фокус',
				keywords: 'pomodoro помодоро таймер фокус работа',
				Icon: Timer,
				run: () => {
					const pm = usePomodoroStore.getState();
					if (pm.running) pm.pause();
					else pm.start();
				},
			},
			{
				id: 'sleep-30',
				label: 'Сонный таймер на 30 минут (с затуханием)',
				hint: 'Сон',
				keywords: 'sleep сон таймер затухание',
				Icon: Moon,
				run: () => {
					useAudioStudioStore.getState().startSleepTimer(30, true);
				},
			},
			{
				id: 'toggle-mini',
				label: 'Открыть / закрыть Мини-плеер',
				hint: 'Окно',
				keywords: 'mini мини плеер pip',
				Icon: PictureInPicture2,
				run: () => {
					void unisono.miniPlayer.toggle();
				},
			},
			{
				id: 'theme-winamp',
				label: 'Тема: Y2K / Winamp Cyber-Retro',
				hint: 'Культовые',
				keywords: 'тема winamp y2k retro кибер ретро',
				Icon: Palette,
				run: () => useThemeStore.getState().setThemePreset('winamp-y2k'),
			},
			{
				id: 'theme-oled',
				label: 'Тема: OLED Pure Black (Stealth)',
				hint: 'Культовые',
				keywords: 'тема oled black stealth черный',
				Icon: Palette,
				run: () => useThemeStore.getState().setThemePreset('oled-stealth'),
			},
			{
				id: 'theme-vhs',
				label: 'Тема: VHS / Tape Deck',
				hint: 'Культовые',
				keywords: 'тема vhs tape кассета ретро',
				Icon: Palette,
				run: () => useThemeStore.getState().setThemePreset('vhs-tape'),
			},
			{
				id: 'theme-aero',
				label: 'Тема: Frutiger Aero Glass',
				hint: 'Культовые',
				keywords: 'тема frutiger aero glass vista aqua',
				Icon: Palette,
				run: () => useThemeStore.getState().setThemePreset('frutiger-aero'),
			},
		],
		[]
	);

	const rawTrimmed = localQuery.trim();
	const isCommandPrefix = rawTrimmed.startsWith('>') || rawTrimmed.startsWith('/');
	const searchTerm = (isCommandPrefix ? rawTrimmed.slice(1) : rawTrimmed).trim().toLowerCase();

	const filteredCommands = useMemo(() => {
		if (!searchTerm) return quickCommands.slice(0, 7);
		return quickCommands
			.filter(
				cmd =>
					cmd.label.toLowerCase().includes(searchTerm) ||
					cmd.hint.toLowerCase().includes(searchTerm) ||
					cmd.keywords.toLowerCase().includes(searchTerm)
			)
			.slice(0, 8);
	}, [quickCommands, searchTerm]);

	const localResults = useMemo(() => {
		if (!searchTerm || isCommandPrefix) return [];
		return allLocalTracks
			.filter(track => {
				const titleMatch = track.title.toLowerCase().includes(searchTerm);
				const artistMatch = track.artist.toLowerCase().includes(searchTerm);
				const albumMatch = (track.album || '').toLowerCase().includes(searchTerm);
				return titleMatch || artistMatch || albumMatch;
			})
			.slice(0, 6);
	}, [allLocalTracks, searchTerm, isCommandPrefix]);

	const playTrack = async (track: Track): Promise<void> => {
		play({
			id: track.id,
			title: track.title,
			artist: track.artist,
			album: track.album,
			duration: track.duration,
			url: track.url || '',
			artwork: track.artwork,
			sources: track.sources,
		});
	};

	const submitOnlineSearch = (): void => {
		const q = searchTerm.trim();
		if (!q) return;
		setQuery(q);
		addToHistory(q);
		onSubmit(q);
		closeModal();
	};

	type PaletteEntry =
		| { kind: 'online'; key: string }
		| { kind: 'cmd'; key: string; cmd: QuickCommand }
		| { kind: 'track'; key: string; track: Track };

	const flatEntries = useMemo<PaletteEntry[]>(() => {
		const items: PaletteEntry[] = [];
		if (searchTerm && !isCommandPrefix) {
			items.push({ kind: 'online', key: '__online__' });
		}
		for (const cmd of filteredCommands) {
			items.push({ kind: 'cmd', key: cmd.id, cmd });
		}
		for (const track of localResults) {
			items.push({ kind: 'track', key: `tr_${track.id}`, track });
		}
		return items;
	}, [searchTerm, isCommandPrefix, filteredCommands, localResults]);

	useEffect(() => {
		setSelectedIdx(0);
	}, [localQuery]);

	const executeEntry = (entry?: PaletteEntry): void => {
		if (!entry) {
			if (searchTerm && !isCommandPrefix) submitOnlineSearch();
			return;
		}
		if (entry.kind === 'online') {
			submitOnlineSearch();
			return;
		}
		if (entry.kind === 'cmd') {
			entry.cmd.run();
			closeModal();
			return;
		}
		void playTrack(entry.track);
		closeModal();
	};

	const handleKeyDown = (e: React.KeyboardEvent): void => {
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			setSelectedIdx(prev => (flatEntries.length > 0 ? (prev + 1) % flatEntries.length : 0));
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			setSelectedIdx(prev =>
				flatEntries.length > 0 ? (prev - 1 + flatEntries.length) % flatEntries.length : 0
			);
		} else if (e.key === 'Enter') {
			e.preventDefault();
			executeEntry(flatEntries[selectedIdx]);
		} else if (e.key === 'Escape') {
			e.preventDefault();
			closeModal();
		}
	};

	if (!open) return null;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="unisono-search-modal bg-card/95 border border-border/70 text-foreground shadow-2xl overflow-hidden p-0">
				<div className="flex items-center gap-3 px-4 py-3 border-b border-border">
					<Command className="w-4 h-4 shrink-0 text-accent" />
					<input
						ref={inputRef}
						type="text"
						placeholder="Команда (> караоке, тема, джем...) или поиск трека..."
						value={localQuery}
						onChange={e => setLocalQuery(e.target.value)}
						onKeyDown={handleKeyDown}
						className="bg-transparent border-0 outline-none flex-1 text-sm text-foreground placeholder:text-muted-foreground"
						autoFocus
					/>
					<button
						type="button"
						onClick={localQuery ? () => setLocalQuery('') : closeModal}
						className="text-muted-foreground hover:text-foreground text-xs px-1.5 py-0.5 rounded"
						aria-label="Закрыть палитру"
					>
						{localQuery ? '✕' : 'ESC'}
					</button>
				</div>

				<div className="max-h-[60vh] overflow-y-auto p-2 space-y-1">
					{flatEntries.map((entry, idx) => {
						const active = idx === selectedIdx;
						if (entry.kind === 'online') {
							return (
								<button
									key={entry.key}
									type="button"
									onClick={() => executeEntry(entry)}
									className={cn(
										'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors',
										active ? 'bg-accent/20 text-foreground' : 'hover:bg-muted/60 text-foreground/85'
									)}
								>
									<div className="w-8 h-8 rounded-lg bg-accent/20 text-accent flex items-center justify-center shrink-0">
										<Search size={15} />
									</div>
									<div className="min-w-0 flex-1">
										<p className="text-sm font-medium truncate">
											Искать «{searchTerm}» во всех провайдерах
										</p>
										<p className="text-[11px] text-muted-foreground">
											YouTube Music, SoundCloud, Spotify, Deezer
										</p>
									</div>
									<span className="text-[10px] font-mono text-accent shrink-0">Enter</span>
								</button>
							);
						}

						if (entry.kind === 'cmd') {
							const Icon = entry.cmd.Icon;
							return (
								<button
									key={entry.key}
									type="button"
									onClick={() => executeEntry(entry)}
									className={cn(
										'w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left transition-colors',
										active ? 'bg-accent/20 text-foreground' : 'hover:bg-muted/60 text-foreground/85'
									)}
								>
									<div className="w-8 h-8 rounded-lg bg-background/75 border border-border/60 text-accent flex items-center justify-center shrink-0">
										<Icon size={15} />
									</div>
									<span className="text-sm font-medium truncate flex-1">{entry.cmd.label}</span>
									<span className="text-[10px] px-2 py-0.5 rounded-full bg-background/70 border border-border/60 text-muted-foreground shrink-0">
										{entry.cmd.hint}
									</span>
								</button>
							);
						}

						const track = entry.track;
						return (
							<button
								key={entry.key}
								type="button"
								onClick={() => executeEntry(entry)}
								className={cn(
									'w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left transition-colors',
									active ? 'bg-accent/20 text-foreground' : 'hover:bg-muted/60 text-foreground/85'
								)}
							>
								{track.artwork ? (
									<img
										src={track.artwork}
										alt={track.title}
										className="w-9 h-9 rounded-lg object-cover shrink-0"
									/>
								) : (
									<div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center shrink-0">
										<Music size={15} className="text-muted-foreground" />
									</div>
								)}
								<div className="flex-1 min-w-0">
									<p className="text-sm font-medium truncate">{track.title}</p>
									<p className="text-xs text-muted-foreground truncate">{track.artist}</p>
								</div>
								{track.duration > 0 && (
									<span className="text-xs text-muted-foreground tabular-nums">
										{formatTime(track.duration)}
									</span>
								)}
							</button>
						);
					})}

					{!loading && flatEntries.length === 0 && (
						<div className="text-center py-8 text-xs text-muted-foreground">
							Ничего не найдено — попробуй другой запрос или команду
						</div>
					)}
				</div>

				<div className="flex items-center justify-between px-4 py-2 border-t border-border/60 bg-background/40 text-[10px] text-muted-foreground">
					<span>↑↓ навигация • Enter выполнить • Esc закрыть</span>
					<span>Совет: начни с &gt; для быстрых команд</span>
				</div>
			</DialogContent>
		</Dialog>
	);
}
