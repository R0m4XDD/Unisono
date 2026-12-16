import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
	SlidersHorizontal,
	Activity,
	FileText,
	Film,
	Focus,
	PictureInPicture2,
	Ghost,
	Share2,
	BookmarkPlus,
	Check,
	Sparkles,
} from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import { VISUALIZER_LABELS, type VisualizerMode } from './AudioVisualizer';

export interface UnisonoActionDeckProps {
	hasTrack: boolean;
	currentTime: number;
	eqOrFxActive: boolean;
	visualizerMode: VisualizerMode;
	mvOpen: boolean;
	ghostMode: boolean;
	variant?: 'bar' | 'island';
	onOpenStudio: () => void;
	onCycleVisualizer: () => void;
	onOpenLyrics: () => void;
	onToggleMv: () => void;
	onOpenFocus: () => void;
	onToggleMiniPlayer: () => void;
	onToggleGhostMode: () => void;
	onOpenShareCard: () => void;
	onAddBookmark: () => void;
}

type DeckActionId =
	'studio' | 'visualizer' | 'lyrics' | 'mv' | 'focus' | 'mini' | 'ghost' | 'share' | 'bookmark';

interface DeckActionItem {
	id: DeckActionId;
	label: string;
	shortStatus?: string;
	active?: boolean;
	disabled?: boolean;
	titlePreview: string;
	description: string;
	tip: string;
	Icon: React.ComponentType<{ size?: string | number; className?: string }>;
	run: () => void;
	keepOpen?: boolean;
}

function formatSec(sec: number): string {
	if (!Number.isFinite(sec) || sec < 0) return '0:00';
	const m = Math.floor(sec / 60);
	const s = Math.floor(sec % 60);
	return `${m}:${s.toString().padStart(2, '0')}`;
}

