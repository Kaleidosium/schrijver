// Browser capabilities are constructed at the client composition point, never at import time.
import { Result } from 'effect';
import type { PersistenceIssue } from './writer-persistence';

export interface WriterStream {
	write(text: string): Promise<void>;
	close(): Promise<void>;
	abort(): Promise<void>;
}
export interface WriterFile {
	readonly kind: 'file';
	readonly name: string;
	getFile(): Promise<{ readonly lastModified: number; text(): Promise<string> }>;
	createWritable(): Promise<WriterStream>;
}
export interface WriterDirectory {
	values(): AsyncIterable<WriterFile | { readonly kind: 'directory'; readonly name: string }>;
	getFileHandle(name: string, options?: { readonly create?: boolean }): Promise<WriterFile>;
	queryPermission?(options: { readonly mode: 'readwrite' }): Promise<PermissionState>;
	requestPermission?(options: { readonly mode: 'readwrite' }): Promise<PermissionState>;
}
export type PickerFailure =
	| { readonly kind: 'cancelled' }
	| { readonly kind: 'failed'; readonly issue: PersistenceIssue };
export interface WriterFiles {
	readonly pickerAvailable: boolean;
	/** Invokes the native picker and attaches rejection handling before returning. */
	pickDirectory(mode: 'read' | 'readwrite'): Promise<Result.Result<WriterDirectory, PickerFailure>>;
}
export interface WriterRecoveryAccess {
	read(): Result.Result<string | null, PersistenceIssue>;
	write(raw: string): Result.Result<void, PersistenceIssue>;
	remove(): Result.Result<void, PersistenceIssue>;
	observe(changed: () => void): () => void;
}
export interface WriterLifecycle {
	listen(flush: () => void, warn: () => boolean): () => void;
}
export interface DownloadIssue extends PersistenceIssue {
	readonly cleanupIssue?: PersistenceIssue;
}
export interface WriterDownloads {
	request(name: string, text: string, mime: string): Result.Result<void, DownloadIssue>;
	dispose(): readonly PersistenceIssue[];
}
export type WriterDialog =
	| { readonly kind: 'replacement'; readonly intent: 'new' | 'open' | 'restore' }
	| {
			readonly kind: 'name';
			readonly defaultValue: string;
			readonly download: boolean;
			readonly intent?: 'save' | 'save-as';
	  }
	| {
			readonly kind: 'manuscript';
			readonly candidates: readonly {
				readonly name: string;
				readonly modifiedAt: number;
				readonly hasNotes?: boolean;
			}[];
	  }
	| { readonly kind: 'reconnect' };
export interface PendingWriterDialog {
	readonly id: number;
	readonly request: WriterDialog;
}
export interface WriterDialogs {
	ask(
		request: WriterDialog,
		beforeAnswer?: (answer: string | null) => void
	): Promise<string | null>;
	dispose(): void;
}

/** Known platform failures remain expected values; programming errors remain defects. */
export function browserIssue(error: unknown): PersistenceIssue {
	const name = error instanceof Error ? error.name : '';
	const expected = [
		'AbortError',
		'NotAllowedError',
		'SecurityError',
		'NotFoundError',
		'NotReadableError',
		'NoModificationAllowedError',
		'InvalidStateError',
		'QuotaExceededError',
		'UnknownError',
		'NotSupportedError',
		'TypeMismatchError'
	].includes(name);
	return Object.freeze({
		kind: expected ? 'expected' : 'defect',
		reason:
			name === 'NotAllowedError' || name === 'SecurityError'
				? 'permission-denied'
				: name === 'AbortError'
					? 'interrupted'
					: name === 'NotSupportedError'
						? 'unavailable'
						: 'io',
		message: error instanceof Error ? error.message : String(error)
	});
}
export function browserCall<A>(call: () => A): Result.Result<A, PersistenceIssue> {
	try {
		return Result.succeed(call());
	} catch (error) {
		return Result.fail(browserIssue(error));
	}
}
export async function browserPromise<A>(
	call: () => Promise<A>
): Promise<Result.Result<A, PersistenceIssue>> {
	try {
		return Result.succeed(await call());
	} catch (error) {
		return Result.fail(browserIssue(error));
	}
}

