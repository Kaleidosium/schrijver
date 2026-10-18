# Ticket 05: synchronous editor rules and owned asynchronous work

Implemented only approved ticket 05 from integrated `7455f78`, in worktree `81ab`. Effect remains exactly `4.0.5`; v1 codecs, fixtures, persistence/recovery policy and stored data are unchanged. The coordinator owns integration and `.scratch`; neither canonical source nor tracker was edited. Nothing was pushed or deployed. Tickets 06/07 are outside this checkpoint.

## Boundary and behavior

`writer-command-plans.ts` calculates transaction/selection plans from immutable CodeMirror state and supplied syntax facts. It does not execute extensions or acquire timed syntax. `writer-commands.ts` acquires the existing 5,000 ms syntax snapshot/fallback, dispatches, focuses, and immediately returns the established handled/fallback/no-op boolean. Closed heading `0..6` and inline `**`, `*`, backtick and `~~` inputs reach WriterStatus and the shared formatting keymap used by both manuscript and note editors; compile-time checks reject arbitrary numeric/delimiter inputs. Existing read-only/navigation, structured Markdown fallback and multiple-selection behavior remain covered.

`writer-editor-rules.ts` contains plain Hemingway decisions, located annotation passages/presentation, focus ranges, and style/syntax range projections. The shell maps only located annotation endpoints with start `+1` and end `-1`, then uses the existing immutable manuscript edit operation. Collapsed anchors retain quote/context, surviving anchors recapture 32-character context, resolved notes continue mapping, and timestamps do not drift. Projections clamp/trim nonempty analysis ranges and choose syntax tag priority before checking enabled tags. Outline traversal now accepts a supplied snapshot; budgeted acquisition stays in the workspace. No manuscript core imports CodeMirror, tool objects or timed syntax acquisition.

Writing statistics, offset-preserving Markdown masks, GFM and footnote rendering retain their algorithms. The adapter explicitly resolves the existing runtime-selected sentence Segmenter locale/configuration and passes it into sentence/statistics calculations. No fallback or alternate algorithm was introduced. Repeated rendering before/after another input is tested.

## Existing runtime lifetime

The controller adds one narrow `runEditorTask` boundary to its existing private runtime. It invokes capability work synchronously in the original handler, observes rejection immediately, then waits interruptibly. Outcomes are completed, failed, stale, or closed. Session/revision checks reject obsolete successes and failures; controller disposal interrupts tracked waits without waiting for non-abortable clipboard/import promises. The document-action busy gate remains independent and typing stays synchronous. No second/global runtime, service registry, generic scheduler or Effect per keystroke was added.

Explicit Cut/Paste capture editor/session/revision, all selection ranges/main index and editing permission. Cut deletes only after confirmed copy and a still-current plan. Copy-success/stale-delete is reported distinctly. Paste failure differs from an empty clipboard; missing capability and synchronous access exceptions remain failures. Later selection/edit/permission changes cancel mutation. Replacement/disposal invalidates requests, and delayed completions cannot focus a replacement/hidden/closed editor. Copy keeps its captured-text semantics independently of mutation permission. Native CodeMirror clipboard and composition remain synchronous.

Syntax/style imports and execution live in `writer-editor-tools.ts`; only plain projected ranges leave it. Workspace-local status is off/loading/ready/failed, with compact contextual status and explicit Retry. A 900 ms quiet period after edits starts analysis through the existing controller. Keystrokes invalidate and schedule only; disabled/failed tools perform no per-edit work, failed tools do not automatically retry while typing. Settings changes, text/revision, request, replacement and disposal invalidate obsolete completions. Late obsolete failures cannot replace current status. Timers and the pending clipboard-focus frame are cleared on invalidation/teardown, and published results never move focus. The existing reserved header row contains tool/clipboard feedback without adding a routine-status row.

## Verification

Final gates used the completed source; the static build ran after Svelte sync/check finished.

- `CI=true vp install --frozen-lockfile`: passed after registry-access escalation; initial sandbox DNS failed. `vp env doctor`: all checks passed; informational existing nvm detection.
- Focused server: `vp test --run --project server src/lib/components/writer/writer-command*.spec.ts src/lib/components/writer/writer-search-panel.spec.ts src/lib/components/writer/writer-clipboard.spec.ts src/lib/components/writer/writer-editor-tools.spec.ts src/lib/writer-editor-rules.spec.ts src/lib/writing.spec.ts src/lib/writer-document.spec.ts src/lib/writer-controller.spec.ts`: **155 passed across 8 files**.
- Existing workspace: `vp test --run --project client src/lib/components/writer/WriterWorkspace.svelte.spec.ts`: **24 passed**. This retains replacement history reset for both main/notes, and same-session reconnect history/selection.
- Final `vp test --run`: **277 passed across 14 files**: 221 server and 56 Chromium (24 existing workspace, 21 new editor workspace, 11 browser adapter). The new browser suite exposed the immediate-clipboard menu-close focus race; a tracked/cancellable frame after menu flush plus a fresh context check fixes it. The focused `-t 'confirmed Cut/Paste' --reporter verbose` regression passed, then the full suite passed.
- Final `vp run check`: zero Svelte errors/warnings; `vp check --no-fmt`: zero warnings/lint/type errors in 49 files. Changed TypeScript `vp fmt --check` (19 files), local Svelte compiler check (four components), and `git diff --check` passed.
- `vp run build`: static prerender/adapter passed. Page chunk **1,036.30 kB / 326.69 kB gzip**, versus base **1,030.75 / 324.91**: **+5.55 / +1.78 kB** (about 0.54% / 0.55%). This adds guarded editor work/status and plain plans; optional tools remain lazy chunks. Existing large-chunk/environment-color warnings remain.
- Full `vp check`: stops solely on unchanged `docs/research/effect-v4-browser-contract.md` formatting; left untouched. Standalone `vp check --no-fmt` and `vp run check`: passed during development, zero errors/warnings.
- Required remote Svelte autofixer was not completed: automatic approval review rejected the analyzer because it may transmit private component source without authorization. Safe local `svelte/compiler` compilation of all four changed Svelte components passed with zero warnings; Svelte check is also run separately.

