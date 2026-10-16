// TEMPORARY v1 translation. Remove permissive metadata/optional-field translation after migration.
import { Result, Schema } from 'effect';
import { accept, failure, Offset, type Manuscript, type ManuscriptError } from './values';

const WireNote = Schema.Struct({
	id: Schema.String,
	body: Schema.String,
	createdAt: Schema.String,
	updatedAt: Schema.String,
	resolved: Schema.Boolean,
	selection: Schema.optional(Schema.Unknown)
});
const WireSidecar = Schema.Struct({
	version: Schema.Literal(1),
	projectId: Schema.String,
	markdownFile: Schema.String,
	notes: Schema.Array(WireNote)
});
const WireAnchor = Schema.Struct({
	from: Offset,
	to: Offset,
	quote: Schema.String,
	prefix: Schema.optional(Schema.Unknown),
	suffix: Schema.optional(Schema.Unknown)
});
const Context = Schema.Struct({
	anchor: Schema.Number,
	head: Schema.Number,
	scrollTop: Schema.Number,
	activeNoteId: Schema.optional(Schema.Unknown),
	outlineOpen: Schema.Boolean,
	notesOpen: Schema.Boolean
});
const Journal = Schema.Struct({
	version: Schema.Literal(1),
	markdown: Schema.String,
	fileName: Schema.String,
	baselineHash: Schema.optional(Schema.Unknown),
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
	readonly adjustments: readonly string[];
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
	const notes: unknown[] = [];
	for (const note of raw.notes) {
		const { selection, ...fields } = note;
		if (selection === null || selection === undefined) {
			notes.push({ ...fields, kind: 'manuscript' });
		} else {
			const anchor = Schema.decodeUnknownResult(WireAnchor)(selection);
			if (Result.isFailure(anchor)) {
				return failure('invalid-input', 'Invalid note text selection.', value);
			}
			const { prefix, suffix, ...range } = anchor.success;
			notes.push({
				...fields,
				kind: 'annotation',
				selection: {
					...range,
					...(typeof prefix === 'string' ? { prefix } : {}),
					...(typeof suffix === 'string' ? { suffix } : {})
				}
			});
		}
	}
	// Location is accepted alongside content, independent of the manuscript identity.
	return Result.map(accept(raw.projectId, text, notes), (manuscript) =>
		Object.freeze({ manuscript, fileName: openedFileName })
	);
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
		readonly selection?: import('../writer-anchor').TextSelector;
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
	const adjustments: string[] = [];
	const cursor = (position: number, label: string) => {
		const next =
			Number.isFinite(position) && Number.isInteger(position)
				? Math.max(0, Math.min(position, raw.markdown.length))
				: 0;
		if (next !== position) {
			adjustments.push(label);
		}
		return next;
	};
	const { context } = raw;
	const scrollTop =
		Number.isFinite(context.scrollTop) && context.scrollTop >= 0 ? context.scrollTop : 0;
	if (scrollTop !== context.scrollTop) {
		adjustments.push('scrollTop');
	}
	const activeNoteId =
		typeof context.activeNoteId === 'string' &&
		manuscript.success.manuscript.notes.some((note) => note.id === context.activeNoteId)
			? context.activeNoteId
			: undefined;
	if (context.activeNoteId !== undefined && activeNoteId === undefined) {
		adjustments.push('activeNoteId');
	}
	return Result.succeed(
		Object.freeze({
			manuscript: manuscript.success.manuscript,
			fileName: manuscript.success.fileName,
			...(typeof raw.baselineHash === 'string' ? { baselineHash: raw.baselineHash } : {}),
			context: Object.freeze({
				anchor: cursor(context.anchor, 'anchor'),
				head: cursor(context.head, 'head'),
				scrollTop,
				...(activeNoteId !== undefined ? { activeNoteId } : {}),
				outlineOpen: context.outlineOpen,
				notesOpen: context.notesOpen
			}),
			updatedAt: raw.updatedAt,
			revision: raw.revision,
			adjustments: Object.freeze(adjustments)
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
	const checked = decodeRecovery(JSON.stringify(wire));
	return Result.isFailure(checked)
		? Result.fail(checked.failure)
		: Result.succeed(JSON.stringify(wire));
}
