import React, { useEffect, useState } from 'react';
import { unisono } from './unisono';

export default function App() {
	const [appInfo, setAppInfo] = useState<{
		name: string;
		version: string;
		platform: string;
		arch: string;
	} | null>(null);
	const [isIPCReady, setIPCReady] = useState(false);

	useEffect(() => {
		// Initialize IPC
		initIPC()
			.then(() => setIPCReady(true))
			.catch(console.error);
	}, []);

	const initIPC = async () => {
		try {
			const info = await unisono.getInfo();
			setAppInfo(info);
		} catch (error) {
			console.error('Failed to get IPC info:', error);
		}
	};

	if (!isIPCReady) {
		return (
			<div className="min-h-screen flex items-center justify-center">
				<p className="text-muted-foreground">Loading Unisono...</p>
			</div>
		);
	}

	return (
		<div className="min-h-screen">
			{/* Header with title bar controls */}
			<header className="bg-card/90 backdrop-blur-sm border-b border-border/50 select-none">
				<div className="max-w-[1280px] mx-auto flex items-center justify-between px-4 py-3">
					<div className="flex items-center gap-2">
						<span className="text-xl font-bold text-foreground">Unisono</span>
					</div>
					<div className="flex items-center gap-2">
						<button
							id="minimizeBtn"
							className="p-2 rounded-md hover:bg-border/30 transition-colors"
							onClick={() => window.unisono.minimize()}
							aria-label="Minimize"
						>
							–
						</button>
						<button
							id="maximizeBtn"
							className="p-2 rounded-md hover:bg-border/30 transition-colors"
							onClick={() => window.unisono.toggleMaximize()}
							aria-label="Maximize"
						>
							□
						</button>
						<button
							id="closeBtn"
							className="p-2 rounded-md hover:bg-border/30 transition-colors"
							onClick={() => window.unisono.close()}
							aria-label="Close"
						>
							✕
						</button>
					</div>
				</div>
			</header>

			{/* Main Content */}
			<main className="flex-1 bg-card/90 backdrop-blur-sm overflow-y-auto">
				<div className="max-w-[1280px] mx-auto p-6">
					<div className="text-center py-12">
						<h1 className="text-4xl font-bold text-foreground mb-4">Unisono</h1>
						<p className="text-muted-foreground text-lg max-w-2xl mx-auto">
							Desktop Music Player Aggregator
						</p>

						{/* IPC Status Display */}
						<div id="ipcStatus" className="mt-8 p-6 bg-border/20 rounded-lg">
							<h3 className="text-semibold text-caption">IPC Status</h3>
							<p id="ipcInfo" className="text-muted-foreground mt-2">
								{appInfo ? (
									<span>
										{appInfo.name} {appInfo.version} — {appInfo.platform}
									</span>
								) : (
									<p className="text-muted-foreground">Connecting...</p>
								)}
							</p>
						</div>
					</div>
				</div>
			</main>

			{/* Footer */}
			<footer className="bg-border/20 border-t border-border/50 py-3">
				<div className="max-w-[1280px] mx-auto px-4 text-sm text-muted-foreground">
					© 2026 Unisono. All rights reserved.
				</div>
			</footer>
		</div>
	);
}
