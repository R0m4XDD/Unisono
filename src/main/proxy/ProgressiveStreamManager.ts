import http from 'http';
import https from 'https';
import { URL } from 'url';
import { audioCache } from '../cache/AudioCacheService';
import { getUpstreamProxyAgent } from '../network/NetworkProxyService';

export interface ByteRange {
	start: number;
	end: number; // inclusive
}

export const STREAM_CHUNK_BYTES = 512 * 1024; // 512 KB chunk for fast start & seek
const MAX_BUFFERED_TRACK_BYTES = 40 * 1024 * 1024; // 40 MB memory safety cap per track
const MAX_ACTIVE_SESSIONS = 3;
const SESSION_TTL_MS = 5 * 60 * 1000;

export function parseByteRange(
	rangeHeader: string | undefined,
	totalSize?: number
): { start: number; end?: number } | null {
	if (!rangeHeader) return null;
	const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
	if (!match || (!match[1] && !match[2])) return null;

	if (!match[1] && match[2]) {
		if (typeof totalSize !== 'number' || totalSize <= 0) return null;
		const suffix = parseInt(match[2], 10);
		if (!Number.isFinite(suffix) || suffix <= 0) return null;
		return { start: Math.max(0, totalSize - suffix), end: totalSize - 1 };
	}

	const start = parseInt(match[1], 10);
	if (!Number.isFinite(start) || start < 0) return null;
	if (!match[2]) return { start };
	const end = parseInt(match[2], 10);
	if (!Number.isFinite(end) || end < start) return null;
	return { start, end: typeof totalSize === 'number' ? Math.min(end, totalSize - 1) : end };
}

export function mergeByteRanges(ranges: ByteRange[]): ByteRange[] {
	if (ranges.length <= 1) return ranges.map(r => ({ ...r }));
	const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
	const merged: ByteRange[] = [{ ...sorted[0] }];
	for (let i = 1; i < sorted.length; i++) {
		const cur = sorted[i];
		const last = merged[merged.length - 1];
		if (cur.start <= last.end + 1) {
			if (cur.end > last.end) last.end = cur.end;
		} else {
			merged.push({ ...cur });
		}
	}
	return merged;
}

export function isRangeCovered(ranges: ByteRange[], start: number, end: number): boolean {
	if (start > end) return false;
	for (const r of ranges) {
		if (r.start <= start && r.end >= end) return true;
	}
	return false;
}

export function isFullyCovered(ranges: ByteRange[], totalSize: number): boolean {
	if (totalSize <= 0) return false;
	return isRangeCovered(ranges, 0, totalSize - 1);
}

interface StreamSession {
	key: string;
	cacheKey?: string;
	contentType: string;
	totalSize: number;
	buffer: Buffer;
	ranges: ByteRange[];
	lastUsedAt: number;
	committed: boolean;
}

export interface ProgressiveFetchDeps {
	buildHeaders: (
		parsed: URL,
		opts: { method?: string; range?: string; attempt?: number }
	) => Record<string, string>;
	getIpFamily: (parsed: URL) => 4 | 6 | undefined;
	isGoogleVideoUrl: (parsed: URL) => boolean;
	isSoundCloudUrl: (parsed: URL) => boolean;
	corsHeaders: Record<string, string>;
	fallbackProxy: (
		res: http.ServerResponse,
		targetUrl: string,
		opts: { method?: string; range?: string },
		req: http.IncomingMessage
	) => Promise<void>;
}

function parseContentRangeTotal(
	header?: string
): { start: number; end: number; total: number } | null {
	if (!header) return null;
	const m = /^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec(header.trim());
	if (!m) return null;
	const start = parseInt(m[1], 10);
	const end = parseInt(m[2], 10);
	const total = parseInt(m[3], 10);
	if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(total) || total <= 0) {
		return null;
	}
	return { start, end, total };
}

class ProgressiveStreamManager {
	private sessions = new Map<string, StreamSession>();

	private pruneSessions(): void {
		const now = Date.now();
		for (const [k, s] of this.sessions.entries()) {
			if (now - s.lastUsedAt > SESSION_TTL_MS) {
				this.sessions.delete(k);
			}
		}
		if (this.sessions.size <= MAX_ACTIVE_SESSIONS) return;
		const oldest = [...this.sessions.values()].sort((a, b) => a.lastUsedAt - b.lastUsedAt);
		while (this.sessions.size > MAX_ACTIVE_SESSIONS && oldest.length > 0) {
			const victim = oldest.shift();
			if (victim) this.sessions.delete(victim.key);
		}
	}

