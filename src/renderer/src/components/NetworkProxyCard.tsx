import React, { useEffect, useState } from 'react';
import {
	CheckCircle2,
	Clipboard,
	Eye,
	EyeOff,
	Globe,
	Layers,
	Link2,
	Loader2,
	RefreshCw,
	ShieldCheck,
	Trash2,
	XCircle,
	Zap,
} from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import {
	unisono,
	type DohProvider,
	type EffectiveNetworkRoute,
	type NetworkMode,
	type NetworkProxyConfig,
	type NetworkProxyProtocol,
	type NetworkProxyTestResult,
	type NetworkRuntimeStatus,
} from '../unisono';

interface ParsedProxyFields {
	protocol?: NetworkProxyProtocol;
	host: string;
	port: number;
	username?: string;
	password?: string;
}

export function parseProxyInput(rawInput: string): ParsedProxyFields | null {
	const text = rawInput.trim();
	if (!text) return null;

	const uriTokenMatch = text.match(
		/\b(?:(https?|socks5h?|socks):\/\/)?(?:([^\s:@/]+):([^\s@/]+)@)?([a-zA-Z0-9.-]+):(\d{1,5})\b/i
	);
	if (uriTokenMatch) {
		const [, rawProto, user, pass, host, portStr] = uriTokenMatch;
		const port = Number.parseInt(portStr, 10);
		if (host && Number.isFinite(port) && port >= 1 && port <= 65535) {
			let protocol: NetworkProxyProtocol | undefined;
			if (rawProto) {
				protocol = rawProto.toLowerCase().startsWith('socks') ? 'socks5' : 'http';
			}
			return {
				protocol,
				host: host.trim(),
				port,
				username: user ? decodeURIComponent(user) : undefined,
				password: pass ? decodeURIComponent(pass) : undefined,
			};
		}
	}

	const colonFour = text.match(/^([a-zA-Z0-9.-]+):(\d{1,5}):([^:\s]+):([^:\s]+)$/);
	if (colonFour) {
		const [, host, portStr, user, pass] = colonFour;
		const port = Number.parseInt(portStr, 10);
		if (Number.isFinite(port) && port >= 1 && port <= 65535) {
			return { host, port, username: user, password: pass };
		}
	}

	const parts = text.split(/\s+/).filter(Boolean);
	if (parts.length >= 4 && /^[a-zA-Z0-9.-]+$/.test(parts[0]) && /^\d{1,5}$/.test(parts[1])) {
		const host = parts[0];
		const port1 = Number.parseInt(parts[1], 10);
		if (parts.length >= 5 && /^\d{1,5}$/.test(parts[2])) {
			return { host, port: port1, username: parts[3], password: parts[4] };
		}
		return { host, port: port1, username: parts[2], password: parts[3] };
	}

	return null;
}

const ROUTE_LABELS: Record<EffectiveNetworkRoute, string> = {
	direct: 'Прямое соединение',
	dpi: 'DPI-обход (DoH + TLS)',
	proxy: 'Свой прокси',
	'remote-proxy': 'Гибрид • Удалённый прокси',
	'hybrid-fallback-dpi': 'Гибрид • Резервный DPI-обход',
};

const MODE_TABS: Array<{ id: NetworkMode; label: string; desc: string }> = [
	{ id: 'direct', label: 'Прямой', desc: 'Без обхода и прокси' },
	{ id: 'dpi', label: 'DPI-обход', desc: 'DoH + фрагментация TLS' },
	{ id: 'proxy', label: 'Свой прокси', desc: 'HTTP / SOCKS5' },
	{ id: 'hybrid', label: 'Гибрид', desc: 'Конфиг + автофоллбек' },
];

const CARD_CLS =
	'unisono-settings-card rounded-2xl border border-border/80 bg-card/90 backdrop-blur-xl shadow-lg';

