import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { getFormatForDisplay, type HotkeyChord } from '@tanstack/svelte-hotkeys';
import { page, userEvent } from 'vite-plus/test/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import WriterWorkspace from './WriterWorkspace.svelte';
import { APP_SHORTCUTS } from './writer-commands';
import { Result } from 'effect';
import { decodeRecovery } from '#lib/writer-manuscript.js';
import { hashText } from '#lib/writer-document.js';
import { EditorView } from '@codemirror/view';
import '../../../routes/layout.css';
const formatForDisplay = getFormatForDisplay();

const scratch = vi.hoisted(() => ({ key: '' }));
vi.mock('#lib/writer-browser.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/writer-browser.js')>();
	return {
		...actual,
		createWriterBrowser: (
			host: Parameters<typeof actual.createWriterBrowser>[0],
			document: Document
		) => actual.createWriterBrowser(host, document, scratch.key)
	};
});
const scratchFolders: string[] = [];
beforeEach(async () => {
	await page.viewport(1280, 800);
	scratch.key = `schrijver-ticket04-${crypto.randomUUID()}`;
	vi.stubGlobal('showDirectoryPicker', undefined);
});
afterEach(async () => {
	cleanup();
	await page.viewport(1280, 800);
	localStorage.removeItem(scratch.key);
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	const root = await navigator.storage.getDirectory();
	for (const name of scratchFolders.splice(0)) {
		await root.removeEntry(name, { recursive: true });
	}
});

test('Escape dismisses a dropdown and restores editor interaction', async () => {
	await render(WriterWorkspace);
	await page.getByRole('button', { name: 'File', exact: true }).click();
	await expect.element(page.getByRole('menu')).toBeVisible();

	await userEvent.keyboard('{Escape}');

	await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await editor.click();
	await expect.element(editor).toHaveFocus();
});

