import React, { useEffect, useState, useRef, useCallback } from 'react';
import usePlayerStore from './store/playerStore';
import { useJamStore } from './store/jamStore';
import { unisono } from './unisono';
import { ThemeProvider } from './lib/theme';
import { Router } from './components/Router';
import { SearchPalette } from './components/SearchPalette';
import { DynamicThemeEngine } from './components/DynamicThemeEngine';
import { LiveWallpaper } from './components/LiveWallpaper';
import { CompanionPet } from './components/CompanionPet';
import { DiscordRpcBridge } from './components/DiscordRpcBridge';
import { SupabaseAutoSyncBridge } from './components/SupabaseAutoSyncBridge';
import { UnisonoConnectBridge } from './components/UnisonoConnectBridge';
import { MediaSessionBridge } from './components/MediaSessionBridge';
import { UpdateBanner } from './components/UpdateBanner';
import { PetCursorBridge } from './components/PetCursorBridge';
import { MiniPlayerWindow } from './components/MiniPlayerWindow';
import { MiniPlayerBridge } from './components/MiniPlayerBridge';
import { ShortcutHudWindow } from './components/ShortcutHudWindow';
import { GlobalShortcutsBridge } from './components/GlobalShortcutsBridge';
import { GameOverlayWindow } from './components/GameOverlayWindow';
import { GameOverlayBridge } from './components/GameOverlayBridge';
import { ClipboardLinkBridge } from './components/ClipboardLinkBridge';
import { RemoteControlBridge } from './components/RemoteControlBridge';
import { GameAutoRulesBridge } from './components/GameAutoRulesBridge';
import { EdgeControlsBridge } from './components/EdgeControlsBridge';
import { BpmBridge } from './components/BpmBridge';
import { TrayBridge } from './components/TrayBridge';
import { PerformanceBridge } from './components/PerformanceBridge';
import { usePerformanceStore } from './store/performanceStore';
import { HotkeysHelpButton } from './components/HotkeysHelpButton';
import { ProfileSwitcherButton } from './components/ProfileSwitcherButton';
import { StartupSplash, playWindowExitAnimation } from './components/StartupSplash';

