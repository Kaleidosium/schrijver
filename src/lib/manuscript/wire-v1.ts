// The v1 notes sidecar and recovery journal: the only persisted manuscript format.
// A note with a `selection` is an annotation; the selection must be a valid saved anchor.
import { Option, Result, Schema } from 'effect';
import type { TextSelector } from '../writer-anchor';
import {
	acceptNote,
	failure,
	manuscriptOf,
	Offset,
	Timestamp,
	type Manuscript,
	type ManuscriptError,
	type WriterNote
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
export interface RecoverySnapshot {
	readonly fileName: string;
	readonly baselineHash?: string;
	readonly context: RecoveryContext;
	readonly updatedAt: string;
	readonly revision: number;
}
export interface Recovery extends RecoverySnapshot {
	readonly manuscript: Manuscript;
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
		return failure(
			'invalid-input',
			'The notes data is incomplete or from a version Schrijver does not recognize.',
			value
		);
	}
	const raw = parsed.success;
	if (new Set(raw.notes.map((note) => note.id)).size !== raw.notes.length) {
		return failure('duplicate-id', 'Two of the saved notes have the same ID.', value);
	}
	const notes: WriterNote[] = [];
	for (const note of raw.notes) {
		const accepted = acceptNote({
			...note,
			kind: 'selection' in note ? 'annotation' : 'manuscript'
		});
		// Fields and identities are checked above, so only an annotation's selection can fail here.
		if (Result.isFailure(accepted)) {
			return failure(
				'invalid-input',
				'Schrijver cannot read the passage saved with one of the annotations.',
				value
			);
		}
		notes.push(accepted.success);
	}
	// Location is accepted alongside content, independent of the manuscript identity.
	return Result.succeed(
		Object.freeze({
			manuscript: manuscriptOf(raw.projectId, text, notes),
			fileName: openedFileName
		})
	);
}

const SidecarOwner = Schema.fromJsonString(Schema.Struct({ markdownFile: Schema.String }));
/** The manuscript file a notes file was last saved with; `undefined` when it names none. */
export function sidecarOwner(bytes: string): string | undefined {
	return Option.getOrUndefined(Schema.decodeUnknownOption(SidecarOwner)(bytes))?.markdownFile;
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
		return failure('invalid-input', 'The notes file is damaged and cannot be read.', bytes);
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
		return failure(
			'invalid-input',
			'The stored recovery data is damaged and cannot be read.',
			bytes
		);
	}
	const parsed = Schema.decodeUnknownResult(Journal)(value);
	if (Result.isFailure(parsed)) {
		return failure(
			'invalid-input',
			'The stored recovery data is incomplete or unrecognized.',
			bytes
		);
	}
	const raw = parsed.success;
	const manuscript = decodeSidecar(raw.sidecar, raw.markdown, raw.fileName);
	if (Result.isFailure(manuscript)) {
		return Result.fail({ ...manuscript.failure, input: bytes });
	}
	return Result.succeed(recoveryRecord(manuscript.success.manuscript, raw));
}

// Navigation is captured before later edits and deletions, so a stale hint is normalized
// rather than rejected: rejecting it would also stop the next recovery write.
function recoveryRecord(manuscript: Manuscript, snapshot: RecoverySnapshot): Recovery {
	const { context, baselineHash } = snapshot;
	const cursor = (position: number): number =>
		Number.isInteger(position) ? Math.max(0, Math.min(position, manuscript.text.length)) : 0;
	const { activeNoteId } = context;
	const activeNoteExists =
		activeNoteId !== undefined && manuscript.notes.some((note) => note.id === activeNoteId);
	return Object.freeze({
		manuscript,
		fileName: snapshot.fileName,
		...(baselineHash !== undefined ? { baselineHash } : {}),
		context: Object.freeze({
			anchor: cursor(context.anchor),
			head: cursor(context.head),
			scrollTop:
				Number.isFinite(context.scrollTop) && context.scrollTop >= 0 ? context.scrollTop : 0,
			...(activeNoteExists ? { activeNoteId } : {}),
			outlineOpen: context.outlineOpen,
			notesOpen: context.notesOpen
		}),
		updatedAt: snapshot.updatedAt,
		revision: snapshot.revision
	});
}

export interface EncodedRecovery {
	readonly raw: string;
	/** What decoding `raw` yields, so a writer never decodes its own output. */
	readonly record: Recovery;
}
export function encodeRecovery(
	manuscript: Manuscript,
	snapshot: RecoverySnapshot
): Result.Result<EncodedRecovery, ManuscriptError> {
	if (!Schema.is(Offset)(snapshot.revision)) {
		return failure(
			'invalid-input',
			'The stored recovery data is incomplete or unrecognized.',
			snapshot.revision
		);
	}
	const record = recoveryRecord(manuscript, snapshot);
	const { manuscript: _, ...journal } = record;
	return Result.succeed({
		raw: JSON.stringify({
			version: 1,
			markdown: manuscript.text,
			...journal,
			sidecar: encodeSidecar(manuscript, snapshot.fileName)
		}),
		record
	});
}
