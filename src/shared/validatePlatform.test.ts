import { describe, it, expect } from 'vitest';

// A simple utility function for testing
function validatePlatform(platform: string): boolean {
	const validPlatforms = ['win32', 'darwin', 'linux'];
	return validPlatforms.includes(platform);
}

describe('validatePlatform', () => {
	it('returns true for win32', () => {
		expect(validatePlatform('win32')).toBe(true);
	});

	it('returns true for darwin', () => {
		expect(validatePlatform('darwin')).toBe(true);
	});

	it('returns true for linux', () => {
		expect(validatePlatform('linux')).toBe(true);
	});

	it('returns false for invalid platform', () => {
		expect(validatePlatform('invalid')).toBe(false);
	});
});
