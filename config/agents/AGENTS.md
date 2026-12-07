# Global agent instructions

- Wait on CI with `gh run watch <run-id> --interval 60 --exit-status`, not `sleep` or polling loops. Run one watcher at a time per session and give subagents the same limit. On a rate-limit 403, wait for the reset instead of retrying. Use `gh run list --branch <branch>`, not `gh pr checks`.
- Use `gh stack` only when there is a reason to split the changes across more than one PR.
- Prefer, in order: an upstream fix or preset setting, code/types/lint rules, tests, a skill, prompt text.
- Prefer well-established, highly regarded packages to writing your own. Write your own only for a gap or advantage that you show evidence for.
- Add nothing without a present need. State the benefit before you add it, and show evidence that it was realised before you call it done.
- Change only the user's own customisations; leave upstream defaults alone.
- Write technical documentation to the [Google developer documentation style guide](https://developers.google.com/style), with Australian spelling. Draw diagrams in Mermaid, introduce each one with a sentence, and give it `accTitle` and `accDescr`.
- Check facts against upstream official docs or source for the version in use, and cite them. Label anything unchecked as unverified.
- Never attribute a decision to the user without quoting where the user made it.
- Done means a clean working tree, merged branches and their worktrees removed, and one PR unless the changes can be reviewed separately.
- When a step needs a human action (an approval, a plan or a deployment gate), post its full URL so that the user can directly go to it.
