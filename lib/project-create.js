'use strict';
const fs = require('fs');
const path = require('path');
const { randomBytes, createHash } = require('crypto');
const { safeName, writeRecords, validateBlankProject } = require('./eprj3');

const TEMPLATE = path.resolve(__dirname, '../templates/blank-4.1.140');
const id = () => randomBytes(8).toString('hex');
const error = (code, message) => Object.assign(new Error(message), { code });

function loadTemplate() {
  const provenance = JSON.parse(fs.readFileSync(path.join(TEMPLATE, 'template.json'), 'utf8'));
  for (const rel of ['Blank.eprj3', 'sch/Schematic1/P1.esch2', 'sch/Schematic1/Schematic1.ecfg', 'pcb/PCB1.epcb2']) {
    const digest = createHash('sha256').update(fs.readFileSync(path.join(TEMPLATE, rel))).digest('hex');
    if (digest !== provenance.sha256[rel]) throw error('INVALID_TEMPLATE', `template checksum mismatch: ${rel}`);
  }
  return validateBlankProject(path.join(TEMPLATE, 'Blank.eprj3'));
}

// Replace known identities only, including references inside JSON-valued strings.
// Primitive IDs are document-local and are deliberately preserved.
function remap(value, ids) {
  if (typeof value === 'string') {
    if (ids.has(value)) return ids.get(value);
    if (value.startsWith('{') || value.startsWith('[')) {
      try { return JSON.stringify(remap(JSON.parse(value), ids)); } catch (_) { /* literal text */ }
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(v => remap(v, ids));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [ids.get(k) || k, remap(v, ids)]));
  }
  return value;
}

function createProject(options) {
  if (typeof options.out !== 'string' || !options.out) throw error('USAGE', '--out <new project directory> is required');
  const output = path.resolve(options.out);
  const name = options.name === undefined ? path.basename(output) : options.name;
  if (!safeName(name)) throw error('INVALID_NAME', 'name must be a valid filename (1..100 characters)');
  if (name !== path.basename(output)) throw error('INVALID_NAME', '--name must match the final directory name in --out');
  if (options.description !== undefined && typeof options.description !== 'string') throw error('USAGE', '--description requires text');
  try { fs.lstatSync(output); throw error('TARGET_EXISTS', `refusing to overwrite: ${output}`); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }

  const source = loadTemplate();
  const identities = new Map([...source.documentIds, source.ids.board].map(old => [old, id()]));
  const manifest = remap(source.manifest, identities);
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  manifest.name = name;
  manifest.content = options.description || '';
  manifest.created_at = manifest.updated_at = `${date} ${time}`;
  for (const group of ['schematics', 'sheets', 'pcbs']) {
    for (const item of Object.values(manifest.profile[group])) {
      item.version = String(now.getTime()); item.updateTime = now.getTime();
    }
  }
  const client = id();
  const content = new Map([[`${name}.eprj3`, JSON.stringify(manifest, null, 2) + '\n']]);
  for (const [kind, rows] of Object.entries(source.records)) {
    const records = remap(rows, identities);
    let docType;
    for (const r of records) {
      if (r.header.type === 'DOCHEAD') {
        docType = r.body.docType;
        r.body.client = client;
        r.body.updateTime = now.getTime();
        if (['SCH', 'SCH_PAGE', 'PCB'].includes(docType)) r.body.version = String(now.getTime());
      }
      if (docType === 'SCH_PAGE' && r.header.type === 'ATTR') {
        const values = { '@Project Name': name, '@Create Date': date, '@Update Date': date, '@Create Time': time, '@Update Time': time };
        if (Object.hasOwn(values, r.body.key)) r.body.value = values[r.body.key];
      }
    }
    content.set(path.relative(TEMPLATE, source.files[kind]), writeRecords(records));
  }

  const parent = path.dirname(output);
  fs.mkdirSync(parent, { recursive: true });
  const staging = fs.mkdtempSync(path.join(parent, '.easyeda-create-'));
  let reserved = false;
  const published = [];
  try {
    for (const [rel, text] of content) {
      const target = path.join(staging, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, text, { flag: 'wx' });
    }
    validateBlankProject(path.join(staging, `${name}.eprj3`));
    // Exclusive mkdir prevents concurrent creators from overwriting each other.
    try { fs.mkdirSync(output); reserved = true; }
    catch (e) { if (e.code === 'EEXIST') throw error('TARGET_EXISTS', `refusing to overwrite: ${output}`); throw e; }
    // Publish index last: an incomplete project cannot be opened by its index.
    for (const rel of [...content.keys()].sort((a, b) => Number(a.endsWith('.eprj3')) - Number(b.endsWith('.eprj3')))) {
      const target = path.join(output, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(staging, rel), target, fs.constants.COPYFILE_EXCL);
      published.push(target);
    }
    const project = path.join(output, `${name}.eprj3`);
    const validation = validateBlankProject(project);
    return { project, directory: output, offline: true, backend: 'local-template', templateVersion: '4.1.140',
      files: [project, ...Object.values(validation.files)], ids: validation.ids,
      validation: { structure: true, stats: validation.stats, editor: 'not-run' } };
  } catch (e) {
    if (reserved) {
      // Remove only files this invocation created, never recursively delete output.
      for (const file of published.reverse()) { try { fs.unlinkSync(file); } catch (_) { /* best effort */ } }
      for (const dir of [path.join(output, 'sch/Schematic1'), path.join(output, 'sch'), path.join(output, 'pcb'), output]) {
        try { fs.rmdirSync(dir); } catch (_) { /* preserve any concurrent/foreign content */ }
      }
    }
    throw e;
  } finally {
    // mkdtemp returned this exact directory under the intended parent.
    if (path.dirname(staging) === parent && path.basename(staging).startsWith('.easyeda-create-')) {
      fs.rmSync(staging, { recursive: true, force: true });
    }
  }
}

module.exports = { createProject, loadTemplate, remap };
