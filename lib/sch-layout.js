'use strict';

module.exports = function schLayoutSnippet() {
  return `
function stateOf(obj, key) {
  try {
    const fn = obj && obj['getState_' + key];
    return typeof fn === 'function' ? fn.call(obj) : undefined;
  } catch (e) { return undefined; }
}
function unwrap(result, what) {
  if (!result || result.ok === false) {
    throw new Error(what + ' failed: ' + JSON.stringify((result && result.error) || result));
  }
  return result.value === undefined ? result : result.value;
}
function finite(value) { return typeof value === 'number' && Number.isFinite(value); }
function samePoint(a, b) { return !!a && !!b && Math.abs(a[0] - b[0]) < 0.001 && Math.abs(a[1] - b[1]) < 0.001; }
function translatePoint(point, dx, dy) { return [point[0] + dx, point[1] + dy]; }
function translateRect(rect, dx, dy) {
  return rect ? { minX: rect.minX + dx, minY: rect.minY + dy, maxX: rect.maxX + dx, maxY: rect.maxY + dy } : null;
}
function inflate(rect, amount) {
  return { minX: rect.minX - amount, minY: rect.minY - amount, maxX: rect.maxX + amount, maxY: rect.maxY + amount };
}
function overlaps(a, b) {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
}
function inside(rect, area) {
  return rect.minX >= area.minX && rect.minY >= area.minY && rect.maxX <= area.maxX && rect.maxY <= area.maxY;
}
function parseLine(value) {
  let line = value;
  if (typeof line === 'string') {
    try { line = JSON.parse(line); } catch (e) { return []; }
  }
  if (!Array.isArray(line)) return [];
  if (line.length && typeof line[0] === 'number') {
    const points = [];
    for (let i = 0; i + 1 < line.length; i += 2) points.push([line[i], line[i + 1]]);
    return dedupe(points);
  }
  return dedupe(line.filter((p) => Array.isArray(p) && p.length >= 2).map((p) => [Number(p[0]), Number(p[1])]));
}
function pointOnSegment(point, a, b) {
  const cross = (point[0] - a[0]) * (b[1] - a[1]) - (point[1] - a[1]) * (b[0] - a[0]);
  if (Math.abs(cross) > 0.001) return false;
  return point[0] >= Math.min(a[0], b[0]) - 0.001 && point[0] <= Math.max(a[0], b[0]) + 0.001 &&
    point[1] >= Math.min(a[1], b[1]) - 0.001 && point[1] <= Math.max(a[1], b[1]) + 0.001;
}
function pointOnLine(point, line) {
  for (let i = 0; i + 1 < line.length; i += 1) if (pointOnSegment(point, line[i], line[i + 1])) return true;
  return false;
}
function segmentRect(a, b, rect) {
  if (Math.abs(a[1] - b[1]) < 0.001) {
    return a[1] >= rect.minY && a[1] <= rect.maxY && Math.max(a[0], b[0]) > rect.minX && Math.min(a[0], b[0]) < rect.maxX;
  }
  if (Math.abs(a[0] - b[0]) < 0.001) {
    return a[0] >= rect.minX && a[0] <= rect.maxX && Math.max(a[1], b[1]) > rect.minY && Math.min(a[1], b[1]) < rect.maxY;
  }
  return false;
}
function segmentsIntersect(a, b, c, d) {
  if (Math.abs(a[0] - b[0]) < 0.001 && Math.abs(c[1] - d[1]) < 0.001) {
    return c[1] >= Math.min(a[1], b[1]) && c[1] <= Math.max(a[1], b[1]) &&
      a[0] >= Math.min(c[0], d[0]) && a[0] <= Math.max(c[0], d[0]);
  }
  if (Math.abs(a[1] - b[1]) < 0.001 && Math.abs(c[0] - d[0]) < 0.001) {
    return a[1] >= Math.min(c[1], d[1]) && a[1] <= Math.max(c[1], d[1]) &&
      c[0] >= Math.min(a[0], b[0]) && c[0] <= Math.max(a[0], b[0]);
  }
  return false;
}
function dedupe(points) {
  const out = [];
  for (const point of points) if (!out.length || !samePoint(out[out.length - 1], point)) out.push(point);
  return out;
}
function powerNet(net) { return /^(?:VCC|VDD|VEE|3V3|5V|12V|24V|\\+3V3|\\+5V|\\+12V|\\+24V)$/i.test(String(net || '')); }
function groundNet(net) { return /^(?:GND|AGND|DGND|PGND|VSS|AVSS|DVSS)$/i.test(String(net || '')); }
function labelRect(label) {
  const width = Math.max(12, String(label.net || '').length * 6);
  return { minX: label.x - width, minY: label.y - 5, maxX: label.x + width, maxY: label.y + 5 };
}
function outward(pin, distance) {
  if (pin.side === 'left') return [pin.x - distance, pin.y];
  if (pin.side === 'top') return [pin.x, pin.y + distance];
  if (pin.side === 'bottom') return [pin.x, pin.y - distance];
  return [pin.x + distance, pin.y];
}
function pageValue(value) {
  return value && typeof value === 'object' && 'value' in value ? value.value : value;
}

const plan = (__CLI__.args && __CLI__.args.plan) || {};
const dryRun = !!plan.dryRun;
const grid = Number(plan.grid) || 10;
const stub = Number(plan.stub) || 40;
const powerOffset = Number(plan.powerOffset) || 60;
const componentClearance = Number(plan.componentClearance) || 20;
const labelClearance = Number(plan.labelClearance) || grid * 2;
const out = { dryRun, moves: plan.moves || [], removed: [], connected: [], failed: [] };

await eda.dmt_Project.waitForReady();
const pages = await eda.dmt_Schematic.getAllSchematicPagesInfo();
const schs = await eda.dmt_Schematic.getAllSchematicsInfo();
const sch = schs.find((s) => s.name === plan.schematicName) || schs[0];
const page = pages.find((p) => p.name === plan.pageName) || pages[0];
if (!sch || !page) throw new Error('schematic page not found');
const identity = { projectId: sch.parentProjectUuid, schematicName: sch.name, pageName: page.name };
const tab = await eda.dmt_EditorControl.openDocument(page.uuid);
if (!tab) throw new Error('openDocument failed');
await eda.dmt_EditorControl.activateDocument(tab);
if (!(await eda.dmt_EditorControl.waitForDocumentReady(tab, 60000))) throw new Error('document not ready');

async function readSnapshot() {
  const components = [];
  for (const c of await eda.sch_PrimitiveComponent.getAll() || []) {
    const ref = stateOf(c, 'Designator');
    if (!ref) continue;
    const id = stateOf(c, 'PrimitiveId');
    const geometry = unwrap(await eda.sch_SourcePin.getGeometry({ ...identity, primitiveId: id }), 'getGeometry ' + ref);
    const pins = (geometry || []).map((p) => ({ number: String(p.pinNumber), name: p.pinName, x: p.x, y: p.y, side: p.side }));
    components.push({
      id, ref,
      x: stateOf(c, 'X'), y: stateOf(c, 'Y'), rotation: stateOf(c, 'Rotation') || 0,
      pins,
      body: pins.length ? pins[0].bodyBBox || geometry[0].bodyBBox : null
    });
  }
  const wires = [];
  for (const w of await eda.sch_PrimitiveWire.getAll() || []) {
    const line = parseLine(stateOf(w, 'Line') || stateOf(w, 'Polyline'));
    if (line.length >= 2) wires.push({ id: stateOf(w, 'PrimitiveId'), net: stateOf(w, 'Net') || '', line });
  }
  const labels = [];
  for (const a of await eda.sch_PrimitiveAttribute.getAll() || []) {
    if (stateOf(a, 'Key') !== 'Name') continue;
    const x = stateOf(a, 'X');
    const y = stateOf(a, 'Y');
    const net = stateOf(a, 'Value');
    if (!finite(x) || !finite(y) || !net) continue;
    const wire = wires.find((w) => w.net === net && pointOnLine([x, y], w.line));
    if (wire) labels.push({ id: stateOf(a, 'PrimitiveId'), net, x, y, rotation: stateOf(a, 'Rotation') || 0, wireId: wire.id });
  }
  return { components, wires, labels };
}

function pinTouches(wire, components) {
  const touches = [];
  const endpoints = [wire.line[0], wire.line[wire.line.length - 1]];
  for (const component of components) {
    for (const pin of component.pins) {
      if (endpoints.some((point) => samePoint(point, [pin.x, pin.y]))) touches.push({ ref: component.ref, pin: pin.number });
    }
  }
  return touches;
}

function labelsOnWire(labels, wire) {
  return labels.filter((label) => label.wireId === wire.id || (label.net === wire.net && pointOnLine([label.x, label.y], wire.line)));
}

function validate(snapshot) {
  const errors = [];
  const warnings = [];
  const width = Number(pageValue(page.titleBlockData && page.titleBlockData.Width)) || 1170;
  const height = Number(pageValue(page.titleBlockData && page.titleBlockData.Height)) || 825;
  const drawingArea = plan.drawingArea || { minX: 40, minY: Math.min(240, height * 0.3), maxX: width - 40, maxY: height - 40 };
  const titleBlock = plan.titleBlock || { minX: width * 0.38, minY: 0, maxX: width, maxY: 200 };
  for (const component of snapshot.components) {
    if (!component.body) continue;
    if (!inside(component.body, drawingArea)) errors.push({ type: 'OUTSIDE_DRAWING_AREA', ref: component.ref, body: component.body, drawingArea });
    if (overlaps(component.body, titleBlock)) errors.push({ type: 'TITLE_BLOCK_OVERLAP', ref: component.ref, body: component.body, titleBlock });
    if (Math.abs(component.x / grid - Math.round(component.x / grid)) > 0.001 || Math.abs(component.y / grid - Math.round(component.y / grid)) > 0.001) {
      errors.push({ type: 'COMPONENT_OFF_GRID', ref: component.ref, x: component.x, y: component.y, grid });
    }
  }
  for (let i = 0; i < snapshot.components.length; i += 1) {
    const a = snapshot.components[i];
    if (!a.body) continue;
    for (let j = i + 1; j < snapshot.components.length; j += 1) {
      const b = snapshot.components[j];
      if (b.body && overlaps(a.body, inflate(b.body, componentClearance))) {
        errors.push({ type: 'COMPONENT_CLEARANCE', refs: [a.ref, b.ref], clearance: componentClearance });
      }
    }
  }
  for (const wire of snapshot.wires) {
    for (let i = 0; i + 1 < wire.line.length; i += 1) {
      const a = wire.line[i];
      const b = wire.line[i + 1];
      if (samePoint(a, b)) errors.push({ type: 'ZERO_LENGTH_WIRE', id: wire.id, net: wire.net, segment: i });
      else if (Math.abs(a[0] - b[0]) > 0.001 && Math.abs(a[1] - b[1]) > 0.001) errors.push({ type: 'NON_ORTHOGONAL_WIRE', id: wire.id, net: wire.net, segment: i });
      for (const component of snapshot.components) {
        if (component.body && segmentRect(a, b, component.body)) errors.push({ type: 'WIRE_CROSSES_SYMBOL', id: wire.id, net: wire.net, ref: component.ref, segment: i });
      }
    }
  }
  for (let i = 0; i < snapshot.wires.length; i += 1) {
    const a = snapshot.wires[i];
    for (let j = i + 1; j < snapshot.wires.length; j += 1) {
      const b = snapshot.wires[j];
      if (!a.net || !b.net || a.net === b.net) continue;
      let crossing = false;
      for (let m = 0; m + 1 < a.line.length && !crossing; m += 1) {
        for (let n = 0; n + 1 < b.line.length && !crossing; n += 1) crossing = segmentsIntersect(a.line[m], a.line[m + 1], b.line[n], b.line[n + 1]);
      }
      if (crossing) errors.push({ type: 'DIFFERENT_NETS_CROSS', wires: [a.id, b.id], nets: [a.net, b.net] });
    }
  }
  for (const label of snapshot.labels) {
    const rect = labelRect(label);
    if (!inside(rect, drawingArea)) errors.push({ type: 'LABEL_OUTSIDE_DRAWING_AREA', id: label.id, net: label.net });
    if (overlaps(rect, titleBlock)) errors.push({ type: 'LABEL_TITLE_BLOCK_OVERLAP', id: label.id, net: label.net });
    for (const component of snapshot.components) {
      if (component.body && overlaps(rect, inflate(component.body, labelClearance))) {
        errors.push({ type: 'LABEL_SYMBOL_CLEARANCE', id: label.id, net: label.net, ref: component.ref, clearance: labelClearance });
      }
    }
    if (!snapshot.wires.some((wire) => wire.net === label.net && pointOnLine([label.x, label.y], wire.line))) {
      errors.push({ type: 'LABEL_NOT_ON_WIRE', id: label.id, net: label.net, x: label.x, y: label.y });
    }
  }
  for (let i = 0; i < snapshot.labels.length; i += 1) {
    for (let j = i + 1; j < snapshot.labels.length; j += 1) {
      if (overlaps(labelRect(snapshot.labels[i]), labelRect(snapshot.labels[j]))) {
        errors.push({ type: 'LABEL_OVERLAP', labels: [snapshot.labels[i].id, snapshot.labels[j].id], nets: [snapshot.labels[i].net, snapshot.labels[j].net] });
      }
    }
  }
  for (const component of snapshot.components) {
    const powerLabels = [];
    const groundLabels = [];
    for (const pin of component.pins) {
      const wire = snapshot.wires.find((w) => samePoint(w.line[0], [pin.x, pin.y]) || samePoint(w.line[w.line.length - 1], [pin.x, pin.y]));
      if (!wire) continue;
      for (const label of labelsOnWire(snapshot.labels, wire)) {
        if (powerNet(label.net)) powerLabels.push(label);
        if (groundNet(label.net)) groundLabels.push(label);
      }
    }
    if (powerLabels.length && groundLabels.length) {
      const power = powerLabels[0];
      const ground = groundLabels[0];
      if (Math.abs(power.x - ground.x) > 0.001 || ground.y >= power.y) {
        warnings.push({ type: 'POWER_GROUND_ALIGNMENT', ref: component.ref, power: { x: power.x, y: power.y }, ground: { x: ground.x, y: ground.y } });
      }
    }
  }
  return { ok: errors.length === 0, errors, warnings, counts: { components: snapshot.components.length, wires: snapshot.wires.length, labels: snapshot.labels.length } };
}

const before = await readSnapshot();
const moving = new Map();
for (const move of out.moves) {
  if (!move || !move.designator || !finite(move.x) || !finite(move.y)) throw new Error('each move needs designator, x and y');
  if (moving.has(move.designator)) throw new Error('duplicate move: ' + move.designator);
  const component = before.components.find((c) => c.ref === move.designator);
  if (!component) throw new Error('component not found: ' + move.designator);
  moving.set(move.designator, { component, x: move.x, y: move.y, dx: move.x - component.x, dy: move.y - component.y });
}
const removedWireIds = new Set();
const removedLabelIds = new Set();
const connectedPins = new Map();
const netOverrides = new Map();
const preflight = [];
for (const wire of before.wires) {
  const touches = pinTouches(wire, before.components);
  const owned = touches.some((touch) => moving.has(touch.ref));
  if (!owned) continue;
  const labels = labelsOnWire(before.labels, wire);
  if (touches.length !== 1 || labels.length === 0) {
    preflight.push({ type: 'UNSUPPORTED_SHARED_WIRE', id: wire.id, net: wire.net, touches, labels: labels.map((l) => l.id) });
    continue;
  }
  removedWireIds.add(wire.id);
  for (const label of labels) removedLabelIds.add(label.id);
  const touch = touches[0];
  if (!connectedPins.has(touch.ref)) connectedPins.set(touch.ref, new Set());
  connectedPins.get(touch.ref).add(touch.pin);
  netOverrides.set(touch.ref + ':' + touch.pin, wire.net);
}

function movedComponents(components) {
  return components.map((component) => {
    const move = moving.get(component.ref);
    if (!move) return component;
    return {
      ...component, x: move.x, y: move.y,
      body: translateRect(component.body, move.dx, move.dy),
      pins: component.pins.map((pin) => ({ ...pin, x: pin.x + move.dx, y: pin.y + move.dy }))
    };
  });
}

function makeConnections(components) {
  const operations = [];
  for (const component of components) {
    if (!moving.has(component.ref)) continue;
    const rightPins = component.pins.filter((pin) => pin.side === 'right');
    const powerX = rightPins.length ? Math.max(...rightPins.map((pin) => pin.x)) + stub : (component.body ? component.body.maxX + stub : component.x + stub);
    const positive = component.pins.filter((pin) => powerNet(netOverrides.get(component.ref + ':' + pin.number) || pin.name));
    const grounds = component.pins.filter((pin) => groundNet(netOverrides.get(component.ref + ':' + pin.number) || pin.name));
    for (const pin of component.pins) {
      const key = component.ref + ':' + pin.number;
      const mapped = plan.netMap && plan.netMap[component.ref] && plan.netMap[component.ref][pin.number];
      const wasConnected = connectedPins.has(component.ref) && connectedPins.get(component.ref).has(pin.number);
      if (!plan.connectAll && !wasConnected && !mapped) continue;
      const net = mapped || netOverrides.get(key) || pin.name || ('N_' + pin.number);
      let line;
      let labelPoint;
      if (plan.alignPower !== false && (powerNet(net) || groundNet(net)) && component.body) {
        const list = groundNet(net) ? grounds : positive;
        const index = Math.max(0, list.findIndex((item) => item.number === pin.number));
        const targetY = groundNet(net)
          ? component.body.minY - powerOffset - index * grid * 2
          : component.body.maxY + powerOffset + index * grid * 2;
        const exit = outward(pin, stub);
        labelPoint = [powerX, targetY];
        line = dedupe([[pin.x, pin.y], exit, [exit[0], targetY], labelPoint]);
      } else {
        labelPoint = outward(pin, stub);
        line = [[pin.x, pin.y], labelPoint];
      }
      operations.push({ ref: component.ref, pin: pin.number, net, line, label: { x: labelPoint[0], y: labelPoint[1], rotation: 0 } });
    }
  }
  return operations;
}

function simulation(components, operations) {
  const wires = before.wires.filter((wire) => !removedWireIds.has(wire.id)).map((wire) => ({ ...wire }));
  const labels = before.labels.filter((label) => !removedLabelIds.has(label.id)).map((label) => ({ ...label }));
  for (const op of operations) {
    const wireId = 'planned-wire:' + op.ref + ':' + op.pin;
    wires.push({ id: wireId, net: op.net, line: op.line });
    labels.push({ id: 'planned-label:' + op.ref + ':' + op.pin, net: op.net, ...op.label, wireId });
  }
  return { components, wires, labels };
}

const simulatedComponents = movedComponents(before.components);
const plannedOperations = makeConnections(simulatedComponents);
out.validation = validate(simulation(simulatedComponents, plannedOperations));
out.preflight = preflight;
out.planned = plannedOperations;
if (preflight.length) out.validation.errors.push(...preflight);
out.validation.ok = out.validation.errors.length === 0;
out.ok = out.validation.ok;
if (dryRun || !moving.size || !out.validation.ok) return out;

for (const label of before.labels) {
  if (!removedLabelIds.has(label.id)) continue;
  unwrap(await eda.sch_SourcePrimitiveAttribute.removeNetLabel({ ...identity, primitiveId: label.id }), 'removeNetLabel');
  out.removed.push({ kind: 'netLabel', id: label.id, net: label.net });
}
for (const wire of before.wires) {
  if (!removedWireIds.has(wire.id)) continue;
  unwrap(await eda.sch_SourcePrimitiveWire.remove({ ...identity, primitiveId: wire.id }), 'removeWire');
  out.removed.push({ kind: 'wire', id: wire.id, net: wire.net });
}
for (const [ref, move] of moving) {
  unwrap(await eda.sch_SourcePrimitiveComponent.update({ ...identity, primitiveId: move.component.id, x: move.x, y: move.y }), 'moveComponent ' + ref);
}
await new Promise((resolve) => setTimeout(resolve, 800));
const movedSnapshot = await readSnapshot();
const operations = makeConnections(movedSnapshot.components);
for (const op of operations) {
  try {
    const wire = unwrap(await eda.sch_SourcePrimitiveWire.add({ ...identity, net: op.net, line: op.line }), 'addWire ' + op.ref + ':' + op.pin);
    const label = unwrap(await eda.sch_SourcePrimitiveAttribute.addNetLabel({ ...identity, net: op.net, ...op.label }), 'addNetLabel ' + op.ref + ':' + op.pin);
    out.connected.push({ ...op, wireId: wire.primitiveId || null, labelId: label.primitiveId || null });
  } catch (e) {
    out.failed.push({ ref: op.ref, pin: op.pin, net: op.net, error: String(e && e.message || e) });
  }
}
if (plan.save !== false) {
  try { if (await eda.sch_Document.save() !== true) throw new Error('schematic save returned false'); } catch (e) { out.saveError = String(e && e.message || e); }
}
try {
  const persisted = await eda.sch_SourceDocument.waitForPersistReady({ projectId: identity.projectId, timeoutMs: 60000 });
  if (!persisted || persisted.ok === false) out.persistError = (persisted && persisted.error) || 'persist failed';
} catch (e) { out.persistError = String(e && e.message || e); }
try { await eda.sch_Document.waitForAllDocsConsistent(); } catch (e) { }
await new Promise((resolve) => setTimeout(resolve, 1500));
out.validation = validate(await readSnapshot());
out.ok = out.failed.length === 0 && out.validation.ok && !out.saveError && !out.persistError;
return out;
`;
};