test('Escape closes the topmost menu or dialog before leaving reader mode', async () => {
	await render(WriterWorkspace);
	await page.getByRole('button', { name: 'View', exact: true }).click();
	await page.getByRole('menuitemcheckbox', { name: /Reader mode/ }).click();
	await expect.element(page.getByRole('article')).toBeVisible();

	await userEvent.keyboard('{Escape}');

	await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
	await expect.element(page.getByRole('article')).toBeVisible();
	await userEvent.keyboard(
		navigator.platform.includes('Mac') ? '{Meta>}/{/Meta}' : '{Control>}/{/Control}'
	);
	await expect.element(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();

	await userEvent.keyboard('{Escape}');

	await expect
		.element(page.getByRole('dialog', { name: 'Keyboard shortcuts' }))
		.not.toBeInTheDocument();
	await expect.element(page.getByRole('article')).toBeVisible();

	await userEvent.keyboard('{Escape}');

	await expect.element(page.getByRole('article')).not.toBeInTheDocument();
	await expect.element(page.getByRole('textbox', { name: 'Markdown manuscript' })).toHaveFocus();
});

test('Escape still closes manuscript search', async () => {
	await render(WriterWorkspace);
	await page.getByRole('button', { name: 'Find', exact: true }).click();
	await expect.element(page.getByRole('textbox', { name: 'Find', exact: true })).toBeVisible();

	await userEvent.keyboard('{Escape}');

	await expect
		.element(page.getByRole('textbox', { name: 'Find', exact: true }))
		.not.toBeInTheDocument();
	await expect.element(page.getByRole('textbox', { name: 'Markdown manuscript' })).toHaveFocus();
});

const modifier = navigator.platform.includes('Mac') ? 'Meta' : 'Control';
const toggleNotesKeys = `{${modifier}>}{Alt>}y{/Alt}{/${modifier}}`;
const readerModeKeys = `{${modifier}>}{Alt>}p{/Alt}{/${modifier}}`;

test('Mod+Alt+Y opens and closes the Notes rail from the editor', async () => {
	await render(WriterWorkspace);
	const notes = page.getByRole('button', { name: 'Notes', exact: true });
	const rail = page.getByRole('complementary', { name: 'Notes', exact: true });
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await editor.click();
	await expect.element(notes).toHaveAttribute('aria-pressed', 'false');

	await userEvent.keyboard(toggleNotesKeys);

	await expect.element(rail).toBeVisible();
	await expect.element(notes).toHaveAttribute('aria-pressed', 'true');

	await editor.click();
	await userEvent.keyboard(toggleNotesKeys);

	await expect.element(rail).not.toBeInTheDocument();
	await expect.element(notes).toHaveAttribute('aria-pressed', 'false');
});

test('writing shortcuts change nothing in reader mode', async () => {
	await render(WriterWorkspace);
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	const toggles = ['Hemingway', 'Focus', 'Style'].map((name) =>
		page.getByRole('button', { name, exact: true })
	);
	await userEvent.type(editor, 'Draft text');
	await userEvent.keyboard(readerModeKeys);
	await expect.element(page.getByRole('article')).toBeVisible();
	const before = toggles.map((toggle) => toggle.element().getAttribute('data-mode'));

	for (const shortcut of [
		APP_SHORTCUTS.hemingway,
		APP_SHORTCUTS.focus,
		APP_SHORTCUTS.review,
		APP_SHORTCUTS.addNote
	]) {
		const keys = shortcut.split('+').map((key) => (key === 'Mod' ? modifier : key));
		const last = keys.pop() ?? '';
		await userEvent.keyboard(
			`${keys.map((key) => `{${key}>}`).join('')}${last.toLowerCase()}${keys.map((key) => `{/${key}}`).join('')}`
		);
	}

	expect(toggles.map((toggle) => toggle.element().getAttribute('data-mode'))).toEqual(before);
	await expect
		.element(page.getByRole('complementary', { name: 'Notes', exact: true }))
		.not.toBeInTheDocument();
});

test('Mod+Alt+Y changes nothing in reader mode', async () => {
	await render(WriterWorkspace);
	const notes = page.getByRole('button', { name: 'Notes', exact: true });
	const rail = page.getByRole('complementary', { name: 'Notes', exact: true });
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	for (const open of [false, true]) {
		if (open) {
			await notes.click();
		}
		await editor.click();
		await userEvent.keyboard(readerModeKeys);
		await expect.element(page.getByRole('article')).toBeVisible();
		await expect.element(notes).toBeDisabled();

		await userEvent.keyboard(toggleNotesKeys);

		await expect.element(notes).toHaveAttribute('aria-pressed', String(open));
		await userEvent.keyboard('{Escape}');
		await expect.element(page.getByRole('article')).not.toBeInTheDocument();
		await expect.element(notes).toHaveAttribute('aria-pressed', String(open));
		if (open) {
			await expect.element(rail).toBeVisible();
		} else {
			await expect.element(rail).not.toBeInTheDocument();
		}
	}
});

test('Mod+Shift+M and the other toggle shortcuts keep working', async () => {
	await render(WriterWorkspace);
	await page.getByRole('textbox', { name: 'Markdown manuscript' }).click();
	for (const [label, keys] of [
		['Focus', `{${modifier}>}{Shift>}f{/Shift}{/${modifier}}`],
		['Outline', `{${modifier}>}{Alt>}o{/Alt}{/${modifier}}`],
		['Style', `{${modifier}>}{Alt>}r{/Alt}{/${modifier}}`],
		['Hemingway', '{Alt>}h{/Alt}']
	] as const) {
		const toggle = page.getByRole('button', { name: label, exact: true });
		for (const pressed of ['true', 'false']) {
			await userEvent.keyboard(keys);
			await expect.element(toggle, { message: label }).toHaveAttribute('aria-pressed', pressed);
		}
	}
	await userEvent.keyboard(readerModeKeys);
	await expect.element(page.getByRole('article')).toBeVisible();
	await userEvent.keyboard(readerModeKeys);
	await expect.element(page.getByRole('article')).not.toBeInTheDocument();

	await userEvent.keyboard(`{${modifier}>}{Shift>}m{/Shift}{/${modifier}}`);

	await expect
		.element(page.getByRole('complementary', { name: 'Notes', exact: true }))
		.toBeVisible();
	await expect
		.element(page.getByRole('textbox', { name: 'Manuscript note', exact: true }))
		.toHaveFocus();
});

const selectAll = navigator.platform.includes('Mac') ? '{Meta>}a{/Meta}' : '{Control>}a{/Control}';

function recoveryText(): string {
	return localStorage.getItem(scratch.key) ?? '';
}

async function importFiles(text: string, notes: unknown): Promise<void> {
	await page
		.getByLabelText('Open files', { exact: true })
		.upload([
			new File([text], 'renamed.txt', { type: 'text/plain' }),
			new File([JSON.stringify(notes)], 'renamed.schrijver.json', { type: 'application/json' })
		]);
}

test('manuscript notes keep editor focus while immutable bodies update and encode v1', async () => {
	await render(WriterWorkspace);
	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	await page.getByRole('button', { name: 'Add manuscript note' }).click();
	const note = page.getByRole('textbox', { name: 'Manuscript note', exact: true });
	await expect.element(note).toHaveFocus();
	await userEvent.type(note, 'A thought');
	await userEvent.keyboard(' continues');
	await expect.element(note).toHaveTextContent('A thought continues');
	await expect.element(note).toHaveFocus();
	await expect.poll(recoveryText).toContain('"body":"A thought continues"');
	await expect.poll(recoveryText).not.toContain('"kind"');
	await page.getByRole('button', { name: 'Resolve manuscript note' }).click();
	await expect.element(note).toHaveAttribute('aria-readonly', 'true');
	await expect.poll(recoveryText).toContain('"resolved":true');
	await page.getByRole('button', { name: 'Reopen manuscript note' }).click();
	await expect.element(note).toHaveAttribute('aria-readonly', 'false');
});

test('imports the notes file that is named after the whole text file, not an older shared one', async () => {
	await render(WriterWorkspace);
	const notes = (name: string, projectId: string) =>
		new File(
			[JSON.stringify({ version: 1, projectId, markdownFile: 'renamed.txt', notes: [] })],
			name,
			{ type: 'application/json' }
		);
	await page
		.getByLabelText('Open files', { exact: true })
		.upload([
			notes('renamed.schrijver.json', 'older'),
			notes('renamed.txt.schrijver.json', 'newer'),
			new File(['Text'], 'renamed.txt', { type: 'text/plain' })
		]);
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await expect.element(editor).toHaveTextContent('Text');
	await editor.click();
	await userEvent.keyboard('X');
	await expect.poll(recoveryText).toContain('"projectId":"newer"');
});

test('imported annotations remap live passages, refresh highlights, orphan, and reattach', async () => {
	await render(WriterWorkspace);
	const wire = {
		version: 1,
		projectId: 'old',
		markdownFile: 'old.md',
		notes: [
			{
				id: 'annotation',
				body: '',
				createdAt: '2026-01-02T00:00:00.000Z',
				updatedAt: '2026-01-01T00:00:00.000Z',
				resolved: false,
				selection: { from: 30, to: 35, quote: 'Draft' }
			}
		]
	};
	await importFiles('Draft passage', wire);
	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await expect
		.element(page.getByRole('button', { name: '“Draft”: jump to annotation' }))
		.toBeVisible();
	// Import resolves a historical location before CodeMirror maps it.
	await editor.click();
	await userEvent.keyboard('{Home}{ArrowRight}{ArrowRight}X');
	await expect.element(editor).toHaveTextContent('DrXaft passage');
	await expect
		.poll(() => document.querySelector('.cm-writer-note-anchor')?.textContent)
		.toBe('DrXaft');
	await expect
		.element(page.getByRole('button', { name: '“DrXaft”: jump to annotation' }))
		.toBeVisible();
	await expect.poll(recoveryText).toContain('"markdownFile":"renamed.txt"');
	await expect
		.poll(recoveryText)
		.toContain('"createdAt":"2026-01-02T00:00:00.000Z","updatedAt":"2026-01-01T00:00:00.000Z"');
	await userEvent.keyboard(selectAll);
	await userEvent.keyboard('{Backspace}');
	await expect
		.element(page.getByRole('button', { name: 'Passage not found: “DrXaft”' }))
		.toHaveTextContent('Passage not found');
	await expect.poll(() => document.querySelector('.cm-writer-note-anchor')).toBeNull();
	await expect.poll(recoveryText).toContain('"quote":"DrXaft"');
	await userEvent.keyboard('Replacement');
	await userEvent.keyboard(selectAll);
	await page.getByRole('button', { name: /Reattach annotation/ }).click();
	await expect
		.element(page.getByRole('button', { name: '“Replacement”: jump to annotation' }))
		.toBeVisible();
	await expect
		.poll(() => document.querySelector('.cm-writer-note-anchor')?.textContent)
		.toBe('Replacement');
});

test('an annotation on Markdown marks alone is still called an annotation', async () => {
	await render(WriterWorkspace);
	await userEvent.type(page.getByRole('textbox', { name: 'Markdown manuscript' }), '***');
	await userEvent.keyboard(selectAll);
	await page.getByRole('button', { name: 'Add annotation', exact: true }).click();
	await expect
		.element(page.getByRole('textbox', { name: 'Annotation', exact: true }))
		.toBeVisible();
	await page.getByRole('button', { name: /^Delete annotation/ }).click();
	await expect
		.element(page.getByRole('dialog', { name: 'Delete annotation' }))
		.toHaveAccessibleDescription('Delete this annotation?');
});

test('new annotations capture the selected passage and retain note-editor typing', async () => {
	await render(WriterWorkspace);
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await userEvent.type(editor, 'Selected passage');
	await userEvent.keyboard(selectAll);
	await page.getByRole('button', { name: 'Add annotation', exact: true }).click();
	const note = page.getByRole('textbox', { name: 'Annotation on “Selected passage”' });
	await expect.element(note).toHaveFocus();
	await userEvent.type(note, 'Revise this');
	await userEvent.keyboard(' later');
	await expect.element(note).toHaveTextContent('Revise this later');
	await expect.element(note).toHaveFocus();
	await expect.poll(recoveryText).toContain('"quote":"Selected passage"');
	await page.getByRole('button', { name: 'Resolve annotation: “Selected passage”' }).click();
	await expect.poll(() => document.querySelector('.cm-writer-note-anchor')).toBeNull();
	await page.getByRole('button', { name: 'Delete annotation: “Selected passage”' }).click();
	await page
		.getByRole('dialog', { name: 'Delete annotation' })
		.getByRole('button', { name: 'Delete', exact: true })
		.click();
	await expect.element(note).not.toBeInTheDocument();
	await expect.poll(recoveryText).toContain('"notes":[]');
});

test('malformed notes imports retain the current draft, notes, recovery, and original input', async () => {
	await render(WriterWorkspace);
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await userEvent.type(editor, 'Keep my draft');
	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	await page.getByRole('button', { name: 'Add manuscript note' }).click();
	const note = page.getByRole('textbox', { name: 'Manuscript note', exact: true });
	await userEvent.type(note, 'Keep my note');
	await expect.poll(recoveryText).toContain('"body":"Keep my note"');
	const before = recoveryText();
	const wireNote = {
		id: 'same',
		body: 'Never installed',
		createdAt: '2026-01-01T00:00:00.000Z',
		updatedAt: '2026-01-01T00:00:00.000Z',
		resolved: false
	};
	await importFiles('Discarded replacement', {
		version: 1,
		projectId: 'bad',
		markdownFile: 'old.md',
		notes: [wireNote, wireNote]
	});
	await expect
		.poll(() => notices().element().textContent)
		.toContain('Schrijver could not open the manuscript.');
	await expect.element(editor).toHaveTextContent('Keep my draft');
	await expect.element(note).toHaveTextContent('Keep my note');
	expect(recoveryText()).toBe(before);
	await editor.click();
	await userEvent.keyboard('{End} continues');
	await expect.element(editor).toHaveTextContent('Keep my draft continues');
});

test('malformed recovery bytes stay intact while a new draft remains editable', async () => {
	const bytes = '{"broken recovery';
	localStorage.setItem(scratch.key, bytes);
	await render(WriterWorkspace);
	await expect
		.poll(() => notices().element().textContent)
		.toContain('Schrijver kept an unreadable recovery copy and paused automatic recovery.');
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await userEvent.type(editor, 'Still editable');
	await expect.element(editor).toHaveTextContent('Still editable');
	// Final lifecycle flushing also leaves the rejected bytes intact.
	window.dispatchEvent(new Event('pagehide'));
	expect(recoveryText()).toBe(bytes);
});

async function fileAction(name: RegExp): Promise<void> {
	await page.getByRole('button', { name: 'File', exact: true }).click();
	await page.getByRole('menuitem', { name }).click();
}
const editorBox = () => page.getByRole('textbox', { name: 'Markdown manuscript' });
function noteEditorSelection(element: HTMLElement | SVGElement): {
	readonly anchor: number;
	readonly head: number;
} {
	if (!(element instanceof HTMLElement)) {
		throw new Error('Expected an HTML note editor');
	}
	const editor = EditorView.findFromDOM(element);
	if (!editor) {
		throw new Error('Missing note editor');
	}
	const { anchor, head } = editor.state.selection.main;
	return { anchor, head };
}
const saveStatus = () => page.getByTestId('save-status');
const notices = () => page.getByLabelText('Save and recovery notices');
const replacementDialog = () => page.getByRole('dialog', { name: 'Unsaved changes' });

async function scratchDirectory(
	files: Readonly<Record<string, string>> = {}
): Promise<FileSystemDirectoryHandle> {
	const root = await navigator.storage.getDirectory();
	const name = `ticket04-${crypto.randomUUID()}`;
	scratchFolders.push(name);
	const folder = await root.getDirectoryHandle(name, { create: true });
	for (const [name, text] of Object.entries(files)) {
		const stream = await (await folder.getFileHandle(name, { create: true })).createWritable();
		await stream.write(text);
		await stream.close();
	}
	return folder;
}
async function readFile(folder: FileSystemDirectoryHandle, name: string): Promise<string> {
	return (await (await folder.getFileHandle(name)).getFile()).text();
}
function deferred() {
	let resolve = (): void => {};
	const promise = new Promise<void>((complete) => {
		resolve = complete;
	});
	return { promise, resolve };
}
async function enterSaveName(name = 'scratch', intent: 'save' | 'save-as' = 'save'): Promise<void> {
	const saveAs = intent === 'save-as';
	const dialog = page.getByRole('dialog', {
		name: saveAs ? 'Save manuscript as' : 'Save manuscript',
		exact: true
	});
	await expect
		.element(dialog)
		.toHaveAccessibleDescription(
			saveAs
				? 'Enter a new file name for your manuscript and its notes.'
				: 'Enter a file name for your manuscript and its notes.'
		);
	await expect.element(dialog.getByRole('textbox', { name: 'File name' })).toHaveFocus();
	await dialog.getByRole('textbox', { name: 'File name' }).fill(name);
	await dialog.getByRole('button', { name: 'Save', exact: true }).click();
}
function recoveryWire(text: string, extra: Readonly<Record<string, unknown>> = {}): string {
	const { projectId = 'recovered-id', ...rest } = extra;
	return JSON.stringify({
		version: 1,
		markdown: text,
		fileName: 'scratch.md',
		sidecar: { version: 1, projectId, markdownFile: 'scratch.md', notes: [] },
		context: { anchor: 0, head: 0, scrollTop: 0, outlineOpen: false, notesOpen: false },
		updatedAt: '2026-01-01T00:00:00.000Z',
		revision: 5,
		...rest
	});
}
function publishOther(raw: string): void {
	localStorage.setItem(scratch.key, raw);
	window.dispatchEvent(new StorageEvent('storage', { key: scratch.key, newValue: raw }));
}

test('new manuscript titles keep the Untitled fallback and unsaved indicators', async () => {
	await render(WriterWorkspace);
	const header = page.getByLabelText('Manuscript header');
	await expect
		.element(header.getByTitle('Untitled', { exact: true }))
		.toHaveTextContent('Untitled');
	await expect.poll(() => document.title).toBe('Untitled | schrijver');
	await userEvent.type(editorBox(), 'New draft');
	await expect.element(saveStatus()).toHaveTextContent('Unsaved');
	await expect.poll(() => document.title).toBe('• Untitled | schrijver');
});

test.each([
	['.md', 'Untitled'],
	['.MD', 'Untitled'],
	['.markdown', 'Untitled'],
	['.MARKDOWN', 'Untitled'],
	['.txt', 'Untitled'],
	['.TXT', 'Untitled'],
	['My novel.md', 'My novel'],
	['My novel.markdown', 'My novel'],
	['My novel.txt', 'My novel'],
	['My.novel.v2.md', 'My.novel.v2'],
	['My.md.novel.MD', 'My.md.novel'],
	['My.markdown.novel.MARKDOWN', 'My.markdown.novel'],
	['My.txt.novel.TXT', 'My.txt.novel'],
	['My.md.md', 'My.md'],
	['My.md.txt', 'My.md'],
	['My.md.markdown', 'My.md']
])(
	'manuscript titles display %s as %s while saving to the original filename',
	async (name, displayName) => {
		const folder = await scratchDirectory({ [name]: 'Original' });
		vi.stubGlobal('showDirectoryPicker', vi.fn().mockResolvedValue(folder));
		await render(WriterWorkspace);
		await fileAction(/^Open /);
		await expect.element(editorBox()).toHaveTextContent('Original');
		const title = page.getByLabelText('Manuscript header').getByTitle(displayName, { exact: true });
		await expect.element(title).toBeVisible();
		expect(title.element().textContent).toBe(displayName);
		await expect.poll(() => document.title).toBe(`${displayName} | schrijver`);
		await expect.poll(() => saveStatus().element().textContent).toBe('');

		await editorBox().click();
		await userEvent.keyboard('{End} changed');
		await expect.element(saveStatus()).toHaveTextContent('Unsaved');
		await expect.poll(() => document.title).toBe(`• ${displayName} | schrijver`);
		window.dispatchEvent(new Event('pagehide'));
		expect(JSON.parse(recoveryText())).toMatchObject({ fileName: name });

		await fileAction(/^Save manuscript(?! as)/);
		await expect.poll(() => saveStatus().element().textContent).toBe('');
		await expect.poll(() => document.title).toBe(`${displayName} | schrijver`);
		expect(await readFile(folder, name)).toBe('Original changed');
	}
);

// Picker handoffs, permissions, delays, and faults below are injected. File streams/readback are real OPFS.
test('actual workspace saves one captured pair, keeps newer text and note edits, and then saves the latest pair', async () => {
	const folder = await scratchDirectory();
	const pause = deferred();
	const entered = deferred();
	let delay = true;
	const picker = vi.fn(async () => ({
		getFileHandle: async (name: string, options?: FileSystemGetFileOptions) => {
			const handle = await folder.getFileHandle(name, options);
			return {
				kind: 'file',
				name,
				getFile: () => handle.getFile(),
				createWritable: async () => {
					const stream = await handle.createWritable();
					return {
						write: (text: string) => stream.write(text),
						abort: () => stream.abort(),
						close: async () => {
							if (delay && name.endsWith('.md')) {
								entered.resolve();
								await pause.promise;
							}
							await stream.close();
						}
					};
				}
			};
		}
	}));
	vi.stubGlobal('showDirectoryPicker', picker);
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'Snapshot');
	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	await page.getByRole('button', { name: 'Add manuscript note' }).click();
	const note = page.getByRole('textbox', { name: 'Manuscript note', exact: true });
	await userEvent.type(note, 'Snapshot note');
	const wideTop = document.getElementById('writing-surface')?.getBoundingClientRect().top;
	await fileAction(/^Save manuscript(?! as)/);
	await enterSaveName();
	await entered.promise;
	expect(document.getElementById('writing-surface')?.getBoundingClientRect().top).toBe(wideTop);
	await expect.element(page.getByTestId('file-status')).toHaveTextContent('Saving manuscript…');
	expect(
		page.getByRole('button', { name: 'File', exact: true }).element().textContent?.trim()
	).toBe('File');
	expect(
		page.getByTestId('file-status').element().closest('[aria-label="Manuscript header"]')
	).not.toBeNull();
	await note.click();
	await userEvent.keyboard('{End} newer note');
	await expect.element(saveStatus()).toHaveTextContent('Newer edits are unsaved');
	await expect.element(note).toHaveFocus();
	await editorBox().click();
	await userEvent.keyboard('{End} newer text');
	await expect.element(saveStatus()).toHaveTextContent('Newer edits are unsaved');
	await expect.element(editorBox()).toHaveFocus();
	await fileAction(/^Open /); // ignored while saving
	expect(picker).toHaveBeenCalledTimes(1);
	window.dispatchEvent(new Event('pagehide'));
	const recoveryBeforeCommit = recoveryText();
	expect(recoveryBeforeCommit).toContain('newer text');
	expect(recoveryBeforeCommit).toContain('newer note');
	await page.viewport(360, 800);
	const narrowTop = document.getElementById('writing-surface')?.getBoundingClientRect().top;
	const warning = saveStatus().element().getBoundingClientRect();
	expect(warning.right).toBeLessThanOrEqual(window.innerWidth);
	expect(getComputedStyle(saveStatus().element()).animationName).toBe('none');
	pause.resolve();
	delay = false;
	await expect.element(page.getByTestId('file-status')).not.toHaveTextContent('Saving manuscript…');
	await expect.element(saveStatus()).toHaveTextContent('Newer edits are unsaved');
	expect(document.getElementById('writing-surface')?.getBoundingClientRect().top).toBe(narrowTop);
	await page.viewport(1280, 800);
	expect(await readFile(folder, 'scratch.md')).toBe('Snapshot');
	expect(await readFile(folder, 'scratch.schrijver.json')).toContain('Snapshot note');
	expect(await readFile(folder, 'scratch.schrijver.json')).not.toContain('newer note');
	expect(recoveryText()).toContain('newer note');
	await fileAction(/^Save manuscript(?! as)/);
	await expect.poll(() => saveStatus().element().textContent).toBe('');
	expect(await readFile(folder, 'scratch.md')).toBe('Snapshot newer text');
	expect(await readFile(folder, 'scratch.schrijver.json')).toContain('Snapshot note newer note');
	expect(recoveryText()).toBe('');
	await note.click();
	await userEvent.keyboard('{End} note-only edit');
	await expect.element(saveStatus()).toHaveTextContent('Newer edits are unsaved');
	await expect.element(note).toHaveFocus();
	await fileAction(/^Save manuscript(?! as)/);
	await expect.poll(() => saveStatus().element().textContent).toBe('');
	expect(await readFile(folder, 'scratch.schrijver.json')).toContain('note-only edit');
});

