import { maskMarkdownForProse } from '#lib/writing.js';
import {
	projectReviewRanges,
	projectSyntaxRanges,
	type ReviewRange,
	type SyntaxRange
} from '#lib/writer-editor-rules.js';
import type { PartOfSpeech, ReviewCheck } from './writer-types';

// Third-party tool objects stay in this lazy shell adapter; only plain ranges leave it.
export async function analyzeStyle(
	text: string,
	checks: Readonly<Record<ReviewCheck, boolean>>
): Promise<ReviewRange[]> {
	const runner = (await import('write-good')).default;
	const prose = maskMarkdownForProse(text);
	return projectReviewRanges(prose, runner(prose, { ...checks }));
}

export async function analyzeSyntax(
	text: string,
	parts: Readonly<Record<PartOfSpeech, boolean>>
): Promise<SyntaxRange[]> {
	const parser = (await import('compromise')).default;
	const prose = maskMarkdownForProse(text);
	const matches: { terms?: { tags?: string[]; offset?: { start: number; length: number } }[] }[] =
		parser(prose)
			.terms()
			.json({ offset: true, terms: { tags: true, offset: true } });
	return projectSyntaxRanges(
		prose,
		matches.flatMap((match) => match.terms ?? []),
		parts
	);
}
