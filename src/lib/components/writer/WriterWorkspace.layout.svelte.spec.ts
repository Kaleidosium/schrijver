import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { page, userEvent } from 'vite-plus/test/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import WriterWorkspace from './WriterWorkspace.svelte';
import {
	boxInScroller,
	browserZoom,
	clippingAncestor,
	labelStart,
	ringRoom,
	setViewport
} from './writer-test-measure';
import '../../../routes/layout.css';

const scratch = vi.hoisted(() => ({ key: '' }));
vi.mock('#lib/writer-browser.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/writer-browser.js')>();
	return {
		...actual,
		createWriterBrowser: (
			host: Parameters<typeof actual.createWriterBrowser>[0],
			document: Document
		) => actual.createWriterBrowser(host, document, scratch.key)
	};
});
beforeEach(async () => {
	await page.viewport(1280, 800);
	scratch.key = `schrijver-layout-${crypto.randomUUID()}`;
});
afterEach(async () => {
	cleanup();
	await page.viewport(1280, 800);
	localStorage.removeItem(scratch.key);
	vi.unstubAllGlobals();
});

const toolbar = () => page.getByLabelText('Writing controls', { exact: true });
const toolbarButton = (name: string) => toolbar().getByRole('button', { name, exact: true });
const SEARCH_OPTIONS = ['Match case', 'Match whole word', 'Use regular expression'] as const;

/** Every labelled control's box and label start, keyed by its accessible name. */
function geometry(controls: readonly Element[]): Record<string, unknown> {
	return Object.fromEntries(
		controls.map((control) => {
			const box = boxInScroller(control);
			const round = (value: number | undefined) =>
				value === undefined ? undefined : Math.round(value * 100) / 100;
			return [
				control.getAttribute('aria-label') ?? control.textContent?.trim(),
				{
					x: round(box.x),
					y: round(box.y),
					width: round(box.width),
					height: round(box.height),
					label: round(labelStart(control))
				}
			];
		})
	);
}

async function turnMenuRowOn(trigger: string, row: RegExp) {
	await toolbarButton(trigger).click();
	await page.getByRole('menu').getByRole('menuitemcheckbox', { name: row }).click();
	if (document.querySelector('[role="menu"]')) {
		await userEvent.keyboard('{Escape}');
	}
	await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
}

const WINDOWS = [
	{ name: '360px', width: 360, height: 800 },
	{ name: '850px', width: 850, height: 800 },
	{ name: '1280px', width: 1280, height: 800 },
	{ name: '200% zoom on 360px', ...browserZoom(360, 760) },
	{ name: '200% zoom on 1280px', ...browserZoom(1280, 800) }
];

for (const view of WINDOWS) {
	test(`turning a control on moves no box and no label start at ${view.name}`, async () => {
		await setViewport(view.width, view.height);
		await render(WriterWorkspace);
		await userEvent.type(
			page.getByRole('textbox', { name: 'Markdown manuscript' }),
			'The old writer quickly wrote the sentence.'
		);
		const controls = toolbar().getByRole('button').elements();
		for (const control of controls) {
			const name = control.getAttribute('aria-label');
			expect(control.getBoundingClientRect().height, `${name} height`).toBeCloseTo(28, 1);
			expect(labelStart(control), `${name} label start`).toBeCloseTo(9, 1);
		}
		const off = geometry(controls);

		await turnMenuRowOn('Focus', /^Typewriter mode/);
		await turnMenuRowOn('Syntax', /^Show syntax$/);
		await turnMenuRowOn('Style', /^Show style checks$/);
		for (const name of ['Outline', 'Notes', 'Hemingway', 'Find']) {
			await toolbarButton(name).click();
		}
		for (const name of ['Outline', 'Notes', 'Hemingway', 'Find', 'Focus', 'Syntax', 'Style']) {
			await expect.element(toolbarButton(name)).toHaveAttribute('data-mode', 'on');
		}
		expect(geometry(controls), 'toolbar').toEqual(off);

		const options = SEARCH_OPTIONS.map((name) =>
			page.getByRole('button', { name, exact: true }).element()
		);
		const optionsOff = geometry(options);
		// Pressed from the keyboard: at a 320px layout the options run under the search
		// actions, which would take a pointer click. Ticket 20 moves them behind
		// "Search options" below 406px.
		for (const option of options) {
			(option as HTMLElement).focus();
			await userEvent.keyboard(' ');
			await expect.element(option).toHaveAttribute('aria-pressed', 'true');
		}
		expect(geometry(options), 'search options').toEqual(optionsOff);
	});
}

