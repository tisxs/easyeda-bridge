'use strict';

module.exports = function routeWriteSnippet() {
  return `
const plan = (__CLI__.args && __CLI__.args.plan) || {};
const out = { tracks: [], vias: [], failed: [] };
for (const t of plan.tracks || []) {
  try {
    const line = await eda.pcb_PrimitiveLine.create(t.net, t.layer, t.x1, t.y1, t.x2, t.y2, t.width, false);
    out.tracks.push({ net: t.net, layer: t.layer, id: line.getState_PrimitiveId() });
  } catch (e) {
    out.failed.push({ kind: 'track', net: t.net, error: String(e && e.message || e) });
  }
}
for (const v of plan.vias || []) {
  try {
    const via = await eda.pcb_PrimitiveVia.create(v.net, v.x, v.y, plan.viaHole || 12, plan.viaDiameter || 24);
    out.vias.push({ net: v.net, id: via.getState_PrimitiveId() });
  } catch (e) {
    out.failed.push({ kind: 'via', net: v.net, error: String(e && e.message || e) });
  }
}
try { await eda.pcb_Document.save(); } catch (e) { out.saveError = String(e && e.message || e); }
await new Promise((r) => setTimeout(r, 1500));
return { ok: out.failed.length === 0, ...out };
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
if (!pcbs || !pcbs.length) throw new Error('no PCB');
const tab = await eda.dmt_EditorControl.openDocument(pcbs[0].uuid);
if (!(await eda.dmt_EditorControl.activateDocument(tab))) throw new Error('activate failed');
if (!(await eda.dmt_EditorControl.waitForDocumentReady(tab, 60000))) throw new Error('PCB not ready');

for (const item of plan.layout || []) {
  const comps = await eda.pcb_PrimitiveComponent.getAll();
  const target = (comps || []).find((c) => stateOf(c, 'Designator') === item.designator);
  if (!target) { out.layout.push({ designator: item.designator, error: 'not found' }); continue; }
  const id = stateOf(target, 'PrimitiveId');
  await eda.pcb_PrimitiveComponent.modify(id, { x: item.x, y: item.y, rotation: item.rotation || 0 });
  const back = await eda.pcb_PrimitiveComponent.get(id);
  out.layout.push({ designator: item.designator, x: stateOf(back, 'X'), y: stateOf(back, 'Y') });
}

const comps = await eda.pcb_PrimitiveComponent.getAll();
for (const c of comps || []) {
  const ref = stateOf(c, 'Designator');
  const id = stateOf(c, 'PrimitiveId');
  const pads = await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(id);
  for (const p of pads || []) {
    out.pads.push({
      ref,
      pad: stateOf(p, 'PadNumber'),
      net: stateOf(p, 'Net') || '',
      x: Math.round(stateOf(p, 'X') * 1000) / 1000,
      y: Math.round(stateOf(p, 'Y') * 1000) / 1000,
      layer: stateOf(p, 'Layer')
    });
  }
}
return out;
`;
};
