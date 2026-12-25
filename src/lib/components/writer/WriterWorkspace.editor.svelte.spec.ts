import { EditorSelection, EditorState, StateEffect } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { SearchQuery } from '@codemirror/search';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { page, userEvent } from 'vite-plus/test/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import { analyzeStyle, analyzeSyntax } from './writer-editor-tools';
import WriterWorkspace from './WriterWorkspace.svelte';
import '../../../routes/layout.css';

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
vi.mock('./writer-editor-tools', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./writer-editor-tools')>();
	return {
		...actual,
		analyzeSyntax: vi.fn(actual.analyzeSyntax),
		analyzeStyle: vi.fn(actual.analyzeStyle)
	};
});

beforeEach(async () => {
	vi.resetAllMocks();
	await page.viewport(1280, 800);
	scratch.key = `schrijver-ticket05-${crypto.randomUUID()}`;
	vi.stubGlobal('showDirectoryPicker', undefined);
});
afterEach(() => {
	cleanup();
	localStorage.removeItem(scratch.key);
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

const editorBox = () => page.getByRole('textbox', { name: 'Markdown manuscript' });
const clipboardStatus = () => page.getByTestId('clipboard-status');
const modifier = navigator.platform.includes('Mac') ? 'Meta' : 'Control';
const shortcut = (key: string) => `{${modifier}>}${key}{/${modifier}}`;

function editorView(element: HTMLElement | SVGElement = editorBox().element()): EditorView {
	if (!(element instanceof HTMLElement)) {
		throw new Error('Expected an HTML editor');
	}
	const view = EditorView.findFromDOM(element);
	if (!view) {
		throw new Error('Missing live CodeMirror editor');
	}
	return view;
}
function deferred<T>() {
	let resolve: (value: T) => void = () => {};
	let reject: (reason: Error) => void = () => {};
	const promise = new Promise<T>((complete, fail) => {
		resolve = complete;
		reject = fail;
	});
	return { promise, resolve, reject };
}
function injectedClipboard() {
	// Clipboard permissions, failures and delays are injected; editor/menu dispatch is real.
	const clipboard = Object.assign(new EventTarget(), {
		read: vi.fn(async () => []),
		write: vi.fn(async () => {}),
		readText: vi.fn(async () => ''),
		writeText: vi.fn(async (_text: string) => {})
	}) satisfies Clipboard;
	vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue(clipboard);
	return clipboard;
}
async function editAction(name: 'Cut' | 'Copy' | 'Paste'): Promise<void> {
	await page.getByRole('button', { name: 'Edit', exact: true }).click();
	const item = page.getByRole('menuitem', { name: new RegExp(`^${name}`) });
	await expect
		.poll(() => {
			const rect = item.element().getBoundingClientRect();
			return rect.left >= 0 && rect.right <= window.innerWidth;
		})
		.toBe(true);
	await item.click();
}
async function newManuscript(): Promise<void> {
	await page.getByRole('button', { name: 'File', exact: true }).click();
	await page.getByRole('menuitem', { name: /^New manuscript/ }).click();
	await page
		.getByRole('dialog', { name: 'Unsaved changes' })
		.getByRole('button', { name: 'Discard', exact: true })
		.click();
	await expect.poll(() => page.getByTestId('save-status').element().textContent).toBe('');
}
async function readerMode(): Promise<void> {
	await page.getByRole('button', { name: 'View', exact: true }).click();
	await page.getByRole('menuitemcheckbox', { name: /Reader mode/ }).click();
	await userEvent.keyboard('{Escape}');
	await expect.element(page.getByRole('article')).toBeVisible();
}
const TOOL_NAMES = { Syntax: 'Syntax highlighting', Style: 'Style checks' } as const;
async function expectToolLoading(tool: 'Syntax' | 'Style'): Promise<void> {
	const status = page.getByTestId(`${tool.toLowerCase()}-status`);
	await expect.element(status).toHaveTextContent(`Loading ${TOOL_NAMES[tool].toLowerCase()}…`);
	expect(status.element().classList.contains('sr-only')).toBe(true);
}

async function expectToolFailure(tool: 'Syntax' | 'Style'): Promise<void> {
	await expect
		.poll(() => page.getByTestId(`${tool.toLowerCase()}-status`).element().textContent, {
			timeout: 3000
		})
		.toContain(`${TOOL_NAMES[tool]} failed. `);
	await expect
		.element(page.getByRole('button', { name: `Retry ${tool.toLowerCase()}`, exact: true }))
		.toBeVisible();
}

async function expectToolReady(tool: 'Syntax' | 'Style'): Promise<void> {
	const status = page.getByTestId(`${tool.toLowerCase()}-status`);
	await expect
		.element(status)
		.toHaveTextContent(`${TOOL_NAMES[tool]} ${tool === 'Syntax' ? 'is' : 'are'} ready.`);
	expect(status.element().classList.contains('sr-only')).toBe(true);
	expect(page.getByRole('button', { name: tool, exact: true }).element().textContent?.trim()).toBe(
		tool
	);
}

const TOOL_ROWS = { Syntax: 'Show syntax', Style: 'Show style checks' } as const;

function toolRow(tool: 'Syntax' | 'Style') {
	return page.getByRole('menuitemcheckbox', { name: TOOL_ROWS[tool], exact: true });
}

async function toggleTool(tool: 'Syntax' | 'Style', enabled = true): Promise<void> {
	await page.getByRole('button', { name: tool, exact: true }).click();
	await expect.element(toolRow(tool)).toHaveAttribute('aria-checked', String(!enabled));
	await toolRow(tool).click();
	await userEvent.keyboard('{Escape}');
}
async function settleBrowser(): Promise<void> {
	await new Promise<void>((resolve) =>
		requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
	);
}

test('injected failed Cut keeps text; failed Paste is distinct from an empty clipboard', async () => {
	const clipboard = injectedClipboard();
	clipboard.writeText.mockRejectedValueOnce(new Error('Injected copy denial'));
	clipboard.readText
		.mockRejectedValueOnce(new Error('Injected paste denial'))
		.mockResolvedValueOnce('');
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'Keep this draft');
	await userEvent.keyboard(shortcut('a'));
	await editAction('Cut');
	await expect.element(clipboardStatus()).toHaveTextContent('Cut failed. Injected copy denial.');
	expect(clipboardStatus().element().closest('button')?.getAttribute('aria-label')).toBe('Edit');
	expect(page.getByLabelText('Manuscript header').element().textContent).not.toContain('failed');
	await page.getByRole('button', { name: 'Edit', exact: true }).click();
	await expect
		.element(page.getByRole('menu').getByText('Cut failed. Injected copy denial.', { exact: true }))
		.toBeVisible();
	await userEvent.keyboard('{Escape}');
	await expect.element(editorBox()).toHaveTextContent('Keep this draft');
	expect(clipboard.writeText).toHaveBeenCalledWith('Keep this draft');
	await editAction('Paste');
	await expect.element(clipboardStatus()).toHaveTextContent('Paste failed. Injected paste denial.');
	await expect.element(editorBox()).toHaveTextContent('Keep this draft');
	await editAction('Paste');
	await expect.element(clipboardStatus()).toHaveTextContent('Clipboard is empty.');
	await expect.element(editorBox()).toHaveTextContent('Keep this draft');
});

test('injected successful copy never lets stale Cut delete after selection or revision changes', async () => {
	const clipboard = injectedClipboard();
	const selectionPause = deferred<void>();
	const revisionPause = deferred<void>();
	clipboard.writeText
		.mockImplementationOnce(() => selectionPause.promise)
		.mockImplementationOnce(() => revisionPause.promise);
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'Keep this draft');
	const view = editorView();
	view.dispatch({ selection: EditorSelection.range(0, 4) });
	await editAction('Cut');
	await expect.poll(() => clipboard.writeText.mock.calls.length).toBe(1);
	view.dispatch({ selection: EditorSelection.cursor(6) });
	const focus = vi.spyOn(view, 'focus');
	selectionPause.resolve();
	await expect
		.element(clipboardStatus())
		.toHaveTextContent(
			'Your earlier selection was copied, but Schrijver did not delete it because the text, selection or editing mode changed.'
		);
	await expect.element(editorBox()).toHaveTextContent('Keep this draft');
	expect(focus).not.toHaveBeenCalled();

	view.dispatch({ selection: EditorSelection.range(1, 3) });
	await editAction('Cut');
	await expect.poll(() => clipboard.writeText.mock.calls.length).toBe(2);
	view.dispatch({ changes: { from: view.state.doc.length, insert: '!' } });
	focus.mockClear();
	revisionPause.resolve();
	await expect
		.element(clipboardStatus())
		.toHaveTextContent(
			'Your earlier selection was copied, but Schrijver did not delete it because the text, selection or editing mode changed.'
		);
	await expect.element(editorBox()).toHaveTextContent('Keep this draft!');
	expect(clipboard.writeText).toHaveBeenNthCalledWith(2, 'ee');
	expect(focus).not.toHaveBeenCalled();
});

