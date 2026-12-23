import { Result } from 'effect';
import { expect, test } from 'vite-plus/test';
import stored from './manuscript/fixtures/sidecar-v1.json';
import { hashText } from './writer-document';
import {
	addNote,
	createManuscript,
	decodeSidecar,
	encodeRecovery,
	encodeSidecar
} from './writer-manuscript';

const now = '2026-10-19T00:00:00.000Z';

// Literal v1 fields follow the pre-migration c07aa3a reader, independent of the new codecs.
const expectedStoredSidecar = {
	version: 1,
	projectId: 'old identity',
	markdownFile: 'renamed.txt',
	notes: [
		{
			id: 'note',
			body: 'General',
			createdAt: '2026-01-02T00:00:00.000Z',
			updatedAt: '2026-01-01T00:00:00.000Z',
			resolved: false
		},
		{
			id: 'historical',
			body: 'Passage',
			createdAt: '2026-01-03T00:00:00.000Z',
			updatedAt: '2026-01-04T00:00:00.000Z',
			resolved: true,
			selection: { from: 35, to: 50, quote: 'repeated phrase' }
		},
		{
			id: 'collapsed',
			body: 'Deleted',
			createdAt: '2026-01-01T00:00:00.000Z',
			updatedAt: '2026-01-01T00:00:00.000Z',
			resolved: false,
			selection: { from: 5, to: 5, quote: 'deleted', prefix: 'old', suffix: 'context' }
		}
	]
};

test('newly constructed manuscript and annotation serialize to literal v1 wire fields', () => {
	const manuscriptNote = Result.getOrThrow(
		addNote(createManuscript('new identity', 'Draft passage.'), {
			id: 'general',
			body: 'General thought',
			now
		})
	);
	const manuscript = Result.getOrThrow(
		addNote(manuscriptNote, {
			id: 'passage',
			body: 'Revise opening',
			now,
			selection: { from: 0, to: 5 }
		})
	);
	const wire: unknown = JSON.parse(JSON.stringify(encodeSidecar(manuscript, 'new.markdown')));

	expect(wire).toStrictEqual({
		version: 1,
		projectId: 'new identity',
		markdownFile: 'new.markdown',
		notes: [
			{
				id: 'general',
				body: 'General thought',
				createdAt: '2026-10-19T00:00:00.000Z',
				updatedAt: '2026-10-19T00:00:00.000Z',
				resolved: false
			},
			{
				id: 'passage',
				body: 'Revise opening',
				createdAt: '2026-10-19T00:00:00.000Z',
				updatedAt: '2026-10-19T00:00:00.000Z',
				resolved: false,
				selection: { from: 0, to: 5, quote: 'Draft', prefix: '', suffix: ' passage.' }
			}
		]
	});
});

test.each([true, false])(
	'stored manuscript writes match literal sidecar/recovery oracles (baseline supplied: %s)',
	(withBaseline) => {
		const manuscript = Result.getOrThrow(
			decodeSidecar(stored, 'First repeated phrase. Later repeated phrase.', 'renamed.txt')
		).manuscript;
		const sidecarWire: unknown = JSON.parse(
			JSON.stringify(encodeSidecar(manuscript, 'renamed.txt'))
		);
		expect(sidecarWire).toStrictEqual(expectedStoredSidecar);

		const recoveryWire: unknown = JSON.parse(
			Result.getOrThrow(
				encodeRecovery(manuscript, {
					fileName: 'renamed.txt',
					// Known FNV-1a of the original Markdown "hello", not the current manuscript text.
					...(withBaseline ? { baselineHash: hashText('hello') } : {}),
					context: {
						anchor: 3,
						head: 10,
						scrollTop: 12.5,
						activeNoteId: 'collapsed',
						outlineOpen: true,
						notesOpen: true
					},
					updatedAt: 'recovery yesterday',
					revision: 7
				})
			).raw
		);
		expect(recoveryWire).toStrictEqual({
			version: 1,
			markdown: 'First repeated phrase. Later repeated phrase.',
			fileName: 'renamed.txt',
			...(withBaseline ? { baselineHash: '4f9f2cab' } : {}),
			sidecar: expectedStoredSidecar,
			context: {
				anchor: 3,
				head: 10,
				scrollTop: 12.5,
				activeNoteId: 'collapsed',
				outlineOpen: true,
				notesOpen: true
			},
			updatedAt: 'recovery yesterday',
			revision: 7
		});
	}
);
