import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { getFormatForDisplay } from '@tanstack/svelte-hotkeys';
import { page, userEvent } from 'vite-plus/test/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import WriterWorkspace from './WriterWorkspace.svelte';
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
	scratch.key = `schrijver-toolbar-${crypto.randomUUID()}`;
});
afterEach(() => {
	cleanup();
	localStorage.removeItem(scratch.key);
});

async function settleBrowser(): Promise<void> {
	await new Promise<void>((resolve) =>
		requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
	);
}

for (const width of [1280, 360]) {
	for (const hoverFirst of [false, true]) {
		test(`pointer-only Outline/View cycles keep the menu clear at ${width}px (hover: ${hoverFirst})`, async () => {
			await page.viewport(width, 800);
			await render(WriterWorkspace);
			const outline = page.getByRole('button', { name: 'Outline', exact: true });
			const view = page.getByRole('button', { name: 'View', exact: true });
			const hint = page.getByText('Manuscript outline', { exact: true });
			for (const enabled of [true, false, true]) {
				if (hoverFirst) {
					await outline.hover();
					await expect.element(hint).toBeVisible();
				}
				await outline.click();
				await expect.element(outline).toHaveAttribute('aria-pressed', String(enabled));
				await view.click();
				await expect.element(page.getByRole('menu')).toBeVisible();
				await settleBrowser();
				expect(document.querySelector('[data-tooltip-content]')).toBeNull();
				const zoom = page.getByRole('menuitem', { name: /^Zoom in/ });
				await expect.element(zoom).toBeVisible();
				const bounds = zoom.element().getBoundingClientRect();
				expect(bounds.left).toBeGreaterThanOrEqual(0);
				expect(bounds.right).toBeLessThanOrEqual(width);
				// Moving back over Outline must not cover the still-open menu, even after its delay.
				await outline.hover({ force: true });
				await new Promise((resolve) => setTimeout(resolve, 500));
				expect(document.querySelector('[data-tooltip-content]')).toBeNull();
				await page.getByRole('menuitem', { name: /^Restore default zoom/ }).click();
				await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
				await page.getByLabelText('Manuscript header').hover();
			}
			await outline.hover();
			await expect.element(hint).toBeVisible();
		});
	}
}

test('every toolbar dropdown suspends hints and restores ordinary hover hints on close', async () => {
	await render(WriterWorkspace);
	const notes = page.getByRole('button', { name: 'Notes', exact: true });
	for (const label of ['File', 'Edit', 'View', 'Focus', 'Syntax', 'Style']) {
		const trigger = page.getByRole('button', { name: label, exact: true });
		await notes.hover();
		await expect
			.element(page.getByText('Manuscript notes and annotations', { exact: true }))
			.toBeVisible();
		await trigger.click();
		await expect.element(page.getByRole('menu')).toBeVisible();
		await notes.hover({ force: true });
		await new Promise((resolve) => setTimeout(resolve, 500));
		expect(document.querySelector('[data-tooltip-content]')).toBeNull();
		await userEvent.keyboard('{Escape}');
		await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
		await page.getByLabelText('Manuscript header').hover();
	}
	await notes.hover();
	await expect
		.element(page.getByText('Manuscript notes and annotations', { exact: true }))
		.toBeVisible();
});

test('keyboard roving focus, tooltips, menu navigation and Escape remain available', async () => {
	await render(WriterWorkspace);
	// Park the pointer outside the toolbar before checking keyboard-only hints.
	await page.getByLabelText('Manuscript header').hover();
	const file = page.getByRole('button', { name: 'File', exact: true });
	file.element().focus();
	await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}');
	const outline = page.getByRole('button', { name: 'Outline', exact: true });
	await expect.element(outline).toHaveFocus();
	expect(outline.element().matches(':focus-visible')).toBe(true);
	await expect.element(page.getByText('Manuscript outline', { exact: true })).toBeVisible();
	await userEvent.keyboard('{Escape}');
	await expect
		.element(page.getByText('Manuscript outline', { exact: true }))
		.not.toBeInTheDocument();
	await expect.element(outline).toHaveFocus();
	await userEvent.keyboard('{ArrowLeft}{ArrowDown}');
	const zoom = page.getByRole('menuitem', { name: /^Zoom in/ });
	await expect.element(zoom).toHaveFocus();
	expect(document.querySelector('[data-tooltip-content]')).toBeNull();
	await userEvent.keyboard('{ArrowDown}');
	await expect.element(page.getByRole('menuitem', { name: /^Zoom out/ })).toHaveFocus();
	await userEvent.keyboard('{Escape}');
	await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
	await expect.element(page.getByRole('button', { name: 'View', exact: true })).toHaveFocus();
	await userEvent.keyboard('{ArrowRight}');
	await expect.element(page.getByText('Manuscript outline', { exact: true })).toBeVisible();
});

test('ordinary toolbar hover hints remain available without an open menu', async () => {
	await render(WriterWorkspace);
	for (const [label, hint] of [
		['Outline', 'Manuscript outline'],
		['Notes', 'Manuscript notes and annotations'],
		['Hemingway', 'Hemingway mode (forward-only writing)'],
		['Find', 'Find in manuscript'],
		['Shortcuts', 'Keyboard shortcuts']
	] as const) {
		await page.getByRole('button', { name: label, exact: true }).hover();
		await expect.element(page.getByText(hint, { exact: true })).toBeVisible();
		await page.getByLabelText('Manuscript header').hover();
		await expect.element(page.getByText(hint, { exact: true })).not.toBeInTheDocument();
	}
});

test('the Notes tooltip shows the Notes toggle shortcut', async () => {
	await render(WriterWorkspace);
	await page.getByRole('button', { name: 'Notes', exact: true }).hover();
	const tooltip = page.getByText('Manuscript notes and annotations', { exact: true });
	await expect.element(tooltip).toBeVisible();
	expect(
		tooltip.element().closest('[data-tooltip-content]')?.querySelector('kbd')?.textContent?.trim()
	).toBe(formatForDisplay('Mod+Alt+Y'));
});

test('formatting tooltips preserve Markdown hints and usable checklist controls', async () => {
	await render(WriterWorkspace);
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await userEvent.type(editor, 'Draft');
	for (const [label, hint] of [
		['Task checklist', '[ ]'],
		['Footnote', '[^1]'],
		['Bullet list', '-'],
		['Numbered list', '1.'],
		['Blockquote', '>'],
		['Inline code', '`'],
		['Code block', '```'],
		['Bold', formatForDisplay('Mod+B')],
		['Italic', formatForDisplay('Mod+I')],
		['Link', formatForDisplay('Mod+K')]
	] as const) {
		await page.getByRole('button', { name: label, exact: true }).hover();
		const tooltip = page.getByText(label, { exact: true });
		await expect.element(tooltip).toBeVisible();
		expect(
			tooltip.element().closest('[data-tooltip-content]')?.querySelector('kbd')?.textContent?.trim()
		).toBe(hint);
		await page.getByLabelText('Manuscript header').hover();
		await expect.element(tooltip).not.toBeInTheDocument();
	}
	await page.getByRole('button', { name: 'Task checklist', exact: true }).click();
	await expect.element(editor).toHaveTextContent('- [ ] Draft');
	await expect.element(editor).toHaveFocus();
	const modifier = navigator.platform.includes('Mac') ? 'Meta' : 'Control';
	await userEvent.keyboard(`{${modifier}>}{Shift>}c{/Shift}{/${modifier}}`);
	await expect.element(editor).toHaveTextContent('Draft');
});
