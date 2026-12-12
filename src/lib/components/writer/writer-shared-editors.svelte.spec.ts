import { closeSearchPanel, getSearchQuery, openSearchPanel, search } from '@codemirror/search';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { getFormatForDisplay, getHotkeyManager } from '@tanstack/svelte-hotkeys';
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

function searchEditor(readOnly = false): EditorView {
	const parent = document.createElement('div');
	document.body.append(parent);
	hosts.push(parent);
	const editor = new EditorView({
		parent,
		state: EditorState.create({
			doc: 'word other word',
			extensions: [
				EditorState.readOnly.of(readOnly),
				EditorState.allowMultipleSelections.of(true),
				search({ top: true, createPanel: createZedSearchPanel(getFormatForDisplay()) }),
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

test('search hotkeys navigate and select matches while search buttons retain native Enter behavior', async () => {
	const editor = searchEditor();
	openSearchPanel(editor);
	const find = page.getByRole('textbox', { name: 'Find', exact: true });
	await userEvent.fill(find, 'word');
	await userEvent.keyboard('{Enter}{Enter}');
	expect(editor.state.selection.main.from).toBe(11);
	await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
	expect(editor.state.selection.main.from).toBe(0);
	await userEvent.keyboard('{Alt>}{Enter}{/Alt}');
	expect(editor.state.selection.ranges.map(({ from, to }) => [from, to])).toEqual([
		[0, 4],
		[11, 15]
	]);

	// Below a 13rem Find box the options sit behind Search options, opened by Enter too.
	if (document.querySelector('.cm-search-options-btn')?.checkVisibility()) {
		page.getByRole('button', { name: 'Search options', exact: true }).element().focus();
		await userEvent.keyboard('{Enter}');
	}
	const matchCase = page.getByRole('button', { name: 'Match case', exact: true });
	matchCase.element().focus();
	await userEvent.keyboard('{Enter}');
	expect(getSearchQuery(editor.state).caseSensitive).toBe(true);
});

test('search option hotkeys stay scoped to the panel and are removed when it closes', async () => {
	const editor = searchEditor();
	const manager = getHotkeyManager();
	const initialCount = manager.getRegistrationCount();
	openSearchPanel(editor);
	const modifier = navigator.platform.includes('Mac') ? 'Meta' : 'Control';
	for (const [key, option] of [
		['c', 'caseSensitive'],
		['w', 'wholeWord'],
		['r', 'regexp']
	] as const) {
		await userEvent.keyboard(`{${modifier}>}{Alt>}${key}{/Alt}{/${modifier}}`);
		expect(getSearchQuery(editor.state)[option]).toBe(true);
	}
	editor.focus();
	await userEvent.keyboard(`{${modifier}>}{Alt>}c{/Alt}{/${modifier}}`);
	expect(getSearchQuery(editor.state).caseSensitive).toBe(true);
	closeSearchPanel(editor);
	expect(manager.getRegistrationCount()).toBe(initialCount);
	openSearchPanel(editor);
	await userEvent.keyboard(`{${modifier}>}{Alt>}c{/Alt}{/${modifier}}`);
	expect(getSearchQuery(editor.state).caseSensitive).toBe(false);
});

test('replace hotkeys replace one match or every match from the replacement field', async () => {
	const editor = searchEditor();
	openReplacePanel(editor);
	await userEvent.fill(page.getByRole('textbox', { name: 'Find', exact: true }), 'word');
	await userEvent.fill(page.getByRole('textbox', { name: 'Replace', exact: true }), 'text');
	await userEvent.keyboard('{Enter}');
	expect(
		editor.state.sliceDoc(editor.state.selection.main.from, editor.state.selection.main.to)
	).toBe('word');
	await userEvent.keyboard('{Enter}');
	expect(editor.state.doc.toString()).toBe('text other word');
	await userEvent.keyboard('{Alt>}{Enter}{/Alt}');
	expect(editor.state.doc.toString()).toBe('text other text');
});

test('read-only search works without registering replacement hotkeys outside the panel', async () => {
	const editor = searchEditor(true);
	openSearchPanel(editor);
	await expect
		.element(page.getByRole('textbox', { name: 'Replace', exact: true }))
		.not.toBeInTheDocument();
	await userEvent.fill(page.getByRole('textbox', { name: 'Find', exact: true }), 'word');
	await userEvent.keyboard('{Enter}{Enter}');
	expect(editor.state.selection.main.from).toBe(11);

	const outside = document.createElement('textarea');
	document.body.append(outside);
	hosts.push(outside);
	outside.focus();
	await userEvent.keyboard('{Enter}');
	expect(outside.value).toBe('\n');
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
		const registrations = [...getHotkeyManager().registrations.state.values()].filter(
			({ target }) => target === panel || panel.contains(target instanceof Node ? target : null)
		);
		if (change === 'closed') {
			closeSearchPanel(editor);
			openSearchPanel(editor);
		} else {
			editors.splice(editors.indexOf(editor), 1);
			editor.destroy();
		}
		expect(registrations.length).toBeGreaterThan(0);
		expect(registrations.every(({ id }) => !getHotkeyManager().registrations.state.has(id))).toBe(
			true
		);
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
		const element = page.getByRole('textbox', { name: 'Manuscript note', exact: true }).element();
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
				.element(page.getByRole('textbox', { name: 'Manuscript note', exact: true }))
				.toHaveFocus();
			expect(onAutofocus).toHaveBeenCalledExactlyOnceWith(note.id);
		} else {
			await expect
				.element(page.getByRole('textbox', { name: 'Manuscript note', exact: true }))
				.not.toHaveFocus();
		}
	});
}
