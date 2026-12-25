import { Result } from 'effect';
import { decodeSidecar, decodeRecovery, encodeSidecar } from './writer-manuscript';
import { resolveTextSelector } from './writer-anchor';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { describe, expect, it } from 'vite-plus/test';
import {
	fallbackFileNames,
	hashText,
	parseMarkdownFileName,
	outlineItems,
	sidecarName,
	sidecarNames
} from './writer-document';

describe('writer document helpers', () => {
	it('extracts headings from extended Markdown', () => {
		const text = '# One\n\nParagraph.\n\n## Two *words*\n\n> Quoted paragraph';

		expect(outlineItems(text, markdownLanguage.parser.parse(text))).toEqual([
			{ level: 1, from: 0, label: 'One' },
			{ level: 2, from: 19, label: 'Two words' }
		]);
	});

	it('traverses the supplied snapshot and labels setext, marked-up, and empty headings', () => {
		const text = 'Setext *one*\n===\n\n### **Three** ###\n\n## ';
		const snapshot = markdownLanguage.parser.parse(text);
		const expected = [
			{ level: 1, from: 0, label: 'Setext one' },
			{ level: 3, from: 18, label: 'Three' },
			{ level: 2, from: 37, label: 'Untitled heading' }
		];
		expect(outlineItems(text, snapshot)).toEqual(expected);
		expect(outlineItems(text, snapshot)).toEqual(expected);
	});

	it('validates sidecars and recovery journals', () => {
		const sidecar = {
			version: 1,
			projectId: 'project',
			markdownFile: 'old.md',
			notes: [
				{
					id: 'note',
					body: 'Revise this.',
					createdAt: '2026-06-23T00:00:00.000Z',
					updatedAt: '2026-06-23T00:00:00.000Z',
					resolved: false,
					selection: { from: 0, to: 5, quote: 'Draft' }
				}
			]
		};
		const journal = {
			version: 1,
			markdown: 'Draft',
			fileName: 'draft.md',
			baselineHash: hashText('Saved'),
			sidecar,
			context: {
				anchor: 2,
				head: 2,
				scrollTop: 10,
				outlineOpen: true,
				notesOpen: false
			},
			updatedAt: '2026-06-23T00:00:00.000Z',
			revision: 2
		};

		const accepted = Result.getOrThrow(decodeSidecar(sidecar, 'Draft', 'draft.md')).manuscript;
		expect(encodeSidecar(accepted, 'draft.md').markdownFile).toBe('draft.md');
		expect(accepted.notes[0]?.selection?.quote).toBe('Draft');
		expect(Result.getOrThrow(decodeRecovery(JSON.stringify(journal)))?.manuscript.text).toBe(
			'Draft'
		);
		expect(Result.isFailure(decodeRecovery('{bad json'))).toBe(true);
		expect(sidecarName('essay.md')).toBe('essay.schrijver.json');
		expect(
			Result.isFailure(
				decodeSidecar(
					{
						...sidecar,
						notes: [{ ...sidecar.notes[0], selection: { from: 0, to: 10, quote: 'mismatch' } }]
					},
					'Draft',
					'draft.md'
				)
			)
		).toBe(true);
	});

	it('supports anchor-less notes in sidecar files', () => {
		const sidecar = {
			version: 1,
			projectId: 'project',
			markdownFile: 'notes.md',
			notes: [
				{
					id: 'anchorless-note',
					body: 'General document thought.',
					createdAt: '2026-06-23T00:00:00.000Z',
					updatedAt: '2026-06-23T00:00:00.000Z',
					resolved: false
				}
			]
		};

		const parsed = Result.getOrThrow(decodeSidecar(sidecar, '', 'notes.md')).manuscript;
		expect(parsed.notes).toHaveLength(1);
		expect(parsed.notes[0]?.body).toBe('General document thought.');
		expect(parsed.notes[0]?.selection).toBeUndefined();
	});

	it('restores exact text selections and uses bounded local search', () => {
		const document = 'First repeated phrase. Later repeated phrase.';

		expect(resolveTextSelector({ from: 6, to: 21, quote: 'repeated phrase' }, document)).toEqual({
			from: 6,
			to: 21
		});
		expect(resolveTextSelector({ from: 35, to: 50, quote: 'repeated phrase' }, document)).toEqual({
			from: 29,
			to: 44
		});
	});

	it('does not jump to distant repeated phrases when text is deleted or far away', () => {
		const document = 'A'.repeat(400) + '\n\nDistant paragraph with Introduction sentence here.';

		// The sentence was deleted near offset 0, and the only other instance is 400+ chars away
		expect(
			resolveTextSelector({ from: 0, to: 27, quote: 'Introduction sentence here.' }, document)
		).toBeUndefined();
	});

	it('disambiguates identical phrases using prefix and suffix context', () => {
		const document = 'The small cat jumped. The big cat jumped.';
		const selectorWithPrefix = {
			from: 0,
			to: 20,
			quote: 'cat jumped',
			prefix: 'The big '
		};

		// Should match the second occurrence because prefix matches 'The big '
		expect(resolveTextSelector(selectorWithPrefix, document)).toEqual({
			from: 30,
			to: 40
		});
	});

	it.each([0, 400])(
		'prefers intact context over the same words at the old offset (%i apart)',
		(gap) => {
			const inserted = `the dog ran. ${'x'.repeat(gap)}`;
			const selector = { from: 0, to: 3, quote: 'the', prefix: '', suffix: ' cat sat' };
			expect(resolveTextSelector(selector, `${inserted}the cat sat`)).toEqual({
				from: inserted.length,
				to: inserted.length + 3
			});
		}
	);

	it('takes the nearest intact context, and the old offset once the context is gone', () => {
		const selector = { from: 6, to: 9, quote: 'cat', prefix: 'a ', suffix: ' sat' };
		expect(resolveTextSelector(selector, 'a cat sat. a cat sat.')?.from).toBe(2);
		expect(resolveTextSelector(selector, 'a cat sat. then a cat sat.')?.from).toBe(2);
		expect(
			resolveTextSelector({ ...selector, from: 13, to: 16 }, 'a cat sat. a cat sat.')?.from
		).toBe(13);
		expect(resolveTextSelector(selector, 'The   cat slept.')?.from).toBe(6);
	});

	it('returns undefined for collapsed selections', () => {
		const document = 'Some document text.';
		expect(resolveTextSelector({ from: 5, to: 5, quote: 'deleted' }, document)).toBeUndefined();
	});

	it.each([
		['novel.md', ['novel.schrijver.json']],
		['novel.MD', ['novel.schrijver.json']],
		['novel.txt', ['novel.txt.schrijver.json', 'novel.schrijver.json']],
		['novel.markdown', ['novel.markdown.schrijver.json', 'novel.schrijver.json']],
		// Without the exception, this would take the notes file of novel.txt.
		['novel.txt.md', ['novel.txt.md.schrijver.json', 'novel.txt.schrijver.json']]
	])('names the notes file of %s, then the older shared name', (name, names) => {
		expect(sidecarNames(name)).toEqual(names);
		expect(sidecarName(name)).toBe(names[0]);
	});

	it('never gives two manuscripts the same notes file', () => {
		const extensions = ['.md', '.markdown', '.txt'];
		const once = extensions.map((extension) => `novel${extension}`);
		const names = [...once, ...once.flatMap((name) => extensions.map((more) => name + more))];
		expect(new Set(names.map(sidecarName)).size).toBe(names.length);
	});

	it('creates matching, collision-resistant fallback file names', () => {
		const name = Result.getOrThrow(parseMarkdownFileName('essay.md'));
		const first = fallbackFileNames(name, new Date('2026-06-24T14:30:22.123Z'));
		const second = fallbackFileNames(name, new Date('2026-06-24T14:30:22.124Z'));

		expect(first).toEqual({
			markdown: 'essay-2026-06-24-14-30-22-123Z.md',
			sidecar: 'essay-2026-06-24-14-30-22-123Z.schrijver.json'
		});
		expect(second.markdown).not.toBe(first.markdown);
		expect(Result.getOrThrow(parseMarkdownFileName('notes'))).toBe('notes.md');
		expect(Result.getOrThrow(parseMarkdownFileName(' essay.markdown '))).toBe('essay.markdown');
		expect(Result.getOrThrow(parseMarkdownFileName('draft.TXT'))).toBe('draft.TXT');
	});

	it.each(['', '   ', '../notes', 'folder\\notes'])(
		'returns an expected filename failure for %j without throwing',
		(name) => {
			expect(parseMarkdownFileName(name)).toEqual(
				Result.fail({ message: 'Enter a file name without / or \\.' })
			);
		}
	);
});
