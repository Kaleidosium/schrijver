import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import {
	EditorSelection,
	EditorState,
	type StateCommand,
	type Transaction,
	type TransactionSpec
} from '@codemirror/state';
import { describe, expect, it } from 'vite-plus/test';
import {
	APP_SHORTCUTS,
	clearFormatting,
	commandHelp,
	deleteSelection,
	insertCodeBlock,
	insertFootnote,
	insertHorizontalRule,
	insertLink,
	insertParagraphBreak,
	paragraphNavigation,
	quotePassage,
	stripMarkdownFormatting,
	toggleBlockquote,
	toggleBulletList,
	toggleHeading,
	toggleInlineFormat,
	toggleNumberedList,
	toggleTaskList,
	type MarkdownEditorContext
} from './writer-commands';

import {
	planClearFormatting,
	planDeleteSelection,
	planInsertCodeBlock,
	planInsertFootnote,
	planInsertHorizontalRule,
	planInsertLink,
	planInsertParagraphBreak,
	planParagraphNavigation,
	planToggleBlockquote,
	planToggleBulletList,
	planToggleHeading,
	planToggleInlineFormat,
	planToggleNumberedList,
	planToggleTaskList
} from './writer-command-plans';

function runCommand(
	document: string,
	command: StateCommand,
	selection: EditorSelection | { readonly anchor: number; readonly head?: number } = {
		anchor: document.length
	}
): {
	readonly applied: boolean;
	readonly document: string;
	readonly selection: EditorSelection;
} {
	let state = EditorState.create({
		doc: document,
		selection,
		extensions: [EditorState.allowMultipleSelections.of(true), markdown({ base: markdownLanguage })]
	});
	const applied = command({
		state,
		dispatch(transaction) {
			state = transaction.state;
		}
	});

	return { applied, document: state.doc.toString(), selection: state.selection };
}

function createEditorContext(
	initialDoc: string,
	selection: EditorSelection | { readonly anchor: number; readonly head?: number } = { anchor: 0 },
	readOnly = false
): MarkdownEditorContext & {
	doc: string;
	selection: EditorSelection;
	focusCalls: number;
	dispatchCalls: number;
} {
	let focusCalls = 0;
	let dispatchCalls = 0;
	let state = EditorState.create({
		doc: initialDoc,
		selection,
		extensions: [
			EditorState.allowMultipleSelections.of(true),
			EditorState.readOnly.of(readOnly),
			markdown({ base: markdownLanguage })
		]
	});

	return {
		get state() {
			return state;
		},
		get focusCalls() {
			return focusCalls;
		},
		get dispatchCalls() {
			return dispatchCalls;
		},
		get doc() {
			return state.doc.toString();
		},
		get selection() {
			return state.selection;
		},
		dispatch(tr: Transaction | TransactionSpec) {
			dispatchCalls += 1;
			const transaction = 'state' in tr ? tr : state.update(tr);
			state = transaction.state;
		},
		focus() {
			focusCalls += 1;
		}
	};
}

function applyParagraphBreak(document: string): {
	readonly applied: boolean;
	readonly document: string;
} {
	const result = runCommand(document, insertParagraphBreak);
	return { applied: result.applied, document: result.document };
}

function cursor(
	document: string,
	direction: 'left' | 'right' | 'up' | 'down',
	position: number
): { readonly applied: boolean; readonly position: number } {
	const result = runCommand(document, paragraphNavigation(direction, false), {
		anchor: position
	});
	return { applied: result.applied, position: result.selection.main.head };
}