test('note-only New uses Cancel, then Save in the same choice gesture before replacement', async () => {
	const folder = await scratchDirectory();
	let choiceEvent: Event | undefined;
	const picker = vi.fn(async () => {
		expect(navigator.userActivation.isActive).toBe(true);
		expect(choiceEvent?.type).toBe('click');
		expect(choiceEvent?.eventPhase).not.toBe(Event.NONE);
		return folder;
	});
	vi.stubGlobal('showDirectoryPicker', picker);
	await render(WriterWorkspace);
	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	await page.getByRole('button', { name: 'Add manuscript note' }).click();
	await userEvent.type(
		page.getByRole('textbox', { name: 'Manuscript note', exact: true }),
		'Only notes'
	);
	await fileAction(/^New /);
	await replacementDialog().getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect
		.element(page.getByRole('textbox', { name: 'Manuscript note', exact: true }))
		.toHaveTextContent('Only notes');
	expect(picker).not.toHaveBeenCalled();
	await fileAction(/^New /);
	const choice = replacementDialog().getByRole('button', { name: 'Save', exact: true });
	choice.element().addEventListener(
		'click',
		(event) => {
			choiceEvent = event;
		},
		{ capture: true, once: true }
	);
	await choice.click();
	await enterSaveName('notes-only');
	await expect.poll(() => saveStatus().element().textContent).toBe('');
	await expect.element(editorBox()).toHaveFocus();
	await expect
		.element(page.getByRole('textbox', { name: 'Manuscript note', exact: true }))
		.not.toBeInTheDocument();
	expect(picker).toHaveBeenCalledTimes(1);
	expect(await readFile(folder, 'notes-only.md')).toBe('');
	expect(await readFile(folder, 'notes-only.schrijver.json')).toContain('Only notes');
	expect(recoveryText()).toBe('');
});

