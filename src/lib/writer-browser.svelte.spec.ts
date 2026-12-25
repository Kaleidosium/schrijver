import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { Result } from 'effect';
import {
	browserIssue,
	createWriterBrowser,
	createWriterDialogs,
	type WriterBrowserHost,
	type WriterDirectory
} from './writer-browser';
import { createWriterController, type WriterController } from './writer-controller';
import { createManuscript, decodeSidecarJson, editText } from './writer-manuscript';
import { prepareWork } from './writer-persistence';

const controllers: WriterController[] = [];
const keys: string[] = [];
afterEach(async () => {
	await Promise.all(controllers.splice(0).map((controller) => controller.dispose()));
	for (const key of keys.splice(0)) {
		localStorage.removeItem(key);
	}
	vi.restoreAllMocks();
});
function value<A, E>(result: Result.Result<A, E>): A {
	if (Result.isFailure(result)) {
		throw new Error(String(result.failure));
	}
	return result.success;
}
function browser() {
	const key = `schrijver-ticket03-${crypto.randomUUID()}`;
	keys.push(key);
	const adapters = createWriterBrowser(window, document, key);
	return { key, adapters };
}
function controller(adapters: ReturnType<typeof createWriterBrowser>, directory?: WriterDirectory) {
	const manuscript = createManuscript(crypto.randomUUID(), 'original');
	const work = value(
		prepareWork(
			manuscript,
			crypto.randomUUID(),
			0,
			directory
				? {
						kind: 'opened',
						location: {
							id: crypto.randomUUID(),
							markdownName: 'scratch.md',
							notesName: 'scratch.schrijver.json'
						},
						evidence: { kind: 'unknown' }
					}
				: { kind: 'new' }
		)
	);
	const owner = createWriterController(
		{ work, fileName: 'scratch.md', ...(directory ? { directory } : {}) },
		{
			...adapters,
			dialogs: createWriterDialogs(),
			lateIssue: () => {}
		}
	);
	controllers.push(owner);
	return owner;
}

it.each([
	[new DOMException('Quota hit', 'QuotaExceededError'), 'There is not enough storage space.'],
	[new DOMException('Denied', 'NotAllowedError'), 'The browser blocked access.'],
	[
		new TypeError('Failed to fetch dynamically imported module: https://x.test/a.js'),
		'The browser could not load this tool. Check your connection.'
	],
	// Nothing plainer is known, so the original message stays.
	[new Error('Clipboard access is unavailable.'), 'Clipboard access is unavailable.']
])('explains %s without API names', (error, message) => {
	expect(browserIssue(error).message).toBe(message);
});

