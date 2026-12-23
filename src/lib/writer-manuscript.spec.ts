import { Result } from 'effect';
import { describe, expect, it } from 'vite-plus/test';
import stored from './manuscript/fixtures/sidecar-v1.json';
import {
	addNote,
	attachNote,
	createManuscript,
	decodeRecovery,
	decodeSidecar,
	decodeSidecarJson,
	deleteNote,
	editText,
	encodeRecovery,
	encodeSidecar,
	resolveTextSelector,
	setNoteResolved,
	updateNoteBody
} from './writer-manuscript';
const now = '2026-10-16T00:00:00.000Z';
const text = 'First repeated phrase. Later repeated phrase.';
const context = { anchor: 0, head: 0, scrollTop: 0, outlineOpen: false, notesOpen: true };
const snapshot = { fileName: 'renamed.txt', context, updatedAt: now, revision: 1 };
const accepted = () => Result.getOrThrow(decodeSidecar(stored, text, 'renamed.txt')).manuscript;
const journal = () => ({
	version: 1,
	markdown: text,
	...snapshot,
	sidecar: encodeSidecar(accepted(), snapshot.fileName)
});

describe('v1 wire codec', () => {
	it('decodes note variants, rebinds filenames, and round-trips v1', () => {
		const manuscript = accepted();
		expect(manuscript.id).toBe('old identity');
		expect(manuscript.notes[0]).toMatchObject({
			kind: 'manuscript',
			id: 'note',
			createdAt: '2026-01-02T00:00:00.000Z',
			updatedAt: '2026-01-01T00:00:00.000Z'
		});
		expect(manuscript.notes[1]?.kind).toBe('annotation');
		expect(manuscript.notes[1]?.selection).toEqual({ from: 35, to: 50, quote: 'repeated phrase' });
		expect(manuscript.notes[2]?.selection).toEqual(stored.notes[2]?.selection);
		const wire = encodeSidecar(manuscript, 'renamed.txt');
		expect(wire.markdownFile).toBe('renamed.txt');
		expect(wire.notes[0]).not.toHaveProperty('kind');
		expect(Result.getOrThrow(decodeSidecar(wire, text, 'renamed.txt')).manuscript).toEqual(
			manuscript
		);
		expect(
			manuscript.notes[1]?.selection && resolveTextSelector(manuscript.notes[1].selection, text)
		).toEqual({ from: 29, to: 44 });
		expect(
			manuscript.notes[2]?.selection && resolveTextSelector(manuscript.notes[2].selection, text)
		).toBeUndefined();
	});
	it.each([
		{ from: 0.5, to: 1.5, quote: 'x' },
		{ from: Infinity, to: Infinity, quote: 'old' },
		{ from: NaN, to: 1, quote: 'x' },
		{ from: -1, to: 0, quote: 'x' },
		{ from: 2, to: 1, quote: 'x' },
		{ from: 0, to: 2, quote: 'x' },
		null,
		{ from: 0, to: 0, quote: '', prefix: 7 },
		{ from: 0, to: 0, quote: '', suffix: null }
	])('rejects unsafe or malformed anchors: %j', (selection) => {
		expect(
			Result.isFailure(
				decodeSidecar({ ...stored, notes: [{ ...stored.notes[0], selection }] }, text, 'a.md')
			)
		).toBe(true);
	});
	it.each(['', 'yesterday', '2026-01-01', '2026-01-01T00:00:00Z', '2026-02-30T00:00:00.000Z'])(
		'rejects note timestamp %j',
		(createdAt) => {
			const note = { ...stored.notes[0], createdAt };
			expect(Result.isFailure(decodeSidecar({ ...stored, notes: [note] }, text, 'a.md'))).toBe(
				true
			);
		}
	);
	it('rejects duplicate identities without changing source bytes or accepted work', () => {
		const manuscript = accepted();
		const bytes = JSON.stringify({ ...stored, notes: [stored.notes[0], stored.notes[0]] });
		const result = decodeSidecarJson(bytes, 'replacement', 'new.md');
		expect(Result.isFailure(result) && result.failure).toMatchObject({
			reason: 'duplicate-id',
			input: bytes
		});
		expect(manuscript).toEqual(accepted());
		expect(bytes).toBe(JSON.stringify({ ...stored, notes: [stored.notes[0], stored.notes[0]] }));
	});
	it('accepts finite integer offsets/revisions outside the safe-integer range', () => {
		const large = Number.MAX_SAFE_INTEGER + 1;
		const value = {
			...stored,
			notes: [{ ...stored.notes[0], selection: { from: large, to: large, quote: 'deleted' } }]
		};
		expect(Result.isSuccess(decodeSidecar(value, '', 'a.md'))).toBe(true);
		expect(
			Result.isSuccess(decodeRecovery(JSON.stringify({ ...journal(), revision: large })))
		).toBe(true);
	});
	it.each([-1, -1.5, 0.5, Infinity])(
		'rejects invalid recovery revision %s and keeps input',
		(revision) => {
			const bytes = JSON.stringify({ ...journal(), revision });
			const decoded = decodeRecovery(bytes);
			expect(Result.isFailure(decoded) && decoded.failure.input).toBe(bytes);
		}
	);
	it('distinguishes absent, malformed, and valid recovery and normalizes stale navigation', () => {
		expect(Result.getOrThrow(decodeRecovery(null))).toBeUndefined();
		expect(Result.isFailure(decodeRecovery(''))).toBe(true);
		expect(Result.isFailure(decodeRecovery('{bad'))).toBe(true);
		const wire = {
			...journal(),
			markdown: 'x',
			context: { ...context, anchor: -3, head: 999, scrollTop: 12.5, activeNoteId: 'gone' }
		};
		const restored = Result.getOrThrow(decodeRecovery(JSON.stringify(wire)));
		if (!restored) {
			throw new Error('Expected recovery');
		}
		expect(restored.context).toEqual({ ...context, head: 1, scrollTop: 12.5 });
		const unusable = JSON.stringify({
			...wire,
			context: { ...context, anchor: 1.5, head: 1, scrollTop: -1 }
		});
		expect(Result.getOrThrow(decodeRecovery(unusable))?.context).toEqual({ ...context, head: 1 });
		for (const malformed of [
			{ ...wire, context: { ...context, anchor: 'bad' } },
			{ ...wire, context: { ...context, activeNoteId: 42 } },
			{ ...wire, baselineHash: 7 }
		]) {
			expect(
				Result.isFailure(decodeRecovery(JSON.stringify(malformed))),
				JSON.stringify(malformed)
			).toBe(true);
		}
	});
	it('encodes accepted recovery snapshots as v1 and restores the same manuscript', () => {
		const encoded = Result.getOrThrow(
			encodeRecovery(accepted(), { ...snapshot, context: { ...context, activeNoteId: 'note' } })
		).raw;
		const restored = Result.getOrThrow(decodeRecovery(encoded));
		expect(restored?.manuscript).toEqual(accepted());
		expect(restored?.context.activeNoteId).toBe('note');
		expect(encoded).toContain('"version":1');
		expect(encoded).not.toContain('"kind"');
		expect(Result.isFailure(encodeRecovery(accepted(), { ...snapshot, revision: -1 }))).toBe(true);
	});

	it('returns the record that decoding its bytes yields, with navigation normalized', () => {
		const { raw, record } = Result.getOrThrow(
			encodeRecovery(accepted(), {
				...snapshot,
				baselineHash: 'hash',
				context: { ...context, anchor: 999, head: NaN, scrollTop: -1, activeNoteId: 'gone' }
			})
		);
		expect(Result.getOrThrow(decodeRecovery(raw))).toEqual(record);
		expect(record.context).toEqual({ ...context, anchor: text.length });
	});

	it('normalizes overflowed numeric navigation but rejects overflowed anchors/revisions', () => {
		const bytes = JSON.stringify(journal())
			.replace('"anchor":0', '"anchor":1e400')
			.replace('"scrollTop":0', '"scrollTop":1e400');
		const restored = Result.getOrThrow(decodeRecovery(bytes));
		if (!restored) {
			throw new Error('Expected recovery');
		}
		expect(restored.context.anchor).toBe(0);
		expect(restored.context.scrollTop).toBe(0);
		expect(
			Result.isFailure(
				decodeRecovery(JSON.stringify(journal()).replace('"revision":1', '"revision":1e400'))
			)
		).toBe(true);
		expect(
			Result.isFailure(
				decodeSidecarJson(JSON.stringify(stored).replace('"from":35', '"from":1e400'), text, 'a.md')
			)
		).toBe(true);
	});
});

