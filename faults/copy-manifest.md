# Cache copy silently omits an unterminated final path

**Property:** [copy-manifest](../tests/README.md#ci-scripts) · **Base:** `f7210dea79d5b1ce0d73bfd4622566305965b54a`

Reject the entire manifest before invoking copy if its last pathname lacks a newline. A prefix is not a complete build, and the final bytes may be only part of a pathname. This is a malformed-input case, not an observed failed CI upload.

**Fixed.** The consumer now checks for absolute paths and compares the parsed list, re-encoded with final newlines, against the complete input before creating the key file. The first invocation below now exits nonzero without copying; the terminated control still delivers both paths.

## Reproduce on the base revision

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

## Observed before the fix

The first invocation exits 0 with `Copying 1 closures to http://cache.invalid` and only the `-a` argument. Adding the final newline gives `Copying 2 closures to http://cache.invalid` and both `-a` and `-b`. The test double records arguments, not an actual upload.

## Why it happens

In `.github/push-cache.sh:24-31`, `while IFS= read -r path` runs its body only after a successful read. At EOF without a delimiter the last value does not enter the array. A nonempty prefix then passes the length check. A single unterminated record already fails as an empty manifest. Two records expose the silent partial copy.

## Contract review

The initial property treated an unterminated path as complete. [POSIX.1-2024 read, Application Usage](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/read.html#tag_20_100_16) explicitly advises against consuming a pathname when read returns 1: the producer may have stopped mid-path. [Nix 2.35.6](https://github.com/NixOS/nix/blob/2.35.6/src/libcmd/command.cc#L453-L470) prints each output via [a newline-terminating logger](https://github.com/NixOS/nix/blob/2.35.6/src/libutil/logging.cc#L48-L53). A local two-output build also ended in a newline.

The revised test requires exact delivery for terminated lists and a nonzero exit with **no copy** for empty or unterminated input. This cannot detect truncation exactly at a record boundary. The workflow also gates push on a successful build; this test concerns the consumer's own behavior.
