import { Result } from 'effect';
import { resolveTextSelector } from './writer-anchor';
import {
	accept,
	failure,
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
	type Recovery,
	type RecoveryContext,
	type RecoverySnapshot,
	type SidecarSnapshot,
	type OpenedManuscript
} from './manuscript/wire-v1';
export { resolveTextSelector } from './writer-anchor';

export function createManuscript(id: string, text = ''): Manuscript {
	// Typed primitive inputs and an empty collection have no fallible relationships.
	const accepted = accept(id, text, []);
	if (Result.isFailure(accepted)) {
		throw new Error('Invalid typed manuscript creation.');
	}
	return accepted.success;
}

export interface Selection {
	readonly from: number;
	readonly to: number;
}
function selectionAnchor(text: string, selection: Selection) {
	const { from, to } = selection;
	return Number.isInteger(from) &&
		Number.isInteger(to) &&
		from >= 0 &&
		to > from &&
		to <= text.length
		? Result.succeed({
				from,
				to,
				quote: text.slice(from, to),
				prefix: text.slice(Math.max(0, from - 32), from),
				suffix: text.slice(to, to + 32)
			})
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
	const fields = {
		id: input.id,
		body: input.body ?? '',
		createdAt: time.success,
		updatedAt: time.success,
		resolved: false
	};
	if (input.selection) {
		const anchor = selectionAnchor(manuscript.text, input.selection);
		if (Result.isFailure(anchor)) {
			return Result.fail(anchor.failure);
		}
		return accept(manuscript.id, manuscript.text, [
			...manuscript.notes,
			{ ...fields, kind: 'annotation', selection: anchor.success }
		]);
	}
	return accept(manuscript.id, manuscript.text, [
		...manuscript.notes,
		{ ...fields, kind: 'manuscript' }
	]);
}

function changeNote(
	manuscript: Manuscript,
	id: string,
	change: (note: WriterNote) => unknown
): Result.Result<Manuscript, ManuscriptError> {
	if (!manuscript.notes.some((note) => note.id === id)) {
		return failure('missing-note', 'This note no longer exists.');
	}
	return accept(
		manuscript.id,
		manuscript.text,
		manuscript.notes.map((note) => (note.id === id ? change(note) : note))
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
	if (!manuscript.notes.some((note) => note.id === id)) {
		return failure('missing-note', 'This note no longer exists.');
	}
	return accept(
		manuscript.id,
		manuscript.text,
		manuscript.notes.filter((note) => note.id !== id)
	);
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
	const notes = manuscript.notes.map((note) => {
		const mapped = mappingsById.get(note.id);
		if (!mapped || note.kind !== 'annotation') {
			return note;
		}
		if (mapped.from === mapped.to) {
			return { ...note, selection: { ...note.selection, from: mapped.from, to: mapped.from } };
		}
		return {
			...note,
			selection: {
				from: mapped.from,
				to: mapped.to,
				quote: text.slice(mapped.from, mapped.to),
				prefix: text.slice(Math.max(0, mapped.from - 32), mapped.from),
				suffix: text.slice(mapped.to, mapped.to + 32)
			}
		};
	});
	return accept(manuscript.id, text, notes);
}
