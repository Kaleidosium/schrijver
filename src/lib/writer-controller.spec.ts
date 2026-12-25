// Controlled shell capabilities: these tests do not exercise native chooser/permission UI.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { Result } from 'effect';
import { hashText } from './writer-document';
import {
	createWriterController,
	type WriterController,
	type WriterView
} from './writer-controller';
import {
	createWriterDialogs,
	type PickerFailure,
	type PendingWriterDialog,
	type WriterDirectory,
	type WriterFile
} from './writer-browser';
import {
	addNote,
	updateNoteBody,
	createManuscript,
	editText,
	encodeRecovery,
	encodeSidecar
} from './writer-manuscript';
import {
	prepareWork,
	completedFiles,
	type PersistenceIssue,
	type PersistenceWork
} from './writer-persistence';

function value<A, E>(result: Result.Result<A, E>): A {
	if (Result.isFailure(result)) {
		throw new Error(String(result.failure));
	}
	return result.success;
}
function deferred<A>() {
	let resolve: (value: A) => void = () => {};
	let reject: (reason: unknown) => void = () => {};
	const promise = new Promise<A>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}
const context = Object.freeze({
	anchor: 0,
	head: 0,
	scrollTop: 0,
	outlineOpen: false,
	notesOpen: true
});
const now = '2026-10-17T00:00:00.000Z';
const initial = value(prepareWork(createManuscript('initial'), 'session', 0, { kind: 'new' }));
const controllers: WriterController[] = [];
afterEach(async () => {
	await Promise.all(controllers.splice(0).map((controller) => controller.dispose()));
	vi.restoreAllMocks();
});

function disk() {
	const calls: string[] = [];
	const committed = new Map<string, string>();
	const failures = new Map<string, unknown>();
	const waits = new Map<string, Promise<void>>();
	const hooks = { before: (_label: string): void => {} };
	const point = async (label: string): Promise<void> => {
		hooks.before(label);
		calls.push(label);
		await waits.get(label);
		if (failures.has(label)) {
			throw failures.get(label);
		}
	};
	function file(name: string): WriterFile {
		return {
			kind: 'file',
			name,
			async getFile() {
				await point(`${name}:read`);
				const text = committed.get(name) ?? '';
				return { lastModified: 1, size: text.length, text: async () => text };
			},
			async createWritable() {
				await point(`${name}:acquire`);
				let bytes = '';
				return {
					async write(text) {
						await point(`${name}:write`);
						bytes = text;
					},
					async close() {
						await point(`${name}:close`);
						committed.set(name, bytes);
					},
					async abort() {
						await point(`${name}:abort`);
					}
				};
			}
		};
	}
	const directory: WriterDirectory = {
		async *values() {
			await point('list');
			for (const name of committed.keys()) {
				yield file(name);
			}
		},
		async getFileHandle(name, options) {
			await point(`${name}:${options?.create ? 'handle' : 'lookup'}`);
			if (!options?.create && !committed.has(name)) {
				throw new DOMException('Missing companion', 'NotFoundError');
			}
			return file(name);
		},
		async queryPermission() {
			await point('query');
			return 'granted';
		},
		async requestPermission() {
			await point('permission');
			return 'granted';
		}
	};
	return { calls, committed, failures, waits, hooks, directory };
}
function fixture(
	options: { bound?: boolean; raw?: string | null; work?: PersistenceWork; picker?: boolean } = {}
) {
	const target = disk();
	const dialogs = createWriterDialogs();
	let pending: readonly PendingWriterDialog[] = [];
	dialogs.subscribe((view) => {
		pending = view;
	});
	let raw = options.raw ?? null;
	let sequence = 0;
	let observe = (): void => {};
	let lifecycleFlush = (): void => {};
	let lifecycleWarn = (): boolean => false;
	const cleanup: string[] = [];
	const lateIssues: PersistenceIssue[] = [];
	const pick = vi.fn((): Promise<Result.Result<WriterDirectory, PickerFailure>> =>
		Promise.resolve(Result.succeed(target.directory))
	);
	const read = vi.fn((): Result.Result<string | null, PersistenceIssue> => Result.succeed(raw));
	const write = vi.fn((bytes: string): Result.Result<void, PersistenceIssue> => {
		raw = bytes;
		return Result.succeed(undefined);
	});
	const remove = vi.fn((): Result.Result<void, PersistenceIssue> => {
		raw = null;
		return Result.succeed(undefined);
	});
	const download = vi.fn((): Result.Result<void, PersistenceIssue> => Result.succeed(undefined));
	const work =
		options.work ??
		(options.bound
			? value(
					prepareWork(initial.manuscript, 'session', 0, {
						kind: 'opened',
						location: { id: 'bound', markdownName: 'a.md', notesName: 'a.schrijver.json' },
						evidence: { kind: 'pair', markdown: '', notes: '' }
					})
				)
			: initial);
	const controller = createWriterController(
		{
			work,
			fileName: 'a.md',
			navigation: context,
			...(options.bound ? { directory: target.directory } : {})
		},
		{
			files: { pickerAvailable: options.picker ?? true, pickDirectory: pick },
			recovery: {
				read,
				write,
				remove,
				observe: (listener) => {
					observe = listener;
					return () => {
						cleanup.push('observer');
						observe = () => {};
					};
				}
			},
			lifecycle: {
				listen: (flush, warn) => {
					lifecycleFlush = flush;
					lifecycleWarn = warn;
					return () => {
						cleanup.push('lifecycle');
						lifecycleFlush = () => {};
					};
				}
			},
			dialogs: {
				ask: (request, before) => dialogs.ask(request, before),
				dispose: () => {
					cleanup.push('dialogs');
					dialogs.dispose();
				}
			},
			downloads: {
				request: download,
				dispose: () => {
					cleanup.push('downloads');
					return [];
				}
			},
			id: () => `generated-${++sequence}`,
			now: () => now,
			lateIssue: (issue) => {
				lateIssues.push(issue);
			}
		}
	);
	controllers.push(controller);
	return {
		controller,
		target,
		dialogs,
		pick,
		read,
		write,
		remove,
		download,
		cleanup,
		lateIssues,
		get raw() {
			return raw;
		},
		changeRaw(bytes: string | null, notify = true) {
			raw = bytes;
			if (notify) {
				observe();
			}
		},
		lifecycleFlush: () => lifecycleFlush(),
		lifecycleWarn: () => lifecycleWarn(),
		async answer(kind: PendingWriterDialog['request']['kind'], answer: string | null) {
			await vi.waitUntil(() => pending.some((dialog) => dialog.request.kind === kind));
			const dialog = pending.find((dialog) => dialog.request.kind === kind);
			if (!dialog) {
				throw new Error('Missing dialog');
			}
			expect(dialogs.answer(dialog.id, answer)).toBe(true);
		},
		get pending() {
			return pending;
		}
	};
}
function openAction(controller: WriterController) {
	const entry = controller.open();
	return entry.kind === 'started' ? entry.completion : Promise.resolve(entry);
}
function edit(controller: WriterController, text: string): void {
	const current = controller.getView().work;
	value(controller.edit(value(editText(current.manuscript, text, [])), current.revision + 1));
}
/** Notes saved for `name`, with one note that carries the same ID. */
function notesOf(name: string): string {
	const note = { id: name, body: '', createdAt: now, updatedAt: now, resolved: false };
	return JSON.stringify({ version: 1, projectId: name, markdownFile: name, notes: [note] });
}
function recoveryBytes(id = 'other', text = 'other work', counter = 1): string {
	return value(
		encodeRecovery(createManuscript(id, text), {
			fileName: 'other.md',
			context,
			updatedAt: now,
			revision: counter,
			baselineHash: 'text hash'
		})
	).raw;
}

