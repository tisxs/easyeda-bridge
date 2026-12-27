'use strict';
const os = require('os');
const path = require('path');
const fs = require('fs');

// Keep runtime output outside the source checkout. Override for redirected desktops.
function artifactRoot() {
  return path.resolve(process.env.EASYEDA_BRIDGE_ARTIFACTS || path.join(os.homedir(), 'Desktop', 'easyeda-bridge-artifacts'));
}
function artifactDir(kind) {
  if (!/^[a-z][a-z0-9-]*$/.test(kind)) throw new Error('invalid artifact category');
  const dir = path.join(artifactRoot(), kind);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
module.exports = { artifactRoot, artifactDir };
