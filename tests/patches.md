# Patch property catalogue

Use this catalogue when deciding whether to drop or rebase a patch. A passing build proves that the patch applies, not that it still changes the right behavior. For a removal, run the affected checks against the proposed replacement as well as the patched version.

## Run locally

From the repository root, populate the store for the native host, then run the checks in `tests/`:

```sh
nix flake check --no-update-lock-file
nix build --no-link .#herdr-plugin-annotate
cd tests
npm ci --ignore-scripts
CASES=1000 node --test plannotator.test.js
node fuzz-plannotator.js
```

On Apple silicon with Xcode installed, also run:

```sh
nix build --no-link ..#jankyborders.src
CASES=1000 node --test borders.test.js
```

`CASES` sets the Hegel budget per property, not the number of successful examples. A failing property stops to shrink its input. Keep the printed draws and replay token. The Node tests use the offline store. The JankyBorders probe needs Xcode and Apple’s CoreGraphics framework. Bombadil comes from the locked `skills` input, not a global npm install.

## Plannotator TUI and Herdr Annotate

[Hegel](plannotator.test.js) invokes the plugin's installed `plannotator-tui.exe`. [Bombadil](plannotator.spec.ts) checks terminal cells in both a single document and a folder containing an annotated document, not just `config` output. Its [launcher](fuzz-plannotator.js) uses the host's generated theme, a temporary home and a disposable document. It prints the directory containing the traces. Inspect a run with `bombadil trace --screen --color PATH_TO_RUN.bin`.

