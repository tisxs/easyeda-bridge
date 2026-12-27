'use strict';

module.exports = function pcbSnippet() {
  return `
function stateOf(obj, key) {
  try {
    const fn = obj && obj['getState_' + key];
    return typeof fn === 'function' ? fn.call(obj) : undefined;
  } catch (e) { return undefined; }
}
async function openActive(uuid) {
  const tab = await eda.dmt_EditorControl.openDocument(uuid);
  if (!tab) throw new Error('openDocument failed for ' + uuid);
  if (!(await eda.dmt_EditorControl.activateDocument(tab))) throw new Error('activateDocument failed');
  if (!(await eda.dmt_EditorControl.waitForDocumentReady(tab, 60000))) throw new Error('document not ready');
  return tab;
}
async function guarded(label, promise, ms) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label + ' timed out')), ms || 20000); })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const plan = (__CLI__.args && __CLI__.args.plan) || {};
const out = { imported: false, placed: [], failed: [], netlists: {} };

const pages = await eda.dmt_Schematic.getAllSchematicPagesInfo();
if (!Array.isArray(pages) || !pages.length) throw new Error('no schematic page');
await openActive(pages[0].uuid);
try { await eda.sch_Document.waitForAllDocsConsistent(); } catch (e) { /* older builds */ }
const schFile = await eda.sch_ManufactureData.getNetlistFile('schematic', 'EasyEDA');
out.netlists.schematic = JSON.parse(await schFile.text());

const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
if (!Array.isArray(pcbs) || !pcbs.length) throw new Error('no PCB in project');
await openActive(pcbs[0].uuid);

if (plan.importChanges !== false) {
  out.imported = await eda.pcb_Document.importChanges(undefined, true);
  if (!out.imported) throw new Error('importChanges returned false');
}

const components = await eda.pcb_PrimitiveComponent.getAll();
out.componentCount = (components || []).length;
out.found = (components || []).map((c) => stateOf(c, 'Designator'));

for (const item of plan.pcb || []) {
  const target = (components || []).find((c) => stateOf(c, 'Designator') === item.designator);
  if (!target) {
    out.failed.push({ designator: item.designator, error: 'not found on PCB' });
    continue;
  }
  const id = stateOf(target, 'PrimitiveId');
  try {
    const property = { x: item.x, y: item.y };
    if (item.rotation !== undefined) property.rotation = item.rotation;
    if (item.layer !== undefined) property.layer = item.layer;
    await eda.pcb_PrimitiveComponent.modify(id, property);
    const check = await eda.pcb_PrimitiveComponent.get(id);
    const actual = {
      x: stateOf(check, 'X'),
      y: stateOf(check, 'Y'),
      rotation: stateOf(check, 'Rotation')
    };
    const close = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-6;
    const match = close(actual.x, item.x) && close(actual.y, item.y);
    out.placed.push({ designator: item.designator, id, wanted: property, actual, match });
    if (!match) out.failed.push({ designator: item.designator, error: 'position readback mismatch', actual });
  } catch (e) {
    out.failed.push({ designator: item.designator, error: String(e && e.message || e) });
  }
}

if (plan.save !== false) {
  try { if (await guarded('pcb save', eda.pcb_Document.save(), 20000) !== true) throw new Error('pcb save returned false'); }
  catch (e) { out.saveError = String(e && e.message || e); }
}
await new Promise((r) => setTimeout(r, 1500));

// Build the PCB netlist from real pads. pcb_Net.getNetlist() returned an empty
// string in this build, so pad-level nets are the trustworthy source.
const pcbComponents = {};
const placedComps = await eda.pcb_PrimitiveComponent.getAll();
for (const c of placedComps || []) {
  const ref = stateOf(c, 'Designator');
  const id = stateOf(c, 'PrimitiveId');
  const pinInfoMap = {};
  const pads = await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(id);
  for (const p of pads || []) {
    const number = stateOf(p, 'PadNumber');
    pinInfoMap[number] = {
      name: number,
      number,
      net: stateOf(p, 'Net') || '',
      x: stateOf(p, 'X'),
      y: stateOf(p, 'Y'),
      layer: stateOf(p, 'Layer')
    };
  }
  pcbComponents[id] = { props: { Designator: ref }, pinInfoMap };
}
out.netlists.pcb = { components: pcbComponents };
out.padCount = Object.values(pcbComponents).reduce((n, c) => n + Object.keys(c.pinInfoMap).length, 0);
return { ok: out.failed.length === 0 && !out.saveError, ...out };
`;
};
