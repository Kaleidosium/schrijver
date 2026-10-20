# Quiet manuscript title line

Implemented on `codex/quiet-manuscript-status` from `0b0241d8cd3ffd734640e36c58f7f4838559e8e8`.

The final approved placement is a centered 24px filename line above the toolbar with a subtle 1px bottom border. Dirty work reads `Untitled · Unsaved`; an earlier snapshot leaves `Newer edits are unsaved`. Settled work shows only the filename. New manuscripts show `Untitled` until saved, then use the actual filename including its extension. The browser title uses the same name with a pipe separator (`Untitled | schrijver`); a leading `•` marks unsaved work. The separator is decorative, and status remains available in words through a polite live region. Long filenames truncate before the warning. The line keeps its height across status changes, rails, zoom, reader and focus modes.

Syntax and Style keep single-line names. Routine ready states are available to assistive technology without adding visible labels. Local analysis failures retry quietly once after 300ms; only a second failure replaces the affected dropdown with a red retry control. RotateCcw replaces the 14px chevron in the same position, and clicking the whole control retries. The control retains its width and 28px height. Settings return only after recovery; error details remain in the accessible description and hover title. Retrying never adds a loading label. Pending retries share the existing request invalidation and workspace cleanup. File retains its compact single-line label. Save progress (`Saving…`) appears beside the filename and unsaved state in the centered title line, with the full explanation retained in the File menu and accessible description. Edit shows compact clipboard outcomes, including failure, cancellation and empty clipboard, with the complete message retained in the menu and accessible description. Chevrons are 14px, vertically centered beside their labels with the original 6px gap. Normal tool controls use the same 4px gap, without empty feedback slots. All six dropdowns use a 10px trigger offset, leaving a measured 3px gap below the toolbar border at both 1280px and 360px. Loading and ready states add no visible labels. The toolbar stays on one line and scrolls when needed, so a failure can replace a chevron without moving the editor or adjacent controls. Routine clipboard success captions are also hidden. Failures remain readable immediately in focus mode. Save, partial-write, recovery and conflict notices retain their existing persistent messages and actions.

Only presentation, shared presentation types, the new-manuscript default name, local analysis scheduling and verification changed. Persistence, recovery, keyboard handlers, v1 compatibility and the exact Effect `4.0.5` dependency remain unchanged. Migration tracker/history is untouched.

## Verification

| Check                                        | Result                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------- |
| `CI=true vp install --frozen-lockfile`       | Passed after sandbox DNS failure; exact Effect 4.0.5.                                 |
| Affected actual-browser suites               | 58 passed.                                                                            |
| `vp test --run`                              | 307 passed across 17 files (231 server, 76 Chromium).                                 |
| Installed `svelte/compiler`                  | Both edited components compile with zero warnings. No remote source analysis.         |
| `vp run check`                               | Zero Svelte errors or warnings.                                                       |
| `vp lint .` / `vp check --no-fmt`            | No lint or type errors.                                                               |
| Changed-file formatting / `git diff --check` | Passed.                                                                               |
| `vp check`                                   | Fails solely on unchanged `docs/research/effect-v4-browser-contract.md` formatting.   |
| `vp run build`                               | Static build passed after Svelte checking; existing chunk-size/color warnings remain. |

The paired-save regression pauses a real scratch Markdown stream, edits both manuscript text and notes, verifies the warning during and after the earlier pair completes, and then verifies that the latest pair clears it. A later note-only edit also restores the warning until its save completes. Browser geometry assertions cover 1280px, 850px and 360px, long filenames, centered clean/dirty titles above the toolbar, rails, zoom, reader/focus modes, tool loading/failure/retry, clipboard failure and label-to-chevron gaps before and after feedback. Injected transient failures recover through the real Syntax and Style analyzers without flashing Retry; persistent failures stop after two attempts, offer direct pointer/keyboard retry and cancel pending retries on workspace close. The settings menu is absent during failure and returns after recovery. An isolated preview confirms the Style retry target is about 68×28px, RotateCcw occupies the original chevron bounds, hover adds a subtle red tint and keyboard focus has a 2px outline. Keyboard/focus, recovery, partial-write and conflict suites continue to pass.

## Actual application captures

All captures use isolated Chromium contexts and namespaced scratch storage. The save scenario uses a unique OPFS folder, an injected picker and delayed close, and real paired file readback; no user drafts or OS clipboard were used.

