import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, X, Loader2, Music, CheckCircle2, Edit3, AlertCircle } from 'lucide-react';
import { unisono, type ManualLyricsCandidate } from '../unisono';
import { cn } from '@renderer/lib/utils';

interface ManualLyricsSearchModalProps {
	trackArtist: string;
	trackTitle: string;
	onClose: () => void;
	onSelect: (result: {
		syncedLyrics?: string;
		plainLyrics?: string;
		source?: string;
		offsetMs?: number;
	}) => void;
	onSwitchToManualEdit: () => void;
}

function buildInitialQuery(artist: string, title: string): string {
	const cleanedTitle = title
		.replace(/[\u200B-\u200F\uFEFF]/g, '')
		.replace(/[\p{Extended_Pictographic}\uFE0F]/gu, ' ')
		.replace(/#[\p{L}\p{N}_-]+/gu, ' ')
		.replace(/\s*(?:\([^)]*\)|\[[^\]]*\])/g, ' ')
		.replace(/\s*\b(?:prod\.?|produced)\s*(?:by\s+)?[^|]+$/i, '')
		.replace(/\s*\|\s*.+$/, '')
		.replace(/\s+/g, ' ')
		.trim();
	const safeTitle = cleanedTitle || title.trim();
	const safeArtist = artist.trim();
	if (
		!safeArtist ||
		/^(unknown|unknown artist|неизвестный исполнитель)$/i.test(safeArtist) ||
		safeTitle.toLowerCase().includes(safeArtist.toLowerCase())
	) {
		return safeTitle;
	}
	return `${safeArtist} ${safeTitle}`.trim();
}

function formatDuration(sec?: number): string | null {
	if (!sec || !Number.isFinite(sec) || sec <= 0) return null;
	const m = Math.floor(sec / 60);
	const s = Math.floor(sec % 60);
	return `${m}:${String(s).padStart(2, '0')}`;
}

function sourceBadgeLabel(source: ManualLyricsCandidate['source']): string {
	if (source === 'lrclib') return 'LRCLIB';
	if (source === 'genius') return 'Genius';
	if (source === 'netease') return 'NetEase';
	return 'KuGou';
}