for (const change of ['selection', 'permission', 'replacement', 'closed'] as const) {
	test(`injected delayed Paste cannot mutate or focus after ${change} changes`, async () => {
		const clipboard = injectedClipboard();
		const pause = deferred<string>();
		clipboard.readText.mockImplementationOnce(() => pause.promise);
		const component = await render(WriterWorkspace);
		await userEvent.type(editorBox(), 'Original draft');
		const view = editorView();
		view.dispatch({ selection: EditorSelection.cursor(0) });
		await editAction('Paste');
		await expect.poll(() => clipboard.readText.mock.calls.length).toBe(1);
		if (change === 'selection') {
			view.dispatch({ selection: EditorSelection.cursor(3) });
		} else if (change === 'permission') {
			await readerMode();
		} else if (change === 'replacement') {
			await newManuscript();
		} else {
			await component.unmount();
		}
		const focus = vi.spyOn(view, 'focus');
		pause.resolve('Injected late paste');
		await settleBrowser();
		expect(focus).not.toHaveBeenCalled();
		if (change === 'closed') {
			await expect.element(editorBox()).not.toBeInTheDocument();
		} else if (change === 'replacement') {
			expect(editorView().state.doc.toString()).toBe('');
			await expect.poll(() => clipboardStatus().element().textContent).toBe('');
		} else {
			expect(view.state.doc.toString()).toBe('Original draft');
			await expect
				.element(clipboardStatus())
				.toHaveTextContent(
					'Paste was cancelled because the text, selection or editing mode changed.'
				);
		}
	});
}

