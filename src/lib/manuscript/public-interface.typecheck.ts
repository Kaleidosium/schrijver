// This file is checked by svelte-check. Never execute it at runtime.
import type { Manuscript, WriterNote, SavedTextAnchor } from '../writer-manuscript';

function constructionIsPrivate(manuscript: Manuscript, note: WriterNote, anchor: SavedTextAnchor) {
	// @ts-expect-error Public callers cannot construct an unchecked manuscript.
	const raw: Manuscript = { id: 'raw', text: '', notes: [] };
	// @ts-expect-error Public callers cannot construct unchecked anchors.
	const unchecked: SavedTextAnchor = { from: -1, to: 1, quote: 'no' };
	// @ts-expect-error Annotation always needs an accepted anchor.
	const invalid: WriterNote = { ...note, kind: 'annotation', selection: undefined };
	// @ts-expect-error Manuscript notes cannot carry anchors.
	const mixed: WriterNote = { ...note, kind: 'manuscript', selection: anchor };
	// @ts-expect-error Snapshots and their collections are immutable.
	manuscript.notes.push(note);
	// @ts-expect-error Notes are immutable.
	note.body = 'mutation';
	return [raw, unchecked, invalid, mixed];
}
void constructionIsPrivate;
