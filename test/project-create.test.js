'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { createProject, loadTemplate } = require('../lib/project-create');
const { validateBlankProject } = require('../lib/eprj3');

const root = path.resolve(__dirname, '..');
const testRoot = require('../lib/artifacts').artifactDir('tests');
const sandbox = fs.mkdtempSync(path.join(testRoot, 'project-test-'));
test.after(() => {
  assert.equal(path.dirname(sandbox), testRoot);
  assert.ok(path.basename(sandbox).startsWith('project-test-'));
  fs.rmSync(sandbox, { recursive: true, force: true });
});

test('native template integrity and complete linked blank project', () => {
  assert.deepEqual(loadTemplate().stats, { boards: 1, schematics: 1, pages: 1, pcbs: 1, circuitComponents: 0 });
  const result = createProject({ out: path.join(sandbox, '中文 空白工程'), description: '离线测试' });
  const actual = validateBlankProject(result.project);
  assert.equal(actual.manifest.name, '中文 空白工程');
  assert.equal(actual.manifest.content, '离线测试');
  assert.equal(result.files.length, 4);
  for (const file of Object.values(actual.files)) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(text.endsWith('|\n'));
    assert.ok(!text.includes('\r'));
  }
});

test('independent projects get independent document and board identities', () => {
  const first = validateBlankProject(createProject({ out: path.join(sandbox, 'one') }).project);
  const second = validateBlankProject(createProject({ out: path.join(sandbox, 'two') }).project);
  const ids = new Set([...first.documentIds, first.ids.board]);
  for (const next of [...second.documentIds, second.ids.board]) assert.ok(!ids.has(next));
  const device = second.records.schematic.find(r => r.header.type === 'META' && r.body.attributes);
  const embedded = JSON.parse(device.body.attributes.SymbolName);
  assert.equal(embedded.uuid, device.body.attributes.Symbol);
  assert.ok(second.documentIds.includes(embedded.uuid));
});

test('existing directory or file is never overwritten', () => {
  const out = path.join(sandbox, 'existing');
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, 'user.txt'), 'keep');
  assert.throws(() => createProject({ out }), { code: 'TARGET_EXISTS' });
  assert.equal(fs.readFileSync(path.join(out, 'user.txt'), 'utf8'), 'keep');
  const file = path.join(sandbox, 'existing-file');
  fs.writeFileSync(file, 'keep');
  assert.throws(() => createProject({ out: file }), { code: 'TARGET_EXISTS' });
  assert.equal(fs.readFileSync(file, 'utf8'), 'keep');
});

test('reject unsafe names and mismatched project/index directory', () => {
  for (const name of ['..', 'bad/name', 'CON', 'a:', 'trailing.', 'name ', '']) {
    assert.throws(() => createProject({ out: path.join(sandbox, 'safe'), name }), { code: 'INVALID_NAME' });
  }
  assert.throws(() => createProject({ out: path.join(sandbox, 'safe'), name: 'different' }), { code: 'INVALID_NAME' });
});

test('broken document references and missing PCB fail validation', () => {
  const result = createProject({ out: path.join(sandbox, 'broken') });
  const manifest = JSON.parse(fs.readFileSync(result.project, 'utf8'));
  const page = Object.values(manifest.profile.sheets)[0];
  page.schematic_uuid = '1111111111111111';
  fs.writeFileSync(result.project, JSON.stringify(manifest));
  assert.throws(() => validateBlankProject(result.project), /association/);
  const missing = createProject({ out: path.join(sandbox, 'missing') });
  fs.unlinkSync(path.join(missing.directory, 'pcb/PCB1.epcb2'));
  assert.throws(() => validateBlankProject(missing.project), /missing regular file/);
});

test('publish failure cleans owned files and preserves unrelated files', () => {
  const out = path.join(sandbox, 'failure');
  const original = fs.copyFileSync;
  let copies = 0;
  fs.copyFileSync = (...args) => {
    if (++copies === 2) {
      fs.writeFileSync(path.join(out, 'foreign.txt'), 'keep');
      throw Object.assign(new Error('simulated write failure'), { code: 'EIO' });
    }
    return original(...args);
  };
  try { assert.throws(() => createProject({ out }), { code: 'EIO' }); }
  finally { fs.copyFileSync = original; }
  assert.deepEqual(fs.readdirSync(out), ['foreign.txt']);
  assert.ok(!fs.readdirSync(sandbox).some(n => n.startsWith('.easyeda-create-')));
});

test('CLI reports errors as JSON with nonzero exit status', () => {
  const r = spawnSync(process.execPath, ['create-project.js', '--out', path.join(sandbox, 'ignored'), '--force'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 1);
  const result = JSON.parse(r.stdout);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'USAGE');
  assert.ok(!fs.existsSync(path.join(sandbox, 'ignored')));
});

test('concurrent creators cannot overwrite one another', async () => {
  const { spawn } = require('child_process');
  const out = path.join(sandbox, 'race');
  const run = () => new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ['create-project.js', '--out', out], { cwd: root, windowsHide: true });
    let text = '';
    p.stdout.on('data', d => { text += d; });
    p.on('error', reject);
    p.on('close', status => resolve({ status, result: JSON.parse(text) }));
  });
  const results = await Promise.all([run(), run()]);
  assert.deepEqual(results.map(r => r.status).sort(), [0, 1]);
  assert.equal(results.find(r => r.status === 1).result.error.code, 'TARGET_EXISTS');
  validateBlankProject(path.join(out, 'race.eprj3'));
});

test('creation succeeds with network and child processes denied by Node', { skip: Number(process.versions.node.split('.')[0]) < 26 }, () => {
  const out = path.join(sandbox, 'network-denied');
  const r = spawnSync(process.execPath, ['--permission', `--allow-fs-read=${root}`, `--allow-fs-read=${sandbox}`, `--allow-fs-write=${sandbox}`,
    'create-project.js', '--out', out], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.equal(JSON.parse(r.stdout).data.offline, true);
  validateBlankProject(path.join(out, 'network-denied.eprj3'));
});
