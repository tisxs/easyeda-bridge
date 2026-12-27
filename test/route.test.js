'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { planRoutes, findCrossings } = require('../lib/route');
const { validateRouteStyle } = require('../lib/route-style');
const writeSnippet = require('../lib/route-write');
const track = (a, b, net = 'N', layer = 1, width = 10) => ({ net, layer, width, x1: a[0], y1: a[1], x2: b[0], y2: b[1] });

test('routes both rows with horizontal/vertical trunks and 45-degree corners, independent of pad order', () => {
  const pads = [];
  for (const y of [800, 1200]) for (let i = 0; i < 4; i++) {
    pads.push({ net: `${y}-${i}`, x: 1000 + 100 * i, y }, { net: `${y}-${i}`, x: 2000 + 100 * i, y });
  }
  for (const input of [pads, [...pads].reverse()]) {
    const result = planRoutes(input, { centerY: 1000, chamfer: 20, clearance: 6 });
    assert.equal(result.tracks.length, 40);
    assert.equal(result.vias.length, 16);
    assert.deepEqual(validateRouteStyle(result.tracks, result.vias), []);
    assert.deepEqual(findCrossings(result.tracks, { clearance: 6 }), []);
    for (const net of new Set(pads.map(p => p.net))) {
      const route = result.tracks.filter(t => t.net === net);
      const pair = pads.filter(p => p.net === net).sort((a, b) => a.x - b.x);
      assert.deepEqual([route[0].x1, route[0].y1], [pair[0].x, pair[0].y]);
      assert.deepEqual([route[4].x2, route[4].y2], [pair[1].x, pair[1].y]);
      for (let i = 0; i < 4; i++) assert.deepEqual([route[i].x2, route[i].y2], [route[i + 1].x1, route[i + 1].y1]);
      assert.equal(route.filter(t => t.layer === 2).length, 1);
      assert.equal(route.filter(t => t.x1 !== t.x2 && t.y1 !== t.y2).length, 2);
    }
  }
});

test('unequal pad heights still produce connected safe corners', () => {
  const r = planRoutes([{ net: 'N', x: 1000, y: 800 }, { net: 'N', x: 2000, y: 820 }], { centerY: 1000 });
  assert.deepEqual(validateRouteStyle(r.tracks, r.vias), []);
});

test('reject right angles, acute angles, T junctions, U turns and via-hidden right angles', () => {
  const a = track([0, 0], [100, 0]);
  for (const b of [track([100, 0], [100, 100]), track([100, 0], [0, 100]),
    track([100, 0], [0, 0]), track([50, 0], [50, 50])]) {
    assert.ok(validateRouteStyle([a, b]).some(e => e.type === 'RIGHT_OR_ACUTE_CORNER'));
  }
  const b = track([100, 0], [100, 100], 'N', 2);
  assert.deepEqual(validateRouteStyle([a, b]), []);
  assert.ok(validateRouteStyle([a, b], [{ net: 'N', x: 100, y: 0 }]).length);
});

test('allow straight and 135-degree interior corners in either segment order', () => {
  const route = [track([0, 0], [80, 0]), track([80, 0], [100, 20]), track([100, 20], [100, 100])];
  assert.deepEqual(validateRouteStyle(route), []);
  assert.deepEqual(validateRouteStyle(route.map(t => track([t.x2, t.y2], [t.x1, t.y1]))), []);
  assert.deepEqual(validateRouteStyle([track([0, 0], [100, 0]), track([100, 0], [200, 0])]), []);
});

test('reject zero length, nonfinite values and non-45-degree diagonals', () => {
  assert.equal(validateRouteStyle([track([0, 0], [0, 0])])[0].type, 'ZERO_LENGTH');
  assert.equal(validateRouteStyle([track([0, 0], [100, 30])])[0].type, 'NON_45_DEGREE');
  assert.equal(validateRouteStyle([track([0, 0], [Infinity, 0])])[0].type, 'INVALID_TRACK');
});

test('chamfers cannot silently disappear when space is insufficient', () => {
  const pads = [{ net: 'N', x: 0, y: 0 }, { net: 'N', x: 40, y: 0 }];
  assert.throws(() => planRoutes(pads), /twice chamfer/);
  assert.throws(() => planRoutes(pads, { chamfer: 0 }), /positive/);
  assert.throws(() => planRoutes(pads, { offset: 10 }), /exceed chamfer/);
});

test('diagonal crossings, reversed overlaps, touching endpoints and copper clearance are detected', () => {
  const a = track([0, 0], [100, 100], 'A');
  for (const b of [track([0, 100], [100, 0], 'B'), track([90, 90], [10, 10], 'B'), track([100, 100], [150, 100], 'B')]) {
    assert.equal(findCrossings([a, b])[0].type, 'CROSS_OR_OVERLAP');
  }
  assert.equal(findCrossings([track([100, 0], [0, 0], 'A'), track([20, 15], [80, 15], 'B')], { clearance: 6 })[0].type, 'CLEARANCE');
  assert.deepEqual(findCrossings([track([0, 0], [100, 0], 'A'), track([0, 16], [100, 16], 'B')], { clearance: 6 }), []);
  assert.deepEqual(findCrossings([a, track([0, 100], [100, 0], 'B', 2)]), []);
});

test('editor-side preflight rejects an invalid batch before making any API writes', async () => {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const invoke = new AsyncFunction('__CLI__', 'eda', writeSnippet());
  let touched = false;
  const eda = new Proxy({}, { get() { touched = true; throw new Error('unexpected API access'); } });
  const plan = { tracks: [track([0, 0], [100, 0]), track([100, 0], [100, 100])], vias: [] };
  await assert.rejects(invoke({ args: { plan } }, eda), /routing preflight failed/);
  assert.equal(touched, false);
});
