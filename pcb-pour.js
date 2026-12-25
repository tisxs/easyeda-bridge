'use strict';
const fs = require('fs');
const path = require('path');
const CLI = require('./lib/cli');
const pourSnippet = require('./lib/pour');
const { runCapture, writeBase64, writeReport } = require('./lib/tasks');

const OPERATION = 'pcb_pour';

function rectOf(outline) {
  const p = outline.polygon || outline;
  if (p[0] !== 'R') throw new Error(`unsupported outline shape: ${p[0]}`);
  const [, x, y, width, height] = p;
  return { minX: Math.min(x, x + width), maxX: Math.max(x, x + width), minY: Math.min(y - height, y), maxY: Math.max(y - height, y) };
}

function edgeCheck(rect, geometry, limit) {
  const items = [];
  const distance = (x, y) => Math.min(x - rect.minX, rect.maxX - x, y - rect.minY, rect.maxY - y);
  for (const line of geometry.lines) {
    for (const [x, y] of [[line.x1, line.y1], [line.x2, line.y2]]) {
      items.push({ kind: 'track', net: line.net, layer: line.layer, x, y, distance: distance(x, y) - (line.width || 0) / 2 });
    }
  }
  for (const via of geometry.vias) {
    items.push({ kind: 'via', net: via.net, x: via.x, y: via.y, distance: distance(via.x, via.y) - (via.diameter || 0) / 2 });
  }
  for (const pad of geometry.pads) {
    items.push({ kind: 'pad', ref: `${pad.ref}.${pad.pad}`, net: pad.net, x: pad.x, y: pad.y, distance: distance(pad.x, pad.y) });
  }
  items.sort((a, b) => a.distance - b.distance);
  return {
    boardRect: rect,
    limit,
    minimum: items[0] || null,
    violations: items.filter((i) => i.distance < limit),
    checked: items.length
  };
}

try {
  const args = CLI.parseArgs(process.argv.slice(2));
  if (!args.session) {
    const err = new Error('usage: node pcb-pour.js --session <可见会话ID> [--plan <json>] [--check-only] [--capture]');
    err.code = 'USAGE';
    throw err;
  }
  const plan = args.plan ? JSON.parse(fs.readFileSync(path.resolve(args.plan), 'utf8')) : {};
  if (args['check-only']) plan.checkOnly = true;
  const bin = CLI.findCli(args.cli);
  const result = CLI.invoke(bin, args.session, pourSnippet(), { args: { plan }, timeout: Number(args.timeout) || 300000 });

  const rect = rectOf(result.outline);
  const report = {
    outline: result.outline,
    pours: result.pours,
    failed: result.failed,
    saveError: result.saveError,
    edge: edgeCheck(rect, result.geometry, Number(args['edge-limit']) || 10)
  };
  if (args.capture) {
    const shot = runCapture(bin, args.session, { doc: 'pcb', pageIndex: 0, timeout: 120000 });
    report.screenshot = writeBase64(path.join(CLI.ROOT, 'screenshots'), shot.name || 'pcb', shot);
  }
  const emptyPour = result.pours.filter((p) => p.filled !== true);
  report.ok = result.failed.length === 0 && report.edge.violations.length === 0 && (plan.checkOnly || emptyPour.length === 0);
  const file = writeReport('pcb-pour', report);
  CLI.print(
    OPERATION,
    Object.assign({ report: file }, report),
    report.ok ? null : { code: 'POUR_OR_EDGE_FAILED', message: 'see data.failed, data.pours and data.edge.violations' }
  );
} catch (err) {
  CLI.fail(OPERATION, err);
}
