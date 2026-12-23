import { EditorView } from '@codemirror/view';
import { getFormatForDisplay } from '@tanstack/svelte-hotkeys';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { cdp, page, userEvent } from 'vite-plus/test/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import WriterWorkspace from './WriterWorkspace.svelte';
import {
	boxInScroller,
	browserZoom,
	clippingAncestor,
	computedColour,
	labelStart,
	ringRoom,
	setTextSize,
	setViewport,
	storeEditorZoom
} from './writer-test-measure';
import { DEFAULT_ZOOM } from './writer-preferences';
import '../../../routes/layout.css';
const formatForDisplay = getFormatForDisplay();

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
	storeEditorZoom(DEFAULT_ZOOM);
	await setTextSize(16);
	vi.unstubAllGlobals();
});

const toolbar = () => page.getByLabelText('Writing controls', { exact: true });
const toolbarButton = (name: string) => toolbar().getByRole('button', { name, exact: true });
const SEARCH_OPTIONS = ['Match case', 'Match whole word', 'Use regular expression'] as const;
const searchOptionsButton = () => page.getByRole('button', { name: 'Search options', exact: true });
// The options group, which is the popover below a 13rem Find box.
const searchOptionsPopover = () => page.getByRole('group', { name: 'Search options', exact: true });
/** Whether the Find box is under 13rem, so the options sit behind "Search options". */
const optionsNarrow = () =>
	document.querySelector('.cm-search-options-btn')?.checkVisibility() ?? false;
const popoverOpen = () =>
	document.querySelector('.cm-search-input-toggles')?.matches(':popover-open') ?? false;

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

		// Below a 13rem Find box the options sit in the popover behind "Search options",
		// which takes the chip once one is on.
		const optionsButton = document.querySelector('.cm-search-options-btn') as HTMLElement;
		const narrow = optionsNarrow();
		const optionsButtonOff = geometry([optionsButton]);
		if (narrow) {
			await searchOptionsButton().click();
			await expect.element(searchOptionsPopover()).toBeVisible();
		}
		const options = SEARCH_OPTIONS.map((name) =>
			page.getByRole('button', { name, exact: true }).element()
		);
		const optionsOff = geometry(options);
		for (const option of options) {
			(option as HTMLElement).focus();
			await userEvent.keyboard(' ');
			await expect.element(option).toHaveAttribute('aria-pressed', 'true');
		}
		expect(geometry(options), 'search options').toEqual(optionsOff);
		if (narrow) {
			await userEvent.keyboard('{Escape}');
			await expect.poll(popoverOpen).toBe(false);
			expect(geometry([optionsButton]), 'Search options').toEqual(optionsButtonOff);
		}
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
		await expect.element(page.getByRole('textbox', { name: 'Find', exact: true })).toBeVisible();
		if (optionsNarrow()) {
			await searchOptionsButton().click();
			await expect.element(searchOptionsPopover()).toBeVisible();
		}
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
		// Below a 13rem Find box the options are measured in their open popover.
		if (optionsNarrow()) {
			await searchOptionsButton().click();
			await expect.element(searchOptionsPopover()).toBeVisible();
		}
		const controls = Array.from(panel.querySelectorAll<HTMLElement>('button, input')).filter(
			(control) => control.checkVisibility()
		);
		expect(controls.length).toBe(width < 406 ? 11 : 10);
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

// The Find options switch: Aa, wd and .* sit in the Find box while it is at least
// 13rem wide (from 406px), and in a popover behind "Search options" below that.
const modifier = navigator.platform.includes('Mac') ? 'Meta' : 'Control';

/** Each option's name, pressed state and shortcut, in order. */
function optionStates(): { name: string; pressed: string | null; title: string }[] {
	return searchOptionsPopover()
		.getByRole('button')
		.elements()
		.map((option) => ({
			name: option.getAttribute('aria-label') ?? '',
			pressed: option.getAttribute('aria-pressed'),
			title: option.getAttribute('title') ?? ''
		}));
}

/** The panel's height and the count badge's width, which no mode or state changes. */
function panelGeometry(): { panel: number; badge: number } {
	return {
		panel: (document.querySelector('.cm-panels-top') as HTMLElement).getBoundingClientRect().height,
		badge: (document.querySelector('.cm-search-count-badge') as HTMLElement).getBoundingClientRect()
			.width
	};
}

const OPTION_STATES = [
	{ name: 'Match case', title: `Match case (${formatForDisplay('Mod+Alt+C')})` },
	{ name: 'Match whole word', title: `Match whole word (${formatForDisplay('Mod+Alt+W')})` },
	{
		name: 'Use regular expression',
		title: `Use regular expression (${formatForDisplay('Mod+Alt+R')})`
	}
];
for (const mode of [
	{ width: 1280, narrow: false },
	{ width: 360, narrow: true }
]) {
	test(`the Find options keep their names, pressed states and shortcuts at ${mode.width}px`, async () => {
		await setViewport(mode.width, 800);
		await openFind();
		const geometryAtRest = panelGeometry();
		if (mode.narrow) {
			await expect.element(searchOptionsButton()).toBeVisible();
			await expect.element(searchOptionsPopover()).not.toBeInTheDocument();
			await searchOptionsButton().click();
		} else {
			await expect.element(searchOptionsButton()).not.toBeInTheDocument();
		}
		await expect.element(searchOptionsPopover()).toBeVisible();
		expect(optionStates()).toEqual(OPTION_STATES.map((state) => ({ ...state, pressed: 'false' })));
		expect(panelGeometry(), 'popover open').toEqual(geometryAtRest);
		if (mode.narrow) {
			await userEvent.keyboard('{Escape}');
			await expect.poll(popoverOpen).toBe(false);
		}

		// The shortcuts work from the Find field whether or not the options show.
		await page.getByRole('textbox', { name: 'Find', exact: true }).click();
		for (const key of ['c', 'w', 'r']) {
			await userEvent.keyboard(`{${modifier}>}{Alt>}${key}{/Alt}{/${modifier}}`);
		}
		if (mode.narrow) {
			await searchOptionsButton().click();
		}
		await expect.element(searchOptionsPopover()).toBeVisible();
		expect(optionStates()).toEqual(OPTION_STATES.map((state) => ({ ...state, pressed: 'true' })));
		expect(panelGeometry(), 'options on').toEqual(geometryAtRest);
	});
}

