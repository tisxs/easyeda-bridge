'use strict';

// No editor dependencies: the same checks run in Node and before editor writes.
function checkPcbRules(tracks, vias, plan = {}) {
  const errors = [], warnings = [];
  if (!Array.isArray(tracks) || !Array.isArray(vias) || !plan || typeof plan!=='object' || Array.isArray(plan)) return {errors:[{type:'INVALID_PCB_PLAN'}],warnings};
  for (const field of ['rules','netRules']) if (plan[field] !== undefined && (!plan[field] || typeof plan[field]!=='object' || Array.isArray(plan[field]))) return {errors:[{type:'INVALID_RULES',field}],warnings};
  const finite = Number.isFinite;
  const rules = plan.rules || {};
  const clearance = plan.clearance ?? rules.clearance ?? 6;
  for (const [key, value] of Object.entries(rules)) {
    if (!['minWidth', 'clearance', 'minViaHole', 'minAnnularRing', 'edgeClearance'].includes(key) || !finite(value) || value < 0) {
      errors.push({ type: 'INVALID_RULE', key });
    }
  }
  if (plan.units !== undefined && plan.units !== 'mil') errors.push({ type: 'UNSUPPORTED_UNITS', expected: 'mil' });
  if (!finite(clearance) || clearance < 0) errors.push({ type: 'INVALID_CLEARANCE' });
  const hole = plan.viaHole ?? 12, diameter = plan.viaDiameter ?? 24;
  if (![hole, diameter].every(finite) || hole <= 0 || diameter <= hole) errors.push({ type: 'INVALID_VIA_SIZE' });
  if (hole < (rules.minViaHole ?? 0)) errors.push({ type: 'VIA_HOLE_TOO_SMALL', actual: hole });
  if ((diameter - hole) / 2 < (rules.minAnnularRing ?? 0)) errors.push({ type: 'ANNULAR_RING_TOO_SMALL' });
  const rectValid = r => r && [r.minX, r.maxX, r.minY, r.maxY].every(finite) && r.minX < r.maxX && r.minY < r.maxY;
  if (plan.board && !rectValid(plan.board)) errors.push({ type: 'INVALID_BOARD_RECT' });
  if (!Array.isArray(plan.keepouts ?? [])) errors.push({ type: 'INVALID_KEEPOUTS' });
  const keepouts = Array.isArray(plan.keepouts) ? plan.keepouts : [];
  for (const r of keepouts) if (!rectValid(r) || (r.layers && (!Array.isArray(r.layers) || !r.layers.every(Number.isInteger)))) errors.push({ type: 'INVALID_KEEPOUT' });
  if (errors.length) return { errors, warnings };
  const pointDistance = (p, t) => {
    const dx = t.x2 - t.x1, dy = t.y2 - t.y1;
    const k = Math.max(0, Math.min(1, ((p.x - t.x1) * dx + (p.y - t.y1) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - t.x1 - k * dx, p.y - t.y1 - k * dy);
  };
  const intersects = (t, r, margin) => {
    let low = 0, high = 1;
    for (const [start, delta, min, max] of [[t.x1, t.x2-t.x1, r.minX-margin, r.maxX+margin], [t.y1, t.y2-t.y1, r.minY-margin, r.maxY+margin]]) {
      if (Math.abs(delta) < 1e-9) { if (start < min || start > max) return false; }
      else { const a=(min-start)/delta, b=(max-start)/delta; low=Math.max(low,Math.min(a,b)); high=Math.min(high,Math.max(a,b)); }
    }
    return low <= high;
  };
  const edge = (x, y) => Math.min(x-plan.board.minX, plan.board.maxX-x, y-plan.board.minY, plan.board.maxY-y);
  const nets = new Map();
  for (const [i, t] of tracks.entries()) {
    if (!t || ![t.x1,t.y1,t.x2,t.y2,t.width,t.layer].every(finite) || t.width <= 0 || !t.net) { errors.push({ type: 'INVALID_TRACK', track: i }); continue; }
    if (!Number.isInteger(t.layer) || ![1,2,...Array.from({length:30},(_,j)=>15+j)].includes(t.layer)) errors.push({type:'NON_COPPER_LAYER',track:i});
    const rule = Object.hasOwn(plan.netRules || {}, t.net) ? plan.netRules[t.net] : {};
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) { errors.push({type:'INVALID_NET_RULE',net:t.net}); continue; }
    if (rule.minWidth !== undefined && (!finite(rule.minWidth) || rule.minWidth <= 0)) errors.push({type:'INVALID_NET_WIDTH',net:t.net});
    if (t.width < Math.max(rules.minWidth ?? 0, rule.minWidth ?? 0)) errors.push({type:'TRACK_TOO_NARROW',track:i,net:t.net});
    if (rule.layers && (!Array.isArray(rule.layers) || !rule.layers.includes(t.layer))) errors.push({type:'NET_LAYER',track:i,net:t.net});
    const stats = nets.get(t.net) || { length:0, vias:0 };
    stats.length += Math.hypot(t.x2-t.x1,t.y2-t.y1); nets.set(t.net,stats);
    if (plan.board && Math.min(edge(t.x1,t.y1),edge(t.x2,t.y2))-t.width/2 < (rules.edgeClearance ?? 0)-1e-6) errors.push({type:'BOARD_EDGE',track:i});
    for (const r of keepouts) if ((!r.layers || r.layers.includes(t.layer)) && intersects(t,r,t.width/2+clearance)) errors.push({type:'KEEPOUT',track:i,name:r.name});
  }
  for (const [i,v] of vias.entries()) {
    if (!v || ![v.x,v.y].every(finite) || !v.net) { errors.push({type:'INVALID_VIA',via:i}); continue; }
    const stats=nets.get(v.net)||{length:0,vias:0}; stats.vias++; nets.set(v.net,stats);
    if (plan.board && edge(v.x,v.y)-diameter/2 < (rules.edgeClearance ?? 0)-1e-6) errors.push({type:'BOARD_EDGE',via:i});
    for (const r of keepouts) if (intersects({x1:v.x,y1:v.y,x2:v.x,y2:v.y},r,diameter/2+clearance)) errors.push({type:'KEEPOUT',via:i,name:r.name});
    for (const [j,t] of tracks.entries()) if (t && t.net !== v.net && pointDistance(v,t) < diameter/2+t.width/2+clearance-1e-6) errors.push({type:'VIA_TRACK_CLEARANCE',via:i,track:j});
    for (let j=0;j<i;j++) if (vias[j] && vias[j].net !== v.net && Math.hypot(v.x-vias[j].x,v.y-vias[j].y) < diameter+clearance-1e-6) errors.push({type:'VIA_VIA_CLEARANCE',vias:[j,i]});
  }
  for (const [net,stats] of nets) {
    const r=Object.hasOwn(plan.netRules || {},net) ? plan.netRules[net] : {};
    if (!r || typeof r !== 'object') continue;
    for (const [key,actual] of [['maxLength',stats.length],['maxVias',stats.vias]]) {
      if (r[key] !== undefined && (!finite(r[key]) || r[key]<0 || (key==='maxVias' && !Number.isInteger(r[key])))) errors.push({type:'INVALID_NET_LIMIT',net,key});
      else if (r[key] !== undefined && actual>r[key]+1e-6) errors.push({type:'NET_LIMIT',net,key,actual,limit:r[key]});
    }
  }
  if (!plan.board) warnings.push({type:'BOARD_EDGE_NOT_CHECKED'});
  const unclassified=[...nets.keys()].filter(net=>!Object.hasOwn(plan.netRules || {},net) || !plan.netRules[net]?.kind);
  if (unclassified.length) warnings.push({type:'NET_CLASSIFICATION_REQUIRED_FOR_ENGINEERING_REVIEW',nets:unclassified});
  warnings.push({type:'EDITOR_DRC_REQUIRED', message:'Pads, pours, obstacles, return paths and manufacturing constraints need editor DRC and review.'});
  return { errors, warnings, nets: Object.fromEntries(nets) };
}

module.exports = { checkPcbRules };