test('injected download-only Save before New retains notes and recovery until explicit Discard', async () => {
	const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
	await render(WriterWorkspace);
	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	await page.getByRole('button', { name: 'Add manuscript note' }).click();
	await userEvent.type(
		page.getByRole('textbox', { name: 'Manuscript note', exact: true }),
		'Keep after download'
	);
	window.dispatchEvent(new Event('pagehide'));
	await fileAction(/^New /);
	await replacementDialog().getByRole('button', { name: 'Download…', exact: true }).click();
	await page
		.getByRole('dialog', { name: 'Download manuscript' })
		.getByRole('button', { name: 'Download', exact: true })
		.click();
	await expect
		.poll(() => document.querySelector('[data-testid="file-status"]')?.textContent)
		.toContain('Schrijver asked your browser to download both files.');
	await replacementDialog().getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect.element(saveStatus()).toHaveTextContent('Unsaved');
	await expect
		.element(page.getByRole('textbox', { name: 'Manuscript note', exact: true }))
		.toHaveTextContent('Keep after download');
	expect(download).toHaveBeenCalledTimes(2);
	expect(recoveryText()).toContain('Keep after download');
	await fileAction(/^New /);
	await replacementDialog().getByRole('button', { name: 'Discard', exact: true }).click();
	await expect.poll(() => saveStatus().element().textContent).toBe('');
	expect(recoveryText()).toBe('');
});

const saveAsKeys = navigator.platform.includes('Mac')
	? '{Meta>}{Shift>}s{/Shift}{/Meta}'
	: '{Control>}{Shift>}s{/Shift}{/Control}';

test.each([
	['the Download manuscript… row', () => fileAction(/^Download manuscript…/)],
	['Mod+Shift+S', () => userEvent.keyboard(saveAsKeys)]
])('download fallback keeps Download labels for %s', async (_, action) => {
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'Download draft');
	await action();
	const dialog = page.getByRole('dialog', { name: 'Download manuscript', exact: true });
	await expect.element(dialog).toBeVisible();
	await expect.element(dialog.getByRole('textbox', { name: 'File name' })).toHaveFocus();
	await expect.element(dialog.getByRole('button', { name: 'Download', exact: true })).toBeVisible();
	await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect.element(editorBox()).toHaveTextContent('Download draft');
});

// Approved behaviour change 6: opening and saving follow folder access. Without it Save and
// Save As are one download, so Save As is hidden and Mod+Shift+S still downloads.
async function expectFileRows(rows: readonly (readonly [string, HotkeyChord])[]): Promise<void> {
	await page.getByRole('button', { name: 'File', exact: true }).click();
	const items = page.getByRole('menuitem');
	await expect.element(items.first()).toBeVisible();
	expect(
		items.elements().map((row) => {
			const kbd = row.querySelector('kbd')?.textContent;
			// The label is the row's text before its key cap; the tick slot is empty in File.
			return [row.textContent?.replace(kbd ?? '', '').trim(), kbd];
		})
	).toEqual(rows.map(([label, shortcut]) => [label, formatForDisplay(shortcut)]));
	await userEvent.keyboard('{Escape}');
	await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
}
async function expectNameDialog(
	title: string,
	description: string,
	confirm: string
): Promise<void> {
	const dialog = page.getByRole('dialog', { name: title, exact: true });
	await expect.element(dialog).toHaveAccessibleDescription(description);
	expect(
		dialog
			.getByRole('button')
			.elements()
			.map((button) => button.textContent?.trim())
	).toEqual(['Cancel', confirm]);
	await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect.element(dialog).not.toBeInTheDocument();
}
async function expectReplacementDialog(
	description: string,
	buttons: readonly string[]
): Promise<void> {
	await expect.element(replacementDialog()).toHaveAccessibleDescription(description);
	expect(
		replacementDialog()
			.getByRole('button')
			.elements()
			.map((button) => button.textContent?.trim())
	).toEqual(buttons);
	await replacementDialog().getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect.element(replacementDialog()).not.toBeInTheDocument();
}
const noticeActions = () =>
	notices()
		.getByRole('button')
		.elements()
		.map((button) => button.textContent?.trim());

test('with folder access, the File menu and dialogs name the folder and offer Save As', async () => {
	vi.stubGlobal('showDirectoryPicker', vi.fn().mockResolvedValue(await scratchDirectory()));
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'Folder draft');
	await expectFileRows([
		['New manuscript', 'Mod+Alt+N'],
		['Open folder…', 'Mod+O'],
		['Save manuscript', 'Mod+S'],
		['Save manuscript as…', 'Mod+Shift+S']
	]);
	await fileAction(/^Save manuscript(?! as)/);
	await expectNameDialog(
		'Save manuscript',
		'Enter a file name for your manuscript and its notes.',
		'Save'
	);
	await fileAction(/^Save manuscript as…/);
	await expectNameDialog(
		'Save manuscript as',
		'Enter a new file name for your manuscript and its notes.',
		'Save'
	);
	await fileAction(/^New manuscript/);
	await expectReplacementDialog('Save unsaved text and notes before creating a new manuscript?', [
		'Cancel',
		'Discard',
		'Save'
	]);
	await expect.element(page.getByLabelText('Open files', { exact: true })).toBeInTheDocument();
});

test('without folder access, the File menu and dialogs name the download and hide Save As', async () => {
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'Download draft');
	await expectFileRows([
		['New manuscript', 'Mod+Alt+N'],
		['Open files…', 'Mod+O'],
		['Download manuscript…', 'Mod+S']
	]);
	await fileAction(/^Download manuscript…/);
	await expectNameDialog(
		'Download manuscript',
		'Enter a file name for your manuscript and its notes.',
		'Download'
	);
	await fileAction(/^New manuscript/);
	await expectReplacementDialog(
		'Download unsaved text and notes before creating a new manuscript?',
		['Cancel', 'Discard', 'Download…']
	);
	await expect.element(page.getByLabelText('Open files', { exact: true })).toBeInTheDocument();
});

test('without folder access, Mod+Shift+S still downloads the manuscript and notes pair', async () => {
	const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'Shortcut draft');
	await userEvent.keyboard(saveAsKeys);
	const dialog = page.getByRole('dialog', { name: 'Download manuscript', exact: true });
	await expect
		.element(dialog)
		.toHaveAccessibleDescription('Enter a file name for your manuscript and its notes.');
	await dialog.getByRole('textbox', { name: 'File name' }).fill('shortcut');
	await dialog.getByRole('button', { name: 'Download', exact: true }).click();
	await expect
		.element(page.getByTestId('file-status'))
		.toHaveTextContent(
			'Schrijver asked your browser to download both files. Your draft stays marked unsaved because Schrijver cannot check that they arrived.'
		);
	expect(download).toHaveBeenCalledTimes(2);
	expect(download.mock.contexts.map((anchor) => (anchor as HTMLAnchorElement).download)).toEqual([
		expect.stringMatching(/^shortcut.*\.md$/),
		expect.stringMatching(/^shortcut.*\.schrijver\.json$/)
	]);
});

test('without folder access, a failed Open offers two notice actions and the first downloads', async () => {
	await render(WriterWorkspace);
	const wireNote = {
		id: 'same',
		body: 'Duplicate',
		createdAt: '2026-01-01T00:00:00.000Z',
		updatedAt: '2026-01-01T00:00:00.000Z',
		resolved: false
	};
	await importFiles('Rejected', {
		version: 1,
		projectId: 'bad',
		markdownFile: 'renamed.txt',
		notes: [wireNote, wireNote]
	});
	await expect
		.poll(() => notices().element().textContent)
		.toContain('Schrijver could not open the manuscript.');
	expect(noticeActions()).toEqual(['Download manuscript…', 'Open files…']);
	await notices().getByRole('button', { name: 'Download manuscript…', exact: true }).click();
	await expect
		.element(page.getByRole('dialog', { name: 'Download manuscript', exact: true }))
		.toBeVisible();
});

for (const [access, picker, status, unavailable] of [
	[
		'with',
		vi.fn(),
		'Recovered work · save to files when ready',
		'You can still edit and save your work.'
	],
	[
		'without',
		undefined,
		'Recovered work · download when ready',
		'You can still edit and download your work.'
	]
] as const) {
	test(`recovered work names saving ${access} folder access`, async () => {
		vi.stubGlobal('showDirectoryPicker', picker);
		localStorage.setItem(scratch.key, recoveryWire('Recovered text'));
		await render(WriterWorkspace);
		await expect.element(editorBox()).toHaveTextContent('Recovered text');
		await expect.element(page.getByTestId('file-status')).toHaveTextContent(status);
	});

	test(`unavailable recovery names saving ${access} folder access`, async () => {
		vi.stubGlobal('showDirectoryPicker', picker);
		const get = Storage.prototype.getItem.bind(localStorage);
		vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
			if (key === scratch.key) {
				throw new DOMException('Injected storage denial', 'SecurityError');
			}
			return get(key);
		});
		await render(WriterWorkspace);
		await expect.poll(() => notices().element().textContent).toContain(unavailable);
	});
}

