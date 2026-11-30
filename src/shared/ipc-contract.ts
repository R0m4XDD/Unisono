import { z } from 'zod';

// Request/Response schemas
export const appGetInfoSchema = z.object({
	name: z.string(),
	version: z.string(),
	platform: z.string(),
	arch: z.string(),
});

export type AppGetInfoRequest = z.infer<typeof appGetInfoSchema>;
export type AppGetInfoResponse = z.infer<typeof appGetInfoSchema>;

// Window control schemas
export const windowMinimizeSchema = z.void();
export type WindowMinimizeRequest = z.infer<typeof windowMinimizeSchema>;

export const windowToggleMaximizeSchema = z.void();
export type WindowToggleMaximizeRequest = z.infer<typeof windowToggleMaximizeSchema>;

export const windowCloseSchema = z.void();
export type WindowCloseRequest = z.infer<typeof windowCloseSchema>;

// Event schemas
export const windowStateChangeSchema = z.object({
	isMaximized: z.boolean(),
	bounds: z.object({
		width: z.number(),
		height: z.number(),
		x: z.number(),
		y: z.number(),
	}),
});
export type WindowStateChangeEvent = z.infer<typeof windowStateChangeSchema>;
