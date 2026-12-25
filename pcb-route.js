'use strict';
const fs = require('fs');
const path = require('path');
const CLI = require('./lib/cli');
const { planRoutes, findCrossings } = require('./lib/route');
const routeWrite = require('./lib/route-write');
const { runCapture, writeBase64, writeReport } = require('./lib/tasks');

const OPERATION = 'pcb_route';

const DRC_SNIPPET = `
const raw = await eda.pcb_Drc.check(true, false, true);
return { groups: Array.isArray(raw) ? raw : [{ info: String(raw) }] };
`;

try {
  const args = CLI.parseArgs(process.argv.slice(2));
  if (!args.session || !args.plan) {
    const err = new Error('usage: node pcb-route.js --session <可见会话ID> --plan <json> [--capture] [--dry-run]');
    err.code = 'USAGE';
    throw err;
  }
  const plan = JSON.parse(fs.readFileSync(path.resolve(args.plan), 'utf8'));
  const bin = CLI.findCli(args.cli);
  const timeout = Number(args.timeout) || 300000;

  const read = CLI.invoke(bin, args.session, routeWrite.readPadsSnippet(), { args: { plan }, timeout });
  const centerY = read.pads.reduce((sum, p) => sum + p.y, 0) / Math.max(1, read.pads.length);
  const pads = read.pads.filter((p) => !plan.nets || plan.nets.includes(p.net));
  const geometry = planRoutes(pads, Object.assign({ centerY }, plan));
  const crossings = findCrossings(geometry.tracks, plan);

  const report = {
    layout: read.layout,
    padCount: read.pads.length,
    nets: [...new Set(pads.map((p) => p.net))],
    plannedTracks: geometry.tracks.length,
    plannedVias: geometry.vias.length,
    skipped: geometry.skipped,
    crossings,
    dryRun: !!args['dry-run']
  };

  if (!args['dry-run'] && crossings.length === 0) {
    const write = CLI.invoke(bin, args.session, routeWrite(), {
      args: { plan: Object.assign({}, geometry, plan) },
      timeout
    });
    report.written = { tracks: write.tracks.length, vias: write.vias.length, failed: write.failed, saveError: write.saveError };
    const drc = CLI.invoke(bin, args.session, DRC_SNIPPET, { timeout: 180000 });
    report.drc = drc;
  }

  if (args.capture) {
    const shot = runCapture(bin, args.session, { doc: 'pcb', pageIndex: 0, timeout: 120000 });
    report.screenshot = writeBase64(path.join(CLI.ROOT, 'screenshots'), shot.name || 'pcb', shot);
  }

  const failed = crossings.length > 0 || (report.written && report.written.failed.length > 0);
  report.ok = !failed;
  const file = writeReport('pcb-route', report);
  CLI.print(
    OPERATION,
    Object.assign({ report: file }, report),
    failed ? { code: 'ROUTE_FAILED', message: 'see data.crossings and data.written.failed' } : null
  );
} catch (err) {
  CLI.fail(OPERATION, err);
}
