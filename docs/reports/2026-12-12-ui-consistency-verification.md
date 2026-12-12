# UI consistency verification

Verification of the `ui-consistency` branch against the UI consistency spec, the approved prototypes and the baseline. Tickets 01–26 are integrated. This checkpoint adds one test-only fix and this report. Nothing is pushed or deployed. The user's review and the merge are ticket 28.

## Commits

- **Baseline (UI reference):** `99673de`. It is the source of the reference captures in `.scratch/ui-consistency/baseline/`.
- **Branch base:** `e61f887`. It differs from `99673de` only outside `src/`.
- **Tip verified:** `3b54107` `test: drop await on the alert's synchronous Close click`. It sits on `ead7a4b`, ticket 26's commit. The fix touches one spec line, so the build is byte-identical to the captured `ead7a4b`.

Evidence lives in `.scratch/ui-consistency-implementation/evidence/27-verification/`. Start with `compare.md`. The coverage table is `coverage.md`, and the side-by-side page is `index.html`.

## Gates

The full gate ran in the worktree from a clean install: `node_modules`, `.svelte-kit` and `build` were removed first.

| Gate            | Base `99673de`                         | Tip `3b54107`                                                                                               |
| --------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `vp install`    | Pass                                   | Pass                                                                                                        |
| `vp check`      | Pass, no warnings                      | Pass: 87 files formatted; no warnings, lint or type errors in 73 files                                      |
| `vp test --run` | 347: server 231, client (Chromium) 116 | **531 of 531**: server 240 in 14 files, client 291 in 9 files                                               |
| `vp run check`  | Pass                                   | Pass: 5,203 files, 0 errors, 0 warnings                                                                     |
| `vp build`      | Pass                                   | Pass. Vite's "Some chunks are larger than 500 kB" notice was already there at the base and is not a failure |

**Failures that already existed:** none at the base. The browser project couldn't start on this machine until ticket 01 installed Playwright's Chromium.

**Found and fixed forward.** The first gate run at `ead7a4b` passed, but `vp check` printed one oxlint warning, `await-thenable`. It was at `WriterWorkspace.dialogs.svelte.spec.ts:392`, where ticket 21 (`72a0532`) awaited `HTMLElement.click()`. `3b54107` drops the `await`, and the second run is clean. No application code changed.

## Coverage

Every row of the route's coverage table is ticked, apart from the user's review, which is ticket 28. That is 98 of 99 rows. Each names its proof:

- **Tests:** the test that proves it, out of the 531 passing.
- **Checklists:** the checklist result.
- **Evidence:** the folder.

New spec files:

| File                                          | Project | Covers                                                                                                                           |
| --------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `writer-tokens.spec.ts`                       | server  | Every theme variable is a declared token, the syntax floor, the colour-blind bar and the WCAG 1.4.4 type gate                    |
| `WriterWorkspace.presentation.svelte.spec.ts` | client  | `:root` tokens, label in name, the on chip, hover and focus, surfaces, menus, cards, type, icons, corners and motion             |
| `WriterWorkspace.layout.svelte.spec.ts`       | client  | Bars, the search panel, ring room, rails, overlays, docked rails and cards, heading markers, both zooms and the footnote popover |
| `WriterWorkspace.dialogs.svelte.spec.ts`      | client  | The dialog frame, footer and starting focus for all eight kinds, picker cards, the guide and notices                             |

The behaviour tests sit in their areas' specs:

- `Mod+Alt+Y`: workspace and toolbar
- the folder-access branches: workspace and `writer-commands.spec.ts`
- the Search options popover: layout

## Captures

Final captures of the tip build, with each script's evidence under `final/`:

- **`capture.mjs`:** 85 of 85 scenes
- **`close-14.mjs`:** five views
- **`close-13.mjs`:** seven views, including 200% browser zoom (`z360`, `z1280`) and 200% text size (`t360`, `t1280`)
- **`scenes-10.mjs`:** every dialog and notice in five views
- **`align-09.mjs`, `type-08.mjs`, `hover-06.mjs`, `capture-03.mjs` and `capture-03-cvd.mjs`**

**Harness repairs.** `type-08.mjs` and `hover-06.mjs` had not run since ticket 20 moved the Find options behind Search options below 406px. Each needed a few lines to find the moved controls. Both diffs are kept in the evidence.

**Against the prototypes:**

- **Dialogs and notices:** every `report-10` row of the final build equals prototype D's, in all five views. That covers 10 dialog scenes and 7 notice scenes: box, scrolling, footer, starting focus, strip height, message start and action heights.
- **Icons:** drawn sizes, strokes, ring room and contrast equal ticket 24's run, which matched C-decided.

**Closure.** Every final shot was compared with the same scene from the latest ticket that captured it, which proves nothing changed outside the tickets' notes. Every remaining difference comes from a later ticket's expected list (mostly ticket 24's icons and ticket 25's corners and option group), or is capture timing. Two runs of the same build differ on the menu triggers' mid-transition chevron, and ticket 01 lists this as harness noise. No difference a person would notice is left without an owner.

## Deviations from the prototypes

Each of these was accepted in its ticket, for the reason given. Rows marked ▸ were flagged for the user's review in ticket 28.

