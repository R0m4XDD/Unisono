import React, { useEffect, useState } from 'react';
import {
	CheckCircle2,
	Clipboard,
	Eye,
	EyeOff,
	Globe,
	Loader2,
	ShieldCheck,
	Trash2,
	XCircle,
} from 'lucide-react';
import { cn } from '@renderer/lib/utils';
import {
	unisono,
	type NetworkProxyConfig,
	type NetworkProxyProtocol,
	type NetworkProxyTestResult,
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

	// 1. Try explicit URI or user:pass@host:port token inside text (even if pasted from a full table row)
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

	// 2. Try host:port:user:pass
	const colonFour = text.match(/^([a-zA-Z0-9.-]+):(\d{1,5}):([^:\s]+):([^:\s]+)$/);
	if (colonFour) {
		const [, host, portStr, user, pass] = colonFour;
		const port = Number.parseInt(portStr, 10);
		if (Number.isFinite(port) && port >= 1 && port <= 65535) {
			return { host, port, username: user, password: pass };
		}
	}

	// 3. Try whitespace/tab-separated columns: "IP httpPort socksPort user pass" or "IP port user pass"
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

const CARD_CLS =
	'unisono-settings-card rounded-2xl border border-border/80 bg-card/90 backdrop-blur-xl shadow-lg';

export function NetworkProxyCard({
	onProxyApplied,
}: {
	onProxyApplied?: () => void;
} = {}): React.ReactElement {
	const [enabled, setEnabled] = useState(false);
	const [protocol, setProtocol] = useState<NetworkProxyProtocol>('http');
	const [host, setHost] = useState('');
	const [portStr, setPortStr] = useState('8080');
	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');
	const [quickLine, setQuickLine] = useState('');
	const [showPassword, setShowPassword] = useState(false);

	const [saving, setSaving] = useState(false);
	const [testing, setTesting] = useState(false);
	const [statusMsg, setStatusMsg] = useState<string | null>(null);
	const [testResult, setTestResult] = useState<NetworkProxyTestResult | null>(null);

	useEffect(() => {
		let active = true;
		void unisono.proxy
			.getConfig()
			.then(cfg => {
				if (!active) return;
				setEnabled(cfg.enabled);
				setProtocol(cfg.protocol);
				setHost(cfg.host);
				setPortStr(String(cfg.port || 8080));
				setUsername(cfg.username);
				setPassword(cfg.password);
			})
			.catch(() => undefined);
		return () => {
			active = false;
		};
	}, []);

	const buildDraft = (nextEnabled = enabled): NetworkProxyConfig => {
		const parsedPort = Number.parseInt(portStr.trim(), 10);
		return {
			enabled: nextEnabled,
			protocol,
			host: host.trim(),
			port:
				Number.isFinite(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? parsedPort : 8080,
			username: username.trim(),
			password,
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

	const handleSave = async (overrideEnabled?: boolean): Promise<void> => {
		const targetEnabled = overrideEnabled ?? enabled;
		const draft = buildDraft(targetEnabled);
		if (targetEnabled && !draft.host) {
			setStatusMsg('Введите адрес прокси (IP или домен) перед включением');
			return;
		}
		setSaving(true);
		setStatusMsg(null);
		try {
			const saved = await unisono.proxy.setConfig(draft);
			setEnabled(saved.enabled);
			setProtocol(saved.protocol);
			setHost(saved.host);
			setPortStr(String(saved.port));
			setUsername(saved.username);
			setPassword(saved.password);
			setStatusMsg(
				saved.enabled
					? `Прокси включён (${saved.protocol.toUpperCase()} ${saved.host}:${saved.port})`
					: 'Прокси выключен — прямое подключение'
			);
			onProxyApplied?.();
		} catch {
			setStatusMsg('Не удалось применить настройки прокси');
		} finally {
			setSaving(false);
		}
	};

	const handleTest = async (): Promise<void> => {
		const draft = buildDraft(true);
		if (!draft.host) {
			setStatusMsg('Укажите хост и порт для проверки');
			return;
		}
		setTesting(true);
		setTestResult(null);
		setStatusMsg(null);
		try {
			const res = await unisono.proxy.test(draft);
			setTestResult(res);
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

	const handleReset = async (): Promise<void> => {
		setSaving(true);
		setStatusMsg(null);
		setTestResult(null);
		try {
			const saved = await unisono.proxy.setConfig({
				enabled: false,
				protocol: 'http',
				host: '',
				port: 8080,
				username: '',
				password: '',
			});
			setEnabled(saved.enabled);
			setProtocol(saved.protocol);
			setHost('');
			setPortStr('8080');
			setUsername('');
			setPassword('');
			setQuickLine('');
			setStatusMsg('Настройки прокси очищены');
		} finally {
			setSaving(false);
		}
	};

	return (
		<div className={`${CARD_CLS} p-5 space-y-4`}>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-2.5">
					<Globe size={18} className="text-accent shrink-0" />
					<div>
						<h2 className="text-sm font-semibold text-foreground">Сеть и прокси (HTTP / SOCKS5)</h2>
						<p className="text-xs text-foreground/75">
							Собственный прокси только для трафика Unisono — игры и система не затрагиваются
						</p>
					</div>
				</div>

				<div className="flex items-center gap-2">
					<span
						className={cn(
							'text-xs px-2.5 py-1 rounded-full border',
							enabled && host
								? 'bg-green-500/15 text-green-400 border-green-500/30'
								: 'bg-background/75 text-foreground/70 border-border/70'
						)}
					>
						{enabled && host
							? `${protocol.toUpperCase()} • ${host}:${portStr}`
							: 'Прямое соединение'}
					</span>
					<button
						type="button"
						disabled={saving}
						onClick={() => void handleSave(!enabled)}
						className={cn(
							'px-3 py-1.5 rounded-full text-xs font-medium transition-colors disabled:opacity-50',
							enabled
								? 'bg-accent text-accent-foreground'
								: 'bg-muted text-foreground/75 hover:text-foreground'
						)}
					>
						{enabled ? 'Включён' : 'Выключен'}
					</button>
				</div>
			</div>

			{/* Quick paste bar */}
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

			{/* Protocol selector + Host / Port */}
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

			{/* Auth fields */}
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

			{/* Action buttons */}
			<div className="flex flex-wrap items-center gap-2 pt-1">
				<button
					type="button"
					disabled={saving || !host.trim()}
					onClick={() => void handleSave(true)}
					className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50"
				>
					{saving && <Loader2 size={13} className="animate-spin" />}
					<span>Сохранить и включить</span>
				</button>

				<button
					type="button"
					disabled={testing || !host.trim()}
					onClick={() => void handleTest()}
					className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-background/80 border border-border/70 hover:bg-muted text-xs font-medium text-foreground disabled:opacity-50"
				>
					{testing ? <Loader2 size={13} className="animate-spin" /> : <Globe size={13} />}
					<span>{testing ? 'Проверяем...' : 'Проверить подключение'}</span>
				</button>

				{(host || enabled) && (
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
									Прокси работает ({testResult.latencyMs} мс)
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
							<p>{testResult.error || 'Не удалось подключиться через прокси'}</p>
						)}
					</div>
				</div>
			)}

			{statusMsg && <p className="text-xs text-foreground/80">{statusMsg}</p>}

			<div className="flex items-start gap-2 rounded-xl bg-background/60 border border-border/60 px-3 py-2 text-[11px] text-foreground/70">
				<ShieldCheck size={14} className="text-accent shrink-0 mt-0.5" />
				<span>
					Логин и пароль прокси сохраняются только локально на этом компьютере и никогда не
					отправляются в облачную синхронизацию.
				</span>
			</div>
		</div>
	);
}