- [Single-line analysis controls, sharp close-up](assets/quiet-manuscript-status/toolbar-analysis.png).
- [Quiet Retry fallback after a simulated persistent Style failure](assets/quiet-manuscript-status/toolbar-style-retry.png).
- [Focus dropdown with spacing below the toolbar border](assets/quiet-manuscript-status/dropdown-gap.png).
- [Wide writing view](assets/quiet-manuscript-status/wide.png), [360px writing view](assets/quiet-manuscript-status/narrow.png).
- [Long clean filename](assets/quiet-manuscript-status/wide-long-clean.png), [narrow long filename](assets/quiet-manuscript-status/narrow-long.png).
- [Notes and outline](assets/quiet-manuscript-status/wide-rails.png), [narrow rails](assets/quiet-manuscript-status/narrow-rails.png), [focus and zoom](assets/quiet-manuscript-status/wide-focus-zoom.png).
- [Reader](assets/quiet-manuscript-status/wide-reader.png), [narrow reader](assets/quiet-manuscript-status/narrow-reader.png), [optional analysis](assets/quiet-manuscript-status/wide-analysis.png), [narrow analysis](assets/quiet-manuscript-status/narrow-analysis.png).
- [Saving with newer edits](assets/quiet-manuscript-status/wide-saving-newer.png), [compact File control](assets/quiet-manuscript-status/saving-control.png), [narrow save progress](assets/quiet-manuscript-status/narrow-saving-newer.png), [earlier save retains warning](assets/quiet-manuscript-status/narrow-earlier-save.png), [latest save clears warning](assets/quiet-manuscript-status/narrow-latest-save.png).
- [Layout observations](assets/quiet-manuscript-status/observations.json), [paired file readback](assets/quiet-manuscript-status/save-observations.json).

Native OS picker, clipboard and IME behavior were not retested. Injected failure/timing boundaries are distinguished from real file/storage/editor behavior. Existing narrow rail overlays and horizontal toolbar scrolling remain; both optional-tool menus were separately reached by pointer at 360px. The implementation worktree was not pushed or deployed; coordinator integration is recorded below.

Initial command logs are retained at `/tmp/schrijver-quiet-{tests,types,lint,lint-types,check,build}.log`; the final spacing correction uses `/tmp/schrijver-quiet-spacing-{tests,types,lint,lint-types,check,build}.log`.
Automatic-retry verification uses `/tmp/schrijver-auto-retry-{tests,build}.log`; the final red icon and whole-control retry use `/tmp/schrijver-retry-icon-{tests,build}.log`.

Dropdown spacing verification uses `/tmp/schrijver-dropdown-gap-tests.log`.

Browser-title checks confirm clean default and imported filenames plus the unsaved marker; the full suite is logged at `/tmp/schrijver-browser-title-tests.log`.

Untitled verification uses `/tmp/schrijver-untitled-tests.log`. An isolated browser confirmed the label through editing, recovery and New; a real scratch paired save created `Untitled.md` and switched the title to the actual filename.

## Coordinator integration — 2026-10-20

Merged `codex/quiet-manuscript-status` at `63579c2` into the newer `main` at `3fb1586`. The dependency updates, idiomatic Escape/search hotkeys and additional hotkey tests from `3fb1586` are preserved. Effect remains exactly `4.0.5` and temporary v1 compatibility remains intact.

Review found that replacing failed analysis buttons lost keyboard focus. Syntax and Style now retain their trigger nodes across failure and recovery, keep Retry from opening settings, and return focus to the retained trigger when failure closes an open menu. Closing for failure also clears the stored menu state, so replacing the manuscript cannot reopen old settings. Toolbar dropdown collision handling keeps all six menus inside the viewport even when scrolling moves their trigger offscreen.

### Standards review

No remaining actionable findings. Retry focus, open-menu failure focus, stale menu state and narrow dropdown positioning are resolved within the toolbar component. The review added no unrelated abstraction.

### Spec review

No findings against the original request and the subsequent approved title, naming, retry and dropdown refinements.

### Combined verification

- Frozen-lockfile install passed with the newer main dependencies.
- All 69 affected Chromium tests passed, including pointer and keyboard Retry, failure with an open menu, manuscript replacement after failure, actual menu viewport bounds, clipboard failure and the newer hotkey tests.
- All 311 tests passed across 17 files.
- `vp run check` found zero Svelte errors or warnings; both edited components also compile locally with zero compiler warnings.
- `vp check --no-fmt` passed lint and type checking.
- `vp run build` produced the static site; existing chunk-size/color warnings remain.
- Changed-file formatting and whitespace checks passed.
- Full `vp check` still fails solely on unchanged `docs/research/effect-v4-browser-contract.md` formatting.

The paired-save, recovery and compatibility tests remain green. No push or deployment was performed. Native OS picker, clipboard and IME behavior were not retested.

Combined logs are retained at `/tmp/schrijver-quiet-merge-{focused,tests,svelte-check,lint-types,check,build}.log`.
