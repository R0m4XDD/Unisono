import { execFile } from 'child_process';

export interface GameWatcherStatus {
	enabled: boolean;
	activeGame: string | null;
	customProcesses: string[];
}

export const DEFAULT_GAME_PROCESSES = [
	'cs2.exe',
	'csgo.exe',
	'dota2.exe',
	'valorant-win64-shipping.exe',
	'valorant.exe',
	'league of legends.exe',
	'r5apex.exe',
	'fortniteclient-win64-shipping.exe',
	'overwatch.exe',
	'gta5.exe',
	'cyberpunk2077.exe',
	'eldenring.exe',
	'rustclient.exe',
	'tslgame.exe',
	'bg3.exe',
	'bg3_dx11.exe',
	'minecraft.windows.exe',
	'rocketleague.exe',
	'helldivers2.exe',
	'escapefromtarkov.exe',
	'destiny2.exe',
	'rainbow six.exe',
	'rainbowsix.exe',
	'warframe.x64.exe',
	'genshinimpact.exe',
	'starrail.exe',
	'zenlesszonezero.exe',
	'deadlock.exe',
	'osu!.exe',
	'ht-win64-shipping.exe',
	'nte.exe',
	'nte-win64-shipping.exe',
	'nevernesstoeverness.exe',
	'client-win64-shipping.exe',
	'marvel-win64-shipping.exe',
	'stalker2-win64-shipping.exe',
	'monsterhunterwilds.exe',
	'pathofexile.exe',
	'pathofexilesteam.exe',
];

let enabled = false;
let customProcesses: string[] = [];
let activeGame: string | null = null;
let pollTimer: NodeJS.Timeout | null = null;
let onChangeCallback: ((status: GameWatcherStatus) => void) | null = null;

function buildTargetSet(): Set<string> {
	const set = new Set<string>();
	for (const p of DEFAULT_GAME_PROCESSES) set.add(p.toLowerCase());
	for (const p of customProcesses) {
		const clean = p.trim().toLowerCase();
		if (clean) set.add(clean.endsWith('.exe') ? clean : `${clean}.exe`);
	}
	return set;
}

function pollRunningGames(): void {
	if (!enabled || process.platform !== 'win32') return;
	execFile('tasklist', ['/FO', 'CSV', '/NH'], { timeout: 3500 }, (err, stdout) => {
		if (err || !stdout) return;
		const targets = buildTargetSet();
		let found: string | null = null;
		const lines = stdout.split(/\r?\n/);
		for (const line of lines) {
			const match = line.match(/^"([^"]+)"/);
			if (!match?.[1]) continue;
			const proc = match[1].toLowerCase();
			if (targets.has(proc)) {
				found = match[1];
				break;
			}
		}
		if (found !== activeGame) {
			activeGame = found;
			onChangeCallback?.(getGameWatcherStatus());
		}
	});
}

export function setGameWatcherListener(cb: (status: GameWatcherStatus) => void): void {
	onChangeCallback = cb;
}

export function getGameWatcherStatus(): GameWatcherStatus {
	return {
		enabled,
		activeGame,
		customProcesses: [...customProcesses],
	};
}

export function configureGameWatcher(
	nextEnabled: boolean,
	nextCustomProcesses?: string[]
): GameWatcherStatus {
	enabled = Boolean(nextEnabled);
	if (Array.isArray(nextCustomProcesses)) {
		customProcesses = nextCustomProcesses
			.map(s => s.trim())
			.filter(Boolean)
			.slice(0, 40);
	}

	if (pollTimer) {
		clearInterval(pollTimer);
		pollTimer = null;
	}

	if (!enabled) {
		if (activeGame !== null) {
			activeGame = null;
			onChangeCallback?.(getGameWatcherStatus());
		}
		return getGameWatcherStatus();
	}

	pollRunningGames();
	pollTimer = setInterval(pollRunningGames, 8000);
	return getGameWatcherStatus();
}

export function stopGameWatcher(): void {
	if (pollTimer) {
		clearInterval(pollTimer);
		pollTimer = null;
	}
	enabled = false;
	activeGame = null;
}