test('Save As shortcut prompts for a new pair and preserves the original manuscript', async () => {
	const original = await scratchDirectory({ 'original.md': 'Original' });
	const candidate = await scratchDirectory();
	vi.stubGlobal(
		'showDirectoryPicker',
		vi.fn().mockResolvedValueOnce(original).mockResolvedValueOnce(candidate)
	);
	await render(WriterWorkspace);
	await fileAction(/^Open /);
	await expect.element(editorBox()).toHaveTextContent('Original');
	await editorBox().click();
	await userEvent.keyboard('{End} changed');
	await userEvent.keyboard(
		navigator.platform.includes('Mac')
			? '{Meta>}{Shift>}s{/Shift}{/Meta}'
			: '{Control>}{Shift>}s{/Shift}{/Control}'
	);
	await enterSaveName('candidate', 'save-as');
	await expect
		.element(page.getByLabelText('Manuscript header').getByTitle('candidate', { exact: true }))
		.toHaveTextContent('candidate');
	await expect.poll(() => saveStatus().element().textContent).toBe('');
	expect(await readFile(candidate, 'candidate.md')).toBe('Original changed');
	expect(await readFile(candidate, 'candidate.schrijver.json')).toContain(
		'"markdownFile": "candidate.md"'
	);
	expect(await readFile(original, 'original.md')).toBe('Original');
});

test('injected second-file Save As failure reports partial changes and retains the original target', async () => {
	const original = await scratchDirectory({ 'original.md': 'Original' });
	const candidate = await scratchDirectory();
	const picker = vi
		.fn()
		.mockResolvedValueOnce(original)
		.mockResolvedValueOnce({
			getFileHandle: async (name: string, options?: FileSystemGetFileOptions) => {
				const handle = await candidate.getFileHandle(name, options);
				return {
					kind: 'file',
					name,
					getFile: () => handle.getFile(),
					createWritable: async () => {
						if (name.endsWith('.json')) {
							throw new DOMException('Injected notes acquisition denied', 'NotAllowedError');
						}
						return handle.createWritable();
					}
				};
			}
		});
	vi.stubGlobal('showDirectoryPicker', picker);
	await render(WriterWorkspace);
	await fileAction(/^Open /);
	await expect.element(editorBox()).toHaveTextContent('Original');
	await editorBox().click();
	await userEvent.keyboard('{End} changed');
	window.dispatchEvent(new Event('pagehide'));
	await fileAction(/^Save manuscript as…/);
	await enterSaveName('candidate', 'save-as');
	await expect
		.poll(() => notices().element().textContent)
		.toContain(
			'Your text was saved, but Schrijver could not open the notes file for saving and may have left an empty one in the folder. The browser blocked access.'
		);
	await expect
		.poll(
			() => page.getByLabelText('Manuscript header').element().querySelector('[title]')?.textContent
		)
		.toBe('original');
	await expect.element(saveStatus()).toHaveTextContent('Unsaved');
	expect(await readFile(candidate, 'candidate.md')).toBe('Original changed');
	expect(await readFile(candidate, 'candidate.schrijver.json')).toBe('');
	expect(await readFile(original, 'original.md')).toBe('Original');
	expect(recoveryText()).toContain('Original changed');
	expect(noticeActions()).toEqual(['Save manuscript', 'Save manuscript as…', 'Open folder…']);
	await notices().getByRole('button', { name: 'Save manuscript', exact: true }).click();
	await expect.poll(() => saveStatus().element().textContent).toBe('');
	expect(await readFile(original, 'original.md')).toBe('Original changed');
	expect(picker).toHaveBeenCalledTimes(2);
});

test('fallback Open holds its action through cancel/selection and resets history while retaining preferences', async () => {
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'Old session');
	await page.getByRole('button', { name: 'Outline', exact: true }).click();
	await page.getByRole('button', { name: 'Hemingway', exact: true }).click();
	const input = document.querySelector<HTMLInputElement>('input[type=file]');
	if (!input) {
		throw new Error('Missing fallback input');
	}
	const click = vi.spyOn(input, 'click').mockImplementation(() => {});
	await fileAction(/^Open /);
	expect(click).toHaveBeenCalledTimes(1);
	await fileAction(/^New /);
	await expect.element(replacementDialog()).not.toBeInTheDocument();
	input.dispatchEvent(new Event('cancel'));
	await fileAction(/^Open /);
	expect(click).toHaveBeenCalledTimes(2);
	await page
		.getByLabelText('Open files', { exact: true })
		.upload(new File(['New session'], 'new.markdown'));
	await replacementDialog().getByRole('button', { name: 'Discard', exact: true }).click();
	await expect.element(editorBox()).toHaveTextContent('New session');
	await expect
		.element(page.getByRole('button', { name: 'Outline', exact: true }))
		.toHaveAttribute('aria-pressed', 'true');
	await expect
		.element(page.getByRole('button', { name: 'Hemingway', exact: true }))
		.toHaveAttribute('aria-pressed', 'true');
	await page.getByRole('button', { name: 'Hemingway', exact: true }).click();
	await editorBox().click();
	await userEvent.keyboard(
		navigator.platform.includes('Mac') ? '{Meta>}z{/Meta}' : '{Control>}z{/Control}'
	);
	await expect.element(editorBox()).toHaveTextContent('New session');
});

test('startup restores the controller-decoded normalized recovery before editor installation and flushes on unmount', async () => {
	localStorage.setItem(
		scratch.key,
		recoveryWire('Recovered text', {
			context: {
				anchor: 999,
				head: -2,
				scrollTop: -50,
				outlineOpen: true,
				notesOpen: true,
				activeNoteId: 'missing'
			}
		})
	);
	const component = await render(WriterWorkspace);
	await expect.element(editorBox()).toHaveTextContent('Recovered text');
	await expect.element(saveStatus()).toHaveTextContent('Unsaved');
	await expect.element(notices()).not.toBeInTheDocument();
	await expect
		.element(page.getByRole('button', { name: 'Outline', exact: true }))
		.toHaveAttribute('aria-pressed', 'true');
	await editorBox().click();
	await userEvent.keyboard('{End} latest');
	await component.unmount();
	const stored = currentRecovery();
	expect(stored.manuscript.text).toBe('Recovered text latest');
	expect(stored.context.activeNoteId).toBeUndefined();
	expect(stored.context.anchor).toBe(stored.manuscript.text.length);
	const bytes = recoveryText();
	window.dispatchEvent(new Event('pagehide'));
	expect(recoveryText()).toBe(bytes);
	await render(WriterWorkspace);
	await expect.element(editorBox()).toHaveTextContent('Recovered text latest');
});

test('equal-counter foreign recovery pauses writes and Restore rechecks bytes after Discard', async () => {
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'This tab');
	window.dispatchEvent(new Event('pagehide'));
	const counter = currentRecovery().revision;
	const other = recoveryWire('Other work', { revision: counter });
	publishOther(other);
	await expect
		.poll(() => notices().element().textContent)
		.toContain('The recovery copy holds work from another tab or an earlier session');
	await editorBox().click();
	await userEvent.keyboard('{End} retained');
	window.dispatchEvent(new Event('pagehide'));
	expect(recoveryText()).toBe(other);
	await page.getByRole('button', { name: 'Restore other recovery copy' }).click();
	await expect.element(replacementDialog()).toBeVisible();
	const newest = recoveryWire('Newest work', { projectId: 'newest-id', revision: counter });
	// No notification: the awaited choice must still re-read actual storage.
	localStorage.setItem(scratch.key, newest);
	await replacementDialog().getByRole('button', { name: 'Discard', exact: true }).click();
	await expect.element(editorBox()).toHaveTextContent('This tab retained');
	await expect
		.poll(() => notices().element().textContent)
		.toContain('Schrijver could not open the manuscript.');
	expect(recoveryText()).toBe(newest);
	await page.getByRole('button', { name: 'Restore other recovery copy' }).click();
	await replacementDialog().getByRole('button', { name: 'Discard', exact: true }).click();
	await expect.element(editorBox()).toHaveTextContent('Newest work');
});

test('injected unavailable storage stays explicit while edits and manual file saves work', async () => {
	const folder = await scratchDirectory();
	vi.stubGlobal(
		'showDirectoryPicker',
		vi.fn(async () => folder)
	);
	const get = Storage.prototype.getItem.bind(localStorage);
	vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
		if (key === scratch.key) {
			throw new DOMException('Injected storage denial', 'SecurityError');
		}
		return get(key);
	});
	await render(WriterWorkspace);
	await expect
		.poll(() => notices().element().textContent)
		.toContain('Schrijver cannot access the recovery copy.');
	await userEvent.type(editorBox(), 'Still editable');
	await fileAction(/^Save manuscript(?! as)/);
	await enterSaveName();
	await expect.poll(() => saveStatus().element().textContent).toBe('');
	expect(await readFile(folder, 'scratch.md')).toBe('Still editable');
	await expect
		.poll(() => notices().element().textContent)
		.toContain('Schrijver cannot access the recovery copy.');
});

function currentRecovery() {
	const decoded = decodeRecovery(recoveryText());
	if (Result.isFailure(decoded) || !decoded.success) {
		throw new Error('Missing valid test recovery');
	}
	return decoded.success;
}

