'use strict';
const {SYNC}=require('./sync');

// Availability is not a claim that an operation succeeds in this project/mode.
const METHODS = {
  dmt_Project:['waitForReady','getCurrentProjectInfo','createProject'],
  dmt_EditorControl:['openDocument','activateDocument','waitForDocumentReady'],
  sch_SourceDocument:['waitForPersistReady'],
  sch_Document:['waitForAllDocsConsistent','save'],
  pcb_Document:['save','importChanges','startAutoRouting','getAutoJobStatus','getAutoJobLog','cancelAutoJob','getRatlines'],
  pcb_Drc:['checkDetailed','getCurrentRuleConfiguration','getNetRules','createDifferentialPair','getAllDifferentialPairs','createEqualLengthNetGroup','getAllEqualLengthNetGroups'],
  pcb_Net:['getNetLength','getNetlist'],
  pcb_ManufactureData:['getGerberFile','getNetlistFile','get3DFile']
};
function inspectSnippet(inspectPcb=false) {
  return `
${SYNC}
const methods=${JSON.stringify(METHODS)};
const capabilities=[];
for(const [group,names] of Object.entries(methods)) for(const method of names) capabilities.push({group,method,status:typeof eda[group]?.[method]==='function'?'present-unverified':'unavailable'});
const environment={};
for(const method of ['getEditorCurrentVersion','isClient','isOnlineMode','isHalfOfflineMode','isOfflineMode']) {
  if(typeof eda.sys_Environment?.[method]!=='function') throw new Error('environment interface missing: '+method);
  environment[method]=await eda.sys_Environment[method]();
}
const reads={};
if(${JSON.stringify(inspectPcb)}) {
  await requireProjectReady();
  const pcbs=await eda.dmt_Pcb.getAllPcbsInfo();
  if(!Array.isArray(pcbs)||pcbs.length!==1) throw new Error('exactly one PCB required');
  const tab=await eda.dmt_EditorControl.openDocument(pcbs[0].uuid);
  if(!tab||await eda.dmt_EditorControl.activateDocument(tab)!==true||await eda.dmt_EditorControl.waitForDocumentReady(tab,60000)!==true) throw new Error('PCB not ready');
  for(const method of ['getAllDifferentialPairs','getAllEqualLengthNetGroups','getCurrentRuleConfiguration','getNetRules']) {
    try {
      if(typeof eda.pcb_Drc?.[method]!=='function') {reads[method]={status:'unavailable'};continue;}
      const value=await eda.pcb_Drc[method]();
      reads[method]={status:value===undefined?'unknown-result':'call-returned',value};
    } catch(e) {reads[method]={status:e.code==='NOT_IMPLEMENTED'?'not-implemented':'failed',code:e.code,message:String(e.message||e)};}
  }
}
return {environment,capabilities,reads,differentialQualification:'not-assessed',
  requiredDesignInputs:['interface specification and timing budget','stackup and reference planes','impedance-derived width/gap','length/skew and via limits','independent coupled-routing and delay validation']};
`;
}
module.exports={METHODS,inspectSnippet};
