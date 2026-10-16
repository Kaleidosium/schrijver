import { Result } from 'effect';
import { describe, expect, it } from 'vite-plus/test';
import {
	addNote,
	createManuscript,
	decodeRecovery,
	editText,
	encodeRecovery
} from './writer-manuscript';
import {
	acceptEdit,
	captureSave,
	chooseReplacement,
	completedFiles,
	completeSave,
	finishPreparation,
	isDirty,
	prepareWork,
	recoveredWork,
	reconnectDecision,
	reconnectWork,
	replaceWork,
	requestAction,
	startPersistence,
	type FileEvidence,
	type PairLocation,
	type PersistenceState,
	type SaveOutcome
} from './writer-persistence';

const now = '2026-10-17T00:00:00.000Z';
const location: PairLocation = {
	id: 'active',
	markdownName: 'draft.md',
	notesName: 'draft.notes.json'
};
const candidate: PairLocation = {
	id: 'candidate',
	markdownName: 'other.txt',
	notesName: 'other.notes.json'
};
const pair: FileEvidence = {
	kind: 'pair',
	markdown: 'original text bytes',
	notes: 'original notes bytes'
};
const manuscript = () => createManuscript('manuscript', 'A');
const initial = () =>
	startPersistence(
		Result.getOrThrow(
			prepareWork(manuscript(), 'session', 0, { kind: 'opened', location, evidence: pair })
		)
	);
const edit = (state: PersistenceState, text: string, revision: number) =>
	Result.getOrThrow(
		acceptEdit(state, Result.getOrThrow(editText(state.work.manuscript, text, [])), revision)
	);
const save = (state: PersistenceState, target = location) =>
	Result.getOrThrow(
		captureSave(requestAction(state, 'save', 'save-as').state, target, {
			markdown: 'snapshot text',
			notes: 'snapshot notes'
		})
	);
const dirty = () => edit(initial(), 'B', 1);
const replacement = () => requestAction(dirty(), 'replace', 'new').state;
const saveBeforeReplacement = () =>
	Result.getOrThrow(
		captureSave(Result.getOrThrow(chooseReplacement(replacement(), 'save')), candidate, {
			markdown: 'B',
			notes: 'notes B'
		})
	);
const issue = { kind: 'expected', reason: 'io', message: 'write failed' } as const;

