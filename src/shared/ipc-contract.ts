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

// Music Provider schemas
export const unifiedTrackSchema = z.object({
	id: z.string(),
	providerId: z.string(),
	isrc: z.string().optional(),
	title: z.string(),
	artists: z.array(z.string()),
	album: z.string().optional(),
	duration: z.number(),
	cover: z.string().optional(),
	sources: z.array(
		z.object({
			providerId: z.string(),
			trackId: z.string(),
			streamUrl: z.string().optional(),
			quality: z.string().optional(),
			providerTrackId: z.string().optional(),
		})
	),
	syncedLyrics: z.string().optional(),
	plainLyrics: z.string().optional(),
});

export type UnifiedTrack = z.infer<typeof unifiedTrackSchema>;

// Playlist schemas
export const playlistSchema = z.object({
	id: z.string(),
	name: z.string(),
	coverDataUrl: z.string().nullable(),
	createdAt: z.string(),
});

export type Playlist = z.infer<typeof playlistSchema>;

export const createPlaylistSchema = z.object({
	name: z.string(),
});

export type CreatePlaylistRequest = z.infer<typeof createPlaylistSchema>;

export const renamePlaylistSchema = z.object({
	playlistId: z.string(),
	name: z.string(),
});

export type RenamePlaylistRequest = z.infer<typeof renamePlaylistSchema>;

export const addTrackToPlaylistSchema = z.object({
	playlistId: z.string(),
	track: unifiedTrackSchema,
});

export type AddTrackToPlaylistRequest = z.infer<typeof addTrackToPlaylistSchema>;

// Lyrics offset schema
export const lyricsOffsetSchema = z.object({
	artist: z.string(),
	title: z.string(),
	offsetMs: z.number(),
});

export type LyricsOffsetRequest = z.infer<typeof lyricsOffsetSchema>;

export const lyricsOffsetGetSchema = z.object({
	artist: z.string(),
	title: z.string(),
});

export type LyricsOffsetGetRequest = z.infer<typeof lyricsOffsetGetSchema>;

export const lyricsSetOffsetSchema = z.object({
	artist: z.string(),
	title: z.string(),
	offsetMs: z.number(),
});

export type LyricsSetOffsetRequest = z.infer<typeof lyricsSetOffsetSchema>;

export const lyricsGetOffsetSchema = z.object({
	artist: z.string(),
	title: z.string(),
});

export type LyricsGetOffsetRequest = z.infer<typeof lyricsGetOffsetSchema>;

export const lyricsGetResponse = z.object({
	syncedLyrics: z.string().optional(),
	plainLyrics: z.string().optional(),
	error: z.string().optional(),
	offsetMs: z.number().optional(),
});

export type LyricsGetResponse = z.infer<typeof lyricsGetResponse>;

export const lyricsSetOffsetResponse = z.object({
	ok: z.boolean(),
	error: z.string().optional(),
});

export type LyricsSetOffsetResponse = z.infer<typeof lyricsSetOffsetResponse>;