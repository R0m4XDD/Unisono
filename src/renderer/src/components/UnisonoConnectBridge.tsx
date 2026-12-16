import { useEffect } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { Smartphone, Monitor, Play, Pause, SkipForward, ArrowDownToLine } from 'lucide-react';
import { getCurrentSupabaseUser, getSupabaseClient } from '../lib/supabase';
import usePlayerStore, { type Track } from '../store/playerStore';
import {
	useConnectStore,
	type ConnectCommandType,
	type RemoteDeviceState,
} from '../store/connectStore';

interface DeviceStateBroadcast {
	deviceId: string;
	deviceName: string;
	platform: 'desktop' | 'android';
	track: {
		id: string;
		title: string;
		artist: string;
		artwork?: string;
		duration: number;
		sources?: Track['sources'];
	} | null;
	isPlaying: boolean;
	positionSec: number;
	durationSec: number;
	sentAtMs: number;
}

interface DeviceCommandBroadcast {
	targetDeviceId: string;
	senderDeviceId: string;
	command: ConnectCommandType;
	value?: number;
}

export function UnisonoConnectBridge() {
	const remoteDevices = useConnectStore(s => s.remoteDevices);
	const sendRemoteCommand = useConnectStore(s => s.sendRemoteCommand);

	useEffect(() => {
		let cancelled = false;
		let channel: RealtimeChannel | null = null;
		let heartbeatTimer: number | null = null;
		let pruneTimer: number | null = null;
		let playerUnsub: (() => void) | null = null;

		const selfId = useConnectStore.getState().selfDeviceId;

		const buildPayload = (): DeviceStateBroadcast => {
			const ps = usePlayerStore.getState();
			const tr = ps.currentTrack;
			return {
				deviceId: selfId,
				deviceName: 'Unisono ПК',
				platform: 'desktop',
				track: tr
					? {
							id: tr.id,
							title: tr.title,
							artist: tr.artist,
							artwork: tr.artwork,
							duration: tr.duration,
							sources: tr.sources,
						}
					: null,
				isPlaying: ps.isPlaying,
				positionSec: ps.currentTime,
				durationSec: ps.duration,
				sentAtMs: Date.now(),
			};
		};

		const broadcastSelf = () => {
			if (!channel || cancelled) return;
			void channel.send({
				type: 'broadcast',
				event: 'device-state',
				payload: buildPayload(),
			});
		};

		const setup = async () => {
			const user = await getCurrentSupabaseUser();
			if (!user || cancelled) return;

			const supabase = getSupabaseClient();
			const ch = supabase.channel(`unisono:connect:${user.id}`, {
				config: { broadcast: { self: false } },
			});
			channel = ch;

			ch.on('broadcast', { event: 'device-state' }, ({ payload }) => {
				const data = payload as DeviceStateBroadcast;
				if (!data?.deviceId || data.deviceId === selfId) return;
				useConnectStore.getState().upsertRemoteDevice({
					...data,
					receivedAtMs: Date.now(),
				});
			});

			ch.on('broadcast', { event: 'request-devices' }, () => {
				if (usePlayerStore.getState().currentTrack) {
					broadcastSelf();
				}
			});

			ch.on('broadcast', { event: 'device-command' }, ({ payload }) => {
				const cmd = payload as DeviceCommandBroadcast;
				if (!cmd || cmd.targetDeviceId !== selfId) return;
				const ps = usePlayerStore.getState();
				switch (cmd.command) {
					case 'toggle-play':
						if (ps.isPlaying) ps.pause();
						else void ps.play();
						break;
					case 'play':
						void ps.play();
						break;
					case 'pause':
					case 'transfer-out':
						ps.pause();
						break;
					case 'next':
						void ps.next();
						break;
					case 'prev':
						void ps.prev();
						break;
					case 'seek':
						if (typeof cmd.value === 'number' && Number.isFinite(cmd.value)) {
							ps.seek(Math.max(0, cmd.value));
						}
						break;
				}
				window.setTimeout(broadcastSelf, 250);
			});

			ch.subscribe(status => {
				if (status === 'SUBSCRIBED' && !cancelled) {
					useConnectStore.getState().setConnected(true);
					useConnectStore.getState().setSendCommandFn((targetDeviceId, command, value) => {
						void ch.send({
							type: 'broadcast',
							event: 'device-command',
							payload: {
								targetDeviceId,
								senderDeviceId: selfId,
								command,
								value,
							} satisfies DeviceCommandBroadcast,
						});
					});
					void ch.send({
						type: 'broadcast',
						event: 'request-devices',
						payload: { senderId: selfId },
					});
					if (usePlayerStore.getState().currentTrack) {
						broadcastSelf();
					}
				}
			});

			let prevTrackId = usePlayerStore.getState().currentTrack?.id ?? null;
			let prevPlaying = usePlayerStore.getState().isPlaying;
			playerUnsub = usePlayerStore.subscribe(st => {
				const nextId = st.currentTrack?.id ?? null;
				if (nextId !== prevTrackId || st.isPlaying !== prevPlaying) {
					prevTrackId = nextId;
					prevPlaying = st.isPlaying;
					broadcastSelf();
				}
			});

			heartbeatTimer = window.setInterval(() => {
				if (usePlayerStore.getState().isPlaying) {
					broadcastSelf();
				}
			}, 6000);

			pruneTimer = window.setInterval(() => {
				useConnectStore.getState().pruneStaleDevices(Date.now());
			}, 10_000);
		};

		void setup();

		return () => {
			cancelled = true;
			if (heartbeatTimer !== null) window.clearInterval(heartbeatTimer);
			if (pruneTimer !== null) window.clearInterval(pruneTimer);
			playerUnsub?.();
			useConnectStore.getState().setSendCommandFn(null);
			useConnectStore.getState().clearDevices();
			if (channel) {
				void getSupabaseClient().removeChannel(channel);
			}
		};
	}, []);

	// Show sleek remote-device pill when another device (e.g. Android) is actively playing
	const activeRemote: RemoteDeviceState | undefined =
		remoteDevices.find(d => d.isPlaying && d.track) ?? remoteDevices.find(d => d.track);

	if (!activeRemote || !activeRemote.track) return null;

	const remoteTrack = activeRemote.track;

	const handleTransferHere = async () => {
		const elapsedSec = activeRemote.isPlaying
			? Math.max(0, (Date.now() - activeRemote.sentAtMs) / 1000)
			: 0;
		const targetPos = Math.max(0, activeRemote.positionSec + elapsedSec);
		sendRemoteCommand(activeRemote.deviceId, 'transfer-out');
		const trackToPlay: Track = {
			id: remoteTrack.id,
			title: remoteTrack.title,
			artist: remoteTrack.artist,
			artwork: remoteTrack.artwork,
			duration: remoteTrack.duration,
			url: '',
			sources: remoteTrack.sources,
		};
		await usePlayerStore.getState().playTrack(trackToPlay);
		if (targetPos > 1.5) {
			window.setTimeout(() => {
				usePlayerStore.getState().seek(targetPos);
			}, 600);
		}
	};

	return (
		<div className="fixed bottom-24 right-4 z-40 max-w-xs rounded-2xl border border-accent/40 bg-card/95 backdrop-blur-xl shadow-2xl px-3 py-2 flex items-center gap-2.5 text-xs">
			<div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
				{activeRemote.platform === 'android' ? (
					<Smartphone className="h-4 w-4" />
				) : (
					<Monitor className="h-4 w-4" />
				)}
			</div>
			<div className="min-w-0 flex-1">
				<div className="text-[10px] font-semibold uppercase tracking-wide text-accent truncate">
					{activeRemote.isPlaying ? 'Играет на' : 'Пауза на'}: {activeRemote.deviceName}
				</div>
				<div className="font-semibold text-foreground truncate">{remoteTrack.title}</div>
				<div className="text-[11px] text-muted-foreground truncate">{remoteTrack.artist}</div>
			</div>
			<div className="flex items-center gap-1">
				<button
					type="button"
					title={activeRemote.isPlaying ? 'Пауза на устройстве' : 'Продолжить на устройстве'}
					onClick={() => sendRemoteCommand(activeRemote.deviceId, 'toggle-play')}
					className="p-1.5 rounded-lg bg-muted/70 hover:bg-muted text-foreground transition-colors"
				>
					{activeRemote.isPlaying ? (
						<Pause className="h-3.5 w-3.5" />
					) : (
						<Play className="h-3.5 w-3.5" />
					)}
				</button>
				<button
					type="button"
					title="Следующий трек"
					onClick={() => sendRemoteCommand(activeRemote.deviceId, 'next')}
					className="p-1.5 rounded-lg bg-muted/70 hover:bg-muted text-foreground transition-colors"
				>
					<SkipForward className="h-3.5 w-3.5" />
				</button>
				<button
					type="button"
					title="Перехватить воспроизведение на ПК"
					onClick={() => void handleTransferHere()}
					className="px-2 py-1 rounded-lg bg-accent text-accent-foreground font-semibold hover:opacity-90 transition-opacity flex items-center gap-1"
				>
					<ArrowDownToLine className="h-3 w-3" />
					<span>Сюда</span>
				</button>
			</div>
		</div>
	);
}
