import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'electron-vite';
import path from 'path';

export default defineConfig(_mode => {
	return {
		plugins: [
			react(),
			electron({
				main: {
					rollupOptions: {
						input: path.resolve(__dirname, 'src/main/index.ts'),
					},
				},
				preload: {
					rollupOptions: {
						input: path.resolve(__dirname, 'src/preload/index.ts'),
					},
				},
				renderer: {},
			}),
		],
		resolve: {
			alias: {
				'@shared': path.resolve(__dirname, 'src/shared'),
				'@renderer': path.resolve(__dirname, 'src/renderer/src'),
				'@main': path.resolve(__dirname, 'src/main'),
			},
		},
	};
});
