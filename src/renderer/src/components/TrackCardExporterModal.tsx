import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Download, Copy, Check, Image as ImageIcon, Sparkles, Quote } from 'lucide-react';
import type { Track } from '../audio/PlayerEngine';
import { unisono } from '../unisono';
import { cn } from '../lib/utils';

type CardStyleId = 'dark-glass' | 'vinyl-poster' | 'neon-pulse' | 'minimal-light';
type CardAspect = 'square' | 'story';

interface TrackCardExporterModalProps {
	open: boolean;
	track: Track | null;
	onClose: () => void;
}

function upgradeArtworkToHd(raw?: string): string {
	if (!raw) return '';
	let url = raw.trim();
	if (url.includes('mzstatic.com')) {
		url = url.replace(/\/\d+x\d+bb\./i, '/1200x1200bb.');
	} else if (url.includes('googleusercontent.com')) {
		url = url.replace(/=w\d+-h\d+[^&]*/i, '=w1200-h1200-l90-rj');
	} else if (url.includes('sndcdn.com')) {
		url = url.replace(/-large\./i, '-t500x500.');
	}
	return url;
}

function parseLyricLines(synced?: string, plain?: string): string[] {
	const raw = synced || plain || '';
	if (!raw) return [];
	return raw
		.split(/\r?\n/)
		.map(line => line.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim())
		.filter(line => line.length >= 4 && !/^\[.*\]$/.test(line))
		.slice(0, 60);
}

async function loadImageCorsSafe(url: string): Promise<HTMLImageElement | null> {
	if (!url) return null;
	const tryLoad = (src: string): Promise<HTMLImageElement> =>
		new Promise((resolve, reject) => {
			const img = new Image();
			img.crossOrigin = 'anonymous';
			img.onload = () => resolve(img);
			img.onerror = () => reject(new Error('load failed'));
			img.src = src;
		});

	try {
		return await tryLoad(url);
	} catch {
		try {
			const proxied = `http://127.0.0.1:9090/stream?url=${encodeURIComponent(url)}`;
			return await tryLoad(proxied);
		} catch {
			return null;
		}
	}
}

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
	const words = text.split(/\s+/);
	const lines: string[] = [];
	let current = '';
	for (const w of words) {
		const candidate = current ? `${current} ${w}` : w;
		if (ctx.measureText(candidate).width <= maxWidth) {
			current = candidate;
		} else {
			if (current) lines.push(current);
			current = w;
		}
	}
	if (current) lines.push(current);
	return lines;
}

