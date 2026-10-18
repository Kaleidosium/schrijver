import { afterEach, expect, test, vi } from 'vite-plus/test';

afterEach(() => {
	vi.doUnmock('compromise');
	vi.doUnmock('write-good');
	vi.resetModules();
});

test('syntax import stays lazy and its injected import rejection reaches the lifetime adapter', async () => {
	let loads = 0;
	vi.doMock('compromise', () => {
		loads += 1;
		throw new Error('Injected syntax import failure');
	});
	const { analyzeSyntax } = await import('./writer-editor-tools');
	expect(loads).toBe(0);
	await expect(
		analyzeSyntax('A draft.', {
			Adjective: true,
			Noun: true,
			Adverb: true,
			Verb: true,
			Conjunction: true
		})
	).rejects.toMatchObject({ cause: { message: 'Injected syntax import failure' } });
	expect(loads).toBe(1);
});

test('style import stays lazy and its injected import rejection remains an error', async () => {
	let loads = 0;
	vi.doMock('write-good', () => {
		loads += 1;
		throw new Error('Injected style import failure');
	});
	const { analyzeStyle } = await import('./writer-editor-tools');
	expect(loads).toBe(0);
	await expect(
		analyzeStyle('A draft.', {
			weasel: true,
			illusion: true,
			so: true,
			thereIs: true,
			passive: true,
			adverb: true,
			tooWordy: true,
			cliches: true,
			eprime: false
		})
	).rejects.toMatchObject({ cause: { message: 'Injected style import failure' } });
	expect(loads).toBe(1);
});
