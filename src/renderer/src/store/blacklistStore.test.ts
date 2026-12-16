import { describe, it, expect, beforeEach } from 'vitest';
import {
	useBlacklistStore,
	isArtistBlacklisted,
	isTrackBlacklisted,
	extractArtistTokens,
	makeTrackSignature,
} from './blacklistStore';

describe('blacklistStore & matching helpers', () => {
	beforeEach(() => {
		useBlacklistStore.getState().clearAll();
	});

	it('extracts individual artists from feat / comma collaborations', () => {
		const tokens = extractArtistTokens('Artist A feat. Artist B, Artist C');
		expect(tokens).toContain('artist a');
		expect(tokens).toContain('artist b');
		expect(tokens).toContain('artist c');
	});

	it('matches hidden artists across solo and collaboration tracks', () => {
		useBlacklistStore.getState().hideArtist('Morgenshtern');
		const snapshot = useBlacklistStore.getState();

		expect(isArtistBlacklisted('Morgenshtern', snapshot)).toBe(true);
		expect(isArtistBlacklisted('Slava Marlow feat. MORGENSHTERN', snapshot)).toBe(true);
		expect(isArtistBlacklisted('Daft Punk', snapshot)).toBe(false);

		expect(
			isTrackBlacklisted(
				{ id: 't1', title: 'Track', artist: 'Other Artist, Morgenshtern' },
				snapshot
			)
		).toBe(true);
	});

	it('matches hidden tracks across providers by normalized artist+title signature', () => {
		useBlacklistStore.getState().hideTrack({
			id: 'yt-123',
			title: 'Hypnotic (Remix)',
			artists: ['SPUTN1K'],
		});
		const snapshot = useBlacklistStore.getState();

		// Same provider ID
		expect(
			isTrackBlacklisted({ id: 'yt-123', title: 'Anything', artist: 'Someone' }, snapshot)
		).toBe(true);

		// Different provider ID, same normalized artist & title
		expect(
			isTrackBlacklisted({ id: 'dz-999', title: 'Hypnotic Remix', artists: ['sputn1k'] }, snapshot)
		).toBe(true);

		expect(
			isTrackBlacklisted({ id: 'dz-888', title: 'Different Song', artists: ['sputn1k'] }, snapshot)
		).toBe(false);
		expect(makeTrackSignature('SPUTN1K', 'Hypnotic')).toBe('sputn1k|hypnotic');
	});

	it('restores hidden artists and tracks cleanly', () => {
		const st = useBlacklistStore.getState();
		st.hideArtist('Test Artist');
		st.hideTrack({ id: 'tr-1', title: 'Song', artist: 'Another' });
		expect(useBlacklistStore.getState().artists).toHaveLength(1);
		expect(useBlacklistStore.getState().tracks).toHaveLength(1);

		useBlacklistStore.getState().unhideArtist('test artist');
		useBlacklistStore.getState().unhideTrack('tr-1');
		expect(useBlacklistStore.getState().artists).toHaveLength(0);
		expect(useBlacklistStore.getState().tracks).toHaveLength(0);
	});
});
