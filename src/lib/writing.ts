import { estimate } from 'lesetid';
import { Marked } from 'marked';
import markedFootnote from 'marked-footnote';

export interface TextRange {
	readonly from: number;
	readonly to: number;
}

/** The runtime's own locale, resolved once by the adapter that owns the segmenter. */
export function createSentenceSegmenter(): Intl.Segmenter {
	return new Intl.Segmenter(undefined, { granularity: 'sentence' });
}

export interface TaskStats {
	readonly total: number;
	readonly completed: number;
	readonly pending: number;
}

export interface ManuscriptStats {
	readonly words: number;
	readonly characters: number;
	readonly charactersWithoutSpaces: number;
	readonly sentences: number;
	readonly paragraphs: number;
	readonly readingTime: string;
	readonly readingTimeMinutes: number;
	readonly tasks: TaskStats;
}

export interface SelectionStats {
	readonly words: number;
	readonly characters: number;
	readonly charactersWithoutSpaces: number;
	readonly sentences: number;
}

function isAsciiAlphanumeric(unit: number): boolean {
	return (unit >= 48 && unit <= 57) || (unit >= 65 && unit <= 90) || (unit >= 97 && unit <= 122);
}

// Counts `[A-Za-z0-9]+(?:['-][A-Za-z0-9]+)*` on every keystroke, so it allocates no matches.
function countWordsFromProse(prose: string): number {
	let count = 0;
	// Whether a letter here would continue the word: after a letter, or one joiner past it.
	let inWord = false;
	let joined = false;
	for (let index = 0; index < prose.length; index += 1) {
		const unit = prose.charCodeAt(index);
		if (isAsciiAlphanumeric(unit)) {
			if (!inWord && !joined) {
				count += 1;
			}
			inWord = true;
			joined = false;
		} else {
			joined = inWord && (unit === 39 || unit === 45);
			inWord = false;
		}
	}
	return count;
}

export function countWords(markdown: string): number {
	return countWordsFromProse(maskMarkdownForProse(markdown));
}

interface CodeFence {
	readonly mark: string;
	readonly length: number;
}

const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})/;
// Every block marker below starts with one of these, so plain prose lines skip all of them.
const BLOCK_MARKER_LINE = /^\s*[-+*_`~#>[\d]/;

function nextFence(open: CodeFence | undefined, marker: string): CodeFence | undefined {
	const mark = marker.charAt(0);
	if (!open) {
		return { mark, length: marker.length };
	}
	return open.mark === mark && marker.length >= open.length ? undefined : open;
}

export function maskMarkdownForProse(markdown: string): string {
	return maskFrom(markdown, undefined);
}

// Every pattern stays within one line, so any run of whole lines can be masked alone, given
// the code fence that is open where it starts.
function maskFrom(markdown: string, openFence: CodeFence | undefined): string {
	const units = new Uint16Array(markdown.length);
	for (let index = 0; index < units.length; index += 1) {
		units[index] = markdown.charCodeAt(index);
	}
	const mask = (from: number, length: number): void => {
		units.fill(32, from, from + length);
	};
	const maskPattern = (pattern: RegExp): void => {
		for (const match of markdown.matchAll(pattern)) {
			mask(match.index, match[0].length);
		}
	};
	let codeFence = openFence;

	for (let from = 0, to = 0; from <= markdown.length; from = to + 1) {
		const newline = markdown.indexOf('\n', from);
		to = newline === -1 ? markdown.length : newline;
		const line = markdown.slice(from, to);
		const isMarked = BLOCK_MARKER_LINE.test(line);

		const fence = isMarked ? FENCE_LINE.exec(line)?.[1] : undefined;
		if (fence) {
			mask(from, line.length);
			codeFence = nextFence(codeFence, fence);
			continue;
		}
		if (codeFence || (isMarked && /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line))) {
			mask(from, line.length);
			continue;
		}
		if (!isMarked) {
			continue;
		}

		mask(from, /^ {0,3}#{1,6}\s+/.exec(line)?.[0].length ?? 0);
		mask(from, /^ {0,3}>\s?/.exec(line)?.[0].length ?? 0);
		const list = /^(\s*)((?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/.exec(line);
		mask(from + (list?.[1]?.length ?? 0), list?.[2]?.length ?? 0);
		mask(from, /^ {0,3}\[\^[^\]\n]+\]:\s*/.exec(line)?.[0].length ?? 0);
	}

	maskPattern(/`+[^`\n]+`+/g);
	for (const match of markdown.matchAll(/!?\[[^\]\n]*]\([^)\n]*\)/g)) {
		const [text] = match;
		if (text.startsWith('!')) {
			mask(match.index, text.length);
			continue;
		}
		const closeLabel = text.indexOf(']');
		mask(match.index, 1);
		mask(match.index + closeLabel, text.length - closeLabel);
	}
	maskPattern(/\[\^[^\]\n]+\]/g);
	maskPattern(/https?:\/\/[^\s)]+/g);
	maskPattern(/[*_~]/g);

	// One code unit in, one out: offsets in the prose are offsets in the manuscript.
	return new TextDecoder('utf-16le', { ignoreBOM: true }).decode(units);
}

function lineAt(text: string, position: number): TextRange {
	const newline = text.indexOf('\n', position);
	return {
		from: position === 0 ? 0 : text.lastIndexOf('\n', position - 1) + 1,
		to: newline === -1 ? text.length : newline
	};
}