describe('workspace controller document actions (controlled capabilities)', () => {
	it('calls the cold-runtime picker synchronously, observes rejection immediately, and rejects busy work', async () => {
		const f = fixture();
		const rejected = deferred<Result.Result<WriterDirectory, never>>();
		f.pick.mockReturnValueOnce(rejected.promise);
		const attempt = f.controller.save();
		expect(f.pick).toHaveBeenCalledTimes(1);
		expect(await openAction(f.controller)).toEqual({ kind: 'busy' });
		expect(f.pick).toHaveBeenCalledTimes(1);
		rejected.reject(new DOMException('Access refused', 'NotAllowedError'));
		expect(await attempt).toMatchObject({
			kind: 'failed',
			issue: { kind: 'expected', reason: 'permission-denied' }
		});
		expect(f.controller.getView().action.kind).toBe('idle');
	});

	it('writes both files from one snapshot while edits continue; later work remains dirty', async () => {
		const f = fixture({ bound: true });
		edit(f.controller, 'snapshot');
		const wait = deferred<void>();
		f.target.waits.set('a.md:write', wait.promise);
		const saving = f.controller.save();
		await vi.waitUntil(() => f.target.calls.includes('a.md:write'));
		const before = f.controller.getView();
		edit(f.controller, 'newer edit');
		f.controller.flushRecovery();
		wait.resolve();
		expect(await saving).toEqual({ kind: 'saved' });
		expect(f.target.committed.get('a.md')).toBe('snapshot');
		expect(JSON.parse(f.target.committed.get('a.schrijver.json') ?? '{}')).toMatchObject({
			projectId: 'initial'
		});
		expect(f.controller.getView().work.baseline?.version.revision).toBe(before.work.revision);
		expect(f.controller.getView().work.manuscript.text).toBe('newer edit');
		expect(f.controller.getView().dirty).toBe(true);
		expect(f.raw).toContain('newer edit');
		expect(f.target.calls.filter((call) => call.endsWith(':close'))).toEqual([
			'a.md:close',
			'a.schrijver.json:close'
		]);
		expect(f.target.calls.some((call) => call.endsWith(':abort'))).toBe(false);
		expect(Object.isFrozen(before)).toBe(true);
		expect(before.work.manuscript.text).toBe('snapshot');
	});

	it.each([
		['a.md:handle', 'markdown', 'open'],
		['a.md:acquire', 'markdown', 'open'],
		['a.md:write', 'markdown', 'write'],
		['a.md:close', 'markdown', 'close'],
		['a.schrijver.json:handle', 'notes', 'open'],
		['a.schrijver.json:acquire', 'notes', 'open'],
		['a.schrijver.json:write', 'notes', 'write'],
		['a.schrijver.json:close', 'notes', 'close']
	] as const)(
		'retains stage/commits on %s failure and aborts only acquired uncommitted streams',
		async (point, file, step) => {
			const f = fixture({ bound: true });
			edit(f.controller, 'draft');
			f.controller.flushRecovery();
			f.target.failures.set(point, new DOMException('I/O aborted', 'AbortError'));
			const result = await f.controller.save();
			expect(result).toMatchObject({
				kind: 'write-failed',
				file,
				step,
				change: step === 'open' ? 'entry-unconfirmed' : 'unconfirmed',
				issue: { kind: 'expected', reason: 'interrupted' }
			});
			if (result.kind !== 'write-failed') {
				throw new Error('Expected write failure');
			}
			expect(completedFiles(result)).toEqual(file === 'notes' ? ['markdown'] : []);
			expect(f.target.calls.filter((call) => call.endsWith(':abort'))).toEqual(
				step === 'open' ? [] : [`${file === 'markdown' ? 'a.md' : 'a.schrijver.json'}:abort`]
			);
			expect(f.controller.getView().dirty).toBe(true);
			expect(f.raw).toContain('draft');
		}
	);

	it('preserves primary and abort failures, and distinguishes defects', async () => {
		const f = fixture({ bound: true });
		edit(f.controller, 'draft');
		f.target.failures.set(
			'a.schrijver.json:write',
			new DOMException('write denied', 'NotAllowedError')
		);
		f.target.failures.set('a.schrijver.json:abort', new Error('cleanup defect'));
		expect(await f.controller.save()).toMatchObject({
			kind: 'write-failed',
			file: 'notes',
			issue: { kind: 'expected', message: 'The browser blocked access.' },
			cleanupIssue: { kind: 'defect', message: 'cleanup defect' }
		});
		expect(f.target.committed.get('a.md')).toBe('draft');
	});

	it('adopts a Save As location only after both commits', async () => {
		const f = fixture({ bound: true });
		edit(f.controller, 'draft');
		f.target.failures.set(
			'new.schrijver.json:close',
			new DOMException('close failed', 'UnknownError')
		);
		const attempt = f.controller.saveAs();
		await f.answer('name', 'new.md');
		expect(await attempt).toMatchObject({ kind: 'write-failed', file: 'notes', step: 'close' });
		expect(f.controller.getView().work.location?.id).toBe('bound');
		expect(f.controller.getView().fileName).toBe('a.md');
		f.target.failures.clear();
		const retry = f.controller.saveAs();
		await f.answer('name', 'new.md');
		expect(await retry).toEqual({ kind: 'saved' });
		expect(f.controller.getView().fileName).toBe('new.md');
		expect(f.controller.getView().work.location?.id).not.toBe('bound');
	});

	it('keeps file-save success separate from failed recovery cleanup', async () => {
		const f = fixture({ bound: true });
		edit(f.controller, 'draft');
		f.controller.flushRecovery();
		f.remove.mockReturnValueOnce(
			Result.fail({ kind: 'expected', reason: 'io', message: 'remove failed' })
		);
		expect(await f.controller.save()).toEqual({ kind: 'saved' });
		expect(f.controller.getView().dirty).toBe(false);
		expect(f.controller.getView().recovery.issue?.message).toBe('remove failed');
		expect(f.target.calls.filter((call) => call.endsWith(':close'))).toHaveLength(2);
	});

	it('download requests preserve work/recovery and leave the replacement decision outstanding', async () => {
		const f = fixture({ picker: false });
		edit(f.controller, 'draft');
		f.controller.flushRecovery();
		const replacing = f.controller.newManuscript();
		await f.answer('replacement', 'save');
		await f.answer('name', 'export');
		await vi.waitUntil(() => f.pending.some((dialog) => dialog.request.kind === 'replacement'));
		expect(f.controller.getView().outcome).toEqual({ kind: 'downloads-requested' });
		expect(f.controller.getView().dirty).toBe(true);
		expect(f.controller.getView().work.manuscript.text).toBe('draft');
		expect(f.download).toHaveBeenCalledTimes(2);
		expect(f.remove).not.toHaveBeenCalled();
		await f.answer('replacement', null);
		expect(await replacing).toEqual({ kind: 'cancelled', stage: 'replacement' });
		expect(f.raw).toContain('draft');
	});

	it('calls the save-before-replacement picker from the dialog answer handler', async () => {
		const f = fixture();
		edit(f.controller, 'draft');
		const replacing = f.controller.newManuscript();
		await f.answer('replacement', 'save');
		expect(f.pick).toHaveBeenCalledTimes(1);
		await f.answer('name', 'a.md');
		expect(await replacing).toEqual({ kind: 'replaced' });
		expect(f.target.committed.get('a.md')).toBe('draft');
		expect(f.controller.getView().dirty).toBe(false);
		expect(f.controller.getView().fileName).toBe('Untitled');
		expect(f.controller.getView().sessionChange?.kind).toBe('fresh-history-clear-note-selection');
	});

	it('preparation cancellation/permission/name errors retain accepted work', async () => {
		const f = fixture();
		edit(f.controller, 'draft');
		f.pick.mockResolvedValueOnce(Result.fail({ kind: 'cancelled' }));
		expect(await f.controller.save()).toEqual({ kind: 'cancelled', stage: 'picker' });
		const attempt = f.controller.save();
		await f.answer('name', '../bad');
		expect(await attempt).toMatchObject({
			kind: 'failed',
			stage: 'prepare',
			issue: { reason: 'invalid-input' }
		});
		f.target.directory.queryPermission = async () => 'prompt';
		f.target.directory.requestPermission = async () => 'denied';
		const denied = f.controller.save();
		await f.answer('name', 'a.md');
		expect(await denied).toMatchObject({ kind: 'failed', stage: 'permission' });
		expect(f.controller.getView().work.manuscript.text).toBe('draft');
		expect(f.target.committed.size).toBe(0);
	});

	it('fallback import parses before replacing; malformed/read failures retain work', async () => {
		const f = fixture({ picker: false });
		edit(f.controller, 'draft');
		const entry = f.controller.open();
		expect(entry.kind).toBe('input-required');
		if (entry.kind !== 'input-required') {
			throw new Error('Expected fallback');
		}
		expect(await f.controller.completeOpen(entry.id, null)).toEqual({
			kind: 'cancelled',
			stage: 'picker'
		});
		expect(
			await f.controller.importFiles(
				{ name: 'a.md', text: async () => 'disk' },
				{ name: 'a.schrijver.json', text: async () => '{broken' }
			)
		).toMatchObject({ kind: 'failed', stage: 'parse' });
		expect(
			await f.controller.importFiles({
				name: 'a.md',
				text: async () => {
					throw new DOMException('Read failed', 'NotReadableError');
				}
			})
		).toMatchObject({ kind: 'failed', stage: 'read' });
		expect(f.controller.getView().work.manuscript.text).toBe('draft');
		const opened = f.controller.importFiles({ name: 'actual.txt', text: async () => 'disk' });
		await f.answer('replacement', 'discard');
		expect(await opened).toEqual({ kind: 'replaced' });
		expect(f.controller.getView().fileName).toBe('actual.txt');
		expect(f.controller.getView().work.location).toBeNull();
	});

	it('native folder Open treats only missing companion data as optional', async () => {
		const f = fixture();
		f.target.committed.set('disk.md', 'disk text');
		const opened = openAction(f.controller);

		expect(await opened).toEqual({ kind: 'replaced' });
		expect(f.controller.getView().work.manuscript.text).toBe('disk text');
		f.target.failures.set(
			'disk.schrijver.json:lookup',
			new DOMException('Denied', 'NotAllowedError')
		);
		const denied = openAction(f.controller);

		expect(await denied).toMatchObject({
			kind: 'failed',
			stage: 'read',
			issue: { reason: 'permission-denied' }
		});
	});
});

