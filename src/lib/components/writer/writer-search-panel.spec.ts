import { SearchQuery } from '@codemirror/search';
import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vite-plus/test';
import { calculateSearchResult } from './writer-search-panel';

describe('writer-search-panel', () => {
	it('keeps empty, invalid, successful and unexpected counting outcomes distinct', () => {
		const state = EditorState.create({ doc: 'word '.repeat(1100) });
		expect(calculateSearchResult(state, new SearchQuery({ search: '' }))).toEqual({
			kind: 'empty'
		});
		expect(calculateSearchResult(state, new SearchQuery({ search: '[', regexp: true }))).toEqual({
			kind: 'invalid'
		});
		expect(calculateSearchResult(state, new SearchQuery({ search: 'word' }))).toEqual({
			kind: 'matches',
			stats: { current: 0, total: 1000 }
		});
		class BrokenQuery extends SearchQuery {
			override getCursor(): never {
				throw new Error('injected cursor failure');
			}
		}
		const broken = new BrokenQuery({ search: 'word' });
		expect(calculateSearchResult(state, broken)).toEqual({
			kind: 'failed',
			message: 'injected cursor failure'
		});
	});
	describe('calculateSearchResult', () => {
		it('distinguishes an empty query', () => {
			const state = EditorState.create({ doc: 'Hello world! Hello again.' });
			const query = new SearchQuery({ search: '' });
			const stats = calculateSearchResult(state, query);

			expect(stats).toEqual({ kind: 'empty' });
		});

		it('returns successful zero counts for a query with no matches', () => {
			const state = EditorState.create({ doc: 'The quick brown fox' });
			const query = new SearchQuery({ search: 'zebra' });
			const stats = calculateSearchResult(state, query);

			expect(stats).toEqual({ kind: 'matches', stats: { current: 0, total: 0 } });
		});

		it('calculates total matches correctly', () => {
			const state = EditorState.create({ doc: 'apple banana apple cherry apple' });
			const query = new SearchQuery({ search: 'apple' });
			const stats = calculateSearchResult(state, query);

			expect(stats).toEqual({ kind: 'matches', stats: { current: 0, total: 3 } });
		});

		it('detects current match when selection is exactly on a match', () => {
			const doc = 'apple banana apple cherry apple';
			// second "apple" starts at index 13, ends at index 18
			const state = EditorState.create({
				doc,
				selection: EditorSelection.single(13, 18)
			});
			const query = new SearchQuery({ search: 'apple' });
			const stats = calculateSearchResult(state, query);

			expect(stats).toEqual({ kind: 'matches', stats: { current: 2, total: 3 } });
		});

		it('detects current match when selection cursor is inside a match range', () => {
			const doc = 'apple banana apple cherry apple';
			// selection inside first apple
			const state = EditorState.create({
				doc,
				selection: EditorSelection.single(1, 4)
			});
			const query = new SearchQuery({ search: 'apple' });
			const stats = calculateSearchResult(state, query);

			expect(stats).toEqual({ kind: 'matches', stats: { current: 1, total: 3 } });
		});

		it('handles case sensitive searches', () => {
			const doc = 'Word word WORD Word';
			const state = EditorState.create({ doc });

			const caseQuery = new SearchQuery({ search: 'Word', caseSensitive: true });
			const caseStats = calculateSearchResult(state, caseQuery);
			expect(caseStats).toEqual({ kind: 'matches', stats: { current: 0, total: 2 } });

			const insensitiveQuery = new SearchQuery({ search: 'Word', caseSensitive: false });
			const insensitiveStats = calculateSearchResult(state, insensitiveQuery);
			expect(insensitiveStats).toEqual({ kind: 'matches', stats: { current: 0, total: 4 } });
		});

		it('handles whole word searches', () => {
			const doc = 'the theater other the';
			const state = EditorState.create({ doc });

			const wordQuery = new SearchQuery({ search: 'the', wholeWord: true });
			const wordStats = calculateSearchResult(state, wordQuery);
			expect(wordStats).toEqual({ kind: 'matches', stats: { current: 0, total: 2 } });

			const substringQuery = new SearchQuery({ search: 'the', wholeWord: false });
			const substringStats = calculateSearchResult(state, substringQuery);
			expect(substringStats).toEqual({ kind: 'matches', stats: { current: 0, total: 4 } });
		});

		it('handles regex searches', () => {
			const doc = 'item1, item24, item300, not_item';
			const state = EditorState.create({ doc });

			const regexQuery = new SearchQuery({ search: 'item\\d+', regexp: true });
			const regexStats = calculateSearchResult(state, regexQuery);
			expect(regexStats).toEqual({ kind: 'matches', stats: { current: 0, total: 3 } });
		});

		it('handles invalid regex without crashing', () => {
			const doc = 'Some text [unclosed bracket';
			const state = EditorState.create({ doc });

			const invalidRegexQuery = new SearchQuery({ search: '[unclosed', regexp: true });
			const stats = calculateSearchResult(state, invalidRegexQuery);
			expect(stats).toEqual({ kind: 'invalid' });
		});
	});
});
