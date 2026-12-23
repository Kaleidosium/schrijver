import { Result } from 'effect';
import { describe, expect, it } from 'vite-plus/test';
import { addNote, createManuscript, editText, encodeRecovery } from './writer-manuscript';
import {
	acceptEdit,
	captureSave,
	chooseReplacement,
	completeSave,
	isDirty,
	prepareWork,
	replaceWork,
	requestAction,
	startPersistence,
	type PersistenceWork,
	type SaveOutcome
} from './writer-persistence';
import {
	completeRecoveryCleanup,
	completeRecoveryWrite,
	needsUnloadWarning,
	observeRecovery,
	planRecoveryCleanup,
	planRecoveryWrite,
	recoveryFreshness,
	recoveryUnavailable,
	restoreOtherCopy,
	startRecovery
} from './writer-recovery';

const now = '2026-10-17T00:00:00.000Z';
const context = { anchor: 0, head: 0, scrollTop: 0, outlineOpen: false, notesOpen: true };
const checkpoint = { fileName: 'draft.md', context, now, checkpointCounter: 41 };
const location = { id: 'files', markdownName: 'draft.md', notesName: 'draft.notes.json' };
const issue = { kind: 'expected', reason: 'unavailable', message: 'storage inaccessible' } as const;
const work = () =>
	Result.getOrThrow(prepareWork(createManuscript('m', 'A'), 'session', 7, { kind: 'new' }));
const raw = (identity = 'other', counter = 41, text = 'other copy') =>
	Result.getOrThrow(
		encodeRecovery(createManuscript(identity, text), {
			fileName: 'other.md',
			context,
			updatedAt: now,
			revision: counter
		})
	).raw;
const empty = () => observeRecovery(startRecovery(), null);
const writePlan = (recovery = empty(), current = work()) => {
	const decision = Result.getOrThrow(
		planRecoveryWrite(recovery, current, recovery.observed?.raw ?? null, checkpoint)
	);
	if (decision.kind !== 'write') {
		throw new Error('Expected recovery write');
	}
	return decision.plan;
};
const own = (current = work()) => {
	const recovery = empty();
	const plan = writePlan(recovery, current);
	return completeRecoveryWrite(recovery, plan, { kind: 'completed' });
};
const saved = (current: PersistenceWork, outcome: SaveOutcome = { kind: 'saved' }) => {
	const preparing = requestAction(startPersistence(current), 'save', 'save').state;
	const saving = Result.getOrThrow(
		captureSave(preparing, location, { markdown: 'saved-text', notes: 'saved-notes' })
	);
	return completeSave(saving, 'save', outcome).state.work;
};

