import { Result } from 'effect';
import { describe, expect, it } from 'vite-plus/test';
import {
	planHemingwayTransaction,
	projectFocusRanges,
	projectNoteAnchor,
	projectReviewRanges,
	projectSyntaxRanges,
	resolvedAnnotationPassages,
	type HemingwayTransactionFacts
} from './writer-editor-rules';
import { addNote, createManuscript, editText, setNoteResolved } from './writer-manuscript';
import { activeParagraphRange, activeSentenceRange, resolveSentenceSegmentation } from './writing';

const endSelection = [{ anchor: 5, head: 5 }];
const baseHemingwayFacts: HemingwayTransactionFacts = {
	enabled: true,
	disabling: false,
	event: 'other',
	documentEnd: 5,
	newDocumentEnd: 5,
	changes: [],
	selectionSet: false,
	selection: endSelection
};

describe('Hemingway transaction plans', () => {
	it('passes ordinary transactions while off or being disabled', () => {
		expect(
			planHemingwayTransaction({ ...baseHemingwayFacts, enabled: false, event: 'undo' })
		).toEqual({ kind: 'pass' });
		expect(
			planHemingwayTransaction({ ...baseHemingwayFacts, disabling: true, event: 'redo' })
		).toEqual({ kind: 'pass' });
	});

	it('consumes undo and redo with one cursor at the previous document end', () => {
		for (const event of ['undo', 'redo'] as const) {
			expect(planHemingwayTransaction({ ...baseHemingwayFacts, event })).toEqual({
				kind: 'reset',
				anchor: 5
			});
		}
	});

	it('accepts nonempty append and composition replacement of the ending suffix', () => {
		expect(
			planHemingwayTransaction({
				...baseHemingwayFacts,
				newDocumentEnd: 7,
				changes: [{ from: 5, to: 5, insertedLength: 2 }]
			})
		).toEqual({ kind: 'accept-at-end', anchor: 7 });
		expect(
			planHemingwayTransaction({
				...baseHemingwayFacts,
				event: 'composition',
				newDocumentEnd: 6,
				changes: [{ from: 3, to: 5, insertedLength: 3 }]
			})
		).toEqual({ kind: 'accept-at-end', anchor: 6 });
	});

	it('rejects deletion, interior insertion, replacement, and any mixed invalid change', () => {
		for (const changes of [
			[{ from: 4, to: 5, insertedLength: 0 }],
			[{ from: 2, to: 2, insertedLength: 1 }],
			[{ from: 3, to: 5, insertedLength: 2 }],
			[
				{ from: 2, to: 2, insertedLength: 1 },
				{ from: 5, to: 5, insertedLength: 1 }
			]
		]) {
			expect(planHemingwayTransaction({ ...baseHemingwayFacts, changes })).toEqual({
				kind: 'reset',
				anchor: 5
			});
		}
		expect(
			planHemingwayTransaction({
				...baseHemingwayFacts,
				event: 'composition',
				changes: [{ from: 2, to: 4, insertedLength: 2 }]
			})
		).toEqual({ kind: 'reset', anchor: 5 });
	});

	it('keeps one cursor at the end and leaves an unchanged end selection alone', () => {
		for (const selection of [
			[{ anchor: 0, head: 0 }],
			[{ anchor: 4, head: 5 }],
			[
				{ anchor: 1, head: 1 },
				{ anchor: 5, head: 5 }
			]
		]) {
			expect(
				planHemingwayTransaction({ ...baseHemingwayFacts, selectionSet: true, selection })
			).toEqual({ kind: 'accept-at-end', anchor: 5 });
		}
		expect(planHemingwayTransaction({ ...baseHemingwayFacts, selectionSet: true })).toEqual({
			kind: 'pass'
		});
		expect(planHemingwayTransaction(baseHemingwayFacts)).toEqual({ kind: 'pass' });
	});
});

