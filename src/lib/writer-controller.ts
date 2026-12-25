import {
	Cause,
	DateTime,
	Effect,
	Exit,
	Fiber,
	Layer,
	ManagedRuntime,
	Option,
	Result
} from 'effect';
import {
	createManuscript,
	decodeSidecarJson,
	encodeSidecar,
	sidecarOwner,
	type Manuscript,
	type RecoveryContext
} from './writer-manuscript';
import {
	acceptEdit,
	captureSave,
	chooseReplacement,
	completeSave,
	finishPreparation,
	isDirty,
	prepareWork,
	reconnectDecision,
	reconnectWork,
	replaceWork,
	requestAction,
	startPersistence,
	unknownFiles,
	type DiskPair,
	type FileEvidence,
	type PersistenceIssue,
	type PersistenceState,
	type PersistenceWork,
	type ReplacementKind,
	type SaveOutcome
} from './writer-persistence';
import {
	completeRecoveryCleanup,
	completeRecoveryWrite,
	needsUnloadWarning,
	observeRecovery,
	planRecoveryCleanup,
	planRecoveryWrite,
	recoveryUnavailable,
	restoreOtherCopy,
	startRecovery,
	type RecoveryState
} from './writer-recovery';
import {
	browserCall,
	browserIssue,
	browserPromise,
	type PickerFailure,
	type WriterDialogs,
	type WriterDirectory,
	type WriterDownloads,
	type WriterFile,
	type WriterFiles,
	type WriterLifecycle,
	type WriterRecoveryAccess
} from './writer-browser';
import { contentHash, existingFile, writeManuscriptPair } from './writer-file-effects';
import {
	fallbackFileNames,
	hashText,
	isManuscriptFileName,
	manuscriptTitle,
	parseMarkdownFileName,
	sidecarName,
	sidecarNames
} from './writer-document';

export type WriterActionOutcome =
	| SaveOutcome
	| { readonly kind: 'busy' | 'closed' | 'stale-input' | 'replaced' | 'reconnected' };
export type WriterOpenEntry =
	| { readonly kind: 'started'; readonly completion: Promise<WriterActionOutcome> }
	| { readonly kind: 'input-required'; readonly id: string }
	| { readonly kind: 'busy' | 'closed' };
export type WriterEditorTaskOutcome<A> =
	| { readonly kind: 'completed'; readonly value: A }
	| { readonly kind: 'failed'; readonly issue: PersistenceIssue }
	| { readonly kind: 'stale' }
	| { readonly kind: 'closed' };
export interface WriterView {
	readonly work: PersistenceWork;
	readonly fileName: string;
	readonly navigation: RecoveryContext;
	readonly action: PersistenceState['action'];
	readonly dirty: boolean;
	readonly recovery: RecoveryState;
	readonly outcome: WriterActionOutcome | null;
	readonly sessionChange: SessionChange | null;
}
interface SessionChange {
	readonly serial: number;
	readonly kind: 'fresh-history-clear-note-selection' | 'retain-history-and-selection';
}
export interface WriterCapabilities {
	readonly files: WriterFiles;
	readonly recovery: WriterRecoveryAccess;
	readonly lifecycle: WriterLifecycle;
	readonly dialogs: WriterDialogs;
	readonly downloads: WriterDownloads;
	readonly id: () => string;
	readonly now: () => string;
	/** Late native failures have no live view; the composition point retains/reports them. */
	readonly lateIssue: (issue: PersistenceIssue) => void;
}
export interface WriterInputFile {
	readonly name: string;
	text(): Promise<string>;
}
export interface WriterController {
	getView(): WriterView;
	subscribe(listener: (view: WriterView) => void): () => void;
	edit(manuscript: Manuscript, revision: number): Result.Result<void, PersistenceIssue>;
	navigate(context: RecoveryContext): void;
	/** Invoke in the handler; callers also check captured selection, settings and edit permission. */
	runEditorTask<A>(operation: () => Promise<A>): Promise<WriterEditorTaskOutcome<A>>;
	save(): Promise<WriterActionOutcome>;
	saveAs(): Promise<WriterActionOutcome>;
	/** Handle input-required and click the file input directly in the original handler. */
	open(): WriterOpenEntry;
	completeOpen(
		id: string,
		markdown: WriterInputFile | null,
		notes?: WriterInputFile
	): Promise<WriterActionOutcome>;
	/** File-input fallback: cancellation leaves work untouched; malformed companion data fails. */
	importFiles(markdown: WriterInputFile, notes?: WriterInputFile): Promise<WriterActionOutcome>;
	newManuscript(): Promise<WriterActionOutcome>;
	restoreRecovery(): Promise<WriterActionOutcome>;
	keepThisTab(): RecoveryState;
	discardUnreadable(): RecoveryState;
	flushRecovery(): RecoveryState;
	needsUnloadWarning(): boolean;
	/** Flush synchronously before calling this; async disposal is not a persistence opportunity. */
	dispose(): Promise<{
		readonly save: SaveOutcome | null;
		readonly issues: readonly PersistenceIssue[];
	}>;
}