describe('recovery observations and freshness', () => {
	it('distinguishes absence, unreadability, unobserved and access failure', () => {
		expect(recoveryFreshness(startRecovery(), work())).toBe('unobserved');
		expect(empty().observed).toEqual({ kind: 'absent', raw: null });
		expect(recoveryFreshness(empty(), work())).toBe('absent');
		const malformed = observeRecovery(startRecovery(), '{invalid');
		expect(malformed.observed).toMatchObject({ kind: 'unreadable', raw: '{invalid' });
		expect(recoveryFreshness(malformed, work())).toBe('blocked');
		const unavailable = recoveryUnavailable(malformed, issue);
		expect(unavailable.observed).toBe(malformed.observed);
		expect(recoveryFreshness(unavailable, work())).toBe('unavailable');
	});
	it('keeps edit revision separate from checkpoint counter and treats notes-only edits as stale', () => {
		const current = work();
		const recovery = own(current);
		expect(recovery.checkpoint?.counter).toBe(41);
		expect(recovery.checkpoint?.version.revision).toBe(7);
		expect(recoveryFreshness(recovery, current)).toBe('fresh');
		const noted = Result.getOrThrow(
			acceptEdit(
				startPersistence(current),
				Result.getOrThrow(addNote(current.manuscript, { id: 'n', now })),
				8
			)
		).work;
		expect(recoveryFreshness(recovery, noted)).toBe('stale');
		expect(needsUnloadWarning(recovery, noted)).toBe(true);
		expect(needsUnloadWarning(own(noted), noted)).toBe(false);
		expect(needsUnloadWarning(empty(), saved(noted))).toBe(false);
	});
	it.each([
		['same identity and equal counter', 'm', 41],
		['same identity and lower counter', 'm', 1],
		['different identity and equal counter', 'other', 41],
		['different identity and lower counter', 'other', 0]
	] as const)('pauses on changed raw observations: %s', (_label, identity, counter) => {
		const current = work();
		const recovery = own(current);
		const foreignRaw = raw(identity, counter);
		const conflict = observeRecovery(recovery, foreignRaw);
		expect(conflict.permission).toBe('choice-required');
		expect(recoveryFreshness(conflict, current)).toBe('blocked');
		expect(
			Result.getOrThrow(planRecoveryWrite(conflict, current, foreignRaw, checkpoint)).kind
		).toBe('paused');
		expect(
			planRecoveryCleanup(conflict, saved(current), foreignRaw, { kind: 'saved-current' }).kind
		).toBe('retain');
		expect(recoveryFreshness(recovery, current)).toBe('fresh');
	});
	it('compares bytes beyond content/revision, and treats unexpected slot deletion as a change', () => {
		const recovery = own();
		const previous = recovery.observed?.raw;
		if (!previous) {
			throw new Error('Expected raw');
		}
		expect(observeRecovery(recovery, previous).permission).toBe('automatic');
		expect(observeRecovery(recovery, `${previous}\n`).permission).toBe('choice-required');
		expect(observeRecovery(recovery, null).permission).toBe('choice-required');
		const changedBack = observeRecovery(observeRecovery(recovery, raw()), previous);
		expect(recoveryFreshness(changedBack, work())).toBe('blocked');
		expect(
			planRecoveryCleanup(changedBack, saved(work()), previous, { kind: 'saved-current' }).kind
		).toBe('retain');
	});
	it('requires read/reconciliation after access failure before resuming automatic writes', () => {
		const recovery = own();
		const unavailable = recoveryUnavailable(recovery, issue);
		expect(
			Result.getOrThrow(
				planRecoveryWrite(unavailable, work(), recovery.observed?.raw ?? null, checkpoint)
			).kind
		).toBe('paused');
		const same = observeRecovery(unavailable, recovery.observed?.raw ?? null);
		expect(same.access).toBe('available');
		expect(same.permission).toBe('automatic');
		const changed = observeRecovery(unavailable, raw());
		expect(changed.permission).toBe('choice-required');
		expect(changed.access).toBe('available');
	});
});

