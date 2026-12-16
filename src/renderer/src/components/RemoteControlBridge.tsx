import { useEffect, useRef, useState } from 'react';
import usePlayerStore from '../store/playerStore';
import { unisono } from '../unisono';
import type { UnifiedTrack } from '@shared/types';

function toProviderId(id?: string): UnifiedTrack['providerId'] {
	if (id === 'ytmusic' || id === 'deezer' || id === 'soundcloud' || id === 'local') {
		return id;
	}
	return 'ytmusic';
}

export function RemoteControlBridge(): null {
	const currentTrack = usePlayerStore(s => s.currentTrack);
	const isPlaying = usePlayerStore(s => s.isPlaying);
	const currentTime = usePlayerStore(s => s.currentTime);
	const duration = usePlayerStore(s => s.duration);
	const volume = usePlayerStore(s => s.volume);
	const isMuted = usePlayerStore(s => s.isMuted);
	const shuffle = usePlayerStore(s => s.shuffle);
	const repeat = usePlayerStore(s => s.repeat);
	const queue = usePlayerStore(s => s.queue);
	const currentIndex = usePlayerStore(s => s.currentIndex);

	const [isFavorite, setIsFavorite] = useState(false);
	const lastPushAtRef = useRef(0);
	const lastKeyRef = useRef('');

	useEffect(() => {
		if (!currentTrack) {
			setIsFavorite(false);
			return;
		}
		let mounted = true;
		const syncFav = (): void => {
			unisono.favorites
				.isFavorite(currentTrack.id)
				.then(res => {
					if (mounted) setIsFavorite(res);
				})
				.catch(() => {
					if (mounted) setIsFavorite(false);
				});
		};
		syncFav();

		const onFavChanged = (e: Event): void => {
			const detail = (e as CustomEvent<{ trackId?: string; isFavorite?: boolean }>).detail;
			if (detail?.trackId === currentTrack.id && typeof detail.isFavorite === 'boolean') {
				setIsFavorite(detail.isFavorite);
			}
		};
		window.addEventListener('unisono:favorites:changed', onFavChanged);
		return () => {
			mounted = false;
			window.removeEventListener('unisono:favorites:changed', onFavChanged);
		};
	}, [currentTrack]);

	// Push live state to Unified Remote / OBS / API server (throttled for time ticks)
	useEffect(() => {
		const key = `${currentTrack?.id ?? 'none'}:${isPlaying ? 1 : 0}:${Math.round(volume * 100)}:${isMuted ? 1 : 0}:${isFavorite ? 1 : 0}:${shuffle ? 1 : 0}:${repeat}:${queue.length}:${currentIndex}`;
		const now = Date.now();
		if (key !== lastKeyRef.current || now - lastPushAtRef.current >= 800) {
			lastKeyRef.current = key;
			lastPushAtRef.current = now;
			const start = Math.max(0, currentIndex - 1);
			const slice = queue.slice(start, start + 20).map((t, offset) => ({
				index: start + offset,
				id: t.id,
				title: t.title,
				artist: t.artist,
				artwork: t.artwork,
				duration: t.duration,
			}));
			unisono.remote.sendState({
				title: currentTrack?.title ?? 'Ничего не играет',
				artist: currentTrack?.artist ?? 'Unisono Desktop',
				album: currentTrack?.album ?? '',
				artwork: currentTrack?.artwork ?? '',
				isPlaying,
				currentTime,
				duration: duration || currentTrack?.duration || 0,
				volume,
				isMuted,
				isFavorite,
				shuffle,
				repeat,
				queue: slice,
				currentIndex,
				updatedAt: now,
			});
		}
	}, [
		currentTrack,
		isPlaying,
		currentTime,
		duration,
		volume,
		isMuted,
		isFavorite,
		shuffle,
		repeat,
		queue,
		currentIndex,
	]);

	// Execute incoming phone remote / REST API commands
	useEffect(() => {
		return unisono.remote.onCommand(cmd => {
			const st = usePlayerStore.getState();
			switch (cmd.type) {
				case 'play-pause':
					void st.togglePlay();
					break;
				case 'play':
					if (!st.isPlaying) void st.play();
					break;
				case 'pause':
					if (st.isPlaying) st.pause();
					break;
				case 'next':
					void st.nextTrack('manual');
					break;
				case 'prev':
					void st.prevTrack();
					break;
				case 'seek':
					if (typeof cmd.value === 'number') st.seek(cmd.value);
					break;
				case 'volume':
					if (typeof cmd.value === 'number') {
						st.setVolume(Math.max(0, Math.min(1, cmd.value)));
					}
					break;
				case 'toggle-shuffle':
					st.toggleShuffle();
					break;
				case 'cycle-repeat':
					st.cycleRepeat();
					break;
				case 'play-queue-index':
					if (typeof cmd.value === 'number') void st.playQueueIndex(cmd.value);
					break;
				case 'toggle-like': {
					const tr = st.currentTrack;
					if (!tr) return;
					const unified: UnifiedTrack = {
						id: tr.id,
						providerId: toProviderId(tr.sources?.[0]?.providerId),
						title: tr.title,
						artists: [tr.artist],
						album: tr.album,
						duration: tr.duration,
						cover: tr.artwork,
						sources: tr.sources || [],
					};
					void unisono.favorites.toggle(tr.id, unified).then(added => {
						if (added) st.notifyTrackLiked(tr);
					});
					break;
				}
			}
		});
	}, []);

	return null;
}