describe('files this session has not seen', () => {
	const writes = (f: ReturnType<typeof fixture>) =>
		f.target.calls.filter((call) => call.endsWith(':handle'));
	const overwrites = (f: ReturnType<typeof fixture>) =>
		f.pending.flatMap(({ request }) => (request.kind === 'overwrite' ? [request] : []));
	async function opened(files: Readonly<Record<string, string>>) {
		const f = fixture();
		for (const [name, text] of Object.entries(files)) {
			f.target.committed.set(name, text);
		}
		expect(await openAction(f.controller)).toEqual({ kind: 'replaced' });
		return f;
	}

	it.each([
		['novel', 'novel.md', 'novel.schrijver.json'],
		['novel.txt', 'novel.txt', 'novel.txt.schrijver.json']
	])('asks before saving a new manuscript as %s over existing files', async (name, ...names) => {
		const f = fixture();
		f.target.committed.set(names[0], 'finished novel');
		f.target.committed.set(names[1], 'novel notes');
		const before = new Map(f.target.committed);
		edit(f.controller, 'scratch');

		const refused = f.controller.save();
		await f.answer('name', name);
		await vi.waitUntil(() => overwrites(f).length === 1);
		expect(overwrites(f)).toEqual([{ kind: 'overwrite', reason: 'exists', names }]);
		await f.answer('overwrite', null);
		expect(await refused).toEqual({ kind: 'cancelled', stage: 'overwrite' });
		expect(f.target.committed).toEqual(before);
		expect(writes(f)).toEqual([]);
		expect(f.controller.getView().dirty).toBe(true);
		expect(f.controller.getView().action.kind).toBe('idle');

		const accepted = f.controller.save();
		await f.answer('name', name);
		await f.answer('overwrite', 'replace');
		expect(await accepted).toEqual({ kind: 'saved' });
		expect(f.target.committed.get(names[0])).toBe('scratch');
	});

	it.each([
		['novel.md:', 'novel.md', 'outside text'],
		['novel.schrijver.json:', 'novel.schrijver.json', 'outside notes'],
		['novel.md:', 'novel.schrijver.json', 'outside notes'],
		['novel.schrijver.json:', 'novel.md', 'outside text']
	])(
		'never replaces a change made during the save, at any %s step, to %s',
		async (at, name, outside) => {
			const save = async (step: number) => {
				const f = await opened({
					'novel.md': 'novel',
					'novel.schrijver.json': notesOf('novel.md')
				});
				edit(f.controller, 'novel, edited');
				let steps = 0;
				let last = '';
				let late = false;
				let closing = false;
				f.target.hooks.before = (label) => {
					closing ||= label === `${name}:close`;
					if (label.startsWith(at) && steps++ === step) {
						last = label;
						late = closing;
						f.target.committed.set(name, outside);
					}
				};
				const saving = f.controller.save();
				// The first check asks about a change it sees; the later ones stop the save.
				void f.answer('overwrite', null).catch(() => {});
				return { f, result: await saving, last, late };
			};
			let step = 0;
			for (; ; step += 1) {
				const { f, result, last, late } = await save(step);
				if (!last) {
					break;
				}
				// Once close() is called for the file, the browser alone decides; nothing can check later.
				if (!late) {
					expect(f.target.committed.get(name), `outside change before ${last}`).toBe(outside);
					expect(result.kind, `outside change before ${last}`).not.toBe('saved');
					expect(f.controller.getView().dirty).toBe(true);
				}
			}
			expect(step).toBeGreaterThan(5);
		}
	);

	it.each([
		['novel.md', 'text from another program'],
		['novel.schrijver.json', 'notes from another program']
	])('asks before Save replaces an outside change to %s', async (name, outside) => {
		const f = await opened({ 'novel.md': 'novel' });
		edit(f.controller, 'novel, edited');
		expect(await f.controller.save()).toEqual({ kind: 'saved' });
		f.target.committed.set(name, outside);
		edit(f.controller, 'novel, edited again');

		const refused = f.controller.save();
		await vi.waitUntil(() => overwrites(f).length === 1);
		expect(overwrites(f)).toEqual([{ kind: 'overwrite', reason: 'changed', names: [name] }]);
		await f.answer('overwrite', null);
		expect(await refused).toEqual({ kind: 'cancelled', stage: 'overwrite' });
		expect(f.target.committed.get(name)).toBe(outside);

		const accepted = f.controller.save();
		await f.answer('overwrite', 'replace');
		expect(await accepted).toEqual({ kind: 'saved' });
		edit(f.controller, 'novel, edited once more');
		expect(await f.controller.save()).toEqual({ kind: 'saved' });
		expect(f.target.committed.get('novel.md')).toBe('novel, edited once more');
	});

	it('says which file changed during the save, and asks about it on the next one', async () => {
		const f = await opened({ 'novel.md': 'novel' });
		edit(f.controller, 'novel, edited');
		f.target.hooks.before = (label) => {
			if (label === 'novel.md:write') {
				f.target.committed.set('novel.md', 'outside change');
			}
		};
		expect(await f.controller.save()).toMatchObject({
			kind: 'write-failed',
			file: 'markdown',
			step: 'check',
			change: 'none',
			issue: {
				message: 'novel.md changed in the folder during this save, so Schrijver did not replace it.'
			}
		});
		expect(f.target.calls).toContain('novel.md:abort');
		f.target.hooks.before = () => {};
		const next = f.controller.save();
		await vi.waitUntil(() => overwrites(f).length === 1);
		expect(overwrites(f)).toEqual([{ kind: 'overwrite', reason: 'changed', names: ['novel.md'] }]);
		await f.answer('overwrite', 'replace');
		expect(await next).toEqual({ kind: 'saved' });
		expect(f.target.committed.get('novel.md')).toBe('novel, edited');
	});

	it('warns about a leftover empty file only when the folder had no such file', async () => {
		const f = await opened({ 'novel.md': 'novel' });
		edit(f.controller, 'novel, edited');
		const inUse = new DOMException('Locked', 'NoModificationAllowedError');
		f.target.failures.set('novel.md:acquire', inUse);
		expect(await f.controller.save()).toMatchObject({
			file: 'markdown',
			step: 'open',
			change: 'none',
			issue: {
				message: 'Another tab or program is using the file, or the file is read-only.'
			}
		});
		f.target.failures.clear();
		f.target.failures.set('novel.schrijver.json:acquire', inUse);
		expect(await f.controller.save()).toMatchObject({
			file: 'notes',
			step: 'open',
			change: 'entry-unconfirmed'
		});
	});

	it('saves over missing and empty files without asking', async () => {
		const f = await opened({ 'novel.md': 'novel' });
		f.target.committed.delete('novel.md');
		f.target.committed.set('novel.schrijver.json', '');
		edit(f.controller, 'novel, edited');
		expect(await f.controller.save()).toEqual({ kind: 'saved' });
	});

	it('retries over its own partly failed writes, but not over a later outside change', async () => {
		const f = await opened({ 'novel.md': 'novel' });
		f.target.failures.set(
			'novel.schrijver.json:close',
			new DOMException('disk full', 'AbortError')
		);
		edit(f.controller, 'first attempt');
		expect(await f.controller.save()).toMatchObject({ kind: 'write-failed', file: 'notes' });
		f.target.failures.set('novel.md:write', new DOMException('disk full', 'AbortError'));
		edit(f.controller, 'second attempt');
		expect(await f.controller.save()).toMatchObject({ kind: 'write-failed', file: 'markdown' });
		expect(f.target.committed.get('novel.md')).toBe('first attempt');
		f.target.failures.delete('novel.md:write');
		edit(f.controller, 'third attempt');
		expect(await f.controller.save()).toMatchObject({ kind: 'write-failed', file: 'notes' });

		f.target.failures.clear();
		f.target.committed.set('novel.md', 'outside change');
		const refused = f.controller.save();
		await f.answer('overwrite', null);
		expect(await refused).toEqual({ kind: 'cancelled', stage: 'overwrite' });
		expect(f.target.committed.get('novel.md')).toBe('outside change');
	});

	it('returns to the unsaved changes decision when a save before replacement is refused', async () => {
		const f = await opened({ 'novel.md': 'novel' });
		f.target.committed.set('novel.md', 'outside change');
		edit(f.controller, 'draft');
		const replacing = f.controller.newManuscript();
		await f.answer('replacement', 'save');
		await f.answer('overwrite', null);
		await f.answer('replacement', null);
		expect(await replacing).toEqual({ kind: 'cancelled', stage: 'replacement' });
		expect(f.controller.getView().work.manuscript.text).toBe('draft');
		expect(f.target.committed.get('novel.md')).toBe('outside change');
	});

	it('replaces the folder files on the next save after keeping recovered work, as the dialog says', async () => {
		const f = fixture({ raw: recoveryBytes() });
		f.target.committed.set('novel.md', 'novel');
		expect(await f.controller.restoreRecovery()).toEqual({ kind: 'replaced' });
		const opening = openAction(f.controller);
		await f.answer('reconnect', 'keep-recovered');
		expect(await opening).toEqual({ kind: 'reconnected' });
		expect(f.target.committed.get('novel.md')).toBe('novel');
		expect(await f.controller.save()).toEqual({ kind: 'saved' });
		expect(f.target.committed.get('novel.md')).toBe('other work');
	});

	it('writes nothing when the existing files cannot be read', async () => {
		const f = await opened({ 'novel.md': 'novel' });
		edit(f.controller, 'draft');
		f.target.failures.set('novel.md:read', new DOMException('locked', 'NotReadableError'));
		expect(await f.controller.save()).toMatchObject({ kind: 'failed', stage: 'read' });
		expect(writes(f)).toEqual([]);
		expect(f.controller.getView().dirty).toBe(true);
	});
});

