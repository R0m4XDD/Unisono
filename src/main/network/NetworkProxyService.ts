import { app, ipcMain, net as electronNet, session } from 'electron';
import fs from 'fs';
import http from 'http';
import https from 'https';
import net from 'net';
import os from 'os';
import path from 'path';
import type { Duplex } from 'stream';
import tls from 'tls';
import { URL } from 'url';
import {
	openDpiBypassDuplex,
	openDpiBypassRawSocket,
	writeFragmentedTlsHello,
	type DohProvider,
} from './dpiBypass';

export type NetworkProxyProtocol = 'http' | 'socks5';
export type NetworkMode = 'direct' | 'dpi' | 'proxy' | 'hybrid';
export type EffectiveNetworkRoute =
	'direct' | 'dpi' | 'proxy' | 'remote-proxy' | 'hybrid-fallback-dpi';

export interface NetworkProxyConfig {
	mode: NetworkMode;
	enabled: boolean;
	protocol: NetworkProxyProtocol;
	host: string;
	port: number;
	username: string;
	password: string;
	dpiDohProvider: DohProvider;
	dpiChunkSize: number;
	remoteConfigUrl: string;
	remoteAuthToken: string;
	hybridFallbackToDpi: boolean;
}

export interface NetworkRuntimeStatus {
	mode: NetworkMode;
	effectiveRoute: EffectiveNetworkRoute;
	remoteLoaded: boolean;
	remoteLabel?: string;
	remoteEndpoint?: string;
	remoteUpdatedAt?: number;
	remoteError?: string;
	fallbackActive: boolean;
	fallbackReason?: string;
}

export interface NetworkProxyTestResult {
	ok: boolean;
	route?: EffectiveNetworkRoute;
	ip?: string;
	country?: string;
	city?: string;
	isp?: string;
	latencyMs: number;
	error?: string;
}

export interface ProxyTarget {
	protocol: NetworkProxyProtocol;
	host: string;
	port: number;
	username: string;
	password: string;
	label?: string;
}

const CONFIG_PATH = path.join(os.homedir(), '.unisono-proxy.json');
const REMOTE_REFRESH_INTERVAL_MS = 30 * 60_000;
const FALLBACK_COOLDOWN_MS = 60_000;
export const DEFAULT_REMOTE_CONFIG_URL = 'https://unisono-net.kr200987474.workers.dev';
export const DEFAULT_REMOTE_AUTH_TOKEN = 'unisono-secret-key';

const DEFAULT_CONFIG: NetworkProxyConfig = {
	mode: 'hybrid',
	enabled: true,
	protocol: 'http',
	host: '',
	port: 8080,
	username: '',
	password: '',
	dpiDohProvider: 'cloudflare',
	dpiChunkSize: 2,
	remoteConfigUrl: DEFAULT_REMOTE_CONFIG_URL,
	remoteAuthToken: DEFAULT_REMOTE_AUTH_TOKEN,
	hybridFallbackToDpi: true,
};

let currentConfig: NetworkProxyConfig = { ...DEFAULT_CONFIG };
let remoteProxyTarget: ProxyTarget | null = null;
let remoteUpdatedAt: number | undefined;
let remoteError: string | undefined;
let hybridFallbackUntil = 0;
let hybridFallbackReason: string | undefined;
let remoteRefreshTimer: NodeJS.Timeout | null = null;

let bridgeServer: http.Server | null = null;
let bridgePort = 0;
const bridgeSockets = new Set<net.Socket>();
const changeListeners = new Set<() => void>();
let globalFetchPatched = false;
let nativeFetchRef: typeof globalThis.fetch | null = null;

function isValidTarget(target: Pick<ProxyTarget, 'host' | 'port'> | null | undefined): boolean {
	return Boolean(
		target && target.host.trim().length > 0 && target.port >= 1 && target.port <= 65535
	);
}

