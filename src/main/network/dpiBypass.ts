import dns from 'dns';
import https from 'https';
import net from 'net';
import { Duplex } from 'stream';

export type DohProvider = 'cloudflare' | 'google';

export interface DpiBypassOptions {
	dohProvider: DohProvider;
	chunkSize: number;
	timeoutMs?: number;
}

interface DnsCacheEntry {
	ip: string;
	expiresAt: number;
}

const dohCache = new Map<string, DnsCacheEntry>();
const MIN_TTL_MS = 30_000;
const MAX_TTL_MS = 10 * 60_000;

export function clearDohCache(): void {
	dohCache.clear();
}

function queryDohEndpoint(
	ip: string,
	hostHeader: string,
	reqPath: string,
	timeoutMs: number
): Promise<{ ip: string; ttlSec: number } | null> {
	return new Promise(resolve => {
		let settled = false;
		const finish = (val: { ip: string; ttlSec: number } | null): void => {
			if (settled) return;
			settled = true;
			resolve(val);
		};

		const req = https.request(
			{
				host: ip,
				port: 443,
				servername: hostHeader,
				path: reqPath,
				method: 'GET',
				headers: {
					Host: hostHeader,
					Accept: 'application/dns-json',
					'User-Agent': 'Unisono-DoH/1.0',
				},
			},
			res => {
				const chunks: Buffer[] = [];
				res.on('data', c => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
				res.on('end', () => {
					if ((res.statusCode ?? 0) !== 200) {
						finish(null);
						return;
					}
					try {
						const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
							Answer?: Array<{ type?: number; data?: string; TTL?: number }>;
						};
						const answer = parsed.Answer?.find(
							a => a.type === 1 && typeof a.data === 'string' && net.isIPv4(a.data)
						);
						if (answer && answer.data) {
							finish({
								ip: answer.data,
								ttlSec: typeof answer.TTL === 'number' && answer.TTL > 0 ? answer.TTL : 120,
							});
							return;
						}
					} catch {
						// ignore invalid JSON
					}
					finish(null);
				});
				res.on('error', () => finish(null));
			}
		);

		const timer = setTimeout(() => {
			req.destroy();
			finish(null);
		}, timeoutMs);

		req.on('close', () => clearTimeout(timer));
		req.on('error', () => finish(null));
		req.end();
	});
}

export async function resolveHostViaDoh(
	hostname: string,
	provider: DohProvider = 'cloudflare',
	timeoutMs = 3500
): Promise<string> {
	const host = hostname.trim().toLowerCase();
	if (!host || net.isIP(host)) return host;

	const cached = dohCache.get(host);
	if (cached && cached.expiresAt > Date.now()) {
		return cached.ip;
	}

	const encoded = encodeURIComponent(host);
	const endpoints: Array<{ ip: string; sni: string; path: string }> =
		provider === 'google'
			? [
					{ ip: '8.8.8.8', sni: 'dns.google', path: `/resolve?name=${encoded}&type=A` },
					{ ip: '1.1.1.1', sni: 'cloudflare-dns.com', path: `/dns-query?name=${encoded}&type=A` },
				]
			: [
					{ ip: '1.1.1.1', sni: 'cloudflare-dns.com', path: `/dns-query?name=${encoded}&type=A` },
					{ ip: '8.8.8.8', sni: 'dns.google', path: `/resolve?name=${encoded}&type=A` },
				];

	for (const ep of endpoints) {
		const resolved = await queryDohEndpoint(ep.ip, ep.sni, ep.path, timeoutMs);
		if (resolved) {
			const ttlMs = Math.min(MAX_TTL_MS, Math.max(MIN_TTL_MS, resolved.ttlSec * 1000));
			dohCache.set(host, { ip: resolved.ip, expiresAt: Date.now() + ttlMs });
			return resolved.ip;
		}
	}

	// Fallback to OS DNS if both DoH endpoints are unreachable
	try {
		const res = await dns.promises.lookup(host, { family: 4 });
		if (res.address) {
			dohCache.set(host, { ip: res.address, expiresAt: Date.now() + MIN_TTL_MS });
			return res.address;
		}
	} catch {
		// fall back to original hostname
	}
	return host;
}

