# Typewriter caret centering after Enter

Baseline: `a36a51f`. Work is isolated on `codex/typewriter-caret-centering`.

## Reproduction and diagnosis

In the real writer workspace, enter `A centered paragraph.`, enable Typewriter mode
in Focus, and press Enter with the caret at the paragraph end. In Chromium at
1280 × 800, the caret begins 0.3125px above the scroll viewport center and ends
66.875px below it. Schrijver's Enter command correctly inserts two newlines;
the scroll target is wrong.

A temporary `EditorView.scrollHandler` probe records the requested target at 21,
while the updated caret and manuscript length are both 23. Installed
`@codemirror/view` 6.43.14 processes transaction scroll effects with
`e.value.clip(this.state)` before `viewState.update` installs the new state.
`ScrollTarget.clip` therefore clamps a target beyond the previous manuscript end
to that previous end. The transaction extender supplies the correct new caret
position, but CodeMirror clamps it before measuring.

This is not a shortage of scroll space: the content grows from 694px to 761px
inside a 694px viewport. A second center request after the state update receives
target 23, scrolls 67px, and leaves the caret 0.125px above center. Waiting for
additional measurement frames alone leaves the original 66.875px drift intact.

The original regression command failed before the fix:

```sh
vp test --run src/lib/components/writer/WriterWorkspace.typewriter.svelte.spec.ts
```

Its failing assertion was `expected 66.875 to be less than 2` after Enter; the
initial centered-caret assertion passed. Interactive CUA inspection also reproduced
the drift and confirmed the centered caret after the fix.

## Fix and coverage

The workspace's existing editor update listener reissues the built-in center
effect only when typewriter mode is enabled and a text change puts the caret
beyond the previous manuscript length. At this point CodeMirror has installed
the new state, so its existing scrolling and measurement handle the correct
position. The correction is synchronous, does not recurse on its effects-only
update, and adds no timer, frame, custom geometry calculation, or resource to
dispose. Recovery/loading guards and existing cancellation ownership remain intact.

The established viewport center, content padding, ordinary scrolling, Enter
command, Hemingway filtering, and toolbar are unchanged. No dependencies,
manifest, lockfile, Effect version, save/recovery code, or compatibility formats
were changed.

Seven Chromium browser regressions measure `coordsAtPos` relative to the editor's
scroll viewport and require less than 2px center error, including after settling
browser frames. They exercise the real workspace, CodeMirror and keyboard commands:

- Enter at a centered paragraph end, repeated blank lines, and further typing.
- Enter at manuscript start, within wrapped prose, and at a long manuscript end.
- Enter after zoom changes and 360 × 640 / 1280 × 900 viewport reflow.
- Manual scrolling, text selection, focus, and ordinary Enter after disabling.
- Synchronous Hemingway append, blocked deletion, and constrained selection.

Tests use unique `schrijver-typewriter-*` recovery keys and clean up mounted
workspaces and scratch storage. Interactive inspection used a separate localhost
preview origin containing only the generated test paragraph. No user drafts or
OS clipboard were used. Temporary diagnostic instrumentation was removed.

## Validation

- Frozen install: `vp install --frozen-lockfile -- --config.pmOnFail=ignore`, using
  pnpm 12.14.0 and the documented package-manager self-pin workaround. Manifest
  and lockfile remain unchanged. Registry access and browser servers required
  execution outside the sandbox.
- Focused typewriter suite: 7 tests pass.
- Affected workspace, editor, shared-editor and typewriter suites: 76 tests pass.
- Full `vp test --run`: 325 tests pass across 19 files.
- `vp run check`: zero Svelte errors and warnings.
- `vp check`: formatting, lint and types pass.
- Installed local Svelte compiler: `WriterWorkspace.svelte` compiles with zero
  warnings. No remote source analyzer was used.
- `vp build`, after SvelteKit sync: static production build succeeds, with the
  existing chunk-size advisory.
- `vp env doctor`: passes, with the existing nvm PATH advisory.

The owned preview was stopped after verification. No merge, push or deployment
was performed; the canonical working files were not edited.

Browser geometry coverage is Chromium; other engines were not run.