| Deviation                                                                                                                                                                                       | Ticket | Why it was accepted                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On controls are the solid `muted` chip with `paper` text, unlike prototypes Y, S, A, D and C                                                                                                    | 08     | The standing requirement. These prototypes predate it                                                                                                                                     |
| The washed on fill is `--color-on-fill-washed`. S-hb and C drew the same colour as an image over `muted`                                                                                        | 08, 24 | Same colour, written the way the spec names it                                                                                                                                            |
| Labels and accessible names differ from every prototype                                                                                                                                         | 03, 04 | The prototypes kept the old names. The wording decision sets the new ones                                                                                                                 |
| A docked card sits 16.7px (1032px) and 11px (1280px) below a first-line anchor, not 46–48px                                                                                                     | 18     | The figure came from prototype S, before tickets 13–16 changed the editor's top padding and the notes header. The list can't start above the header. The tests assert the measured offset |
| The guide's Close is `muted`, where D drew it in `ink` ▸                                                                                                                                        | 22     | D's own CSS and decision 10.3 make every dismissal `muted`, and D's guide was the one exception                                                                                           |
| The save notice's links sit 3.4px right of D. At 200% on 360px, one link moves to the next line ▸                                                                                               | 23     | D put a word space before recovery links but not save links. The build uses one rule for both. Strip heights and message starts still match D                                             |
| Outline and annotation cards are named "Jump to heading: …" and "Jump to annotation: …", so the visible label isn't at the start. An orphaned card's name doesn't contain "Passage not found" ▸ | 03     | The wording decision fixes these names word for word. The conflict with the label-in-name rule and WCAG 2.5.3 is for the user to decide                                                   |

## Build sizes

All files under `build/_app/immutable`, minified, with gzip at zlib level 9. There is no budget.

|                | Base `99673de`          | Tip                     | Change               |
| -------------- | ----------------------- | ----------------------- | -------------------- |
| CSS            | 54.26 kB / 9.73 kB      | 57.73 kB / 10.57 kB     | +3.47 kB / +0.84 kB  |
| JS, all chunks | 1,527.21 kB / 525.81 kB | 1,513.62 kB / 526.60 kB | −13.59 kB / +0.79 kB |
| Page chunk     | 1,045.64 kB / 328.51 kB | 1,031.89 kB / 329.20 kB | −13.75 kB / +0.69 kB |

- **CSS** has 44 more rules (607 to 651) and 36 more custom-property declarations (183 to 219). The new rules are the state utilities the parts use: the chip, wash and ring states, `data-*` card and overflow states, and two container queries. The theme layer itself shrank from 1,439 to 1,001 bytes, because the namespace resets drop Tailwind's unused defaults.
- **JS:** every change is in the page chunk and the 2.5 kB layout node. The other chunks are the same size. The shared parts replace long class strings that were repeated across components, and the dead "Recovery problem" branch is gone, so the minified size fell. Those strings compressed well before, so gzip saves little. The new behaviour adds slightly more:
  - the footnote placement
  - `WriterDialog`'s overflow observer
  - the Search options popover
  - the folder-access branches
  - `Mod+Alt+Y`

  This split is a reading of the diff, not a per-module measurement.

## Checklists

- **Built CSS.** All 62 tokens in `layout.css`'s `@theme static` block are declared in the built CSS.
- **Code review of `src/`.**
  - None of these remain:
    - `activeAppearance`
    - `duration-150`
    - `#5f4700`, `#d13d3d`
    - `parseFloat` on `--search-panel-height`
    - the "Recovery problem" branch
    - a hex colour outside `layout.css`
    - a viewport query other than `lg` and `prefers-reduced-motion`
  - **Unsuffixed `rounded`, `rounded-md` and `text-sm`** appear only in comments.
  - **`font-semibold`** appears once, on the Heading 2 menu preview, which the spec lets keep its own weight.
  - **Icons** take no `size=` or `strokeWidth=`.
  - **The only `rgba` values** are two `@theme` tokens.
- **Icon contrast** (`probe-13.mjs --views w360,w1280,d1280`). It passes at DPR 2 and DPR 1.
  - No enabled icon peaks below 3:1.
  - The lowest is the off chevron: 4.56:1 nominal, with a 4.36:1 rendered peak at DPR 1.
  - On the chip fill, the lowest is 4.88:1.
  - Disabled "Add annotation" (1.67:1) is out of scope, as in ticket 24.

## Not verified

- **Native rendering:** spelling squiggles, OS file and folder pickers, permission prompts, the clipboard, IME composition, and browsers other than headless Chromium. Captures and tests use Playwright's Chromium on macOS, with injected picker and storage outcomes.
- **Real devices:** high-contrast modes, forced colours and screen readers. Accessible names, roles and focus order are asserted in tests, but not heard through assistive technology.
- **Dark appearance:** not part of this effort.

## Open items for ticket 28

The user settled every open item and ▸ row on 2026-12-12. Each fix is a fix-forward commit, and the full gate ran again from a clean install at `0586377`: 535 of 535 tests pass, with no lint or type warnings. Evidence: `.scratch/ui-consistency-implementation/evidence/28-fixes/`.

- **The "⋯" Search options button at 200% text size on a 360px window** sat partly under Select all. Fixed in `80ff6e7`: below a 20rem writing surface, which only a raised text size reaches, each search field and its actions take their own row. The scroll padding and the rails follow the taller panel.
- **A footnote hover could stick.** Fixed in `bdb2a34`: the reference that opened the popover now lives in the popover's state, so it clears with it.
- **`projectNoteAnchor` computed annotation labels that the UI no longer shows.** Removed in `9841e32`.
- **Jump names (▸, 03).** They now lead with the visible text (`0586377`): "<heading>, jump to heading", "“<passage>”, jump to annotation", and "Passage not found: “<captured passage>”".
- **The guide's muted Close and the save-notice link spacing (▸, 22 and 23).** The user kept both as built.
