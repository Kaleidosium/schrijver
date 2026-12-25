import {
	EditorSelection,
	type ChangeSpec,
	type EditorState,
	type TransactionSpec
} from '@codemirror/state';

export type HeadingLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type InlineFormat = '**' | '*' | '`' | '~~';
export type ParagraphDirection = 'left' | 'right' | 'up' | 'down';

export type EditorCommandPlan =
	| { readonly handled: false }
	| { readonly handled: true; readonly transaction?: TransactionSpec };

export interface MarkdownBlock {
	readonly eligible: boolean;
	readonly from: number;
	readonly to: number;
}

export function planToggleInlineFormat(state: EditorState, open: InlineFormat): EditorCommandPlan {
	if (state.readOnly) {
		return { handled: false };
	}

	const doc = state.doc;
	const transaction = state.changeByRange((range) => {
		if (range.empty) {
			const before = doc.sliceString(Math.max(0, range.from - open.length), range.from);
			const after = doc.sliceString(range.to, Math.min(doc.length, range.to + open.length));

			if (before === open && after === open) {
				return {
					changes: [
						{ from: range.from - open.length, to: range.from, insert: '' },
						{ from: range.to, to: range.to + open.length, insert: '' }
					],
					range: EditorSelection.cursor(range.from - open.length)
				};
			}

			return {
				changes: [
					{ from: range.from, insert: open },
					{ from: range.to, insert: open }
				],
				range: EditorSelection.cursor(range.from + open.length)
			};
		}

		const selected = doc.sliceString(range.from, range.to);

		if (
			selected.startsWith(open) &&
			selected.endsWith(open) &&
			selected.length >= open.length + open.length
		) {
			const unwrapped = selected.slice(open.length, selected.length - open.length);
			return {
				changes: { from: range.from, to: range.to, insert: unwrapped },
				range: EditorSelection.range(range.from, range.from + unwrapped.length)
			};
		}

		const before = doc.sliceString(Math.max(0, range.from - open.length), range.from);
		const after = doc.sliceString(range.to, Math.min(doc.length, range.to + open.length));

		if (before === open && after === open) {
			return {
				changes: [
					{ from: range.from - open.length, to: range.from, insert: '' },
					{ from: range.to, to: range.to + open.length, insert: '' }
				],
				range: EditorSelection.range(range.from - open.length, range.to - open.length)
			};
		}

		return {
			changes: [
				{ from: range.from, insert: open },
				{ from: range.to, insert: open }
			],
			range: EditorSelection.range(range.from + open.length, range.to + open.length)
		};
	});

	return { handled: true, transaction };
}

function planLinePrefixChanges(
	state: EditorState,
	computeChanges: (lines: ReturnType<typeof getSelectedLines>) => ChangeSpec[]
): EditorCommandPlan {
	if (state.readOnly) {
		return { handled: false };
	}

	const lines = getSelectedLines(state);
	const changes = computeChanges(lines);

	if (changes.length > 0) {
		const changeSet = state.changes(changes);
		const selection = state.selection.map(changeSet, 1);
		return {
			handled: true,
			transaction: {
				changes: changeSet,
				selection,
				scrollIntoView: true,
				userEvent: 'input'
			}
		};
	}

	return { handled: true };
}

const ANY_LIST_RE = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;

function planList(
	state: EditorState,
	itemRegex: RegExp,
	getItemPrefix: (index: number) => string
): EditorCommandPlan {
	return planLinePrefixChanges(state, (lines) => {
		const allMatch = lines.every((line) => itemRegex.test(line.text));
		let index = 1;
		return lines.map((line) => {
			const match = (allMatch ? itemRegex : ANY_LIST_RE).exec(line.text);
			const leading = match
				? (match[1]?.length ?? 0)
				: (/^(\s*)/.exec(line.text)?.[1]?.length ?? 0);
			const to = match ? line.from + match[0].length : line.from + leading;
			const insert = allMatch ? '' : getItemPrefix(index++);
			return { from: line.from + leading, to, insert };
		});
	});
}

