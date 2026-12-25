'use strict';
const CLI = require('./lib/cli');
const { runDrc, writeReport } = require('./lib/tasks');

const OPERATION = 'sch_drc';

try {
  const args = CLI.parseArgs(process.argv.slice(2));
  if (!args.project && !args.session) {
    const err = new Error('usage: node drc.js (--project <path> | --session <id>) [--timeout ms] [--keep]');
    err.code = 'USAGE';
    throw err;
  }
  const result = CLI.withProject(args, (bin, session) => runDrc(bin, session, Number(args.timeout)));
  const report = writeReport('sch-drc', result);
  CLI.print(
    OPERATION,
    Object.assign({ report }, result),
    result.passed ? null : { code: 'DRC_VIOLATIONS', message: 'schematic DRC reported errors; see data.violations' }
  );
} catch (err) {
  CLI.fail(OPERATION, err);
}