/**
 * Inspects a buffer for a TLS ClientHello record and returns byte offsets
 * where the buffer should be split to evade SNI-based DPI inspection.
 */
export function findTlsClientHelloSplitPoints(buf: Buffer, chunkSize = 2): number[] {
	// TLS Record Header: ContentType=0x16 (Handshake), Version=0x03 0x00..0x04, HandshakeType=0x01 (ClientHello)
	if (buf.length < 44 || buf[0] !== 0x16 || buf[1] !== 0x03 || buf[5] !== 0x01) {
		return [];
	}

	const safeChunk = Math.max(1, Math.min(16, Math.trunc(chunkSize) || 2));
	const splits = new Set<number>();
	if (safeChunk < buf.length) {
		splits.add(safeChunk);
	}

	// Walk ClientHello structure to find SNI extension (type 0x0000) and split right inside the hostname
	try {
		let offset = 5; // start of Handshake message
		offset += 4; // handshake type (1) + length (3)
		offset += 2; // client version
		offset += 32; // random
		if (offset >= buf.length) return [...splits].sort((a, b) => a - b);

		const sessionIdLen = buf[offset];
		offset += 1 + sessionIdLen;
		if (offset + 2 > buf.length) return [...splits].sort((a, b) => a - b);

		const cipherSuitesLen = buf.readUInt16BE(offset);
		offset += 2 + cipherSuitesLen;
		if (offset + 1 > buf.length) return [...splits].sort((a, b) => a - b);

		const compressionMethodsLen = buf[offset];
		offset += 1 + compressionMethodsLen;
		if (offset + 2 > buf.length) return [...splits].sort((a, b) => a - b);

		const extensionsLen = buf.readUInt16BE(offset);
		offset += 2;
		const extensionsEnd = Math.min(buf.length, offset + extensionsLen);

		while (offset + 4 <= extensionsEnd) {
			const extType = buf.readUInt16BE(offset);
			const extLen = buf.readUInt16BE(offset + 2);
			offset += 4;
			if (offset + extLen > extensionsEnd) break;

			if (extType === 0x0000 && extLen >= 5) {
				// SNI extension: listLen (2) + nameType (1, 0x00=host_name) + nameLen (2) + hostName
				const nameType = buf[offset + 2];
				const nameLen = buf.readUInt16BE(offset + 3);
				const nameStart = offset + 5;
				const nameEnd = nameStart + nameLen;
				if (nameType === 0x00 && nameLen >= 2 && nameEnd <= extensionsEnd) {
					const sniMid = nameStart + Math.floor(nameLen / 2);
					if (sniMid > safeChunk && sniMid < buf.length) {
						splits.add(sniMid);
					}
				}
				break;
			}
			offset += extLen;
		}
	} catch {
		// Fall back to header split only
	}

	return [...splits].sort((a, b) => a - b);
}

function writeSocketChunk(socket: net.Socket, chunk: Buffer): Promise<void> {
	return new Promise((resolve, reject) => {
		if (socket.destroyed) {
			reject(new Error('Socket destroyed during TLS fragmentation'));
			return;
		}
		socket.write(chunk, err => {
			if (err) reject(err);
			else resolve();
		});
	});
}

function sleepMs(ms: number): Promise<void> {
	return new Promise(resolve => setTimeout(resolve, ms));
}

