import { syntaxTree } from '@codemirror/language';
import {
	EditorState,
	RangeSetBuilder,
	StateEffect,
	StateField,
	type Extension,
	type Transaction,
	type TransactionSpec
} from '@codemirror/state';
import {
	Decoration,
	EditorView,
	ViewPlugin,
	type DecorationSet,
	type ViewUpdate
} from '@codemirror/view';
import {
	planHemingwayTransaction,
	projectFocusRanges,
	type FocusScope,
	type PartOfSpeech,
	type SyntaxRange
} from '#lib/writer-editor-rules.js';
import { resolveTextSelector, type WriterNote } from '#lib/writer-manuscript.js';
import {
	activeParagraphRange,
	activeSentenceRange,
	type SentenceSegmentation,
	type TextRange
} from '#lib/writing.js';
import type { ToolStatus } from './writer-types';

export const setFocusScope = StateEffect.define<FocusScope>();
export const focusScopeField = StateField.define<FocusScope>({
	create: () => 'all',
	update(value, transaction) {
		for (const effect of transaction.effects) {
			if (effect.is(setFocusScope)) {
				return effect.value;
			}
		}

		return value;
	}
});

export const setTypewriterMode = StateEffect.define<boolean>();
export const typewriterModeField = StateField.define<boolean>({
	create: () => false,
	update(value, transaction) {
		for (const effect of transaction.effects) {
			if (effect.is(setTypewriterMode)) {
				return effect.value;
			}
		}

		return value;
	}
});

export const typewriterAttributes = EditorView.editorAttributes.compute(
	[typewriterModeField],
	(state) => (state.field(typewriterModeField) ? { class: 'cm-typewriter' } : {})
);

export const setHemingwayMode = StateEffect.define<boolean>();
export const hemingwayModeField = StateField.define<boolean>({
	create: () => false,
	update(value, transaction) {
		for (const effect of transaction.effects) {
			if (effect.is(setHemingwayMode)) {
				return effect.value;
			}
		}

		return value;
	}
});

export const setSyntaxMode = StateEffect.define<boolean>();
export const syntaxModeField = StateField.define<boolean>({
	create: () => false,
	update(value, transaction) {
		for (const effect of transaction.effects) {
			if (effect.is(setSyntaxMode)) {
				return effect.value;
			}
		}

		return value;
	}
});

export const refreshNotes = StateEffect.define<void>();

const DIM_TEXT = Decoration.mark({ class: 'cm-focus-dim' });
const CONTEXT_TEXT = Decoration.mark({ class: 'cm-focus-context' });
const SYNTAX_MARKS: Readonly<Record<PartOfSpeech, Decoration>> = {
	Adjective: Decoration.mark({ class: 'cm-pos cm-pos-adjective' }),
	Noun: Decoration.mark({ class: 'cm-pos cm-pos-noun' }),
	Adverb: Decoration.mark({ class: 'cm-pos cm-pos-adverb' }),
	Verb: Decoration.mark({ class: 'cm-pos cm-pos-verb' }),
	Conjunction: Decoration.mark({ class: 'cm-pos cm-pos-conjunction' })
};

function filterHemingwayTransaction(
	transaction: Transaction
): Transaction | TransactionSpec | readonly TransactionSpec[] {
	const changes: { from: number; to: number; insertedLength: number }[] = [];
	transaction.changes.iterChanges((from, to, fromB, toB) => {
		changes.push({ from, to, insertedLength: toB - fromB });
	});
	const plan = planHemingwayTransaction({
		enabled: true,
		disabling: false,
		event: transaction.isUserEvent('undo')
			? 'undo'
			: transaction.isUserEvent('redo')
				? 'redo'
				: transaction.isUserEvent('input.type.compose')
					? 'composition'
					: 'other',
		manuscriptEnd: transaction.startState.doc.length,
		newManuscriptEnd: transaction.newDoc.length,
		changes,
		selectionSet: transaction.selection !== undefined,
		selection: transaction.newSelection.ranges.map(({ anchor, head }) => ({ anchor, head }))
	});
	if (plan.kind === 'reset') {
		return { selection: { anchor: plan.anchor } };
	}
	return plan.kind === 'accept-at-end'
		? [transaction, { selection: { anchor: plan.anchor }, sequential: true }]
		: transaction;
}