export function TrackCardExporterModal({
	open,
	track,
	onClose,
}: TrackCardExporterModalProps): React.ReactElement | null {
	const canvasRef = useRef<HTMLCanvasElement | null>(null);
	const [cardStyle, setCardStyle] = useState<CardStyleId>('dark-glass');
	const [aspect, setAspect] = useState<CardAspect>('square');
	const [lyricLines, setLyricLines] = useState<string[]>([]);
	const [selectedLines, setSelectedLines] = useState<number[]>([]);
	const [customQuote, setCustomQuote] = useState('');
	const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
	const [coverMeta, setCoverMeta] = useState<{ w: number; h: number } | null>(null);
	const [copied, setCopied] = useState(false);

	const hdCoverUrl = upgradeArtworkToHd(track?.artwork);

	useEffect(() => {
		if (!open || !track) return;
		let alive = true;
		setLoadedImg(null);
		setCoverMeta(null);
		setSelectedLines([]);
		setCustomQuote('');

		if (hdCoverUrl) {
			void loadImageCorsSafe(hdCoverUrl).then(img => {
				if (!alive) return;
				setLoadedImg(img);
				if (img) setCoverMeta({ w: img.naturalWidth, h: img.naturalHeight });
			});
		}

		void unisono.lyrics
			.get(track.artist || '', track.title || '')
			.then(res => {
				if (!alive) return;
				const parsed = parseLyricLines(res.syncedLyrics, res.plainLyrics);
				setLyricLines(parsed);
				if (parsed.length >= 2) {
					setSelectedLines([0, 1]);
				}
			})
			.catch(() => {
				if (alive) setLyricLines([]);
			});

		return () => {
			alive = false;
		};
	}, [open, track, hdCoverUrl]);

	const activeQuote = customQuote.trim()
		? customQuote.trim().split(/\r?\n/).slice(0, 4)
		: selectedLines
				.slice()
				.sort((a, b) => a - b)
				.map(i => lyricLines[i])
				.filter(Boolean);

	useEffect(() => {
		if (!open || !track) return;
		const canvas = canvasRef.current;
		if (!canvas) return;
		const W = 1080;
		const H = aspect === 'story' ? 1350 : 1080;
		canvas.width = W;
		canvas.height = H;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		// Background
		if (cardStyle === 'minimal-light') {
			ctx.fillStyle = '#f5f4f8';
			ctx.fillRect(0, 0, W, H);
		} else if (cardStyle === 'neon-pulse') {
			const g = ctx.createLinearGradient(0, 0, W, H);
			g.addColorStop(0, '#090616');
			g.addColorStop(0.5, '#251042');
			g.addColorStop(1, '#091a2d');
			ctx.fillStyle = g;
			ctx.fillRect(0, 0, W, H);
		} else if (cardStyle === 'vinyl-poster') {
			const g = ctx.createLinearGradient(0, 0, 0, H);
			g.addColorStop(0, '#181412');
			g.addColorStop(1, '#0b0a09');
			ctx.fillStyle = g;
			ctx.fillRect(0, 0, W, H);
		} else {
			// dark-glass with blurred artwork backdrop
			ctx.fillStyle = '#0d0c18';
			ctx.fillRect(0, 0, W, H);
			if (loadedImg) {
				ctx.save();
				ctx.filter = 'blur(56px) brightness(0.45) saturate(1.4)';
				ctx.drawImage(loadedImg, -100, -100, W + 200, H + 200);
				ctx.restore();
			}
		}

		const isLight = cardStyle === 'minimal-light';
		const fg = isLight ? '#14131a' : '#ffffff';
		const subFg = isLight ? 'rgba(20,19,26,0.62)' : 'rgba(255,255,255,0.68)';
		const accent =
			cardStyle === 'neon-pulse' ? '#e879f9' : cardStyle === 'vinyl-poster' ? '#f59e0b' : '#a855f7';

		// Card container frame
		const pad = 72;
		ctx.save();
		ctx.fillStyle = isLight ? 'rgba(255,255,255,0.92)' : 'rgba(15, 14, 24, 0.72)';
		ctx.strokeStyle = isLight ? 'rgba(20,19,26,0.1)' : 'rgba(255,255,255,0.14)';
		ctx.lineWidth = 2;
		ctx.beginPath();
		ctx.roundRect(pad, pad, W - pad * 2, H - pad * 2, 42);
		ctx.fill();
		ctx.stroke();
		ctx.restore();

		// Cover + track header
		const coverSize =
			activeQuote.length > 0 ? (aspect === 'story' ? 320 : 220) : aspect === 'story' ? 540 : 460;
		const coverX = activeQuote.length > 0 ? pad + 56 : Math.round((W - coverSize) / 2);
		const coverY = pad + 56;

		if (cardStyle === 'vinyl-poster') {
			// Draw vinyl disc peeking from right of cover
			const cx = coverX + coverSize * 0.85;
			const cy = coverY + coverSize / 2;
			const r = coverSize * 0.47;
			ctx.save();
			ctx.beginPath();
			ctx.arc(cx, cy, r, 0, Math.PI * 2);
			ctx.fillStyle = '#09090b';
			ctx.fill();
			ctx.strokeStyle = 'rgba(255,255,255,0.12)';
			ctx.lineWidth = 3;
			ctx.stroke();
			ctx.beginPath();
			ctx.arc(cx, cy, r * 0.32, 0, Math.PI * 2);
			ctx.fillStyle = accent;
			ctx.fill();
			ctx.restore();
		}

		ctx.save();
		ctx.beginPath();
		ctx.roundRect(coverX, coverY, coverSize, coverSize, 28);
		ctx.clip();
		if (loadedImg) {
			ctx.drawImage(loadedImg, coverX, coverY, coverSize, coverSize);
		} else {
			ctx.fillStyle = 'rgba(168,85,247,0.22)';
			ctx.fillRect(coverX, coverY, coverSize, coverSize);
		}
		ctx.restore();

		// Title & artist placement
		if (activeQuote.length > 0) {
			const tx = coverX + coverSize + 40;
			const maxW = W - pad - 56 - tx;
			ctx.fillStyle = fg;
			ctx.font = '800 44px "Segoe UI", sans-serif';
			const titleLines = wrapCanvasText(ctx, track.title || 'Без названия', maxW).slice(0, 2);
			titleLines.forEach((ln, idx) => {
				ctx.fillText(ln, tx, coverY + 76 + idx * 54);
			});
			ctx.fillStyle = subFg;
			ctx.font = '500 30px "Segoe UI", sans-serif';
			ctx.fillText(
				(track.artist || '').slice(0, 34),
				tx,
				coverY + 76 + titleLines.length * 54 + 14
			);

			// Lyrics Quote Block
			const quoteTop = coverY + coverSize + 72;
			ctx.fillStyle = accent;
			ctx.fillRect(pad + 56, quoteTop - 28, 72, 6);

			ctx.fillStyle = fg;
			ctx.font = '700 44px "Segoe UI", sans-serif';
			let cursorY = quoteTop + 44;
			const quoteMaxW = W - (pad + 56) * 2;
			for (const qLine of activeQuote.slice(0, 4)) {
				const wrapped = wrapCanvasText(ctx, qLine, quoteMaxW);
				for (const wl of wrapped) {
					if (cursorY > H - pad - 120) break;
					ctx.fillText(wl, pad + 56, cursorY);
					cursorY += 58;
				}
				cursorY += 12;
			}
		} else {
			// Centered poster without quote
			const centerX = W / 2;
			ctx.textAlign = 'center';
			ctx.fillStyle = fg;
			ctx.font = '800 52px "Segoe UI", sans-serif';
			ctx.fillText((track.title || '').slice(0, 30), centerX, coverY + coverSize + 96);
			ctx.fillStyle = subFg;
			ctx.font = '500 34px "Segoe UI", sans-serif';
			ctx.fillText((track.artist || '').slice(0, 38), centerX, coverY + coverSize + 150);
			ctx.textAlign = 'left';
		}

		// Footer branding
		ctx.fillStyle = accent;
		ctx.font = '800 24px "Segoe UI", sans-serif';
		ctx.fillText('UNISONO', pad + 56, H - pad - 44);
		ctx.fillStyle = subFg;
		ctx.font = '500 20px "Segoe UI", sans-serif';
		ctx.textAlign = 'right';
		ctx.fillText('Desktop Music Player', W - pad - 56, H - pad - 44);
		ctx.textAlign = 'left';
	}, [open, track, cardStyle, aspect, loadedImg, activeQuote]);

	if (!open || !track) return null;

	const handleDownloadCard = (): void => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const a = document.createElement('a');
		a.href = canvas.toDataURL('image/png');
		const safeName = `${track.artist}-${track.title}`.replace(/[^a-zA-Zа-яА-Я0-9_-]+/g, '_');
		a.download = `unisono-card-${safeName.slice(0, 48)}.png`;
		a.click();
	};

	const handleCopyCard = async (): Promise<void> => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		try {
			const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
			if (!blob) return;
			await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1800);
		} catch {
			handleDownloadCard();
		}
	};

	const handleDownloadHdCover = (): void => {
		if (!loadedImg) return;
		const c = document.createElement('canvas');
		c.width = loadedImg.naturalWidth;
		c.height = loadedImg.naturalHeight;
		const ctx = c.getContext('2d');
		if (!ctx) return;
		ctx.drawImage(loadedImg, 0, 0);
		const a = document.createElement('a');
		a.href = c.toDataURL('image/png');
		const safeName = `${track.artist}-${track.title}`.replace(/[^a-zA-Zа-яА-Я0-9_-]+/g, '_');
		a.download = `cover-hd-${safeName.slice(0, 48)}.png`;
		a.click();
	};

	const toggleLyricLine = (idx: number): void => {
		setSelectedLines(prev => {
			if (prev.includes(idx)) return prev.filter(i => i !== idx);
			if (prev.length >= 4) return [...prev.slice(1), idx];
			return [...prev, idx];
		});
	};

	return createPortal(
		<div
			className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/70 backdrop-blur-md p-4"
			onClick={onClose}
		>
			<div
				className="w-[min(920px,calc(100vw-32px))] max-h-[calc(100vh-32px)] overflow-y-auto rounded-3xl border border-border/80 bg-card/95 backdrop-blur-2xl shadow-2xl p-5 grid grid-cols-1 md:grid-cols-[340px_1fr] gap-5"
				onClick={e => e.stopPropagation()}
			>
				{/* Left: Live Canvas Preview */}
				<div className="flex flex-col items-center gap-3">
					<div className="w-full rounded-2xl overflow-hidden border border-border/60 bg-black/40 shadow-xl flex items-center justify-center">
						<canvas ref={canvasRef} className="w-full h-auto max-h-[420px] object-contain block" />
					</div>

					<div className="flex items-center gap-2 w-full">
						<button
							type="button"
							onClick={handleDownloadCard}
							className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 transition-opacity"
						>
							<Download size={14} />
							<span>Скачать PNG</span>
						</button>
						<button
							type="button"
							onClick={() => void handleCopyCard()}
							className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-background/80 border border-border/70 hover:bg-muted text-xs font-medium text-foreground transition-colors"
						>
							{copied ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
							<span>{copied ? 'Скопировано' : 'Копировать'}</span>
						</button>
					</div>

					{loadedImg && (
						<button
							type="button"
							onClick={handleDownloadHdCover}
							className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-background/60 border border-border/60 hover:bg-muted text-[11px] font-medium text-foreground/85 transition-colors"
						>
							<ImageIcon size={13} className="text-accent" />
							<span>
								HD Cover Grabber — скачать обложку
								{coverMeta ? ` (${coverMeta.w}×${coverMeta.h})` : ''}
							</span>
						</button>
					)}
				</div>

				{/* Right: Style & Lyrics Controls */}
				<div className="flex flex-col gap-4 min-w-0">
					<div className="flex items-center justify-between gap-2">
						<div className="flex items-center gap-2">
							<Sparkles size={16} className="text-accent" />
							<h2 className="text-base font-semibold text-foreground">Экспорт карточки трека</h2>
						</div>
						<button
							type="button"
							onClick={onClose}
							className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60"
							aria-label="Закрыть"
						>
							<X size={16} />
						</button>
					</div>

					{/* Style selector */}
					<div className="space-y-1.5">
						<span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
							Стиль карточки
						</span>
						<div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
							{(
								[
									{ id: 'dark-glass', label: 'Dark Glass' },
									{ id: 'vinyl-poster', label: 'Vinyl Poster' },
									{ id: 'neon-pulse', label: 'Neon Pulse' },
									{ id: 'minimal-light', label: 'Minimal Light' },
								] as Array<{ id: CardStyleId; label: string }>
							).map(st => (
								<button
									key={st.id}
									type="button"
									onClick={() => setCardStyle(st.id)}
									className={cn(
										'px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-all',
										cardStyle === st.id
											? 'border-accent bg-accent/20 text-foreground'
											: 'border-border/70 bg-background/65 text-foreground/75 hover:text-foreground'
									)}
								>
									{st.label}
								</button>
							))}
						</div>
					</div>

					{/* Aspect selector */}
					<div className="flex items-center gap-2">
						<span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
							Формат:
						</span>
						{(
							[
								{ id: 'square', label: 'Квадрат 1:1' },
								{ id: 'story', label: 'Постер 4:5' },
							] as Array<{ id: CardAspect; label: string }>
						).map(opt => (
							<button
								key={opt.id}
								type="button"
								onClick={() => setAspect(opt.id)}
								className={cn(
									'px-3 py-1 rounded-lg border text-xs font-medium transition-colors',
									aspect === opt.id
										? 'border-accent bg-accent/20 text-foreground'
										: 'border-border/70 bg-background/65 text-foreground/75'
								)}
							>
								{opt.label}
							</button>
						))}
					</div>

					{/* Lyrics picker */}
					<div className="space-y-1.5 flex-1 min-h-0 flex flex-col">
						<div className="flex items-center justify-between">
							<span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
								<Quote size={12} className="text-accent" />
								<span>Строчки из текста (до 4 строк)</span>
							</span>
							{selectedLines.length > 0 && (
								<button
									type="button"
									onClick={() => setSelectedLines([])}
									className="text-[11px] text-muted-foreground hover:text-foreground"
								>
									Убрать цитату
								</button>
							)}
						</div>

						{lyricLines.length > 0 ? (
							<div className="max-h-44 overflow-y-auto rounded-xl border border-border/70 bg-background/60 p-2 space-y-1">
								{lyricLines.map((line, idx) => {
									const picked = selectedLines.includes(idx);
									return (
										<button
											key={`${idx}-${line.slice(0, 12)}`}
											type="button"
											onClick={() => toggleLyricLine(idx)}
											className={cn(
												'w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors',
												picked
													? 'bg-accent/25 text-foreground font-medium border border-accent/45'
													: 'text-foreground/75 hover:bg-muted/60 hover:text-foreground'
											)}
										>
											{line}
										</button>
									);
								})}
							</div>
						) : (
							<p className="text-xs text-muted-foreground">
								Текст для этого трека не найден — можешь вписать свою цитату ниже или сделать чистый
								постер с обложкой.
							</p>
						)}

						<textarea
							rows={2}
							value={customQuote}
							onChange={e => setCustomQuote(e.target.value)}
							placeholder="Или напиши свою строчку для карточки..."
							className="w-full px-3 py-2 rounded-xl bg-background/75 border border-border/70 text-xs text-foreground placeholder:text-foreground/45 focus:outline-none focus:border-accent resize-none mt-1"
						/>
					</div>
				</div>
			</div>
		</div>,
		document.body
	);
}
