# Issue tracker: GitHub

Issues and PRDs for this repo live as GitHub issues on `Scott-Andermann/wattsUp`. Use the `gh`
CLI for all operations.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for multi-line bodies.
- **Read an issue**: `gh issue view <number> --comments`, filtering comments by `jq` and also fetching labels.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label` and `--state` filters.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Close**: `gh issue close <number> --comment "..."`

Infer the repo from `git remote -v` — `gh` does this automatically when run inside a clone.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Run `gh issue view <number> --comments`.

## Wayfinding operations

The `wayfinder` skill charts a large effort as a **map** issue with **ticket** child issues.
GitHub carries both relationships natively, so the frontier renders in the GitHub UI without
opening the map.

Labels: `wayfinder:map` for the map, and one of `wayfinder:research` / `wayfinder:prototype` /
`wayfinder:grilling` / `wayfinder:task` on every ticket.

Both APIs below take an issue's **database id**, not its number:

```bash
gh api repos/Scott-Andermann/wattsUp/issues/<number> --jq .id
```

- **Attach a ticket to its map** (sub-issue):
  `gh api -X POST repos/Scott-Andermann/wattsUp/issues/<map>/sub_issues -F sub_issue_id=<ticket-id>`
- **Record that a ticket is blocked**:
  `gh api -X POST repos/Scott-Andermann/wattsUp/issues/<ticket>/dependencies/blocked_by -F issue_id=<blocker-id>`
- **Claim a ticket** — do this *before* any work, so concurrent sessions skip it:
  `gh issue edit <number> --add-assignee @me`
- **List a map's open tickets**:
  `gh issue list --state open --json number,title,labels,assignees --jq '...'`, filtered to the
  map's children via `gh api repos/Scott-Andermann/wattsUp/issues/<map>/sub_issues`.
- **The frontier** — open, unblocked, unclaimed children. GitHub marks blocked issues in the
  sub-issue list; read `dependencies/blocked_by` per ticket to resolve it in a script.
- **Resolve a ticket**: post the answer as a comment, close the issue, then append a one-line
  gist plus link to the map's **Decisions so far**.
