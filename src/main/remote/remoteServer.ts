import http from 'http';
import os from 'os';
import crypto from 'crypto';
import type { AddressInfo } from 'net';

export interface RemoteQueueItem {
	index: number;
	id: string;
	title: string;
	artist: string;
	artwork?: string;
	duration: number;
}

export interface RemotePlayerState {
	title: string;
	artist: string;
	album: string;
	artwork: string;
	isPlaying: boolean;
	currentTime: number;
	duration: number;
	volume: number;
	isMuted: boolean;
	isFavorite: boolean;
	shuffle: boolean;
	repeat: 'off' | 'all' | 'one';
	queue: RemoteQueueItem[];
	currentIndex: number;
	updatedAt: number;
}

export interface RemoteCommand {
	type:
		| 'play-pause'
		| 'play'
		| 'pause'
		| 'next'
		| 'prev'
		| 'toggle-like'
		| 'toggle-shuffle'
		| 'cycle-repeat'
		| 'seek'
		| 'volume'
		| 'play-queue-index';
	value?: number;
}

export interface RemoteServerInfo {
	running: boolean;
	port: number;
	lanIp: string;
	lanUrl: string;
	localUrl: string;
	obsUrl: string;
	apiUrl: string;
	token: string;
	clientsCount: number;
}

const DEFAULT_PORT = 9840;
const ALLOWED_COMMANDS = new Set<RemoteCommand['type']>([
	'play-pause',
	'play',
	'pause',
	'next',
	'prev',
	'toggle-like',
	'toggle-shuffle',
	'cycle-repeat',
	'seek',
	'volume',
	'play-queue-index',
]);

let server: http.Server | null = null;
let activePort = DEFAULT_PORT;
let isRunning = false;
let sessionToken = crypto.randomBytes(3).toString('hex').toUpperCase();
let commandHandler: ((cmd: RemoteCommand) => void) | null = null;
const sseClients = new Set<http.ServerResponse>();

let latestState: RemotePlayerState = {
	title: 'Ничего не играет',
	artist: 'Unisono Desktop',
	album: '',
	artwork: '',
	isPlaying: false,
	currentTime: 0,
	duration: 0,
	volume: 0.8,
	isMuted: false,
	isFavorite: false,
	shuffle: false,
	repeat: 'off',
	queue: [],
	currentIndex: -1,
	updatedAt: Date.now(),
};

function detectLanIp(): string {
	const nets = os.networkInterfaces();
	let fallback = '127.0.0.1';
	for (const [name, addrs] of Object.entries(nets)) {
		if (!addrs) continue;
		const lowerName = name.toLowerCase();
		const isVirtual =
			lowerName.includes('virtual') ||
			lowerName.includes('vethernet') ||
			lowerName.includes('vmware') ||
			lowerName.includes('docker') ||
			lowerName.includes('wsl') ||
			lowerName.includes('loopback');
		for (const addr of addrs) {
			if (addr.family !== 'IPv4' || addr.internal) continue;
			if (!isVirtual && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(addr.address)) {
				return addr.address;
			}
			if (fallback === '127.0.0.1') {
				fallback = addr.address;
			}
		}
	}
	return fallback;
}

