import { beforeEach, expect, test } from 'vite-plus/test';
import { page, userEvent } from 'vite-plus/test/browser/context';
import { render } from 'vitest-browser-svelte';
import WriterWorkspace from './WriterWorkspace.svelte';
import '../../../routes/layout.css';

beforeEach(() => {
	localStorage.clear();
});

test('Escape dismisses a dropdown and restores editor interaction', async () => {
	await render(WriterWorkspace);
	await page.getByRole('button', { name: 'File', exact: true }).click();
	await expect.element(page.getByRole('menu')).toBeVisible();

	await userEvent.keyboard('{Escape}');

	await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await editor.click();
	await expect.element(editor).toHaveFocus();
});

test('Escape closes the topmost menu or dialog before leaving reader mode', async () => {
	await render(WriterWorkspace);
	await page.getByRole('button', { name: 'View', exact: true }).click();
	await page.getByRole('menuitemcheckbox', { name: /Reader mode/ }).click();
	await expect.element(page.getByRole('article')).toBeVisible();

	await userEvent.keyboard('{Escape}');

	await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
	await expect.element(page.getByRole('article')).toBeVisible();
	await userEvent.keyboard(
		navigator.platform.includes('Mac') ? '{Meta>}/{/Meta}' : '{Control>}/{/Control}'
	);
	await expect.element(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();

	await userEvent.keyboard('{Escape}');

	await expect
		.element(page.getByRole('dialog', { name: 'Keyboard shortcuts' }))
		.not.toBeInTheDocument();
	await expect.element(page.getByRole('article')).toBeVisible();

	await userEvent.keyboard('{Escape}');

	await expect.element(page.getByRole('article')).not.toBeInTheDocument();
	await expect.element(page.getByRole('textbox', { name: 'Markdown manuscript' })).toHaveFocus();
});

test('Escape still closes manuscript search', async () => {
	await render(WriterWorkspace);
	await page.getByRole('button', { name: 'Search', exact: true }).click();
	await expect.element(page.getByRole('textbox', { name: 'Find', exact: true })).toBeVisible();

	await userEvent.keyboard('{Escape}');

	await expect
		.element(page.getByRole('textbox', { name: 'Find', exact: true }))
		.not.toBeInTheDocument();
	await expect.element(page.getByRole('textbox', { name: 'Markdown manuscript' })).toHaveFocus();
});
