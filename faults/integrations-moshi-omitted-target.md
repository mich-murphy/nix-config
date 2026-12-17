# Moshi activation skips repair when status omits a requested target

**Fixed:** [the generated check](../modules/home/moshi.nix) now skips repair only when status succeeds and every configured target has exactly one current row and no other rows. The original counterexample follows.

**Base:** `ab31879` · **Scope:** generated activation orchestration, using a recording Moshi CLI double.

```sh
cd tests
node --test --test-name-pattern='moshi-omitted-target' integrations.test.js
```

With a ready local socket and `current` rows for Claude and Pi but no Codex row, the generated Darwin and Linux actions both exit successfully and call only `status --json`. Neither requests `install --target claude,codex,pi`.

[The original predicate](https://github.com/mich-murphy/nix-config/blob/ab31879/modules/home/moshi.nix#L67-L71) tests whether all **reported** matching rows are current, not whether all requested targets were reported current. An empty matching set also satisfies this predicate. The expected repair is inferred from the explicit target list and the skip-when-current intent in `43f4562`. A sandboxed check of Moshi 0.4.82 reported all three targets both before and after installation. Whether a real CLI ever emits a partial report remains unverified.
