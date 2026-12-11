import { EditorView } from '@codemirror/view';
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

const actionBar = () =>
	page.getByLabelText('Formatting and manuscript statistics', { exact: true });
const titleLine = () => page.getByLabelText('Manuscript header', { exact: true });

// The bars' 3xs gaps and the xs spacer minimum fit the toolbar from 798px.
test('the toolbar fits without scrolling at 798px, with Find off and on', async () => {
	await setViewport(798, 800);
	await render(WriterWorkspace);
	const scroller = clippingAncestor(toolbarButton('File').element());
	expect(scroller.scrollWidth, 'Find off').toBeLessThanOrEqual(scroller.clientWidth);
	await toolbarButton('Find').click();
	await expect.element(toolbarButton('Find')).toHaveAttribute('data-mode', 'on');
	expect(scroller.scrollWidth, 'Find on').toBeLessThanOrEqual(scroller.clientWidth);
});

// Bars: 3xs block padding round a 28px control plus a 1px rule; boxes start on the
// bar inset (2xs, or the shell edge plus s) and labels 9px inside them.
for (const view of [
	{ width: 360, bar: 37, inset: 8 },
	{ width: 1280, bar: 39, inset: 100 }
]) {
	test(`the bars are ${view.bar}px tall and start on the ${view.inset}px inset at ${view.width}px`, async () => {
		await setViewport(view.width, 800);
		await render(WriterWorkspace);
		expect(toolbar().element().getBoundingClientRect().height, 'toolbar').toBeCloseTo(view.bar, 1);
		expect(actionBar().element().getBoundingClientRect().height, 'action bar').toBeCloseTo(
			view.bar,
			1
		);
		expect(titleLine().element().getBoundingClientRect().height, 'title line').toBe(24);
		for (const bar of [toolbar(), actionBar(), titleLine()]) {
			const style = getComputedStyle(bar.element());
			expect(Number.parseFloat(style.paddingLeft), 'inset start').toBeCloseTo(view.inset, 1);
			expect(Number.parseFloat(style.paddingRight), 'inset end').toBeCloseTo(view.inset, 1);
		}
		const file = toolbarButton('File').element();
		expect(file.getBoundingClientRect().left, 'File box').toBeCloseTo(view.inset, 1);
		expect(
			file.getBoundingClientRect().left + (labelStart(file) ?? Number.NaN),
			'File label'
		).toBeCloseTo(view.inset + 9, 1);
		const heading = actionBar().getByRole('button', { name: 'Heading options' }).element();
		// The three group dividers keep their 1px even where the action bar scrolls.
		const dividers = Array.from(clippingAncestor(heading).children).filter(
			(child) => child.tagName === 'SPAN' && child.getAttribute('aria-hidden') === 'true'
		);
		expect(dividers.map((divider) => divider.getBoundingClientRect().width)).toEqual([1, 1, 1]);
		expect(heading.getBoundingClientRect().left, 'Heading options box').toBeCloseTo(view.inset, 1);
	});
}