/** A UI bridge with no overwritten resolver; cancellation and teardown settle every request. */
export interface WriterDialogBridge extends WriterDialogs {
	answer(id: number, answer: string | null): boolean;
	subscribe(subscriber: (dialogs: readonly PendingWriterDialog[]) => void): () => void;
}
export function createWriterDialogs(): WriterDialogBridge {
	let nextId = 0;
	let closed = false;
	const pending = new Map<
		number,
		{
			request: WriterDialog;
			resolve: (answer: string | null) => void;
			beforeAnswer?: ((answer: string | null) => void) | undefined;
		}
	>();
	const subscribers = new Set<(dialogs: readonly PendingWriterDialog[]) => void>();
	function view(): readonly PendingWriterDialog[] {
		return Object.freeze(
			Array.from(pending, ([id, entry]) => Object.freeze({ id, request: entry.request }))
		);
	}
	function publish(): void {
		const current = view();
		for (const subscriber of subscribers) {
			subscriber(current);
		}
	}
	return {
		ask(
			request: WriterDialog,
			beforeAnswer?: (answer: string | null) => void
		): Promise<string | null> {
			if (closed) {
				return Promise.resolve(null);
			}
			return new Promise((resolve) => {
				pending.set(++nextId, {
					request: Object.freeze(
						request.kind === 'manuscript'
							? {
									...request,
									candidates: Object.freeze(
										request.candidates.map((candidate) => Object.freeze({ ...candidate }))
									)
								}
							: { ...request }
					),
					resolve,
					beforeAnswer
				});
				publish();
			});
		},
		answer(id: number, answer: string | null): boolean {
			const entry = pending.get(id);
			if (!entry) {
				return false;
			}
			const request = entry.request;
			if (
				answer !== null &&
				((request.kind === 'replacement' && !['save', 'discard', 'cancel'].includes(answer)) ||
					(request.kind === 'reconnect' &&
						!['keep-recovered', 'use-disk', 'cancel'].includes(answer)) ||
					(request.kind === 'manuscript' &&
						!request.candidates.some((candidate) => candidate.name === answer)))
			) {
				return false;
			}
			entry.beforeAnswer?.(answer);
			pending.delete(id);
			entry.resolve(answer);
			publish();
			return true;
		},
		subscribe(subscriber: (dialogs: readonly PendingWriterDialog[]) => void): () => void {
			if (closed) {
				subscriber(Object.freeze([]));
				return () => {};
			}
			subscribers.add(subscriber);
			subscriber(view());
			return () => {
				subscribers.delete(subscriber);
			};
		},
		dispose(): void {
			if (closed) {
				return;
			}
			closed = true;
			for (const entry of pending.values()) {
				entry.resolve(null);
			}
			pending.clear();
			publish();
			subscribers.clear();
		}
	};
}

export interface WriterBrowserHost extends Window {
	readonly URL: typeof URL;
	showDirectoryPicker?: (options: {
		readonly mode: 'read' | 'readwrite';
	}) => Promise<WriterDirectory>;
}