test('injected delayed Copy still copies captured text in reader mode without focusing the hidden editor', async () => {
	const clipboard = injectedClipboard();
	const pause = deferred<void>();
	clipboard.writeText.mockImplementationOnce(() => pause.promise);
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'Copy this draft');
	await userEvent.keyboard(shortcut('a'));
	const view = editorView();
	await editAction('Copy');
	await expect.poll(() => clipboard.writeText.mock.calls.length).toBe(1);
	await readerMode();
	const focus = vi.spyOn(view, 'focus');
	pause.resolve();
	await expect.element(clipboardStatus()).toHaveTextContent('Copied.');
	expect(clipboard.writeText).toHaveBeenCalledWith('Copy this draft');
	expect(view.state.doc.toString()).toBe('Copy this draft');
	expect(focus).not.toHaveBeenCalled();
});

test('actual workspace and note editor share formatting commands and retain keyboard and toolbar focus', async () => {
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'Main');
	await userEvent.keyboard(shortcut('a'));
	await userEvent.keyboard(shortcut('b'));
	await expect.element(editorBox()).toHaveTextContent('**Main**');
	await expect.element(editorBox()).toHaveFocus();
	await page.getByRole('button', { name: 'Italic', exact: true }).click();
	await expect.element(editorBox()).toHaveTextContent('*Main*');
	await expect.element(editorBox()).toHaveFocus();
	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	await page.getByRole('button', { name: 'Add manuscript note' }).click();
	const note = page.getByRole('textbox', { name: 'Manuscript note', exact: true });
	await expect.element(note).toHaveFocus();
	await userEvent.type(note, 'Note');
	await userEvent.keyboard(shortcut('a'));
	await userEvent.keyboard(shortcut('b'));
	await expect.element(note).toHaveTextContent('**Note**');
	await expect.element(note).toHaveFocus();
	await userEvent.keyboard(`{${modifier}>}{Alt>}2{/Alt}{/${modifier}}`);
	await expect.element(note).toHaveTextContent('## **Note**');
	await expect.element(note).toHaveFocus();
	await userEvent.keyboard('{Escape}');
	await expect.element(editorBox()).toHaveFocus();
	await expect.poll(() => localStorage.getItem(scratch.key)).toContain('"body":"## **Note**"');
});

