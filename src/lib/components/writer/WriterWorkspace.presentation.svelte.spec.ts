import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { page, userEvent } from 'vite-plus/test/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import WriterWorkspace from './WriterWorkspace.svelte';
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
		await page.getByRole('menuitem', { name: 'Show syntax' }).click();
		for (const [, part] of SYNTAX_LEGEND) {
			await expect.poll(() => document.querySelector(`.cm-pos-${part}`)).not.toBeNull();
		}
		const ink = getComputedStyle(editor.element()).color;

		for (const [label, part] of SYNTAX_LEGEND) {
			const row = page.getByRole('menuitemcheckbox', { name: label, exact: true });
			await expect.element(row).toBeVisible();
			const swatch = Array.from(row.element().querySelectorAll('span')).find(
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

// A token as the browser computes it for one property, read off a probe so the
// serialisation matches the element it is compared with.
function computed(property: 'backgroundColor' | 'color', value: string): string {
	const probe = document.createElement('div');
	probe.style[property] = value;
	document.body.append(probe);
	const result = getComputedStyle(probe)[property];
	probe.remove();
	return result;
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
