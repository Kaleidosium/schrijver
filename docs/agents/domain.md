# Domain docs

This repo uses a single-context layout.

## Before exploring the codebase

- Read root `GLOSSARY.md` if it exists.
- Read relevant ADRs under `docs/adr/` if that directory exists.

Proceed silently when these files are absent. `/domain-modeling`, reached through `/grill-with-docs` or `/improve-codebase-architecture`, creates them when terms or decisions are resolved.

## File structure

```text
/
├── GLOSSARY.md
├── docs/
│   └── adr/
│       └── 0001-<decision-slug>.md
└── src/
```

Create glossary and ADR files only when there is domain content to record.

## Use the glossary's vocabulary

Use the glossary's terms in issue titles, proposals, hypotheses, tests, and documentation. Respect any synonyms it explicitly avoids.

If a needed concept is missing, check whether the project already has a name for it. Record a real terminology gap for `/domain-modeling`.

## Flag ADR conflicts

If a proposal contradicts an ADR, identify the ADR and explain why the decision should be reconsidered.
