import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Music, RotateCcw, Languages, MicOff, Loader2, Edit3, Check, Search } from 'lucide-react';
import { ManualLyricsSearchModal } from './ManualLyricsSearchModal';
import { cn } from '@renderer/lib/utils';
import usePlayerStore from '@renderer/store/playerStore';
import { useAudioStudioStore } from '@renderer/store/audioStudioStore';
import { unisono } from '@renderer/unisono';
import { LyricsMode } from '@shared/types';

export interface KaraokeLyricsStatus {
	loading: boolean;
	hasLyrics: boolean;
	isSynced: boolean;
	offsetMs: number;
}

interface ParsedWord {
	time: number;
	text: string;
}

interface ParsedLyricLine {
	time: number;
	text: string;
	words?: ParsedWord[];
}

interface KaraokeDisplayProps {
	mode?: LyricsMode;
	onModeChange?: (mode: LyricsMode) => void;
	className?: string;
	variant?: 'panel' | 'focus';
	showControls?: boolean;
	externalOffsetMs?: number;
	onStatusChange?: (status: KaraokeLyricsStatus) => void;
}

const CUSTOM_LYRICS_KEY = 'unisono-custom-lyrics-v1';

function getCustomLyricsKey(artist: string, title: string): string {
	return `${artist.trim().toLowerCase()}::${title.trim().toLowerCase()}`;
}

function loadCustomLyrics(artist: string, title: string): string | null {
	try {
		const raw = localStorage.getItem(CUSTOM_LYRICS_KEY);
		if (!raw) return null;
		const map = JSON.parse(raw) as Record<string, string>;
		const val = map[getCustomLyricsKey(artist, title)];
		return typeof val === 'string' && val.trim() ? val : null;
	} catch {
		return null;
	}
}

function saveCustomLyrics(artist: string, title: string, text: string | null): void {
	try {
		const raw = localStorage.getItem(CUSTOM_LYRICS_KEY);
		const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
		const key = getCustomLyricsKey(artist, title);
		if (!text || !text.trim()) {
			delete map[key];
		} else {
			map[key] = text.trim();
		}
		localStorage.setItem(CUSTOM_LYRICS_KEY, JSON.stringify(map));
	} catch {
		// Ignore quota errors
	}
}