describe('writer commands', () => {
	it('creates Markdown paragraphs in prose and headings', () => {
		expect(applyParagraphBreak('Paragraph')).toEqual({
			applied: true,
			document: 'Paragraph\n\n'
		});
		expect(applyParagraphBreak('# Heading')).toEqual({
			applied: true,
			document: '# Heading\n\n'
		});
		expect(applyParagraphBreak('Heading\n===')).toEqual({
			applied: true,
			document: 'Heading\n===\n\n'
		});
	});

	it('leaves structured Markdown and blank lines to CodeMirror', () => {
		for (const document of ['- List item', '> Quote', '```js\ncode\n```', '    code', '']) {
			expect(applyParagraphBreak(document)).toEqual({ applied: false, document });
		}
	});

	it('returns to the previous paragraph after Enter', () => {
		let state = EditorState.create({
			doc: 'Paragraph',
			selection: { anchor: 9 },
			extensions: [
				EditorState.allowMultipleSelections.of(true),
				markdown({ base: markdownLanguage })
			]
		});

		for (const command of [insertParagraphBreak, paragraphNavigation('left', false)]) {
			command({
				state,
				dispatch(transaction) {
					state = transaction.state;
				}
			});
		}

		expect(state.doc.toString()).toBe('Paragraph\n\n');
		expect(state.selection.main.head).toBe(9);
	});

	it('skips Markdown paragraph separators horizontally', () => {
		const document = 'One\n\nTwo';

		expect(cursor(document, 'left', 5)).toEqual({ applied: true, position: 3 });
		expect(cursor(document, 'right', 3)).toEqual({ applied: true, position: 5 });
		expect(cursor(document, 'left', 2)).toEqual({ applied: false, position: 2 });
		expect(cursor(document, 'right', 6)).toEqual({ applied: false, position: 6 });
	});

	it('moves vertically by source offset and clamps to the target paragraph', () => {
		const document = 'Alpha\n\n# Heading\n\nHi';

		expect(cursor(document, 'down', 3)).toEqual({ applied: true, position: 10 });
		expect(cursor(document, 'down', 15)).toEqual({ applied: true, position: 20 });
		expect(cursor(document, 'up', 20)).toEqual({ applied: true, position: 9 });
	});

	it('treats Setext headings as paragraphs', () => {
		const document = 'Paragraph\n\nHeading\n=======\n\nBody';

		expect(cursor(document, 'down', 4)).toEqual({ applied: true, position: 15 });
		expect(cursor(document, 'down', 24)).toEqual({ applied: true, position: 32 });
	});

	it('extends selections using paragraph navigation', () => {
		const result = runCommand('One\n\nTwo', paragraphNavigation('right', true), {
			anchor: 1,
			head: 3
		});

		expect(result.applied).toBe(true);
		expect(result.selection.main.anchor).toBe(1);
		expect(result.selection.main.head).toBe(5);
	});

	it('leaves structured Markdown navigation to CodeMirror', () => {
		for (const [document, position] of [
			['- List item', 3],
			['> Quote', 3],
			['```js\ncode\n```', 7],
			['    code', 5]
		] as const) {
			for (const direction of ['left', 'right', 'up', 'down'] as const) {
				expect(cursor(document, direction, position).applied).toBe(false);
			}
		}
	});

	it('does not trap navigation next to structured blocks', () => {
		const document = 'Paragraph\n\n- List item';

		expect(cursor(document, 'down', 4)).toEqual({ applied: false, position: 4 });
		expect(cursor(document, 'right', 9)).toEqual({ applied: false, position: 9 });
	});

	it('keeps vertical navigation at document boundaries', () => {
		const document = 'Paragraph';

		expect(cursor(document, 'up', 4)).toEqual({ applied: true, position: 4 });
		expect(cursor(document, 'down', 4)).toEqual({ applied: true, position: 4 });
	});
});

