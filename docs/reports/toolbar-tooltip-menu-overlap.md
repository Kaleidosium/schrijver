# Toolbar tooltip/menu overlap

Baseline: `0568d6f` (includes the user's existing 12px dropdown and tooltip offsets).
The canonical checkout was not modified. No dependencies or lockfile changes are part of this fix.

## Reproduction and cause

In an isolated Chromium context, use the pointer to click Outline, then click View.
The menu opens, but "Manuscript outline" can appear over its first item. This reproduced
on the first cycle without keyboard input or a focus ring, before the 400ms hover delay.

A temporary browser trace of `pointerdown`, `click`, `focusin/out` and calls to `focus()`
showed View receiving focus, followed by Bits UI 2.19.5 `FocusScope.mount` calling
`unmount` and its close-autofocus fallback restoring the previously focused Outline
trigger. View's roving-toolbar trigger has `tabindex=-1` after the pointer click, so
menu close-autofocus falls through to the scope's pre-focus memory. Tooltip's focus
handler then opens the hint immediately. The hint's focus scope
interrupts the menu's pending autofocus. A retained hover timer and toolbar arrow-key
handling are not needed to produce this failure.

The trace points to the installed library's
`dist/bits/utilities/focus-scope/focus-scope.svelte.js` and
`dist/bits/tooltip/tooltip.svelte.js`. No library files were changed.

## Fix

Bind the four previously uncontrolled dropdown open states and use all six menu states
to disable the existing toolbar `Tooltip.Provider` while a menu is open. This prevents
the programmatic focus from reopening a competing hint and lets menu focus settle.
Tooltips resume when the menu closes. Syntax/Style keep their existing function bindings,
persistent trigger elements, retry behavior and failed-close handling.

Labels, focus rings, toolbar layout, all 12px offsets, and dropdown collision/scrolling
settings are preserved. No delays or CSS hiding were added to the product.

## Regression coverage

`WriterWorkspace.toolbar.svelte.spec.ts` uses the real workspace and Bits UI in Chromium,
with a unique recovery-storage key. The initial pointer-only test failed on the baseline
because a tooltip existed over the menu, then passed with the fix.

Coverage includes repeated Outline on/off and View cycles before/after hover, moving away
and back, 1280px/360px toolbar scrolling, a readable first menu item, every dropdown,
ordinary hover hints, keyboard roving focus and visible focus rings, menu arrows and Escape.
The keyboard test parks the pointer outside the toolbar so a hover inherited from the
previous test cannot replace the focused control's tooltip.

## Validation

- Original pointer reproduction: failed before the fix; ten quick/delayed cycles pass after it.
- Affected browser suites: 65 tests pass, including existing Syntax/Style retry and scrolling coverage.
- Full `vp test --run`: 318 tests pass across 18 files.
- `vp run check`: zero Svelte errors or warnings.
- `vp check`: formatting, lint and types pass, including the baseline research document.
- `vp check --no-fmt`: passes separately.
- Installed local Svelte compiler: zero warnings for `WriterToolbar.svelte`.
- `vp build`: static site builds successfully; the build reports a chunk-size advisory.
- Screenshot and hit testing confirm that the View menu's first item is unobscured.

Browser coverage is Chromium. All browser runs use fresh contexts or namespaced scratch
storage; no user drafts or OS clipboard are used. Temporary instrumentation was removed
and the owned preview server was stopped.

The baseline's plain `vp install --frozen-lockfile` fails because pnpm 12's package-manager
pin is absent from the committed lockfile. Installation succeeded with
`vp install --frozen-lockfile -- --config.pmOnFail=ignore`, using pnpm 12.14.0 and leaving
both manifest and lockfile unchanged. This skips pnpm self-pinning, as documented in
[pnpm's package-manager settings](https://pnpm.io/settings/cli#pmonfail), while keeping
application dependency resolution frozen. `vp env doctor` passed, with an existing nvm
PATH advisory.