const LINE_TIMESTAMP_REGEX = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
const WORD_TIMESTAMP_REGEX = /<(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?>([^<]*)/g;

function toSeconds(minStr: string, secStr: string, fracStr?: string): number {
	const minutes = parseInt(minStr, 10);
	const seconds = parseInt(secStr, 10);
	const ms = fracStr ? parseInt(fracStr.padEnd(3, '0').slice(0, 3), 10) : 0;
	return minutes * 60 + seconds + ms / 1000;
}

function parseLRC(lrc: string): ParsedLyricLine[] {
	const lines = lrc.split(/\r?\n/);
	const parsed: ParsedLyricLine[] = [];

	for (const rawLine of lines) {
		const timestamps: number[] = [];
		let match: RegExpExecArray | null;
		LINE_TIMESTAMP_REGEX.lastIndex = 0;

		while ((match = LINE_TIMESTAMP_REGEX.exec(rawLine)) !== null) {
			timestamps.push(toSeconds(match[1], match[2], match[3]));
		}

		if (timestamps.length === 0) continue;

		const body = rawLine.replace(LINE_TIMESTAMP_REGEX, '').trim();
		if (!body) continue;

		const inlineWords: ParsedWord[] = [];
		WORD_TIMESTAMP_REGEX.lastIndex = 0;
		let wordMatch: RegExpExecArray | null;
		while ((wordMatch = WORD_TIMESTAMP_REGEX.exec(body)) !== null) {
			const wordText = wordMatch[4].trim();
			if (wordText) {
				inlineWords.push({
					time: toSeconds(wordMatch[1], wordMatch[2], wordMatch[3]),
					text: wordText,
				});
			}
		}

		const cleanText = body.replace(/<\d{1,2}:\d{2}(?:\.\d{1,3})?>/g, '').trim();
		if (!cleanText) continue;

		for (const time of timestamps) {
			parsed.push({
				time,
				text: cleanText,
				words: inlineWords.length > 0 ? inlineWords : undefined,
			});
		}
	}

	return parsed.sort((a, b) => a.time - b.time);
}

function findActiveLineIndex(lyrics: ParsedLyricLine[], currentTime: number): number {
	if (lyrics.length === 0) return -1;
	let index = -1;
	for (let i = 0; i < lyrics.length; i++) {
		if (lyrics[i].time <= currentTime) {
			index = i;
		} else {
			break;
		}
	}
	return index;
}

function formatOffsetLabel(offsetMs: number): string {
	const sec = offsetMs / 1000;
	const formatted = Number.isInteger(sec) ? String(sec) : sec.toFixed(1);
	return `${offsetMs > 0 ? '+' : ''}${formatted} с`;
}

export function KaraokeDisplay({
	mode: externalMode,
	onModeChange,
	className,
	variant = 'panel',
	showControls = true,
	externalOffsetMs,
	onStatusChange,
}: KaraokeDisplayProps): React.ReactElement | null {
	const [lyrics, setLyrics] = useState<ParsedLyricLine[] | null>(null);
	const [plainLyrics, setPlainLyrics] = useState<string | null>(null);
	const [loading, setLoading] = useState(true);
	const [offsetMs, setOffsetMs] = useState(0);
	const [showRomaji, setShowRomaji] = useState<boolean>(() => {
		try {
			return localStorage.getItem('unisono-lyrics-romaji') === '1';
		} catch {
			return false;
		}
	});
	const [showTranslation, setShowTranslation] = useState<boolean>(() => {
		try {
			return localStorage.getItem('unisono-lyrics-translate') === '1';
		} catch {
			return false;
		}
	});
	const [targetLang, setTargetLang] = useState<'ru' | 'uk' | 'en'>(() => {
		try {
			const saved = localStorage.getItem('unisono-lyrics-lang');
			if (saved === 'uk' || saved === 'en') return saved;
			return 'ru';
		} catch {
			return 'ru';
		}
	});
	const [translations, setTranslations] = useState<string[]>([]);
	const [romanizations, setRomanizations] = useState<string[]>([]);
	const [translating, setTranslating] = useState(false);
	const [editingLyrics, setEditingLyrics] = useState(false);
	const [draftLyrics, setDraftLyrics] = useState('');
	const [hasCustomOverride, setHasCustomOverride] = useState(false);
	const [searchingLyrics, setSearchingLyrics] = useState(false);

	const karaokeMode = useAudioStudioStore(s => s.karaokeMode);
	const setKaraokeMode = useAudioStudioStore(s => s.setKaraokeMode);

	const currentTrack = usePlayerStore(state => state.currentTrack);
	const currentTime = usePlayerStore(state => state.currentTime);
	const storeLyricsMode = usePlayerStore(state => state.lyricsMode);
	const setStoreLyricsMode = usePlayerStore(state => state.setLyricsMode);
	const seek = usePlayerStore(state => state.seek);

	const scrollContainerRef = useRef<HTMLDivElement | null>(null);
	const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
	const onStatusChangeRef = useRef(onStatusChange);
	onStatusChangeRef.current = onStatusChange;
	const fetchGenRef = useRef(0);
	const openLyricsEditorRef = useRef<() => void>(() => undefined);
	const [reloadNonce, setReloadNonce] = useState(0);

	const currentMode: LyricsMode = externalMode ?? storeLyricsMode;
	const activeOffsetMs = externalOffsetMs !== undefined ? externalOffsetMs : offsetMs;
	const isFocus = variant === 'focus';

	useEffect(() => {
		let cancelled = false;

		if (!currentTrack) {
			setLyrics(null);
			setPlainLyrics(null);
			setOffsetMs(0);
			setLoading(false);
			return;
		}

		const myGen = ++fetchGenRef.current;
		const fetchLyrics = async (): Promise<void> => {
			setLoading(true);
			setLyrics(null);
			setPlainLyrics(null);

			try {
				const customSaved = loadCustomLyrics(currentTrack.artist, currentTrack.title);
				const savedOffset = await unisono.lyrics
					.getOffset(currentTrack.artist, currentTrack.title)
					.catch(() => 0);

				if (customSaved) {
					if (cancelled || fetchGenRef.current !== myGen) return;
					setHasCustomOverride(true);
					setOffsetMs(savedOffset || 0);
					const parsed = parseLRC(customSaved);
					if (parsed.length > 0) {
						setLyrics(parsed);
					} else {
						setPlainLyrics(customSaved);
					}
					return;
				}
				setHasCustomOverride(false);

				const result = await unisono.lyrics.get(currentTrack.artist, currentTrack.title);

				if (cancelled || fetchGenRef.current !== myGen) return;

				const resolvedOffset =
					typeof result.offsetMs === 'number' ? result.offsetMs : savedOffset || 0;
				setOffsetMs(resolvedOffset);

				if (result.syncedLyrics) {
					const parsed = parseLRC(result.syncedLyrics);
					if (parsed.length > 0) {
						setLyrics(parsed);
					} else {
						setPlainLyrics(result.plainLyrics || result.syncedLyrics);
					}
				} else if (result.plainLyrics) {
					setPlainLyrics(result.plainLyrics);
				}
			} catch (e) {
				if (!cancelled) {
					console.error('Не удалось загрузить текст:', e);
					setLyrics(null);
					setPlainLyrics(null);
				}
			} finally {
				if (!cancelled && fetchGenRef.current === myGen) {
					setLoading(false);
				}
			}
		};

		void fetchLyrics();

		return () => {
			cancelled = true;
		};
	}, [currentTrack, reloadNonce]);

	useEffect(() => {
		const onOpenSearch = (e: Event): void => {
			const target = (e as CustomEvent<{ variant?: 'panel' | 'focus' }>).detail?.variant;
			if (target && target !== variant) return;
			setSearchingLyrics(true);
		};
		const onOpenEditor = (e: Event): void => {
			const target = (e as CustomEvent<{ variant?: 'panel' | 'focus' }>).detail?.variant;
			if (target && target !== variant) return;
			openLyricsEditorRef.current();
		};
		const onLyricsUpdated = (e: Event): void => {
			const detail = (e as CustomEvent<{ artist?: string; title?: string; sourceVariant?: string }>)
				.detail;
			if (detail?.sourceVariant === variant) return;
			if (
				currentTrack &&
				detail?.artist === currentTrack.artist &&
				detail?.title === currentTrack.title
			) {
				setReloadNonce(n => n + 1);
			}
		};
		window.addEventListener('unisono:lyrics:openSearch', onOpenSearch);
		window.addEventListener('unisono:lyrics:openEditor', onOpenEditor);
		window.addEventListener('unisono:lyrics:updated', onLyricsUpdated);
		return () => {
			window.removeEventListener('unisono:lyrics:openSearch', onOpenSearch);
			window.removeEventListener('unisono:lyrics:openEditor', onOpenEditor);
			window.removeEventListener('unisono:lyrics:updated', onLyricsUpdated);
		};
	}, [variant, currentTrack]);

	useEffect(() => {
		onStatusChangeRef.current?.({
			loading,
			hasLyrics: Boolean((lyrics && lyrics.length > 0) || plainLyrics),
			isSynced: Boolean(lyrics && lyrics.length > 0),
			offsetMs,
		});
	}, [loading, lyrics, plainLyrics, offsetMs]);

	const activeSourceLines = useMemo(() => {
		if (lyrics && lyrics.length > 0) return lyrics.map(l => l.text);
		if (plainLyrics) return plainLyrics.split(/\r?\n/);
		return [];
	}, [lyrics, plainLyrics]);

	useEffect(() => {
		setTranslations([]);
		setRomanizations([]);
	}, [currentTrack?.id, targetLang]);

	useEffect(() => {
		if (!showRomaji && !showTranslation) return;
		if (activeSourceLines.length === 0) return;
		let alive = true;
		setTranslating(true);
		void unisono.lyrics
			.translate(activeSourceLines, targetLang)
			.then(res => {
				if (!alive) return;
				setTranslations(res.translations || []);
				setRomanizations(res.romanizations || []);
			})
			.catch(() => undefined)
			.finally(() => {
				if (alive) setTranslating(false);
			});
		return () => {
			alive = false;
		};
	}, [showRomaji, showTranslation, targetLang, activeSourceLines]);

	useEffect(() => {
		const onPrefsSync = () => {
			try {
				setShowRomaji(localStorage.getItem('unisono-lyrics-romaji') === '1');
				setShowTranslation(localStorage.getItem('unisono-lyrics-translate') === '1');
				const saved = localStorage.getItem('unisono-lyrics-lang');
				setTargetLang(saved === 'uk' || saved === 'en' ? saved : 'ru');
			} catch {
				// Ignore
			}
		};
		window.addEventListener('unisono:lyrics:prefs', onPrefsSync);
		return () => window.removeEventListener('unisono:lyrics:prefs', onPrefsSync);
	}, []);

	const toggleRomaji = (): void => {
		setShowRomaji(prev => {
			const next = !prev;
			try {
				localStorage.setItem('unisono-lyrics-romaji', next ? '1' : '0');
				window.dispatchEvent(new Event('unisono:lyrics:prefs'));
			} catch {
				// Ignore
			}
			return next;
		});
	};

	const toggleTranslation = (): void => {
		setShowTranslation(prev => {
			const next = !prev;
			try {
				localStorage.setItem('unisono-lyrics-translate', next ? '1' : '0');
				window.dispatchEvent(new Event('unisono:lyrics:prefs'));
			} catch {
				// Ignore
			}
			return next;
		});
	};

	const cycleTargetLang = (): void => {
		setTargetLang(prev => {
			const next: 'ru' | 'uk' | 'en' = prev === 'ru' ? 'uk' : prev === 'uk' ? 'en' : 'ru';
			try {
				localStorage.setItem('unisono-lyrics-lang', next);
				window.dispatchEvent(new Event('unisono:lyrics:prefs'));
			} catch {
				// Ignore
			}
			return next;
		});
	};

	const displayTime = currentTime + activeOffsetMs / 1000;

	const activeLineIndex = useMemo(() => {
		if (!lyrics || lyrics.length === 0 || currentMode === 'off') return -1;
		return findActiveLineIndex(lyrics, displayTime);
	}, [lyrics, displayTime, currentMode]);

	// Плавный автоскролл к активной строке без сдвига внешней страницы
	useEffect(() => {
		if (currentMode === 'off' || activeLineIndex < 0) return;
		const container = scrollContainerRef.current;
		const activeEl = lineRefs.current[activeLineIndex];
		if (!container || !activeEl) return;

		const containerRect = container.getBoundingClientRect();
		const activeRect = activeEl.getBoundingClientRect();
		const offsetInsideContainer = activeRect.top - containerRect.top + container.scrollTop;
		const targetTop = offsetInsideContainer - container.clientHeight * 0.42 + activeRect.height / 2;

		container.scrollTo({
			top: Math.max(0, targetTop),
			behavior: 'smooth',
		});
	}, [activeLineIndex, currentMode, variant]);

	const handleSetOffset = async (deltaMs: number): Promise<void> => {
		if (!currentTrack) return;
		const nextOffset = activeOffsetMs + deltaMs;
		try {
			await unisono.lyrics.setOffset(currentTrack.artist, currentTrack.title, nextOffset);
			setOffsetMs(nextOffset);
		} catch (e) {
			console.error('Не удалось сохранить сдвиг текста:', e);
		}
	};

	const handleResetOffset = async (): Promise<void> => {
		if (!currentTrack) return;
		try {
			await unisono.lyrics.setOffset(currentTrack.artist, currentTrack.title, 0);
			setOffsetMs(0);
		} catch (e) {
			console.error('Не удалось сбросить сдвиг текста:', e);
		}
	};

	const handleSeekLine = (lineTime: number): void => {
		seek(Math.max(0, lineTime - activeOffsetMs / 1000));
	};

	const handleModeSelect = (nextMode: LyricsMode): void => {
		if (onModeChange) {
			onModeChange(nextMode);
		} else {
			setStoreLyricsMode(nextMode);
		}
	};

	const openLyricsEditor = (): void => {
		if (!currentTrack) return;
		const existing =
			loadCustomLyrics(currentTrack.artist, currentTrack.title) ??
			(lyrics && lyrics.length > 0
				? lyrics
						.map(l => {
							const m = String(Math.floor(l.time / 60)).padStart(2, '0');
							const s = (l.time % 60).toFixed(2).padStart(5, '0');
							return `[${m}:${s}] ${l.text}`;
						})
						.join('\n')
				: plainLyrics || '');
		setDraftLyrics(existing);
		setEditingLyrics(true);
	};
	openLyricsEditorRef.current = openLyricsEditor;

	const saveEditedLyrics = (): void => {
		if (!currentTrack) return;
		const clean = draftLyrics.trim();
		saveCustomLyrics(currentTrack.artist, currentTrack.title, clean || null);
		setHasCustomOverride(Boolean(clean));
		if (clean) {
			const parsed = parseLRC(clean);
			if (parsed.length > 0) {
				setLyrics(parsed);
				setPlainLyrics(null);
			} else {
				setLyrics(null);
				setPlainLyrics(clean);
			}
		}
		fetchGenRef.current += 1;
		setLoading(false);
		setEditingLyrics(false);
		window.dispatchEvent(
			new CustomEvent('unisono:lyrics:updated', {
				detail: { artist: currentTrack.artist, title: currentTrack.title, sourceVariant: variant },
			})
		);
	};

	const handleCandidateSelected = (res: {
		syncedLyrics?: string;
		plainLyrics?: string;
		source?: string;
		offsetMs?: number;
	}): void => {
		if (!currentTrack) return;
		saveCustomLyrics(currentTrack.artist, currentTrack.title, null);
		setHasCustomOverride(false);
		if (typeof res.offsetMs === 'number') setOffsetMs(res.offsetMs);
		if (res.syncedLyrics) {
			const parsed = parseLRC(res.syncedLyrics);
			if (parsed.length > 0) {
				setLyrics(parsed);
				setPlainLyrics(null);
			} else {
				setLyrics(null);
				setPlainLyrics(res.plainLyrics || res.syncedLyrics);
			}
		} else {
			setLyrics(null);
			setPlainLyrics(res.plainLyrics || null);
		}
		fetchGenRef.current += 1;
		setLoading(false);
		setSearchingLyrics(false);
		window.dispatchEvent(
			new CustomEvent('unisono:lyrics:updated', {
				detail: { artist: currentTrack.artist, title: currentTrack.title, sourceVariant: variant },
			})
		);
	};

	const searchModalEl =
		searchingLyrics && currentTrack ? (
			<ManualLyricsSearchModal
				trackArtist={currentTrack.artist}
				trackTitle={currentTrack.title}
				onClose={() => setSearchingLyrics(false)}
				onSelect={handleCandidateSelected}
				onSwitchToManualEdit={() => {
					setSearchingLyrics(false);
					openLyricsEditor();
				}}
			/>
		) : null;

	const resetEditedLyrics = (): void => {
		if (!currentTrack) return;
		saveCustomLyrics(currentTrack.artist, currentTrack.title, null);
		setHasCustomOverride(false);
		setEditingLyrics(false);
		setLoading(true);
		void unisono.lyrics
			.get(currentTrack.artist, currentTrack.title)
			.then(res => {
				if (res.syncedLyrics) {
					const parsed = parseLRC(res.syncedLyrics);
					setLyrics(parsed.length > 0 ? parsed : null);
					setPlainLyrics(parsed.length > 0 ? null : res.plainLyrics || res.syncedLyrics);
				} else {
					setLyrics(null);
					setPlainLyrics(res.plainLyrics || null);
				}
			})
			.finally(() => setLoading(false));
	};

	if (editingLyrics && currentTrack) {
		return (
			<>
				<div
					className={cn(
						'flex flex-col h-full w-full p-3.5 gap-2.5',
						isFocus && 'rounded-2xl bg-black/55 backdrop-blur-2xl border border-white/15',
						className
					)}
				>
					<div className="flex items-center justify-between gap-2">
						<span className="text-xs font-semibold text-foreground">
							Ручная правка текста (поддерживается LRC [mm:ss.xx])
						</span>
						<div className="flex items-center gap-1.5">
							{hasCustomOverride && (
								<button
									type="button"
									onClick={resetEditedLyrics}
									className="px-2 py-1 rounded-lg bg-muted/70 text-[11px] text-muted-foreground hover:text-foreground"
								>
									Сбросить
								</button>
							)}
							<button
								type="button"
								onClick={() => setEditingLyrics(false)}
								className="px-2 py-1 rounded-lg bg-muted/70 text-[11px] text-muted-foreground hover:text-foreground"
							>
								Отмена
							</button>
							<button
								type="button"
								onClick={saveEditedLyrics}
								className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-accent text-accent-foreground text-[11px] font-medium"
							>
								<Check size={12} />
								<span>Сохранить</span>
							</button>
						</div>
					</div>
					<textarea
						value={draftLyrics}
						onChange={e => setDraftLyrics(e.target.value)}
						placeholder="Вставь текст песни или LRC с таймкодами [00:12.50] Строка..."
						className="flex-1 w-full rounded-xl bg-background/85 border border-border/80 p-3 text-xs font-mono text-foreground focus:outline-none focus:border-accent resize-none"
					/>
				</div>
				{searchModalEl}
			</>
		);
	}

	if (loading) {
		return (
			<>
				<div className={cn('flex h-full w-full items-center justify-center px-3', className)}>
					<div
						className={cn(
							'text-center space-y-3 max-w-[260px]',
							isFocus ? 'text-white/75' : 'text-muted-foreground'
						)}
					>
						<div
							className={cn(
								'animate-spin rounded-full h-7 w-7 border-2 border-t-transparent mx-auto',
								isFocus ? 'border-white/75' : 'border-accent'
							)}
						/>
						<p className="text-sm font-medium">Загрузка текста...</p>
						{currentTrack && (
							<div className="flex flex-col gap-1.5 pt-1">
								<button
									type="button"
									onClick={() => setSearchingLyrics(true)}
									className={cn(
										'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-all cursor-pointer',
										isFocus
											? 'bg-white/10 hover:bg-white/20 border-white/20 text-white/90 backdrop-blur-md'
											: 'bg-accent/15 hover:bg-accent/25 border-accent/35 text-accent'
									)}
								>
									<Search size={12} />
									<span>Найти текст вручную</span>
								</button>
								<button
									type="button"
									onClick={openLyricsEditor}
									className={cn(
										'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-medium border transition-colors cursor-pointer',
										isFocus
											? 'bg-black/30 hover:bg-white/15 border-white/15 text-white/75'
											: 'bg-muted/60 hover:bg-muted border-border/70 text-muted-foreground hover:text-foreground'
									)}
								>
									<Edit3 size={11} />
									<span>Вставить вручную</span>
								</button>
							</div>
						)}
					</div>
				</div>
				{searchModalEl}
			</>
		);
	}

	if (!currentTrack) {
		return (
			<div className={cn('flex h-full w-full items-center justify-center', className)}>
				<div className={cn('text-center', isFocus ? 'text-white/60' : 'text-muted-foreground')}>
					<Music size={32} className="mx-auto mb-2 opacity-50" />
					<p className="text-sm">Нет активного трека</p>
				</div>
			</div>
		);
	}

	if ((!lyrics || lyrics.length === 0) && !plainLyrics) {
		return (
			<>
				<div className={cn('flex h-full w-full items-center justify-center px-3', className)}>
					<div
						className={cn(
							'text-center space-y-3 max-w-[260px]',
							isFocus ? 'text-white/75' : 'text-muted-foreground'
						)}
					>
						<Music size={32} className="mx-auto opacity-50" />
						<p className="text-sm font-medium">Текст не найден</p>
						<div className="flex flex-col gap-2">
							<button
								type="button"
								onClick={() => setSearchingLyrics(true)}
								className={cn(
									'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer',
									isFocus
										? 'bg-white/15 hover:bg-white/25 border border-white/25 text-white backdrop-blur-md'
										: 'bg-accent text-accent-foreground hover:opacity-90 shadow-sm'
								)}
							>
								<Search size={13} />
								<span>Попробовать найти текст вручную</span>
							</button>
							<button
								type="button"
								onClick={openLyricsEditor}
								className={cn(
									'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer',
									isFocus
										? 'bg-black/30 hover:bg-white/15 border-white/15 text-white/85'
										: 'bg-accent/15 border-accent/35 text-accent hover:bg-accent/25'
								)}
							>
								<Edit3 size={12} />
								<span>Добавить текст вручную</span>
							</button>
						</div>
					</div>
				</div>
				{searchModalEl}
			</>
		);
	}

	const renderControlsBar = (): React.ReactElement | null => {
		if (!showControls) return null;

		return (
			<div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-2 border-b border-white/10 shrink-0">
				<div className="flex items-center gap-1">
					{(
						[
							['word', 'По словам'],
							['line', 'По строкам'],
							['off', 'Выкл'],
						] as const
					).map(([id, label]) => (
						<button
							key={id}
							type="button"
							onClick={() => handleModeSelect(id)}
							className={cn(
								'px-2.5 py-1 text-xs rounded-lg transition-colors',
								currentMode === id
									? 'bg-accent text-accent-foreground font-medium'
									: 'bg-muted/70 text-muted-foreground hover:text-foreground'
							)}
						>
							{label}
						</button>
					))}
				</div>

				<div className="flex items-center gap-1 flex-wrap">
					<button
						type="button"
						onClick={toggleRomaji}
						className={cn(
							'inline-flex items-center gap-1 px-2 py-1 text-xs rounded-lg transition-colors',
							showRomaji
								? 'bg-accent/20 text-accent border border-accent/40 font-medium'
								: 'bg-muted/70 text-muted-foreground hover:text-foreground'
						)}
						title="Ромадзи / транскрипция произношения (Японский, Корейский, Китайский и др.)"
					>
						<span className="font-mono text-[10px] font-bold">Aa</span>
						<span>Ромадзи</span>
					</button>
					<button
						type="button"
						onClick={toggleTranslation}
						className={cn(
							'inline-flex items-center gap-1 px-2 py-1 text-xs rounded-lg transition-colors',
							showTranslation
								? 'bg-accent/20 text-accent border border-accent/40 font-medium'
								: 'bg-muted/70 text-muted-foreground hover:text-foreground'
						)}
						title="Построчный перевод под оригинальным текстом"
					>
						{translating ? <Loader2 size={11} className="animate-spin" /> : <Languages size={11} />}
						<span>Перевод</span>
					</button>
					{showTranslation && (
						<button
							type="button"
							onClick={cycleTargetLang}
							className="px-1.5 py-1 text-[10px] font-mono font-bold uppercase rounded-lg bg-muted/70 hover:bg-muted text-foreground/80"
							title="Переключить язык перевода (RU / UK / EN)"
						>
							{targetLang}
						</button>
					)}
					<button
						type="button"
						onClick={() => setKaraokeMode(!karaokeMode)}
						className={cn(
							'inline-flex items-center gap-1 px-2 py-1 text-xs rounded-lg transition-colors',
							karaokeMode
								? 'bg-pink-500/20 text-pink-300 border border-pink-400/40 font-medium'
								: 'bg-muted/70 text-muted-foreground hover:text-foreground'
						)}
						title="Караоке / Vocal Remover — приглушает вокал в реальном времени"
					>
						<MicOff size={11} />
						<span>Караоке</span>
					</button>
					<button
						type="button"
						onClick={() => setSearchingLyrics(true)}
						className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-lg bg-muted/70 text-muted-foreground hover:text-foreground transition-colors"
						title="Найти другой текст вручную"
						aria-label="Найти другой текст вручную"
					>
						<Search size={12} />
					</button>
					<button
						type="button"
						onClick={openLyricsEditor}
						className={cn(
							'inline-flex items-center gap-1 px-2 py-1 text-xs rounded-lg transition-colors',
							hasCustomOverride
								? 'bg-accent/20 text-accent border border-accent/40'
								: 'bg-muted/70 text-muted-foreground hover:text-foreground'
						)}
						title="Редактировать или вставить свой текст (LRC / обычный)"
					>
						<Edit3 size={11} />
						<span>Правка</span>
					</button>
				</div>

				{lyrics && lyrics.length > 0 && currentMode !== 'off' && (
					<div className="flex items-center gap-1">
						<button
							type="button"
							onClick={() => void handleSetOffset(-500)}
							className="px-2 py-1 text-xs rounded-lg bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
							title="Сдвинуть текст раньше на 0.5 с"
						>
							-0.5 с
						</button>
						<button
							type="button"
							onClick={() => void handleSetOffset(500)}
							className="px-2 py-1 text-xs rounded-lg bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
							title="Сдвинуть текст позже на 0.5 с"
						>
							+0.5 с
						</button>
						{activeOffsetMs !== 0 && (
							<button
								type="button"
								onClick={() => void handleResetOffset()}
								className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-lg bg-accent/15 text-accent hover:bg-accent/25 transition-colors"
								title="Сбросить сдвиг"
							>
								<RotateCcw size={12} />
								<span>{formatOffsetLabel(activeOffsetMs)}</span>
							</button>
						)}
					</div>
				)}
			</div>
		);
	};

	const renderWordLine = (line: ParsedLyricLine, index: number): React.ReactNode => {
		const isActive = index === activeLineIndex;
		const isPast = activeLineIndex >= 0 && index < activeLineIndex;
		const nextTime = lyrics?.[index + 1]?.time ?? line.time + 4;
		const lineDuration = Math.max(1.2, Math.min(nextTime - line.time, 8));

		if (!isActive) {
			return line.text || '♪';
		}

		if (line.words && line.words.length > 0) {
			return line.words.map((word, wIdx) => {
				const nextWordTime = line.words?.[wIdx + 1]?.time ?? nextTime;
				const wordDur = Math.max(0.18, nextWordTime - word.time);
				const progress = Math.max(0, Math.min(1, (displayTime - word.time) / wordDur));

				return (
					<span
						key={wIdx}
						className={cn(
							'inline-block mr-[0.28em] transition-opacity duration-150',
							isFocus ? 'text-white' : 'text-accent'
						)}
						style={{ opacity: 0.35 + progress * 0.65 }}
					>
						{word.text}
					</span>
				);
			});
		}

		const words = line.text.split(/\s+/).filter(Boolean);
		if (words.length === 0) return '♪';

		const lineProgress = Math.max(0, Math.min(1, (displayTime - line.time) / lineDuration));
		const exactWordPos = lineProgress * words.length;

		return words.map((word, wIdx) => {
			const wordProgress = isPast ? 1 : Math.max(0, Math.min(1, exactWordPos - wIdx));
			return (
				<span
					key={wIdx}
					className={cn(
						'inline-block mr-[0.28em] transition-opacity duration-150',
						isFocus ? 'text-white' : 'text-accent'
					)}
					style={{ opacity: 0.35 + wordProgress * 0.65 }}
				>
					{word}
				</span>
			);
		});
	};

	// Статичный режим или несинхронизированный текст
	if (currentMode === 'off' || !lyrics || lyrics.length === 0) {
		const textLines = plainLyrics
			? plainLyrics.split(/\r?\n/)
			: lyrics
				? lyrics.map(l => l.text)
				: [];

		return (
			<>
				<div
					className={cn(
						'flex flex-col h-full w-full overflow-hidden',
						!isFocus && 'p-3',
						className
					)}
				>
					{renderControlsBar()}
					<div
						ref={scrollContainerRef}
						className={cn(
							'flex-1 overflow-y-auto pr-2',
							isFocus ? 'py-16 space-y-3' : 'space-y-1.5'
						)}
						style={{ scrollbarWidth: 'none' }}
					>
						{!isFocus && (
							<div className="text-center mb-4">
								<p className="text-sm font-medium text-foreground truncate">{currentTrack.title}</p>
								<p className="text-xs text-muted-foreground truncate">{currentTrack.artist}</p>
							</div>
						)}
						{textLines.map((line, idx) => {
							const rom = showRomaji ? romanizations[idx] : '';
							const tr = showTranslation ? translations[idx] : '';
							return (
								<div key={idx} className={cn(!line.trim() && 'h-3')}>
									<p
										className={cn(
											'select-text',
											isFocus
												? 'text-xl xl:text-2xl font-medium leading-relaxed text-white/85'
												: 'text-sm leading-relaxed text-foreground/85'
										)}
									>
										{line}
									</p>
									{rom && (
										<p
											className={cn(
												'font-mono tracking-wide',
												isFocus
													? 'text-sm text-accent/90 mt-0.5'
													: 'text-[11px] text-accent/85 mt-0.5'
											)}
										>
											{rom}
										</p>
									)}
									{tr && (
										<p
											className={cn(
												isFocus
													? 'text-sm text-white/60 mt-0.5'
													: 'text-xs text-muted-foreground mt-0.5'
											)}
										>
											{tr}
										</p>
									)}
								</div>
							);
						})}
					</div>
				</div>
				{searchModalEl}
			</>
		);
	}

	// Синхронизированные режимы: word / line (фиксированный font-size и font-weight — ноль дёрганья)
	return (
		<>
			<div
				className={cn('flex flex-col h-full w-full overflow-hidden', !isFocus && 'p-3', className)}
			>
				{renderControlsBar()}

				<div
					ref={scrollContainerRef}
					className={cn(
						'flex-1 overflow-y-auto overflow-x-hidden pr-2',
						isFocus ? 'py-[26vh] space-y-5' : 'py-10 space-y-2'
					)}
					style={{ scrollbarWidth: 'none' }}
				>
					{!isFocus && (
						<div className="text-center mb-4">
							<p className="text-sm font-medium text-foreground truncate">{currentTrack.title}</p>
							<p className="text-xs text-muted-foreground truncate">{currentTrack.artist}</p>
						</div>
					)}

					{lyrics.map((line, index) => {
						const isActive = index === activeLineIndex;
						const distance = activeLineIndex >= 0 ? Math.abs(index - activeLineIndex) : 0;
						const isFar = activeLineIndex >= 0 && distance > 1;

						return (
							<div
								key={`${line.time}-${index}`}
								ref={el => {
									lineRefs.current[index] = el;
								}}
								onClick={() => handleSeekLine(line.time)}
								title="Перейти к этой строке"
								className={cn(
									'cursor-pointer select-none origin-left transition-[transform,opacity,color,filter] duration-300 ease-out will-change-transform',
									isFocus
										? 'text-2xl xl:text-[28px] font-semibold leading-snug py-0.5'
										: 'text-sm font-medium leading-relaxed px-2.5 py-1.5 rounded-lg',
									isActive
										? isFocus
											? 'text-white opacity-100 scale-[1.03]'
											: 'text-accent bg-accent/10 opacity-100 scale-[1.01]'
										: isFocus
											? cn(
													'text-white/45 hover:text-white/85 hover:opacity-100 hover:blur-0',
													currentMode === 'line' && isFar ? 'opacity-40 blur-[0.8px]' : 'opacity-55'
												)
											: cn(
													'text-foreground/55 hover:text-foreground hover:bg-muted/40 hover:blur-0',
													currentMode === 'line' && isFar && 'blur-[0.5px]'
												)
								)}
							>
								<div>{currentMode === 'word' ? renderWordLine(line, index) : line.text || '♪'}</div>
								{showRomaji && romanizations[index] && (
									<div
										className={cn(
											'font-mono tracking-wide font-normal',
											isFocus
												? 'text-sm xl:text-base text-accent/95 mt-1'
												: 'text-[11px] text-accent/85 mt-0.5'
										)}
									>
										{romanizations[index]}
									</div>
								)}
								{showTranslation && translations[index] && (
									<div
										className={cn(
											'font-normal',
											isFocus
												? 'text-sm xl:text-base text-white/65 mt-0.5'
												: 'text-[11px] text-muted-foreground mt-0.5'
										)}
									>
										{translations[index]}
									</div>
								)}
							</div>
						);
					})}
				</div>
			</div>
			{searchModalEl}
		</>
	);
}
