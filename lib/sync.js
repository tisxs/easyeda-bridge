'use strict';

// Missing interfaces and ok:false are failures, never a reason to use sleep.
const SYNC = `
async function requireProjectReady() {
  if (typeof eda.dmt_Project?.waitForReady !== 'function') throw new Error('UNSUPPORTED_CAPABILITY: DMT_Project.waitForReady');
  const deadline=Date.now()+60000;
  do {
    if (await eda.dmt_Project.waitForReady(undefined, Math.max(1,deadline-Date.now())) === true) return;
    if(Date.now()>=deadline) break;
    await new Promise(resolve=>setTimeout(resolve,250));
  } while(true);
  throw new Error('PROJECT_NOT_READY');
}
async function requireSchematicConsistent() {
  if (typeof eda.sch_Document?.waitForAllDocsConsistent !== 'function') throw new Error('UNSUPPORTED_CAPABILITY: SCH_Document.waitForAllDocsConsistent (4.1.118+)');
  const result = await eda.sch_Document.waitForAllDocsConsistent({timeoutMs:60000});
  if (result?.ok !== true) throw new Error('SCHEMATIC_NOT_CONSISTENT: ' + JSON.stringify(result));
  return result;
}
async function requirePersisted(projectId) {
  if (typeof eda.sch_SourceDocument?.waitForPersistReady !== 'function') throw new Error('UNSUPPORTED_CAPABILITY: SCH_SourceDocument.waitForPersistReady (4.1.106+)');
  const result = await eda.sch_SourceDocument.waitForPersistReady({projectId, timeoutMs:60000});
  if (result?.ok !== true) throw new Error('PERSISTENCE_FAILED: ' + JSON.stringify(result));
  return result;
}
`;
module.exports = { SYNC };
