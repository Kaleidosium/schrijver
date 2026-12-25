// Synchronous policy only. The shell supplies IDs, revisions, fingerprints and I/O outcomes.
import { Result } from 'effect';
import type { Manuscript, Recovery } from './writer-manuscript';

export interface PersistenceIssue {
	readonly kind: 'expected' | 'defect';
	readonly reason: 'permission-denied' | 'unavailable' | 'invalid-input' | 'interrupted' | 'io';
	readonly message: string;
}

export interface PairLocation {
	/** Shell-owned identity; browser handles never enter the core. */
	readonly id: string;
	readonly markdownName: string;
	readonly notesName: string;
}

export type FileEvidence =
	| { readonly kind: 'unknown' }
	| { readonly kind: 'text'; readonly markdown: string }
	| { readonly kind: 'pair'; readonly markdown: string; readonly notes: string };

export interface KnownOriginal {
	readonly manuscriptId: string;
	readonly evidence: Extract<FileEvidence, { kind: 'pair' }>;
}

export interface WorkVersion {
	readonly sessionId: string;
	readonly manuscript: Manuscript;
	readonly revision: number;
}

const workBrand = Symbol('AcceptedWork');
export interface PersistenceWork extends WorkVersion {
	readonly [workBrand]: true;
	readonly baseline: {
		readonly kind: 'new' | 'opened' | 'saved';
		readonly version: WorkVersion;
	} | null;
	readonly location: PairLocation | null;
	readonly original: FileEvidence;
	readonly recoveredFrom: { readonly record: Recovery; readonly revision: number } | null;
}

export interface RecoveredWork extends PersistenceWork {
	readonly recoveredFrom: NonNullable<PersistenceWork['recoveredFrom']>;
}

const stateBrand = Symbol('PersistenceState');
export interface PersistenceState {
	readonly [stateBrand]: true;
	readonly work: PersistenceWork;
	readonly action: ManuscriptAction;
}

export type ReplacementKind = 'new' | 'open' | 'restore';
export type ManuscriptAction =
	| { readonly kind: 'idle' }
	| { readonly kind: 'prepare-save'; readonly id: string }
	| { readonly kind: 'decide-replacement'; readonly id: string; readonly intent: ReplacementKind }
	| { readonly kind: 'replace-ready'; readonly id: string; readonly intent: ReplacementKind }
	| {
			readonly kind: 'save-before-replacement';
			readonly id: string;
			readonly intent: ReplacementKind;
	  }
	| {
			readonly kind: 'saving';
			readonly id: string;
			readonly snapshot: SaveSnapshot;
			readonly after: ReplacementKind | null;
	  };

const snapshotBrand = Symbol('SaveSnapshot');
export interface SaveSnapshot extends WorkVersion {
	readonly [snapshotBrand]: true;
	readonly location: PairLocation;
	readonly evidence: Extract<FileEvidence, { kind: 'pair' }>;
}

// A failed notes stage implies Markdown committed. Cancellation belongs only before writes.
export type SaveOutcome =
	| { readonly kind: 'saved' }
	| { readonly kind: 'downloads-requested' }
	| { readonly kind: 'cancelled'; readonly stage: 'picker' | 'name' | 'overwrite' | 'replacement' }
	| {
			readonly kind: 'failed';
			readonly stage: 'prepare' | 'permission' | 'read' | 'parse';
			readonly issue: PersistenceIssue;
			readonly cleanupIssue?: PersistenceIssue;
	  }
	| {
			readonly kind: 'write-failed';
			readonly file: 'markdown' | 'notes';
			readonly step: 'open';
			// Creating a handle may leave an empty entry before stream acquisition fails.
			readonly change: 'none' | 'entry-unconfirmed';
			readonly issue: PersistenceIssue;
	  }
	| {
			readonly kind: 'write-failed';
			readonly file: 'markdown' | 'notes';
			/** The last look at the folder, before close() replaces the file. */
			readonly step: 'check';
			readonly change: 'none';
			readonly issue: PersistenceIssue;
			readonly cleanupIssue?: PersistenceIssue;
	  }
	| {
			readonly kind: 'write-failed';
			readonly file: 'markdown' | 'notes';
			readonly step: 'write' | 'close';
			readonly change: 'unconfirmed';
			readonly issue: PersistenceIssue;
			/** Preserve a secondary abort/close failure without replacing the primary issue. */
			readonly cleanupIssue?: PersistenceIssue;
	  };

function invalid(message: string): Result.Result<never, PersistenceIssue> {
	return Result.fail({ kind: 'expected', reason: 'invalid-input', message });
}

function validRevision(revision: number): boolean {
	// Effect 4.0.5 Schema.isInt means safe integer; the approved policy is finite integer.
	return Number.isFinite(revision) && Number.isInteger(revision) && revision >= 0;
}

function validLocation(location: PairLocation): boolean {
	return Boolean(
		location.id &&
		location.markdownName &&
		location.notesName &&
		location.markdownName !== location.notesName
	);
}

function version(work: WorkVersion): WorkVersion {
	return Object.freeze({
		sessionId: work.sessionId,
		manuscript: work.manuscript,
		revision: work.revision
	});
}

