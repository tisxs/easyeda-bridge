'use strict';
const CLI = require('./cli');
const { loadPlan, chunkBySize } = require('./plans');

function requireProjectAndPlan(args, operation) {
  if ((!args.project && !args.session) || !args.plan) {
    const err = new Error(`usage: node ${operation}.js (--project <path> | --session <id>) --plan <json> [--keep] [--timeout ms]`);
    err.code = 'USAGE';
    throw err;
  }
}

function runBatches(args, options) {
  requireProjectAndPlan(args, options.operation);
  const plan = loadPlan(args.plan);
  const timeout = Number(args.timeout) || 300000;
  const summary = { items: [], failed: [], batches: 0 };
  CLI.withProject(args, (bin, session) => {
    for (const chunk of chunkBySize(plan[options.key], 9000)) {
      const res = CLI.invoke(bin, session, options.snippet(), {
        args: { plan: Object.assign({}, plan, { [options.key]: chunk }) },
        timeout
      });
      summary.batches += 1;
      summary.items.push(...((res && res[options.resultKey]) || []));
      summary.failed.push(...((res && res.failed) || []));
      if (res && res.saveError) summary.saveError = res.saveError;
      if (res && res.persistError) summary.persistError = res.persistError;
      if (!res || res.ok !== true || res.saveError || res.persistError) {
        summary.failed.push({type:'BATCH_NOT_CONFIRMED',batch:summary.batches});
        break;
      }
    }
    summary.ok = summary.failed.length === 0 && !summary.saveError && !summary.persistError;
    return summary;
  });
  summary.count = summary.items.length;
  return summary;
}

function finish(operation, summary) {
  CLI.print(
    operation,
    summary,
    summary.failed.length
      ? { code: 'BATCH_INCOMPLETE', message: `${summary.failed.length} item(s) failed; see data.failed` }
      : null
  );
}

module.exports = { runBatches, finish, requireProjectAndPlan };
