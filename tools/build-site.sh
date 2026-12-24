#!/bin/bash
# Builds the published site: the stable version at the root, the dev version in dev/.
# usage: tools/build-site.sh <outdir> [stable ref] [dev ref]
#
# The DEV label is added here, to the dev copy only. It is never in the source of either branch, so merging dev
# into main can't bring it along. The build stops if dev has no label or stable has one.
set -euo pipefail
out=$1
stable=${2:-origin/main}
dev=${3:-origin/dev}

rm -rf "$out"
mkdir -p "$out"
git archive "$stable" | tar -x -C "$out"
if [ -e "$out/dev" ]; then echo "The stable version has a dev folder of its own; the dev version would overwrite it." >&2; exit 1; fi
mkdir "$out/dev"
git archive "$dev" | tar -x -C "$out/dev"

style='  <style>.topbar { background: #ffe9b8; } .tabs { padding-right: 76px; } .dev-label { position: fixed; z-index: 5; top: calc(var(--topbar-h) + 6px); right: 12px; padding: 0 10px; border-radius: 4px; background: #b45309; color: #fff; font: 700 13px/22px var(--font); letter-spacing: 0.08em; pointer-events: none; }</style>'
label='  <div class="dev-label">DEV</div>'
# The pages of the site. A branch that doesn't have one yet is skipped for it, but index.html must be there.
for name in index.html isometric.html; do
  page="$out/dev/$name"
  if [ "$name" = index.html ] || [ -e "$page" ]; then
    STYLE=$style LABEL=$label perl -0pi -e 's|<title>|<title>DEV - |; s|</head>|$ENV{STYLE}\n</head>|; s|(<body[^>]*>)|$1\n$ENV{LABEL}|' "$page"
    for part in '<title>DEV - ' '<style>.topbar' 'class="dev-label"'; do
      grep -qF -- "$part" "$page" || { echo "The DEV label is missing from the dev version of $name ($part)." >&2; exit 1; }
    done
  fi
  if [ "$name" = index.html ] || [ -e "$out/$name" ]; then
    if grep -qE 'dev-label|<title>DEV' "$out/$name"; then echo "The stable version of $name has a DEV label." >&2; exit 1; fi
  fi
done
# Module preloads, for a version that has the tool itself, so the stable site is not changed before it is released.
for site in "$out" "$out/dev"; do
  if [ -f "$site/tools/preload.mjs" ]; then node "$site/tools/preload.mjs" "$site"; fi
done
echo "Built $out: stable $(git rev-parse --short "$stable"), dev $(git rev-parse --short "$dev")"