function isLocalhostRequest(req: http.IncomingMessage): boolean {
	const ip = req.socket.remoteAddress || '';
	return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function isAuthorized(req: http.IncomingMessage, parsedUrl: URL): boolean {
	if (isLocalhostRequest(req)) return true;
	const qToken = (parsedUrl.searchParams.get('token') || '').trim().toUpperCase();
	const hToken = String(req.headers['x-unisono-token'] || '')
		.trim()
		.toUpperCase();
	return qToken === sessionToken || hToken === sessionToken;
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
	const data = JSON.stringify(body);
	res.writeHead(status, {
		'Content-Type': 'application/json; charset=utf-8',
		'Cache-Control': 'no-cache',
		'Access-Control-Allow-Origin': '*',
		'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
		'Access-Control-Allow-Headers': 'Content-Type, X-Unisono-Token',
	});
	res.end(data);
}

function sendHtml(res: http.ServerResponse, html: string): void {
	res.writeHead(200, {
		'Content-Type': 'text/html; charset=utf-8',
		'Cache-Control': 'no-cache',
	});
	res.end(html);
}

function renderMobileRemoteHtml(): string {
	return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover" />
<meta name="theme-color" content="#0d0b18" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<title>Unisono Remote</title>
<style>
  :root { --accent: #a855f7; --bg: #0c0b14; --card: rgba(20,18,32,0.82); --border: rgba(255,255,255,0.12); --text: #f8f7fc; --muted: rgba(248,247,252,0.62); }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html, body { margin: 0; padding: 0; min-height: 100dvh; background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; overflow-x: hidden; }
  .backdrop { position: fixed; inset: -40px; background-size: cover; background-position: center; filter: blur(42px) brightness(0.32) saturate(1.4); transform: scale(1.1); z-index: 0; transition: background-image .5s ease; }
  .wrap { position: relative; z-index: 1; max-width: 440px; margin: 0 auto; padding: 18px 18px 34px; display: flex; flex-direction: column; gap: 16px; min-height: 100dvh; }
  .topbar { display: flex; align-items: center; justify-content: space-between; }
  .brand { font-size: 13px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #d8b4fe; display: flex; align-items: center; gap: 8px; }
  .dot { width: 8px; height: 8px; border-radius: 99px; background: #34d399; box-shadow: 0 0 10px #34d399; }
  .dot.off { background: #f87171; box-shadow: none; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 26px; backdrop-filter: blur(22px); -webkit-backdrop-filter: blur(22px); padding: 18px; box-shadow: 0 20px 50px rgba(0,0,0,0.45); }
  .cover-box { width: 100%; aspect-ratio: 1 / 1; border-radius: 20px; overflow: hidden; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1); display: flex; align-items: center; justify-content: center; margin-bottom: 16px; }
  .cover-box img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .cover-fallback { font-size: 54px; opacity: 0.35; }
  .meta { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .titles { min-width: 0; flex: 1; }
  .title { font-size: 20px; font-weight: 750; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .artist { font-size: 14px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
  .icon-btn { border: 0; background: rgba(255,255,255,0.08); color: var(--text); width: 42px; height: 42px; border-radius: 99px; display: inline-flex; align-items: center; justify-content: center; font-size: 18px; cursor: pointer; transition: transform .12s, background .15s; }
  .icon-btn:active { transform: scale(0.92); }
  .icon-btn.active { background: rgba(168,85,247,0.28); color: #e9d5ff; }
  .progress-wrap { margin-top: 16px; }
  input[type=range] { width: 100%; accent-color: var(--accent); height: 6px; cursor: pointer; }
  .times { display: flex; justify-content: space-between; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; margin-top: 4px; }
  .controls { display: flex; align-items: center; justify-content: space-between; margin-top: 16px; padding: 0 4px; }
  .play-btn { width: 64px; height: 64px; border-radius: 99px; border: 0; background: var(--accent); color: #fff; font-size: 26px; display: inline-flex; align-items: center; justify-content: center; box-shadow: 0 10px 28px rgba(168,85,247,0.48); cursor: pointer; transition: transform .12s; }
  .play-btn:active { transform: scale(0.93); }
  .vol-row { display: flex; align-items: center; gap: 10px; margin-top: 14px; padding-top: 14px; border-top: 1px solid rgba(255,255,255,0.08); font-size: 13px; color: var(--muted); }
  .queue-title { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); margin: 0 0 10px; }
  .queue-list { display: flex; flex-direction: column; gap: 6px; max-height: 280px; overflow-y: auto; }
  .q-item { display: flex; align-items: center; gap: 10px; padding: 8px; border-radius: 14px; border: 1px solid transparent; background: rgba(255,255,255,0.04); color: var(--text); text-align: left; cursor: pointer; width: 100%; }
  .q-item.cur { border-color: rgba(168,85,247,0.5); background: rgba(168,85,247,0.16); }
  .q-item img { width: 40px; height: 40px; border-radius: 10px; object-fit: cover; flex-shrink: 0; background: rgba(255,255,255,0.08); }
  .q-meta { min-width: 0; flex: 1; }
  .q-t { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .q-a { font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
</head>
<body>
<div class="backdrop" id="backdrop"></div>
<div class="wrap">
  <div class="topbar">
    <div class="brand"><span class="dot" id="dot"></span><span>Unisono Remote</span></div>
    <span id="statusText" style="font-size:11px;color:var(--muted)">Подключение...</span>
  </div>

  <div class="card">
    <div class="cover-box" id="coverBox"><span class="cover-fallback">♫</span></div>
    <div class="meta">
      <div class="titles">
        <div class="title" id="title">Нет трека</div>
        <div class="artist" id="artist">Unisono Desktop</div>
      </div>
      <button class="icon-btn" id="likeBtn" aria-label="Like">♡</button>
    </div>

    <div class="progress-wrap">
      <input type="range" id="seekBar" min="0" max="100" step="0.5" value="0" />
      <div class="times"><span id="curTime">0:00</span><span id="durTime">0:00</span></div>
    </div>

    <div class="controls">
      <button class="icon-btn" id="shuffleBtn" title="Shuffle">🔀</button>
      <button class="icon-btn" id="prevBtn" title="Prev">⏮</button>
      <button class="play-btn" id="playBtn" title="Play/Pause">▶</button>
      <button class="icon-btn" id="nextBtn" title="Next">⏭</button>
      <button class="icon-btn" id="repeatBtn" title="Repeat">🔁</button>
    </div>

    <div class="vol-row">
      <span>🔊</span>
      <input type="range" id="volBar" min="0" max="100" step="1" value="80" />
      <span id="volPct" style="width:36px;text-align:right;font-variant-numeric:tabular-nums">80%</span>
    </div>
  </div>

  <div class="card">
    <p class="queue-title">Очередь</p>
    <div class="queue-list" id="queueList">
      <div style="font-size:12px;color:var(--muted);padding:10px 0">Очередь пуста</div>
    </div>
  </div>
</div>
<script>
  const params = new URLSearchParams(location.search);
  const token = params.get('token') || '';
  let state = null;
  let draggingSeek = false;
  let draggingVol = false;

  const $ = id => document.getElementById(id);
  const fmt = s => {
    const n = Math.max(0, Math.floor(Number(s) || 0));
    return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
  };

  async function sendCmd(type, value) {
    try {
      await fetch('/api/command?token=' + encodeURIComponent(token), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Unisono-Token': token },
        body: JSON.stringify(value === undefined ? { type } : { type, value }),
      });
    } catch {}
  }

  function render(s) {
    state = s;
    $('title').textContent = s.title || 'Нет трека';
    $('artist').textContent = s.artist || 'Unisono Desktop';
    $('playBtn').textContent = s.isPlaying ? '⏸' : '▶';
    $('likeBtn').textContent = s.isFavorite ? '♥' : '♡';
    $('likeBtn').classList.toggle('active', !!s.isFavorite);
    $('shuffleBtn').classList.toggle('active', !!s.shuffle);
    $('repeatBtn').classList.toggle('active', s.repeat && s.repeat !== 'off');
    $('repeatBtn').textContent = s.repeat === 'one' ? '🔂' : '🔁';

    if (s.artwork) {
      $('backdrop').style.backgroundImage = 'url("' + s.artwork.replace(/"/g, '') + '")';
      if ($('coverBox').dataset.src !== s.artwork) {
        $('coverBox').dataset.src = s.artwork;
        $('coverBox').innerHTML = '';
        const img = document.createElement('img');
        img.src = s.artwork;
        img.referrerPolicy = 'no-referrer';
        $('coverBox').appendChild(img);
      }
    } else if ($('coverBox').dataset.src) {
      $('coverBox').dataset.src = '';
      $('coverBox').innerHTML = '<span class="cover-fallback">♫</span>';
    }

    const dur = Math.max(0, Number(s.duration) || 0);
    const cur = Math.max(0, Number(s.currentTime) || 0);
    if (!draggingSeek) {
      $('seekBar').max = String(dur || 100);
      $('seekBar').value = String(Math.min(cur, dur || 100));
      $('curTime').textContent = fmt(cur);
      $('durTime').textContent = fmt(dur);
    }

    if (!draggingVol) {
      const vp = Math.round((s.isMuted ? 0 : Number(s.volume) || 0) * 100);
      $('volBar').value = String(vp);
      $('volPct').textContent = vp + '%';
    }

    const ql = $('queueList');
    const items = Array.isArray(s.queue) ? s.queue : [];
    if (items.length === 0) {
      ql.innerHTML = '<div style="font-size:12px;color:var(--muted);padding:10px 0">Очередь пуста</div>';
    } else {
      ql.innerHTML = '';
      items.forEach(item => {
        const btn = document.createElement('button');
        btn.className = 'q-item' + (item.index === s.currentIndex ? ' cur' : '');
        btn.onclick = () => sendCmd('play-queue-index', item.index);
        if (item.artwork) {
          const im = document.createElement('img');
          im.src = item.artwork;
          im.referrerPolicy = 'no-referrer';
          btn.appendChild(im);
        }
        const meta = document.createElement('div');
        meta.className = 'q-meta';
        const t = document.createElement('div');
        t.className = 'q-t';
        t.textContent = item.title;
        const a = document.createElement('div');
        a.className = 'q-a';
        a.textContent = item.artist;
        meta.appendChild(t);
        meta.appendChild(a);
        btn.appendChild(meta);
        ql.appendChild(btn);
      });
    }
  }

  $('playBtn').onclick = () => sendCmd('play-pause');
  $('prevBtn').onclick = () => sendCmd('prev');
  $('nextBtn').onclick = () => sendCmd('next');
  $('likeBtn').onclick = () => sendCmd('toggle-like');
  $('shuffleBtn').onclick = () => sendCmd('toggle-shuffle');
  $('repeatBtn').onclick = () => sendCmd('cycle-repeat');

  $('seekBar').oninput = e => { draggingSeek = true; $('curTime').textContent = fmt(e.target.value); };
  $('seekBar').onchange = e => { draggingSeek = false; sendCmd('seek', Number(e.target.value)); };
  $('volBar').oninput = e => { draggingVol = true; $('volPct').textContent = e.target.value + '%'; };
  $('volBar').onchange = e => { draggingVol = false; sendCmd('volume', Number(e.target.value) / 100); };

  function connect() {
    const es = new EventSource('/events?token=' + encodeURIComponent(token));
    es.onopen = () => { $('dot').classList.remove('off'); $('statusText').textContent = 'Онлайн'; };
    es.onmessage = ev => { try { render(JSON.parse(ev.data)); } catch {} };
    es.onerror = () => { $('dot').classList.add('off'); $('statusText').textContent = 'Переподключение...'; };
  }

  fetch('/api/status?token=' + encodeURIComponent(token)).then(r => r.json()).then(render).catch(() => {});
  connect();
</script>
</body>
</html>`;
}

function renderObsWidgetHtml(): string {
	return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Unisono OBS Widget</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: transparent !important; overflow: hidden; font-family: "Segoe UI", -apple-system, sans-serif; color: #fff; }
  .stage { padding: 14px; }
  .widget {
    width: 440px; max-width: calc(100vw - 28px);
    display: flex; align-items: center; gap: 14px; padding: 12px 16px;
    border-radius: 22px; position: relative; overflow: hidden;
    background: rgba(14, 13, 24, 0.84);
    border: 1px solid rgba(255,255,255,0.14);
    backdrop-filter: blur(18px);
    box-shadow: 0 14px 40px rgba(0,0,0,0.45);
    transition: opacity .35s ease, transform .35s ease;
  }
  .widget.hidden { opacity: 0; transform: translateY(12px) scale(0.97); }
  .widget.neon { background: linear-gradient(135deg, rgba(20,10,44,0.9), rgba(10,22,42,0.9)); border-color: rgba(232,121,249,0.55); box-shadow: 0 0 28px rgba(168,85,247,0.4); }
  .widget.minimal { background: rgba(12,12,16,0.65); border-color: rgba(255,255,255,0.08); border-radius: 14px; box-shadow: none; }
  .cover { width: 64px; height: 64px; border-radius: 14px; overflow: hidden; flex-shrink: 0; background: rgba(255,255,255,0.08); position: relative; }
  .cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .widget.vinyl .cover { border-radius: 999px; border: 3px solid rgba(255,255,255,0.2); }
  .widget.vinyl.playing .cover img { animation: spin 10s linear infinite; }
  @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
  .info { min-width: 0; flex: 1; }
  .badge { font-size: 10px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: #c084fc; margin-bottom: 2px; }
  .title { font-size: 16px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .artist { font-size: 13px; color: rgba(255,255,255,0.72); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 1px; }
  .bar-bg { margin-top: 8px; height: 4px; border-radius: 99px; background: rgba(255,255,255,0.14); overflow: hidden; }
  .bar-fill { height: 100%; width: 0%; background: linear-gradient(90deg, #a855f7, #ec4899); border-radius: 99px; transition: width .3s linear; }
  .eq { display: flex; align-items: flex-end; gap: 3px; height: 22px; flex-shrink: 0; }
  .eq span { width: 3.5px; border-radius: 99px; background: #c084fc; height: 6px; transition: height .2s; }
  .widget.playing .eq span:nth-child(1) { animation: eq1 .7s ease-in-out infinite alternate; }
  .widget.playing .eq span:nth-child(2) { animation: eq2 .55s ease-in-out infinite alternate; }
  .widget.playing .eq span:nth-child(3) { animation: eq3 .8s ease-in-out infinite alternate; }
  @keyframes eq1 { from { height: 5px; } to { height: 18px; } }
  @keyframes eq2 { from { height: 8px; } to { height: 22px; } }
  @keyframes eq3 { from { height: 4px; } to { height: 14px; } }
</style>
</head>
<body>
<div class="stage">
  <div class="widget" id="widget">
    <div class="cover" id="cover"></div>
    <div class="info">
      <div class="badge">UNISONO</div>
      <div class="title" id="title">Ожидание трека...</div>
      <div class="artist" id="artist">Unisono Desktop</div>
      <div class="bar-bg"><div class="bar-fill" id="fill"></div></div>
    </div>
    <div class="eq"><span></span><span></span><span></span></div>
  </div>
</div>
<script>
  const p = new URLSearchParams(location.search);
  const style = p.get('style') || 'glass';
  const hideOnPause = p.get('hideOnPause') === '1';
  const token = p.get('token') || '';
  const w = document.getElementById('widget');
  if (style === 'vinyl' || style === 'neon' || style === 'minimal') w.classList.add(style);

  function render(s) {
    document.getElementById('title').textContent = s.title || 'Нет трека';
    document.getElementById('artist').textContent = s.artist || 'Unisono Desktop';
    w.classList.toggle('playing', !!s.isPlaying);
    w.classList.toggle('hidden', hideOnPause && !s.isPlaying);
    const pct = s.duration > 0 ? Math.max(0, Math.min(100, (s.currentTime / s.duration) * 100)) : 0;
    document.getElementById('fill').style.width = pct.toFixed(1) + '%';
    const c = document.getElementById('cover');
    if (s.artwork && c.dataset.src !== s.artwork) {
      c.dataset.src = s.artwork;
      c.innerHTML = '';
      const img = document.createElement('img');
      img.src = s.artwork;
      img.referrerPolicy = 'no-referrer';
      c.appendChild(img);
    }
  }

  const es = new EventSource('/events?token=' + encodeURIComponent(token));
  es.onmessage = ev => { try { render(JSON.parse(ev.data)); } catch {} };
  fetch('/api/status?token=' + encodeURIComponent(token)).then(r => r.json()).then(render).catch(() => {});
</script>
</body>
</html>`;
}

function handleRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
	if (req.method === 'OPTIONS') {
		res.writeHead(204, {
			'Access-Control-Allow-Origin': '*',
			'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
			'Access-Control-Allow-Headers': 'Content-Type, X-Unisono-Token',
		});
		res.end();
		return;
	}

	let parsedUrl: URL;
	try {
		parsedUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
	} catch {
		sendJson(res, 400, { ok: false, error: 'Bad URL' });
		return;
	}

	const pathname = parsedUrl.pathname;

	// Mobile Remote UI
	if (pathname === '/' || pathname === '/remote') {
		sendHtml(res, renderMobileRemoteHtml());
		return;
	}

	// Transparent OBS Browser Source Widget
	if (pathname === '/obs') {
		sendHtml(res, renderObsWidgetHtml());
		return;
	}

	// Live SSE stream (public read-only for OBS & Remote UI)
	if (pathname === '/events') {
		res.writeHead(200, {
			'Content-Type': 'text/event-stream; charset=utf-8',
			'Cache-Control': 'no-cache',
			Connection: 'keep-alive',
			'Access-Control-Allow-Origin': '*',
		});
		res.write(`data: ${JSON.stringify(latestState)}\n\n`);
		sseClients.add(res);
		req.on('close', () => {
			sseClients.delete(res);
		});
		return;
	}

	// REST API: read status
	if (pathname === '/api/status' && req.method === 'GET') {
		sendJson(res, 200, latestState);
		return;
	}

	// REST API: simple GET command shortcut for Stream Deck / Smart Home (/api/cmd/play-pause?token=...)
	if (pathname.startsWith('/api/cmd/') && (req.method === 'GET' || req.method === 'POST')) {
		if (!isAuthorized(req, parsedUrl)) {
			sendJson(res, 401, { ok: false, error: 'Unauthorized: invalid token' });
			return;
		}
		const rawType = pathname.slice('/api/cmd/'.length) as RemoteCommand['type'];
		if (!ALLOWED_COMMANDS.has(rawType)) {
			sendJson(res, 400, { ok: false, error: `Unknown command: ${rawType}` });
			return;
		}
		const valStr = parsedUrl.searchParams.get('value');
		const value = valStr !== null && valStr !== '' ? Number(valStr) : undefined;
		commandHandler?.({
			type: rawType,
			value: typeof value === 'number' && Number.isFinite(value) ? value : undefined,
		});
		sendJson(res, 200, { ok: true, command: rawType });
		return;
	}

	// REST API: POST JSON command
	if (pathname === '/api/command' && req.method === 'POST') {
		if (!isAuthorized(req, parsedUrl)) {
			sendJson(res, 401, { ok: false, error: 'Unauthorized: invalid token' });
			return;
		}
		let body = '';
		req.on('data', chunk => {
			body += String(chunk);
			if (body.length > 4096) req.destroy();
		});
		req.on('end', () => {
			try {
				const parsed = JSON.parse(body || '{}') as Partial<RemoteCommand>;
				if (!parsed.type || !ALLOWED_COMMANDS.has(parsed.type)) {
					sendJson(res, 400, { ok: false, error: 'Invalid command type' });
					return;
				}
				const value =
					typeof parsed.value === 'number' && Number.isFinite(parsed.value)
						? parsed.value
						: undefined;
				commandHandler?.({ type: parsed.type, value });
				sendJson(res, 200, { ok: true });
			} catch {
				sendJson(res, 400, { ok: false, error: 'Invalid JSON payload' });
			}
		});
		return;
	}

	sendJson(res, 404, { ok: false, error: 'Not found' });
}

export function setRemoteCommandHandler(cb: (cmd: RemoteCommand) => void): void {
	commandHandler = cb;
}

export function updateRemotePlayerState(next: RemotePlayerState): void {
	latestState = { ...next, updatedAt: Date.now() };
	if (sseClients.size === 0) return;
	const payload = `data: ${JSON.stringify(latestState)}\n\n`;
	for (const client of sseClients) {
		if (client.writableEnded || client.destroyed) {
			sseClients.delete(client);
			continue;
		}
		try {
			client.write(payload);
		} catch {
			sseClients.delete(client);
		}
	}
}

export function getRemoteServerInfo(): RemoteServerInfo {
	const lanIp = detectLanIp();
	const port = activePort;
	const baseLan = `http://${lanIp}:${port}`;
	const baseLocal = `http://127.0.0.1:${port}`;
	return {
		running: isRunning,
		port,
		lanIp,
		lanUrl: `${baseLan}/?token=${sessionToken}`,
		localUrl: `${baseLocal}/?token=${sessionToken}`,
		obsUrl: `${baseLocal}/obs`,
		apiUrl: `${baseLocal}/api`,
		token: sessionToken,
		clientsCount: sseClients.size,
	};
}

export function regenerateRemoteToken(): RemoteServerInfo {
	sessionToken = crypto.randomBytes(3).toString('hex').toUpperCase();
	return getRemoteServerInfo();
}

export function startRemoteServer(): Promise<RemoteServerInfo> {
	return new Promise((resolve, reject) => {
		if (isRunning && server) {
			resolve(getRemoteServerInfo());
			return;
		}

		const tryListen = (port: number, retries: number): void => {
			const srv = http.createServer(handleRequest);
			srv.on('error', (err: Error & { code?: string }) => {
				if (err.code === 'EADDRINUSE' && retries > 0) {
					tryListen(port + 1, retries - 1);
					return;
				}
				reject(err);
			});
			srv.listen(port, '0.0.0.0', () => {
				server = srv;
				activePort = (srv.address() as AddressInfo).port;
				isRunning = true;
				console.log(`[Remote] Unisono Remote / OBS / API server listening on :${activePort}`);
				resolve(getRemoteServerInfo());
			});
		};

		tryListen(DEFAULT_PORT, 5);
	});
}

export function stopRemoteServer(): RemoteServerInfo {
	for (const client of sseClients) {
		try {
			client.end();
		} catch {
			// Ignore
		}
	}
	sseClients.clear();
	if (server) {
		server.close();
		server = null;
	}
	isRunning = false;
	return getRemoteServerInfo();
}
