// The existing single v1 slot: raw observations are evidence, counters are not ownership.
import { Result } from 'effect';
import {
	decodeRecovery,
	encodeRecovery,
	type Recovery,
	type RecoveryContext
} from './writer-manuscript';
import {
	isDirty,
	recoveredWork,
	type PersistenceIssue,
	type PersistenceWork,
	type RecoveredWork,
	type WorkVersion
} from './writer-persistence';

export type RecoveryObservation =
	| { readonly kind: 'absent'; readonly raw: null }
	| { readonly kind: 'readable'; readonly raw: string; readonly record: Recovery }
	| { readonly kind: 'unreadable'; readonly raw: string; readonly message: string };

interface Checkpoint {
	readonly raw: string;
	readonly version: WorkVersion;
	readonly counter: number;
}

const recoveryBrand = Symbol('RecoveryState');
type RecoveryAccess =
	| { readonly access: 'unchecked'; readonly observed: null; readonly issue: null }
	| { readonly access: 'available'; readonly observed: RecoveryObservation; readonly issue: null }
	| {
			readonly access: 'unavailable';
			readonly observed: RecoveryObservation | null;
			readonly issue: PersistenceIssue;
	  };
export type RecoveryState = RecoveryAccess & {
	readonly [recoveryBrand]: true;
	readonly permission: 'automatic' | 'choice-required';
	readonly checkpoint: Checkpoint | null;
};

export function startRecovery(): RecoveryState {
	return Object.freeze({
		[recoveryBrand]: true as const,
		access: 'unchecked',
		observed: null,
		permission: 'choice-required',
		checkpoint: null,
		issue: null
	});
}

export function observeRecovery(current: RecoveryState, raw: string | null): RecoveryState {
	// Compare the complete observed bytes, including equal/lower counters and identity changes.
	if (current.observed !== null && current.observed.raw === raw) {
		return Object.freeze({
			...current,
			access: 'available',
			observed: current.observed,
			issue: null
		});
	}
	const decoded = decodeRecovery(raw);
	const observed: RecoveryObservation =
		raw === null
			? { kind: 'absent', raw }
			: Result.isFailure(decoded)
				? { kind: 'unreadable', raw, message: decoded.failure.message }
				: decoded.success
					? { kind: 'readable', raw, record: decoded.success }
					: { kind: 'unreadable', raw, message: 'Missing recovery content.' };
	return Object.freeze({
		...current,
		access: 'available',
		observed: Object.freeze(observed),
		issue: null,
		permission: current.observed === null && raw === null ? 'automatic' : 'choice-required'
	});
}

export function recoveryUnavailable(
	current: RecoveryState,
	issue: PersistenceIssue
): RecoveryState {
	return Object.freeze({ ...current, access: 'unavailable', issue: Object.freeze({ ...issue }) });
}

function sameVersion(a: WorkVersion, b: WorkVersion): boolean {
	return (
		a.sessionId === b.sessionId && a.manuscript.id === b.manuscript.id && a.revision === b.revision
	);
}

export function recoveryFreshness(
	current: RecoveryState,
	work: PersistenceWork
): 'unobserved' | 'unavailable' | 'blocked' | 'absent' | 'fresh' | 'stale' {
	if (current.access === 'unchecked') {
		return 'unobserved';
	}
	if (current.access === 'unavailable') {
		return 'unavailable';
	}
	const observed = current.observed;
	if (observed.kind === 'unreadable') {
		return 'blocked';
	}
	if (observed.kind === 'absent') {
		return current.permission === 'automatic' ? 'absent' : 'blocked';
	}
	const checkpoint = current.checkpoint;
	if (
		current.permission === 'automatic' &&
		checkpoint?.raw === observed.raw &&
		sameVersion(checkpoint.version, work)
	) {
		return 'fresh';
	}
	if (
		work.recoveredFrom?.record === observed.record &&
		work.recoveredFrom.revision === work.revision
	) {
		return 'fresh';
	}
	return current.permission === 'choice-required' ? 'blocked' : 'stale';
}

export function needsUnloadWarning(current: RecoveryState, work: PersistenceWork): boolean {
	return isDirty(work) && recoveryFreshness(current, work) !== 'fresh';
}

export function restoreOtherCopy(
	current: RecoveryState,
	actualRaw: string | null,
	sessionId: string,
	editRevision: number
): Result.Result<RecoveredWork, PersistenceIssue> {
	if (
		current.access !== 'available' ||
		current.observed.raw !== actualRaw ||
		current.observed.kind !== 'readable'
	) {
		return Result.fail({
			kind: 'expected',
			reason: 'invalid-input',
			message: 'The recovery copy changed or became unavailable before Schrijver could restore it.'
		});
	}
	// Candidate only. Recheck actual bytes again after any awaited replacement dialog, before installing.
	return recoveredWork(current.observed.record, sessionId, editRevision);
}

const writeBrand = Symbol('RecoveryWrite');
export interface RecoveryWrite {
	readonly [writeBrand]: true;
	readonly expectedRaw: string | null;
	readonly raw: string;
	readonly record: Recovery;
	readonly version: WorkVersion;
	readonly counter: number;
}