test('injected read-only picker preserves empty-folder, direct sole-file, matching-companion, and multiple-choice Open workflows', async () => {
	const empty = await scratchDirectory({ 'ignore.json': '{}' });
	const sole = await scratchDirectory({
		'sole.txt': 'Sole text',
		'unrelated.schrijver.json': '{invalid'
	});
	const multiple = await scratchDirectory({
		'one.md': 'One',
		'two.markdown': 'Two',
		'ignore.json': '{}'
	});
	const picker = vi
		.fn()
		.mockResolvedValueOnce(empty)
		.mockResolvedValueOnce(sole)
		.mockResolvedValueOnce(multiple);
	vi.stubGlobal('showDirectoryPicker', picker);
	await render(WriterWorkspace);
	await fileAction(/^Open /);
	await expect
		.poll(() => notices().element().textContent)
		.toContain('This folder has no .md, .markdown or .txt manuscripts.');
	await expect.poll(() => saveStatus().element().textContent).toBe('');
	await fileAction(/^Open /);
	await expect.element(editorBox()).toHaveTextContent('Sole text');
	await expect
		.element(page.getByRole('dialog', { name: 'Open manuscript' }))
		.not.toBeInTheDocument();
	await fileAction(/^Open /);
	await page
		.getByRole('dialog', { name: 'Open manuscript' })
		.getByRole('button', { name: /^two.markdown/ })
		.click();
	await expect.element(editorBox()).toHaveTextContent('Two');
	expect(picker.mock.calls.map(([options]) => options)).toEqual([
		{ mode: 'read' },
		{ mode: 'read' },
		{ mode: 'read' }
	]);
});

test('open manuscript dialog displays titles, filenames, notes presence, formatted modified date, and header cancel', async () => {
	const folder = await scratchDirectory({
		'story-alpha.md': 'Alpha text',
		'story-alpha.schrijver.json': '{"version":1,"notes":[]}',
		'story-beta.markdown': 'Beta text'
	});
	const picker = vi.fn().mockResolvedValue(folder);
	vi.stubGlobal('showDirectoryPicker', picker);
	await render(WriterWorkspace);
	await fileAction(/^Open /);

	const dialog = page.getByRole('dialog', { name: 'Open manuscript' });
	await expect.element(dialog).toBeInTheDocument();
	await expect
		.element(dialog.getByRole('heading', { name: 'Open manuscript' }))
		.toBeInTheDocument();
	await expect.element(dialog.getByText('story-alpha')).toBeInTheDocument();
	await expect.element(dialog.getByText('story-alpha.md')).toBeInTheDocument();
	await expect.element(dialog.getByText('Notes found')).toBeInTheDocument();
	await expect.element(dialog.getByText('story-beta')).toBeInTheDocument();
	await expect.element(dialog.getByText('story-beta.markdown')).toBeInTheDocument();
	await expect.element(dialog.getByText('No notes')).toBeInTheDocument();

	const cancelButton = dialog.getByRole('button', { name: 'Cancel', exact: true });
	await expect.element(cancelButton).toBeInTheDocument();
	await cancelButton.click();
	await expect.element(dialog).not.toBeInTheDocument();
});

test('injected picker cancellation and write permission denial leave files, recovery, and the active draft intact', async () => {
	const folder = await scratchDirectory({ 'scratch.md': 'Disk bytes' });
	const picker = vi
		.fn()
		.mockRejectedValueOnce(new DOMException('Cancelled chooser', 'AbortError'))
		.mockResolvedValueOnce({
			getFileHandle: (name: string, options?: FileSystemGetFileOptions) =>
				folder.getFileHandle(name, options),
			queryPermission: async () => 'denied',
			requestPermission: async () => 'denied'
		});
	vi.stubGlobal('showDirectoryPicker', picker);
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'Keep current draft');
	window.dispatchEvent(new Event('pagehide'));
	const before = recoveryText();
	await fileAction(/^Save manuscript(?! as)/);
	await expect
		.element(page.getByTestId('file-status'))
		.not.toHaveTextContent('File action in progress…');
	await expect.element(editorBox()).toHaveTextContent('Keep current draft');
	expect(recoveryText()).toBe(before);
	await fileAction(/^Save manuscript(?! as)/);
	await enterSaveName();
	await expect
		.poll(() => notices().element().textContent)
		.toContain(
			'Schrijver could not save to this folder. The browser did not grant permission to change files in this folder.'
		);
	expect(await readFile(folder, 'scratch.md')).toBe('Disk bytes');
	await expect.element(editorBox()).toHaveTextContent('Keep current draft');
	expect(recoveryText()).toContain('Keep current draft');
});

test('reconnecting recovered work asks for incomplete v1 evidence, retains history, then later Open is ordinary replacement', async () => {
	const noteSidecar = (body: string) => ({
		version: 1,
		projectId: 'recovered-id',
		markdownFile: 'scratch.md',
		notes: [
			{
				id: 'same-note',
				body,
				createdAt: '2026-01-01T00:00:00.000Z',
				updatedAt: '2026-01-01T00:00:00.000Z',
				resolved: false
			}
		]
	});
	const folder = await scratchDirectory({
		'scratch.md': 'Disk original',
		'scratch.schrijver.json': JSON.stringify(noteSidecar('Disk note'))
	});
	localStorage.setItem(
		scratch.key,
		recoveryWire('Recovered edits', {
			baselineHash: hashText('Disk original'),
			sidecar: noteSidecar('Recovered note')
		})
	);
	const picker = vi.fn(async () => folder);
	vi.stubGlobal('showDirectoryPicker', picker);
	await render(WriterWorkspace);
	await expect.element(editorBox()).toHaveTextContent('Recovered edits');
	await editorBox().click();
	await userEvent.keyboard('{End} more');
	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	const note = page.getByRole('textbox', { name: 'Manuscript note', exact: true });
	await note.click();
	await userEvent.keyboard('{End} edited');
	await expect.element(note).toHaveTextContent('Recovered note edited');
	await userEvent.keyboard(selectAll);
	const noteSelection = noteEditorSelection(note.element());
	await fileAction(/^Open /);
	await page
		.getByRole('dialog', { name: 'Reconnect recovered work' })
		.getByRole('button', { name: 'Keep recovered work', exact: true })
		.click();
	await expect.element(editorBox()).toHaveTextContent('Recovered edits more');
	expect(noteEditorSelection(note.element())).toEqual(noteSelection);
	await note.click();
	await userEvent.keyboard(
		navigator.platform.includes('Mac') ? '{Meta>}z{/Meta}' : '{Control>}z{/Control}'
	);
	await expect.element(note).toHaveTextContent('Recovered note');
	await editorBox().click();
	await userEvent.keyboard(
		navigator.platform.includes('Mac') ? '{Meta>}z{/Meta}' : '{Control>}z{/Control}'
	);
	await expect.element(editorBox()).toHaveTextContent('Recovered edits');
	await fileAction(/^Save manuscript(?! as)/);
	await expect.poll(() => saveStatus().element().textContent).toBe('');
	expect(await readFile(folder, 'scratch.md')).toBe('Recovered edits');
	await fileAction(/^Open /);
	await expect
		.element(page.getByRole('dialog', { name: 'Reconnect recovered work' }))
		.not.toBeInTheDocument();
	await expect.poll(() => saveStatus().element().textContent).toBe('');
	await editorBox().click();
	await userEvent.keyboard(
		navigator.platform.includes('Mac') ? '{Meta>}z{/Meta}' : '{Control>}z{/Control}'
	);
	await expect.element(editorBox()).toHaveTextContent('Recovered edits');
});

test('unmount flushes final work synchronously and aborts an injected paused save without replacing either scratch file', async () => {
	const folder = await scratchDirectory({
		'scratch.md': 'Baseline',
		'scratch.schrijver.json': 'Original notes bytes'
	});
	const pause = deferred();
	let entered = false;
	const picker = vi.fn(async () => ({
		getFileHandle: async (name: string, options?: FileSystemGetFileOptions) => {
			const file = await folder.getFileHandle(name, options);
			return {
				kind: 'file',
				name,
				getFile: () => file.getFile(),
				createWritable: async () => {
					const stream = await file.createWritable();
					return {
						write: async (text: string) => {
							entered = true;
							await pause.promise;
							await stream.write(text);
						},
						close: () => stream.close(),
						abort: () => stream.abort()
					};
				}
			};
		}
	}));
	vi.stubGlobal('showDirectoryPicker', picker);
	vi.spyOn(console, 'error').mockImplementation(() => {});
	const component = await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'Captured text');
	await fileAction(/^Save manuscript(?! as)/);
	await enterSaveName();
	const overwrite = page.getByRole('dialog', { name: 'Replace existing files', exact: true });
	await expect
		.element(overwrite)
		.toHaveAccessibleDescription(
			'scratch.md and scratch.schrijver.json are already in this folder. Saving now will permanently replace them. To keep them, cancel and save under another name.'
		);
	await overwrite.getByRole('button', { name: 'Replace', exact: true }).click();
	await expect.poll(() => entered).toBe(true);
	await editorBox().click();
	await userEvent.keyboard('{End} latest');
	await component.unmount();
	expect(recoveryText()).toContain('Captured text latest');
	const bytes = recoveryText();
	pause.resolve();
	await expect.poll(() => readFile(folder, 'scratch.md')).toBe('Baseline');
	expect(await readFile(folder, 'scratch.schrijver.json')).toBe('Original notes bytes');
	window.dispatchEvent(new Event('pagehide'));
	expect(recoveryText()).toBe(bytes);
	await render(WriterWorkspace);
	await expect.element(editorBox()).toHaveTextContent('Captured text latest');
});

