import { describe, it, expect, beforeEach } from 'vitest';
import { usePetStore, isSputnikTrack, pickSpeciesByListeningProfile } from './petStore';

describe('petStore vibe-locked auto mode & sputn1k clown mode', () => {
	beforeEach(() => {
		usePetStore.setState({
			enabled: true,
			selectionMode: 'auto',
			resolvedSpecies: 'cat',
			autoLocked: false,
		});
	});

	it('detects sputn1k / Спутник tracks accurately', () => {
		expect(isSputnikTrack({ artist: 'sputn1k', title: 'They are laughing at me' })).toBe(true);
		expect(isSputnikTrack({ artist: 'SPUTN1K', title: 'Painfully Alive' })).toBe(true);
		expect(isSputnikTrack({ artist: 'Спутник', title: 'Трек' })).toBe(true);
		expect(isSputnikTrack({ artist: 'Artist feat. sputn1k', title: 'Collab' })).toBe(true);
		expect(isSputnikTrack({ artist: 'Ado', title: 'Usseewa' })).toBe(false);
		expect(isSputnikTrack(null)).toBe(false);
	});

	it('picks species from overall listening profile instead of single track', () => {
		const darkHistory = [
			{ artist: 'sputn1k', title: 'Painfully Alive' },
			{ artist: 'sputn1k', title: "I'm so scared of the night" },
			{ artist: 'Onda Andar', title: 'Shadow void' },
		];
		expect(pickSpeciesByListeningProfile(darkHistory)).toBe('spider');

		const chillHistory = [
			{ artist: 'Lofi Girl', title: 'Rain ambient sleep' },
			{ artist: 'Chill Beats', title: 'Soft piano calm' },
		];
		expect(pickSpeciesByListeningProfile(chillHistory)).toBe('bunny');
	});

	it('locks auto-picked pet once chosen and does not jump on every track switch', () => {
		usePetStore.getState().syncWithMusic({ artist: 'Onda Andar', title: 'Dark Night' });
		const firstSpecies = usePetStore.getState().resolvedSpecies;
		expect(firstSpecies).toBe('spider');
		expect(usePetStore.getState().autoLocked).toBe(true);

		// Switching to completely different genres must NOT change the locked pet
		usePetStore.getState().syncWithMusic({ artist: 'Chill Lofi', title: 'Soft Piano Rain' });
		expect(usePetStore.getState().resolvedSpecies).toBe('spider');

		usePetStore.getState().syncWithMusic({ artist: 'Phonk Drift', title: 'Hard Bass Club' });
		expect(usePetStore.getState().resolvedSpecies).toBe('spider');
	});
});
