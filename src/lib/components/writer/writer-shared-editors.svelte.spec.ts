import { closeSearchPanel, getSearchQuery, openSearchPanel, search } from '@codemirror/search';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { Result } from 'effect';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import { page, userEvent } from 'vite-plus/test/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import { addNote, createManuscript, setNoteResolved } from '#lib/writer-manuscript.js';
import WriterNoteEditor from './WriterNoteEditor.svelte';
import { createZedSearchPanel, openReplacePanel } from './writer-search-panel';
import '../../../routes/layout.css';

const editors: EditorView[] = [];
const hosts: HTMLElement[] = [];

afterEach(() => {
	cleanup();
	for (const editor of editors.splice(0)) {
		editor.destroy();
	}
	for (const host of hosts.splice(0)) {
		host.remove();
	}
	vi.restoreAllMocks();
});

function searchEditor(): EditorView {
	const parent = document.createElement('div');
	document.body.append(parent);
	hosts.push(parent);
	const editor = new EditorView({
		parent,
		state: EditorState.create({
			doc: 'word other word',
			extensions: [
				search({ top: true, createPanel: createZedSearchPanel }),
				keymap.of([{ key: 'Mod-h', run: openReplacePanel }]),
				EditorView.contentAttributes.of({ 'aria-label': 'Search test manuscript' })
			]
		})
	});
	editors.push(editor);
	return editor;
}

async function settleFrames(): Promise<void> {
	await new Promise<void>((resolve) =>
		requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
	);
}

test('Replace focuses synchronously and closing then reopening Find leaves the new panel focused', async () => {
	const editor = searchEditor();
	expect(openReplacePanel(editor)).toBe(true);
	const replace = editor.dom.querySelector('input[name="replace"]');
	expect(document.activeElement).toBe(replace);
	closeSearchPanel(editor);
	openSearchPanel(editor);
	const find = editor.dom.querySelector('input[name="search"]');
	await settleFrames();
	expect(document.activeElement).toBe(find);
	await userEvent.keyboard('{Escape}');
});

test('the actual Replace shortcut focuses a newly mounted and already open search panel', async () => {
	const editor = searchEditor();
	editor.focus();
	const modifier = navigator.platform.includes('Mac') ? 'Meta' : 'Control';
	await userEvent.keyboard(`{${modifier}>}h{/${modifier}}`);
	await expect.element(page.getByRole('textbox', { name: 'Replace', exact: true })).toHaveFocus();
	openSearchPanel(editor);
	editor.focus();
	await userEvent.keyboard(`{${modifier}>}h{/${modifier}}`);
	await expect.element(page.getByRole('textbox', { name: 'Replace', exact: true })).toHaveFocus();
});

for (const change of ['closed', 'destroyed'] as const) {
	test(`detached search controls cannot dispatch after the panel is ${change}`, () => {
		const editor = searchEditor();
		openReplacePanel(editor);
		const panel = editor.dom.querySelector('.cm-zed-search');
		const find = panel?.querySelector<HTMLInputElement>('input[name="search"]');
		if (!panel || !find) {
			throw new Error('Missing mounted search panel');
		}
		if (change === 'closed') {
			closeSearchPanel(editor);
			openSearchPanel(editor);
		} else {
			editors.splice(editors.indexOf(editor), 1);
			editor.destroy();
		}
		const dispatch = vi.spyOn(editor, 'dispatch');
		find.value = 'obsolete';
		find.dispatchEvent(new Event('input', { bubbles: true }));
		for (const button of panel.querySelectorAll('button')) {
			button.click();
		}
		find.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		expect(dispatch).not.toHaveBeenCalled();
		expect(getSearchQuery(editor.state).search).toBe('');
		if (change === 'closed') {
			const liveFind = editor.dom.querySelector<HTMLInputElement>('input[name="search"]');
			if (!liveFind) {
				throw new Error('Missing replacement search panel');
			}
			liveFind.value = 'word';
			liveFind.dispatchEvent(new Event('input', { bubbles: true }));
			expect(getSearchQuery(editor.state).search).toBe('word');
		}
	});
}

const now = '2026-10-18T00:00:00.000Z';
const manuscript = Result.getOrThrow(
	addNote(createManuscript('draft'), { id: 'shared-note', body: 'A thought', now })
);
const note = manuscript.notes[0];
if (!note) {
	throw new Error('Missing test note');
}
const resolved = Result.getOrThrow(setNoteResolved(manuscript, note.id, true, now)).notes[0];
if (!resolved) {
	throw new Error('Missing resolved test note');
}

for (const change of ['autofocus', 'resolved', 'unmount'] as const) {
	test(`injected late note autofocus cannot target its editor after ${change} changes`, async () => {
		const onAutofocus = vi.fn();
		const component = await render(WriterNoteEditor, { note, onAutofocus, onUpdate: vi.fn() });
		const element = page.getByRole('textbox', { name: "Writer's note", exact: true }).element();
		if (!(element instanceof HTMLElement)) {
			throw new Error('Missing mounted note editor');
		}
		const editor = EditorView.findFromDOM(element);
		if (!editor) {
			throw new Error('Missing live note editor');
		}
		await settleFrames();
		const focus = vi.spyOn(editor, 'focus');
		let lateFrame: FrameRequestCallback | undefined;
		const originalFrame = window.requestAnimationFrame.bind(window);
		// Only the note's next autofocus frame is delayed; this is an injected scheduling race.
		vi.spyOn(window, 'requestAnimationFrame').mockImplementationOnce((callback) => {
			lateFrame = callback;
			return originalFrame(() => {});
		});
		await component.rerender({ autofocus: true });
		if (!lateFrame) {
			throw new Error('Missing delayed note autofocus');
		}
		if (change === 'autofocus') {
			await component.rerender({ autofocus: false });
		} else if (change === 'resolved') {
			await component.rerender({ note: resolved });
		} else {
			await component.unmount();
			await render(WriterNoteEditor, { note, onUpdate: vi.fn() });
		}
		// Deliver even a canceled callback to prove it cannot reach the former editor.
		lateFrame(performance.now());
		expect(focus).not.toHaveBeenCalled();
		expect(onAutofocus).not.toHaveBeenCalled();
		if (change !== 'unmount') {
			await component.rerender({ autofocus: true, note });
			await expect
				.element(page.getByRole('textbox', { name: "Writer's note", exact: true }))
				.toHaveFocus();
			expect(onAutofocus).toHaveBeenCalledExactlyOnceWith(note.id);
		} else {
			await expect
				.element(page.getByRole('textbox', { name: "Writer's note", exact: true }))
				.not.toHaveFocus();
		}
	});
}
