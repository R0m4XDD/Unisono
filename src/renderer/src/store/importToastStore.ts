import { create } from 'zustand';
import { unisono, setLibrarySyncMuted, type ImportUrlProgressEvent } from '../unisono';
import { useLibraryStore } from './libraryStore';
import usePlayerStore from './playerStore';
import type { UnifiedTrack } from '../../../shared/types';

export interface ImportToastState {
	id: string;
	visible: boolean;
	phase: 'fetching' | 'resolving' | 'saving' | 'done' | 'error';
	source: 'youtube' | 'soundcloud' | 'spotify';
	playlistName: string;
	cover?: string;
	current: number;
	total: number;
	percent: number;
	trackTitle?: string;
	playlistId?: string;
	tracksCount?: number;
	errorMessage?: string;
}

export interface PlaylistImportOutcome {
	ok: boolean;
	kind?: 'track' | 'playlist';
	playlistId?: string;
	playlistName?: string;
	tracksCount?: number;
	track?: UnifiedTrack;
	error?: string;
}

interface ImportToastStore {
	toast: ImportToastState | null;
	dismiss: () => void;
	startImport: (
		url: string,
		options?: { fallbackSource?: 'youtube' | 'soundcloud' | 'spotify'; autoNavigate?: boolean }
	) => Promise<PlaylistImportOutcome>;
}

let autoHideTimer: ReturnType<typeof setTimeout> | null = null;
let progressUnsub: (() => void) | null = null;
let dismissedId: string | null = null;

function clearAutoHide(): void {
	if (autoHideTimer) {
		clearTimeout(autoHideTimer);
		autoHideTimer = null;
	}
}

function guessSourceFromUrl(url: string): 'youtube' | 'soundcloud' | 'spotify' {
	const lower = url.toLowerCase();
	if (lower.includes('spotify.com')) return 'spotify';
	if (lower.includes('soundcloud.com')) return 'soundcloud';
	return 'youtube';
}