test('simulated composition uses actual Hemingway dispatch while append, selection, deletion and undo rules remain synchronous', async () => {
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'Draft');
	await page.getByRole('button', { name: 'Hemingway', exact: true }).click();
	const view = editorView();
	view.dispatch({ changes: { from: 5, insert: 'x' }, userEvent: 'input.type' });
	// This simulates CodeMirror's composition transaction; it does not claim a native IME session.
	view.dispatch({ changes: { from: 5, to: 6, insert: '文' }, userEvent: 'input.type.compose' });
	expect(view.state.doc.toString()).toBe('Draft文');
	expect(view.state.selection.main.head).toBe(6);
	view.dispatch({ changes: { from: 5, to: 6, insert: 'X' }, userEvent: 'input.type' });
	view.dispatch({ changes: { from: 0, to: 1 }, userEvent: 'delete.backward' });
	view.dispatch({ selection: EditorSelection.range(0, 3) });
	expect(view.state.doc.toString()).toBe('Draft文');
	expect(view.state.selection.ranges).toHaveLength(1);
	expect(view.state.selection.main.head).toBe(6);
	await editorBox().click();
	await userEvent.keyboard(shortcut('z'));
	await userEvent.keyboard(`{${modifier}>}{Shift>}z{/Shift}{/${modifier}}`);
	expect(view.state.doc.toString()).toBe('Draft文');
	expect(view.state.selection.main.head).toBe(6);
});

test('optional tools remain off until enabled and actual lazy analyzers produce ready results', async () => {
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'The writer quickly wrote a very good sentence.');
	expect(analyzeSyntax).not.toHaveBeenCalled();
	expect(analyzeStyle).not.toHaveBeenCalled();
	await expect.element(page.getByText(/syntax highlighting/i)).not.toBeInTheDocument();
	await toggleTool('Syntax');
	await expectToolReady('Syntax');
	await expect.poll(() => document.querySelectorAll('.cm-pos').length).toBeGreaterThan(0);
	await toggleTool('Style');
	await expectToolReady('Style');
	await expect.poll(() => document.querySelectorAll('.cm-lintRange').length).toBeGreaterThan(0);
});

for (const tool of ['Syntax', 'Style'] as const) {
	test(`injected transient ${tool} failure retries quietly and restores real analysis`, async () => {
		const analyze = tool === 'Syntax' ? vi.mocked(analyzeSyntax) : vi.mocked(analyzeStyle);
		analyze.mockRejectedValueOnce(new Error('Injected transient analysis failure'));
		await render(WriterWorkspace);
		await userEvent.type(editorBox(), 'The writer quickly wrote a very good sentence.');
		const retry = page.getByRole('button', { name: `Retry ${tool.toLowerCase()}`, exact: true });
		let exposedRetry = false;
		const observer = new MutationObserver(() => {
			exposedRetry ||=
				document.querySelector(`[aria-label="Retry ${tool.toLowerCase()}"]`) !== null;
		});
		observer.observe(document.body, { childList: true, subtree: true });
		try {
			await toggleTool(tool);
			await expectToolReady(tool);
			expect(analyze).toHaveBeenCalledTimes(2);
			expect(exposedRetry).toBe(false);
			await expect.element(retry).not.toBeInTheDocument();
			await expect
				.poll(
					() => document.querySelectorAll(tool === 'Syntax' ? '.cm-pos' : '.cm-lintRange').length
				)
				.toBeGreaterThan(0);
		} finally {
			observer.disconnect();
		}
	});
}

