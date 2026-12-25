import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
	type EditorState,
	type StateCommand,
	type Transaction,
	type TransactionSpec
} from '@codemirror/state';
import type { KeyBinding } from '@codemirror/view';
import type { HotkeyChord } from '@tanstack/svelte-hotkeys';
import {
	planToggleInlineFormat,
	planToggleHeading,
	planToggleBlockquote,
	planToggleBulletList,
	planToggleNumberedList,
	planToggleTaskList,
	planInsertLink,
	planInsertCodeBlock,
	planInsertHorizontalRule,
	planInsertFootnote,
	planInsertParagraphBreak,
	planParagraphNavigation,
	planClearFormatting,
	planDeleteSelection,
	type EditorCommandPlan,
	type HeadingLevel,
	type InlineFormat,
	type MarkdownBlock,
	type ParagraphDirection
} from './writer-command-plans';

export {
	quotePassage,
	stripMarkdownFormatting,
	type HeadingLevel,
	type InlineFormat
} from './writer-command-plans';

export interface MarkdownEditorContext {
	readonly state: EditorState;
	dispatch(tr: Transaction | TransactionSpec): void;
	focus?(): void;
}

export const APP_SHORTCUTS = {
	newManuscript: 'Mod+Alt+N',
	open: 'Mod+O',
	save: 'Mod+S',
	saveAs: 'Mod+Shift+S',
	focus: 'Mod+Shift+F',
	addNote: 'Mod+Shift+M',
	outline: 'Mod+Alt+O',
	notes: 'Mod+Alt+Y',
	review: 'Mod+Alt+R',
	hemingway: 'Alt+H',
	guide: 'Mod+/',
	preview: 'Mod+Alt+P',
	zoomIn: 'Mod+=',
	zoomOut: 'Mod+-',
	zoomReset: 'Mod+0'
} as const satisfies Record<string, HotkeyChord>;

export interface FileActionNames {
	readonly open: string;
	readonly save: string;
	readonly saveAs?: string | undefined;
}

// Opening and saving follow folder access (`capabilities.files.pickerAvailable`, fixed per
// session). Without it Save and Save As are the same download, so Save As has no name and
// `Mod+Shift+S` stays unlisted.
export function fileActionNames(pickerAvailable: boolean): FileActionNames {
	return pickerAvailable
		? { open: 'Open folder…', save: 'Save manuscript', saveAs: 'Save manuscript as…' }
		: { open: 'Open files…', save: 'Download manuscript…' };
}

export interface CommandHelpRow {
	readonly label: string;
	readonly shortcut: HotkeyChord;
	readonly scope: 'Application' | 'Editor';
}

export function commandHelp(pickerAvailable: boolean): readonly CommandHelpRow[] {
	const file = fileActionNames(pickerAvailable);
	return [
		{ label: 'New manuscript', shortcut: APP_SHORTCUTS.newManuscript, scope: 'Application' },
		{ label: file.open, shortcut: APP_SHORTCUTS.open, scope: 'Application' },
		{ label: file.save, shortcut: APP_SHORTCUTS.save, scope: 'Application' },
		...(file.saveAs
			? [{ label: file.saveAs, shortcut: APP_SHORTCUTS.saveAs, scope: 'Application' } as const]
			: []),
		...SHARED_COMMAND_HELP
	];
}

