'use strict';
const fs = require('fs');
const path = require('path');
const CLI = require('./lib/cli');
const { artifactDir } = require('./lib/artifacts');
const pcbSnippet = require('./lib/pcb');
const { simplify, statsOf, compareNetlists } = require('./lib/netlist');
const { runCapture, writeBase64, writeReport } = require('./lib/tasks');

const OPERATION = 'pcb_place';

try {
  const args = CLI.parseArgs(process.argv.slice(2));
  if (!args.session || !args.plan) {
    const err = new Error('usage: node pcb-place.js --session <可见会话ID> --plan <json> [--capture] [--skip-import]');
    err.code = 'USAGE';
    throw err;
  }
  const plan = JSON.parse(fs.readFileSync(path.resolve(args.plan), 'utf8'));
  if (args['skip-import']) plan.importChanges = false;
  const bin = CLI.findCli(args.cli);

  const result = CLI.invoke(bin, args.session, pcbSnippet(), {
    args: { plan },
    timeout: Number(args.timeout) || 300000
  });

  const sch = simplify(result.netlists.schematic);
  const pcb = simplify(result.netlists.pcb);
  const report = {
    imported: result.imported,
    componentCount: result.componentCount,
    found: result.found,
    padCount: result.padCount,
    saveError: result.saveError,
    placed: result.placed,
    failed: result.failed,
    schematicStats: statsOf(sch),
    pcbStats: statsOf(pcb),
    netlistProblems: compareNetlists(sch, pcb)
  };
  if (args.capture) {
    const shot = runCapture(bin, args.session, { doc: 'pcb', pageIndex: 0, timeout: 120000 });
    report.screenshot = writeBase64(artifactDir('screenshots'), shot.name || 'pcb', shot);
  }
  report.ok = result.ok === true && !report.saveError && report.failed.length === 0 && report.netlistProblems.length === 0;
  const file = writeReport('pcb-place', report);
  CLI.print(
    OPERATION,
    Object.assign({ report: file }, report),
    report.ok ? null : { code: 'PCB_VERIFY_FAILED', message: 'see data.failed and data.netlistProblems' }
  );
} catch (err) {
  CLI.fail(OPERATION, err);
}