export function sanitizeConfig(
	raw: Partial<NetworkProxyConfig> | null | undefined
): NetworkProxyConfig {
	const protocol: NetworkProxyProtocol = raw?.protocol === 'socks5' ? 'socks5' : 'http';
	const host = typeof raw?.host === 'string' ? raw.host.trim() : '';
	const parsedPort =
		typeof raw?.port === 'number'
			? Math.trunc(raw.port)
			: Number.parseInt(String(raw?.port ?? ''), 10);
	const port =
		Number.isFinite(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? parsedPort : 8080;
	const username = typeof raw?.username === 'string' ? raw.username.trim() : '';
	const password = typeof raw?.password === 'string' ? raw.password : '';
	const dpiDohProvider: DohProvider = raw?.dpiDohProvider === 'google' ? 'google' : 'cloudflare';
	const rawChunk =
		typeof raw?.dpiChunkSize === 'number'
			? Math.trunc(raw.dpiChunkSize)
			: Number.parseInt(String(raw?.dpiChunkSize ?? '2'), 10);
	const dpiChunkSize = Number.isFinite(rawChunk) ? Math.max(1, Math.min(16, rawChunk)) : 2;
	const remoteConfigUrl =
		typeof raw?.remoteConfigUrl === 'string'
			? raw.remoteConfigUrl.trim()
			: DEFAULT_REMOTE_CONFIG_URL;
	const remoteAuthToken =
		typeof raw?.remoteAuthToken === 'string'
			? raw.remoteAuthToken.trim()
			: DEFAULT_REMOTE_AUTH_TOKEN;
	const hybridFallbackToDpi =
		typeof raw?.hybridFallbackToDpi === 'boolean' ? raw.hybridFallbackToDpi : true;

	let mode: NetworkMode;
	if (
		raw?.mode === 'direct' ||
		raw?.mode === 'dpi' ||
		raw?.mode === 'proxy' ||
		raw?.mode === 'hybrid'
	) {
		mode = raw.mode;
	} else if (raw?.enabled === true) {
		mode = 'proxy';
	} else if (raw?.enabled === false) {
		mode = 'direct';
	} else {
		mode = DEFAULT_CONFIG.mode;
	}

	if (mode === 'proxy' && !host) {
		mode = 'direct';
	}

	const enabled = mode !== 'direct';
	return {
		mode,
		enabled,
		protocol,
		host,
		port,
		username,
		password,
		dpiDohProvider,
		dpiChunkSize,
		remoteConfigUrl,
		remoteAuthToken,
		hybridFallbackToDpi,
	};
}

export function parseProxyUriString(rawInput: string): ProxyTarget | null {
	const text = rawInput.trim();
	if (!text) return null;
	const match = text.match(
		/^(?:(https?|socks5h?|socks):\/\/)?(?:([^\s:@/]+):([^\s@/]+)@)?([a-zA-Z0-9.-]+):(\d{1,5})$/i
	);
	if (!match) return null;
	const [, rawProto, user, pass, host, portStr] = match;
	const port = Number.parseInt(portStr, 10);
	if (!host || !Number.isFinite(port) || port < 1 || port > 65535) return null;
	const protocol: NetworkProxyProtocol =
		rawProto && rawProto.toLowerCase().startsWith('socks') ? 'socks5' : 'http';
	return {
		protocol,
		host: host.trim(),
		port,
		username: user ? decodeURIComponent(user) : '',
		password: pass ? decodeURIComponent(pass) : '',
	};
}

export function parseRemoteProxyPayload(raw: unknown): ProxyTarget | null {
	if (typeof raw === 'string') {
		return parseProxyUriString(raw);
	}
	if (!raw || typeof raw !== 'object') return null;

	const rec = raw as Record<string, unknown>;
	if (rec.enabled === false) return null;

	const label =
		typeof rec.note === 'string'
			? rec.note.trim()
			: typeof rec.label === 'string'
				? rec.label.trim()
				: undefined;

	if (typeof rec.proxy === 'string') {
		const parsed = parseProxyUriString(rec.proxy);
		if (parsed) return { ...parsed, label };
	}

	if (typeof rec.url === 'string') {
		const parsed = parseProxyUriString(rec.url);
		if (parsed) return { ...parsed, label };
	}

	if (Array.isArray(rec.proxies)) {
		for (const item of rec.proxies) {
			const parsed = parseRemoteProxyPayload(item);
			if (parsed) return { ...parsed, label: parsed.label ?? label };
		}
	}

	if (typeof rec.host === 'string' && rec.host.trim()) {
		const port =
			typeof rec.port === 'number'
				? Math.trunc(rec.port)
				: Number.parseInt(String(rec.port ?? ''), 10);
		if (Number.isFinite(port) && port >= 1 && port <= 65535) {
			return {
				protocol: rec.protocol === 'socks5' ? 'socks5' : 'http',
				host: rec.host.trim(),
				port,
				username: typeof rec.username === 'string' ? rec.username.trim() : '',
				password: typeof rec.password === 'string' ? rec.password : '',
				label,
			};
		}
	}

	return null;
}

function isLocalHostname(hostname: string): boolean {
	const h = hostname.toLowerCase();
	return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
}

function isFallbackCooldownActive(): boolean {
	return Date.now() < hybridFallbackUntil;
}

function triggerHybridFallback(reason: string): void {
	if (currentConfig.mode !== 'hybrid' || !currentConfig.hybridFallbackToDpi) return;
	hybridFallbackUntil = Date.now() + FALLBACK_COOLDOWN_MS;
	hybridFallbackReason = reason;
	console.warn(`[NetworkProxy] Hybrid fallback to DPI bypass activated: ${reason}`);
}

function resolveHybridUpstreamTarget(cfg: NetworkProxyConfig): {
	target: ProxyTarget | null;
	source: 'remote-proxy' | 'proxy' | null;
} {
	if (isValidTarget(remoteProxyTarget)) {
		return { target: remoteProxyTarget, source: 'remote-proxy' };
	}
	if (isValidTarget(cfg)) {
		return {
			target: {
				protocol: cfg.protocol,
				host: cfg.host,
				port: cfg.port,
				username: cfg.username,
				password: cfg.password,
			},
			source: 'proxy',
		};
	}
	return { target: null, source: null };
}

export function getEffectiveRoute(cfg: NetworkProxyConfig = currentConfig): EffectiveNetworkRoute {
	if (cfg.mode === 'direct') return 'direct';
	if (cfg.mode === 'dpi') return 'dpi';
	if (cfg.mode === 'proxy') {
		return isValidTarget(cfg) ? 'proxy' : 'direct';
	}
	// hybrid
	const resolved = resolveHybridUpstreamTarget(cfg);
	if (resolved.target && resolved.source && !isFallbackCooldownActive()) {
		return resolved.source;
	}
	if (cfg.hybridFallbackToDpi) {
		return 'hybrid-fallback-dpi';
	}
	return 'direct';
}

export function getNetworkRuntimeStatus(): NetworkRuntimeStatus {
	const effectiveRoute = getEffectiveRoute(currentConfig);
	const fallbackActive =
		currentConfig.mode === 'hybrid' && effectiveRoute === 'hybrid-fallback-dpi';
	return {
		mode: currentConfig.mode,
		effectiveRoute,
		remoteLoaded: isValidTarget(remoteProxyTarget),
		remoteLabel: remoteProxyTarget?.label,
		remoteEndpoint: remoteProxyTarget
			? `${remoteProxyTarget.protocol.toUpperCase()} ${remoteProxyTarget.host}:${remoteProxyTarget.port}`
			: undefined,
		remoteUpdatedAt,
		remoteError,
		fallbackActive,
		fallbackReason: fallbackActive
			? hybridFallbackReason ||
				remoteError ||
				(!currentConfig.remoteConfigUrl
					? 'Удалённый конфиг не указан — работает локальный DPI-обход'
					: 'Прокси недоступен — активен резервный DPI-обход')
			: undefined,
	};
}

function readExactBytes(socket: net.Socket, count: number, timeoutMs: number): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		let total = 0;

		const cleanup = (): void => {
			clearTimeout(timer);
			socket.removeListener('data', onData);
			socket.removeListener('error', onError);
			socket.removeListener('close', onClose);
		};

		const timer = setTimeout(() => {
			cleanup();
			reject(new Error('Таймаут ответа от прокси-сервера'));
		}, timeoutMs);

		const onError = (err: Error): void => {
			cleanup();
			reject(err);
		};

		const onClose = (): void => {
			cleanup();
			reject(new Error('Прокси-сервер закрыл соединение'));
		};

		const onData = (chunk: Buffer): void => {
			chunks.push(chunk);
			total += chunk.length;
			if (total >= count) {
				cleanup();
				const full = Buffer.concat(chunks);
				const exact = full.subarray(0, count);
				const rest = full.subarray(count);
				if (rest.length > 0) {
					socket.unshift(rest);
				}
				resolve(exact);
			}
		};

		socket.on('data', onData);
		socket.on('error', onError);
		socket.on('close', onClose);
	});
}

