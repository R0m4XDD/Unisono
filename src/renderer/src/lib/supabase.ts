import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { unisono, setLibrarySyncMuted } from '../unisono';
import type { Playlist, UnifiedTrack } from '../../../shared/types';
import { useFollowedArtistsStore } from '../store/followedArtistsStore';
import { useListeningStatsStore, type PlayEventRecord } from '../store/listeningStatsStore';
import { useAudioStudioStore, type TrackCueBookmark } from '../store/audioStudioStore';
import { usePetStore, type PetAccessory, type PetSpecies } from '../store/petStore';
import { useJamStore } from '../store/jamStore';
import { useThemeStore } from '../store/themeStore';

export const DEFAULT_SUPABASE_URL = 'https://czlzdjpcpbxpemhqypqp.supabase.co';
export const DEFAULT_SUPABASE_KEY = 'sb_publishable_tW7D5lqb4i12tW91mKo4Tw_Hi47zpwY';
const SUPA_CONFIG_KEY = 'unisono-supabase-config-v1';
const CUSTOM_LYRICS_STORAGE_KEY = 'unisono-custom-lyrics-v1';

export interface SupabaseConfig {
	url: string;
	anonKey: string;
}

export interface AccountCloudBlock {
	followedArtists?: Array<{
		name: string;
		picture?: string;
		followedAt?: number;
	}>;
	playEvents?: PlayEventRecord[];
	bookmarksByTrack?: Record<string, TrackCueBookmark[]>;
	customLyrics?: Record<string, string>;
	profile?: {
		jamNickname?: string;
		themeId?: string;
		pet?: {
			enabled?: boolean;
			selectedSpecies?: string;
			accessory?: string;
		};
	};
}

export interface LibraryCloudPayload {
	version: number;
	syncedAt: string;
	favorites: UnifiedTrack[];
	playlists: Array<{
		playlist: Playlist;
		tracks: UnifiedTrack[];
	}>;
	account?: AccountCloudBlock;
}

export interface CloudSyncSummary {
	favoritesCount: number;
	playlistsCount: number;
	followedCount: number;
	eventsCount: number;
}

export function loadSupabaseConfig(): SupabaseConfig {
	try {
		const raw = localStorage.getItem(SUPA_CONFIG_KEY);
		if (!raw) return { url: DEFAULT_SUPABASE_URL, anonKey: DEFAULT_SUPABASE_KEY };
		const parsed = JSON.parse(raw) as Partial<SupabaseConfig>;
		return {
			url: parsed.url?.trim() || DEFAULT_SUPABASE_URL,
			anonKey: parsed.anonKey?.trim() || DEFAULT_SUPABASE_KEY,
		};
	} catch {
		return { url: DEFAULT_SUPABASE_URL, anonKey: DEFAULT_SUPABASE_KEY };
	}
}

const SUPA_AUTOSYNC_KEY = 'unisono.supabase.autosync';

export function isAutoSyncEnabled(): boolean {
	try {
		const raw = localStorage.getItem(SUPA_AUTOSYNC_KEY);
		return raw === null ? true : raw === 'true';
	} catch {
		return true;
	}
}

export function setAutoSyncEnabled(enabled: boolean): void {
	try {
		localStorage.setItem(SUPA_AUTOSYNC_KEY, String(enabled));
	} catch {
		// Ignore
	}
}

export function saveSupabaseConfig(cfg: SupabaseConfig): void {
	try {
		localStorage.setItem(
			SUPA_CONFIG_KEY,
			JSON.stringify({
				url: cfg.url.trim() || DEFAULT_SUPABASE_URL,
				anonKey: cfg.anonKey.trim() || DEFAULT_SUPABASE_KEY,
			})
		);
	} catch {
		// Ignore
	}
}

interface GlobalSupabaseHolder {
	__unisonoSupabaseClient?: SupabaseClient;
	__unisonoSupabaseKey?: string;
}

const globalSupa = globalThis as unknown as GlobalSupabaseHolder;

export function getSupabaseClient(): SupabaseClient {
	const cfg = loadSupabaseConfig();
	const sig = `${cfg.url}::${cfg.anonKey}`;
	if (globalSupa.__unisonoSupabaseClient && globalSupa.__unisonoSupabaseKey === sig) {
		return globalSupa.__unisonoSupabaseClient;
	}

	const client = createClient(cfg.url, cfg.anonKey, {
		auth: {
			persistSession: true,
			autoRefreshToken: true,
			detectSessionInUrl: false,
		},
	});
	globalSupa.__unisonoSupabaseClient = client;
	globalSupa.__unisonoSupabaseKey = sig;
	return client;
}

