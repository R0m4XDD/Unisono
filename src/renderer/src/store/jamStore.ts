import { create } from 'zustand';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabaseClient } from '../lib/supabase';
import usePlayerStore, { type Track } from './playerStore';
import { usePetStore } from './petStore';

export type JamMode = 'jam' | 'dj';

export interface JamPeer {
	peerId: string;
	name: string;
	pet: string;
	isHost: boolean;
	joinedAt: number;
}

export interface JamChatMessage {
	id: string;
	senderId: string;
	senderName: string;
	text: string;
	sentAt: number;
}

export interface JamReaction {
	id: string;
	senderName: string;
	emoji: string;
	sentAt: number;
}

interface JamSyncPayload {
	senderId: string;
	senderIsHost: boolean;
	mode: JamMode;
	track: Track | null;
	isPlaying: boolean;
	positionSec: number;
	sentAtMs: number;
	isHeartbeat?: boolean;
}

const NICKNAME_KEY = 'unisono-jam-nickname-v1';

function loadNickname(): string {
	if (typeof window === 'undefined') return 'Слушатель';
	try {
		return localStorage.getItem(NICKNAME_KEY)?.trim() || 'Слушатель';
	} catch {
		return 'Слушатель';
	}
}

function saveNickname(name: string): void {
	if (typeof window === 'undefined') return;
	try {
		localStorage.setItem(NICKNAME_KEY, name.trim() || 'Слушатель');
	} catch {
		// Ignore
	}
}

