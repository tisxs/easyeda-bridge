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
  const timeout = Number(options.timeout ?? 120000);
  if (!Number.isInteger(timeout) || timeout < 1) throw new Error('CLI timeout must be a positive integer');
  const res = spawnSync(bin, args, {
    encoding: 'utf8',
    timeout,
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
    cwd: scratch()
  });
  if (res.error) {
    return { ok: false, error: { code: res.error.code === 'ETIMEDOUT' ? 'REQUEST_TIMEOUT' : 'SPAWN_FAILED', message: String(res.error.message || res.error), cause: { code: res.error.code } } };
  }
  const parsed = parseJson(res.stdout);
  if (!parsed || typeof parsed.ok !== 'boolean') {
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
  if (res.status !== 0 && parsed.ok !== false) return { ok: false, error: { code: 'CLI_EXIT_FAILED', message: `CLI exited ${res.status}`, result: parsed } };
  return parsed;
}

function projectIndex(target) {
  const abs = path.resolve(target);
  try {
    if (fs.statSync(abs).isDirectory()) {
      const hits = fs.readdirSync(abs).filter((f) => /\.(eprj3|eprj2|eprj|elib)$/i.test(f));
      if (hits.length !== 1) throw Object.assign(new Error('project directory must contain exactly one project index'), { code: 'AMBIGUOUS_PROJECT' });
      return path.join(abs, hits[0]);
    }
  } catch (e) {
    if (e.code === 'AMBIGUOUS_PROJECT') throw e;
    // fall through
  }
  return abs;
}

function openProject(bin, projectPath, opts) {
  const options = opts || {};
  const args = ['open'];
  if (projectPath) args.push('--path', projectIndex(projectPath));
  args.push('--headless', String(options.headless !== false));
  if (options.mode) {
    if (!['offline', 'half_offline', 'online'].includes(String(options.mode).toLowerCase())) throw new Error('invalid session mode');
    const help = spawnSync(bin, ['open', '--help'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    if (!/--mode\b/.test(help.stdout || '')) throw Object.assign(new Error('installed CLI does not support per-session open --mode'), { code: 'UNSUPPORTED_CAPABILITY' });
    args.push('--mode', String(options.mode));
  }
  // Every open creates a window. An uncertain response must never be replayed.
  const res = run(bin, args, { timeout: options.timeout || 120000 });
  if (res.ok !== true || !res.value || !res.value.sessionId) {
    const err = new Error(`open failed: ${JSON.stringify(res.error || res).slice(0, 500)}`);
    err.code = res.error?.code || 'OPEN_FAILED';
    err.details = res.error;
    throw err;
  }
  return res.value.sessionId;
}

function closeSession(bin, sessionId) {
  if (!sessionId) return;
  const result = run(bin, ['session', 'close', '--session', String(sessionId), '--destroy', 'true'], { timeout: 30000 });
  if (result.ok !== true) throw Object.assign(new Error('session close failed'), { code: result.error?.code || 'CLOSE_FAILED', details: result.error, sessionId });
  return result.value;
}

function invoke(bin, sessionId, code, opts) {
  const options = opts || {};
  const timeout = options.timeout ?? 120000;
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 86400000) throw new Error('timeout must be an integer in 1..86400000 ms');
  if (options.args !== undefined && (!options.args || typeof options.args !== 'object' || Array.isArray(options.args))) throw new Error('invoke args must be a JSON object');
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
    if (res.ok === true) fs.unlinkSync(file);
  } catch (e) {
    // best effort
  }
  if (res.ok !== true) {
    const err = new Error(`invoke failed: ${JSON.stringify(res.error || {}).slice(0, 800)}`);
    err.code = res.error?.code || 'INVOKE_FAILED';
    err.details = res.error;
    err.sessionId = sessionId;
    err.codeFile = file;
    // No error envelope proves that an arbitrary script made no partial writes.
    err.outcomeUnknown = true;
    throw err;
  }
  return res.value;
}

function withProject(opts, fn) {
  const bin = findCli(opts.cli);
  if (opts.session) return fn(bin, opts.session);
  const session = openProject(bin, opts.project, opts);
  let failure;
  let retain = !!opts.keep;
  try {
    const result = fn(bin, session);
    if (result?.ok === false) retain = true;
    if (retain && result && typeof result === 'object') { result.sessionId = session; result.sessionRetained = true; }
    return result;
  } catch (err) {
    failure = err;
    throw err;
  } finally {
    if (!retain && !failure?.outcomeUnknown) {
      try { closeSession(bin, session); }
      catch (err) { if (failure) failure.cleanupError = err.message; else throw err; }
    }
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
  print(operation, null, { code: (err && err.code) || 'ERROR', message: String((err && err.message) || err), details: err?.details, sessionId: err?.sessionId, codeFile:err?.codeFile, outcomeUnknown: err?.outcomeUnknown, cleanupError: err?.cleanupError });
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