for (const tool of ['Syntax', 'Style'] as const) {
	test(`the ${tool} menu opens with a "${TOOL_ROWS[tool]}" checkbox row that turns the tool on and off`, async () => {
		await render(WriterWorkspace);
		await userEvent.type(editorBox(), 'The writer quickly wrote a very good sentence.');
		const marks = () =>
			document.querySelectorAll(tool === 'Syntax' ? '.cm-pos' : '.cm-lintRange').length;
		const part = page.getByRole('menuitemcheckbox', {
			name: tool === 'Syntax' ? 'Adjectives' : 'Weasel words',
			exact: true
		});
		await page.getByRole('button', { name: tool, exact: true }).click();
		const menu = page.getByRole('menu');
		expect(menu.getByRole('menuitemcheckbox').elements()[0]).toBe(toolRow(tool).element());
		for (const old of ['Hide syntax', 'Enable style checks', 'Disable style checks']) {
			expect(menu.getByText(old).query(), old).toBeNull();
		}
		await expect.element(toolRow(tool)).toHaveAttribute('aria-checked', 'false');
		await expect.element(part).toHaveAttribute('aria-disabled', 'true');

		await toolRow(tool).click();
		await expectToolReady(tool);
		await expect.element(toolRow(tool)).toHaveAttribute('aria-checked', 'true');
		await expect.element(part).not.toHaveAttribute('aria-disabled', 'true');
		await expect.poll(marks).toBeGreaterThan(0);

		// The keyboard turns it off again, and the menu stays open.
		toolRow(tool).element().focus();
		await userEvent.keyboard(' ');
		await expect.element(toolRow(tool)).toHaveAttribute('aria-checked', 'false');
		await expect.element(part).toHaveAttribute('aria-disabled', 'true');
		await expect.poll(marks).toBe(0);
	});

	test(`injected persistent ${tool} failure replaces settings with a red retry control`, async () => {
		const analyze = tool === 'Syntax' ? vi.mocked(analyzeSyntax) : vi.mocked(analyzeStyle);
		analyze
			.mockRejectedValueOnce(new Error('Injected analysis failure'))
			.mockRejectedValueOnce(new Error('Injected repeated analysis failure'));
		await render(WriterWorkspace);
		await userEvent.type(editorBox(), 'A very good draft.');
		await page.getByRole('button', { name: 'Focus', exact: true }).click();
		await page.getByRole('menuitemradio', { name: 'Sentence', exact: true }).click();
		await userEvent.keyboard('{Escape}');
		await toggleTool(tool);
		await expectToolFailure(tool);
		expect(getComputedStyle(page.getByLabelText('Writing controls').element()).opacity).toBe('1');
		expect(
			page
				.getByRole('button', { name: `Retry ${tool.toLowerCase()}`, exact: true })
				.element()
				.getAttribute('aria-describedby')
		).toBe(`writer-${tool.toLowerCase()}-status`);
		expect(
			page
				.getByRole('button', { name: `Retry ${tool.toLowerCase()}`, exact: true })
				.element()
				.closest(`[aria-label="${tool} controls"]`)
		).not.toBeNull();
		const retry = page.getByRole('button', { name: `Retry ${tool.toLowerCase()}`, exact: true });
		const control = page.getByRole('button', { name: tool, exact: true });
		expect(retry.element().textContent?.trim()).toBe(tool);
		expect(retry.element().querySelector('svg')).not.toBeNull();
		await expect.element(control).not.toBeInTheDocument();
		await expect.poll(() => getComputedStyle(retry.element()).color).toBe('rgb(166, 56, 75)');
		expect(page.getByTestId(`${tool.toLowerCase()}-status`).element().textContent).toContain(
			'Injected repeated analysis failure'
		);
		await userEvent.type(editorBox(), ' More writing.');
		// Longer than the editor's 900ms quiet period: failed state is not an automatic retry loop.
		await new Promise((resolve) => setTimeout(resolve, 1000));
		expect(analyze).toHaveBeenCalledTimes(2);
		await expectToolFailure(tool);
		if (tool === 'Syntax') {
			retry.element().focus();
			await userEvent.keyboard('{Enter}');
		} else {
			await retry.click();
		}
		await expectToolReady(tool);
		await expect.element(control).toHaveFocus();
		await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
		expect(analyze).toHaveBeenCalledTimes(3);
		expect(analyze.mock.calls[2]?.[0]).toBe('A very good draft. More writing.');
		await expect.element(retry).not.toBeInTheDocument();
		expect(control.element().querySelector('svg')).not.toBeNull();
		await expect.poll(() => getComputedStyle(control.element()).color).toBe('rgb(253, 253, 251)');
		analyze
			.mockRejectedValueOnce(new Error('Injected later failure'))
			.mockRejectedValueOnce(new Error('Injected repeated later failure'));
		await userEvent.type(editorBox(), ' Updated.');
		await control.click();
		const menu = page.getByRole('menu');
		await expect.element(menu).toBeVisible();
		await userEvent.keyboard('{ArrowDown}');
		expect(menu.element().contains(document.activeElement)).toBe(true);
		await expectToolFailure(tool);
		await expect.element(retry).toHaveFocus();
		await userEvent.keyboard('{Enter}');
		await expectToolReady(tool);
		await expect.element(control).toHaveFocus();
		await control.click();
		await expect.element(page.getByRole('menu')).toBeVisible();
		await userEvent.keyboard('{Escape}');
		analyze
			.mockRejectedValueOnce(new Error('Injected failure before replacement'))
			.mockRejectedValueOnce(new Error('Injected repeated failure before replacement'));
		await userEvent.type(editorBox(), ' Final.');
		await control.click();
		await expect.element(page.getByRole('menu')).toBeVisible();
		await expectToolFailure(tool);
		await newManuscript();
		await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
		expect(editorView().state.doc.length).toBe(0);
	});
}

