'use strict';

const READY = `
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
  if (!Array.isArray(pages) || !pages.length) throw new Error('schematic pages unavailable (project not loaded?)');
  return pages;
}
async function schsOf() {
  await waitReady();
  let schs = await eda.dmt_Schematic.getAllSchematicsInfo();
  for (let i = 0; i < 40 && (!Array.isArray(schs) || !schs.length); i += 1) {
    await new Promise((r) => setTimeout(r, 750));
    schs = await eda.dmt_Schematic.getAllSchematicsInfo();
  }
  if (!Array.isArray(schs) || !schs.length) throw new Error('schematic list unavailable (project not loaded?)');
  return schs;
}
async function pcbsOf() {
  await waitReady();
  let pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
  for (let i = 0; i < 40 && (!Array.isArray(pcbs) || !pcbs.length); i += 1) {
    await new Promise((r) => setTimeout(r, 750));
    pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
  }
  if (!Array.isArray(pcbs) || !pcbs.length) throw new Error('PCB list unavailable (project not loaded?)');
  return pcbs;
}
async function settle(ms) {
  try {
    if (eda.sch_Document && eda.sch_Document.waitForAllDocsConsistent) {
      await eda.sch_Document.waitForAllDocsConsistent();
    }
  } catch (e) { /* best effort: fall back to the fixed wait below */ }
  await new Promise((r) => setTimeout(r, ms || 1200));
}
async function openActive(uuid) {
  const tab = await eda.dmt_EditorControl.openDocument(uuid);
  if (!tab) throw new Error('openDocument failed for ' + uuid);
  const activated = await eda.dmt_EditorControl.activateDocument(tab);
  if (!activated) throw new Error('activateDocument failed for ' + uuid);
  const ready = await eda.dmt_EditorControl.waitForDocumentReady(tab, 60000);
  if (!ready) throw new Error('document not ready for ' + uuid);
  return tab;
}
`;

const CONTEXT = `
const plan = (__CLI__.args && __CLI__.args.plan) || {};
const pages = await pagesOf();
const schs = await schsOf();
const sch = schs.find((s) => s.name === plan.schematicName) || schs[0];
const projectId = sch.parentProjectUuid;
function pageOf(item) {
  const wanted = item.pageName || plan.pageName;
  return pages.find((p) => p.name === wanted) || pages[0];
}
`;

const SAVE = `
if (plan.save !== false) {
  try { await eda.sch_Document.save(); } catch (e) { out.saveError = String(e && e.message || e); }
}
try {
  if (eda.sch_SourceDocument && eda.sch_SourceDocument.waitForPersistReady) {
    const persisted = await eda.sch_SourceDocument.waitForPersistReady({ projectId, timeoutMs: 60000 });
    if (!persisted || persisted.ok === false) out.persistError = (persisted && persisted.error) || 'persist failed';
  }
} catch (e) { out.persistError = String(e && e.message || e); }
try {
  if (eda.sch_Document && eda.sch_Document.waitForAllDocsConsistent) {
    await eda.sch_Document.waitForAllDocsConsistent();
  }
} catch (e) { /* fall back to the fixed wait below */ }
await new Promise((r) => setTimeout(r, 800));
`;

function b64Tail(varName) {
  return `
const __buf = new Uint8Array(await ${varName}.arrayBuffer());
let __bin = '';
const __CH = 0x8000;
for (let i = 0; i < __buf.length; i += __CH) {
  __bin += String.fromCharCode.apply(null, __buf.subarray(i, i + __CH));
}
return { name: ${varName}.name || null, size: ${varName}.size, base64: btoa(__bin) };
`;
}

function place() {
  return `${READY}
${CONTEXT}
const systemLib = await eda.lib_LibrariesList.getSystemLibraryUuid();
const out = { placed: [], failed: [] };
for (const item of plan.components || []) {
  try {
    const r = await eda.sch_SourcePrimitiveComponent.add({
      projectId,
      schematicName: sch.name,
      pageName: pageOf(item).name,
      libraryUuid: item.libraryUuid || systemLib,
      name: item.deviceName,
      subPartName: item.subPartName || undefined,
      x: item.x,
      y: item.y,
      designator: item.designator,
      rotation: item.rotation || 0
    });
    if (!r || r.ok === false) {
      out.failed.push({ designator: item.designator, error: (r && r.error) || 'unknown error' });
      continue;
    }
    const value = r.value || r;
    out.placed.push({ designator: item.designator, primitiveId: value.primitiveId || null });
  } catch (e) {
    out.failed.push({ designator: item.designator, error: String(e && e.message || e) });
  }
}
${SAVE}
return { ok: out.failed.length === 0, ...out };
`;
}

