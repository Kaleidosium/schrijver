// Checked by svelte-check; never executed.
import type { Manuscript } from '../writer-manuscript';
import type {
	PersistenceState,
	PersistenceWork,
	SaveOutcome,
	SaveSnapshot
} from '../writer-persistence';
import type { RecoveryState, RecoveryWrite, RecoveryCleanup } from '../writer-recovery';

function privateConstruction(
	manuscript: Manuscript,
	state: PersistenceState,
	work: PersistenceWork,
	snapshot: SaveSnapshot,
	recovery: RecoveryState
) {
	// @ts-expect-error Unchecked work cannot establish a clean baseline.
	const forgedWork: PersistenceWork = {
		sessionId: 's',
		manuscript,
		revision: 0,
		baseline: null,
		location: null,
		original: { kind: 'unknown' },
		recoveredFrom: null
	};
	// @ts-expect-error Action transitions cannot be bypassed by ordinary construction.
	const forged: PersistenceState = { work, action: { kind: 'idle' } };
	// @ts-expect-error Save snapshots must be captured from the active action.
	const rawSnapshot: SaveSnapshot = {
		sessionId: 's',
		manuscript,
		revision: 0,
		location: { id: 'l', markdownName: 'a', notesName: 'b' },
		evidence: { kind: 'pair', markdown: 'x', notes: 'y' }
	};
	// @ts-expect-error Write cancellation is not neutral picker cancellation.
	const cancelledWrite: SaveOutcome = { kind: 'cancelled', stage: 'write' };
	const falseRollback: SaveOutcome = {
		kind: 'write-failed',
		file: 'notes',
		step: 'close',
		// @ts-expect-error A close failure cannot assert the file was unchanged.
		change: 'none',
		issue: { kind: 'expected', reason: 'io', message: 'failed' }
	};
	// @ts-expect-error Saved cannot also carry a failed file stage.
	const falseSaved: SaveOutcome = { kind: 'saved', file: 'notes', step: 'write' };
	// @ts-expect-error Callers cannot claim observed recovery/ownership without observation.
	const forgedRecovery: RecoveryState = {
		access: 'available',
		observed: null,
		permission: 'automatic',
		checkpoint: null,
		issue: null
	};
	// @ts-expect-error Writes require a checked observed record and captured snapshot.
	const forgedWrite: RecoveryWrite = { expectedRaw: null, raw: '{}', version: work, counter: 1 };
	// @ts-expect-error Cleanup eligibility cannot be fabricated by callers.
	const forgedCleanup: RecoveryCleanup = { expectedRaw: '{}' };
	// @ts-expect-error Snapshot revision is immutable.
	snapshot.revision = 42;
	// @ts-expect-error Recovery cannot be unblocked by mutating permission.
	recovery.permission = 'automatic';
	// @ts-expect-error Accepted work cannot be replaced by mutating state.
	state.work = work;
	return [
		forgedWork,
		forged,
		rawSnapshot,
		cancelledWrite,
		falseRollback,
		falseSaved,
		forgedRecovery,
		forgedWrite,
		forgedCleanup
	];
}
void privateConstruction;
