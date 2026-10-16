export { resolveTextSelector } from './writer-anchor';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';

export interface OutlineItem {
	readonly id: string;
	readonly level: number;
	readonly from: number;
	readonly label: string;
}

export function sidecarName(markdownFile: string): string {
	return `${markdownFile.replace(/\.(?:md|markdown|txt)$/i, '')}.schrijver.json`;
}

export function normalizeMarkdownFileName(name: string): string {
	const trimmed = name.trim();

	if (!trimmed || /[/\\]/.test(trimmed)) {
		throw new Error('Enter a valid file name.');
	}

	return /\.(?:md|markdown|txt)$/i.test(trimmed) ? trimmed : `${trimmed}.md`;
}

export function fallbackFileNames(
	name: string,
	date: Date
): { readonly markdown: string; readonly sidecar: string } {
	const normalized = normalizeMarkdownFileName(name);
	const extension = normalized.match(/\.(?:md|markdown|txt)$/i)?.[0] ?? '.md';
	const timestamp = date.toISOString().replace('T', '-').replace(/[:.]/g, '-');
	const markdown = `${normalized.slice(0, -extension.length)}-${timestamp}${extension}`;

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

export function outlineItems(state: EditorState): OutlineItem[] {
	const items: OutlineItem[] = [];
	const tree = ensureSyntaxTree(state, state.doc.length, 5000) ?? syntaxTree(state);
	const cursor = tree.cursor();

	do {
		const match = /^(?:ATX|Setext)Heading([1-6])$/.exec(cursor.name);

		if (!match) {
			continue;
		}

		const level = Number(match[1]);
		const source = state.doc.sliceString(cursor.from, cursor.to);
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
