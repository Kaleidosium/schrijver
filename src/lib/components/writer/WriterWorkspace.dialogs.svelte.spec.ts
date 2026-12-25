import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { getFormatForDisplay, type HotkeyChord } from '@tanstack/svelte-hotkeys';
import { page, userEvent } from 'vite-plus/test/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import { hashText } from '#lib/writer-document.js';
import WriterWorkspace from './WriterWorkspace.svelte';
import {
	clippingAncestor,
	computedColour,
	focusRingOutline,
	labelStart,
	outline,
	ringRoom,
	setViewport
} from './writer-test-measure';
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
	scratch.key = `schrijver-dialogs-${crypto.randomUUID()}`;
});
const scratchFolders: string[] = [];
afterEach(async () => {
	cleanup();
	localStorage.removeItem(scratch.key);
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	const root = await navigator.storage.getDirectory();
	for (const name of scratchFolders.splice(0)) {
		await root.removeEntry(name, { recursive: true });
	}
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
const keyText = (shortcut: HotkeyChord) =>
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

// ---- WriterDialog: the frame, footer and starting focus of six dialog kinds ----------

const selectAll = navigator.platform.includes('Mac') ? '{Meta>}a{/Meta}' : '{Control>}a{/Control}';
const editorBox = () => page.getByRole('textbox', { name: 'Markdown manuscript' });

async function fileAction(name: RegExp): Promise<void> {
	await page.getByRole('button', { name: 'File', exact: true }).click();
	await page.getByRole('menuitem', { name }).click();
}
async function scratchDirectory(
	files: Readonly<Record<string, string>>
): Promise<FileSystemDirectoryHandle> {
	const root = await navigator.storage.getDirectory();
	const name = `dialogs-${crypto.randomUUID()}`;
	scratchFolders.push(name);
	const folder = await root.getDirectoryHandle(name, { create: true });
	for (const [file, text] of Object.entries(files)) {
		const stream = await (await folder.getFileHandle(file, { create: true })).createWritable();
		await stream.write(text);
		await stream.close();
	}
	return folder;
}
async function annotate(): Promise<void> {
	await userEvent.type(editorBox(), 'Selected passage');
	await userEvent.keyboard(selectAll);
	await page.getByRole('button', { name: 'Add annotation', exact: true }).click();
	await expect
		.element(page.getByRole('textbox', { name: 'Annotation on “Selected passage”' }))
		.toHaveFocus();
}

type Kind = {
	readonly title: string;
	readonly dismissal: 'Cancel' | 'Close';
	// The accessible name of the control focus starts on.
	readonly start: string;
	// The guide's description is for screen readers only.
	readonly descriptionHidden?: true;
	readonly open: () => Promise<void>;
};
const kinds = {
	name: {
		title: 'Download manuscript',
		dismissal: 'Cancel',
		start: 'File name',
		open: async () => {
			vi.stubGlobal('showDirectoryPicker', undefined);
			await render(WriterWorkspace);
			await userEvent.type(editorBox(), 'Draft');
			await fileAction(/^Download manuscript/);
		}
	},
	unsaved: {
		title: 'Unsaved changes',
		dismissal: 'Cancel',
		start: 'Cancel',
		open: async () => {
			await render(WriterWorkspace);
			await userEvent.type(editorBox(), 'Draft');
			await fileAction(/^New manuscript/);
		}
	},
	reconnect: {
		title: 'Reconnect recovered work',
		dismissal: 'Cancel',
		start: 'Cancel',
		open: async () => {
			const sidecar = (body: string) => ({
				version: 1,
				projectId: 'recovered-id',
				markdownFile: 'scratch.md',
				notes: [
					{
						id: 'same-note',
						body,
						createdAt: '2026-01-01T00:00:00.000Z',
						updatedAt: '2026-01-01T00:00:00.000Z',
						resolved: false
					}
				]
			});
			const folder = await scratchDirectory({
				'scratch.md': 'Disk original',
				'scratch.schrijver.json': JSON.stringify(sidecar('Disk note'))
			});
			localStorage.setItem(
				scratch.key,
				JSON.stringify({
					version: 1,
					markdown: 'Recovered edits',
					fileName: 'scratch.md',
					sidecar: sidecar('Recovered note'),
					context: { anchor: 0, head: 0, scrollTop: 0, outlineOpen: false, notesOpen: false },
					updatedAt: '2026-01-01T00:00:00.000Z',
					revision: 5,
					baselineHash: hashText('Disk original')
				})
			);
			vi.stubGlobal(
				'showDirectoryPicker',
				vi.fn(async () => folder)
			);
			await render(WriterWorkspace);
			await expect.element(editorBox()).toHaveTextContent('Recovered edits');
			await fileAction(/^Open /);
		}
	},
	overwrite: {
		title: 'Replace existing file',
		dismissal: 'Cancel',
		start: 'Cancel',
		open: async () => {
			const folder = await scratchDirectory({ 'story.md': 'Finished' });
			vi.stubGlobal(
				'showDirectoryPicker',
				vi.fn(async () => folder)
			);
			await render(WriterWorkspace);
			await userEvent.type(editorBox(), 'Draft');
			await fileAction(/^Save manuscript(?! as)/);
			await page.getByRole('textbox', { name: 'File name' }).fill('story');
			await page.getByRole('button', { name: 'Save', exact: true }).click();
		}
	},
	'note confirm': {
		title: 'Delete manuscript note',
		dismissal: 'Cancel',
		start: 'Cancel',
		open: async () => {
			await render(WriterWorkspace);
			await page.getByRole('button', { name: 'Notes', exact: true }).click();
			await page.getByRole('button', { name: 'Add manuscript note' }).click();
			await page.getByRole('button', { name: 'Delete manuscript note' }).click();
		}
	},
	'annotation confirm': {
		title: 'Delete annotation',
		dismissal: 'Cancel',
		start: 'Cancel',
		open: async () => {
			await render(WriterWorkspace);
			await annotate();
			await page.getByRole('button', { name: 'Delete annotation: “Selected passage”' }).click();
		}
	},
	alert: {
		title: 'Select text',
		dismissal: 'Close',
		start: 'Close',
		open: async () => {
			await render(WriterWorkspace);
			await annotate();
			// The notes rail overlays the editor below 64rem, so focus it without a click.
			(editorBox().element() as HTMLElement).focus();
			await userEvent.keyboard(selectAll);
			await userEvent.keyboard('{Backspace}');
			await expect
				.element(page.getByRole('button', { name: 'Passage not found: “Selected passage”' }))
				.toHaveTextContent('Passage not found');
			await page.getByRole('button', { name: /^Reattach annotation/ }).click();
		}
	},
	guide: {
		title: 'Keyboard shortcuts',
		dismissal: 'Close',
		start: 'Close keyboard shortcuts',
		descriptionHidden: true,
		open: async () => {
			await render(WriterWorkspace);
			await page.getByRole('button', { name: 'Shortcuts', exact: true }).click();
		}
	},
	'Open manuscript': {
		title: 'Open manuscript',
		dismissal: 'Cancel',
		start: 'Cancel',
		open: async () => {
			const folder = await scratchDirectory({ 'story-alpha.md': 'Alpha', 'story-beta.md': 'Beta' });
			vi.stubGlobal(
				'showDirectoryPicker',
				vi.fn(async () => folder)
			);
			await render(WriterWorkspace);
			await fileAction(/^Open /);
		}
	}
} satisfies Readonly<Record<string, Kind>>;

/** Open one kind at a viewport and return its dialog, settled on its starting focus. */
async function openKind(kind: Kind, width: number, height: number): Promise<HTMLElement> {
	await setViewport(width, height);
	await kind.open();
	const dialog = page.getByRole('dialog', { name: kind.title, exact: true });
	await expect.element(dialog).toBeVisible();
	const element = dialog.element();
	if (!(element instanceof HTMLElement)) {
		throw new Error(`Expected the ${kind.title} dialog to be HTML`);
	}
	await expect.poll(() => accessibleName(document.activeElement)).toBe(kind.start);
	return element;
}
function accessibleName(element: Element | null): string | undefined {
	return element?.getAttribute('aria-label') ?? element?.textContent?.trim();
}
function footerOf(dialog: HTMLElement): HTMLElement {
	const footer = dialog.querySelector<HTMLElement>('[data-dialog-footer]');
	if (!footer) {
		throw new Error('Expected a dialog footer');
	}
	return footer;
}
const footerButtons = (dialog: HTMLElement) =>
	Array.from(footerOf(dialog).querySelectorAll<HTMLElement>('button'));
const focusables = (dialog: HTMLElement) =>
	Array.from(
		dialog.querySelectorAll<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')
	);
/** The dialog's content box in the viewport: its padding box less its padding. */
function contentBox(dialog: HTMLElement): { left: number; right: number } {
	const box = dialog.getBoundingClientRect();
	const style = getComputedStyle(dialog);
	return {
		left: box.left + dialog.clientLeft + Number.parseFloat(style.paddingLeft),
		right: box.left + dialog.clientLeft + dialog.clientWidth - Number.parseFloat(style.paddingRight)
	};
}
// Both heights are rounded, so 1px past the box is not overflow.
const overflows = (dialog: HTMLElement) => dialog.scrollHeight > dialog.clientHeight + 1;

const windows = [
	[360, 760],
	[1280, 800]
] as const;

for (const [kindName, kind] of Object.entries(kinds)) {
	for (const [width, height] of windows) {
		test(`the ${kindName} dialog has the one frame, header and footer at ${width}px`, async () => {
			const dialog = await openKind(kind, width, height);

			expect(Number.parseFloat(getComputedStyle(dialog).maxHeight)).toBeCloseTo(
				Math.min(608, height - 32),
				1
			);
			const title = document.getElementById(dialog.getAttribute('aria-labelledby') ?? '');
			expect(title?.textContent?.trim()).toBe(kind.title);
			expect(title?.getBoundingClientRect().height).toBeCloseTo(28, 1);
			const description = document.getElementById(dialog.getAttribute('aria-describedby') ?? '');
			if ('descriptionHidden' in kind) {
				expect(description?.textContent?.trim()).not.toBe('');
				expect(description?.getBoundingClientRect().width).toBeLessThanOrEqual(1);
			} else {
				expect(description?.getBoundingClientRect().top).toBeGreaterThanOrEqual(
					title?.getBoundingClientRect().bottom ?? Number.POSITIVE_INFINITY
				);
			}

			const footer = footerOf(dialog);
			// Chromium 160 serializes `flex-end` as `flow-end`.
			expect(['flex-end', 'flow-end']).toContain(getComputedStyle(footer).justifyContent);
			const buttons = footerButtons(dialog);
			const last = buttons.at(-1)?.getBoundingClientRect();
			expect(last?.right).toBeCloseTo(contentBox(dialog).right, 0);
			const [dismissal] = buttons;
			expect(dismissal?.textContent?.trim()).toBe(kind.dismissal);
			const secondary = getComputedStyle(dismissal ?? footer);
			const paper = getComputedStyle(dialog).backgroundColor;
			expect(secondary.backgroundColor).toBe(paper);
			expect(secondary.borderTopColor).not.toBe(secondary.backgroundColor);
		});
	}
}

test('the alert has one secondary button, Close', async () => {
	const dialog = await openKind(kinds.alert, 1280, 800);
	const buttons = footerButtons(dialog);
	expect(buttons.map((button) => button.textContent?.trim())).toEqual(['Close']);
	const [close] = buttons;
	if (!close) {
		throw new Error('Expected a Close button');
	}
	expect(getComputedStyle(close).backgroundColor).toBe(getComputedStyle(dialog).backgroundColor);
	close.click();
	await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
});

for (const [kindName, kind] of Object.entries(kinds)) {
	test(`the ${kindName} dialog fits and pins its footer at 200% zoom`, async () => {
		const dialog = await openKind(kind, 180, 380);
		const view = dialog.getBoundingClientRect();
		const content = contentBox(dialog);

		for (const control of focusables(dialog)) {
			const box = control.getBoundingClientRect();
			const name = accessibleName(control);
			expect(box.left, name).toBeGreaterThanOrEqual(content.left - 0.5);
			expect(box.right, name).toBeLessThanOrEqual(content.right + 0.5);
			expect(box.left, name).toBeGreaterThanOrEqual(0);
			expect(box.right, name).toBeLessThanOrEqual(window.innerWidth);
		}
		const inView = (button: HTMLElement) => {
			const box = button.getBoundingClientRect();
			return box.top >= view.top - 0.5 && box.bottom <= view.bottom + 0.5;
		};
		for (const button of footerButtons(dialog)) {
			expect(inView(button), accessibleName(button)).toBe(true);
		}

		const footer = footerOf(dialog);
		expect(getComputedStyle(footer).position).toBe('sticky');
		dialog.scrollTop = dialog.scrollHeight / 2;
		await expect.poll(() => footerButtons(dialog).every(inView)).toBe(true);
		dialog.scrollTop = 0;

		// Tab through every control: each one outside the footer scrolls clear of it.
		for (let step = 0; step < focusables(dialog).length; step += 1) {
			await userEvent.tab();
			const focused = document.activeElement;
			if (!(focused instanceof HTMLElement) || footer.contains(focused)) {
				continue;
			}
			await expect
				.poll(
					() => focused.getBoundingClientRect().bottom <= footer.getBoundingClientRect().top + 0.5
				)
				.toBe(true);
		}

		for (const control of focusables(dialog)) {
			expect(clippingAncestor(control)).toBe(dialog);
			expect(ringRoom(control), accessibleName(control)).toBeGreaterThanOrEqual(3);
		}
	});
}

for (const kindName of ['guide', 'Open manuscript'] as const) {
	test(`Tab in the ${kindName} dialog goes through the content and reaches the dismissal last`, async () => {
		const kind = kinds[kindName];
		const dialog = await openKind(kind, 1280, 800);
		const order = focusables(dialog);
		const [dismissal] = footerButtons(dialog);
		expect(order.at(-1)).toBe(dismissal);
		expect(accessibleName(dismissal ?? null)).toBe(kind.start);

		// Focus starts on the dismissal, so Tab wraps to the content and ends back on it.
		const visited: (string | undefined)[] = [];
		for (const _ of order) {
			await userEvent.tab();
			visited.push(accessibleName(document.activeElement));
		}
		expect(visited).toEqual(order.map((control) => accessibleName(control)));
	});
}

test('the scrolling guide drops the rule under its last row', async () => {
	const dialog = await openKind(kinds.guide, 360, 760);
	await expect.poll(() => dialog.hasAttribute('data-overflowing')).toBe(true);
	const rows = Array.from(dialog.querySelectorAll<HTMLElement>('dl > div'));
	const last = rows.at(-1);
	if (!last) {
		throw new Error('Expected guide rows');
	}
	const rule = getComputedStyle(footerOf(dialog)).borderTopColor;
	for (const row of rows.slice(0, -1)) {
		expect(getComputedStyle(row).borderBottomColor, row.textContent ?? '').toBe(rule);
	}
	expect(getComputedStyle(last).borderBottomWidth).toBe('1px');
	expect(getComputedStyle(last).borderBottomColor).toBe('rgba(0, 0, 0, 0)');
});

test('data-overflowing follows the content as the window changes', async () => {
	const dialog = await openKind(kinds.reconnect, 1280, 800);
	expect(overflows(dialog)).toBe(false);
	expect(dialog.hasAttribute('data-overflowing')).toBe(false);
	const footer = footerOf(dialog);
	expect(getComputedStyle(footer).borderTopWidth).toBe('0px');

	await setViewport(180, 380);
	await expect.poll(() => dialog.hasAttribute('data-overflowing')).toBe(true);
	expect(overflows(dialog)).toBe(true);
	expect(getComputedStyle(footer).borderTopWidth).toBe('1px');
	const probe = document.createElement('div');
	probe.style.paddingTop = 'var(--spacing-2xs)';
	document.body.append(probe);
	expect(getComputedStyle(footer).paddingTop).toBe(getComputedStyle(probe).paddingTop);
	probe.remove();
	expect(Number.parseFloat(dialog.style.getPropertyValue('--dialog-footer-size'))).toBeCloseTo(
		footer.getBoundingClientRect().height,
		0
	);
	expect(getComputedStyle(dialog).scrollPaddingBlockEnd).toBe(
		`${Number.parseFloat(dialog.style.getPropertyValue('--dialog-footer-size')) + 3}px`
	);

	await setViewport(1280, 800);
	await expect.poll(() => dialog.hasAttribute('data-overflowing')).toBe(false);
	expect(getComputedStyle(footer).borderTopWidth).toBe('0px');
});

test('footer buttons stack full width at 180px and stay one row at 360px', async () => {
	const dialog = await openKind(kinds.unsaved, 360, 760);
	const tops = () => footerButtons(dialog).map((button) => button.getBoundingClientRect().top);
	expect(new Set(tops()).size).toBe(1);

	await setViewport(180, 380);
	const footer = footerOf(dialog);
	await expect
		.poll(() =>
			footerButtons(dialog).every(
				(button) => Math.abs(button.getBoundingClientRect().width - footer.clientWidth) < 0.5
			)
		)
		.toBe(true);
	const stacked = tops();
	expect(stacked).toEqual([...stacked].sort((a, b) => a - b));
	expect(new Set(stacked).size).toBe(stacked.length);
});

for (const [width, height] of [
	[1280, 800],
	[180, 380]
] as const) {
	test(`Open manuscript cards with a long file name stay inside the dialog at ${width}px`, async () => {
		const name =
			'the-long-chapter-about-the-river-and-the-old-stone-bridge-and-everything-after.md';
		const folder = await scratchDirectory({
			'story-alpha.md': 'Alpha',
			[name]: 'Bridge'
		});
		vi.stubGlobal(
			'showDirectoryPicker',
			vi.fn(async () => folder)
		);
		await setViewport(width, height);
		await render(WriterWorkspace);
		await fileAction(/^Open /);
		const dialog = page.getByRole('dialog', { name: 'Open manuscript' });
		await expect.element(dialog.getByRole('button', { name, exact: true })).toBeVisible();
		const element = dialog.element() as HTMLElement;
		expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
		const content = contentBox(element);
		for (const card of element.querySelectorAll('button[aria-label$=".md"]')) {
			const box = card.getBoundingClientRect();
			expect(box.right, card.getAttribute('aria-label') ?? '').toBeLessThanOrEqual(
				content.right + 0.5
			);
			expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth);
		}
	});
}

test('guide keys stay inside the dialog at 180px', async () => {
	await setViewport(180, 380);
	await render(WriterWorkspace);
	await page.getByRole('button', { name: 'Shortcuts', exact: true }).click();
	const guide = page.getByRole('dialog', { name: 'Keyboard shortcuts', exact: true });
	await expect.element(guide).toBeVisible();
	const element = guide.element() as HTMLElement;
	const content = contentBox(element);
	for (const key of element.querySelectorAll('kbd')) {
		expect(key.getBoundingClientRect().right).toBeLessThanOrEqual(content.right + 0.5);
	}
});

// ---- Notices ------------------------------------------------------------------------

const notices = () => page.getByLabelText('Save and recovery notices');
const noticeParagraphs = () => Array.from(notices().element().querySelectorAll('p'));
/** The notice at `index`, in the strip's order. */
function noticeParagraph(index: number): HTMLParagraphElement {
	const paragraph = noticeParagraphs()[index];
	if (!paragraph) {
		throw new Error(`Missing notice ${index}`);
	}
	return paragraph;
}
const noticeLinks = (paragraph: Element) =>
	Array.from(paragraph.querySelectorAll('button'), (button) => button.textContent?.trim());

/** Open a manuscript pair whose notes file doesn't parse: the failed-action notice. */
async function failOpen(): Promise<void> {
	const note = {
		id: 'same',
		body: 'Duplicate',
		createdAt: '2026-01-01T00:00:00.000Z',
		updatedAt: '2026-01-01T00:00:00.000Z',
		resolved: false
	};
	await page.getByLabelText('Open files', { exact: true }).upload([
		new File(['Rejected'], 'renamed.txt', { type: 'text/plain' }),
		new File(
			[
				JSON.stringify({
					version: 1,
					projectId: 'bad',
					markdownFile: 'renamed.txt',
					notes: [note, note]
				})
			],
			'renamed.schrijver.json',
			{ type: 'application/json' }
		)
	]);
	await expect
		.poll(() => notices().element().textContent)
		.toContain('Schrijver could not open the manuscript. Two of the saved notes have the same ID.');
}

/** Storage that throws on reading the recovery copy: the recovery-unavailable notice. */
function denyStorage(name = 'SecurityError'): void {
	const get = Storage.prototype.getItem.bind(localStorage);
	vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
		if (key === scratch.key) {
			throw new DOMException('Injected storage denial', name);
		}
		return get(key);
	});
}

