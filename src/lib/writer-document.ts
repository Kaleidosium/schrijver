import { DateTime, Result, Schema } from 'effect';

export interface OutlineItem {
	readonly level: number;
	readonly from: number;
	readonly label: string;
}

const MANUSCRIPT_EXTENSION = /\.(?:md|markdown|txt)$/i;

export function isManuscriptFileName(name: string): boolean {
	return MANUSCRIPT_EXTENSION.test(name);
}

export function manuscriptTitle(fileName: string): string {
	return fileName.replace(MANUSCRIPT_EXTENSION, '');
}

/** Only `.md` is left out of the name, so `novel.md` and `novel.txt` keep separate notes. */
export function sidecarName(markdownFile: string): string {
	const stem = markdownFile.replace(/\.md$/i, '');
	return `${isManuscriptFileName(stem) ? markdownFile : stem}.schrijver.json`;
}

/** Where notes may be: `sidecarName` first, then the older name that left out every extension. */
export function sidecarNames(markdownFile: string): readonly string[] {
	const older = `${manuscriptTitle(markdownFile)}.schrijver.json`;
	return [...new Set([sidecarName(markdownFile), older])];
}

const MarkdownFileName = Schema.String.check(
	Schema.makeFilter((name) => name.length > 0 && !/[/\\]/.test(name))
).pipe(Schema.brand('MarkdownFileName'));
export type MarkdownFileName = typeof MarkdownFileName.Type;

export function parseMarkdownFileName(
	name: string
): Result.Result<MarkdownFileName, { readonly message: string }> {
	const trimmed = name.trim();
	const normalized = trimmed && !isManuscriptFileName(trimmed) ? `${trimmed}.md` : trimmed;
	return Schema.decodeUnknownResult(MarkdownFileName)(normalized).pipe(
		Result.mapError(() => ({ message: 'Enter a file name without / or \\.' }))
	);
}

export function fallbackFileNames(
	name: MarkdownFileName,
	date: Date | DateTime.Utc
): { readonly markdown: string; readonly sidecar: string } {
	const extension = MANUSCRIPT_EXTENSION.exec(name)?.[0] ?? '.md';
	const iso = DateTime.isDateTime(date) ? DateTime.formatIso(date) : date.toISOString();
	const timestamp = iso.replace('T', '-').replace(/[:.]/g, '-');
	const markdown = `${name.slice(0, -extension.length)}-${timestamp}${extension}`;

	return { markdown, sidecar: sidecarName(markdown) };
}

export function hashText(text: string): string {
	let hash = 2166136261;

	for (let index = 0; index < text.length; index += 1) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, 16777619);
	}

	return (hash >>> 0).toString(16).padStart(8, '0');
}

export interface OutlineSyntaxSnapshot {
	cursor(): {
		readonly name: string;
		readonly from: number;
		readonly to: number;
		next(enter?: boolean): boolean;
	};
}

export function outlineItems(text: string, snapshot: OutlineSyntaxSnapshot): OutlineItem[] {
	const items: OutlineItem[] = [];
	const cursor = snapshot.cursor();

	// Only these hold headings; paragraphs and their inline nodes are most of the tree.
	const holdsHeadings = /^(?:Document|Blockquote|BulletList|OrderedList|ListItem)$/;

	do {
		const match = /^(?:ATX|Setext)Heading([1-6])$/.exec(cursor.name);

		if (!match) {
			continue;
		}

		const level = Number(match[1]);
		const source = text.slice(cursor.from, cursor.to);
		const label = source
			.replace(/^ {0,3}#{1,6}\s+/, '')
			.replace(/\s+#+\s*$/, '')
			.replace(/\n(?:=+|-+)\s*$/, '')
			.replace(/[*_~`[\]]/g, '')
			.trim();

		items.push({
			level,
			from: cursor.from,
			label: label || 'Untitled heading'
		});
	} while (cursor.next(holdsHeadings.test(cursor.name)));

	return items;
}
