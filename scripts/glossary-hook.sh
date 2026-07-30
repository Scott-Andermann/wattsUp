#!/bin/sh
# PostToolUse hook: after a game/ module is written, check the CLAUDE.md glossary
# still resolves. Rot is change-triggered, so this fires at the moment it would be
# introduced — the correction rides along in the same commit.
#
# Exit 2 surfaces stderr back to Claude. Anything else is silent.
set -u

payload=$(cat)
path=$(printf '%s' "$payload" | jq -r '.tool_input.file_path // ""' 2>/dev/null)

case "$path" in
  */game/*.ts) ;;
  *) exit 0 ;;
esac

case "$path" in
  */__tests__/*) exit 0 ;;
esac

cd "$(dirname "$0")/.." || exit 0

if output=$(npx jest scripts/__tests__/glossary-test.ts --watchman=false --silent 2>&1); then
  exit 0
fi

printf 'Glossary check failed after editing %s.\n\n' "$path" >&2
printf 'Update the glossary block in CLAUDE.md in this same change — a cited symbol was renamed or removed.\n\n%s\n' "$output" >&2
exit 2
