import { EditorView } from '@codemirror/view';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { page, userEvent } from 'vite-plus/test/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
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
beforeEach(async () => {
	await page.viewport(1280, 800);
	scratch.key = `schrijver-typewriter-${crypto.randomUUID()}`;
});
afterEach(() => {
	cleanup();
	localStorage.removeItem(scratch.key);
});

function editorView(): EditorView {
	const element = page.getByRole('textbox', { name: 'Markdown manuscript' }).element();
	const view = element instanceof HTMLElement ? EditorView.findFromDOM(element) : null;
	if (!view) {
		throw new Error('Missing live manuscript editor');
	}
	return view;
}

async function toggleTypewriter(): Promise<void> {
	await page.getByRole('button', { name: 'Focus', exact: true }).click();
	await page.getByRole('menuitemcheckbox', { name: 'Typewriter mode', exact: true }).click();
	await userEvent.keyboard('{Escape}');
}

function caretOffset(view: EditorView): number {
	const caret = view.coordsAtPos(view.state.selection.main.head);
	if (!caret) {
		throw new Error('Missing caret coordinates');
	}
	const viewport = view.scrollDOM.getBoundingClientRect();
	return (caret.top + caret.bottom - viewport.top - viewport.bottom) / 2;
}

async function settleBrowser(): Promise<void> {
	await new Promise<void>((resolve) =>
		requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
	);
}

async function expectCentered(view: EditorView): Promise<void> {
	await expect.poll(() => Math.abs(caretOffset(view))).toBeLessThan(2);
	await settleBrowser();
	expect(Math.abs(caretOffset(view))).toBeLessThan(2);
}

test('Enter keeps the new caret at the existing typewriter center', async () => {
	await render(WriterWorkspace);
	const view = editorView();
	const text = 'A centered paragraph.';
	view.dispatch({ changes: { from: 0, insert: text }, selection: { anchor: text.length } });
	await toggleTypewriter();
	view.focus();
	await expectCentered(view);
	await userEvent.keyboard('{Enter}');
	expect(view.state.doc.toString()).toBe(`${text}\n\n`);
	await expectCentered(view);
	for (let line = 0; line < 4; line += 1) {
		await userEvent.keyboard('{Enter}');
		await expectCentered(view);
	}
	await userEvent.keyboard('Next paragraph.');
	await expectCentered(view);
});

for (const position of ['start', 'middle', 'end'] as const) {
	test(`Enter centers the caret at the manuscript ${position}, including wrapped prose`, async () => {
		await render(WriterWorkspace);
		const view = editorView();
		const paragraph = 'A sentence that wraps across the writing viewport. '.repeat(10);
		const text = Array.from({ length: 12 }, () => paragraph).join('\n\n');
		const head =
			position === 'start' ? 0 : position === 'middle' ? paragraph.length + 30 : text.length;
		view.dispatch({ changes: { from: 0, insert: text }, selection: { anchor: head } });
		await toggleTypewriter();
		view.focus();
		await expectCentered(view);
		await userEvent.keyboard('{Enter}');
		expect(view.state.doc.toString()).toBe(`${text.slice(0, head)}\n\n${text.slice(head)}`);
		expect(view.state.selection.main.head).toBe(head + 2);
		await expectCentered(view);
	});
}

test('typewriter centering uses the current zoom and viewport after reflow', async () => {
	await render(WriterWorkspace);
	const view = editorView();
	const text = 'A paragraph that wraps at a narrow viewport. '.repeat(14);
	view.dispatch({ changes: { from: 0, insert: text }, selection: { anchor: text.length } });
	await toggleTypewriter();
	await expectCentered(view);
	for (const [width, height] of [
		[360, 640],
		[1280, 900]
	] as const) {
		await page.viewport(width, height);
		await page.getByRole('button', { name: 'View', exact: true }).click();
		await page.getByRole('menuitem', { name: /^Zoom in/ }).click();
		view.focus();
		await userEvent.keyboard('{ArrowLeft}{ArrowRight}');
		await expectCentered(view);
		await userEvent.keyboard('{Enter}');
		await expectCentered(view);
	}
});

test('manual scrolling and selections stay free; disabling typewriter restores ordinary Enter', async () => {
	await render(WriterWorkspace);
	const view = editorView();
	const paragraph = 'A paragraph in a longer manuscript.';
	const text = Array.from({ length: 30 }, () => paragraph).join('\n\n');
	const head = (paragraph.length + 2) * 15;
	view.dispatch({ changes: { from: 0, insert: text }, selection: { anchor: head } });
	await toggleTypewriter();
	view.focus();
	await expectCentered(view);
	view.scrollDOM.scrollTop -= 120;
	const manualTop = view.scrollDOM.scrollTop;
	await settleBrowser();
	expect(view.scrollDOM.scrollTop).toBe(manualTop);
	view.dispatch({ selection: { anchor: head, head: head + 10 } });
	await settleBrowser();
	expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe(
		'A paragrap'
	);
	expect(view.scrollDOM.scrollTop).toBe(manualTop);
	view.dispatch({ selection: { anchor: head } });
	await expectCentered(view);
	await toggleTypewriter();
	await settleBrowser();
	view.focus();
	const top = view.scrollDOM.scrollTop;
	const offset = caretOffset(view);
	await userEvent.keyboard('{Enter}');
	await settleBrowser();
	expect(view.scrollDOM.scrollTop).toBe(top);
	expect(caretOffset(view) - offset).toBeGreaterThan(view.defaultLineHeight);
	await expect.element(page.getByRole('textbox', { name: 'Markdown manuscript' })).toHaveFocus();
});

test('typewriter correction preserves synchronous Hemingway append and deletion rules', async () => {
	await render(WriterWorkspace);
	const view = editorView();
	await userEvent.type(page.getByRole('textbox', { name: 'Markdown manuscript' }), 'Keep this.');
	await toggleTypewriter();
	await page.getByRole('button', { name: 'Hemingway', exact: true }).click();
	view.focus();
	await userEvent.keyboard('{Enter}');
	expect(view.state.doc.toString()).toBe('Keep this.\n\n');
	await expectCentered(view);
	await userEvent.keyboard('{Backspace}');
	expect(view.state.doc.toString()).toBe('Keep this.\n\n');
	view.dispatch({ selection: { anchor: 0 } });
	expect(view.state.selection.main.head).toBe(view.state.doc.length);
	await expectCentered(view);
});
