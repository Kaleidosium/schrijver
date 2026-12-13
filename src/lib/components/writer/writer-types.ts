import type { WriterNote } from '#lib/writer-manuscript.js';
export type { FocusScope, PartOfSpeech, ReviewCheck } from '#lib/writer-editor-rules.js';

export interface NoteView {
	readonly note: WriterNote;
	readonly label: string;
	readonly passage: string;
	readonly orphaned: boolean;
	readonly top: number;
}

export type ToolStatus =
	| { readonly kind: 'off' | 'loading' | 'ready' }
	| { readonly kind: 'failed'; readonly message: string };