export function planToggleHeading(state: EditorState, level: HeadingLevel): EditorCommandPlan {
	const targetPrefix = level > 0 ? `${'#'.repeat(level)} ` : '';
	const headingRegex = /^(\s*)#{1,6}(?:\s+|$)/;
	return planLinePrefixChanges(state, (lines) => {
		const allTarget = lines.every((line) =>
			level > 0 ? line.text.startsWith(targetPrefix) : !headingRegex.test(line.text)
		);
		return lines.map((line) => {
			const match = headingRegex.exec(line.text);
			const leading = match
				? (match[1]?.length ?? 0)
				: (/^(\s*)/.exec(line.text)?.[1]?.length ?? 0);
			const to = match ? line.from + match[0].length : line.from + leading;
			return { from: line.from + leading, to, insert: allTarget ? '' : targetPrefix };
		});
	});
}

export function planToggleBlockquote(state: EditorState): EditorCommandPlan {
	const quoteRegex = /^(\s*)>\s?/;
	return planLinePrefixChanges(state, (lines) => {
		const allQuoted = lines.every((line) => quoteRegex.test(line.text));
		return lines.map((line) => {
			const match = quoteRegex.exec(line.text);
			const leading = match
				? (match[1]?.length ?? 0)
				: (/^(\s*)/.exec(line.text)?.[1]?.length ?? 0);
			const to = match ? line.from + match[0].length : line.from + leading;
			return { from: line.from + leading, to, insert: allQuoted ? '' : '> ' };
		});
	});
}

export function planToggleBulletList(state: EditorState): EditorCommandPlan {
	return planList(state, /^(\s*)[-*+]\s+(?!\[[ xX]\])/, () => '- ');
}

export function planToggleNumberedList(state: EditorState): EditorCommandPlan {
	return planList(state, /^(\s*)\d+[.)]\s+/, (index) => `${index}. `);
}

export function planToggleTaskList(state: EditorState): EditorCommandPlan {
	const taskRegex = /^(\s*)(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+/;
	return planLinePrefixChanges(state, (lines) => {
		const allTasks = lines.every((line) => taskRegex.test(line.text));
		return lines.map((line) => {
			const taskMatch = taskRegex.exec(line.text);
			const listMatch = taskMatch ?? /^(\s*)(?:[-*+]|\d+[.)])\s+/.exec(line.text);
			const leading = listMatch
				? (listMatch[1]?.length ?? 0)
				: (/^(\s*)/.exec(line.text)?.[1]?.length ?? 0);
			const to = listMatch ? line.from + listMatch[0].length : line.from + leading;
			let insert = '';
			if (!allTasks) {
				insert = taskMatch ? (taskMatch[2]?.toLowerCase() === 'x' ? '- [ ] ' : '- [x] ') : '- [ ] ';
			}
			return { from: line.from + leading, to, insert };
		});
	});
}

export function planInsertLink(state: EditorState): EditorCommandPlan {
	if (state.readOnly) {
		return { handled: false };
	}

	const main = state.selection.main;
	const selected = state.doc.sliceString(main.from, main.to);
	const isUrl = /^https?:\/\//i.test(selected);

	let replacement: string;
	let selectionOffset: { anchor: number; head: number };

	if (main.empty) {
		replacement = '[link text](url)';
		selectionOffset = { anchor: main.from + 1, head: main.from + 10 };
	} else if (isUrl) {
		replacement = `[link text](${selected})`;
		selectionOffset = { anchor: main.from + 1, head: main.from + 10 };
	} else {
		replacement = `[${selected}](url)`;
		const urlStart = main.from + selected.length + 3;
		selectionOffset = { anchor: urlStart, head: urlStart + 3 };
	}

	return {
		handled: true,
		transaction: {
			changes: { from: main.from, to: main.to, insert: replacement },
			selection: EditorSelection.range(selectionOffset.anchor, selectionOffset.head),
			scrollIntoView: true,
			userEvent: 'input'
		}
	};
}

export function planInsertCodeBlock(state: EditorState): EditorCommandPlan {
	if (state.readOnly) {
		return { handled: false };
	}

	const main = state.selection.main;
	const selected = state.doc.sliceString(main.from, main.to);

	if (main.empty) {
		const insert = '```\n\n```\n';
		return {
			handled: true,
			transaction: {
				changes: { from: main.from, insert },
				selection: EditorSelection.cursor(main.from + 4),
				scrollIntoView: true,
				userEvent: 'input'
			}
		};
	} else {
		const insert = `\`\`\`\n${selected}\n\`\`\`\n`;
		return {
			handled: true,
			transaction: {
				changes: { from: main.from, to: main.to, insert },
				selection: EditorSelection.range(main.from + 4, main.from + 4 + selected.length),
				scrollIntoView: true,
				userEvent: 'input'
			}
		};
	}
}

