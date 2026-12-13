import { DateTime, Result, Schema } from 'effect';

export interface OutlineItem {
	readonly id: string;
	readonly level: number;
	readonly from: number;
	readonly label: string;
}

export function sidecarName(markdownFile: string): string {
	return `${markdownFile.replace(/\.(?:md|markdown|txt)$/i, '')}.schrijver.json`;
}

const MarkdownFileName = Schema.String.check(
	Schema.makeFilter((name) => name.length > 0 && !/[/\\]/.test(name))
).pipe(Schema.brand('MarkdownFileName'));
export type MarkdownFileName = typeof MarkdownFileName.Type;

export function parseMarkdownFileName(
	name: string
): Result.Result<MarkdownFileName, { readonly message: string }> {
	const trimmed = name.trim();
	const normalized =
		trimmed && !/\.(?:md|markdown|txt)$/i.test(trimmed) ? `${trimmed}.md` : trimmed;
	return Schema.decodeUnknownResult(MarkdownFileName)(normalized).pipe(
		Result.mapError(() => ({ message: 'Enter a valid file name.' }))
	);
}

export function fallbackFileNames(
	name: MarkdownFileName,
	date: Date | DateTime.Utc
): { readonly markdown: string; readonly sidecar: string } {
	const extension = name.match(/\.(?:md|markdown|txt)$/i)?.[0] ?? '.md';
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
		next(): boolean;
	};
}

export function outlineItems(text: string, snapshot: OutlineSyntaxSnapshot): OutlineItem[] {
	const items: OutlineItem[] = [];
	const cursor = snapshot.cursor();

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
			id: `${cursor.from}:${level}`,
			level,
			from: cursor.from,
			label: label || 'Untitled heading'
		});
	} while (cursor.next());

	return items;
}
