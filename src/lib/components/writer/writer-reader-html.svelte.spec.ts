import { afterEach, expect, test } from 'vite-plus/test';
import { sanitizedHtml } from './writer-reader-html';

const unsafe =
	'<p id="kept" data-footnote-ref="">Text <img src="data:," onerror="alert(1)"><a href="javascript:alert(1)">bad</a></p><script>alert(2)</script><input type="checkbox" checked disabled>';

const setHTML = Object.getOwnPropertyDescriptor(Element.prototype, 'setHTML');
afterEach(() => {
	if (setHTML) {
		Object.defineProperty(Element.prototype, 'setHTML', setHTML);
	}
});

function expectSafe(element: HTMLElement): void {
	expect(element.querySelector('script')).toBeNull();
	expect(element.querySelector('[onerror]')).toBeNull();
	expect(element.querySelector('a[href^="javascript:"]')).toBeNull();
	expect(element.querySelector('#kept[data-footnote-ref]')).not.toBeNull();
	expect(element.querySelector('input[type="checkbox"][checked]')).not.toBeNull();
}

for (const path of ['native Sanitizer', 'DOMPurify fallback'] as const) {
	test(`${path} keeps the manuscript's safe markup and drops the unsafe`, async () => {
		if (path === 'DOMPurify fallback') {
			Reflect.deleteProperty(Element.prototype, 'setHTML');
		}
		const element = document.createElement('article');
		const cleanup = sanitizedHtml(unsafe)(element);
		expect(cleanup === undefined).toBe(path === 'native Sanitizer');
		await expect.poll(() => element.querySelector('#kept')).not.toBeNull();
		expectSafe(element);
	});
}

test('a superseded fallback render never replaces the newer one', async () => {
	Reflect.deleteProperty(Element.prototype, 'setHTML');
	const element = document.createElement('article');
	const cleanup = sanitizedHtml('<p>old</p>')(element);
	if (typeof cleanup === 'function') {
		cleanup();
	}
	sanitizedHtml('<p>new</p>')(element);
	await expect.poll(() => element.textContent).toBe('new');
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(element.textContent).toBe('new');
});