describe('browser adapter contracts', () => {
	it('reads back a real OPFS scratch pair committed through the scoped controller writer', async () => {
		const root = await navigator.storage.getDirectory();
		const folderName = `ticket03-${crypto.randomUUID()}`;
		const folder = await root.getDirectoryHandle(folderName, { create: true });
		// OPFS has no chooser/permission UI: the narrow handle adapter uses actual native streams/files.
		const target: WriterDirectory = {
			async *values() {},
			async getFileHandle(name, options) {
				return await folder.getFileHandle(name, options);
			}
		};
		try {
			const { adapters } = browser();
			const owner = controller(adapters, target);
			const previous = owner.getView().work;
			value(owner.edit(value(editText(previous.manuscript, 'OPFS committed text', [])), 1));
			expect(await owner.save()).toEqual({ kind: 'saved' });
			const markdown = await (await (await folder.getFileHandle('scratch.md')).getFile()).text();
			const notes = await (
				await (await folder.getFileHandle('scratch.schrijver.json')).getFile()
			).text();
			expect(markdown).toBe('OPFS committed text');
			expect(value(decodeSidecarJson(notes, markdown, 'scratch.md')).manuscript.id).toBe(
				previous.manuscript.id
			);
			expect(owner.getView().dirty).toBe(false);
			await owner.dispose();
		} finally {
			await root.removeEntry(folderName, { recursive: true });
		}
	});

	it('lets only one of two tabs save the same files at the same moment', async () => {
		const root = await navigator.storage.getDirectory();
		const folderName = `two-tabs-${crypto.randomUUID()}`;
		const folder = await root.getDirectoryHandle(folderName, { create: true });
		const target: WriterDirectory = {
			async *values() {},
			async getFileHandle(name, options) {
				return await folder.getFileHandle(name, options);
			}
		};
		const read = async (name: string) =>
			await (await (await folder.getFileHandle(name)).getFile()).text();
		try {
			for (let round = 0; round < 10; round += 1) {
				const owners = ['first tab', 'second tab'].map((text) => {
					const owner = controller(browser().adapters, target);
					value(owner.edit(value(editText(owner.getView().work.manuscript, text, [])), 1));
					return owner;
				});
				const results = await Promise.all(owners.map((owner) => owner.save()));
				const saved = owners.filter((_, index) => results[index]?.kind === 'saved');
				expect(saved, JSON.stringify(results)).toHaveLength(1);
				const manuscript = saved[0]?.getView().work.manuscript;
				expect(await read('scratch.md')).toBe(manuscript?.text);
				expect(await read('scratch.schrijver.json')).toContain(manuscript?.id);
				await folder.removeEntry('scratch.md');
				await folder.removeEntry('scratch.schrijver.json');
			}
		} finally {
			await root.removeEntry(folderName, { recursive: true });
		}
	});

	it('uses real namespaced localStorage and synchronous pagehide flushing, then removes listeners', async () => {
		const { key, adapters } = browser();
		const removeWindow = vi.spyOn(window, 'removeEventListener');
		const removeDocument = vi.spyOn(document, 'removeEventListener');
		const owner = controller(adapters);
		value(
			owner.edit(value(editText(owner.getView().work.manuscript, 'latest lifecycle text', [])), 1)
		);
		expect(localStorage.getItem(key)).toBeNull();
		window.dispatchEvent(new PageTransitionEvent('pagehide'));
		expect(localStorage.getItem(key)).toContain('latest lifecycle text');
		expect(owner.needsUnloadWarning()).toBe(false);
		localStorage.setItem(key, '{broken competing bytes');
		window.dispatchEvent(
			new StorageEvent('storage', {
				key,
				newValue: '{stale event bytes',
				storageArea: localStorage
			})
		);
		expect(owner.getView().recovery.observed?.raw).toBe('{broken competing bytes');
		window.dispatchEvent(new PageTransitionEvent('pagehide'));
		expect(localStorage.getItem(key)).toBe('{broken competing bytes');
		const event = new Event('beforeunload', { cancelable: true });
		window.dispatchEvent(event);
		expect(event.defaultPrevented).toBe(true);
		const last = owner.getView();
		await owner.dispose();
		expect(removeWindow.mock.calls.map(([name]) => name)).toEqual(
			expect.arrayContaining(['storage', 'pagehide', 'beforeunload'])
		);
		expect(removeDocument.mock.calls.some(([name]) => name === 'visibilitychange')).toBe(true);
		localStorage.setItem(key, 'after close');
		window.dispatchEvent(new StorageEvent('storage', { key }));
		expect(owner.getView()).toBe(last);
		expect(localStorage.getItem(key)).toBe('after close');
	});

	it('uses real storage, retains malformed bytes, and reports an injected access failure', () => {
		const { key, adapters } = browser();
		localStorage.setItem(key, '{malformed');
		const owner = controller(adapters);
		expect(owner.getView().recovery.observed?.kind).toBe('unreadable');
		value(owner.edit(value(editText(owner.getView().work.manuscript, 'draft', [])), 1));
		owner.flushRecovery();
		expect(localStorage.getItem(key)).toBe('{malformed');
		vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => {
			throw new DOMException('Access denied', 'SecurityError');
		});
		owner.flushRecovery();
		expect(owner.getView().recovery).toMatchObject({
			access: 'unavailable',
			issue: { kind: 'expected', reason: 'permission-denied' }
		});
	});

	it('starts a controlled picker directly and observes cancellation before any runtime execution', async () => {
		// Controlled native simulation: this proves entry timing/rejection mapping, not chooser success.
		const { adapters } = browser();
		const order: string[] = [];
		const pick = vi.fn(() => {
			order.push('picker');
			return Promise.reject(new DOMException('User cancelled', 'AbortError'));
		});
		const host = Object.create(window) as WriterBrowserHost;
		host.showDirectoryPicker = pick;
		const simulated = createWriterBrowser(host, document, `unused-${crypto.randomUUID()}`);
		const promise = simulated.files.pickDirectory('readwrite');
		order.push('returned');
		expect(order).toEqual(['picker', 'returned']);
		expect(await promise).toMatchObject({ _tag: 'Failure', failure: { kind: 'cancelled' } });
		expect(pick).toHaveBeenLastCalledWith({ mode: 'readwrite' });
		expect(await simulated.files.pickDirectory('read')).toMatchObject({
			failure: { kind: 'cancelled' }
		});
		expect(pick).toHaveBeenLastCalledWith({ mode: 'read' });
		const unsupported = createWriterBrowser(
			Object.assign(Object.create(window), { showDirectoryPicker: undefined }),
			document,
			'unused'
		);
		expect(unsupported.files.pickerAvailable).toBe(false);
		expect(await unsupported.files.pickDirectory('readwrite')).toMatchObject({
			failure: { kind: 'failed', issue: { reason: 'unavailable' } }
		});
		adapters.downloads.dispose();
	});

	it('owns download anchors, URLs and pending release timers without acknowledging completion', () => {
		const { adapters } = browser();
		const create = vi.spyOn(URL, 'createObjectURL');
		const revoke = vi.spyOn(URL, 'revokeObjectURL');
		const clear = vi.spyOn(window, 'clearTimeout');
		// Controlled handoff avoids requesting real browser downloads from the test runner.
		vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
		expect(
			Result.isSuccess(adapters.downloads.request('test.md', 'export text', 'text/markdown'))
		).toBe(true);
		expect(document.querySelector('a[download="test.md"]')).not.toBeNull();
		expect(create).toHaveBeenCalledTimes(1);
		expect(revoke).not.toHaveBeenCalled();
		expect(adapters.downloads.dispose()).toEqual([]);
		expect(document.querySelector('a[download="test.md"]')).toBeNull();
		expect(revoke).toHaveBeenCalledTimes(1);
		expect(clear).toHaveBeenCalledTimes(1);
		expect(Result.isFailure(adapters.downloads.request('late.md', '', 'text/plain'))).toBe(true);
		expect(adapters.downloads.dispose()).toEqual([]);
		expect(revoke).toHaveBeenCalledTimes(1);
	});

	it('releases URLs/anchors after a download click failure', () => {
		const { adapters } = browser();
		const revoke = vi.spyOn(URL, 'revokeObjectURL');
		vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
			throw new Error('click defect');
		});
		expect(adapters.downloads.request('failed.md', 'draft', 'text/plain')).toMatchObject({
			failure: { kind: 'defect', message: 'click defect' }
		});
		expect(document.querySelector('a[download="failed.md"]')).toBeNull();
		expect(revoke).toHaveBeenCalledTimes(1);
	});

	it('refuses answers the dialog does not offer and keeps it open', async () => {
		const dialogs = createWriterDialogs();
		const candidates = [{ name: 'a.md', modifiedAt: 1 }];
		const answers = [
			dialogs.ask({ kind: 'replacement', intent: 'open' }),
			dialogs.ask({ kind: 'manuscript', candidates })
		];
		expect(dialogs.answer(1, 'use-disk')).toBe(false);
		expect(dialogs.answer(2, 'b.md')).toBe(false);
		expect(dialogs.answer(1, 'discard')).toBe(true);
		expect(dialogs.answer(2, 'a.md')).toBe(true);
		expect(dialogs.answer(2, 'a.md')).toBe(false);
		expect(await Promise.all(answers)).toEqual(['discard', 'a.md']);
	});

	it('settles all pending typed dialog requests on teardown, without overwritten resolvers', async () => {
		const dialogs = createWriterDialogs();
		const prompts = [
			dialogs.ask({ kind: 'replacement', intent: 'open' }),
			dialogs.ask({ kind: 'name', defaultValue: 'a', download: true }),
			dialogs.ask({ kind: 'reconnect' }),
			dialogs.ask({ kind: 'manuscript', candidates: [] })
		];
		const published: number[] = [];
		const stop = dialogs.subscribe((pending) => {
			published.push(pending.length);
		});
		dialogs.dispose();
		expect(await Promise.all(prompts)).toEqual([null, null, null, null]);
		expect(published).toEqual([4, 0]);
		stop();
		expect(await dialogs.ask({ kind: 'name', defaultValue: 'closed', download: false })).toBeNull();
	});
});

