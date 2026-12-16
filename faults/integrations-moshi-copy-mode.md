# Linux Moshi activation leaves a byte-identical, non-executable hook in place

**Base:** `ab31879` · **Scope:** generated Linux activation actions replayed on Darwin, with a real temp-root copy destination and a recording Moshi CLI double.

```sh
cd tests
node --test --test-name-pattern='moshi-copy-restores' integrations.test.js
```

The fixture starts with identical source and destination bytes and destination mode `0644`. Activation exits 0, records no copy or Moshi CLI calls, leaves the destination at `0644`, and warns `Moshi hooks not checked: … is missing`.

[`modules/home/moshi.nix:125–129`](../modules/home/moshi.nix#L125-L129) decides whether to copy by comparing bytes only. The expected executable destination follows from the explicit `install -m 755`, the `-x` check at lines 62–65, and the stable Linux hook path documented in the README. Recovery after a mode change is inferred; the test does not assert that an ordinary activation produces mode `0644`.