describe('snapshot saves', () => {
	it('acknowledges A while text and note edits B remain dirty; snapshots never change', () => {
		const saving = save(initial());
		if (saving.action.kind !== 'saving') {
			throw new Error('Expected snapshot');
		}
		const snapshot = saving.action.snapshot;
		const textEdit = edit(saving, 'B', 1);
		const notes = Result.getOrThrow(
			addNote(textEdit.work.manuscript, { id: 'note', now, body: 'B note' })
		);
		const latest = Result.getOrThrow(acceptEdit(textEdit, notes, 2));
		const finished = completeSave(latest, 'save', { kind: 'saved' }).state;
		expect(finished.work.baseline?.version.manuscript).toBe(snapshot.manuscript);
		expect(finished.work.manuscript).toBe(notes);
		expect(isDirty(finished.work)).toBe(true);
		expect(snapshot.manuscript.text).toBe('A');
		expect(snapshot.manuscript.notes).toEqual([]);
		expect(snapshot.revision).toBe(0);
		expect(Object.isFrozen(snapshot)).toBe(true);
		expect(Object.isFrozen(snapshot.location)).toBe(true);
		expect(isDirty(saving.work)).toBe(false);
	});
	it('adopts a candidate location only after the whole pair commits, even with later edits', () => {
		const saving = save(dirty(), candidate);
		expect(saving.work.location).toEqual(location);
		const newer = edit(saving, 'C', 2);
		const finished = completeSave(newer, 'save', { kind: 'saved' }).state;
		expect(finished.work.location).toEqual(candidate);
		expect(finished.work.baseline?.version.revision).toBe(1);
		expect(finished.work.revision).toBe(2);
		expect(isDirty(finished.work)).toBe(true);
		expect(saving.work.location).toEqual(location);
	});
	it.each<SaveOutcome>([
		{ kind: 'cancelled', stage: 'picker' },
		{ kind: 'downloads-requested' },
		{ kind: 'failed', stage: 'permission', issue: { ...issue, reason: 'permission-denied' } },
		{ kind: 'write-failed', file: 'markdown', step: 'open', change: 'none', issue },
		{ kind: 'write-failed', file: 'markdown', step: 'write', change: 'unconfirmed', issue },
		{ kind: 'write-failed', file: 'notes', step: 'open', change: 'none', issue },
		{
			kind: 'write-failed',
			file: 'notes',
			step: 'close',
			change: 'unconfirmed',
			issue,
			cleanupIssue: { ...issue, kind: 'defect', message: 'abort also failed' }
		}
	])(
		'retains accepted work, baseline, active location and snapshots on $kind ($file $step)',
		(outcome) => {
			const saving = save(dirty(), candidate);
			const before = JSON.stringify(saving);
			const finished = completeSave(saving, 'save', outcome).state;
			expect(finished.work).toBe(saving.work);
			expect(isDirty(finished.work)).toBe(true);
			expect(JSON.stringify(saving)).toBe(before);
			expect(completedFiles(outcome)).toEqual(
				outcome.kind === 'write-failed' && outcome.file === 'notes' ? ['markdown'] : []
			);
		}
	);
	it('ignores another action while busy and stale or duplicate completions', () => {
		const saving = save(dirty());
		expect(requestAction(saving, 'other', 'open')).toEqual({ kind: 'busy', state: saving });
		expect(completeSave(saving, 'old', { kind: 'saved' })).toEqual({
			kind: 'stale',
			state: saving
		});
		const done = completeSave(saving, 'save', { kind: 'saved' }).state;
		expect(completeSave(done, 'save', { kind: 'saved' })).toEqual({ kind: 'stale', state: done });
		expect(isDirty(done.work)).toBe(false);
		expect(completedFiles({ kind: 'saved' })).toEqual(['markdown', 'notes']);
	});
	it('does not treat an interrupted write as picker cancellation', () => {
		const saving = save(dirty());
		expect(finishPreparation(saving, 'save', { kind: 'cancelled', stage: 'picker' }).kind).toBe(
			'stale'
		);
		const outcome: SaveOutcome = {
			kind: 'write-failed',
			file: 'notes',
			step: 'write',
			change: 'unconfirmed',
			issue: { ...issue, reason: 'interrupted' }
		};
		expect(completeSave(saving, 'save', outcome).state.work).toBe(saving.work);
		expect(completedFiles(outcome)).toEqual(['markdown']);
	});
});

