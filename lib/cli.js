'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { artifactDir } = require('./artifacts');
const { randomUUID } = require('crypto');

const ROOT = path.resolve(__dirname, '..');

function config() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
  } catch (e) {
    return {};
  }
}

function findCli(explicit) {
  const tries = [
    explicit,
    process.env.LCEDA_PRO_CLI,
    config().cliPath,
    'D:\\lceda-pro\\lceda-pro.exe',
    'lceda-pro',
    'easyeda-pro'
  ].filter(Boolean);
  for (const candidate of tries) {
    if (path.isAbsolute(candidate)) {
      if (fs.existsSync(candidate)) return candidate;
      continue;
    }
    const probe = spawnSync(candidate, ['--help'], { encoding: 'utf8', timeout: 15000 });
    if (!probe.error && probe.status === 0) return candidate;
  }
  throw new Error('LCEDA Pro CLI not found; set cliPath in config.json or LCEDA_PRO_CLI');
}

function scratch() {
  return artifactDir('tmp');
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function parseJson(out) {
  const text = String(out || '').trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (e) {
    // fall through to line scanning
  }
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      return JSON.parse(trimmed);
    } catch (e) {
      // keep scanning
    }
  }
  return null;
}

function run(bin, args, opts) {
  const options = opts || {};
  const res = spawnSync(bin, args, {
    encoding: 'utf8',
    timeout: options.timeout || 120000,
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
    cwd: scratch()
  });
  if (res.error) {
    return { ok: false, error: { code: 'SPAWN_FAILED', message: String(res.error.message || res.error) } };
  }
  const parsed = parseJson(res.stdout);
  if (!parsed) {
    return {
      ok: false,
      error: {
        code: 'UNPARSEABLE_OUTPUT',
        message: 'the CLI printed no JSON envelope',
        stdout: String(res.stdout || '').slice(0, 800),
        stderr: String(res.stderr || '').slice(0, 800)
      }
    };
  }
  if (res.status !== 0) return { ok: false, error: { code: 'CLI_EXIT_FAILED', message: `CLI exited ${res.status}`, result: parsed } };
  return parsed;
}

function projectIndex(target) {
  const abs = path.resolve(target);
  try {
    if (fs.statSync(abs).isDirectory()) {
      const hit = fs.readdirSync(abs).find((f) => /\.(eprj3|eprj2|eprj|elib)$/i.test(f));
      if (hit) return path.join(abs, hit);
    }
  } catch (e) {
    // fall through
  }
  return abs;
}

function openProject(bin, projectPath, opts) {
  const options = opts || {};
  const args = ['open'];
  if (projectPath) args.push('--path', projectIndex(projectPath));
  args.push('--headless', String(options.headless !== false));
  let res = run(bin, args, { timeout: options.timeout || 120000 });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (res.ok && res.value && res.value.sessionId) break;
    sleep(1500);
    res = run(bin, args, { timeout: options.timeout || 120000 });
  }
  if (!res.ok || !res.value || !res.value.sessionId) {
    const err = new Error(`open failed: ${JSON.stringify(res.error || res).slice(0, 500)}`);
    err.code = 'OPEN_FAILED';
    throw err;
  }
  sleep(1200);
  return res.value.sessionId;
}

function closeSession(bin, sessionId) {
  if (!sessionId) return;
  run(bin, ['session', 'close', '--session', String(sessionId), '--destroy', 'true'], { timeout: 30000 });
}

function invoke(bin, sessionId, code, opts) {
  const options = opts || {};
  const timeout = options.timeout || 120000;
  const file = path.join(scratch(), `invoke-${process.pid}-${randomUUID()}.js`);
  fs.writeFileSync(file, `'use strict';\n${code}\n`);
  const args = ['invoke', '--session', String(sessionId), '--code-file', file, '--timeout', String(timeout)];
  if (options.args !== undefined) args.push('--args', JSON.stringify(options.args));
  if (args.join(' ').length > 24000) {
    fs.unlinkSync(file);
    throw new Error('CLI argument payload too large; split the plan before invoking');
  }
  const res = run(bin, args, { timeout: timeout + 30000 });
  try {
    fs.unlinkSync(file);
  } catch (e) {
    // best effort
  }
  if (!res.ok) {
    const err = new Error(`invoke failed: ${JSON.stringify(res.error || {}).slice(0, 800)}`);
    err.code = 'INVOKE_FAILED';
    throw err;
  }
  return res.value;
}

function withProject(opts, fn) {
  const bin = findCli(opts.cli);
  if (opts.session) return fn(bin, opts.session);
  const session = openProject(bin, opts.project, opts);
  try {
    return fn(bin, session);
  } finally {
    if (!opts.keep) closeSession(bin, session);
  }
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else {
        out[key] = next;
        i += 1;
      }
    } else out._.push(token);
  }
  return out;
}

function print(operation, data, error) {
  const envelope = error
    ? { ok: false, operation, data: data || null, error }
    : { ok: true, operation, data, error: null };
  process.stdout.write(`${JSON.stringify(envelope, null, 2)}\n`);
  if (error) process.exitCode = 1;
}

function fail(operation, err) {
  print(operation, null, { code: (err && err.code) || 'ERROR', message: String((err && err.message) || err) });
}

module.exports = {
  ROOT,
  config,
  findCli,
  run,
  projectIndex,
  openProject,
  closeSession,
  invoke,
  withProject,
  parseArgs,
  print,
  fail,
  sleep
};
