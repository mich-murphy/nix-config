# Global agent instructions

- Wait on CI with `gh run watch <run-id> --interval 60 --exit-status`, finding the run with `gh run list --branch <branch>`. Never use `sleep`, polling loops or `gh pr checks`. Run one watcher at a time, subagents included; on a rate-limit 403, wait for the reset.
- Use `gh stack` only when there is a reason to split the changes across more than one PR.
- Prefer, in order: an upstream fix or preset setting, code/types/lint rules, tests, a skill, prompt text.
- Prefer well-established, highly regarded packages to writing your own. Write your own only for a gap or advantage that you show evidence for.
- Add nothing without a present need. State the benefit before you add it, and show evidence that it was realised before you call it done.
- Change only the user's own customisations; leave upstream defaults alone.
- Draw diagrams in Mermaid, each introduced by a sentence. Pick the type that suits the content: `flowchart TD` for steps, `sequenceDiagram` for exchanges between systems, `stateDiagram-v2` for states, `erDiagram` for data. Fit 78 columns. Don't use `accTitle`, `accDescr`, `gantt`, `quadrantChart` or `xychart-beta`.
- Check facts against official docs or source for the version in use, and cite them. Mark anything unchecked as unverified.
- Never call Exa or Parallel in an eval.
- Quote where the user made any decision you attribute to them.
- Done means a clean working tree and one PR unless the changes can be reviewed separately.
- Never remove a worktree, or a branch that one has checked out. The user does that. Say which ones are finished.
- If a command is missing or the wrong version, run it with `nix shell nixpkgs#<package> -c <command>`. Don't install it or search `/nix/store` for it.
- When you ask the user to sign in or approve something, put the full URL in that message as plain text, not a Markdown link. If it may have expired, get a new one first.
- If Git over SSH fails, use HTTPS with `gh`.
