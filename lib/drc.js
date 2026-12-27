'use strict';

// Self-contained: also executed in the editor. Unknown output must never pass.
function normalizeDrc(raw) {
  const counts = { fatalError: 0, error: 0, warn: 0, unknown: 0 };
  const violations = [];
  if (!Array.isArray(raw)) return { passed: false, counts: { ...counts, unknown: 1 }, violations: [], error: 'DRC_RESULT_UNRECOGNIZED', raw };
  for (const entry of raw) {
    const type = entry && typeof entry === 'object' ? entry.type : undefined;
    if (['fatalError', 'error', 'warn'].includes(type)) counts[type]++;
    else counts.unknown++;
    violations.push(entry);
  }
  return { passed: counts.fatalError + counts.error + counts.unknown === 0, counts, violations };
}
function pcbDrcSnippet() {
  // PCB verbose results are a grouped tree, unlike schematic flat violations.
  return `const groups = await eda.pcb_Drc.check(true, false, true);
const gate = await eda.pcb_Drc.check(true, false, false);
return { passed: gate === true && Array.isArray(groups) && groups.length === 0,
  gate, groups, groupCount: Array.isArray(groups) ? groups.length : null,
  recognized: typeof gate === 'boolean' && Array.isArray(groups) };`;
}
module.exports = { normalizeDrc, pcbDrcSnippet };
