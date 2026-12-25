import { afterEach, expect, test, vi } from 'vite-plus/test';

afterEach(() => {
	vi.doUnmock('compromise');
	vi.doUnmock('write-good');
	vi.resetModules();
});

test('style reasons use the app’s typography, also when two checks share a phrase', async () => {
	const { analyzeStyle } = await import('./writer-editor-tools');
	const checks = {
		weasel: true,
		illusion: true,
		so: true,
		thereIs: true,
		passive: true,
		adverb: true,
		tooWordy: true,
		cliches: true,
		eprime: true
	};
	const messages = async (text: string) =>
		(await analyzeStyle(text, checks)).map(({ message }) => message);
	expect(await messages('There is a very good cat.')).toEqual(
		expect.arrayContaining([
			expect.stringMatching(/^“There is” may be unnecessary/),
			expect.stringMatching(/^“very” is a weasel word( and .+)?\.$/),
			expect.stringMatching(/“is” is a form of “to be”\.$/)
		])
	);
	expect(await messages('It is as easy as pie.')).toContainEqual(
		expect.stringMatching(/^“easy as pie” is a cliché/)
	);
	for (const message of await messages('So there is a very, very good cat, easy as pie.')) {
		expect(message).toMatch(/^“[^"]+[^"]*\.$/);
	}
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
