import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		environment: 'happy-dom',
		setupFiles: [],
		testTimeout: 10000,
		hookTimeout: 10000,
		pool: 'threads',
		poolMatchFraction: 0.5,
		isolation: true,
		exclude: ['e2e/**', 'node_modules/**', 'dist/**'],
	},
});
