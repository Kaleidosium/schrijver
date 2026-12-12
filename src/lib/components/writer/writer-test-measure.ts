/**
 * Shared measuring for the browser presentation and layout specs: computed token
 * colours, the focus ring, label starts, boxes inside scrollers, ring room, the
 * stored editor zoom and the reader's text size.
 */
import { cdp, page } from 'vite-plus/test/browser/context';
import { createWriterPreferences } from './writer-preferences';

/** A token as the browser computes it for one property, read off a probe so the
 * serialisation matches the element it is compared with. */
export function computedColour(
	property: 'backgroundColor' | 'borderTopColor' | 'color' | 'outlineColor',
	value: string
): string {
	const probe = document.createElement('div');
	probe.style.borderStyle = 'solid';
	probe.style.outlineStyle = 'solid';
	probe.style[property] = value;
	document.body.append(probe);
	const result = getComputedStyle(probe)[property];
	probe.remove();
	return result;
}

/** The colours an element paints with, for comparing one state with another. */
export function paint(element: Element): {
	background: string;
	border: string;
	text: string;
	decoration: string;
} {
	const style = getComputedStyle(element);
	return {
		background: style.backgroundColor,
		border: style.borderTopColor,
		text: style.color,
		decoration: style.textDecorationLine
	};
}

/** The element's outline, or `'none'` when it draws none. */
export function outline(element: Element): string {
	const style = getComputedStyle(element);
	if (style.outlineStyle === 'none' || Number.parseFloat(style.outlineWidth) === 0) {
		return 'none';
	}
	return `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor} ${style.outlineOffset}`;
}

/** The one focus ring as `outline()` reports it: 2px `ring`, 1px outside the box. */
export function focusRingOutline(): string {
	return `2px solid ${computedColour('outlineColor', 'var(--color-ring)')} 1px`;
}

/** The nearest ancestor that clips its content, or the root. */
export function clippingAncestor(element: Element): Element {
	for (let node = element.parentElement; node; node = node.parentElement) {
		const style = getComputedStyle(node);
		if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
			return node;
		}
	}
	return document.documentElement;
}

/** The element's box in its clipping ancestor's scrolled content, so a scroll
 * position doesn't count as movement. */
export function boxInScroller(element: Element): {
	x: number;
	y: number;
	width: number;
	height: number;
} {
	const scroller = clippingAncestor(element);
	const outer = scroller.getBoundingClientRect();
	const box = element.getBoundingClientRect();
	return {
		x: box.left - outer.left - scroller.clientLeft + scroller.scrollLeft,
		y: box.top - outer.top - scroller.clientTop + scroller.scrollTop,
		width: box.width,
		height: box.height
	};
}

/** How far the first visible glyph of the element's label starts inside its box. */
export function labelStart(element: Element): number | undefined {
	const box = element.getBoundingClientRect();
	const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
	for (let text = walker.nextNode(); text; text = walker.nextNode()) {
		if (!text.textContent?.trim()) {
			continue;
		}
		const range = document.createRange();
		range.selectNodeContents(text);
		const glyphs = Array.from(range.getClientRects()).find((rect) => rect.width > 0);
		if (glyphs) {
			return glyphs.left - box.left;
		}
	}
	return undefined;
}

/** The clear space around the element inside its clipping ancestor's scrolled
 * content: the room a focus ring has before it is cut off. */
export function ringRoom(element: Element): number {
	const scroller = clippingAncestor(element);
	if (scroller === document.documentElement) {
		return Number.POSITIVE_INFINITY;
	}
	const box = boxInScroller(element);
	return Math.min(
		box.x,
		box.y,
		scroller.scrollWidth - (box.x + box.width),
		scroller.scrollHeight - (box.y + box.height)
	);
}

/** Set the viewport. Vitest caches the last size, so a size equal to the cached
 * one is set by way of another. */
export async function setViewport(width: number, height: number): Promise<void> {
	await page.viewport(width + 1, height);
	await page.viewport(width, height);
}

/** 200% browser zoom of a window: a viewport of half its width and height. */
export function browserZoom(width: number, height: number): { width: number; height: number } {
	return { width: width / 2, height: height / 2 };
}

/** Store the editor zoom the way the workspace persists it, so the next mount
 * starts at `percent`. Storing `DEFAULT_ZOOM` resets it. */
export function storeEditorZoom(percent: number): void {
	createWriterPreferences(() => localStorage).setZoom(percent);
}

/** The reader's default font size: 32 is 200% text size and 16 the default. It
 * outlives the test, so a spec that sets it sets 16 again in `afterEach`. */
export async function setTextSize(standard: number): Promise<void> {
	await cdp().send('Page.setFontSizes', { fontSizes: { standard } });
}

/** An element's opacity as drawn: its own times every ancestor's. */
export function drawnOpacity(element: Element): number {
	let opacity = 1;
	for (let node: Element | null = element; node; node = node.parentElement) {
		opacity *= Number.parseFloat(getComputedStyle(node).opacity);
	}
	return opacity;
}
