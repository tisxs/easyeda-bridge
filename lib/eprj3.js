'use strict';
const fs = require('fs');
const path = require('path');

function check(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { code: 'INVALID_PROJECT' });
}

function readRecords(file) {
  const text = fs.readFileSync(file, 'utf8');
  check(text.trim().length > 0, `empty source: ${file}`);
  return text.trimEnd().split(/\r?\n/).map((line, i) => {
    const split = line.indexOf('||');
    check(split > 0, `missing record separator: ${file}:${i + 1}`);
    try {
      // Native .ecfg may omit the final |. Generated output always includes it.
      const header = JSON.parse(line.slice(0, split));
      const body = JSON.parse(line.slice(split + 2).replace(/\|$/, ''));
      check(header && typeof header.type === 'string' && body && typeof body === 'object', 'invalid record');
      return { header, body };
    } catch (e) {
      throw Object.assign(new Error(`invalid record: ${file}:${i + 1}: ${e.message}`), { code: 'INVALID_PROJECT' });
    }
  });
}

function writeRecords(records) {
  return records.map(({ header, body }) => `${JSON.stringify(header)}||${JSON.stringify(body)}|\n`).join('');
}

function safeName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 100 &&
    !/[<>:"/\\|?*\x00-\x1f]/.test(name) && !/[. ]$/.test(name) &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) && name !== '.' && name !== '..';
}

function single(map, label) {
  check(map && typeof map === 'object' && !Array.isArray(map), `missing ${label}`);
  const entries = Object.entries(map);
  check(entries.length === 1, `expected one ${label}`);
  const [id, item] = entries[0];
  check(/^[0-9a-f]{16}$/.test(id) && item.uuid === id, `invalid ${label} UUID`);
  return item;
}

// Validates the supported blank-project shape, not arbitrary populated projects.
function validateBlankProject(index) {
  const root = path.dirname(path.resolve(index));
  const manifest = JSON.parse(fs.readFileSync(index, 'utf8'));
  check(manifest.format === 'folder' && safeName(manifest.name), 'invalid folder manifest');
  check(path.basename(index) === `${manifest.name}.eprj3`, 'project index/name mismatch');
  const p = manifest.profile;
  check(p, 'missing profile');
  const board = single(p.boards, 'board');
  const sch = single(p.schematics, 'schematic');
  const page = single(p.sheets, 'page');
  const pcb = single(p.pcbs, 'PCB');
  check(new Set([board.uuid, sch.uuid, page.uuid, pcb.uuid]).size === 4, 'duplicate document UUID');
  check(sch.board === board.uuid && pcb.board === board.uuid && page.schematic_uuid === sch.uuid,
    'broken board/schematic/page/PCB association');
  check(!Object.keys(p.panels || {}).length, 'unexpected panel');
  for (const name of [sch.name, page.title, pcb.title, board.title]) check(safeName(name), 'unsafe document name');
  const files = {
    schematic: path.join(root, 'sch', sch.name, `${page.title}.esch2`),
    schematicConfig: path.join(root, 'sch', sch.name, `${sch.name}.ecfg`),
    pcb: path.join(root, 'pcb', `${pcb.title}.epcb2`)
  };
  const documents = new Map();
  const records = {};
  for (const [kind, file] of Object.entries(files)) {
    check(fs.existsSync(file) && fs.lstatSync(file).isFile(), `missing regular file: ${file}`);
    records[kind] = readRecords(file);
    let current;
    for (const record of records[kind]) {
      if (record.header.type === 'DOCHEAD') {
        const { uuid, docType } = record.body;
        check(uuid === 'BLOB' || /^[0-9a-f]{16}$/.test(uuid), `invalid document id: ${uuid}`);
        check(!documents.has(uuid), `duplicate document: ${uuid}`);
        current = { ...record.body, records: [], kind };
        documents.set(uuid, current);
      } else {
        check(current, `record before DOCHEAD: ${file}`);
        current.records.push(record);
      }
    }
  }
  for (const [item, type, kind, parentKey, parent] of [
    [sch, 'SCH', 'schematicConfig', 'board', board.uuid],
    [page, 'SCH_PAGE', 'schematic', 'schematic', sch.uuid],
    [pcb, 'PCB', 'pcb', 'board', board.uuid]
  ]) {
    const doc = documents.get(item.uuid);
    check(doc?.docType === type && doc.kind === kind, `missing/wrong ${type} document`);
    const meta = doc.records.find(r => r.header.type === 'META')?.body;
    check(meta?.[parentKey] === parent && meta.title === (item.title || item.name), `invalid ${type} metadata`);
  }
  const symbol = [...documents.values()].find(d => d.docType === 'SYMBOL');
  const device = [...documents.values()].find(d => d.docType === 'DEVICE');
  check(symbol && device && manifest.default_sheet === device.uuid && manifest.config?.defaultSheet === device.uuid,
    'missing title-block library/default sheet');
  const pageRecords = documents.get(page.uuid).records;
  const components = pageRecords.filter(r => r.header.type === 'COMPONENT');
  check(components.length === 1, 'blank schematic must contain only its title block');
  const attrs = pageRecords.filter(r => r.header.type === 'ATTR' && r.body.parentId === components[0].header.id);
  check(attrs.some(r => r.body.key === 'Symbol' && r.body.value === symbol.uuid) &&
    attrs.some(r => r.body.key === 'Device' && r.body.value === device.uuid), 'broken title-block references');
  check(symbol.records.some(r => r.header.type === 'PART' && r.header.id === components[0].body.partId), 'missing title-block PART');
  check(!pageRecords.some(r => ['WIRE', 'LINE', 'NETLABEL', 'PORT'].includes(r.header.type)), 'unexpected schematic wiring');
  check(!documents.get(pcb.uuid).records.some(r => ['COMPONENT', 'LINE', 'VIA', 'POLY', 'POUR', 'PAD'].includes(r.header.type)),
    'PCB is not blank');
  check(documents.get(pcb.uuid).records.some(r => r.header.type === 'LAYER') &&
    documents.get(pcb.uuid).records.some(r => r.header.type === 'RULE'), 'missing native PCB defaults');
  return { manifest, records, files, ids: { board: board.uuid, schematic: sch.uuid, page: page.uuid, pcb: pcb.uuid },
    documentIds: [...documents.keys()].filter(id => id !== 'BLOB'),
    stats: { boards: 1, schematics: 1, pages: 1, pcbs: 1, circuitComponents: 0 } };
}

module.exports = { check, safeName, readRecords, writeRecords, validateBlankProject };
