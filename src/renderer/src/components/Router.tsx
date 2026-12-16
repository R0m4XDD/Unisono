import React from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Layout } from './layout/Layout';
import { HomePage } from '../pages/HomePage';
import { SearchPage } from '../pages/SearchPage';
import { LibraryPage } from '../pages/LibraryPage';
import { PlaylistPage } from '../pages/PlaylistPage';
import { SettingsPage } from '../pages/SettingsPage';
import { FocusModePage } from '../pages/FocusModePage';
import { ArtistPage } from '../pages/ArtistPage';
import { AlbumPage } from '../pages/AlbumPage';
import { StatsPage } from '../pages/StatsPage';
import { JamPage } from '../pages/JamPage';

export function Router() {
	return (
		<HashRouter>
			<Routes>
				<Route path="/" element={<Layout />}>
					<Route index element={<HomePage />} />
					<Route path="search" element={<SearchPage />} />
					<Route path="library" element={<LibraryPage />} />
					<Route path="playlist/:id" element={<PlaylistPage />} />
					<Route path="artist/:name" element={<ArtistPage />} />
					<Route path="album/:source/:id" element={<AlbumPage />} />
					<Route path="settings" element={<SettingsPage />} />
					<Route path="stats" element={<StatsPage />} />
					<Route path="jam" element={<JamPage />} />
					<Route path="focus" element={<FocusModePage />} />
				</Route>
				<Route path="/" element={<Navigate to="/" replace />} />
			</Routes>
		</HashRouter>
	);
}
