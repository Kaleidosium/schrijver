# Ticket 04: actual workspace controller cutover

Implemented only ticket 04 on reviewed base `2da5eab4e046c5275729c6d75870d1b7f6e998c3`. Initial source checkpoint: `95265e25d69508475e5c4762a73a184eabf5d0c4`, branch `codex/workspace-cutover`, worktree `/Users/kaleidosium/.codex/worktrees/ce94/schrijver`. This report and its screenshots are a subsequent evidence commit. Nothing was pushed or deployed; canonical checkout source/tracker, dependencies, prototype branch, and ticket 05 were left alone.

## Ownership and behavior

`WriterWorkspace.svelte` now creates one controller/runtime and browser/dialog adapter set inside the synchronous editor attachment lifetime. Svelte retains a raw published immutable view and derives manuscript/text/notes/filename/dirty state from it. Text and note changes call `edit` synchronously; navigation calls `navigate`. There is no second accepted manuscript, baseline, file-handle owner, recovery timer, storage parser/writer, unconditional recovery clear, or old document-action implementation in the workspace.

Startup inspects the controller's decoded recovery observation and awaits its automatic restore before creating the first editor state. Malformed/unavailable recovery remains visible and editable. The controller/browser adapter owns normal 600 ms recovery and pagehide/visibility/beforeunload handling. Teardown captures final editor navigation and flushes synchronously, unsubscribes, and initiates disposal before destroying the editor. Its cleanup returns synchronously; late/teardown issues are retained in the nonreactive reporter closure and reported to the console without updating closed UI.

Open calls `controller.open()` directly. Fallback input clicks occur in that handler; selection/cancel completes the same held action token. The matching companion is selected even when unrelated sidecars precede it. Read-only folder Open, empty-folder feedback, direct sole-manuscript Open, multiple selection, and supported extensions remain. `WriterActionDialog.svelte` answers the bridge directly in the choice handler, including Save before replacement, so its picker hook runs during the original event. Dialog closure restores editor interaction; reader mode is retained.

One local editor-state helper installs fresh history/navigation on New/Open/Restore and clears manuscript-specific active/autofocus/selection state. Reconnect retains the editing session/history. Presentation preferences/modes remain in the workspace; clipboard, optional tools, and editor-rule extraction remain for later tickets.

The permanent header reserves two compact lines for file/save status and contextual progress. **Newer edits are unsaved** appears for later note-only or text edits during a snapshot save and persists after the older snapshot completes until the current pair is saved. A presentation-only warning latch also retains that wording through a failed attempt. Recovery/downloads never acknowledge a file save. Persistent larger notices expose actionable file/recovery failures, completed Markdown versus unconfirmed/possibly empty entries, and separate cleanup problems. No toast, animation, or status-driven focus change was added. An explicit minimum-zero grid column keeps the header within narrow screens.

## Initial checkpoint validation

- `CI=true vp install --frozen-lockfile`: passed after registry-access escalation; initial sandbox DNS failed. `vp env doctor`: all checks passed, with informational existing nvm detection.
- Focused server command: `vp test --run --project server src/lib/writer-manuscript.spec.ts src/lib/writer-persistence.spec.ts src/lib/writer-recovery.spec.ts src/lib/writer-controller.spec.ts`: **110 passed**.
- Focused actual workspace command: `vp test --run --project client src/lib/components/writer/WriterWorkspace.svelte.spec.ts --reporter verbose`: **22 passed**. The final full run includes the strengthened synchronous-choice/focus assertion.
- Final `vp test --run`: **219 passed across 10 files**: 186 server, 33 Chromium (22 workspace, 11 browser adapter). Existing command/search/writing/annotation/Escape/menu/reader checks remain passing.
- Final `vp run check`: zero Svelte errors/warnings. `vp check --no-fmt`: zero lint/type warnings/errors. Changed-source `vp fmt --check`, `git diff --check`, and commit hook `vp check --fix`: passed. The formatter matches the TypeScript spec; Svelte files were checked/analyzed separately.
- Full `vp check`: blocked solely by unchanged `docs/research/effect-v4-browser-contract.md` formatting; left untouched. Svelte autofixer: no suggestions for the three edited components; it reports only the workspace's two existing raw-HTML rendering sites.
- Final `vp run build`: passed static prerendering/adapter output, after Svelte sync/check completed. Page chunk **1,030.64 kB / 324.87 kB gzip**, versus ticket 03 **1,000.76 / 313.81**: **+29.88 / +11.06 kB** (about 2.99% / 3.52%). Connecting the previously unmounted runtime/controller adds this application code; optional tools retain their existing lazy paths. Existing large-chunk/environment-color warnings remain. Browser interaction checks exercise continued synchronous typing/note editing; no arbitrary performance budget or new benchmark framework was introduced.

## Actual browser evidence and limits

