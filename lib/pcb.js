'use strict';
const { SYNC } = require('./sync');

module.exports = function pcbSnippet() {
  return `
${SYNC}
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
const plan = (__CLI__.args && __CLI__.args.plan) || {};
if (!Array.isArray(plan.pcb || []) || (plan.pcb || []).some(p=>!p||typeof p.designator!=='string'||![p.x,p.y].every(Number.isFinite)||(p.rotation!==undefined&&!Number.isFinite(p.rotation))||(p.layer!==undefined&&![1,2].includes(p.layer)))) throw new Error('invalid PCB placement plan');
if (new Set((plan.pcb||[]).map(p=>p.designator)).size !== (plan.pcb||[]).length) throw new Error('duplicate placement designator');
const out = { imported: false, placed: [], failed: [], netlists: {} };
await requireProjectReady();

const pages = await eda.dmt_Schematic.getAllSchematicPagesInfo();
if (!Array.isArray(pages) || !pages.length) throw new Error('no schematic page');
const schs = await eda.dmt_Schematic.getAllSchematicsInfo();
if (!Array.isArray(schs) || schs.length !== 1) throw new Error('exactly one schematic required for PCB import and netlist comparison');
for (const page of pages) await openActive(page.uuid);
await openActive(pages[0].uuid);
await requireSchematicConsistent();
const schFile = await eda.sch_ManufactureData.getNetlistFile('schematic', 'EasyEDA');
out.netlists.schematic = JSON.parse(await schFile.text());

const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
if (!Array.isArray(pcbs) || pcbs.length !== 1) throw new Error('exactly one PCB required');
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
      rotation: stateOf(check, 'Rotation'), layer: stateOf(check, 'Layer')
    };
    const close = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-6;
    const match = close(actual.x, item.x) && close(actual.y, item.y) && (item.rotation === undefined || close(actual.rotation, item.rotation)) && (item.layer === undefined || actual.layer === item.layer);
    out.placed.push({ designator: item.designator, id, wanted: property, actual, match });
    if (!match) out.failed.push({ designator: item.designator, error: 'position readback mismatch', actual });
  } catch (e) {
    out.failed.push({ designator: item.designator, error: String(e && e.message || e) });
  }
}

if (plan.save !== false) {
  try { if (await eda.pcb_Document.save() !== true) throw new Error('pcb save returned false'); }
  catch (e) { out.saveError = String(e && e.message || e); }
}


// Build an independent PCB pin-assignment snapshot; this does not prove routed connectivity.
const pcbComponents = {};
const placedComps = await eda.pcb_PrimitiveComponent.getAll();
out.persistComponents = (placedComps || []).map(c=>({id:stateOf(c,'PrimitiveId'),x:stateOf(c,'X'),y:stateOf(c,'Y'),rotation:stateOf(c,'Rotation'),layer:stateOf(c,'Layer')}));
for (const c of placedComps || []) {
  const ref = stateOf(c, 'Designator');
  const id = stateOf(c, 'PrimitiveId');
  const pinInfoMap = Object.create(null);
  const pads = await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(id);
  for (const p of pads || []) {
    const number = stateOf(p, 'PadNumber');
    if (pinInfoMap[number] && pinInfoMap[number].net !== (stateOf(p, 'Net') || '')) throw new Error('duplicate pad number has conflicting nets: ' + ref + '.' + number);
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