for (const change of ['settings', 'disabled', 'text', 'replacement', 'closed'] as const) {
	test(`injected obsolete syntax failure is ignored after ${change} changes`, async () => {
		const pause = deferred<Awaited<ReturnType<typeof analyzeSyntax>>>();
		vi.mocked(analyzeSyntax)
			.mockImplementationOnce(() => pause.promise)
			.mockResolvedValue([]);
		const component = await render(WriterWorkspace);
		await userEvent.type(editorBox(), 'An initial draft.');
		await toggleTool('Syntax');
		await expect.poll(() => vi.mocked(analyzeSyntax).mock.calls.length).toBe(1);
		await expectToolLoading('Syntax');
		if (change === 'settings') {
			await page.getByRole('button', { name: 'Syntax', exact: true }).click();
			await page.getByRole('menuitemcheckbox', { name: 'Nouns', exact: true }).click();
			await userEvent.keyboard('{Escape}');
		} else if (change === 'disabled') {
			await toggleTool('Syntax', false);
		} else if (change === 'text') {
			await userEvent.type(editorBox(), ' New text.');
		} else if (change === 'replacement') {
			await newManuscript();
		} else {
			await component.unmount();
		}
		if (change !== 'disabled' && change !== 'closed') {
			await expectToolReady('Syntax');
		}
		pause.reject(new Error('Injected obsolete syntax analysis failure'));
		await settleBrowser();
		await expect
			.element(page.getByRole('button', { name: 'Retry syntax', exact: true }))
			.not.toBeInTheDocument();
		if (change === 'disabled' || change === 'closed') {
			await expect.element(page.getByText(/syntax highlighting/i)).not.toBeInTheDocument();
		} else {
			await expectToolReady('Syntax');
		}
	});
}

test('a pending automatic retry is cancelled when its workspace closes', async () => {
	vi.mocked(analyzeStyle).mockRejectedValue(new Error('Injected persistent analysis failure'));
	const component = await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'A draft.');
	await toggleTool('Style');
	await expect.poll(() => vi.mocked(analyzeStyle).mock.calls.length).toBe(1);
	await settleBrowser();
	await component.unmount();
	await new Promise((resolve) => setTimeout(resolve, 400));
	expect(analyzeStyle).toHaveBeenCalledTimes(1);
});

test('injected confirmed Cut/Paste dispatch once and Copy remains available for a read-only manuscript', async () => {
	const clipboard = injectedClipboard();
	clipboard.readText.mockResolvedValue('Replacement');
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'Original');
	const view = editorView();
	view.dispatch({ selection: EditorSelection.range(0, 8) });
	await editAction('Cut');
	await expect.element(clipboardStatus()).toHaveTextContent('Cut.');
	expect(view.state.doc.toString()).toBe('');
	expect(clipboard.writeText).toHaveBeenCalledWith('Original');
	await expect.element(editorBox()).toHaveFocus();
	await editAction('Paste');
	await expect.element(clipboardStatus()).toHaveTextContent('Pasted.');
	expect(view.state.doc.toString()).toBe('Replacement');
	await expect.element(editorBox()).toHaveFocus();
	view.dispatch({
		selection: EditorSelection.range(0, 11),
		effects: StateEffect.appendConfig.of(EditorState.readOnly.of(true))
	});
	await editAction('Copy');
	await expect.element(clipboardStatus()).toHaveTextContent('Copied.');
	expect(clipboard.writeText).toHaveBeenLastCalledWith('Replacement');
	await editAction('Cut');
	await expect
		.element(clipboardStatus())
		.toHaveTextContent('Cut is unavailable in this editing mode.');
	expect(clipboard.writeText).toHaveBeenCalledTimes(2);
	expect(view.state.doc.toString()).toBe('Replacement');
});

