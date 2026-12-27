'use strict';

function simplify(raw) {
  if (!raw || !raw.components || typeof raw.components !== 'object' || Array.isArray(raw.components)) throw new Error('NETLIST_RESULT_UNRECOGNIZED: components map required');
  const parts = [];
  for (const [uid, comp] of Object.entries((raw && raw.components) || {})) {
    const props = comp.props || {};
    const pins = Object.create(null);
    for (const [number, pin] of Object.entries(comp.pinInfoMap || {})) {
      pins[number] = { name: pin.name, net: pin.net || '' };
    }
    parts.push({
      uid,
      ref: props.Designator || '',
      name: props.Name || '',
      footprint: props.FootprintName || props.Footprint || '',
      pins
    });
  }
  const nets = Object.create(null);
  for (const part of parts) {
    for (const [number, pin] of Object.entries(part.pins)) {
      if (!nets[pin.net]) nets[pin.net] = [];
      nets[pin.net].push(`${part.ref}.${number}`);
    }
  }
  return { parts, nets };
}

function statsOf(simplified) {
  const singlePinNets = [];
  const unnamedPins = [];
  let pinCount = 0;
  for (const [net, members] of Object.entries(simplified.nets)) {
    if (!net) unnamedPins.push(...members);
    else if (members.length === 1) singlePinNets.push({ net, member: members[0] });
  }
  for (const part of simplified.parts) pinCount += Object.keys(part.pins).length;
  return {
    parts: simplified.parts.length,
    pins: pinCount,
    nets: Object.keys(simplified.nets).length,
    singlePinNets,
    unnamedPins
  };
}

// Independent connectivity assertion: does not trust DRC, only the exported
// per-pin net assignments. Two parts must have identical pin numbers, equal
// nets per pin number, and every net must contain exactly the expected pair.
function comparePair(simplified, refA, refB) {
  const problems = [];
  if (!refA || !refB || refA === refB) return [{type:'INVALID_PAIR'}];
  for (const ref of [refA,refB]) if (simplified.parts.filter(p=>p.ref===ref).length>1) problems.push({type:'INVALID_OR_DUPLICATE_DESIGNATOR',ref});
  const a = simplified.parts.find((p) => p.ref === refA);
  const b = simplified.parts.find((p) => p.ref === refB);
  if (!a) problems.push({ type: 'PART_NOT_FOUND', ref: refA });
  if (!b) problems.push({ type: 'PART_NOT_FOUND', ref: refB });
  if (!a || !b) return problems;

  const numbers = [...new Set([...Object.keys(a.pins), ...Object.keys(b.pins)])].sort(
    (x, y) => Number(x) - Number(y)
  );
  if (!numbers.length) problems.push({type:'EMPTY_NETLIST'});
  for (const number of numbers) {
    const pinA = a.pins[number];
    const pinB = b.pins[number];
    if (!pinA) {
      problems.push({ type: 'MISSING_PIN', ref: refA, pin: number });
      continue;
    }
    if (!pinB) {
      problems.push({ type: 'MISSING_PIN', ref: refB, pin: number });
      continue;
    }
    if (pinA.net !== pinB.net) {
      problems.push({ type: 'NET_MISMATCH', pin: number, [refA]: pinA.net, [refB]: pinB.net });
    }
  }

  for (const [net, members] of Object.entries(simplified.nets)) {
    if (!net) {
      problems.push({ type: 'UNCONNECTED_PINS', members });
      continue;
    }
    const expected = numbers
      .filter((n) => a.pins[n] && a.pins[n].net === net)
      .map((n) => [`${refA}.${n}`, `${refB}.${n}`])
      .flat();
    const actual = [...members].sort();
    const wanted = [...new Set(expected)].sort();
    if (actual.join(',') !== wanted.join(',')) {
      problems.push({ type: 'NET_MEMBERS', net, expected: wanted, actual });
    }
  }
  return problems;
}