function readUntilDelimiter(
	socket: net.Socket,
	delimiter: Buffer,
	maxBytes: number,
	timeoutMs: number
): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		let total = 0;

		const cleanup = (): void => {
			clearTimeout(timer);
			socket.removeListener('data', onData);
			socket.removeListener('error', onError);
			socket.removeListener('close', onClose);
		};

		const timer = setTimeout(() => {
			cleanup();
			reject(new Error('Таймаут handshake прокси'));
		}, timeoutMs);

		const onError = (err: Error): void => {
			cleanup();
			reject(err);
		};

		const onClose = (): void => {
			cleanup();
			reject(new Error('Прокси закрыл соединение во время CONNECT'));
		};

		const onData = (chunk: Buffer): void => {
			chunks.push(chunk);
			total += chunk.length;
			const merged = Buffer.concat(chunks);
			const idx = merged.indexOf(delimiter);
			if (idx !== -1) {
				cleanup();
				const headerEnd = idx + delimiter.length;
				const headerBuf = merged.subarray(0, headerEnd);
				const rest = merged.subarray(headerEnd);
				if (rest.length > 0) {
					socket.unshift(rest);
				}
				resolve(headerBuf);
				return;
			}
			if (total > maxBytes) {
				cleanup();
				reject(new Error('Слишком большой заголовок ответа прокси'));
			}
		};

		socket.on('data', onData);
		socket.on('error', onError);
		socket.on('close', onClose);
	});
}

function connectTcp(host: string, port: number, timeoutMs: number): Promise<net.Socket> {
	return new Promise((resolve, reject) => {
		const socket = net.connect({ host, port });
		let settled = false;

		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			socket.destroy();
			reject(new Error(`Таймаут подключения к прокси ${host}:${port}`));
		}, timeoutMs);

		socket.once('connect', () => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			socket.setNoDelay(true);
			resolve(socket);
		});

		socket.once('error', err => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			socket.destroy();
			reject(err);
		});
	});
}

async function openHttpProxyTunnel(
	targetHost: string,
	targetPort: number,
	target: ProxyTarget,
	timeoutMs: number
): Promise<net.Socket> {
	const socket = await connectTcp(target.host, target.port, timeoutMs);
	try {
		const lines = [
			`CONNECT ${targetHost}:${targetPort} HTTP/1.1`,
			`Host: ${targetHost}:${targetPort}`,
			'Proxy-Connection: keep-alive',
		];
		if (target.username || target.password) {
			const token = Buffer.from(`${target.username}:${target.password}`).toString('base64');
			lines.push(`Proxy-Authorization: Basic ${token}`);
		}
		lines.push('', '');
		socket.write(lines.join('\r\n'));

		const headerBuf = await readUntilDelimiter(socket, Buffer.from('\r\n\r\n'), 16384, timeoutMs);
		const firstLine = headerBuf.toString('utf8').split('\r\n')[0] || '';
		const match = firstLine.match(/^HTTP\/\d\.\d\s+(\d{3})/i);
		const statusCode = match ? Number.parseInt(match[1], 10) : 0;
		if (statusCode === 407) {
			throw new Error('Ошибка авторизации прокси (407): проверьте логин и пароль');
		}
		if (statusCode < 200 || statusCode >= 300) {
			throw new Error(`HTTP-прокси отклонил CONNECT (${firstLine || 'нет ответа'})`);
		}
		return socket;
	} catch (err) {
		socket.destroy();
		throw err;
	}
}

