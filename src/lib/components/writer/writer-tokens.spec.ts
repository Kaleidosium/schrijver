import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vite-plus/test';

function source(path: string): string {
	return readFileSync(new URL(path, import.meta.url), 'utf8');
}

const layoutCss = source('../../../routes/layout.css');
const workspaceSource = `${source('./WriterWorkspace.svelte')}\n${source('./writer-editor-extensions.ts')}`;
const editorThemeSource = source('./writer-editor-theme.ts');
const searchPanelSource = source('./writer-search-panel.ts');

// Set per element by the workspace, so they are not theme tokens.
const runtimeVariables = ['--editor-zoom-factor', '--heading-marker-width'];

function themeBlock(css: string): string {
	const start = css.indexOf('@theme static {');
	if (start === -1) {
		throw new Error('layout.css has no @theme static block');
	}
	return css.slice(start, css.indexOf('\n}', start)).replace(/\/\*[\s\S]*?\*\//g, '');
}

function themeTokens(css: string): Set<string> {
	return new Set(Array.from(themeBlock(css).matchAll(/(--[\w-]+)\s*:/g), ([, name]) => name ?? ''));
}

function themeValues(css: string): Map<string, string> {
	return new Map(
		Array.from(themeBlock(css).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g), ([, name, value]) => [
			name ?? '',
			(value ?? '').replace(/\s+/g, ' ').trim()
		])
	);
}