export default function App() {
	const isMiniMode =
		typeof window !== 'undefined' &&
		new URLSearchParams(window.location.search).get('mini') === '1';
	const isHudMode =
		typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('hud') === '1';
	const isOverlayMode =
		typeof window !== 'undefined' &&
		new URLSearchParams(window.location.search).get('overlay') === '1';
	const [isMaximized, setIsMaximized] = useState(false);
	const [showPalette, setShowPalette] = useState(false);
	const [winAnimState, setWinAnimState] = useState<'entering' | 'idle' | 'minimizing' | 'closing'>(
		'entering'
	);
	const inputRef = useRef<HTMLInputElement>(null);
	const togglePlay = usePlayerStore(state => state.togglePlay);
	const nextTrack = usePlayerStore(state => state.nextTrack);
	const prevTrack = usePlayerStore(state => state.prevTrack);
	const maxPerfEffective = usePerformanceStore(state => state.maxPerfEffective);
	const uiHibernated = usePerformanceStore(state => state.uiHibernated);
	const pauseDiscordRpc = usePerformanceStore(state => state.config.pauseDiscordRpc);

	useEffect(() => {
		getWindowState()
			.then(state => setIsMaximized(state.isMaximized))
			.catch(() => setIsMaximized(false));

		const cleanup = unisono.onStateChange(state => {
			setIsMaximized(state.isMaximized);
		});
		const cleanupJam = unisono.jam.onDeepLink(code => {
			if (!code) return;
			window.location.hash = '#/jam';
			void useJamStore.getState().joinRoom(code);
		});

		return () => {
			cleanup();
			cleanupJam();
		};
	}, []);

	const getWindowState = async () => {
		try {
			const state = await unisono.getWindowState();
			return state;
		} catch (error) {
			console.error('Failed to get window state:', error);
			return { isMaximized: false, bounds: { width: 1280, height: 800, x: 0, y: 0 } };
		}
	};

	const handleKeyDown = useCallback((e: KeyboardEvent) => {
		if ((e.code === 'KeyK' || e.key.toLowerCase() === 'k') && (e.metaKey || e.ctrlKey)) {
			e.preventDefault();
			setShowPalette(true);
			setTimeout(() => inputRef.current?.focus(), 0);
			return;
		}

		// Queue Undo / Redo (Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y) outside text inputs
		if ((e.metaKey || e.ctrlKey) && !e.altKey) {
			const target = e.target as HTMLElement | null;
			const isEditable =
				target?.tagName === 'INPUT' ||
				target?.tagName === 'TEXTAREA' ||
				target?.tagName === 'SELECT' ||
				Boolean(target?.isContentEditable);
			if (isEditable) return;

			if (e.code === 'KeyZ' && !e.shiftKey) {
				const st = usePlayerStore.getState();
				if (st.queueUndoStack.length > 0) {
					e.preventDefault();
					st.undoQueue();
				}
			} else if ((e.code === 'KeyZ' && e.shiftKey) || (e.code === 'KeyY' && !e.shiftKey)) {
				const st = usePlayerStore.getState();
				if (st.queueRedoStack.length > 0) {
					e.preventDefault();
					st.redoQueue();
				}
			}
		}
	}, []);

	const handleSpaceKey = useCallback(
		(e: KeyboardEvent) => {
			const target = e.target as HTMLElement;
			const isInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA';
			const isSelect = target.tagName === 'SELECT';
			const isEditable = target.isContentEditable;

			if (!isInput && !isSelect && !isEditable && (e.code === 'Space' || e.key === ' ')) {
				e.preventDefault();
				togglePlay();
			}
		},
		[togglePlay]
	);

	useEffect(() => {
		const handleMediaPlayPause = () => togglePlay();
		const handleMediaNext = () => nextTrack();
		const handleMediaPrev = () => prevTrack();

		window.addEventListener('unisono:player:togglePlay', handleMediaPlayPause);
		window.addEventListener('unisono:player:nextTrack', handleMediaNext);
		window.addEventListener('unisono:player:prevTrack', handleMediaPrev);

		return () => {
			window.removeEventListener('unisono:player:togglePlay', handleMediaPlayPause);
			window.removeEventListener('unisono:player:nextTrack', handleMediaNext);
			window.removeEventListener('unisono:player:prevTrack', handleMediaPrev);
		};
	}, [togglePlay, nextTrack, prevTrack]);

	useEffect(() => {
		document.addEventListener('keydown', handleKeyDown);
		document.addEventListener('keydown', handleSpaceKey);
		return () => {
			document.removeEventListener('keydown', handleKeyDown);
			document.removeEventListener('keydown', handleSpaceKey);
		};
	}, [handleKeyDown, handleSpaceKey]);

	useEffect(() => {
		const timer = window.setTimeout(() => {
			setWinAnimState(prev => (prev === 'entering' ? 'idle' : prev));
		}, 420);
		return () => window.clearTimeout(timer);
	}, []);

	useEffect(() => {
		let restoreTimer: number | undefined;
		const playEnter = (): void => {
			setWinAnimState('entering');
			if (restoreTimer) window.clearTimeout(restoreTimer);
			restoreTimer = window.setTimeout(() => {
				setWinAnimState(prev => (prev === 'entering' ? 'idle' : prev));
			}, 400);
		};
		const onVisibility = (): void => {
			if (!document.hidden) playEnter();
		};
		const onFocus = (): void => {
			setWinAnimState(prev => {
				if (prev === 'minimizing' || prev === 'closing') {
					if (restoreTimer) window.clearTimeout(restoreTimer);
					restoreTimer = window.setTimeout(() => {
						setWinAnimState(p => (p === 'entering' ? 'idle' : p));
					}, 400);
					return 'entering';
				}
				return prev;
			});
		};
		document.addEventListener('visibilitychange', onVisibility);
		window.addEventListener('focus', onFocus);
		return () => {
			document.removeEventListener('visibilitychange', onVisibility);
			window.removeEventListener('focus', onFocus);
			if (restoreTimer) window.clearTimeout(restoreTimer);
		};
	}, []);

	const handleMinimize = (): void => {
		setWinAnimState('minimizing');
		void playWindowExitAnimation('minimize').then(() => {
			void unisono.minimize();
		});
		window.setTimeout(() => {
			if (!document.hidden) {
				setWinAnimState(prev => (prev === 'minimizing' ? 'idle' : prev));
			}
		}, 900);
	};

	const handleClose = (): void => {
		setWinAnimState('closing');
		void playWindowExitAnimation('close').then(() => {
			void unisono.close();
		});
	};

	const handleSearchSubmit = (query: string) => {
		if (query.trim()) {
			setShowPalette(false);
			window.location.hash = '#/search';
		}
	};

	if (isOverlayMode) {
		return (
			<ThemeProvider>
				<GameOverlayWindow />
			</ThemeProvider>
		);
	}

	if (isHudMode) {
		return (
			<ThemeProvider>
				<ShortcutHudWindow />
			</ThemeProvider>
		);
	}

	if (isMiniMode) {
		return (
			<ThemeProvider>
				<MiniPlayerWindow />
			</ThemeProvider>
		);
	}

	return (
		<ThemeProvider>
			{!maxPerfEffective && <DynamicThemeEngine />}
			{!(maxPerfEffective && pauseDiscordRpc) && <DiscordRpcBridge />}
			<SupabaseAutoSyncBridge />
			<UnisonoConnectBridge />
			<MediaSessionBridge />
			{!maxPerfEffective && <UpdateBanner />}
			{!maxPerfEffective && <PetCursorBridge />}
			<MiniPlayerBridge />
			<GlobalShortcutsBridge />
			<GameOverlayBridge />
			<ClipboardLinkBridge />
			<RemoteControlBridge />
			<GameAutoRulesBridge />
			<EdgeControlsBridge />
			{!maxPerfEffective && <BpmBridge />}
			<TrayBridge />
			<PerformanceBridge />
			<StartupSplash />
			<div
				data-win-anim={winAnimState}
				className="unisono-shell h-screen w-screen overflow-hidden flex flex-col relative"
			>
				{!maxPerfEffective && <LiveWallpaper />}
				{!maxPerfEffective && <CompanionPet />}

				{/* Header with title bar controls */}
				<header className="unisono-header h-10 shrink-0 bg-card/90 backdrop-blur-sm border-b border-border/50 [-webkit-app-region:drag] flex items-center justify-between pl-4">
					<span className="font-bold text-foreground tracking-tight">Unisono</span>
					<div className="flex h-full [-webkit-app-region:no-drag] items-center gap-2 pr-2">
						<button
							type="button"
							role="link"
							tabIndex={0}
							className="hidden sm:flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-muted-foreground bg-muted/40 hover:bg-foreground/10 hover:text-foreground transition-colors"
							onClick={() => {
								setShowPalette(true);
								setTimeout(() => inputRef.current?.focus(), 0);
							}}
							title="Быстрый поиск (Ctrl+K)"
						>
							⌘+K
						</button>
						<ProfileSwitcherButton />
						<HotkeysHelpButton />
						<button
							id="minimizeBtn"
							className="w-[42px] h-full hover:bg-foreground/10 rounded-md transition-colors"
							onClick={handleMinimize}
							aria-label="Minimize"
						>
							–
						</button>
						<button
							id="maximizeBtn"
							className="w-[42px] h-full hover:bg-foreground/10 rounded-md transition-colors"
							onClick={() => unisono.toggleMaximize()}
							aria-label={isMaximized ? 'Restore' : 'Maximize'}
						>
							{isMaximized ? '❐' : '□'}
						</button>
						<button
							id="closeBtn"
							className="w-[42px] h-full hover:bg-danger text-danger-foreground rounded-md transition-colors"
							onClick={handleClose}
							aria-label="Close"
						>
							✕
						</button>
					</div>
				</header>

				<div className="flex-1 min-h-0 flex flex-col overflow-hidden">
					{uiHibernated ? (
						<div className="flex-1 flex items-center justify-center text-xs text-muted-foreground">
							Режим «Только звук» активен
						</div>
					) : (
						<Router />
					)}
				</div>

				<SearchPalette
					open={showPalette}
					onOpenChange={setShowPalette}
					inputRef={inputRef}
					onSubmit={handleSearchSubmit}
				/>
			</div>
		</ThemeProvider>
	);
}
