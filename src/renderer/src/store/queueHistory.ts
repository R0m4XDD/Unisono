import type { Track } from '../audio/PlayerEngine';

export const MAX_QUEUE_HISTORY = 30;

export interface QueueSnapshot {
	queue: Track[];
	currentIndex: number;
	currentTrack: Track | null;
	pinnedTrackIds: string[];
	label: string;
}

export interface QueueHistoryState {
	undoStack: QueueSnapshot[];
	redoStack: QueueSnapshot[];
}

export function createQueueSnapshot(
	state: {
		queue: Track[];
		currentIndex: number;
		currentTrack: Track | null;
		pinnedTrackIds: string[];
	},
	label: string
): QueueSnapshot {
	return {
		queue: state.queue.map(t => ({ ...t })),
		currentIndex: state.currentIndex,
		currentTrack: state.currentTrack ? { ...state.currentTrack } : null,
		pinnedTrackIds: [...state.pinnedTrackIds],
		label,
	};
}

export function pushQueueUndo(
	undoStack: QueueSnapshot[],
	snapshot: QueueSnapshot
): { undoStack: QueueSnapshot[]; redoStack: QueueSnapshot[] } {
	const next = [...undoStack, snapshot];
	if (next.length > MAX_QUEUE_HISTORY) {
		next.splice(0, next.length - MAX_QUEUE_HISTORY);
	}
	return {
		undoStack: next,
		redoStack: [],
	};
}

export function performQueueUndo(
	undoStack: QueueSnapshot[],
	redoStack: QueueSnapshot[],
	current: Omit<QueueSnapshot, 'label'>
): {
	target: QueueSnapshot;
	undoStack: QueueSnapshot[];
	redoStack: QueueSnapshot[];
} | null {
	if (undoStack.length === 0) return null;
	const target = undoStack[undoStack.length - 1];
	const nextUndo = undoStack.slice(0, -1);
	const redoEntry = createQueueSnapshot(current, target.label);
	const nextRedo = [...redoStack, redoEntry].slice(-MAX_QUEUE_HISTORY);
	return {
		target,
		undoStack: nextUndo,
		redoStack: nextRedo,
	};
}

export function performQueueRedo(
	undoStack: QueueSnapshot[],
	redoStack: QueueSnapshot[],
	current: Omit<QueueSnapshot, 'label'>
): {
	target: QueueSnapshot;
	undoStack: QueueSnapshot[];
	redoStack: QueueSnapshot[];
} | null {
	if (redoStack.length === 0) return null;
	const target = redoStack[redoStack.length - 1];
	const nextRedo = redoStack.slice(0, -1);
	const undoEntry = createQueueSnapshot(current, target.label);
	const nextUndo = [...undoStack, undoEntry].slice(-MAX_QUEUE_HISTORY);
	return {
		target,
		undoStack: nextUndo,
		redoStack: nextRedo,
	};
}