export function planInsertHorizontalRule(state: EditorState): EditorCommandPlan {
	if (state.readOnly) {
		return { handled: false };
	}

	const main = state.selection.main;
	const doc = state.doc;
	const currentLine = doc.lineAt(main.head);
	const needsNewlineBefore = currentLine.from !== main.head && currentLine.text.length > 0;
	const insert = `${needsNewlineBefore ? '\n' : ''}\n---\n\n`;

	return {
		handled: true,
		transaction: {
			changes: { from: main.from, to: main.to, insert },
			selection: EditorSelection.cursor(main.from + insert.length),
			scrollIntoView: true,
			userEvent: 'input'
		}
	};
}

export function planInsertFootnote(state: EditorState): EditorCommandPlan {
	if (state.readOnly) {
		return { handled: false };
	}

	const doc = state.doc;
	const docText = doc.toString();
	const main = state.selection.main;

	let maxIndex = 0;

	for (const match of docText.matchAll(/\[\^(\d+)\]/g)) {
		const num = parseInt(match[1] ?? '0', 10);
		if (num > maxIndex) {
			maxIndex = num;
		}
	}

	const nextIndex = maxIndex + 1;
	const refTag = `[^${nextIndex}]`;
	const endOfDoc = doc.length;
	const insertPos = main.to;

	let defPrefix: string;
	if (docText.trim() === '') {
		defPrefix = '\n\n';
	} else if (/\[\^\d+\]:[^\n]*\s*$/.test(docText)) {
		defPrefix = docText.endsWith('\n') ? '' : '\n';
	} else if (docText.endsWith('\n\n')) {
		defPrefix = '';
	} else if (docText.endsWith('\n')) {
		defPrefix = '\n';
	} else {
		defPrefix = '\n\n';
	}

	const defInsert = `${defPrefix}[^${nextIndex}]: `;

	const changes: ChangeSpec[] = [
		{ from: insertPos, insert: refTag },
		{ from: endOfDoc, insert: defInsert }
	];

	return {
		handled: true,
		transaction: {
			changes,
			selection: EditorSelection.cursor(insertPos + refTag.length),
			scrollIntoView: true,
			userEvent: 'input'
		}
	};
}

function getSelectedLines(state: EditorState): Array<{
	readonly from: number;
	readonly to: number;
	readonly number: number;
	readonly text: string;
}> {
	const doc = state.doc;
	const lineNumbers = new Set<number>();
	const lines: Array<{
		readonly from: number;
		readonly to: number;
		readonly number: number;
		readonly text: string;
	}> = [];

	for (const range of state.selection.ranges) {
		const startLine = doc.lineAt(range.from).number;
		const endLine = doc.lineAt(range.to).number;

		for (let lineNum = startLine; lineNum <= endLine; lineNum += 1) {
			if (!lineNumbers.has(lineNum)) {
				lineNumbers.add(lineNum);
				const line = doc.line(lineNum);
				lines.push({ from: line.from, to: line.to, number: line.number, text: line.text });
			}
		}
	}

	return lines;
}

export function planInsertParagraphBreak(
	state: EditorState,
	eligibleSelections: readonly boolean[]
): EditorCommandPlan {
	if (
		state.readOnly ||
		eligibleSelections.length !== state.selection.ranges.length ||
		!eligibleSelections.every(Boolean)
	) {
		return { handled: false };
	}

	return {
		handled: true,
		transaction: {
			...state.changeByRange((range) => ({
				changes: { from: range.from, to: range.to, insert: '\n\n' },
				range: EditorSelection.cursor(range.from + 2)
			})),
			scrollIntoView: true,
			userEvent: 'input'
		}
	};
}

export function planParagraphNavigation(
	state: EditorState,
	blocks: readonly MarkdownBlock[],
	direction: ParagraphDirection,
	extend: boolean
): EditorCommandPlan {
	if (!extend && state.selection.ranges.some((range) => !range.empty)) {
		return { handled: false };
	}

	const targets = state.selection.ranges.map((range) =>
		navigationTarget(state, blocks, range.head, direction)
	);

	if (targets.some((target) => target === undefined)) {
		return { handled: false };
	}

	const selection = EditorSelection.create(
		state.selection.ranges.map((range, index) => {
			const target = targets[index];
			if (!target) {
				return range;
			}
			return extend
				? EditorSelection.range(range.anchor, target.position)
				: EditorSelection.cursor(target.position);
		}),
		state.selection.mainIndex
	);

	return selection.eq(state.selection)
		? { handled: true }
		: { handled: true, transaction: { selection, scrollIntoView: true, userEvent: 'select' } };
}

