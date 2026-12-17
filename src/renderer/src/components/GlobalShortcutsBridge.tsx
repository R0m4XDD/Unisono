import { useEffect } from 'react';
import usePlayerStore from '../store/playerStore';
import { useAudioStudioStore } from '../store/audioStudioStore';
import { unisono, type ShortcutAction } from '../unisono';
import type { UnifiedTrack } from '@shared/types';

function toProviderId(id?: string): UnifiedTrack['providerId'] {
	if (id === 'ytmusic' || id === 'deezer' || id === 'soundcloud' || id === 'local') {
		return id;
	}
	return 'ytmusic';
}

export function GlobalShortcutsBridge(): null {
	useEffect(() => {
		const handleAction = async (action: ShortcutAction): Promise<void> => {
			const state = usePlayerStore.getState();

			if (action === 'play-pause') {
				const willPlay = !state.isPlaying;
				await state.togglePlay();
				const track = usePlayerStore.getState().currentTrack;
				unisono.hud.show({
					kind: willPlay ? 'play' : 'pause',
					label: willPlay ? 'Воспроизведение' : 'Пауза',
					title: track?.title,
					artist: track?.artist,
					artwork: track?.artwork,
				});
				return;
			}

			if (action === 'next') {
				await state.nextTrack('manual');
				const track = usePlayerStore.getState().currentTrack;
				unisono.hud.show({
					kind: 'next',
					label: 'Следующий трек',
					title: track?.title,
					artist: track?.artist,
					artwork: track?.artwork,
				});
				return;
			}

			if (action === 'prev') {
				await state.prevTrack();
				const track = usePlayerStore.getState().currentTrack;
				unisono.hud.show({
					kind: 'prev',
					label: 'Предыдущий трек',
					title: track?.title,
					artist: track?.artist,
					artwork: track?.artwork,
				});
				return;
			}

			if (action === 'volume-up' || action === 'volume-down') {
				const base = state.isMuted ? 0 : state.volume;
				const step =
					Math.max(1, Math.min(100, useAudioStudioStore.getState().volumeStepPercent || 5)) / 100;
				const delta = action === 'volume-up' ? step : -step;
				const nextVol = Math.max(0, Math.min(1, Math.round((base + delta) * 100) / 100));
				state.setVolume(nextVol);
				unisono.hud.show({
					kind: 'volume',
					label: nextVol === 0 ? 'Без звука' : 'Громкость',
					volume: nextVol,
				});
				return;
			}

			if (action === 'toggle-like') {
				const track = state.currentTrack;
				if (!track) return;
				const unifiedTrack: UnifiedTrack = {
					id: track.id,
					providerId: toProviderId(track.sources?.[0]?.providerId),
					title: track.title,
					artists: [track.artist],
					album: track.album,
					duration: track.duration,
					cover: track.artwork,
					sources: track.sources || [],
				};
				try {
					const isFav = await unisono.favorites.toggle(track.id, unifiedTrack);
					if (isFav) {
						state.notifyTrackLiked(track);
					}
					window.dispatchEvent(
						new CustomEvent('unisono:favorites:changed', {
							detail: { trackId: track.id, isFavorite: isFav },
						})
					);
					unisono.hud.show({
						kind: isFav ? 'like' : 'unlike',
						label: isFav ? 'Добавлено в любимое' : 'Убрано из любимого',
						title: track.title,
						artist: track.artist,
						artwork: track.artwork,
					});
				} catch (err) {
					console.error('[GlobalShortcutsBridge] Toggle favorite failed:', err);
				}
				return;
			}

			if (action === 'toggle-mini') {
				const res = await unisono.miniPlayer.toggle();
				unisono.hud.show({
					kind: 'mini',
					label: res.open ? 'Мини-плеер открыт' : 'Мини-плеер закрыт',
				});
			}
		};

		return unisono.onShortcutCommand(action => {
			void handleAction(action);
		});
	}, []);

	return null;
}