async function openSocks5Tunnel(
	targetHost: string,
	targetPort: number,
	target: ProxyTarget,
	timeoutMs: number
): Promise<net.Socket> {
	const socket = await connectTcp(target.host, target.port, timeoutMs);
	try {
		const hasAuth = target.username.length > 0 || target.password.length > 0;
		const greeting = hasAuth
			? Buffer.from([0x05, 0x02, 0x00, 0x02])
			: Buffer.from([0x05, 0x01, 0x00]);
		socket.write(greeting);

		const methodReply = await readExactBytes(socket, 2, timeoutMs);
		if (methodReply[0] !== 0x05) {
			throw new Error('Сервер не ответил по протоколу SOCKS5');
		}
		const chosenMethod = methodReply[1];
		if (chosenMethod === 0xff) {
			throw new Error('SOCKS5-прокси отклонил метод авторизации');
		}
		if (chosenMethod === 0x02) {
			const userBuf = Buffer.from(target.username, 'utf8');
			const passBuf = Buffer.from(target.password, 'utf8');
			if (userBuf.length > 255 || passBuf.length > 255) {
				throw new Error('Слишком длинный логин или пароль для SOCKS5');
			}
			const authReq = Buffer.concat([
				Buffer.from([0x01, userBuf.length]),
				userBuf,
				Buffer.from([passBuf.length]),
				passBuf,
			]);
			socket.write(authReq);
			const authReply = await readExactBytes(socket, 2, timeoutMs);
			if (authReply[1] !== 0x00) {
				throw new Error('SOCKS5: неверный логин или пароль');
			}
		} else if (chosenMethod !== 0x00) {
			throw new Error(`SOCKS5: неподдерживаемый метод авторизации (${chosenMethod})`);
		}

		const portBuf = Buffer.alloc(2);
		portBuf.writeUInt16BE(targetPort, 0);

		let addrPart: Buffer;
		if (net.isIPv4(targetHost)) {
			const octets = targetHost.split('.').map(n => Number.parseInt(n, 10));
			addrPart = Buffer.from([
				0x01,
				octets[0] ?? 0,
				octets[1] ?? 0,
				octets[2] ?? 0,
				octets[3] ?? 0,
			]);
		} else {
			const hostBuf = Buffer.from(targetHost, 'utf8');
			if (hostBuf.length > 255) {
				throw new Error('Слишком длинное имя хоста для SOCKS5');
			}
			addrPart = Buffer.concat([Buffer.from([0x03, hostBuf.length]), hostBuf]);
		}

		const connectReq = Buffer.concat([Buffer.from([0x05, 0x01, 0x00]), addrPart, portBuf]);
		socket.write(connectReq);

		const head = await readExactBytes(socket, 4, timeoutMs);
		if (head[0] !== 0x05) {
			throw new Error('SOCKS5: некорректный ответ на CONNECT');
		}
		if (head[1] !== 0x00) {
			throw new Error(`SOCKS5: сервер не смог подключиться (код ${head[1]})`);
		}

		const atyp = head[3];
		if (atyp === 0x01) {
			await readExactBytes(socket, 6, timeoutMs);
		} else if (atyp === 0x03) {
			const lenBuf = await readExactBytes(socket, 1, timeoutMs);
			await readExactBytes(socket, (lenBuf[0] ?? 0) + 2, timeoutMs);
		} else if (atyp === 0x04) {
			await readExactBytes(socket, 18, timeoutMs);
		} else {
			throw new Error(`SOCKS5: неизвестный тип адреса (${atyp})`);
		}

		return socket;
	} catch (err) {
		socket.destroy();
		throw err;
	}
}

async function openProxyTargetSocket(
	targetHost: string,
	targetPort: number,
	target: ProxyTarget,
	timeoutMs: number
): Promise<net.Socket> {
	if (target.protocol === 'socks5') {
		return openSocks5Tunnel(targetHost, targetPort, target, timeoutMs);
	}
	return openHttpProxyTunnel(targetHost, targetPort, target, timeoutMs);
}

interface OpenedUpstream {
	socket: net.Socket;
	fragmentTls: boolean;
}

async function openUpstreamRaw(
	targetHost: string,
	targetPort: number,
	cfg: NetworkProxyConfig,
	timeoutMs: number,
	overrideRemote?: ProxyTarget | null
): Promise<OpenedUpstream> {
	if (cfg.mode === 'dpi') {
		const socket = await openDpiBypassRawSocket(targetHost, targetPort, {
			dohProvider: cfg.dpiDohProvider,
			chunkSize: cfg.dpiChunkSize,
			timeoutMs,
		});
		return { socket, fragmentTls: true };
	}

	if (cfg.mode === 'proxy') {
		if (!isValidTarget(cfg)) {
			return { socket: await connectTcp(targetHost, targetPort, timeoutMs), fragmentTls: false };
		}
		const socket = await openProxyTargetSocket(targetHost, targetPort, cfg, timeoutMs);
		return { socket, fragmentTls: false };
	}

	if (cfg.mode === 'hybrid') {
		const target =
			overrideRemote !== undefined
				? overrideRemote || (isValidTarget(cfg) ? cfg : null)
				: resolveHybridUpstreamTarget(cfg).target;

		const skipProxyBecauseFallback = overrideRemote === undefined && isFallbackCooldownActive();

		if (target && !skipProxyBecauseFallback) {
			try {
				const socket = await openProxyTargetSocket(targetHost, targetPort, target, timeoutMs);
				return { socket, fragmentTls: false };
			} catch (err) {
				if (cfg.hybridFallbackToDpi) {
					const msg = err instanceof Error ? err.message : String(err);
					if (overrideRemote === undefined) {
						triggerHybridFallback(msg);
					}
					const socket = await openDpiBypassRawSocket(targetHost, targetPort, {
						dohProvider: cfg.dpiDohProvider,
						chunkSize: cfg.dpiChunkSize,
						timeoutMs,
					});
					return { socket, fragmentTls: true };
				}
				throw err;
			}
		}

		if (cfg.hybridFallbackToDpi) {
			const socket = await openDpiBypassRawSocket(targetHost, targetPort, {
				dohProvider: cfg.dpiDohProvider,
				chunkSize: cfg.dpiChunkSize,
				timeoutMs,
			});
			return { socket, fragmentTls: true };
		}
	}

	return { socket: await connectTcp(targetHost, targetPort, timeoutMs), fragmentTls: false };
}

async function openUpstreamDuplexForTls(
	targetHost: string,
	targetPort: number,
	cfg: NetworkProxyConfig,
	timeoutMs: number,
	overrideRemote?: ProxyTarget | null
): Promise<Duplex> {
	if (cfg.mode === 'dpi') {
		return openDpiBypassDuplex(targetHost, targetPort, {
			dohProvider: cfg.dpiDohProvider,
			chunkSize: cfg.dpiChunkSize,
			timeoutMs,
		});
	}

	if (cfg.mode === 'hybrid') {
		const target =
			overrideRemote !== undefined
				? overrideRemote || (isValidTarget(cfg) ? cfg : null)
				: resolveHybridUpstreamTarget(cfg).target;
		const skipProxyBecauseFallback = overrideRemote === undefined && isFallbackCooldownActive();

		if (target && !skipProxyBecauseFallback) {
			try {
				return await openProxyTargetSocket(targetHost, targetPort, target, timeoutMs);
			} catch (err) {
				if (cfg.hybridFallbackToDpi) {
					const msg = err instanceof Error ? err.message : String(err);
					if (overrideRemote === undefined) {
						triggerHybridFallback(msg);
					}
					return openDpiBypassDuplex(targetHost, targetPort, {
						dohProvider: cfg.dpiDohProvider,
						chunkSize: cfg.dpiChunkSize,
						timeoutMs,
					});
				}
				throw err;
			}
		}

		if (cfg.hybridFallbackToDpi) {
			return openDpiBypassDuplex(targetHost, targetPort, {
				dohProvider: cfg.dpiDohProvider,
				chunkSize: cfg.dpiChunkSize,
				timeoutMs,
			});
		}
	}

	const opened = await openUpstreamRaw(targetHost, targetPort, cfg, timeoutMs, overrideRemote);
	return opened.socket;
}