function state(work: PersistenceWork, action: ManuscriptAction): PersistenceState {
	return Object.freeze({ [stateBrand]: true as const, work, action: Object.freeze(action) });
}

export function prepareWork(
	manuscript: Manuscript,
	sessionId: string,
	revision: number,
	source:
		| { readonly kind: 'new' }
		| {
				readonly kind: 'opened';
				readonly location: PairLocation | null;
				readonly evidence: FileEvidence;
		  }
): Result.Result<PersistenceWork, PersistenceIssue> {
	if (!validRevision(revision)) {
		return invalid('Edit revision must be a nonnegative finite integer.');
	}
	if (
		!sessionId ||
		(source.kind === 'opened' && source.location && !validLocation(source.location))
	) {
		return invalid(
			'Work needs a session identity and any bound location must name distinct files.'
		);
	}
	const current = Object.freeze({ manuscript, sessionId, revision });
	return Result.succeed(
		Object.freeze({
			[workBrand]: true as const,
			...current,
			baseline: Object.freeze({ kind: source.kind, version: current }),
			location:
				source.kind === 'opened' && source.location ? Object.freeze({ ...source.location }) : null,
			original: Object.freeze(
				source.kind === 'opened' ? { ...source.evidence } : { kind: 'unknown' as const }
			),
			recoveredFrom: null
		})
	);
}

export function recoveredWork(
	recovery: Recovery,
	sessionId: string,
	editRevision: number,
	knownOriginal?: KnownOriginal
): Result.Result<RecoveredWork, PersistenceIssue> {
	if (knownOriginal && knownOriginal.manuscriptId !== recovery.manuscript.id) {
		return invalid('Original file evidence must belong to the recovered manuscript.');
	}
	return Result.map(
		prepareWork(recovery.manuscript, sessionId, editRevision, { kind: 'new' }),
		(work) =>
			Object.freeze({
				...work,
				baseline: null,
				original: Object.freeze(
					knownOriginal
						? { ...knownOriginal.evidence }
						: recovery.baselineHash === undefined
							? { kind: 'unknown' as const }
							: { kind: 'text' as const, markdown: recovery.baselineHash }
				),
				recoveredFrom: Object.freeze({ record: recovery, revision: editRevision })
			})
	);
}

export function startPersistence(work: PersistenceWork): PersistenceState {
	return state(work, { kind: 'idle' });
}

export function isDirty(work: PersistenceWork): boolean {
	return work.baseline === null || work.revision !== work.baseline.version.revision;
}

export function acceptEdit(
	current: PersistenceState,
	manuscript: Manuscript,
	revision: number
): Result.Result<PersistenceState, PersistenceIssue> {
	if (
		manuscript.id !== current.work.manuscript.id ||
		!validRevision(revision) ||
		revision <= current.work.revision
	) {
		return invalid('An edit must retain manuscript identity and advance its edit revision.');
	}
	const action =
		current.action.kind === 'replace-ready'
			? { ...current.action, kind: 'decide-replacement' as const }
			: current.action;
	return Result.succeed(state(Object.freeze({ ...current.work, manuscript, revision }), action));
}

export function requestAction(
	current: PersistenceState,
	id: string,
	intent: 'save' | 'save-as' | ReplacementKind
): { readonly kind: 'started' | 'busy'; readonly state: PersistenceState } {
	if (current.action.kind !== 'idle') {
		return Object.freeze({ kind: 'busy', state: current });
	}
	const action: ManuscriptAction =
		intent === 'save' || intent === 'save-as'
			? { kind: 'prepare-save', id }
			: { kind: isDirty(current.work) ? 'decide-replacement' : 'replace-ready', id, intent };
	return Object.freeze({ kind: 'started', state: state(current.work, action) });
}

export function chooseReplacement(
	current: PersistenceState,
	choice: 'save' | 'discard' | 'cancel'
): Result.Result<PersistenceState, PersistenceIssue> {
	const action = current.action;
	if (action.kind !== 'decide-replacement') {
		return invalid('No replacement decision is pending.');
	}
	return Result.succeed(
		state(
			current.work,
			choice === 'cancel'
				? { kind: 'idle' }
				: {
						kind: choice === 'save' ? 'save-before-replacement' : 'replace-ready',
						id: action.id,
						intent: action.intent
					}
		)
	);
}

export function captureSave(
	current: PersistenceState,
	location: PairLocation,
	fingerprints: { readonly markdown: string; readonly notes: string }
): Result.Result<PersistenceState, PersistenceIssue> {
	const action = current.action;
	if (action.kind !== 'prepare-save' && action.kind !== 'save-before-replacement') {
		return invalid('No save preparation is active.');
	}
	if (!validLocation(location)) {
		return invalid(
			'A save requires distinct Markdown and notes filenames and a location identity.'
		);
	}
	const snapshot: SaveSnapshot = Object.freeze({
		[snapshotBrand]: true as const,
		...version(current.work),
		location: Object.freeze({ ...location }),
		evidence: Object.freeze({ kind: 'pair', ...fingerprints })
	});
	return Result.succeed(
		state(current.work, {
			kind: 'saving',
			id: action.id,
			snapshot,
			after: action.kind === 'save-before-replacement' ? action.intent : null
		})
	);
}