// The rows that read the same with and without folder access.
const SHARED_COMMAND_HELP = [
	{ label: 'Toggle focus', shortcut: APP_SHORTCUTS.focus, scope: 'Application' },
	{ label: 'Toggle reader mode', shortcut: APP_SHORTCUTS.preview, scope: 'Application' },
	{
		label: 'Add manuscript note or annotation',
		shortcut: APP_SHORTCUTS.addNote,
		scope: 'Application'
	},
	{ label: 'Toggle outline', shortcut: APP_SHORTCUTS.outline, scope: 'Application' },
	{ label: 'Toggle notes', shortcut: APP_SHORTCUTS.notes, scope: 'Application' },
	{ label: 'Toggle style checks', shortcut: APP_SHORTCUTS.review, scope: 'Application' },
	{ label: 'Toggle Hemingway mode', shortcut: APP_SHORTCUTS.hemingway, scope: 'Application' },
	{ label: 'Keyboard shortcuts', shortcut: APP_SHORTCUTS.guide, scope: 'Application' },
	{ label: 'Zoom in', shortcut: APP_SHORTCUTS.zoomIn, scope: 'Application' },
	{ label: 'Zoom out', shortcut: APP_SHORTCUTS.zoomOut, scope: 'Application' },
	{ label: 'Restore default zoom', shortcut: APP_SHORTCUTS.zoomReset, scope: 'Application' },
	{ label: 'Undo', shortcut: 'Mod+Z', scope: 'Editor' },
	{ label: 'Redo', shortcut: 'Mod+Shift+Z', scope: 'Editor' },
	{ label: 'Cut', shortcut: 'Mod+X', scope: 'Editor' },
	{ label: 'Copy', shortcut: 'Mod+C', scope: 'Editor' },
	{ label: 'Paste', shortcut: 'Mod+V', scope: 'Editor' },
	{ label: 'Select all', shortcut: 'Mod+A', scope: 'Editor' },
	{ label: 'Find', shortcut: 'Mod+F', scope: 'Editor' },
	{ label: 'Find and replace', shortcut: 'Mod+H', scope: 'Editor' },
	{ label: 'Bold', shortcut: 'Mod+B', scope: 'Editor' },
	{ label: 'Italic', shortcut: 'Mod+I', scope: 'Editor' },
	{ label: 'Inline code', shortcut: 'Mod+E', scope: 'Editor' },
	{ label: 'Strikethrough', shortcut: 'Mod+Shift+X', scope: 'Editor' },
	{ label: 'Link', shortcut: 'Mod+K', scope: 'Editor' },
	{ label: 'Code block', shortcut: 'Mod+Shift+K', scope: 'Editor' },
	{ label: 'Heading 1', shortcut: 'Mod+Alt+1', scope: 'Editor' },
	{ label: 'Heading 2', shortcut: 'Mod+Alt+2', scope: 'Editor' },
	{ label: 'Heading 3', shortcut: 'Mod+Alt+3', scope: 'Editor' },
	{ label: 'Body text', shortcut: 'Mod+Alt+0', scope: 'Editor' },
	{ label: 'Bullet list', shortcut: 'Mod+Shift+8', scope: 'Editor' },
	{ label: 'Numbered list', shortcut: 'Mod+Shift+7', scope: 'Editor' },
	{ label: 'Task list', shortcut: 'Mod+Shift+C', scope: 'Editor' },
	{ label: 'Clear formatting', shortcut: 'Mod+\\', scope: 'Editor' },
	{ label: 'Indent line', shortcut: 'Tab', scope: 'Editor' },
	{ label: 'Unindent line', shortcut: 'Shift+Tab', scope: 'Editor' }
] as const satisfies readonly CommandHelpRow[];

// Extension callbacks execute only when a live adapter dispatches a prepared plan.
function applyPlan(view: MarkdownEditorContext, plan: EditorCommandPlan): boolean {
	if (!plan.handled) {
		return false;
	}
	if (plan.transaction) {
		view.dispatch(plan.transaction);
	}
	view.focus?.();
	return true;
}

export function toggleInlineFormat(view: MarkdownEditorContext, format: InlineFormat): boolean {
	return applyPlan(view, planToggleInlineFormat(view.state, format));
}

export function toggleHeading(view: MarkdownEditorContext, level: HeadingLevel): boolean {
	return applyPlan(view, planToggleHeading(view.state, level));
}

export function toggleBlockquote(view: MarkdownEditorContext): boolean {
	return applyPlan(view, planToggleBlockquote(view.state));
}

export function toggleBulletList(view: MarkdownEditorContext): boolean {
	return applyPlan(view, planToggleBulletList(view.state));
}

export function toggleNumberedList(view: MarkdownEditorContext): boolean {
	return applyPlan(view, planToggleNumberedList(view.state));
}

export function toggleTaskList(view: MarkdownEditorContext): boolean {
	return applyPlan(view, planToggleTaskList(view.state));
}

export function insertLink(view: MarkdownEditorContext): boolean {
	return applyPlan(view, planInsertLink(view.state));
}

export function insertCodeBlock(view: MarkdownEditorContext): boolean {
	return applyPlan(view, planInsertCodeBlock(view.state));
}

export function insertHorizontalRule(view: MarkdownEditorContext): boolean {
	return applyPlan(view, planInsertHorizontalRule(view.state));
}

export function insertFootnote(view: MarkdownEditorContext): boolean {
	return applyPlan(view, planInsertFootnote(view.state));
}

export function clearFormatting(view: MarkdownEditorContext): boolean {
	return applyPlan(view, planClearFormatting(view.state));
}

export function deleteSelection(view: MarkdownEditorContext): boolean {
	return applyPlan(view, planDeleteSelection(view.state));
}

