// Internal construction shared by current operations and the v1 wire codec.
import { DateTime, Option, Result, Schema } from 'effect';

export const Offset = Schema.Number.check(
	Schema.isFinite(),
	Schema.makeFilter((value: number) => Number.isInteger(value)),
	Schema.isGreaterThanOrEqualTo(0)
);
// An exact `Date#toISOString()` value, the only form the app writes.
export const Timestamp = Schema.String.check(
	Schema.makeFilter((value: string) => {
		if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) {
			return false;
		}
		const parsed = DateTime.make(value);
		return Option.isSome(parsed) && DateTime.formatIso(parsed.value) === value;
	})
);
const Anchor = Schema.Struct({
	from: Offset,
	to: Offset,
	quote: Schema.String,
	prefix: Schema.optionalKey(Schema.String),
	suffix: Schema.optionalKey(Schema.String)
})
	.check(
		Schema.makeFilter(
			(anchor) =>
				anchor.from <= anchor.to &&
				(anchor.from === anchor.to || anchor.quote.length === anchor.to - anchor.from)
		)
	)
	.pipe(Schema.brand('SavedTextAnchor'));
const fields = {
	id: Schema.String,
	body: Schema.String,
	createdAt: Timestamp,
	updatedAt: Timestamp,
	resolved: Schema.Boolean
};
const Note = Schema.Union([
	Schema.Struct({
		...fields,
		kind: Schema.Literal('manuscript'),
		selection: Schema.optionalKey(Schema.Never)
	}),
	Schema.Struct({ ...fields, kind: Schema.Literal('annotation'), selection: Anchor })
]).pipe(Schema.brand('WriterNote'));

declare const manuscriptBrand: unique symbol;
export interface Manuscript {
	readonly [manuscriptBrand]: true;
	readonly id: string;
	readonly text: string;
	readonly notes: readonly WriterNote[];
}
export type WriterNote = typeof Note.Type;
export type SavedTextAnchor = typeof Anchor.Type;
export interface ManuscriptError {
	readonly _tag: 'ManuscriptError';
	readonly reason:
		| 'invalid-input'
		| 'duplicate-id'
		| 'missing-note'
		| 'invalid-selection'
		| 'invalid-time';
	readonly message: string;
	readonly input?: unknown;
}
export const failure = (
	reason: ManuscriptError['reason'],
	message: string,
	input?: unknown
): Result.Result<never, ManuscriptError> =>
	Result.fail({ _tag: 'ManuscriptError', reason, message, input });

/** Parses one note. Each note crosses this once; later edits reuse the accepted value. */
export function acceptNote(input: unknown): Result.Result<WriterNote, ManuscriptError> {
	const decoded = Schema.decodeUnknownResult(Note)(input);
	if (Result.isFailure(decoded)) {
		return failure('invalid-input', 'Invalid note or note text selection.', input);
	}
	const note = decoded.success;
	if (note.selection) {
		Object.freeze(note.selection);
	}
	return Result.succeed(Object.freeze(note));
}

/** The only way to a `Manuscript`. The notes are accepted already; callers keep their IDs unique. */
export function manuscriptOf(id: string, text: string, notes: readonly WriterNote[]): Manuscript {
	return Object.freeze({ id, text, notes: Object.freeze(notes) }) as Manuscript;
}

export function timestamp(value: string): Result.Result<string, ManuscriptError> {
	return Schema.is(Timestamp)(value)
		? Result.succeed(value)
		: failure('invalid-time', 'Supply a valid current timestamp.');
}