export function ManualLyricsSearchModal({
	trackArtist,
	trackTitle,
	onClose,
	onSelect,
	onSwitchToManualEdit,
}: ManualLyricsSearchModalProps): React.ReactElement {
	const [query, setQuery] = useState(() => buildInitialQuery(trackArtist, trackTitle));
	const [results, setResults] = useState<ManualLyricsCandidate[]>([]);
	const [loading, setLoading] = useState(false);
	const [searched, setSearched] = useState(false);
	const [selectingId, setSelectingId] = useState<string | null>(null);
	const [errorMsg, setErrorMsg] = useState<string | null>(null);
	const inputRef = useRef<HTMLInputElement>(null);

	const runSearch = async (rawQuery: string): Promise<void> => {
		const q = rawQuery.trim();
		if (q.length < 2) return;
		setLoading(true);
		setErrorMsg(null);
		setSearched(true);
		try {
			const list = await unisono.lyrics.searchCandidates(q);
			setResults(list);
		} catch (e) {
			setErrorMsg(e instanceof Error ? e.message : 'Ошибка поиска текстов');
			setResults([]);
		} finally {
			setLoading(false);
		}
	};

	useEffect(() => {
		const initial = buildInitialQuery(trackArtist, trackTitle);
		setQuery(initial);
		inputRef.current?.focus();
		inputRef.current?.select();
		void runSearch(initial);
	}, [trackArtist, trackTitle]);

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent): void => {
			if (e.key === 'Escape') {
				e.stopPropagation();
				e.stopImmediatePropagation();
				onClose();
			}
		};
		window.addEventListener('keydown', onKeyDown, true);
		return () => window.removeEventListener('keydown', onKeyDown, true);
	}, [onClose]);

	const handlePick = async (item: ManualLyricsCandidate): Promise<void> => {
		if (selectingId) return;
		setSelectingId(item.id);
		setErrorMsg(null);
		try {
			const res = await unisono.lyrics.selectCandidate(item, trackArtist, trackTitle);
			if (res.error || (!res.syncedLyrics && !res.plainLyrics)) {
				setErrorMsg(res.error || 'Не удалось загрузить этот текст — попробуй другой вариант');
				return;
			}
			onSelect(res);
		} catch (e) {
			setErrorMsg(e instanceof Error ? e.message : 'Ошибка загрузки выбранного текста');
		} finally {
			setSelectingId(null);
		}
	};

	return createPortal(
		<div
			className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/65 backdrop-blur-md p-4 animate-in fade-in duration-150"
			onMouseDown={e => {
				if (e.target === e.currentTarget) onClose();
			}}
		>
			<div className="w-full max-w-lg rounded-2xl border border-white/15 bg-card/95 backdrop-blur-2xl shadow-[0_24px_70px_rgba(0,0,0,0.65)] text-foreground overflow-hidden flex flex-col max-h-[82vh]">
				{/* Header */}
				<div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-white/10">
					<div className="min-w-0">
						<h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
							<Search size={15} className="text-accent shrink-0" />
							<span>Поиск текста вручную</span>
						</h3>
						<p className="text-[11px] text-muted-foreground truncate mt-0.5">
							Для трека: «{trackTitle}» — {trackArtist}
						</p>
					</div>
					<button
						type="button"
						onClick={onClose}
						className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-white/10 transition-colors shrink-0"
						aria-label="Закрыть поиск текста"
					>
						<X size={16} />
					</button>
				</div>

				{/* Search bar */}
				<form
					onSubmit={e => {
						e.preventDefault();
						void runSearch(query);
					}}
					className="flex items-center gap-2 px-4 py-3 border-b border-white/10"
				>
					<div className="relative flex-1 min-w-0">
						<Search
							size={14}
							className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
						/>
						<input
							ref={inputRef}
							type="text"
							value={query}
							onChange={e => setQuery(e.target.value)}
							placeholder="Например: Flower Touch Cowboy Cliqua"
							className="w-full pl-8 pr-3 py-2 rounded-xl bg-background/85 border border-border/80 text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-accent"
						/>
					</div>
					<button
						type="submit"
						disabled={loading || query.trim().length < 2}
						className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-45 transition-opacity shrink-0"
					>
						{loading ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
						<span>Найти</span>
					</button>
				</form>

				{/* Error */}
				{errorMsg && (
					<div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
						<AlertCircle size={14} className="shrink-0" />
						<span>{errorMsg}</span>
					</div>
				)}

				{/* Results */}
				<div className="flex-1 overflow-y-auto px-4 py-3 space-y-1.5 min-h-[180px]">
					{loading && results.length === 0 ? (
						<div className="flex flex-col items-center justify-center py-10 text-muted-foreground gap-2">
							<Loader2 size={22} className="animate-spin text-accent" />
							<span className="text-xs">Ищем на LRCLIB, Genius, NetEase и KuGou...</span>
						</div>
					) : results.length > 0 ? (
						results.map(item => {
							const dur = formatDuration(item.duration);
							const isBusy = selectingId === item.id;
							return (
								<button
									key={item.id}
									type="button"
									disabled={Boolean(selectingId)}
									onClick={() => void handlePick(item)}
									className={cn(
										'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-left transition-all',
										isBusy
											? 'bg-accent/20 border-accent/60'
											: 'bg-background/55 border-white/10 hover:bg-white/10 hover:border-accent/40 disabled:opacity-50'
									)}
								>
									<div className="w-8 h-8 rounded-lg bg-accent/15 text-accent flex items-center justify-center shrink-0">
										{isBusy ? <Loader2 size={15} className="animate-spin" /> : <Music size={15} />}
									</div>
									<div className="flex-1 min-w-0">
										<p className="text-xs font-semibold text-foreground truncate">{item.title}</p>
										<p className="text-[11px] text-muted-foreground truncate mt-0.5">
											{item.artist}
										</p>
									</div>
									<div className="flex items-center gap-1.5 shrink-0">
										{dur && (
											<span className="text-[10px] tabular-nums text-muted-foreground">{dur}</span>
										)}
										{item.hasSynced && (
											<span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 font-medium">
												<CheckCircle2 size={10} />
												<span>Синхр.</span>
											</span>
										)}
										<span className="text-[10px] px-1.5 py-0.5 rounded-md bg-white/10 text-foreground/80 font-medium">
											{sourceBadgeLabel(item.source)}
										</span>
									</div>
								</button>
							);
						})
					) : searched && !loading ? (
						<div className="flex flex-col items-center justify-center py-10 text-center text-muted-foreground gap-1.5">
							<Music size={24} className="opacity-40" />
							<p className="text-xs font-medium text-foreground/80">Ничего не нашлось</p>
							<p className="text-[11px] max-w-xs">
								Попробуй ввести только название песни или настоящее имя артиста без тегов и скобок.
							</p>
						</div>
					) : null}
				</div>

				{/* Footer */}
				<div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-white/10 bg-background/40">
					<span className="text-[10px] text-muted-foreground">
						Выбранный текст запомнится для этого трека
					</span>
					<button
						type="button"
						onClick={onSwitchToManualEdit}
						className="inline-flex items-center gap-1.5 text-xs text-accent hover:underline font-medium shrink-0"
					>
						<Edit3 size={12} />
						<span>Вставить вручную</span>
					</button>
				</div>
			</div>
		</div>,
		document.body
	);
}