export const insertParagraphBreak: StateCommand = ({ state, dispatch }) => {
	if (state.readOnly) {
		return false;
	}
	const plan = planInsertParagraphBreak(
		state,
		state.selection.ranges.map((range) => isProseOrHeading(state, range.head))
	);
	if (plan.handled && plan.transaction) {
		dispatch(state.update(plan.transaction));
	}
	return plan.handled;
};

export function paragraphNavigation(direction: ParagraphDirection, extend: boolean): StateCommand {
	return ({ state, dispatch }) => {
		if (!extend && state.selection.ranges.some((range) => !range.empty)) {
			return false;
		}
		const plan = planParagraphNavigation(state, topLevelBlocks(state), direction, extend);
		if (plan.handled && plan.transaction) {
			dispatch(state.update(plan.transaction));
		}
		return plan.handled;
	};
}

export const paragraphNavigationKeymap: readonly KeyBinding[] = [
	{
		key: 'ArrowLeft',
		run: paragraphNavigation('left', false),
		shift: paragraphNavigation('left', true)
	},
	{
		key: 'ArrowRight',
		run: paragraphNavigation('right', false),
		shift: paragraphNavigation('right', true)
	},
	{
		key: 'ArrowUp',
		run: paragraphNavigation('up', false),
		shift: paragraphNavigation('up', true)
	},
	{
		key: 'ArrowDown',
		run: paragraphNavigation('down', false),
		shift: paragraphNavigation('down', true)
	}
];

function topLevelBlocks(state: EditorState): MarkdownBlock[] {
	const blocks: MarkdownBlock[] = [];
	const tree = ensureSyntaxTree(state, state.doc.length, 5000) ?? syntaxTree(state);

	tree.iterate({
		enter(node) {
			if (node.node.parent?.name !== 'Document') {
				return;
			}

			blocks.push({
				eligible: node.name === 'Paragraph' || /^(?:ATX|Setext)Heading[1-6]$/.test(node.name),
				from: node.from,
				to: node.to
			});
			return false;
		}
	});

	return blocks;
}

function isProseOrHeading(state: EditorState, position: number): boolean {
	const line = state.doc.lineAt(position);

	if (!line.text.trim()) {
		return false;
	}

	const tree = ensureSyntaxTree(state, state.doc.length, 5000) ?? syntaxTree(state);
	let node = tree.resolveInner(position, position === line.from ? 1 : -1);
	let paragraph = false;

	for (;;) {
		if (/^(?:ATX|Setext)Heading[1-6]$/.test(node.name)) {
			return true;
		}

		if (node.name === 'Paragraph') {
			paragraph = true;
		}

		if (
			node.name === 'ListItem' ||
			node.name === 'BulletList' ||
			node.name === 'OrderedList' ||
			node.name === 'Blockquote' ||
			node.name === 'FencedCode' ||
			node.name === 'CodeBlock'
		) {
			return false;
		}

		if (!node.parent) {
			break;
		}

		node = node.parent;
	}

	return paragraph;
}

export const markdownFormattingKeymap: readonly KeyBinding[] = [
	{ key: 'Mod-b', run: (view) => toggleInlineFormat(view, '**') },
	{ key: 'Mod-i', run: (view) => toggleInlineFormat(view, '*') },
	{ key: 'Mod-e', run: (view) => toggleInlineFormat(view, '`') },
	{ key: 'Mod-`', run: (view) => toggleInlineFormat(view, '`') },
	{ key: 'Mod-Shift-x', run: (view) => toggleInlineFormat(view, '~~') },
	{ key: 'Mod-k', run: insertLink },
	{ key: 'Mod-Shift-k', run: insertCodeBlock },
	{ key: 'Mod-\\', run: clearFormatting },
	{ key: 'Mod-Alt-1', run: (view) => toggleHeading(view, 1) },
	{ key: 'Mod-Alt-2', run: (view) => toggleHeading(view, 2) },
	{ key: 'Mod-Alt-3', run: (view) => toggleHeading(view, 3) },
	{ key: 'Mod-Alt-4', run: (view) => toggleHeading(view, 4) },
	{ key: 'Mod-Alt-5', run: (view) => toggleHeading(view, 5) },
	{ key: 'Mod-Alt-6', run: (view) => toggleHeading(view, 6) },
	{ key: 'Mod-Alt-0', run: (view) => toggleHeading(view, 0) },
	{ key: 'Mod-Shift-8', run: toggleBulletList },
	{ key: 'Mod-Shift-7', run: toggleNumberedList },
	{ key: 'Mod-Shift-c', run: toggleTaskList }
];