module.exports = { simplify, statsOf, comparePair };

// Schematic vs PCB: compare the actual per-pin net assignment on both sides.
function compareNetlists(sch, pcb) {
  const problems = [];
  const flatten = (simplified) => {
    const map = new Map();
    const refs = new Set();
    for (const part of simplified.parts) {
      if (!part.ref || refs.has(part.ref)) problems.push({type:'INVALID_OR_DUPLICATE_DESIGNATOR',ref:part.ref});
      refs.add(part.ref);
      for (const [number, pin] of Object.entries(part.pins)) {
        map.set(`${part.ref}.${number}`, pin.net || '');
      }
    }
    if (!map.size) problems.push({type:'EMPTY_NETLIST'});
    return map;
  };
  const a = flatten(sch);
  const b = flatten(pcb);
  for (const [key, net] of a) {
    if (!b.has(key)) problems.push({ type: 'MISSING_IN_PCB', pin: key, schematicNet: net });
    else if (b.get(key) !== net) {
      problems.push({ type: 'NET_MISMATCH', pin: key, schematicNet: net, pcbNet: b.get(key) });
    }
  }
  for (const [key, net] of b) {
    if (!a.has(key)) problems.push({ type: 'EXTRA_IN_PCB', pin: key, pcbNet: net });
  }
  return problems;
}

module.exports.compareNetlists = compareNetlists;

// Generic design intent, independent of the historic U1/U2 same-pin demo.
function compareExpected(simplified, expectedNets = {}, noConnect = []) {
  if (!expectedNets || typeof expectedNets!=='object' || Array.isArray(expectedNets) || !Array.isArray(noConnect) ||
      noConnect.some(x=>typeof x!=='string') || new Set(noConnect).size!==noConnect.length ||
      (!Object.keys(expectedNets).length && !noConnect.length)) throw new Error('explicit expected nets or noConnect pins are required');
  const problems = [], pins = new Map(), refs = new Set();
  for (const part of simplified.parts) {
    if (!part.ref || refs.has(part.ref)) problems.push({type:'INVALID_OR_DUPLICATE_DESIGNATOR',ref:part.ref});
    refs.add(part.ref);
    for (const [number,pin] of Object.entries(part.pins)) pins.set(`${part.ref}.${number}`,pin.net);
  }
  const claimed = new Set();
  for (const [net,members] of Object.entries(expectedNets)) {
    if (!net || !Array.isArray(members) || !members.length || members.some(m=>typeof m!=='string') || new Set(members).size!==members.length) {
      problems.push({type:'INVALID_EXPECTED_NET',net}); continue;
    }
    for (const member of members) {
      if (claimed.has(member)) problems.push({type:'DUPLICATE_EXPECTED_PIN',member});
      claimed.add(member);
      if (!pins.has(member)) problems.push({type:'MISSING_PIN',member});
      else if (pins.get(member)!==net) problems.push({type:'NET_MISMATCH',member,expected:net,actual:pins.get(member)});
    }
    const actual=simplified.nets[net] || [];
    if ([...actual].sort().join('\0')!==[...members].sort().join('\0')) problems.push({type:'NET_MEMBERS',net,expected:members,actual});
  }
  for (const member of noConnect) {
    if (claimed.has(member)) problems.push({type:'NC_CONFLICT',member});
    if (!pins.has(member)) problems.push({type:'MISSING_PIN',member});
    else if (pins.get(member)) problems.push({type:'NC_CONNECTED',member,net:pins.get(member)});
  }
  for (const [member,net] of pins) if (!net && !noConnect.includes(member)) problems.push({type:'UNCONNECTED_PIN',member});
  for (const [member,net] of pins) if (!claimed.has(member) && !noConnect.includes(member)) problems.push({type:'UNSPECIFIED_PIN',member,net});
  return problems;
}
module.exports.compareExpected = compareExpected;