test('injected unavailable clipboard and synchronous read exceptions remain failures', async () => {
	const clipboard = injectedClipboard();
	clipboard.readText.mockImplementationOnce(() => {
		throw new DOMException('Injected synchronous denial', 'NotAllowedError');
	});
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'Kept');
	await editAction('Paste');
	await expect
		.element(clipboardStatus())
		.toHaveTextContent('Paste failed. The browser blocked access.');
	vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue(undefined as unknown as Clipboard);
	await editAction('Paste');
	await expect
		.element(clipboardStatus())
		.toHaveTextContent('Paste failed. Clipboard access is unavailable.');
	expect(editorView().state.doc.toString()).toBe('Kept');
});

test('injected obsolete successful syntax projection cannot render after disable', async () => {
	const pause = deferred<Awaited<ReturnType<typeof analyzeSyntax>>>();
	vi.mocked(analyzeSyntax).mockImplementationOnce(() => pause.promise);
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'Draft');
	await toggleTool('Syntax');
	await expectToolLoading('Syntax');
	await toggleTool('Syntax', false);
	pause.resolve([{ from: 0, to: 5, part: 'Noun' }]);
	await settleBrowser();
	expect(document.querySelectorAll('.cm-pos')).toHaveLength(0);
	await expect.element(page.getByText(/syntax highlighting/i)).not.toBeInTheDocument();
});

function expectAdjacentChevrons(): void {
	for (const label of ['File', 'Edit', 'View', 'Focus', 'Syntax', 'Style']) {
		const control = page.getByRole('button', { name: label, exact: true }).element();
		const text = Array.from(control.querySelectorAll('span')).find(
			(span) => span.childElementCount === 0 && span.textContent === label
		);
		const chevron = control.querySelector('svg');
		if (!text || !chevron) {
			throw new Error(`Missing ${label} label or chevron`);
		}
		const textRect = text.getBoundingClientRect();
		const chevronRect = chevron.getBoundingClientRect();
		const gap = chevronRect.left - textRect.right;
		expect(getComputedStyle(chevron).width).toBe('14px');
		expect(getComputedStyle(chevron).height).toBe('14px');
		expect(
			Math.abs((chevronRect.top + chevronRect.bottom - textRect.top - textRect.bottom) / 2)
		).toBeLessThan(1);
		expect(gap, `${label} chevron gap`).toBeGreaterThanOrEqual(0);
		expect(gap, `${label} chevron gap`).toBeLessThanOrEqual(7);
	}
}

/** The toolbar's `3xs` gap at each tested width: 4px at 360px, then fluid. At 850px
 * the token is 4.553px, which Chromium lays out on a 1/64px grid as 4.547px. */
const TOOL_GAP = { 360: 4, 850: 4.55, 1280: 5 } as const;

function expectCompactToolGaps(width: keyof typeof TOOL_GAP): void {
	const syntax = page
		.getByLabelText('Syntax controls', { exact: true })
		.element()
		.getBoundingClientRect();
	const style = page
		.getByLabelText('Style controls', { exact: true })
		.element()
		.getBoundingClientRect();
	const search = page
		.getByRole('button', { name: 'Find', exact: true })
		.element()
		.getBoundingClientRect();
	expect(style.left - syntax.right).toBeCloseTo(TOOL_GAP[width]);
	expect(search.left - style.right).toBeCloseTo(TOOL_GAP[width]);
}

