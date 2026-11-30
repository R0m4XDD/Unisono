// Global type declarations for window.unisono API
declare global {
	interface Window {
		unisono: {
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
		};
	}
}

export {};