/** Keyboard modality, so the programmatic focus that follows matches :focus-visible. */
async function keyboardFocus(element: HTMLElement): Promise<void> {
	await userEvent.keyboard('{Shift}');
	element.focus();
	await expect.poll(() => element.matches(':focus-visible')).toBe(true);
}

for (const [access, picker, names] of [
	['with', vi.fn(), ['Save manuscript', 'Save manuscript as…', 'Open folder…']],
	['without', undefined, ['Download manuscript…', 'Open files…']]
] as const) {
	test(`notice actions ${access} folder access are inline accent-ink links that ring on keyboard focus`, async () => {
		vi.stubGlobal('showDirectoryPicker', picker);
		await render(WriterWorkspace);
		await failOpen();
		expect(noticeParagraphs()).toHaveLength(1);
		const paragraph = noticeParagraph(0);
		expect(noticeLinks(paragraph)).toEqual(names);
		expect(paragraph.textContent).toContain(` ${names.join(' · ')}`);
		expect(notices().element().querySelectorAll('button')).toHaveLength(names.length);
		const accentInk = computedColour('color', 'var(--color-accent-ink)');
		for (const link of paragraph.querySelectorAll('button')) {
			const style = getComputedStyle(link);
			expect(style.color, link.textContent ?? '').toBe(accentInk);
			expect(style.fontWeight, link.textContent ?? '').toBe('400');
			expect(style.textDecorationLine, link.textContent ?? '').toBe('underline');
			expect(style.display, link.textContent ?? '').not.toBe('block');
			await keyboardFocus(link);
			expect(outline(link), link.textContent ?? '').toBe(focusRingOutline());
		}
		expect(getComputedStyle(paragraph).color).toBe(computedColour('color', 'var(--color-ink)'));
	});
}

