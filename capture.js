'use strict';
const path = require('path');
const CLI = require('./lib/cli');
const { artifactDir } = require('./lib/artifacts');
const { runCapture, writeBase64 } = require('./lib/tasks');

const OPERATION = 'capture';

try {
  const args = CLI.parseArgs(process.argv.slice(2));
  if (!args.project && !args.session) {
    const err = new Error('usage: node capture.js (--project <path> | --session <id>) [--doc sch|pcb] [--page N] [--out dir]');
    err.code = 'USAGE';
    throw err;
  }
  const doc = args.doc === 'pcb' ? 'pcb' : 'sch';
  const pageIndex = args.page ? Math.max(0, Number(args.page) - 1) : 0;
  const outDir = path.resolve(args.out || artifactDir('screenshots'));
  const payload = CLI.withProject(args, (bin, session) =>
    runCapture(bin, session, { doc, pageIndex, timeout: Number(args.timeout) })
  );
  const fallback = doc === 'pcb' ? 'pcb' : `sch-page-${pageIndex + 1}`;
  const file = writeBase64(outDir, payload.name || fallback, payload);
  CLI.print(OPERATION, { file, bytes: payload.size, doc, page: pageIndex + 1 });
} catch (err) {
  CLI.fail(OPERATION, err);
}
