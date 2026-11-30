// Type declarations for the unisono API exposed by preload
// This module provides type-safe access to window.unisono

export const unisono = window.unisono;

export interface UnisonoAPI {
	getInfo: () => Promise<{
		name: string;
		version: string;
		platform: string;
		arch: string;
	}>;
	minimize: () => Promise<void>;
	toggleMaximize: () => Promise<void>;
	close: () => Promise<void>;
	onStateChange: (
		cb: (state: {
			isMaximized: boolean;
			bounds: {
				width: number;
				height: number;
				x: number;
				y: number;
			};
		}) => void
	) => () => void;
}
