import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { page } from 'vite-plus/test/browser/context';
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