test('Save asks before replacing a file that changed on disk since it was opened', async () => {
	const folder = await scratchDirectory({ 'scratch.md': 'Original' });
	vi.stubGlobal('showDirectoryPicker', vi.fn().mockResolvedValue(folder));
	await render(WriterWorkspace);
	await fileAction(/^Open /);
	await expect.element(editorBox()).toHaveTextContent('Original');
	await userEvent.type(editorBox(), ' edited');
	const stream = await (await folder.getFileHandle('scratch.md')).createWritable();
	await stream.write('Outside change');
	await stream.close();

	const dialog = page.getByRole('dialog', { name: 'File changed elsewhere', exact: true });
	await fileAction(/^Save manuscript(?! as)/);
	await expect
		.element(dialog)
		.toHaveAccessibleDescription(
			'scratch.md changed after you opened or last saved this manuscript. Saving now will permanently replace those changes. To keep them, cancel and save under another name.'
		);
	await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect.element(dialog).not.toBeInTheDocument();
	expect(await readFile(folder, 'scratch.md')).toBe('Outside change');

	await fileAction(/^Save manuscript(?! as)/);
	await dialog.getByRole('button', { name: 'Replace', exact: true }).click();
	await expect.poll(() => readFile(folder, 'scratch.md')).toContain('edited');
});

test('fallback file selection consumes the matching companion even when an unrelated malformed sidecar comes first', async () => {
	await render(WriterWorkspace);
	await page.getByLabelText('Open files', { exact: true }).upload([
		new File(['Matched manuscript'], 'matched.md'),
		new File(['{malformed unrelated'], 'unrelated.schrijver.json'),
		new File(
			[
				JSON.stringify({
					version: 1,
					projectId: 'matched',
					markdownFile: 'old.md',
					notes: [
						{
							id: 'matched-note',
							body: 'Matching note',
							createdAt: '2026-01-01T00:00:00.000Z',
							updatedAt: '2026-01-01T00:00:00.000Z',
							resolved: false
						}
					]
				})
			],
			'matched.schrijver.json'
		)
	]);
	await expect.element(editorBox()).toHaveTextContent('Matched manuscript');
	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	await expect
		.element(page.getByRole('textbox', { name: 'Manuscript note', exact: true }))
		.toHaveTextContent('Matching note');
});

test('mounted workspace installs one lifecycle/recovery listener set and removes it on teardown', async () => {
	const addWindow = vi.spyOn(window, 'addEventListener');
	const removeWindow = vi.spyOn(window, 'removeEventListener');
	const addDocument = vi.spyOn(document, 'addEventListener');
	const removeDocument = vi.spyOn(document, 'removeEventListener');
	const component = await render(WriterWorkspace);
	for (const name of ['storage', 'pagehide', 'beforeunload']) {
		expect(addWindow.mock.calls.filter(([event]) => event === name)).toHaveLength(1);
	}
	expect(addDocument.mock.calls.filter(([event]) => event === 'visibilitychange')).toHaveLength(1);
	await userEvent.type(editorBox(), 'Latest lifecycle work');
	// Injected lifecycle event, real synchronous storage write.
	const event = new Event('beforeunload', { cancelable: true });
	window.dispatchEvent(event);
	expect(recoveryText()).toContain('Latest lifecycle work');
	expect(event.defaultPrevented).toBe(false);
	await component.unmount();
	for (const name of ['storage', 'pagehide', 'beforeunload']) {
		expect(removeWindow.mock.calls.filter(([event]) => event === name)).toHaveLength(1);
	}
	expect(removeDocument.mock.calls.filter(([event]) => event === 'visibilitychange')).toHaveLength(
		1
	);
});

test.each(['open', 'restore'] as const)(
	'%s replacement resets note history and selection when copies reuse manuscript and note IDs',
	async (replacement) => {
		const sidecar = (body: string) => ({
			version: 1,
			projectId: 'copied-manuscript',
			markdownFile: 'renamed.txt',
			notes: [
				{
					id: 'same-note',
					body,
					createdAt: '2026-01-01T00:00:00.000Z',
					updatedAt: '2026-01-01T00:00:00.000Z',
					resolved: false
				}
			]
		});
		await render(WriterWorkspace);
		await importFiles('Same manuscript text', sidecar('First body'));
		await page.getByRole('button', { name: 'Notes', exact: true }).click();
		const note = page.getByRole('textbox', { name: 'Manuscript note', exact: true });
		await note.click();
		await userEvent.keyboard('{End} edited');
		await expect.element(note).toHaveTextContent('First body edited');
		await userEvent.keyboard(selectAll);
		if (replacement === 'open') {
			await importFiles('Same manuscript text', sidecar('Second body'));
		} else {
			publishOther(
				recoveryWire('Same manuscript text', {
					sidecar: sidecar('Second body'),
					context: { anchor: 0, head: 0, scrollTop: 0, outlineOpen: false, notesOpen: true }
				})
			);
			await page.getByRole('button', { name: 'Restore other recovery copy' }).click();
		}
		await replacementDialog().getByRole('button', { name: 'Discard', exact: true }).click();
		await expect.element(note).toHaveTextContent('Second body');
		const installedSelection = noteEditorSelection(note.element());
		await note.click();
		await userEvent.keyboard(
			navigator.platform.includes('Mac') ? '{Meta>}z{/Meta}' : '{Control>}z{/Control}'
		);
		await expect.element(note).toHaveTextContent('Second body');
		expect(installedSelection).toMatchObject({ anchor: 0, head: 0 });
		await userEvent.keyboard('{End} new edit');
		await expect.element(note).toHaveTextContent('Second body new edit');
		await userEvent.keyboard(
			navigator.platform.includes('Mac') ? '{Meta>}z{/Meta}' : '{Control>}z{/Control}'
		);
		await expect.element(note).toHaveTextContent('Second body');
	}
);

test('a pending note confirmation is cancelled when delayed Open replaces reused manuscript and note IDs', async () => {
	const sidecar = (body: string) => ({
		version: 1,
		projectId: 'copied-manuscript',
		markdownFile: 'renamed.txt',
		notes: [
			{
				id: 'same-note',
				body,
				createdAt: '2026-01-01T00:00:00.000Z',
				updatedAt: '2026-01-01T00:00:00.000Z',
				resolved: false
			}
		]
	});
	const folder = await scratchDirectory({
		'renamed.txt': 'Second text',
		'renamed.schrijver.json': JSON.stringify(sidecar('Second note'))
	});
	const pause = deferred();
	let reading = false;
	// Inject a delayed directory read after the picker has already completed.
	vi.stubGlobal('showDirectoryPicker', async () => ({
		values: async function* () {
			reading = true;
			await pause.promise;
			yield await folder.getFileHandle('renamed.txt');
			yield await folder.getFileHandle('renamed.schrijver.json');
		},
		getFileHandle: (name: string) => folder.getFileHandle(name)
	}));
	await render(WriterWorkspace);
	await importFiles('First text', sidecar('First note'));
	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	await fileAction(/^Open /);
	await expect.poll(() => reading).toBe(true);
	await page.getByRole('button', { name: 'Delete manuscript note' }).click();
	const confirmation = page.getByRole('dialog', { name: 'Delete manuscript note', exact: true });
	await expect.element(confirmation).toBeVisible();
	pause.resolve();
	await expect.element(editorBox()).toHaveTextContent('Second text');
	await expect.element(confirmation).not.toBeInTheDocument();
	const notesToggle = page.getByRole('button', { name: 'Notes', exact: true });
	if (notesToggle.element().getAttribute('aria-pressed') !== 'true') {
		await notesToggle.click();
	}
	await expect
		.element(page.getByRole('textbox', { name: 'Manuscript note', exact: true }))
		.toHaveTextContent('Second note');
	// A fresh confirmation still works; the replaced request cannot consume its answer.
	await page.getByRole('button', { name: 'Delete manuscript note' }).click();
	await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect
		.element(page.getByRole('textbox', { name: 'Manuscript note', exact: true }))
		.toHaveTextContent('Second note');
});

test('unmount settles a note confirmation and remount restores the final retained note', async () => {
	const component = await render(WriterWorkspace);
	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	await page.getByRole('button', { name: 'Add manuscript note' }).click();
	await userEvent.type(
		page.getByRole('textbox', { name: 'Manuscript note', exact: true }),
		'Retained note'
	);
	await page.getByRole('button', { name: 'Delete manuscript note' }).click();
	await expect
		.element(page.getByRole('dialog', { name: 'Delete manuscript note', exact: true }))
		.toBeVisible();
	await component.unmount();
	expect(recoveryText()).toContain('Retained note');
	await render(WriterWorkspace);
	await expect
		.element(page.getByRole('dialog', { name: 'Delete manuscript note', exact: true }))
		.not.toBeInTheDocument();
	await expect
		.element(page.getByRole('textbox', { name: 'Manuscript note', exact: true }))
		.toHaveTextContent('Retained note');
});

test('pending editor layout, annotation refresh and navigation frames are cancelled before unmount and remount', async () => {
	const component = await render(WriterWorkspace);
	await importFiles('# Heading\n\nPassage', {
		version: 1,
		projectId: 'frame-owner',
		markdownFile: 'renamed.txt',
		notes: [
			{
				id: 'frame-note',
				body: 'A note',
				createdAt: '2026-01-01T00:00:00.000Z',
				updatedAt: '2026-01-01T00:00:00.000Z',
				resolved: false
			}
		]
	});
	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	await page.getByRole('button', { name: 'Outline', exact: true }).click();
	await new Promise<void>((resolve) =>
		requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
	);
	const element = editorBox().element();
	const editor = element instanceof HTMLElement ? EditorView.findFromDOM(element) : null;
	if (!editor) {
		throw new Error('Missing manuscript editor');
	}
	const pending = new Map<number, FrameRequestCallback>();
	let nextFrame = 100_000;
	// Pause actual browser scheduling so the real adapters have pending work at teardown.
	const schedule = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
		const id = ++nextFrame;
		pending.set(id, callback);
		return id;
	});
	const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
		pending.delete(id);
	});
	editor.dispatch({ changes: { from: editor.state.doc.length, insert: ' latest' } });
	const heading = page.getByRole('button', { name: 'Heading: jump to heading' }).element();
	if (!(heading instanceof HTMLElement)) {
		throw new Error('Missing heading button');
	}
	heading.click();
	expect(pending.size).toBeGreaterThan(0);
	await component.unmount();
	expect(pending.size).toBe(0);
	expect(recoveryText()).toContain('Passage latest');
	schedule.mockRestore();
	cancel.mockRestore();
	await render(WriterWorkspace);
	await expect.poll(() => editorBox().element().textContent).toContain('Passage latest');
	await expect
		.element(page.getByRole('textbox', { name: 'Manuscript note', exact: true }))
		.toHaveTextContent('A note');
});

