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
