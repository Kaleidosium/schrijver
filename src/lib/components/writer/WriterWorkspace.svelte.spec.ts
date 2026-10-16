import { beforeEach, expect, test } from 'vite-plus/test';
import { page, userEvent } from 'vite-plus/test/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import WriterWorkspace from './WriterWorkspace.svelte';
import '../../../routes/layout.css';

beforeEach(() => {
	cleanup();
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

const recoveryKey = 'schrijver:recovery:v1';
const selectAll = navigator.platform.includes('Mac') ? '{Meta>}a{/Meta}' : '{Control>}a{/Control}';

function recoveryText(): string {
	return localStorage.getItem(recoveryKey) ?? '';
}

async function importFiles(text: string, notes: unknown): Promise<void> {
	await page
		.getByLabelText('Open file', { exact: true })
		.upload([
			new File([text], 'renamed.txt', { type: 'text/plain' }),
			new File([JSON.stringify(notes)], 'renamed.schrijver.json', { type: 'application/json' })
		]);
}

test('manuscript notes keep editor focus while immutable bodies update and encode v1', async () => {
	await render(WriterWorkspace);
	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	await page.getByRole('button', { name: 'Add manuscript note' }).click();
	const note = page.getByRole('textbox', { name: "Writer's note", exact: true });
	await expect.element(note).toHaveFocus();
	await userEvent.type(note, 'A thought');
	await userEvent.keyboard(' continues');
	await expect.element(note).toHaveTextContent('A thought continues');
	await expect.element(note).toHaveFocus();
	await expect.poll(recoveryText).toContain('"body":"A thought continues"');
	await expect.poll(recoveryText).not.toContain('"kind"');
	await page.getByRole('button', { name: 'Resolve note: Manuscript note' }).click();
	await expect.element(note).toHaveAttribute('aria-readonly', 'true');
	await expect.poll(recoveryText).toContain('"resolved":true');
	await page.getByRole('button', { name: 'Reopen note: Manuscript note' }).click();
	await expect.element(note).toHaveAttribute('aria-readonly', 'false');
});

test('imported annotations remap live passages, refresh highlights, orphan, and reattach', async () => {
	await render(WriterWorkspace);
	const wire = {
		version: 1,
		projectId: 'old',
		markdownFile: 'old.md',
		notes: [
			{
				id: 'annotation',
				body: '',
				createdAt: 'yesterday',
				updatedAt: '',
				resolved: false,
				selection: { from: 30, to: 35, quote: 'Draft' }
			}
		]
	};
	await importFiles('Draft passage', wire);
	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await expect
		.element(page.getByRole('button', { name: 'Jump to annotation: Draft' }))
		.toBeVisible();
	// Import resolves a historical location before CodeMirror maps it.
	await editor.click();
	await userEvent.keyboard('{Home}{ArrowRight}{ArrowRight}X');
	await expect.element(editor).toHaveTextContent('DrXaft passage');
	await expect
		.poll(() => document.querySelector('.cm-writer-note-anchor')?.textContent)
		.toBe('DrXaft');
	await expect
		.element(page.getByRole('button', { name: 'Jump to annotation: DrXaft' }))
		.toBeVisible();
	await expect.poll(recoveryText).toContain('"markdownFile":"renamed.txt"');
	await expect.poll(recoveryText).toContain('"createdAt":"yesterday","updatedAt":""');
	await userEvent.keyboard(selectAll);
	await userEvent.keyboard('{Backspace}');
	await expect
		.element(page.getByRole('button', { name: 'Jump to annotation: Missing anchor' }))
		.toBeVisible();
	await expect.poll(() => document.querySelector('.cm-writer-note-anchor')).toBeNull();
	await expect.poll(recoveryText).toContain('"quote":"DrXaft"');
	await userEvent.keyboard('Replacement');
	await userEvent.keyboard(selectAll);
	await page.getByRole('button', { name: /Reattach annotation/ }).click();
	await expect
		.element(page.getByRole('button', { name: 'Jump to annotation: Replacement' }))
		.toBeVisible();
	await expect
		.poll(() => document.querySelector('.cm-writer-note-anchor')?.textContent)
		.toBe('Replacement');
});

test('new annotations capture the selected passage and retain note-editor typing', async () => {
	await render(WriterWorkspace);
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await userEvent.type(editor, 'Selected passage');
	await userEvent.keyboard(selectAll);
	await page.getByRole('button', { name: 'Add annotation to selection', exact: true }).click();
	const note = page.getByRole('textbox', { name: 'Annotation for "Selected passage"' });
	await expect.element(note).toHaveFocus();
	await userEvent.type(note, 'Revise this');
	await userEvent.keyboard(' later');
	await expect.element(note).toHaveTextContent('Revise this later');
	await expect.element(note).toHaveFocus();
	await expect.poll(recoveryText).toContain('"quote":"Selected passage"');
	await page.getByRole('button', { name: 'Resolve annotation: Selected passage' }).click();
	await expect.poll(() => document.querySelector('.cm-writer-note-anchor')).toBeNull();
	await page.getByRole('button', { name: 'Delete annotation: Selected passage' }).click();
	await page
		.getByRole('dialog', { name: 'Delete annotation' })
		.getByRole('button', { name: 'Delete', exact: true })
		.click();
	await expect.element(note).not.toBeInTheDocument();
	await expect.poll(recoveryText).toContain('"notes":[]');
});

test('malformed notes imports retain the current draft, notes, recovery, and original input', async () => {
	await render(WriterWorkspace);
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await userEvent.type(editor, 'Keep my draft');
	await page.getByRole('button', { name: 'Notes', exact: true }).click();
	await page.getByRole('button', { name: 'Add manuscript note' }).click();
	const note = page.getByRole('textbox', { name: "Writer's note", exact: true });
	await userEvent.type(note, 'Keep my note');
	await expect.poll(recoveryText).toContain('"body":"Keep my note"');
	const before = recoveryText();
	const wireNote = {
		id: 'same',
		body: 'Never installed',
		createdAt: '',
		updatedAt: '',
		resolved: false
	};
	await importFiles('Discarded replacement', {
		version: 1,
		projectId: 'bad',
		markdownFile: 'old.md',
		notes: [wireNote, wireNote]
	});
	await expect.element(page.getByRole('dialog', { name: 'Could not open file' })).toBeVisible();
	await expect.element(editor).toHaveTextContent('Keep my draft');
	await expect.element(note).toHaveTextContent('Keep my note');
	expect(recoveryText()).toBe(before);
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await editor.click();
	await userEvent.keyboard('{End} continues');
	await expect.element(editor).toHaveTextContent('Keep my draft continues');
});

test('malformed recovery bytes stay intact while a new draft remains editable', async () => {
	const bytes = '{"broken recovery';
	localStorage.setItem(recoveryKey, bytes);
	await render(WriterWorkspace);
	await expect
		.element(page.getByRole('dialog', { name: 'Could not restore recovery' }))
		.toBeVisible();
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	const editor = page.getByRole('textbox', { name: 'Markdown manuscript' });
	await userEvent.type(editor, 'Still editable');
	await expect.element(editor).toHaveTextContent('Still editable');
	// Final lifecycle flushing also leaves the rejected bytes intact.
	window.dispatchEvent(new Event('pagehide'));
	expect(recoveryText()).toBe(bytes);
});