export function normalizeJamCode(raw: string): string {
	const cleaned = raw
		.trim()
		.replace(/^unisono:\/\/jam\//i, '')
		.replace(/^https?:\/\/[^/]+\/jam\//i, '')
		.replace(/[^a-zA-Z0-9-]/g, '')
		.toUpperCase();
	return cleaned.slice(0, 16);
}

function generateRoomCode(): string {
	const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
	let code = 'UNI-';
	for (let i = 0; i < 4; i++) {
		code += chars[Math.floor(Math.random() * chars.length)];
	}
	return code;
}

const selfPeerId = `peer_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

let activeChannel: RealtimeChannel | null = null;
let heartbeatTimer: number | null = null;
let storeUnsub: (() => void) | null = null;
let seekListener: (() => void) | null = null;
let isApplyingRemote = false;
let lastBroadcastSig = '';
let resolvingRemoteTrackId: string | null = null;
let failedRemoteTrackId: string | null = null;
let lastLocalControlAt = 0;

interface JamState {
	status: 'idle' | 'connecting' | 'connected' | 'error';
	error: string | null;
	roomCode: string | null;
	mode: JamMode;
	isHost: boolean;
	nickname: string;
	peers: JamPeer[];
	messages: JamChatMessage[];
	reactions: JamReaction[];
	lastSyncAt: number | null;
	lastDriftMs: number;

	setNickname: (name: string) => void;
	createRoom: (mode?: JamMode) => Promise<void>;
	joinRoom: (rawCodeOrLink: string) => Promise<void>;
	leaveRoom: () => Promise<void>;
	setRoomMode: (mode: JamMode) => void;
	syncNow: () => void;
	sendReaction: (emoji: string) => void;
	sendChat: (text: string) => void;
}

function cleanupRoomHooks(): void {
	if (heartbeatTimer !== null) {
		window.clearInterval(heartbeatTimer);
		heartbeatTimer = null;
	}
	if (storeUnsub) {
		storeUnsub();
		storeUnsub = null;
	}
	if (seekListener) {
		window.removeEventListener('unisono:player:seek', seekListener);
		seekListener = null;
	}
	lastBroadcastSig = '';
	resolvingRemoteTrackId = null;
	failedRemoteTrackId = null;
	lastLocalControlAt = 0;
}

export const useJamStore = create<JamState>((set, get) => {
	const broadcastState = (force = false, isHeartbeat = false): void => {
		if (!activeChannel || isApplyingRemote) return;
		const jam = get();
		if (jam.status !== 'connected') return;
		if (jam.mode === 'dj' && !jam.isHost) return;
		if (!isHeartbeat) {
			lastLocalControlAt = Date.now();
		}

		const ps = usePlayerStore.getState();
		const sanitizedTrack: Track | null = ps.currentTrack
			? {
					id: ps.currentTrack.id,
					title: ps.currentTrack.title,
					artist: ps.currentTrack.artist,
					album: ps.currentTrack.album,
					duration: ps.currentTrack.duration,
					artwork: ps.currentTrack.artwork,
					url: '',
					sources: ps.currentTrack.sources,
				}
			: null;

		const sig = `${jam.mode}:${sanitizedTrack?.id ?? 'none'}:${ps.isPlaying ? 1 : 0}:${Math.round(ps.currentTime)}`;
		if (!force && sig === lastBroadcastSig) return;
		lastBroadcastSig = sig;

		const payload: JamSyncPayload = {
			senderId: selfPeerId,
			senderIsHost: jam.isHost,
			mode: jam.mode,
			track: sanitizedTrack,
			isPlaying: ps.isPlaying,
			positionSec: ps.currentTime,
			sentAtMs: Date.now(),
			isHeartbeat,
		};

		void activeChannel.send({
			type: 'broadcast',
			event: 'sync',
			payload,
		});
		set({ lastSyncAt: Date.now() });
	};

	const applyRemoteSync = async (payload: JamSyncPayload): Promise<void> => {
		if (!payload || payload.senderId === selfPeerId) return;
		const jam = get();
		if (payload.mode && payload.mode !== jam.mode && payload.senderIsHost) {
			set({ mode: payload.mode });
		}
		// In DJ mode, ignore non-host playback commands
		if (jam.mode === 'dj' && !payload.senderIsHost) return;

		// In Jam mode (everyone can switch), never let a stale periodic heartbeat revert a recent local track switch!
		if (payload.isHeartbeat && jam.mode === 'jam' && Date.now() - lastLocalControlAt < 10_000) {
			return;
		}

		const elapsedSec = payload.isPlaying ? Math.max(0, (Date.now() - payload.sentAtMs) / 1000) : 0;
		const targetPos = Math.max(0, payload.positionSec + elapsedSec);

		// If we are already resolving this exact remote track, NEVER let a 5s heartbeat abort the in-flight load!
		if (payload.track && resolvingRemoteTrackId === payload.track.id) {
			return;
		}

		// If this exact remote track already failed on this PC, don't hijack the user's player on every 5s heartbeat!
		if (payload.track && payload.isHeartbeat && failedRemoteTrackId === payload.track.id) {
			return;
		}

		// Clear failure memory when room switches to a new track
		if (payload.track && failedRemoteTrackId && failedRemoteTrackId !== payload.track.id) {
			failedRemoteTrackId = null;
			set({ error: null });
		}

		isApplyingRemote = true;
		try {
			const ps = usePlayerStore.getState();
			if (payload.track) {
				const sameTrack = ps.currentTrack?.id === payload.track.id;
				if (!sameTrack) {
					resolvingRemoteTrackId = payload.track.id;
					try {
						await ps.playTrack(payload.track);
						failedRemoteTrackId = null;
						set({ error: null, lastSyncAt: Date.now() });
						if (targetPos > 1.2) {
							window.setTimeout(() => {
								usePlayerStore.getState().seek(targetPos);
							}, 450);
						}
						if (!payload.isPlaying) {
							window.setTimeout(() => {
								usePlayerStore.getState().pause();
							}, 500);
						}
					} catch (err) {
						failedRemoteTrackId = payload.track.id;
						const reason = err instanceof Error ? err.message : 'Нет доступного аудиопотока';
						console.warn('[JamStore] Remote track failed to resolve:', reason);
						set({
							error: `Не удалось воспроизвести трек «${payload.track.title}» из комнаты: ${reason}. Ты можешь включить свой трек или нажать «Синхронизировать».`,
						});
					} finally {
						if (resolvingRemoteTrackId === payload.track.id) {
							resolvingRemoteTrackId = null;
						}
					}
				} else {
					const driftSec = Math.abs(ps.currentTime - targetPos);
					set({ lastDriftMs: Math.round(driftSec * 1000), lastSyncAt: Date.now() });
					if (driftSec > 2.2) {
						ps.seek(targetPos);
					}
					if (payload.isPlaying && !ps.isPlaying) {
						await ps.play();
					} else if (!payload.isPlaying && ps.isPlaying) {
						ps.pause();
					}
				}
			} else if (!payload.isPlaying && ps.isPlaying && !payload.isHeartbeat) {
				ps.pause();
			}
		} finally {
			window.setTimeout(() => {
				isApplyingRemote = false;
			}, 350);
		}
	};

	const connectToChannel = async (
		roomCode: string,
		isHost: boolean,
		mode: JamMode
	): Promise<void> => {
		await get().leaveRoom();
		set({
			status: 'connecting',
			error: null,
			roomCode,
			isHost,
			mode,
			peers: [],
			messages: [],
			reactions: [],
		});

		try {
			const supabase = getSupabaseClient();
			const channel = supabase.channel(`unisono:jam:${roomCode}`, {
				config: {
					broadcast: { self: false },
					presence: { key: selfPeerId },
				},
			});
			activeChannel = channel;

			channel.on('presence', { event: 'sync' }, () => {
				const rawState = channel.presenceState<JamPeer>();
				const list: JamPeer[] = [];
				Object.values(rawState).forEach(entries => {
					const latest = entries[0];
					if (latest && latest.peerId) {
						list.push(latest);
					}
				});
				list.sort((a, b) => Number(b.isHost) - Number(a.isHost) || a.joinedAt - b.joinedAt);
				set({ peers: list });
			});

			channel.on('broadcast', { event: 'sync' }, ({ payload }) => {
				void applyRemoteSync(payload as JamSyncPayload);
			});

			channel.on('broadcast', { event: 'request-sync' }, () => {
				if (get().isHost) {
					broadcastState(true);
				}
			});

			channel.on('broadcast', { event: 'reaction' }, ({ payload }) => {
				const rx = payload as JamReaction;
				if (!rx?.id) return;
				set(s => ({ reactions: [...s.reactions.slice(-14), rx] }));
				window.setTimeout(() => {
					set(s => ({ reactions: s.reactions.filter(item => item.id !== rx.id) }));
				}, 3200);
			});

			channel.on('broadcast', { event: 'chat' }, ({ payload }) => {
				const msg = payload as JamChatMessage;
				if (!msg?.id || !msg.text) return;
				set(s => ({ messages: [...s.messages.slice(-49), msg] }));
			});

			await new Promise<void>((resolve, reject) => {
				const timeout = window.setTimeout(() => {
					reject(new Error('Таймаут подключения к Realtime-комнате'));
				}, 9000);

				channel.subscribe(async status => {
					if (status === 'SUBSCRIBED') {
						window.clearTimeout(timeout);
						const pet = usePetStore.getState().resolvedSpecies || 'uni';
						await channel.track({
							peerId: selfPeerId,
							name: get().nickname || 'Слушатель',
							pet,
							isHost,
							joinedAt: Date.now(),
						} satisfies JamPeer);
						resolve();
					} else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
						window.clearTimeout(timeout);
						reject(new Error('Не удалось подключиться к комнате (Supabase Realtime)'));
					}
				});
			});

			set({ status: 'connected', error: null });

			// Watch local player changes to broadcast
			let prevTrackId = usePlayerStore.getState().currentTrack?.id ?? null;
			let prevPlaying = usePlayerStore.getState().isPlaying;
			storeUnsub = usePlayerStore.subscribe(state => {
				const nextTrackId = state.currentTrack?.id ?? null;
				if (nextTrackId !== prevTrackId || state.isPlaying !== prevPlaying) {
					prevTrackId = nextTrackId;
					prevPlaying = state.isPlaying;
					broadcastState(true);
				}
			});

			seekListener = () => {
				broadcastState(true);
			};
			window.addEventListener('unisono:player:seek', seekListener);

			heartbeatTimer = window.setInterval(() => {
				if (get().isHost) {
					broadcastState(true, true);
				}
			}, 8000);

			if (isHost) {
				broadcastState(true);
			} else {
				void channel.send({
					type: 'broadcast',
					event: 'request-sync',
					payload: { senderId: selfPeerId },
				});
			}
		} catch (err) {
			cleanupRoomHooks();
			if (activeChannel) {
				void getSupabaseClient().removeChannel(activeChannel);
				activeChannel = null;
			}
			set({
				status: 'error',
				error: err instanceof Error ? err.message : 'Ошибка подключения к комнате',
				roomCode: null,
			});
		}
	};

	return {
		status: 'idle',
		error: null,
		roomCode: null,
		mode: 'jam',
		isHost: false,
		nickname: loadNickname(),
		peers: [],
		messages: [],
		reactions: [],
		lastSyncAt: null,
		lastDriftMs: 0,

		setNickname: name => {
			const clean = name.slice(0, 24);
			saveNickname(clean);
			set({ nickname: clean });
		},

		createRoom: async (mode = 'jam') => {
			const code = generateRoomCode();
			await connectToChannel(code, true, mode);
		},

		joinRoom: async rawCodeOrLink => {
			const code = normalizeJamCode(rawCodeOrLink);
			if (code.length < 4) {
				set({ status: 'error', error: 'Введи корректный код комнаты (например, UNI-4829)' });
				return;
			}
			await connectToChannel(code, false, 'jam');
		},

		leaveRoom: async () => {
			cleanupRoomHooks();
			if (activeChannel) {
				const ch = activeChannel;
				activeChannel = null;
				try {
					await getSupabaseClient().removeChannel(ch);
				} catch {
					// Ignore
				}
			}
			set({
				status: 'idle',
				error: null,
				roomCode: null,
				isHost: false,
				peers: [],
				messages: [],
				reactions: [],
				lastSyncAt: null,
				lastDriftMs: 0,
			});
		},

		setRoomMode: mode => {
			if (!get().isHost) return;
			set({ mode });
			broadcastState(true);
		},

		syncNow: () => {
			if (!activeChannel) return;
			failedRemoteTrackId = null;
			resolvingRemoteTrackId = null;
			set({ error: null });
			if (get().isHost) {
				broadcastState(true, false);
			} else {
				void activeChannel.send({
					type: 'broadcast',
					event: 'request-sync',
					payload: { senderId: selfPeerId },
				});
			}
		},

		sendReaction: emoji => {
			if (!activeChannel || get().status !== 'connected') return;
			const rx: JamReaction = {
				id: `rx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
				senderName: get().nickname || 'Слушатель',
				emoji,
				sentAt: Date.now(),
			};
			set(s => ({ reactions: [...s.reactions.slice(-14), rx] }));
			window.setTimeout(() => {
				set(s => ({ reactions: s.reactions.filter(item => item.id !== rx.id) }));
			}, 3200);
			void activeChannel.send({
				type: 'broadcast',
				event: 'reaction',
				payload: rx,
			});
		},

		sendChat: rawText => {
			const text = rawText.trim().slice(0, 240);
			if (!text || !activeChannel || get().status !== 'connected') return;
			const msg: JamChatMessage = {
				id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
				senderId: selfPeerId,
				senderName: get().nickname || 'Слушатель',
				text,
				sentAt: Date.now(),
			};
			set(s => ({ messages: [...s.messages.slice(-49), msg] }));
			void activeChannel.send({
				type: 'broadcast',
				event: 'chat',
				payload: msg,
			});
		},
	};
});