for (const width of [360, 850, 1032, 1280]) {
	test(`every toolbar and action-bar control keeps 3px of ring room at ${width}px`, async () => {
		await setViewport(width, 800);
		await render(WriterWorkspace);
		for (const [name, bar] of [
			['toolbar', toolbar()],
			['action bar', actionBar()]
		] as const) {
			const controls = bar.getByRole('button').elements();
			expect(controls.length, name).toBeGreaterThan(0);
			const cramped = controls
				.map(
					(control) =>
						[
							control.getAttribute('aria-label') ?? control.textContent?.trim(),
							ringRoom(control)
						] as const
				)
				.filter(([, room]) => room < 3 - 0.01);
			expect(cramped, name).toEqual([]);
		}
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

/** A custom length resolved in pixels on the writing surface. */
function resolvedHeight(token: string): number {
	const probe = document.createElement('div');
	probe.style.height = `var(${token})`;
	document.getElementById('writing-surface')?.append(probe);
	const height = probe.getBoundingClientRect().height;
	probe.remove();
	return height;
}

async function openFind() {
	await render(WriterWorkspace);
	await expect.element(page.getByRole('textbox', { name: 'Markdown manuscript' })).toBeVisible();
	await toolbarButton('Find').click();
	await expect.element(page.getByRole('textbox', { name: 'Find', exact: true })).toBeVisible();
}

// Search panel: two 2rem rows, a 3xs row gap and block padding, the bar inset on both
// sides, and one rule, drawn by `.cm-panels-top`. Its height is `--search-panel-height`.
for (const view of [
	{ width: 360, height: 77, inset: 8 },
	{ width: 1280, height: 80, inset: 100 }
]) {
	test(`the search panel is ${view.height}px tall on the ${view.inset}px inset at ${view.width}px`, async () => {
		await setViewport(view.width, 800);
		await openFind();
		const panels = document.querySelector('.cm-panels-top') as HTMLElement;
		const panel = document.querySelector('.cm-zed-search') as HTMLElement;
		const height = panels.getBoundingClientRect().height;
		expect(height, 'panel').toBeCloseTo(view.height, 1);
		expect(height, 'token').toBeCloseTo(resolvedHeight('--search-panel-height'), 1);
		const style = getComputedStyle(panel);
		expect(style.borderBottomWidth, 'one rule').toBe('0px');
		expect(Number.parseFloat(style.paddingLeft), 'inset start').toBeCloseTo(view.inset, 1);
		expect(Number.parseFloat(style.paddingRight), 'inset end').toBeCloseTo(view.inset, 1);
		const field = page.getByRole('textbox', { name: 'Find', exact: true }).element();
		const box = field.closest('.cm-search-input-box') as HTMLElement;
		expect(box.getBoundingClientRect().left, 'Find box').toBeCloseTo(view.inset, 1);
		// The box's 1px border and 0.55rem start padding put the text on the label line.
		expect(field.getBoundingClientRect().left, 'Find text').toBeCloseTo(view.inset + 9.8, 1);
	});
}

for (const width of [360, 850, 1032, 1280]) {
	test(`every search panel control keeps 3px of ring room at ${width}px`, async () => {
		await setViewport(width, 800);
		await openFind();
		const panel = document.querySelector('.cm-zed-search') as HTMLElement;
		const controls = Array.from(panel.querySelectorAll<HTMLElement>('button, input'));
		expect(controls.length).toBeGreaterThan(0);
		const cramped = controls
			.map((control) => {
				// A field's ring is drawn on its box.
				const ringed = control.matches('input')
					? (control.closest('.cm-search-input-box') ?? control)
					: control;
				return [control.getAttribute('aria-label'), ringRoom(ringed)] as const;
			})
			.filter(([, room]) => room < 3 - 0.01);
		expect(cramped).toEqual([]);
	});
}

// Scroll padding: the editor's runs on the shared fluid range, 40 → 56px. While Find is
// open, the top padding clears the panel and 1rem more, so the caret lands below it.
for (const view of [
	{ width: 360, rest: 40, find: 93 },
	{ width: 1280, rest: 56, find: 96 }
]) {
	test(`the scroller's scroll padding is ${view.rest}px, and ${view.find}px under Find, at ${view.width}px`, async () => {
		await setViewport(view.width, 800);
		await openFind();
		const scroller = document.querySelector('.cm-editor .cm-scroller') as HTMLElement;
		expect(Number.parseFloat(getComputedStyle(scroller).scrollPaddingTop), 'Find open').toBeCloseTo(
			view.find,
			1
		);
		await userEvent.keyboard('{Escape}');
		await expect
			.element(page.getByRole('textbox', { name: 'Find', exact: true }))
			.not.toBeInTheDocument();
		const style = getComputedStyle(scroller);
		expect(Number.parseFloat(style.scrollPaddingTop), 'top, Find closed').toBeCloseTo(view.rest, 1);
		expect(Number.parseFloat(style.scrollPaddingBottom), 'bottom, Find closed').toBeCloseTo(
			view.rest,
			1
		);
	});
}

test('with Find open, the caret scrolls into view below the panel', async () => {
	await setViewport(1280, 800);
	await openFind();
	const editor = page
		.getByRole('textbox', { name: 'Markdown manuscript' })
		.element() as HTMLElement;
	const view = EditorView.findFromDOM(editor);
	if (!view) {
		throw new Error('Missing live manuscript editor');
	}
	const paragraph = 'A paragraph in a longer manuscript.';
	const lines = Array.from({ length: 60 }, () => paragraph);
	view.dispatch({ changes: { from: 0, insert: lines.join('\n\n') } });
	const panelBottom = (
		document.querySelector('.cm-panels-top') as HTMLElement
	).getBoundingClientRect().bottom;
	// Put line 40 under the panel, with the caret on it.
	const head = view.state.doc.line(40).from;
	view.dispatch({ selection: { anchor: head } });
	await expect.poll(() => view.coordsAtPos(head)).not.toBeNull();
	const lineTop = view.coordsAtPos(head)?.top ?? 0;
	view.scrollDOM.scrollTop += lineTop - view.scrollDOM.getBoundingClientRect().top - 30;
	await expect.poll(() => view.coordsAtPos(head)?.top ?? 0).toBeLessThan(panelBottom);
	view.focus();
	await userEvent.keyboard('{ArrowRight}{ArrowLeft}');
	await expect
		.poll(() => view.coordsAtPos(view.state.selection.main.head)?.top ?? 0)
		.toBeGreaterThanOrEqual(panelBottom);
});