// Walks outward from the cursor, so its cost follows the paragraph, not the manuscript.
export function activeParagraphRange(markdown: string, cursor: number): TextRange {
	const isBlank = (line: TextRange): boolean => !markdown.slice(line.from, line.to).trim();
	let { from, to } = lineAt(markdown, Math.min(Math.max(cursor, 0), markdown.length));
	if (isBlank({ from, to })) {
		return { from, to };
	}
	while (from > 0) {
		const previous = lineAt(markdown, from - 1);
		if (isBlank(previous)) {
			break;
		}
		from = previous.from;
	}
	while (to < markdown.length) {
		const next = lineAt(markdown, to + 1);
		if (isBlank(next)) {
			break;
		}
		to = next.to;
	}
	return { from, to };
}

function openFenceAt(markdown: string, position: number): CodeFence | undefined {
	let open: CodeFence | undefined;
	for (const match of markdown.slice(0, position).matchAll(/(?:^|\n) {0,3}(`{3,}|~{3,})/g)) {
		if (match[1]) {
			open = nextFence(open, match[1]);
		}
	}
	return open;
}

export function activeSentenceRange(
	markdown: string,
	cursor: number,
	segmenter: Intl.Segmenter
): TextRange {
	const paragraph = activeParagraphRange(markdown, cursor);
	const prose = maskFrom(
		markdown.slice(paragraph.from, paragraph.to),
		openFenceAt(markdown, paragraph.from)
	);
	const position = Math.min(Math.max(cursor, paragraph.from), paragraph.to);
	let sentence = paragraph;

	for (const { index, segment } of segmenter.segment(prose)) {
		const trimmed = segment.trim();
		if (!trimmed) {
			continue;
		}
		const from = paragraph.from + index + segment.indexOf(trimmed);
		sentence = { from, to: from + trimmed.length };
		if (position < paragraph.from + index + segment.length) {
			break;
		}
	}

	return sentence;
}

export const countCharacters = (markdown: string): number => markdown.length;
export const countCharactersWithoutSpaces = (markdown: string): number =>
	markdown.replace(/\s/g, '').length;

function countSentencesFromProse(prose: string, segmenter: Intl.Segmenter): number {
	const paragraphs = prose.split(/\n\s*\n/);
	let count = 0;

	for (const paragraph of paragraphs) {
		const trimmed = paragraph.trim();

		if (!trimmed) {
			continue;
		}

		for (const segment of segmenter.segment(trimmed)) {
			if (/\S/.test(segment.segment)) {
				count += 1;
			}
		}
	}

	return count;
}

export function countSentences(markdown: string, segmenter: Intl.Segmenter): number {
	return countSentencesFromProse(maskMarkdownForProse(markdown), segmenter);
}

function countParagraphsFromProse(prose: string): number {
	const trimmed = prose.trim();

	if (trimmed.length === 0) {
		return 0;
	}

	return trimmed.split(/\n\s*\n/).filter((block) => block.trim().length > 0).length;
}

export function countParagraphs(markdown: string): number {
	return countParagraphsFromProse(maskMarkdownForProse(markdown));
}

export function countTasks(markdown: string): TaskStats {
	const matches = markdown.matchAll(/^(\s*)(?:[-+*]|\d+[.)])\s+\[([ xX])\]/gm);
	let total = 0;
	let completed = 0;

	for (const match of matches) {
		total += 1;
		const mark = match[2]?.toLowerCase();

		if (mark === 'x') {
			completed += 1;
		}
	}

	return {
		total,
		completed,
		pending: total - completed
	};
}

function estimateReadingTimeFromProse(prose: string): {
	readonly minutes: number;
	readonly text: string;
} {
	const estimation = estimate(prose);

	return {
		minutes: estimation.minutes,
		text: estimation.text
	};
}

export function estimateReadingTime(markdown: string): {
	readonly minutes: number;
	readonly text: string;
} {
	return estimateReadingTimeFromProse(maskMarkdownForProse(markdown));
}

export function calculateManuscriptStats(
	markdown: string,
	segmenter: Intl.Segmenter
): ManuscriptStats {
	const prose = maskMarkdownForProse(markdown);
	const words = countWordsFromProse(prose);
	const characters = countCharacters(markdown);
	const charactersWithoutSpaces = countCharactersWithoutSpaces(markdown);
	const sentences = countSentencesFromProse(prose, segmenter);
	const paragraphs = countParagraphsFromProse(prose);
	const reading = estimateReadingTimeFromProse(prose);
	const tasks = countTasks(markdown);

	return {
		words,
		characters,
		charactersWithoutSpaces,
		sentences,
		paragraphs,
		readingTime: reading.text,
		readingTimeMinutes: reading.minutes,
		tasks
	};
}

export function calculateSelectionStats(
	selectedText: string,
	segmenter: Intl.Segmenter
): SelectionStats {
	const prose = maskMarkdownForProse(selectedText);
	const words = countWordsFromProse(prose);
	const characters = countCharacters(selectedText);
	const charactersWithoutSpaces = countCharactersWithoutSpaces(selectedText);
	const sentences = countSentencesFromProse(prose, segmenter);

	return {
		words,
		characters,
		charactersWithoutSpaces,
		sentences
	};
}

const markdownParser = new Marked({
	gfm: true,
	breaks: true
}).use(markedFootnote(), {
	renderer: {
		// Marks the headings the outline lists, so raw HTML headings don't shift its order.
		heading({ tokens, depth }) {
			return `<h${depth} data-heading>${this.parser.parseInline(tokens)}</h${depth}>\n`;
		}
	}
});

export function renderMarkdown(markdown: string): string {
	if (!markdown || !markdown.trim()) {
		return '';
	}

	return markdownParser.parse(markdown) as string;
}
