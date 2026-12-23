import { Result } from 'effect';
import { describe, expect, it } from 'vite-plus/test';
import { addNote, createManuscript } from '#lib/writer-manuscript.js';
import {
	buildNoteViews,
	layoutDockedNotes,
	DEFAULT_NOTE_CARD_STRIDE,
	NOTE_CARD_GAP,
	sentence
} from './writer-workspace-presenters';

describe('writer workspace presenters', () => {
	it('appends a full stop only when a message lacks closing punctuation', () => {
		expect(sentence('Permission denied')).toBe('Permission denied.');
		expect(sentence('Permission denied.')).toBe('Permission denied.');
		expect(sentence('Try again!')).toBe('Try again!');
		expect(sentence('Still saving…')).toBe('Still saving…');
		expect(sentence('Quoted “done.”')).toBe('Quoted “done.”');
	});

	it('projects manuscript notes, attached annotations, and orphaned annotations', () => {
		const base = createManuscript('m1', 'First sentence. Second sentence.');
		const withAnnotation = Result.getOrThrow(
			addNote(base, {
				id: 'n1',
				now: '2026-12-13T10:00:00.000Z',
				selection: { from: 0, to: 15 }
			})
		);
		const withManuscriptNote = Result.getOrThrow(
			addNote(withAnnotation, {
				id: 'n2',
				now: '2026-12-13T10:01:00.000Z'
			})
		);

		const views = buildNoteViews(withManuscriptNote.notes, base.text, { n1: 40, n2: 0 });
		expect(
			views.map((view) => ({
				id: view.note.id,
				label: view.label,
				orphaned: view.orphaned,
				top: view.top
			}))
		).toEqual([
			{ id: 'n1', label: '“First sentence.”', orphaned: false, top: 40 },
			{ id: 'n2', label: 'Manuscript note', orphaned: false, top: 0 }
		]);

		const orphanedViews = buildNoteViews(
			withManuscriptNote.notes,
			'Completely different text.',
			{}
		);
		expect(orphanedViews[0]?.orphaned).toBe(true);
		expect(orphanedViews[0]?.label).toBe('Passage not found');
		expect(orphanedViews[0]?.passage).toBe('“First sentence.”');
	});

	it('stacks docked note cards by anchor order and respects tall measured cards', () => {
		const { tops, shift } = layoutDockedNotes(
			[
				{ id: 'second', pos: 20, anchorTop: 100, measuredHeight: 120 },
				{ id: 'first', pos: 5, anchorTop: 10, measuredHeight: 240 },
				{ id: 'third', pos: 40, anchorTop: 500 }
			],
			600
		);
		expect(shift).toBe(0);

		expect(tops).toEqual({
			first: 10,
			second: 10 + 240 + NOTE_CARD_GAP,
			third: 500
		});

		const { tops: defaultSpaced } = layoutDockedNotes(
			[
				{ id: 'a', pos: 0, anchorTop: 0 },
				{ id: 'b', pos: 5, anchorTop: 20 }
			],
			600
		);
		expect(defaultSpaced).toEqual({
			a: 0,
			b: DEFAULT_NOTE_CARD_STRIDE
		});
	});

	it('scrolls passed cards out only as far as the next visible card needs', () => {
		const passed = [
			{ id: 'a', pos: 0, anchorTop: 0, passed: true, measuredHeight: 188 },
			{ id: 'b', pos: 5, anchorTop: 0, passed: true, measuredHeight: 188 }
		];
		// The two passed cards take 400px. The next card sits 100px down the rail.
		expect(layoutDockedNotes([...passed, { id: 'c', pos: 9, anchorTop: 100 }], 600)).toEqual({
			tops: { a: 0, b: 200, c: 400 },
			shift: 300
		});
		// There is room for all of them.
		expect(layoutDockedNotes([...passed, { id: 'c', pos: 9, anchorTop: 450 }], 600)).toEqual({
			tops: { a: 0, b: 200, c: 450 },
			shift: 0
		});
		// Nothing visible needs the room, so the last passed card stays in view.
		expect(layoutDockedNotes(passed, 300).shift).toBe(100);
		expect(layoutDockedNotes([...passed, { id: 'c', pos: 9, anchorTop: undefined }], 300)).toEqual({
			tops: { a: 0, b: 200, c: 400 },
			shift: 100
		});
	});
});