export function createWriterBrowser(
	host: WriterBrowserHost,
	document: Document,
	recoveryKey: string
): {
	readonly files: WriterFiles;
	readonly recovery: WriterRecoveryAccess;
	readonly lifecycle: WriterLifecycle;
	readonly downloads: WriterDownloads;
	readonly id: () => string;
	readonly now: () => string;
} {
	const releases = new Set<() => void>();
	let closed = false;
	const delayedIssues: PersistenceIssue[] = [];
	return {
		id: () => host.crypto.randomUUID(),
		now: () => new Date().toISOString(),
		files: {
			pickerAvailable: typeof host.showDirectoryPicker === 'function',
			pickDirectory(mode) {
				if (!host.showDirectoryPicker) {
					return Promise.resolve(
						Result.fail({
							kind: 'failed',
							issue: {
								kind: 'expected',
								reason: 'unavailable',
								message: 'Folder picker unavailable.'
							}
						})
					);
				}
				// This call precedes all runtime/layer work. Both synchronous throws and rejections are observed.
				try {
					return host.showDirectoryPicker({ mode }).then(
						(directory) => Result.succeed(directory),
						(error: unknown) =>
							Result.fail<PickerFailure>(
								error instanceof Error && error.name === 'AbortError'
									? { kind: 'cancelled' }
									: { kind: 'failed', issue: browserIssue(error) }
							)
					);
				} catch (error) {
					return Promise.resolve(
						Result.fail<PickerFailure>(
							error instanceof Error && error.name === 'AbortError'
								? { kind: 'cancelled' }
								: { kind: 'failed', issue: browserIssue(error) }
						)
					);
				}
			}
		},
		recovery: {
			read: () => browserCall(() => host.localStorage.getItem(recoveryKey)),
			write: (raw) =>
				browserCall(() => {
					host.localStorage.setItem(recoveryKey, raw);
				}),
			remove: () =>
				browserCall(() => {
					host.localStorage.removeItem(recoveryKey);
				}),
			observe(changed) {
				const listener = (event: StorageEvent): void => {
					// Re-read actual bytes; event.newValue may already be stale. Storage clear has a null key.
					if (event.key === recoveryKey || event.key === null) {
						changed();
					}
				};
				host.addEventListener('storage', listener);
				return () => {
					host.removeEventListener('storage', listener);
				};
			}
		},
		lifecycle: {
			listen(flush, warn) {
				const pagehide = (): void => {
					flush();
				};
				const visibility = (): void => {
					if (document.visibilityState === 'hidden') {
						flush();
					}
				};
				const beforeunload = (event: BeforeUnloadEvent): void => {
					flush();
					if (warn()) {
						event.preventDefault();
						event.returnValue = '';
					}
				};
				host.addEventListener('pagehide', pagehide);
				host.addEventListener('beforeunload', beforeunload);
				document.addEventListener('visibilitychange', visibility);
				return () => {
					host.removeEventListener('pagehide', pagehide);
					host.removeEventListener('beforeunload', beforeunload);
					document.removeEventListener('visibilitychange', visibility);
				};
			}
		},
		downloads: {
			request(name, text, mime) {
				if (closed) {
					return Result.fail({
						kind: 'expected',
						reason: 'unavailable',
						message: 'Downloads owner closed.'
					});
				}
				let release = (): void => {};
				try {
					const url = host.URL.createObjectURL(new Blob([text], { type: mime }));
					const resource: { anchor?: HTMLAnchorElement; timer?: number } = {};
					release = (): void => {
						if (!releases.delete(release)) {
							return;
						}
						if (resource.timer !== undefined) {
							host.clearTimeout(resource.timer);
						}
						try {
							resource.anchor?.remove();
						} finally {
							host.URL.revokeObjectURL(url);
						}
					};
					releases.add(release);
					resource.anchor = document.createElement('a');
					resource.anchor.href = url;
					resource.anchor.download = name;
					document.body.append(resource.anchor);
					resource.anchor.click();
					resource.timer = host.setTimeout(() => {
						const released = browserCall(release);
						if (Result.isFailure(released)) {
							delayedIssues.push(released.failure);
						}
					}, 0);
					return Result.succeed(undefined);
				} catch (error) {
					const cleanup = browserCall(release);
					return Result.fail({
						...browserIssue(error),
						...(Result.isFailure(cleanup) ? { cleanupIssue: cleanup.failure } : {})
					});
				}
			},
			dispose() {
				closed = true;
				const issues = delayedIssues.splice(0);
				for (const release of releases) {
					const result = browserCall(release);
					if (Result.isFailure(result)) {
						issues.push(result.failure);
					}
				}
				return Object.freeze(issues);
			}
		}
	};
}
