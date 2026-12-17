import React from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { NavigationTabsBar } from './NavigationTabsBar';

export function MainView() {
	const location = useLocation();

	return (
		<main className="unisono-main flex-1 flex flex-col overflow-hidden bg-card/90 backdrop-blur-sm relative">
			<div
				className="absolute inset-0 pointer-events-none transition-all duration-600 ease-[cubic-bezier(0.4,0,0.2,1)]"
				style={{
					background: `linear-gradient(180deg, rgba(var(--dynamic-accent), 0.15) 0%, rgba(var(--dynamic-accent), 0.05) 40%, transparent 100%)`,
					zIndex: -1,
				}}
			/>
			<NavigationTabsBar />
			<div
				key={location.pathname}
				className="unisono-page-enter flex-1 flex flex-col min-h-0 overflow-hidden"
			>
				<Outlet />
			</div>
		</main>
	);
}