const EMPTY_CONTEXT: RecoveryContext = Object.freeze({
	anchor: 0,
	head: 0,
	scrollTop: 0,
	outlineOpen: false,
	notesOpen: false
});
/** Why an action ended before it wrote anything: the error channel of every action below. */
type StoppedAction = Extract<SaveOutcome, { kind: 'cancelled' | 'failed' }>;
type FailedStage = Extract<SaveOutcome, { kind: 'failed' }>['stage'];
const cancelled = (stage: 'picker' | 'name' | 'overwrite' | 'replacement'): StoppedAction =>
	Object.freeze({ kind: 'cancelled', stage });
function failed(
	stage: FailedStage,
	issue: PersistenceIssue,
	cleanupIssue?: PersistenceIssue
): StoppedAction {
	return Object.freeze({
		kind: 'failed',
		stage,
		issue: Object.freeze({ kind: issue.kind, reason: issue.reason, message: issue.message }),
		...(cleanupIssue ? { cleanupIssue: Object.freeze({ ...cleanupIssue }) } : {})
	});
}
function invalid(message: string): PersistenceIssue {
	return Object.freeze({ kind: 'expected', reason: 'invalid-input', message });
}
/** Runs one browser call; its rejection stops the action at `stage`. */
function attempt<A>(stage: FailedStage, call: () => Promise<A>): Effect.Effect<A, StoppedAction> {
	return Effect.tryPromise({ try: call, catch: (error) => failed(stage, browserIssue(error)) });
}
function required<A>(
	stage: FailedStage,
	result: Result.Result<A, PersistenceIssue>
): Effect.Effect<A, StoppedAction> {
	return Effect.fromResult(Result.mapError(result, (issue) => failed(stage, issue)));
}
/** A stopped action is an ordinary outcome once nothing is left to skip. */
const settled = Effect.catch((stop: StoppedAction) => Effect.succeed(stop));

function recoveryCall<A>(
	call: () => Result.Result<A, PersistenceIssue>
): Result.Result<A, PersistenceIssue> {
	const attempted = browserCall(call);
	return Result.isFailure(attempted) ? Result.fail(attempted.failure) : attempted.success;
}

type PendingPick = Promise<Result.Result<WriterDirectory, PickerFailure>>;
interface Candidate {
	readonly work: PersistenceWork;
	readonly fileName: string;
	readonly directory: WriterDirectory | null;
}