function ActionMiniPreview({ id }: { id: DeckActionId }): React.ReactElement {
	switch (id) {
		case 'studio':
			return (
				<svg
					viewBox="0 0 180 96"
					className="w-full h-24 rounded-xl bg-background/70 border border-border/50"
				>
					<rect x="14" y="16" width="152" height="64" rx="10" fill="rgba(255,255,255,0.03)" />
					{[28, 50, 72, 94, 116, 138, 154].map((x, idx) => {
						const knobY = [34, 52, 28, 44, 60, 32, 48][idx];
						return (
							<g key={x}>
								<rect x={x} y="24" width="3" height="48" rx="1.5" fill="rgba(255,255,255,0.14)" />
								<rect
									x={x}
									y={knobY}
									width="3"
									height={72 - knobY}
									rx="1.5"
									fill="rgb(var(--accent, 139 92 246))"
								/>
								<circle cx={x + 1.5} cy={knobY} r="4.5" fill="#fff" />
							</g>
						);
					})}
				</svg>
			);
		case 'visualizer':
			return (
				<svg
					viewBox="0 0 180 96"
					className="w-full h-24 rounded-xl bg-background/70 border border-border/50"
				>
					{[14, 24, 34, 44, 54, 64, 74, 84, 94, 104, 114, 124, 134, 144, 154, 164].map((x, i) => {
						const h = [18, 32, 46, 28, 56, 40, 62, 48, 36, 58, 44, 30, 50, 34, 24, 16][i];
						return (
							<rect
								key={x}
								x={x}
								y={80 - h}
								width="6"
								height={h}
								rx="3"
								fill="rgb(var(--accent, 139 92 246))"
								opacity={0.45 + (h / 64) * 0.55}
							/>
						);
					})}
				</svg>
			);
		case 'lyrics':
			return (
				<svg
					viewBox="0 0 180 96"
					className="w-full h-24 rounded-xl bg-background/70 border border-border/50"
				>
					<rect x="24" y="18" width="96" height="6" rx="3" fill="rgba(255,255,255,0.22)" />
					<rect
						x="24"
						y="34"
						width="132"
						height="10"
						rx="5"
						fill="rgb(var(--accent, 139 92 246))"
					/>
					<rect x="24" y="50" width="84" height="5" rx="2.5" fill="rgba(255,255,255,0.45)" />
					<rect x="24" y="64" width="114" height="6" rx="3" fill="rgba(255,255,255,0.2)" />
					<rect x="24" y="76" width="70" height="5" rx="2.5" fill="rgba(255,255,255,0.14)" />
				</svg>
			);
		case 'mv':
			return (
				<svg
					viewBox="0 0 180 96"
					className="w-full h-24 rounded-xl bg-background/70 border border-border/50"
				>
					<rect
						x="22"
						y="12"
						width="136"
						height="72"
						rx="10"
						fill="rgba(var(--accent, 139 92 246), 0.22)"
						stroke="rgba(255,255,255,0.2)"
					/>
					<circle cx="90" cy="48" r="16" fill="rgba(0,0,0,0.55)" />
					<polygon points="85,40 100,48 85,56" fill="#fff" />
					<rect x="34" y="72" width="112" height="3" rx="1.5" fill="rgba(255,255,255,0.25)" />
					<rect
						x="34"
						y="72"
						width="54"
						height="3"
						rx="1.5"
						fill="rgb(var(--accent, 139 92 246))"
					/>
				</svg>
			);
		case 'focus':
			return (
				<svg
					viewBox="0 0 180 96"
					className="w-full h-24 rounded-xl bg-background/70 border border-border/50"
				>
					<circle
						cx="90"
						cy="44"
						r="24"
						fill="rgba(var(--accent, 139 92 246), 0.35)"
						stroke="rgb(var(--accent, 139 92 246))"
						strokeWidth="2"
					/>
					<circle cx="90" cy="44" r="6" fill="#0f0f17" />
					<rect x="52" y="76" width="76" height="5" rx="2.5" fill="rgba(255,255,255,0.7)" />
				</svg>
			);
		case 'mini':
			return (
				<svg
					viewBox="0 0 180 96"
					className="w-full h-24 rounded-xl bg-background/70 border border-border/50"
				>
					<rect
						x="14"
						y="12"
						width="152"
						height="72"
						rx="8"
						fill="rgba(255,255,255,0.04)"
						stroke="rgba(255,255,255,0.12)"
						strokeDasharray="4 3"
					/>
					<rect
						x="78"
						y="42"
						width="80"
						height="34"
						rx="9"
						fill="rgba(18,18,28,0.95)"
						stroke="rgb(var(--accent, 139 92 246))"
						strokeWidth="1.5"
					/>
					<rect x="85" y="49" width="18" height="18" rx="4" fill="rgb(var(--accent, 139 92 246))" />
					<rect x="108" y="52" width="38" height="4" rx="2" fill="#fff" />
					<rect x="108" y="60" width="26" height="3" rx="1.5" fill="rgba(255,255,255,0.45)" />
				</svg>
			);
		case 'ghost':
			return (
				<svg
					viewBox="0 0 180 96"
					className="w-full h-24 rounded-xl bg-background/70 border border-border/50"
				>
					<circle cx="90" cy="48" r="28" fill="rgba(var(--accent, 139 92 246), 0.16)" />
					<path
						d="M72 56 V44 a18 18 0 0 1 36 0 v12 l-6 -4 l-6 4 l-6 -4 l-6 4 l-6 -4 z"
						fill="rgb(var(--accent, 139 92 246))"
						opacity="0.9"
					/>
					<circle cx="84" cy="44" r="2.5" fill="#09090b" />
					<circle cx="96" cy="44" r="2.5" fill="#09090b" />
				</svg>
			);
		case 'share':
			return (
				<svg
					viewBox="0 0 180 96"
					className="w-full h-24 rounded-xl bg-background/70 border border-border/50"
				>
					<rect
						x="52"
						y="10"
						width="76"
						height="76"
						rx="12"
						fill="rgba(var(--accent, 139 92 246), 0.35)"
						stroke="rgba(255,255,255,0.3)"
					/>
					<rect x="62" y="18" width="22" height="22" rx="5" fill="#fff" opacity="0.85" />
					<rect x="90" y="22" width="28" height="4" rx="2" fill="#fff" />
					<rect x="90" y="30" width="20" height="3" rx="1.5" fill="rgba(255,255,255,0.55)" />
					<rect x="62" y="50" width="56" height="4" rx="2" fill="#fff" opacity="0.9" />
					<rect x="62" y="58" width="44" height="4" rx="2" fill="#fff" opacity="0.7" />
					<rect x="62" y="66" width="50" height="4" rx="2" fill="#fff" opacity="0.5" />
				</svg>
			);
		case 'bookmark':
			return (
				<svg
					viewBox="0 0 180 96"
					className="w-full h-24 rounded-xl bg-background/70 border border-border/50"
				>
					<rect x="20" y="56" width="140" height="6" rx="3" fill="rgba(255,255,255,0.16)" />
					<rect x="20" y="56" width="78" height="6" rx="3" fill="rgb(var(--accent, 139 92 246))" />
					<path d="M98 24 h14 v22 l-7 -5 l-7 5 z" fill="#facc15" />
					<circle cx="98" cy="59" r="5" fill="#facc15" />
				</svg>
			);
	}
}

