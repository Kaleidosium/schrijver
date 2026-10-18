import { describe, expect, it } from 'vite-plus/test';
import { clipboardPlanIsCurrent, type ClipboardContext } from './writer-clipboard';

describe('captured clipboard mutation', () => {
	const captured: ClipboardContext = {
		session: 'editing-session',
		revision: 3,
		editable: true,
		mainIndex: 0,
		selection: [
			{ anchor: 2, head: 6 },
			{ anchor: 9, head: 9 }
		]
	};
	it('accepts an unchanged editable context and all selection ranges', () => {
		expect(
			clipboardPlanIsCurrent(captured, { ...captured, selection: [...captured.selection] })
		).toBe(true);
	});
	it('declines replacement, revision, permission or any selection change', () => {
		for (const changed of [
			{ ...captured, session: 'replacement' },
			{ ...captured, revision: 4 },
			{ ...captured, editable: false },
			{ ...captured, mainIndex: 1 },
			{
				...captured,
				selection: [
					{ anchor: 2, head: 6 },
					{ anchor: 10, head: 10 }
				]
			},
			{ ...captured, selection: [{ anchor: 2, head: 6 }] }
		]) {
			expect(clipboardPlanIsCurrent(captured, changed)).toBe(false);
		}
		expect(clipboardPlanIsCurrent({ ...captured, editable: false }, captured)).toBe(false);
	});
});
