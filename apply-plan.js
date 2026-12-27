'use strict';
const path = require('path');
const CLI = require('./lib/cli');
const { artifactDir } = require('./lib/artifacts');
const snippets = require('./lib/snippets');
const { loadPlan, chunkBySize } = require('./lib/plans');
const { runDrc, runCapture, writeReport, writeBase64 } = require('./lib/tasks');

const OPERATION = 'apply_plan';
const PHASES = [
  { key: 'components', snippet: snippets.place, resultKey: 'placed' },
  { key: 'netFlags', snippet: snippets.netflag, resultKey: 'flags' },
  { key: 'wires', snippet: snippets.wire, resultKey: 'wires' }
];

try {
  const args = CLI.parseArgs(process.argv.slice(2));
  if ((!args.project && !args.session) || !args.plan) {
    const err = new Error('usage: node apply-plan.js (--project <path> | --session <id>) --plan <json> [--capture] [--skip-drc] [--keep]');
    err.code = 'USAGE';
    throw err;
  }
  const plan = loadPlan(args.plan);
  const timeout = Number(args.timeout) || 300000;
  const report = { batches: 0, phases: {}, failures: [] };

  CLI.withProject(args, (bin, session) => {
    for (const phase of PHASES) {
      const items = plan[phase.key] || [];
      if (!items.length) continue;
      const summary = { items: [], failed: [], batches: 0 };
      for (const chunk of chunkBySize(items, 9000)) {
        const res = CLI.invoke(bin, session, phase.snippet(), {
          args: { plan: Object.assign({}, plan, { [phase.key]: chunk }) },
          timeout
        });
        summary.batches += 1;
        summary.items.push(...((res && res[phase.resultKey]) || []));
        summary.failed.push(...((res && res.failed) || []));
        if (res && res.saveError) summary.saveError = res.saveError;
        if (res && res.persistError) summary.persistError = res.persistError;
        if (!res || res.ok !== true || res.saveError || res.persistError) {
          summary.failed.push({type:'BATCH_NOT_CONFIRMED',batch:summary.batches});
          break;
        }
      }
      summary.count = summary.items.length;
      report.phases[phase.key] = summary;
      report.batches += summary.batches;
      for (const failure of summary.failed) report.failures.push({ phase: phase.key, failure });
      if (summary.failed.length) break;
    }
    // Source barriers have completed; verify in the same owned session.
    if (report.failures.length === 0 && (!args['skip-drc'] || args.capture)) {
      if (!args['skip-drc']) {
        report.drc = runDrc(bin, session, Number(args['drc-timeout']) || 180000);
      }
      if (args.capture) {
        const doc = args.capture === 'pcb' ? 'pcb' : 'sch';
        const payload = runCapture(bin, session, { doc, pageIndex: 0, timeout: 120000 });
        report.screenshot = writeBase64(
          path.resolve(artifactDir('screenshots')),
          payload.name || (doc === 'pcb' ? 'pcb' : 'sch-page-1'),
          payload
        );
      }
    }
    report.ok = report.failures.length === 0 && (!report.drc || report.drc.passed);
    return report;
  });

  const drcFailed = report.drc && !report.drc.passed;
  const ok = report.failures.length === 0 && !drcFailed;
  report.ok = ok;
  const file = writeReport('apply-plan', report);
  CLI.print(
    OPERATION,
    Object.assign({ report: file }, report),
    ok ? null : { code: 'APPLY_INCOMPLETE', message: 'apply finished with failures; see data.failures and data.drc' }
  );
} catch (err) {
  CLI.fail(OPERATION, err);
}
