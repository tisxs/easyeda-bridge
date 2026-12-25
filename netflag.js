'use strict';
const CLI = require('./lib/cli');
const snippets = require('./lib/snippets');
const { runBatches, finish } = require('./lib/batch');

const OPERATION = 'add_net_flags';

try {
  const args = CLI.parseArgs(process.argv.slice(2));
  const summary = runBatches(args, {
    operation: 'netflag',
    key: 'netFlags',
    resultKey: 'flags',
    snippet: snippets.netflag
  });
  finish(OPERATION, summary);
} catch (err) {
  CLI.fail(OPERATION, err);
}
