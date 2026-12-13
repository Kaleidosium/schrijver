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
const Value = Schema.Struct({ id: Schema.String, text: Schema.String, notes: Schema.Array(Note) })
	.check(
		Schema.makeFilter(
			(value) => new Set(value.notes.map((note) => note.id)).size === value.notes.length
		)
	)
	.pipe(Schema.brand('Manuscript'));

export type Manuscript = typeof Value.Type;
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

export function accept(
	id: string,
	text: string,
	notes: readonly unknown[]
): Result.Result<Manuscript, ManuscriptError> {
	const decoded = Schema.decodeUnknownResult(Value)({ id, text, notes });
	if (Result.isFailure(decoded)) {
		return failure('invalid-input', 'Invalid manuscript or note text selection.', {
			id,
			text,
			notes
		});
	}
	const value = decoded.success;
	for (const note of value.notes) {
		if (note.selection) {
			Object.freeze(note.selection);
		}
		Object.freeze(note);
	}
	Object.freeze(value.notes);
	return Result.succeed(Object.freeze(value));
}

export function timestamp(value: string): Result.Result<string, ManuscriptError> {
	return Schema.is(Timestamp)(value)
		? Result.succeed(value)
		: failure('invalid-time', 'Supply a valid current timestamp.');
}