it('preserves the active browser gesture on a cold controller (controlled native picker)', async () => {
	const { page } = await import('vite-plus/test/browser/context');
	const { adapters } = browser();
	let active = false;
	let checkObserved = (): void => {};
	const host = Object.create(window) as WriterBrowserHost;
	host.showDirectoryPicker = () => {
		active = navigator.userActivation.isActive;
		const rejected = Promise.reject<WriterDirectory>(
			new DOMException('controlled cancellation', 'AbortError')
		);
		const observed = vi.spyOn(rejected, 'then');
		checkObserved = () => {
			expect(observed).toHaveBeenCalledWith(expect.any(Function), expect.any(Function));
		};
		return rejected;
	};
	const simulated = createWriterBrowser(host, document, 'unused');
	const owner = controller({ ...adapters, files: simulated.files });
	const button = document.createElement('button');
	button.textContent = 'Controlled cold picker';
	let action: ReturnType<WriterController['save']> | undefined;
	button.onclick = () => {
		action = owner.save();
		checkObserved();
	};
	document.body.append(button);
	try {
		await page.getByRole('button', { name: 'Controlled cold picker' }).click();
		expect(active).toBe(true);
		expect(await action).toEqual({ kind: 'cancelled', stage: 'picker' });
	} finally {
		button.remove();
	}
});