describe('immutable manuscript operations', () => {
	it('creates, types, resolves, reattaches, and deletes without mutating snapshots', () => {
		const blank = createManuscript('new', 'Draft passage');
		const added = Result.getOrThrow(addNote(blank, { id: 'one', now }));
		const typed = Result.getOrThrow(updateNoteBody(added, 'one', 'A thought', now));
		const attached = Result.getOrThrow(attachNote(typed, 'one', { from: 0, to: 5 }, now));
		const resolved = Result.getOrThrow(setNoteResolved(attached, 'one', true, now));
		const deleted = Result.getOrThrow(deleteNote(resolved, 'one'));
		expect(blank.notes).toHaveLength(0);
		expect(added.notes[0]?.body).toBe('');
		expect(typed.notes[0]?.kind).toBe('manuscript');
		expect(attached.notes[0]).toMatchObject({
			kind: 'annotation',
			resolved: false,
			selection: { from: 0, to: 5, quote: 'Draft' }
		});
		expect(resolved.notes[0]?.resolved).toBe(true);
		expect(deleted.notes).toHaveLength(0);
		expect(Object.isFrozen(attached)).toBe(true);
		expect(Object.isFrozen(attached.notes)).toBe(true);
		expect(Object.isFrozen(attached.notes[0])).toBe(true);
		expect(Object.isFrozen(attached.notes[0]?.selection)).toBe(true);
	});
	it('returns explicit failures for invalid creation and missing/duplicate IDs', () => {
		const blank = createManuscript('new', 'Draft');
		const manuscript = Result.getOrThrow(
			addNote(blank, { id: 'one', now, selection: { from: 0, to: 5 } })
		);
		expect(Result.isFailure(addNote(manuscript, { id: 'one', now }))).toBe(true);
		expect(Result.isFailure(addNote(blank, { id: 'two', now: 'yesterday' }))).toBe(true);
		expect(
			Result.isFailure(addNote(blank, { id: 'two', now, selection: { from: 0, to: 0 } }))
		).toBe(true);
		expect(Result.isFailure(attachNote(manuscript, 'one', { from: 0, to: 6 }, now))).toBe(true);
		expect(Result.isFailure(updateNoteBody(manuscript, 'gone', '', now))).toBe(true);
		expect(Result.isFailure(setNoteResolved(manuscript, 'gone', true, now))).toBe(true);
		expect(Result.isFailure(deleteNote(manuscript, 'gone'))).toBe(true);
	});
	it('remaps resolved annotations, preserves orphan quotes and timestamps, and recaptures context', () => {
		const manuscript = accepted();
		const moved = Result.getOrThrow(
			editText(manuscript, 'new ' + text, [{ id: 'historical', from: 33, to: 48 }])
		);
		expect(moved.notes[1]?.selection).toMatchObject({ from: 33, to: 48, quote: 'repeated phrase' });
		expect(moved.notes[0]).toBe(manuscript.notes[0]);
		const appended = Result.getOrThrow(
			editText(moved, `new ${text} More text, well past the annotation’s context.`, [
				{ id: 'historical', from: 33, to: 48 }
			])
		);
		const extended = Result.getOrThrow(
			editText(appended, `${appended.text}!`, [{ id: 'historical', from: 33, to: 48 }])
		);
		expect(extended.notes[1]).toBe(appended.notes[1]);
		expect(moved.notes[1]?.updatedAt).toBe('2026-01-04T00:00:00.000Z');
		expect(moved.notes[2]?.selection).toEqual(manuscript.notes[2]?.selection);
		const collapsed = Result.getOrThrow(
			editText(moved, '', [{ id: 'historical', from: 0, to: 0 }])
		);
		expect(collapsed.notes[1]?.selection).toMatchObject({
			from: 0,
			to: 0,
			quote: 'repeated phrase'
		});
		expect(manuscript.notes[1]?.selection?.from).toBe(35);
		expect(
			Result.isFailure(editText(manuscript, '', [{ id: 'historical', from: 0.5, to: 1 }]))
		).toBe(true);
		expect(Result.isFailure(editText(manuscript, '', [{ id: 'collapsed', from: 0, to: 0 }]))).toBe(
			true
		);
	});
});
