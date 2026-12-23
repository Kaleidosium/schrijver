import type { WriterView } from '#lib/writer-controller.js';
import { projectNoteAnchor } from '#lib/writer-editor-rules.js';
import type { WriterNote } from '#lib/writer-manuscript.js';
import { quotePassage } from './writer-commands';
import type { NoteView } from './writer-types';

export const DEFAULT_NOTE_CARD_STRIDE = 156;
export const NOTE_CARD_GAP = 12;

export interface WorkspaceStatusView {
	readonly saveStatus: string;
	readonly actionStatus: string;
	readonly actionLabel: string;
	readonly actionProblem: string;
	readonly recoveryProblem: string;
}

/**
 * Ensures an issue message ends with closing punctuation so a following sentence
 * does not run directly into it.
 */
export function sentence(message: string): string {
	return /[.!?…]["'”’)\]]*$/.test(message.trimEnd()) ? message : `${message.trimEnd()}.`;
}

export function formatWorkspaceStatus(
	writer: WriterView | null,
	pickerAvailable: boolean,
	newerSnapshotEdits: boolean
): WorkspaceStatusView {
	const dirty = writer?.dirty ?? false;
	const newerEdits = Boolean(
		writer && dirty && (newerSnapshotEdits || writer.work.baseline?.kind === 'saved')
	);
	const saveStatus = newerEdits ? 'Newer edits are unsaved' : dirty ? 'Unsaved' : '';
	const actionStatus =
		writer?.action.kind === 'saving'
			? 'Saving snapshot…'
			: writer?.outcome?.kind === 'downloads-requested'
				? 'Downloads requested · work remains unsaved'
				: writer && writer.action.kind !== 'idle'
					? 'File action in progress…'
					: writer?.work.recoveredFrom && dirty && !writer.work.location
						? `Recovered work · ${pickerAvailable ? 'save to files' : 'download'} when ready`
						: '';
	const actionLabel =
		writer?.action.kind === 'saving'
			? 'Saving…'
			: writer?.outcome?.kind === 'downloads-requested'
				? 'Downloads requested'
				: writer && writer.action.kind !== 'idle'
					? 'Working…'
					: actionStatus
						? 'Recovered work'
						: '';

	let actionProblem = '';
	const result = writer?.outcome;
	if (result?.kind === 'failed') {
		actionProblem = `Could not complete the ${result.stage} step. ${
			result.cleanupIssue
				? `${sentence(result.issue.message)} Cleanup also failed: ${result.cleanupIssue.message}`
				: result.issue.message
		}`;
	} else if (result?.kind === 'write-failed') {
		actionProblem = `${result.file === 'notes' ? 'Markdown committed. ' : ''}${
			result.file === 'notes' ? 'Notes' : 'Markdown'
		} ${result.step} failed. ${
			result.change === 'entry-unconfirmed'
				? 'An empty file entry may have been created. '
				: result.change === 'unconfirmed'
					? 'This file may have changed. '
					: ''
		}${sentence(result.issue.message)}${
			'cleanupIssue' in result && result.cleanupIssue
				? ` Cleanup also failed: ${sentence(result.cleanupIssue.message)}`
				: ''
		} Your current work is retained; retry saving when ready.`;
	}

	const recoveryProblem =
		writer?.recovery.access === 'unavailable'
			? `Recovery unavailable. ${sentence(writer.recovery.issue.message)} Editing and ${pickerAvailable ? 'file saving' : 'downloads'} remain available.`
			: writer?.recovery.observed?.kind === 'unreadable'
				? `Unreadable recovery is retained. ${writer.recovery.observed.message}`
				: writer?.recovery.permission === 'choice-required' &&
					  !(
							writer.recovery.observed?.kind === 'readable' &&
							writer.work.recoveredFrom?.record === writer.recovery.observed.record
					  )
					? 'The shared recovery copy changed. Choose which work to keep.'
					: '';

	return {
		saveStatus,
		actionStatus,
		actionLabel,
		actionProblem,
		recoveryProblem
	};
}

export function buildNoteViews(
	notes: readonly WriterNote[],
	draft: string,
	noteTops: Readonly<Record<string, number>>
): NoteView[] {
	return notes.map((note) => {
		const { orphaned, range } = projectNoteAnchor(note, draft);
		const label =
			note.kind !== 'annotation'
				? 'Manuscript note'
				: range
					? quotePassage(draft.slice(range.from, range.to)) || 'Empty paragraph'
					: 'Passage not found';
		const passage = quotePassage(note.selection?.quote ?? '') || 'Passage not found';
		return { note, label, passage, orphaned, top: noteTops[note.id] ?? 0 };
	});
}

export interface DockedNoteAnchor {
	readonly id: string;
	readonly pos: number;
	/** The passage's top below the card list's top, or undefined below the rendered text. */
	readonly anchorTop: number | undefined;
	/** The passage has scrolled off the top of the writing surface. */
	readonly passed?: boolean;
	readonly measuredHeight?: number | undefined;
}

export interface DockedNoteLayout {
	readonly tops: Record<string, number>;
	/** How far the rail scrolls to bring the visible passages' cards level with them. */
	readonly shift: number;
}

/**
 * Stacks the cards in passage order. Cards of passed passages stay in the stack, and
 * `shift` scrolls them out only as far as the next visible passage's card needs.
 */
export function layoutDockedNotes(
	entries: readonly DockedNoteAnchor[],
	railHeight: number,
	defaultStride = DEFAULT_NOTE_CARD_STRIDE
): DockedNoteLayout {
	const ordered = entries.toSorted((left, right) => left.pos - right.pos);
	const passed = ordered.filter((entry) => entry.passed);
	const ahead = ordered.filter((entry) => !entry.passed);
	const tops: Record<string, number> = {};
	let previousBottom = 0;

	const place = (entry: DockedNoteAnchor, top: number): void => {
		tops[entry.id] = top;
		const stride =
			entry.measuredHeight !== undefined && entry.measuredHeight > 0
				? Math.max(defaultStride, entry.measuredHeight + NOTE_CARD_GAP)
				: defaultStride;
		previousBottom = top + stride;
	};

	for (const entry of passed) {
		place(entry, previousBottom);
	}
	const shift = Math.max(
		0,
		previousBottom - Math.min(ahead[0]?.anchorTop ?? railHeight, railHeight)
	);
	for (const entry of ahead) {
		place(entry, Math.max(shift + (entry.anchorTop ?? 0), previousBottom));
	}

	return { tops, shift };
}
