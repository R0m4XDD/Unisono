import React, { useEffect, useRef, useState } from 'react';
import { Check, Radio, X } from 'lucide-react';
import usePlayerStore from '../store/playerStore';
import { useAudioStudioStore } from '../store/audioStudioStore';
import { useJamStore } from '../store/jamStore';
import { unisono, type DiscordJoinRequest } from '../unisono';

export const DISCORD_SETTINGS_KEY = 'unisono-discord-rpc-v1';
export const DEFAULT_DISCORD_CLIENT_ID = '1580615034386518188';
const DISCORD_AUTO_ACCEPT_KEY = 'unisono-discord-auto-accept-v1';

export function loadDiscordSettings(): { enabled: boolean; clientId: string } {
	try {
		const raw = localStorage.getItem(DISCORD_SETTINGS_KEY);
		if (!raw) return { enabled: true, clientId: DEFAULT_DISCORD_CLIENT_ID };
		const parsed = JSON.parse(raw) as { enabled?: boolean; clientId?: string };
		return {
			enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
			clientId: parsed.clientId?.trim() || DEFAULT_DISCORD_CLIENT_ID,
		};
	} catch {
		return { enabled: true, clientId: DEFAULT_DISCORD_CLIENT_ID };
	}
}

export function saveDiscordSettings(enabled: boolean, clientId: string): void {
	try {
		localStorage.setItem(
			DISCORD_SETTINGS_KEY,
			JSON.stringify({ enabled, clientId: clientId.trim() || DEFAULT_DISCORD_CLIENT_ID })
		);
	} catch {
		// Ignore
	}
}

export function loadDiscordAutoAccept(): boolean {
	try {
		const raw = localStorage.getItem(DISCORD_AUTO_ACCEPT_KEY);
		return raw === null ? true : raw === 'true';
	} catch {
		return true;
	}
}

export function saveDiscordAutoAccept(enabled: boolean): void {
	try {
		localStorage.setItem(DISCORD_AUTO_ACCEPT_KEY, String(enabled));
	} catch {
		// Ignore
	}
}

