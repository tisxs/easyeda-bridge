'use strict';
const fs = require('fs');
const path = require('path');

function loadPlan(file) {
  const abs = path.resolve(file);
  const plan = JSON.parse(fs.readFileSync(abs, 'utf8'));
  validatePlan(plan);
  return plan;
}

function isNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function validatePlan(plan) {
  const errors = [];
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    throw new Error('plan must be a JSON object');
  }
  for (const [index, item] of (plan.components || []).entries()) {
    if (!item.deviceName) errors.push(`components[${index}].deviceName is required`);
    if (!item.designator) errors.push(`components[${index}].designator is required`);
    if (!isNumber(item.x) || !isNumber(item.y)) errors.push(`components[${index}] needs finite x/y`);
  }
  for (const [index, item] of (plan.netFlags || []).entries()) {
    if (!item.net) errors.push(`netFlags[${index}].net is required`);
    if (!isNumber(item.x) || !isNumber(item.y)) errors.push(`netFlags[${index}] needs finite x/y`);
  }
  for (const [index, item] of (plan.wires || []).entries()) {
    const points = item.points;
    if (!Array.isArray(points) || points.length < 2) {
      errors.push(`wires[${index}].points needs at least two [x,y] pairs`);
      continue;
    }
    for (const [pointIndex, point] of points.entries()) {
      if (!Array.isArray(point) || point.length !== 2 || !isNumber(point[0]) || !isNumber(point[1])) {
        errors.push(`wires[${index}].points[${pointIndex}] must be [x,y] numbers`);
      }
    }
    for (let i = 0; i + 1 < points.length; i += 1) {
      const a = points[i];
      const b = points[i + 1];
      if (!isNumber(a[0]) || !isNumber(b[0])) continue;
      if (a[0] === b[0] && a[1] === b[1]) errors.push(`wires[${index}] segment ${i} has zero length`);
      else if (a[0] !== b[0] && a[1] !== b[1]) errors.push(`wires[${index}] segment ${i} is not orthogonal`);
    }
  }
  if (errors.length) {
    const err = new Error(`invalid plan:\n${errors.slice(0, 20).join('\n')}`);
    err.code = 'PLAN_INVALID';
    throw err;
  }
  return plan;
}

// --args travels on the Windows command line (~32 KB limit), so keep each
// invocation well below it and send the remainder in follow-up invocations.
function chunkBySize(items, maxChars) {
  const limit = maxChars || 9000;
  const chunks = [];
  let current = [];
  let size = 0;
  for (const item of items || []) {
    const itemSize = JSON.stringify(item).length + 1;
    if (current.length && size + itemSize > limit) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(item);
    size += itemSize;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

module.exports = { loadPlan, validatePlan, chunkBySize };