for (const view of [
	{ name: '360px', width: 360, height: 760 },
	{ name: '200% zoom on 360px', ...browserZoom(360, 760) }
]) {
	test(`the Search options popover opens below its button, right edges aligned, at ${view.name}`, async () => {
		await setViewport(view.width, view.height);
		await openFind();
		// At 200% zoom the page lays out at 320px, and a pointer click scrolls it sideways.
		window.scrollTo({ left: 0, top: 0, behavior: 'instant' });
		(searchOptionsButton().element() as HTMLElement).click();
		await expect.element(searchOptionsPopover()).toBeVisible();
		const button = searchOptionsButton().element().getBoundingClientRect();
		const popover = searchOptionsPopover().element();
		const box = popover.getBoundingClientRect();
		expect(Math.abs(box.right - button.right), 'right edges').toBeLessThanOrEqual(1);
		const gap = Number.parseFloat(getComputedStyle(popover).marginTop);
		expect(gap, '3xs gap').toBeCloseTo(resolvedHeight('--spacing-3xs'), 1);
		expect(box.top - button.bottom, 'below the button').toBeCloseTo(gap, 1);
		for (const option of searchOptionsPopover().getByRole('button').elements()) {
			expect(ringRoom(option), option.getAttribute('aria-label') ?? '').toBeGreaterThanOrEqual(
				3 - 0.01
			);
		}
	});
}

test('Escape closes the Search options popover with focus on its button', async () => {
	await setViewport(360, 760);
	await openFind();
	await searchOptionsButton().click();
	await expect.element(searchOptionsPopover()).toBeVisible();
	const matchCase = page.getByRole('button', { name: 'Match case', exact: true });
	await matchCase.click();
	await expect.element(matchCase).toHaveFocus();
	await userEvent.keyboard('{Escape}');
	await expect.poll(popoverOpen).toBe(false);
	await expect.element(searchOptionsButton()).toHaveFocus();
	// The panel stays open; the next Escape closes it.
	await expect.element(page.getByRole('textbox', { name: 'Find', exact: true })).toBeVisible();
	await userEvent.keyboard('{Escape}');
	await expect
		.element(page.getByRole('textbox', { name: 'Find', exact: true }))
		.not.toBeInTheDocument();
});

test('an outside click closes the Search options popover and keeps the focus it gave', async () => {
	await setViewport(360, 760);
	await openFind();
	await searchOptionsButton().click();
	await expect.element(searchOptionsPopover()).toBeVisible();
	const replace = page.getByRole('textbox', { name: 'Replace', exact: true });
	// Clear of the popover, which hangs over the Replace field's end.
	await replace.click({ position: { x: 8, y: 8 } });
	await expect.poll(popoverOpen).toBe(false);
	await expect.element(replace).toHaveFocus();
});

// The Find field holds 10 query characters at 200% zoom on a 360px window.
function queryCharacters(field: HTMLInputElement): number {
	const probe = document.createElement('span');
	probe.style.font = getComputedStyle(field).font;
	probe.style.position = 'absolute';
	probe.style.whiteSpace = 'pre';
	probe.textContent = '0'.repeat(10);
	document.body.append(probe);
	const tenZeros = probe.getBoundingClientRect().width;
	probe.remove();
	return (field.getBoundingClientRect().width / tenZeros) * 10;
}

test('the Find field is 123.6px at 360px and holds 10 characters at 200% zoom', async () => {
	await setViewport(360, 760);
	await openFind();
	const field = page
		.getByRole('textbox', { name: 'Find', exact: true })
		.element() as HTMLInputElement;
	expect(field.getBoundingClientRect().width, '360px').toBeCloseTo(123.6, 0);
	const zoomed = browserZoom(360, 760);
	await setViewport(zoomed.width, zoomed.height);
	await expect
		.poll(() => queryCharacters(field), { message: '200% zoom' })
		.toBeGreaterThanOrEqual(10);
});