// Today's bars fit from 824px, with Find off and on. Aligning the bars (3xs gaps and
// the xs spacer minimum) brings this to 798px.
test('the toolbar fits without scrolling at 824px, with Find off and on', async () => {
	await setViewport(824, 800);
	await render(WriterWorkspace);
	const scroller = clippingAncestor(toolbarButton('File').element());
	expect(scroller.scrollWidth, 'Find off').toBeLessThanOrEqual(scroller.clientWidth);
	await toolbarButton('Find').click();
	await expect.element(toolbarButton('Find')).toHaveAttribute('data-mode', 'on');
	expect(scroller.scrollWidth, 'Find on').toBeLessThanOrEqual(scroller.clientWidth);
});

for (const width of [360, 850, 1032, 1280]) {
	test(`every toolbar control keeps 3px of ring room at ${width}px`, async () => {
		await setViewport(width, 800);
		await render(WriterWorkspace);
		const cramped = toolbar()
			.getByRole('button')
			.elements()
			.map((control) => [control.getAttribute('aria-label'), ringRoom(control)] as const)
			.filter(([, room]) => room < 3 - 0.01);
		expect(cramped).toEqual([]);
	});
}

/** How close the element's visible text comes to its box's top or bottom edge.
 * Visually hidden text (clipped, like `sr-only`) doesn't count. */
function textInset(element: Element): number {
	const box = element.getBoundingClientRect();
	const hidden = (node: Element | null): boolean => {
		for (let at = node; at && at !== element.parentElement; at = at.parentElement) {
			if (getComputedStyle(at).clipPath !== 'none') {
				return true;
			}
		}
		return false;
	};
	let inset = Number.POSITIVE_INFINITY;
	const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
	for (let text = walker.nextNode(); text; text = walker.nextNode()) {
		if (!text.textContent?.trim() || hidden(text.parentElement)) {
			continue;
		}
		const range = document.createRange();
		range.selectNodeContents(text);
		for (const rect of Array.from(range.getClientRects()).filter((r) => r.width > 0)) {
			inset = Math.min(inset, rect.top - box.top, box.bottom - rect.bottom);
		}
	}
	return inset;
}

for (const view of WINDOWS) {
	test(`text stays 2.6px inside the title line, the controls and the search options at ${view.name}`, async () => {
		await setViewport(view.width, view.height);
		await render(WriterWorkspace);
		await expect.element(page.getByRole('textbox', { name: 'Markdown manuscript' })).toBeVisible();
		await toolbarButton('Find').click();
		const titleLine = page.getByLabelText('Manuscript header', { exact: true }).element();
		const controls = toolbar().getByRole('button').elements();
		const options = SEARCH_OPTIONS.map((name) =>
			page.getByRole('button', { name, exact: true }).element()
		);
		const boxes = [
			{ name: 'title line', element: titleLine, height: 24 },
			...controls.map((element) => ({
				name: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? '',
				element,
				height: 28
			})),
			...options.map((element) => ({
				name: element.getAttribute('aria-label') ?? '',
				element,
				height: 1.45 * 16
			}))
		];

		const measured = boxes
			.map(({ name, element, height }) => ({
				name,
				height: Math.round(element.getBoundingClientRect().height * 100) / 100,
				expected: height,
				inset: textInset(element)
			}))
			.filter(({ inset }) => Number.isFinite(inset));
		expect(measured.length).toBeGreaterThan(SEARCH_OPTIONS.length + 1);
		for (const { name, height, expected, inset } of measured) {
			expect(height, `${name} height`).toBeCloseTo(expected, 1);
			expect(inset, `${name} text inset`).toBeGreaterThanOrEqual(2.6);
		}
	});
}
