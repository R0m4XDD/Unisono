import http from 'http';
import https from 'https';
import fs from 'fs';
import { URL } from 'url';
import { AddressInfo } from 'net';
import { audioCache } from '../cache/AudioCacheService';
import { progressiveStreamManager } from './ProgressiveStreamManager';
import { getUpstreamProxyAgent } from '../network/NetworkProxyService';

interface ProxyState {
	port: number;
	server: http.Server | null;
	isRunning: boolean;
}

const proxyState: ProxyState = {
	port: 0,
	server: null,
	isRunning: false,
};

const PROXY_PORT = 9090;

const CORS_HEADERS: Record<string, string> = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
	'Access-Control-Allow-Headers': 'Range, Content-Type',
	'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
};

const CHROME_UA =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const ANDROID_YT_UA = 'com.google.android.youtube/19.29.37 (Linux; U; Android 14) gzip';
const IOS_YT_UA = 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)';

function safeWriteHead(
	res: http.ServerResponse,
	statusCode: number,
	headers?: Record<string, string>
): boolean {
	if (res.headersSent || res.writableEnded) return false;
	res.writeHead(statusCode, headers);
	return true;
}

function sendError(res: http.ServerResponse, statusCode: number, message: string): void {
	if (!res.headersSent && !res.writableEnded) {
		res.writeHead(statusCode, CORS_HEADERS);
		res.end(message);
	} else if (!res.writableEnded) {
		res.destroy();
	}
}

interface ProxyOptions {
	method?: string;
	range?: string;
	redirectCount?: number;
	maxRedirects?: number;
	attempt?: number;
}

function isGoogleVideoUrl(parsed: URL): boolean {
	return parsed.hostname.includes('googlevideo.com');
}

function getGoogleVideoIpFamily(parsed: URL): 4 | 6 | undefined {
	if (!isGoogleVideoUrl(parsed)) return undefined;
	const ip = (parsed.searchParams.get('ip') || '').trim();
	if (!ip) return undefined;
	if (ip.includes(':')) return 6;
	if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)) return 4;
	return undefined;
}

function isSoundCloudUrl(parsed: URL): boolean {
	return parsed.hostname.includes('soundcloud.') || parsed.hostname.includes('sndcdn.com');
}

function isM3u8Response(targetUrl: string, contentType?: string): boolean {
	const ct = (contentType || '').toLowerCase();
	return (
		ct.includes('mpegurl') || ct.includes('x-mpegurl') || targetUrl.toLowerCase().includes('.m3u8')
	);
}

function rewriteM3u8(body: string, baseUrl: string, proxyPort: number): string {
	const wrap = (raw: string): string => {
		const abs = new URL(raw, baseUrl).toString();
		return `http://127.0.0.1:${proxyPort}/stream?url=${encodeURIComponent(abs)}`;
	};

	return body
		.split(/\r?\n/)
		.map(line => {
			const trimmed = line.trim();
			if (!trimmed) return line;
			if (trimmed.startsWith('#')) {
				return line.replace(/URI="([^"]+)"/g, (_m, uri: string) => {
					try {
						return `URI="${wrap(uri)}"`;
					} catch {
						return `URI="${uri}"`;
					}
				});
			}
			try {
				return wrap(trimmed);
			} catch {
				return line;
			}
		})
		.join('\n');
}