it('retains a failed download handoff and its separate cleanup failure', () => {
	const { adapters } = browser();
	vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
		throw new Error('handoff failed');
	});
	vi.spyOn(URL, 'revokeObjectURL').mockImplementationOnce(() => {
		throw new Error('URL release failed');
	});
	expect(adapters.downloads.request('both-failed.md', '', 'text/plain')).toMatchObject({
		failure: {
			kind: 'defect',
			message: 'handoff failed',
			cleanupIssue: { kind: 'defect', message: 'URL release failed' }
		}
	});
	expect(document.querySelector('a[download="both-failed.md"]')).toBeNull();
});

it('releases normal download resources on its owned timer before disposal', async () => {
	const { adapters } = browser();
	vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
	const revoke = vi.spyOn(URL, 'revokeObjectURL');
	expect(Result.isSuccess(adapters.downloads.request('timer.md', '', 'text/plain'))).toBe(true);
	await vi.waitUntil(() => revoke.mock.calls.length === 1);
	expect(document.querySelector('a[download="timer.md"]')).toBeNull();
	expect(adapters.downloads.dispose()).toEqual([]);
	expect(revoke).toHaveBeenCalledTimes(1);
});

it('reads back a real OPFS empty entry after an injected stream-acquisition failure', async () => {
	const root = await navigator.storage.getDirectory();
	const folderName = `ticket03-entry-${crypto.randomUUID()}`;
	const folder = await root.getDirectoryHandle(folderName, { create: true });
	const target: WriterDirectory = {
		async *values() {},
		async getFileHandle(name, options) {
			const native = await folder.getFileHandle(name, options);
			return {
				kind: 'file',
				name: native.name,
				getFile: () => native.getFile(),
				createWritable: async () => {
					throw new DOMException(
						'Injected acquisition failure after native entry creation',
						'NotAllowedError'
					);
				}
			};
		}
	};
	try {
		const { adapters } = browser();
		const owner = controller(adapters, target);
		value(owner.edit(value(editText(owner.getView().work.manuscript, 'retained draft', [])), 1));
		expect(await owner.save()).toMatchObject({
			kind: 'write-failed',
			file: 'markdown',
			step: 'open',
			change: 'entry-unconfirmed',
			issue: { reason: 'permission-denied' }
		});
		const entry = await (await folder.getFileHandle('scratch.md')).getFile();
		expect(entry.size).toBe(0);
		expect(await entry.text()).toBe('');
		expect(owner.getView().work.manuscript.text).toBe('retained draft');
		expect(owner.getView().dirty).toBe(true);
		await owner.dispose();
	} finally {
		await root.removeEntry(folderName, { recursive: true });
	}
});