describe('formatting commands', () => {
	it('toggles inline formatting on selection (bold, italic, strikethrough, code)', () => {
		const view = createEditorContext('Hello world', { anchor: 6, head: 11 });

		toggleInlineFormat(view, '**');
		expect(view.doc).toBe('Hello **world**');

		// Toggle off
		toggleInlineFormat(view, '**');
		expect(view.doc).toBe('Hello world');
	});

	it('inserts inline formatting at cursor when selection is empty', () => {
		const view = createEditorContext('Hello ', { anchor: 6 });

		toggleInlineFormat(view, '*');
		expect(view.doc).toBe('Hello **');
		expect(view.selection.main.head).toBe(7);
	});

	it('toggles headings level 1 to 6 and places cursor on the right of prefix', () => {
		const emptyView = createEditorContext('', { anchor: 0 });
		toggleHeading(emptyView, 1);
		expect(emptyView.doc).toBe('# ');
		expect(emptyView.selection.main.head).toBe(2);

		// Switch blank heading 1 directly to heading 6
		toggleHeading(emptyView, 6);
		expect(emptyView.doc).toBe('###### ');
		expect(emptyView.selection.main.head).toBe(7);

		// Switch blank heading 6 without trailing space
		const noSpaceHeading = createEditorContext('######', { anchor: 6 });
		toggleHeading(noSpaceHeading, 1);
		expect(noSpaceHeading.doc).toBe('# ');
		expect(noSpaceHeading.selection.main.head).toBe(2);

		// Clear blank heading back to body text
		toggleHeading(noSpaceHeading, 0);
		expect(noSpaceHeading.doc).toBe('');
		expect(noSpaceHeading.selection.main.head).toBe(0);

		const view = createEditorContext('My Heading', { anchor: 0 });

		toggleHeading(view, 1);
		expect(view.doc).toBe('# My Heading');
		expect(view.selection.main.head).toBe(2);

		toggleHeading(view, 5);
		expect(view.doc).toBe('##### My Heading');
		expect(view.selection.main.head).toBe(6);

		toggleHeading(view, 6);
		expect(view.doc).toBe('###### My Heading');
		expect(view.selection.main.head).toBe(7);

		toggleHeading(view, 6);
		expect(view.doc).toBe('My Heading');
		expect(view.selection.main.head).toBe(0);
	});

	it('toggles blockquote on lines and places cursor on the right', () => {
		const emptyView = createEditorContext('', { anchor: 0 });
		toggleBlockquote(emptyView);
		expect(emptyView.doc).toBe('> ');
		expect(emptyView.selection.main.head).toBe(2);

		const view = createEditorContext('Quote text', { anchor: 0 });

		toggleBlockquote(view);
		expect(view.doc).toBe('> Quote text');
		expect(view.selection.main.head).toBe(2);

		toggleBlockquote(view);
		expect(view.doc).toBe('Quote text');
		expect(view.selection.main.head).toBe(0);
	});

	it('toggles bullet list, numbered list, and task checklist and places cursor on the right', () => {
		const emptyBullet = createEditorContext('', { anchor: 0 });
		toggleBulletList(emptyBullet);
		expect(emptyBullet.doc).toBe('- ');
		expect(emptyBullet.selection.main.head).toBe(2);

		const emptyNum = createEditorContext('', { anchor: 0 });
		toggleNumberedList(emptyNum);
		expect(emptyNum.doc).toBe('1. ');
		expect(emptyNum.selection.main.head).toBe(3);

		const emptyTask = createEditorContext('', { anchor: 0 });
		toggleTaskList(emptyTask);
		expect(emptyTask.doc).toBe('- [ ] ');
		expect(emptyTask.selection.main.head).toBe(6);

		const view = createEditorContext('First line\nSecond line', { anchor: 0, head: 15 });

		toggleBulletList(view);
		expect(view.doc).toBe('- First line\n- Second line');

		toggleNumberedList(view);
		expect(view.doc).toBe('1. First line\n2. Second line');

		toggleTaskList(view);
		expect(view.doc).toBe('- [ ] First line\n- [ ] Second line');

		toggleTaskList(view);
		expect(view.doc).toBe('First line\nSecond line');
	});

	it('inserts links with smart selection handling', () => {
		const view1 = createEditorContext('Check example', { anchor: 6, head: 13 });
		insertLink(view1);
		expect(view1.doc).toBe('Check [example](url)');

		const view2 = createEditorContext('Visit https://example.com', { anchor: 6, head: 25 });
		insertLink(view2);
		expect(view2.doc).toBe('Visit [link text](https://example.com)');
	});

	it('inserts code blocks and horizontal rules', () => {
		const view = createEditorContext('Snippet', { anchor: 0, head: 7 });
		insertCodeBlock(view);
		expect(view.doc).toBe('```\nSnippet\n```\n');

		const view2 = createEditorContext('Before', { anchor: 6 });
		insertHorizontalRule(view2);
		expect(view2.doc).toContain('---');
	});

	it('inserts auto-incrementing footnotes and definitions with proper formatting', () => {
		// Empty document
		const emptyView = createEditorContext('', { anchor: 0 });
		insertFootnote(emptyView);
		expect(emptyView.doc).toBe('[^1]\n\n[^1]: ');
		expect(emptyView.selection.main.head).toBe(4);

		// With text at cursor
		const view = createEditorContext('Some claim here.', { anchor: 10 });
		insertFootnote(view);
		expect(view.doc).toBe('Some claim[^1] here.\n\n[^1]: ');
		expect(view.selection.main.head).toBe(14);

		// Insert second footnote appends cleanly to definition list
		const view2 = createEditorContext(view.doc, { anchor: 5 });
		insertFootnote(view2);
		expect(view2.doc).toBe('Some [^2]claim[^1] here.\n\n[^1]: \n[^2]: ');

		// With text selection - preserves selected text and inserts footnote after it
		const selectView = createEditorContext('The general relativity concept', {
			anchor: 4,
			head: 22
		});
		insertFootnote(selectView);
		expect(selectView.doc).toBe('The general relativity[^1] concept\n\n[^1]: ');
		expect(selectView.selection.main.head).toBe(26);
	});

	it('strips markdown formatting using stripMarkdownFormatting', () => {
		expect(stripMarkdownFormatting('**bold text**')).toBe('bold text');
		expect(stripMarkdownFormatting('*italic text*')).toBe('italic text');
		expect(stripMarkdownFormatting('~~strike~~')).toBe('strike');
		expect(stripMarkdownFormatting('`code`')).toBe('code');
		expect(stripMarkdownFormatting('# Heading 1')).toBe('Heading 1');
		expect(stripMarkdownFormatting('> Blockquote')).toBe('Blockquote');
		expect(stripMarkdownFormatting('- Bullet item')).toBe('Bullet item');
		expect(stripMarkdownFormatting('1. Numbered item')).toBe('Numbered item');
		expect(stripMarkdownFormatting('- [ ] Task item')).toBe('Task item');
		expect(stripMarkdownFormatting('[link](https://example.com)')).toBe('link');
		expect(stripMarkdownFormatting('![image](https://example.com/img.png)')).toBe('image');
		expect(stripMarkdownFormatting('Note with footnote[^1]')).toBe('Note with footnote');
	});

	it('quotes passages without Markdown, cut at 48 characters on a word boundary', () => {
		expect(quotePassage('# A morning by the river')).toBe('“A morning by the river”');
		expect(quotePassage('> The **ancient**   boat\n\n- drifted')).toBe(
			'“The ancient boat drifted”'
		);
		expect(quotePassage('The ancient boat drifted quietly past the bridge')).toBe(
			'“The ancient boat drifted quietly past the bridge”'
		);
		expect(quotePassage('The ancient boat drifted quietly past the weathered bridge.')).toBe(
			'“The ancient boat drifted quietly past the…”'
		);
		expect(quotePassage('The ancient boat drifted quietly past the bridge and on')).toBe(
			'“The ancient boat drifted quietly past the bridge…”'
		);
		expect(quotePassage('x'.repeat(60))).toBe(`“${'x'.repeat(48)}…”`);
		expect(quotePassage(' ** ** ')).toBe('');
	});

	it('clears formatting on selection and whole lines', () => {
		const view = createEditorContext('This is **bold** and *italic* text.', {
			anchor: 8,
			head: 16
		});
		clearFormatting(view);
		expect(view.doc).toBe('This is bold and *italic* text.');

		// On whole line when empty selection
		const view2 = createEditorContext('# ## Header title', { anchor: 5 });
		clearFormatting(view2);
		expect(view2.doc).toBe('Header title');
	});

	it('deletes selection or character forward', () => {
		const view = createEditorContext('Hello world', { anchor: 5, head: 11 });
		deleteSelection(view);
		expect(view.doc).toBe('Hello');

		const view2 = createEditorContext('Hello', { anchor: 0 });
		deleteSelection(view2);
		expect(view2.doc).toBe('ello');
	});

	it('defines reader mode preview shortcut in help and shortcuts map', () => {
		expect(APP_SHORTCUTS.preview).toBe('Mod+Alt+P');
		expect(commandHelp(true).some((cmd) => cmd.label === 'Toggle reader mode')).toBe(true);
	});

	it('defines new manuscript shortcut in help and shortcuts map', () => {
		expect(APP_SHORTCUTS.newManuscript).toBe('Mod+Alt+N');
		expect(commandHelp(true).some((cmd) => cmd.label === 'New manuscript')).toBe(true);
	});

	it('names opening and saving by folder access, and lists Save As only with it', () => {
		const rows = (pickerAvailable: boolean) =>
			commandHelp(pickerAvailable).map(
				({ label, shortcut, scope }) => `${scope} ${label} ${shortcut}`
			);

		expect(rows(true).slice(0, 4)).toEqual([
			'Application New manuscript Mod+Alt+N',
			'Application Open folder… Mod+O',
			'Application Save manuscript Mod+S',
			'Application Save manuscript as… Mod+Shift+S'
		]);
		expect(rows(false).slice(0, 3)).toEqual([
			'Application New manuscript Mod+Alt+N',
			'Application Open files… Mod+O',
			'Application Download manuscript… Mod+S'
		]);
		expect(rows(false).filter((row) => row.endsWith(' Mod+Shift+S'))).toEqual([]);
		// Every other row is the same in both modes.
		expect(rows(false).slice(3)).toEqual(rows(true).slice(4));
	});

	it('defines editor shortcuts for markdown formatting and replace in command help', () => {
		const shortcutsByLabel = new Map(commandHelp(true).map((cmd) => [cmd.label, cmd.shortcut]));
		expect(shortcutsByLabel.get('Find and replace')).toBe('Mod+H');
		expect(shortcutsByLabel.get('Inline code')).toBe('Mod+E');
		expect(shortcutsByLabel.get('Strikethrough')).toBe('Mod+Shift+X');
		expect(shortcutsByLabel.get('Code block')).toBe('Mod+Shift+K');
		expect(shortcutsByLabel.get('Heading 1')).toBe('Mod+Alt+1');
		expect(shortcutsByLabel.get('Body text')).toBe('Mod+Alt+0');
		expect(shortcutsByLabel.get('Bullet list')).toBe('Mod+Shift+8');
		expect(shortcutsByLabel.get('Numbered list')).toBe('Mod+Shift+7');
		expect(shortcutsByLabel.get('Task list')).toBe('Mod+Shift+C');
		expect(shortcutsByLabel.get('Clear formatting')).toBe('Mod+\\');
	});

	it('indents and unindents lines with indentMore and indentLess', async () => {
		const { indentLess, indentMore } = await import('@codemirror/commands');
		const indented = runCommand('Hello world', indentMore, { anchor: 5 });
		expect(indented.document).toBe('  Hello world');
		expect(indented.selection.main.head).toBe(7);

		const unindented = runCommand('  Hello world', indentLess, { anchor: 7 });
		expect(unindented.document).toBe('Hello world');
		expect(unindented.selection.main.head).toBe(5);
	});
});