function buildUpstreamHeaders(parsed: URL, opts: ProxyOptions): Record<string, string> {
	const attempt = opts.attempt ?? 0;
	const headers: Record<string, string> = {
		Accept: '*/*',
	};

	if (isGoogleVideoUrl(parsed)) {
		const client = (parsed.searchParams.get('c') || '').toUpperCase();
		const isWebClient =
			client === 'WEB_REMIX' || client.startsWith('WEB') || client.startsWith('TV');

		if (attempt === 0) {
			if (client.startsWith('ANDROID')) {
				headers['User-Agent'] = ANDROID_YT_UA;
			} else if (client.startsWith('IOS')) {
				headers['User-Agent'] = IOS_YT_UA;
			} else if (client === 'WEB_REMIX') {
				headers['User-Agent'] = CHROME_UA;
				headers['Origin'] = 'https://music.youtube.com';
				headers['Referer'] = 'https://music.youtube.com/';
			} else if (client.startsWith('WEB') || client.startsWith('TV')) {
				headers['User-Agent'] = CHROME_UA;
				headers['Origin'] = 'https://www.youtube.com';
				headers['Referer'] = 'https://www.youtube.com/';
			} else {
				headers['User-Agent'] = CHROME_UA;
			}
		} else if (attempt === 1) {
			// Переключаем наличие Origin/Referer на противоположное от первой попытки
			headers['User-Agent'] = CHROME_UA;
			if (!isWebClient) {
				headers['Origin'] = 'https://www.youtube.com';
				headers['Referer'] = 'https://www.youtube.com/';
			}
		} else {
			headers['User-Agent'] = ANDROID_YT_UA;
		}
	} else if (isSoundCloudUrl(parsed)) {
		headers['User-Agent'] = CHROME_UA;
		if (attempt === 0) {
			headers['Referer'] = 'https://soundcloud.com/';
			headers['Origin'] = 'https://soundcloud.com';
		}
	} else {
		headers['User-Agent'] = CHROME_UA;
	}

	if (opts.range) {
		headers['Range'] = opts.range;
	}

	return headers;
}

async function proxyToUrl(
	res: http.ServerResponse,
	targetUrl: string,
	opts: ProxyOptions,
	req: http.IncomingMessage
): Promise<void> {
	const maxRedirects = opts.maxRedirects ?? 5;
	const redirectCount = opts.redirectCount ?? 0;

	if (redirectCount >= maxRedirects) {
		sendError(res, 502, 'Maximum redirects exceeded');
		return;
	}

	let parsedUrl: URL;
	try {
		parsedUrl = new URL(targetUrl);
	} catch {
		sendError(res, 400, 'Invalid URL');
		return;
	}

	const transport = parsedUrl.protocol === 'http:' ? http : https;
	const proxyAgent = getUpstreamProxyAgent(parsedUrl.protocol === 'https:');
	const ipFamily = !proxyAgent ? getGoogleVideoIpFamily(parsedUrl) : undefined;
	const requestOpts: https.RequestOptions = {
		hostname: parsedUrl.hostname,
		port: parsedUrl.port || (parsedUrl.protocol === 'http:' ? 80 : 443),
		path: parsedUrl.pathname + parsedUrl.search,
		method: opts.method === 'HEAD' ? 'HEAD' : 'GET',
		headers: buildUpstreamHeaders(parsedUrl, opts),
		timeout: 15000,
		...(ipFamily ? { family: ipFamily } : {}),
		...(proxyAgent ? { agent: proxyAgent } : {}),
	};

	const proxyReq = transport.request(requestOpts, proxyRes => {
		const status = proxyRes.statusCode ?? 200;
		const location = proxyRes.headers.location;

		if (location && [301, 302, 303, 307, 308].includes(status)) {
			res.off('close', onClose);
			proxyRes.resume();
			const nextUrl = new URL(location, targetUrl).toString();
			proxyToUrl(
				res,
				nextUrl,
				{ ...opts, redirectCount: redirectCount + 1, maxRedirects },
				req
			).catch(() => sendError(res, 502, 'Redirect failed'));
			return;
		}

		const currentAttempt = opts.attempt ?? 0;
		const maxAttempts = isGoogleVideoUrl(parsedUrl) ? 2 : isSoundCloudUrl(parsedUrl) ? 1 : 0;
		if (status === 403 && currentAttempt < maxAttempts) {
			res.off('close', onClose);
			proxyRes.resume();
			proxyToUrl(res, targetUrl, { ...opts, attempt: currentAttempt + 1 }, req).catch(() =>
				sendError(res, 403, 'Forbidden')
			);
			return;
		}

		// Для HLS .m3u8 переписываем все сегменты через локальный прокси
		if (
			status >= 200 &&
			status < 300 &&
			isM3u8Response(targetUrl, proxyRes.headers['content-type'])
		) {
			const chunks: Buffer[] = [];
			proxyRes.on('data', chunk =>
				chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
			);
			proxyRes.on('end', () => {
				const raw = Buffer.concat(chunks).toString('utf8');
				const rewritten = rewriteM3u8(raw, targetUrl, proxyState.port || PROXY_PORT);
				const buf = Buffer.from(rewritten, 'utf8');
				safeWriteHead(res, status, {
					'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
					'Content-Length': String(buf.length),
					'Cache-Control': 'no-cache',
					...CORS_HEADERS,
				});
				res.end(buf);
			});
			proxyRes.on('error', () => sendError(res, 502, 'HLS read error'));
			return;
		}

		const responseHeaders: Record<string, string> = {
			'Content-Type': proxyRes.headers['content-type'] || 'application/octet-stream',
			'Accept-Ranges': proxyRes.headers['accept-ranges'] || 'bytes',
			'Cache-Control': 'no-cache',
			...CORS_HEADERS,
		};

		if (proxyRes.headers['content-length']) {
			responseHeaders['Content-Length'] = String(proxyRes.headers['content-length']);
		}
		if (proxyRes.headers['content-range']) {
			responseHeaders['Content-Range'] = String(proxyRes.headers['content-range']);
		}

		safeWriteHead(res, status, responseHeaders);

		proxyRes.on('error', () => {
			res.off('close', onClose);
			if (!res.writableEnded) res.destroy();
		});

		proxyRes.on('end', () => {
			res.off('close', onClose);
			if (!res.writableEnded) res.end();
			if (status >= 400) {
				console.log(`[Proxy] Response: ${targetUrl.substring(0, 100)}... - ${status}`);
			}
		});

		proxyRes.pipe(res, { end: true });
	});

	const onClose = (): void => {
		if (!res.writableEnded) proxyReq.destroy();
	};
	res.once('close', onClose);

	proxyReq.on('timeout', () => {
		console.warn(`[Proxy] Upstream timeout for ${targetUrl.substring(0, 100)}`);
		proxyReq.destroy();
		sendError(res, 504, 'Upstream stream timeout');
	});

	proxyReq.on('error', (error: Error) => {
		console.error(`[Proxy] Error fetching ${targetUrl.substring(0, 100)}:`, error.message);
		sendError(res, 502, `Proxy Error: ${error.message}`);
	});

	proxyReq.end();
}