	private getOrCreateSession(
		sessionKey: string,
		cacheKey: string | undefined,
		contentType: string,
		totalSize: number
	): StreamSession | null {
		if (totalSize <= 0 || totalSize > MAX_BUFFERED_TRACK_BYTES) return null;
		const existing = this.sessions.get(sessionKey);
		if (existing && existing.totalSize === totalSize) {
			existing.lastUsedAt = Date.now();
			return existing;
		}
		const session: StreamSession = {
			key: sessionKey,
			cacheKey,
			contentType,
			totalSize,
			buffer: Buffer.allocUnsafe(totalSize),
			ranges: [],
			lastUsedAt: Date.now(),
			committed: false,
		};
		this.sessions.set(sessionKey, session);
		this.pruneSessions();
		return session;
	}

	private recordChunk(session: StreamSession, start: number, chunk: Buffer): void {
		if (chunk.length === 0 || start < 0 || start >= session.totalSize) return;
		const maxCopy = Math.min(chunk.length, session.totalSize - start);
		chunk.copy(session.buffer, start, 0, maxCopy);
		const end = start + maxCopy - 1;
		session.ranges = mergeByteRanges([...session.ranges, { start, end }]);
		session.lastUsedAt = Date.now();

		if (
			!session.committed &&
			session.cacheKey &&
			audioCache.isEnabled() &&
			isFullyCovered(session.ranges, session.totalSize)
		) {
			session.committed = true;
			audioCache.storeCompleteBuffer(session.cacheKey, session.contentType, session.buffer);
		}
	}

	public async serve(
		req: http.IncomingMessage,
		res: http.ServerResponse,
		targetUrl: string,
		cacheKey: string | undefined,
		deps: ProgressiveFetchDeps
	): Promise<void> {
		const sessionKey = cacheKey || targetUrl;
		const rangeHeader = typeof req.headers['range'] === 'string' ? req.headers['range'] : undefined;
		const existing = this.sessions.get(sessionKey);

		if (existing) {
			existing.lastUsedAt = Date.now();
			const parsedReq = parseByteRange(rangeHeader, existing.totalSize);
			const reqStart = parsedReq?.start ?? 0;
			const reqEnd =
				parsedReq?.end !== undefined
					? Math.min(parsedReq.end, existing.totalSize - 1)
					: Math.min(reqStart + STREAM_CHUNK_BYTES - 1, existing.totalSize - 1);

			if (reqStart >= existing.totalSize) {
				if (!res.headersSent) {
					res.writeHead(416, {
						'Content-Range': `bytes */${existing.totalSize}`,
						...deps.corsHeaders,
					});
					res.end();
				}
				return;
			}

			if (isRangeCovered(existing.ranges, reqStart, reqEnd)) {
				const slice = existing.buffer.subarray(reqStart, reqEnd + 1);
				if (!res.headersSent) {
					res.writeHead(206, {
						'Content-Type': existing.contentType,
						'Content-Length': String(slice.length),
						'Content-Range': `bytes ${reqStart}-${reqEnd}/${existing.totalSize}`,
						'Accept-Ranges': 'bytes',
						'Cache-Control': 'no-cache',
						'X-Unisono-Stream': 'CHUNK-HIT',
						...deps.corsHeaders,
					});
					res.end(slice);
				}
				return;
			}
		}

		const parsedRange = parseByteRange(rangeHeader, existing?.totalSize);
		const start = parsedRange?.start ?? 0;
		let end: number;
		if (parsedRange?.end !== undefined) {
			end = Math.min(parsedRange.end, start + STREAM_CHUNK_BYTES * 2 - 1);
		} else {
			end = start + STREAM_CHUNK_BYTES - 1;
		}
		if (existing && end >= existing.totalSize) {
			end = existing.totalSize - 1;
		}

		await this.fetchChunkAndPipe(req, res, targetUrl, sessionKey, cacheKey, start, end, 0, 0, deps);
	}