describe('manuscripts whose names differ only in the extension', () => {
	async function choose(f: ReturnType<typeof fixture>, name: string) {
		const opening = openAction(f.controller);
		await vi.waitUntil(() => f.pending.some(({ request }) => request.kind === 'manuscript'));
		const listed = f.pending.flatMap(({ request }) =>
			request.kind === 'manuscript' ? request.candidates : []
		);
		await f.answer('manuscript', name);
		expect(await opening).toEqual({ kind: 'replaced' });
		return Object.fromEntries(listed.map((candidate) => [candidate.name, candidate.hasNotes]));
	}
	const noteIds = (f: ReturnType<typeof fixture>) =>
		f.controller.getView().work.manuscript.notes.map((note) => note.id);

	it.each([
		['novel.md', 'novel.txt'],
		['novel.txt', 'novel.md']
	])('gives an older shared notes file to %s, which it names, not to %s', async (owner, other) => {
		const f = fixture();
		f.target.committed.set('novel.md', 'markdown text');
		f.target.committed.set('novel.txt', 'plain text');
		f.target.committed.set('novel.schrijver.json', notesOf(owner));

		expect(await choose(f, other)).toEqual({ [owner]: true, [other]: false });
		expect(noteIds(f)).toEqual([]);
		await choose(f, owner);
		expect(noteIds(f)).toEqual([owner]);
	});

	it('saves notes from an older shared file under the name of their own manuscript', async () => {
		const f = fixture();
		f.target.committed.set('novel.txt', 'plain text');
		f.target.committed.set('novel.schrijver.json', notesOf('novel.txt'));
		expect(await openAction(f.controller)).toEqual({ kind: 'replaced' });
		edit(f.controller, 'plain text, edited');
		expect(await f.controller.save()).toEqual({ kind: 'saved' });
		expect(f.target.committed.get('novel.txt.schrijver.json')).toContain('"id": "novel.txt"');
		expect(f.target.committed.get('novel.schrijver.json')).toBe(notesOf('novel.txt'));

		// The older file stays, and the newer one is read from now on.
		f.target.committed.set('novel.schrijver.json', '{damaged');
		expect(await openAction(f.controller)).toEqual({ kind: 'replaced' });
		expect(noteIds(f)).toEqual(['novel.txt']);
	});

	it('reads the older notes when a failed save left an empty file under the new name', async () => {
		const f = fixture();
		f.target.committed.set('novel.txt', 'plain text');
		f.target.committed.set('novel.schrijver.json', notesOf('novel.txt'));
		f.target.committed.set('novel.txt.schrijver.json', '');
		expect(await openAction(f.controller)).toEqual({ kind: 'replaced' });
		expect(noteIds(f)).toEqual(['novel.txt']);
	});

	it('still opens a renamed pair, whose notes file names a manuscript that is gone', async () => {
		const f = fixture();
		f.target.committed.set('tale.txt', 'plain text');
		f.target.committed.set('tale.schrijver.json', notesOf('novel.txt'));
		expect(await openAction(f.controller)).toEqual({ kind: 'replaced' });
		expect(noteIds(f)).toEqual(['novel.txt']);
	});

	it('asks before replacing notes that belong to the other manuscript, without calling them changed', async () => {
		const f = fixture();
		f.target.committed.set('novel.md', 'markdown text');
		f.target.committed.set('novel.txt', 'plain text');
		f.target.committed.set('novel.schrijver.json', notesOf('novel.txt'));
		await choose(f, 'novel.md');
		edit(f.controller, 'markdown text, edited');
		const saving = f.controller.save();
		await vi.waitUntil(() => f.pending.some(({ request }) => request.kind === 'overwrite'));
		expect(f.pending.map(({ request }) => request)).toEqual([
			{ kind: 'overwrite', reason: 'exists', names: ['novel.schrijver.json'] }
		]);
		await f.answer('overwrite', null);
		await saving;
		expect(f.target.committed.get('novel.schrijver.json')).toBe(notesOf('novel.txt'));
	});
});

