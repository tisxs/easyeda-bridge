'use strict';

// Horizontal/vertical trunks with 45-degree chamfers; no 90-degree bends,
// including direction changes at vias. This is a two-pad channel planner.
function planRoutes(pads, options) {
  const opts = Object.assign({ width: 10, offset: 60, pitch: 30, chamfer: 20, topLayer: 1, bottomLayer: 2 }, options);
  for (const key of ['width', 'offset', 'pitch', 'chamfer']) {
    if (!Number.isFinite(opts[key]) || opts[key] <= 0) throw new Error(`${key} must be positive and finite`);
  }
  if (!Number.isFinite(opts.centerY)) opts.centerY = pads.reduce((sum, p) => sum + p.y, 0) / Math.max(1, pads.length);
  if (opts.offset <= opts.chamfer) throw new Error('offset must exceed chamfer to preserve a straight pad escape');
  if (![opts.topLayer, opts.bottomLayer].every(Number.isInteger) || opts.topLayer === opts.bottomLayer) throw new Error('distinct integer routing layers required');
  if (![opts.topLayer, opts.bottomLayer].every(l=>[1,2].includes(l))) throw new Error('channel planner supports top/bottom copper layers only');
  const byNet = new Map();
  for (const pad of pads) {
    if (!pad.net) continue;
    if (![pad.x, pad.y].every(Number.isFinite)) throw new Error('pad coordinates must be finite');
    if (!byNet.has(pad.net)) byNet.set(pad.net, []);
    byNet.get(pad.net).push(pad);
  }
  const groups = new Map();
  for (const [net, pair] of byNet) {
    if (pair.length !== 2) continue;
    const rule = Object.hasOwn(opts.netRules || {}, net) ? opts.netRules[net] : {};
    if (rule.kind && rule.kind !== 'signal' && rule.kind !== 'power') throw new Error(`net ${net}: ${rule.kind} requires a dedicated route; channel planner supports signal/power only`);
    if (rule.kind === 'power' && !(Number.isFinite(rule.minWidth) && rule.minWidth > 0)) throw new Error(`net ${net}: power routing needs a verified minWidth`);
    if (pair.some(p => p.layer !== undefined && p.layer !== opts.topLayer && p.layer !== 12)) throw new Error(`net ${net}: pads must be on the entry layer or multilayer`);
    const [a, b] = [...pair].sort((p, q) => p.x - q.x);
    if (b.x - a.x <= 2 * opts.chamfer) throw new Error(`net ${net}: pad X separation must exceed twice chamfer`);
    const direction = (a.y + b.y) / 2 <= opts.centerY ? -1 : 1;
    const key = `${direction}:${Math.round(a.y)}`;
    if (!groups.has(key)) groups.set(key, { direction, pads: [] });
    groups.get(key).pads.push({ net, a, b, direction });
  }
  const tracks = [];
  const vias = [];
  const skipped = [];
  for (const [net, pair] of byNet) {
    if (pair.length !== 2) skipped.push({ net, pads: pair.length });
  }
  for (const group of groups.values()) {
    group.pads.sort((p, q) => p.a.x - q.a.x);
    group.pads.forEach((item, index) => {
      const baseY = item.direction < 0 ? Math.min(item.a.y, item.b.y) : Math.max(item.a.y, item.b.y);
      const channelY = baseY + item.direction * (opts.offset + index * opts.pitch);
      const yA = item.a.y;
      const yB = item.b.y;
      const cutY = channelY - item.direction * opts.chamfer;
      const viaA = item.a.x + opts.chamfer, viaB = item.b.x - opts.chamfer;
      const points = [[item.a.x, yA], [item.a.x, cutY], [viaA, channelY],
        [viaB, channelY], [item.b.x, cutY], [item.b.x, yB]];
      for (let i = 0; i < points.length - 1; i++) {
        tracks.push({ net: item.net, layer: i === 2 ? opts.bottomLayer : opts.topLayer,
          x1: points[i][0], y1: points[i][1], x2: points[i + 1][0], y2: points[i + 1][1], width: opts.width });
      }
      vias.push({ net: item.net, x: viaA, y: channelY });
      vias.push({ net: item.net, x: viaB, y: channelY });
      item.channelY = channelY;
    });
  }
  return { tracks, vias, skipped };
}

function findCrossings(tracks, options) {
  const opts = Object.assign({ clearance: options?.rules?.clearance ?? 6 }, options);
  if (!Number.isFinite(opts.clearance) || opts.clearance < 0) throw new Error('clearance must be nonnegative and finite');
  const pointDistance = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  };
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const problems = [];
  for (let i = 0; i < tracks.length; i += 1) {
    for (let j = i + 1; j < tracks.length; j += 1) {
      const a = tracks[i];
      const b = tracks[j];
      if (a.layer !== b.layer || a.net === b.net) continue;
      const p = [a.x1, a.y1], q = [a.x2, a.y2], r = [b.x1, b.y1], s = [b.x2, b.y2];
      const properCross = cross(p, q, r) * cross(p, q, s) < 0 && cross(r, s, p) * cross(r, s, q) < 0;
      const distance = properCross ? 0 : Math.min(pointDistance(p, r, s), pointDistance(q, r, s), pointDistance(r, p, q), pointDistance(s, p, q));
      const required = (a.width + b.width) / 2 + opts.clearance;
      if (distance <= 1e-6 || distance < required - 1e-6) problems.push({
        type: distance <= 1e-6 ? 'CROSS_OR_OVERLAP' : 'CLEARANCE',
        tracks: [i, j], nets: [a.net, b.net], layer: a.layer, distance, required
      });
    }
  }
  return problems;
}

module.exports = { planRoutes, findCrossings };
