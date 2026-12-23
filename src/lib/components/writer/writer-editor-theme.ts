import { HighlightStyle } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';

/** The one transition: `layout.css`'s default duration and easing on `property`. */
function transition(property: string) {
	return {
		transitionProperty: property,
		transitionDuration: 'var(--default-transition-duration)',
		transitionTimingFunction: 'var(--default-transition-timing-function)'
	};
}

export const markdownHighlightStyle = HighlightStyle.define([
	{
		tag: tags.heading,
		color: 'var(--color-ink)',
		fontWeight: '600',
		textDecoration: 'none'
	},
	{ tag: tags.emphasis, fontStyle: 'italic' },
	{ tag: tags.strong, fontWeight: '600' },
	{ tag: tags.strikethrough, textDecoration: 'line-through' },
	{
		tag: [tags.link, tags.url, tags.monospace],
		color: 'var(--color-accent-ink)'
	},
	{
		tag: [tags.processingInstruction, tags.atom, tags.contentSeparator],
		color: 'color-mix(in srgb, var(--color-muted) 55%, var(--color-page))',
		fontStyle: 'normal',
		fontWeight: '400',
		textDecoration: 'none'
	}
]);

export const writerNoteTheme = EditorView.theme({
	'&': {
		width: '100%',
		minHeight: '4.5rem',
		backgroundColor: 'var(--color-page)',
		border: '1px solid var(--color-rule)',
		borderRadius: 'var(--radius-control)',
		padding: 'var(--spacing-3xs) var(--spacing-2xs)',
		color: 'var(--color-ink)',
		fontSize: 'var(--text-field)'
	},
	// A resolved card goes flat and muted. Opacity would take its text below 4.5:1.
	'[data-resolved] &': {
		color: 'var(--color-muted)'
	},
	'&.cm-focused': {
		outline: 'var(--ring-width) solid var(--color-ring)',
		outlineOffset: 'var(--ring-offset)'
	},
	'.cm-scroller': {
		overflow: 'auto',
		fontFamily: 'inherit',
		lineHeight: '1.45'
	},
	'.cm-content': {
		minHeight: '4.5rem',
		padding: '0',
		caretColor: 'transparent'
	},
	'.cm-line': {
		padding: '0'
	},
	'.cm-selectionBackground, .cm-content ::selection': {
		backgroundColor: 'var(--color-selection)'
	},
	'.cm-cursor': {
		borderLeft: '1.5px solid var(--color-accent)',
		borderLeftColor: 'var(--color-accent)'
	},
	'.cm-placeholder': {
		color: 'var(--color-muted)'
	}
});