describe('explicit recovery choices and writes', () => {
	it('Keep This Tab covers only the observed copy; successful write resumes checkpointing', () => {
		const recovery = observeRecovery(own(), raw());
		const unseen = raw('unseen', 0);
		const changed = Result.getOrThrow(
			planRecoveryWrite(recovery, work(), unseen, checkpoint, 'keep-this-tab')
		);
		expect(changed.kind).toBe('paused');
		expect(changed.state.observed?.raw).toBe(unseen);
		const decision = Result.getOrThrow(
			planRecoveryWrite(recovery, work(), raw(), checkpoint, 'keep-this-tab')
		);
		if (decision.kind !== 'write') {
			throw new Error('Expected Keep write');
		}
		expect(recovery.permission).toBe('choice-required');
		const completed = completeRecoveryWrite(recovery, decision.plan, { kind: 'completed' });
		expect(completed.permission).toBe('automatic');
		expect(recoveryFreshness(completed, work())).toBe('fresh');
		expect(completeRecoveryWrite(changed.state, decision.plan, { kind: 'completed' })).toBe(
			changed.state
		);
	});
	it('preserves malformed bytes until explicit discard, and cannot overwrite newly unseen bytes', () => {
		const recovery = observeRecovery(startRecovery(), '{invalid');
		expect(
			Result.getOrThrow(planRecoveryWrite(recovery, work(), '{invalid', checkpoint)).kind
		).toBe('paused');
		expect(
			Result.getOrThrow(
				planRecoveryWrite(recovery, work(), '{invalid', checkpoint, 'keep-this-tab')
			).kind
		).toBe('paused');
		expect(
			Result.getOrThrow(
				planRecoveryWrite(recovery, work(), '{invalid', checkpoint, 'discard-unreadable')
			).kind
		).toBe('write');
		expect(
			Result.getOrThrow(
				planRecoveryWrite(recovery, work(), '{new-invalid', checkpoint, 'discard-unreadable')
			).kind
		).toBe('paused');
		expect(recovery.observed?.raw).toBe('{invalid');
	});
	it('failed writes preserve the old checkpoint and require another observation; invalid counters fail as values', () => {
		const recovery = own();
		const plan = writePlan(recovery);
		const failed = completeRecoveryWrite(recovery, plan, { kind: 'failed', issue });
		expect(failed.checkpoint).toBe(recovery.checkpoint);
		expect(failed.observed).toBe(recovery.observed);
		expect(failed.access).toBe('unavailable');
		expect(recoveryFreshness(failed, work())).toBe('unavailable');
		expect(
			Result.isFailure(
				planRecoveryWrite(empty(), work(), null, { ...checkpoint, checkpointCounter: -1 })
			)
		).toBe(true);
		expect(
			Result.isSuccess(
				planRecoveryWrite(empty(), work(), null, {
					...checkpoint,
					checkpointCounter: Number.MAX_SAFE_INTEGER + 1
				})
			)
		).toBe(true);
	});
	it('Restore Other Copy is a parsed candidate that still requires Save/Discard/Cancel', () => {
		const foreignRaw = raw();
		const recovery = observeRecovery(startRecovery(), foreignRaw);
		const restored = Result.getOrThrow(
			restoreOtherCopy(recovery, foreignRaw, 'restored-session', 0)
		);
		expect(isDirty(restored)).toBe(true);
		expect(restored.baseline).toBeNull();
		expect(restored.location).toBeNull();
		expect(recoveryFreshness(recovery, restored)).toBe('fresh');
		const edited = Result.getOrThrow(
			acceptEdit(
				startPersistence(work()),
				Result.getOrThrow(editText(work().manuscript, 'unsaved', [])),
				8
			)
		);
		const pending = requestAction(edited, 'restore', 'restore').state;
		expect(Result.isFailure(replaceWork(pending, 'restore', restored))).toBe(true);
		const ready = Result.getOrThrow(chooseReplacement(pending, 'discard'));
		const replacement = Result.getOrThrow(replaceWork(ready, 'restore', restored));
		expect(replacement.session).toBe('fresh-history-clear-note-selection');
		expect(replacement.state.work.manuscript.text).toBe('other copy');
		expect(recoveryFreshness(recovery, replacement.state.work)).toBe('fresh');
		expect(
			Result.getOrThrow(planRecoveryWrite(recovery, restored, foreignRaw, checkpoint)).kind
		).toBe('write');
		expect(Result.isFailure(restoreOtherCopy(recovery, raw('unseen'), 'restore', 0))).toBe(true);
		expect(
			Result.isFailure(
				restoreOtherCopy(observeRecovery(startRecovery(), '{bad'), '{bad', 'restore', 0)
			)
		).toBe(true);
	});
});

