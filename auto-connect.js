'use strict';
const path = require('path');
const CLI = require('./lib/cli');
const { artifactDir } = require('./lib/artifacts');
const connectSnippet = require('./lib/connect');
const { runDrc, runCapture, writeReport, writeBase64 } = require('./lib/tasks');

const OPERATION = 'auto_connect';

try {
  const args = CLI.parseArgs(process.argv.slice(2));
  if (!args.session || !args.designator) {
    const err = new Error(
      'usage: node auto-connect.js --session <可见会话ID> --designator <位号> ' +
      '[--pins 4,8] [--stub 40] [--cleanup] [--capture] [--skip-drc]'
    );
    err.code = 'USAGE';
    throw err;
  }
  const bin = CLI.findCli(args.cli);
  const plan = {
    designator: args.designator,
    schematicName: args.schematic || undefined,
    pageName: args.page || undefined,
    stub: args.stub ? Number(args.stub) : 40,
    cleanup: !!args.cleanup,
    cleanupIds: args['cleanup-ids'] ? String(args['cleanup-ids']).split(',').map(s=>s.trim()) : undefined,
    cleanupNames: args['cleanup-names'] ? String(args['cleanup-names']).split(',') : ['VCC', 'GND'],
    pins: args.pins ? String(args.pins).split(',').map((s) => s.trim()) : undefined,
    netMap: args['net-map'] ? JSON.parse(args['net-map']) : undefined
  };

  const result = CLI.invoke(bin, args.session, connectSnippet(), {
    args: { plan },
    timeout: Number(args.timeout) || 300000
  });

  const report = { connect: result };
  if (!args['skip-drc']) report.drc = runDrc(bin, args.session, 180000);
  if (args.capture) {
    const shot = runCapture(bin, args.session, { doc: 'sch', pageIndex: 0, timeout: 120000 });
    report.screenshot = writeBase64(
      artifactDir('screenshots'),
      shot.name || 'sch-page-1',
      shot
    );
  }

  const failed = result.ok !== true || result.saveError || result.persistError || result.failed.length > 0 || (report.drc && !report.drc.passed);
  report.ok = !failed;
  const file = writeReport('auto-connect', report);
  CLI.print(
    OPERATION,
    Object.assign({ report: file }, report),
    failed ? { code: 'CONNECT_INCOMPLETE', message: 'see data.connect.failed and data.drc' } : null
  );
} catch (err) {
  CLI.fail(OPERATION, err);
}
