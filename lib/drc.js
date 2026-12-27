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
  return `
if (typeof eda.pcb_Drc.checkDetailed === 'function') {
  const result = await eda.pcb_Drc.checkDetailed({includeGroups:true});
  const recognized = !!result && ['passed','failed','incomplete','notChecked','checking'].includes(result.state) &&
    Number.isInteger(result.totalCount) && result.totalCount >= 0 && Number.isInteger(result.failedItems) && result.failedItems >= 0 && Array.isArray(result.violations);
  return {passed: recognized && result.state === 'passed' && result.failedItems === 0 && result.totalCount === 0 && result.violations.length === 0,
    recognized, method:'checkDetailed', result};
}
const groups = await eda.pcb_Drc.check(true, false, true);
const gate = await eda.pcb_Drc.check(true, false, false);
return { passed: false, error:'DRC_COMPLETENESS_UNVERIFIED: checkDetailed requires 4.1.93+',
  gate, groups, groupCount: Array.isArray(groups) ? groups.length : null,
  recognized: typeof gate === 'boolean' && Array.isArray(groups) };`;
}
module.exports = { normalizeDrc, pcbDrcSnippet };