describe('replacement gate', () => {
	it('protects blank and note-only dirty manuscripts and does not infer equality from undo', () => {
		const blank = startPersistence(
			Result.getOrThrow(prepareWork(createManuscript('blank'), 'blank-session', 0, { kind: 'new' }))
		);
		const noted = Result.getOrThrow(
			acceptEdit(blank, Result.getOrThrow(addNote(blank.work.manuscript, { id: 'n', now })), 1)
		);
		expect(requestAction(noted, 'new', 'new').state.action.kind).toBe('decide-replacement');
		const whitespace = edit(blank, '   ', 1);
		expect(requestAction(whitespace, 'open', 'open').state.action.kind).toBe('decide-replacement');
		const undone = edit(whitespace, '', 2);
		expect(isDirty(undone.work)).toBe(true);
		expect(blank.work.location).toBeNull();
	});
	it.each<SaveOutcome>([
		{ kind: 'downloads-requested' },
		{ kind: 'cancelled', stage: 'name' },
		{ kind: 'failed', stage: 'prepare', issue },
		{ kind: 'write-failed', file: 'notes', step: 'close', change: 'unconfirmed', issue }
	])('keeps replacement outstanding after $kind', (outcome) => {
		const saving = saveBeforeReplacement();
		const done = completeSave(saving, 'replace', outcome).state;
		expect(done.work).toBe(saving.work);
		expect(done.action.kind).toBe('decide-replacement');
		expect(Result.isFailure(replaceWork(done, 'replace', initial().work))).toBe(true);
	});
	it.each<Extract<SaveOutcome, { kind: 'cancelled' | 'failed' }>>([
		{ kind: 'cancelled', stage: 'picker' },
		{ kind: 'failed', stage: 'permission', issue }
	])('keeps the decision outstanding on save preparation $kind', (outcome) => {
		const preparing = Result.getOrThrow(chooseReplacement(replacement(), 'save'));
		const done = finishPreparation(preparing, 'replace', outcome).state;
		expect(done.work).toBe(preparing.work);
		expect(done.action.kind).toBe('decide-replacement');
	});
	it('proceeds after a complete current save, but later edits require another decision', () => {
		const saving = saveBeforeReplacement();
		const done = completeSave(saving, 'replace', { kind: 'saved' }).state;
		expect(done.action.kind).toBe('replace-ready');
		const newer = completeSave(edit(saving, 'newer', 2), 'replace', { kind: 'saved' }).state;
		expect(newer.action.kind).toBe('decide-replacement');
		expect(isDirty(newer.work)).toBe(true);
		const fresh = Result.getOrThrow(
			prepareWork(createManuscript('new'), 'new-session', 0, { kind: 'new' })
		);
		expect(Result.getOrThrow(replaceWork(done, 'replace', fresh))).toEqual({
			state: startPersistence(fresh),
			session: 'fresh-history-clear-note-selection'
		});
	});
	it('rechecks edits after clean or explicitly discarded work waits for Open', () => {
		const ready = Result.getOrThrow(chooseReplacement(replacement(), 'discard'));
		expect(ready.action.kind).toBe('replace-ready');
		expect(edit(ready, 'later', 2).action.kind).toBe('decide-replacement');
		const cleanOpen = requestAction(initial(), 'open', 'open').state;
		expect(edit(cleanOpen, 'later', 1).action.kind).toBe('decide-replacement');
	});
	it('keeps work unchanged on Cancel and failed Open read/decode; no candidate can bypass the gate', () => {
		const pending = replacement();
		expect(Result.getOrThrow(chooseReplacement(pending, 'cancel')).work).toBe(pending.work);
		expect(Result.isFailure(replaceWork(pending, 'replace', initial().work))).toBe(true);
		for (const stage of ['read', 'parse'] as const) {
			const done = finishPreparation(pending, 'replace', { kind: 'failed', stage, issue }).state;
			expect(done.work).toBe(pending.work);
			expect(done.action.kind).toBe('idle');
		}
	});
});

