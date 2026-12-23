import { syntaxTree } from '@codemirror/language';
import {
	EditorState,
	RangeSetBuilder,
	StateEffect,
	type StateEffectType,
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
	resolvedAnnotationPassages,
	type FocusScope,
	type PartOfSpeech,
	type SyntaxRange
} from '#lib/writer-editor-rules.js';
import type { WriterNote } from '#lib/writer-manuscript.js';
import { activeParagraphRange, activeSentenceRange, type TextRange } from '#lib/writing.js';
import type { ToolAnalysis } from './writer-analysis.svelte';

/** A setting the workspace owns, mirrored in the editor state through its one effect. */
function settingField<Value>(setting: StateEffectType<Value>, initial: Value): StateField<Value> {
	return StateField.define({
		create: () => initial,
		update: (value, transaction) =>
			transaction.effects.find((effect) => effect.is(setting))?.value ?? value
	});
}

export const setFocusScope = StateEffect.define<FocusScope>();
export const focusScopeField = settingField(setFocusScope, 'all');

export const setTypewriterMode = StateEffect.define<boolean>();
export const typewriterModeField = settingField(setTypewriterMode, false);

export const typewriterAttributes = EditorView.editorAttributes.compute(
	[typewriterModeField],
	(state) => (state.field(typewriterModeField) ? { class: 'cm-typewriter' } : {})
);

export const setHemingwayMode = StateEffect.define<boolean>();
export const hemingwayModeField = settingField(setHemingwayMode, false);

export const setSyntaxMode = StateEffect.define<boolean>();
export const syntaxModeField = settingField(setSyntaxMode, false);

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
			// Long manuscripts are parsed in the background, after the first draw.
			if (
				update.docChanged ||
				update.viewportChanged ||
				syntaxTree(update.startState) !== syntaxTree(update.state)
			) {
				this.decorations = buildHeadingDecorations(update.view);
			}
		}
	},
	{
		decorations: (plugin) => plugin.decorations
	}
);

/** A glide covers about two thirds of the distance left every this many milliseconds. */
const GLIDE_MS = 40;

/**
 * Smooth scrolling for every scroll CodeMirror makes. CSS can't do it, because CodeMirror needs
 * its `scrollTop` writes to land at once. So CodeMirror scrolls as usual, and before the browser
 * paints, this rewinds and glides to the same place with one plain write per frame.
 */
export const smoothScroll = ViewPlugin.fromClass(
	class {
		readonly view: EditorView;
		/** Where the glide starts, set only while CodeMirror's own scroll is under way. */
		from: number | undefined;
		/** The goal is kept relative to a line, since line heights above it are estimates. */
		goal = { head: 0, offset: 0 };
		frame = 0;
		steppedAt = 0;

		constructor(view: EditorView) {
			this.view = view;
			// The reader taking over the scroll ends the glide.
			view.scrollDOM.addEventListener('wheel', this.stop, { passive: true });
			view.scrollDOM.addEventListener('pointerdown', this.stop);
		}

		update(update: ViewUpdate): void {
			// The edit moves the goal, and asks for a scroll of its own.
			if (update.docChanged) {
				this.stop();
			}
		}

		destroy(): void {
			this.stop();
			this.view.scrollDOM.removeEventListener('wheel', this.stop);
			this.view.scrollDOM.removeEventListener('pointerdown', this.stop);
		}

		readonly stop = (): void => {
			this.from = undefined;
			cancelAnimationFrame(this.frame);
		};

		start(head: number): void {
			if (this.from === undefined) {
				this.from = this.view.scrollDOM.scrollTop;
				queueMicrotask(() => this.rewind());
			}
			this.goal.head = head;
		}

		rewind(): void {
			if (this.from === undefined) {
				return;
			}
			const { from, view, goal } = this;
			const { scrollTop, clientHeight } = view.scrollDOM;
			this.stop();
			if (scrollTop === from) {
				return;
			}
			goal.offset = scrollTop - view.lineBlockAt(goal.head).top;
			// A long jump glides over its last screenful only.
			this.scrollTo(Math.max(scrollTop - clientHeight, Math.min(from, scrollTop + clientHeight)));
			this.steppedAt = Math.max(this.steppedAt, performance.now() - 1000 / 60);
			this.step();
		}

		step(): void {
			const { scrollTop } = this.view.scrollDOM;
			const left = this.view.lineBlockAt(this.goal.head).top + this.goal.offset - scrollTop;
			const now = performance.now();
			const share = 1 - Math.exp((this.steppedAt - now) / GLIDE_MS);
			this.steppedAt = now;
			// Some browsers drop fractions of a pixel, so a step is never less than one.
			const moved = this.scrollTo(
				scrollTop + Math.sign(left) * Math.min(Math.abs(left), Math.max(1, share * Math.abs(left)))
			);
			if (moved && Math.abs(left) > 1) {
				this.frame = requestAnimationFrame(() => this.step());
			}
		}

		scrollTo(top: number): boolean {
			const { view } = this;
			const before = view.scrollDOM.scrollTop;
			view.scrollDOM.scrollTop = top;
			const moved = view.scrollDOM.scrollTop !== before;
			// Reading the layout draws the lines now in view before the paint, not a frame after it.
			view.requestMeasure();
			view.lineBlockAtHeight(0);
			return moved;
		}
	},
	{
		provide: (plugin) =>
			EditorView.scrollHandler.of((view, range) => {
				if (matchMedia('(prefers-reduced-motion: no-preference)').matches) {
					view.plugin(plugin)?.start(range.head);
				}
				return false;
			})
	}
);

export interface WorkspaceEditorExtensionCallbacks {
	readonly isLoadingManuscript: () => boolean;
	readonly sentenceSegmenter: Intl.Segmenter;
	readonly getSyntax: () => ToolAnalysis<SyntaxRange>;
	readonly getNotes: () => readonly WriterNote[];
	readonly getActiveNoteId: () => string | undefined;
	readonly onActivateNote: (id: string) => void;
	readonly onScheduleNotePositions: () => void;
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
				: activeSentenceRange(text, view.state.selection.main.head, callbacks.sentenceSegmenter);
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
		const syntax = callbacks.getSyntax();
		if (
			!view.state.field(syntaxModeField) ||
			syntax.kind !== 'ready' ||
			!syntax.doc.eq(view.state.doc)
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
		const openNotes = callbacks.getNotes().filter((note) => !note.resolved);
		const passages = resolvedAnnotationPassages(openNotes, view.state.doc.toString());

		for (const { id, from, to } of passages.sort((left, right) => left.from - right.from)) {
			builder.add(
				from,
				to,
				Decoration.mark({
					attributes: { 'data-writer-note-id': id },
					class:
						id === activeNoteId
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
		smoothScroll,
		hemingwayFilter,
		syntaxModeField,
		focusPlugin,
		syntaxPlugin,
		headingMarkPlugin,
		notePlugin,
		notePositionPlugin
	];
}
