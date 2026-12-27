'use strict';
const fs = require('fs');
const path = require('path');
const CLI = require('./lib/cli');
const { artifactDir } = require('./lib/artifacts');
const { planRoutes, findCrossings } = require('./lib/route');
const { validateRouteStyle } = require('./lib/route-style');
const { pcbDrcSnippet } = require('./lib/drc');
const { checkPcbRules } = require('./lib/pcb-rules');
const routeWrite = require('./lib/route-write');
const {pcbFileForSession,verifyPcbPersisted,routeAssertions} = require('./lib/pcb-persist');
const {connectivitySnippet} = require('./lib/connectivity');
const { runCapture, writeBase64, writeReport } = require('./lib/tasks');

const OPERATION = 'pcb_route';

const DRC_SNIPPET = pcbDrcSnippet();

try {
  const args = CLI.parseArgs(process.argv.slice(2));
  if (!args.session || !args.plan) {
    const err = new Error('usage: node pcb-route.js --session <可见会话ID> --plan <json> [--capture] [--dry-run]');
    err.code = 'USAGE';
    throw err;
  }
  const plan = JSON.parse(fs.readFileSync(path.resolve(args.plan), 'utf8'));
  const inputRules = checkPcbRules([], [], plan);
  if (inputRules.errors.length) throw new Error('invalid routing rules: ' + JSON.stringify(inputRules.errors));
  if (plan.nets !== undefined && (!Array.isArray(plan.nets) || !plan.nets.length || plan.nets.some(n=>typeof n!=='string'||!n.trim()))) throw new Error('nets must be a nonempty array of names');
  const bin = CLI.findCli(args.cli);
  const timeout = Number(args.timeout) || 300000;

  const read = CLI.invoke(bin, args.session, routeWrite.readPadsSnippet(), { args: { plan }, timeout });
  const centerY = read.pads.reduce((sum, p) => sum + p.y, 0) / Math.max(1, read.pads.length);
  const pads = read.pads.filter((p) => !plan.nets || plan.nets.includes(p.net));
  const geometry = planRoutes(pads, Object.assign({ centerY }, plan));
  const styleErrors = validateRouteStyle(geometry.tracks, geometry.vias);
  const crossings = findCrossings(geometry.tracks, plan);
  const rules = checkPcbRules(geometry.tracks, geometry.vias, plan);
  const missingNets = (plan.nets || []).filter(net => !pads.some(p => p.net === net));

  const report = {
    layout: read.layout,
    padCount: read.pads.length,
    nets: [...new Set(pads.map((p) => p.net))],
    plannedTracks: geometry.tracks.length,
    plannedVias: geometry.vias.length,
    skipped: geometry.skipped,
    crossings,
    styleErrors,
    rules,
    missingNets,
    routingStyle: 'orthogonal-trunks-45-degree-chamfers',
    dryRun: !!args['dry-run']
  };

  if (!args['dry-run'] && crossings.length === 0 && styleErrors.length === 0 && rules.errors.length === 0 &&
      !geometry.skipped.length && !missingNets.length && geometry.tracks.length > 0) {
    const target = pcbFileForSession(bin, args.session);
    const write = CLI.invoke(bin, args.session, routeWrite(), {
      args: { plan: Object.assign({}, plan, geometry) },
      timeout
    });
    report.written = { ok: write.ok, tracks: write.tracks.length, vias: write.vias.length, failed: write.failed, saveError: write.saveError, readbackErrors: write.readbackErrors };
    report.persistence = verifyPcbPersisted(target, routeAssertions(write.readback));
    const drc = CLI.invoke(bin, args.session, DRC_SNIPPET, { timeout: 180000 });
    report.drc = drc;
    report.connectivity = CLI.invoke(bin, args.session, connectivitySnippet(), {timeout:120000});
  }

  if (args.capture) {
    const shot = runCapture(bin, args.session, { doc: 'pcb', pageIndex: 0, timeout: 120000 });
    report.screenshot = writeBase64(artifactDir('screenshots'), shot.name || 'pcb', shot);
  }

  const failed = crossings.length > 0 || styleErrors.length > 0 || rules.errors.length > 0 || missingNets.length > 0 || geometry.skipped.length > 0 || geometry.tracks.length === 0 ||
    (report.drc && report.drc.passed !== true) ||
    (report.written && report.written.ok !== true) || (report.persistence && !report.persistence.verified) || (report.connectivity && !report.connectivity.passed);
  report.ok = !failed;
  const file = writeReport('pcb-route', report);
  CLI.print(
    OPERATION,
    Object.assign({ report: file }, report),
    failed ? { code: 'ROUTE_FAILED', message: 'see data.styleErrors, data.crossings and data.written' } : null
  );
} catch (err) {
  CLI.fail(OPERATION, err);
}
