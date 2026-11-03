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
