// Scoped shell I/O. A close commits one file, never a transaction spanning the pair.
import { Effect, Result } from 'effect';
import {
	browserIssue,
	browserPromise,
	type WriterDirectory,
	type WriterStream
} from './writer-browser';
import type { PairLocation, PersistenceIssue, SaveOutcome } from './writer-persistence';

const INTERRUPTED: PersistenceIssue = Object.freeze({
	kind: 'expected',
	reason: 'interrupted',
	message: 'Owner closed; native work may still complete.'
});

const nativeCall = (
	call: () => Promise<void>,
	lateIssue: (issue: PersistenceIssue) => void
): Effect.Effect<Result.Result<void, PersistenceIssue>> =>
	Effect.callback((resume) => {
		let interested = true;
		void browserPromise(call).then((result) => {
			if (interested) {
				resume(Effect.succeed(result));
			} else if (Result.isFailure(result)) {
				lateIssue(result.failure);
			}
		});
		return Effect.sync(() => {
			interested = false;
		});
	});

export const writeManuscriptPair = Effect.fnUntraced(function* (
	directory: WriterDirectory,
	location: PairLocation,
	bytes: { readonly markdown: string; readonly notes: string },
	progress: (outcome: SaveOutcome) => void,
	lateIssue: (issue: PersistenceIssue) => void
): Effect.fn.Return<SaveOutcome> {
	let latest: SaveOutcome | undefined;
	const report = (outcome: SaveOutcome): void => {
		latest = outcome;
		progress(outcome);
	};
	const writeSingleFile = Effect.fnUntraced(function* (
		file: 'markdown' | 'notes'
	): Effect.fn.Return<SaveOutcome | undefined> {
		const name = file === 'markdown' ? location.markdownName : location.notesName;
		let committed = false;
		let step: 'open' | 'write' | 'close' = 'open';
		let primary: PersistenceIssue | undefined;
		let cleanupIssue: PersistenceIssue | undefined;
		function failure(): SaveOutcome {
			const issue = primary ?? INTERRUPTED;
			return step === 'open'
				? { kind: 'write-failed', file, step, change: 'entry-unconfirmed', issue }
				: {
						kind: 'write-failed',
						file,
						step,
						change: 'unconfirmed',
						issue,
						...(cleanupIssue ? { cleanupIssue } : {})
					};
		}
		report(failure());
		const result = yield* Effect.scoped(
			Effect.gen(function* () {
				// Acquisition is interruptible. A non-abortable late acquisition is observed and aborted.
				const acquire = Effect.callback<WriterStream, PersistenceIssue>((resume) => {
					let interested = true;
					void browserPromise(async () => {
						const handle = await directory.getFileHandle(name, { create: true });
						if (!interested) {
							return null;
						}
						return await handle.createWritable();
					}).then(async (result) => {
						if (!interested) {
							if (Result.isFailure(result)) {
								lateIssue(result.failure);
							} else if (result.success) {
								const stream = result.success;
								const cleanup = await browserPromise(() => stream.abort());
								if (Result.isFailure(cleanup)) {
									lateIssue(cleanup.failure);
								}
							}
							return;
						}
						if (Result.isFailure(result)) {
							resume(Effect.fail(result.failure));
						} else if (result.success) {
							resume(Effect.succeed(result.success));
						}
					});
					return Effect.sync(() => {
						interested = false;
					});
				});
				const stream = yield* Effect.acquireRelease(
					acquire,
					(stream) =>
						Effect.promise(async () => {
							if (committed) {
								return;
							}
							const cleanup = await browserPromise(() => stream.abort());
							if (Result.isFailure(cleanup)) {
								cleanupIssue = cleanup.failure;
							}
							report(failure());
						}),
					{ interruptible: true }
				);
				step = 'write';
				report(failure());
				const written = yield* nativeCall(() => stream.write(bytes[file]), lateIssue);
				if (Result.isFailure(written)) {
					primary = written.failure;
					return false;
				}
				step = 'close';
				report(failure());
				const closed = yield* nativeCall(() => stream.close(), lateIssue);
				if (Result.isFailure(closed)) {
					primary = closed.failure;
					return false;
				}
				committed = true;
				return true;
			})
		).pipe(
			Effect.catch((issue) =>
				Effect.sync(() => {
					primary = issue;
					return false;
				})
			)
		);
		if (!result) {
			const outcome = Object.freeze(failure());
			report(outcome);
			return outcome;
		}
		return undefined;
	});
	const catchPairDefect = (defect: unknown): Effect.Effect<SaveOutcome> =>
		Effect.sync(() => {
			const issue: PersistenceIssue = { ...browserIssue(defect), kind: 'defect' };
			const outcome: SaveOutcome =
				latest?.kind === 'write-failed'
					? { ...latest, issue }
					: { kind: 'failed', stage: 'prepare', issue };
			report(outcome);
			return outcome;
		});
	for (const file of ['markdown', 'notes'] as const) {
		const outcome = yield* writeSingleFile(file).pipe(Effect.catchDefect(catchPairDefect));
		if (outcome) {
			return outcome;
		}
	}
	const outcome = Object.freeze({ kind: 'saved' as const });
	report(outcome);
	return outcome;
});