/** Content hashes of the two files in a folder; `null` when a file is missing or empty. */
export interface DiskPair {
	readonly markdown: string | null;
	readonly notes: string | null;
}

/** Names of files whose content on disk is in none of the `known` versions, so a save would lose it. */
export function unknownFiles(
	location: PairLocation,
	disk: DiskPair,
	known: readonly FileEvidence[]
): readonly string[] {
	const markdownKnown =
		disk.markdown === null ||
		known.some((version) => version.kind !== 'unknown' && version.markdown === disk.markdown);
	const notesKnown =
		disk.notes === null ||
		known.some((version) => version.kind === 'pair' && version.notes === disk.notes);
	return [
		...(markdownKnown ? [] : [location.markdownName]),
		...(notesKnown ? [] : [location.notesName])
	];
}

export function completeSave(
	current: PersistenceState,
	actionId: string,
	outcome: SaveOutcome
): { readonly kind: 'applied' | 'stale'; readonly state: PersistenceState } {
	const action = current.action;
	if (action.kind !== 'saving' || action.id !== actionId) {
		return Object.freeze({ kind: 'stale', state: current });
	}
	const work: PersistenceWork =
		outcome.kind === 'saved'
			? Object.freeze({
					...current.work,
					baseline: Object.freeze({ kind: 'saved', version: version(action.snapshot) }),
					location: action.snapshot.location,
					original: action.snapshot.evidence
				})
			: current.work;
	return Object.freeze({
		kind: 'applied',
		state: state(
			work,
			action.after === null
				? { kind: 'idle' }
				: {
						kind:
							outcome.kind === 'saved' && !isDirty(work) ? 'replace-ready' : 'decide-replacement',
						id: action.id,
						intent: action.after
					}
		)
	});
}

export function finishPreparation(
	current: PersistenceState,
	actionId: string
): { readonly kind: 'applied' | 'stale'; readonly state: PersistenceState } {
	const action = current.action;
	// Once writing begins, interruption must retain the write stage through completeSave.
	if (action.kind === 'idle' || action.kind === 'saving' || action.id !== actionId) {
		return Object.freeze({ kind: 'stale', state: current });
	}
	return Object.freeze({
		kind: 'applied',
		state: state(
			current.work,
			action.kind === 'save-before-replacement'
				? { kind: 'decide-replacement', id: action.id, intent: action.intent }
				: { kind: 'idle' }
		)
	});
}

export function replaceWork(
	current: PersistenceState,
	actionId: string,
	candidate: PersistenceWork
): Result.Result<
	{ readonly state: PersistenceState; readonly session: 'fresh-history-clear-note-selection' },
	PersistenceIssue
> {
	if (current.action.kind !== 'replace-ready' || current.action.id !== actionId) {
		return invalid('Replacement requires a ready candidate and an accepted replacement decision.');
	}
	if (candidate.sessionId === current.work.sessionId) {
		return invalid(
			'Replacement must start a new editing session. Use reconnect to retain a recovered session.'
		);
	}
	return Result.succeed(
		Object.freeze({
			state: startPersistence(candidate),
			session: 'fresh-history-clear-note-selection'
		})
	);
}

export function completedFiles(outcome: SaveOutcome): readonly ('markdown' | 'notes')[] {
	return Object.freeze(
		outcome.kind === 'saved'
			? ['markdown', 'notes']
			: outcome.kind === 'write-failed' && outcome.file === 'notes'
				? ['markdown']
				: []
	);
}

export function reconnectDecision(
	work: PersistenceWork,
	disk: PersistenceWork
): 'matching-original' | 'choice-required' {
	return work.manuscript.id === disk.manuscript.id &&
		work.original.kind === 'pair' &&
		disk.original.kind === 'pair' &&
		work.original.markdown === disk.original.markdown &&
		work.original.notes === disk.original.notes
		? 'matching-original'
		: 'choice-required';
}

export function reconnectWork(
	current: PersistenceState,
	disk: PersistenceWork,
	choice: 'keep-recovered' | 'matching-original'
): Result.Result<
	{ readonly state: PersistenceState; readonly session: 'retain-history-and-selection' },
	PersistenceIssue
> {
	const action = current.action;
	if (
		!current.work.recoveredFrom ||
		(action.kind !== 'decide-replacement' && action.kind !== 'replace-ready') ||
		action.intent !== 'open' ||
		!disk.location ||
		(choice === 'matching-original' &&
			reconnectDecision(current.work, disk) !== 'matching-original')
	) {
		return invalid(
			'Reconnect needs recovered work, an active Open, a file location and matching evidence or an explicit choice.'
		);
	}
	const work = Object.freeze({
		...current.work,
		location: disk.location,
		original: disk.original,
		baseline: choice === 'keep-recovered' ? null : current.work.baseline
	});
	return Result.succeed(
		Object.freeze({ state: state(work, { kind: 'idle' }), session: 'retain-history-and-selection' })
	);
}