export function planRecoveryWrite(
	current: RecoveryState,
	work: PersistenceWork,
	actualRaw: string | null,
	input: {
		readonly fileName: string;
		readonly context: RecoveryContext;
		readonly now: string;
		readonly checkpointCounter: number;
	},
	authorization: 'automatic' | 'keep-this-tab' | 'discard-unreadable' = 'automatic'
): Result.Result<
	| { readonly kind: 'write'; readonly state: RecoveryState; readonly plan: RecoveryWrite }
	| { readonly kind: 'paused'; readonly state: RecoveryState },
	PersistenceIssue
> {
	if (current.access !== 'available') {
		return Result.succeed(Object.freeze({ kind: 'paused', state: current }));
	}
	const reconciled = observeRecovery(current, actualRaw);
	const observed = reconciled.observed;
	const changed = current.observed.raw !== actualRaw;
	const permitted =
		!changed &&
		observed &&
		((observed.kind !== 'unreadable' &&
			(current.permission === 'automatic' ||
				authorization === 'keep-this-tab' ||
				(observed.kind === 'readable' && work.recoveredFrom?.record === observed.record))) ||
			(observed.kind === 'unreadable' && authorization === 'discard-unreadable'));
	if (!permitted) {
		return Result.succeed(Object.freeze({ kind: 'paused', state: reconciled }));
	}
	const encoded = encodeRecovery(work.manuscript, {
		fileName: input.fileName,
		context: input.context,
		updatedAt: input.now,
		revision: input.checkpointCounter,
		...(work.original.kind !== 'unknown' ? { baselineHash: work.original.markdown } : {})
	});
	if (Result.isFailure(encoded)) {
		return Result.fail({
			kind: 'expected',
			reason: 'invalid-input',
			message: encoded.failure.message
		});
	}
	return Result.succeed(
		Object.freeze({
			kind: 'write',
			state: reconciled,
			plan: Object.freeze({
				[writeBrand]: true as const,
				expectedRaw: actualRaw,
				raw: encoded.success.raw,
				record: encoded.success.record,
				version: Object.freeze({
					sessionId: work.sessionId,
					manuscript: work.manuscript,
					revision: work.revision
				}),
				counter: input.checkpointCounter
			})
		})
	);
}

export type RecoveryMutationResult =
	| { readonly kind: 'completed' }
	| { readonly kind: 'failed'; readonly issue: PersistenceIssue };

export function completeRecoveryWrite(
	current: RecoveryState,
	plan: RecoveryWrite,
	result: RecoveryMutationResult
): RecoveryState {
	if (current.access !== 'available' || current.observed.raw !== plan.expectedRaw) {
		return current;
	}
	if (result.kind === 'failed') {
		// Even a transient error requires a new read before another automatic write.
		return recoveryUnavailable(current, result.issue);
	}
	return Object.freeze({
		...current,
		observed: Object.freeze({ kind: 'readable', raw: plan.raw, record: plan.record }),
		permission: 'automatic',
		checkpoint: Object.freeze({
			raw: plan.raw,
			version: plan.version,
			counter: plan.counter
		})
	});
}

const cleanupBrand = Symbol('RecoveryCleanup');
export interface RecoveryCleanup {
	readonly [cleanupBrand]: true;
	readonly expectedRaw: string;
}

export function planRecoveryCleanup(
	current: RecoveryState,
	work: PersistenceWork,
	actualRaw: string | null,
	authorization:
		| { readonly kind: 'saved-current' }
		| { readonly kind: 'discard-work' }
		| { readonly kind: 'discard-observed'; readonly raw: string }
): { readonly kind: 'remove'; readonly plan: RecoveryCleanup } | { readonly kind: 'retain' } {
	const observed = current.observed;
	if (
		current.access !== 'available' ||
		observed === null ||
		observed.raw === null ||
		observed.raw !== actualRaw
	) {
		return Object.freeze({ kind: 'retain' });
	}
	const checkpoint = current.checkpoint;
	const owned =
		observed.kind === 'readable' &&
		((current.permission === 'automatic' &&
			checkpoint?.raw === observed.raw &&
			checkpoint.version.sessionId === work.sessionId &&
			checkpoint.version.manuscript.id === work.manuscript.id &&
			checkpoint.version.revision <= work.revision) ||
			(work.recoveredFrom?.record === observed.record &&
				work.recoveredFrom.revision <= work.revision));
	const allowed =
		authorization.kind === 'discard-observed'
			? authorization.raw === observed.raw
			: owned &&
				(authorization.kind === 'discard-work' ||
					(!isDirty(work) && work.baseline?.kind === 'saved'));
	return allowed
		? Object.freeze({
				kind: 'remove',
				plan: Object.freeze({ [cleanupBrand]: true as const, expectedRaw: observed.raw })
			})
		: Object.freeze({ kind: 'retain' });
}

export function completeRecoveryCleanup(
	current: RecoveryState,
	plan: RecoveryCleanup,
	result: RecoveryMutationResult
): RecoveryState {
	if (current.access !== 'available' || current.observed.raw !== plan.expectedRaw) {
		return current;
	}
	if (result.kind === 'failed') {
		return recoveryUnavailable(current, result.issue);
	}
	return Object.freeze({
		...current,
		observed: Object.freeze({ kind: 'absent', raw: null }),
		checkpoint: null,
		permission: 'automatic'
	});
}