test('recovery notices name their actions', async () => {
	localStorage.setItem(scratch.key, '{"broken recovery');
	await render(WriterWorkspace);
	await expect
		.poll(() => notices().element().textContent)
		.toContain(
			'Schrijver kept an unreadable recovery copy and paused automatic recovery. The stored recovery data is damaged and cannot be read.'
		);
	expect(noticeLinks(noticeParagraph(0))).toEqual([
		'Discard unreadable recovery copy',
		'Retry recovery'
	]);
	cleanup();
	localStorage.removeItem(scratch.key);

	await render(WriterWorkspace);
	await userEvent.type(page.getByRole('textbox', { name: 'Markdown manuscript' }), 'This tab');
	window.dispatchEvent(new Event('pagehide'));
	await expect.poll(() => localStorage.getItem(scratch.key)).toContain('This tab');
	const stored = JSON.parse(localStorage.getItem(scratch.key) ?? '{}') as Record<string, unknown>;
	const other = JSON.stringify({
		...stored,
		markdown: 'Other work',
		sidecar: { ...(stored.sidecar as object), projectId: 'other-id' }
	});
	localStorage.setItem(scratch.key, other);
	window.dispatchEvent(new StorageEvent('storage', { key: scratch.key, newValue: other }));
	await expect
		.poll(() => notices().element().textContent)
		.toContain('The recovery copy holds work from another tab or an earlier session');
	expect(noticeLinks(noticeParagraph(0))).toEqual([
		'Restore other recovery copy',
		'Keep this tab’s work',
		'Retry recovery'
	]);
});