export async function openProxiedSocket(
	targetHost: string,
	targetPort: number,
	cfg: NetworkProxyConfig = currentConfig,
	timeoutMs = 12000
): Promise<net.Socket> {
	const opened = await openUpstreamRaw(targetHost, targetPort, cfg, timeoutMs);
	return opened.socket;
}

class ProxiedHttpAgent extends http.Agent {
	private readonly cfgProvider: () => NetworkProxyConfig;
	private readonly overrideRemote?: ProxyTarget | null;

	constructor(cfgProvider: () => NetworkProxyConfig, overrideRemote?: ProxyTarget | null) {
		super({ keepAlive: false });
		this.cfgProvider = cfgProvider;
		this.overrideRemote = overrideRemote;
	}

	override createConnection(
		options: http.ClientRequestArgs,
		cb?: (err: Error | null, stream: Duplex) => void
	): Duplex | null | undefined {
		const host = String(options.host || options.hostname || '');
		const port = Number(options.port || 80);
		const cfg = this.cfgProvider();
		openUpstreamRaw(host, port, cfg, 15000, this.overrideRemote)
			.then(({ socket }) => cb?.(null, socket))
			.catch(err =>
				cb?.(err instanceof Error ? err : new Error(String(err)), undefined as unknown as Duplex)
			);
		return undefined;
	}
}

class ProxiedHttpsAgent extends https.Agent {
	private readonly cfgProvider: () => NetworkProxyConfig;
	private readonly overrideRemote?: ProxyTarget | null;

	constructor(cfgProvider: () => NetworkProxyConfig, overrideRemote?: ProxyTarget | null) {
		super({ keepAlive: false });
		this.cfgProvider = cfgProvider;
		this.overrideRemote = overrideRemote;
	}

	override createConnection(
		options: https.RequestOptions,
		cb?: (err: Error | null, stream: Duplex) => void
	): Duplex | null | undefined {
		const host = String(options.host || options.hostname || '');
		const port = Number(options.port || 443);
		const servername =
			typeof options.servername === 'string' && options.servername ? options.servername : host;
		const cfg = this.cfgProvider();
		openUpstreamDuplexForTls(host, port, cfg, 15000, this.overrideRemote)
			.then(duplex => {
				const tlsSocket = tls.connect({
					socket: duplex,
					servername: net.isIP(servername) ? undefined : servername,
				});
				cb?.(null, tlsSocket);
			})
			.catch(err =>
				cb?.(err instanceof Error ? err : new Error(String(err)), undefined as unknown as Duplex)
			);
		return undefined;
	}
}

const activeHttpAgent = new ProxiedHttpAgent(() => currentConfig);
const activeHttpsAgent = new ProxiedHttpsAgent(() => currentConfig);

export function isNetworkProxyActive(): boolean {
	return getEffectiveRoute(currentConfig) !== 'direct';
}

export function getUpstreamProxyAgent(isHttps: boolean): http.Agent | https.Agent | undefined {
	if (!isNetworkProxyActive()) return undefined;
	return isHttps ? activeHttpsAgent : activeHttpAgent;
}

function stopLocalBridge(): void {
	for (const s of bridgeSockets) {
		try {
			s.destroy();
		} catch {
			// ignore
		}
	}
	bridgeSockets.clear();
	if (bridgeServer) {
		try {
			bridgeServer.closeAllConnections?.();
			bridgeServer.close();
		} catch {
			// ignore
		}
		bridgeServer = null;
	}
	bridgePort = 0;
}

function wireConnectTunnel(
	netSock: net.Socket,
	upstreamSocket: net.Socket,
	head: Buffer,
	fragmentTls: boolean,
	chunkSize: number
): void {
	if (netSock.destroyed) {
		upstreamSocket.destroy();
		return;
	}

	netSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
	upstreamSocket.on('error', () => netSock.destroy());
	netSock.on('error', () => upstreamSocket.destroy());
	upstreamSocket.pipe(netSock);

	if (!fragmentTls) {
		if (head && head.length > 0) {
			upstreamSocket.write(head);
		}
		netSock.pipe(upstreamSocket);
		return;
	}

	if (head && head.length > 0) {
		netSock.pause();
		void writeFragmentedTlsHello(upstreamSocket, head, chunkSize)
			.then(() => {
				if (!netSock.destroyed && !upstreamSocket.destroyed) {
					netSock.pipe(upstreamSocket);
					netSock.resume();
				}
			})
			.catch(() => {
				netSock.destroy();
				upstreamSocket.destroy();
			});
		return;
	}

	const onCloseBeforeHello = (): void => {
		if (!upstreamSocket.destroyed) upstreamSocket.destroy();
	};
	netSock.once('close', onCloseBeforeHello);
	netSock.once('data', (firstChunk: Buffer) => {
		netSock.removeListener('close', onCloseBeforeHello);
		netSock.pause();
		void writeFragmentedTlsHello(upstreamSocket, firstChunk, chunkSize)
			.then(() => {
				if (!netSock.destroyed && !upstreamSocket.destroyed) {
					netSock.pipe(upstreamSocket);
					netSock.resume();
				}
			})
			.catch(() => {
				netSock.destroy();
				upstreamSocket.destroy();
			});
	});
}

