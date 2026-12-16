import React, { useEffect, useState } from 'react';
import { Play, Pause, SkipBack, SkipForward, Heart, X, ExternalLink, Music } from 'lucide-react';
import { unisono, type MiniPlayerState } from '../unisono';

export function MiniPlayerWindow() {
	const [state, setState] = useState<MiniPlayerState>({
		title: 'Unisono',
		artist: 'Нет активного трека',
		artwork: '',
		isPlaying: false,
		currentTime: 0,
		duration: 0,
		isFavorite: false,
	});

	useEffect(() => {
		document.documentElement.style.background = 'transparent';
		document.body.style.background = 'transparent';
		document.documentElement.classList.remove('unisono-border-glow');
		const grain = document.getElementById('unisono-film-grain-overlay');
		if (grain) grain.style.display = 'none';

		const unsub = unisono.miniPlayer.onState(next => {
			setState(next);
		});
		unisono.miniPlayer.sendCommand({ type: 'request-state' });
		return () => {
			unsub();
		};
	}, []);

	const progress =
		state.duration > 0 ? Math.max(0, Math.min(100, (state.currentTime / state.duration) * 100)) : 0;

	return (
		<div className="h-screen w-screen p-1.5 select-none bg-transparent [-webkit-app-region:drag]">
			<div className="relative h-full w-full rounded-2xl bg-[#12111d]/88 backdrop-blur-xl border-0 shadow-none overflow-hidden flex flex-col justify-between p-2.5 text-white">
				{/* Верхняя строка: обложка + инфо + кнопки окна */}
				<div className="flex items-center gap-2.5 min-w-0">
					<div className="w-12 h-12 rounded-xl overflow-hidden bg-white/10 shrink-0 flex items-center justify-center">
						{state.artwork ? (
							<img
								src={state.artwork}
								alt={state.title}
								referrerPolicy="no-referrer"
								className="w-full h-full object-cover"
							/>
						) : (
							<Music size={18} className="text-white/50" />
						)}
					</div>

					<div className="flex-1 min-w-0">
						<div className="text-xs font-semibold truncate leading-tight">
							{state.title || 'Unisono'}
						</div>
						<div className="text-[11px] text-white/60 truncate mt-0.5">
							{state.artist || 'Ожидание трека'}
						</div>

						{/* Управление воспроизведением */}
						<div className="flex items-center gap-1 mt-1.5 [-webkit-app-region:no-drag]">
							<button
								type="button"
								onClick={() => unisono.miniPlayer.sendCommand({ type: 'prev' })}
								className="p-1 rounded-full text-white/75 hover:text-white hover:bg-white/10 transition-colors"
								title="Предыдущий"
							>
								<SkipBack size={13} />
							</button>
							<button
								type="button"
								onClick={() => unisono.miniPlayer.sendCommand({ type: 'play-pause' })}
								className="w-6 h-6 rounded-full bg-violet-500 hover:bg-violet-400 text-white flex items-center justify-center transition-transform active:scale-95"
								title={state.isPlaying ? 'Пауза' : 'Воспроизвести'}
							>
								{state.isPlaying ? (
									<Pause size={12} fill="currentColor" />
								) : (
									<Play size={12} fill="currentColor" className="ml-0.5" />
								)}
							</button>
							<button
								type="button"
								onClick={() => unisono.miniPlayer.sendCommand({ type: 'next' })}
								className="p-1 rounded-full text-white/75 hover:text-white hover:bg-white/10 transition-colors"
								title="Следующий"
							>
								<SkipForward size={13} />
							</button>
							<button
								type="button"
								onClick={() => unisono.miniPlayer.sendCommand({ type: 'toggle-like' })}
								className={`p-1 rounded-full hover:bg-white/10 transition-colors ml-1 ${
									state.isFavorite ? 'text-pink-400' : 'text-white/65 hover:text-white'
								}`}
								title={state.isFavorite ? 'Убрать из избранного' : 'В избранное'}
							>
								<Heart size={13} fill={state.isFavorite ? 'currentColor' : 'none'} />
							</button>
						</div>
					</div>

					{/* Кнопки окна */}
					<div className="flex flex-col gap-1 self-start [-webkit-app-region:no-drag]">
						<button
							type="button"
							onClick={() => void unisono.miniPlayer.close()}
							className="p-1 rounded-lg text-white/55 hover:text-white hover:bg-white/10 transition-colors"
							title="Закрыть мини-плеер"
						>
							<X size={13} />
						</button>
						<button
							type="button"
							onClick={() => void unisono.miniPlayer.focusMain()}
							className="p-1 rounded-lg text-white/55 hover:text-white hover:bg-white/10 transition-colors"
							title="Открыть главное окно"
						>
							<ExternalLink size={12} />
						</button>
					</div>
				</div>

				{/* Прогресс-бар */}
				<div
					className="w-full h-1.5 rounded-full bg-white/12 overflow-hidden cursor-pointer [-webkit-app-region:no-drag] mt-1.5"
					onClick={e => {
						if (!state.duration) return;
						const rect = e.currentTarget.getBoundingClientRect();
						const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
						unisono.miniPlayer.sendCommand({ type: 'seek', value: ratio * state.duration });
					}}
				>
					<div
						className="h-full rounded-full bg-gradient-to-r from-violet-400 to-pink-400 transition-all duration-150"
						style={{ width: `${progress}%` }}
					/>
				</div>
			</div>
		</div>
	);
}
