import { Client } from '@xhayper/discord-rpc';
import type { SetActivity } from '@xhayper/discord-rpc';

export interface DiscordJamPayload {
	roomCode: string;
	partySize: number;
	partyMax: number;
	mode: 'jam' | 'dj';
}

export interface DiscordPresencePayload {
	title: string;
	artist: string;
	album?: string;
	artwork?: string;
	isPlaying: boolean;
	currentTime: number;
	duration: number;
	jam?: DiscordJamPayload;
}

export interface DiscordJoinRequestPayload {
	userId: string;
	username: string;
	globalName?: string;
	avatar?: string;
	autoAccepted: boolean;
}

export interface DiscordRpcStatus {
	enabled: boolean;
	connected: boolean;
	clientId: string;
	username?: string;
	error?: string;
	autoAcceptJoinRequests: boolean;
	partyActive: boolean;
}

const DEFAULT_CLIENT_ID = '1580615034386518188';
const JAM_SECRET_PREFIX = 'unisono:jam:';

function parseRoomCodeFromSecret(rawSecret: unknown): string | null {
	if (typeof rawSecret !== 'string') return null;
	const trimmed = rawSecret.trim();
	const stripped = trimmed.startsWith(JAM_SECRET_PREFIX)
		? trimmed.slice(JAM_SECRET_PREFIX.length)
		: trimmed.replace(/^unisono:\/\/jam\//i, '');
	const clean = stripped.replace(/[^a-zA-Z0-9-]/g, '').toUpperCase();
	return clean.length >= 4 && clean.length <= 20 ? clean : null;
}

class DiscordRpcManager {
	private client: Client | null = null;
	private enabled = true;
	private connected = false;
	private connecting = false;
	private clientId = DEFAULT_CLIENT_ID;
	private lastError: string | undefined;
	private lastPayload: DiscordPresencePayload | null = null;
	private reconnectTimer: NodeJS.Timeout | null = null;
	private autoAcceptJoinRequests = true;
	private joinHandler: ((roomCode: string) => void) | null = null;
	private joinRequestHandler: ((req: DiscordJoinRequestPayload) => void) | null = null;

	public setJoinHandler(cb: (roomCode: string) => void): void {
		this.joinHandler = cb;
	}

	public setJoinRequestHandler(cb: (req: DiscordJoinRequestPayload) => void): void {
		this.joinRequestHandler = cb;
	}

	public setAutoAcceptJoinRequests(enabled: boolean): DiscordRpcStatus {
		this.autoAcceptJoinRequests = Boolean(enabled);
		return this.getStatus();
	}

	public async respondJoinRequest(userId: string, accept: boolean): Promise<boolean> {
		if (!this.client?.user || !this.connected || !userId) return false;
		try {
			if (accept) {
				await this.client.user.sendJoinInvite(userId);
			} else {
				await this.client.user.closeJoinRequest(userId);
			}
			return true;
		} catch (err) {
			console.warn('[DiscordRPC] respondJoinRequest failed:', err);
			return false;
		}
	}

	public getStatus(): DiscordRpcStatus {
		return {
			enabled: this.enabled,
			connected: this.connected,
			clientId: this.clientId,
			username: this.client?.user?.username,
			error: this.lastError,
			autoAcceptJoinRequests: this.autoAcceptJoinRequests,
			partyActive: Boolean(this.lastPayload?.jam?.roomCode),
		};
	}

	public async setConfig(enabled: boolean, clientId?: string): Promise<DiscordRpcStatus> {
		const nextId = clientId?.trim() || DEFAULT_CLIENT_ID;
		const idChanged = nextId !== this.clientId;
		this.enabled = enabled;
		this.clientId = nextId;

		if (!this.enabled) {
			await this.disconnect();
			return this.getStatus();
		}

		if (idChanged || !this.connected) {
			await this.disconnect();
			void this.connect();
		} else if (this.lastPayload) {
			await this.applyActivity(this.lastPayload);
		}

		return this.getStatus();
	}

	public async updatePresence(payload: DiscordPresencePayload): Promise<void> {
		this.lastPayload = payload;
		if (!this.enabled) return;

		if (!this.connected) {
			void this.connect();
			return;
		}

		await this.applyActivity(payload);
	}

	public async clearPresence(): Promise<void> {
		this.lastPayload = null;
		if (!this.client?.user || !this.connected) return;
		try {
			await this.client.user.clearActivity();
		} catch {
			// Ignore RPC clear errors
		}
	}

	public async destroy(): Promise<void> {
		this.enabled = false;
		await this.disconnect();
	}

	private async connect(): Promise<void> {
		if (!this.enabled || this.connecting || this.connected) return;
		this.connecting = true;
		this.lastError = undefined;
		this.clearReconnectTimer();

		try {
			const client = new Client({ clientId: this.clientId });
			this.client = client;

			client.on('ready', () => {
				this.connected = true;
				this.connecting = false;
				this.lastError = undefined;

				// Subscribe to Discord Party Join & Ask-to-Join events
				void client.subscribe('ACTIVITY_JOIN').catch(() => undefined);
				void client.subscribe('ACTIVITY_JOIN_REQUEST').catch(() => undefined);

				if (this.lastPayload) {
					void this.applyActivity(this.lastPayload);
				}
			});

			client.on('ACTIVITY_JOIN', (raw: unknown) => {
				const data = raw as { secret?: string } | undefined;
				const roomCode = parseRoomCodeFromSecret(data?.secret);
				if (roomCode) {
					console.log(`[DiscordRPC] ACTIVITY_JOIN received -> room ${roomCode}`);
					this.joinHandler?.(roomCode);
				}
			});

			client.on('ACTIVITY_JOIN_REQUEST', (raw: unknown) => {
				const data = raw as
					| {
							user?: {
								id?: string;
								username?: string;
								global_name?: string;
								avatar?: string;
							};
					  }
					| undefined;
				const user = data?.user;
				if (!user?.id) return;

				const req: DiscordJoinRequestPayload = {
					userId: user.id,
					username: user.username || 'Пользователь Discord',
					globalName: user.global_name || undefined,
					avatar:
						user.avatar && user.id
							? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`
							: undefined,
					autoAccepted: this.autoAcceptJoinRequests,
				};

				if (this.autoAcceptJoinRequests) {
					void this.respondJoinRequest(user.id, true);
				}
				this.joinRequestHandler?.(req);
			});

			client.on('disconnected', () => {
				this.connected = false;
				this.connecting = false;
				if (this.enabled) {
					this.scheduleReconnect();
				}
			});

			await client.login();
		} catch (err) {
			this.connected = false;
			this.connecting = false;
			this.lastError = err instanceof Error ? err.message : 'Discord not running';
			if (this.enabled) {
				this.scheduleReconnect();
			}
		}
	}

	private async disconnect(): Promise<void> {
		this.clearReconnectTimer();
		const client = this.client;
		this.client = null;
		this.connected = false;
		this.connecting = false;
		if (client) {
			try {
				await client.user?.clearActivity();
			} catch {
				// Ignore
			}
			try {
				await client.destroy();
			} catch {
				// Ignore
			}
		}
	}

	private scheduleReconnect(): void {
		this.clearReconnectTimer();
		this.reconnectTimer = setTimeout(() => {
			if (this.enabled && !this.connected) {
				void this.connect();
			}
		}, 15000);
	}

	private clearReconnectTimer(): void {
		if (this.reconnectTimer) {
			clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
	}

	private async applyActivity(payload: DiscordPresencePayload): Promise<void> {
		if (!this.client?.user || !this.connected) return;

		const jam = payload.jam;
		const details = (payload.title || (jam ? `Джем-комната ${jam.roomCode}` : 'Unisono')).slice(
			0,
			128
		);
		const baseArtist = payload.artist ? payload.artist.slice(0, 80) : 'Unisono';
		const stateText = jam
			? `${payload.isPlaying ? baseArtist : `${baseArtist} (Пауза)`} • Джем ${jam.roomCode}`.slice(
					0,
					128
				)
			: (payload.isPlaying ? baseArtist : `${baseArtist} (Пауза)`).slice(0, 128);

		const isHttpArtwork =
			typeof payload.artwork === 'string' && /^https?:\/\//i.test(payload.artwork);

		const activity: SetActivity = {
			type: 2, // Listening to Unisono
			details,
			state: stateText,
			largeImageKey: isHttpArtwork ? payload.artwork : 'unisono',
			largeImageText: jam
				? `Unisono Джем (${jam.mode === 'dj' ? 'Режим DJ' : 'Общий Джем'})`.slice(0, 128)
				: (payload.album || 'Unisono').slice(0, 128),
			instance: Boolean(jam),
		};

		if (jam?.roomCode) {
			activity.partyId = `unisono_jam_${jam.roomCode}`;
			activity.partySize = Math.max(1, Math.min(jam.partyMax || 16, jam.partySize || 1));
			activity.partyMax = Math.max(2, jam.partyMax || 16);
			activity.joinSecret = `${JAM_SECRET_PREFIX}${jam.roomCode}`;
		}

		if (payload.isPlaying && Number.isFinite(payload.duration) && payload.duration > 0) {
			const now = Date.now();
			const elapsedMs = Math.max(0, Math.floor((payload.currentTime || 0) * 1000));
			const totalMs = Math.floor(payload.duration * 1000);
			activity.startTimestamp = now - elapsedMs;
			activity.endTimestamp = now + Math.max(0, totalMs - elapsedMs);
		}

		try {
			await this.client.user.setActivity(activity);
		} catch {
			// Some Discord desktop builds only allow Party + joinSecret on ActivityType 0 (Playing).
			// Fallback cleanly to type 0 when Jam Party is active so the Join button & chat invites always work.
			if (jam?.roomCode) {
				try {
					await this.client.user.setActivity({ ...activity, type: 0 });
				} catch {
					// Ignore transient setActivity errors
				}
			}
		}
	}
}

export const discordRpc = new DiscordRpcManager();
