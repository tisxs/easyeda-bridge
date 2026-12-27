'use strict';
const fs = require('fs');
const path = require('path');
const CLI = require('./lib/cli');
const { artifactDir } = require('./lib/artifacts');
const { simplify, statsOf, comparePair, compareExpected } = require('./lib/netlist');
const { timestamp } = require('./lib/tasks');
const { READY } = require('./lib/snippets');

const OPERATION = 'netlist';

const SNIPPET = `
${READY}
const pages = await pagesOf();
for (const page of pages) await openActive(page.uuid);
await requireSchematicConsistent();
const f = await eda.sch_ManufactureData.getNetlistFile('netlist', 'EasyEDA');
if (!f) throw new Error('getNetlistFile returned no file');
return { name: f.name || 'netlist', size: f.size, text: await f.text() };
`;

try {
  const args = CLI.parseArgs(process.argv.slice(2));
  if (!args.project && !args.session) {
    const err = new Error('usage: node netlist.js (--project <path> | --session <id>) [--pair U1,U2] [--out file]');
    err.code = 'USAGE';
    throw err;
  }
  const payload = CLI.withProject(args, (bin, session) =>
    CLI.invoke(bin, session, SNIPPET, { timeout: Number(args.timeout) || 120000 })
  );

  const raw = JSON.parse(payload.text);
  const simplified = simplify(raw);
  const stats = statsOf(simplified);
  const outDir = artifactDir('reports');
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = timestamp();
  const rawFile = path.resolve(args.out || path.join(outDir, `netlist-${stamp}.json`));
  fs.writeFileSync(rawFile, `${JSON.stringify(raw, null, 2)}\n`);
  const simpleFile = path.join(outDir, `netlist-simple-${stamp}.json`);
  fs.writeFileSync(simpleFile, `${JSON.stringify(simplified, null, 2)}\n`);

  const result = { rawFile, simpleFile, bytes: payload.size, stats, problems: [] };
  if (args.expect) {
    const expected = JSON.parse(fs.readFileSync(path.resolve(args.expect), 'utf8'));
    if (args.pair) throw new Error('--expect and --pair are mutually exclusive');
    result.problems = compareExpected(simplified, expected.nets, expected.noConnect);
  } else if (args.pair) {
    const [refA, refB] = String(args.pair).split(',').map((s) => s.trim());
    result.pair = { refA, refB };
    result.problems = comparePair(simplified, refA, refB);
  } else {
    for (const item of stats.unnamedPins) result.problems.push({ type: 'UNCONNECTED_PIN', member: item });
  }
  if (!stats.pins) result.problems.push({type:'EMPTY_NETLIST'});
  result.ok = result.problems.length === 0;

  CLI.print(
    OPERATION,
    result,
    result.ok ? null : { code: 'NETLIST_MISMATCH', message: `${result.problems.length} connectivity problem(s); see data.problems` }
  );
} catch (err) {
  CLI.fail(OPERATION, err);
}
