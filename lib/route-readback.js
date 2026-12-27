'use strict';

// Allows the editor to split/merge collinear lines. Compare geometric coverage
// in both directions, including net/layer/width, rather than counts or IDs.
function compareRouteGeometry(expected, actual, tolerance = 1e-6) {
  const errors = [];
  function covered(t, candidates) {
    const dx=t.x2-t.x1, dy=t.y2-t.y1, length=Math.hypot(dx,dy);
    if (!Number.isFinite(length) || length <= tolerance) return false;
    const intervals=[];
    for (const c of candidates) {
      if (c.net!==t.net || c.layer!==t.layer || !Number.isFinite(c.width) || Math.abs(c.width-t.width)>tolerance) continue;
      if (![c.x1,c.y1,c.x2,c.y2].every(Number.isFinite)) continue;
      const cross=(x,y)=>Math.abs((x-t.x1)*dy-(y-t.y1)*dx)/length;
      if (cross(c.x1,c.y1)>tolerance || cross(c.x2,c.y2)>tolerance) continue;
      const project=(x,y)=>((x-t.x1)*dx+(y-t.y1)*dy)/length;
      const ends=[project(c.x1,c.y1),project(c.x2,c.y2)].sort((a,b)=>a-b);
      intervals.push(ends);
    }
    intervals.sort((a,b)=>a[0]-b[0]);
    let end=0;
    for (const [a,b] of intervals) { if(a>end+tolerance) break; end=Math.max(end,b); }
    return end>=length-tolerance;
  }
  for (const t of expected) if(!covered(t,actual)) errors.push({type:'MISSING_ROUTE_GEOMETRY',track:t});
  for (const t of actual) if(!covered(t,expected)) errors.push({type:'UNEXPECTED_ROUTE_GEOMETRY',track:t});
  return errors;
}
module.exports={compareRouteGeometry};
