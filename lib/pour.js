'use strict';

module.exports = function pourSnippet() {
  return `
function stateOf(o, k) {
  try { const f = o && o['getState_' + k]; return typeof f === 'function' ? f.call(o) : undefined; }
  catch (e) { return undefined; }
}
const plan = (__CLI__.args && __CLI__.args.plan) || {};
const out = { pours: [], failed: [], geometry: { lines: [], vias: [], pads: [] } };
const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
const tab = await eda.dmt_EditorControl.openDocument(pcbs[0].uuid);
if (!(await eda.dmt_EditorControl.activateDocument(tab))) throw new Error('activate failed');
if (!(await eda.dmt_EditorControl.waitForDocumentReady(tab, 60000))) throw new Error('PCB not ready');

const polys = await eda.pcb_PrimitivePolyline.getAll();
const outline = (polys || []).find((p) => stateOf(p, 'Layer') === 11);
if (!outline) throw new Error('no board outline on layer 11');
const polygonValue = stateOf(outline, 'Polygon');
out.outline = typeof polygonValue === 'string' ? JSON.parse(polygonValue) : polygonValue;

for (const l of await eda.pcb_PrimitiveLine.getAll() || []) {
  if (stateOf(l, 'Layer') === 11) continue;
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
    out.geometry.pads.push({ ref, pad: stateOf(p, 'PadNumber'), net: stateOf(p, 'Net'), x: stateOf(p, 'X'), y: stateOf(p, 'Y') });
  }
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
        entry.filled = region === null || region === undefined ? null : true;
        entry.regionType = typeof region;
      } catch (e) { entry.regionError = String(e && e.message || e); }
      out.pours.push(entry);
    } catch (e) {
      out.failed.push({ layer, error: String(e && e.message || e) });
    }
  }
  try { await eda.pcb_Document.save(); } catch (e) { out.saveError = String(e && e.message || e); }
  await new Promise((r) => setTimeout(r, 1500));
}
return { ok: out.failed.length === 0, ...out };
`;
};
