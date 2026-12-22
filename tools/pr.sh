#!/bin/bash
# Pull requests through the GitHub API (gh pr comment can be blocked in the build environment).
# Everything goes to dev. Only `release` goes to main, and only after the user has said so (docs/WORKFLOW.md).
# usage: tools/pr.sh create <branch> <title> <bodyfile> | comment <n> <bodyfile> | merge <n> <title>
#        tools/pr.sh release <title> <bodyfile>
set -euo pipefail
R=repos/RQalgo/pdf-measure
case ${1:-} in
create) gh api $R/pulls -f head="$2" -f base=dev -f title="$3" -F body=@"$4" --jq '"PR #\(.number) \(.html_url)"';;
comment) gh api $R/issues/$2/comments -F body=@"$3" --jq .html_url;;
merge)
  base=$(gh api $R/pulls/$2 --jq .base.ref)
  if [ "$base" != dev ]; then echo "PR #$2 goes to $base, not dev. Use release for main." >&2; exit 1; fi
  gh api -X PUT $R/pulls/$2/merge -f merge_method=squash -f commit_title="$3 (#$2)" --jq '"merged \(.merged) \(.sha)"';;
release) # a merge commit, not a squash: main and dev keep a shared history, so the next release merges cleanly
  n=$(gh api $R/pulls -f head=dev -f base=main -f title="$2" -F body=@"$3" --jq .number)
  gh api -X PUT $R/pulls/$n/merge -f merge_method=merge -f commit_title="$2 (#$n)" --jq '"released \(.merged) \(.sha)"';;
*) echo "usage: $0 create|comment|merge|release ..." >&2; exit 2;;
esac
