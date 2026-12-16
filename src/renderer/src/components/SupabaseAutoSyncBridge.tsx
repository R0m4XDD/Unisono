import { useEffect } from 'react';
import {
	getCurrentSupabaseUser,
	isAutoSyncEnabled,
	pullLibraryFromCloud,
	pushLibraryToCloud,
} from '../lib/supabase';
import { useFollowedArtistsStore } from '../store/followedArtistsStore';
import { useListeningStatsStore } from '../store/listeningStatsStore';
import { useAudioStudioStore } from '../store/audioStudioStore';
import { usePetStore } from '../store/petStore';

const PUSH_DEBOUNCE_MS = 4500;
const STARTUP_PULL_DELAY_MS = 2000;

export function SupabaseAutoSyncBridge(): null {
	useEffect(() => {
		let cancelled = false;
		let pushTimer: number | null = null;
		let inFlight = false;
		let pendingPush = false;
		let muteStoreWatchers = false;

		const runPush = async () => {
			if (cancelled || !isAutoSyncEnabled()) return;
			if (inFlight) {
				pendingPush = true;
				return;
			}
			inFlight = true;
			try {
				const user = await getCurrentSupabaseUser();
				if (!user || cancelled) return;
				const res = await pushLibraryToCloud();
				console.log(
					`[SupabaseAutoSync] Pushed full account (${res.favoritesCount} favs, ${res.playlistsCount} playlists, ${res.followedCount} followed, ${res.eventsCount} plays)`
				);
			} catch (err) {
				console.warn('[SupabaseAutoSync] Auto-push failed:', err);
			} finally {
				inFlight = false;
				if (pendingPush && !cancelled) {
					pendingPush = false;
					void runPush();
				}
			}
		};

		const schedulePush = () => {
			if (!isAutoSyncEnabled() || muteStoreWatchers) return;
			if (pushTimer !== null) {
				window.clearTimeout(pushTimer);
			}
			pushTimer = window.setTimeout(() => {
				pushTimer = null;
				void runPush();
			}, PUSH_DEBOUNCE_MS);
		};

		const runStartupPull = async () => {
			if (cancelled || !isAutoSyncEnabled()) return;
			inFlight = true;
			muteStoreWatchers = true;
			try {
				const user = await getCurrentSupabaseUser();
				if (!user || cancelled) return;
				const res = await pullLibraryFromCloud();
				console.log(
					`[SupabaseAutoSync] Startup pull (${res.favoritesCount} favs, ${res.playlistsCount} playlists, ${res.followedCount} followed, ${res.eventsCount} plays)`
				);
			} catch (err) {
				console.warn('[SupabaseAutoSync] Startup pull failed:', err);
			} finally {
				muteStoreWatchers = false;
				inFlight = false;
				if (pendingPush && !cancelled) {
					pendingPush = false;
					void runPush();
				}
			}
		};

		const startupTimer = window.setTimeout(() => {
			void runStartupPull();
		}, STARTUP_PULL_DELAY_MS);

		window.addEventListener('unisono:library:mutated', schedulePush);

		// Watch full account stores (streaks/plays, followed artists, bookmarks, pet profile)
		let prevEventsCount = useListeningStatsStore.getState().events.length;
		const unsubStats = useListeningStatsStore.subscribe(st => {
			if (st.events.length !== prevEventsCount) {
				prevEventsCount = st.events.length;
				schedulePush();
			}
		});

		let prevFollowedRef = useFollowedArtistsStore.getState().artists;
		const unsubFollowed = useFollowedArtistsStore.subscribe(st => {
			if (st.artists !== prevFollowedRef) {
				prevFollowedRef = st.artists;
				schedulePush();
			}
		});

		let prevBookmarksRef = useAudioStudioStore.getState().bookmarksByTrack;
		const unsubBookmarks = useAudioStudioStore.subscribe(st => {
			if (st.bookmarksByTrack !== prevBookmarksRef) {
				prevBookmarksRef = st.bookmarksByTrack;
				schedulePush();
			}
		});

		let prevPetSig = `${usePetStore.getState().selectedSpecies}:${usePetStore.getState().accessory}`;
		const unsubPet = usePetStore.subscribe(st => {
			const sig = `${st.selectedSpecies}:${st.accessory}`;
			if (sig !== prevPetSig) {
				prevPetSig = sig;
				schedulePush();
			}
		});

		return () => {
			cancelled = true;
			window.clearTimeout(startupTimer);
			if (pushTimer !== null) {
				window.clearTimeout(pushTimer);
			}
			window.removeEventListener('unisono:library:mutated', schedulePush);
			unsubStats();
			unsubFollowed();
			unsubBookmarks();
			unsubPet();
		};
	}, []);

	return null;
}
