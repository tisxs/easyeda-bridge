'use strict';
function rectOf(outline) {
  const p = outline?.polygon || outline;
  if (!Array.isArray(p) || p[0] !== 'R' || !p.slice(1,5).every(Number.isFinite) || p.length < 5 ||
      p[3] === 0 || p[4] === 0 || p.slice(5).some(v => v !== 0)) throw new Error('only one axis-aligned, unrounded rectangular outline is supported');
  const [,x,y,width,height] = p;
  return { minX:Math.min(x,x+width), maxX:Math.max(x,x+width), minY:Math.min(y-height,y), maxY:Math.max(y-height,y) };
}
function edgeCheck(rect, geometry, limit) {
  if (!Number.isFinite(limit) || limit < 0) throw new Error('edge limit must be finite and nonnegative');
  const items=[], unknown=[];
  const distance=(x,y,rx=0,ry=rx)=>Math.min(x-rect.minX-rx,rect.maxX-x-rx,y-rect.minY-ry,rect.maxY-y-ry);
  for (const l of geometry.lines || []) {
    if (![l.x1,l.y1,l.x2,l.y2,l.width].every(Number.isFinite) || l.width<=0) { unknown.push({kind:'track',item:l}); continue; }
    items.push({kind:'track',net:l.net,distance:Math.min(distance(l.x1,l.y1,l.width/2),distance(l.x2,l.y2,l.width/2))});
  }
  for (const v of geometry.vias || []) {
    if (![v.x,v.y,v.diameter].every(Number.isFinite) || v.diameter<=0) { unknown.push({kind:'via',item:v}); continue; }
    items.push({kind:'via',net:v.net,distance:distance(v.x,v.y,v.diameter/2)});
  }
  for (const p of geometry.pads || []) {
    const shape=p.shape;
    if (![p.x,p.y,p.rotation].every(Number.isFinite) || !Array.isArray(shape) || !['RECT','ELLIPSE','OVAL'].includes(shape[0]) ||
        !shape.slice(1,3).every(n=>Number.isFinite(n)&&n>0) || shape.length<3) { unknown.push({kind:'pad',ref:p.ref,pad:p.pad}); continue; }
    const a=p.rotation*Math.PI/180, w=shape[1]/2,h=shape[2]/2;
    // Conservative rotated bounding box (ellipse can use its exact extent).
    const rx=shape[0]==='ELLIPSE' ? Math.hypot(w*Math.cos(a),h*Math.sin(a)) : Math.abs(w*Math.cos(a))+Math.abs(h*Math.sin(a));
    const ry=shape[0]==='ELLIPSE' ? Math.hypot(w*Math.sin(a),h*Math.cos(a)) : Math.abs(w*Math.sin(a))+Math.abs(h*Math.cos(a));
    items.push({kind:'pad',ref:p.ref,pad:p.pad,net:p.net,distance:distance(p.x,p.y,rx,ry)});
  }
  items.sort((a,b)=>a.distance-b.distance);
  const violations=items.filter(i=>i.distance<limit-1e-6);
  return {passed:!unknown.length&&!violations.length,boardRect:rect,limit,minimum:items[0]||null,violations,unknown,checked:items.length};
}
module.exports={rectOf,edgeCheck};