export async function getCurrentSupabaseUser(): Promise<User | null> {
	const supabase = getSupabaseClient();
	const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
	if (sessionErr) {
		if (/refresh|invalid|token/i.test(sessionErr.message || '')) {
			await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
		}
		return null;
	}
	if (!sessionData.session) {
		return null;
	}
	return sessionData.session.user ?? null;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
	const supabase = getSupabaseClient();
	const { data, error } = await supabase.auth.signInWithPassword({ email, password });
	if (error) throw new Error(error.message);
	if (!data.user) throw new Error('Не удалось получить данные пользователя');
	return data.user;
}

export async function signUpWithEmail(
	email: string,
	password: string
): Promise<{
	user: User | null;
	needsEmailConfirm: boolean;
}> {
	const supabase = getSupabaseClient();
	const { data, error } = await supabase.auth.signUp({ email, password });
	if (error) throw new Error(error.message);
	return {
		user: data.user ?? null,
		needsEmailConfirm: !data.session,
	};
}

export async function signOutSupabase(): Promise<void> {
	const supabase = getSupabaseClient();
	const { error } = await supabase.auth.signOut();
	if (error) throw new Error(error.message);
}

function dedupeTracks(tracks: UnifiedTrack[]): UnifiedTrack[] {
	const seen = new Set<string>();
	const result: UnifiedTrack[] = [];
	for (const track of tracks) {
		if (!track?.id || seen.has(track.id)) continue;
		seen.add(track.id);
		result.push(track);
	}
	return result;
}

function readCustomLyricsMap(): Record<string, string> {
	if (typeof window === 'undefined') return {};
	try {
		const raw = localStorage.getItem(CUSTOM_LYRICS_STORAGE_KEY);
		if (!raw) return {};
		const parsed = JSON.parse(raw) as unknown;
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
		const out: Record<string, string> = {};
		for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
			if (typeof v === 'string' && v.trim()) out[k] = v;
		}
		return out;
	} catch {
		return {};
	}
}

function mergeCustomLyricsMap(remote: Record<string, string> | undefined): void {
	if (!remote || typeof window === 'undefined') return;
	try {
		const current = readCustomLyricsMap();
		let changed = false;
		for (const [k, v] of Object.entries(remote)) {
			if (typeof v === 'string' && v.trim() && !current[k]) {
				current[k] = v;
				changed = true;
			}
		}
		if (changed) {
			localStorage.setItem(CUSTOM_LYRICS_STORAGE_KEY, JSON.stringify(current));
		}
	} catch {
		// Ignore quota errors
	}
}

export async function buildLocalLibraryPayload(): Promise<LibraryCloudPayload> {
	const rawFavorites = await unisono.favorites.list();
	const favorites = dedupeTracks(rawFavorites);

	const allPlaylists = await unisono.playlists.list();
	const userPlaylists = allPlaylists.filter(p => !p.isSystem && p.id !== 'favorites');

	const byName = new Map<string, { playlist: Playlist; tracks: UnifiedTrack[] }>();
	for (const pl of userPlaylists) {
		const key = pl.name.trim().toLowerCase();
		const tracks = dedupeTracks(await unisono.playlists.getTracks(pl.id));
		const existing = byName.get(key);
		if (existing) {
			existing.tracks = dedupeTracks([...existing.tracks, ...tracks]);
		} else {
			byName.set(key, { playlist: pl, tracks });
		}
	}

	const followedArtists = useFollowedArtistsStore.getState().artists.map(a => ({
		name: a.name,
		picture: a.picture,
		followedAt: a.followedAt,
	}));
	const playEvents = useListeningStatsStore.getState().events.slice(0, 1500);
	const bookmarksByTrack = useAudioStudioStore.getState().bookmarksByTrack;
	const customLyrics = readCustomLyricsMap();
	const petState = usePetStore.getState();
	const jamNickname = useJamStore.getState().nickname;
	const themeId = useThemeStore.getState().themePreset;

	return {
		version: 2,
		syncedAt: new Date().toISOString(),
		favorites,
		playlists: Array.from(byName.values()),
		account: {
			followedArtists,
			playEvents,
			bookmarksByTrack,
			customLyrics,
			profile: {
				jamNickname,
				themeId,
				pet: {
					enabled: petState.enabled,
					selectedSpecies: petState.selectedSpecies,
					accessory: petState.accessory,
				},
			},
		},
	};
}

export async function pushLibraryToCloud(): Promise<CloudSyncSummary> {
	const supabase = getSupabaseClient();
	const { data: authData, error: authErr } = await supabase.auth.getUser();
	if (authErr || !authData.user) {
		throw new Error(
			'\u0421\u043d\u0430\u0447\u0430\u043b\u0430 \u0432\u043e\u0439\u0434\u0438\u0442\u0435 \u0432 \u0430\u043a\u043a\u0430\u0443\u043d\u0442'
		);
	}

	const payload = await buildLocalLibraryPayload();
	const { error } = await supabase.from('user_library_sync').upsert(
		{
			user_id: authData.user.id,
			payload,
			updated_at: payload.syncedAt,
		},
		{ onConflict: 'user_id' }
	);

	if (error) throw new Error(error.message);
	return {
		favoritesCount: payload.favorites.length,
		playlistsCount: payload.playlists.length,
		followedCount: payload.account?.followedArtists?.length ?? 0,
		eventsCount: payload.account?.playEvents?.length ?? 0,
	};
}