async function ensureLocalBridge(): Promise<number> {
	if (bridgeServer && bridgePort > 0) {
		return bridgePort;
	}

	return new Promise((resolve, reject) => {
		const server = http.createServer((req, res) => {
			if (!req.url) {
				res.writeHead(400);
				res.end('Bad Request');
				return;
			}
			let parsed: URL;
			try {
				parsed = new URL(req.url);
			} catch {
				res.writeHead(400);
				res.end('Invalid proxy URL');
				return;
			}

			const isHttps = parsed.protocol === 'https:';
			const transport = isHttps ? https : http;
			const headers: http.OutgoingHttpHeaders = { ...req.headers };
			delete headers['proxy-connection'];
			delete headers['proxy-authorization'];

			const upstreamReq = transport.request(
				{
					hostname: parsed.hostname,
					port: parsed.port || (isHttps ? 443 : 80),
					path: parsed.pathname + parsed.search,
					method: req.method || 'GET',
					headers,
					agent: getUpstreamProxyAgent(isHttps),
				},
				upstreamRes => {
					res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
					upstreamRes.pipe(res);
				}
			);

			upstreamReq.on('error', err => {
				if (!res.headersSent) {
					res.writeHead(502);
					res.end(`Proxy Bridge Error: ${err.message}`);
				} else {
					res.destroy();
				}
			});

			req.pipe(upstreamReq);
		});

		server.on('connection', sock => {
			bridgeSockets.add(sock);
			sock.on('close', () => bridgeSockets.delete(sock));
		});

		server.on('connect', (req, clientSocket, head) => {
			const netSock = clientSocket as net.Socket;
			bridgeSockets.add(netSock);
			netSock.on('close', () => bridgeSockets.delete(netSock));

			const target = req.url || '';
			const lastColon = target.lastIndexOf(':');
			const targetHost =
				lastColon > 0 ? target.slice(0, lastColon).replace(/^\[|\]$/g, '') : target;
			const targetPort =
				lastColon > 0 ? Number.parseInt(target.slice(lastColon + 1), 10) || 443 : 443;

			if (!targetHost) {
				netSock.end('HTTP/1.1 400 Bad Request\r\n\r\n');
				return;
			}

			openUpstreamRaw(targetHost, targetPort, currentConfig, 15000)
				.then(({ socket: upstreamSocket, fragmentTls }) => {
					bridgeSockets.add(upstreamSocket);
					upstreamSocket.on('close', () => bridgeSockets.delete(upstreamSocket));
					wireConnectTunnel(netSock, upstreamSocket, head, fragmentTls, currentConfig.dpiChunkSize);
				})
				.catch(() => {
					if (!netSock.destroyed) {
						netSock.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
					}
				});
		});

		server.once('error', err => {
			reject(err);
		});

		server.listen(0, '127.0.0.1', () => {
			const addr = server.address();
			if (addr && typeof addr === 'object') {
				bridgeServer = server;
				bridgePort = addr.port;
				console.log(`[NetworkProxy] Local bridge listening on 127.0.0.1:${bridgePort}`);
				resolve(bridgePort);
			} else {
				server.close();
				reject(new Error('Failed to bind local proxy bridge'));
			}
		});
	});
}

async function applyToElectronSession(): Promise<void> {
	if (!app.isReady()) return;

	if (isNetworkProxyActive()) {
		try {
			const localPort = await ensureLocalBridge();
			await session.defaultSession.setProxy({
				mode: 'fixed_servers',
				proxyRules: `http=127.0.0.1:${localPort};https=127.0.0.1:${localPort}`,
				proxyBypassRules: 'localhost,127.0.0.1,<local>',
			});
			console.log(`[NetworkProxy] Active route: ${getEffectiveRoute(currentConfig)}`);
		} catch (err) {
			console.error('[NetworkProxy] Failed to apply network mode to session:', err);
		}
	} else {
		stopLocalBridge();
		try {
			await session.defaultSession.setProxy({ mode: 'system' });
			console.log('[NetworkProxy] Direct / system mode active');
		} catch (err) {
			console.error('[NetworkProxy] Failed to reset session proxy:', err);
		}
	}
}