for (const exit of ['reader-close', 'unmount'] as const) {
	test(`reader link highlight timers and detached listeners are released on ${exit}`, async () => {
		const component = await render(WriterWorkspace);
		await importFiles('Text[^one]\n\n[^one]: Footnote body', {
			version: 1,
			projectId: 'reader-owner',
			markdownFile: 'renamed.txt',
			notes: []
		});
		await page.getByRole('button', { name: 'View', exact: true }).click();
		await page.getByRole('menuitemcheckbox', { name: /Reader mode/ }).click();
		await userEvent.keyboard('{Escape}');
		const reader = document.querySelector<HTMLElement>('[data-reader-mode]');
		const link = reader?.querySelector<HTMLAnchorElement>('a[data-footnote-ref]');
		const href = link?.getAttribute('href');
		const target = href ? reader?.querySelector<HTMLElement>(href) : null;
		if (!reader || !link || !target) {
			throw new Error('Missing rendered footnote');
		}
		const scroll = vi.spyOn(target, 'scrollIntoView');
		const originalTimer = globalThis.setTimeout.bind(globalThis);
		let highlightTimer: ReturnType<typeof setTimeout> | undefined;
		vi.spyOn(globalThis, 'setTimeout').mockImplementation((callback, delay, ...args) => {
			const id = originalTimer(callback, delay === 600 ? 60_000 : delay, ...args);
			if (delay === 600 && callback.name === 'clearHighlight') {
				highlightTimer = id;
			}
			return id;
		});
		const cancel = vi.spyOn(window, 'clearTimeout');
		link.click();
		expect(target.classList.contains('footnote-target-highlight')).toBe(true);
		expect(highlightTimer).toBeDefined();
		const pendingHighlight = highlightTimer;
		if (exit === 'reader-close') {
			await userEvent.keyboard('{Escape}');
		} else {
			await component.unmount();
		}
		expect(cancel).toHaveBeenCalledWith(pendingHighlight);
		expect(target.classList.contains('footnote-target-highlight')).toBe(false);
		link.click();
		expect(scroll).toHaveBeenCalledTimes(1);
	});
}

test('reader mode strips unsafe HTML from an opened manuscript and keeps footnotes', async () => {
	const probe = window as { schrijverProbe?: string };
	delete probe.schrijverProbe;
	await render(WriterWorkspace);
	await importFiles(
		[
			'Text[^one] <img src="data:," onerror="window.schrijverProbe = \'img\'"> [bad](javascript:void(0))',
			'',
			'<script>window.schrijverProbe = "script"</script>',
			'',
			'- [x] Done',
			'',
			'[^one]: Footnote body'
		].join('\n'),
		{ version: 1, projectId: 'reader-unsafe', markdownFile: 'unsafe.md', notes: [] }
	);
	await page.getByRole('button', { name: 'View', exact: true }).click();
	await page.getByRole('menuitemcheckbox', { name: /Reader mode/ }).click();
	await userEvent.keyboard('{Escape}');
	const article = document.querySelector<HTMLElement>('[data-reader-mode] article');
	await expect.poll(() => article?.querySelector('a[data-footnote-ref]')).not.toBeNull();
	if (!article) {
		throw new Error('Missing reader article');
	}

	expect(article.querySelector('script')).toBeNull();
	expect(article.querySelector('[onerror]')).toBeNull();
	expect(article.querySelector('a[href^="javascript:"]')).toBeNull();
	expect(article.querySelector('input[type="checkbox"][checked]')).not.toBeNull();
	expect(article.querySelector('#footnote-one')).not.toBeNull();
	await new Promise((resolve) => requestAnimationFrame(resolve));
	expect(probe.schrijverProbe).toBeUndefined();

	const reference = article.querySelector<HTMLElement>('a[data-footnote-ref]');
	if (!reference) {
		throw new Error('Missing footnote reference');
	}
	await userEvent.hover(reference);
	const popover = page.getByRole('tooltip');
	await expect.element(popover).toHaveTextContent('Footnote body');
	expect(popover.element().querySelector('[data-footnote-backref]')).toBeNull();
	expect(reference.getAttribute('aria-describedby')).toBe(popover.element().id);

	await userEvent.keyboard('{Escape}');
	await expect.element(popover).not.toBeInTheDocument();
	expect(reference.getAttribute('aria-describedby')).toBeNull();
	expect(document.querySelector('[data-reader-mode]')).not.toBeNull();

	reference.focus();
	await expect.element(popover).toHaveTextContent('Footnote body');
	expect(reference.getAttribute('aria-describedby')).toBe(popover.element().id);
});

for (const width of [1280, 360]) {
	test(`quiet filename stays centered above the toolbar through rails, zoom, focus and reader mode at ${width}px`, async () => {
		await page.viewport(width, 800);
		await render(WriterWorkspace);
		const name =
			'A very long manuscript filename that still leaves the unsaved warning readable.md';
		await page
			.getByLabelText('Open files', { exact: true })
			.upload(new File(['# Heading\n\nA quiet draft.'], name));
		await expect.poll(() => saveStatus().element().textContent).toBe('');
		await expect.poll(() => page.getByTestId('file-status').element().textContent).toBe('');
		const header = page.getByLabelText('Manuscript header');
		const cleanFilename = header.element().querySelector('[title]')?.getBoundingClientRect();
		if (!cleanFilename) {
			throw new Error('Missing filename');
		}
		expect(Math.abs((cleanFilename.left + cleanFilename.right) / 2 - width / 2)).toBeLessThan(1);
		const geometry = () => ({
			height: header.element().getBoundingClientRect().height,
			top: document.getElementById('writing-surface')?.getBoundingClientRect().top
		});
		const before = geometry();
		await userEvent.type(editorBox(), ' More');
		await expect.element(saveStatus()).toHaveTextContent('Unsaved');
		expect(header.element().textContent).toContain('·');
		await expect.element(editorBox()).toHaveFocus();
		expect(geometry()).toEqual(before);
		expect(header.element().querySelector('[title]')?.getAttribute('title')).toBe(
			name.slice(0, -3)
		);
		const assertAlignment = async () => {
			const group = header.element().firstElementChild;
			if (!group) {
				throw new Error('Missing filename line');
			}
			const rect = group.getBoundingClientRect();
			expect(Math.abs((rect.left + rect.right) / 2 - width / 2)).toBeLessThan(1);
			expect(header.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
				page.getByLabelText('Writing controls').element().getBoundingClientRect().top
			);

			const warning = saveStatus().element().getBoundingClientRect();
			expect(warning.right).toBeLessThanOrEqual(width);
			expect(header.element().getBoundingClientRect().height).toBe(24);
			expect(getComputedStyle(header.element()).borderBottomWidth).toBe('1px');
			expect(getComputedStyle(header.element()).animationName).toBe('none');
			expect(getComputedStyle(saveStatus().element()).fontWeight).toBe('400');
		};
		await assertAlignment();
		await page.getByRole('button', { name: 'Notes', exact: true }).click();
		await assertAlignment();
		await page.getByRole('button', { name: 'Outline', exact: true }).click();
		await assertAlignment();
		if (width < 1024) {
			await page.getByRole('button', { name: 'Notes', exact: true }).click();
			await page.getByRole('button', { name: 'Outline', exact: true }).click();
		}
		await editorBox().click();
		await userEvent.keyboard(
			navigator.platform.includes('Mac') ? '{Meta>}={/Meta}' : '{Control>}={/Control}'
		);
		await assertAlignment();
		await page.getByRole('button', { name: 'Focus', exact: true }).click();
		await page.getByRole('menuitemradio', { name: 'Sentence', exact: true }).click();
		await userEvent.keyboard('{Escape}');
		await assertAlignment();
		await editorBox().click();
		await userEvent.keyboard('{End}!');
		await expect.element(editorBox()).toHaveFocus();
		await page.getByRole('button', { name: 'View', exact: true }).click();
		await page.getByRole('menuitemcheckbox', { name: /Reader mode/ }).click();
		await userEvent.keyboard('{Escape}');
		await assertAlignment();
	});
}

test('the reader mode shortcut moves focus to the reader and back to the editor', async () => {
	await render(WriterWorkspace);
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await userEvent.type(editor, 'Some text');
	await userEvent.keyboard(readerModeKeys);
	await expect
		.poll(() => document.activeElement === document.querySelector('[data-reader-mode]'))
		.toBe(true);
	await userEvent.keyboard(readerModeKeys);
	await expect.element(editor).toHaveFocus();
});

test('deleting a note returns focus to the editor', async () => {
	await render(WriterWorkspace);
	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	await page.getByRole('button', { name: 'Add manuscript note' }).click();
	await page.getByRole('button', { name: 'Delete manuscript note' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
	await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
	await expect.element(page.getByRole('textbox', { name: 'Markdown manuscript' })).toHaveFocus();
});
