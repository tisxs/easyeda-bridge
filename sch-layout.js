'use strict';
const fs = require('fs');
const path = require('path');
const CLI = require('./lib/cli');
const { artifactDir } = require('./lib/artifacts');
const schLayoutSnippet = require('./lib/sch-layout');
const { runDrc, runCapture, writeReport, writeBase64 } = require('./lib/tasks');

const OPERATION = 'sch_layout';

try {
  const args = CLI.parseArgs(process.argv.slice(2));
  if (!args.session || !args.plan) {
    const err = new Error('usage: node sch-layout.js --session <可见会话ID> --plan <json> [--dry-run|--check] [--capture] [--skip-drc]');
    err.code = 'USAGE';
    throw err;
  }
  const plan = JSON.parse(fs.readFileSync(path.resolve(args.plan), 'utf8'));
  plan.dryRun = !!args['dry-run'];
  if (args.check) plan.moves = [];
  const bin = CLI.findCli(args.cli);
  const result = CLI.invoke(bin, args.session, schLayoutSnippet(), {
    args: { plan },
    timeout: Number(args.timeout) || 300000
  });
  const report = { layout: result };
  if (!plan.dryRun && result.ok && !args['skip-drc']) report.drc = runDrc(bin, args.session, 180000);
  if (!plan.dryRun && result.ok && args.capture) {
    const shot = runCapture(bin, args.session, { doc: 'sch', pageIndex: 0, timeout: 120000 });
    report.screenshot = writeBase64(artifactDir('screenshots'), shot.name || 'sch-page-1', shot);
  }
  report.ok = result.ok && (!report.drc || report.drc.passed);
  const file = writeReport(plan.dryRun ? 'sch-layout-dry-run' : 'sch-layout', report);
  CLI.print(
    OPERATION,
    Object.assign({ report: file }, report),
    report.ok ? null : { code: 'SCH_LAYOUT_INVALID', message: 'layout validation failed; see data.layout.validation and data.drc' }
  );
} catch (err) {
  CLI.fail(OPERATION, err);
}
