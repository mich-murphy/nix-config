set -euo pipefail
if [[ $# != 2 || -z $2 ]]; then
  echo 'usage: fresh-worktree NEW-BRANCH NEW-PATH' >&2
  exit 2
fi

git check-ref-format "refs/heads/$1"
git check-ref-format --branch "$1" >/dev/null
root=$(git rev-parse --show-toplevel)
path=$2
if [[ $path != /* ]]; then path=$PWD/$path; fi

git remote get-url origin >/dev/null
tip=$(git ls-remote --exit-code --refs origin refs/heads/main)
if [[ ! $tip =~ ^([0-9a-f]+)[[:blank:]]refs/heads/main$ ]]; then
  echo 'Expected exactly one origin/main tip' >&2
  exit 1
fi
base=${BASH_REMATCH[1]}
git fetch --no-auto-maintenance --no-prune --no-tags --no-write-fetch-head \
  --no-recurse-submodules --refmap= origin "$base"

mkdir "$path"
if ! git worktree add --no-track -b "$1" -- "$path" "$base"; then
  rmdir "$path" 2>/dev/null || true
  exit 1
fi
herdr worktree open --cwd "$root" --path "$path"