test('an issue message without closing punctuation gets a full stop before the next sentence', async () => {
	denyStorage('UnknownError');
	await render(WriterWorkspace);
	await expect
		.poll(() => noticeParagraphs()[0]?.textContent ?? '')
		.toContain('Injected storage denial. You can still edit and ');
	expect(noticeLinks(noticeParagraph(0))).toEqual(['Keep this tab’s work', 'Retry recovery']);
});

for (const [width, start] of [
	[360, 17],
	[1280, 109]
] as const) {
	test(`the notice message starts on the label line at ${width}px`, async () => {
		await setViewport(width, 800);
		denyStorage();
		await render(WriterWorkspace);
		await expect.element(notices()).toBeVisible();
		const paragraph = noticeParagraph(0);
		expect(
			paragraph.getBoundingClientRect().left + (labelStart(paragraph) ?? Number.NaN)
		).toBeCloseTo(start, 0);
	});
}

test('a single notice is 40px tall and two notices are 2xs apart at 1280px', async () => {
	denyStorage();
	await render(WriterWorkspace);
	await expect.element(notices()).toBeVisible();
	expect(notices().element().getBoundingClientRect().height).toBeCloseTo(40, 0);
	await failOpen();
	const [first, second] = [noticeParagraph(0), noticeParagraph(1)];
	expect(second.getBoundingClientRect().top - first.getBoundingClientRect().bottom).toBeCloseTo(
		10,
		1
	);
});

for (const width of [360, 850, 1032, 1280]) {
	test(`notice links keep at least 3px of ring room at ${width}px`, async () => {
		await setViewport(width, 800);
		denyStorage();
		await render(WriterWorkspace);
		await failOpen();
		const links = Array.from(notices().element().querySelectorAll('button'));
		expect(links).toHaveLength(5);
		for (const link of links) {
			expect(ringRoom(link), link.textContent ?? '').toBeGreaterThanOrEqual(3);
		}
	});
}

test('the guide opens at its title', async () => {
	await render(WriterWorkspace);
	await page.getByRole('button', { name: 'Shortcuts', exact: true }).click();
	const guide = page.getByRole('dialog');
	await expect
		.element(guide.getByRole('button', { name: 'Close keyboard shortcuts' }))
		.toHaveFocus();
	expect(guide.element().scrollTop).toBe(0);
	expect(guide.element().scrollHeight).toBeGreaterThan(guide.element().clientHeight);
});
