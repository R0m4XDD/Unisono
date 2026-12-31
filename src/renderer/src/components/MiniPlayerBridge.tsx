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

export function MiniPlayerBridge(): null {
	const currentTrack = usePlayerStore(s => s.currentTrack);
	const isPlaying = usePlayerStore(s => s.isPlaying);
	const currentTime = usePlayerStore(s => s.currentTime);
	const duration = usePlayerStore(s => s.duration);
	const togglePlay = usePlayerStore(s => s.togglePlay);
	const nextTrack = usePlayerStore(s => s.nextTrack);
	const prevTrack = usePlayerStore(s => s.prevTrack);
	const seek = usePlayerStore(s => s.seek);

	const [isFavorite, setIsFavorite] = useState(false);
	const stateRef = useRef({
		title: 'Unisono',
		artist: 'Нет активного трека',
		artwork: '',
		isPlaying: false,
		currentTime: 0,
		duration: 0,
		isFavorite: false,
	});

	useEffect(() => {
		if (!currentTrack) {
			setIsFavorite(false);
			return;
		}
		let mounted = true;
		const syncFav = () => {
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

		const onFavChanged = (e: Event) => {
			const detail = (e as CustomEvent<{ trackId?: string; isFavorite?: boolean }>).detail;
			if (detail?.trackId === currentTrack.id && typeof detail.isFavorite === 'boolean') {
				setIsFavorite(detail.isFavorite);
			}
		};
		window.addEventListener('unisono:favorites:changed', onFavChanged);
		window.addEventListener('unisono:library:synced', syncFav);
		return () => {
			mounted = false;
			window.removeEventListener('unisono:favorites:changed', onFavChanged);
			window.removeEventListener('unisono:library:synced', syncFav);
		};
	}, [currentTrack]);

	const lastSentKeyRef = useRef('');
	const lastSentTimeAtRef = useRef(0);

	useEffect(() => {
		const payload = {
			title: currentTrack?.title ?? 'Unisono',
			artist: currentTrack?.artist ?? 'Нет активного трека',
			artwork: currentTrack?.artwork ?? '',
			isPlaying,
			currentTime,
			duration: duration || currentTrack?.duration || 0,
			isFavorite,
		};
		stateRef.current = payload;
		const metaKey = `${currentTrack?.id ?? ''}|${isPlaying ? 1 : 0}|${isFavorite ? 1 : 0}|${Math.floor(payload.duration)}`;
		const now = Date.now();
		if (metaKey !== lastSentKeyRef.current || now - lastSentTimeAtRef.current >= 1000) {
			lastSentKeyRef.current = metaKey;
			lastSentTimeAtRef.current = now;
			unisono.miniPlayer.sendState(payload);
		}
	}, [currentTrack, isPlaying, currentTime, duration, isFavorite]);

	useEffect(() => {
		const unsub = unisono.miniPlayer.onCommand(cmd => {
			if (cmd.type === 'request-state') {
				unisono.miniPlayer.sendState(stateRef.current);
			} else if (cmd.type === 'play-pause') {
				void togglePlay();
			} else if (cmd.type === 'next') {
				void nextTrack('manual');
			} else if (cmd.type === 'prev') {
				void prevTrack();
			} else if (cmd.type === 'seek' && typeof cmd.value === 'number') {
				seek(cmd.value);
			} else if (cmd.type === 'toggle-like') {
				const tr = usePlayerStore.getState().currentTrack;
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
				void unisono.favorites.toggle(tr.id, unified);
			}
		});
		return () => {
			unsub();
		};
	}, [togglePlay, nextTrack, prevTrack, seek]);

	return null;
}