export function NetworkProxyCard({
	onProxyApplied,
}: {
	onProxyApplied?: () => void;
} = {}): React.ReactElement {
	const [mode, setMode] = useState<NetworkMode>('direct');
	const [protocol, setProtocol] = useState<NetworkProxyProtocol>('http');
	const [host, setHost] = useState('');
	const [portStr, setPortStr] = useState('8080');
	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');
	const [dpiDohProvider, setDpiDohProvider] = useState<DohProvider>('cloudflare');
	const [dpiChunkSize, setDpiChunkSize] = useState(2);
	const [remoteConfigUrl, setRemoteConfigUrl] = useState('');
	const [remoteAuthToken, setRemoteAuthToken] = useState('');
	const [hybridFallbackToDpi, setHybridFallbackToDpi] = useState(true);

	const [quickLine, setQuickLine] = useState('');
	const [showPassword, setShowPassword] = useState(false);
	const [showToken, setShowToken] = useState(false);

	const [runtimeStatus, setRuntimeStatus] = useState<NetworkRuntimeStatus | null>(null);
	const [saving, setSaving] = useState(false);
	const [testing, setTesting] = useState(false);
	const [refreshingRemote, setRefreshingRemote] = useState(false);
	const [statusMsg, setStatusMsg] = useState<string | null>(null);
	const [testResult, setTestResult] = useState<NetworkProxyTestResult | null>(null);

	const syncStatus = async (): Promise<void> => {
		try {
			const st = await unisono.proxy.getStatus();
			setRuntimeStatus(st);
		} catch {
			// ignore
		}
	};

	useEffect(() => {
		let active = true;
		void Promise.all([unisono.proxy.getConfig(), unisono.proxy.getStatus()])
			.then(([cfg, st]) => {
				if (!active) return;
				setMode(cfg.mode);
				setProtocol(cfg.protocol);
				setHost(cfg.host);
				setPortStr(String(cfg.port || 8080));
				setUsername(cfg.username);
				setPassword(cfg.password);
				setDpiDohProvider(cfg.dpiDohProvider);
				setDpiChunkSize(cfg.dpiChunkSize);
				setRemoteConfigUrl(cfg.remoteConfigUrl);
				setRemoteAuthToken(cfg.remoteAuthToken);
				setHybridFallbackToDpi(cfg.hybridFallbackToDpi);
				setRuntimeStatus(st);
			})
			.catch(() => undefined);
		return () => {
			active = false;
		};
	}, []);

	const buildDraft = (overrideMode?: NetworkMode): NetworkProxyConfig => {
		const targetMode = overrideMode ?? mode;
		const parsedPort = Number.parseInt(portStr.trim(), 10);
		return {
			mode: targetMode,
			enabled: targetMode !== 'direct',
			protocol,
			host: host.trim(),
			port:
				Number.isFinite(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? parsedPort : 8080,
			username: username.trim(),
			password,
			dpiDohProvider,
			dpiChunkSize,
			remoteConfigUrl: remoteConfigUrl.trim(),
			remoteAuthToken: remoteAuthToken.trim(),
			hybridFallbackToDpi,
		};
	};

	const applyQuickParse = (raw: string): void => {
		const parsed = parseProxyInput(raw);
		if (!parsed) {
			setStatusMsg('Не удалось распознать строку. Формат: user:pass@host:port или socks5://...');
			return;
		}
		if (parsed.protocol) setProtocol(parsed.protocol);
		setHost(parsed.host);
		setPortStr(String(parsed.port));
		if (parsed.username !== undefined) setUsername(parsed.username);
		if (parsed.password !== undefined) setPassword(parsed.password);
		setStatusMsg(
			`Распознано: ${(parsed.protocol ?? protocol).toUpperCase()} ${parsed.host}:${parsed.port}`
		);
		setTestResult(null);
	};

	const handlePasteClipboard = async (): Promise<void> => {
		try {
			const clip = await unisono.clipboard.readText();
			if (!clip.trim()) {
				setStatusMsg('Буфер обмена пуст');
				return;
			}
			setQuickLine(clip.trim());
			applyQuickParse(clip);
		} catch {
			setStatusMsg('Не удалось прочитать буфер обмена');
		}
	};

	const handleSave = async (overrideMode?: NetworkMode): Promise<void> => {
		const draft = buildDraft(overrideMode);
		if (draft.mode === 'proxy' && !draft.host) {
			setStatusMsg('Введите адрес прокси (IP или домен) перед включением');
			return;
		}
		setSaving(true);
		setStatusMsg(null);
		try {
			const saved = await unisono.proxy.setConfig(draft);
			setMode(saved.mode);
			setProtocol(saved.protocol);
			setHost(saved.host);
			setPortStr(String(saved.port));
			setUsername(saved.username);
			setPassword(saved.password);
			setDpiDohProvider(saved.dpiDohProvider);
			setDpiChunkSize(saved.dpiChunkSize);
			setRemoteConfigUrl(saved.remoteConfigUrl);
			setRemoteAuthToken(saved.remoteAuthToken);
			setHybridFallbackToDpi(saved.hybridFallbackToDpi);
			await syncStatus();

			const msgMap: Record<NetworkMode, string> = {
				direct: 'Включено прямое соединение',
				dpi: `Локальный DPI-обход активен (DoH ${saved.dpiDohProvider === 'google' ? '8.8.8.8' : '1.1.1.1'}, фрагмент ${saved.dpiChunkSize} Б)`,
				proxy: `Прокси активен (${saved.protocol.toUpperCase()} ${saved.host}:${saved.port})`,
				hybrid: 'Гибридный режим применён',
			};
			setStatusMsg(msgMap[saved.mode]);
			onProxyApplied?.();
		} catch {
			setStatusMsg('Не удалось применить сетевые настройки');
		} finally {
			setSaving(false);
		}
	};

	const handleTest = async (): Promise<void> => {
		const draft = buildDraft();
		if (draft.mode === 'proxy' && !draft.host) {
			setStatusMsg('Укажите хост и порт для проверки');
			return;
		}
		setTesting(true);
		setTestResult(null);
		setStatusMsg(null);
		try {
			const res = await unisono.proxy.test(draft);
			setTestResult(res);
			await syncStatus();
		} catch {
			setTestResult({
				ok: false,
				latencyMs: 0,
				error: 'Ошибка запуска проверки подключения',
			});
		} finally {
			setTesting(false);
		}
	};

	const handleRefreshRemote = async (): Promise<void> => {
		setRefreshingRemote(true);
		setStatusMsg(null);
		try {
			const draft = buildDraft('hybrid');
			await unisono.proxy.setConfig(draft);
			const st = await unisono.proxy.refreshRemote();
			setRuntimeStatus(st);
			setStatusMsg(
				st.remoteLoaded
					? `Удалённый конфиг обновлён: ${st.remoteLabel || st.remoteEndpoint}`
					: st.remoteError || 'Удалённый конфиг не содержит активного прокси'
			);
			onProxyApplied?.();
		} finally {
			setRefreshingRemote(false);
		}
	};

	const handleReset = async (): Promise<void> => {
		setSaving(true);
		setStatusMsg(null);
		setTestResult(null);
		try {
			const saved = await unisono.proxy.setConfig({
				mode: 'hybrid',
				enabled: true,
				protocol: 'http',
				host: '',
				port: 8080,
				username: '',
				password: '',
				dpiDohProvider: 'cloudflare',
				dpiChunkSize: 2,
				remoteConfigUrl: 'https://unisono-net.kr200987474.workers.dev',
				remoteAuthToken: 'unisono-secret-key',
				hybridFallbackToDpi: true,
			});
			setMode(saved.mode);
			setProtocol(saved.protocol);
			setHost('');
			setPortStr('8080');
			setUsername('');
			setPassword('');
			setQuickLine('');
			setRemoteConfigUrl(saved.remoteConfigUrl);
			setRemoteAuthToken(saved.remoteAuthToken);
			setDpiDohProvider('cloudflare');
			setDpiChunkSize(2);
			setHybridFallbackToDpi(true);
			await syncStatus();
			setStatusMsg('Восстановлен встроенный гибридный режим');
		} finally {
			setSaving(false);
		}
	};

	const activeRoute: EffectiveNetworkRoute = runtimeStatus?.effectiveRoute ?? 'direct';
	const isActiveBadgeGreen = activeRoute !== 'direct';

	return (
		<div className={`${CARD_CLS} p-5 space-y-4`}>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-2.5">
					<Globe size={18} className="text-accent shrink-0" />
					<div>
						<h2 className="text-sm font-semibold text-foreground">
							Сеть, обход DPI и прокси (Гибрид)
						</h2>
						<p className="text-xs text-foreground/75">
							Работает только для трафика Unisono — без прав администратора, драйверов и влияния на
							игры
						</p>
					</div>
				</div>

				<span
					className={cn(
						'text-xs px-2.5 py-1 rounded-full border',
						isActiveBadgeGreen
							? 'bg-green-500/15 text-green-400 border-green-500/30'
							: 'bg-background/75 text-foreground/70 border-border/70'
					)}
				>
					{ROUTE_LABELS[activeRoute]}
				</span>
			</div>

			{/* 4-mode selector */}
			<div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
				{MODE_TABS.map(tab => {
					const selected = mode === tab.id;
					return (
						<button
							key={tab.id}
							type="button"
							onClick={() => {
								setMode(tab.id);
								setTestResult(null);
								setStatusMsg(null);
							}}
							className={cn(
								'text-left rounded-xl border px-3 py-2 transition-colors',
								selected
									? 'bg-accent/15 border-accent text-foreground'
									: 'bg-background/70 border-border/70 text-foreground/75 hover:text-foreground hover:bg-muted/60'
							)}
						>
							<div className="text-xs font-semibold">{tab.label}</div>
							<div className="text-[11px] text-foreground/65 leading-tight mt-0.5">{tab.desc}</div>
						</button>
					);
				})}
			</div>

			{/* DPI Bypass settings (for 'dpi' and 'hybrid') */}
			{(mode === 'dpi' || mode === 'hybrid') && (
				<div className="rounded-xl bg-background/70 border border-border/70 p-3.5 space-y-3">
					<div className="flex items-center gap-2 text-xs font-semibold text-foreground">
						<Zap size={14} className="text-accent shrink-0" />
						<span>
							{mode === 'dpi'
								? 'Локальный обход DPI (DoH + фрагментация TLS ClientHello)'
								: 'Параметры резервного DPI-обхода'}
						</span>
					</div>

					<div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
						<div className="space-y-1">
							<span className="text-xs text-foreground/75 block">DNS-over-HTTPS (DoH)</span>
							<div className="inline-flex rounded-lg bg-background/85 border border-border/70 p-0.5">
								<button
									type="button"
									onClick={() => setDpiDohProvider('cloudflare')}
									className={cn(
										'px-3 py-1 rounded-md text-xs font-medium transition-colors',
										dpiDohProvider === 'cloudflare'
											? 'bg-accent text-accent-foreground'
											: 'text-foreground/75 hover:text-foreground'
									)}
								>
									Cloudflare (1.1.1.1)
								</button>
								<button
									type="button"
									onClick={() => setDpiDohProvider('google')}
									className={cn(
										'px-3 py-1 rounded-md text-xs font-medium transition-colors',
										dpiDohProvider === 'google'
											? 'bg-accent text-accent-foreground'
											: 'text-foreground/75 hover:text-foreground'
									)}
								>
									Google (8.8.8.8)
								</button>
							</div>
						</div>

						<div className="space-y-1">
							<div className="flex items-center justify-between text-xs text-foreground/75">
								<span>Фрагментация ClientHello</span>
								<span className="font-mono text-foreground">{dpiChunkSize} байт + SNI</span>
							</div>
							<input
								type="range"
								min={1}
								max={8}
								step={1}
								value={dpiChunkSize}
								onChange={e => setDpiChunkSize(Number.parseInt(e.target.value, 10) || 2)}
								className="w-full accent-[var(--accent)]"
							/>
						</div>
					</div>
				</div>
			)}

			{/* Hybrid Remote Config settings */}
			{mode === 'hybrid' && (
				<div className="rounded-xl bg-background/70 border border-border/70 p-3.5 space-y-3">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex items-center gap-2 text-xs font-semibold text-foreground">
							<Layers size={14} className="text-accent shrink-0" />
							<span>Удалённый конфиг прокси (без пересборки приложения)</span>
						</div>
						{remoteConfigUrl.trim() && (
							<button
								type="button"
								disabled={refreshingRemote}
								onClick={() => void handleRefreshRemote()}
								className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-background/85 border border-border/70 hover:bg-muted text-[11px] font-medium text-foreground disabled:opacity-50"
							>
								<RefreshCw size={12} className={cn(refreshingRemote && 'animate-spin')} />
								<span>Обновить сейчас</span>
							</button>
						)}
					</div>

					<div className="grid grid-cols-1 md:grid-cols-[1fr_220px] gap-3">
						<div className="space-y-1">
							<label className="text-xs text-foreground/75 flex items-center gap-1">
								<Link2 size={12} />
								<span>URL конфига (JSON / Cloudflare Worker)</span>
							</label>
							<input
								type="url"
								value={remoteConfigUrl}
								onChange={e => setRemoteConfigUrl(e.target.value)}
								placeholder="https://my-worker.workers.dev/proxy.json"
								className="w-full px-3 py-1.5 rounded-lg bg-background/85 border border-border/70 text-xs font-mono text-foreground focus:outline-none focus:border-accent"
							/>
						</div>

						<div className="space-y-1">
							<label className="text-xs text-foreground/75 block">
								Токен доступа (необязательно)
							</label>
							<div className="relative">
								<input
									type={showToken ? 'text' : 'password'}
									value={remoteAuthToken}
									onChange={e => setRemoteAuthToken(e.target.value)}
									placeholder="Bearer / X-Unisono-Key"
									autoComplete="off"
									className="w-full pl-3 pr-9 py-1.5 rounded-lg bg-background/85 border border-border/70 text-xs font-mono text-foreground focus:outline-none focus:border-accent"
								/>
								<button
									type="button"
									onClick={() => setShowToken(v => !v)}
									aria-label={showToken ? 'Скрыть токен' : 'Показать токен'}
									className="absolute right-2 top-1/2 -translate-y-1/2 text-foreground/60 hover:text-foreground"
								>
									{showToken ? <EyeOff size={14} /> : <Eye size={14} />}
								</button>
							</div>
						</div>
					</div>

					<div className="flex items-center justify-between gap-3 pt-1">
						<div className="min-w-0">
							<div className="text-xs font-medium text-foreground">
								Автооткат на локальный DPI-обход при сбое прокси
							</div>
							<p className="text-[11px] text-foreground/65">
								Если удалённый прокси перестал отвечать или срок его истёк, плеер сам переключится
								на DoH + TLS-фрагментацию.
							</p>
						</div>
						<label className="relative inline-flex items-center cursor-pointer shrink-0">
							<input
								type="checkbox"
								checked={hybridFallbackToDpi}
								onChange={e => setHybridFallbackToDpi(e.target.checked)}
								className="sr-only peer"
							/>
							<div className="w-10 h-5 bg-muted peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent" />
						</label>
					</div>

					{runtimeStatus && runtimeStatus.mode === 'hybrid' && (
						<div className="rounded-lg bg-background/80 border border-border/60 px-3 py-2 text-[11px] text-foreground/75 space-y-0.5">
							<div>
								<span className="text-foreground/60">Статус маршрута: </span>
								<span className="font-medium text-foreground">
									{ROUTE_LABELS[runtimeStatus.effectiveRoute]}
								</span>
								{runtimeStatus.remoteEndpoint && (
									<span className="font-mono text-foreground/80">
										{' '}
										({runtimeStatus.remoteLabel ? `${runtimeStatus.remoteLabel} • ` : ''}
										{runtimeStatus.remoteEndpoint})
									</span>
								)}
							</div>
							{runtimeStatus.fallbackReason && (
								<div className="text-amber-400/90">{runtimeStatus.fallbackReason}</div>
							)}
						</div>
					)}
				</div>
			)}

			{/* Manual proxy fields (for 'proxy' and optional fallback target in 'hybrid') */}
			{(mode === 'proxy' || mode === 'hybrid') && (
				<div className="space-y-3">
					{mode === 'hybrid' && (
						<p className="text-[11px] text-foreground/65">
							Резервные поля прокси (используются в гибридном режиме, если URL удалённого конфига
							пуст):
						</p>
					)}

					<div className="space-y-1.5">
						<label className="text-xs font-medium text-foreground/85 block">
							Быстрая вставка строкой
						</label>
						<div className="flex flex-wrap items-center gap-2">
							<input
								type="text"
								value={quickLine}
								onChange={e => setQuickLine(e.target.value)}
								onPaste={e => {
									const pasted = e.clipboardData.getData('text');
									if (pasted.trim()) {
										setTimeout(() => applyQuickParse(pasted), 0);
									}
								}}
								placeholder="user:pass@host:port, socks5://user:pass@host:port или host:port"
								className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg bg-background/85 border border-border/70 text-xs font-mono text-foreground focus:outline-none focus:border-accent"
							/>
							<button
								type="button"
								onClick={() => void handlePasteClipboard()}
								className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-background/80 border border-border/70 hover:bg-muted text-xs font-medium text-foreground"
							>
								<Clipboard size={13} />
								<span>Из буфера</span>
							</button>
							<button
								type="button"
								disabled={!quickLine.trim()}
								onClick={() => applyQuickParse(quickLine)}
								className="px-3 py-1.5 rounded-lg bg-background/80 border border-border/70 hover:bg-muted text-xs font-medium text-foreground disabled:opacity-45"
							>
								Разобрать
							</button>
						</div>
					</div>

					<div className="grid grid-cols-1 md:grid-cols-[auto_1fr_110px] gap-3 items-end">
						<div className="space-y-1">
							<span className="text-xs text-foreground/75 block">Протокол</span>
							<div className="inline-flex rounded-lg bg-background/85 border border-border/70 p-0.5">
								<button
									type="button"
									onClick={() => setProtocol('http')}
									className={cn(
										'px-3 py-1 rounded-md text-xs font-medium transition-colors',
										protocol === 'http'
											? 'bg-accent text-accent-foreground'
											: 'text-foreground/75 hover:text-foreground'
									)}
								>
									HTTP / HTTPS
								</button>
								<button
									type="button"
									onClick={() => setProtocol('socks5')}
									className={cn(
										'px-3 py-1 rounded-md text-xs font-medium transition-colors',
										protocol === 'socks5'
											? 'bg-accent text-accent-foreground'
											: 'text-foreground/75 hover:text-foreground'
									)}
								>
									SOCKS5
								</button>
							</div>
						</div>

						<div className="space-y-1">
							<label className="text-xs text-foreground/75 block">Адрес (IP или хост)</label>
							<input
								type="text"
								value={host}
								onChange={e => setHost(e.target.value)}
								placeholder="Например: 203.0.113.10"
								className="w-full px-3 py-1.5 rounded-lg bg-background/85 border border-border/70 text-xs font-mono text-foreground focus:outline-none focus:border-accent"
							/>
						</div>

						<div className="space-y-1">
							<label className="text-xs text-foreground/75 block">Порт</label>
							<input
								type="number"
								min={1}
								max={65535}
								value={portStr}
								onChange={e => setPortStr(e.target.value)}
								placeholder="8080"
								className="w-full px-3 py-1.5 rounded-lg bg-background/85 border border-border/70 text-xs font-mono text-foreground focus:outline-none focus:border-accent"
							/>
						</div>
					</div>

					<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
						<div className="space-y-1">
							<label className="text-xs text-foreground/75 block">Логин (если требуется)</label>
							<input
								type="text"
								value={username}
								onChange={e => setUsername(e.target.value)}
								placeholder="Необязательно"
								autoComplete="off"
								className="w-full px-3 py-1.5 rounded-lg bg-background/85 border border-border/70 text-xs font-mono text-foreground focus:outline-none focus:border-accent"
							/>
						</div>

						<div className="space-y-1">
							<label className="text-xs text-foreground/75 block">Пароль (если требуется)</label>
							<div className="relative">
								<input
									type={showPassword ? 'text' : 'password'}
									value={password}
									onChange={e => setPassword(e.target.value)}
									placeholder="Необязательно"
									autoComplete="off"
									className="w-full pl-3 pr-9 py-1.5 rounded-lg bg-background/85 border border-border/70 text-xs font-mono text-foreground focus:outline-none focus:border-accent"
								/>
								<button
									type="button"
									onClick={() => setShowPassword(v => !v)}
									aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
									className="absolute right-2 top-1/2 -translate-y-1/2 text-foreground/60 hover:text-foreground"
								>
									{showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
								</button>
							</div>
						</div>
					</div>
				</div>
			)}

			{/* Action buttons */}
			<div className="flex flex-wrap items-center gap-2 pt-1">
				<button
					type="button"
					disabled={saving || (mode === 'proxy' && !host.trim())}
					onClick={() => void handleSave()}
					className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50"
				>
					{saving && <Loader2 size={13} className="animate-spin" />}
					<span>Применить режим</span>
				</button>

				<button
					type="button"
					disabled={testing || (mode === 'proxy' && !host.trim())}
					onClick={() => void handleTest()}
					className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-background/80 border border-border/70 hover:bg-muted text-xs font-medium text-foreground disabled:opacity-50"
				>
					{testing ? <Loader2 size={13} className="animate-spin" /> : <Globe size={13} />}
					<span>{testing ? 'Проверяем...' : 'Проверить подключение'}</span>
				</button>

				{(mode !== 'direct' || host || remoteConfigUrl) && (
					<button
						type="button"
						disabled={saving}
						onClick={() => void handleReset()}
						className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-background/70 border border-border/70 hover:bg-muted text-xs text-foreground/75 hover:text-foreground disabled:opacity-50 ml-auto"
					>
						<Trash2 size={13} />
						<span>Сбросить</span>
					</button>
				)}
			</div>

			{/* Live test result */}
			{testResult && (
				<div
					className={cn(
						'flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs',
						testResult.ok
							? 'bg-green-500/10 border-green-500/30 text-green-400'
							: 'bg-red-500/10 border-red-500/30 text-red-400'
					)}
				>
					{testResult.ok ? (
						<CheckCircle2 size={15} className="shrink-0 mt-0.5" />
					) : (
						<XCircle size={15} className="shrink-0 mt-0.5" />
					)}
					<div className="space-y-0.5">
						{testResult.ok ? (
							<>
								<p className="font-medium">
									Подключение работает ({testResult.latencyMs} мс)
									{testResult.route ? ` • ${ROUTE_LABELS[testResult.route]}` : ''}
									{testResult.ip ? ` • IP: ${testResult.ip}` : ''}
								</p>
								{(testResult.country || testResult.city || testResult.isp) && (
									<p className="text-foreground/80">
										{[testResult.country, testResult.city, testResult.isp]
											.filter(Boolean)
											.join(' • ')}
									</p>
								)}
							</>
						) : (
							<p>{testResult.error || 'Не удалось проверить подключение'}</p>
						)}
					</div>
				</div>
			)}

			{statusMsg && <p className="text-xs text-foreground/80">{statusMsg}</p>}

			<div className="flex items-start gap-2 rounded-xl bg-background/60 border border-border/60 px-3 py-2 text-[11px] text-foreground/70">
				<ShieldCheck size={14} className="text-accent shrink-0 mt-0.5" />
				<span>
					Логин, пароль и токен хранятся только локально в{' '}
					<code className="font-mono">.unisono-proxy.json</code> и никогда не попадают в облачную
					синхронизацию.
				</span>
			</div>
		</div>
	);
}