export const writerTheme = EditorView.theme({
	'&': {
		height: '100%',
		minHeight: '100%',
		backgroundColor: 'transparent',
		color: 'var(--color-ink)'
	},
	'&.cm-focused': {
		outline: 'none'
	},
	'.cm-scroller': {
		containerType: 'size',
		display: 'flex',
		justifyContent: 'center',
		height: '100%',
		minHeight: '100%',
		fontFamily: 'inherit',
		fontSize: 'calc(1.2rem * var(--editor-zoom-factor, 1))',
		lineHeight: '1.75',
		scrollPaddingBlock: 'var(--editor-scroll-space)'
	},
	// Set here rather than as a utility on the host: a layered utility loses to the
	// unlayered `scrollPaddingBlock` above.
	'&:has(.cm-panels-top .cm-search) .cm-scroller': {
		scrollPaddingTop: 'calc(var(--search-panel-height) + 1rem)'
	},
	'.cm-content': {
		flex: '0 1 70ch',
		width: '100%',
		maxWidth: '70ch',
		minHeight: '100%',
		margin: '0 auto',
		padding: 'var(--editor-block-space) var(--editor-inline-space)',
		caretColor: 'var(--color-accent)',
		fontFamily: 'inherit',
		lineHeight: 'inherit'
	},
	'&.cm-typewriter .cm-content': {
		paddingBlock: 'max(var(--editor-block-space), calc(50cqh - 0.875em))'
	},
	'.cm-line': {
		padding: '0',
		fontFamily: 'inherit',
		lineHeight: 'inherit'
	},
	'.cm-selectionBackground, .cm-content ::selection': {
		backgroundColor: 'var(--color-selection)'
	},
	'.cm-cursor': {
		borderLeft: '2px solid var(--color-accent)',
		borderLeftColor: 'var(--color-accent)'
	},
	'.cm-panels': {
		borderColor: 'var(--color-rule)',
		backgroundColor: 'var(--color-page)',
		color: 'var(--color-muted)',
		fontFamily: 'var(--font-sans)'
	},
	'.cm-panels-top': {
		position: 'absolute',
		top: '0',
		left: '0',
		right: '0',
		zIndex: '20',
		borderBottom: '1px solid var(--color-rule)',
		backgroundColor: 'var(--color-page-translucent)',
		backdropFilter: 'blur(var(--blur-translucent))',
		boxShadow: 'var(--shadow-overlay)'
	},
	'.cm-panels-bottom': {
		borderTop: '1px solid var(--color-rule)'
	},
	'.cm-panel': {
		padding: 'var(--spacing-3xs) var(--spacing-xs)'
	},
	'.cm-panel.cm-search': {
		display: 'grid',
		gridTemplateColumns: 'minmax(0, 1fr) auto',
		rowGap: 'var(--spacing-3xs)',
		columnGap: 'var(--spacing-2xs)',
		alignItems: 'center',
		paddingBlock: 'var(--spacing-3xs)',
		paddingInline: 'var(--spacing-bar-inset)',
		backgroundColor: 'transparent',
		lineHeight: '1',
		fontSize: 'var(--text-step-0)'
	},
	'.cm-panel.cm-search br': {
		display: 'none'
	},
	'.cm-search-row, .cm-replace-row': {
		display: 'contents'
	},
	'.cm-search-input-box': {
		display: 'flex',
		alignItems: 'center',
		width: '100%',
		minWidth: '0',
		height: '2rem',
		border: '1px solid var(--color-rule)',
		borderRadius: 'var(--radius-control)',
		backgroundColor: 'var(--color-page)',
		padding: '0 0.25rem 0 0.55rem',
		...transition('border-color, box-shadow'),
		// The Find options switch queries this box (`@container` below).
		containerType: 'inline-size',
		anchorScope: '--search-options'
	},
	'.cm-search-input-box:has(.cm-search-input-field:focus)': {
		outline: 'var(--ring-width) solid var(--color-ring)',
		outlineOffset: 'var(--ring-offset)'
	},
	'.cm-search-input-box:has([aria-invalid="true"])': {
		borderColor: 'var(--color-mark)'
	},
	'.cm-search-input-field': {
		flex: '1 1 0%',
		minWidth: '0',
		height: '100%',
		background: 'transparent',
		border: 'none',
		outline: 'none',
		padding: '0',
		margin: '0',
		fontFamily: 'var(--font-mono)',
		fontSize: 'var(--text-field)',
		color: 'var(--color-ink)'
	},
	'.cm-search-input-field::placeholder': {
		color: 'var(--color-muted)'
	},
	// The options group is an HTML popover. While the Find box is wide it sits in the
	// box, in flow, without the UA's popover box.
	'.cm-search-input-toggles': {
		display: 'flex',
		alignItems: 'center',
		gap: '0.125rem',
		width: 'auto',
		height: 'auto',
		color: 'inherit'
	},
	'.cm-search-input-toggles:not(:popover-open)': {
		position: 'static',
		inset: 'auto',
		margin: '0 0 0 var(--spacing-3xs)',
		padding: '0',
		border: '0',
		background: 'none',
		overflow: 'visible'
	},
	// Open, it sits on the raised float with ring room. Without CSS Anchor Positioning,
	// it keeps UA popover centering instead of being stranded at (0, 0).
	'.cm-search-input-toggles:popover-open': {
		position: 'fixed',
		padding: 'calc(var(--ring-width) + var(--ring-offset))',
		border: '1px solid var(--color-rule)',
		borderRadius: 'var(--radius-surface)',
		backgroundColor: 'var(--color-paper-translucent)',
		backdropFilter: 'blur(var(--blur-translucent))',
		boxShadow: 'var(--shadow-floating)',
		overflow: 'auto'
	},
	// Where anchor positioning is supported, hang below "Search options", right edges
	// aligned, and flip if close to a viewport edge.
	'@supports (position-area: block-end)': {
		'.cm-search-input-toggles:popover-open': {
			inset: 'auto',
			positionAnchor: '--search-options',
			positionArea: 'block-end span-inline-start',
			positionTryFallbacks: 'flip-block, flip-inline, flip-block flip-inline',
			margin: 'var(--spacing-3xs) 0 0'
		}
	},
	'.cm-search-toggle-btn': {
		display: 'inline-flex',
		alignItems: 'center',
		justifyContent: 'center',
		height: '1.45rem',
		minWidth: '1.5rem',
		padding: '0 0.35rem',
		border: '1px solid transparent',
		borderRadius: 'var(--radius-control)',
		background: 'transparent',
		color: 'var(--color-muted)',
		fontFamily: 'inherit',
		fontSize: 'var(--text-step--1)',
		fontWeight: '500',
		cursor: 'pointer',
		userSelect: 'none',
		...transition('background-color, border-color, color')
	},
	'.cm-search-toggle-btn:hover': {
		backgroundColor: 'var(--color-wash)',
		color: 'var(--color-ink)'
	},
	'.cm-search-toggle-btn[aria-pressed="true"]': {
		backgroundColor: 'var(--color-on-fill)',
		borderColor: 'var(--color-on-border)',
		color: 'var(--color-on-text)'
	},
	'.cm-search-toggle-btn[aria-pressed="true"]:hover': {
		backgroundColor: 'var(--color-on-fill-washed)',
		color: 'var(--color-on-text)'
	},
	'.cm-search-toggle-btn:focus-visible': {
		outline: 'var(--ring-width) solid var(--color-ring)',
		outlineOffset: 'var(--ring-offset)'
	},
	'.cm-search-toggle-word .cm-search-word-label': {
		borderBottom: '1.5px solid currentColor',
		lineHeight: '1.1'
	},
	// "Search options": shown only while the Find box is under 13rem.
	'.cm-search-options-btn': {
		display: 'none',
		width: 'var(--size-control)',
		minWidth: 'var(--size-control)',
		padding: '0',
		anchorName: '--search-options'
	},
	// Specific enough to replace the base theme's `.cm-panel.cm-search button` margins.
	'.cm-panel.cm-search .cm-search-input-box .cm-search-options-btn': {
		margin: '0 0 0 var(--spacing-3xs)'
	},
	// The panel's own icons are alone icons on the one stroke; their shapes carry
	// vector-effect: non-scaling-stroke in the markup.
	'.cm-search-options-btn svg, .cm-search-action-btn svg': {
		flexShrink: '0',
		width: 'var(--size-icon)',
		height: 'var(--size-icon)',
		strokeWidth: 'var(--stroke-icon)'
	},
	'@container (width < 13rem)': {
		'.cm-search-options-btn': {
			display: 'inline-flex'
		},
		'.cm-search-input-toggles:not(:popover-open)': {
			display: 'none'
		}
	},
	// Below 20rem (a raised text size on a narrow window) the Find row can't hold a
	// 10-character field beside its actions, so each field and its actions take a 2rem
	// row. `layout.css` gives `--search-panel-height` four rows under the same query.
	'@container writing-surface (width < 20rem)': {
		'.cm-panel.cm-search': {
			gridTemplateColumns: 'minmax(0, 1fr)',
			gridAutoRows: '2rem'
		}
	},
	// Off and open: the wash with ink. On (any option on): the chip, which keeps the
	// one wash when hovered or open.
	'.cm-search-input-box:has(.cm-search-input-toggles:popover-open) .cm-search-options-btn': {
		backgroundColor: 'var(--color-wash)',
		color: 'var(--color-ink)'
	},
	'.cm-search-input-box:has([aria-pressed="true"]) .cm-search-options-btn': {
		backgroundColor: 'var(--color-on-fill)',
		borderColor: 'var(--color-on-border)',
		color: 'var(--color-on-text)'
	},
	'.cm-search-input-box:has([aria-pressed="true"]) .cm-search-options-btn:hover, .cm-search-input-box:has([aria-pressed="true"]):has(.cm-search-input-toggles:popover-open) .cm-search-options-btn':
		{
			backgroundColor: 'var(--color-on-fill-washed)',
			color: 'var(--color-on-text)'
		},
	'.cm-search-actions': {
		display: 'flex',
		alignItems: 'center',
		gap: 'var(--spacing-3xs)',
		flexShrink: '0'
	},
	'.cm-replace-actions': {
		display: 'flex',
		alignItems: 'center',
		gap: 'var(--spacing-3xs)',
		flexShrink: '0',
		justifySelf: 'start'
	},
	'.cm-search-action-btn': {
		display: 'inline-flex',
		alignItems: 'center',
		justifyContent: 'center',
		width: 'var(--size-control)',
		height: 'var(--size-control)',
		padding: '0',
		border: '1px solid transparent',
		borderRadius: 'var(--radius-control)',
		background: 'transparent',
		color: 'var(--color-muted)',
		cursor: 'pointer',
		...transition('background-color, border-color, color')
	},
	'.cm-search-action-btn:hover': {
		backgroundColor: 'var(--color-wash)',
		color: 'var(--color-ink)'
	},
	'.cm-search-action-btn:focus-visible': {
		outline: 'var(--ring-width) solid var(--color-ring)',
		outlineOffset: 'var(--ring-offset)'
	},
	'.cm-search-action-btn[disabled]': {
		cursor: 'default',
		opacity: '0.4',
		pointerEvents: 'none'
	},
	'.cm-search-count-badge': {
		display: 'inline-flex',
		alignItems: 'center',
		justifyContent: 'center',
		minWidth: '3.5em',
		padding: '0 0.25rem',
		fontFamily: 'var(--font-mono)',
		fontSize: 'var(--text-step--1)',
		fontVariantNumeric: 'tabular-nums',
		color: 'var(--color-muted)',
		userSelect: 'none'
	},
	'.cm-search-input-field[aria-invalid="true"]': {
		color: 'var(--color-mark)'
	},
	// The bar separator's values (`WriterSeparator kind="bar"`).
	'.cm-search-v-sep': {
		width: '1px',
		height: '1rem',
		backgroundColor: 'var(--color-rule)',
		flexShrink: '0'
	},
	'.cm-searchMatch': {
		backgroundColor: 'color-mix(in srgb, var(--color-mark) 24%, transparent)'
	},
	'.cm-searchMatch.cm-searchMatch-selected': {
		backgroundColor: 'color-mix(in srgb, var(--color-mark) 36%, transparent)'
	},
	'.cm-tooltip-lint': {
		margin: '0',
		padding: 'var(--spacing-2xs) var(--spacing-xs)',
		border: '1px solid var(--color-rule)',
		borderRadius: 'var(--radius-surface)',
		backgroundColor: 'var(--color-paper-translucent)',
		backdropFilter: 'blur(var(--blur-translucent))',
		boxShadow: 'var(--shadow-floating)',
		color: 'var(--color-ink)',
		fontFamily: 'var(--font-sans)',
		fontSize: 'var(--text-step-0)',
		lineHeight: '1.45',
		listStyle: 'none',
		maxWidth: 'min(22rem, calc(100vw - 2rem))'
	},
	'.cm-tooltip-lint .cm-diagnostic': {
		margin: '0',
		borderLeft: '0',
		backgroundColor: 'transparent',
		color: 'inherit',
		padding: '0'
	},
	'.cm-tooltip-lint .cm-diagnostic + .cm-diagnostic': {
		marginTop: 'var(--spacing-3xs)',
		paddingTop: 'var(--spacing-3xs)',
		borderTop: '1px solid var(--color-rule)'
	},
	'.cm-tooltip-lint .cm-diagnosticText': {
		display: 'block',
		color: 'inherit'
	},
	'.cm-lintRange.cm-prose-diagnostic': {
		backgroundImage: 'none',
		backgroundColor: 'var(--color-diagnostic)',
		borderRadius: 'var(--radius-mark)',
		boxDecorationBreak: 'clone',
		padding: '0 0.04em'
	},
	'.cm-content ::spelling-error': {
		textDecorationLine: 'underline',
		textDecorationStyle: 'dotted',
		textDecorationColor: 'var(--color-mark)',
		textDecorationThickness: '0.08em',
		textUnderlineOffset: '0.16em',
		WebkitTextDecorationLine: 'underline',
		WebkitTextDecorationStyle: 'dotted',
		WebkitTextDecorationColor: 'var(--color-mark)',
		WebkitTextUnderlineOffset: '0.16em'
	},
	'.cm-focus-dim': {
		opacity: '0.18',
		...transition('opacity')
	},
	'.cm-focus-context': {
		opacity: '0.45',
		...transition('opacity')
	},
	'.cm-pos': {
		textDecorationLine: 'none'
	},
	'.cm-pos-adjective': {
		color: 'var(--color-syntax-adjective)'
	},
	'.cm-pos-noun': {
		color: 'var(--color-syntax-noun)'
	},
	'.cm-pos-adverb': {
		color: 'var(--color-syntax-adverb)'
	},
	'.cm-pos-verb': {
		color: 'var(--color-syntax-verb)'
	},
	'.cm-pos-conjunction': {
		color: 'var(--color-syntax-conjunction)'
	},
	'.cm-heading-mark': {
		display: 'inline-block',
		color: 'var(--color-muted)',
		opacity: '0.55',
		whiteSpace: 'pre'
	},
	// Markers hang outside the column only where the scroller has room for them, in its
	// own font. `WriterWorkspace` evaluates this query once more after mounting.
	'@container (min-width: 83ch)': {
		'.cm-heading-mark': {
			position: 'relative',
			left: 'calc(-1 * var(--heading-marker-width))',
			width: '0'
		}
	}
});
