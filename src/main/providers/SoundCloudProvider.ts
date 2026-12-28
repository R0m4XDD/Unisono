import { MusicProvider, UnifiedTrack, ProviderStatus, ProviderId } from '../../shared/types';
import { getProxyUrl } from '../proxy/streamProxy';
import { onNetworkProxyChanged } from '../network/NetworkProxyService';
import { YouTubeMusicProvider } from './YouTubeMusicProvider';

const SOUNDCLOUD_HOST = 'https://soundcloud.com';
const SOUNDCLOUD_API = 'https://api-v2.soundcloud.com';
const CLIENT_ID_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const STREAM_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const RESULT_LIMIT = 50;

const SC_WANTS_INSTRUMENTAL_RE =
	/(?:^|[\s([{\-_/.,])(instrumental|minus|karaoke|beat|инструментал\w*|минус\w*|караоке|бит)(?:$|[\s)\]}\-_/.,])/i;

const SC_HIDDEN_INSTRUMENTAL_META_RE =
	/(?:^|[\s([{\-_/.,#"])(instrumental|type\s*beat|free\s*beat|beat\s*only|free\s*for\s*profit|no\s*vocals?|off\s*vocal|inst\.|karaoke|backing\s*track|drums?\s*only|vocals?\s*only|beatstars|traktrain|airbit|buy\s*this\s*beat|lease\s*this\s*beat|\u0438\u043d\u0441\u0442\u0440\u0443\u043c\u0435\u043d\u0442\u0430\u043b\w*|\u043c\u0438\u043d\u0443\u0441\u043e\u0432\u043a\w*|\u043c\u0438\u043d\u0443\u0441|\u043a\u0430\u0440\u0430\u043e\u043a\u0435|\u0431\u0435\u0437\s*\u0441\u043b\u043e\u0432|\u0431\u0435\u0437\s*\u0432\u043e\u043a\u0430\u043b\u0430|\u043a\u0443\u043f\u0438\u0442\u044c\s*\u0431\u0438\u0442|\u0430\u0440\u0435\u043d\u0434\u0430\s*\u0431\u0438\u0442\u0430)(?:$|[\s)\]}\-_/.,#"])/i;

const SC_INSTRUMENTAL_GENRE_RE =
	/^(instrumental|beats?|karaoke|type\s*beat|инструментал|бит|минус)$/i;

const SC_FREE_TAG_TITLE_RE = /(\[|\()\s*free(\s+for\s+profit)?\s*(\]|\))/i;

const SC_YT_NON_MUSIC_RE =
	/(?:^|[\s(\[|\-_/.,!?:])(faceit|highlights?|fragmovie|frag\s*movie|montage|amv|gmvs?|edits?|cs2|csgo|cs:go|valorant|dota\s*2?|pubg|fortnite|minecraft|apex|gameplay|clutch|ace|мувик\w*|фрагмуви|хайлайт\w*|нарезк\w*|эдит\w*|смотрит|реакци\w*|обзор|разбор|стрим\w*|shorts|tiktok|тикток|live\s+performance|reaction|reacts?\s+to)(?:$|[\s)\]|\-_/.,!?:])/i;

const SC_BEATMAKER_USER_RE =
	/(?:^|[\s\-_./])(type\s*beats?|free\s*beats?|instrumental\w*|karaoke|backing\s*tracks?|beatstars|\u043c\u0438\u043d\u0443\u0441\u043e\u0432\u043a\w*)(?:$|[\s\-_./])/i;

const SC_WANTS_COVER_RE =
	/(?:^|[\s([{\-_/.,])(cover|fandub|fan\s*dub|кавер\w*|фандаб\w*|перепев\w*|дубляж\w*|на\s+русском|loop)(?:$|[\s)\]}\-_/.,])/i;

const SC_FAN_COVER_RE =
	/(?:^|[\s([{\-_/.,#"])(fandub|fan\s*dub|фандаб\w*|перепев\w*|дубляж\w*|на\s+русском|rus\s*cover|russian\s*cover|cover\s+by|covered\s+by|кавер\s+от|utattemita|歌ってみた|\d+x\s*loop)(?:$|[\s)\]}\-_/.,#"])/i;

function isHiddenInstrumental(item: SoundCloudTrack, query?: string): boolean {
	const title = item.title ?? '';
	const genre = (item.genre ?? '').trim();
	const tags = item.tag_list ?? '';
	const desc = (item.description ?? '').slice(0, 400);
	const username = (item.user?.username ?? '').trim();

	if (!query || !SC_WANTS_COVER_RE.test(query)) {
		if (SC_FAN_COVER_RE.test(`${title} ${tags}`)) return true;
	}

	if (query && SC_WANTS_INSTRUMENTAL_RE.test(query)) return false;

	if (username && SC_BEATMAKER_USER_RE.test(username)) return true;

	if (genre && SC_INSTRUMENTAL_GENRE_RE.test(genre)) return true;
	if (SC_FREE_TAG_TITLE_RE.test(title)) return true;
	if (SC_HIDDEN_INSTRUMENTAL_META_RE.test(`${title} ${tags} ${desc}`)) return true;

	return false;
}

interface ClientIdCache {
	clientId: string;
	expiresAt: number;
}

function getCachePath(): string {
	const { app } = require('electron');
	const path = require('path');
	return path.join(app.getPath('userData'), 'soundcloud-client-id.json');
}

const fs = require('fs');

/**
 * SoundCloudProvider — поиск и стриминг через публичный API SoundCloud.
 * Автоматически парсит актуальный client_id со страницы soundcloud.com
 * и обновляет его при получении 401/403.
 */
export class SoundCloudProvider implements MusicProvider {
	id: ProviderId = 'soundcloud';
	name = 'SoundCloud';
	capabilities = { search: true, stream: true, library: false, lyrics: false };

	private status: 'online' | 'degraded' | 'offline' = 'online';
	private clientId: string | null = null;
	private clientIdExpiresAt = 0;
	private pendingClientIdPromise: Promise<string> | null = null;

	// Stream URL cache
	private streamCache: Map<string, { url: string; expiresAt: number }> = new Map();
	private pendingStreams: Map<string, Promise<string>> = new Map();

	// YouTube Music fallback for HLS-only tracks
	private ytMusic: YouTubeMusicProvider;

	constructor(ytMusic?: YouTubeMusicProvider) {
		this.loadCachedClientId();
		this.ytMusic = ytMusic ?? new YouTubeMusicProvider();
		onNetworkProxyChanged(() => {
			this.streamCache.clear();
		});
	}

	private loadCachedClientId(): void {
		try {
			const cachePath = getCachePath();
			if (fs.existsSync(cachePath)) {
				const data = JSON.parse(fs.readFileSync(cachePath, 'utf-8')) as ClientIdCache;
				if (data.clientId && data.expiresAt > Date.now()) {
					this.clientId = data.clientId;
					this.clientIdExpiresAt = data.expiresAt;
					console.log('[SoundCloudProvider] Loaded cached client_id');
				}
			}
		} catch (error) {
			console.warn('[SoundCloudProvider] Failed to load client_id cache:', error);
		}
	}

	private saveCachedClientId(clientId: string): void {
		try {
			const cachePath = getCachePath();
			const data: ClientIdCache = {
				clientId,
				expiresAt: Date.now() + CLIENT_ID_CACHE_TTL_MS,
			};
			fs.writeFileSync(cachePath, JSON.stringify(data));
			this.clientId = clientId;
			this.clientIdExpiresAt = data.expiresAt;
			console.log('[SoundCloudProvider] Saved client_id to cache');
		} catch (error) {
			console.error('[SoundCloudProvider] Failed to save client_id cache:', error);
		}
	}

	private clearCachedClientId(): void {
		this.clientId = null;
		this.clientIdExpiresAt = 0;
		try {
			const cachePath = getCachePath();
			if (fs.existsSync(cachePath)) {
				fs.unlinkSync(cachePath);
			}
		} catch (error) {
			console.warn('[SoundCloudProvider] Failed to clear client_id cache:', error);
		}
	}

	/**
	 * Парсит актуальный client_id из SoundCloud Widget (w.soundcloud.com/player -> widget.sndcdn.com)
	 * с фолбэком на главную страницу soundcloud.com (a-v2.sndcdn.com/assets/*.js).
	 * Widget не закрыт AWS WAF (HTTP 202), поэтому стабильно работает на чистом профиле.
	 */
	private async extractClientIdFromJsBundles(jsUrls: string[]): Promise<string | null> {
		const ua =
			'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
		for (const jsUrl of [...jsUrls].reverse()) {
			try {
				const jsResponse = await fetch(jsUrl, {
					headers: { 'User-Agent': ua },
					signal: AbortSignal.timeout(7000),
				});
				if (!jsResponse.ok) continue;

				const jsContent = await jsResponse.text();
				// Поддерживаем как client_id:"...", так и тернарник в widget.js: client_id:a?"KEY1":"KEY2"
				const patterns = [
					/["']?client_id["']?\s*:\s*["']([a-zA-Z0-9]{20,40})["']/,
					/["']?client_id["']?\s*:\s*[^,;}\n]{0,30}?["']([a-zA-Z0-9]{20,40})["']/,
				];
				for (const re of patterns) {
					const match = jsContent.match(re);
					if (match && match[1]) {
						console.log(`[SoundCloudProvider] Found client_id in ${jsUrl}`);
						return match[1];
					}
				}
			} catch (error) {
				console.warn(`[SoundCloudProvider] Failed to check JS bundle ${jsUrl}:`, error);
			}
		}
		return null;
	}

	private async fetchFreshClientId(): Promise<string> {
		console.log('[SoundCloudProvider] Fetching fresh client_id...');
		const ua =
			'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

		// 1. Primary: SoundCloud embedded player widget (bypasses soundcloud.com HTTP 202 WAF)
		try {
			const widgetRes = await fetch(
				'https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/tracks/293',
				{
					headers: {
						'User-Agent': ua,
						Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
					},
					signal: AbortSignal.timeout(6000),
				}
			);
			if (widgetRes.ok) {
				const widgetHtml = await widgetRes.text();
				const widgetJsUrls = [
					...widgetHtml.matchAll(/(https:\/\/widget\.sndcdn\.com\/widget-[^"'\s<>]+\.js)/g),
				].map(m => m[1]);
				if (widgetJsUrls.length > 0) {
					const cid = await this.extractClientIdFromJsBundles(widgetJsUrls);
					if (cid) return cid;
				}
			}
		} catch (err) {
			console.warn('[SoundCloudProvider] Widget client_id lookup failed, trying main site:', err);
		}

		// 2. Fallback: main soundcloud.com page bundles
		const htmlResponse = await fetch(SOUNDCLOUD_HOST, {
			headers: {
				'User-Agent': ua,
				Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
			},
			signal: AbortSignal.timeout(6000),
		});

		if (!htmlResponse.ok) {
			throw new Error(`Failed to fetch soundcloud.com: HTTP ${htmlResponse.status}`);
		}

		const html = await htmlResponse.text();
		const jsBundleRegex = /(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"']+\.js)/g;
		const jsUrls = [...html.matchAll(jsBundleRegex)].map(m => m[1]);

		if (jsUrls.length === 0) {
			throw new Error('No JS bundle URLs found on soundcloud.com');
		}

		const cid = await this.extractClientIdFromJsBundles(jsUrls);
		if (cid) return cid;

		throw new Error('Could not extract client_id from any JS bundle');
	}

	private async getValidClientId(): Promise<string> {
		if (this.clientId && this.clientIdExpiresAt > Date.now()) {
			return this.clientId;
		}

		if (this.pendingClientIdPromise) {
			return this.pendingClientIdPromise;
		}

		this.pendingClientIdPromise = this.fetchFreshClientId()
			.then(clientId => {
				this.saveCachedClientId(clientId);
				return clientId;
			})
			.finally(() => {
				this.pendingClientIdPromise = null;
			});

		return this.pendingClientIdPromise;
	}

	async getStatus(): Promise<ProviderStatus> {
		const probe = async (clientId: string): Promise<Response> => {
			return fetch(`${SOUNDCLOUD_API}/search/tracks?q=a&limit=1&client_id=${clientId}`, {
				headers: {
					'User-Agent':
						'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
					Accept: 'application/json',
				},
				signal: AbortSignal.timeout(6000),
			});
		};

		try {
			let clientId = await this.getValidClientId();
			let response = await probe(clientId);
			if (response.status === 401 || response.status === 403) {
				this.clearCachedClientId();
				clientId = await this.getValidClientId();
				response = await probe(clientId);
			}
			this.status = response.ok ? 'online' : 'degraded';
			return this.status;
		} catch {
			this.status = 'offline';
			return 'offline';
		}
	}

	async search(query: string): Promise<UnifiedTrack[]> {
		try {
			const clientId = await this.getValidClientId();
			const searchUrl = new URL(`${SOUNDCLOUD_API}/search/tracks`);
			searchUrl.searchParams.set('q', query);
			searchUrl.searchParams.set('client_id', clientId);
			searchUrl.searchParams.set('limit', String(RESULT_LIMIT));
			searchUrl.searchParams.set('offset', '0');
			searchUrl.searchParams.set('linked_partitioning', '1');

			const response = await fetch(searchUrl.toString(), {
				headers: {
					'User-Agent':
						'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
					Accept: 'application/json',
				},
			});

			if (response.status === 401 || response.status === 403) {
				console.warn('[SoundCloudProvider] Client_id expired, invalidating cache...');
				this.clearCachedClientId();
				// Retry once with fresh client_id
				return this.search(query);
			}

			if (!response.ok) {
				throw new Error(`SoundCloud search failed: HTTP ${response.status}`);
			}

			const data = (await response.json()) as SoundCloudSearchResponse;

			if (!data.collection || data.collection.length === 0) {
				return [];
			}

			const tracks: UnifiedTrack[] = [];
			for (const item of data.collection) {
				if (!item || item.kind !== 'track') continue;

				if (isHiddenInstrumental(item, query)) continue;
				if (item.streamable === false) continue;

				const track: UnifiedTrack = {
					id: String(item.id),
					providerId: 'soundcloud',
					title: item.title,
					artists: [item.user?.username ?? 'Unknown Artist'],
					album: '',
					duration: Math.floor((item.full_duration ?? item.duration ?? 0) / 1000), // ms to seconds
					cover: item.artwork_url?.replace('-large', '-t500x500') || item.user?.avatar_url,
					sources: [
						{
							providerId: 'soundcloud',
							trackId: String(item.id),
							quality: 'high',
						},
					],
				};
				tracks.push(track);
			}

			this.status = 'online';
			console.log(`[SoundCloudProvider] Found ${tracks.length} results for "${query}"`);
			return tracks.slice(0, RESULT_LIMIT);
		} catch (error) {
			this.status = 'offline';
			console.error('[SoundCloudProvider] Search failed:', error);
			throw error;
		}
	}

	async getRelated(trackId: string): Promise<UnifiedTrack[]> {
		try {
			const clientId = await this.getValidClientId();
			const url = new URL(`${SOUNDCLOUD_API}/tracks/${trackId}/related`);
			url.searchParams.set('client_id', clientId);
			url.searchParams.set('limit', '30');
			url.searchParams.set('offset', '0');

			const response = await fetch(url.toString(), {
				headers: {
					'User-Agent':
						'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
					Accept: 'application/json',
				},
			});

			if (response.status === 401 || response.status === 403) {
				this.clearCachedClientId();
				return [];
			}
			if (!response.ok) return [];

			const data = (await response.json()) as SoundCloudSearchResponse;
			if (!Array.isArray(data.collection)) return [];

			const tracks: UnifiedTrack[] = [];
			for (const item of data.collection) {
				if (!item || item.kind !== 'track' || item.streamable === false) continue;

				if (isHiddenInstrumental(item, '')) continue;
				tracks.push({
					id: String(item.id),
					providerId: 'soundcloud',
					title: item.title,
					artists: [item.user?.username ?? 'Unknown Artist'],
					album: '',
					duration: Math.floor((item.duration ?? 0) / 1000),
					cover: item.artwork_url?.replace('-large', '-t500x500') || item.user?.avatar_url,
					sources: [
						{
							providerId: 'soundcloud',
							trackId: String(item.id),
							quality: 'high',
						},
					],
				});
			}
			return tracks;
		} catch (error) {
			console.warn(`[SoundCloudProvider] getRelated failed for ${trackId}:`, error);
			return [];
		}
	}

	private extractUrlExpiryMs(proxyOrRawUrl: string): number | null {
		try {
			const outer = new URL(proxyOrRawUrl);
			const innerRaw = outer.searchParams.get('url') || proxyOrRawUrl;
			const inner = new URL(innerRaw);
			const expStr = inner.searchParams.get('expires') || inner.searchParams.get('expire');
			if (!expStr) return null;
			const expSec = Number(expStr);
			if (!Number.isFinite(expSec) || expSec < 1_000_000_000) return null;
			return expSec * 1000;
		} catch {
			return null;
		}
	}

	async getStream(trackId: string, forceRefresh = false): Promise<string> {
		const now = Date.now();

		if (forceRefresh) {
			this.streamCache.delete(trackId);
			this.pendingStreams.delete(trackId);
		} else {
			// Check cache (с учётом реального expires из подписанной ссылки)
			const cached = this.streamCache.get(trackId);
			if (cached && cached.expiresAt > now) {
				console.log(`[SoundCloudProvider] Cache hit for trackId: ${trackId}`);
				return cached.url;
			}
			if (cached) {
				this.streamCache.delete(trackId);
			}

			// Check pending
			if (this.pendingStreams.has(trackId)) {
				console.log(`[SoundCloudProvider] Returning pending promise for trackId: ${trackId}`);
				return this.pendingStreams.get(trackId)!;
			}
		}

		const promise = this.fetchStream(trackId);
		this.pendingStreams.set(trackId, promise);

		try {
			const url = await promise;
			const urlExpiryMs = this.extractUrlExpiryMs(url);
			const isHls = url.toLowerCase().includes('.m3u8');
			const maxTtl = isHls ? 2 * 60 * 1000 : STREAM_CACHE_TTL_MS;
			const defaultExpiry = now + maxTtl;
			const expiresAt = urlExpiryMs ? Math.min(defaultExpiry, urlExpiryMs - 60_000) : defaultExpiry;

			if (expiresAt > now + 10_000) {
				this.streamCache.set(trackId, { url, expiresAt });
			}
			this.pendingStreams.delete(trackId);
			return url;
		} catch (error) {
			this.pendingStreams.delete(trackId);
			throw error;
		}
	}

	private async fetchStream(trackId: string): Promise<string> {
		console.log(`[SoundCloudProvider] fetchStream called for trackId: ${trackId}`);

		let attempt = 0;
		const maxAttempts = 2;

		while (attempt < maxAttempts) {
			attempt++;
			try {
				const clientId = await this.getValidClientId();

				// 1. Get track info with media transcodings
				const trackUrl = `${SOUNDCLOUD_API}/tracks/${trackId}?client_id=${clientId}`;
				const trackResponse = await fetch(trackUrl, {
					headers: {
						'User-Agent':
							'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
						Accept: 'application/json',
					},
				});

				if (trackResponse.status === 401 || trackResponse.status === 403) {
					console.warn(
						`[SoundCloudProvider] Track info request returned ${trackResponse.status}, invalidating client_id (attempt ${attempt}/${maxAttempts})`
					);
					this.clearCachedClientId();
					if (attempt < maxAttempts) continue;
				}

				if (!trackResponse.ok) {
					throw new Error(`SoundCloud track info request failed: HTTP ${trackResponse.status}`);
				}

				const trackData = (await trackResponse.json()) as SoundCloudTrackResponse;

				// 2. Find progressive transcoding (strict priority - direct audio/mpeg)
				const transcodings = trackData.media?.transcodings;
				if (!transcodings || transcodings.length === 0) {
					throw new Error('No transcodings available for track');
				}

				// Strict priority: progressive only (native audio/mpeg) — NEVER use 30s Go+ preview snips!
				const isPreviewSnip =
					(trackData as { policy?: string }).policy === 'SNIP' ||
					(typeof trackData.full_duration === 'number' &&
						trackData.full_duration > 45_000 &&
						(trackData.duration ?? 0) <= 32_000);
				const progressiveTranscoding = !isPreviewSnip
					? transcodings.find(
							t =>
								t.format?.protocol === 'progressive' && !t.snipped && !t.url.includes('/preview/')
						)
					: undefined;

				if (progressiveTranscoding) {
					// 3a. Get the actual stream URL from the progressive transcoding URL
					const auth = trackData.track_authorization
						? `&track_authorization=${trackData.track_authorization}`
						: '';
					const streamInfoUrl = `${progressiveTranscoding.url}?client_id=${clientId}${auth}`;

					const streamResponse = await fetch(streamInfoUrl, {
						headers: {
							'User-Agent':
								'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
							Accept: 'application/json',
						},
					});

					if (streamResponse.status === 401 || streamResponse.status === 403) {
						console.warn(
							`[SoundCloudProvider] Stream URL request returned ${streamResponse.status}, invalidating client_id (attempt ${attempt}/${maxAttempts})`
						);
						this.clearCachedClientId();
						if (attempt < maxAttempts) continue;
					}

					if (!streamResponse.ok) {
						throw new Error(`SoundCloud stream URL request failed: HTTP ${streamResponse.status}`);
					}

					const streamData = (await streamResponse.json()) as { url: string };

					if (!streamData.url) {
						throw new Error('No playable stream URL in response');
					}

					// Proxy the stream URL through our proxy
					const proxyUrl = await getProxyUrl(streamData.url);
					console.log(
						`[SoundCloudProvider] Resolved stream for track ${trackId} via proxy (progressive)`
					);
					return proxyUrl;
				}

				// __UNISONO_SC_HLS_FIRST__
				// 3b. Native SoundCloud HLS (приоритетнее YouTube fallback, если трек не Go+ превью).
				// Важно: исключаем audio/mpegurl (abr_sq), который отдаёт 404, и пробуем все рабочие HLS-транскодинги по приоритету:
				// 1) чистый audio/mpeg (MP3 HLS), 2) sq AAC (audio/mp4 aac_160k), 3) остальные не-mpegurl HLS.
				const hlsCandidates = !isPreviewSnip
					? transcodings
							.filter(t => {
								if (t.format?.protocol !== 'hls') return false;
								if (t.snipped || t.url.includes('/preview/')) return false;
								const mime = (t.format?.mime_type || '').toLowerCase();
								// audio/mpegurl (abr_sq) стабильно возвращает HTTP 404 {}
								if (mime.includes('mpegurl')) return false;
								return true;
							})
							.sort((a, b) => {
								const rank = (t: (typeof transcodings)[number]): number => {
									const mime = (t.format?.mime_type || '').toLowerCase();
									const isSq = (t.quality || '').toLowerCase() === 'sq';
									if (
										mime === 'audio/mpeg' ||
										(mime.startsWith('audio/mpeg') && !mime.includes('mpegurl'))
									) {
										return isSq ? 0 : 1;
									}
									if (mime.includes('mp4') || mime.includes('aac')) {
										return isSq ? 2 : 3;
									}
									return isSq ? 4 : 5;
								};
								return rank(a) - rank(b);
							})
					: [];

				let needClientIdRetry = false;
				for (const candidateHls of hlsCandidates) {
					const auth = trackData.track_authorization
						? `&track_authorization=${trackData.track_authorization}`
						: '';
					const sep = candidateHls.url.includes('?') ? '&' : '?';
					const hlsInfoUrl = `${candidateHls.url}${sep}client_id=${clientId}${auth}`;
					const hlsResponse = await fetch(hlsInfoUrl, {
						headers: {
							'User-Agent':
								'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
							Accept: 'application/json',
							Origin: 'https://soundcloud.com',
							Referer: 'https://soundcloud.com/',
						},
					});

					if (hlsResponse.status === 401 || hlsResponse.status === 403) {
						console.warn(
							`[SoundCloudProvider] Native HLS returned ${hlsResponse.status}, refreshing client_id...`
						);
						this.clearCachedClientId();
						needClientIdRetry = true;
						break;
					}

					if (hlsResponse.ok) {
						const hlsData = (await hlsResponse.json()) as { url?: string };
						if (hlsData.url) {
							const proxyUrl = await getProxyUrl(hlsData.url);
							console.log(
								`[SoundCloudProvider] Resolved stream for track ${trackId} via proxy (native HLS ${candidateHls.format?.mime_type ?? 'unknown'})`
							);
							return proxyUrl;
						}
					} else {
						console.warn(
							`[SoundCloudProvider] Native HLS (${candidateHls.format?.mime_type ?? 'unknown'}) failed with HTTP ${hlsResponse.status}, trying next candidate...`
						);
					}
				}
				if (needClientIdRetry && attempt < maxAttempts) continue;
				if (isPreviewSnip) {
					console.log(
						`[SoundCloudProvider] Track ${trackId} is Go+ preview (SNIP), resolving full track via YT...`
					);
				}

				// 3c. No progressive/HLS available - fallback to YouTube Music
				console.log(
					`[SoundCloudProvider] No progressive transcoding for track ${trackId}, falling back to YouTube Music...`
				);

				// Search YouTube Music by artist - title
				const artist = trackData.user?.username ?? 'Unknown Artist';
				const rawTitle = trackData.title ?? '';
				const strippedTitle = rawTitle
					.replace(/\[[^\]]*(?:prod\.?|feat\.?|ft\.?|free)[^\]]*\]/gi, ' ')
					.replace(/\([^)]*(?:prod\.?|feat\.?|ft\.?|free|official\s+(?:audio|video))[^)]*\)/gi, ' ')
					.replace(/\s+/g, ' ')
					.trim();
				const escapedArtist = artist.replace(/[.*+?^${}()|[\]\\]/g, m => '\\' + m);
				const cleanTitle =
					(escapedArtist
						? strippedTitle.replace(
								new RegExp(`^${escapedArtist}\\s*[-\u2013\u2014:]\\s*`, 'i'),
								''
							)
						: strippedTitle
					).trim() || rawTitle;
				const searchQuery = `${artist} ${cleanTitle}`.trim();

				try {
					let searchResults = await this.ytMusic.search(searchQuery);
					if (
						searchResults.length === 0 &&
						cleanTitle.length >= 3 &&
						cleanTitle.toLowerCase() !== searchQuery.toLowerCase()
					) {
						// ytFallbackByTitle
						searchResults = await this.ytMusic.search(cleanTitle);
					}
					let bestMatch: import('../../shared/types').UnifiedTrack | null = null;
					let bestScore = Infinity;
					let bestDurationDiff = Infinity;

					const targetDuration = Math.floor(
						(trackData.full_duration ?? trackData.duration ?? 0) / 1000
					);
					const originalTitleLower = rawTitle.toLowerCase();
					const hasVariantInOriginal = [
						'slowed',
						'reverb',
						'speed up',
						'remix',
						'nightcore',
						'8d',
						'loop',
						'extended',
						'bass boosted',
						'sped up',
						'slowed down',
						'instrumental',
						'karaoke',
						'minus',
						'type beat',
						'free beat',
						'acapella',
						'\u0438\u043d\u0441\u0442\u0440\u0443\u043c\u0435\u043d\u0442\u0430\u043b',
						'\u043c\u0438\u043d\u0443\u0441',
						'\u043a\u0430\u0440\u0430\u043e\u043a\u0435',
					].some(k => originalTitleLower.includes(k));

					const extractWords = (text: string): string[] => {
						const all =
							text.toLowerCase().match(/[a-z\u0430-\u044f\u0451\u0456\u0457\u0454\u04910-9]+/gi) ??
							[];
						const meaningful = all.filter(w => w.length >= 2);
						return meaningful.length > 0 ? meaningful : all;
					};

					const targetTitleWords = extractWords(cleanTitle);
					const cleanTitleNorm = targetTitleWords.join(' ');
					const requiredWordMatches =
						targetTitleWords.length <= 2
							? targetTitleWords.length
							: Math.ceil(targetTitleWords.length * 0.6);

					for (const candidate of searchResults) {
						if (!candidate || !candidate.duration) continue;

						const candidateTitle = candidate.title.toLowerCase();
						const candidateArtists = (candidate.artists ?? []).join(' ').toLowerCase();
						const candidateMeta = `${candidateTitle} ${candidateArtists}`;
						if (SC_YT_NON_MUSIC_RE.test(candidateMeta)) {
							continue;
						}

						if (
							!hasVariantInOriginal &&
							[
								'slowed',
								'reverb',
								'speed up',
								'remix',
								'nightcore',
								'8d',
								'loop',
								'extended',
								'bass boosted',
								'sped up',
								'slowed down',
								'instrumental',
								'karaoke',
								'minus',
								'type beat',
								'free beat',
								'no vocal',
								'off vocal',
								'backing track',
								'acapella',
								'cover',
								'\u0438\u043d\u0441\u0442\u0440\u0443\u043c\u0435\u043d\u0442\u0430\u043b',
								'\u043c\u0438\u043d\u0443\u0441',
								'\u043a\u0430\u0440\u0430\u043e\u043a\u0435',
								'\u0431\u0435\u0437 \u0441\u043b\u043e\u0432',
								'\u0431\u0435\u0437 \u0432\u043e\u043a\u0430\u043b\u0430',
								'\u043a\u0430\u0432\u0435\u0440',
							].some(k => candidateMeta.includes(k))
						) {
							continue;
						}

						const candidateTitleWords = extractWords(candidate.title);
						const candidateTitleNorm = candidateTitleWords.join(' ');
						const matchedTitleWords = targetTitleWords.filter(
							w => candidateTitleWords.includes(w) || candidateTitleNorm.includes(w)
						).length;

						if (targetTitleWords.length > 0 && matchedTitleWords < requiredWordMatches) {
							continue;
						}

						const diff = Math.abs(candidate.duration - targetDuration);
						if (diff <= 12) {
							const artistTokens = artist
								.toLowerCase()
								.split(/[\s,;&\-_/]+/)
								.filter(tok => tok.length >= 3);
							const artistMatches =
								artistTokens.length > 0 && artistTokens.some(tok => candidateMeta.includes(tok));
							const exactTitleMatch =
								cleanTitleNorm.length > 0 && candidateTitleNorm.includes(cleanTitleNorm);
							const score = diff + (artistMatches ? 0 : 4) + (exactTitleMatch ? 0 : 2);
							if (score < bestScore) {
								bestScore = score;
								bestDurationDiff = diff;
								bestMatch = candidate;
							}
						}
					}

					if (
						!bestMatch &&
						cleanTitle.length >= 3 &&
						cleanTitle.toLowerCase() !== searchQuery.toLowerCase()
					) {
						const titleOnlyResults = await this.ytMusic.search(cleanTitle);
						for (const candidate of titleOnlyResults) {
							if (!candidate || !candidate.duration) continue;
							const tMeta = `${candidate.title} ${(candidate.artists ?? []).join(' ')}`;
							if (SC_YT_NON_MUSIC_RE.test(tMeta)) continue;
							const candidateTitleWords = extractWords(candidate.title);
							const candidateTitleNorm = candidateTitleWords.join(' ');
							const matchedTitleWords = targetTitleWords.filter(
								w => candidateTitleWords.includes(w) || candidateTitleNorm.includes(w)
							).length;
							if (targetTitleWords.length > 0 && matchedTitleWords < requiredWordMatches) continue;
							const diff = Math.abs(candidate.duration - targetDuration);
							if (diff <= 10) {
								const score = diff + (candidateTitleNorm.includes(cleanTitleNorm) ? 0 : 2);
								if (score < bestScore) {
									bestScore = score;
									bestDurationDiff = diff;
									bestMatch = candidate;
								}
							}
						}
					}

					if (bestMatch) {
						const ytSource = bestMatch.sources?.find(s => s.providerId === 'ytmusic');
						const ytTrackId = ytSource?.trackId || ytSource?.providerTrackId || bestMatch.id;
						if (ytTrackId) {
							const streamUrl = await this.ytMusic.getStream(ytTrackId);
							if (streamUrl) {
								console.log(
									`[SoundCloudProvider] Resolved "${rawTitle}" -> YT "${bestMatch.title}" (duration diff: ${bestDurationDiff}s)`
								);
								return streamUrl;
							}
						}
					}
				} catch (ytError) {
					console.warn('[SoundCloudProvider] YouTube Music fallback failed:', ytError);
				}

				// If fallback also failed, try non-snipped HLS as last resort (NEVER serve 30s Go+ preview snips!)
				const hlsTranscoding = !isPreviewSnip
					? transcodings.find(
							t => t.format?.protocol === 'hls' && !t.snipped && !t.url.includes('/preview/')
						)
					: undefined;
				if (hlsTranscoding) {
					console.log(`[SoundCloudProvider] Trying HLS as last resort for track ${trackId}`);
					const auth = trackData.track_authorization
						? `&track_authorization=${trackData.track_authorization}`
						: '';
					const streamInfoUrl = `${hlsTranscoding.url}?client_id=${clientId}${auth}`;

					const streamResponse = await fetch(streamInfoUrl, {
						headers: {
							'User-Agent':
								'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
							Accept: 'application/json',
						},
					});

					if (streamResponse.status === 401 || streamResponse.status === 403) {
						console.warn(
							`[SoundCloudProvider] HLS stream URL request returned ${streamResponse.status}, invalidating client_id (attempt ${attempt}/${maxAttempts})`
						);
						this.clearCachedClientId();
						if (attempt < maxAttempts) continue;
					}

					if (!streamResponse.ok) {
						throw new Error(
							`SoundCloud HLS stream URL request failed: HTTP ${streamResponse.status}`
						);
					}

					const streamData = (await streamResponse.json()) as { url: string };

					if (!streamData.url) {
						throw new Error('No playable stream URL in HLS response');
					}

					const proxyUrl = await getProxyUrl(streamData.url);
					console.log(
						`[SoundCloudProvider] Resolved stream for track ${trackId} via proxy (HLS fallback)`
					);
					return proxyUrl;
				}

				throw new Error(
					'No progressive transcoding, YouTube Music fallback failed, and no HLS available'
				);
			} catch (error) {
				console.error(`[SoundCloudProvider] fetchStream attempt ${attempt} failed:`, error);
				if (attempt >= maxAttempts) throw error;
			}
		}

		throw new Error(`Failed to get stream for track ${trackId} after ${maxAttempts} attempts`);
	}
}

// Types for SoundCloud API responses
interface SoundCloudSearchResponse {
	collection: SoundCloudTrack[];
	next_href?: string;
}

interface SoundCloudTrack {
	id: number;
	title: string;
	duration: number;
	full_duration?: number;
	policy?: string;
	streamable: boolean;
	genre?: string;
	tag_list?: string;
	description?: string;
	artwork_url?: string;
	user?: {
		id: number;
		username: string;
		avatar_url?: string;
	};
	media?: {
		transcodings?: Array<{
			url: string;
			snipped?: boolean;
			format: {
				protocol: string;
				mime_type: string;
			};
			quality: string;
		}>;
	};
	track_authorization?: string;
	kind: string;
}

interface SoundCloudTrackResponse {
	id: number;
	title: string;
	duration: number;
	full_duration?: number;
	policy?: string;
	streamable: boolean;
	artwork_url?: string;
	user?: {
		id: number;
		username: string;
		avatar_url?: string;
	};
	media?: {
		transcodings?: Array<{
			url: string;
			snipped?: boolean;
			format: {
				protocol: string;
				mime_type: string;
			};
			quality: string;
		}>;
	};
	track_authorization?: string;
	kind: string;
}

interface ClientIdCache {
	clientId: string;
	expiresAt: number;
}
