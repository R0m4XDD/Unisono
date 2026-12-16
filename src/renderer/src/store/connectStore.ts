import { create } from 'zustand';
import type { Track } from '../audio/PlayerEngine';

export interface ConnectTrackSnapshot {
	id: string;
	title: string;
	artist: string;
	artwork?: string;
	duration: number;
	sources?: Track['sources'];
}

export interface RemoteDeviceState {
	deviceId: string;
	deviceName: string;
	platform: 'desktop' | 'android';
	track: ConnectTrackSnapshot | null;
	isPlaying: boolean;
	positionSec: number;
	durationSec: number;
	sentAtMs: number;
	receivedAtMs: number;
}

export type ConnectCommandType =
	'toggle-play' | 'play' | 'pause' | 'next' | 'prev' | 'seek' | 'transfer-out';

interface ConnectStoreState {
	selfDeviceId: string;
	connected: boolean;
	remoteDevices: RemoteDeviceState[];
	sendCommandFn:
		((targetDeviceId: string, command: ConnectCommandType, value?: number) => void) | null;
	setConnected: (connected: boolean) => void;
	setSendCommandFn: (
		fn: ((targetDeviceId: string, command: ConnectCommandType, value?: number) => void) | null
	) => void;
	upsertRemoteDevice: (device: RemoteDeviceState) => void;
	pruneStaleDevices: (nowMs: number) => void;
	clearDevices: () => void;
	sendRemoteCommand: (targetDeviceId: string, command: ConnectCommandType, value?: number) => void;
}

const SELF_DEVICE_ID = `pc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

export const useConnectStore = create<ConnectStoreState>((set, get) => ({
	selfDeviceId: SELF_DEVICE_ID,
	connected: false,
	remoteDevices: [],
	sendCommandFn: null,

	setConnected: connected => set({ connected }),

	setSendCommandFn: fn => set({ sendCommandFn: fn }),

	upsertRemoteDevice: device => {
		if (!device.deviceId || device.deviceId === SELF_DEVICE_ID) return;
		const existing = get().remoteDevices.filter(d => d.deviceId !== device.deviceId);
		const next = [device, ...existing].sort((a, b) => b.receivedAtMs - a.receivedAtMs);
		set({ remoteDevices: next });
	},

	pruneStaleDevices: nowMs => {
		const prev = get().remoteDevices;
		const fresh = prev.filter(d => nowMs - d.receivedAtMs < 35_000);
		if (fresh.length !== prev.length) {
			set({ remoteDevices: fresh });
		}
	},

	clearDevices: () => set({ remoteDevices: [], connected: false }),

	sendRemoteCommand: (targetDeviceId, command, value) => {
		get().sendCommandFn?.(targetDeviceId, command, value);
	},
}));