describe('reconnect evidence and session decisions', () => {
	const recovery = () => {
		const raw = Result.getOrThrow(
			encodeRecovery(manuscript(), {
				fileName: 'draft.md',
				baselineHash: 'original text bytes',
				updatedAt: now,
				revision: 99,
				context: { anchor: 0, head: 0, scrollTop: 0, outlineOpen: false, notesOpen: true }
			})
		);
		const record = Result.getOrThrow(decodeRecovery(raw));
		if (!record) {
			throw new Error('Expected recovery');
		}
		return record;
	};
	it('legacy baselineHash is text-only and cannot prove the original notes version', () => {
		const restored = Result.getOrThrow(recoveredWork(recovery(), 'restored', 0));
		expect(restored.original).toEqual({ kind: 'text', markdown: 'original text bytes' });
		expect(isDirty(restored)).toBe(true);
		expect(reconnectDecision(restored, initial().work)).toBe('choice-required');
		const opening = requestAction(startPersistence(restored), 'open', 'open').state;
		expect(Result.isFailure(reconnectWork(opening, initial().work, 'matching-original'))).toBe(
			true
		);
		expect(
			Result.getOrThrow(reconnectWork(opening, initial().work, 'keep-recovered')).session
		).toBe('retain-history-and-selection');
	});
	it('requires actual identity and both known original file fingerprints, keeping recovered edits/history', () => {
		const restored = Result.getOrThrow(
			recoveredWork(recovery(), 'restored', 0, {
				manuscriptId: 'manuscript',
				evidence: { kind: 'pair', markdown: 'original text bytes', notes: 'original notes bytes' }
			})
		);
		const current = edit(startPersistence(restored), 'recovered edits', 1);
		const opened = requestAction(current, 'open', 'open').state;
		expect(reconnectDecision(opened.work, initial().work)).toBe('matching-original');
		const connected = Result.getOrThrow(reconnectWork(opened, initial().work, 'matching-original'));
		expect(connected.state.work.manuscript).toBe(current.work.manuscript);
		expect(connected.state.work.revision).toBe(1);
		expect(connected.state.work.baseline).toBeNull();
		expect(connected.session).toBe('retain-history-and-selection');
		const differentNotes = Result.getOrThrow(
			prepareWork(manuscript(), 'disk', 0, {
				kind: 'opened',
				location,
				evidence: { ...pair, notes: 'changed' }
			})
		);
		expect(reconnectDecision(opened.work, differentNotes)).toBe('choice-required');
		const differentIdentity = Result.getOrThrow(
			prepareWork(createManuscript('another', 'A'), 'disk', 0, {
				kind: 'opened',
				location,
				evidence: pair
			})
		);
		expect(reconnectDecision(opened.work, differentIdentity)).toBe('choice-required');
		expect(
			Result.isFailure(
				recoveredWork(recovery(), 'bad', 0, {
					manuscriptId: 'another',
					evidence: { kind: 'pair', markdown: 'x', notes: 'y' }
				})
			)
		).toBe(true);
	});
	it('explicit Keep attaches a differing location as dirty even after a previous current save', () => {
		const restored = startPersistence(Result.getOrThrow(recoveredWork(recovery(), 'restored', 0)));
		const saved = completeSave(save(restored), 'save', { kind: 'saved' }).state;
		expect(isDirty(saved.work)).toBe(false);
		const opening = requestAction(saved, 'open', 'open').state;
		const disk = Result.getOrThrow(
			prepareWork(manuscript(), 'disk', 0, {
				kind: 'opened',
				location: candidate,
				evidence: { kind: 'pair', markdown: 'different', notes: 'different' }
			})
		);
		const connected = Result.getOrThrow(reconnectWork(opening, disk, 'keep-recovered')).state;
		expect(connected.work.location).toEqual(candidate);
		expect(isDirty(connected.work)).toBe(true);
		expect(
			Result.isFailure(
				reconnectWork(requestAction(initial(), 'open', 'open').state, disk, 'keep-recovered')
			)
		).toBe(true);
	});
});

describe('construction boundaries', () => {
	it('requires session identity, distinct file bindings, and a fresh replacement session', () => {
		expect(Result.isFailure(prepareWork(manuscript(), '', 0, { kind: 'new' }))).toBe(true);
		const invalidLocation = { ...location, notesName: location.markdownName };
		expect(
			Result.isFailure(
				prepareWork(manuscript(), 's', 0, {
					kind: 'opened',
					location: invalidLocation,
					evidence: pair
				})
			)
		).toBe(true);
		const preparing = requestAction(initial(), 'save', 'save').state;
		expect(
			Result.isFailure(captureSave(preparing, invalidLocation, { markdown: 'x', notes: 'y' }))
		).toBe(true);
		const ready = requestAction(initial(), 'open', 'open').state;
		expect(Result.isFailure(replaceWork(ready, 'open', ready.work))).toBe(true);
	});
	it.each([-1, NaN, Infinity, 0.5])(
		'rejects edit revision %s without altering work',
		(revision) => {
			const current = initial();
			expect(
				Result.isFailure(prepareWork(manuscript(), 'session', revision, { kind: 'new' }))
			).toBe(true);
			expect(Result.isFailure(acceptEdit(current, manuscript(), revision))).toBe(true);
			expect(current.work.revision).toBe(0);
		}
	);
	it('accepts finite integer revisions above the safe-integer limit and requires explicit advancement', () => {
		const revision = Number.MAX_SAFE_INTEGER + 1;
		const work = Result.getOrThrow(prepareWork(manuscript(), 'session', revision, { kind: 'new' }));
		expect(work.revision).toBe(revision);
		expect(Result.isFailure(acceptEdit(startPersistence(work), manuscript(), revision))).toBe(true);
		expect(
			Result.getOrThrow(acceptEdit(startPersistence(work), manuscript(), revision + 2)).work
				.revision
		).toBe(revision + 2);
		expect(Result.isFailure(acceptEdit(initial(), createManuscript('foreign'), 1))).toBe(true);
	});
});