function serveCachedAudio(
	req: http.IncomingMessage,
	res: http.ServerResponse,
	cacheKey: string
): void {
	const cached = audioCache.getCachedFile(cacheKey);
	if (!cached) {
		sendError(res, 404, 'Not found in offline cache');
		return;
	}

	let totalSize = cached.sizeBytes;
	try {
		totalSize = fs.statSync(cached.filePath).size;
	} catch {
		sendError(res, 404, 'Cached file missing');
		return;
	}

	const rangeHeader = typeof req.headers['range'] === 'string' ? req.headers['range'] : '';
	if (rangeHeader) {
		const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
		if (match) {
			const start = match[1] ? parseInt(match[1], 10) : 0;
			const end = match[2] ? Math.min(parseInt(match[2], 10), totalSize - 1) : totalSize - 1;
			if (start >= totalSize || start > end) {
				safeWriteHead(res, 416, {
					'Content-Range': `bytes */${totalSize}`,
					...CORS_HEADERS,
				});
				res.end();
				return;
			}
			const chunkSize = end - start + 1;
			safeWriteHead(res, 206, {
				'Content-Type': cached.contentType,
				'Content-Length': String(chunkSize),
				'Content-Range': `bytes ${start}-${end}/${totalSize}`,
				'Accept-Ranges': 'bytes',
				'Cache-Control': 'no-cache',
				'X-Unisono-Cache': 'HIT',
				...CORS_HEADERS,
			});
			if (req.method === 'HEAD') {
				res.end();
				return;
			}
			const stream = fs.createReadStream(cached.filePath, { start, end });
			stream.on('error', () => {
				if (!res.writableEnded) res.destroy();
			});
			stream.pipe(res);
			return;
		}
	}

	safeWriteHead(res, 200, {
		'Content-Type': cached.contentType,
		'Content-Length': String(totalSize),
		'Accept-Ranges': 'bytes',
		'Cache-Control': 'no-cache',
		'X-Unisono-Cache': 'HIT',
		...CORS_HEADERS,
	});
	if (req.method === 'HEAD') {
		res.end();
		return;
	}
	const stream = fs.createReadStream(cached.filePath);
	stream.on('error', () => {
		if (!res.writableEnded) res.destroy();
	});
	stream.pipe(res);
}

function handleProxyRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
	if (req.method === 'OPTIONS') {
		safeWriteHead(res, 204, CORS_HEADERS);
		res.end();
		return;
	}

	const rawPath = req.url?.substring(1) || '';
	if (rawPath.startsWith('cache?')) {
		const searchParams = new URLSearchParams(rawPath.split('?')[1] || '');
		const key = searchParams.get('key') || '';
		if (!key) {
			sendError(res, 400, 'Bad Request: No cache key');
			return;
		}
		serveCachedAudio(req, res, key);
		return;
	}
	let url = '';
	let cacheKey: string | undefined;
	let directMode = false;
	if (rawPath.startsWith('stream?')) {
		const searchParams = new URLSearchParams(rawPath.split('?')[1] || '');
		url = searchParams.get('url') || '';
		cacheKey = searchParams.get('key') || undefined;
		directMode = searchParams.get('direct') === '1' || searchParams.get('video') === '1';
	} else {
		try {
			url = decodeURIComponent(rawPath);
		} catch {
			url = rawPath;
		}
	}

	if (!url) {
		sendError(res, 400, 'Bad Request: No URL provided');
		return;
	}

	if (cacheKey && audioCache.hasKey(cacheKey)) {
		serveCachedAudio(req, res, cacheKey);
		return;
	}

	const range = typeof req.headers['range'] === 'string' ? req.headers['range'] : undefined;
	const isPreview =
		url.includes('unisono_preview=1') || url.includes('cdns-preview') || url.includes('dzcdn.net');
	const isHls = url.toLowerCase().includes('.m3u8');

	if (
		audioCache.isStreamingEnabled() &&
		req.method === 'GET' &&
		!isHls &&
		!isPreview &&
		!directMode
	) {
		progressiveStreamManager
			.serve(req, res, url, cacheKey, {
				buildHeaders: buildUpstreamHeaders,
				getIpFamily: getGoogleVideoIpFamily,
				isGoogleVideoUrl,
				isSoundCloudUrl,
				corsHeaders: CORS_HEADERS,
				fallbackProxy: proxyToUrl,
			})
			.catch(error => {
				console.error('[Proxy] Progressive stream error:', error);
				sendError(res, 502, 'Proxy error');
			});
		return;
	}

	proxyToUrl(res, url, { method: req.method, range }, req).catch(error => {
		console.error('[Proxy] Proxy error:', error);
		sendError(res, 502, 'Proxy error');
	});
}

export function startStreamProxy(): Promise<number> {
	return new Promise((resolve, reject) => {
		if (proxyState.isRunning && proxyState.server) {
			resolve(proxyState.port);
			return;
		}

		const tryListen = (port: number, retriesLeft: number): void => {
			const server = http.createServer((req, res) => handleProxyRequest(req, res));

			server.on('error', (error: Error & { code?: string }) => {
				if (error.code === 'EADDRINUSE' && retriesLeft > 0) {
					tryListen(port + 1, retriesLeft - 1);
					return;
				}
				reject(error);
			});

			server.listen(port, '127.0.0.1', () => {
				const actualPort = (server.address() as AddressInfo).port;
				proxyState.port = actualPort;
				proxyState.server = server;
				proxyState.isRunning = true;
				console.log(`[Proxy] Stream proxy listening on port ${actualPort}`);
				resolve(actualPort);
			});
		};

		tryListen(PROXY_PORT, 5);
	});
}

