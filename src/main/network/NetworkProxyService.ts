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

export type NetworkProxyProtocol = 'http' | 'socks5';

export interface NetworkProxyConfig {
	enabled: boolean;
	protocol: NetworkProxyProtocol;
	host: string;
	port: number;
	username: string;
	password: string;
}

export interface NetworkProxyTestResult {
	ok: boolean;
	ip?: string;
	country?: string;
	city?: string;
	isp?: string;
	latencyMs: number;
	error?: string;
}

const CONFIG_PATH = path.join(os.homedir(), '.unisono-proxy.json');

const DEFAULT_CONFIG: NetworkProxyConfig = {
	enabled: false,
	protocol: 'http',
	host: '',
	port: 8080,
	username: '',
	password: '',
};

let currentConfig: NetworkProxyConfig = { ...DEFAULT_CONFIG };
let bridgeServer: http.Server | null = null;
let bridgePort = 0;
const bridgeSockets = new Set<net.Socket>();
const changeListeners = new Set<() => void>();
let globalFetchPatched = false;
let nativeFetchRef: typeof globalThis.fetch | null = null;

function sanitizeConfig(raw: Partial<NetworkProxyConfig> | null | undefined): NetworkProxyConfig {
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
	const enabled = Boolean(raw?.enabled) && host.length > 0 && port >= 1 && port <= 65535;
	return { enabled, protocol, host, port, username, password };
}

function isValidTargetConfig(cfg: NetworkProxyConfig): boolean {
	return cfg.host.trim().length > 0 && cfg.port >= 1 && cfg.port <= 65535;
}

