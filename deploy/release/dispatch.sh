#!/usr/bin/env bash
# Install only after reviewing the controller and pinning the approved tree.
set -euo pipefail
umask 077
# Fetch the tree first. Git downloads file contents only for the server allowlist.
checkout_site() (
    set -euo pipefail
    local repo=$1 branch=$2 sha=$3 tree=$4 dst=$5
    local src="$dst.source"
    local -a paths=(app components hooks lib public scripts/site-fonts.mjs services vendor deploy/release deploy/microservices
        package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc postcss.config.mjs tsconfig.json)
    [[ ! -e "$dst" && ! -e "$src" ]]
    git -c core.autocrlf=false clone --quiet --single-branch --no-tags --no-checkout --depth=1 --filter=blob:none --branch "$branch" "$repo" "$src"
    [[ $(git -C "$src" rev-parse HEAD) = "$sha" && $(git -C "$src" rev-parse 'HEAD^{tree}') = "$tree" ]]
    git -C "$src" sparse-checkout set --no-cone --stdin < <(printf '/%s\n' "${paths[@]}")
    (umask 022; git -C "$src" -c core.autocrlf=false checkout --quiet --detach "$sha")
    [[ ! -e "$src/show-games" ]]
    mkdir "$dst"
    tar -C "$src" -cf - -- "${paths[@]}" | (umask 022; tar -x -C "$dst")
    [[ ! -e "$dst/show-games" && -f "$dst/deploy/release/cutover.py" && -f "$dst/app/api/games/route.ts" ]]
)

# Allow the exact checkout function to be exercised on a disposable clone in CI.
if [[ ${BASH_SOURCE[0]} != "$0" ]]; then return 0; fi
root=/srv/invitrotv-release
sha=${1:-}
[[ $# = 1 && $sha =~ ^[0-9a-f]{40}$ ]]
repo=https://github.com/Megapolis-Media/2026-11-13-INVITRO-SITE.git
if [[ -f $root/services-active ]]; then
    exec 9>"$root/release.lock"
    flock -n 9 || exit 1
fi
mkdir -p "$root/approved"
dst="$root/approved/$sha"
checkout_site "$repo" master "$sha" "$(cat "$root/approved-tree")" "$dst"
cd "$dst"
if [[ -f $root/services-active ]]; then
    exec python3 -B deploy/release/update.py "$sha"
fi
exec python3 -B deploy/release/cutover.py "$sha"