for (const width of [1280, 850, 360] as const) {
	test(`injected tool loading/failure/retry keeps header and editor geometry fixed at ${width}px`, async () => {
		const pause = deferred<Awaited<ReturnType<typeof analyzeSyntax>>>();
		vi.mocked(analyzeSyntax)
			.mockImplementationOnce(() => pause.promise)
			.mockRejectedValueOnce(new Error('Injected repeated compact tool failure'))
			.mockResolvedValue([]);
		await page.viewport(width, 800);
		await render(WriterWorkspace);
		await userEvent.type(editorBox(), 'A draft.');
		const geometry = () => {
			const header = document.querySelector('[aria-label="Manuscript header"]');
			const surface = document.getElementById('writing-surface');
			if (!header || !surface) {
				throw new Error('Missing workspace layout');
			}
			const rect = header.getBoundingClientRect();
			return {
				headerHeight: rect.height,
				headerRight: rect.right,
				editorTop: surface.getBoundingClientRect().top,
				syntaxWidth: page
					.getByLabelText('Syntax controls', { exact: true })
					.element()
					.getBoundingClientRect().width,
				styleWidth: page
					.getByLabelText('Style controls', { exact: true })
					.element()
					.getBoundingClientRect().width
			};
		};
		const before = geometry();
		expectCompactToolGaps(width);
		expectAdjacentChevrons();
		await toggleTool('Syntax');
		await expectToolLoading('Syntax');
		expectAdjacentChevrons();
		expect(geometry()).toEqual(before);
		pause.reject(new Error('Injected compact tool failure'));
		await expect
			.element(page.getByRole('button', { name: 'Retry syntax', exact: true }))
			.toBeVisible();
		expect(geometry()).toEqual(before);
		expectCompactToolGaps(width);
		await page.getByRole('button', { name: 'Retry syntax', exact: true }).click();
		await expectToolReady('Syntax');
		expect(geometry()).toEqual(before);
		expect(before.headerRight).toBeLessThanOrEqual(width);
		expect(before.headerHeight).toBe(24);
		expectCompactToolGaps(width);
		expectAdjacentChevrons();
		const clipboard = injectedClipboard();
		clipboard.readText.mockRejectedValueOnce(new Error('Injected clipboard denial'));
		await editAction('Paste');
		await expect.poll(() => clipboard.readText.mock.calls.length).toBe(1);
		await expect
			.element(clipboardStatus())
			.toHaveTextContent('Paste failed. Injected clipboard denial.');
		expectAdjacentChevrons();
		expect(geometry()).toEqual(before);
	});
}

test('injected search-count failure is visible in the actual panel and recovers through invalid regex and normal counts', async () => {
	await render(WriterWorkspace);
	await userEvent.type(editorBox(), 'word other word');
	await page.getByRole('button', { name: 'Find', exact: true }).click();
	const find = page.getByRole('textbox', { name: 'Find', exact: true });
	await find.fill('word');
	await expect
		.element(page.getByLabelText('Match count', { exact: true }))
		.toHaveTextContent('0/2');
	const geometry = () => {
		const panel = document.querySelector('.cm-zed-search');
		const badge = document.querySelector('.cm-search-count-badge');
		const surface = document.getElementById('writing-surface');
		if (!panel || !badge || !surface) {
			throw new Error('Missing mounted search layout');
		}
		return {
			panelHeight: panel.getBoundingClientRect().height,
			badgeWidth: badge.getBoundingClientRect().width,
			editorTop: surface.getBoundingClientRect().top
		};
	};
	const before = geometry();
	// Inject only the counting boundary; stock CodeMirror is not expected to routinely throw.
	const cursor = vi.spyOn(SearchQuery.prototype, 'getCursor').mockImplementation(() => {
		throw new Error('Injected count cursor failure');
	});
	await find.fill('other');
	const unavailable = page.getByLabelText('Match count unavailable', { exact: true });
	await expect.element(unavailable).toHaveTextContent('—');
	await expect
		.element(unavailable)
		.toHaveAttribute('title', 'Match count unavailable. Injected count cursor failure.');
	await expect.element(find).toHaveFocus();
	expect(geometry()).toEqual(before);
	cursor.mockRestore();
	await page.getByRole('button', { name: 'Use regular expression', exact: true }).click();
	await find.fill('[');
	const count = page.getByLabelText('Match count', { exact: true });
	await expect
		.element(page.getByLabelText('Invalid regular expression', { exact: true }))
		.toHaveTextContent('Invalid');
	await expect.element(find).toHaveAttribute('aria-invalid', 'true');
	await expect.element(find).toHaveFocus();
	await find.fill('word');
	await expect.element(count).toHaveTextContent('0/2');
	await expect.element(find).toHaveAttribute('aria-invalid', 'false');
	await expect.element(count).not.toHaveAttribute('title');
	await page.getByRole('button', { name: 'Next match', exact: true }).click();
	await expect.element(count).toHaveTextContent('1/2');
	await find.fill('');
	await expect.element(count).toHaveTextContent('0/0');
});