function readVariables(source: string): string[] {
	return Array.from(source.matchAll(/var\(\s*(--[\w-]+)/g), ([, name]) => name ?? '');
}

// The value of `property` in the rule whose selector is exactly `selector`.
function ruleValue(css: string, selector: string, property: string): string {
	const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const body = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
	const value = new RegExp(`(?:^|[;{\\s])${property}\\s*:\\s*([^;]+);`).exec(body)?.[1];
	if (value === undefined) {
		throw new Error(`layout.css sets no ${property} on ${selector}`);
	}
	return value.trim();
}

type Triple = readonly [number, number, number];
type Matrix = readonly [Triple, Triple, Triple];

interface Colour {
	readonly rgb: Triple;
	readonly alpha: number;
}

// The colour forms layout.css uses. A color-mix() with transparent interpolates premultiplied,
// so in any space it keeps the colour and scales its alpha.
function resolveColour(value: string, tokens: ReadonlyMap<string, string>): Colour {
	const reference = /^var\((--[\w-]+)\)$/.exec(value);
	if (reference) {
		const declared = tokens.get(reference[1] ?? '');
		if (declared === undefined) {
			throw new Error(`${reference[1]} is not declared`);
		}
		return resolveColour(declared, tokens);
	}
	const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(value);
	if (hex) {
		const channel = (index: 1 | 2 | 3): number => Number.parseInt(hex[index] ?? '', 16);
		return { rgb: [channel(1), channel(2), channel(3)], alpha: 1 };
	}
	const rgba = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(
		value
	);
	if (rgba) {
		const channel = (index: 1 | 2 | 3): number => Number(rgba[index]);
		return { rgb: [channel(1), channel(2), channel(3)], alpha: Number(rgba[4] ?? 1) };
	}
	const mix = /^color-mix\(in [\w-]+,\s*(.+)\s+([\d.]+)%,\s*transparent\)$/.exec(value);
	if (mix) {
		const base = resolveColour(mix[1] ?? '', tokens);
		return { rgb: base.rgb, alpha: (base.alpha * Number(mix[2])) / 100 };
	}
	throw new Error(`Unsupported colour: ${value}`);
}

function opaqueColour(value: string, tokens: ReadonlyMap<string, string>): Triple {
	const colour = resolveColour(value, tokens);
	if (colour.alpha !== 1) {
		throw new Error(`${value} is translucent`);
	}
	return colour.rgb;
}

// Alpha over an opaque ground in gamma-encoded sRGB, as browsers blend, without rounding.
function over(top: Colour, ground: Triple): Triple {
	const blend = (index: 0 | 1 | 2): number =>
		top.rgb[index] * top.alpha + ground[index] * (1 - top.alpha);
	return [blend(0), blend(1), blend(2)];
}

function linear(channel: number): number {
	const value = channel / 255;
	return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

// WCAG 2.x contrast ratio.
function contrast(a: Triple, b: Triple): number {
	const luminance = ([r, g, b]: Triple): number =>
		0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
	const [first, second] = [luminance(a), luminance(b)];
	return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function apply(matrix: Matrix, [x, y, z]: Triple): Triple {
	const row = ([a, b, c]: Triple): number => a * x + b * y + c * z;
	return [row(matrix[0]), row(matrix[1]), row(matrix[2])];
}

// Machado, Oliveira & Fernandes (2009) at severity 1, applied to linear RGB.
const VISIONS: Readonly<Record<string, Matrix>> = {
	normal: [
		[1, 0, 0],
		[0, 1, 0],
		[0, 0, 1]
	],
	protan: [
		[0.152286, 1.052583, -0.204868],
		[0.114503, 0.786281, 0.099216],
		[-0.003882, -0.048116, 1.051998]
	],
	deutan: [
		[0.367322, 0.860646, -0.227968],
		[0.280085, 0.672501, 0.047413],
		[-0.01182, 0.04294, 0.968881]
	],
	tritan: [
		[1.255528, -0.076749, -0.178779],
		[-0.078411, 0.930809, 0.147602],
		[0.004733, 0.691367, 0.3039]
	]
};

// Linear sRGB to XYZ, and the D65 white.
const SRGB_TO_XYZ: Matrix = [
	[0.4124564, 0.3575761, 0.1804375],
	[0.2126729, 0.7151522, 0.072175],
	[0.0193339, 0.119192, 0.9503041]
];
const D65: Triple = [0.95047, 1, 1.08883];

// CIELAB as a reader with `vision` sees `rgb`, the simulation clamped to the sRGB gamut.
function cielab(rgb: Triple, vision: Matrix): Triple {
	const unit = (value: number): number => Math.min(1, Math.max(0, value));
	const seen = apply(vision, [linear(rgb[0]), linear(rgb[1]), linear(rgb[2])]);
	const xyz = apply(SRGB_TO_XYZ, [unit(seen[0]), unit(seen[1]), unit(seen[2])]);
	const f = (t: number): number =>
		t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29;
	const [fx, fy, fz] = [f(xyz[0] / D65[0]), f(xyz[1] / D65[1]), f(xyz[2] / D65[2])];
	return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

// Stone, Szafir & Setlur (2014): a difference is noticeable for a share p of viewers at mark
// size s degrees when one CIELAB axis moves by p(a + b/s). 0.2° is the x-height of the 19.2px
// writing text. A pair's score is its largest ratio, so 1 is just noticeable.
const P = 0.5;
const S = 0.2;
const NOTICEABLE: Triple = [P * (10.16 + 1.5 / S), P * (10.68 + 3.08 / S), P * (10.7 + 5.74 / S)];

interface PairScore {
	readonly vision: string;
	readonly pair: string;
	readonly score: number;
}

function pairScores(colours: ReadonlyMap<string, Triple>): PairScore[] {
	const entries = [...colours];
	return Object.entries(VISIONS).flatMap(([vision, matrix]) =>
		entries.flatMap(([first, a], index) =>
			entries.slice(index + 1).map(([second, b]): PairScore => {
				const [labA, labB] = [cielab(a, matrix), cielab(b, matrix)];
				const ratio = (axis: 0 | 1 | 2): number =>
					Math.abs(labA[axis] - labB[axis]) / NOTICEABLE[axis];
				return {
					vision,
					pair: `${first}/${second}`,
					score: Math.max(ratio(0), ratio(1), ratio(2))
				};
			})
		)
	);
}

const PARTS = ['adjective', 'noun', 'adverb', 'verb', 'conjunction'] as const;

// The surfaces part-of-speech text sits on, each composited over page.
function syntaxSurfaces(css: string): Map<string, Triple> {
	const tokens = themeValues(css);
	const page = opaqueColour('var(--color-page)', tokens);
	const onPage = (value: string): Triple => over(resolveColour(value, tokens), page);
	return new Map([
		['page', page],
		['menu', onPage('var(--color-paper-translucent)')],
		['diagnostic wash', onPage('var(--color-diagnostic)')],
		['resting anchor', onPage(ruleValue(css, '.cm-writer-note-anchor', 'background'))]
	]);
}

// Keyed by variable name: a bare utility-like word in a spec becomes a Tailwind class.
function syntaxColours(css: string): Map<string, Triple> {
	const tokens = themeValues(css);
	const names = [
		...PARTS.map((part) => `--color-syntax-${part}`),
		'--color-ink',
		'--color-accent-ink'
	];
	return new Map(
		names.map((name): [string, Triple] => [name, opaqueColour(`var(${name})`, tokens)])
	);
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

interface FluidSize {
	readonly min: number;
	readonly intercept: number;
	readonly slope: number;
	readonly max: number;
}

// A `clamp(<min>rem, <intercept>rem + <slope>vw, <max>rem)`, or nothing when any length is
// in another unit.
function remClamp(value: string): FluidSize | undefined {
	const match = /^clamp\(\s*([\d.]+)rem,\s*([\d.]+)rem \+ ([\d.]+)vw,\s*([\d.]+)rem\s*\)$/.exec(
		value
	);
	if (!match) {
		return undefined;
	}
	const [min, intercept, slope, max] = match.slice(1).map(Number) as [
		number,
		number,
		number,
		number
	];
	return { min, intercept, slope, max };
}

// Device pixels at `zoom` in a window `width` device pixels wide, on a 16px root: zoom scales
// rem but not vw.
function sizeAt({ min, intercept, slope, max }: FluidSize, width: number, zoom: number): number {
	const rem = 16 * zoom;
	return Math.min(max * rem, Math.max(min * rem, intercept * rem + (slope * width) / 100));
}

describe('the type scale (WCAG 1.4.4)', () => {
	const steps = [...themeValues(layoutCss)].filter(([name]) => name.startsWith('--text-step-'));

	it('ships three steps, each a rem clamp from 360px to 1240px', () => {
		expect(steps.map(([name]) => name)).toEqual([
			'--text-step--1',
			'--text-step-0',
			'--text-step-2'
		]);
		for (const [name, value] of steps) {
			const size = remClamp(value);
			expect(size, `${name}: ${value}`).toBeDefined();
			if (size) {
				expect(sizeAt(size, 360, 1), `${name} at 360px`).toBeCloseTo(size.min * 16, 1);
				expect(sizeAt(size, 1240, 1), `${name} at 1240px`).toBeCloseTo(size.max * 16, 1);
			}
		}
	});

	// Browsers zoom to 500%. With rem-only clamps, text can double at every width when max/min
	// is below 2.5.
	it('keeps max/min at 1.077, below 2.5, and doubles at 500% zoom at every width', () => {
		for (const [name, value] of steps) {
			const size = remClamp(value);
			if (!size) {
				throw new Error(`${name} is not a rem clamp`);
			}
			expect(size.max / size.min, name).toBeCloseTo(1.077, 3);
			expect(size.max / size.min, name).toBeLessThan(2.5);
			const failing = Array.from({ length: 6001 }, (_, width) => width).filter(
				(width) => sizeAt(size, width, 5) < 2 * sizeAt(size, width, 1) - 1e-9
			);
			expect(failing, name).toEqual([]);
		}
	});
});

describe('syntax colours', () => {
	it('keep every part of speech at 4.75:1 on page, menu, diagnostic wash and resting anchor', () => {
		const surfaces = syntaxSurfaces(layoutCss);
		const colours = syntaxColours(layoutCss);
		const below = PARTS.flatMap((part) =>
			[...surfaces].flatMap(([surface, ground]) => {
				const ratio = contrast(colours.get(`--color-syntax-${part}`) ?? [0, 0, 0], ground);
				return ratio < 4.75 ? [`${part} on ${surface}: ${ratio.toFixed(2)}`] : [];
			})
		);

		expect(surfaces.size).toBe(4);
		expect(below).toEqual([]);
	});

	it('keep the parts, ink and the link colour noticeably apart in normal and colour-blind vision', () => {
		const scores = pairScores(syntaxColours(layoutCss));

		expect(scores).toHaveLength(4 * 21);
		expect(
			scores
				.filter(({ score }) => score < 1.1)
				.map(({ vision, pair, score }) => `${pair} (${vision}): ${score.toFixed(2)}`)
		).toEqual([]);
	});

	// The palette before C++, with today's ink and link colours: deutan readers lose adverb
	// against verb. Its recorded score pins the model to the one the palette was chosen with.
	it('score the palette that C++ replaced at 0.29', () => {
		const before = new Map(
			Object.entries({
				'--color-syntax-adjective': '#8f6200',
				'--color-syntax-noun': '#b03838',
				'--color-syntax-adverb': '#6e4ea1',
				'--color-syntax-verb': '#2566ab',
				'--color-syntax-conjunction': '#267749',
				'--color-ink': '#0c0c0c',
				'--color-accent-ink': '#136359'
			}).map(([name, hex]) => [name, opaqueColour(hex, new Map())])
		);

		expect(Math.min(...pairScores(before).map(({ score }) => score))).toBeCloseTo(0.29, 2);
	});
});
