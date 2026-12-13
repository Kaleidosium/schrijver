// The v1 notes sidecar and recovery journal: the only persisted manuscript format.
// A note with a `selection` is an annotation; the selection must be a valid saved anchor.
import { Result, Schema } from 'effect';
import type { TextSelector } from '../writer-anchor';
import {
	accept,
	failure,
	Offset,
	Timestamp,
	type Manuscript,
	type ManuscriptError
} from './values';

const WireNote = Schema.Struct({
	id: Schema.String,
	body: Schema.String,
	createdAt: Timestamp,
	updatedAt: Timestamp,
	resolved: Schema.Boolean,
	selection: Schema.optionalKey(Schema.Unknown)
});
const WireSidecar = Schema.Struct({
	version: Schema.Literal(1),
	projectId: Schema.String,
	markdownFile: Schema.String,
	notes: Schema.Array(WireNote)
});
const Context = Schema.Struct({
	anchor: Schema.Number,
	head: Schema.Number,
	scrollTop: Schema.Number,
	activeNoteId: Schema.optionalKey(Schema.String),
	outlineOpen: Schema.Boolean,
	notesOpen: Schema.Boolean
});
const Journal = Schema.Struct({
	version: Schema.Literal(1),
	markdown: Schema.String,
	fileName: Schema.String,
	baselineHash: Schema.optionalKey(Schema.String),
	sidecar: Schema.Unknown,
	context: Context,
	updatedAt: Schema.String,
	revision: Offset
});

export interface RecoveryContext {
	readonly anchor: number;
	readonly head: number;
	readonly scrollTop: number;
	readonly activeNoteId?: string;
	readonly outlineOpen: boolean;
	readonly notesOpen: boolean;
}
export interface Recovery {
	readonly manuscript: Manuscript;
	readonly fileName: string;
	readonly baselineHash?: string;
	readonly context: RecoveryContext;
	readonly updatedAt: string;
	readonly revision: number;
}

export interface OpenedManuscript {
	readonly manuscript: Manuscript;
	readonly fileName: string;
}

export function decodeSidecar(
	value: unknown,
	text: string,
	openedFileName: string
): Result.Result<OpenedManuscript, ManuscriptError> {
	const parsed = Schema.decodeUnknownResult(WireSidecar)(value);
	if (Result.isFailure(parsed)) {
		return failure('invalid-input', 'Unsupported or incomplete notes file.', value);
	}
	const raw = parsed.success;
	if (new Set(raw.notes.map((note) => note.id)).size !== raw.notes.length) {
		return failure('duplicate-id', 'Duplicate note IDs in notes file.', value);
	}
	const notes = raw.notes.map((note) => ({
		...note,
		kind: 'selection' in note ? 'annotation' : 'manuscript'
	}));
	// Fields and identities are checked above, so only an annotation's selection can fail here.
	const accepted = accept(raw.projectId, text, notes);
	if (Result.isFailure(accepted)) {
		return failure('invalid-input', 'Invalid note text selection.', value);
	}
	// Location is accepted alongside content, independent of the manuscript identity.
	return Result.succeed(Object.freeze({ manuscript: accepted.success, fileName: openedFileName }));
}

export function decodeSidecarJson(
	bytes: string,
	text: string,
	openedFileName: string
): Result.Result<OpenedManuscript, ManuscriptError> {
	let value: unknown;
	try {
		value = JSON.parse(bytes);
	} catch {
		return failure('invalid-input', 'Malformed notes JSON.', bytes);
	}
	const decoded = decodeSidecar(value, text, openedFileName);
	return Result.isFailure(decoded) ? Result.fail({ ...decoded.failure, input: bytes }) : decoded;
}

export interface SidecarSnapshot {
	readonly version: 1;
	readonly projectId: string;
	readonly markdownFile: string;
	readonly notes: readonly {
		readonly id: string;
		readonly body: string;
		readonly createdAt: string;
		readonly updatedAt: string;
		readonly resolved: boolean;
		readonly selection?: TextSelector;
	}[];
}
export function encodeSidecar(manuscript: Manuscript, markdownFile: string): SidecarSnapshot {
	return {
		version: 1 as const,
		projectId: manuscript.id,
		markdownFile,
		notes: manuscript.notes.map(({ kind, ...note }) => {
			void kind;
			return note;
		})
	};
}

export function decodeRecovery(
	bytes: string | null
): Result.Result<Recovery | undefined, ManuscriptError> {
	if (bytes === null) {
		return Result.succeed(undefined);
	}
	let value: unknown;
	try {
		value = JSON.parse(bytes);
	} catch {
		return failure('invalid-input', 'Malformed recovery JSON.', bytes);
	}
	const parsed = Schema.decodeUnknownResult(Journal)(value);
	if (Result.isFailure(parsed)) {
		return failure('invalid-input', 'Invalid recovery data or revision.', bytes);
	}
	const raw = parsed.success;
	const manuscript = decodeSidecar(raw.sidecar, raw.markdown, raw.fileName);
	if (Result.isFailure(manuscript)) {
		return Result.fail({ ...manuscript.failure, input: bytes });
	}
	// Navigation is captured before later edits and deletions, so a stale hint is normalized
	// rather than rejected: rejecting it would also stop the next recovery write.
	const cursor = (position: number) =>
		Number.isFinite(position) && Number.isInteger(position)
			? Math.max(0, Math.min(position, raw.markdown.length))
			: 0;
	const { context } = raw;
	const scrollTop =
		Number.isFinite(context.scrollTop) && context.scrollTop >= 0 ? context.scrollTop : 0;
	const activeNoteId = manuscript.success.manuscript.notes.some(
		(note) => note.id === context.activeNoteId
	)
		? context.activeNoteId
		: undefined;
	return Result.succeed(
		Object.freeze({
			manuscript: manuscript.success.manuscript,
			fileName: manuscript.success.fileName,
			...(raw.baselineHash !== undefined ? { baselineHash: raw.baselineHash } : {}),
			context: Object.freeze({
				anchor: cursor(context.anchor),
				head: cursor(context.head),
				scrollTop,
				...(activeNoteId !== undefined ? { activeNoteId } : {}),
				outlineOpen: context.outlineOpen,
				notesOpen: context.notesOpen
			}),
			updatedAt: raw.updatedAt,
			revision: raw.revision
		})
	);
}

export interface RecoverySnapshot {
	readonly fileName: string;
	readonly baselineHash?: string;
	readonly context: RecoveryContext;
	readonly updatedAt: string;
	readonly revision: number;
}
export function encodeRecovery(
	manuscript: Manuscript,
	snapshot: RecoverySnapshot
): Result.Result<string, ManuscriptError> {
	const wire = {
		version: 1,
		markdown: manuscript.text,
		...snapshot,
		sidecar: encodeSidecar(manuscript, snapshot.fileName)
	};
	const encoded = JSON.stringify(wire);
	const checked = decodeRecovery(encoded);
	return Result.isFailure(checked) ? Result.fail(checked.failure) : Result.succeed(encoded);
}