describe('eligible cleanup', () => {
	it('discarding this draft can clear only its own known checkpoint', () => {
		const current = work();
		const recovery = own(current);
		expect(
			planRecoveryCleanup(recovery, current, recovery.observed?.raw ?? null, {
				kind: 'discard-work'
			}).kind
		).toBe('remove');
		for (const actualRaw of [raw(), '{unreadable']) {
			const conflict = observeRecovery(recovery, actualRaw);
			expect(planRecoveryCleanup(conflict, current, actualRaw, { kind: 'discard-work' }).kind).toBe(
				'retain'
			);
		}
	});
	it('allows only an owned, observed record covered by a complete current save', () => {
		const current = work();
		const recovery = own(current);
		const actualRaw = recovery.observed?.raw ?? null;
		expect(planRecoveryCleanup(recovery, current, actualRaw, { kind: 'saved-current' }).kind).toBe(
			'retain'
		);
		const clean = saved(current);
		const decision = planRecoveryCleanup(recovery, clean, actualRaw, { kind: 'saved-current' });
		if (decision.kind !== 'remove') {
			throw new Error('Expected eligible cleanup');
		}
		const completed = completeRecoveryCleanup(recovery, decision.plan, { kind: 'completed' });
		expect(completed.observed).toEqual({ kind: 'absent', raw: null });
		expect(completed.checkpoint).toBeNull();
		expect(
			planRecoveryCleanup(recovery, clean, raw('unseen'), { kind: 'saved-current' }).kind
		).toBe('retain');
		const anotherSession = Result.getOrThrow(
			prepareWork(current.manuscript, 'different-session', 7, { kind: 'new' })
		);
		expect(
			planRecoveryCleanup(recovery, saved(anotherSession), actualRaw, { kind: 'saved-current' })
				.kind
		).toBe('retain');
	});
	it('retains newer checkpoints when an older save completes and on all incomplete save outcomes', () => {
		const current = work();
		const noted = Result.getOrThrow(
			acceptEdit(
				startPersistence(current),
				Result.getOrThrow(addNote(current.manuscript, { id: 'n', now })),
				8
			)
		);
		const preparing = requestAction(startPersistence(current), 'save', 'save').state;
		const saving = Result.getOrThrow(
			captureSave(preparing, location, { markdown: 'A', notes: 'old notes' })
		);
		const editing = Result.getOrThrow(acceptEdit(saving, noted.work.manuscript, 8));
		const recovery = own(editing.work);
		const actualRaw = recovery.observed?.raw ?? null;
		const done = completeSave(editing, 'save', { kind: 'saved' }).state.work;
		expect(planRecoveryCleanup(recovery, done, actualRaw, { kind: 'saved-current' }).kind).toBe(
			'retain'
		);
		const incomplete: SaveOutcome[] = [
			{ kind: 'downloads-requested' },
			{ kind: 'cancelled', stage: 'picker' },
			{ kind: 'write-failed', file: 'notes', step: 'close', change: 'unconfirmed', issue }
		];
		for (const outcome of incomplete) {
			expect(
				planRecoveryCleanup(recovery, saved(editing.work, outcome), actualRaw, {
					kind: 'saved-current'
				}).kind
			).toBe('retain');
		}
	});
	it('never deletes foreign/unreadable/newer work on save; explicit discard identifies exact bytes', () => {
		for (const actualRaw of [raw(), '{invalid']) {
			const recovery = observeRecovery(own(), actualRaw);
			expect(
				planRecoveryCleanup(recovery, saved(work()), actualRaw, { kind: 'saved-current' }).kind
			).toBe('retain');
			expect(
				planRecoveryCleanup(recovery, work(), actualRaw, {
					kind: 'discard-observed',
					raw: 'different'
				}).kind
			).toBe('retain');
			const discard = planRecoveryCleanup(recovery, work(), actualRaw, {
				kind: 'discard-observed',
				raw: actualRaw
			});
			if (discard.kind !== 'remove') {
				throw new Error('Expected explicit discard');
			}
			const changed = observeRecovery(recovery, raw('unseen'));
			expect(completeRecoveryCleanup(changed, discard.plan, { kind: 'completed' })).toBe(changed);
		}
	});
	it('reports cleanup failure separately from a successful file save, preserving all prior values', () => {
		const current = work();
		const recovery = own(current);
		const clean = saved(current);
		const decision = planRecoveryCleanup(recovery, clean, recovery.observed?.raw ?? null, {
			kind: 'saved-current'
		});
		if (decision.kind !== 'remove') {
			throw new Error('Expected cleanup');
		}
		const before = JSON.stringify(recovery);
		const failed = completeRecoveryCleanup(recovery, decision.plan, { kind: 'failed', issue });
		expect(isDirty(clean)).toBe(false);
		expect(clean.baseline?.kind).toBe('saved');
		expect(failed.issue).toEqual(issue);
		expect(failed.observed).toBe(recovery.observed);
		expect(JSON.stringify(recovery)).toBe(before);
	});
});
