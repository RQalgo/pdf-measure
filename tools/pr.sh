#!/bin/bash
# Pull requests through the GitHub API (gh pr comment can be blocked in the build environment).
# usage: tools/pr.sh create <branch> <title> <bodyfile> | comment <n> <bodyfile> | merge <n> <title>
R=repos/RQalgo/pdf-measure
case $1 in
create) gh api $R/pulls -f head="$2" -f base=main -f title="$3" -F body=@"$4" --jq '"PR #\(.number) \(.html_url)"';;
comment) gh api $R/issues/$2/comments -F body=@"$3" --jq .html_url;;
merge) gh api -X PUT $R/pulls/$2/merge -f merge_method=squash -f commit_title="$3 (#$2)" --jq '"merged \(.merged) \(.sha)"';;
*) echo "usage: $0 create|comment|merge ..." >&2; exit 2;;
esac
