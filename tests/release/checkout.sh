#!/usr/bin/env bash
set -euo pipefail
source deploy/release/dispatch.sh
scratch=$(mktemp -d)
git clone -q --bare --no-local . "$scratch/fixture.git"
git --git-dir="$scratch/fixture.git" config uploadpack.allowFilter true
git --git-dir="$scratch/fixture.git" branch -f fixture "$(git rev-parse HEAD)"
checkout_site "file://$scratch/fixture.git" fixture "$(git rev-parse HEAD)" "$(git rev-parse 'HEAD^{tree}')" "$scratch/site"
[[ ! -e "$scratch/site/show-games" && ! -e "$scratch/site.source/show-games" ]]
# The Windows launcher must not be in the local object database either.
launcher=$(git rev-parse HEAD:show-games/desktop/Launcher.cs)
git -C "$scratch/site.source" cat-file --batch-all-objects --batch-check='%(objectname)' > "$scratch/objects"
if grep -Fxq "$launcher" "$scratch/objects"; then exit 1; fi
if [[ ${GITHUB_ACTIONS:-} = true ]]; then
    printf 'TEST_RELEASE_ROOT=%s/site\n' "$scratch" >> "$GITHUB_ENV"
fi
