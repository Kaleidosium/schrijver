import { expect, test } from 'vite-plus/test';
import { createWriterPreferences, parseActionBar, parseZoom } from './writer-preferences';

test('preference boundaries retain supported values and default malformed input', () => {
	expect([null, 'true', 'invalid', 'false'].map(parseActionBar)).toEqual([true, true, true, false]);
	expect([null, '', 'NaN', 'Infinity', '49', '301', '50', '125.5', '300'].map(parseZoom)).toEqual([
		100, 100, 100, 100, 100, 100, 50, 125.5, 300
	]);
});

test('preferences acquire storage only on use and retain view choices when storage fails', () => {
	let accesses = 0;
	const preferences = createWriterPreferences(() => {
		++accesses;
		throw new Error('Storage blocked');
	});
	expect(accesses).toBe(0);
	expect(preferences.read()).toEqual({ actionBarOpen: true, zoom: 100 });
	expect(preferences.setZoom(500)).toBe(300);
	expect(preferences.setZoom(0)).toBe(50);
	expect(preferences.setZoom(NaN)).toBe(100);
	expect(() => preferences.setActionBar(false)).not.toThrow();
});

test('stored preferences are parsed once and writes preserve the existing keys', () => {
	const values = new Map([
		['schrijver:action-bar:v1', 'false'],
		['schrijver:zoom:v1', '140']
	]);
	const preferences = createWriterPreferences(() => ({
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => {
			values.set(key, value);
		}
	}));
	expect(preferences.read()).toEqual({ actionBarOpen: false, zoom: 140 });
	preferences.setActionBar(true);
	preferences.setZoom(150);
	expect(preferences.read()).toEqual({ actionBarOpen: true, zoom: 150 });
});
