# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the
codebase.

## Before exploring, read these

- **The `## Glossary` section of `CLAUDE.md`** at the repo root — this project's ubiquitous
  language. It is the `CONTEXT.md` these skills look for, under a different name. There is no
  `CONTEXT.md` and no `CONTEXT-MAP.md`; do not create one.
- **`docs/adr/`** — architectural decision records. Does not exist yet; proceed silently if absent.
- **`docs/superpowers/specs/*-design.md`** — dated design docs stating problem, goals, non-goals
  and rejected alternatives. The nearest thing this repo has to ADRs; read the ones touching your
  area, and flag contradictions rather than silently overriding.

If any of these are missing, **proceed silently**. Don't flag their absence; don't suggest creating
them upfront. Producer skills create them lazily when terms or decisions actually get resolved.

## File structure

wattsUp is single-context — one package, one glossary:

```
/
├── CLAUDE.md                    ← ## Glossary is the domain language
├── docs/
│   ├── agents/                  ← this file, plus tracker and label config
│   └── superpowers/
│       ├── specs/               ← dated *-design.md, decision records in practice
│       └── plans/               ← task breakdowns per spec
└── app/ game/ courses/ workouts/ services/ hooks/ components/ utilities/
```

## Editing the glossary

The glossary sits between `<!-- glossary:start -->` and `<!-- glossary:end -->` markers in
`CLAUDE.md`, and every term cites a definition site (`game/effortBudget.ts#updateBudget`).
`scripts/__tests__/glossary-test.ts` fails if a citation stops resolving — so a term added or
renamed must land in the same commit as the code it cites.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a
test name), use the term as the glossary defines it. A ride has *intervals* and *segments*, a rider
*burns matches* and *cracks*, a course has *splits* — don't drift to synonyms.

If the concept you need isn't in the glossary yet, that's a signal — either you're inventing
language the project doesn't use (reconsider) or there's a real gap (say so, and cite where the
definition would live).

## Flag design-doc conflicts

If your output contradicts an existing spec under `docs/superpowers/specs/`, surface it explicitly
rather than silently overriding — those documents record rejected alternatives, so a "new" idea may
already have been considered and dropped:

> _Contradicts `2026-07-28-course-ride-design.md` (virtual speed derived from watts) — but worth
> reopening because…_