export function DiscordRpcBridge() {
	const currentTrack = usePlayerStore(state => state.currentTrack);
	const isPlaying = usePlayerStore(state => state.isPlaying);
	const currentTime = usePlayerStore(state => state.currentTime);
	const duration = usePlayerStore(state => state.duration);
	const ghostMode = useAudioStudioStore(state => state.ghostMode);

	const jamStatus = useJamStore(state => state.status);
	const jamRoomCode = useJamStore(state => state.roomCode);
	const jamMode = useJamStore(state => state.mode);
	const jamPeersCount = useJamStore(state => state.peers.length);

	const [pendingRequests, setPendingRequests] = useState<DiscordJoinRequest[]>([]);
	const [autoNotice, setAutoNotice] = useState<string | null>(null);

	const lastSentRef = useRef<{
		trackId: string | null;
		isPlaying: boolean;
		time: number;
		sentAt: number;
		jamSig: string;
	}>({
		trackId: null,
		isPlaying: false,
		time: 0,
		sentAt: 0,
		jamSig: '',
	});

	// Initialize Discord RPC config & Auto-Accept on startup
	useEffect(() => {
		const cfg = loadDiscordSettings();
		void unisono.discord.setConfig(cfg.enabled, cfg.clientId).catch(() => undefined);
		void unisono.discord.setAutoAccept(loadDiscordAutoAccept()).catch(() => undefined);
	}, []);

	// Listen for Ask-to-Join requests from Discord friends
	useEffect(() => {
		let noticeTimer: number | null = null;
		const cleanup = unisono.discord.onJoinRequest(req => {
			const displayName = req.globalName || req.username;
			if (req.autoAccepted) {
				setAutoNotice(`${displayName} приглашён в Джем через Discord`);
				if (noticeTimer) window.clearTimeout(noticeTimer);
				noticeTimer = window.setTimeout(() => setAutoNotice(null), 4000);
			} else {
				setPendingRequests(prev =>
					prev.some(r => r.userId === req.userId) ? prev : [...prev, req]
				);
			}
		});
		return () => {
			cleanup();
			if (noticeTimer) window.clearTimeout(noticeTimer);
		};
	}, []);

	// Sync Rich Presence + Discord Party & Join whenever track, play state, seek, or Jam Room changes
	useEffect(() => {
		const jamActive = jamStatus === 'connected' && Boolean(jamRoomCode);
		const jamPayload =
			jamActive && jamRoomCode
				? {
						roomCode: jamRoomCode,
						partySize: Math.max(1, jamPeersCount),
						partyMax: 16,
						mode: jamMode,
					}
				: undefined;
		const jamSig = jamPayload
			? `${jamPayload.roomCode}:${jamPayload.partySize}:${jamPayload.mode}`
			: '';

		if (ghostMode || (!currentTrack && !jamPayload)) {
			if (lastSentRef.current.trackId !== null || lastSentRef.current.jamSig !== '' || ghostMode) {
				lastSentRef.current.trackId = null;
				lastSentRef.current.jamSig = '';
				void unisono.discord.clear().catch(() => undefined);
			}
			return;
		}

		const now = Date.now();
		const prev = lastSentRef.current;
		const trackId = currentTrack?.id ?? '__jam_idle__';
		const trackChanged = prev.trackId !== trackId;
		const playStateChanged = prev.isPlaying !== isPlaying;
		const jamChanged = prev.jamSig !== jamSig;
		const expectedTime = prev.isPlaying ? prev.time + (now - prev.sentAt) / 1000 : prev.time;
		const seeked = currentTrack ? Math.abs(currentTime - expectedTime) > 3 : false;

		if (!trackChanged && !playStateChanged && !seeked && !jamChanged) {
			return;
		}

		lastSentRef.current = {
			trackId,
			isPlaying,
			time: currentTime,
			sentAt: now,
			jamSig,
		};

		void unisono.discord
			.update({
				title:
					currentTrack?.title || (jamPayload ? `Джем-комната ${jamPayload.roomCode}` : 'Unisono'),
				artist: currentTrack?.artist || 'Ожидание трека',
				album: currentTrack?.album,
				artwork: currentTrack?.artwork,
				isPlaying: Boolean(currentTrack && isPlaying),
				currentTime: currentTrack ? currentTime : 0,
				duration: currentTrack ? duration || currentTrack.duration || 0 : 0,
				jam: jamPayload,
			})
			.catch(() => undefined);
	}, [
		currentTrack,
		isPlaying,
		currentTime,
		duration,
		ghostMode,
		jamStatus,
		jamRoomCode,
		jamMode,
		jamPeersCount,
	]);

	const handleRespond = async (userId: string, accept: boolean): Promise<void> => {
		setPendingRequests(prev => prev.filter(r => r.userId !== userId));
		await unisono.discord.respondJoinRequest(userId, accept).catch(() => undefined);
	};

	if (!autoNotice && pendingRequests.length === 0) return null;

	return (
		<div className="fixed bottom-24 right-5 z-50 flex flex-col gap-2 max-w-xs pointer-events-auto">
			{autoNotice && (
				<div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl border border-indigo-400/40 bg-card/95 backdrop-blur-2xl shadow-2xl text-xs text-foreground">
					<Radio size={15} className="text-indigo-400 shrink-0 animate-pulse" />
					<span className="leading-snug">{autoNotice}</span>
				</div>
			)}

			{pendingRequests.map(req => (
				<div
					key={req.userId}
					className="flex items-center gap-3 p-3 rounded-2xl border border-indigo-400/45 bg-card/95 backdrop-blur-2xl shadow-2xl"
				>
					{req.avatar ? (
						<img
							src={req.avatar}
							alt={req.username}
							className="w-9 h-9 rounded-full object-cover shrink-0 border border-white/15"
						/>
					) : (
						<div className="w-9 h-9 rounded-full bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center shrink-0">
							<Radio size={15} className="text-indigo-400" />
						</div>
					)}
					<div className="min-w-0 flex-1">
						<p className="text-xs font-semibold text-foreground truncate">
							{req.globalName || req.username}
						</p>
						<p className="text-[11px] text-muted-foreground">Хочет войти в Джем (Discord)</p>
					</div>
					<div className="flex items-center gap-1 shrink-0">
						<button
							type="button"
							onClick={() => void handleRespond(req.userId, true)}
							className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/35 transition-colors"
							title="Принять в Джем"
							aria-label="Принять"
						>
							<Check size={14} />
						</button>
						<button
							type="button"
							onClick={() => void handleRespond(req.userId, false)}
							className="p-1.5 rounded-lg bg-red-500/20 text-red-300 hover:bg-red-500/35 transition-colors"
							title="Отклонить"
							aria-label="Отклонить"
						>
							<X size={14} />
						</button>
					</div>
				</div>
			))}
		</div>
	);
}