export const useImportToastStore = create<ImportToastStore>(set => ({
	toast: null,

	dismiss: () => {
		clearAutoHide();
		set(state => {
			if (state.toast?.id) dismissedId = state.toast.id;
			return { toast: null };
		});
	},

	startImport: async (url, options = {}) => {
		const trimmed = url.trim();
		if (!trimmed) return { ok: false, error: 'Пустая ссылка' };

		clearAutoHide();
		if (progressUnsub) {
			progressUnsub();
			progressUnsub = null;
		}

		const importId = `imp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
		dismissedId = null;
		const initialSource = options.fallbackSource ?? guessSourceFromUrl(trimmed);

		set({
			toast: {
				id: importId,
				visible: true,
				phase: 'fetching',
				source: initialSource,
				playlistName: 'Подготовка импорта',
				current: 0,
				total: 0,
				percent: 6,
			},
		});

		progressUnsub = unisono.providers.onImportProgress((ev: ImportUrlProgressEvent) => {
			if (ev.importId && ev.importId !== importId) return;
			if (dismissedId === importId) return;

			set(state => {
				if (!state.toast || state.toast.id !== importId) return state;
				const total = ev.total || state.toast.total;
				const current = ev.current ?? state.toast.current;
				// Фаза поиска/резолва занимает 10% -> 82%, сохранение в плейлист 82% -> 100%
				const pct =
					total > 0
						? Math.min(82, Math.max(10, Math.round(10 + (current / total) * 72)))
						: state.toast.percent;
				return {
					toast: {
						...state.toast,
						phase: ev.phase,
						source: ev.source || state.toast.source,
						playlistName: ev.playlistName || state.toast.playlistName,
						cover: ev.cover || state.toast.cover,
						current,
						total,
						percent: pct,
						trackTitle: ev.trackTitle || ev.message || state.toast.trackTitle,
					},
				};
			});
		});

		try {
			const res = await unisono.providers.importUrl(trimmed, importId);
			if (progressUnsub) {
				progressUnsub();
				progressUnsub = null;
			}

			if (!res || res.tracks.length === 0) {
				const errText = 'Не удалось загрузить треки. Проверь, что плейлист публичный.';
				if (dismissedId !== importId) {
					set(state =>
						state.toast?.id === importId
							? {
									toast: {
										...state.toast,
										phase: 'error',
										errorMessage: errText,
									},
								}
							: state
					);
					autoHideTimer = setTimeout(() => {
						set(s => (s.toast?.id === importId ? { toast: null } : s));
					}, 5000);
				}
				return { ok: false, error: errText };
			}

			// Одиночный трек — сразу включаем
			if (res.kind === 'track' && res.tracks.length === 1) {
				const ut = res.tracks[0];
				const artistName = ut.artists?.join(', ') || 'Неизвестный исполнитель';
				usePlayerStore.getState().playFromList(
					[
						{
							id: ut.id,
							title: ut.title,
							artist: artistName,
							album: ut.album,
							duration: ut.duration,
							artwork: ut.cover,
							url: '',
							sources: ut.sources,
						},
					],
					0
				);
				if (dismissedId !== importId) {
					set(state =>
						state.toast?.id === importId
							? {
									toast: {
										...state.toast,
										phase: 'done',
										playlistName: ut.title,
										cover: ut.cover || state.toast.cover,
										current: 1,
										total: 1,
										percent: 100,
										tracksCount: 1,
										trackTitle: artistName,
									},
								}
							: state
					);
					autoHideTimer = setTimeout(() => {
						set(s => (s.toast?.id === importId ? { toast: null } : s));
					}, 3500);
				}
				return { ok: true, kind: 'track', track: ut, tracksCount: 1, playlistName: ut.title };
			}

			// Плейлист — создаём, сохраняем обложку и по одному добавляем треки с живым прогрессом
			const playlistName = res.name?.trim() || 'Импортированный плейлист';
			const coverUrl = res.cover || res.tracks.find(t => t.cover)?.cover || null;
			const totalTracks = res.tracks.length;

			if (dismissedId !== importId) {
				set(state =>
					state.toast?.id === importId
						? {
								toast: {
									...state.toast,
									phase: 'saving',
									source: res.source,
									playlistName,
									cover: coverUrl || state.toast.cover,
									current: 0,
									total: totalTracks,
									percent: Math.max(state.toast.percent, 82),
									trackTitle: 'Сохраняем треки в плейлист...',
								},
							}
						: state
				);
			}

			let playlistId = '';
			let finalPlaylistName = playlistName;

			setLibrarySyncMuted(true);
			try {
				const playlist = await unisono.playlists.create(playlistName);
				playlistId = playlist.id;
				finalPlaylistName = playlist.name;

				if (coverUrl) {
					await unisono.playlists.update(playlist.id, { coverDataUrl: coverUrl });
				}

				const basePct = res.source === 'spotify' ? 82 : 20;
				const spanPct = 100 - basePct;

				for (let i = 0; i < totalTracks; i++) {
					const tr = res.tracks[i];
					await unisono.playlists.addTrack(playlist.id, tr);
					if (dismissedId !== importId) {
						const doneCount = i + 1;
						const pct = Math.min(99, Math.round(basePct + (doneCount / totalTracks) * spanPct));
						set(state =>
							state.toast?.id === importId
								? {
										toast: {
											...state.toast,
											phase: 'saving',
											current: doneCount,
											total: totalTracks,
											percent: pct,
											trackTitle: tr.title,
										},
									}
								: state
						);
					}
				}
			} finally {
				setLibrarySyncMuted(false);
			}

			// Мгновенно обновляем стор и все компоненты (Sidebar, HomePage, TopNavCapsule) без Ctrl+R
			await useLibraryStore.getState().loadPlaylists();
			window.dispatchEvent(new CustomEvent('unisono:library:mutated'));

			if (dismissedId !== importId) {
				set(state =>
					state.toast?.id === importId
						? {
								toast: {
									...state.toast,
									phase: 'done',
									playlistName: finalPlaylistName,
									cover: coverUrl || state.toast.cover,
									current: totalTracks,
									total: totalTracks,
									percent: 100,
									playlistId,
									tracksCount: totalTracks,
									trackTitle: undefined,
								},
							}
						: state
				);
				autoHideTimer = setTimeout(() => {
					set(s => (s.toast?.id === importId ? { toast: null } : s));
				}, 6500);
			}

			if (options.autoNavigate && playlistId) {
				window.location.hash = `#/playlist/${playlistId}`;
			}

			return {
				ok: true,
				kind: 'playlist',
				playlistId,
				playlistName: finalPlaylistName,
				tracksCount: totalTracks,
			};
		} catch (err) {
			if (progressUnsub) {
				progressUnsub();
				progressUnsub = null;
			}
			const msg = err instanceof Error ? err.message : 'Ошибка импорта ссылки';
			if (dismissedId !== importId) {
				set(state =>
					state.toast?.id === importId
						? {
								toast: {
									...state.toast,
									phase: 'error',
									errorMessage: msg,
								},
							}
						: state
				);
				autoHideTimer = setTimeout(() => {
					set(s => (s.toast?.id === importId ? { toast: null } : s));
				}, 5500);
			}
			return { ok: false, error: msg };
		}
	},
}));
