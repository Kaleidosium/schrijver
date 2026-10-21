import { Cause, Effect, Exit, Layer, ManagedRuntime, Result } from 'effect';
import {
	createManuscript,
	decodeSidecarJson,
	encodeSidecar,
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
import { writeManuscriptPair } from './writer-file-effects';
import { fallbackFileNames, hashText, parseMarkdownFileName, sidecarName } from './writer-document';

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
	readonly sessionChange: {
		readonly serial: number;
		readonly kind: 'fresh-history-clear-note-selection' | 'retain-history-and-selection';
	} | null;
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

const emptyContext: RecoveryContext = Object.freeze({
	anchor: 0,
	head: 0,
	scrollTop: 0,
	outlineOpen: false,
	notesOpen: false
});
const cancelled = (
	stage: 'picker' | 'name' | 'replacement'
): Extract<SaveOutcome, { kind: 'cancelled' }> => Object.freeze({ kind: 'cancelled', stage });
function failed(
	stage: 'prepare' | 'permission' | 'read' | 'parse',
	issue: PersistenceIssue,
	cleanupIssue?: PersistenceIssue
): SaveOutcome {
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
function isManuscriptFileName(name: string): boolean {
	return /\.(?:md|markdown|txt)$/i.test(name);
}

function recoveryCall<A>(
	call: () => Result.Result<A, PersistenceIssue>
): Result.Result<A, PersistenceIssue> {
	const attempted = browserCall(call);
	return Result.isFailure(attempted) ? Result.fail(attempted.failure) : attempted.success;
}

type Pick = Promise<Result.Result<WriterDirectory, PickerFailure>>;
interface Candidate {
	readonly work: PersistenceWork;
	readonly fileName: string;
	readonly directory: WriterDirectory | null;
	readonly navigation?: RecoveryContext;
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
	let navigation = Object.freeze({ ...(initial.navigation ?? emptyContext) });
	let directory = initial.directory ?? null;
	let alive = true;
	let outcome: WriterActionOutcome | null = null;
	let lastSave: SaveOutcome | null = null;
	let sessionChange: WriterView['sessionChange'] = null;
	let sessionSerial = 0;
	let checkpointCounter = 0;
	let downloadTime = 0;
	let pendingInput: string | null = null;
	let activeAbort: AbortController | null = null;
	let activeTask: Promise<WriterActionOutcome> | null = null;
	let debounceAbort: AbortController | null = null;
	const debounceTasks = new Set<Promise<unknown>>();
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
		debounceAbort?.abort();
		debounceAbort = null;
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
		const abort = new AbortController();
		debounceAbort = abort;
		const task = runtime.runPromiseExit(
			Effect.sleep(600).pipe(
				Effect.andThen(
					Effect.sync(() => {
						if (alive && !abort.signal.aborted) {
							flush();
						}
					})
				)
			),
			{ signal: abort.signal }
		);
		debounceTasks.add(task);
		void task.then(() => {
			debounceTasks.delete(task);
		});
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
	function beginPick(mode: 'read' | 'readwrite'): Pick {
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
			current = finishPreparation(
				current,
				id,
				result.kind === 'cancelled' || result.kind === 'failed' ? result : cancelled('replacement')
			).state;
		}
		outcome = Object.freeze(result);
		publish();
		return result;
	}
	function run(
		id: string,
		effect: Effect.Effect<WriterActionOutcome>
	): Promise<WriterActionOutcome> {
		const abort = new AbortController();
		activeAbort = abort;
		const task = runtime
			.runPromiseExit(effect, { signal: abort.signal })
			.then((exit): WriterActionOutcome => {
				if (!alive) {
					return Object.freeze({ kind: 'closed' });
				}
				if (Exit.isFailure(exit)) {
					const issue: PersistenceIssue = {
						kind: 'defect',
						reason: 'io',
						message: Cause.pretty(exit.cause)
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
				const result = exit.value;
				return finish(id, result);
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
	function start(intent: 'save' | 'save-as' | ReplacementKind): string | WriterActionOutcome {
		if (!alive) {
			return Object.freeze({ kind: 'closed' });
		}
		const requested = requestAction(current, capabilities.id(), intent);
		if (requested.kind === 'busy') {
			return Object.freeze({ kind: 'busy' });
		}
		current = requested.state;
		lastSave = null;
		outcome = null;
		publish();
		return current.action.kind === 'idle' ? { kind: 'busy' } : current.action.id;
	}
	function saveEffect(id: string, saveAs: boolean, picked?: Pick): Effect.Effect<SaveOutcome> {
		return Effect.gen(function* () {
			lastSave = null;
			let target = saveAs ? null : directory;
			let targetName = fileName;
			let location = saveAs ? null : current.work.location;
			if (!target && capabilities.files.pickerAvailable) {
				if (!picked) {
					return failed('prepare', invalid('Choose a folder from the original user handler.'));
				}
				const selected = yield* Effect.promise(() => picked);
				if (Result.isFailure(selected)) {
					return selected.failure.kind === 'cancelled'
						? cancelled('picker')
						: failed('prepare', selected.failure.issue);
				}
				target = selected.success;
			}
			if (!location || !target) {
				const name = yield* Effect.promise(() =>
					capabilities.dialogs.ask({
						kind: 'name',
						defaultValue: fileName.replace(/\.(?:md|markdown|txt)$/i, ''),
						download: !target,
						intent: saveAs ? 'save-as' : 'save'
					})
				);
				if (name === null) {
					return cancelled('name');
				}
				const normalized = parseMarkdownFileName(name);
				if (Result.isFailure(normalized)) {
					return failed('prepare', invalid(normalized.failure.message));
				}
				targetName = normalized.success;
				if (!target) {
					downloadTime = Math.max(new Date(capabilities.now()).getTime(), downloadTime + 1);
					targetName = fallbackFileNames(normalized.success, new Date(downloadTime)).markdown;
				}
				location = Object.freeze({
					id: capabilities.id(),
					markdownName: targetName,
					notesName: sidecarName(targetName)
				});
			}
			if (target) {
				const selectedTarget = target;
				const permission = yield* Effect.promise(() =>
					browserPromise(async () => {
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
					})
				);
				if (Result.isFailure(permission)) {
					return failed('permission', permission.failure);
				}
				if (!permission.success) {
					return failed('permission', {
						kind: 'expected',
						reason: 'permission-denied',
						message: 'Folder edit permission denied.'
					});
				}
			}
			const bytes = Object.freeze({
				markdown: current.work.manuscript.text,
				notes: `${JSON.stringify(encodeSidecar(current.work.manuscript, location.markdownName), null, 2)}\n`
			});
			const captured = captureSave(current, location, {
				markdown: hashText(bytes.markdown),
				notes: hashText(bytes.notes)
			});
			if (Result.isFailure(captured)) {
				return failed('prepare', captured.failure);
			}
			current = captured.success;
			publish();
			let result: SaveOutcome;
			if (target) {
				result = yield* writeManuscriptPair(
					target,
					location,
					bytes,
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
				directory = target;
				fileName = location.markdownName;
				cleanupRecovery('saved-current');
			}
			outcome = Object.freeze(result);
			scheduleRecovery();
			publish();
			return result;
		});
	}
	function gate(id: string): Effect.Effect<boolean> {
		return Effect.gen(function* () {
			while (alive && current.action.kind === 'decide-replacement') {
				const intent = current.action.intent;
				let picked: Pick | undefined;
				const answer = yield* Effect.promise(() =>
					capabilities.dialogs.ask({ kind: 'replacement', intent }, (choice) => {
						if (alive && choice === 'save' && needsPicker()) {
							picked = beginPick('readwrite');
						}
					})
				);
				if (!alive) {
					return false;
				}
				const choice = answer === 'save' || answer === 'discard' ? answer : 'cancel';
				const chosen = chooseReplacement(current, choice);
				if (Result.isFailure(chosen)) {
					return false;
				}
				current = chosen.success;
				publish();
				if (choice === 'cancel') {
					return false;
				}
				if (choice === 'save') {
					const saved = yield* saveEffect(id, false, picked);
					if (current.action.kind === 'save-before-replacement') {
						current = finishPreparation(
							current,
							id,
							saved.kind === 'failed' || saved.kind === 'cancelled'
								? saved
								: cancelled('replacement')
						).state;
					}
					outcome = saved;
					publish();
				}
			}
			return alive && current.action.kind === 'replace-ready';
		});
	}
	function install(
		id: string,
		candidate: Candidate,
		intent: ReplacementKind
	): Effect.Effect<WriterActionOutcome> {
		return Effect.gen(function* () {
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
				if (choice === 'cancel' || choice === null) {
					return cancelled('replacement');
				}
				if (choice === 'keep-recovered') {
					const connected = reconnectWork(
						current,
						candidate.work,
						match === 'matching-original' ? 'matching-original' : 'keep-recovered'
					);
					if (Result.isFailure(connected)) {
						return failed('prepare', connected.failure);
					}
					current = connected.success.state;
					directory = candidate.directory;
					fileName = candidate.fileName;
					sessionChange = Object.freeze({
						serial: ++sessionSerial,
						kind: connected.success.session
					});
					scheduleRecovery();
					return { kind: 'reconnected' };
				}
			}
			if (!(yield* gate(id))) {
				return cancelled('replacement');
			}
			// Edits made during a reconnect dialog can revoke replace-ready permission; gate sees the latest state.
			if (intent !== 'restore') {
				cleanupRecovery('discard-work');
			}
			const replaced = replaceWork(current, id, candidate.work);
			if (Result.isFailure(replaced)) {
				return failed('prepare', replaced.failure);
			}
			current = replaced.success.state;
			directory = candidate.directory;
			fileName = candidate.fileName;
			navigation = Object.freeze({
				...(candidate.navigation ?? {
					outlineOpen: navigation.outlineOpen,
					notesOpen: navigation.notesOpen,
					anchor: 0,
					head: 0,
					scrollTop: 0
				})
			});
			sessionChange = Object.freeze({ serial: ++sessionSerial, kind: replaced.success.session });
			scheduleRecovery();
			return { kind: 'replaced' };
		});
	}
	function readCandidate(
		markdown: WriterInputFile,
		notes: WriterInputFile | undefined,
		target: WriterDirectory | null
	): Effect.Effect<Result.Result<Candidate, SaveOutcome>> {
		return Effect.gen(function* () {
			if (!isManuscriptFileName(markdown.name)) {
				return Result.fail(
					failed('prepare', invalid('Select a .md, .markdown or .txt manuscript to open.'))
				);
			}
			const companion = notes?.name === sidecarName(markdown.name) ? notes : undefined;
			const read = yield* Effect.promise(() =>
				browserPromise(async () => ({
					markdown: await markdown.text(),
					notes: companion ? await companion.text() : null
				}))
			);
			if (Result.isFailure(read)) {
				return Result.fail(failed('read', read.failure));
			}
			const bytes = read.success;
			const decoded =
				bytes.notes === null
					? Result.succeed({
							manuscript: createManuscript(capabilities.id(), bytes.markdown),
							fileName: markdown.name
						})
					: decodeSidecarJson(bytes.notes, bytes.markdown, markdown.name);
			if (Result.isFailure(decoded)) {
				return Result.fail(failed('parse', invalid(decoded.failure.message)));
			}
			const work = prepareWork(decoded.success.manuscript, capabilities.id(), 0, {
				kind: 'opened',
				location: target
					? {
							id: capabilities.id(),
							markdownName: markdown.name,
							notesName: sidecarName(markdown.name)
						}
					: null,
				evidence:
					bytes.notes === null
						? { kind: 'text', markdown: hashText(bytes.markdown) }
						: { kind: 'pair', markdown: hashText(bytes.markdown), notes: hashText(bytes.notes) }
			});
			if (Result.isFailure(work)) {
				return Result.fail(failed('prepare', work.failure));
			}
			return Result.succeed({
				work: work.success,
				fileName: decoded.success.fileName,
				directory: target
			});
		});
	}
	function openEffect(id: string, pick: Pick): Effect.Effect<WriterActionOutcome> {
		return Effect.gen(function* () {
			const picked = yield* Effect.promise(() => pick);
			if (Result.isFailure(picked)) {
				return picked.failure.kind === 'cancelled'
					? cancelled('picker')
					: failed('prepare', picked.failure.issue);
			}
			const target = picked.success;
			const listed = yield* Effect.promise(() =>
				browserPromise(async () => {
					const files: WriterFile[] = [];
					const existingNames = new Set<string>();
					for await (const file of target.values()) {
						if (file.kind === 'file') {
							existingNames.add(file.name);
							if (isManuscriptFileName(file.name)) {
								files.push(file);
							}
						}
					}
					const candidates = [];
					for (const file of files) {
						const snapshot = await file.getFile();
						candidates.push({
							name: file.name,
							modifiedAt: snapshot.lastModified,
							hasNotes: existingNames.has(sidecarName(file.name))
						});
					}
					return candidates.sort(
						(a, b) => b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name)
					);
				})
			);
			if (Result.isFailure(listed)) {
				return failed('read', listed.failure);
			}
			if (listed.success.length === 0) {
				return failed('read', invalid('No manuscripts found in this folder.'));
			}
			const single = listed.success.length === 1 ? listed.success[0] : undefined;
			const name = single
				? single.name
				: yield* Effect.promise(() =>
						capabilities.dialogs.ask({
							kind: 'manuscript',
							candidates: Object.freeze(listed.success.map((item) => Object.freeze(item)))
						})
					);
			if (!name) {
				return cancelled('name');
			}
			if (!listed.success.some((candidate) => candidate.name === name)) {
				return failed('prepare', invalid('Unknown manuscript selection.'));
			}
			const loaded = yield* Effect.promise(() =>
				browserPromise(async () => {
					const file = await (await target.getFileHandle(name)).getFile();
					let notes: WriterInputFile | undefined;
					try {
						const noteFile = await (await target.getFileHandle(sidecarName(name))).getFile();
						notes = { name: sidecarName(name), text: () => noteFile.text() };
					} catch (error) {
						if (!(error instanceof Error && error.name === 'NotFoundError')) {
							throw error;
						}
					}
					return { file, notes };
				})
			);
			if (Result.isFailure(loaded)) {
				return failed('read', loaded.failure);
			}
			const candidate = yield* readCandidate(
				{ name, text: () => loaded.success.file.text() },
				loaded.success.notes,
				target
			);
			return Result.isFailure(candidate)
				? candidate.failure
				: yield* install(id, candidate.success, 'open');
		});
	}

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
								message: Cause.pretty(exit.cause)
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
		save() {
			const id = start('save');
			if (typeof id !== 'string') {
				return Promise.resolve(id);
			}
			const picked = needsPicker() ? beginPick('readwrite') : undefined;
			return run(id, saveEffect(id, false, picked));
		},
		saveAs() {
			const id = start('save-as');
			if (typeof id !== 'string') {
				return Promise.resolve(id);
			}
			const picked = capabilities.files.pickerAvailable ? beginPick('readwrite') : undefined;
			return run(id, saveEffect(id, true, picked));
		},
		open() {
			const id = start('open');
			if (typeof id !== 'string') {
				return { kind: id.kind === 'closed' ? 'closed' : 'busy' };
			}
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
			if (!markdown) {
				return Promise.resolve(finish(id, cancelled('picker')));
			}
			return run(
				id,
				Effect.gen(function* () {
					const candidate = yield* readCandidate(markdown, notes, null);
					return Result.isFailure(candidate)
						? candidate.failure
						: yield* install(id, candidate.success, 'open');
				})
			);
		},
		importFiles(markdown, notes) {
			const id = start('open');
			if (typeof id !== 'string') {
				return Promise.resolve(id);
			}
			return run(
				id,
				Effect.gen(function* () {
					const candidate = yield* readCandidate(markdown, notes, null);
					return Result.isFailure(candidate)
						? candidate.failure
						: yield* install(id, candidate.success, 'open');
				})
			);
		},
		newManuscript() {
			const id = start('new');
			if (typeof id !== 'string') {
				return Promise.resolve(id);
			}
			return run(
				id,
				Effect.gen(function* () {
					const work = prepareWork(createManuscript(capabilities.id()), capabilities.id(), 0, {
						kind: 'new'
					});
					return Result.isFailure(work)
						? failed('prepare', work.failure)
						: yield* install(
								id,
								{ work: work.success, fileName: 'Untitled', directory: null },
								'new'
							);
				})
			);
		},
		restoreRecovery() {
			const id = start('restore');
			if (typeof id !== 'string') {
				return Promise.resolve(id);
			}
			const selected = recovery;
			return run(
				id,
				Effect.gen(function* () {
					if (!(yield* gate(id))) {
						return cancelled('replacement');
					}
					// Nothing may await between this read/revalidation and installation.
					const raw = readRecovery();
					if (Result.isFailure(raw)) {
						return failed('read', raw.failure);
					}
					const candidate = restoreOtherCopy(selected, raw.success, capabilities.id(), 0);
					if (Result.isFailure(candidate)) {
						return failed('parse', candidate.failure);
					}
					const observed = selected.observed;
					if (observed?.kind !== 'readable') {
						return failed('parse', invalid('No readable recovery selected.'));
					}
					const replaced = replaceWork(current, id, candidate.success);
					if (Result.isFailure(replaced)) {
						return failed('prepare', replaced.failure);
					}
					// Preserve record object identity used by recovery ownership/freshness policy.
					recovery = selected;
					current = replaced.success.state;
					directory = null;
					fileName = observed.record.fileName;
					navigation = observed.record.context;
					sessionChange = Object.freeze({
						serial: ++sessionSerial,
						kind: replaced.success.session
					});
					scheduleRecovery();
					return { kind: 'replaced' };
				})
			);
		},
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
				await Promise.all([activeTask, ...debounceTasks, ...editorTasks.values()]);
				await runtime.dispose();
				return Object.freeze({ save: lastSave, issues: Object.freeze(issues) });
			})();
			return disposal;
		}
	};
	return controller;
}