function navigationTarget(
	state: EditorState,
	blocks: readonly MarkdownBlock[],
	position: number,
	direction: ParagraphDirection
): { readonly position: number } | undefined {
	const index = blocks.findIndex((block) => block.from <= position && position <= block.to);

	if (index >= 0) {
		const block = blocks[index];

		if (!block?.eligible) {
			return;
		}

		if (direction === 'left' && position !== block.from) {
			return;
		}

		if (direction === 'right' && position !== block.to) {
			return;
		}

		const neighborIndex = index + (direction === 'left' || direction === 'up' ? -1 : 1);
		const neighbor = blocks[neighborIndex];

		if (!neighbor) {
			return { position };
		}

		if (!neighbor.eligible) {
			return;
		}

		if (direction === 'left') {
			return { position: neighbor.to };
		}

		if (direction === 'right') {
			return { position: neighbor.from };
		}

		const offset = Math.min(position - block.from, neighbor.to - neighbor.from);
		return { position: neighbor.from + offset };
	}

	const previousIndex = blocks.findLastIndex((block) => block.to < position);
	const nextIndex = blocks.findIndex((block) => block.from > position);
	const previous = blocks[previousIndex];
	const next = blocks[nextIndex];

	if (
		(previous && state.doc.sliceString(previous.to, position).trim()) ||
		(next && state.doc.sliceString(position, next.from).trim())
	) {
		return;
	}

	const target = direction === 'left' || direction === 'up' ? previous : next;

	if (!target?.eligible) {
		return target ? undefined : { position };
	}

	return {
		position: direction === 'left' ? target.to : target.from
	};
}

export function stripMarkdownFormatting(text: string): string {
	return text
		.replace(/\[\^[^\]]+\]:?/g, '')
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/^(?:#{1,6}\s*)+/gm, '')
		.replace(/^>\s?/gm, '')
		.replace(/^(\s*)(?:[-*+]|\d+[.)])\s+\[[ xX]\]\s+/gm, '$1')
		.replace(/^(\s*)(?:[-*+]|\d+[.)])\s+/gm, '$1')
		.replace(/(\*\*|__|\*|_|~~|`)/g, '');
}

const QUOTED_PASSAGE_LENGTH = 48;

// Display only: text anchors keep the raw passage.
export function quotePassage(text: string): string {
	const plain = stripMarkdownFormatting(text).replace(/\s+/g, ' ').trim();
	if (!plain) {
		return '';
	}
	if (plain.length <= QUOTED_PASSAGE_LENGTH) {
		return `“${plain}”`;
	}
	const space = plain.lastIndexOf(' ', QUOTED_PASSAGE_LENGTH);
	const cut = space > 0 ? space : QUOTED_PASSAGE_LENGTH;
	return `“${plain.slice(0, cut)}…”`;
}

export function planClearFormatting(state: EditorState): EditorCommandPlan {
	if (state.readOnly) {
		return { handled: false };
	}

	const doc = state.doc;
	const { main } = state.selection;

	if (main.empty) {
		const line = doc.lineAt(main.head);
		const stripped = stripMarkdownFormatting(line.text);
		if (stripped === line.text) {
			return { handled: false };
		}
		return {
			handled: true,
			transaction: {
				changes: { from: line.from, to: line.to, insert: stripped },
				scrollIntoView: true,
				userEvent: 'input'
			}
		};
	} else {
		const selected = doc.sliceString(main.from, main.to);
		const stripped = stripMarkdownFormatting(selected);
		return {
			handled: true,
			transaction: {
				changes: { from: main.from, to: main.to, insert: stripped },
				selection: EditorSelection.range(main.from, main.from + stripped.length),
				scrollIntoView: true,
				userEvent: 'input'
			}
		};
	}
}

export function planDeleteSelection(state: EditorState): EditorCommandPlan {
	if (state.readOnly) {
		return { handled: false };
	}

	const { main } = state.selection;
	const from = main.from;
	const to = main.empty ? Math.min(state.doc.length, main.head + 1) : main.to;

	if (from === to && main.empty) {
		return { handled: false };
	}

	return {
		handled: true,
		transaction: {
			changes: { from, to, insert: '' },
			selection: EditorSelection.cursor(from),
			scrollIntoView: true,
			userEvent: 'delete'
		}
	};
}
