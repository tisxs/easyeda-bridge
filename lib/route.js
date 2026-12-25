'use strict';

// Geometry planner: same-named pads of two parts are joined by a short top
// stub, a via, a parallel bottom track, a via and a short top stub. Channels
// are spread apart so no two nets share a track and no stubs cross.
function planRoutes(pads, options) {
  const opts = Object.assign({ width: 10, offset: 60, pitch: 30, topLayer: 1, bottomLayer: 2 }, options);
  const byNet = new Map();
  for (const pad of pads) {
    if (!pad.net) continue;
    if (!byNet.has(pad.net)) byNet.set(pad.net, []);
    byNet.get(pad.net).push(pad);
  }
  const groups = new Map();
  for (const [net, pair] of byNet) {
    if (pair.length !== 2) continue;
    const [a, b] = pair;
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
      tracks.push({ net: item.net, layer: opts.topLayer, x1: item.a.x, y1: yA, x2: item.a.x, y2: channelY, width: opts.width });
      tracks.push({ net: item.net, layer: opts.bottomLayer, x1: item.a.x, y1: channelY, x2: item.b.x, y2: channelY, width: opts.width });
      tracks.push({ net: item.net, layer: opts.topLayer, x1: item.b.x, y1: channelY, x2: item.b.x, y2: yB, width: opts.width });
      vias.push({ net: item.net, x: item.a.x, y: channelY });
      vias.push({ net: item.net, x: item.b.x, y: channelY });
      item.channelY = channelY;
    });
  }
  return { tracks, vias, skipped };
}

function findCrossings(tracks, options) {
  const opts = Object.assign({ clearance: 1 }, options);
  const problems = [];
  for (let i = 0; i < tracks.length; i += 1) {
    for (let j = i + 1; j < tracks.length; j += 1) {
      const a = tracks[i];
      const b = tracks[j];
      if (a.layer !== b.layer || a.net === b.net) continue;
      const aHorizontal = a.y1 === a.y2;
      const bHorizontal = b.y1 === b.y2;
      if (aHorizontal === bHorizontal) {
        if (aHorizontal && a.y1 === b.y1) {
          const overlap = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
          if (overlap > 0) problems.push({ type: 'OVERLAP', nets: [a.net, b.net], layer: a.layer, y: a.y1 });
        }
        if (!aHorizontal && a.x1 === b.x1) {
          const overlap = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
          if (overlap > 0) problems.push({ type: 'OVERLAP', nets: [a.net, b.net], layer: a.layer, x: a.x1 });
        }
        continue;
      }
      const h = aHorizontal ? a : b;
      const v = aHorizontal ? b : a;
      const withinX = v.x1 >= Math.min(h.x1, h.x2) && v.x1 <= Math.max(h.x1, h.x2);
      const withinY = h.y1 >= Math.min(v.y1, v.y2) && h.y1 <= Math.max(v.y1, v.y2);
      if (withinX && withinY) {
        problems.push({ type: 'CROSS', nets: [h.net, v.net], layer: h.layer, at: [v.x1, h.y1] });
      }
    }
  }
  return problems;
}

module.exports = { planRoutes, findCrossings };
