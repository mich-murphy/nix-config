# Global agent instructions

- Wait on CI with `gh run watch <run-id> --interval 60 --exit-status`, finding the run with `gh run list --branch <branch>`. Never use `sleep`, polling loops or `gh pr checks`. Run one watcher at a time, subagents included; on a rate-limit 403, wait for the reset.
- Use `gh stack` only when there is a reason to split the changes across more than one PR.
- Prefer, in order: an upstream fix or preset setting, code/types/lint rules, tests, a skill, prompt text.
- Prefer well-established, highly regarded packages to writing your own. Write your own only for a gap or advantage that you show evidence for.
- Add nothing without a present need. State the benefit before you add it, and show evidence that it was realised before you call it done.
- Change only the user's own customisations; leave upstream defaults alone.
- Draw diagrams as Mermaid `flowchart TD`, each introduced by a sentence. Use at most 8 nodes, 3 arrows out of a node and one subgraph. Keep node labels under 25 characters and edge labels to 12. Don't use `accTitle`, `accDescr`, sequence diagrams or charts. If it won't fit, use a list or table.
- Check facts against official docs or source for the version in use, and cite them. Mark anything unchecked as unverified.
- Quote where the user made any decision you attribute to them.
- Done means a clean working tree, merged branches and their worktrees removed, and one PR unless the changes can be reviewed separately.
- When a step needs a human action (an approval, a plan or a deployment gate), post its full URL.
