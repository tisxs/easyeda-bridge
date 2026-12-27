'use strict';

// Self-contained so the same preflight can run inside the editor before writes.
function validateRouteStyle(tracks, vias = []) {
  const errors = [];
  const eps = 1e-6;
  const valid = [];
  const equal = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= eps;
  const pointOn = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    return Math.abs(dx * (p[1] - a[1]) - dy * (p[0] - a[0])) <= eps * length &&
      (p[0] - a[0]) * dx + (p[1] - a[1]) * dy >= -eps &&
      (p[0] - b[0]) * dx + (p[1] - b[1]) * dy <= eps;
  };
  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i];
    if (!t || ![t.x1, t.y1, t.x2, t.y2, t.width, t.layer].every(Number.isFinite) || t.width <= 0 || !t.net) {
      errors.push({ type: 'INVALID_TRACK', track: i }); continue;
    }
    const dx = Math.abs(t.x2 - t.x1), dy = Math.abs(t.y2 - t.y1);
    if (Math.hypot(dx, dy) <= eps) { errors.push({ type: 'ZERO_LENGTH', track: i }); continue; }
    if (!(dx <= eps || dy <= eps || Math.abs(dx - dy) <= eps)) errors.push({ type: 'NON_45_DEGREE', track: i });
    valid.push({ t, i, a: [t.x1, t.y1], b: [t.x2, t.y2] });
  }
  for (let i = 0; i < valid.length; i++) for (let j = i + 1; j < valid.length; j++) {
    const a = valid[i], b = valid[j];
    if (a.t.net !== b.t.net) continue;
    const points = [a.a, a.b, b.a, b.b].filter((p, k, all) => all.findIndex(q => equal(p, q)) === k);
    const dx = a.b[0]-a.a[0], dy = a.b[1]-a.a[1], ex = b.b[0]-b.a[0], ey = b.b[1]-b.a[1];
    const determinant = dx*ey-dy*ex;
    if (Math.abs(determinant) > eps) {
      const k = ((b.a[0]-a.a[0])*ey-(b.a[1]-a.a[1])*ex)/determinant;
      const p = [a.a[0]+k*dx,a.a[1]+k*dy];
      if (pointOn(p,a.a,a.b) && pointOn(p,b.a,b.b) && !points.some(q=>equal(p,q))) points.push(p);
    }
    for (const p of points) {
      if (!pointOn(p, a.a, a.b) || !pointOn(p, b.a, b.b)) continue;
      // A via does not hide a right-angle change of direction between layers.
      if (a.t.layer !== b.t.layer && !vias.some(v => v.net === a.t.net && equal(p, [v.x, v.y]))) continue;
      const raysA = [a.a, a.b].filter(q => !equal(q, p));
      const raysB = [b.a, b.b].filter(q => !equal(q, p));
      for (const q of raysA) for (const r of raysB) {
        const u = [q[0] - p[0], q[1] - p[1]], v = [r[0] - p[0], r[1] - p[1]];
        const cosine = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v));
        // Straight continuation = 180°, chamfer junction = 135°. <=90° is forbidden.
        if (cosine >= -eps) {
          errors.push({ type: 'RIGHT_OR_ACUTE_CORNER', tracks: [a.i, b.i], at: p,
            angle: Math.acos(Math.max(-1, Math.min(1, cosine))) * 180 / Math.PI });
        }
      }
    }
  }
  return errors;
}

module.exports = { validateRouteStyle };
