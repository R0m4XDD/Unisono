import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
	Sparkles,
	Calendar,
	Flame,
	Clock,
	Music2,
	Users,
	Play,
	ChevronLeft,
	ChevronRight,
	Download,
	Trash2,
} from 'lucide-react';
import {
	useListeningStatsStore,
	computeWrappedStats,
	type StatsRange,
	type PlayEventRecord,
} from '../store/listeningStatsStore';
import usePlayerStore from '../store/playerStore';
import { cn } from '../lib/utils';

const MONTH_NAMES = [
	'Январь',
	'Февраль',
	'Март',
	'Апрель',
	'Май',
	'Июнь',
	'Июль',
	'Август',
	'Сентябрь',
	'Октябрь',
	'Ноябрь',
	'Декабрь',
];

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

function formatDurationHuman(totalMin: number): string {
	if (totalMin < 60) return `${totalMin} мин`;
	const h = Math.floor(totalMin / 60);
	const m = totalMin % 60;
	return m > 0 ? `${h} ч ${m} мин` : `${h} ч`;
}

export function StatsPage(): React.ReactElement {
	const navigate = useNavigate();
	const events = useListeningStatsStore(s => s.events);
	const clearStats = useListeningStatsStore(s => s.clearStats);
	const playFromList = usePlayerStore(s => s.playFromList);

	const [tab, setTab] = useState<'wrapped' | 'calendar'>('wrapped');
	const [range, setRange] = useState<StatsRange>('30d');
	const [calDate, setCalDate] = useState(() => {
		const d = new Date();
		return new Date(d.getFullYear(), d.getMonth(), 1);
	});
	const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
	const [confirmReset, setConfirmReset] = useState(false);

	const stats = useMemo(() => computeWrappedStats(events, range), [events, range]);

	// Group events by local dayKey for Music Calendar Diary
	const eventsByDay = useMemo(() => {
		const map = new Map<string, PlayEventRecord[]>();
		for (const ev of events) {
			const list = map.get(ev.dayKey);
			if (list) list.push(ev);
			else map.set(ev.dayKey, [ev]);
		}
		return map;
	}, [events]);

	const dayHeroTrack = useMemo(() => {
		const heroMap = new Map<string, { track: PlayEventRecord; plays: number }>();
		eventsByDay.forEach((list, key) => {
			const counts = new Map<string, { count: number; sample: PlayEventRecord }>();
			for (const ev of list) {
				const prev = counts.get(ev.trackId);
				if (prev) {
					prev.count += 1;
					if (!prev.sample.artwork && ev.artwork) prev.sample = ev;
				} else {
					counts.set(ev.trackId, { count: 1, sample: ev });
				}
			}
			let best: { count: number; sample: PlayEventRecord } | null = null;
			counts.forEach(entry => {
				if (!best || entry.count > best.count) best = entry;
			});
			if (best) {
				const picked = best as { count: number; sample: PlayEventRecord };
				heroMap.set(key, { track: picked.sample, plays: list.length });
			}
		});
		return heroMap;
	}, [eventsByDay]);

	const calendarCells = useMemo(() => {
		const year = calDate.getFullYear();
		const month = calDate.getMonth();
		const firstDayJs = new Date(year, month, 1).getDay(); // 0=Sun..6=Sat
		const mondayOffset = (firstDayJs + 6) % 7;
		const daysInMonth = new Date(year, month + 1, 0).getDate();

		const cells: Array<{ day: number | null; key: string }> = [];
		for (let i = 0; i < mondayOffset; i++) {
			cells.push({ day: null, key: `pad-${i}` });
		}
		for (let d = 1; d <= daysInMonth; d++) {
			const mm = String(month + 1).padStart(2, '0');
			const dd = String(d).padStart(2, '0');
			cells.push({ day: d, key: `${year}-${mm}-${dd}` });
		}
		return cells;
	}, [calDate]);

	const selectedDayEvents = useMemo(
		() => (selectedDayKey ? (eventsByDay.get(selectedDayKey) ?? []) : []),
		[selectedDayKey, eventsByDay]
	);

	const handlePlayRecord = (ev: {
		trackId: string;
		title: string;
		artist: string;
		artwork?: string;
		durationSec: number;
		sources?: PlayEventRecord['sources'];
	}): void => {
		playFromList(
			[
				{
					id: ev.trackId,
					title: ev.title,
					artist: ev.artist,
					duration: ev.durationSec || 180,
					artwork: ev.artwork,
					url: '',
					sources: ev.sources,
				},
			],
			0
		);
	};

	const handleDownloadWrappedPng = (): void => {
		const canvas = document.createElement('canvas');
		canvas.width = 1080;
		canvas.height = 1350;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
		bg.addColorStop(0, '#0f0c24');
		bg.addColorStop(0.55, '#1c1238');
		bg.addColorStop(1, '#0b0a14');
		ctx.fillStyle = bg;
		ctx.fillRect(0, 0, 1080, 1350);

		const glow = ctx.createRadialGradient(840, 240, 40, 840, 240, 540);
		glow.addColorStop(0, 'rgba(168, 85, 247, 0.36)');
		glow.addColorStop(1, 'rgba(168, 85, 247, 0)');
		ctx.fillStyle = glow;
		ctx.fillRect(0, 0, 1080, 1350);

		ctx.fillStyle = '#c084fc';
		ctx.font = '700 28px "Segoe UI", sans-serif';
		ctx.fillText('UNISONO WRAPPED', 80, 110);

		ctx.fillStyle = '#ffffff';
		ctx.font = '800 64px "Segoe UI", sans-serif';
		ctx.fillText(stats.vibeArchetype.title, 80, 195);

		ctx.fillStyle = 'rgba(255,255,255,0.68)';
		ctx.font = '400 28px "Segoe UI", sans-serif';
		ctx.fillText(stats.vibeArchetype.subtitle, 80, 245);

		// Metric pills
		const metrics = [
			{ label: 'ВРЕМЯ В МУЗЫКЕ', value: formatDurationHuman(stats.totalMinutes) },
			{ label: 'ПРОСЛУШИВАНИЙ', value: String(stats.totalPlays) },
			{ label: 'СТРИК ДНЕЙ', value: `${stats.currentStreak} дн.` },
		];
		metrics.forEach((m, i) => {
			const x = 80 + i * 316;
			ctx.fillStyle = 'rgba(255,255,255,0.07)';
			ctx.beginPath();
			ctx.roundRect(x, 305, 292, 132, 24);
			ctx.fill();
			ctx.fillStyle = 'rgba(255,255,255,0.55)';
			ctx.font = '600 18px "Segoe UI", sans-serif';
			ctx.fillText(m.label, x + 26, 350);
			ctx.fillStyle = '#ffffff';
			ctx.font = '800 40px "Segoe UI", sans-serif';
			ctx.fillText(m.value, x + 26, 405);
		});

		// Top Artists
		ctx.fillStyle = '#c084fc';
		ctx.font = '700 24px "Segoe UI", sans-serif';
		ctx.fillText('ТОП АРТИСТОВ', 80, 515);
		stats.topArtists.slice(0, 5).forEach((a, idx) => {
			const y = 570 + idx * 62;
			ctx.fillStyle = 'rgba(255,255,255,0.45)';
			ctx.font = '700 28px "Segoe UI", sans-serif';
			ctx.fillText(`0${idx + 1}`, 80, y);
			ctx.fillStyle = '#ffffff';
			ctx.font = '700 32px "Segoe UI", sans-serif';
			ctx.fillText(a.name.slice(0, 26), 145, y);
			ctx.fillStyle = 'rgba(255,255,255,0.55)';
			ctx.font = '500 24px "Segoe UI", sans-serif';
			ctx.fillText(`${a.plays} раз`, 840, y);
		});

		// Top Tracks
		ctx.fillStyle = '#c084fc';
		ctx.font = '700 24px "Segoe UI", sans-serif';
		ctx.fillText('ТОП ТРЕКОВ', 80, 920);
		stats.topTracks.slice(0, 5).forEach((t, idx) => {
			const y = 975 + idx * 60;
			ctx.fillStyle = 'rgba(255,255,255,0.45)';
			ctx.font = '700 26px "Segoe UI", sans-serif';
			ctx.fillText(`0${idx + 1}`, 80, y);
			ctx.fillStyle = '#ffffff';
			ctx.font = '600 28px "Segoe UI", sans-serif';
			ctx.fillText(`${t.title} — ${t.artist}`.slice(0, 42), 145, y);
		});

		ctx.fillStyle = 'rgba(255,255,255,0.38)';
		ctx.font = '500 20px "Segoe UI", sans-serif';
		ctx.fillText('Собрано в Unisono Desktop', 80, 1290);

		const a = document.createElement('a');
		a.href = canvas.toDataURL('image/png');
		a.download = `unisono-wrapped-${range}.png`;
		a.click();
	};

	const maxHour = Math.max(1, ...stats.hourlyCounts);

	return (
		<div className="flex-1 min-h-0 overflow-y-auto">
			<div className="p-6 pb-28 max-w-6xl mx-auto space-y-6">
				{/* Header */}
				<div className="flex flex-wrap items-center justify-between gap-4">
					<div>
						<div className="flex items-center gap-2 text-accent text-xs font-semibold uppercase tracking-wider mb-1">
							<Sparkles size={14} />
							<span>Личный Wrapped и Музыкальный дневник</span>
						</div>
						<h1 className="text-2xl font-bold text-foreground tracking-tight">
							Твоя статистика прослушиваний
						</h1>
					</div>

					<div className="flex items-center gap-2 flex-wrap">
						<div className="flex p-1 rounded-xl bg-card/85 border border-border/70">
							<button
								type="button"
								onClick={() => setTab('wrapped')}
								className={cn(
									'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all',
									tab === 'wrapped'
										? 'bg-accent text-accent-foreground shadow-sm'
										: 'text-muted-foreground hover:text-foreground'
								)}
							>
								<Sparkles size={13} />
								<span>Wrapped</span>
							</button>
							<button
								type="button"
								onClick={() => setTab('calendar')}
								className={cn(
									'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all',
									tab === 'calendar'
										? 'bg-accent text-accent-foreground shadow-sm'
										: 'text-muted-foreground hover:text-foreground'
								)}
							>
								<Calendar size={13} />
								<span>Календарь</span>
							</button>
						</div>

						<button
							type="button"
							onClick={handleDownloadWrappedPng}
							className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-accent text-accent-foreground text-xs font-medium hover:opacity-90 transition-opacity"
						>
							<Download size={13} />
							<span>Скачать Wrapped PNG</span>
						</button>
					</div>
				</div>

				{tab === 'wrapped' ? (
					<div className="space-y-6">
						{/* Period Filter + Archetype Hero */}
						<div className="rounded-3xl border border-border/80 bg-gradient-to-br from-accent/20 via-card/90 to-card/95 backdrop-blur-xl p-6 shadow-xl">
							<div className="flex flex-wrap items-start justify-between gap-4">
								<div>
									<span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent/20 border border-accent/40 text-accent text-[11px] font-semibold">
										Твой музыкальный профиль
									</span>
									<h2 className="text-3xl font-extrabold text-foreground mt-2.5 tracking-tight">
										{stats.vibeArchetype.title}
									</h2>
									<p className="text-sm text-foreground/75 mt-1">{stats.vibeArchetype.subtitle}</p>
								</div>

								<div className="flex items-center gap-1 p-1 rounded-xl bg-background/70 border border-border/70">
									{(
										[
											{ id: '7d', label: '7 дней' },
											{ id: '30d', label: '30 дней' },
											{ id: 'all', label: 'Всё время' },
										] as Array<{ id: StatsRange; label: string }>
									).map(opt => (
										<button
											key={opt.id}
											type="button"
											onClick={() => setRange(opt.id)}
											className={cn(
												'px-3 py-1 rounded-lg text-xs font-medium transition-all',
												range === opt.id
													? 'bg-accent text-accent-foreground'
													: 'text-foreground/70 hover:text-foreground'
											)}
										>
											{opt.label}
										</button>
									))}
								</div>
							</div>

							{/* 4 KPI cards */}
							<div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-6">
								<div className="rounded-2xl border border-border/70 bg-background/70 p-4">
									<div className="flex items-center gap-2 text-xs text-muted-foreground">
										<Clock size={14} className="text-accent" />
										<span>Время в музыке</span>
									</div>
									<div className="text-2xl font-bold text-foreground mt-1.5 tabular-nums">
										{formatDurationHuman(stats.totalMinutes)}
									</div>
									<div className="text-[11px] text-muted-foreground mt-0.5">
										{stats.totalPlays} прослушиваний
									</div>
								</div>

								<div className="rounded-2xl border border-border/70 bg-background/70 p-4">
									<div className="flex items-center gap-2 text-xs text-muted-foreground">
										<Flame size={14} className="text-amber-400" />
										<span>Текущий стрик</span>
									</div>
									<div className="text-2xl font-bold text-foreground mt-1.5 tabular-nums">
										{stats.currentStreak} дн.
									</div>
									<div className="text-[11px] text-muted-foreground mt-0.5">
										Рекорд: {stats.bestStreak} дн. подряд
									</div>
								</div>

								<div className="rounded-2xl border border-border/70 bg-background/70 p-4">
									<div className="flex items-center gap-2 text-xs text-muted-foreground">
										<Music2 size={14} className="text-accent" />
										<span>Уникальных треков</span>
									</div>
									<div className="text-2xl font-bold text-foreground mt-1.5 tabular-nums">
										{stats.uniqueTracks}
									</div>
									<div className="text-[11px] text-muted-foreground mt-0.5">
										Пик активности в {String(stats.peakHour).padStart(2, '0')}:00
									</div>
								</div>

								<div className="rounded-2xl border border-border/70 bg-background/70 p-4">
									<div className="flex items-center gap-2 text-xs text-muted-foreground">
										<Users size={14} className="text-accent" />
										<span>Артистов открыто</span>
									</div>
									<div className="text-2xl font-bold text-foreground mt-1.5 tabular-nums">
										{stats.uniqueArtists}
									</div>
									<div className="text-[11px] text-muted-foreground mt-0.5">
										{stats.topArtists[0] ? `№1: ${stats.topArtists[0].name}` : 'Слушай треки'}
									</div>
								</div>
							</div>
						</div>

						{/* 24-Hour Activity Chart */}
						<div className="rounded-2xl border border-border/80 bg-card/85 backdrop-blur-xl p-5">
							<div className="flex items-center justify-between mb-4">
								<div>
									<h3 className="text-sm font-semibold text-foreground">
										Активность по часам суток
									</h3>
									<p className="text-xs text-muted-foreground">
										Когда ты чаще всего включаешь музыку
									</p>
								</div>
								<span className="text-xs font-mono text-accent">
									Пик: {String(stats.peakHour).padStart(2, '0')}:00
								</span>
							</div>
							<div className="grid grid-cols-[repeat(24,minmax(0,1fr))] gap-1 items-end h-28 pt-2">
								{stats.hourlyCounts.map((count, hr) => {
									const heightPct =
										count > 0 ? Math.max(12, Math.round((count / maxHour) * 100)) : 4;
									return (
										<div
											key={hr}
											className="flex flex-col items-center justify-end h-full gap-1 group"
											title={`${String(hr).padStart(2, '0')}:00 — ${count} треков`}
										>
											<div
												className={cn(
													'w-full rounded-t-md transition-all',
													count === 0
														? 'bg-muted/40'
														: hr === stats.peakHour
															? 'bg-accent shadow-[0_0_12px_rgba(var(--accent),0.55)]'
															: 'bg-accent/55 group-hover:bg-accent'
												)}
												style={{ height: `${heightPct}%` }}
											/>
										</div>
									);
								})}
							</div>
							<div className="flex justify-between text-[10px] font-mono text-muted-foreground mt-1.5">
								<span>00:00</span>
								<span>06:00</span>
								<span>12:00</span>
								<span>18:00</span>
								<span>23:00</span>
							</div>
						</div>

						{/* Top Artists & Top Tracks */}
						<div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
							<div className="rounded-2xl border border-border/80 bg-card/85 backdrop-blur-xl p-5 space-y-3">
								<h3 className="text-sm font-semibold text-foreground">Топ артистов</h3>
								{stats.topArtists.length === 0 ? (
									<p className="text-xs text-muted-foreground py-6 text-center">
										Пока нет данных — послушай пару треков
									</p>
								) : (
									<div className="space-y-2">
										{stats.topArtists.map((artist, idx) => (
											<button
												key={artist.name}
												type="button"
												onClick={() => navigate(`/artist/${encodeURIComponent(artist.name)}`)}
												className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-muted/50 transition-colors text-left"
											>
												<span className="w-6 text-xs font-mono font-bold text-muted-foreground text-center">
													{idx + 1}
												</span>
												<div className="w-10 h-10 rounded-full overflow-hidden bg-muted shrink-0">
													{artist.artwork ? (
														<img
															src={artist.artwork}
															alt=""
															referrerPolicy="no-referrer"
															className="w-full h-full object-cover"
														/>
													) : (
														<div className="w-full h-full flex items-center justify-center text-muted-foreground">
															<Users size={15} />
														</div>
													)}
												</div>
												<div className="min-w-0 flex-1">
													<p className="text-sm font-medium text-foreground truncate">
														{artist.name}
													</p>
													<p className="text-[11px] text-muted-foreground">
														{artist.plays} прослушиваний • {formatDurationHuman(artist.minutes)}
													</p>
												</div>
											</button>
										))}
									</div>
								)}
							</div>

							<div className="rounded-2xl border border-border/80 bg-card/85 backdrop-blur-xl p-5 space-y-3">
								<h3 className="text-sm font-semibold text-foreground">Топ треков</h3>
								{stats.topTracks.length === 0 ? (
									<p className="text-xs text-muted-foreground py-6 text-center">
										Пока нет данных — включи любимую музыку
									</p>
								) : (
									<div className="space-y-1.5">
										{stats.topTracks.map((tr, idx) => (
											<button
												key={tr.trackId}
												type="button"
												onClick={() => handlePlayRecord(tr)}
												className="group w-full flex items-center gap-3 p-2 rounded-xl hover:bg-muted/50 transition-colors text-left"
											>
												<span className="w-6 text-xs font-mono font-bold text-muted-foreground text-center">
													{idx + 1}
												</span>
												<div className="relative w-10 h-10 rounded-lg overflow-hidden bg-muted shrink-0">
													{tr.artwork ? (
														<img
															src={tr.artwork}
															alt=""
															referrerPolicy="no-referrer"
															className="w-full h-full object-cover"
														/>
													) : (
														<div className="w-full h-full flex items-center justify-center text-muted-foreground">
															<Music2 size={15} />
														</div>
													)}
													<span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
														<Play size={14} fill="currentColor" />
													</span>
												</div>
												<div className="min-w-0 flex-1">
													<p className="text-sm font-medium text-foreground truncate">{tr.title}</p>
													<p className="text-[11px] text-muted-foreground truncate">{tr.artist}</p>
												</div>
												<span className="text-xs font-mono text-accent shrink-0">{tr.plays}×</span>
											</button>
										))}
									</div>
								)}
							</div>
						</div>

						{/* Reset footer */}
						<div className="flex justify-end">
							{!confirmReset ? (
								<button
									type="button"
									onClick={() => setConfirmReset(true)}
									className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
								>
									<Trash2 size={12} />
									<span>Сбросить статистику</span>
								</button>
							) : (
								<div className="flex items-center gap-2 text-xs">
									<span className="text-foreground/75">Очистить всю историю статистики?</span>
									<button
										type="button"
										onClick={() => {
											clearStats();
											setConfirmReset(false);
										}}
										className="px-2.5 py-1 rounded-lg bg-red-500/20 text-red-400 border border-red-500/35 hover:bg-red-500/30"
									>
										Да, очистить
									</button>
									<button
										type="button"
										onClick={() => setConfirmReset(false)}
										className="px-2.5 py-1 rounded-lg bg-muted text-foreground/80 hover:text-foreground"
									>
										Отмена
									</button>
								</div>
							)}
						</div>
					</div>
				) : (
					/* MUSIC CALENDAR DIARY */
					<div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5">
						<div className="rounded-2xl border border-border/80 bg-card/85 backdrop-blur-xl p-5">
							<div className="flex items-center justify-between mb-4">
								<div>
									<h2 className="text-base font-semibold text-foreground">
										{MONTH_NAMES[calDate.getMonth()]} {calDate.getFullYear()}
									</h2>
									<p className="text-xs text-muted-foreground">
										На каждом дне — обложка главного трека этого дня
									</p>
								</div>
								<div className="flex items-center gap-1.5">
									<button
										type="button"
										onClick={() => setCalDate(d => new Date(d.getFullYear(), d.getMonth() - 1, 1))}
										className="p-1.5 rounded-lg bg-background/75 border border-border/70 hover:bg-muted text-foreground"
										aria-label="Предыдущий месяц"
									>
										<ChevronLeft size={15} />
									</button>
									<button
										type="button"
										onClick={() => {
											const now = new Date();
											setCalDate(new Date(now.getFullYear(), now.getMonth(), 1));
										}}
										className="px-2.5 py-1 rounded-lg bg-background/75 border border-border/70 hover:bg-muted text-xs text-foreground"
									>
										Сегодня
									</button>
									<button
										type="button"
										onClick={() => setCalDate(d => new Date(d.getFullYear(), d.getMonth() + 1, 1))}
										className="p-1.5 rounded-lg bg-background/75 border border-border/70 hover:bg-muted text-foreground"
										aria-label="Следующий месяц"
									>
										<ChevronRight size={15} />
									</button>
								</div>
							</div>

							<div className="grid grid-cols-7 gap-2 mb-2">
								{WEEKDAYS.map(w => (
									<div
										key={w}
										className="text-center text-[11px] font-semibold text-muted-foreground py-1"
									>
										{w}
									</div>
								))}
							</div>

							<div className="grid grid-cols-7 gap-2">
								{calendarCells.map(cell => {
									if (cell.day === null) {
										return <div key={cell.key} className="aspect-square" />;
									}
									const hero = dayHeroTrack.get(cell.key);
									const selected = selectedDayKey === cell.key;
									return (
										<button
											key={cell.key}
											type="button"
											onClick={() => setSelectedDayKey(cell.key)}
											title={
												hero
													? `${cell.key}: ${hero.track.title} — ${hero.track.artist} (${hero.plays} треков)`
													: `${cell.key}: нет прослушиваний`
											}
											className={cn(
												'relative aspect-square rounded-xl overflow-hidden border transition-all text-left group',
												selected
													? 'border-accent ring-2 ring-accent/50 scale-[1.03]'
													: hero
														? 'border-border/70 hover:border-accent/70'
														: 'border-border/40 bg-background/45 hover:bg-background/70'
											)}
										>
											{hero?.track.artwork ? (
												<>
													<img
														src={hero.track.artwork}
														alt=""
														referrerPolicy="no-referrer"
														className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
													/>
													<div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-black/35" />
												</>
											) : null}
											<span
												className={cn(
													'absolute top-1.5 left-2 text-[11px] font-bold tabular-nums',
													hero?.track.artwork ? 'text-white drop-shadow' : 'text-foreground/75'
												)}
											>
												{cell.day}
											</span>
											{hero && (
												<span className="absolute bottom-1 left-1.5 right-1.5 text-[9px] font-medium text-white/95 truncate drop-shadow">
													{hero.track.title}
												</span>
											)}
										</button>
									);
								})}
							</div>
						</div>

						{/* Selected Day Breakdown */}
						<div className="rounded-2xl border border-border/80 bg-card/85 backdrop-blur-xl p-5 flex flex-col">
							<h3 className="text-sm font-semibold text-foreground">
								{selectedDayKey ? `Треки за ${selectedDayKey}` : 'Выбери день в календаре'}
							</h3>
							<p className="text-xs text-muted-foreground mt-0.5 mb-4">
								{selectedDayKey
									? `Прослушиваний: ${selectedDayEvents.length}`
									: 'Кликни по любому дню с обложкой, чтобы вспомнить саундтрек того дня'}
							</p>

							<div className="flex-1 overflow-y-auto space-y-2 max-h-[460px]">
								{selectedDayEvents.length === 0 ? (
									<div className="text-xs text-muted-foreground text-center py-10">
										{selectedDayKey ? 'В этот день треки не записаны' : 'Нет выбранного дня'}
									</div>
								) : (
									selectedDayEvents.map(ev => (
										<button
											key={ev.id}
											type="button"
											onClick={() => handlePlayRecord(ev)}
											className="group w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-muted/55 transition-colors text-left"
										>
											<div className="relative w-9 h-9 rounded-lg overflow-hidden bg-muted shrink-0">
												{ev.artwork ? (
													<img
														src={ev.artwork}
														alt=""
														referrerPolicy="no-referrer"
														className="w-full h-full object-cover"
													/>
												) : (
													<div className="w-full h-full flex items-center justify-center text-muted-foreground">
														<Music2 size={14} />
													</div>
												)}
												<span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white">
													<Play size={12} fill="currentColor" />
												</span>
											</div>
											<div className="min-w-0 flex-1">
												<p className="text-xs font-medium text-foreground truncate">{ev.title}</p>
												<p className="text-[11px] text-muted-foreground truncate">{ev.artist}</p>
											</div>
											<span className="text-[10px] font-mono text-muted-foreground shrink-0">
												{new Date(ev.playedAt).toLocaleTimeString([], {
													hour: '2-digit',
													minute: '2-digit',
												})}
											</span>
										</button>
									))
								)}
							</div>
						</div>
					</div>
				)}
			</div>
		</div>
	);
}