export function createWriterController(
	initial: {
		readonly work: PersistenceWork;
		readonly fileName: string;
		readonly navigation?: RecoveryContext;
		readonly directory?: WriterDirectory;
	},
	capabilities: WriterCapabilities
): WriterController {
	// One runtime per owner. No Context service is needed for these already supplied capabilities.
	const runtime = ManagedRuntime.make(Layer.empty);
	let current = startPersistence(initial.work);
	let recovery = startRecovery();
	let fileName = initial.fileName;
	let navigation = Object.freeze({ ...(initial.navigation ?? EMPTY_CONTEXT) });
	let directory = initial.directory ?? null;
	let alive = true;
	let outcome: WriterActionOutcome | null = null;
	let lastSave: SaveOutcome | null = null;
	let sessionChange: WriterView['sessionChange'] = null;
	let sessionSerial = 0;
	let checkpointCounter = 0;
	let downloadTime = 0;
	/** Versions written since the last complete save. A failed write may have left one on disk. */
	let unfinishedWrites: readonly FileEvidence[] = [];
	let pendingInput: string | null = null;
	let activeAbort: AbortController | null = null;
	let activeTask: Promise<WriterActionOutcome> | null = null;
	let debounce: Fiber.Fiber<void> | null = null;
	const editorTasks = new Map<AbortController, Promise<unknown>>();
	const listeners = new Set<(view: WriterView) => void>();
	let disposal: ReturnType<WriterController['dispose']> | undefined;

	function view(): WriterView {
		return Object.freeze({
			work: current.work,
			fileName,
			navigation,
			action: current.action,
			dirty: isDirty(current.work),
			recovery,
			outcome,
			sessionChange
		});
	}
	let published = view();
	function publish(): void {
		if (!alive) {
			return;
		}
		published = view();
		for (const listener of listeners) {
			listener(published);
		}
	}
	function readRecovery(): Result.Result<string | null, PersistenceIssue> {
		const read = recoveryCall(() => capabilities.recovery.read());
		recovery = Result.isFailure(read)
			? recoveryUnavailable(recovery, read.failure)
			: observeRecovery(recovery, read.success);
		if (Result.isSuccess(read) && recovery.observed?.kind === 'readable') {
			checkpointCounter = Math.max(checkpointCounter, recovery.observed.record.revision);
		}
		return read;
	}
	function cancelDebounce(): void {
		debounce?.interruptUnsafe();
		debounce = null;
	}
	function flush(
		authorization: 'automatic' | 'keep-this-tab' | 'discard-unreadable' = 'automatic'
	): RecoveryState {
		if (!alive) {
			return recovery;
		}
		cancelDebounce();
		// Keep the selected observation until planning, so a new read cannot authorize unseen bytes.
		const selected = recovery;
		const read = recoveryCall(() => capabilities.recovery.read());
		if (Result.isFailure(read)) {
			recovery = recoveryUnavailable(recovery, read.failure);
			publish();
			return recovery;
		}
		if (!isDirty(current.work) && authorization === 'automatic') {
			recovery = observeRecovery(recovery, read.success);
			publish();
			return recovery;
		}
		const available =
			selected.access === 'unavailable' ? observeRecovery(selected, read.success) : selected;
		const planned = planRecoveryWrite(
			available,
			current.work,
			read.success,
			{
				fileName,
				context: navigation,
				now: capabilities.now(),
				checkpointCounter: ++checkpointCounter
			},
			selected.access === 'unavailable' ? 'automatic' : authorization
		);
		if (Result.isFailure(planned)) {
			recovery = recoveryUnavailable(available, planned.failure);
		} else {
			recovery = planned.success.state;
			if (planned.success.kind === 'write') {
				const plan = planned.success.plan;
				// shortcut: separate read/check/write is best effort across tabs; upgrade only if coordination is requested.
				const written = recoveryCall(() => capabilities.recovery.write(plan.raw));
				recovery = completeRecoveryWrite(
					recovery,
					plan,
					Result.isSuccess(written)
						? { kind: 'completed' }
						: { kind: 'failed', issue: written.failure }
				);
			}
		}
		publish();
		return recovery;
	}
	function scheduleRecovery(): void {
		cancelDebounce();
		if (!alive || !isDirty(current.work)) {
			return;
		}
		debounce = runtime.runFork(
			Effect.sleep(600).pipe(
				Effect.andThen(
					Effect.sync(() => {
						debounce = null;
						flush();
					})
				)
			)
		);
	}
	function installSession(
		change: { readonly state: PersistenceState; readonly session: SessionChange['kind'] },
		next: Pick<Candidate, 'fileName' | 'directory'>,
		context: RecoveryContext = navigation
	): void {
		current = change.state;
		unfinishedWrites = [];
		directory = next.directory;
		fileName = next.fileName;
		navigation = Object.freeze({ ...context });
		sessionChange = Object.freeze({ serial: ++sessionSerial, kind: change.session });
		scheduleRecovery();
	}
	function cleanupRecovery(kind: 'saved-current' | 'discard-work'): void {
		const read = recoveryCall(() => capabilities.recovery.read());
		if (Result.isFailure(read)) {
			recovery = recoveryUnavailable(recovery, read.failure);
			return;
		}
		const cleanup = planRecoveryCleanup(recovery, current.work, read.success, { kind });
		if (cleanup.kind === 'retain') {
			recovery = observeRecovery(recovery, read.success);
			return;
		}
		const removed = recoveryCall(() => capabilities.recovery.remove());
		recovery = completeRecoveryCleanup(
			recovery,
			cleanup.plan,
			Result.isSuccess(removed) ? { kind: 'completed' } : { kind: 'failed', issue: removed.failure }
		);
	}
	function beginPick(mode: 'read' | 'readwrite'): PendingPick {
		// Also observe synchronous throws/rejections from a supplied shell capability immediately.
		try {
			return capabilities.files
				.pickDirectory(mode)
				.catch((error: unknown) => Result.fail({ kind: 'failed', issue: browserIssue(error) }));
		} catch (error) {
			return Promise.resolve(Result.fail({ kind: 'failed', issue: browserIssue(error) }));
		}
	}
	function needsPicker(): boolean {
		return directory === null && capabilities.files.pickerAvailable;
	}
	function finish(id: string, result: WriterActionOutcome): WriterActionOutcome {
		if (!alive) {
			return Object.freeze({ kind: 'closed' });
		}
		if (current.action.kind !== 'idle') {
			current = finishPreparation(current, id).state;
		}
		outcome = Object.freeze(result);
		publish();
		return result;
	}
	function run(
		id: string,
		effect: Effect.Effect<WriterActionOutcome, StoppedAction>
	): Promise<WriterActionOutcome> {
		const abort = new AbortController();
		activeAbort = abort;
		const task = runtime
			.runPromiseExit(settled(effect), { signal: abort.signal })
			.then((exit): WriterActionOutcome => {
				if (!alive) {
					return Object.freeze({ kind: 'closed' });
				}
				if (Exit.isFailure(exit)) {
					const issue: PersistenceIssue = {
						kind: 'defect',
						reason: 'io',
						message: browserIssue(Cause.squash(exit.cause)).message
					};
					const failure: SaveOutcome =
						current.action.kind === 'saving' && lastSave?.kind === 'write-failed'
							? Object.freeze({ ...lastSave, issue: Object.freeze(issue) })
							: failed('prepare', issue);
					if (current.action.kind === 'saving') {
						current = completeSave(current, id, failure).state;
					}
					return finish(id, failure);
				}
				return finish(id, exit.value);
			});
		activeTask = task;
		void task.then(() => {
			if (activeTask === task) {
				activeTask = null;
				activeAbort = null;
			}
		});
		return task;
	}
	function start(
		intent: 'save' | 'save-as' | ReplacementKind
	): Result.Result<string, { readonly kind: 'busy' | 'closed' }> {
		if (!alive) {
			return Result.fail(Object.freeze({ kind: 'closed' }));
		}
		const id = capabilities.id();
		const requested = requestAction(current, id, intent);
		if (requested.kind === 'busy') {
			return Result.fail(Object.freeze({ kind: 'busy' }));
		}
		current = requested.state;
		lastSave = null;
		outcome = null;
		publish();
		return Result.succeed(id);
	}
	/** `action` is called in the user's handler, so it may open the picker before returning. */
	function begin(
		intent: 'save' | 'save-as' | ReplacementKind,
		action: (id: string) => Effect.Effect<WriterActionOutcome, StoppedAction>
	): Promise<WriterActionOutcome> {
		const id = start(intent);
		return Result.isFailure(id) ? Promise.resolve(id.failure) : run(id.success, action(id.success));
	}
	const pickedDirectory = Effect.fnUntraced(function* (
		pick: PendingPick
	): Effect.fn.Return<WriterDirectory, StoppedAction> {
		const picked = yield* Effect.promise(() => pick);
		return yield* Effect.fromResult(
			Result.mapError(picked, (failure) =>
				failure.kind === 'cancelled' ? cancelled('picker') : failed('prepare', failure.issue)
			)
		);
	});
	const saveEffect = Effect.fnUntraced(function* (
		id: string,
		saveAs: boolean,
		picked?: PendingPick
	): Effect.fn.Return<SaveOutcome, StoppedAction> {
		lastSave = null;
		let target = saveAs ? null : directory;
		let location = saveAs ? null : current.work.location;
		if (!target && capabilities.files.pickerAvailable) {
			if (!picked) {
				return yield* Effect.fail(
					failed('prepare', invalid('Choose a folder from the original user handler.'))
				);
			}
			target = yield* pickedDirectory(picked);
		}
		if (!location || !target) {
			const name = yield* Effect.promise(() =>
				capabilities.dialogs.ask({
					kind: 'name',
					defaultValue: manuscriptTitle(fileName),
					download: !target,
					intent: saveAs ? 'save-as' : 'save'
				})
			);
			if (name === null) {
				return yield* Effect.fail(cancelled('name'));
			}
			const parsed = yield* required(
				'prepare',
				Result.mapError(parseMarkdownFileName(name), ({ message }) => invalid(message))
			);
			let markdownName: string = parsed;
			if (!target) {
				const parsedNow = DateTime.make(capabilities.now());
				const nowMillis = Option.isSome(parsedNow) ? DateTime.toEpochMillis(parsedNow.value) : 0;
				downloadTime = Math.max(nowMillis, downloadTime + 1);
				markdownName = fallbackFileNames(parsed, DateTime.makeUnsafe(downloadTime)).markdown;
			}
			location = Object.freeze({
				id: capabilities.id(),
				markdownName,
				notesName: sidecarName(markdownName)
			});
		}
		if (target) {
			const selectedTarget = target;
			const permitted = yield* attempt('permission', async () => {
				const options = { mode: 'readwrite' as const };
				const known = selectedTarget.queryPermission
					? await selectedTarget.queryPermission(options)
					: null;
				if (known === 'granted') {
					return true;
				}
				return selectedTarget.requestPermission
					? (await selectedTarget.requestPermission(options)) === 'granted'
					: known === null;
			});
			if (!permitted) {
				return yield* Effect.fail(
					failed('permission', {
						kind: 'expected',
						reason: 'permission-denied',
						message: 'The browser did not grant permission to change files in this folder.'
					})
				);
			}
		}
		let disk: DiskPair = { markdown: null, notes: null };
		if (target) {
			const folder = target;
			const pair = location;
			const bound = pair === current.work.location;
			disk = yield* attempt('read', async () => ({
				markdown: await contentHash(folder, pair.markdownName),
				notes: await contentHash(folder, pair.notesName)
			}));
			const names = unknownFiles(pair, disk, [
				...(bound ? [current.work.original] : []),
				...unfinishedWrites
			]);
			if (names.length > 0) {
				// Work opened without notes never saw a notes file, so finding one is not a change to it.
				const changed =
					bound && (current.work.original.kind !== 'text' || names.includes(pair.markdownName));
				const answer = yield* Effect.promise(() =>
					capabilities.dialogs.ask({
						kind: 'overwrite',
						reason: changed ? 'changed' : 'exists',
						names
					})
				);
				if (answer === null) {
					return yield* Effect.fail(cancelled('overwrite'));
				}
			}
		}
		const bytes = Object.freeze({
			markdown: current.work.manuscript.text,
			notes: `${JSON.stringify(encodeSidecar(current.work.manuscript, location.markdownName), null, 2)}\n`
		});
		const fingerprints = { markdown: hashText(bytes.markdown), notes: hashText(bytes.notes) };
		current = yield* required('prepare', captureSave(current, location, fingerprints));
		publish();
		let result: SaveOutcome;
		if (target) {
			unfinishedWrites = [...unfinishedWrites, { kind: 'pair', ...fingerprints }];
			result = yield* writeManuscriptPair(
				target,
				location,
				bytes,
				disk,
				(value) => {
					lastSave = Object.freeze(value);
				},
				capabilities.lateIssue
			);
		} else {
			const markdown = capabilities.downloads.request(
				location.markdownName,
				bytes.markdown,
				'text/markdown;charset=utf-8'
			);
			const notes = Result.isSuccess(markdown)
				? capabilities.downloads.request(location.notesName, bytes.notes, 'application/json')
				: markdown;
			result = Result.isFailure(notes)
				? failed('prepare', notes.failure, notes.failure.cleanupIssue)
				: { kind: 'downloads-requested' };
		}
		lastSave = Object.freeze(result);
		if (!alive) {
			return result;
		}
		current = completeSave(current, id, result).state;
		if (result.kind === 'saved') {
			unfinishedWrites = [];
			directory = target;
			fileName = location.markdownName;
			cleanupRecovery('saved-current');
		}
		outcome = Object.freeze(result);
		scheduleRecovery();
		publish();
		return result;
	});
	/** Succeeds once the current work may be replaced. */
	const gate = Effect.fnUntraced(function* (id: string): Effect.fn.Return<void, StoppedAction> {
		while (alive && current.action.kind === 'decide-replacement') {
			const intent = current.action.intent;
			let picked: PendingPick | undefined;
			const answer = yield* Effect.promise(() =>
				capabilities.dialogs.ask({ kind: 'replacement', intent }, (choice) => {
					if (alive && choice === 'save' && needsPicker()) {
						picked = beginPick('readwrite');
					}
				})
			);
			if (!alive) {
				break;
			}
			current = yield* required('prepare', chooseReplacement(current, answer ?? 'cancel'));
			publish();
			if (answer === 'save') {
				const saved = yield* settled(saveEffect(id, false, picked));
				if (current.action.kind === 'save-before-replacement') {
					current = finishPreparation(current, id).state;
				}
				outcome = saved;
				publish();
			}
		}
		if (!alive || current.action.kind !== 'replace-ready') {
			return yield* Effect.fail(cancelled('replacement'));
		}
	});
	const install = Effect.fnUntraced(function* (
		id: string,
		candidate: Candidate,
		intent: ReplacementKind
	): Effect.fn.Return<WriterActionOutcome, StoppedAction> {
		if (
			intent === 'open' &&
			current.work.recoveredFrom &&
			current.work.location === null &&
			candidate.work.location
		) {
			const match = reconnectDecision(current.work, candidate.work);
			const choice =
				match === 'matching-original'
					? 'keep-recovered'
					: yield* Effect.promise(() => capabilities.dialogs.ask({ kind: 'reconnect' }));
			if (!alive) {
				return { kind: 'closed' };
			}
			if (choice === null) {
				return yield* Effect.fail(cancelled('replacement'));
			}
			if (choice === 'keep-recovered') {
				const connected = yield* required(
					'prepare',
					reconnectWork(
						current,
						candidate.work,
						match === 'matching-original' ? 'matching-original' : 'keep-recovered'
					)
				);
				installSession(connected, candidate);
				return { kind: 'reconnected' };
			}
		}
		yield* gate(id);
		// Edits made during a reconnect dialog can revoke replace-ready permission; gate sees the latest state.
		if (intent !== 'restore') {
			cleanupRecovery('discard-work');
		}
		const replaced = yield* required('prepare', replaceWork(current, id, candidate.work));
		installSession(replaced, candidate, {
			outlineOpen: navigation.outlineOpen,
			notesOpen: navigation.notesOpen,
			anchor: 0,
			head: 0,
			scrollTop: 0
		});
		return { kind: 'replaced' };
	});
	const readCandidate = Effect.fnUntraced(function* (
		markdown: WriterInputFile,
		notes: WriterInputFile | undefined,
		target: WriterDirectory | null
	): Effect.fn.Return<Candidate, StoppedAction> {
		if (!isManuscriptFileName(markdown.name)) {
			return yield* Effect.fail(
				failed('prepare', invalid('Select a .md, .markdown or .txt manuscript to open.'))
			);
		}
		const notesName = sidecarName(markdown.name);
		const companion = notes && sidecarNames(markdown.name).includes(notes.name) ? notes : undefined;
		const bytes = yield* attempt('read', async () => ({
			markdown: await markdown.text(),
			notes: companion ? await companion.text() : null
		}));
		const manuscript =
			bytes.notes === null
				? createManuscript(capabilities.id(), bytes.markdown)
				: (yield* required(
						'parse',
						Result.mapError(
							decodeSidecarJson(bytes.notes, bytes.markdown, markdown.name),
							({ message }) => invalid(message)
						)
					)).manuscript;
		const work = yield* required(
			'prepare',
			prepareWork(manuscript, capabilities.id(), 0, {
				kind: 'opened',
				location: target ? { id: capabilities.id(), markdownName: markdown.name, notesName } : null,
				evidence:
					bytes.notes === null
						? { kind: 'text', markdown: hashText(bytes.markdown) }
						: { kind: 'pair', markdown: hashText(bytes.markdown), notes: hashText(bytes.notes) }
			})
		);
		return { work, fileName: markdown.name, directory: target };
	});
	const importEffect = Effect.fnUntraced(function* (
		id: string,
		markdown: WriterInputFile,
		notes: WriterInputFile | undefined
	): Effect.fn.Return<WriterActionOutcome, StoppedAction> {
		return yield* install(id, yield* readCandidate(markdown, notes, null), 'open');
	});
	const openEffect = Effect.fnUntraced(function* (
		id: string,
		pick: PendingPick
	): Effect.fn.Return<WriterActionOutcome, StoppedAction> {
		const target = yield* pickedDirectory(pick);
		/** The manuscripts that may use each notes file. Only older notes files can have several. */
		const claims = new Map<string, readonly string[]>();
		const findNotes = async (name: string): Promise<WriterInputFile | undefined> => {
			for (const notesName of sidecarNames(name)) {
				const file = await existingFile(target, notesName);
				// A failed save can leave an empty file, which must not hide older notes.
				if (!file || file.size === 0) {
					continue;
				}
				// A shared notes file belongs to the manuscript it names, if that one is still here.
				const rivals = claims.get(notesName)?.filter((other) => other !== name) ?? [];
				const owner = rivals.length > 0 ? sidecarOwner(await file.text()) : undefined;
				if (owner === undefined || !rivals.includes(owner)) {
					return { name: notesName, text: () => file.text() };
				}
			}
			return undefined;
		};
		const listed = yield* attempt('read', async () => {
			const files: WriterFile[] = [];
			for await (const file of target.values()) {
				if (file.kind === 'file' && isManuscriptFileName(file.name)) {
					files.push(file);
					for (const notesName of sidecarNames(file.name)) {
						claims.set(notesName, [...(claims.get(notesName) ?? []), file.name]);
					}
				}
			}
			const candidates = await Promise.all(
				files.map(async (file) => ({
					name: file.name,
					modifiedAt: (await file.getFile()).lastModified,
					hasNotes: (await findNotes(file.name)) !== undefined
				}))
			);
			return candidates.sort((a, b) => b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name));
		});
		const [first] = listed;
		if (!first) {
			return yield* Effect.fail(
				failed('prepare', invalid('This folder has no .md, .markdown or .txt manuscripts.'))
			);
		}
		const name =
			listed.length === 1
				? first.name
				: yield* Effect.promise(() =>
						capabilities.dialogs.ask({ kind: 'manuscript', candidates: listed })
					);
		if (!name) {
			return yield* Effect.fail(cancelled('name'));
		}
		if (!listed.some((candidate) => candidate.name === name)) {
			return yield* Effect.fail(failed('prepare', invalid('Unknown manuscript selection.')));
		}
		const loaded = yield* attempt('read', async () => {
			const file = await (await target.getFileHandle(name)).getFile();
			return { file, notes: await findNotes(name) };
		});
		const candidate = yield* readCandidate(
			{ name, text: () => loaded.file.text() },
			loaded.notes,
			target
		);
		return yield* install(id, candidate, 'open');
	});
	const newEffect = Effect.fnUntraced(function* (
		id: string
	): Effect.fn.Return<WriterActionOutcome, StoppedAction> {
		const work = yield* required(
			'prepare',
			prepareWork(createManuscript(capabilities.id()), capabilities.id(), 0, { kind: 'new' })
		);
		return yield* install(id, { work, fileName: 'Untitled', directory: null }, 'new');
	});
	const restoreEffect = Effect.fnUntraced(function* (
		id: string,
		selected: RecoveryState
	): Effect.fn.Return<WriterActionOutcome, StoppedAction> {
		yield* gate(id);
		// Nothing may await between this read/revalidation and installation.
		const raw = yield* required('read', readRecovery());
		const work = yield* required('parse', restoreOtherCopy(selected, raw, capabilities.id(), 0));
		const replaced = yield* required('prepare', replaceWork(current, id, work));
		// Preserve record object identity used by recovery ownership/freshness policy.
		recovery = selected;
		const { record } = work.recoveredFrom;
		installSession(replaced, { fileName: record.fileName, directory: null }, record.context);
		return { kind: 'replaced' };
	});

	readRecovery();
	const stopObserve = capabilities.recovery.observe(() => {
		if (alive) {
			readRecovery();
			publish();
		}
	});
	const stopLifecycle = capabilities.lifecycle.listen(
		() => {
			flush();
		},
		() => needsUnloadWarning(recovery, current.work)
	);
	publish();
	const controller: WriterController = {
		getView: () => published,
		subscribe(listener) {
			if (!alive) {
				return () => {};
			}
			listeners.add(listener);
			listener(published);
			return () => {
				listeners.delete(listener);
			};
		},
		edit(manuscript, revision) {
			if (!alive) {
				return Result.fail(invalid('Workspace closed.'));
			}
			const edited = acceptEdit(current, manuscript, revision);
			if (Result.isFailure(edited)) {
				return Result.fail(edited.failure);
			}
			current = edited.success;
			scheduleRecovery();
			publish();
			return Result.succeed(undefined);
		},
		navigate(context) {
			if (alive) {
				navigation = Object.freeze({ ...context });
				scheduleRecovery();
				publish();
			}
		},
		runEditorTask<A>(operation: () => Promise<A>): Promise<WriterEditorTaskOutcome<A>> {
			if (!alive) {
				return Promise.resolve(Object.freeze({ kind: 'closed' }));
			}
			const { sessionId, revision } = current.work;
			// Preserve gesture activation and observe rejection before the runtime starts waiting.
			const pending = browserPromise(operation);
			if (!alive) {
				return Promise.resolve(Object.freeze({ kind: 'closed' }));
			}
			const abort = new AbortController();
			const task = runtime
				.runPromiseExit(
					Effect.promise(() => pending),
					{ signal: abort.signal }
				)
				.then((exit): WriterEditorTaskOutcome<A> => {
					if (!alive) {
						return Object.freeze({ kind: 'closed' });
					}
					if (current.work.sessionId !== sessionId || current.work.revision !== revision) {
						return Object.freeze({ kind: 'stale' });
					}
					if (Exit.isFailure(exit)) {
						return Object.freeze({
							kind: 'failed',
							issue: Object.freeze({
								kind: 'defect',
								reason: 'io',
								message: browserIssue(Cause.squash(exit.cause)).message
							})
						});
					}
					return Result.isFailure(exit.value)
						? Object.freeze({ kind: 'failed', issue: exit.value.failure })
						: Object.freeze({ kind: 'completed', value: exit.value.success });
				});
			editorTasks.set(abort, task);
			void task.then(() => {
				editorTasks.delete(abort);
			});
			return task;
		},
		save: () =>
			begin('save', (id) =>
				saveEffect(id, false, needsPicker() ? beginPick('readwrite') : undefined)
			),
		saveAs: () =>
			begin('save-as', (id) =>
				saveEffect(
					id,
					true,
					capabilities.files.pickerAvailable ? beginPick('readwrite') : undefined
				)
			),
		open() {
			const started = start('open');
			if (Result.isFailure(started)) {
				return started.failure;
			}
			const id = started.success;
			if (!capabilities.files.pickerAvailable) {
				pendingInput = id;
				return Object.freeze({ kind: 'input-required', id });
			}
			const pick = beginPick('read');
			return Object.freeze({ kind: 'started', completion: run(id, openEffect(id, pick)) });
		},
		completeOpen(id, markdown, notes) {
			if (!alive) {
				return Promise.resolve({ kind: 'closed' });
			}
			if (pendingInput !== id || current.action.kind === 'idle' || current.action.id !== id) {
				return Promise.resolve({ kind: 'stale-input' });
			}
			pendingInput = null;
			return markdown
				? run(id, importEffect(id, markdown, notes))
				: Promise.resolve(finish(id, cancelled('picker')));
		},
		importFiles: (markdown, notes) => begin('open', (id) => importEffect(id, markdown, notes)),
		newManuscript: () => begin('new', newEffect),
		restoreRecovery: () => begin('restore', (id) => restoreEffect(id, recovery)),
		keepThisTab: () => flush('keep-this-tab'),
		discardUnreadable: () => flush('discard-unreadable'),
		flushRecovery: () => flush(),
		needsUnloadWarning: () => needsUnloadWarning(recovery, current.work),
		dispose() {
			if (disposal) {
				return disposal;
			}
			alive = false;
			pendingInput = null;
			const issues: PersistenceIssue[] = [];
			for (const release of [stopObserve, stopLifecycle, () => capabilities.dialogs.dispose()]) {
				const released = browserCall(release);
				if (Result.isFailure(released)) {
					issues.push(released.failure);
				}
			}
			const downloadsReleased = browserCall(() => capabilities.downloads.dispose());
			if (Result.isFailure(downloadsReleased)) {
				issues.push(downloadsReleased.failure);
			} else {
				issues.push(...downloadsReleased.success);
			}
			listeners.clear();
			cancelDebounce();
			activeAbort?.abort();
			for (const abort of editorTasks.keys()) {
				abort.abort();
			}
			disposal = (async () => {
				await Promise.all([activeTask, ...editorTasks.values()]);
				await runtime.dispose();
				return Object.freeze({ save: lastSave, issues: Object.freeze(issues) });
			})();
			return disposal;
		}
	};
	return controller;
}
