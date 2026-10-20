# Quiet manuscript title line

Implemented on `codex/quiet-manuscript-status` from `0b0241d8cd3ffd734640e36c58f7f4838559e8e8`.

The final approved placement is a centered 24px filename line above the toolbar with a subtle 1px bottom border. Dirty work reads `draft.md · Unsaved`; an earlier snapshot leaves `Newer edits are unsaved`. Settled work shows only the filename. The separator is decorative, and status remains available in words through a polite live region. Long filenames truncate before the warning. The line keeps its height across status changes, rails, zoom, reader and focus modes.

Syntax and Style keep single-line names. Routine ready states are available to assistive technology without adding visible labels. Local analysis failures retry quietly once after 300ms; only a second failure adds an adjacent Retry button and full failure details in the corresponding menus. Retry is a muted inline text action with a 24px-high click target, an underline on hover and a visible keyboard-focus outline. Retrying never adds a loading label. Pending retries share the existing request invalidation and workspace cleanup. File retains its compact single-line label. Save progress (`Saving…`) appears beside the filename and unsaved state in the centered title line, with the full explanation retained in the File menu and accessible description. Edit shows compact clipboard outcomes, including failure, cancellation and empty clipboard, with the complete message retained in the menu and accessible description. Chevrons are 14px, vertically centered beside their labels with the original 6px gap. Normal tool controls use the same 4px gap, without empty feedback slots. Loading and ready states add no visible labels. The toolbar stays on one line and scrolls when needed, so an actual failure can add Retry without moving the editor. Routine clipboard success captions are also hidden. Failures remain readable immediately in focus mode. Save, partial-write, recovery and conflict notices retain their existing persistent messages and actions.

Only presentation, shared presentation types, local analysis scheduling and browser assertions changed. Controller, persistence, recovery, keyboard handlers, v1 compatibility and the exact Effect `4.0.5` dependency remain unchanged. Migration tracker/history is untouched.

## Verification

| Check                                        | Result                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------- |
| `CI=true vp install --frozen-lockfile`       | Passed after sandbox DNS failure; exact Effect 4.0.5.                                 |
| Affected actual-browser suites               | 57 passed.                                                                            |
| `vp test --run`                              | 306 passed across 17 files (231 server, 75 Chromium).                                 |
| Installed `svelte/compiler`                  | Both edited components compile with zero warnings. No remote source analysis.         |
| `vp run check`                               | Zero Svelte errors or warnings.                                                       |
| `vp lint .` / `vp check --no-fmt`            | No lint or type errors.                                                               |
| Changed-file formatting / `git diff --check` | Passed.                                                                               |
| `vp check`                                   | Fails solely on unchanged `docs/research/effect-v4-browser-contract.md` formatting.   |
| `vp run build`                               | Static build passed after Svelte checking; existing chunk-size/color warnings remain. |

The paired-save regression pauses a real scratch Markdown stream, edits both manuscript text and notes, verifies the warning during and after the earlier pair completes, and then verifies that the latest pair clears it. A later note-only edit also restores the warning until its save completes. Browser geometry assertions cover 1280px, 850px and 360px, long filenames, centered clean/dirty titles above the toolbar, rails, zoom, reader/focus modes, tool loading/failure/retry, clipboard failure and label-to-chevron gaps before and after feedback. Injected transient failures recover through the real Syntax and Style analyzers without flashing Retry; persistent failures stop after two attempts, retain manual recovery and cancel pending retries on workspace close. An isolated preview confirms the Retry target is 41×24px, hover underlines it and keyboard focus has a 2px outline. Keyboard/focus, recovery, partial-write and conflict suites continue to pass.

## Actual application captures

All captures use isolated Chromium contexts and namespaced scratch storage. The save scenario uses a unique OPFS folder, an injected picker and delayed close, and real paired file readback; no user drafts or OS clipboard were used.

- [Single-line analysis controls, sharp close-up](assets/quiet-manuscript-status/toolbar-analysis.png).
- [Quiet Retry fallback after a simulated persistent Style failure](assets/quiet-manuscript-status/toolbar-style-retry.png).
- [Wide writing view](assets/quiet-manuscript-status/wide.png), [360px writing view](assets/quiet-manuscript-status/narrow.png).
- [Long clean filename](assets/quiet-manuscript-status/wide-long-clean.png), [narrow long filename](assets/quiet-manuscript-status/narrow-long.png).
- [Notes and outline](assets/quiet-manuscript-status/wide-rails.png), [narrow rails](assets/quiet-manuscript-status/narrow-rails.png), [focus and zoom](assets/quiet-manuscript-status/wide-focus-zoom.png).
- [Reader](assets/quiet-manuscript-status/wide-reader.png), [narrow reader](assets/quiet-manuscript-status/narrow-reader.png), [optional analysis](assets/quiet-manuscript-status/wide-analysis.png), [narrow analysis](assets/quiet-manuscript-status/narrow-analysis.png).
- [Saving with newer edits](assets/quiet-manuscript-status/wide-saving-newer.png), [compact File control](assets/quiet-manuscript-status/saving-control.png), [narrow save progress](assets/quiet-manuscript-status/narrow-saving-newer.png), [earlier save retains warning](assets/quiet-manuscript-status/narrow-earlier-save.png), [latest save clears warning](assets/quiet-manuscript-status/narrow-latest-save.png).
- [Layout observations](assets/quiet-manuscript-status/observations.json), [paired file readback](assets/quiet-manuscript-status/save-observations.json).

Native OS picker, clipboard and IME behavior were not retested. Injected failure/timing boundaries are distinguished from real file/storage/editor behavior. Existing narrow rail overlays and horizontal toolbar scrolling remain; both optional-tool menus were separately reached by pointer at 360px. No push, deployment or merge was performed.

Initial command logs are retained at `/tmp/schrijver-quiet-{tests,types,lint,lint-types,check,build}.log`; the final spacing correction uses `/tmp/schrijver-quiet-spacing-{tests,types,lint,lint-types,check,build}.log`.
Automatic-retry verification uses `/tmp/schrijver-auto-retry-{tests,build}.log`.