| Property | Required observation | Check |
| --- | --- | --- |
| `theme-role-config-roundtrip` | Omitted and explicit roles stay distinct. Names, RGB, reset and palette indexes survive reloading. Reject invalid values without printing a usable config. | Hegel and the patch's Rust palette tests |
| `markdown-role-routing` | Inline code keeps its own color. Plain fenced and nested code use reset. Links keep their underline and quotes their italics. | Bombadil, including navigation and resize |
| `border-role-surface-routing` | Idle rules and outlines use the border color; focused controls keep their accent. | Bombadil checks table rules and both sides of an ordinary note. Require the tree divider at 120 columns or when focused, and its absence on [narrower layouts](https://github.com/plannotator/plannotator-tui/blob/v0.27.1/crates/plannotator-tui/src/app/draw.rs#L79-L84) without tree focus. Check whole-document notes and review dividers separately. |
| `mermaid-render-or-source` | Show labeled nodes and edges for flow, sequence and state. Preserve source tokens for invalid, unsupported, too-wide and nested input. | Hegel, fixed snapshots and Bombadil |
| `mermaid-source-view-coherence` | `T` switches the selected diagram without changing its source. Search and feedback refer to source, not drawing characters. | Bombadil requires both views in traces. Upstream `app::diagram_tests` checks selection, search, reload and quoted source. |
| `mermaid-held-drawing-makes-progress` | A late drawing must not displace visible text. When the block leaves view and returns, its completed drawing must appear. | Upstream `app::diagram_tests` with controlled draw completion |
| `review-ready-frame-colours` | After syntax coloring finishes, Python context has RGB foregrounds and terminal backgrounds in diff and whole-file views. | Patched `review::tests::look` |
| `picker-stopped-count-recovery` | A stopped Git filter is reaped; the picker reports a terminal wait and finishes the other rows. | Upstream `review::pick::tests` in the Nix sandbox with `ps` on `PATH` |
| `grok-fixture-isolation` | Concurrent equal-length transcripts must return their own replies, even when one fixture is removed. | Run `cargo test --workspace` in the [patched checkout](../docs/update.md#update-patched-packages). The Nix package only tests the TUI crate, not the hosts crate. |

The [upstream Mermaid renderer](https://github.com/plannotator/plannotator-tui/blob/v0.27.1/docs/documents.md#mermaid-diagrams) owns the diagram strokes. The local colors apply to the source view, not the drawn lines. The fuzzer doesn't send feedback or open external tools.

## JankyBorders

[Hegel](borders.test.js) applies the evaluated Nix patch list to a temporary copy of the pinned source. The [probe](borders-probe.c) compiles the actual C helpers, renders in memory using CoreGraphics, and substitutes private window queries and callbacks. It doesn't start a daemon or change the desktop.

| Property | Required observation | Check |
| --- | --- | --- |
| `borders-display-corner-radii` | Use the largest overlapping display. Only nearby bottom corners change. A reported uniform window radius wins. Missing display data keeps the base radius. | Check the combined tags, level and radius query, move and proxy reads, and CoreGraphics paths. Check real display transitions separately. |
| `borders-mission-control-visibility` | The first qualifying backdrop hides borders. Ignore unrelated windows, duplicate creates and false destruction on Space changes. | Generated notifications and recorded hide requests; confirm actual visibility on the desktop. |
| `borders-restore-after-mission-control` | Restore and refocus once after the last live backdrop disappears, never after an intermediate removal. | The probe runs the delayed callback synchronously. Check rapid reentry and multiple Spaces live. |
| `borders-attached-sheet-order` | Every strip goes below the backmost visible direct child. Below-parent order and proxy targets stay unchanged. | Generated front-to-back lists and order calls. Open two real sheets and close each in turn to check retargeting. |
| `borders-strip-backing-and-pixels` | Four disjoint strips cover the perimeter with less backing. Use one piece for proxies, background fill, fractional or small frames and strokes of one physical pixel or less. Cover every painted pixel. Match the previous renderer byte for byte on each surface. | Exercise the whole draw loop, including clearing opaque surfaces when a border becomes transparent, flushing and thawing each strip, and a 50-point bottom corner at 2× |
| `borders-strip-resource-lifecycle` | After moving or resizing, the active shapes match the layout. Release obsolete windows and draw contexts exactly once. | Requires window lifecycle instrumentation, including a move that changes only a corner radius. Not established by bitmap tests. |
| `borders-proxy-handoff` | During a yabai animation only the proxy is visible. Mission Control must hide even an already-visible proxy; ending the animation must not reveal hidden borders. | Requires live animation and window-order observation. The probe checks proxy layout and order only. |

### How to interpret the bitmap comparisons

The [original strip test](https://github.com/FelixKratz/JankyBorders/blob/bb6b8c8a3d6a612923f822768e60c234c2642212/tests/border_pieces_test.c) allows small channel differences. Even the [1.9.0 renderer](https://github.com/FelixKratz/JankyBorders/blob/v1.9.0/src/border.c#L58-L158) produces different bytes when CoreGraphics clips a gradient or translates an antialiased edge. Instead of adding a tolerance, the probe makes two comparisons:

- **Same surface:** compile a [reference renderer](borders-reference.c) before applying the last patch. Draw the same scene into independently positioned, equally sized bitmaps. Every RGBA byte must match (`tileDiff = 0`).
- **Full frame:** draw once without strips. Every painted pixel must have backing (`unbackedInk = 0`). Require exact full-frame matches for single surfaces and the 50-point corner regression. Check the center lines of round solid strokes for straight-edge changes. Keep reporting `rgbaDiff`, `alphaDiff` and peak channel differences for the reduced cases. A one-level gradient difference can occur even when the strip code changes no bytes relative to the reference on that surface.

The [before and after crops](borders.webp) show two different bugs. A 50-point corner at 2× lost 113 pixels outside the strips. A 0.25-point stroke at 1× had backing but clipping changed opacity along both sides by up to 16/255. At exactly one physical pixel the change reached 2/255. Those thin strokes now use a full backing surface, trading memory for consistent edges. The [configured 3-point stroke at 2×](../modules/home/mac/window-management.nix#L21-L30) still uses strips on eligible windows.

### Check the live desktop after switching

1. Open two tiled windows. Press Option-T to float one. Without resizing it, drag it from the center to each bottom corner, then to a second display if available. Check for gaps and seams at the bottom corners. Resize, minimize, restore and close it. Check that no border remains.
2. In a new TextEdit document, press Command-S to open the Save sheet. Check that the border stays behind the sheet. Cancel it and change focus. Confirm that only the focused window has a cyan border. For an app with two attached panels, close the backmost one first and repeat.
3. With two tiled windows, focus the left one and press Shift-Option-Right to swap them. Enter Mission Control during the move, exit, then immediately enter again. Verify that borders disappear throughout Mission Control and return only on the focused window after the last exit. If the swap isn't animated, this doesn't test the proxy handoff.

The [shortcuts](../config/skhd/skhdrc) depend on skhd and yabai. Visual checks can't establish that each window or context was released exactly once.

## Overlay guards

[`checks/overlay-guards.nix`](../checks/overlay-guards.nix) runs under `nix flake check` with synthetic upstream versions and hooks. Native builds exercise the real pinned sources.

| Property | Required observation |
| --- | --- |
| `jankyborders-pin-guard` | Reject another base version. Keep upstream patches first and append each local patch once in dependency order. |
| `gfxstream-darwin-substitution-guard` | Preserve the old hook, leave Linux alone, replace the Darwin declaration exactly once and reject a known upstream fix. |
| `bun-version-and-platform-guards` | Reject equal or newer upstream versions. Keep unrelated passthru values and select the right release archive on each supported system. Verify hashes against the [release checksums](https://github.com/oven-sh/bun/releases/download/bun-v1.5.0/SHASUMS256.txt). |
