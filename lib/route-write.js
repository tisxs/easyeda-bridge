'use strict';
const { validateRouteStyle } = require('./route-style');
const { findCrossings } = require('./route');
const { checkPcbRules } = require('./pcb-rules');
const { compareRouteGeometry } = require('./route-readback');
const { differentialNets } = require('./differential');

module.exports = function routeWriteSnippet() {
  return `
const plan = (__CLI__.args && __CLI__.args.plan) || {};
if (!Array.isArray(plan.tracks) || !plan.tracks.length || !Array.isArray(plan.vias || [])) throw new Error('nonempty route tracks and an array of vias are required');
const styleErrors = (${validateRouteStyle.toString()})(plan.tracks || [], plan.vias || []);
const crossings = (${findCrossings.toString()})(plan.tracks || [], plan);
const rules = (${checkPcbRules.toString()})(plan.tracks || [], plan.vias || [], plan);
if (styleErrors.length || crossings.length || rules.errors.length) throw new Error('PCB routing preflight failed: ' + JSON.stringify({styleErrors,crossings,rules}));
const oldLines = await eda.pcb_PrimitiveLine.getAll();
const oldVias = await eda.pcb_PrimitiveVia.getAll();
const oldPours = await eda.pcb_PrimitivePour.getAll();
if (!Array.isArray(oldLines) || !Array.isArray(oldVias) || !Array.isArray(oldPours)) throw new Error('existing copper could not be inspected');
if (oldLines.some(l => [1,2,...Array.from({length:30},(_,i)=>15+i)].includes(l.getState_Layer())) || oldVias.length || oldPours.length) throw new Error('channel routing requires an unrouted PCB without copper pours; existing copper needs obstacle-aware routing');
const out = { tracks: [], vias: [], failed: [] };
const pairedNets = (${differentialNets.toString()})(await eda.pcb_Drc.getAllDifferentialPairs());
if (plan.tracks.some(t=>pairedNets.includes(t.net))) throw new Error('defined differential pair requires a dedicated route; ordinary channel routing refused');
const extraCopper = [...await eda.pcb_PrimitiveArc.getAll(), ...await eda.pcb_PrimitivePolyline.getAll()];
if (extraCopper.some(p=>[1,2,...Array.from({length:30},(_,i)=>15+i)].includes(p.getState_Layer()))) throw new Error('existing arc/polyline copper requires obstacle-aware routing');
for (const t of plan.tracks || []) {
  try {
    const line = await eda.pcb_PrimitiveLine.create(t.net, t.layer, t.x1, t.y1, t.x2, t.y2, t.width, false);
    out.tracks.push({ net: t.net, layer: t.layer, id: line.getState_PrimitiveId() });
  } catch (e) {
    out.failed.push({ kind: 'track', net: t.net, error: String(e && e.message || e) });
    break;
  }
}
for (const v of plan.vias || []) {
  if (out.failed.length) break;
  try {
    const via = await eda.pcb_PrimitiveVia.create(v.net, v.x, v.y, plan.viaHole || 12, plan.viaDiameter || 24);
    out.vias.push({ net: v.net, id: via.getState_PrimitiveId() });
  } catch (e) {
    out.failed.push({ kind: 'via', net: v.net, error: String(e && e.message || e) });
    break;
  }
}
try { if (await eda.pcb_Document.save() !== true) throw new Error('pcb save returned false'); } catch (e) { out.saveError = String(e && e.message || e); }
out.readback = {tracks:[], vias:[]};
for (const l of await eda.pcb_PrimitiveLine.getAll()) {
  out.readback.tracks.push({id:l.getState_PrimitiveId(), net:l.getState_Net(), layer:l.getState_Layer(), x1:l.getState_StartX(), y1:l.getState_StartY(), x2:l.getState_EndX(), y2:l.getState_EndY(), width:l.getState_LineWidth()});
}
for (const v of await eda.pcb_PrimitiveVia.getAll()) {
  out.readback.vias.push({id:v.getState_PrimitiveId(), net:v.getState_Net(), x:v.getState_X(), y:v.getState_Y(), hole:v.getState_HoleDiameter(), diameter:v.getState_Diameter()});
}
out.readbackErrors = (${compareRouteGeometry.toString()})(plan.tracks, out.readback.tracks);
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-6;
if (out.readback.vias.length !== (plan.vias || []).length) out.readbackErrors.push({type:'VIA_COUNT_MISMATCH'});
for (const v of plan.vias || []) if (!out.readback.vias.some(a=>a.net===v.net&&near(a.x,v.x)&&near(a.y,v.y)&&near(a.hole,plan.viaHole||12)&&near(a.diameter,plan.viaDiameter||24))) out.readbackErrors.push({type:'VIA_READBACK_MISMATCH',via:v});
return { ok: out.failed.length === 0 && !out.saveError && !out.readbackErrors.length, ...out };
`;
};

