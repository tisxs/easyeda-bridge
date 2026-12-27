'use strict';
const fs = require('fs');
const path = require('path');
const CLI = require('./lib/cli');
const { artifactDir } = require('./lib/artifacts');
const pourSnippet = require('./lib/pour');
const { runCapture, writeBase64, writeReport } = require('./lib/tasks');

const OPERATION = 'pcb_pour';

const { rectOf, edgeCheck } = require('./lib/board-edge');
const { pcbDrcSnippet } = require('./lib/drc');

try {
  const args = CLI.parseArgs(process.argv.slice(2));
  if (!args.session) {
    const err = new Error('usage: node pcb-pour.js --session <可见会话ID> [--plan <json>] [--check-only] [--capture]');
    err.code = 'USAGE';
    throw err;
  }
  const plan = args.plan ? JSON.parse(fs.readFileSync(path.resolve(args.plan), 'utf8')) : {};
  if (args['check-only']) plan.checkOnly = true;
  const edgeLimit = args['edge-limit'] === undefined ? 10 : Number(args['edge-limit']);
  if (!Number.isFinite(edgeLimit) || edgeLimit < 0) throw new Error('edge limit must be finite and nonnegative');
  if (plan.edgeClearance === undefined) plan.edgeClearance = edgeLimit;
  const bin = CLI.findCli(args.cli);
  const result = CLI.invoke(bin, args.session, pourSnippet(), { args: { plan }, timeout: Number(args.timeout) || 300000 });

  const rect = rectOf(result.outline);
  const report = {
    outline: result.outline,
    pours: result.pours,
    failed: result.failed,
    saveError: result.saveError,
    persistence: result.persistence,
    designVerified: false,
    edge: edgeCheck(rect, result.geometry, edgeLimit)
  };
  if (args.capture) {
    const shot = runCapture(bin, args.session, { doc: 'pcb', pageIndex: 0, timeout: 120000 });
    report.screenshot = writeBase64(artifactDir('screenshots'), shot.name || 'pcb', shot);
  }
  report.drc = CLI.invoke(bin, args.session, pcbDrcSnippet(), { timeout: Number(args.timeout) || 180000 });
  const emptyPour = result.pours.filter((p) => p.filled !== true);
  report.ok = result.ok === true && !result.saveError && result.failed.length === 0 && report.edge.passed && report.drc.passed === true && (plan.checkOnly || emptyPour.length === 0);
  const file = writeReport('pcb-pour', report);
  CLI.print(
    OPERATION,
    Object.assign({ report: file }, report),
    report.ok ? null : { code: 'POUR_OR_EDGE_FAILED', message: 'see data.failed, data.pours and data.edge.violations' }
  );
} catch (err) {
  CLI.fail(OPERATION, err);
}