## Representative input comparison

Repeated the coordinator's existing `/tmp/schrijver-migration-responsiveness.mjs` algorithm, changing only dependency resolution to this worktree and localhost port to 4175 in `/tmp/schrijver-ticket05-responsiveness.mjs`. Commands: `vp run dev --host 127.0.0.1 --port 4175 --strictPort`, `node /tmp/schrijver-ticket05-responsiveness.mjs ticket05`, and `node /tmp/schrijver-ticket05-responsiveness.mjs ticket05-notes notes`; all passed, no browser errors. The server was stopped afterward.

Same 19,586-character manuscript, 34 inserted characters, isolated Chromium at 1440×1000, default optional tools off, two animation frames per character. Plain median/p95 **32.50 / 33.40 ms** versus the coordinator's original migration baseline **32.30 / 33.00**. With 25 annotations: **32.60 / 33.50 ms** versus **32.30 / 33.10**; maximum **43.30 ms**. These samples include automation/frame overhead and show no material median/p95 change; they are comparison evidence, not an input-latency budget. They compare the recorded original migration baseline, not a new run of `7455f78`. Raw current results: `/tmp/schrijver-migration-performance-ticket05.json` and `-ticket05-notes.json`.

## Actual and injected browser evidence; limits

The browser regression suite mounts the actual workspace/controller/CodeMirror/Svelte path in Chromium, with unique `schrijver-ticket05-*` recovery keys removed afterward. Real keyboard and toolbar dispatch verifies manuscript/note formatting and focus. The existing workspace suite retains real scratch-OPFS file/readback and history checks; ticket 05 changes no file-picker APIs.

Clipboard capability success/failure/delay and analysis-boundary failures/delays are explicitly injected. Separate server tests reject the actual lazy import factories for compromise/write-good and prove they are not loaded before requested. Actual unmocked lazy analyzers are also exercised in Chromium. Composition coverage dispatches representative CodeMirror `input.type.compose` transactions through the real Hemingway filter; it does **not** claim native OS IME coverage. Geometry checks at 1280 px and 360 px preserve header height, header bounds, and editor top through loading/failure/retry. Native OS clipboard permissions/UI, native IME and native chooser flows were not exercised here; ticket 04's coordinator native-file evidence remains in its own report.

Non-abortable clipboard writes may still change the external clipboard after cancellation; this code only prevents stale editor mutation/focus. Dynamic import/tool work may finish after interest closes, but its result is ignored. The existing single-slot recovery race and external partial-write limits are unchanged. Rollback is local code rollback; no stored-data migration is needed.

## Review correction — 2026-10-18

The initial checkpoint above is `d7fcd5d`. Spec review found that the actual search panel still used a compatibility helper that erased unexpected count failures to `0/0`. The panel now consumes `calculateSearchResult` directly: failures display `—` in the existing count badge with accessible label `Match count unavailable` and a title containing the reason. Empty/invalid queries retain `0/0`, normal queries retain current/total counts and the 1,000-match cap, and recovery clears the failure label/title. The unused erasing helper was removed; no alert, focus change, retry mechanism or extra UI row was added.

The added actual-workspace Chromium regression injects a throwing `SearchQuery.getCursor` only at the counting boundary. It verifies the visible/accessibility failure, unchanged panel height/badge width/editor top and Find focus, invalid-regex `0/0` recovery, normal `0/2` then `1/2` navigation, and empty-query `0/0`. This is an injected exceptional boundary, not evidence that stock CodeMirror routinely throws.

- `CI=true vp install --frozen-lockfile`: passed, already up to date.
- `vp test --run --project server src/lib/components/writer/writer-search-panel.spec.ts`: **10 passed**. `vp test --run --project client src/lib/components/writer/WriterWorkspace.editor.svelte.spec.ts -t 'search-count failure' --reporter verbose`: **1 passed, 21 skipped**.
- Final `vp test --run`: **278 passed across 14 files** (221 server, 57 Chromium). `vp run check`: zero Svelte errors/warnings. `vp check --no-fmt`: zero warnings/lint/type errors in 49 files. Changed-file `vp fmt --check` and `git diff --check` passed.
- Full `vp check` retains only the unchanged `docs/research/effect-v4-browser-contract.md` formatting blocker. The remote analyzer and native clipboard/IME limits above remain unchanged; this correction edits no Svelte component or native clipboard/IME path.
- `vp run build`, after Svelte sync/check: static prerender/adapter passed. Page chunk **1,036.56 kB / 326.76 kB gzip**, **+0.26 / +0.07 kB** from the initial ticket 05 checkpoint. Existing chunk/color warnings remain. No new responsiveness sample was needed for this count-badge correction.

The coordinator's tracker and canonical checkout remain untouched; nothing was pushed/deployed.
