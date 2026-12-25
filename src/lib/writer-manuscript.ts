import { Result } from 'effect';
import { resolveTextSelector, type TextSelector } from './writer-anchor';
import {
	acceptNote,
	failure,
	manuscriptOf,
	timestamp,
	type Manuscript,
	type ManuscriptError,
	type WriterNote
} from './manuscript/values';

export type { Manuscript, ManuscriptError, WriterNote, SavedTextAnchor } from './manuscript/values';
export {
	decodeSidecar,
	decodeSidecarJson,
	decodeRecovery,
	encodeSidecar,
	encodeRecovery,
	sidecarOwner,
	type Recovery,
	type RecoveryContext,
	type EncodedRecovery,
	type RecoverySnapshot,
	type SidecarSnapshot,
	type OpenedManuscript
} from './manuscript/wire-v1';
export { resolveTextSelector } from './writer-anchor';

export function createManuscript(id: string, text = ''): Manuscript {
	return manuscriptOf(id, text, []);
}

export interface Selection {
	readonly from: number;
	readonly to: number;
}
function capturedAnchor(text: string, { from, to }: Selection): TextSelector {
	return {
		from,
		to,
		quote: text.slice(from, to),
		prefix: text.slice(Math.max(0, from - 32), from),
		suffix: text.slice(to, to + 32)
	};
}
function selectionAnchor(text: string, selection: Selection) {
	const { from, to } = selection;
	return Number.isInteger(from) &&
		Number.isInteger(to) &&
		from >= 0 &&
		to > from &&
		to <= text.length
		? Result.succeed(capturedAnchor(text, selection))
		: failure('invalid-selection', 'Select a nonempty passage in the current manuscript.');
}

export function addNote(
	manuscript: Manuscript,
	input: {
		readonly id: string;
		readonly now: string;
		readonly body?: string;
		readonly selection?: Selection;
	}
): Result.Result<Manuscript, ManuscriptError> {
	if (manuscript.notes.some((note) => note.id === input.id)) {
		return failure('duplicate-id', 'A note with this ID already exists.');
	}
	const time = timestamp(input.now);
	if (Result.isFailure(time)) {
		return Result.fail(time.failure);
	}
	const append = (note: unknown) =>
		Result.map(acceptNote(note), (accepted) =>
			manuscriptOf(manuscript.id, manuscript.text, [...manuscript.notes, accepted])
		);
	const fields = {
		id: input.id,
		body: input.body ?? '',
		createdAt: time.success,
		updatedAt: time.success,
		resolved: false
	};
	if (input.selection) {
		return Result.flatMap(selectionAnchor(manuscript.text, input.selection), (selection) =>
			append({ ...fields, kind: 'annotation', selection })
		);
	}
	return append({ ...fields, kind: 'manuscript' });
}

function changeNote(
	manuscript: Manuscript,
	id: string,
	change: (note: WriterNote) => unknown
): Result.Result<Manuscript, ManuscriptError> {
	const index = manuscript.notes.findIndex((note) => note.id === id);
	const note = manuscript.notes[index];
	if (!note) {
		return failure('missing-note', 'This note no longer exists.');
	}
	return Result.map(acceptNote(change(note)), (changed) =>
		manuscriptOf(manuscript.id, manuscript.text, manuscript.notes.with(index, changed))
	);
}
export function updateNoteBody(
	manuscript: Manuscript,
	id: string,
	body: string,
	now: string
): Result.Result<Manuscript, ManuscriptError> {
	return Result.flatMap(timestamp(now), (updatedAt) =>
		changeNote(manuscript, id, (note) => ({ ...note, body, updatedAt }))
	);
}
export function setNoteResolved(
	manuscript: Manuscript,
	id: string,
	resolved: boolean,
	now: string
): Result.Result<Manuscript, ManuscriptError> {
	return Result.flatMap(timestamp(now), (updatedAt) =>
		changeNote(manuscript, id, (note) => ({ ...note, resolved, updatedAt }))
	);
}
export function deleteNote(
	manuscript: Manuscript,
	id: string
): Result.Result<Manuscript, ManuscriptError> {
	const notes = manuscript.notes.filter((note) => note.id !== id);
	return notes.length === manuscript.notes.length
		? failure('missing-note', 'This note no longer exists.')
		: Result.succeed(manuscriptOf(manuscript.id, manuscript.text, notes));
}
export function attachNote(
	manuscript: Manuscript,
	id: string,
	selection: Selection,
	now: string
): Result.Result<Manuscript, ManuscriptError> {
	return Result.flatMap(timestamp(now), (updatedAt) =>
		Result.flatMap(selectionAnchor(manuscript.text, selection), (anchor) =>
			changeNote(manuscript, id, (note) => ({
				...note,
				kind: 'annotation',
				selection: anchor,
				updatedAt
			}))
		)
	);
}

export interface MappedAnchor extends Selection {
	readonly id: string;
}
// The editor resolves historical anchors against the OLD text before mapping live endpoints.
// Mappings are plain facts; CodeMirror and its callbacks never enter the core.
export function editText(
	manuscript: Manuscript,
	text: string,
	mappings: readonly MappedAnchor[]
): Result.Result<Manuscript, ManuscriptError> {
	const notesById = new Map(manuscript.notes.map((note) => [note.id, note]));
	const mappingsById = new Map<string, MappedAnchor>();
	for (const mapped of mappings) {
		if (mappingsById.has(mapped.id)) {
			return failure('duplicate-id', 'Duplicate anchor mapping.');
		}
		const note = notesById.get(mapped.id);
		if (!note) {
			return failure('missing-note', 'Mapped note no longer exists.');
		}
		if (
			note.kind !== 'annotation' ||
			!resolveTextSelector(note.selection, manuscript.text) ||
			!Number.isInteger(mapped.from) ||
			!Number.isInteger(mapped.to) ||
			mapped.from < 0 ||
			mapped.to < mapped.from ||
			mapped.to > text.length
		) {
			return failure('invalid-selection', 'Invalid current annotation mapping.');
		}
		mappingsById.set(mapped.id, mapped);
	}
	const notes: WriterNote[] = [];
	for (const note of manuscript.notes) {
		const mapped = mappingsById.get(note.id);
		if (!mapped || note.kind !== 'annotation') {
			notes.push(note);
			continue;
		}
		const { from, to } = mapped;
		// A deleted passage keeps its quote and context, so it can still be named.
		const selection =
			from === to ? { ...note.selection, from, to } : capturedAnchor(text, { from, to });
		if (sameAnchor(note.selection, selection)) {
			notes.push(note);
			continue;
		}
		const moved = acceptNote({ ...note, selection });
		if (Result.isFailure(moved)) {
			return Result.fail(moved.failure);
		}
		notes.push(moved.success);
	}
	return Result.succeed(manuscriptOf(manuscript.id, text, notes));
}

// An edit leaves the anchors before it untouched; those notes keep their identity.
function sameAnchor(a: TextSelector, b: TextSelector): boolean {
	return (
		a.from === b.from &&
		a.to === b.to &&
		a.quote === b.quote &&
		a.prefix === b.prefix &&
		a.suffix === b.suffix
	);
}
