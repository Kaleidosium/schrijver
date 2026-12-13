import { resolveTextSelector } from './writer-anchor';
import type { MappedAnchor, WriterNote } from './writer-manuscript';
import type { TextRange } from './writing';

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

export interface HemingwayTransactionFacts {
	readonly enabled: boolean;
	readonly disabling: boolean;
	readonly event: 'undo' | 'redo' | 'composition' | 'other';
	readonly manuscriptEnd: number;
	readonly newManuscriptEnd: number;
	readonly changes: readonly {
		readonly from: number;
		readonly to: number;
		readonly insertedLength: number;
	}[];
	readonly selectionSet: boolean;
	readonly selection: readonly { readonly anchor: number; readonly head: number }[];
}

export type HemingwayPlan =
	| { readonly kind: 'pass' }
	| { readonly kind: 'reset'; readonly anchor: number }
	| { readonly kind: 'accept-at-end'; readonly anchor: number };

export function planHemingwayTransaction(facts: HemingwayTransactionFacts): HemingwayPlan {
	if (!facts.enabled || facts.disabling) {
		return { kind: 'pass' };
	}
	if (facts.event === 'undo' || facts.event === 'redo') {
		return { kind: 'reset', anchor: facts.manuscriptEnd };
	}
	if (facts.changes.length > 0) {
		const append = facts.changes.every(
			(change) =>
				change.insertedLength > 0 &&
				change.to === facts.manuscriptEnd &&
				(facts.event === 'composition' || change.from === facts.manuscriptEnd)
		);
		return append
			? { kind: 'accept-at-end', anchor: facts.newManuscriptEnd }
			: { kind: 'reset', anchor: facts.manuscriptEnd };
	}
	const cursor = facts.selection[0];
	if (
		facts.selectionSet &&
		(facts.selection.length !== 1 ||
			cursor?.anchor !== facts.newManuscriptEnd ||
			cursor.head !== facts.newManuscriptEnd)
	) {
		return { kind: 'accept-at-end', anchor: facts.newManuscriptEnd };
	}
	return { kind: 'pass' };
}

// Only resolved passages are valid inputs to the adapter's live change mapping.
export function resolvedAnnotationPassages(
	notes: readonly WriterNote[],
	text: string
): MappedAnchor[] {
	return notes.flatMap((note) => {
		if (note.kind !== 'annotation') {
			return [];
		}
		const range = resolveTextSelector(note.selection, text);
		return range ? [{ id: note.id, ...range }] : [];
	});
}

export interface NoteAnchorProjection {
	readonly orphaned: boolean;
	readonly range?: TextRange;
}

export function projectNoteAnchor(note: WriterNote, text: string): NoteAnchorProjection {
	if (note.kind !== 'annotation') {
		return { orphaned: false };
	}
	const range = resolveTextSelector(note.selection, text);
	return {
		orphaned: !range,
		...(range ? { range } : {})
	};
}

export interface ReviewSuggestion {
	readonly index: number;
	readonly offset: number;
	readonly reason: string;
}

export interface ReviewRange extends TextRange {
	readonly severity: 'info';
	readonly markClass: 'cm-prose-diagnostic';
	readonly message: string;
}

export function projectReviewRanges(
	prose: string,
	suggestions: readonly ReviewSuggestion[]
): ReviewRange[] {
	return suggestions.flatMap((suggestion) => {
		const range = trimProseRange(prose, suggestion.index, suggestion.index + suggestion.offset);
		return range
			? [
					{
						...range,
						severity: 'info',
						markClass: 'cm-prose-diagnostic',
						message: suggestion.reason
					}
				]
			: [];
	});
}

export interface SyntaxTerm {
	readonly tags?: readonly string[];
	readonly offset?: { readonly start: number; readonly length: number };
}

export interface SyntaxRange extends TextRange {
	readonly part: PartOfSpeech;
}

const SYNTAX_PRIORITY: readonly PartOfSpeech[] = [
	'Adjective',
	'Noun',
	'Adverb',
	'Verb',
	'Conjunction'
];

export function projectSyntaxRanges(
	prose: string,
	terms: readonly SyntaxTerm[],
	enabled: Readonly<Record<PartOfSpeech, boolean>>
): SyntaxRange[] {
	return terms.flatMap((term) => {
		const part = SYNTAX_PRIORITY.find((tag) => term.tags?.includes(tag));
		// A disabled high-priority tag must not fall through to another enabled tag.
		if (!part || !enabled[part] || !term.offset) {
			return [];
		}
		const range = trimProseRange(prose, term.offset.start, term.offset.start + term.offset.length);
		return range ? [{ ...range, part }] : [];
	});
}

function trimProseRange(prose: string, start: number, end: number): TextRange | undefined {
	if (!Number.isInteger(start) || !Number.isInteger(end)) {
		return undefined;
	}
	let from = Math.min(prose.length, Math.max(0, start));
	let to = Math.min(prose.length, Math.max(0, end));
	while (from < to && /\s/.test(prose.charAt(from))) {
		from += 1;
	}
	while (to > from && /\s/.test(prose.charAt(to - 1))) {
		to -= 1;
	}
	return from < to ? { from, to } : undefined;
}

export interface FocusRange extends TextRange {
	readonly kind: 'dim' | 'context';
}

export function projectFocusRanges(
	length: number,
	paragraph: TextRange,
	active: TextRange,
	scope: FocusScope
): FocusRange[] {
	if (scope === 'all') {
		return [];
	}
	const ranges: FocusRange[] = [];
	if (paragraph.from > 0) {
		ranges.push({ from: 0, to: paragraph.from, kind: 'dim' });
	}
	if (scope === 'sentence' && active.from > paragraph.from) {
		ranges.push({ from: paragraph.from, to: active.from, kind: 'context' });
	}
	if (scope === 'sentence' && active.to < paragraph.to) {
		ranges.push({ from: active.to, to: paragraph.to, kind: 'context' });
	}
	if (paragraph.to < length) {
		ranges.push({ from: paragraph.to, to: length, kind: 'dim' });
	}
	return ranges;
}
