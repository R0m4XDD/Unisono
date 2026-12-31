import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles/globals.css';

// Route lightweight auxiliary windows (?overlay=1, ?hud=1, ?mini=1) BEFORE importing App.tsx
// so they never load PlayerEngine, WaveEngine, Zustand stores, or touch localStorage.
const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
const isOverlayMode = params?.get('overlay') === '1';
const isHudMode = params?.get('hud') === '1';
const isMiniMode = params?.get('mini') === '1';

const LazyMainApp = lazy(() => import('./App'));
const LazyGameOverlayWindow = lazy(() =>
	import('./components/GameOverlayWindow').then(m => ({ default: m.GameOverlayWindow }))
);
const LazyShortcutHudWindow = lazy(() =>
	import('./components/ShortcutHudWindow').then(m => ({ default: m.ShortcutHudWindow }))
);
const LazyMiniPlayerWindow = lazy(() =>
	import('./components/MiniPlayerWindow').then(m => ({ default: m.MiniPlayerWindow }))
);

if (isOverlayMode || isHudMode || isMiniMode) {
	document.documentElement.setAttribute('data-theme', 'dark');
	document.documentElement.style.background = 'transparent';
	document.body.style.background = 'transparent';
}

const rootElement = document.getElementById('root');
if (!rootElement) {
	throw new Error('Root element not found');
}
const root = ReactDOM.createRoot(rootElement);

function RootEntry(): React.ReactElement {
	if (isOverlayMode) {
		return (
			<Suspense fallback={null}>
				<LazyGameOverlayWindow />
			</Suspense>
		);
	}
	if (isHudMode) {
		return (
			<Suspense fallback={null}>
				<LazyShortcutHudWindow />
			</Suspense>
		);
	}
	if (isMiniMode) {
		return (
			<Suspense fallback={null}>
				<LazyMiniPlayerWindow />
			</Suspense>
		);
	}
	return (
		<Suspense fallback={null}>
			<LazyMainApp />
		</Suspense>
	);
}

root.render(
	<React.StrictMode>
		<ErrorBoundary>
			<RootEntry />
		</ErrorBoundary>
	</React.StrictMode>
);