export async function writeFragmentedTlsHello(
	socket: net.Socket,
	data: Buffer,
	chunkSize = 2,
	delayMs = 2
): Promise<boolean> {
	const splitPoints = findTlsClientHelloSplitPoints(data, chunkSize);
	if (splitPoints.length === 0) {
		await writeSocketChunk(socket, data);
		return false;
	}

	socket.setNoDelay(true);
	let start = 0;
	const boundaries = [...splitPoints, data.length];
	for (let i = 0; i < boundaries.length; i++) {
		const end = boundaries[i];
		if (end <= start) continue;
		const slice = data.subarray(start, end);
		await writeSocketChunk(socket, slice);
		start = end;
		if (i < boundaries.length - 1 && delayMs > 0) {
			await sleepMs(delayMs);
		}
	}
	return true;
}

/**
 * Duplex wrapper around a raw net.Socket that fragments only the very first
 * outgoing TLS ClientHello record, then forwards all remaining bytes directly.
 */
export class TlsFragmentingStream extends Duplex {
	private readonly rawSocket: net.Socket;
	private readonly chunkSize: number;
	private firstWriteProcessed = false;

	constructor(rawSocket: net.Socket, chunkSize = 2) {
		super();
		this.rawSocket = rawSocket;
		this.chunkSize = chunkSize;

		rawSocket.on('data', chunk => {
			if (!this.push(chunk)) {
				rawSocket.pause();
			}
		});
		rawSocket.on('end', () => {
			this.push(null);
		});
		rawSocket.on('error', err => {
			this.destroy(err);
		});
		rawSocket.on('close', () => {
			if (!this.destroyed) {
				this.destroy();
			}
		});
	}

	override _read(): void {
		this.rawSocket.resume();
	}

	override _write(
		chunk: Buffer | string,
		encoding: BufferEncoding,
		callback: (error?: Error | null) => void
	): void {
		const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding);
		if (this.rawSocket.destroyed) {
			callback(new Error('Underlying socket is destroyed'));
			return;
		}

		if (!this.firstWriteProcessed) {
			this.firstWriteProcessed = true;
			writeFragmentedTlsHello(this.rawSocket, buf, this.chunkSize)
				.then(() => callback())
				.catch(err => callback(err instanceof Error ? err : new Error(String(err))));
			return;
		}

		this.rawSocket.write(buf, err => callback(err ?? null));
	}

	override _final(callback: (error?: Error | null) => void): void {
		if (this.rawSocket.destroyed) {
			callback();
			return;
		}
		this.rawSocket.end(() => callback());
	}

	override _destroy(error: Error | null, callback: (error?: Error | null) => void): void {
		if (!this.rawSocket.destroyed) {
			this.rawSocket.destroy(error ?? undefined);
		}
		callback(error);
	}
}

function connectRawTcp(ipOrHost: string, port: number, timeoutMs: number): Promise<net.Socket> {
	return new Promise((resolve, reject) => {
		const socket = net.connect({ host: ipOrHost, port });
		let settled = false;

		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			socket.destroy();
			reject(new Error(`Таймаут DPI-подключения к ${ipOrHost}:${port}`));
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

export async function openDpiBypassRawSocket(
	targetHost: string,
	targetPort: number,
	opts: DpiBypassOptions
): Promise<net.Socket> {
	const timeoutMs = opts.timeoutMs ?? 12000;
	const resolved = await resolveHostViaDoh(targetHost, opts.dohProvider, Math.min(3500, timeoutMs));
	try {
		return await connectRawTcp(resolved, targetPort, timeoutMs);
	} catch (err) {
		// If cached/DoH IP failed and differs from hostname, retry once with hostname
		if (resolved !== targetHost) {
			dohCache.delete(targetHost.trim().toLowerCase());
			return connectRawTcp(targetHost, targetPort, timeoutMs);
		}
		throw err;
	}
}

export async function openDpiBypassDuplex(
	targetHost: string,
	targetPort: number,
	opts: DpiBypassOptions
): Promise<TlsFragmentingStream> {
	const rawSocket = await openDpiBypassRawSocket(targetHost, targetPort, opts);
	return new TlsFragmentingStream(rawSocket, opts.chunkSize);
}