export async function pullLibraryFromCloud(): Promise<CloudSyncSummary> {
	const supabase = getSupabaseClient();
	const { data: authData, error: authErr } = await supabase.auth.getUser();
	if (authErr || !authData.user) {
		throw new Error(
			'\u0421\u043d\u0430\u0447\u0430\u043b\u0430 \u0432\u043e\u0439\u0434\u0438\u0442\u0435 \u0432 \u0430\u043a\u043a\u0430\u0443\u043d\u0442'
		);
	}

	const { data, error } = await supabase
		.from('user_library_sync')
		.select('payload')
		.eq('user_id', authData.user.id)
		.maybeSingle();

	if (error) throw new Error(error.message);
	const payload = data?.payload as LibraryCloudPayload | undefined;
	if (!payload) {
		return { favoritesCount: 0, playlistsCount: 0, followedCount: 0, eventsCount: 0 };
	}

	const favs = dedupeTracks(Array.isArray(payload.favorites) ? payload.favorites : []);
	const cloudPlaylists = Array.isArray(payload.playlists) ? payload.playlists : [];
	const account = payload.account;

	setLibrarySyncMuted(true);
	try {
		for (const track of favs) {
			const already = await unisono.favorites.isFavorite(track.id);
			if (!already) {
				await unisono.favorites.toggle(track.id, track);
			}
		}

		const existingPlaylists = await unisono.playlists.list();
		const byName = new Map(existingPlaylists.map(p => [p.name.trim().toLowerCase(), p]));

		for (const entry of cloudPlaylists) {
			const rawName = entry?.playlist?.name?.trim();
			if (!rawName) continue;
			let target = byName.get(rawName.toLowerCase());
			if (!target) {
				target = await unisono.playlists.create(rawName);
				if (entry.playlist.description || entry.playlist.coverDataUrl) {
					await unisono.playlists.update(target.id, {
						description: entry.playlist.description,
						coverDataUrl: entry.playlist.coverDataUrl,
					});
				}
				byName.set(rawName.toLowerCase(), target);
			}

			const currentTracks = await unisono.playlists.getTracks(target.id);
			const existingTrackIds = new Set(currentTracks.map(t => t.id));
			const cloudTracks = dedupeTracks(Array.isArray(entry.tracks) ? entry.tracks : []);

			for (const tr of cloudTracks) {
				if (existingTrackIds.has(tr.id)) continue;
				await unisono.playlists.addTrack(target.id, tr);
				existingTrackIds.add(tr.id);
			}
		}

		if (account) {
			if (Array.isArray(account.followedArtists) && account.followedArtists.length > 0) {
				useFollowedArtistsStore.getState().mergeRemoteArtists(account.followedArtists);
			}
			if (Array.isArray(account.playEvents) && account.playEvents.length > 0) {
				useListeningStatsStore.getState().mergeRemoteEvents(account.playEvents);
			}
			if (account.bookmarksByTrack && typeof account.bookmarksByTrack === 'object') {
				useAudioStudioStore.getState().mergeRemoteBookmarks(account.bookmarksByTrack);
			}
			if (account.customLyrics && typeof account.customLyrics === 'object') {
				mergeCustomLyricsMap(account.customLyrics);
			}
			if (account.profile?.jamNickname && useJamStore.getState().nickname === 'Слушатель') {
				useJamStore.getState().setNickname(account.profile.jamNickname);
			}
			if (account.profile?.pet) {
				const validSpecies: ReadonlySet<string> = new Set([
					'uni',
					'cat',
					'amur',
					'knopa',
					'bunny',
					'dog',
					'spider',
				]);
				const validAcc: ReadonlySet<string> = new Set([
					'none',
					'shades',
					'crown',
					'halo',
					'legend',
				]);
				const pet = usePetStore.getState();
				if (
					account.profile.pet.selectedSpecies &&
					validSpecies.has(account.profile.pet.selectedSpecies)
				) {
					pet.setSpecies(account.profile.pet.selectedSpecies as PetSpecies);
				}
				if (account.profile.pet.accessory && validAcc.has(account.profile.pet.accessory)) {
					pet.setAccessory(account.profile.pet.accessory as PetAccessory);
				}
			}
		}
	} finally {
		setLibrarySyncMuted(false);
	}

	if (typeof window !== 'undefined') {
		window.dispatchEvent(new CustomEvent('unisono:library:synced'));
	}

	return {
		favoritesCount: favs.length,
		playlistsCount: cloudPlaylists.length,
		followedCount: account?.followedArtists?.length ?? 0,
		eventsCount: account?.playEvents?.length ?? 0,
	};
}
