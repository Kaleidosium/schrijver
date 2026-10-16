# Ticket 01: parsed manuscripts

Implemented only “Adopt parsed manuscripts and temporary v1 codecs” from the approved Effect 4 + functional core migration. The existing workspace still owns browser operations; no controller, Effect runtime, new persistence engine, or additional recovery writer was introduced.

## Interface and integration

`src/lib/writer-manuscript.ts` is the public synchronous interface. `Manuscript`, `WriterNote`, and `SavedTextAnchor` are opaque, readonly schema-derived values. Accepted aggregates, notes, anchors, and collections are frozen. Creation receives IDs and time from the workspace. Note creation, typing, resolution, deletion, attachment, and mapped text edits return immutable snapshots or tagged `ManuscriptError` values through Effect 4 `Result`.

`src/lib/manuscript/values.ts` hides the schemas and aggregate construction. `writer-anchor.ts` contains the pure existing bounded anchor resolution; the core does not import CodeMirror, browser APIs, or the mixed outline helper. The editor resolves historical anchors against its previous text before mapping endpoints with associations +1/-1. Current anchors recapture quote and 32-character context; collapsed/orphaned annotations keep their quote/context, resolved notes continue tracking, and remapping preserves timestamps. A coalesced frame refreshes decorations after the CodeMirror transaction and is cancelled on teardown. Note editor attachments avoid tracking immutable prop replacements so typing retains focus/history.

`src/lib/manuscript/compat-v1.ts` isolates permissive v1 translation. Sidecar import returns an `OpenedManuscript` containing accepted content and the actual opened filename; encoders use that binding. Imported IDs/timestamps and supported extensions remain intact. Duplicate IDs, invalid anchors, and invalid revisions fail explicitly. Integer checks deliberately allow finite integers above `MAX_SAFE_INTEGER`; Effect's `Schema.isInt()` would impose an unapproved safe-integer restriction. Recovery decoding distinguishes absence from malformed input and returns frozen navigation adjustments. Failed JSON errors retain original bytes; failed imports never replace accepted work. Malformed recovery remains in storage and blocks this workspace from overwriting or deleting it while editing continues.

## Validation

- Initial and final `CI=true vp install --frozen-lockfile`: passed. `vp add --save-exact effect@4.0.5` pins the exact researched package; unrelated transitive lockfile versions were retained.
- Focused document/model tests: passed, covering existing anchor behavior, compatibility fixture metadata/variants, unsafe offsets, duplicate IDs, revisions, navigation normalization, v1 round trips, immutable operations, and missing/duplicate relationships.
- Full `vp test run`: 103 tests passed across six files (95 server, eight Chromium workspace tests).
- Workspace smoke: original Escape/focus behavior plus note-editor typing/focus, manuscript notes, annotation creation/resolution/deletion, historical-anchor remapping, retained highlights, collapse/orphaning/reattachment, filename rebinding and v1 encoding, rejected-import draft retention, and malformed-recovery retention. Files are supplied through real browser file inputs; no OS picker/permission UI is exercised.
- `vp run check`: zero errors and warnings, including negative compile-time construction/variant/mutation checks in `manuscript/public-interface.typecheck.ts`.
- Targeted `vp check src/lib package.json` and repository lint/type checks pass. Full `vp check` remains blocked by the pre-existing formatting issue in `docs/research/effect-v4-browser-contract.md`; that guidance/research file is unchanged.
- `vp run build`: static prerender/build passed. The manuscript page chunk is 1,000.76 kB / 313.81 kB gzip versus the coordinator's baseline 924.22 kB / 288.43 kB gzip, an increase of 76.54 kB / 25.38 kB gzip. This measures the Schema/Result integration; the later workspace Effect runtime has not been added.
- Svelte CLI analysis ran for all three edited components. Panels reported no issues. Workspace reports its existing raw Markdown/footnote HTML sites; the note editor reports advisory effect calls for the existing imperative CodeMirror/focus synchronization. Those paths remain outside this ticket's scope.

## Remaining migration limits and removal points

Persistence acknowledgement, concurrent-save semantics, recovery conflict policy, and workspace/controller ownership remain the existing engine's responsibilities until their ordered tickets. Browser verification here does not claim real picker cancellation/permissions, IME, or cross-tab race coverage. Malformed recovery is preserved for external inspection; this ticket adds no repair UI. Normal writing features and visual layout remain intact.

For the later compatibility cleanup, review `manuscript/compat-v1.ts` (permissive metadata and optional-field translation), `manuscript/fixtures/legacy-v1.json`, and the `temporary v1 compatibility` test group. Keep required current serialization/normal parsing and browser fallbacks; removing compatibility does not itself change the wire format. The named temporary orchestration facade is `WriterWorkspace.svelte::currentSidecar`, which delegates to the accepted manuscript encoder and can disappear with the workspace-engine cutover. Carry these points into the coordinator-owned cleanup ticket; no tracker files were edited here.