function isLocalHostname(hostname: string): boolean {
	const h = hostname.toLowerCase();
	return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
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
	cfg: NetworkProxyConfig,
	timeoutMs: number
): Promise<net.Socket> {
	const socket = await connectTcp(cfg.host, cfg.port, timeoutMs);
	try {
		const lines = [
			`CONNECT ${targetHost}:${targetPort} HTTP/1.1`,
			`Host: ${targetHost}:${targetPort}`,
			'Proxy-Connection: keep-alive',
		];
		if (cfg.username || cfg.password) {
			const token = Buffer.from(`${cfg.username}:${cfg.password}`).toString('base64');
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
	cfg: NetworkProxyConfig,
	timeoutMs: number
): Promise<net.Socket> {
	const socket = await connectTcp(cfg.host, cfg.port, timeoutMs);
	try {
		const hasAuth = cfg.username.length > 0 || cfg.password.length > 0;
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
			const userBuf = Buffer.from(cfg.username, 'utf8');
			const passBuf = Buffer.from(cfg.password, 'utf8');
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

		// Build CONNECT request (ATYP=0x01 for IPv4, 0x03 for domain so DNS resolves on proxy)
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

export async function openProxiedSocket(
	targetHost: string,
	targetPort: number,
	cfg: NetworkProxyConfig = currentConfig,
	timeoutMs = 12000
): Promise<net.Socket> {
	if (!isValidTargetConfig(cfg)) {
		return connectTcp(targetHost, targetPort, timeoutMs);
	}
	if (cfg.protocol === 'socks5') {
		return openSocks5Tunnel(targetHost, targetPort, cfg, timeoutMs);
	}
	return openHttpProxyTunnel(targetHost, targetPort, cfg, timeoutMs);
}

class ProxiedHttpAgent extends http.Agent {
	private readonly cfgProvider: () => NetworkProxyConfig;

	constructor(cfgProvider: () => NetworkProxyConfig) {
		super({ keepAlive: false });
		this.cfgProvider = cfgProvider;
	}

	override createConnection(
		options: http.ClientRequestArgs,
		cb?: (err: Error | null, stream: Duplex) => void
	): Duplex | null | undefined {
		const host = String(options.host || options.hostname || '');
		const port = Number(options.port || 80);
		const cfg = this.cfgProvider();
		openProxiedSocket(host, port, cfg, 15000)
			.then(socket => cb?.(null, socket))
			.catch(err =>
				cb?.(err instanceof Error ? err : new Error(String(err)), undefined as unknown as Duplex)
			);
		return undefined;
	}
}

class ProxiedHttpsAgent extends https.Agent {
	private readonly cfgProvider: () => NetworkProxyConfig;

	constructor(cfgProvider: () => NetworkProxyConfig) {
		super({ keepAlive: false });
		this.cfgProvider = cfgProvider;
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
		openProxiedSocket(host, port, cfg, 15000)
			.then(socket => {
				const tlsSocket = tls.connect({
					socket,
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
	return currentConfig.enabled && isValidTargetConfig(currentConfig);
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

			openProxiedSocket(targetHost, targetPort, currentConfig, 15000)
				.then(upstreamSocket => {
					bridgeSockets.add(upstreamSocket);
					upstreamSocket.on('close', () => bridgeSockets.delete(upstreamSocket));

					if (netSock.destroyed) {
						upstreamSocket.destroy();
						return;
					}

					netSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
					if (head && head.length > 0) {
						upstreamSocket.write(head);
					}
					upstreamSocket.pipe(netSock);
					netSock.pipe(upstreamSocket);

					upstreamSocket.on('error', () => netSock.destroy());
					netSock.on('error', () => upstreamSocket.destroy());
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
			console.log(
				`[NetworkProxy] Active (${currentConfig.protocol.toUpperCase()} ${currentConfig.host}:${currentConfig.port})`
			);
		} catch (err) {
			console.error('[NetworkProxy] Failed to apply proxy to session:', err);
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

		try {
			const rawUrl = extractUrlString(input);
			const parsed = new URL(rawUrl);
			if (isLocalHostname(parsed.hostname)) {
				return fallback(input, init);
			}
			const target = input instanceof URL ? rawUrl : (input as string | Request);
			return await electronNet.fetch(target, init);
		} catch (err) {
			// Re-throw network/abort errors directly so callers see real proxy status
			throw err;
		}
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
	const next = sanitizeConfig({ ...currentConfig, ...partial });
	currentConfig = next;
	saveConfigToDisk(next);
	await applyToElectronSession();
	for (const listener of changeListeners) {
		try {
			listener();
		} catch {
			// ignore
		}
	}
	return { ...currentConfig };
}

function httpsGetJsonThroughProxy(
	targetUrl: string,
	cfg: NetworkProxyConfig,
	timeoutMs: number
): Promise<Record<string, unknown>> {
	return new Promise((resolve, reject) => {
		const parsed = new URL(targetUrl);
		const agent = new ProxiedHttpsAgent(() => cfg);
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
			req.destroy(new Error('Таймаут проверки прокси (10 сек)'));
		}, timeoutMs);

		req.on('close', () => clearTimeout(timer));
		req.on('error', reject);
		req.end();
	});
}

export async function testNetworkProxyConfig(
	input?: Partial<NetworkProxyConfig>
): Promise<NetworkProxyTestResult> {
	const candidate = sanitizeConfig({
		...currentConfig,
		...input,
		enabled: true,
	});
	if (!isValidTargetConfig(candidate)) {
		return {
			ok: false,
			latencyMs: 0,
			error: 'Укажите адрес (IP или домен) и порт прокси',
		};
	}

	const started = Date.now();
	try {
		const data = await httpsGetJsonThroughProxy('https://ipwho.is/', candidate, 10000);
		const latencyMs = Math.max(1, Date.now() - started);
		const conn =
			typeof data.connection === 'object' && data.connection !== null
				? (data.connection as Record<string, unknown>)
				: null;
		return {
			ok: true,
			ip: typeof data.ip === 'string' ? data.ip : undefined,
			country: typeof data.country === 'string' ? data.country : undefined,
			city: typeof data.city === 'string' ? data.city : undefined,
			isp: typeof conn?.isp === 'string' ? conn.isp : undefined,
			latencyMs,
		};
	} catch (firstErr) {
		try {
			const fallbackData = await httpsGetJsonThroughProxy(
				'https://api.ipify.org?format=json',
				candidate,
				8000
			);
			const latencyMs = Math.max(1, Date.now() - started);
			return {
				ok: true,
				ip: typeof fallbackData.ip === 'string' ? fallbackData.ip : undefined,
				latencyMs,
			};
		} catch {
			return {
				ok: false,
				latencyMs: Math.max(1, Date.now() - started),
				error:
					firstErr instanceof Error ? firstErr.message : 'Не удалось подключиться через прокси',
			};
		}
	}
}

export async function initNetworkProxy(): Promise<void> {
	currentConfig = loadConfigFromDisk();
	installGlobalProxyFetch();
	await applyToElectronSession();
}

export function stopNetworkProxy(): void {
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
}
