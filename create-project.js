'use strict';
const CLI = require('./lib/cli');
const { createProject } = require('./lib/project-create');
const OPERATION = 'create_project';
let result;
try {
  const args = CLI.parseArgs(process.argv.slice(2));
  const supported = new Set(['_', 'out', 'name', 'description', 'verify', 'cli', 'timeout', 'help']);
  for (const key of Object.keys(args)) if (!supported.has(key)) throw Object.assign(new Error(`unknown option: --${key}`), { code: 'USAGE' });
  if (args._.length || (args.verify !== undefined && args.verify !== true)) throw Object.assign(new Error('unexpected argument; --verify is a flag'), { code: 'USAGE' });
  if (args.help) {
    CLI.print(OPERATION, { usage: 'node create-project.js --out <new directory> [--name <same as directory>] [--description <text>] [--verify] [--cli <exe>] [--timeout <ms>]' });
  } else {
    if (args.timeout !== undefined && (!Number.isFinite(Number(args.timeout)) || Number(args.timeout) < 1000)) throw Object.assign(new Error('--timeout must be at least 1000 ms'), { code: 'USAGE' });
    result = createProject(args);
    if (args.verify) result.validation.editor = require('./project-verify').verifyProject(result.project, args);
    CLI.print(OPERATION, result);
  }
} catch (e) {
  CLI.print(OPERATION, result || null, { code: e.code || 'ERROR', message: e.message, sessionId:e.sessionId, outcomeUnknown:e.outcomeUnknown, codeFile:e.codeFile });
}
