import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { cdp, page, userEvent } from 'vite-plus/test/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import WriterTestApp from './WriterTestApp.svelte';
import WriterWorkspace from './WriterWorkspace.svelte';
import {
	computedColour as computed,
	drawnOpacity,
	focusRingOutline,
	outline,
	paint
} from './writer-test-measure';
import layoutCss from '../../../routes/layout.css?raw';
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
	scratch.key = `schrijver-presentation-${crypto.randomUUID()}`;
});
afterEach(async () => {
	cleanup();
	await page.viewport(1280, 800);
	localStorage.removeItem(scratch.key);
	vi.unstubAllGlobals();
});

function themeTokens(css: string): string[] {
	const start = css.indexOf('@theme static {');
	if (start === -1) {
		throw new Error('layout.css has no @theme static block');
	}
	const block = css.slice(start, css.indexOf('\n}', start)).replace(/\/\*[\s\S]*?\*\//g, '');
	return Array.from(block.matchAll(/(--[\w-]+)\s*:/g), ([, name]) => name ?? '');
}

for (const width of [360, 1280]) {
	test(`every declared token resolves on :root at ${width}px`, async () => {
		await page.viewport(width, 800);
		await render(WriterWorkspace);
		await expect.element(page.getByRole('textbox', { name: 'Markdown manuscript' })).toBeVisible();
		const tokens = themeTokens(layoutCss);
		const root = getComputedStyle(document.documentElement);

		expect(tokens).toEqual(
			expect.arrayContaining([
				'--size-icon',
				'--size-icon-indicator',
				'--size-icon-inline',
				'--stroke-icon',
				'--spacing-m',
				'--spacing-l',
				'--spacing-xl'
			])
		);
		expect(tokens.filter((name) => root.getPropertyValue(name).trim() === '')).toEqual([]);
	});
}

const NAMED_ROLES = ['button', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'link'] as const;
// Approved on 2026-10-20: the failed Syntax and Style triggers keep these names.
const NAME_EXCEPTIONS = ['Retry syntax', 'Retry style'];

// What a sighted reader sees as the label: rendered text without aria-hidden marks (ticks,
// icons, glyphs) or visually hidden text, spaced around boxes as accessible names are.
function visibleText(node: Node, skip?: (element: Element) => boolean): string {
	if (node.nodeType === Node.TEXT_NODE) {
		return node.textContent ?? '';
	}
	if (!(node instanceof Element) || node.getAttribute('aria-hidden') === 'true' || skip?.(node)) {
		return '';
	}
	const style = getComputedStyle(node);
	const box = node.getBoundingClientRect();
	if (
		style.display === 'none' ||
		style.visibility === 'hidden' ||
		(style.display !== 'contents' && box.width <= 1 && box.height <= 1)
	) {
		return '';
	}
	const text = Array.from(node.childNodes, (child) => visibleText(child, skip)).join('');
	return style.display === 'inline' ? text : ` ${text} `;
}

function normalized(text: string): string {
	return text.replace(/\s+/g, ' ').trim();
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// A native title or a bits-ui tooltip, without its shortcut.
async function tooltipLabel(element: HTMLElement | SVGElement): Promise<string | undefined> {
	const title = element.getAttribute('title');
	if (title) {
		return title.replace(/\s*\(.*\)$/, '');
	}
	if (!element.hasAttribute('data-tooltip-trigger')) {
		return undefined;
	}
	element.focus();
	await expect.poll(() => document.querySelector('[data-tooltip-content]')).not.toBeNull();
	const content = document.querySelector('[data-tooltip-content]');
	const label = content
		? normalized(visibleText(content, (child) => child.localName === 'kbd'))
		: '';
	element.blur();
	await expect.poll(() => document.querySelector('[data-tooltip-content]')).toBeNull();
	return label;
}

async function expectLabelsInNames(
	scope: Pick<typeof page, 'getByRole'>,
	labels: Map<Element, string>,
	iconNames: string[]
): Promise<void> {
	for (const role of NAMED_ROLES) {
		for (const element of scope.getByRole(role).elements()) {
			if (
				labels.has(element) ||
				NAME_EXCEPTIONS.includes(element.getAttribute('aria-label') ?? '')
			) {
				continue;
			}
			const label = normalized(visibleText(element));
			labels.set(element, label);
			const named = scope.getByRole(role, { name: new RegExp(`^${escapeRegExp(label)}`) });
			expect(named.elements().includes(element), `${role} "${label}" names itself`).toBe(true);
			const tooltip = label === '' ? await tooltipLabel(element) : undefined;
			if (tooltip !== undefined) {
				iconNames.push(tooltip);
				const byTooltip = scope.getByRole(role, { name: tooltip, exact: true });
				expect(byTooltip.elements().includes(element), `icon-only ${role} "${tooltip}"`).toBe(true);
			}
		}
	}
}

// Both folder-access modes: the File menu's open and save names follow it.
for (const [width, access, picker, saveName] of [360, 1280].flatMap((width) => [
	[width, 'with', vi.fn(), 'Save manuscript as…'] as const,
	[width, 'without', undefined, 'Download manuscript…'] as const
])) {
	test(`every chrome control's name starts with its visible label at ${width}px ${access} folder access`, async () => {
		vi.stubGlobal('showDirectoryPicker', picker);
		await page.viewport(width, 800);
		await render(WriterWorkspace);
		await page.getByRole('button', { name: 'Outline', exact: true }).click();
		await page.getByRole('button', { name: 'Notes', exact: true }).click();
		await page.getByRole('button', { name: 'Find', exact: true }).click();
		await expect.element(page.getByRole('textbox', { name: 'Find', exact: true })).toBeVisible();
		const labels = new Map<Element, string>();
		const iconNames: string[] = [];
		await expectLabelsInNames(page, labels, iconNames);
		for (const trigger of ['File', 'Edit', 'View', 'Focus', 'Syntax', 'Style', 'Heading options']) {
			await page.getByRole('button', { name: trigger, exact: true }).click();
			const menu = page.getByRole('menu');
			await expect.element(menu).toBeVisible();
			await expectLabelsInNames(menu, labels, iconNames);
			await userEvent.keyboard('{Escape}');
			await expect.element(menu).not.toBeInTheDocument();
		}
		// Below a 13rem Find box the search options sit in the Search options popover.
		if (width === 360) {
			await searchOptionsButton().click();
			const options = page.getByRole('group', { name: 'Search options', exact: true });
			await expect.element(options).toBeVisible();
			await expectLabelsInNames(options, labels, iconNames);
		}
		expect([...labels.values()]).toEqual(
			expect.arrayContaining([
				'Find',
				'Add manuscript note',
				'Add annotation',
				'0 words',
				'Action bar',
				'Sentence',
				'Adjectives',
				'Weasel words',
				'Body text'
			])
		);
		expect(iconNames).toEqual(
			expect.arrayContaining(['Bold', 'Footnote', 'Match case', 'Next match', 'Replace all'])
		);
		expect([...labels.values()].filter((label) => label.startsWith(saveName))).toHaveLength(1);
	});
}

// The rails' jump buttons lead with their visible text, live or orphaned.
test('outline rows and annotation cards name themselves by their visible text first', async () => {
	await page.viewport(1280, 800);
	await render(WriterWorkspace);
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await userEvent.type(editor, '# Opening{Enter}{Enter}Selected passage');
	await userEvent.keyboard('{Shift>}{Home}{/Shift}');
	await page.getByRole('button', { name: 'Add annotation', exact: true }).click();
	await expect.element(page.getByRole('textbox', { name: /^Annotation on/ })).toHaveFocus();
	await page.getByRole('button', { name: 'Outline', exact: true }).click();
	const rail = (name: string) => page.getByRole('complementary', { name, exact: true });
	const expectRails = async () => {
		const labels = new Map<Element, string>();
		await expectLabelsInNames(rail('Outline'), labels, []);
		await expectLabelsInNames(rail('Notes'), labels, []);
	};
	await expect
		.element(page.getByRole('button', { name: 'Opening: jump to heading', exact: true }))
		.toBeVisible();
	await expect
		.element(
			page.getByRole('button', { name: '“Selected passage”: jump to annotation', exact: true })
		)
		.toBeVisible();
	await expectRails();

	(editor.element() as HTMLElement).focus();
	await userEvent.keyboard(
		navigator.platform.includes('Mac') ? '{Meta>}a{/Meta}' : '{Control>}a{/Control}'
	);
	await userEvent.keyboard('{Backspace}');
	await expect
		.element(
			page.getByRole('button', { name: 'Passage not found: “Selected passage”', exact: true })
		)
		.toBeVisible();
	await expectRails();
});

const SYNTAX_LEGEND = [
	['Adjectives', 'adjective'],
	['Nouns', 'noun'],
	['Adverbs', 'adverb'],
	['Verbs', 'verb'],
	['Conjunctions', 'conjunction']
] as const;

for (const width of [360, 1280]) {
	test(`the Syntax legend draws each part in the editor's colour at ${width}px`, async () => {
		await page.viewport(width, 800);
		await render(WriterWorkspace);
		const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
		await userEvent.type(
			editor,
			'The old writer quickly wrote a brilliant sentence and then paused.'
		);
		await page.getByRole('button', { name: 'Syntax', exact: true }).click();
		await page.getByRole('menuitemcheckbox', { name: 'Show syntax' }).click();
		for (const [, part] of SYNTAX_LEGEND) {
			await expect.poll(() => document.querySelector(`.cm-pos-${part}`)).not.toBeNull();
		}
		const ink = getComputedStyle(editor.element()).color;

		for (const [label, part] of SYNTAX_LEGEND) {
			const row = page.getByRole('menuitemcheckbox', { name: label, exact: true });
			await expect.element(row).toBeVisible();
			// The innermost span with the label: the row wraps the coloured span in its own.
			const swatch = Array.from(row.element().querySelectorAll('span')).findLast(
				(span) => span.textContent?.trim() === label
			);
			const word = document.querySelector(`.cm-pos-${part}`);
			if (!swatch || !word) {
				throw new Error(`Missing the ${part} swatch or word`);
			}
			const colour = getComputedStyle(swatch).color;

			expect(colour, part).toBe(getComputedStyle(word).color);
			expect(colour, part).not.toBe(ink);
		}
	});
}

// Every element under a row that paints its own text, except key caps, which sit on
// their own page surface.
function textElements(row: Element): Element[] {
	return [row, ...row.querySelectorAll('*')].filter(
		(element) =>
			!element.closest('kbd') &&
			element.getAttribute('aria-hidden') !== 'true' &&
			Array.from(element.childNodes).some(
				(child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim()
			)
	);
}

const MENU_TRIGGERS = ['File', 'Edit', 'View', 'Focus', 'Syntax', 'Style', 'Heading options'];

for (const width of [360, 1280]) {
	test(`hover and highlight are the wash, never under muted text, at ${width}px`, async () => {
		await page.viewport(width, 800);
		await render(WriterWorkspace);
		const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
		await userEvent.type(editor, '# Opening{Enter}{Enter}Text.{Enter}{Enter}## Middle');
		await page.getByRole('button', { name: 'Outline', exact: true }).click();
		await expect.poll(() => document.querySelector('[data-rail="outline"] button')).not.toBeNull();
		const wash = computed('backgroundColor', 'var(--color-wash)');
		const muted = computed('color', 'var(--color-muted)');
		const failures: string[] = [];

		const bars = [
			'[aria-label="Writing controls"]',
			'[aria-label="Formatting and manuscript statistics"]'
		];
		const quiet = [
			...bars.flatMap((bar) =>
				Array.from(
					document.querySelectorAll<HTMLElement>(`${bar} button[data-mode="off"]:not(:disabled)`)
				).filter((button) => getComputedStyle(button).backgroundColor === 'rgba(0, 0, 0, 0)')
			),
			...document.querySelectorAll<HTMLElement>('[data-rail="outline"] button')
		];
		expect(quiet.length, 'quiet controls found').toBeGreaterThan(10);
		for (const control of quiet) {
			await userEvent.hover(control);
			const name = control.getAttribute('aria-label') ?? normalized(visibleText(control));
			await expect
				.poll(() => getComputedStyle(control).backgroundColor, { message: `hovered "${name}"` })
				.toBe(wash);
			for (const element of textElements(control)) {
				if (getComputedStyle(element).color === muted) {
					failures.push(`hovered "${name}" keeps muted text`);
				}
			}
		}
		await userEvent.unhover(quiet[quiet.length - 1] as HTMLElement);

		for (const trigger of MENU_TRIGGERS) {
			await page.getByRole('button', { name: trigger, exact: true }).click();
			const menu = page.getByRole('menu');
			await expect.element(menu).toBeVisible();
			const rows = Array.from(
				menu
					.element()
					.querySelectorAll<HTMLElement>(
						'[role="menuitem"]:not([data-disabled]), [role="menuitemcheckbox"]:not([data-disabled]), [role="menuitemradio"]:not([data-disabled])'
					)
			);
			expect(rows.length, `${trigger} rows`).toBeGreaterThan(0);
			for (const row of rows) {
				await userEvent.hover(row);
				await expect.poll(() => row.hasAttribute('data-highlighted')).toBe(true);
				const name = `${trigger} › ${normalized(visibleText(row, (child) => child.localName === 'kbd'))}`;
				if (getComputedStyle(row).backgroundColor !== wash) {
					failures.push(`highlighted "${name}" is ${getComputedStyle(row).backgroundColor}`);
				}
				for (const element of textElements(row)) {
					if (getComputedStyle(element).color === muted) {
						failures.push(`highlighted "${name}" keeps muted text`);
					}
				}
			}
			await userEvent.keyboard('{Escape}');
			await expect.element(menu).not.toBeInTheDocument();
		}

		expect(failures).toEqual([]);
	});
}

test('the chrome sits on two surfaces with one translucency each', async () => {
	vi.stubGlobal('showDirectoryPicker', undefined);
	await render(WriterWorkspace);
	const pageColour = computed('backgroundColor', 'var(--color-page)');
	const paperColour = computed('backgroundColor', 'var(--color-paper)');
	const pageTranslucent = computed('backgroundColor', 'var(--color-page-translucent)');
	const paperTranslucent = computed('backgroundColor', 'var(--color-paper-translucent)');
	const surface = (element: Element) => {
		const style = getComputedStyle(element);
		return { background: style.backgroundColor, blur: style.backdropFilter };
	};
	const opaque = { background: pageColour, blur: 'none' };
	const blurred = (background: string) => ({ background, blur: 'blur(12px)' });

	for (const bar of ['Writing controls', 'Formatting and manuscript statistics']) {
		expect(surface(page.getByLabelText(bar, { exact: true }).element()), bar).toEqual(opaque);
	}

	await page.getByRole('button', { name: 'View', exact: true }).click();
	await expect.element(page.getByRole('menu')).toBeVisible();
	expect(surface(page.getByRole('menu').element()), 'menu').toEqual(blurred(paperTranslucent));
	await userEvent.keyboard('{Escape}');
	await expect.element(page.getByRole('menu')).not.toBeInTheDocument();

	page.getByRole('button', { name: 'Bold', exact: true }).element().focus();
	await expect.poll(() => document.querySelector('[data-tooltip-content]')).not.toBeNull();
	expect(surface(document.querySelector('[data-tooltip-content]') as Element), 'tooltip').toEqual(
		blurred(paperTranslucent)
	);
	(document.activeElement as HTMLElement | null)?.blur();

	await page.getByRole('button', { name: 'Find', exact: true }).click();
	await expect.element(page.getByRole('textbox', { name: 'Find', exact: true })).toBeVisible();
	expect(surface(document.querySelector('.cm-panels-top') as Element), 'search panel').toEqual(
		blurred(pageTranslucent)
	);
	const fields: [string, Element | null][] = [
		['find field', document.querySelector('.cm-search-input-box')],
		['replace field', document.querySelector('.cm-replace-input-box')]
	];

	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	await page.getByRole('button', { name: 'Add manuscript note' }).click();
	const note = page.getByRole('textbox', { name: 'Manuscript note', exact: true });
	await expect.element(note).toHaveFocus();
	fields.push(['note editor', note.element().closest('.cm-editor')]);
	expect(surface(document.querySelector('[data-rail="notes"] article') as Element).background).toBe(
		paperColour
	);

	await page.getByLabelText('Open files', { exact: true }).upload([
		new File(['Rejected'], 'renamed.txt', { type: 'text/plain' }),
		new File(['{"version":1,"notes":[{},{}]}'], 'renamed.schrijver.json', {
			type: 'application/json'
		})
	]);
	const notice = page.getByLabelText('Save and recovery notices');
	await expect.element(notice).toBeVisible();
	expect(surface(notice.element()).background, 'notice').toBe(pageColour);

	await notice.getByRole('button').first().click();
	const dialog = page.getByRole('dialog');
	await expect.element(dialog).toBeVisible();
	expect(surface(dialog.element()).background, 'dialog').toBe(paperColour);
	fields.push(['dialog field', dialog.element().querySelector('input')]);

	for (const [name, field] of fields) {
		expect(field, name).not.toBeNull();
		expect(getComputedStyle(field as Element).backgroundColor, name).toBe(pageColour);
	}
});

// ---- On, hover, open and focus ----------------------------------------------------

const ON_TOGGLES = ['Outline', 'Notes', 'Hemingway', 'Find'] as const;
const ON_TRIGGERS = ['Focus', 'Syntax', 'Style'] as const;
const SEARCH_OPTIONS = ['Match case', 'Match whole word', 'Use regular expression'] as const;

const toolbarButton = (name: string) =>
	page
		.getByLabelText('Writing controls', { exact: true })
		.getByRole('button', { name, exact: true });
const searchOption = (name: string) => page.getByRole('button', { name, exact: true });
const searchOptionsButton = () => page.getByRole('button', { name: 'Search options', exact: true });
const searchOptionsOpen = () =>
	document.querySelector('.cm-search-input-toggles')?.matches(':popover-open') ?? false;

/** Open the Search options popover, where the options sit below a 13rem Find box. */
async function openSearchOptions(): Promise<void> {
	await searchOptionsButton().click();
	await expect.poll(searchOptionsOpen).toBe(true);
}

/** Keyboard modality, so the programmatic focus that follows matches :focus-visible. */
async function keyboardFocus(element: HTMLElement): Promise<void> {
	await userEvent.keyboard('{Shift}');
	element.focus();
	await expect.poll(() => element.matches(':focus-visible')).toBe(true);
}

/** Move the pointer and focus off every control. */
async function rest(): Promise<void> {
	await userEvent.hover(page.getByLabelText('Manuscript header').element());
	(document.activeElement as HTMLElement | null)?.blur();
}

async function turnMenuRowOn(trigger: string, row: RegExp): Promise<void> {
	await toolbarButton(trigger).click();
	await page.getByRole('menu').getByRole('menuitemcheckbox', { name: row }).click();
	if (document.querySelector('[role="menu"]')) {
		await userEvent.keyboard('{Escape}');
	}
	await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
}

/** Turn on every toolbar toggle and trigger, then every search option. */
async function turnEverythingOn(narrow: boolean): Promise<void> {
	await turnMenuRowOn('Focus', /^Typewriter mode/);
	await turnMenuRowOn('Syntax', /^Show syntax$/);
	await turnMenuRowOn('Style', /^Show style checks$/);
	for (const name of ON_TOGGLES) {
		await toolbarButton(name).click();
	}
	if (narrow) {
		await openSearchOptions();
	}
	for (const name of SEARCH_OPTIONS) {
		await searchOption(name).click();
	}
	for (const name of [...ON_TOGGLES, ...ON_TRIGGERS]) {
		await expect.element(toolbarButton(name)).toHaveAttribute('data-mode', 'on');
	}
	for (const name of SEARCH_OPTIONS) {
		await expect.element(searchOption(name)).toHaveAttribute('aria-pressed', 'true');
	}
	if (narrow) {
		await userEvent.keyboard('{Escape}');
		await expect.poll(searchOptionsOpen).toBe(false);
	}
	await rest();
}

for (const width of [360, 1280]) {
	// At 360px the Find box is under 13rem, so the options sit behind Search options.
	const narrow = width === 360;
	test(`every on control is the solid chip at rest, focused, hovered and open at ${width}px`, async () => {
		await page.viewport(width, 800);
		await render(WriterWorkspace);
		await userEvent.type(
			page.getByRole('textbox', { name: 'Markdown manuscript' }),
			'The old writer quickly wrote the sentence.'
		);
		await turnEverythingOn(narrow);
		const chip = {
			background: computed('backgroundColor', 'var(--color-on-fill)'),
			border: computed('borderTopColor', 'var(--color-on-border)'),
			text: computed('color', 'var(--color-on-text)'),
			decoration: 'none'
		};
		const washed = {
			...chip,
			background: computed('backgroundColor', 'var(--color-on-fill-washed)')
		};
		const ring = focusRingOutline();
		const expectChip = async (name: string, control: Element) => {
			await expect.poll(() => paint(control), { message: `${name} at rest` }).toEqual(chip);
			await expect.poll(() => outline(control), { message: `${name} at rest` }).toBe('none');

			await keyboardFocus(control as HTMLElement);
			await expect.poll(() => paint(control), { message: `${name} focused` }).toEqual(chip);
			await expect.poll(() => outline(control), { message: `${name} focused` }).toBe(ring);
			await rest();

			await userEvent.hover(control);
			await expect.poll(() => paint(control), { message: `${name} hovered` }).toEqual(washed);
			await rest();
		};

		for (const name of [...ON_TOGGLES, ...ON_TRIGGERS]) {
			await expectChip(name, toolbarButton(name).element());
		}
		if (narrow) {
			// Search options takes the chip while any option is on; open, it keeps the wash.
			const button = searchOptionsButton().element();
			await expectChip('Search options', button);
			await openSearchOptions();
			await rest();
			await expect.poll(() => paint(button), { message: 'Search options open' }).toEqual(washed);
		}
		for (const name of SEARCH_OPTIONS) {
			await expectChip(name, searchOption(name).element());
		}

		for (const name of ON_TRIGGERS) {
			const trigger = toolbarButton(name).element();
			await toolbarButton(name).click();
			await expect.element(page.getByRole('menu')).toBeVisible();
			expect(trigger.getAttribute('data-state'), name).toBe('open');
			await expect.poll(() => paint(trigger), { message: `${name} open` }).toEqual(washed);
			await userEvent.keyboard('{Escape}');
			await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
			await rest();
		}
	});

	test(`an off control is the wash and ink when hovered or open, and only rings when focused, at ${width}px`, async () => {
		await page.viewport(width, 800);
		await render(WriterWorkspace);
		await toolbarButton('Find').click();
		await expect.element(page.getByRole('textbox', { name: 'Find', exact: true })).toBeVisible();
		await rest();
		const quiet = {
			background: 'rgba(0, 0, 0, 0)',
			border: 'rgba(0, 0, 0, 0)',
			text: computed('color', 'var(--color-muted)'),
			decoration: 'none'
		};
		const washed = {
			...quiet,
			background: computed('backgroundColor', 'var(--color-wash)'),
			text: computed('color', 'var(--color-ink)')
		};
		const ring = focusRingOutline();
		const expectQuiet = async (name: string, control: Element) => {
			await expect.poll(() => paint(control), { message: `${name} at rest` }).toEqual(quiet);
			await userEvent.hover(control);
			await expect.poll(() => paint(control), { message: `${name} hovered` }).toEqual(washed);
			await rest();
			await keyboardFocus(control as HTMLElement);
			await expect.poll(() => paint(control), { message: `${name} focused` }).toEqual(quiet);
			await expect.poll(() => outline(control), { message: `${name} focused` }).toBe(ring);
			await rest();
		};

		for (const [name, control] of [
			['Hemingway', toolbarButton('Hemingway').element()],
			['Style', toolbarButton('Style').element()],
			['Next match', page.getByRole('button', { name: 'Next match', exact: true }).element()]
		] as const) {
			await expectQuiet(name, control);
		}
		if (narrow) {
			const button = searchOptionsButton().element();
			await expectQuiet('Search options', button);
			await openSearchOptions();
			await rest();
			await expect.poll(() => paint(button), { message: 'Search options open' }).toEqual(washed);
		}
		await expectQuiet('Match whole word', searchOption('Match whole word').element());

		// A toggle's tooltip states are not "open": keyboard focus opens its tooltip
		// at once, and the toggle still draws only the ring.
		const hemingway = toolbarButton('Hemingway').element() as HTMLElement;
		await keyboardFocus(hemingway);
		await expect.poll(() => document.querySelector('[data-tooltip-content]')).not.toBeNull();
		expect(hemingway.getAttribute('data-state')).toBe('instant-open');
		await expect
			.poll(() => paint(hemingway), { message: 'Hemingway with its tooltip open' })
			.toEqual(quiet);
		await expect.poll(() => outline(hemingway)).toBe(ring);
		await rest();

		const style = toolbarButton('Style').element();
		await toolbarButton('Style').click();
		await expect.element(page.getByRole('menu')).toBeVisible();
		expect(style.getAttribute('data-state')).toBe('open');
		await expect.poll(() => paint(style), { message: 'Style open' }).toEqual(washed);
		await userEvent.keyboard('{Escape}');
	});
}

for (const width of [360, 1280]) {
	test(`the Syntax and Style triggers take the chip when their checkbox row is ticked at ${width}px`, async () => {
		await page.viewport(width, 800);
		await render(WriterWorkspace);
		await userEvent.type(
			page.getByRole('textbox', { name: 'Markdown manuscript' }),
			'The old writer quickly wrote the sentence.'
		);
		const chip = {
			background: computed('backgroundColor', 'var(--color-on-fill)'),
			border: computed('borderTopColor', 'var(--color-on-border)'),
			text: computed('color', 'var(--color-on-text)'),
			decoration: 'none'
		};
		const quiet = {
			background: 'rgba(0, 0, 0, 0)',
			border: 'rgba(0, 0, 0, 0)',
			text: computed('color', 'var(--color-muted)'),
			decoration: 'none'
		};
		for (const [name, row] of [
			['Syntax', /^Show syntax$/],
			['Style', /^Show style checks$/]
		] as const) {
			const trigger = toolbarButton(name).element();
			await turnMenuRowOn(name, row);
			await rest();
			await expect.element(toolbarButton(name)).toHaveAttribute('data-mode', 'on');
			await expect.poll(() => paint(trigger), { message: `${name} on` }).toEqual(chip);

			await toolbarButton(name).click();
			const ticked = page.getByRole('menuitemcheckbox', { name: row });
			await expect.element(ticked).toHaveAttribute('aria-checked', 'true');
			await ticked.click();
			await userEvent.keyboard('{Escape}');
			await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
			await rest();
			await expect.element(toolbarButton(name)).not.toHaveAttribute('data-mode', 'on');
			await expect.poll(() => paint(trigger), { message: `${name} off` }).toEqual(quiet);
		}
	});
}

test('the focus ring appears on every focusable kind', async () => {
	vi.stubGlobal('showDirectoryPicker', undefined);
	await render(WriterWorkspace);
	const ring = focusRingOutline();
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	const expectRing = async (name: string, element: Element | null | undefined) => {
		expect(element, name).toBeTruthy();
		await keyboardFocus(element as HTMLElement);
		await expect.poll(() => outline(element as Element), { message: name }).toBe(ring);
		await rest();
	};

	await expectRing(
		'skip link',
		page.getByRole('link', { name: 'Skip to writing surface' }).element()
	);
	await expectRing('toolbar button', toolbarButton('File').element());
	await expectRing(
		'action bar button',
		page.getByRole('button', { name: 'Bold', exact: true }).element()
	);

	await userEvent.type(editor, '# Opening{Enter}{Enter}Selected passage');
	await userEvent.keyboard('{Shift>}{Home}{/Shift}');
	await page.getByRole('button', { name: 'Add annotation', exact: true }).click();
	await expect.element(page.getByRole('textbox', { name: /^Annotation on/ })).toHaveFocus();
	await expectRing(
		'annotation jump',
		page.getByRole('button', { name: /: jump to annotation$|^Passage not found/ }).element()
	);
	await toolbarButton('Outline').click();
	await expectRing('outline row', document.querySelector('[data-rail="outline"] nav button'));

	await toolbarButton('Find').click();
	await expectRing('search option', searchOption('Match case').element());
	await expectRing('search action', page.getByRole('button', { name: 'Next match' }).element());
	await toolbarButton('Find').click();
});

test('reader links and footnote references take the focus ring', async () => {
	vi.stubGlobal('showDirectoryPicker', undefined);
	await render(WriterWorkspace);
	const ring = focusRingOutline();
	await page
		.getByLabelText('Open files', { exact: true })
		.upload([
			new File(
				['Read [the guide](https://example.com/guide) and a note.[^1]\n\n[^1]: The note.'],
				'links.txt',
				{ type: 'text/plain' }
			),
			new File(
				[JSON.stringify({ version: 1, projectId: 'links', markdownFile: 'links.txt', notes: [] })],
				'links.schrijver.json',
				{ type: 'application/json' }
			)
		]);
	await expect.poll(() => document.body.textContent).toContain('the guide');
	await page.getByRole('button', { name: 'View', exact: true }).click();
	await page.getByRole('menuitemcheckbox', { name: /Reader mode/ }).click();
	await userEvent.keyboard('{Escape}');
	await expect.element(page.getByRole('article')).toBeVisible();
	const article = page.getByRole('article').element();
	await expect.poll(() => article.querySelector('a[data-footnote-ref]')).not.toBeNull();
	for (const [name, link] of [
		['reader link', article.querySelector('a[href^="https:"]')],
		['footnote reference', article.querySelector('a[data-footnote-ref]')]
	] as const) {
		expect(link, name).not.toBeNull();
		await keyboardFocus(link as HTMLElement);
		await expect.poll(() => outline(link as Element), { message: name }).toBe(ring);
	}
});

test('the Open manuscript cards take the focus ring', async () => {
	const root = await navigator.storage.getDirectory();
	const name = `presentation-${crypto.randomUUID()}`;
	const folder = await root.getDirectoryHandle(name, { create: true });
	for (const file of ['story-alpha.md', 'story-beta.md']) {
		const stream = await (await folder.getFileHandle(file, { create: true })).createWritable();
		await stream.write('Text');
		await stream.close();
	}
	vi.stubGlobal('showDirectoryPicker', vi.fn().mockResolvedValue(folder));
	try {
		await render(WriterWorkspace);
		await toolbarButton('File').click();
		await page.getByRole('menuitem', { name: /^Open folder/ }).click();
		const card = page.getByRole('dialog').getByRole('button', { name: 'story-alpha.md' });
		await expect.element(card).toBeVisible();
		await keyboardFocus(card.element() as HTMLElement);
		await expect.poll(() => outline(card.element())).toBe(focusRingOutline());
	} finally {
		await root.removeEntry(name, { recursive: true });
	}
});

test('fields ring on any focus and keep their rule border', async () => {
	vi.stubGlobal('showDirectoryPicker', undefined);
	await render(WriterWorkspace);
	const ring = focusRingOutline();
	const rule = computed('borderTopColor', 'var(--color-rule)');
	const expectField = async (name: string, field: Element | null) => {
		expect(field, name).not.toBeNull();
		await expect.poll(() => outline(field as Element), { message: name }).toBe(ring);
		expect(getComputedStyle(field as Element).borderTopColor, name).toBe(rule);
	};

	await toolbarButton('Find').click();
	await page.getByRole('textbox', { name: 'Find', exact: true }).click();
	await expectField('find field', document.querySelector('.cm-search-input-box'));
	// An option inside the box holding focus doesn't ring the field.
	await keyboardFocus(searchOption('Match case').element() as HTMLElement);
	await expect
		.poll(() => outline(document.querySelector('.cm-search-input-box') as Element), {
			message: 'find field'
		})
		.toBe('none');
	await page.getByRole('textbox', { name: 'Replace', exact: true }).click();
	await expectField('replace field', document.querySelector('.cm-replace-input-box'));
	await toolbarButton('Find').click();

	await toolbarButton('Notes').click();
	await page.getByRole('button', { name: 'Add manuscript note' }).click();
	const note = page.getByRole('textbox', { name: 'Manuscript note', exact: true });
	await rest();
	await note.click();
	await expectField('note editor', note.element().closest('.cm-editor'));

	await userEvent.type(page.getByRole('textbox', { name: 'Markdown manuscript' }), 'Draft');
	await toolbarButton('File').click();
	await page.getByRole('menuitem', { name: /^Download manuscript/ }).click();
	const input = page.getByRole('dialog').getByRole('textbox', { name: 'File name' });
	await input.click();
	await expectField('dialog field', input.element());
});

test('the save status is ink and the reading time muted', async () => {
	await render(WriterWorkspace);
	await userEvent.type(
		page.getByRole('textbox', { name: 'Markdown manuscript' }),
		'Some words here.'
	);
	const status = page.getByTestId('save-status');
	await expect.poll(() => status.element().textContent?.trim()).not.toBe('');
	expect(getComputedStyle(status.element()).color).toBe(computed('color', 'var(--color-ink)'));

	await page.getByRole('button', { name: /manuscript statistics$/ }).click();
	const readingTime = page.getByText('Statistics', { exact: true }).element().nextElementSibling;
	expect(readingTime?.textContent).toMatch(/\d/);
	expect(getComputedStyle(readingTime as Element).color).toBe(
		computed('color', 'var(--color-muted)')
	);
});

for (const width of [360, 1280]) {
	test(`menu rows ring on keyboard focus only and highlight in ink on the wash at ${width}px`, async () => {
		await page.viewport(width, 800);
		await render(WriterWorkspace);
		await expect.element(page.getByRole('textbox', { name: 'Markdown manuscript' })).toBeVisible();
		const ring = focusRingOutline();
		const highlighted = {
			background: computed('backgroundColor', 'var(--color-wash)'),
			text: computed('color', 'var(--color-ink)')
		};
		const shade = (row: Element) => ({
			background: getComputedStyle(row).backgroundColor,
			text: getComputedStyle(row).color
		});
		const view = page.getByRole('button', { name: 'View', exact: true });

		// Pointer first: after a key press Chromium lets script-moved focus keep :focus-visible.
		await view.click();
		await expect.element(page.getByRole('menu')).toBeVisible();
		const row = page.getByRole('menuitem', { name: /^Zoom out/ }).element() as HTMLElement;
		await userEvent.hover(row);
		await expect.poll(() => row.hasAttribute('data-highlighted')).toBe(true);
		expect(row.matches(':focus-visible'), 'pointer').toBe(false);
		expect(outline(row), 'pointer').toBe('none');
		expect(shade(row), 'pointer').toEqual(highlighted);
		await userEvent.keyboard('{Escape}');
		await expect.element(page.getByRole('menu')).not.toBeInTheDocument();

		(view.element() as HTMLElement).focus();
		await userEvent.keyboard('{Enter}');
		await expect.element(page.getByRole('menu')).toBeVisible();
		await userEvent.keyboard('{ArrowDown}');
		await expect.poll(() => document.activeElement?.getAttribute('role')).toMatch(/^menuitem/);
		const keyed = document.activeElement as HTMLElement;
		await expect.poll(() => keyed.matches(':focus-visible'), { message: 'keyboard' }).toBe(true);
		await expect.poll(() => outline(keyed), { message: 'keyboard' }).toBe(ring);
		await expect.poll(() => shade(keyed), { message: 'keyboard' }).toEqual(highlighted);
		await userEvent.keyboard('{Escape}');
	});

	test(`plain rows line up with ticked rows, and menus without ticks stay flush, at ${width}px`, async () => {
		await page.viewport(width, 800);
		await render(WriterWorkspace);
		await expect.element(page.getByRole('textbox', { name: 'Markdown manuscript' })).toBeVisible();
		// The label is the row's text box, after the tick slot when the menu has one.
		const labelStart = (row: Element) => {
			const label = Array.from(row.children).find(
				(child) => child.localName === 'span' && child.getAttribute('aria-hidden') !== 'true'
			);
			if (!label) {
				throw new Error(`no label in "${row.textContent}"`);
			}
			return label.getBoundingClientRect().left;
		};

		await page.getByRole('button', { name: 'View', exact: true }).click();
		const zoomIn = page.getByRole('menuitem', { name: /^Zoom in/ }).element();
		const reader = page.getByRole('menuitemcheckbox', { name: /^Reader mode/ }).element();
		expect(labelStart(zoomIn)).toBeCloseTo(labelStart(reader), 1);
		expect(labelStart(zoomIn) - zoomIn.getBoundingClientRect().left).toBeCloseTo(8 + 16 + 8, 1);
		const kbd = zoomIn.querySelector('kbd') as Element;
		const label = kbd.previousElementSibling as Element;
		expect(
			kbd.getBoundingClientRect().left - label.getBoundingClientRect().right
		).toBeGreaterThanOrEqual(15.9);
		await userEvent.keyboard('{Escape}');
		await expect.element(page.getByRole('menu')).not.toBeInTheDocument();

		await page.getByRole('button', { name: 'File', exact: true }).click();
		const rows = page.getByRole('menu').getByRole('menuitem').elements();
		expect(rows.length).toBeGreaterThan(2);
		for (const row of rows) {
			const padding = Number.parseFloat(getComputedStyle(row).paddingLeft);
			expect(labelStart(row) - row.getBoundingClientRect().left, row.textContent ?? '').toBeCloseTo(
				padding,
				1
			);
		}
		await userEvent.keyboard('{Escape}');
	});
}

for (const width of [360, 1280]) {
	test(`note cards draw one state each: active, orphaned, resolved or plain, at ${width}px`, async () => {
		await page.viewport(width, 800);
		vi.stubGlobal('showDirectoryPicker', undefined);
		await render(WriterWorkspace);
		const selectAll = navigator.platform.includes('Mac')
			? '{Meta>}a{/Meta}'
			: '{Control>}a{/Control}';
		const accent = computed('borderTopColor', 'var(--color-accent)');
		const markBorder = computed(
			'borderTopColor',
			'color-mix(in oklab, var(--color-mark) 60%, transparent)'
		);
		const rule = computed('borderTopColor', 'var(--color-rule)');
		const mark = computed('color', 'var(--color-mark)');
		const muted = computed('color', 'var(--color-muted)');
		const ink = computed('color', 'var(--color-ink)');
		const border = (card: Element) => () => getComputedStyle(card).borderTopColor;
		const colour = (element: Element) => () => getComputedStyle(element).color;
		const fill = (card: Element) => () => getComputedStyle(card).backgroundColor;
		const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });

		// An annotation: active while its editor holds focus, with the ring inside the border.
		await userEvent.type(editor, 'Selected passage');
		await userEvent.keyboard('{Shift>}{Home}{/Shift}');
		await page.getByRole('button', { name: 'Add annotation', exact: true }).click();
		const annotationNote = page.getByRole('textbox', { name: /^Annotation on/ });
		await expect.element(annotationNote).toHaveFocus();
		const jump = page
			.getByRole('button', { name: /: jump to annotation$|^Passage not found/ })
			.element();
		const annotation = jump.closest('article') as HTMLElement;
		await expect.poll(border(annotation)).toBe(accent);
		const field = annotationNote.element().closest('.cm-editor') as Element;
		await expect.poll(() => outline(field)).toBe(focusRingOutline());
		const card = annotation.getBoundingClientRect();
		const box = field.getBoundingClientRect();
		const reach = 2 + 1; // --ring-width + --ring-offset
		expect(box.left - reach).toBeGreaterThanOrEqual(card.left + 1);
		expect(box.right + reach).toBeLessThanOrEqual(card.right - 1);
		expect(box.top - reach).toBeGreaterThanOrEqual(card.top + 1);
		expect(box.bottom + reach).toBeLessThanOrEqual(card.bottom - 1);

		// A manuscript note takes the active state, so the annotation is plain.
		await page.getByRole('button', { name: 'Add manuscript note' }).click();
		const manuscriptNote = page.getByRole('textbox', { name: 'Manuscript note', exact: true });
		await expect.element(manuscriptNote).toHaveFocus();
		const noteCard = manuscriptNote.element().closest('article') as HTMLElement;
		await expect.poll(border(noteCard)).toBe(accent);
		await expect.poll(border(annotation)).toBe(rule);
		await rest();
		await expect.poll(colour(jump)).toBe(muted);
		await userEvent.hover(jump);
		await expect.poll(colour(jump)).toBe(ink);
		await rest();

		// Resolved is a flat card with muted text, beside any border. Its text keeps full
		// opacity, so it stays above 4.5:1.
		const noteText = noteCard.querySelector('.cm-editor') as Element;
		expect(fill(noteCard)()).toBe(computed('backgroundColor', 'var(--color-paper)'));
		expect(colour(noteText)()).toBe(ink);
		await page.getByRole('button', { name: 'Resolve manuscript note' }).click();
		await expect.poll(fill(noteCard)).toBe('rgba(0, 0, 0, 0)');
		await expect.element(page.getByText('Resolved', { exact: true })).toBeVisible();
		await expect.poll(colour(noteText)).toBe(muted);
		expect(getComputedStyle(noteCard).opacity).toBe('1');
		await expect.poll(border(noteCard)).toBe(accent);

		// Orphaned: the passage is gone. The label is mark at rest and on hover.
		// At 360px the rail covers the manuscript, so focus it rather than click it.
		(editor.element() as HTMLElement).focus();
		await userEvent.keyboard(selectAll);
		await userEvent.keyboard('{Backspace}');
		await expect
			.element(page.getByRole('button', { name: /: jump to annotation$|^Passage not found/ }))
			.toHaveTextContent('Passage not found');
		await expect.poll(border(annotation)).toBe(markBorder);
		await expect.poll(border(noteCard)).toBe(accent);
		await rest();
		await expect.poll(colour(jump)).toBe(mark);
		await userEvent.hover(jump);
		await expect.poll(colour(jump)).toBe(mark);
		await rest();

		// Active and orphaned at once: orphaned wins.
		await annotationNote.click();
		await expect.poll(border(noteCard)).toBe(rule);
		await expect.poll(border(annotation)).toBe(markBorder);
	});
}

// The three chrome type steps at the clamp ends, in px.
const TYPE_STEPS = {
	'-1': { 360: 11.56, 1280: 12.44 },
	'0': { 360: 13, 1280: 14 },
	'+2': { 360: 16.45, 1280: 17.72 }
} as const;
// Heading menu previews, in em of their row.
const HEADING_PREVIEWS = {
	'Heading 1': 1.0732,
	'Heading 2': 1,
	'Heading 3': 0.9512,
	'Heading 4': 0.9268,
	'Heading 5': 0.9024,
	'Heading 6': 0.878,
	'Body text': 0.9268
} as const;

for (const width of [360, 1280] as const) {
	test(`each chrome role takes its type step at ${width}px`, async () => {
		await page.viewport(width, 800);
		await render(WriterWorkspace);
		await expect.element(page.getByRole('textbox', { name: 'Markdown manuscript' })).toBeVisible();
		const size = (element: Element) => Number.parseFloat(getComputedStyle(element).fontSize);
		const expectStep = (element: Element, step: keyof typeof TYPE_STEPS, role: string) => {
			expect(
				Math.abs(size(element) - TYPE_STEPS[step][width]),
				`${role}: ${size(element)}px`
			).toBeLessThanOrEqual(0.01);
		};
		const muted = computed('color', 'var(--color-muted)');
		const expectKbd = (kbd: Element | null, role: string) => {
			if (!kbd) {
				throw new Error(`no kbd in ${role}`);
			}
			expectStep(kbd, '-1', role);
			const style = getComputedStyle(kbd);
			expect(
				{ color: style.color, weight: style.fontWeight, tracking: style.letterSpacing },
				role
			).toEqual({
				color: muted,
				weight: '500',
				tracking: 'normal'
			});
		};
		const expectSectionLabel = (label: Element, role: string) => {
			expectStep(label, '-1', role);
			const style = getComputedStyle(label);
			expect(
				{ color: style.color, weight: style.fontWeight, transform: style.textTransform },
				role
			).toEqual({
				color: muted,
				weight: '700',
				transform: 'uppercase'
			});
		};

		const view = page.getByRole('button', { name: 'View', exact: true });
		expectStep(view.element(), '-1', 'toolbar label');
		await view.click();
		const row = page.getByRole('menuitem', { name: /^Zoom out/ }).element();
		expectStep(row, '0', 'menu row');
		expectKbd(row.querySelector('kbd'), 'menu kbd');
		await userEvent.keyboard('{Escape}');
		await expect.element(page.getByRole('menu')).not.toBeInTheDocument();

		await page.getByRole('button', { name: 'Heading options' }).click();
		const headingRow = page.getByRole('menuitem', { name: /^Heading 1/ }).element();
		for (const [label, ratio] of Object.entries(HEADING_PREVIEWS)) {
			const preview = page.getByRole('menu').getByText(label, { exact: true }).element();
			expect(size(preview) / size(headingRow), label).toBeCloseTo(ratio, 3);
		}
		await userEvent.keyboard('{Escape}');
		await expect.element(page.getByRole('menu')).not.toBeInTheDocument();

		await page.getByRole('button', { name: 'Outline', exact: true }).click();
		expectSectionLabel(page.getByRole('heading', { name: 'Outline' }).element(), 'rail heading');

		await page.getByRole('button', { name: 'Shortcuts', exact: true }).click();
		const guide = page.getByRole('dialog');
		expectStep(
			guide.getByRole('heading', { name: 'Keyboard shortcuts' }).element(),
			'+2',
			'dialog title'
		);
		expectSectionLabel(guide.getByRole('heading', { name: 'App' }).element(), 'guide group label');
		expectKbd(guide.element().querySelector('dd kbd'), 'guide kbd');
		await userEvent.keyboard('{Escape}');
	});
}

// ---- Icons ---------------------------------------------------------------------------

/** A control's icon: its first <svg>. */
function iconOf(control: Element, name: string): SVGSVGElement {
	const svg = control.querySelector('svg');
	if (!svg) {
		throw new Error(`${name} has no icon`);
	}
	return svg;
}

/** Open Find, the notes rail and the statistics popover, so every chrome icon is drawn. */
async function showEveryIcon(): Promise<void> {
	await toolbarButton('Find').click();
	await toolbarButton('Notes').click();
	await page.getByRole('button', { name: /manuscript statistics$/ }).click();
	await expect.element(page.getByText('Statistics', { exact: true })).toBeVisible();
}

for (const width of [360, 1280]) {
	test(`icons take their role's size at ${width}px`, async () => {
		await page.viewport(width, 800);
		await render(WriterWorkspace);
		await showEveryIcon();
		const icons: [string, Element, string][] = [
			['Bold', page.getByRole('button', { name: 'Bold', exact: true }).element(), '16px'],
			['Heading options', page.getByRole('button', { name: 'Heading options' }).element(), '16px'],
			['Next match', page.getByRole('button', { name: 'Next match' }).element(), '16px'],
			['Syntax chevron', toolbarButton('Syntax').element(), '14px'],
			[
				'Add annotation',
				page.getByRole('button', { name: 'Add annotation', exact: true }).element(),
				'12px'
			],
			[
				'Add manuscript note',
				page.getByRole('button', { name: 'Add manuscript note' }).element(),
				'12px'
			],
			[
				'Reading time',
				page.getByText('Statistics', { exact: true }).element().parentElement as HTMLElement,
				'12px'
			]
		];
		if (width === 360) {
			icons.push(['Search options', searchOptionsButton().element(), '16px']);
		}
		for (const [name, control, size] of icons) {
			const style = getComputedStyle(iconOf(control, name));
			expect(`${style.width} × ${style.height}`, name).toBe(`${size} × ${size}`);
		}
	});
}

// The stroke needs +layout.svelte's lucide props, so this mounts the route.
test('every chrome icon draws the one 1.33px stroke without scaling it', async () => {
	await page.viewport(360, 800);
	await render(WriterTestApp);
	await expect.element(page.getByRole('textbox', { name: 'Markdown manuscript' })).toBeVisible();
	await showEveryIcon();
	const icons = Array.from(document.querySelectorAll('svg'));
	// 13 in the action bar, 7 chevrons, 6 in the search panel, the note pen and the clock.
	expect(icons.length).toBeGreaterThanOrEqual(29);
	for (const icon of icons) {
		const name =
			icon.closest('button')?.getAttribute('aria-label') ??
			icon.getAttribute('class') ??
			icon.parentElement?.textContent?.trim();
		expect(Number.parseFloat(getComputedStyle(icon).strokeWidth), `${name} stroke`).toBeCloseTo(
			1.33,
			2
		);
		for (const shape of Array.from(icon.children)) {
			expect(getComputedStyle(shape).vectorEffect, `${name} ${shape.tagName}`).toBe(
				'non-scaling-stroke'
			);
		}
	}
});

test('the chevron is at full colour: muted off, paper on the chip', async () => {
	await render(WriterWorkspace);
	await rest();
	const chevron = iconOf(toolbarButton('Syntax').element(), 'Syntax');
	expect(drawnOpacity(chevron), 'off').toBe(1);
	expect(getComputedStyle(chevron).color, 'off').toBe(computed('color', 'var(--color-muted)'));

	await turnMenuRowOn('Syntax', /^Show syntax$/);
	await rest();
	expect(drawnOpacity(chevron), 'on').toBe(1);
	// Polled: the trigger's colour transition is still running when the menu closes.
	await expect
		.poll(() => getComputedStyle(chevron).color, { message: 'on' })
		.toBe('rgb(253, 253, 251)');
});

for (const width of [360, 1280]) {
	test(`the search controls take the control radius, the one transition and the disabled opacity at ${width}px`, async () => {
		await page.viewport(width, 800);
		await render(WriterWorkspace);
		await toolbarButton('Find').click();
		if (width === 360) {
			await openSearchOptions();
		}
		const field = document.querySelector('.cm-search-input-box') as HTMLElement;
		const next = page.getByRole('button', { name: 'Next match' }).element();
		for (const name of SEARCH_OPTIONS) {
			const option = getComputedStyle(searchOption(name).element());
			expect(option.borderTopLeftRadius, name).toBe('4px');
			expect(option.transitionDuration, name).toBe('0.15s');
		}
		expect(getComputedStyle(field).borderTopLeftRadius, 'Find field').toBe('4px');
		expect(getComputedStyle(next).borderTopLeftRadius, 'Next match').toBe('4px');

		next.setAttribute('disabled', '');
		expect(getComputedStyle(next).opacity).toBe('0.4');
	});
}

test('the note anchor rounds by 0.08em of its font size', async () => {
	await render(WriterWorkspace);
	await userEvent.type(page.getByRole('textbox', { name: 'Markdown manuscript' }), 'Anchored');
	await userEvent.keyboard('{Shift>}{Home}{/Shift}');
	await page.getByRole('button', { name: 'Add annotation', exact: true }).click();
	await expect.poll(() => document.querySelector('.cm-writer-note-anchor')).not.toBeNull();
	const anchor = getComputedStyle(document.querySelector('.cm-writer-note-anchor') as Element);
	expect(Number.parseFloat(anchor.borderTopLeftRadius)).toBeCloseTo(
		0.08 * Number.parseFloat(anchor.fontSize),
		2
	);
});

test('under reduced motion things fade but never move by themselves', async () => {
	await cdp().send('Emulation.setEmulatedMedia', {
		features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
	});
	try {
		await render(WriterWorkspace);
		await toolbarButton('Find').click();
		await expect.poll(() => document.querySelector('.cm-search')).not.toBeNull();
		await toolbarButton('Notes').click();
		await page.getByRole('button', { name: 'Add manuscript note' }).click();
		// The note editor's drawn caret blinks only while focused.
		await expect.poll(() => document.querySelector('.cm-focused .cm-cursorLayer')).not.toBeNull();

		const transitioned = new Set(
			Array.from(document.querySelectorAll('*'), (element) => getComputedStyle(element))
				.filter((style) => !/^0s(, 0s)*$/.test(style.transitionDuration))
				.flatMap((style) => style.transitionProperty.split(', '))
		);
		expect(transitioned).toContain('opacity');
		const fades = /color$|^(opacity|fill|stroke|box-shadow|--tw-gradient-(from|via|to))$/;
		expect(Array.from(transitioned).filter((property) => !fades.test(property))).toEqual([]);
		// The edge fades follow the reader's own scrolling, on a scroll timeline.
		expect(
			document
				.getAnimations()
				.filter(
					(animation) =>
						animation instanceof CSSAnimation && animation.timeline instanceof DocumentTimeline
				)
		).toEqual([]);
	} finally {
		await cdp().send('Emulation.setEmulatedMedia', { features: [] });
	}
});

// The search controls and the focus dimming used to run faster than the rest.
test('everything that transitions takes the one 150ms curve', async () => {
	await render(WriterWorkspace);
	// A dimmed sentence, a note card in the open rail and the search panel.
	await userEvent.type(
		page.getByRole('textbox', { name: 'Markdown manuscript' }),
		'A dimmed paragraph.{Enter}{Enter}One sentence here. Another one follows.'
	);
	await toolbarButton('Focus').click();
	await page.getByRole('menuitemradio', { name: 'Sentence', exact: true }).click();
	await userEvent.keyboard('{Escape}');
	await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
	await expect.poll(() => document.querySelector('.cm-focus-dim')).not.toBeNull();
	await expect.poll(() => document.querySelector('.cm-focus-context')).not.toBeNull();
	await toolbarButton('Notes').click();
	await page.getByRole('button', { name: 'Add manuscript note' }).click();
	await toolbarButton('Find').click();
	await expect.poll(() => document.querySelector('.cm-search')).not.toBeNull();

	const strays = Array.from(document.querySelectorAll('*')).flatMap((element) => {
		const style = getComputedStyle(element);
		const durations = style.transitionDuration.split(', ');
		// Split on the commas between curves, not those inside cubic-bezier().
		const curves = style.transitionTimingFunction.split(/,\s*(?![^(]*\))/);
		return durations.some(
			(duration, i) =>
				duration !== '0s' &&
				(duration !== '0.15s' || curves[i % curves.length] !== 'cubic-bezier(0.4, 0, 0.2, 1)')
		)
			? [
					`${element.tagName}.${element.getAttribute('class')}: ${style.transitionDuration} ${style.transitionTimingFunction}`
				]
			: [];
	});
	expect(strays).toEqual([]);
});
