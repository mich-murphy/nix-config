---
sut_path: /Users/michael/dev/nix-config
commit: f7210dea79d5b1ce0d73bfd4622566305965b54a
updated: 2026-12-16
external_references: []
scope_reply: "ensure you're operating on the latest code"
scope_status: No external SUT references supplied; not an explicit directory-only answer.
---

# Wildcard evaluation

## Findings

- **Three identities, not one.** `fetch-stages`, `profile-handoff`, and `tip-gate` cover verification status, link text, and the sampled SHA separately. Together they do not establish that the checkout used at handoff still denotes the verified profile. A checkout change after the tip sample is a distinct scenario from main advancing. If checkout stability is not guaranteed, track the verified path, checkout revision, and handoff input separately in the local driver.
- **The previous generation is an input.** `skill-directory-links` covers desired declarations, not compatibility with an installed layout. A local before/after declaration comparison could flag a directory-to-leaf transition without claiming a Home Manager collision.

## Cited evidence

- `.github/deploy-dev-01.sh:10–33,59–60` verifies a link, samples main, then hands off `.#dev-01`; `deployment-topology.md:17` tracks phase and link.
- `properties/skill-directory-links.md:3` excludes collision checks; the `eeb5168` diff changes the declaration shape; `existing-assertions.md:19–23` lists native checks, not migration evidence.

## Assumptions

Local source and controlled command boundaries only. The manual fallback (`README.md:137–156`) is a separate contract. No claim about host behavior.

## Open questions

Is checkout stability explicit across local stages? Which prior declaration layouts must remain compatible?
