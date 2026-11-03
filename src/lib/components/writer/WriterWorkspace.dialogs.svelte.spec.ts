import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { formatForDisplay } from '@tanstack/svelte-hotkeys';
import { page } from 'vite-plus/test/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import WriterWorkspace from './WriterWorkspace.svelte';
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
	scratch.key = `schrijver-dialogs-${crypto.randomUUID()}`;
});
afterEach(() => {
	cleanup();
	localStorage.removeItem(scratch.key);
	vi.unstubAllGlobals();
});

test('the guide lists each toggle and find action by its one name', async () => {
	await render(WriterWorkspace);
	await page.getByRole('button', { name: 'Shortcuts', exact: true }).click();
	const guide = page.getByRole('dialog', { name: 'Keyboard shortcuts', exact: true });
	await expect.element(guide).toBeVisible();
	for (const [label, shortcut] of [
		['Toggle Hemingway mode', 'Alt+H'],
		['Find and replace', 'Mod+H'],
		['Toggle style checks', 'Mod+Alt+R'],
		['Add manuscript note or annotation', 'Mod+Shift+M']
	] as const) {
		const term = guide.getByText(label, { exact: true });
		await expect.element(term).toBeVisible();
		const keys = Array.from(term.element().parentElement?.querySelectorAll('kbd') ?? [], (key) =>
			key.textContent?.trim()
		);
		expect(keys, label).toEqual(formatForDisplay(shortcut, { separatorToken: '|' }).split('|'));
	}
});

// Each guide row's label, with its keys as the guide shows them.
function guideRows(guide: HTMLElement | SVGElement): string[] {
	return Array.from(guide.querySelectorAll('dt'), (term) => {
		const keys = Array.from(term.parentElement?.querySelectorAll('kbd') ?? [], (key) =>
			key.textContent?.trim()
		);
		return `${term.textContent?.trim()} ${keys.join('')}`;
	});
}
const keyText = (shortcut: string) =>
	formatForDisplay(shortcut, { separatorToken: '|' }).split('|').join('');

for (const [access, picker, listed, unlisted] of [
	[
		'with',
		vi.fn(),
		[
			['Open folder…', 'Mod+O'],
			['Save manuscript', 'Mod+S'],
			['Save manuscript as…', 'Mod+Shift+S']
		],
		['Open files…', 'Download manuscript…']
	],
	[
		'without',
		undefined,
		[
			['Open files…', 'Mod+O'],
			['Download manuscript…', 'Mod+S']
		],
		['Open folder…', 'Save manuscript', 'Save manuscript as…']
	]
] as const) {
	test(`the guide names opening and saving ${access} folder access`, async () => {
		vi.stubGlobal('showDirectoryPicker', picker);
		await render(WriterWorkspace);
		await page.getByRole('button', { name: 'Shortcuts', exact: true }).click();
		const guide = page.getByRole('dialog', { name: 'Keyboard shortcuts', exact: true });
		await expect.element(guide).toBeVisible();
		const rows = guideRows(guide.element());

		expect(rows).toEqual(
			expect.arrayContaining(listed.map(([label, shortcut]) => `${label} ${keyText(shortcut)}`))
		);
		for (const label of unlisted) {
			expect(
				rows.filter((row) => row.startsWith(`${label} `)),
				label
			).toEqual([]);
		}
		expect(rows.filter((row) => row.endsWith(` ${keyText('Mod+Shift+S')}`))).toHaveLength(
			access === 'with' ? 1 : 0
		);
	});
}

for (const [access, picker] of [
	['with', vi.fn()],
	['without', undefined]
] as const) {
	test(`the guide lists Toggle notes ${access} folder access`, async () => {
		vi.stubGlobal('showDirectoryPicker', picker);
		await render(WriterWorkspace);
		await page.getByRole('button', { name: 'Shortcuts', exact: true }).click();
		const guide = page.getByRole('dialog', { name: 'Keyboard shortcuts', exact: true });
		await expect.element(guide).toBeVisible();

		expect(guideRows(guide.element())).toContain(`Toggle notes ${keyText('Mod+Alt+Y')}`);
	});
}