module.exports.readPadsSnippet = function readPadsSnippet() {
  return `
function stateOf(obj, key) {
  try {
    const fn = obj && obj['getState_' + key];
    return typeof fn === 'function' ? fn.call(obj) : undefined;
  } catch (e) { return undefined; }
}
const plan = (__CLI__.args && __CLI__.args.plan) || {};
const out = { layout: [], pads: [], skippedNets: [] };
const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
if (!Array.isArray(pcbs) || pcbs.length !== 1) throw new Error('exactly one PCB required');
const tab = await eda.dmt_EditorControl.openDocument(pcbs[0].uuid);
if (!(await eda.dmt_EditorControl.activateDocument(tab))) throw new Error('activate failed');
if (!(await eda.dmt_EditorControl.waitForDocumentReady(tab, 60000))) throw new Error('PCB not ready');

for (const item of plan.layout || []) {
  const comps = await eda.pcb_PrimitiveComponent.getAll();
  const target = (comps || []).find((c) => stateOf(c, 'Designator') === item.designator);
  if (!target) throw new Error('layout component not found: ' + item.designator);
  const actual = { designator: item.designator, x: stateOf(target, 'X'), y: stateOf(target, 'Y'), rotation: stateOf(target, 'Rotation') };
  const close = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-6;
  if (!close(actual.x, item.x) || !close(actual.y, item.y) ||
      (item.rotation !== undefined && !close(actual.rotation, item.rotation))) {
    throw new Error('layout differs for ' + item.designator + '; apply placement with pcb-place.js before routing');
  }
  out.layout.push(actual);
}

const comps = await eda.pcb_PrimitiveComponent.getAll();
const seenPads = new Set();
for (const c of comps || []) {
  const ref = stateOf(c, 'Designator');
  const id = stateOf(c, 'PrimitiveId');
  const pads = await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(id);
  for (const p of pads || []) {
    seenPads.add(stateOf(p, 'PrimitiveId'));
    out.pads.push({
      ref,
      pad: stateOf(p, 'PadNumber'),
      net: stateOf(p, 'Net') || '',
      x: stateOf(p, 'X'),
      y: stateOf(p, 'Y'),
      layer: stateOf(p, 'Layer')
    });
  }
}
for (const p of await eda.pcb_PrimitivePad.getAll()) {
  const id=stateOf(p,'PrimitiveId');
  if(seenPads.has(id)) continue;
  out.pads.push({ref:'@'+id,pad:stateOf(p,'PadNumber'),net:stateOf(p,'Net')||'',x:stateOf(p,'X'),y:stateOf(p,'Y'),layer:stateOf(p,'Layer')});
}
out.differentialNets = (${differentialNets.toString()})(await eda.pcb_Drc.getAllDifferentialPairs());
if(out.pads.some(p=>(!plan.nets||plan.nets.includes(p.net))&&out.differentialNets.includes(p.net))) throw new Error('defined differential pair requires a dedicated route; ordinary channel routing refused');
return out;
`;
};
