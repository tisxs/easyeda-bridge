'use strict';
const CLI = require('./lib/cli');
const snippets = require('./lib/snippets');
const { runBatches, finish } = require('./lib/batch');

const OPERATION = 'add_wires';

try {
  const args = CLI.parseArgs(process.argv.slice(2));
  const summary = runBatches(args, {
    operation: 'wire',
    key: 'wires',
    resultKey: 'wires',
    snippet: snippets.wire
  });
  finish(OPERATION, summary);
} catch (err) {
  CLI.fail(OPERATION, err);
}