export function UnisonoActionDeck({
	hasTrack,
	currentTime,
	eqOrFxActive,
	visualizerMode,
	mvOpen,
	ghostMode,
	variant = 'bar',
	onOpenStudio,
	onCycleVisualizer,
	onOpenLyrics,
	onToggleMv,
	onOpenFocus,
	onToggleMiniPlayer,
	onToggleGhostMode,
	onOpenShareCard,
	onAddBookmark,
}: UnisonoActionDeckProps): React.ReactElement {
	const [open, setOpen] = useState(false);
	const [hoveredId, setHoveredId] = useState<DeckActionId>('studio');
	const [bookmarkFlash, setBookmarkFlash] = useState(false);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const panelRef = useRef<HTMLDivElement>(null);
	const [pos, setPos] = useState<{ top: number; left: number; ready: boolean }>({
		top: 0,
		left: 0,
		ready: false,
	});

	const activeCount =
		(eqOrFxActive ? 1 : 0) +
		(ghostMode ? 1 : 0) +
		(mvOpen ? 1 : 0) +
		(visualizerMode !== 'off' ? 1 : 0);

	const actions: DeckActionItem[] = [
		{
			id: 'studio',
			label: 'Audio Studio и DSP',
			shortStatus: eqOrFxActive ? 'Активно' : undefined,
			active: eqOrFxActive,
			titlePreview: 'Студийный звук и атмосфера',
			description:
				'Открывает 10-полосный эквалайзер, вайб-пресеты (Slowed + Reverb, Nightcore, Bass Boost), 5 комнат, эмбиент, караоке и таймеры.',
			tip: 'Можно включить дождь, винил или подавление вокала в 1 клик',
			Icon: SlidersHorizontal,
			run: onOpenStudio,
		},
		{
			id: 'visualizer',
			label: 'Визуализатор спектра',
			shortStatus: VISUALIZER_LABELS[visualizerMode],
			active: visualizerMode !== 'off',
			titlePreview: `Спектр: ${VISUALIZER_LABELS[visualizerMode]}`,
			description:
				'Переключает режим живой аудио-визуализации, которая реагирует на басы и частоты прямо на панели плеера.',
			tip: 'Нажимай повторно, чтобы пролистать все стили или выключить',
			Icon: Activity,
			run: onCycleVisualizer,
			keepOpen: true,
		},
		{
			id: 'lyrics',
			label: 'Текст песни и Караоке',
			disabled: !hasTrack,
			titlePreview: 'Синхронизированный текст',
			description:
				'Открывает правую панель с текстом песни в реальном времени, кнопками Ромадзи, перевода на RU/UK и ручной правкой.',
			tip: 'Работает даже для японских, корейских и редких треков',
			Icon: FileText,
			run: onOpenLyrics,
		},
		{
			id: 'mv',
			label: mvOpen ? 'Скрыть клип (MV)' : 'Смотреть клип (MV)',
			shortStatus: mvOpen ? 'Вкл' : undefined,
			active: mvOpen,
			disabled: !hasTrack,
			titlePreview: 'Официальный видеоклип',
			description:
				'Находит официальный клип текущего трека и синхронизирует видео с твоим аудиопотоком в компактном окне.',
			tip: 'Клип можно развернуть на весь экран прямо в Focus Mode',
			Icon: Film,
			run: onToggleMv,
		},
		{
			id: 'focus',
			label: 'Фокус-режим',
			titlePreview: 'Полноэкранная сцена плеера',
			description:
				'Скрывает всё лишнее и открывает атмосферный экран прослушивания: винил, постер, часы, радиальный спектр или кинетический текст.',
			tip: 'Также открывается кликом прямо по обложке трека',
			Icon: Focus,
			run: onOpenFocus,
		},
		{
			id: 'mini',
			label: 'Мини-плеер поверх окон',
			titlePreview: 'Компактный плавающий плеер',
			description:
				'Выносит аккуратную прозрачную капсулу управления музыкой поверх браузера, чатов или работы.',
			tip: 'Идеально, чтобы переключать треки не разворачивая главное окно',
			Icon: PictureInPicture2,
			run: onToggleMiniPlayer,
		},
		{
			id: 'ghost',
			label: 'Приватная сессия (Ghost)',
			shortStatus: ghostMode ? 'Вкл' : 'Выкл',
			active: ghostMode,
			titlePreview: 'Режим невидимки (Ghost Mode)',
			description:
				'Временно скрывает твой статус в Discord Rich Presence и не записывает текущие треки в историю вкусов и Авто-волну.',
			tip: 'Удобно, когда хочется послушать что-то вне своего основного плейлиста',
			Icon: Ghost,
			run: onToggleGhostMode,
			keepOpen: true,
		},
		{
			id: 'share',
			label: 'Поделиться PNG-карточкой',
			disabled: !hasTrack,
			titlePreview: 'Красивая карточка трека и HD обложка',
			description:
				'Создаёт готовую стилизованную PNG-карточку с обложкой и выбранными строчками текста или скачивает обложку в HD.',
			tip: 'Можно сразу закинуть в Telegram, Discord или сторис',
			Icon: Share2,
			run: onOpenShareCard,
		},
		{
			id: 'bookmark',
			label: bookmarkFlash
				? `Метка на ${formatSec(currentTime)} сохранена!`
				: 'Поставить таймкод-метку',
			shortStatus: hasTrack ? formatSec(currentTime) : undefined,
			active: bookmarkFlash,
			disabled: !hasTrack,
			titlePreview: 'Личная закладка на дроп или припев',
			description:
				'Ставит маркер на текущей секунде трека — потом можно в один клик прыгать прямо к любимому моменту.',
			tip: `Сейчас будет сохранена точка ${formatSec(currentTime)}`,
			Icon: bookmarkFlash ? Check : BookmarkPlus,
			run: () => {
				onAddBookmark();
				setBookmarkFlash(true);
				window.setTimeout(() => setBookmarkFlash(false), 1600);
			},
			keepOpen: true,
		},
	];

	const previewAction = actions.find(a => a.id === hoveredId) ?? actions[0];

	useLayoutEffect(() => {
		if (!open) return;
		const updatePosition = (): void => {
			const trigger = triggerRef.current;
			if (!trigger) return;
			const rect = trigger.getBoundingClientRect();
			const panelWidth = Math.min(520, window.innerWidth - 24);
			const panelHeight = panelRef.current?.offsetHeight || 396;
			const spaceAbove = rect.top - 12;
			const spaceBelow = window.innerHeight - rect.bottom - 12;
			const openUpward = spaceAbove >= panelHeight || spaceAbove > spaceBelow;
			const top = openUpward
				? Math.max(12, rect.top - panelHeight - 10)
				: Math.min(window.innerHeight - panelHeight - 12, rect.bottom + 10);
			const left = Math.max(
				12,
				Math.min(window.innerWidth - panelWidth - 12, rect.right - panelWidth)
			);
			setPos({ top, left, ready: true });
		};
		updatePosition();
		const raf = window.requestAnimationFrame(updatePosition);
		window.addEventListener('resize', updatePosition);
		return () => {
			window.cancelAnimationFrame(raf);
			window.removeEventListener('resize', updatePosition);
		};
	}, [open]);

	useEffect(() => {
		if (!open) return;
		const onDown = (e: MouseEvent): void => {
			const target = e.target as Node;
			if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) {
				return;
			}
			setOpen(false);
		};
		const onKey = (e: KeyboardEvent): void => {
			if (e.key === 'Escape') setOpen(false);
		};
		document.addEventListener('mousedown', onDown);
		window.addEventListener('keydown', onKey);
		return () => {
			document.removeEventListener('mousedown', onDown);
			window.removeEventListener('keydown', onKey);
		};
	}, [open]);

	const isIsland = variant === 'island';

	return (
		<>
			{/* Фирменная кнопка Unisono Harmonic Deck (вместо стандартных трёх точек) */}
			<button
				ref={triggerRef}
				type="button"
				onClick={e => {
					e.stopPropagation();
					setOpen(v => !v);
				}}
				aria-label="Пульт инструментов Unisono"
				aria-expanded={open}
				title="Пульт Unisono (Audio Studio, Клип, Текст, Ghost Mode, Карточка, Метка)"
				className={cn(
					'group relative inline-flex items-center gap-1.5 rounded-full border transition-all duration-200 select-none',
					isIsland
						? 'h-7 px-2.5 text-[11px] font-semibold'
						: 'h-8 px-2.5 text-[11px] font-semibold',
					open
						? 'bg-accent text-accent-foreground border-accent shadow-[0_0_20px_rgba(var(--accent),0.45)] scale-[1.03]'
						: isIsland
							? 'bg-white/10 border-white/20 text-white/90 hover:bg-accent/25 hover:border-accent/60 hover:text-white'
							: 'bg-muted/55 border-border/70 text-foreground/90 hover:bg-accent/15 hover:border-accent/55 hover:text-accent'
				)}
			>
				{/* Уникальная анимированная иконка-призма резонанса Unisono */}
				<svg
					width="15"
					height="15"
					viewBox="0 0 18 18"
					className={cn('shrink-0 transition-transform duration-300', open && 'rotate-90')}
					aria-hidden="true"
				>
					<polygon
						points="9,1.2 16.5,9 9,16.8 1.5,9"
						fill="none"
						stroke="currentColor"
						strokeWidth="1.4"
						opacity={open ? '0.95' : '0.65'}
					/>
					<rect
						x="5.7"
						y="7.4"
						width="1.6"
						height="3.2"
						rx="0.8"
						fill="currentColor"
						className="origin-center"
					/>
					<rect x="8.2" y="5.2" width="1.6" height="7.6" rx="0.8" fill="currentColor" />
					<rect x="10.7" y="7.4" width="1.6" height="3.2" rx="0.8" fill="currentColor" />
				</svg>
				<span className="hidden md:inline tracking-tight">Пульт</span>
				{activeCount > 0 && !open && (
					<span className="w-1.5 h-1.5 rounded-full bg-accent shadow-[0_0_8px_rgb(var(--accent))]" />
				)}
			</button>

			{open &&
				createPortal(
					<div
						ref={panelRef}
						data-unisono-deck-portal="1"
						style={{
							position: 'fixed',
							top: pos.top,
							left: pos.left,
							width: 'min(520px, calc(100vw - 24px))',
							opacity: pos.ready ? 1 : 0,
						}}
						className="z-[9995] rounded-2xl border border-border/80 bg-card/95 backdrop-blur-2xl shadow-[0_24px_64px_rgba(0,0,0,0.65)] overflow-hidden transition-opacity duration-150"
						onClick={e => e.stopPropagation()}
					>
						<div className="px-3.5 py-2.5 border-b border-border/60 flex items-center justify-between bg-background/40">
							<div className="flex items-center gap-2">
								<Sparkles size={13} className="text-accent" />
								<span className="text-xs font-bold text-foreground tracking-tight">
									Пульт инструментов Unisono
								</span>
							</div>
							<span className="text-[10px] text-muted-foreground">
								Наведи на пункт — справа подсказка
							</span>
						</div>

						<div className="grid grid-cols-1 sm:grid-cols-[1.15fr_0.95fr]">
							{/* Левая колонка: все действия плеера */}
							<div className="p-2 space-y-0.5 max-h-[360px] overflow-y-auto border-b sm:border-b-0 sm:border-r border-border/50">
								{actions.map(item => {
									const Icon = item.Icon;
									const isHovered = hoveredId === item.id;
									return (
										<button
											key={item.id}
											type="button"
											disabled={item.disabled}
											onMouseEnter={() => setHoveredId(item.id)}
											onFocus={() => setHoveredId(item.id)}
											onClick={() => {
												if (item.disabled) return;
												item.run();
												if (!item.keepOpen) setOpen(false);
											}}
											className={cn(
												'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-all',
												isHovered
													? 'bg-accent/18 text-foreground'
													: 'text-foreground/85 hover:bg-muted/50',
												item.disabled && 'opacity-40 cursor-not-allowed'
											)}
										>
											<div className="flex items-center gap-2.5 min-w-0">
												<span
													className={cn(
														'w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors',
														item.active
															? 'bg-accent text-accent-foreground'
															: isHovered
																? 'bg-accent/20 text-accent'
																: 'bg-muted/60 text-muted-foreground'
													)}
												>
													<Icon size={14} />
												</span>
												<span className="text-xs font-medium truncate">{item.label}</span>
											</div>
											{item.shortStatus && (
												<span
													className={cn(
														'shrink-0 px-1.5 py-0.5 rounded-md text-[10px] font-semibold',
														item.active
															? 'bg-accent/20 text-accent'
															: 'bg-muted/70 text-muted-foreground'
													)}
												>
													{item.shortStatus}
												</span>
											)}
										</button>
									);
								})}
							</div>

							{/* Правая колонка: живое превью и понятное описание */}
							<div className="p-3.5 flex flex-col justify-between gap-3 bg-background/35">
								<div className="space-y-2.5">
									<ActionMiniPreview id={previewAction.id} />
									<div>
										<div className="text-xs font-bold text-foreground">
											{previewAction.titlePreview}
										</div>
										<p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
											{previewAction.description}
										</p>
									</div>
								</div>

								<div className="rounded-xl bg-accent/10 border border-accent/25 px-2.5 py-2 text-[10px] text-accent leading-snug">
									{previewAction.tip}
								</div>
							</div>
						</div>
					</div>,
					document.body
				)}
		</>
	);
}
