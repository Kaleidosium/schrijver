# Issue tracker: local Markdown

Issues and specs for this repo live as Markdown files under `.scratch/`.

## Conventions

- Keep each feature in `.scratch/<feature-slug>/`.
- Write its spec at `.scratch/<feature-slug>/spec.md`.
- Write one implementation ticket per file at `.scratch/<feature-slug>/issues/<NN>-<slug>.md`. Number tickets from `01` in dependency order, with blockers first.
- Record triage state in a `Status:` line near the top of each issue. Use the strings in `docs/agents/triage-labels.md`.
- Record dependencies in a `Blocked by: NN, NN` line near the top. A ticket is unblocked when every listed blocker is resolved.
- Append comments and conversation history under `## Comments`.
- Close completed work by setting `Status: resolved` and recording the outcome in the file.

## Publish to the issue tracker

Create the spec or individual ticket files at the paths above. Create their directories as needed.

## Fetch the relevant ticket

Read the file at the referenced path. Resolve a bare ticket number within the current feature. Ask when the feature or ticket is ambiguous.

## Wayfinding operations

Used by `/wayfinder`. The map is a file with one child file per ticket.

- **Map**: `.scratch/<effort>/map.md`, with Notes, Decisions-so-far, and Fog sections.
- **Child ticket**: `.scratch/<effort>/issues/<NN>-<slug>.md`, numbered from `01`, with the question in the body. A `Type:` line records `research`, `prototype`, `grilling`, or `task`.
- **Blocking**: use the `Blocked by:` convention above.
- **Frontier**: scan the effort's issue files for unresolved, unblocked tickets without `Status: claimed`. Choose the lowest number.
- **Claim**: set `Status: claimed` and save before starting work.
- **Resolve**: append the answer under `## Answer`, set `Status: resolved`, then append a brief decision and a link to the ticket in the map's Decisions-so-far section.