describe('recovery ownership and synchronous lifecycle', () => {
	it('shares the 600ms debounce and direct final flush path', async () => {
		const f = fixture();
		edit(f.controller, 'first');
		expect(f.write).not.toHaveBeenCalled();
		await vi.waitUntil(() => f.write.mock.calls.length === 1, { timeout: 1500 });
		expect(f.raw).toContain('first');
		edit(f.controller, 'final');
		f.controller.navigate({ ...context, head: 3 });
		f.lifecycleFlush();
		expect(f.write).toHaveBeenCalledTimes(2);
		expect(f.raw).toContain('final');
		expect(JSON.parse(f.raw ?? '{}')).toMatchObject({ context: { head: 3 } });
		expect(f.lifecycleWarn()).toBe(false);
		const writes = f.write.mock.calls.length;
		await f.controller.dispose();
		expect(f.write).toHaveBeenCalledTimes(writes);
		expect(f.cleanup).toEqual(['observer', 'lifecycle', 'dialogs', 'downloads']);
	});

	it.each(['{broken', recoveryBytes('foreign')])(
		'preserves malformed/foreign data until an explicit checked choice',
		async (raw) => {
			const f = fixture({ raw });
			edit(f.controller, 'local');
			f.controller.flushRecovery();
			expect(f.raw).toBe(raw);
			expect(f.controller.needsUnloadWarning()).toBe(true);
			if (raw === '{broken') {
				f.controller.discardUnreadable();
			} else {
				f.controller.keepThisTab();
			}
			expect(f.raw).toContain('local');
			expect(f.controller.needsUnloadWarning()).toBe(false);
			await f.controller.dispose();
		}
	);

	it('rechecks Keep against actual bytes, including equal counters and notifications lagging behind', () => {
		const first = recoveryBytes('first', 'one', 7);
		const second = recoveryBytes('second', 'two', 7);
		const f = fixture({ raw: first });
		edit(f.controller, 'local');
		f.changeRaw(second, false);
		f.controller.keepThisTab();
		expect(f.raw).toBe(second);
		expect(f.write).not.toHaveBeenCalled();
		expect(f.controller.getView().recovery.observed?.raw).toBe(second);
		f.controller.keepThisTab();
		expect(f.raw).toContain('local');
	});

	it('revalidates Restore immediately after the async dirty replacement choice', async () => {
		const first = recoveryBytes('first');
		const second = recoveryBytes('second', 'changed', 1);
		const f = fixture({ raw: first });
		edit(f.controller, 'local');
		const restoring = f.controller.restoreRecovery();
		await vi.waitUntil(() => f.pending.length === 1);
		f.changeRaw(second, false);
		await f.answer('replacement', 'discard');
		expect(await restoring).toMatchObject({ kind: 'failed', stage: 'parse' });
		expect(f.controller.getView().work.manuscript.text).toBe('local');
		expect(f.raw).toBe(second);
		expect(f.controller.getView().recovery.observed?.raw).toBe(second);
	});

	it('restores dirty unbound work with normalized navigation; text-only baseline requires reconnect choice', async () => {
		const f = fixture({ raw: recoveryBytes('disk-id') });
		expect(await f.controller.restoreRecovery()).toEqual({ kind: 'replaced' });
		expect(f.controller.getView().dirty).toBe(true);
		expect(f.controller.getView().work.original.kind).toBe('text');
		const manuscript = createManuscript('disk-id', 'disk text');
		f.target.committed.set('disk.md', manuscript.text);
		f.target.committed.set(
			'disk.schrijver.json',
			JSON.stringify(encodeSidecar(manuscript, 'disk.md'))
		);
		const opening = openAction(f.controller);

		await vi.waitUntil(() => f.pending.some((dialog) => dialog.request.kind === 'reconnect'));
		const session = f.controller.getView().work.sessionId;
		await f.answer('reconnect', 'keep-recovered');
		expect(await opening).toEqual({ kind: 'reconnected' });
		expect(f.controller.getView().work.sessionId).toBe(session);
		expect(f.controller.getView().work.manuscript.text).toBe('other work');
		expect(f.controller.getView().sessionChange?.kind).toBe('retain-history-and-selection');
		const nextOpen = openAction(f.controller);
		await f.answer('replacement', 'discard');
		expect(await nextOpen).toEqual({ kind: 'replaced' });
		expect(f.controller.getView().work.sessionId).not.toBe(session);
		expect(f.controller.getView().sessionChange?.kind).toBe('fresh-history-clear-note-selection');
	});

	it('surfaces unavailable recovery while editing/saving remains available and rereads before resuming', async () => {
		const f = fixture({ bound: true });
		edit(f.controller, 'draft');
		f.read.mockReturnValueOnce(
			Result.fail({ kind: 'expected', reason: 'unavailable', message: 'storage unavailable' })
		);
		f.controller.flushRecovery();
		expect(f.controller.getView().recovery.access).toBe('unavailable');
		f.changeRaw(recoveryBytes('foreign'), false);
		f.controller.flushRecovery();
		expect(f.write).not.toHaveBeenCalled();
		expect(f.controller.getView().recovery.permission).toBe('choice-required');
		expect(await f.controller.save()).toEqual({ kind: 'saved' });
		expect(f.raw).toContain('foreign');
	});

	it('documents the accepted best-effort simultaneous-write race instead of claiming atomicity', () => {
		const f = fixture();
		edit(f.controller, 'local');
		const foreign = recoveryBytes('simultaneous');
		f.write.mockImplementationOnce((raw) => {
			f.changeRaw(foreign, false);
			f.changeRaw(raw, false);
			return Result.succeed(undefined);
		});
		f.controller.flushRecovery();
		// Another writer can win between the checked read and write; no transaction exists here.
		expect(f.raw).toContain('local');
		expect(f.raw).not.toBe(foreign);
	});
});

