import { describe, it, expect, vi } from 'vitest';

vi.mock('electron', () => ({
	app: { getPath: vi.fn(() => '.') },
}));

vi.mock('../db', () => ({
	addFolder: vi.fn(),
	upsertTrack: vi.fn(),
	removeTrack: vi.fn(),
	getFolders: vi.fn(() => []),
	removeFolder: vi.fn(() => true),
	searchTracks: vi.fn(() => []),
	getTracks: vi.fn(() => []),
	getTrackByPath: vi.fn(() => undefined),
}));

import {
	parseFolderTitleArtist,
	resolveLocalTrackMetadata,
	buildLocalMediaUrl,
	isGenericTrackName,
} from './scanner';

describe('scanner local metadata & osu! fallback', () => {
	it('parses osu! beatmap folder name with numeric ID', () => {
		expect(parseFolderTitleArtist("100101 Aiobahn & DEMONDICE - Demon's Shot")).toEqual({
			artist: 'Aiobahn & DEMONDICE',
			title: "Demon's Shot",
		});
		expect(parseFolderTitleArtist('100404 xi - FREEDOM DiVE')).toEqual({
			artist: 'xi',
			title: 'FREEDOM DiVE',
		});
	});

	it('uses parent folder for generic filenames like audio.wav when tags are missing', () => {
		const res = resolveLocalTrackMetadata(
			"G:\\osu_Test_Songs\\100101 Aiobahn & DEMONDICE - Demon's Shot\\audio.wav",
			{}
		);
		expect(res.artist).toBe('Aiobahn & DEMONDICE');
		expect(res.title).toBe("Demon's Shot");
	});

	it('falls back to folder name as title when folder has no Artist - Title separator', () => {
		const res = resolveLocalTrackMetadata('G:\\Music\\My Custom OST\\audio.wav', {});
		expect(res.title).toBe('My Custom OST');
		expect(res.artist).toBe('Unknown Artist');
	});

	it('preserves real embedded audio tags over folder name', () => {
		const res = resolveLocalTrackMetadata('G:\\osu_Test_Songs\\100505 YOASOBI - Idol\\audio.mp3', {
			title: 'Idol (Acoustic)',
			artist: 'YOASOBI',
		});
		expect(res.title).toBe('Idol (Acoustic)');
		expect(res.artist).toBe('YOASOBI');
	});

	it('detects generic track names and builds safe local media URLs', () => {
		expect(isGenericTrackName('audio')).toBe(true);
		expect(isGenericTrackName('Track 01')).toBe(true);
		expect(isGenericTrackName('FREEDOM DiVE')).toBe(false);

		const url = buildLocalMediaUrl(
			"G:\\osu_Test_Songs\\100101 Aiobahn & DEMONDICE - Demon's Shot\\audio.wav"
		);
		expect(url.startsWith('unisono-media://local/?path=')).toBe(true);
		const parsed = new URL(url);
		expect(parsed.searchParams.get('path')).toBe(
			"G:/osu_Test_Songs/100101 Aiobahn & DEMONDICE - Demon's Shot/audio.wav"
		);
	});
});
