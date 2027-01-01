import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { generators as g } from '@hegeldev/hegel';
import { property } from './property.js';

const repo = fileURLToPath(new URL('..', import.meta.url));
const driver = fileURLToPath(new URL('./borders-probe.c', import.meta.url));
const int = (minValue, maxValue) => g.integers({ minValue, maxValue });
const run = (command, args, options = {}) => execFileSync(command, args, {
  cwd: repo, encoding: 'utf8', ...options,
}).trim();

// The probe uses Apple's CoreGraphics renderer, so there is no Linux stand-in.
if (process.platform === 'darwin') {
  let scratch;
  let probe;
  before(() => {
    scratch = mkdtempSync('/tmp/nix-config-borders-');
    const source = run('nix', ['build', '--offline', '--no-link', '--print-out-paths', '.#jankyborders.src']);
    const patches = JSON.parse(run('nix', ['eval', '--offline', '--json',
      '.#jankyborders.patches', '--apply', 'map builtins.readFile']));
    const src = join(scratch, 'src');
    cpSync(join(source, 'src'), src, { recursive: true });
    // Nix store permissions are read-only even on this disposable copy.
    run('chmod', ['-R', 'u+w', src]);
    const compile = (output, ...inputs) => run('xcrun', [
      'clang', '-std=c99', '-O3', '-Wl,-dead_strip', '-I', src, ...inputs,
      '-framework', 'CoreGraphics', '-framework', 'CoreFoundation', '-o', output,
    ], { env: { ...process.env, TMPDIR: scratch } });
    const reference = join(scratch, 'reference.dylib');
    // The overlay guard requires border-strips.patch last. Export only the
    // draw adapter so the two revisions cannot share border.c symbols.
    for (const [index, patch] of patches.entries()) {
      if (index === patches.length - 1) {
        compile(reference, '-dynamiclib', '-Wl,-exported_symbol,_reference_draw',
          fileURLToPath(new URL('borders-reference.c', import.meta.url)));
      }
      run('/usr/bin/patch', ['-s', '-f', '-p1'], {
        input: patch, cwd: scratch, env: { ...process.env, TMPDIR: scratch },
      });
    }
    probe = join(scratch, 'probe');
    compile(probe, driver, reference);
  });
  after(() => { if (scratch) rmSync(scratch, { recursive: true, force: true }); });

  const observe = (operation, ...values) => run(probe, [operation, ...values.flat().map(value =>
    String(typeof value === 'boolean' ? Number(value) : value))], { cwd: scratch })
    .split('\n').filter(Boolean).map(line => JSON.parse(line));
  const layout = (frame, shape, proxy = false, background = false, scale = 1) =>
    observe('layout', frame, shape, proxy, background, scale === 2);
  const shape = g.tuples(int(1, 96), int(0, 128), int(0, 128));
  const drawShape = tc => {
    const [width, radius, inner] = tc.draw(shape);
    return [width / 4, radius / 4, inner / 4];
  };

  property('borders-strips-back-only-the-perimeter', tc => {
    const w = tc.draw(int(160, 8192));
    const h = tc.draw(int(160, 8192));
    const scale = tc.draw(g.sampledFrom([1, 2]));
    const settings = drawShape(tc);
    const frame = [0, 0, w, h];
    const pieces = layout(frame, settings, false, false, scale);
    if (settings[0] * scale <= 1) return assert.deepEqual(pieces, [frame]);
    assert.equal(pieces.length, 4);
    let area = 0;
    const edge = [0, 0, 0, 0];
    for (const [i, [x, y, width, height]] of pieces.entries()) {
      assert.ok([x, y, width, height].every(Number.isInteger), `off pixel grid: ${pieces[i]}`);
      assert.ok(width > 0 && height > 0 && x >= 0 && y >= 0 && x + width <= w && y + height <= h);
      for (const [px, py, pw, ph] of pieces.slice(0, i)) {
        assert.ok(x + width <= px || px + pw <= x || y + height <= py || py + ph <= y,
          `strips intersect: ${JSON.stringify(pieces)}`);
      }
      area += width * height;
      if (y === 0) edge[0] += width;
      if (y + height === h) edge[1] += width;
      if (x === 0) edge[2] += height;
      if (x + width === w) edge[3] += height;
    }
    assert.deepEqual(edge, [w, w, h, h], 'strips cover every frame edge');
    assert.ok(area < w * h, 'an interior is left unbacked');
  });

  for (const mode of ['proxy', 'background', 'fractional-width', 'fractional-height']) {
    property(`borders-strips-${mode}-keeps-full-frame`, tc => {
      const frame = [0, 0, tc.draw(int(160, 8192)), tc.draw(int(160, 8192))];
      const fraction = tc.draw(int(1, 3)) / 4;
      if (mode === 'fractional-width') frame[2] += fraction;
      if (mode === 'fractional-height') frame[3] += fraction;
      assert.deepEqual(layout(frame, drawShape(tc), mode === 'proxy', mode === 'background'), [frame]);
    });
  }

  property('borders-strips-small-frame-cutoffs', tc => {
    const settings = drawShape(tc);
    const w = tc.draw(int(160, 8192));
    const h = tc.draw(int(160, 8192));
    // Measure the opposing strips on a generous frame rather than restating
    // the production formula for the thickness. A single leftover row is
    // also a fallback on the vertical axis (border_layout_pieces contract).
    const frame = [0, 0, w, h];
    const pieces = layout(frame, settings);
    if (settings[0] <= 1) return assert.deepEqual(pieces, [frame]);
    assert.equal(pieces.length, 4);
    const across = pieces.filter(([, , pw]) => pw < w)
      .reduce((sum, piece) => sum + piece[2], 0);
    const down = pieces.filter(([, , pw]) => pw === w).reduce((sum, piece) => sum + piece[3], 0);
    for (const frame of [[0, 0, across, h], [0, 0, w, down], [0, 0, w, down + 1]]) {
      assert.deepEqual(layout(frame, settings), [frame]);
    }
    assert.equal(layout([0, 0, across + 1, h], settings).length, 4);
    assert.equal(layout([0, 0, w, down + 2], settings).length, 4);
  });

  function drawRender(tc, displayAdjusted) {
    // Keep the in-memory bitmap at a modest size; the layout property
    // exercises wide/tall point dimensions without allocating their pixels.
    const width = tc.draw(int(152, 320));
    const height = tc.draw(int(152, 320));
    const scale = tc.draw(g.sampledFrom([1, 2]));
    const stroke = tc.draw(int(1, 48)) / 4;
    const base = tc.draw(int(8, 72)) / 4;
    const bottom = displayAdjusted ? tc.draw(int(19, 64)) : base;
    const swap = tc.draw(g.booleans());
    return [scale, stroke, base, swap ? base : bottom, swap ? bottom : base, 0, 0, width, height];
  }

  function checkRender(style, color, [scale, ...settings]) {
    const [raster] = observe('render', scale, style, color, settings);
    const details = JSON.stringify(raster);
    assert.ok(raster.ink > 0, 'full-frame renderer produced no border');
    assert.equal(raster.unbackedInk, 0, details);
    assert.equal(raster.tileDiff, 0, details);
    if (raster.pieces === 1) assert.equal(raster.rgbaDiff, 0, details);
    return raster;
  }

  for (const paint of ['s', 'h', 'gl', 'gr', 'a', 'gl-alpha', 'gr-alpha']) {
    property(`borders-strips-${paint}-matches-pre-strip-renderer`, tc => {
      const style = tc.draw(g.sampledFrom(['r', 'u', 's']));
      const settings = drawRender(tc, false);
      const raster = checkRender(style, paint, settings);
      if (paint === 's' && style === 'r') assert.equal(raster.midlineDiff, 0, JSON.stringify(raster));
      assert.equal(raster.pieces, settings[0] * settings[1] <= 1 ? 1 : 4);
    });
  }

  property('borders-strips-display-adjusted-matches-pre-strip-renderer', tc => {
    checkRender('r', 's', drawRender(tc, true));
  });

  property('borders-strips-cover-display-adjusted-corners', tc => {
    const paint = tc.draw(g.sampledFrom(['s', 'h', 'gl-alpha', 'gr-alpha']));
    const style = tc.draw(g.sampledFrom(['r', 's', 'u']));
    checkRender(style, paint, drawRender(tc, true));
  });

  property('borders-strips-keep-straight-edges-around-one-pixel', tc => {
    const scale = tc.draw(g.sampledFrom([1, 2]));
    const pixels = tc.draw(int(1, 2048)) / 1024;
    const height = tc.draw(int(152, 320));
    const [raster] = observe('render', scale, 'r', 's', pixels / scale, 9, 9, 9, 0, 0, 240, height);
    // A 1/1024-pixel stroke can quantize to transparent even before the
    // patch. Require identical output, including those transparent pixels.
    if (pixels <= 1) {
      assert.equal(raster.pieces, 1);
      assert.equal(raster.rgbaDiff, 0, JSON.stringify(raster));
    } else {
      assert.equal(raster.pieces, 4);
      assert.ok(raster.ink > 0);
      assert.equal(raster.midlineDiff, 0, JSON.stringify(raster));
      assert.equal(raster.tileDiff, 0, JSON.stringify(raster));
      assert.equal(raster.unbackedInk, 0, JSON.stringify(raster));
    }
  });

  property('borders-inactive-transparent-solid-clears-every-surface', tc => {
    const [scale, ...settings] = drawRender(tc, true);
    const style = tc.draw(g.sampledFrom(['r', 'u', 's']));
    const [raster] = observe('render', scale, style, 'i', settings);
    assert.equal(raster.ink, 0);
    assert.equal(raster.rgbaDiff, 0, JSON.stringify(raster));
    assert.equal(raster.tileDiff, 0, JSON.stringify(raster));
  });

  test('borders-strips-replay-raster-differences', t => {
    for (const [paint, scale, stroke, radius, height] of [
      ['h', 1, 0.25, 5.25, 152], ['gl', 1, 0.25, 2, 152], ['gl', 2, 4, 4, 271],
      ['t', 2, 3, 9, 271],
    ]) {
      const raster = checkRender('r', paint, [scale, stroke, radius, radius, radius, 0, 0, 152, height]);
      assert.equal(raster.pieces, stroke * scale <= 1 ? 1 : 4);
      t.diagnostic(`${paint} ${stroke}pt @${scale}x: ${JSON.stringify(raster)}`);
    }
  });

  for (const [scale, stroke] of [[1, 0.25], [1, 0.75], [1, 1], [2, 0.25], [2, 0.5]]) {
    test(`borders-hairline-${stroke}pt-at-${scale}x-matches-full-frame`, () => {
      for (const bottom of [2, 19]) {
        const [raster] = observe('render', scale, 'r', 's', stroke, 2, bottom, 2, 0, 0, 152, 152);
        assert.ok(raster.ink > 0);
        assert.equal(raster.rgbaDiff, 0, JSON.stringify(raster));
        assert.equal(raster.pieces, 1);
      }
    });
  }

  test('borders-strips-back-the-50-point-bottom-left-corner-at-2x', () => {
    const [raster] = observe('render', 2, 'r', 's', 3, 9, 50, 9, 0, 0, 240, 160);
    assert.ok(raster.ink > 0, 'full-frame renderer produced no border');
    assert.equal(raster.pieces, 4);
    assert.equal(raster.unbackedInk, 0, JSON.stringify(raster));
    assert.equal(raster.rgbaDiff, 0, JSON.stringify(raster));
  });

  test('borders-moves-read-only-radius-and-proxies-keep-their-own', () => {
    assert.deepEqual(observe('target'), [[11, 0, 7]]);
  });

  const uniform = value => Array(4).fill(value);
  const allRadii = (frame, base, reported, failure, ...displays) =>
    observe('radii', frame, base, reported, failure, ...displays)[0];
  const corners = (...args) => allRadii(...args).slice(0, 4);
  const displayFixture = tc => {
    const x = tc.draw(int(-4096, 4096));
    const y = tc.draw(int(-4096, 4096));
    const w = tc.draw(int(400, 4096));
    const h = tc.draw(int(300, 2160));
    const pw = tc.draw(int(120, 240));
    const ph = tc.draw(int(120, 240));
    const base = tc.draw(int(1, 15));
    const outer = tc.draw(g.sampledFrom([16, 32, 64]));
    return { x, y, w, h, pw, ph, base, outer };
  };

  property('borders-radii-exact-at-either-bottom-corner', tc => {
    const { x, y, w, h, pw, ph, base, outer } = displayFixture(tc);
    const display = [x, y, w, h, outer];
    assert.deepEqual(corners([x, y + h - ph, pw, ph], base, 0, 0, display), [base, base, outer, base]);
    assert.deepEqual(corners([x + w - pw, y + h - ph, pw, ph], base, 0, 0, display), [base, base, base, outer]);
  });

  property('borders-radii-fade-with-either-edge-distance', tc => {
    const { x, y, w, h, pw, ph, base, outer } = displayFixture(tc);
    const display = [x, y, w, h, outer];
    const axis = tc.draw(g.sampledFrom(['horizontal', 'vertical', 'both']));
    const right = tc.draw(g.booleans());
    const frameAt = distance => {
      const dx = axis === 'vertical' ? 0 : distance;
      const dy = axis === 'horizontal' ? 0 : distance;
      return [right ? x + w - pw - dx : x + dx, y + h - ph - dy, pw, ph];
    };
    const halfway = uniform(base);
    halfway[right ? 3 : 2] = (base + outer) / 2;
    assert.deepEqual(corners(frameAt(outer / 2), base, 0, 0, display), halfway);
    assert.deepEqual(corners(frameAt(outer), base, 0, 0, display), uniform(base));
  });

  property('borders-radii-uniform-server-value-wins', tc => {
    const { x, y, w, h, pw, ph, base, outer } = displayFixture(tc);
    const reported = tc.draw(int(1, 128)) / 4;
    assert.deepEqual(allRadii([x, y + h - ph, pw, ph], base, reported, 0, [x, y, w, h, outer]),
      [...uniform(reported), reported, reported + 1, 0]);
  });

  property('borders-radii-no-rounded-overlapping-display-keeps-base', tc => {
    const { x, y, w, h, pw, ph, base, outer } = displayFixture(tc);
    const variant = tc.draw(g.sampledFrom(['empty', 'disjoint', 'square', 'list-error', 'radius-error', 'missing-symbol']));
    const frame = [variant === 'disjoint' ? x - pw : x, y + h - ph, pw, ph];
    const display = [x, y, w, h, variant === 'square' ? 0 : outer];
    const failure = { 'list-error': 1, 'radius-error': 2, 'missing-symbol': 3 }[variant] ?? 0;
    assert.deepEqual(corners(frame, base, 0, failure, ...(variant === 'empty' ? [] : [display])), uniform(base));
  });

  property('borders-radii-choose-display-by-overlap-not-enumeration', tc => {
    const { x, y, w, h, ph, base, outer } = displayFixture(tc);
    const smaller = tc.draw(int(1, 15));
    const larger = smaller + tc.draw(int(1, 128));
    const first = [x, y, w, h, outer];
    const second = [x + w, y, w, h, outer + 32];
    const largerOnRight = tc.draw(g.booleans());
    const frame = [x + w - (largerOnRight ? smaller : larger), y + h - ph, smaller + larger, ph];
    const selected = largerOnRight ? second : first;
    const rejected = largerOnRight ? first : second;
    const expected = corners(frame, base, 0, 0, selected);
    assert.notDeepEqual(corners(frame, base, 0, 0, rejected), expected, 'the displays must be distinguishable');
    assert.deepEqual(corners(frame, base, 0, 0, first, second), expected);
    assert.deepEqual(corners(frame, base, 0, 0, second, first), expected);
  });

  property('borders-radii-path-rounds-the-bottom-in-core-graphics-coordinates', tc => {
    const { x, y, pw, ph, outer } = displayFixture(tc);
    const right = tc.draw(g.booleans());
    // One point in from each corner: the chosen arc excludes its point,
    // while the opposite bottom corner and both square top corners include it.
    assert.deepEqual(observe('path', [x, y, pw, ph], [0, 0, right ? 0 : outer, right ? outer : 0],
      [x + 1, y + 1, x + pw - 1, y + 1, x + 1, y + ph - 1, x + pw - 1, y + ph - 1]),
    right ? [1, 0, 1, 1] : [0, 1, 1, 1]);
  });

  const sheetRows = tc => tc.draw(g.arrays(g.tuples(g.booleans(), g.booleans()), { maxSize: 16 }))
    .map(([attached, visible], i) => [30 + i, attached, visible]);

  property('borders-sheets-order-every-piece-below-backmost-visible-direct-child', tc => {
    const rows = sheetRows(tc);
    const pieces = tc.draw(g.sampledFrom([1, 4]));
    const child = rows.findLast(([, attached, visible]) => attached && visible)?.[0];
    const expected = Array.from({ length: pieces }, (_, i) => [i + 1, child ? -1 : 1, child ?? 10]);
    assert.deepEqual(observe('sheets', 1, false, pieces, rows.flat()), [...expected, child ?? 0]);
  });

  property('borders-sheets-leave-proxy-and-below-parent-order-alone', tc => {
    const rows = [...sheetRows(tc), [98, true, true]];
    const pieces = tc.draw(g.sampledFrom([1, 4]));
    const order = tc.draw(g.sampledFrom([-1, 1]));
    const expected = Array.from({ length: pieces }, (_, i) => [i + 1, order, 10]);
    assert.deepEqual(observe('sheets', order, order === 1 || tc.draw(g.booleans()), pieces, rows.flat()), [...expected, 0]);
  });

  property('borders-mission-control-ignores-non-backdrops', tc => {
    const uid = tc.draw(int(20, 1000));
    const display = tc.draw(int(0, 1));
    const reason = tc.draw(g.sampledFrom(['l', 'o', 'b']));
    assert.deepEqual(observe('mission', '+', uid, reason, display), [[0, 0, 0, 0]]);
  });

  property('borders-mission-control-restores-only-after-last-backdrop-vanishes', tc => {
    const a = tc.draw(int(20, 1000));
    const b = a + tc.draw(int(1, 1000));
    const firstDisplay = tc.draw(int(0, 1));
    const removeFirst = tc.draw(g.booleans());
    const remove = tc.draw(g.sampledFrom(['-', '!']));
    // More duplicate notifications than the tracker has slots, then add a
    // different backdrop. Duplicates must not crowd the second one out.
    const duplicates = tc.draw(int(16, 20));
    const during = [1, 1, 0, 0]; // active, hides, redraws, focus refreshes
    assert.deepEqual(observe('mission',
      Array.from({ length: duplicates }, () => ['+', a, 'x', firstDisplay]).flat(),
      '+', b, 'x', 1 - firstDisplay,
      '~', a, // Destroy notification caused by a Space change, still exists.
      '-', removeFirst ? a : b,
      remove, removeFirst ? b : a),
    [...Array(duplicates + 3).fill(during), [0, 1, 1, 1]]);
  });
}