describe('workspace teardown and non-abortable late work', () => {
	it.each(['a.md:acquire', 'a.md:write', 'a.md:close'] as const)(
		'closes interest immediately while %s is pending and contains late completion',
		async (point) => {
			const f = fixture({ bound: true });
			edit(f.controller, 'draft');
			const wait = deferred<void>();
			f.target.waits.set(point, wait.promise);
			const saving = f.controller.save();
			await vi.waitUntil(() => f.target.calls.includes(point));
			const views: WriterView[] = [];
			f.controller.subscribe((view) => {
				views.push(view);
			});
			f.controller.flushRecovery();
			const last = f.controller.getView();
			const disposing = f.controller.dispose();
			expect(f.cleanup).toEqual(['observer', 'lifecycle', 'dialogs', 'downloads']);
			expect(await openAction(f.controller)).toEqual({ kind: 'closed' });
			expect(await saving).toEqual({ kind: 'closed' });
			const report = await disposing;
			expect(report.save).toMatchObject({
				kind: 'write-failed',
				step: point.endsWith('acquire') ? 'open' : point.endsWith('write') ? 'write' : 'close',
				issue: { reason: 'interrupted' }
			});
			const count = views.length;
			wait.resolve();
			await vi.waitUntil(() => f.target.calls.includes('a.md:abort'));
			expect(views).toHaveLength(count);
			expect(f.controller.getView()).toBe(last);
			expect(f.target.calls).not.toContain('a.schrijver.json:handle');
			if (point.endsWith('close')) {
				await vi.waitUntil(() => f.target.committed.has('a.md'));
				expect(f.target.committed.get('a.md')).toBe('draft');
			}
		}
	);

	it('settles every owned dialog and observes a picker rejection after disposal', async () => {
		const f = fixture();
		edit(f.controller, 'draft');
		const action = f.controller.newManuscript();
		await vi.waitUntil(() => f.pending.length === 1);
		const otherDialog = f.dialogs.ask({ kind: 'name', defaultValue: 'a', download: false });
		await f.controller.dispose();
		expect(await otherDialog).toBeNull();
		expect(await action).toEqual({ kind: 'closed' });
		expect(f.pending).toEqual([]);
		const second = fixture();
		const pick = deferred<Result.Result<WriterDirectory, never>>();
		second.pick.mockReturnValueOnce(pick.promise);
		const opening = openAction(second.controller);
		await second.controller.dispose();
		pick.reject(new DOMException('late cancellation', 'AbortError'));
		expect(await opening).toEqual({ kind: 'closed' });
	});

	it('late acquired streams abort, and late cleanup failure remains observable outside a disposed view', async () => {
		const f = fixture({ bound: true });
		edit(f.controller, 'draft');
		const wait = deferred<void>();
		f.target.waits.set('a.md:acquire', wait.promise);
		f.target.failures.set('a.md:abort', new DOMException('abort failed', 'UnknownError'));
		const saving = f.controller.save();
		await vi.waitUntil(() => f.target.calls.includes('a.md:acquire'));
		await f.controller.dispose();
		wait.resolve();
		expect(await saving).toEqual({ kind: 'closed' });
		await vi.waitUntil(() => f.lateIssues.length === 1);
		expect(f.lateIssues[0]?.message).toBe('abort failed');
	});
});

describe('workspace editor task lifetime (controlled capabilities)', () => {
	it('invokes a cold-runtime capability in the original handler and returns its value without publishing', async () => {
		const f = fixture();
		const before = f.controller.getView();
		const operation = vi.fn(async () => 'clipboard text');
		const task = f.controller.runEditorTask(operation);
		expect(operation).toHaveBeenCalledTimes(1);
		expect(await task).toEqual({ kind: 'completed', value: 'clipboard text' });
		expect(f.controller.getView()).toBe(before);
	});

	it.each(['reject', 'throw'] as const)(
		'observes immediate capability %s as an expected failure',
		async (failure) => {
			const f = fixture();
			const error = new DOMException('Clipboard denied', 'NotAllowedError');
			const operation = (): Promise<string> => {
				if (failure === 'throw') {
					throw error;
				}
				return Promise.reject(error);
			};
			expect(await f.controller.runEditorTask(operation)).toEqual({
				kind: 'failed',
				issue: {
					kind: 'expected',
					reason: 'permission-denied',
					message: 'The browser blocked access.'
				}
			});
			expect(f.controller.getView().outcome).toBeNull();
		}
	);

	it('preserves an unexpected capability defect as a failed value', async () => {
		const f = fixture();
		expect(
			await f.controller.runEditorTask(() => Promise.reject(new Error('Tool defect')))
		).toEqual({
			kind: 'failed',
			issue: { kind: 'defect', reason: 'io', message: 'Tool defect' }
		});
	});

	it.each([
		['revision', 'complete'],
		['revision', 'reject'],
		['session', 'complete'],
		['session', 'reject']
	] as const)('ignores %s-obsolete capability %s', async (change, completion) => {
		const f = fixture();
		const pending = deferred<string>();
		const task = f.controller.runEditorTask(() => pending.promise);
		const before = f.controller.getView().work;
		if (change === 'revision') {
			edit(f.controller, 'newer typing');
			expect(f.controller.getView().work.sessionId).toBe(before.sessionId);
		} else {
			expect(await f.controller.newManuscript()).toEqual({ kind: 'replaced' });
			expect(f.controller.getView().work.revision).toBe(before.revision);
		}
		if (completion === 'reject') {
			pending.reject(new DOMException('Obsolete failure', 'NotAllowedError'));
		} else {
			pending.resolve('obsolete result');
		}
		expect(await task).toEqual({ kind: 'stale' });
		expect(f.lateIssues).toEqual([]);
	});

	it('keeps editor tasks independent of the document action gate and synchronous edits', async () => {
		const f = fixture({ picker: false });
		const pending = deferred<string>();
		const background = f.controller.runEditorTask(() => pending.promise);
		const entry = f.controller.open();
		if (entry.kind !== 'input-required') {
			throw new Error('Expected file input');
		}
		expect(await f.controller.runEditorTask(async () => 'another task')).toEqual({
			kind: 'completed',
			value: 'another task'
		});
		edit(f.controller, 'typing while both operations wait');
		expect(f.controller.getView().work.manuscript.text).toBe('typing while both operations wait');
		expect(f.controller.getView().action.kind).not.toBe('idle');
		pending.resolve('old clipboard');
		expect(await background).toEqual({ kind: 'stale' });
		expect(await f.controller.completeOpen(entry.id, null)).toEqual({
			kind: 'cancelled',
			stage: 'picker'
		});
	});

	it.each(['complete', 'reject'] as const)(
		'closes all tasks without waiting for non-abortable work and observes late %s',
		async (completion) => {
			const f = fixture();
			const first = deferred<string>();
			const second = deferred<string>();
			const firstTask = f.controller.runEditorTask(() => first.promise);
			const secondTask = f.controller.runEditorTask(() => second.promise);
			const before = f.controller.getView();
			await f.controller.dispose();
			expect(await firstTask).toEqual({ kind: 'closed' });
			expect(await secondTask).toEqual({ kind: 'closed' });
			const closedOperation = vi.fn(async () => 'should not run');
			expect(await f.controller.runEditorTask(closedOperation)).toEqual({ kind: 'closed' });
			expect(closedOperation).not.toHaveBeenCalled();
			if (completion === 'reject') {
				first.reject(new DOMException('Late clipboard failure', 'NotAllowedError'));
				second.reject(new Error('Late import failure'));
			} else {
				first.resolve('late clipboard');
				second.resolve('late tool');
			}
			// Let late native rejection reach the runner without attaching a test-owned catch.
			await new Promise<void>((resolve) => setTimeout(resolve, 0));
			expect(f.controller.getView()).toBe(before);
			expect(f.lateIssues).toEqual([]);
		}
	);
});

