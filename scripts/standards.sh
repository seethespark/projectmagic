#!/usr/bin/env sh
# Copies seethespark/standards' standards.md into the current repo, pinned to a version.
#
#   scripts/standards.sh            the latest release
#   scripts/standards.sh v0.1.0     a given tag
#
# Needs the GitHub CLI (gh), signed in with read access to seethespark/standards.
set -eu

repo=seethespark/standards
ver="${1:-}"
if [ -z "$ver" ]; then
  ver=$(gh api "repos/$repo/releases/latest" --jq .tag_name)
fi

tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
gh api -H 'Accept: application/vnd.github.raw' "repos/$repo/contents/standards.md?ref=$ver" > "$tmp"

{
  printf '<!-- Copied from %s at %s: https://github.com/%s/blob/%s/standards.md\n' "$repo" "$ver" "$repo" "$ver"
  printf '     Do not edit here. Propose changes upstream, then run `make standards`. -->\n\n'
  cat "$tmp"
} > standards.md

echo "standards.md is now $repo $ver"