	private fetchChunkAndPipe(
		req: http.IncomingMessage,
		res: http.ServerResponse,
		targetUrl: string,
		sessionKey: string,
		cacheKey: string | undefined,
		start: number,
		end: number,
		attempt: number,
		redirects: number,
		deps: ProgressiveFetchDeps
	): Promise<void> {
		return new Promise(resolve => {
			if (redirects > 5) {
				if (!res.headersSent) {
					res.writeHead(502, deps.corsHeaders);
					res.end('Too many redirects');
				}
				resolve();
				return;
			}

			let parsedUrl: URL;
			try {
				parsedUrl = new URL(targetUrl);
			} catch {
				if (!res.headersSent) {
					res.writeHead(400, deps.corsHeaders);
					res.end('Invalid URL');
				}
				resolve();
				return;
			}

			const upstreamRange = `bytes=${start}-${end}`;
			const transport = parsedUrl.protocol === 'http:' ? http : https;
			const proxyAgent = getUpstreamProxyAgent(parsedUrl.protocol === 'https:');
			const ipFamily = !proxyAgent ? deps.getIpFamily(parsedUrl) : undefined;

			const upstreamReq = transport.request(
				{
					hostname: parsedUrl.hostname,
					port: parsedUrl.port || (parsedUrl.protocol === 'http:' ? 80 : 443),
					path: parsedUrl.pathname + parsedUrl.search,
					method: 'GET',
					headers: deps.buildHeaders(parsedUrl, {
						method: 'GET',
						range: upstreamRange,
						attempt,
					}),
					timeout: 15000,
					...(ipFamily ? { family: ipFamily } : {}),
					...(proxyAgent ? { agent: proxyAgent } : {}),
				},
				upstreamRes => {
					const status = upstreamRes.statusCode ?? 200;
					const location = upstreamRes.headers.location;

					if (location && [301, 302, 303, 307, 308].includes(status)) {
						res.off('close', onClose);
						upstreamRes.resume();
						const nextUrl = new URL(location, targetUrl).toString();
						void this.fetchChunkAndPipe(
							req,
							res,
							nextUrl,
							sessionKey,
							cacheKey,
							start,
							end,
							attempt,
							redirects + 1,
							deps
						).then(resolve);
						return;
					}

					const maxAttempts = deps.isGoogleVideoUrl(parsedUrl)
						? 2
						: deps.isSoundCloudUrl(parsedUrl)
							? 1
							: 0;
					if (status === 403 && attempt < maxAttempts) {
						res.off('close', onClose);
						upstreamRes.resume();
						void this.fetchChunkAndPipe(
							req,
							res,
							targetUrl,
							sessionKey,
							cacheKey,
							start,
							end,
							attempt + 1,
							redirects,
							deps
						).then(resolve);
						return;
					}

					const contentType = String(
						upstreamRes.headers['content-type'] || 'application/octet-stream'
					);

					if (
						contentType.toLowerCase().includes('mpegurl') ||
						contentType.toLowerCase().startsWith('video/') ||
						(status === 416 && !this.sessions.has(sessionKey))
					) {
						res.off('close', onClose);
						upstreamRes.resume();
						const origRange =
							typeof req.headers['range'] === 'string' ? req.headers['range'] : undefined;
						void deps
							.fallbackProxy(res, targetUrl, { method: req.method, range: origRange }, req)
							.then(resolve);
						return;
					}

					const cr = parseContentRangeTotal(
						typeof upstreamRes.headers['content-range'] === 'string'
							? upstreamRes.headers['content-range']
							: undefined
					);
					const contentLength = Number(upstreamRes.headers['content-length'] || 0);
					const totalSize = cr?.total ?? (status === 200 && contentLength > 0 ? contentLength : 0);
					const writeOffsetStart = cr?.start ?? (status === 200 ? 0 : start);

					const session =
						status >= 200 && status < 300 && totalSize > 0
							? this.getOrCreateSession(sessionKey, cacheKey, contentType, totalSize)
							: null;

					const outHeaders: Record<string, string> = {
						'Content-Type': contentType,
						'Accept-Ranges': upstreamRes.headers['accept-ranges'] || 'bytes',
						'Cache-Control': 'no-cache',
						'X-Unisono-Stream': status === 206 ? 'CHUNK-MISS' : 'DIRECT',
						...deps.corsHeaders,
					};
					if (upstreamRes.headers['content-length']) {
						outHeaders['Content-Length'] = String(upstreamRes.headers['content-length']);
					}
					if (upstreamRes.headers['content-range']) {
						outHeaders['Content-Range'] = String(upstreamRes.headers['content-range']);
					}

					if (!res.headersSent && !res.writableEnded) {
						res.writeHead(status, outHeaders);
					}

					let cursor = writeOffsetStart;
					upstreamRes.on('data', (chunk: Buffer) => {
						const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
						if (session) {
							this.recordChunk(session, cursor, buf);
						}
						cursor += buf.length;
						if (!res.writableEnded) {
							res.write(buf);
						}
					});

					upstreamRes.on('end', () => {
						res.off('close', onClose);
						if (!res.writableEnded) res.end();
						resolve();
					});

					upstreamRes.on('error', () => {
						res.off('close', onClose);
						if (!res.writableEnded) res.destroy();
						resolve();
					});
				}
			);

			const onClose = (): void => {
				if (!res.writableEnded) upstreamReq.destroy();
				resolve();
			};
			res.once('close', onClose);

			upstreamReq.on('timeout', () => {
				upstreamReq.destroy();
				if (!res.headersSent && !res.writableEnded) {
					res.writeHead(504, deps.corsHeaders);
					res.end('Upstream chunk timeout');
				}
				resolve();
			});

			upstreamReq.on('error', err => {
				if (!res.headersSent && !res.writableEnded) {
					res.writeHead(502, deps.corsHeaders);
					res.end(`Chunk proxy error: ${err.message}`);
				}
				resolve();
			});

			upstreamReq.end();
		});
	}

	public clearSessions(): void {
		this.sessions.clear();
	}
}

export const progressiveStreamManager = new ProgressiveStreamManager();