function fetchRawTextDirect(
	targetUrl: string,
	authToken: string,
	useDpiAgent: boolean,
	dpiCfg: NetworkProxyConfig,
	timeoutMs = 8000
): Promise<string> {
	return new Promise((resolve, reject) => {
		let parsed: URL;
		try {
			parsed = new URL(targetUrl);
		} catch {
			reject(new Error('Некорректный URL удалённого конфига'));
			return;
		}

		const isHttps = parsed.protocol === 'https:';
		if (!isHttps && parsed.protocol !== 'http:') {
			reject(new Error('Поддерживаются только http:// и https:// ссылки'));
			return;
		}

		const headers: Record<string, string> = {
			Accept: 'application/json, text/plain, */*',
			'User-Agent': 'Unisono-RemoteConfig/1.0',
		};
		if (authToken) {
			headers['Authorization'] = `Bearer ${authToken}`;
			headers['X-Unisono-Key'] = authToken;
		}

		const transport = isHttps ? https : http;
		const agent =
			useDpiAgent && isHttps
				? new ProxiedHttpsAgent(() => ({ ...dpiCfg, mode: 'dpi' }))
				: undefined;

		const req = transport.request(
			{
				hostname: parsed.hostname,
				port: parsed.port || (isHttps ? 443 : 80),
				path: parsed.pathname + parsed.search,
				method: 'GET',
				headers,
				agent,
			},
			res => {
				const chunks: Buffer[] = [];
				res.on('data', c => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
				res.on('end', () => {
					const status = res.statusCode ?? 0;
					const body = Buffer.concat(chunks).toString('utf8');
					if (status < 200 || status >= 300) {
						reject(new Error(`Удалённый конфиг вернул HTTP ${status}`));
						return;
					}
					resolve(body);
				});
				res.on('error', reject);
			}
		);

		const timer = setTimeout(() => {
			req.destroy(new Error('Таймаут загрузки удалённого конфига'));
		}, timeoutMs);

		req.on('close', () => clearTimeout(timer));
		req.on('error', reject);
		req.end();
	});
}

async function fetchRemoteTargetForConfig(cfg: NetworkProxyConfig): Promise<ProxyTarget | null> {
	if (!cfg.remoteConfigUrl) return null;
	let rawText: string;
	try {
		rawText = await fetchRawTextDirect(cfg.remoteConfigUrl, cfg.remoteAuthToken, false, cfg, 7000);
	} catch {
		// Retry fetching remote config through local DPI bypass in case the endpoint itself is DPI-throttled
		rawText = await fetchRawTextDirect(cfg.remoteConfigUrl, cfg.remoteAuthToken, true, cfg, 8000);
	}

	const trimmed = rawText.trim();
	if (!trimmed) return null;
	try {
		const parsedJson = JSON.parse(trimmed) as unknown;
		return parseRemoteProxyPayload(parsedJson);
	} catch {
		return parseProxyUriString(trimmed);
	}
}

export async function refreshRemoteProxyConfig(): Promise<NetworkRuntimeStatus> {
	if (!currentConfig.remoteConfigUrl) {
		remoteProxyTarget = null;
		remoteError = undefined;
		remoteUpdatedAt = undefined;
		await applyToElectronSession();
		return getNetworkRuntimeStatus();
	}

	try {
		const target = await fetchRemoteTargetForConfig(currentConfig);
		remoteProxyTarget = target;
		remoteUpdatedAt = Date.now();
		remoteError = target ? undefined : 'Конфиг загружен, но активный прокси не задан';
		if (target) {
			hybridFallbackUntil = 0;
			hybridFallbackReason = undefined;
		}
	} catch (err) {
		remoteProxyTarget = null;
		remoteError = err instanceof Error ? err.message : 'Не удалось загрузить удалённый конфиг';
	}

	await applyToElectronSession();
	return getNetworkRuntimeStatus();
}

function scheduleRemoteRefresh(): void {
	if (remoteRefreshTimer) {
		clearInterval(remoteRefreshTimer);
		remoteRefreshTimer = null;
	}
	if (currentConfig.mode === 'hybrid' && currentConfig.remoteConfigUrl) {
		remoteRefreshTimer = setInterval(() => {
			void refreshRemoteProxyConfig();
		}, REMOTE_REFRESH_INTERVAL_MS);
		remoteRefreshTimer.unref?.();
	}
}

function loadConfigFromDisk(): NetworkProxyConfig {
	try {
		if (fs.existsSync(CONFIG_PATH)) {
			const parsed = JSON.parse(
				fs.readFileSync(CONFIG_PATH, 'utf-8')
			) as Partial<NetworkProxyConfig>;
			return sanitizeConfig(parsed);
		}
	} catch (err) {
		console.warn('[NetworkProxy] Failed to read saved proxy config:', err);
	}
	return { ...DEFAULT_CONFIG };
}

function saveConfigToDisk(cfg: NetworkProxyConfig): void {
	try {
		fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), { encoding: 'utf-8', mode: 0o600 });
	} catch (err) {
		console.error('[NetworkProxy] Failed to save proxy config:', err);
	}
}

function extractUrlString(input: RequestInfo | URL): string {
	if (typeof input === 'string') return input;
	if (input instanceof URL) return input.toString();
	return input.url;
}

export function installGlobalProxyFetch(): void {
	if (globalFetchPatched) return;
	globalFetchPatched = true;
	nativeFetchRef = globalThis.fetch.bind(globalThis);

	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		const fallback = nativeFetchRef!;
		if (!isNetworkProxyActive() || !app.isReady()) {
			return fallback(input, init);
		}

		const rawUrl = extractUrlString(input);
		const parsed = new URL(rawUrl);
		if (isLocalHostname(parsed.hostname)) {
			return fallback(input, init);
		}
		const target = input instanceof URL ? rawUrl : (input as string | Request);
		return await electronNet.fetch(target, init);
	}) as typeof globalThis.fetch;
}

export function onNetworkProxyChanged(listener: () => void): () => void {
	changeListeners.add(listener);
	return () => changeListeners.delete(listener);
}

export function getNetworkProxyConfig(): NetworkProxyConfig {
	return { ...currentConfig };
}

export async function setNetworkProxyConfig(
	partial: Partial<NetworkProxyConfig>
): Promise<NetworkProxyConfig> {
	const prevUrl = currentConfig.remoteConfigUrl;
	const prevToken = currentConfig.remoteAuthToken;
	const next = sanitizeConfig({ ...currentConfig, ...partial });
	currentConfig = next;
	hybridFallbackUntil = 0;
	hybridFallbackReason = undefined;
	saveConfigToDisk(next);

	if (
		next.mode === 'hybrid' &&
		next.remoteConfigUrl &&
		(next.remoteConfigUrl !== prevUrl ||
			next.remoteAuthToken !== prevToken ||
			!isValidTarget(remoteProxyTarget))
	) {
		await refreshRemoteProxyConfig();
	} else {
		if (!next.remoteConfigUrl) {
			remoteProxyTarget = null;
			remoteError = undefined;
		}
		await applyToElectronSession();
	}

	scheduleRemoteRefresh();

	for (const listener of changeListeners) {
		try {
			listener();
		} catch {
			// ignore
		}
	}
	return { ...currentConfig };
}

