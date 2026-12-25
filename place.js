'use strict';
const CLI = require('./lib/cli');
const snippets = require('./lib/snippets');
const { runBatches, finish } = require('./lib/batch');

const OPERATION = 'place_components';

try {
  const args = CLI.parseArgs(process.argv.slice(2));
  const summary = runBatches(args, {
    operation: 'place',
    key: 'components',
    resultKey: 'placed',
    snippet: snippets.place
  });
  finish(OPERATION, summary);
} catch (err) {
  CLI.fail(OPERATION, err);
}
