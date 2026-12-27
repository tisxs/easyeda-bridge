'use strict';
const { rectOf } = require('./board-edge');

module.exports = function pourSnippet() {
  return `
function stateOf(o, k) {
  try { const f = o && o['getState_' + k]; return typeof f === 'function' ? f.call(o) : undefined; }
  catch (e) { return undefined; }
}
const plan = (__CLI__.args && __CLI__.args.plan) || {};
if (!plan.checkOnly) {
  if (!plan.rect || !['x','y','width','height'].every(k => Number.isFinite(plan.rect[k])) || plan.rect.width<=0 || plan.rect.height<=0) throw new Error('finite positive pour rectangle required');
  if (typeof plan.net !== 'string' || !plan.net.trim()) throw new Error('explicit pour net required');
  if (!Array.isArray(plan.layers) || !plan.layers.length || plan.layers.some(l => ![1,2].includes(l)) || new Set(plan.layers).size !== plan.layers.length) throw new Error('unique top/bottom pour layers required');
  if (plan.lineWidth !== undefined && (!Number.isFinite(plan.lineWidth) || plan.lineWidth<=0)) throw new Error('positive pour lineWidth required');
}
const out = { pours: [], failed: [], geometry: { lines: [], vias: [], pads: [] } };
const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
if (!Array.isArray(pcbs) || pcbs.length !== 1) throw new Error('exactly one PCB required');
const tab = await eda.dmt_EditorControl.openDocument(pcbs[0].uuid);
if (!(await eda.dmt_EditorControl.activateDocument(tab))) throw new Error('activate failed');
if (!(await eda.dmt_EditorControl.waitForDocumentReady(tab, 60000))) throw new Error('PCB not ready');

const polys = await eda.pcb_PrimitivePolyline.getAll();
const outlines = (polys || []).filter((p) => stateOf(p, 'Layer') === 11);
if (outlines.length !== 1) throw new Error('exactly one rectangular board outline required');
const outline = outlines[0];
if (!outline) throw new Error('no board outline on layer 11');
const polygonValue = stateOf(outline, 'Polygon');
out.outline = polygonValue && typeof polygonValue.getSource === 'function' ? polygonValue.getSource() :
  typeof polygonValue === 'string' ? JSON.parse(polygonValue) : polygonValue;
const board = (${rectOf.toString()})(out.outline);
if (!plan.checkOnly) {
  const r=plan.rect;
  const margin=plan.edgeClearance ?? 10;
  if (!Number.isFinite(margin) || margin<0 || r.x<board.minX+margin || r.x+r.width>board.maxX-margin || r.y>board.maxY-margin || r.y-r.height<board.minY+margin) throw new Error('pour rectangle violates board edge clearance');
  const previous = await eda.pcb_PrimitivePour.getAll();
  if (!Array.isArray(previous) || previous.length) throw new Error('existing pours require explicit editor review; refusing duplicate pours');
}

for (const l of await eda.pcb_PrimitiveLine.getAll() || []) {
  if (![1,2,...Array.from({length:30},(_,i)=>15+i)].includes(stateOf(l, 'Layer'))) continue;
  out.geometry.lines.push({
    net: stateOf(l, 'Net'), layer: stateOf(l, 'Layer'),
    x1: stateOf(l, 'StartX'), y1: stateOf(l, 'StartY'),
    x2: stateOf(l, 'EndX'), y2: stateOf(l, 'EndY'), width: stateOf(l, 'LineWidth')
  });
}
for (const v of await eda.pcb_PrimitiveVia.getAll() || []) {
  out.geometry.vias.push({ net: stateOf(v, 'Net'), x: stateOf(v, 'X'), y: stateOf(v, 'Y'), diameter: stateOf(v, 'Diameter'), hole: stateOf(v, 'HoleDiameter') });
}
for (const c of await eda.pcb_PrimitiveComponent.getAll() || []) {
  const ref = stateOf(c, 'Designator');
  const pads = await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(stateOf(c, 'PrimitiveId'));
  for (const p of pads || []) {
    out.geometry.pads.push({ ref, pad: stateOf(p, 'PadNumber'), net: stateOf(p, 'Net'), x: stateOf(p, 'X'), y: stateOf(p, 'Y'), shape: stateOf(p, 'Pad'), rotation: stateOf(p, 'Rotation') });
  }
}
for (const p of await eda.pcb_PrimitivePad.getAll() || []) {
  out.geometry.pads.push({ ref: 'standalone', pad: stateOf(p, 'PadNumber'), net: stateOf(p, 'Net'), x: stateOf(p, 'X'), y: stateOf(p, 'Y'), shape: stateOf(p, 'Pad'), rotation: stateOf(p, 'Rotation') });
}

if (!plan.checkOnly) {
  const rect = plan.rect;
  for (const layer of plan.layers || [1, 2]) {
    try {
      const polygon = eda.pcb_MathPolygon.createPolygon(['R', rect.x, rect.y, rect.width, rect.height, 0, 0]);
      const pour = await eda.pcb_PrimitivePour.create(
        plan.net || 'GND', layer, polygon, 'solid', false,
        (plan.net || 'GND') + '_L' + layer, 0, plan.lineWidth || 10, false
      );
      const id = stateOf(pour, 'PrimitiveId');
      const entry = { layer, id, net: stateOf(pour, 'Net'), rebuilt: false, filled: null };
      try {
        await pour.rebuildCopperRegion();
        entry.rebuilt = true;
      } catch (e) { entry.rebuildError = String(e && e.message || e); }
      try {
        const region = await pour.getCopperRegion();
        const fills = region && typeof region.getState_PourFills === 'function' ? region.getState_PourFills() : undefined;
        entry.filled = Array.isArray(fills) ? fills.length > 0 : null;
        entry.fillCount = Array.isArray(fills) ? fills.length : null;
        entry.regionType = typeof region;
      } catch (e) { entry.regionError = String(e && e.message || e); }
      out.pours.push(entry);
    } catch (e) {
      out.failed.push({ layer, error: String(e && e.message || e) });
    }
  }
  try { if (await eda.pcb_Document.save() !== true) throw new Error('pcb save returned false'); } catch (e) { out.saveError = String(e && e.message || e); }
}
return { ok: out.failed.length === 0 && !out.saveError && out.pours.every(p=>p.rebuilt && p.filled === true),
  persistence: {verified:false,reason:'POUR/POURED disk geometry has not been compared'}, ...out };
`;
};