Workspace tests read back real Chromium OPFS scratch Markdown/notes files and use unique `schrijver-ticket04-*` localStorage keys through the actual browser factory/controller/workspace path. Scratch directories/keys are removed afterward; production files/recovery keys are not used for scratch checks. They cover captured/current/newer pairs, note-only replacement, Save/Discard/Cancel, download retention, second-file failure and Save As target retention, unchanged files after cancellation/teardown, history/preferences, normalized restore, malformed/unavailable storage, equal-counter foreign conflict, and post-dialog Restore revalidation.

Picker handoffs, permissions/denial, stream delays/acquisition failure, and download clicks are explicitly injected. Lifecycle/storage notifications are dispatched by tests. The replacement Save test uses a real browser click and verifies both active user activation and a still-dispatching click event when the injected picker is invoked. OPFS readback proves actual file commits/retention, **not native OS chooser success or permission UI**. At this initial checkpoint, real native chooser success was unverified; the coordinator subsequently exercised the native path as recorded below. Prior prototype/human reports were not substituted for that check.

[Wide screenshot](assets/ticket04-newer-wide.png) and [narrow screenshot](assets/ticket04-newer-narrow.png) show the actual workspace during an injected delayed snapshot save, using isolated browser storage and scratch OPFS. Both were visually inspected. Automated geometry checks at 1280 px and 360 px verify status remains within the viewport and the editor's top position stays fixed through routine save status changes. The narrow capture has a 360 px header, fixed 56 px status area, editor top at 97 px, and manuscript focus retained.

The initial development preview was `http://127.0.0.1:5174/` from this worktree. Subsequent coordinator native validation used an independent production preview, recorded below. The accepted single-slot read/check/write race and non-abortable native-operation limits remain unchanged. Code rollback cannot undo a partly committed external file pair; preserve draft/recovery and report known writes before reverting.

## Review correction — 2026-10-18

Corrected source checkpoint: `5ddee9d3118fce30919e000919b2ffeba76dd2bd` on the same branch/worktree. Independent review found that reusing a note ID across Open replacements retained its CodeMirror history. A browser regression reproduced Undo bringing back the previous copy's body before the fix.

`WriterPanels` now receives the existing controller `work.sessionId` and keys only each `WriterNoteEditor` lifetime by it. New/Open/Restore change that identity, resetting note history/selection even when both manuscript and note IDs match. Reconnect and ordinary edits preserve it. Panels, presentation preferences, and controller/persistence ownership are unchanged; no editor engine or ticket 05 work was added.

The actual workspace regressions exercise Open and Restore with reused manuscript/note IDs, Discard, an Undo that must retain the replacement body, cleared note selection, and ordinary new-edit Undo. The existing real-OPFS reconnect case now also checks retained note selection and Undo history in addition to main-editor history. Restore notifications and the reconnect picker are injected; these tests do not represent native chooser interactions.

- `CI=true vp install --frozen-lockfile`: passed, already up to date.
- Focused `vp test --run --project client src/lib/components/writer/WriterWorkspace.svelte.spec.ts -t 'replacement resets note|reconnecting recovered' --reporter verbose`: **3 passed, 21 skipped** after the fix. Final full run revalidated these cases after the test-only DOM type guard was added.
- Final `vp test --run`: **221 passed across 10 files** (186 server, 35 Chromium: 24 workspace and 11 browser adapter).
- `vp run check`: zero Svelte errors/warnings; `vp check --no-fmt`: zero lint/type warnings/errors. Changed-spec formatting, `git diff --check`, and commit hook passed. Svelte autofixer: no issues/suggestions for `WriterPanels`; only the two existing raw-HTML notices for the workspace.
- Full `vp check` remains blocked solely by unchanged `docs/research/effect-v4-browser-contract.md` formatting, left untouched.
- `vp run build`: static build/prerender passed after Svelte checking finished. Page chunk **1,030.75 kB / 324.91 kB gzip**, a **+0.11 / +0.04 kB** change from the initial ticket 04 checkpoint. Existing chunk-size/color warnings remain.

## Coordinator native-browser evidence — 2026-10-18

The coordinator independently built **`ef5a48d`** and served its production build at `http://127.0.0.1:4184`, then used native CUA in a new Google Chrome incognito window. This is their reported evidence, not a run performed by this implementation chat:

- Save As opened the actual macOS directory picker. They selected and granted access only to `/private/tmp/schrijver-migration-native-20261018`, entered a filename (the resulting name was `ative-check`), observed Saved, and read back actual `ative-check.md` and `ative-check.schrijver.json`.
- Adding `Native note preserved.` and pressing Cmd+S showed Saved; readback of the actual v1 sidecar contained the body and metadata.
- Cmd+Option+N created a blank manuscript. Cmd+O and native selection of the same scratch folder restored the Markdown and note with header Opened. A subsequent Cmd+O followed by native Cancel retained draft, note, and header.

No picker, permission, storage, or stream mocks were used for that path. Only scratch files were used, no user drafts were touched, and the isolated incognito window was closed. The coordinator stopped their production preview afterward. This fills the native success/cancel gap for that tested build/path. This focused note-lifetime correction does not change those picker/file/storage APIs; the native flow was not repeated here. Injected partial-failure evidence and the accepted single-slot race retain their existing limits. Nothing was pushed/deployed and the canonical tracker remains untouched.
