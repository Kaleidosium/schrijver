import type { WriterNote } from '#lib/writer-manuscript.js';

export type FocusScope = 'all' | 'paragraph' | 'sentence';
export type PartOfSpeech = 'Adjective' | 'Noun' | 'Adverb' | 'Verb' | 'Conjunction';
export type ReviewCheck =
	| 'weasel'
	| 'illusion'
	| 'so'
	| 'thereIs'
	| 'passive'
	| 'adverb'
	| 'tooWordy'
	| 'cliches'
	| 'eprime';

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
