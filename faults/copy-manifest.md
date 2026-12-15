# Cache copy silently omits an unterminated final path

**Property:** [copy-manifest](../antithesis/scratchbook/properties/copy-manifest.md) · **Base:** `f7210dea79d5b1ce0d73bfd4622566305965b54a`

The property expects the standalone push command to consume every complete path, with or without a final newline. The most consequential failure is a successful copy of only a prefix. Normal `nix build --print-out-paths` output is expected to be newline-terminated; this finding concerns a manually produced or partially written manifest.

## Reproduce

Run from the repository root with the [test prerequisites](../tests/README.md).

```sh
(
  set -eu
  dir=$(mktemp -d)
  trap 'rm -rf "$dir"' EXIT
  export BASH_ENV="$PWD/tests/commands.sh" RUNNER_TEMP="$dir"
  export NIX_CACHE_SIGNING_KEY=fixture FAIL=''
  for ending in '' '\n'; do
    printf '/nix/store/00000000000000000000000000000000-a\n/nix/store/00000000000000000000000000000000-b%b' "$ending" > "$dir/paths"
    : > "$dir/calls"
    bash .github/push-cache.sh push http://cache.invalid "$dir/paths"
    tr '\0' '\n' < "$dir/calls" | grep '^/nix/store/'
  done
)
```

## Observed

The first invocation exits 0 with `Copying 1 closures to http://cache.invalid` and only the `-a` argument. Adding the final newline gives `Copying 2 closures to http://cache.invalid` and both `-a` and `-b`. The test double records arguments, not an actual upload.

## Why it happens

In `.github/push-cache.sh:24-31`, `while IFS= read -r path` runs its body only after a successful read. At EOF without a delimiter the last value does not enter the array. A nonempty prefix then passes the length check. The Hegel minimum is one unterminated record, which produces a nonzero empty-manifest error instead; both symptoms have the same cause.
