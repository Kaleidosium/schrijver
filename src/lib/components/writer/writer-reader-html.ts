import type { Attachment } from 'svelte/attachments';

// A manuscript comes from a file the writer opened, so the HTML rendered from it is untrusted.
// The native Sanitizer's empty config removes only what is XSS-unsafe (scripts, event
// handlers, `javascript:` URLs, frames) and keeps footnote ids, data attributes, task
// checkboxes and images. Where the Sanitizer API is missing (Safari), DOMPurify's defaults
// do the same; it is a separate chunk loaded only there.

// TypeScript 6's DOM library predates `Element.setHTML()`.
interface SanitizingElement extends Element {
	setHTML(html: string, options: { readonly sanitizer: SanitizerConfig }): void;
}

type Purify = (typeof import('dompurify'))['default'];

let purify: Promise<Purify> | undefined;

function loadPurify(): Promise<Purify> {
	purify ??= import('dompurify').then(
		(module) => module.default,
		(error: unknown) => {
			// A failed chunk load is retried on the next render instead of being cached.
			purify = undefined;
			throw error;
		}
	);
	return purify;
}

export function sanitizedHtml(html: string): Attachment<HTMLElement> {
	return (element) => {
		const { setHTML } = element as Partial<SanitizingElement>;
		if (setHTML) {
			setHTML.call(element, html, { sanitizer: {} });
			return;
		}
		let current = true;
		element.replaceChildren();
		loadPurify().then(
			(DOMPurify) => {
				if (current) {
					element.replaceChildren(DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true }) ?? '');
				}
			},
			(error: unknown) => {
				console.error('Could not load the HTML sanitizer.', error);
			}
		);
		return () => {
			current = false;
		};
	};
}

// Shows copies of `source`'s children, so nodes that were already sanitized are never
// serialized and parsed again.
export function clonedChildren(source: Node): Attachment<HTMLElement> {
	return (element) => {
		element.replaceChildren(...Array.from(source.cloneNode(true).childNodes));
	};
}
