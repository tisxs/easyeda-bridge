'use strict';
const fs = require('fs');
const path = require('path');
const CLI = require('./cli');
const snippets = require('./snippets');
const { artifactDir } = require('./artifacts');
const { randomUUID } = require('crypto');

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function writeReport(prefix, data) {
  const file = path.join(artifactDir('reports'), `${prefix}-${timestamp()}-${randomUUID().slice(0, 8)}.json`);
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  return file;
}

function writeBase64(outDir, fileName, payload) {
  const dir = ensureDir(outDir);
  const base = path.basename(String(fileName)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
  const name = base.endsWith('.png') ? base : `${base}.png`;
  const file = path.join(dir, name);
  fs.writeFileSync(file, Buffer.from(payload.base64, 'base64'));
  return file;
}

function runDrc(bin, session, timeout) {
  return CLI.invoke(bin, session, snippets.drc(), { timeout: timeout || 180000 });
}

function runCapture(bin, session, options) {
  return CLI.invoke(bin, session, snippets.capture(options.doc || 'sch', options.pageIndex || 0), {
    timeout: options.timeout || 120000
  });
}

module.exports = { timestamp, writeReport, writeBase64, runDrc, runCapture };
