import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vite-plus/test';

function source(path: string): string {
	return readFileSync(new URL(path, import.meta.url), 'utf8');
}

const layoutCss = source('../../../routes/layout.css');
const workspaceSource = source('./WriterWorkspace.svelte');
const editorThemeSource = source('./writer-editor-theme.ts');
const searchPanelSource = source('./writer-search-panel.ts');

// Set per element by the workspace, so they are not theme tokens.
const runtimeVariables = ['--editor-zoom-factor', '--heading-marker-width'];

function themeTokens(css: string): Set<string> {
	const start = css.indexOf('@theme static {');
	if (start === -1) {
		throw new Error('layout.css has no @theme static block');
	}
	const block = css.slice(start, css.indexOf('\n}', start)).replace(/\/\*[\s\S]*?\*\//g, '');
	return new Set(Array.from(block.matchAll(/(--[\w-]+)\s*:/g), ([, name]) => name ?? ''));
}

function readVariables(source: string): string[] {
	return Array.from(source.matchAll(/var\(\s*(--[\w-]+)/g), ([, name]) => name ?? '');
}

describe('writer tokens', () => {
	it('declares every variable the editor theme and search panel read', () => {
		const tokens = themeTokens(layoutCss);
		const read = new Set([
			...readVariables(editorThemeSource),
			...readVariables(searchPanelSource)
		]);

		expect(read.size).toBeGreaterThan(0);
		expect(
			[...read].filter((name) => !tokens.has(name) && !runtimeVariables.includes(name))
		).toEqual([]);
	});

	it('leaves only the workspace runtime variables out of the theme', () => {
		const tokens = themeTokens(layoutCss);

		for (const name of runtimeVariables) {
			expect(tokens.has(name)).toBe(false);
			expect(workspaceSource).toMatch(new RegExp(`${name}[=:]`));
		}
	});
});