function httpsGetJsonThroughConfig(
	targetUrl: string,
	cfg: NetworkProxyConfig,
	timeoutMs: number,
	overrideRemote?: ProxyTarget | null
): Promise<Record<string, unknown>> {
	return new Promise((resolve, reject) => {
		const parsed = new URL(targetUrl);
		const agent =
			cfg.mode === 'direct' ? undefined : new ProxiedHttpsAgent(() => cfg, overrideRemote);
		const req = https.request(
			{
				hostname: parsed.hostname,
				port: 443,
				path: parsed.pathname + parsed.search,
				method: 'GET',
				headers: {
					Accept: 'application/json',
					'User-Agent': 'Unisono-Desktop-ProxyCheck/1.0',
				},
				agent,
			},
			res => {
				const chunks: Buffer[] = [];
				res.on('data', c => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
				res.on('end', () => {
					const status = res.statusCode ?? 0;
					const text = Buffer.concat(chunks).toString('utf8');
					if (status < 200 || status >= 300) {
						reject(new Error(`HTTP ${status}`));
						return;
					}
					try {
						resolve(JSON.parse(text) as Record<string, unknown>);
					} catch {
						reject(new Error('Некорректный JSON-ответ при проверке'));
					}
				});
				res.on('error', reject);
			}
		);

		const timer = setTimeout(() => {
			req.destroy(new Error('Таймаут проверки соединения (10 сек)'));
		}, timeoutMs);

		req.on('close', () => clearTimeout(timer));
		req.on('error', reject);
		req.end();
	});
}

async function probeIpInfo(
	cfg: NetworkProxyConfig,
	overrideRemote?: ProxyTarget | null
): Promise<{
	ip?: string;
	country?: string;
	city?: string;
	isp?: string;
}> {
	try {
		const data = await httpsGetJsonThroughConfig('https://ipwho.is/', cfg, 10000, overrideRemote);
		const conn =
			typeof data.connection === 'object' && data.connection !== null
				? (data.connection as Record<string, unknown>)
				: null;
		return {
			ip: typeof data.ip === 'string' ? data.ip : undefined,
			country: typeof data.country === 'string' ? data.country : undefined,
			city: typeof data.city === 'string' ? data.city : undefined,
			isp: typeof conn?.isp === 'string' ? conn.isp : undefined,
		};
	} catch (firstErr) {
		try {
			const fallbackData = await httpsGetJsonThroughConfig(
				'https://api.ipify.org?format=json',
				cfg,
				8000,
				overrideRemote
			);
			return {
				ip: typeof fallbackData.ip === 'string' ? fallbackData.ip : undefined,
			};
		} catch {
			throw firstErr;
		}
	}
}

export async function testNetworkProxyConfig(
	input?: Partial<NetworkProxyConfig>
): Promise<NetworkProxyTestResult> {
	const candidate = sanitizeConfig({
		...currentConfig,
		...input,
	});

	if (candidate.mode === 'proxy' && !isValidTarget(candidate)) {
		return {
			ok: false,
			latencyMs: 0,
			error: 'Укажите адрес (IP или домен) и порт прокси',
		};
	}

	const started = Date.now();

	if (candidate.mode === 'hybrid') {
		let fetchedRemote: ProxyTarget | null = null;
		let remoteFetchErr: string | undefined;

		if (candidate.remoteConfigUrl) {
			try {
				fetchedRemote = await fetchRemoteTargetForConfig(candidate);
			} catch (err) {
				remoteFetchErr = err instanceof Error ? err.message : String(err);
			}
		}

		const primaryTarget = fetchedRemote || (isValidTarget(candidate) ? candidate : null);
		if (primaryTarget) {
			try {
				const proxyOnlyCfg: NetworkProxyConfig = {
					...candidate,
					mode: 'proxy',
					protocol: primaryTarget.protocol,
					host: primaryTarget.host,
					port: primaryTarget.port,
					username: primaryTarget.username,
					password: primaryTarget.password,
				};
				const info = await probeIpInfo(proxyOnlyCfg);
				return {
					ok: true,
					route: fetchedRemote ? 'remote-proxy' : 'proxy',
					...info,
					latencyMs: Math.max(1, Date.now() - started),
				};
			} catch (proxyErr) {
				if (!candidate.hybridFallbackToDpi) {
					return {
						ok: false,
						latencyMs: Math.max(1, Date.now() - started),
						error:
							proxyErr instanceof Error ? proxyErr.message : 'Не удалось подключиться через прокси',
					};
				}
				// Fall through to DPI fallback check
			}
		}

		if (candidate.hybridFallbackToDpi) {
			try {
				const dpiCfg: NetworkProxyConfig = { ...candidate, mode: 'dpi' };
				const info = await probeIpInfo(dpiCfg);
				return {
					ok: true,
					route: 'hybrid-fallback-dpi',
					...info,
					latencyMs: Math.max(1, Date.now() - started),
				};
			} catch (dpiErr) {
				return {
					ok: false,
					latencyMs: Math.max(1, Date.now() - started),
					error:
						dpiErr instanceof Error
							? dpiErr.message
							: remoteFetchErr || 'Ни прокси, ни резервный DPI-обход не ответили',
				};
			}
		}

		return {
			ok: false,
			latencyMs: Math.max(1, Date.now() - started),
			error: remoteFetchErr || 'Укажите URL удалённого конфига или включите автооткат на DPI',
		};
	}

	try {
		const info = await probeIpInfo(candidate);
		return {
			ok: true,
			route: getEffectiveRoute(candidate),
			...info,
			latencyMs: Math.max(1, Date.now() - started),
		};
	} catch (err) {
		return {
			ok: false,
			latencyMs: Math.max(1, Date.now() - started),
			error: err instanceof Error ? err.message : 'Не удалось проверить подключение',
		};
	}
}

export async function initNetworkProxy(): Promise<void> {
	currentConfig = loadConfigFromDisk();
	installGlobalProxyFetch();
	if (currentConfig.mode === 'hybrid' && currentConfig.remoteConfigUrl) {
		await refreshRemoteProxyConfig();
	} else {
		await applyToElectronSession();
	}
	scheduleRemoteRefresh();
}

export function stopNetworkProxy(): void {
	if (remoteRefreshTimer) {
		clearInterval(remoteRefreshTimer);
		remoteRefreshTimer = null;
	}
	stopLocalBridge();
}

export function registerNetworkProxyHandlers(): void {
	ipcMain.handle('unisono:proxy:getConfig', async () => getNetworkProxyConfig());
	ipcMain.handle(
		'unisono:proxy:setConfig',
		async (_event, partial: Partial<NetworkProxyConfig>) => {
			return setNetworkProxyConfig(partial ?? {});
		}
	);
	ipcMain.handle('unisono:proxy:test', async (_event, partial?: Partial<NetworkProxyConfig>) => {
		return testNetworkProxyConfig(partial);
	});
	ipcMain.handle('unisono:proxy:getStatus', async () => getNetworkRuntimeStatus());
	ipcMain.handle('unisono:proxy:refreshRemote', async () => refreshRemoteProxyConfig());
}
