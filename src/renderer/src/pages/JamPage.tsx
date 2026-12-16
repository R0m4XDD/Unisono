import React, { useEffect, useState } from 'react';
import {
	Radio,
	Users,
	Copy,
	Check,
	LogOut,
	RefreshCw,
	Crown,
	Send,
	Music2,
	Link2,
	Loader2,
	Headphones,
	Share2,
} from 'lucide-react';
import { useJamStore, type JamMode } from '../store/jamStore';
import usePlayerStore from '../store/playerStore';
import { cn } from '../lib/utils';
import { unisono } from '../unisono';
import { loadDiscordAutoAccept, saveDiscordAutoAccept } from '../components/DiscordRpcBridge';

const REACTION_EMOJIS = ['🔥', '❤️', '🎧', '⚡', '💃'];

const PET_BADGES: Record<string, string> = {
	uni: '✨ Уни',
	cat: '🐱 Котик',
	amur: '🐾 Амурчек',
	knopa: '🖤 Кнопка',
	bunny: '🐰 Зайчик',
	dog: '🐶 Собачка',
	spider: '🕷️ Паучок',
};

export function JamPage(): React.ReactElement {
	const {
		status,
		error,
		roomCode,
		mode,
		isHost,
		nickname,
		peers,
		messages,
		reactions,
		lastDriftMs,
		setNickname,
		createRoom,
		joinRoom,
		leaveRoom,
		setRoomMode,
		syncNow,
		sendReaction,
		sendChat,
	} = useJamStore();

	const currentTrack = usePlayerStore(s => s.currentTrack);
	const isPlaying = usePlayerStore(s => s.isPlaying);

	const [createMode, setCreateMode] = useState<JamMode>('jam');
	const [joinInput, setJoinInput] = useState('');
	const [chatInput, setChatInput] = useState('');
	const [copiedWhat, setCopiedWhat] = useState<'code' | 'link' | null>(null);
	const [discordConnected, setDiscordConnected] = useState(false);
	const [discordUser, setDiscordUser] = useState<string | undefined>(undefined);
	const [autoAcceptDiscord, setAutoAcceptDiscord] = useState(() => loadDiscordAutoAccept());

	useEffect(() => {
		let active = true;
		const poll = (): void => {
			void unisono.discord
				.getStatus()
				.then(st => {
					if (!active) return;
					setDiscordConnected(st.connected);
					setDiscordUser(st.username);
				})
				.catch(() => undefined);
		};
		poll();
		const id = window.setInterval(poll, 5000);
		return () => {
			active = false;
			window.clearInterval(id);
		};
	}, []);

	const handleToggleAutoAccept = async (): Promise<void> => {
		const next = !autoAcceptDiscord;
		setAutoAcceptDiscord(next);
		saveDiscordAutoAccept(next);
		await unisono.discord.setAutoAccept(next).catch(() => undefined);
	};

	const copyText = async (value: string, kind: 'code' | 'link'): Promise<void> => {
		try {
			await navigator.clipboard.writeText(value);
			setCopiedWhat(kind);
			window.setTimeout(() => setCopiedWhat(null), 1800);
		} catch {
			// Ignore
		}
	};

	const handleSendChat = (): void => {
		if (!chatInput.trim()) return;
		sendChat(chatInput);
		setChatInput('');
	};

	const deepLink = roomCode ? `unisono://jam/${roomCode}` : '';

	return (
		<div className="flex-1 min-h-0 overflow-y-auto">
			<div className="p-6 pb-28 max-w-5xl mx-auto space-y-6">
				{/* Header */}
				<div className="flex flex-wrap items-center justify-between gap-4">
					<div>
						<div className="flex items-center gap-2 text-accent text-xs font-semibold uppercase tracking-wider mb-1">
							<Radio size={14} />
							<span>Supabase Realtime • Синхронное прослушивание</span>
						</div>
						<h1 className="text-2xl font-bold text-foreground tracking-tight">
							Совместные комнаты и Джем
						</h1>
					</div>

					{status === 'connected' && roomCode && (
						<div className="flex items-center gap-2 flex-wrap">
							<span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-xs font-semibold">
								<span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
								<span>{roomCode}</span>
							</span>
							<button
								type="button"
								onClick={() => void copyText(deepLink, 'link')}
								className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-accent text-accent-foreground text-xs font-medium hover:opacity-90"
							>
								{copiedWhat === 'link' ? <Check size={13} /> : <Link2 size={13} />}
								<span>{copiedWhat === 'link' ? 'Ссылка скопирована' : 'Инвайт-ссылка'}</span>
							</button>
							<button
								type="button"
								onClick={syncNow}
								className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-card/85 border border-border/75 hover:bg-muted text-xs text-foreground"
								title="Принудительно синхронизировать трек и время"
							>
								<RefreshCw size={13} />
								<span>Синхр.</span>
							</button>
							<button
								type="button"
								onClick={() => void leaveRoom()}
								className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-500/15 border border-red-500/35 text-red-400 hover:bg-red-500/25 text-xs font-medium"
							>
								<LogOut size={13} />
								<span>Выйти</span>
							</button>
						</div>
					)}
				</div>

				{error && (
					<div className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-300">
						{error}
					</div>
				)}

				{status !== 'connected' ? (
					/* LOBBY */
					<div className="space-y-5">
						<div className="rounded-2xl border border-border/80 bg-card/85 backdrop-blur-xl p-5 flex flex-wrap items-center gap-4">
							<div className="flex-1 min-w-[200px]">
								<label className="text-xs font-semibold text-foreground block mb-1">
									Твоё имя в комнате
								</label>
								<input
									type="text"
									value={nickname}
									onChange={e => setNickname(e.target.value)}
									placeholder="Например, Alex"
									className="w-full max-w-xs px-3 py-2 rounded-xl bg-background/80 border border-border/75 text-sm text-foreground focus:outline-none focus:border-accent"
								/>
							</div>
							<p className="text-xs text-muted-foreground max-w-md">
								Твой питомец автоматически присоединяется к комнате вместе с тобой. Друзья могут
								зайти по коду или прямой ссылке{' '}
								<code className="text-accent">unisono://jam/...</code>.
							</p>
						</div>

						<div className="grid grid-cols-1 md:grid-cols-2 gap-5">
							{/* Create Room */}
							<div className="rounded-2xl border border-border/80 bg-card/85 backdrop-blur-xl p-6 space-y-4">
								<div>
									<h2 className="text-base font-semibold text-foreground">Создать комнату</h2>
									<p className="text-xs text-muted-foreground mt-0.5">
										Запусти общий Джем или свой DJ-эфир с компенсацией пинга
									</p>
								</div>

								<div className="grid grid-cols-2 gap-2">
									<button
										type="button"
										onClick={() => setCreateMode('jam')}
										className={cn(
											'rounded-xl border p-3 text-left transition-all',
											createMode === 'jam'
												? 'border-accent bg-accent/18'
												: 'border-border/70 bg-background/65 hover:border-foreground/35'
										)}
									>
										<div className="text-xs font-semibold text-foreground">Джем</div>
										<div className="text-[11px] text-muted-foreground mt-0.5">
											Все могут переключать треки
										</div>
									</button>
									<button
										type="button"
										onClick={() => setCreateMode('dj')}
										className={cn(
											'rounded-xl border p-3 text-left transition-all',
											createMode === 'dj'
												? 'border-accent bg-accent/18'
												: 'border-border/70 bg-background/65 hover:border-foreground/35'
										)}
									>
										<div className="text-xs font-semibold text-foreground">DJ-эфир</div>
										<div className="text-[11px] text-muted-foreground mt-0.5">
											Управляет только ведущий
										</div>
									</button>
								</div>

								<button
									type="button"
									disabled={status === 'connecting'}
									onClick={() => void createRoom(createMode)}
									className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-accent text-accent-foreground text-sm font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity"
								>
									{status === 'connecting' ? (
										<Loader2 size={15} className="animate-spin" />
									) : (
										<Radio size={15} />
									)}
									<span>{status === 'connecting' ? 'Создаём комнату...' : 'Создать комнату'}</span>
								</button>
							</div>

							{/* Join Room */}
							<div className="rounded-2xl border border-border/80 bg-card/85 backdrop-blur-xl p-6 space-y-4 flex flex-col justify-between">
								<div>
									<h2 className="text-base font-semibold text-foreground">Войти в комнату</h2>
									<p className="text-xs text-muted-foreground mt-0.5">
										Вставь код комнаты (например, <code className="font-mono">UNI-7K2P</code>) или
										ссылку <code className="font-mono">unisono://jam/...</code>
									</p>
								</div>

								<div className="space-y-3">
									<input
										type="text"
										value={joinInput}
										onChange={e => setJoinInput(e.target.value)}
										onKeyDown={e => {
											if (e.key === 'Enter' && joinInput.trim()) void joinRoom(joinInput);
										}}
										placeholder="UNI-XXXX или unisono://jam/UNI-XXXX"
										className="w-full px-3.5 py-2.5 rounded-xl bg-background/80 border border-border/75 text-sm font-mono text-foreground placeholder:font-sans placeholder:text-foreground/45 focus:outline-none focus:border-accent"
									/>
									<button
										type="button"
										disabled={status === 'connecting' || !joinInput.trim()}
										onClick={() => void joinRoom(joinInput)}
										className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-background/85 border border-border/80 hover:bg-muted text-sm font-semibold text-foreground disabled:opacity-50 transition-colors"
									>
										<Headphones size={15} className="text-accent" />
										<span>Присоединиться</span>
									</button>
								</div>
							</div>
						</div>
					</div>
				) : (
					/* CONNECTED LIVE ROOM */
					<div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5">
						{/* Left: Live Synced Stage + Reactions */}
						<div className="space-y-4">
							<div className="relative overflow-hidden rounded-3xl border border-border/80 bg-gradient-to-br from-accent/18 via-card/90 to-card/95 backdrop-blur-xl p-6">
								{/* Floating live reactions */}
								{reactions.length > 0 && (
									<div className="pointer-events-none absolute top-4 right-5 flex flex-wrap gap-1.5 justify-end max-w-[240px]">
										{reactions.slice(-6).map(rx => (
											<span
												key={rx.id}
												className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-background/85 border border-accent/40 text-xs shadow-lg animate-bounce"
											>
												<span>{rx.emoji}</span>
												<span className="text-[10px] text-foreground/75">{rx.senderName}</span>
											</span>
										))}
									</div>
								)}

								<div className="flex items-center gap-2 flex-wrap mb-4">
									<span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-accent/20 text-accent border border-accent/35">
										{mode === 'dj' ? 'Режим DJ-эфир' : 'Режим Джем (Общий)'}
									</span>
									{isHost && (
										<div className="flex items-center gap-1 bg-background/70 p-0.5 rounded-full border border-border/60">
											<button
												type="button"
												onClick={() => setRoomMode('jam')}
												className={cn(
													'px-2.5 py-0.5 rounded-full text-[11px] transition-colors',
													mode === 'jam'
														? 'bg-accent text-accent-foreground font-medium'
														: 'text-muted-foreground hover:text-foreground'
												)}
											>
												Джем
											</button>
											<button
												type="button"
												onClick={() => setRoomMode('dj')}
												className={cn(
													'px-2.5 py-0.5 rounded-full text-[11px] transition-colors',
													mode === 'dj'
														? 'bg-accent text-accent-foreground font-medium'
														: 'text-muted-foreground hover:text-foreground'
												)}
											>
												DJ
											</button>
										</div>
									)}
									<button
										type="button"
										onClick={() => roomCode && void copyText(roomCode, 'code')}
										className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-background/70 border border-border/60 text-[11px] font-mono text-foreground/80 hover:text-foreground"
									>
										{copiedWhat === 'code' ? <Check size={11} /> : <Copy size={11} />}
										<span>{roomCode}</span>
									</button>
								</div>

								<div className="flex items-center gap-5">
									<div className="w-24 h-24 rounded-2xl overflow-hidden bg-muted shrink-0 shadow-xl border border-white/10">
										{currentTrack?.artwork ? (
											<img
												src={currentTrack.artwork}
												alt=""
												referrerPolicy="no-referrer"
												className="w-full h-full object-cover"
											/>
										) : (
											<div className="w-full h-full flex items-center justify-center text-muted-foreground">
												<Music2 size={28} />
											</div>
										)}
									</div>
									<div className="min-w-0 flex-1">
										<div className="text-xs text-accent font-medium mb-1">
											{isPlaying ? 'Синхронно играет сейчас' : 'На паузе'}
											{lastDriftMs > 0 && !isHost ? ` • дрейф ${lastDriftMs} мс` : ''}
										</div>
										<h2 className="text-xl font-bold text-foreground truncate">
											{currentTrack?.title || 'Включи любой трек в плеере'}
										</h2>
										<p className="text-sm text-muted-foreground truncate mt-0.5">
											{currentTrack?.artist || 'Он автоматически заиграет у всех участников'}
										</p>
									</div>
								</div>

								{/* Reaction bar */}
								<div className="flex items-center gap-2 mt-5 pt-4 border-t border-border/50">
									<span className="text-xs text-muted-foreground mr-1">Реакция в комнату:</span>
									{REACTION_EMOJIS.map(em => (
										<button
											key={em}
											type="button"
											onClick={() => sendReaction(em)}
											className="w-9 h-9 rounded-xl bg-background/75 border border-border/70 hover:border-accent hover:scale-110 active:scale-95 transition-all text-base flex items-center justify-center"
										>
											{em}
										</button>
									))}
								</div>
							</div>

							{/* Discord Party & Join Live Card */}
							<div className="rounded-2xl border border-indigo-400/35 bg-indigo-500/10 backdrop-blur-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
								<div className="min-w-0">
									<div className="flex items-center gap-2 flex-wrap">
										<Share2 size={14} className="text-indigo-400 shrink-0" />
										<span className="text-xs font-semibold text-foreground">
											Discord Party & Join
										</span>
										<span
											className={cn(
												'px-2 py-0.5 rounded-full text-[10px] font-semibold border',
												discordConnected
													? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
													: 'bg-muted/60 border-border/60 text-muted-foreground'
											)}
										>
											{discordConnected
												? `Подключено${discordUser ? ` (${discordUser})` : ''} • ${Math.max(1, peers.length)}/16`
												: 'Discord не запущен'}
										</span>
									</div>
									<p className="text-[11px] text-foreground/75 mt-1 leading-relaxed">
										{discordConnected
											? 'В твоём профиле Discord появилась кнопка «Присоединиться», а в любом чате Discord можно нажать «+» → Пригласить в Unisono — без копирования ссылок.'
											: 'Запусти десктопный Discord — карточка «Присоединиться» и инвайты через «+» в чате включатся автоматически.'}
									</p>
								</div>
								<button
									type="button"
									onClick={() => void handleToggleAutoAccept()}
									className={cn(
										'shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors',
										autoAcceptDiscord
											? 'bg-indigo-500/25 border-indigo-400/50 text-indigo-200 hover:bg-indigo-500/35'
											: 'bg-background/70 border-border/70 text-muted-foreground hover:text-foreground'
									)}
									title="Автоматически принимать запросы «Попроситься в Джем» от друзей в Discord"
								>
									{autoAcceptDiscord ? 'Автоприём: Вкл' : 'Автоприём: Ручной'}
								</button>
							</div>

							{/* Room Chat */}
							<div className="rounded-2xl border border-border/80 bg-card/85 backdrop-blur-xl p-4 flex flex-col h-72">
								<h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
									Чат комнаты
								</h3>
								<div className="flex-1 overflow-y-auto space-y-2 pr-1">
									{messages.length === 0 ? (
										<p className="text-xs text-muted-foreground text-center py-8">
											Напиши друзьям или кинь реакцию на трек
										</p>
									) : (
										messages.map(m => (
											<div
												key={m.id}
												className="rounded-xl bg-background/70 border border-border/50 px-3 py-1.5 text-xs"
											>
												<span className="font-semibold text-accent mr-1.5">{m.senderName}:</span>
												<span className="text-foreground/90 break-words">{m.text}</span>
											</div>
										))
									)}
								</div>
								<div className="flex items-center gap-2 mt-2 pt-2 border-t border-border/50">
									<input
										type="text"
										value={chatInput}
										onChange={e => setChatInput(e.target.value)}
										onKeyDown={e => {
											if (e.key === 'Enter') handleSendChat();
										}}
										placeholder="Написать в комнату..."
										className="flex-1 px-3 py-1.5 rounded-xl bg-background/80 border border-border/70 text-xs text-foreground focus:outline-none focus:border-accent"
									/>
									<button
										type="button"
										onClick={handleSendChat}
										disabled={!chatInput.trim()}
										className="p-2 rounded-xl bg-accent text-accent-foreground hover:opacity-90 disabled:opacity-45"
										aria-label="Отправить"
									>
										<Send size={13} />
									</button>
								</div>
							</div>
						</div>

						{/* Right: Online Participants & Pets */}
						<div className="rounded-2xl border border-border/80 bg-card/85 backdrop-blur-xl p-5 space-y-3">
							<div className="flex items-center justify-between">
								<h3 className="text-sm font-semibold text-foreground inline-flex items-center gap-2">
									<Users size={15} className="text-accent" />
									<span>Участники</span>
								</h3>
								<span className="text-xs font-mono text-accent">{peers.length} онлайн</span>
							</div>

							<div className="space-y-2">
								{peers.map(peer => (
									<div
										key={peer.peerId}
										className="flex items-center justify-between gap-2 rounded-xl bg-background/70 border border-border/60 px-3 py-2.5"
									>
										<div className="min-w-0">
											<div className="flex items-center gap-1.5">
												{peer.isHost && <Crown size={13} className="text-amber-400 shrink-0" />}
												<span className="text-xs font-semibold text-foreground truncate">
													{peer.name}
												</span>
											</div>
											<span className="text-[11px] text-muted-foreground">
												{PET_BADGES[peer.pet] ?? '✨ Питомец'}
											</span>
										</div>
										<span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
									</div>
								))}
							</div>
						</div>
					</div>
				)}
			</div>
		</div>
	);
}
