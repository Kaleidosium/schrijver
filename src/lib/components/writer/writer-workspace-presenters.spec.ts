import { Result } from 'effect';
import { describe, expect, it } from 'vite-plus/test';
import type { WriterView } from '#lib/writer-controller.js';
import { addNote, createManuscript } from '#lib/writer-manuscript.js';
import {
	buildNoteViews,
	formatWorkspaceStatus,
	layoutDockedNotes,
	DEFAULT_NOTE_CARD_STRIDE,
	NOTE_CARD_GAP,
	sentence
} from './writer-workspace-presenters';

const issue = { kind: 'expected', reason: 'io', message: 'It broke' } as const;
const OPEN_HERE =
	'Your current text and notes are still open here. Try saving again when you are ready.';
/** Only the parts of a view that the notices read. */
function notices(view: { outcome?: WriterView['outcome']; recovery?: object }) {
	return formatWorkspaceStatus(
		{
			dirty: true,
			action: { kind: 'idle' },
			outcome: view.outcome ?? null,
			work: { baseline: null, recoveredFrom: null, location: null },
			recovery: { access: 'available', permission: 'automatic', observed: null, ...view.recovery }
		} as unknown as WriterView,
		true,
		false
	);
}

describe('save and recovery notices', () => {
	it.each<[WriterView['outcome'], string]>([
		[
			{ kind: 'write-failed', file: 'markdown', step: 'open', change: 'none', issue },
			`Schrijver could not open the manuscript file for saving. It broke. ${OPEN_HERE}`
		],
		[
			{ kind: 'write-failed', file: 'notes', step: 'open', change: 'entry-unconfirmed', issue },
			`Your text was saved, but Schrijver could not open the notes file for saving and may have left an empty one in the folder. It broke. ${OPEN_HERE}`
		],
		[
			{ kind: 'write-failed', file: 'markdown', step: 'write', change: 'unconfirmed', issue },
			`Schrijver could not write the manuscript file, and the copy in the folder may have changed. It broke. ${OPEN_HERE}`
		],
		[
			{ kind: 'write-failed', file: 'markdown', step: 'check', change: 'none', issue },
			`Schrijver could not finish saving the manuscript file. It broke. ${OPEN_HERE}`
		],
		[
			{
				kind: 'write-failed',
				file: 'notes',
				step: 'close',
				change: 'unconfirmed',
				issue,
				cleanupIssue: { ...issue, message: 'That broke too' }
			},
			`Your text was saved, but Schrijver could not finish saving the notes file, and the copy in the folder may have changed. It broke. Cancelling the unfinished save also failed. That broke too. ${OPEN_HERE}`
		],
		[
			{ kind: 'failed', stage: 'read', issue, cleanupIssue: { ...issue, message: 'So did this' } },
			'Schrijver could not read the saved work. It broke. Cleaning up after the error also failed. So did this.'
		]
	])('names what was saved and what may have changed for %j', (outcome, message) => {
		expect(notices({ outcome }).actionProblem).toBe(message);
	});

	it('offers to restore the recovery copy only while there is one', () => {
		const paused = (observed: object) =>
			notices({ recovery: { permission: 'choice-required', observed } }).recoveryProblem;
		expect(paused({ kind: 'readable', record: {} })).toBe(
			'The recovery copy holds work from another tab or an earlier session, and automatic recovery is paused here. Restore that copy or keep this tab’s work.'
		);
		expect(paused({ kind: 'absent' })).toBe(
			'The recovery copy was cleared outside this tab, and automatic recovery is paused here. Keep this tab’s work to start it again.'
		);
	});
});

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