function netflag() {
  return `${READY}
${CONTEXT}
const out = { flags: [], failed: [] };
for (const item of plan.netFlags || []) {
  try {
    const r = await eda.sch_SourcePrimitiveComponent.addNetFlag({
      projectId,
      schematicName: sch.name,
      pageName: pageOf(item).name,
      type: item.type || 'Power',
      net: item.net,
      x: item.x,
      y: item.y,
      rotation: item.rotation || 0
    });
    if (!r || r.ok === false) {
      out.failed.push({ net: item.net, error: (r && r.error) || 'unknown error' });
      continue;
    }
    const value = r.value || r;
    out.flags.push({ net: item.net, primitiveId: value.primitiveId || null });
  } catch (e) {
    out.failed.push({ net: item.net, error: String(e && e.message || e) });
  }
}
${SAVE}
return { ok: out.failed.length === 0, ...out };
`;
}

function wire() {
  return `${READY}
${CONTEXT}
const out = { wires: [], failed: [] };
for (const item of plan.wires || []) {
  try {
    const options = {
      projectId,
      schematicName: sch.name,
      pageName: pageOf(item).name,
      line: item.points
    };
    if (item.net) options.net = item.net;
    const r = await eda.sch_SourcePrimitiveWire.add(options);
    if (!r || r.ok === false) {
      out.failed.push({ net: item.net || null, error: (r && r.error) || 'unknown error' });
      continue;
    }
    const value = r.value || r;
    out.wires.push({ net: value.net || item.net || null, primitiveId: value.primitiveId || null });
  } catch (e) {
    out.failed.push({ net: item.net || null, error: String(e && e.message || e) });
  }
}
${SAVE}
return { ok: out.failed.length === 0, ...out };
`;
}

function drc() {
  return `${READY}
const pages = await pagesOf();
for (const p of pages) {
  await openActive(p.uuid);
}
await openActive(pages[pages.length - 1].uuid);
await settle(1500);
const raw = await eda.sch_Drc.check(true, false, true);
const list = Array.isArray(raw) ? raw : [];
const counts = { fatalError: 0, error: 0, warn: 0 };
const violations = [];
for (const v of list) {
  if (typeof v === 'string') {
    counts.error += 1;
    violations.push({ type: 'error', message: v });
    continue;
  }
  const type = v.type || 'error';
  counts[type] = (counts[type] || 0) + 1;
  violations.push({
    type,
    rule: v.rule || null,
    net: v.net || null,
    message: v.message || null,
    primitives: (v.primitives || []).map((p) => ({
      name: p.name || null,
      designator: p.designator || null,
      sheet: p.sheet || null,
      id: p.primitiveId || null
    }))
  });
}
return { passed: counts.fatalError + counts.error === 0, counts, violations };
`;
}

function capture(doc, pageIndex) {
  if (doc === 'pcb') {
    return `${READY}
const pcbs = await pcbsOf();
const tab = await openActive(pcbs[0].uuid);
await new Promise((r) => setTimeout(r, 1200));
try { await eda.pcb_Document.zoomToBoardOutline(); } catch (e) { /* keep current view */ }
await new Promise((r) => setTimeout(r, 900));
const img = await eda.dmt_EditorControl.getCurrentRenderedAreaImage(tab);
if (!img) throw new Error('getCurrentRenderedAreaImage returned nothing');
${b64Tail('img')}`;
  }
  return `${READY}
const pages = await pagesOf();
const page = pages[${pageIndex}];
if (!page) throw new Error('no schematic page at index ${pageIndex}');
await openActive(page.uuid);
await new Promise((r) => setTimeout(r, 1200));
const f = await eda.sch_ManufactureData.getPngFile(page.name || 'page');
if (!f) throw new Error('getPngFile returned no file');
${b64Tail('f')}`;
}

module.exports = { READY, CONTEXT, place, netflag, wire, drc, capture };