describe('fallback input and interrupted preparation ownership', () => {
	it('keeps fallback Open busy until explicit selection/cancel and rejects stale input tokens', async () => {
		const f = fixture({ picker: false });
		const entry = f.controller.open();
		if (entry.kind !== 'input-required') {
			throw new Error('Expected file input');
		}
		expect(await f.controller.save()).toEqual({ kind: 'busy' });
		expect(f.controller.open()).toEqual({ kind: 'busy' });
		expect(await f.controller.completeOpen('stale', null)).toEqual({ kind: 'stale-input' });
		expect(
			await f.controller.completeOpen(entry.id, {
				name: 'selected.txt',
				text: async () => 'selected'
			})
		).toEqual({ kind: 'replaced' });
		expect(
			await f.controller.completeOpen(entry.id, { name: 'late.md', text: async () => 'late' })
		).toEqual({ kind: 'stale-input' });
		expect(f.controller.getView().work.manuscript.text).toBe('selected');
		const next = f.controller.open();
		if (next.kind !== 'input-required') {
			throw new Error('Expected file input');
		}
		await f.controller.dispose();
		expect(
			await f.controller.completeOpen(next.id, { name: 'closed.md', text: async () => 'closed' })
		).toEqual({ kind: 'closed' });
	});

	it('never attributes a previous Saved result to an interrupted new preparation', async () => {
		const f = fixture({ bound: true });
		edit(f.controller, 'first');
		expect(await f.controller.save()).toEqual({ kind: 'saved' });
		const pick = deferred<Result.Result<WriterDirectory, never>>();
		f.pick.mockReturnValueOnce(pick.promise);
		const next = f.controller.saveAs();
		const report = await f.controller.dispose();
		expect(report.save).toBeNull();
		expect(await next).toEqual({ kind: 'closed' });
		pick.resolve(Result.succeed(f.target.directory));
	});

	it('preserves earlier file commits and unconfirmed notes close during teardown', async () => {
		const f = fixture({ bound: true });
		edit(f.controller, 'pair');
		const wait = deferred<void>();
		f.target.waits.set('a.schrijver.json:close', wait.promise);
		const saving = f.controller.save();
		await vi.waitUntil(() => f.target.calls.includes('a.schrijver.json:close'));
		const report = await f.controller.dispose();
		expect(await saving).toEqual({ kind: 'closed' });
		expect(report.save).toMatchObject({
			kind: 'write-failed',
			file: 'notes',
			step: 'close',
			change: 'unconfirmed'
		});
		if (!report.save) {
			throw new Error('Missing save progress');
		}
		expect(completedFiles(report.save)).toEqual(['markdown']);
		expect(f.target.committed.get('a.md')).toBe('pair');
		expect(f.target.calls).not.toContain('a.md:abort');
		wait.resolve();
		await vi.waitUntil(() => f.target.committed.has('a.schrijver.json'));
	});

	it('captures immutable notes together with text and keeps later note edits unsaved', async () => {
		const f = fixture({ bound: true });
		const withNote = value(
			addNote(f.controller.getView().work.manuscript, { id: 'n', now, body: 'captured note' })
		);
		value(f.controller.edit(withNote, 1));
		const wait = deferred<void>();
		f.target.waits.set('a.md:write', wait.promise);
		const saving = f.controller.save();
		await vi.waitUntil(() => f.target.calls.includes('a.md:write'));
		value(f.controller.edit(value(updateNoteBody(withNote, 'n', 'later note', now)), 2));
		wait.resolve();
		expect(await saving).toEqual({ kind: 'saved' });
		expect(f.target.committed.get('a.schrijver.json')).toContain('captured note');
		expect(f.target.committed.get('a.schrijver.json')).not.toContain('later note');
		expect(f.controller.getView().dirty).toBe(true);
		expect(f.controller.getView().work.manuscript.notes[0]?.body).toBe('later note');
	});

	it('retains primary defects at the failing write stage and never opens the next file', async () => {
		const f = fixture({ bound: true });
		edit(f.controller, 'draft');
		f.target.failures.set('a.md:close', new Error('unexpected implementation fault'));
		expect(await f.controller.save()).toMatchObject({
			kind: 'write-failed',
			file: 'markdown',
			step: 'close',
			issue: { kind: 'defect' }
		});
		expect(f.target.calls).not.toContain('a.schrijver.json:handle');
	});

	it('does not discard edits made during save-before-replacement', async () => {
		const f = fixture({ bound: true });
		edit(f.controller, 'snapshot');
		const wait = deferred<void>();
		f.target.waits.set('a.md:write', wait.promise);
		const replacing = f.controller.newManuscript();
		await f.answer('replacement', 'save');
		await vi.waitUntil(() => f.target.calls.includes('a.md:write'));
		edit(f.controller, 'later');
		wait.resolve();
		await vi.waitUntil(() => f.pending.some((dialog) => dialog.request.kind === 'replacement'));
		expect(f.controller.getView().dirty).toBe(true);
		expect(f.controller.getView().work.manuscript.text).toBe('later');
		await f.answer('replacement', null);
		expect(await replacing).toEqual({ kind: 'cancelled', stage: 'replacement' });
	});
});