describe('annotation projections', () => {
	it('supplies located passages even for resolved annotations and retains immutable note metadata', () => {
		const text = `${'p'.repeat(40)}Draft${'s'.repeat(40)}`;
		const initial = Result.getOrThrow(
			addNote(createManuscript('manuscript', text), {
				id: 'annotation',
				now: '2026-10-18T00:00:00.000Z',
				body: 'Review',
				selection: { from: 40, to: 45 }
			})
		);
		const resolved = Result.getOrThrow(
			setNoteResolved(initial, 'annotation', true, '2026-10-18T01:00:00.000Z')
		);
		const passage = resolvedAnnotationPassages(resolved.notes, text);
		expect(passage).toEqual([{ id: 'annotation', from: 40, to: 45 }]);
		const changedText = text.slice(0, 42) + 'X' + text.slice(42);
		const edited = Result.getOrThrow(
			editText(resolved, changedText, [{ id: 'annotation', from: 40, to: 46 }])
		);
		expect(edited.notes[0]?.selection).toEqual({
			from: 40,
			to: 46,
			quote: 'DrXaft',
			prefix: 'p'.repeat(32),
			suffix: 's'.repeat(32)
		});
		expect(edited.notes[0]?.createdAt).toBe(initial.notes[0]?.createdAt);
		expect(edited.notes[0]?.updatedAt).toBe(resolved.notes[0]?.updatedAt);
		expect(initial.notes[0]?.selection?.quote).toBe('Draft');
		expect(Object.isFrozen(initial.notes[0]?.selection)).toBe(true);
		const note = edited.notes[0];
		if (!note) {
			throw new Error('Expected annotation');
		}
		expect(projectNoteAnchor(note, changedText)).toEqual({
			anchorLabel: 'DrXaft',
			orphaned: false,
			range: { from: 40, to: 46 }
		});
	});

	it('keeps collapsed annotations orphaned with historical quote/context and timestamps', () => {
		const initial = Result.getOrThrow(
			addNote(createManuscript('manuscript', 'Before Draft After'), {
				id: 'annotation',
				now: '2026-10-18T00:00:00.000Z',
				selection: { from: 7, to: 12 }
			})
		);
		const edited = Result.getOrThrow(
			editText(initial, 'Before  After', [{ id: 'annotation', from: 7, to: 7 }])
		);
		const note = edited.notes[0];
		expect(note?.selection).toEqual({ ...initial.notes[0]?.selection, from: 7, to: 7 });
		expect(note?.updatedAt).toBe(initial.notes[0]?.updatedAt);
		expect(resolvedAnnotationPassages(edited.notes, edited.text)).toEqual([]);
		if (!note) {
			throw new Error('Expected annotation');
		}
		expect(projectNoteAnchor(note, edited.text)).toEqual({
			anchorLabel: '"Draft"',
			orphaned: true
		});
	});

	it('locates historical offsets before exposing live passages and presents manuscript notes separately', () => {
		const initial = Result.getOrThrow(
			addNote(createManuscript('manuscript', 'Draft'), {
				id: 'annotation',
				now: '2026-10-18T00:00:00.000Z',
				selection: { from: 0, to: 5 }
			})
		);
		expect(resolvedAnnotationPassages(initial.notes, 'An old Draft')).toEqual([
			{ id: 'annotation', from: 7, to: 12 }
		]);
		expect(resolvedAnnotationPassages(initial.notes, 'Missing')).toEqual([]);
		const withNote = Result.getOrThrow(
			addNote(initial, { id: 'note', now: '2026-10-18T00:00:00.000Z' })
		);
		const note = withNote.notes[1];
		if (!note) {
			throw new Error('Expected manuscript note');
		}
		expect(projectNoteAnchor(note, withNote.text)).toEqual({
			anchorLabel: 'Manuscript note',
			orphaned: false
		});
	});
});

describe('analysis range projections', () => {
	it('clamps and trims review ranges, preserving informational messages and masked offsets', () => {
		const prose = '   Very weak.  ';
		const suggestions = [
			{ index: -4, offset: 100, reason: 'Use a stronger word.' },
			{ index: 0, offset: 3, reason: 'Masked Markdown' },
			{ index: 100, offset: 1, reason: 'Past end' },
			{ index: 8, offset: -4, reason: 'Reversed' },
			{ index: Number.NaN, offset: 4, reason: 'Malformed' }
		];
		expect(projectReviewRanges(prose, suggestions)).toEqual([
			{
				from: 3,
				to: 13,
				severity: 'info',
				markClass: 'cm-prose-diagnostic',
				message: 'Use a stronger word.'
			}
		]);
		expect(suggestions[0]?.index).toBe(-4);
	});

	it('chooses syntax priority before enabled checks and drops invalid/masked ranges', () => {
		const enabled = { Adjective: false, Noun: true, Adverb: true, Verb: true, Conjunction: true };
		const terms = [
			{ tags: ['Noun', 'Adjective'], offset: { start: 2, length: 4 } },
			{ tags: ['Verb', 'Noun'], offset: { start: -2, length: 10 } },
			{ tags: ['Adverb'], offset: { start: 8, length: 100 } },
			{ tags: ['Verb'], offset: { start: 0, length: 2 } },
			{ tags: ['Noun'], offset: { start: 3, length: 0 } },
			{ tags: ['Unknown'], offset: { start: 3, length: 2 } },
			{ tags: ['Noun'] }
		];
		expect(projectSyntaxRanges('  quiet quickly  ', terms, enabled)).toEqual([
			{ from: 2, to: 7, part: 'Noun' },
			{ from: 8, to: 15, part: 'Adverb' }
		]);
		expect(enabled.Adjective).toBe(false);
	});
});

describe('focus projections', () => {
	it('projects ordered dim and context ranges while preserving blank-line focus', () => {
		const text = 'Before.\n\nFirst. Second.\n\nAfter.';
		const paragraph = activeParagraphRange(text, 18);
		const sentence = activeSentenceRange(text, 18, resolveSentenceSegmentation());
		expect(projectFocusRanges(text.length, paragraph, sentence, 'sentence')).toEqual([
			{ from: 0, to: 9, kind: 'dim' },
			{ from: 9, to: 16, kind: 'context' },
			{ from: 23, to: 31, kind: 'dim' }
		]);
		expect(projectFocusRanges(text.length, paragraph, sentence, 'paragraph')).toEqual([
			{ from: 0, to: 9, kind: 'dim' },
			{ from: 23, to: 31, kind: 'dim' }
		]);
		const blank = activeParagraphRange(text, 8);
		expect(projectFocusRanges(text.length, blank, blank, 'sentence')).toEqual([
			{ from: 0, to: 8, kind: 'dim' },
			{ from: 8, to: 31, kind: 'dim' }
		]);
		expect(projectFocusRanges(0, { from: 0, to: 0 }, { from: 0, to: 0 }, 'sentence')).toEqual([]);
		expect(projectFocusRanges(text.length, paragraph, sentence, 'all')).toEqual([]);
	});
});