// At 200% text size the Find row needs 20rem for a 10-character field beside its
// actions. Below that each field and its actions take a row, and the scroll padding and
// the rails follow the taller panel.
for (const view of [
	{ width: 360, rows: 4 },
	{ width: 640, rows: 2 }
]) {
	test(`the search panel has ${view.rows} rows at 200% text size on ${view.width}px`, async () => {
		await setViewport(view.width, 760);
		await setTextSize(32);
		await openFind();
		await toolbarButton('Notes').click();
		const panels = document.querySelector('.cm-panels-top') as HTMLElement;
		const height = panels.getBoundingClientRect().height;
		const rows =
			(height - 1 - 2 * resolvedHeight('--spacing-3xs') + resolvedHeight('--spacing-3xs')) /
			(64 + resolvedHeight('--spacing-3xs'));
		expect(rows, 'rows').toBeCloseTo(view.rows, 1);
		expect(height, 'token').toBeCloseTo(resolvedHeight('--search-panel-height'), 1);
		const scroller = document.querySelector('.cm-editor .cm-scroller') as HTMLElement;
		expect(
			Number.parseFloat(getComputedStyle(scroller).scrollPaddingTop),
			'scroll padding'
		).toBeCloseTo(height + 32, 1);
		const rail = document.querySelector('[data-rail="notes"]') as HTMLElement;
		expect(rail.getBoundingClientRect().top, 'rail top').toBeCloseTo(
			panels.getBoundingClientRect().bottom,
			1
		);
		const field = page
			.getByRole('textbox', { name: 'Find', exact: true })
			.element() as HTMLInputElement;
		expect(queryCharacters(field), 'Find field').toBeGreaterThanOrEqual(10);
		const options = searchOptionsButton().element().getBoundingClientRect();
		const select = page
			.getByRole('button', { name: 'Select all matches' })
			.element()
			.getBoundingClientRect();
		const overlap =
			options.right > select.left &&
			select.right > options.left &&
			options.bottom > select.top &&
			select.bottom > options.top;
		expect(overlap, 'Search options clear of Select all').toBe(false);
		await searchOptionsButton().click();
		await expect.element(searchOptionsPopover()).toBeVisible();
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

const rail = (name: 'outline' | 'notes') =>
	document.querySelector<HTMLElement>(`[data-rail="${name}"]`) as HTMLElement;
const railHeading = (name: 'outline' | 'notes') => rail(name).querySelector('h2') as HTMLElement;
const outlineRows = () => Array.from(rail('outline').querySelectorAll<HTMLElement>('nav button'));
function outlineRow(index: number): HTMLElement {
	const row = outlineRows()[index];
	if (!row) {
		throw new Error(`Missing outline row ${index}`);
	}
	return row;
}

/** Where the element's first glyph starts, in the viewport. */
function textStart(element: Element): number {
	return element.getBoundingClientRect().left + (labelStart(element) ?? Number.NaN);
}

/** How far the element's text starts inside the rail's padding box. */
function railTextInset(name: 'outline' | 'notes', element: Element): number {
	const box = rail(name);
	return textStart(element) - (box.getBoundingClientRect().left + box.clientLeft);
}

/** The top of the element's first line of glyphs. */
function glyphTop(element: Element): number {
	const range = document.createRange();
	range.selectNodeContents(element);
	return range.getClientRects()[0]?.top ?? Number.NaN;
}

/** Both rails open over a manuscript with a first- and a sixth-level heading, and one
 * manuscript note. */
async function openRails() {
	await render(WriterWorkspace);
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await expect.element(editor).toBeVisible();
	const view = EditorView.findFromDOM(editor.element() as HTMLElement);
	if (!view) {
		throw new Error('Missing live manuscript editor');
	}
	view.dispatch({ changes: { from: 0, insert: '# One\n\nText.\n\n###### Six\n\nMore text.' } });
	await toolbarButton('Outline').click();
	await toolbarButton('Notes').click();
	await expect.poll(() => outlineRows().length).toBe(2);
	await page.getByRole('button', { name: 'Add manuscript note', exact: true }).click();
	await expect.poll(() => rail('notes').querySelectorAll('article').length).toBe(1);
}

// Rails: `s` padding puts the headings and the outline row text on the bars' label line;
// rows hang their 0.5rem padding into it and indent by one 2xs a level.
for (const view of [
	{ width: 360, edge: 16, level6: 48 },
	{ width: 1280, edge: 20, level6: 58 }
]) {
	test(`rail text starts ${view.edge}px in, and outline level 6 sits at ${view.level6}px, at ${view.width}px`, async () => {
		await setViewport(view.width, 800);
		await openRails();
		for (const name of ['outline', 'notes'] as const) {
			const style = getComputedStyle(rail(name));
			for (const side of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const) {
				expect(Number.parseFloat(style[side]), `${name} ${side}`).toBeCloseTo(view.edge, 1);
			}
			expect(railTextInset(name, railHeading(name)), `${name} heading`).toBeCloseTo(view.edge, 1);
		}
		const one = outlineRow(0);
		const six = outlineRow(1);
		expect(railTextInset('outline', one), 'level 1 row text').toBeCloseTo(view.edge, 1);
		expect(labelStart(six), 'level 6 row').toBeCloseTo(view.level6, 1);
		expect(glyphTop(railHeading('outline')), 'shared heading line').toBeCloseTo(
			glyphTop(railHeading('notes')),
			1
		);
		for (const name of ['outline', 'notes'] as const) {
			expect(railHeading(name).getBoundingClientRect().height, `${name} header row`).toBeCloseTo(
				28,
				1
			);
		}
	});
}

test('rail text starts within 2px of the toolbar label line at 850px', async () => {
	await setViewport(850, 800);
	await openRails();
	const file = toolbarButton('File').element();
	const labelLine = textStart(file) - toolbar().element().getBoundingClientRect().left;
	for (const name of ['outline', 'notes'] as const) {
		expect(
			Math.abs(railTextInset(name, railHeading(name)) - labelLine),
			`${name} heading`
		).toBeLessThanOrEqual(2);
	}
	expect(
		Math.abs(railTextInset('outline', outlineRow(0)) - labelLine),
		'outline row'
	).toBeLessThanOrEqual(2);
});

// "Add manuscript note" shares the header row in the 320px overlay rail and wraps
// under "Notes" in the narrower docked rail.
for (const view of [
	{ width: 850, wraps: false },
	{ width: 1032, wraps: true }
]) {
	test(`the notes header ${view.wraps ? 'wraps' : 'stays on one row'} at ${view.width}px`, async () => {
		await setViewport(view.width, 800);
		await openRails();
		const heading = railHeading('notes').getBoundingClientRect();
		const add = page
			.getByRole('button', { name: 'Add manuscript note', exact: true })
			.element()
			.getBoundingClientRect();
		if (view.wraps) {
			expect(add.top, 'button below the heading').toBeGreaterThanOrEqual(heading.bottom - 0.01);
			expect(add.left, 'button under the heading').toBeCloseTo(heading.left, 1);
		} else {
			expect(add.top, 'button beside the heading').toBeCloseTo(heading.top, 1);
		}
	});
}

for (const view of [
	{ width: 360, padding: 4 },
	{ width: 1280, padding: 5 }
]) {
	test(`menus have ${view.padding}px of padding all round at ${view.width}px`, async () => {
		await setViewport(view.width, 800);
		await render(WriterWorkspace);
		await toolbarButton('View').click();
		const style = getComputedStyle(page.getByRole('menu').element());
		for (const side of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const) {
			expect(Number.parseFloat(style[side]), side).toBeCloseTo(view.padding, 1);
		}
	});
}

/** Every focusable control in the container, as the element that draws its ring: a
 * CodeMirror field rings its `.cm-editor`. */
function ringCarriers(container: Element): [string, Element][] {
	return Array.from(
		container.querySelectorAll<HTMLElement>('button, a[href], input, [contenteditable="true"]')
	).map((control) => [
		control.getAttribute('aria-label') ?? control.textContent?.trim() ?? control.tagName,
		control.closest('.cm-editor') ?? control
	]);
}

for (const width of [360, 850, 1032, 1280]) {
	test(`every rail and menu control keeps 3px of ring room at ${width}px`, async () => {
		await setViewport(width, 800);
		await openRails();
		const carriers = [...ringCarriers(rail('outline')), ...ringCarriers(rail('notes'))];
		expect(carriers.length).toBeGreaterThan(4);
		await toolbarButton('View').click();
		const menu = page.getByRole('menu').element();
		const items = Array.from(menu.querySelectorAll('[role^="menuitem"]')).map(
			(item) => [item.textContent?.trim() ?? '', item] as [string, Element]
		);
		expect(items.length).toBeGreaterThan(0);
		const cramped = [...carriers, ...items]
			.map(([name, element]) => [name, ringRoom(element)] as const)
			.filter(([, room]) => room < 3 - 0.01);
		expect(cramped).toEqual([]);
	});
}

/** The element's padding, block then inline. */
function blockInline(element: Element): [number, number] {
	const style = getComputedStyle(element);
	return [Number.parseFloat(style.paddingTop), Number.parseFloat(style.paddingLeft)];
}

async function writeManuscript(text: string) {
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await expect.element(editor).toBeVisible();
	const view = EditorView.findFromDOM(editor.element() as HTMLElement);
	if (!view) {
		throw new Error('Missing live manuscript editor');
	}
	view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
}

// Overlays take single sizes: the statistics popover `s`, the lint tooltip and the
// footnote popover `2xs` block and `xs` inline.
for (const view of [
	{ width: 360, s: 16, '2xs': 8, xs: 12 },
	{ width: 1280, s: 20, '2xs': 10, xs: 15 }
]) {
	test(`the statistics popover, lint tooltip and footnote popover take single sizes at ${view.width}px`, async () => {
		await setViewport(view.width, 800);
		await render(WriterWorkspace);
		await writeManuscript(
			'In order to finish, a decision was made by the editor.[^1]\n\n[^1]: A note.'
		);

		await page.getByRole('button', { name: /manuscript statistics$/ }).click();
		await expect.poll(() => document.querySelector('[data-popover-content]')).not.toBeNull();
		const [statsBlock, statsInline] = blockInline(
			document.querySelector('[data-popover-content]') as HTMLElement
		);
		expect(statsBlock, 'statistics block').toBeCloseTo(view.s, 1);
		expect(statsInline, 'statistics inline').toBeCloseTo(view.s, 1);
		await userEvent.keyboard('{Escape}');

		await turnMenuRowOn('Style', /^Show style checks$/);
		await expect.poll(() => document.querySelector('.cm-lintRange')).not.toBeNull();
		await userEvent.hover(document.querySelector('.cm-lintRange') as HTMLElement);
		await expect.poll(() => document.querySelector('.cm-tooltip-lint')).not.toBeNull();
		const [lintBlock, lintInline] = blockInline(
			document.querySelector('.cm-tooltip-lint') as HTMLElement
		);
		expect(lintBlock, 'lint block').toBeCloseTo(view['2xs'], 1);
		expect(lintInline, 'lint inline').toBeCloseTo(view.xs, 1);

		await toolbarButton('View').click();
		await page.getByRole('menuitemcheckbox', { name: /Reader mode/ }).click();
		await userEvent.keyboard('{Escape}');
		await expect.poll(() => document.querySelector('a[data-footnote-ref]')).not.toBeNull();
		await userEvent.hover(document.querySelector('a[data-footnote-ref]') as HTMLElement);
		const footnote = page.getByRole('tooltip');
		await expect.element(footnote).toBeVisible();
		const [noteBlock, noteInline] = blockInline(footnote.element());
		expect(noteBlock, 'footnote block').toBeCloseTo(view['2xs'], 1);
		expect(noteInline, 'footnote inline').toBeCloseTo(view.xs, 1);
	});
}

// The footnote popover keeps 1rem from the viewport's edges and opens above its
// reference only when its measured height plus the 8px gap fits there.
const LONG_NOTE = Array.from(
	{ length: 14 },
	(_, i) => `Sentence ${i + 1} of the long note keeps going past the box.`
).join(' ');

async function readFootnotes() {
	await render(WriterWorkspace);
	await writeManuscript(
		[
			'Left.[^left] Right.[^right] Long.[^long]',
			'[^left]: A short note.',
			'[^right]: A short note.',
			`[^long]: ${LONG_NOTE}`
		].join('\n\n')
	);
	await toolbarButton('View').click();
	await page.getByRole('menuitemcheckbox', { name: /Reader mode/ }).click();
	await userEvent.keyboard('{Escape}');
	await expect
		.poll(() => document.querySelectorAll('[data-reader-mode] a[data-footnote-ref]').length)
		.toBe(3);
}

/** Pin footnote reference `index` at a fixed spot, hover it, and return both boxes. */
async function hoverFootnote(
	index: number,
	spot: Partial<CSSStyleDeclaration>
): Promise<{ reference: DOMRect; popover: DOMRect }> {
	const reference = document.querySelectorAll<HTMLElement>(
		'[data-reader-mode] a[data-footnote-ref]'
	)[index];
	if (!reference) {
		throw new Error(`Missing footnote reference ${index}`);
	}
	// `sup` sets no line height, so a pinned reference needs its own to keep a box.
	Object.assign(reference.style, { position: 'fixed', zIndex: '60', lineHeight: '1.5' }, spot);
	await userEvent.hover(reference);
	const tooltip = page.getByRole('tooltip');
	await expect.element(tooltip).toBeVisible();
	await new Promise(requestAnimationFrame);
	await new Promise(requestAnimationFrame);
	return {
		reference: reference.getBoundingClientRect(),
		popover: tooltip.element().getBoundingClientRect()
	};
}

for (const width of [320, 360, 384, 850, 1280]) {
	test(`the footnote popover keeps 16px from both viewport edges at ${width}px`, async () => {
		await setViewport(width, 800);
		await readFootnotes();
		// 24px in from each edge: near enough that the centre clamps at every width, and clear
		// of the reader's scrollbar, which would take the hover.
		for (const [index, side, spot] of [
			[0, 'left', { left: '24px', top: '400px' }],
			[1, 'right', { right: '24px', top: '400px' }]
		] as const) {
			const { popover } = await hoverFootnote(index, spot);
			const clear = { left: popover.left, right: window.innerWidth - popover.right };
			expect(clear.left, `${side} reference, left clearance`).toBeGreaterThanOrEqual(15.99);
			expect(clear.right, `${side} reference, right clearance`).toBeGreaterThanOrEqual(15.99);
			expect(clear[side], `${side} reference, near clearance`).toBeCloseTo(16, 1);
		}
	});
}

// Leaving the popover clears it, so the same reference opens it again.
test('a footnote reference opens its popover again after the pointer leaves the popover', async () => {
	await readFootnotes();
	const reference = document.querySelector<HTMLElement>('[data-reader-mode] a[data-footnote-ref]');
	if (!reference) {
		throw new Error('Missing footnote reference');
	}
	const tooltip = page.getByRole('tooltip');
	await userEvent.hover(reference);
	await expect.element(tooltip).toBeVisible();
	await userEvent.hover(tooltip.element());
	await userEvent.hover(toolbarButton('View').element());
	await expect.element(tooltip).not.toBeInTheDocument();
	await userEvent.hover(reference);
	await expect.element(tooltip).toBeVisible();
});

test('a short footnote opens above a reference well below the top', async () => {
	await setViewport(1280, 800);
	await readFootnotes();
	const { reference, popover } = await hoverFootnote(0, { left: '600px', top: '400px' });
	expect(popover.bottom, 'popover bottom').toBeCloseTo(reference.top - 8, 1);
});

test('the tallest footnote opens below a reference 201px from the top, fully in view', async () => {
	await setViewport(1280, 800);
	await readFootnotes();
	const { reference, popover } = await hoverFootnote(2, { left: '600px', top: '201px' });
	expect(popover.height, 'tallest box').toBeCloseTo(214, 1);
	expect(popover.top, 'popover top').toBeCloseTo(reference.bottom + 8, 1);
	expect(popover.bottom, 'popover bottom').toBeLessThanOrEqual(window.innerHeight);
});

/** Wait out the padding transition the rails start on the element. */
async function settled(element: Element): Promise<CSSStyleDeclaration> {
	const style = getComputedStyle(element);
	void style.paddingLeft;
	await Promise.all(element.getAnimations().map((animation) => animation.finished));
	return style;
}

function inlinePadding(style: CSSStyleDeclaration): [number, number] {
	return [Number.parseFloat(style.paddingLeft), Number.parseFloat(style.paddingRight)];
}

const DOCKED_TEXT = [
	'# Docked',
	'',
	'The ancient boat drifted quietly past the weathered bridge while she wrote a long sentence that wraps across the whole writing column more than once.',
	'',
	'A short line.'
].join('\n');

/** The manuscript with the named rails open. */
async function openDocked(rails: readonly ('outline' | 'notes')[], text = DOCKED_TEXT) {
	await render(WriterWorkspace);
	await writeManuscript(text);
	for (const name of rails) {
		await toolbarButton(name === 'outline' ? 'Outline' : 'Notes').click();
		await expect.poll(() => document.querySelector(`[data-rail="${name}"]`)).not.toBeNull();
	}
}

// Docked rails narrow the writing column, so no text runs under them.
test('both docked rails pad the column and no line runs under them at 1032px', async () => {
	await setViewport(1032, 800);
	await openDocked(['outline', 'notes']);
	const scroller = document.querySelector('.cm-scroller') as HTMLElement;
	const [left, right] = inlinePadding(await settled(scroller));
	expect(left, 'scroller padding left').toBeCloseTo(224, 1);
	expect(right, 'scroller padding right').toBeCloseTo(224, 1);

	const outlineBox = rail('outline').getBoundingClientRect();
	const notesBox = rail('notes').getBoundingClientRect();
	expect(outlineBox.width, 'outline rail width').toBeCloseTo(224, 1);
	expect(notesBox.width, 'notes rail width').toBeCloseTo(224, 1);

	const lines = Array.from(document.querySelectorAll('.cm-line')).map((line) =>
		line.getBoundingClientRect()
	);
	expect(lines.length).toBeGreaterThan(2);
	expect(Math.min(...lines.map((line) => line.left)), 'text start').toBeCloseTo(252.2, 1);
	expect(Math.max(...lines.map((line) => line.right)), 'text end').toBeCloseTo(779.8, 1);
	for (const line of lines) {
		expect(line.left - outlineBox.right, 'clear of the outline rail').toBeGreaterThanOrEqual(28);
		expect(notesBox.left - line.right, 'clear of the notes rail').toBeGreaterThanOrEqual(28);
	}
});

for (const view of [
	{ width: 1032, rails: ['outline'], padding: [224, 0] },
	{ width: 1032, rails: ['notes'], padding: [0, 224] },
	{ width: 1016, rails: ['outline', 'notes'], padding: [0, 0] }
] as const) {
	test(`${view.rails.join(' and ')} at ${view.width}px pad the column ${view.padding.join(' / ')}px`, async () => {
		await setViewport(view.width, 800);
		await openDocked(view.rails);
		const scroller = document.querySelector('.cm-scroller') as HTMLElement;
		const [left, right] = inlinePadding(await settled(scroller));
		expect(left, 'scroller padding left').toBeCloseTo(view.padding[0], 1);
		expect(right, 'scroller padding right').toBeCloseTo(view.padding[1], 1);
	});
}

test('docked rails are 304px wide and pad the column 304px at 1700px', async () => {
	await setViewport(1700, 800);
	await openDocked(['outline', 'notes']);
	const scroller = document.querySelector('.cm-scroller') as HTMLElement;
	const [left, right] = inlinePadding(await settled(scroller));
	expect(left, 'scroller padding left').toBeCloseTo(304, 1);
	expect(right, 'scroller padding right').toBeCloseTo(304, 1);
	for (const name of ['outline', 'notes'] as const) {
		expect(rail(name).getBoundingClientRect().width, `${name} rail width`).toBeCloseTo(304, 1);
	}
});

test('docked rails pad the reader view at 1032px', async () => {
	await setViewport(1032, 800);
	await openDocked(['outline', 'notes']);
	await toolbarButton('View').click();
	await page.getByRole('menuitemcheckbox', { name: /Reader mode/ }).click();
	await userEvent.keyboard('{Escape}');
	await expect.poll(() => document.querySelector('[data-reader-mode="true"]')).not.toBeNull();
	const reader = document.querySelector('[data-reader-mode="true"]') as HTMLElement;
	const [left, right] = inlinePadding(await settled(reader));
	expect(left, 'reader padding left').toBeCloseTo(224, 1);
	// The reader shows no notes, so the text takes that side back.
	expect(right, 'reader padding right').toBeCloseTo(0, 1);
	expect(document.querySelector('[data-rail="notes"]')).toBeNull();
});

/** Annotate `passage` in the docked manuscript, with both rails open. */
async function annotateDocked(passage: string) {
	await openDocked(['outline', 'notes']);
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	const view = EditorView.findFromDOM(editor.element() as HTMLElement);
	if (!view) {
		throw new Error('Missing live manuscript editor');
	}
	const from = DOCKED_TEXT.indexOf(passage);
	view.dispatch({ selection: { anchor: from, head: from + passage.length } });
	await page.getByRole('button', { name: 'Add annotation', exact: true }).click();
	await expect.poll(() => rail('notes').querySelectorAll('article').length).toBe(1);
}

/** How far the card's top sits below its anchor's top, once both have settled. */
async function cardBelowAnchor(): Promise<number> {
	const card = rail('notes').querySelector('article') as HTMLElement;
	const anchor = document.querySelector('.cm-writer-note-anchor') as HTMLElement;
	await Promise.all(
		[card, rail('notes')].flatMap((element) => element.getAnimations()).map((a) => a.finished)
	);
	return card.getBoundingClientRect().top - anchor.getBoundingClientRect().top;
}

// Docked cards sit level with their anchors, measured against the card list, with Find
// open or closed. The list can't start above the rail header: it starts 94 / 96px below
// the surface, and the first line 77 / 85px, so a first-line card sits 16.7 / 11px low.
for (const view of [
	{ width: 1032, firstLine: 16.7 },
	{ width: 1280, firstLine: 11 }
]) {
	test(`a docked card lines up with its anchor, with Find closed and open, at ${view.width}px`, async () => {
		await setViewport(view.width, 800);
		await annotateDocked('A short line.');
		await expect.poll(cardBelowAnchor).toBeCloseTo(0, 0);
		await toolbarButton('Find').click();
		await expect.element(page.getByRole('textbox', { name: 'Find', exact: true })).toBeVisible();
		await expect.poll(cardBelowAnchor).toBeCloseTo(0, 0);
	});

	test(`a docked card on the first line sits ${view.firstLine}px below its anchor at ${view.width}px`, async () => {
		await setViewport(view.width, 800);
		await annotateDocked('Docked');
		await expect.poll(cardBelowAnchor).toBeCloseTo(view.firstLine, 0);
	});
}

const HEADINGS_TEXT = ['# One', '', 'A line.', '', '###### Six', '', 'Another line.'].join('\n');

/** Where each heading marker's text sits: hanging left of its line, inline at the
 * line's start, or clipped by the scroller's box. */
function markerPlaces(): string[] {
	const scroller = (document.querySelector('.cm-scroller') as Element).getBoundingClientRect();
	return Array.from(document.querySelectorAll('.cm-heading-mark'), (mark) => {
		const range = document.createRange();
		range.selectNodeContents(mark);
		const text = range.getBoundingClientRect();
		const line = (mark.closest('.cm-line') as Element).getBoundingClientRect();
		if (text.left < scroller.left - 0.5 || text.right > scroller.right + 0.5) {
			return `clipped by ${Math.round(scroller.left - text.left)}px`;
		}
		if (text.right <= line.left + 0.5) {
			return 'hangs';
		}
		return text.left >= line.left - 0.5 ? 'inline' : 'overlaps';
	});
}

async function zoomTo(percent: number) {
	for (let zoom = DEFAULT_ZOOM; zoom < percent; zoom += 10) {
		await toolbarButton('View').click();
		await page.getByRole('menuitem', { name: /^Zoom in/ }).click();
		await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
	}
}

// Heading markers hang outside the column only when the scroller is at least 83ch wide
// in its own font, and sit inline otherwise.
test('heading markers hang at 1280px and 100% zoom with the rails closed', async () => {
	await setViewport(1280, 800);
	await render(WriterWorkspace);
	await writeManuscript(HEADINGS_TEXT);
	await expect.poll(markerPlaces).toEqual(['hangs', 'hangs']);
});

test('heading markers sit inline at 1280px after the zoom changes to 150%', async () => {
	await setViewport(1280, 800);
	await render(WriterWorkspace);
	await writeManuscript(HEADINGS_TEXT);
	await expect.poll(markerPlaces).toEqual(['hangs', 'hangs']);
	await zoomTo(150);
	await expect.poll(markerPlaces).toEqual(['inline', 'inline']);
});

test('heading markers sit inline with both rails docked at 1032px', async () => {
	await setViewport(1032, 800);
	await openDocked(['outline', 'notes'], HEADINGS_TEXT);
	await settled(document.querySelector('.cm-scroller') as HTMLElement);
	await expect.poll(markerPlaces).toEqual(['inline', 'inline']);
});

// Chromium keeps a stale container query result when the workspace mounts at a stored
// zoom, so the markers would hang and clip; the workspace evaluates the query again.
for (const width of [1032, 1280]) {
	test(`heading markers sit inline, unclipped, on a mount at a stored 150% zoom at ${width}px`, async () => {
		storeEditorZoom(150);
		await setViewport(width, 800);
		await render(WriterWorkspace);
		await writeManuscript(HEADINGS_TEXT);
		await document.fonts.ready;
		await expect.poll(markerPlaces).toEqual(['inline', 'inline']);
	});
}

// ---- Icons ---------------------------------------------------------------------------

/** The size of a control's icon (its first <svg>) as drawn, in px. */
function iconSize(name: string, control: Element): string {
	const svg = control.querySelector('svg');
	if (!svg) {
		throw new Error(`${name} has no icon`);
	}
	const box = svg.getBoundingClientRect();
	return `${Math.round(box.width * 10) / 10}x${Math.round(box.height * 10) / 10}`;
}

const addAnnotation = () => page.getByRole('button', { name: 'Add annotation', exact: true });

for (const view of [
	{ width: 360, button: 121.1 },
	{ width: 1280, button: 126.8 }
]) {
	test(`"Add annotation" is ${view.button}px wide with its 12px icon at ${view.width}px`, async () => {
		await setViewport(view.width, 800);
		await render(WriterWorkspace);
		const button = addAnnotation().element();
		expect(button.getBoundingClientRect().width).toBeCloseTo(view.button, 1);
		expect(iconSize('Add annotation', button)).toBe('12x12');
	});
}

for (const view of [
	{ name: '200% text size on 360px', width: 360 },
	{ name: '200% text size on 1280px', width: 1280 }
]) {
	test(`icons grow with the labels at ${view.name}`, async () => {
		await setViewport(view.width, 800);
		await setTextSize(32);
		await render(WriterWorkspace);
		const syntax = toolbarButton('Syntax').element();
		await expect.poll(() => syntax.getBoundingClientRect().height).toBeCloseTo(56, 1);
		expect(iconSize('Syntax chevron', syntax)).toBe('28x28');
		const bold = page.getByRole('button', { name: 'Bold', exact: true }).element();
		expect(iconSize('Bold', bold)).toBe('32x32');
		expect(iconSize('Add annotation', addAnnotation().element())).toBe('24x24');
	});
}

for (const view of [
	{ name: '200% zoom on 360px', ...browserZoom(360, 760) },
	{ name: '200% zoom on 1280px', ...browserZoom(1280, 800) }
]) {
	test(`icons keep their CSS sizes at ${view.name}`, async () => {
		await setViewport(view.width, view.height);
		await render(WriterWorkspace);
		await toolbarButton('Find').click();
		await toolbarButton('Notes').click();
		const sizes = Object.fromEntries(
			(
				[
					['Bold', page.getByRole('button', { name: 'Bold', exact: true })],
					['Next match', page.getByRole('button', { name: 'Next match' })],
					['Syntax', toolbarButton('Syntax')],
					['Add annotation', addAnnotation()],
					['Add manuscript note', page.getByRole('button', { name: 'Add manuscript note' })]
				] as const
			).map(([name, control]) => [name, iconSize(name, control.element())])
		);
		expect(sizes).toEqual({
			Bold: '16x16',
			'Next match': '16x16',
			Syntax: '14x14',
			'Add annotation': '12x12',
			'Add manuscript note': '12x12'
		});
	});
}

test('docked cards follow the manuscript past earlier notes', async () => {
	await setViewport(1280, 800);
	await render(WriterWorkspace);
	await writeManuscript(
		Array.from({ length: 40 }, (_, index) => `Line${index + 1}x of the manuscript.`).join('\n\n')
	);
	await toolbarButton('Notes').click();
	const view = EditorView.findFromDOM(
		page.getByRole('textbox', { name: 'Markdown manuscript' }).element() as HTMLElement
	);
	if (!view) {
		throw new Error('Missing manuscript editor');
	}
	const annotate = async (passage: string, count: number) => {
		const from = view.state.doc.toString().indexOf(passage);
		view.dispatch({ selection: { anchor: from, head: from + passage.length } });
		await page.getByRole('button', { name: 'Add annotation', exact: true }).click();
		await expect.poll(() => rail('notes').querySelectorAll('article').length).toBe(count);
	};
	for (const [index, line] of [1, 2, 3, 4, 5, 12].entries()) {
		await annotate(`Line${line}x`, index + 1);
	}
	const lastCard = () => rail('notes').querySelectorAll('article')[5] as HTMLElement;
	const offset = () => {
		const anchor = [...document.querySelectorAll('.cm-writer-note-anchor')].find(
			(element) => element.textContent === 'Line12x'
		);
		return anchor
			? lastCard().getBoundingClientRect().top - anchor.getBoundingClientRect().top
			: Number.NaN;
	};
	// Past the first five passages, with the twelfth line in view.
	view.scrollDOM.scrollTop = 500;
	await expect.poll(offset).toBeCloseTo(0, 0);
	const box = lastCard().getBoundingClientRect();
	expect(box.bottom).toBeLessThan(rail('notes').getBoundingClientRect().bottom);

	// Back at the top the first card is in view again.
	view.scrollDOM.scrollTop = 0;
	const list = rail('notes').querySelector('[data-note-list]')?.parentElement as HTMLElement;
	await expect.poll(() => list.scrollTop).toBe(0);
});

test('at 360px a heading jump and Escape each close the outline over the text', async () => {
	await setViewport(360, 740);
	await render(WriterWorkspace);
	await writeManuscript('# One\n\nText.\n\n## Two');
	const outlineRail = page.getByRole('complementary', { name: 'Outline', exact: true });
	await toolbarButton('Outline').click();
	await page.getByRole('button', { name: 'Two: jump to heading' }).click();
	await expect.element(outlineRail).not.toBeInTheDocument();
	await toolbarButton('Outline').click();
	await expect.element(outlineRail).toBeVisible();
	await userEvent.keyboard('{Escape}');
	await expect.element(outlineRail).not.toBeInTheDocument();
});

for (const width of [360, 1280]) {
	test(`a heading jump scrolls the reader to its heading at ${width}px`, async () => {
		await setViewport(width, 740);
		await render(WriterWorkspace);
		const filler = 'Text.\n\n'.repeat(40);
		await writeManuscript(
			`# One\n\n<h2>Raw</h2>\n\n${filler}## Same\n\n${filler}## Same\n\n${filler}`
		);
		await toolbarButton('Outline').click();
		const modifier = navigator.platform.includes('Mac') ? 'Meta' : 'Control';
		await userEvent.keyboard(`{${modifier}>}{Alt>}p{/Alt}{/${modifier}}`);
		await expect.poll(() => document.querySelector('[data-reader-mode]')).not.toBeNull();
		const reader = document.querySelector('[data-reader-mode]') as HTMLElement;
		await page.getByRole('button', { name: 'Same: jump to heading' }).nth(1).click();
		const heading = reader.querySelectorAll('h2')[2] as HTMLElement;
		await expect.element(heading).toHaveFocus();
		const offset = heading.getBoundingClientRect().top - reader.getBoundingClientRect().top;
		expect(offset).toBeGreaterThanOrEqual(0);
		expect(offset).toBeLessThan(60);
		const outlineRail = page.getByRole('complementary', { name: 'Outline', exact: true });
		if (width === 360) {
			await expect.element(outlineRail).not.toBeInTheDocument();
		} else {
			await expect.element(outlineRail).toBeVisible();
		}
	});
}

test('the on chip keeps its own fill in forced colours', async () => {
	await render(WriterWorkspace);
	await toolbarButton('Outline').click();
	const fill = (name: string) => () =>
		getComputedStyle(toolbarButton(name).element()).backgroundColor;
	await cdp().send('Emulation.setEmulatedMedia', {
		features: [{ name: 'forced-colors', value: 'active' }]
	});
	try {
		await expect.poll(fill('Outline')).toBe(computedColour('backgroundColor', 'Highlight'));
		expect(fill('Notes')()).not.toBe(fill('Outline')());
		// Without this the browser backs the label in the page colour and hides it.
		const chip = getComputedStyle(toolbarButton('Outline').element());
		expect(chip.forcedColorAdjust).toBe('none');
		await expect.poll(() => chip.color).toBe(computedColour('color', 'HighlightText'));
	} finally {
		await cdp().send('Emulation.setEmulatedMedia', { features: [] });
	}
});

test('printing from writing mode shows the whole text and none of the chrome', async () => {
	await render(WriterWorkspace);
	const text = Array.from({ length: 200 }, (_, index) => `Line ${index + 1}`).join('\n');
	await writeManuscript(text);
	await cdp().send('Emulation.setEmulatedMedia', { media: 'print' });
	try {
		window.dispatchEvent(new Event('beforeprint'));
		const main = document.querySelector('#writing-surface') as HTMLElement;
		await expect.poll(() => main.innerText.trim()).toBe(text);
		expect(getComputedStyle(main).overflow).toBe('visible');
		expect(main.getBoundingClientRect().height).toBeGreaterThan(2000);
		expect(document.querySelector('footer')?.checkVisibility()).toBe(false);
		expect(document.querySelector('header')?.checkVisibility()).toBe(false);
		window.dispatchEvent(new Event('afterprint'));
		await expect.poll(() => main.innerText.trim()).toBe('');
	} finally {
		await cdp().send('Emulation.setEmulatedMedia', { media: '' });
	}
});