it('reports unexpected shell defects and releases the document-action gate', async () => {
	const f = fixture({ picker: false });
	edit(f.controller, 'draft');
	f.download.mockImplementationOnce(() => {
		throw new Error('unexpected download implementation fault');
	});
	const attempt = f.controller.save();
	await f.answer('name', 'a.md');
	expect(await attempt).toMatchObject({
		kind: 'failed',
		stage: 'prepare',
		issue: {
			kind: 'defect',
			message: expect.stringContaining('unexpected download implementation fault')
		}
	});
	expect(f.controller.getView().action.kind).toBe('idle');
	expect(f.controller.getView().dirty).toBe(true);
	expect(Object.isFrozen(f.controller.getView().outcome)).toBe(true);
	const next = f.controller.save();
	await f.answer('name', null);
	expect(await next).toEqual({ kind: 'cancelled', stage: 'name' });
});

it('retains a confirmed file save when a recovery cleanup capability throws a defect', async () => {
	const f = fixture({ bound: true });
	edit(f.controller, 'saved pair');
	f.controller.flushRecovery();
	f.remove.mockImplementationOnce(() => {
		throw new Error('unexpected cleanup fault');
	});
	expect(await f.controller.save()).toEqual({ kind: 'saved' });
	expect(f.controller.getView().dirty).toBe(false);
	expect(f.controller.getView().action.kind).toBe('idle');
	expect(f.controller.getView().recovery).toMatchObject({
		access: 'unavailable',
		issue: { kind: 'defect', message: 'unexpected cleanup fault' }
	});
	expect(f.target.calls.filter((call) => call.endsWith(':close'))).toHaveLength(2);
	expect((await f.controller.dispose()).save).toEqual({ kind: 'saved' });
});

it('preserves v1 baselineHash as the original Markdown fingerprint across Open, Save and recovery', async () => {
	const f = fixture();
	const originalText = 'original disk Markdown';
	const original = createManuscript('original-disk', originalText);
	const notesBytes = `${JSON.stringify(encodeSidecar(original, 'disk.md'), null, 2)}\n`;
	f.target.committed.set('disk.md', originalText);
	f.target.committed.set('disk.schrijver.json', notesBytes);
	const opening = openAction(f.controller);

	expect(await opening).toEqual({ kind: 'replaced' });
	expect(f.controller.getView().work.original).toEqual({
		kind: 'pair',
		markdown: hashText(originalText),
		notes: hashText(notesBytes)
	});
	edit(f.controller, 'edited disk Markdown');
	f.controller.flushRecovery();
	expect(JSON.parse(f.raw ?? '{}')).toMatchObject({ baselineHash: hashText(originalText) });
	expect(JSON.parse(f.raw ?? '{}')).not.toMatchObject({ baselineHash: originalText });
	expect(await f.controller.save()).toEqual({ kind: 'saved' });
	const savedNotes = f.target.committed.get('disk.schrijver.json');
	expect(f.controller.getView().work.original).toEqual({
		kind: 'pair',
		markdown: hashText('edited disk Markdown'),
		notes: hashText(savedNotes ?? '')
	});
	edit(f.controller, 'later recovery edit');
	f.controller.flushRecovery();
	expect(JSON.parse(f.raw ?? '{}')).toMatchObject({
		baselineHash: hashText('edited disk Markdown')
	});
});

it('preserves read-only Open and zero/one/multiple manuscript selection', async () => {
	const empty = fixture();
	expect(await openAction(empty.controller)).toMatchObject({
		kind: 'failed',
		stage: 'prepare',
		issue: { message: 'This folder has no .md, .markdown or .txt manuscripts.' }
	});
	expect(empty.pick).toHaveBeenCalledWith('read');
	expect(empty.pending).toEqual([]);

	const single = fixture();
	single.target.committed.set('only.md', 'one manuscript');
	expect(await openAction(single.controller)).toEqual({ kind: 'replaced' });
	expect(single.pending).toEqual([]);
	expect(single.controller.getView().work.manuscript.text).toBe('one manuscript');

	const multiple = fixture();
	multiple.target.committed.set('first.md', 'first');
	multiple.target.committed.set('second.txt', 'second');
	const opening = openAction(multiple.controller);
	await multiple.answer('manuscript', 'second.txt');
	expect(await opening).toEqual({ kind: 'replaced' });
	expect(multiple.controller.getView().work.manuscript.text).toBe('second');

	const saving = fixture();
	const save = saving.controller.save();
	expect(saving.pick).toHaveBeenCalledWith('readwrite');
	await saving.answer('name', null);
	expect(await save).toEqual({ kind: 'cancelled', stage: 'name' });
});

it('rejects unsupported and notes-only imports at the shared boundary without reading or replacing work', async () => {
	const f = fixture({ picker: false });
	edit(f.controller, 'retained draft');
	const read = vi.fn(async () => 'not manuscript input');
	expect(await f.controller.importFiles({ name: 'unsupported.docx', text: read })).toMatchObject({
		kind: 'failed',
		stage: 'prepare',
		issue: { reason: 'invalid-input' }
	});
	const pending = f.controller.open();
	if (pending.kind !== 'input-required') {
		throw new Error('Expected fallback input');
	}
	expect(
		await f.controller.completeOpen(pending.id, { name: 'notes.schrijver.json', text: read })
	).toMatchObject({ kind: 'failed', stage: 'prepare' });
	expect(read).not.toHaveBeenCalled();
	expect(f.pending).toEqual([]);
	expect(f.controller.getView().work.manuscript.text).toBe('retained draft');
	expect(f.controller.getView().action.kind).toBe('idle');
});

it('ignores an unrelated companion file, matching the existing fallback selection behavior', async () => {
	const f = fixture({ picker: false });
	const readUnrelated = vi.fn(async () => '{malformed unrelated bytes');
	expect(
		await f.controller.importFiles(
			{ name: 'Actual.TXT', text: async () => 'selected text' },
			{ name: 'unrelated.schrijver.json', text: readUnrelated }
		)
	).toEqual({ kind: 'replaced' });
	expect(readUnrelated).not.toHaveBeenCalled();
	expect(f.controller.getView().fileName).toBe('Actual.TXT');
	expect(f.controller.getView().work.manuscript.notes).toEqual([]);
});

it('uses normal fresh-history Open after recovered work has been saved and bound', async () => {
	const f = fixture({ raw: recoveryBytes('recovered-id') });
	expect(await f.controller.restoreRecovery()).toEqual({ kind: 'replaced' });
	const recoveredSession = f.controller.getView().work.sessionId;
	const saving = f.controller.save();
	await f.answer('name', 'saved.md');
	expect(await saving).toEqual({ kind: 'saved' });
	expect(f.controller.getView().dirty).toBe(false);
	expect(f.controller.getView().work.location).not.toBeNull();
	expect(await openAction(f.controller)).toEqual({ kind: 'replaced' });
	expect(f.pending).toEqual([]);
	expect(f.controller.getView().work.sessionId).not.toBe(recoveredSession);
	expect(f.controller.getView().sessionChange?.kind).toBe('fresh-history-clear-note-selection');
});
