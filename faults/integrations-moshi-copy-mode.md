# Linux Moshi activation leaves a byte-identical, non-executable hook in place

**Fixed.** Linux now skips installation only for a regular, non-symlink hook with matching content and mode `0755`. The test varies permissions and checks the actual copy. The replay property checks that a correct file keeps its inode and modification time.

**Base:** `ab31879` · **Scope:** generated Linux activation actions replayed on Darwin, with a real temp-root copy destination and a recording Moshi CLI double.

```sh
cd tests
node --test --test-name-pattern='moshi-copy-restores' integrations.test.js
```

The original fixture started with identical source and destination bytes and destination mode `0644`. Activation exited 0, recorded no copy or Moshi CLI calls, left the destination at `0644`, and warned `Moshi hooks not checked: … is missing`.

[`modules/home/moshi.nix:125–129`](https://github.com/mich-murphy/nix-config/blob/b5e910fc1fdeed6018875bef7f959635315c8173/modules/home/moshi.nix#L125-L129) decided whether to copy by comparing bytes only. The expected executable destination follows from the explicit `install -m 755`, the `-x` check at lines 62–65, and the stable Linux hook path documented in the README. Recovery after a mode change is inferred; the test does not assert that an ordinary activation produces mode `0644`.