export function stopStreamProxy(): void {
	progressiveStreamManager.clearSessions();
	if (proxyState.server) {
		try {
			proxyState.server.closeAllConnections?.();
		} catch {
			// ignore
		}
		proxyState.server.close();
		proxyState.isRunning = false;
		proxyState.server = null;
	}
}

export function getProxyPort(): number {
	if (proxyState.port <= 0) throw new Error('Proxy port not available');
	return proxyState.port;
}

export function isProxyRunning(): boolean {
	return proxyState.isRunning;
}

export async function getProxyUrl(targetUrl: string, opts?: { direct?: boolean }): Promise<string> {
	const port = await startStreamProxy();
	const suffix = opts?.direct ? '&direct=1' : '';
	return `http://127.0.0.1:${port}/stream?url=${encodeURIComponent(targetUrl)}${suffix}`;
}

export async function getCacheProxyUrl(cacheKey: string): Promise<string> {
	const port = await startStreamProxy();
	return `http://127.0.0.1:${port}/cache?key=${encodeURIComponent(cacheKey)}`;
}

export async function probeStreamUrl(targetUrl: string, timeoutMs = 1800): Promise<boolean> {
	const tryOnce = (urlStr: string, attempt: number, redirects: number): Promise<boolean> =>
		new Promise(resolve => {
			if (redirects > 4) {
				resolve(false);
				return;
			}
			let parsedUrl: URL;
			try {
				parsedUrl = new URL(urlStr);
			} catch {
				resolve(false);
				return;
			}

			const transport = parsedUrl.protocol === 'http:' ? http : https;
			const proxyAgent = getUpstreamProxyAgent(parsedUrl.protocol === 'https:');
			const ipFamily = !proxyAgent ? getGoogleVideoIpFamily(parsedUrl) : undefined;
			const reqOpts: https.RequestOptions = {
				hostname: parsedUrl.hostname,
				port: parsedUrl.port || (parsedUrl.protocol === 'http:' ? 80 : 443),
				path: parsedUrl.pathname + parsedUrl.search,
				method: 'GET',
				headers: buildUpstreamHeaders(parsedUrl, {
					method: 'GET',
					range: 'bytes=0-',
					attempt,
				}),
				timeout: timeoutMs,
				...(ipFamily ? { family: ipFamily } : {}),
				...(proxyAgent ? { agent: proxyAgent } : {}),
			};

			let settled = false;
			const finish = (ok: boolean): void => {
				if (settled) return;
				settled = true;
				resolve(ok);
			};

			const probeReq = transport.request(reqOpts, probeRes => {
				const status = probeRes.statusCode ?? 0;
				const loc = probeRes.headers.location;
				probeRes.destroy();

				if (loc && [301, 302, 303, 307, 308].includes(status)) {
					try {
						const nextUrl = new URL(loc, urlStr).toString();
						void tryOnce(nextUrl, attempt, redirects + 1).then(finish);
					} catch {
						finish(false);
					}
					return;
				}

				const maxAttempts = isGoogleVideoUrl(parsedUrl) ? 1 : 0;
				if (status === 403 && attempt < maxAttempts) {
					void tryOnce(urlStr, attempt + 1, redirects).then(finish);
					return;
				}

				if (status < 200 || status >= 300) {
					console.warn(
						`[Proxy] probeStreamUrl rejected: status=${status} c=${parsedUrl.searchParams.get('c') || ''} host=${parsedUrl.hostname}`
					);
				}
				finish(status >= 200 && status < 300);
			});

			probeReq.on('timeout', () => {
				console.warn(`[Proxy] probeStreamUrl timeout (${timeoutMs}ms) host=${parsedUrl.hostname}`);
				probeReq.destroy();
				finish(false);
			});

			probeReq.on('error', err => {
				console.warn(
					`[Proxy] probeStreamUrl error host=${parsedUrl.hostname}: ${err instanceof Error ? err.message : String(err)}`
				);
				finish(false);
			});

			probeReq.end();
		});

	return tryOnce(targetUrl, 0, 0);
}
