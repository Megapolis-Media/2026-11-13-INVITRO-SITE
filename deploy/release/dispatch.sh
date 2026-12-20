#!/usr/bin/env bash
# Install in place of deploy-master.sh only for the owner-approved migration.
set -euo pipefail
umask 077
root=/srv/invitrotv-release
sha=${1:-}
[[ $# = 1 && $sha =~ ^[0-9a-f]{40}$ ]]
repo=https://github.com/Megapolis-Media/2026-11-13-INVITRO-SITE.git
git --git-dir="$root/source.git" fetch --no-tags --depth=1 "$repo" refs/heads/master
[[ $(git --git-dir="$root/source.git" rev-parse FETCH_HEAD) = "$sha" ]]
tree=$(git --git-dir="$root/source.git" rev-parse "$sha^{tree}")
[[ "$tree" = "$(cat "$root/approved-tree")" ]] || { echo "Tree not approved for migration" >&2; exit 1; }
[[ ! -e $root/services-active ]]
mkdir -p "$root/approved"
dst="$root/approved/$sha"
mkdir "$dst"
git --git-dir="$root/source.git" archive "$sha" | (umask 022; tar -x -C "$dst")
cd "$dst"
exec python3 -B deploy/release/cutover.py "$sha"
