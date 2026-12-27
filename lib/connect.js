'use strict';
const { SYNC } = require('./sync');
const { pinEscape } = require('./pin-escape');

// Runs inside the editor command space. Requires a VISIBLE session: locating a
// component by designator uses the canvas API, which headless sessions cannot
// serve in this build.
module.exports = function connectSnippet() {
  return `
${SYNC}
async function waitReady() {
  await requireProjectReady();
}
async function pagesOf() {
  await waitReady();
  let pages = await eda.dmt_Schematic.getAllSchematicPagesInfo();
  for (let i = 0; i < 40 && (!Array.isArray(pages) || !pages.length); i += 1) {
    await new Promise((r) => setTimeout(r, 750));
    pages = await eda.dmt_Schematic.getAllSchematicPagesInfo();
  }
  if (!Array.isArray(pages) || !pages.length) throw new Error('no schematic page');
  return pages;
}
async function schsOf() {
  await waitReady();
  let schs = await eda.dmt_Schematic.getAllSchematicsInfo();
  for (let i = 0; i < 40 && (!Array.isArray(schs) || !schs.length); i += 1) {
    await new Promise((r) => setTimeout(r, 750));
    schs = await eda.dmt_Schematic.getAllSchematicsInfo();
  }
  if (!Array.isArray(schs) || !schs.length) throw new Error('no schematic');
  return schs;
}
function stateOf(obj, key) {
  try {
    const fn = obj && obj['getState_' + key];
    return typeof fn === 'function' ? fn.call(obj) : undefined;
  } catch (e) { return undefined; }
}
function unwrap(r, what) {
  if (!r || r.ok !== true) {
    throw new Error(what + ' failed: ' + JSON.stringify((r && r.error) || r));
  }
  return r.value === undefined ? r : r.value;
}

const plan = (__CLI__.args && __CLI__.args.plan) || {};
const designator = plan.designator;
if (!designator) throw new Error('plan.designator is required');
const stub = typeof plan.stub === 'number' ? plan.stub : 40;
if (!Number.isFinite(stub) || stub<=0) throw new Error('stub must be positive and finite (10 mil units)');
if (plan.cleanup && (!Array.isArray(plan.cleanupIds) || !plan.cleanupIds.length || plan.cleanupIds.some(id=>typeof id!=='string'||!id))) throw new Error('cleanup requires explicit cleanupIds; whole-page wire deletion is not supported');
const out = { designator, removed: [], connected: [], failed: [] };

const pages = await pagesOf();
const schs = await schsOf();
if (!plan.schematicName && schs.length !== 1) throw new Error('explicit schematicName required');
const sch = schs.find((s) => s.name === plan.schematicName) || schs[0];
if (plan.schematicName && sch.name!==plan.schematicName) throw new Error('schematic not found');
const pool=pages.filter(p=>(sch.page||[]).some(q=>q.uuid===p.uuid));
if (!plan.pageName && pool.length!==1) throw new Error('explicit pageName required');
const page = plan.pageName ? pool.find(p=>p.name===plan.pageName) : pool[0];
if(!page) throw new Error('page not found in selected schematic');
const identity = { projectId: sch.parentProjectUuid, schematicName: sch.name, pageName: page.name };

const tab = await eda.dmt_EditorControl.openDocument(page.uuid);
if (!tab) throw new Error('openDocument failed');
if (await eda.dmt_EditorControl.activateDocument(tab)!==true) throw new Error('activateDocument failed');
if (!(await eda.dmt_EditorControl.waitForDocumentReady(tab, 60000))) {
  throw new Error('document not ready; a visible editor session is required');
}

const comps = await eda.sch_PrimitiveComponent.getAll();
const target = (comps || []).find((c) => stateOf(c, 'Designator') === designator);
if (!target) throw new Error('component not found: ' + designator);
const primitiveId = stateOf(target, 'PrimitiveId');
out.primitiveId = primitiveId;

// Remove leftovers from earlier placeholder runs before reconnecting.
if (plan.cleanup) {
  const wires = await eda.sch_PrimitiveWire.getAll();
  const known = new Set([...(comps||[]),...(wires||[])].map(p=>stateOf(p,'PrimitiveId')));
  if(plan.cleanupIds.includes(primitiveId) || plan.cleanupIds.some(id=>!known.has(id))) throw new Error('cleanupIds contain the target component or unknown primitives');
  for (const c of comps || []) {
    const name = stateOf(c, 'Name');
    const id = stateOf(c, 'PrimitiveId');
    if (id && id !== primitiveId && plan.cleanupIds.includes(id)) {
      unwrap(await eda.sch_SourcePrimitiveComponent.removeNetFlag({ ...identity, primitiveId: id }), 'removeNetFlag');
      out.removed.push({ kind: 'netFlag', id, name });
    }
  }
  for (const w of wires || []) {
    const id = stateOf(w, 'PrimitiveId');
    if (!id || !plan.cleanupIds.includes(id)) continue;
    unwrap(await eda.sch_SourcePrimitiveWire.remove({ ...identity, primitiveId: id }), 'removeWire');
    out.removed.push({ kind: 'wire', id });
  }
  await requireSchematicConsistent();
}

const geometry = unwrap(
  await eda.sch_SourcePin.getGeometry({ ...identity, primitiveId }),
  'getGeometry'
);
if (!Array.isArray(geometry) || !geometry.length) throw new Error('no pin geometry');

for (const pin of geometry) {
  const wanted = !Array.isArray(plan.pins) || !plan.pins.length || plan.pins.includes(pin.pinNumber);
  if (!wanted) continue;
  const net = (plan.netMap && plan.netMap[pin.pinNumber]) || pin.pinName || ('N_' + pin.pinNumber);
  const [endX,endY] = (${pinEscape.toString()})(pin,stub);
  try {
    const wireResult = unwrap(await eda.sch_SourcePrimitiveWire.add({
      ...identity,
      line: [[pin.x, pin.y], [endX, endY]]
    }), 'addWire');
    const labelResult = unwrap(await eda.sch_SourcePrimitiveAttribute.addNetLabel({
      ...identity,
      net,
      x: endX,
      y: endY,
      rotation: pin.side === 'left' ? 180 : 0
    }), 'addNetLabel');
    out.connected.push({
      pin: pin.pinNumber,
      name: pin.pinName,
      net,
      from: [pin.x, pin.y],
      to: [endX, endY],
      wireId: wireResult.primitiveId || null,
      labelId: labelResult.primitiveId || null
    });
  } catch (e) {
    out.failed.push({ pin: pin.pinNumber, net, error: String(e && e.message || e) });
  }
}

await requireSchematicConsistent();
try { if (await eda.sch_Document.save() !== true) throw new Error('schematic save returned false'); } catch (e) { out.saveError = String(e && e.message || e); }
await requirePersisted(identity.projectId);
await requireSchematicConsistent();
return { ok: out.failed.length === 0 && !out.saveError && !out.persistError, ...out };
`;
};
