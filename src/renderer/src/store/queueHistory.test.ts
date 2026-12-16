import { describe, it, expect } from 'vitest';
import type { Track } from '../audio/PlayerEngine';
import {
	MAX_QUEUE_HISTORY,
	createQueueSnapshot,
	pushQueueUndo,
	performQueueUndo,
	performQueueRedo,
} from './queueHistory';

function makeTrack(id: string): Track {
	return {
		id,
		title: `Track ${id}`,
		artist: `Artist ${id}`,
		duration: 180,
		url: '',
	};
}

describe('queueHistory Undo/Redo stack', () => {
	it('restores deleted or cleared queue on undo and reapplies on redo', () => {
		const t1 = makeTrack('1');
		const t2 = makeTrack('2');
		const t3 = makeTrack('3');

		const beforeClear = {
			queue: [t1, t2, t3],
			currentIndex: 1,
			currentTrack: t2,
			pinnedTrackIds: ['3'],
		};

		const pushed = pushQueueUndo([], createQueueSnapshot(beforeClear, 'Очистка очереди'));
		expect(pushed.undoStack).toHaveLength(1);
		expect(pushed.redoStack).toHaveLength(0);

		const afterClear = {
			queue: [] as Track[],
			currentIndex: -1,
			currentTrack: null,
			pinnedTrackIds: [] as string[],
		};

		const undone = performQueueUndo(pushed.undoStack, pushed.redoStack, afterClear);
		expect(undone).not.toBeNull();
		expect(undone!.target.queue.map(t => t.id)).toEqual(['1', '2', '3']);
		expect(undone!.target.currentIndex).toBe(1);
		expect(undone!.target.pinnedTrackIds).toEqual(['3']);
		expect(undone!.undoStack).toHaveLength(0);
		expect(undone!.redoStack).toHaveLength(1);

		const redone = performQueueRedo(undone!.undoStack, undone!.redoStack, undone!.target);
		expect(redone).not.toBeNull();
		expect(redone!.target.queue).toEqual([]);
		expect(redone!.target.currentIndex).toBe(-1);
		expect(redone!.undoStack).toHaveLength(1);
		expect(redone!.redoStack).toHaveLength(0);
	});

	it('caps history length at MAX_QUEUE_HISTORY and clears redo on new action', () => {
		let undoStack = pushQueueUndo(
			[],
			createQueueSnapshot(
				{
					queue: [makeTrack('0')],
					currentIndex: 0,
					currentTrack: makeTrack('0'),
					pinnedTrackIds: [],
				},
				'Step 0'
			)
		).undoStack;

		for (let i = 1; i <= MAX_QUEUE_HISTORY + 10; i++) {
			const res = pushQueueUndo(
				undoStack,
				createQueueSnapshot(
					{
						queue: [makeTrack(String(i))],
						currentIndex: 0,
						currentTrack: makeTrack(String(i)),
						pinnedTrackIds: [],
					},
					`Step ${i}`
				)
			);
			undoStack = res.undoStack;
			expect(res.redoStack).toEqual([]);
		}

		expect(undoStack).toHaveLength(MAX_QUEUE_HISTORY);
		expect(undoStack[undoStack.length - 1].label).toBe(`Step ${MAX_QUEUE_HISTORY + 10}`);
	});

	it('returns null safely when stacks are empty', () => {
		const emptyState = { queue: [], currentIndex: -1, currentTrack: null, pinnedTrackIds: [] };
		expect(performQueueUndo([], [], emptyState)).toBeNull();
		expect(performQueueRedo([], [], emptyState)).toBeNull();
	});
});