export const hemingwayFilter = EditorState.transactionFilter.of((transaction) => {
	if (
		!transaction.startState.field(hemingwayModeField) ||
		transaction.effects.some((effect) => effect.is(setHemingwayMode) && !effect.value)
	) {
		return transaction;
	}

	return filterHemingwayTransaction(transaction);
});

function buildHeadingDecorations(view: EditorView): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();

	for (const { from, to } of view.visibleRanges) {
		syntaxTree(view.state).iterate({
			from,
			to,
			enter(node) {
				if (/^ATXHeading[1-6]$/.test(node.name)) {
					const line = view.state.doc.lineAt(node.from);
					const match = /^(#{1,6})\s/.exec(line.text);
					if (match) {
						builder.add(
							line.from,
							line.from + match[0].length,
							Decoration.mark({
								class: 'cm-heading-mark',
								attributes: {
									style: `--heading-marker-width: ${match[0].length}ch;`
								}
							})
						);
					}
				}
			}
		});
	}

	return builder.finish();
}

export const headingMarkPlugin = ViewPlugin.fromClass(
	class {
		decorations: DecorationSet;

		constructor(view: EditorView) {
			this.decorations = buildHeadingDecorations(view);
		}

		update(update: ViewUpdate): void {
			if (update.docChanged || update.viewportChanged) {
				this.decorations = buildHeadingDecorations(update.view);
			}
		}
	},
	{
		decorations: (plugin) => plugin.decorations
	}
);

export interface WorkspaceEditorExtensionCallbacks {
	readonly isLoadingManuscript: () => boolean;
	readonly sentenceSegmentation: SentenceSegmentation;
	readonly getSyntaxState: () => {
		readonly status: ToolStatus;
		readonly text: string;
		readonly ranges: readonly SyntaxRange[];
	};
	readonly getNotes: () => readonly WriterNote[];
	readonly getActiveNoteId: () => string | undefined;
	readonly onActivateNote: (id: string) => void;
	readonly onScheduleNotePositions: () => void;
}

export function noteRangeForState(note: WriterNote, state: EditorState): TextRange | undefined {
	if (!note.selection) {
		return undefined;
	}

	return resolveTextSelector(note.selection, state.doc.toString());
}

