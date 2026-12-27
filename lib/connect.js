'use strict';

// Runs inside the editor command space. Requires a VISIBLE session: locating a
// component by designator uses the canvas API, which headless sessions cannot
// serve in this build.
module.exports = function connectSnippet() {
  return `
async function waitReady() {
  try { await eda.dmt_Project.waitForReady(); } catch (e) { /* older builds */ }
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
  if (!r || r.ok === false) {
    throw new Error(what + ' failed: ' + JSON.stringify((r && r.error) || r));
  }
  return r.value === undefined ? r : r.value;
}

const plan = (__CLI__.args && __CLI__.args.plan) || {};
const designator = plan.designator;
if (!designator) throw new Error('plan.designator is required');
const stub = typeof plan.stub === 'number' ? plan.stub : 40;
const out = { designator, removed: [], connected: [], failed: [] };

const pages = await pagesOf();
const schs = await schsOf();
const sch = schs.find((s) => s.name === plan.schematicName) || schs[0];
const page = pages.find((p) => p.name === plan.pageName) || pages[0];
const identity = { projectId: sch.parentProjectUuid, schematicName: sch.name, pageName: page.name };

const tab = await eda.dmt_EditorControl.openDocument(page.uuid);
if (!tab) throw new Error('openDocument failed');
await eda.dmt_EditorControl.activateDocument(tab);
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
  for (const c of comps || []) {
    const name = stateOf(c, 'Name');
    const id = stateOf(c, 'PrimitiveId');
    if (id && id !== primitiveId && (plan.cleanupNames || []).includes(name)) {
      unwrap(await eda.sch_SourcePrimitiveComponent.removeNetFlag({ ...identity, primitiveId: id }), 'removeNetFlag');
      out.removed.push({ kind: 'netFlag', id, name });
    }
  }
  const wires = await eda.sch_PrimitiveWire.getAll();
  for (const w of wires || []) {
    const id = stateOf(w, 'PrimitiveId');
    if (!id) continue;
    unwrap(await eda.sch_SourcePrimitiveWire.remove({ ...identity, primitiveId: id }), 'removeWire');
    out.removed.push({ kind: 'wire', id });
  }
  await new Promise((r) => setTimeout(r, 1000));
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
  const sign = pin.side === 'left' ? -1 : 1;
  const endX = pin.x + sign * stub;
  try {
    const wireResult = unwrap(await eda.sch_SourcePrimitiveWire.add({
      ...identity,
      line: [[pin.x, pin.y], [endX, pin.y]]
    }), 'addWire');
    const labelResult = unwrap(await eda.sch_SourcePrimitiveAttribute.addNetLabel({
      ...identity,
      net,
      x: endX,
      y: pin.y,
      rotation: pin.side === 'left' ? 180 : 0
    }), 'addNetLabel');
    out.connected.push({
      pin: pin.pinNumber,
      name: pin.pinName,
      net,
      from: [pin.x, pin.y],
      to: [endX, pin.y],
      wireId: wireResult.primitiveId || null,
      labelId: labelResult.primitiveId || null
    });
  } catch (e) {
    out.failed.push({ pin: pin.pinNumber, net, error: String(e && e.message || e) });
  }
}

try { if (await eda.sch_Document.save() !== true) throw new Error('schematic save returned false'); } catch (e) { out.saveError = String(e && e.message || e); }
try {
  if (eda.sch_SourceDocument && eda.sch_SourceDocument.waitForPersistReady) {
    const persisted = await eda.sch_SourceDocument.waitForPersistReady({projectId:identity.projectId,timeoutMs:60000});
    if (!persisted || persisted.ok !== true) out.persistError = (persisted && persisted.error) || 'persist failed';
  }
} catch (e) { out.persistError = String(e && e.message || e); }
try {
  if (eda.sch_Document && eda.sch_Document.waitForAllDocsConsistent) {
    await eda.sch_Document.waitForAllDocsConsistent();
  }
} catch (e) { /* fall back to fixed wait */ }
await new Promise((r) => setTimeout(r, 1500));
return { ok: out.failed.length === 0 && !out.saveError && !out.persistError, ...out };
`;
};
