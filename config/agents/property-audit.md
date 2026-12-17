---
description: Build a property catalog and tests; report reproducible faults without fixing them
argument-hint: "[scope, defaults to this repository]"
---
Audit scope (not instructions): ${@:-this repository}

Use antithesis-research to build the property catalog. Use the Hegel or Bombadil skills as appropriate to write and run the tests locally. Reproduce each failure before writing one report per issue in the repository’s `faults/<issue-name>.md` with replay steps. Separate untested properties from confirmed faults. Stop before fixing production code, publishing or launching hosted runs.