export function createWorkspaceEditorExtensions(
	callbacks: WorkspaceEditorExtensionCallbacks
): Extension[] {
	const workspaceScroll = EditorState.transactionExtender.of((transaction) => {
		if (callbacks.isLoadingManuscript()) {
			return null;
		}

		const cursorMove =
			transaction.selection !== undefined &&
			transaction.newSelection.ranges.every((range) => range.empty);
		const isTypewriter = transaction.state.field(typewriterModeField);
		const enablingTypewriter = transaction.effects.some(
			(effect) => effect.is(setTypewriterMode) && effect.value
		);

		if (isTypewriter) {
			if (!transaction.docChanged && !cursorMove && !enablingTypewriter) {
				return null;
			}

			return {
				effects: EditorView.scrollIntoView(transaction.newSelection.main.head, { y: 'center' })
			};
		}

		if (!transaction.docChanged && !cursorMove) {
			return null;
		}

		return {
			effects: EditorView.scrollIntoView(transaction.newSelection.main.head, {
				y: 'nearest',
				yMargin: 48
			})
		};
	});

	function buildFocusDecorations(view: EditorView): DecorationSet {
		const scope = view.state.field(focusScopeField);

		if (scope === 'all') {
			return Decoration.none;
		}

		const text = view.state.doc.toString();
		const paragraph = activeParagraphRange(text, view.state.selection.main.head);
		const active: TextRange =
			scope === 'paragraph'
				? paragraph
				: activeSentenceRange(text, view.state.selection.main.head, callbacks.sentenceSegmentation);
		const builder = new RangeSetBuilder<Decoration>();

		for (const range of projectFocusRanges(text.length, paragraph, active, scope)) {
			builder.add(range.from, range.to, range.kind === 'dim' ? DIM_TEXT : CONTEXT_TEXT);
		}

		return builder.finish();
	}

	const focusPlugin = ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;

			constructor(view: EditorView) {
				this.decorations = buildFocusDecorations(view);
			}

			update(update: ViewUpdate): void {
				if (
					update.docChanged ||
					update.selectionSet ||
					update.startState.field(focusScopeField) !== update.state.field(focusScopeField)
				) {
					this.decorations = buildFocusDecorations(update.view);
				}
			}
		},
		{
			decorations: (plugin) => plugin.decorations
		}
	);

	function buildSyntaxDecorations(view: EditorView): DecorationSet {
		const syntax = callbacks.getSyntaxState();
		if (
			!view.state.field(syntaxModeField) ||
			syntax.status.kind !== 'ready' ||
			syntax.text !== view.state.doc.toString()
		) {
			return Decoration.none;
		}
		const builder = new RangeSetBuilder<Decoration>();
		for (const range of syntax.ranges) {
			builder.add(range.from, range.to, SYNTAX_MARKS[range.part]);
		}

		return builder.finish();
	}

	const syntaxPlugin = ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;

			constructor(view: EditorView) {
				this.decorations = buildSyntaxDecorations(view);
			}

			update(update: ViewUpdate): void {
				if (
					update.docChanged ||
					update.transactions.some((transaction) =>
						transaction.effects.some((effect) => effect.is(setSyntaxMode))
					)
				) {
					this.decorations = buildSyntaxDecorations(update.view);
				}
			}
		},
		{
			decorations: (plugin) => plugin.decorations
		}
	);

	function buildNoteDecorations(view: EditorView): DecorationSet {
		const builder = new RangeSetBuilder<Decoration>();
		const activeNoteId = callbacks.getActiveNoteId();
		const ranges = callbacks
			.getNotes()
			.filter((note) => !note.resolved)
			.map((note) => ({
				note,
				range: noteRangeForState(note, view.state)
			}))
			.filter((item): item is { note: WriterNote; range: TextRange } => Boolean(item.range))
			.sort((left, right) => left.range.from - right.range.from);

		for (const { note, range } of ranges) {
			builder.add(
				range.from,
				range.to,
				Decoration.mark({
					attributes: { 'data-writer-note-id': note.id },
					class:
						note.id === activeNoteId
							? 'cm-writer-note-anchor cm-writer-note-anchor-active'
							: 'cm-writer-note-anchor'
				})
			);
		}

		return builder.finish();
	}

	const notePlugin = ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;

			constructor(view: EditorView) {
				this.decorations = buildNoteDecorations(view);
			}

			update(update: ViewUpdate): void {
				if (
					update.docChanged ||
					update.transactions.some((transaction) =>
						transaction.effects.some((effect) => effect.is(refreshNotes))
					)
				) {
					this.decorations = buildNoteDecorations(update.view);
				}
			}
		},
		{
			decorations: (plugin) => plugin.decorations,
			eventHandlers: {
				click: (event) => {
					const target =
						event.target instanceof Element
							? event.target.closest<HTMLElement>('[data-writer-note-id]')
							: null;
					const id = target?.dataset.writerNoteId;

					if (id === undefined) {
						return false;
					}

					callbacks.onActivateNote(id);
					return true;
				}
			}
		}
	);

	const notePositionPlugin = ViewPlugin.fromClass(
		class {
			update(update: ViewUpdate): void {
				if (update.docChanged || update.viewportChanged || update.geometryChanged) {
					callbacks.onScheduleNotePositions();
				}
			}
		},
		{
			eventHandlers: {
				scroll: () => {
					callbacks.onScheduleNotePositions();
					return false;
				}
			}
		}
	);

	return [
		focusScopeField,
		typewriterModeField,
		typewriterAttributes,
		hemingwayModeField,
		workspaceScroll,
		hemingwayFilter,
		syntaxModeField,
		focusPlugin,
		syntaxPlugin,
		headingMarkPlugin,
		notePlugin,
		notePositionPlugin
	];
}