describe('synchronous editor command plans', () => {
	it('plans without running transaction extension callbacks', () => {
		let filterCalls = 0;
		const state = EditorState.create({
			doc: 'One\n\nTwo',
			selection: { anchor: 0, head: 3 },
			extensions: [
				EditorState.transactionFilter.of((transaction) => {
					filterCalls += 1;
					return transaction;
				})
			]
		});
		const plans = [
			planToggleInlineFormat(state, '**'),
			planToggleHeading(state, 2),
			planToggleBlockquote(state),
			planToggleBulletList(state),
			planToggleNumberedList(state),
			planToggleTaskList(state),
			planInsertLink(state),
			planInsertCodeBlock(state),
			planInsertHorizontalRule(state),
			planInsertFootnote(state),
			planClearFormatting(state),
			planDeleteSelection(state),
			planInsertParagraphBreak(state, [true]),
			planParagraphNavigation(state, [{ from: 0, to: 3, eligible: true }], 'right', true)
		];

		expect(plans.every((plan) => plan.handled)).toBe(true);
		expect(state.doc.toString()).toBe('One\n\nTwo');
		expect(filterCalls).toBe(0);
		const plan = plans[0];
		if (!plan?.handled || !plan.transaction) {
			throw new Error('Expected inline formatting transaction');
		}
		expect(state.update(plan.transaction).state.doc.toString()).toBe('**One**\n\nTwo');
		expect(filterCalls).toBe(1);
	});

	it('distinguishes fallback from a handled navigation boundary without dispatch', () => {
		const state = EditorState.create({ doc: 'One', selection: { anchor: 1 } });
		expect(planInsertParagraphBreak(state, [false])).toEqual({ handled: false });
		expect(
			planParagraphNavigation(state, [{ from: 0, to: 3, eligible: true }], 'up', false)
		).toEqual({ handled: true });
		expect(planClearFormatting(state)).toEqual({ handled: false });
		expect(
			planDeleteSelection(EditorState.create({ doc: 'One', selection: { anchor: 3 } }))
		).toEqual({ handled: false });
	});

	it('declines read-only mutations without dispatch or focus while navigation stays available', () => {
		const view = createEditorContext('One\n\nTwo', { anchor: 3 }, true);
		for (const command of [
			(context: MarkdownEditorContext) => toggleInlineFormat(context, '**'),
			(context: MarkdownEditorContext) => toggleHeading(context, 1),
			toggleBlockquote,
			toggleBulletList,
			toggleNumberedList,
			toggleTaskList,
			insertLink,
			insertCodeBlock,
			insertHorizontalRule,
			insertFootnote,
			clearFormatting,
			deleteSelection
		]) {
			expect(command(view)).toBe(false);
		}
		expect(insertParagraphBreak(view)).toBe(false);
		expect(view.doc).toBe('One\n\nTwo');
		expect(view.dispatchCalls).toBe(0);
		expect(view.focusCalls).toBe(0);
		expect(paragraphNavigation('right', false)(view)).toBe(true);
		expect(view.selection.main.head).toBe(5);
		expect(view.dispatchCalls).toBe(1);
		expect(view.focusCalls).toBe(0);
	});

	it('formats each selection and maps all selections across line-prefix edits', () => {
		const view = createEditorContext(
			'One Two',
			EditorSelection.create([EditorSelection.range(0, 3), EditorSelection.range(4, 7)], 1)
		);
		expect(toggleInlineFormat(view, '**')).toBe(true);
		expect(view.doc).toBe('**One** **Two**');
		expect(view.selection.ranges.map((range) => [range.from, range.to])).toEqual([
			[2, 5],
			[10, 13]
		]);
		expect(view.selection.mainIndex).toBe(1);
		expect(view.dispatchCalls).toBe(1);
		expect(view.focusCalls).toBe(1);
		expect(toggleInlineFormat(view, '**')).toBe(true);
		expect(view.doc).toBe('One Two');

		const lines = createEditorContext(
			'One\nTwo\nThree',
			EditorSelection.create([EditorSelection.range(0, 5), EditorSelection.cursor(6)], 1)
		);
		expect(toggleHeading(lines, 2)).toBe(true);
		expect(lines.doc).toBe('## One\n## Two\nThree');
		expect(lines.selection.ranges.map((range) => [range.anchor, range.head])).toEqual([
			[3, 11],
			[12, 12]
		]);
	});

	it('handles paragraph insertion and navigation for all selections or falls back for all', () => {
		const selection = EditorSelection.create(
			[EditorSelection.cursor(3), EditorSelection.cursor(8)],
			1
		);
		const moved = runCommand('One\n\nTwo\n\nThree', paragraphNavigation('right', false), selection);
		expect(moved.applied).toBe(true);
		expect(moved.selection.ranges.map((range) => range.head)).toEqual([5, 10]);
		expect(moved.selection.mainIndex).toBe(1);

		const inserted = runCommand('One\n\nTwo', insertParagraphBreak, selection);
		expect(inserted.applied).toBe(true);
		expect(inserted.document).toBe('One\n\n\n\nTwo\n\n');
		expect(inserted.selection.ranges.map((range) => range.head)).toEqual([5, 12]);

		const fallback = runCommand('One\n\n- Two', insertParagraphBreak, selection);
		expect(fallback.applied).toBe(false);
		expect(fallback.document).toBe('One\n\n- Two');
	});
});
