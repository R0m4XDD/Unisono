import React, { useState } from 'react';
import { Ban, Plus, RotateCcw, Trash2, UserX, Music } from 'lucide-react';
import { useBlacklistStore } from '../store/blacklistStore';

export function BlacklistSettingsCard(): React.ReactElement {
	const artists = useBlacklistStore(s => s.artists);
	const tracks = useBlacklistStore(s => s.tracks);
	const hideArtist = useBlacklistStore(s => s.hideArtist);
	const unhideArtist = useBlacklistStore(s => s.unhideArtist);
	const unhideTrack = useBlacklistStore(s => s.unhideTrack);
	const clearAll = useBlacklistStore(s => s.clearAll);

	const [artistInput, setArtistInput] = useState('');

	const handleAddArtist = (e: React.FormEvent): void => {
		e.preventDefault();
		const trimmed = artistInput.trim();
		if (!trimmed) return;
		hideArtist(trimmed);
		setArtistInput('');
	};

	const totalCount = artists.length + tracks.length;

	return (
		<div className="space-y-4">
			<div className="flex items-center justify-between gap-2 flex-wrap">
				<div className="flex items-center gap-2">
					<Ban size={18} className="text-rose-400" />
					<div>
						<h2 className="text-sm font-semibold text-foreground">
							Чёрный список (скрытые артисты и треки)
						</h2>
						<p className="text-xs text-foreground/70">
							Скрытые артисты и треки автоматически исключаются из поиска, Волны и рекомендаций
						</p>
					</div>
				</div>
				{totalCount > 0 && (
					<button
						type="button"
						onClick={clearAll}
						className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 hover:bg-rose-500/20 transition-colors"
					>
						<Trash2 size={12} />
						<span>Очистить всё ({totalCount})</span>
					</button>
				)}
			</div>

			{/* Quick add artist */}
			<form onSubmit={handleAddArtist} className="flex items-center gap-2">
				<input
					type="text"
					value={artistInput}
					onChange={e => setArtistInput(e.target.value)}
					placeholder="Добавить артиста в блэклист вручную..."
					className="flex-1 px-3 py-1.5 rounded-xl bg-background/70 border border-border/70 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-accent"
				/>
				<button
					type="submit"
					disabled={!artistInput.trim()}
					className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-40 transition-opacity shrink-0"
				>
					<Plus size={13} />
					<span>Скрыть</span>
				</button>
			</form>

			{totalCount === 0 ? (
				<div className="rounded-xl border border-border/50 bg-background/45 px-4 py-3 text-xs text-muted-foreground">
					Список пуст. Ты можешь скрыть любой трек или артиста через иконку «Запретить» в поиске,
					панели плеера или на странице артиста.
				</div>
			) : (
				<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
					{/* Hidden Artists */}
					<div className="rounded-xl border border-border/60 bg-background/50 p-3 space-y-2">
						<div className="flex items-center justify-between text-xs font-semibold text-foreground">
							<span className="inline-flex items-center gap-1.5">
								<UserX size={13} className="text-rose-400" />
								<span>Скрытые артисты</span>
							</span>
							<span className="text-[11px] font-mono text-muted-foreground">{artists.length}</span>
						</div>
						{artists.length > 0 ? (
							<div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
								{artists.map(item => (
									<div
										key={item.key}
										className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-card/70 border border-border/50"
									>
										<span className="text-xs text-foreground truncate">{item.name}</span>
										<button
											type="button"
											onClick={() => unhideArtist(item.key)}
											className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
											title="Вернуть артиста в поиск и рекомендации"
										>
											<RotateCcw size={11} />
											<span>Вернуть</span>
										</button>
									</div>
								))}
							</div>
						) : (
							<p className="text-[11px] text-muted-foreground">Нет скрытых артистов</p>
						)}
					</div>

					{/* Hidden Tracks */}
					<div className="rounded-xl border border-border/60 bg-background/50 p-3 space-y-2">
						<div className="flex items-center justify-between text-xs font-semibold text-foreground">
							<span className="inline-flex items-center gap-1.5">
								<Music size={13} className="text-rose-400" />
								<span>Скрытые треки</span>
							</span>
							<span className="text-[11px] font-mono text-muted-foreground">{tracks.length}</span>
						</div>
						{tracks.length > 0 ? (
							<div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
								{tracks.map(item => (
									<div
										key={item.id}
										className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-card/70 border border-border/50"
									>
										<div className="min-w-0 flex-1">
											<p className="text-xs text-foreground truncate">{item.title}</p>
											<p className="text-[10px] text-muted-foreground truncate">{item.artist}</p>
										</div>
										<button
											type="button"
											onClick={() => unhideTrack(item.id)}
											className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
											title="Вернуть трек в поиск и рекомендации"
										>
											<RotateCcw size={11} />
											<span>Вернуть</span>
										</button>
									</div>
								))}
							</div>
						) : (
							<p className="text-[11px] text-muted-foreground">Нет скрытых треков</p>
						)}
					</div>
				</div>
			)}
		</div>
	);
}
