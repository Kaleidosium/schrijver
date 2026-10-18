// Checked by svelte-check; never executed by the application.
import { toggleHeading, toggleInlineFormat, type MarkdownEditorContext } from './writer-commands';

function closedCommandInputs(view: MarkdownEditorContext, level: number, delimiter: string): void {
	// @ts-expect-error Arbitrary numbers cannot enter the supported heading protocol.
	toggleHeading(view, level);
	// @ts-expect-error Arbitrary delimiters cannot enter the supported inline protocol.
	toggleInlineFormat(view, delimiter);
	// @ts-expect-error Heading 7 is outside the supported Markdown variants.
	toggleHeading(view, 7);
	// @ts-expect-error The supported inline styles have no separate closing delimiter.
	toggleInlineFormat(view, '**', '*');
}
void closedCommandInputs;
