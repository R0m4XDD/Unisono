import React, { useState, useEffect } from 'react';
import { Sidebar } from './Sidebar';
import { MainView } from './MainView';
import { RightPanel } from './RightPanel';
import { PlayerBar } from './PlayerBar';
import { TopNavCapsule } from './TopNavCapsule';
import { DynamicIslandPlayer } from './DynamicIslandPlayer';
import { useEffectiveLayout } from '@renderer/store/themeStore';

export function Layout(): React.ReactElement {
	const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
	const [rightPanelCollapsed, setRightPanelCollapsed] = useState(false);
	const layoutMode = useEffectiveLayout();

	useEffect(() => {
		const savedSidebarCollapsed = localStorage.getItem('sidebar-collapsed');
		if (savedSidebarCollapsed !== null) {
			setSidebarCollapsed(savedSidebarCollapsed === 'true');
		}

		const savedRightPanelCollapsed = localStorage.getItem('right-panel-collapsed');
		if (savedRightPanelCollapsed !== null) {
			setRightPanelCollapsed(savedRightPanelCollapsed === 'true');
		}
	}, []);

	useEffect(() => {
		localStorage.setItem('sidebar-collapsed', String(sidebarCollapsed));
	}, [sidebarCollapsed]);

	useEffect(() => {
		localStorage.setItem('right-panel-collapsed', String(rightPanelCollapsed));
	}, [rightPanelCollapsed]);

	const toggleSidebar = (): void => setSidebarCollapsed(v => !v);
	const toggleRightPanel = (): void => setRightPanelCollapsed(v => !v);

	return (
		<div className="unisono-layout flex flex-col flex-1 min-h-0">
			{/* BENTO: плеер-карточка сверху */}
			{layoutMode === 'bento' && <PlayerBar />}

			{/* NEO-GLASS / STUDIO: верхняя навигация */}
			{(layoutMode === 'neoglass' || layoutMode === 'studio') && (
				<TopNavCapsule placement={layoutMode === 'studio' ? 'studio' : 'top'} />
			)}

			{/* DYNAMIC ISLAND / FLOATING DOCK: интерактивный остров плеера сверху */}
			{(layoutMode === 'island' || layoutMode === 'dock') && <DynamicIslandPlayer />}

			{/* Рабочая область */}
			<div className="unisono-workspace flex flex-row flex-1 min-h-0 w-full overflow-hidden">
				{layoutMode !== 'neoglass' && layoutMode !== 'dock' && layoutMode !== 'studio' && (
					<Sidebar
						collapsed={sidebarCollapsed}
						onToggle={toggleSidebar}
						railMode={layoutMode === 'island'}
					/>
				)}

				<MainView />

				<RightPanel collapsed={rightPanelCollapsed} onToggle={toggleRightPanel} />
			</div>

			{/* FLOATING DOCK: парящий нижний док навигации */}
			{layoutMode === 'dock' && <TopNavCapsule placement="dock" />}

			{/* Нижний плеер: в Fluent, Neo-Glass и Studio Deck */}
			{(layoutMode === 'fluent' || layoutMode === 'neoglass' || layoutMode === 'studio') && (
				<PlayerBar />
			)}
		</div>
	);
}
