export interface AppInfo {
	name: string;
	version: string;
	platform: string;
	arch: string;
}

export interface WindowState {
	isMaximized: boolean;
	bounds: {
		width: number;
		height: number;
		x: number;
		y: number;
	};
}
