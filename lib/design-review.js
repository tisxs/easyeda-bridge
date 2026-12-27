'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const catalog = require('../docs/learning-center-coverage.json');
const { checkPcbRules } = require('./pcb-rules');
const { validateRouteStyle } = require('./route-style');
const { findCrossings } = require('./route');
const { simplify, compareExpected } = require('./netlist');

const requiredGates = ['erc','schematic-pcb-netlist','pcb-drc','critical-circuits','mechanical','dfm','manufacturing-preview'];
const requiredFiles = ['project-source','schematic-pdf','gerber','bom','pick-place','assembly','manufacturing-notes'];
function template(allSections = false) {
  return {
    revision: 'REPLACE_WITH_PROJECT_REVISION',
    sections: catalog.sections.filter(s => allSections || s.category === 'design-basics').map(s=>s.id),
    reviews: {},
    gates: Object.fromEntries(requiredGates.map(k=>[k,{status:'pending',revision:'',reviewer:'',evidence:''}])),
    files: requiredFiles.map(kind=>({kind,path:'',sha256:''})),
    routing: { units:'mil', tracks:[], vias:[] }
  };
}
function reviewDesign(plan, baseDir = process.cwd()) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw new Error('review plan must be an object');
  const errors=[],pending=[],verifiedFiles=[];
  const byId=new Map(catalog.sections.map(s=>[s.id,s]));
  if (typeof plan.revision !== 'string' || !plan.revision.trim() || plan.revision.startsWith('REPLACE_')) errors.push({type:'REVISION_REQUIRED'});
  const assess = (id,r,allowNA) => {
    if (!r || !['passed',...(allowNA?['not-applicable']:[])].includes(r.status) || typeof r.reviewer!=='string' || !r.reviewer.trim() ||
        typeof r.evidence!=='string' || !r.evidence.trim() || r.revision!==plan.revision) pending.push({id,reason:'current revision, named reviewer and evidence are required'});
  };
  if (!Array.isArray(plan.sections) || !plan.sections.length) errors.push({type:'SECTION_SCOPE_REQUIRED'});
  const sections = Array.isArray(plan.sections) ? plan.sections : [];
  if (new Set(sections).size!==sections.length) errors.push({type:'DUPLICATE_SECTION'});
  for (const id of sections) {
    if (!byId.has(id)) errors.push({type:'UNKNOWN_SECTION',id});
    else assess(id,plan.reviews?.[id],true);
  }
  for (const key of requiredGates) assess(key,plan.gates?.[key],false);
  if (plan.routing) {
    const r=plan.routing;
    if (!Array.isArray(r.tracks) || !Array.isArray(r.vias) || !r.tracks.length) errors.push({type:'ROUTE_GEOMETRY_REQUIRED'});
    else errors.push(...validateRouteStyle(r.tracks,r.vias),...findCrossings(r.tracks,r),...checkPcbRules(r.tracks,r.vias,r).errors);
  }
  if (plan.netlist) {
    if (!plan.expectedNets || typeof plan.expectedNets!=='object' || !Object.keys(plan.expectedNets).length) errors.push({type:'EXPECTED_NETS_REQUIRED'});
    else errors.push(...compareExpected(simplify(plan.netlist),plan.expectedNets,plan.noConnect || []));
  }
  if (!Array.isArray(plan.files)) errors.push({type:'DELIVERY_FILES_REQUIRED'});
  const files=Array.isArray(plan.files)?plan.files:[];
  for (const kind of requiredFiles) if (!files.some(f=>f?.kind===kind)) errors.push({type:'MISSING_DELIVERY',kind});
  const seen=new Set();
  for (const file of files) {
    if (!file || !requiredFiles.includes(file.kind) || typeof file.path!=='string' || !file.path.trim()) { errors.push({type:'INVALID_DELIVERY',kind:file?.kind}); continue; }
    if (seen.has(file.kind)) errors.push({type:'DUPLICATE_DELIVERY_KIND',kind:file.kind});
    seen.add(file.kind);
    try {
      const absolute=path.resolve(baseDir,file.path), stat=fs.statSync(absolute);
      if (!stat.isFile() || !stat.size) throw new Error('delivery must be a nonempty file; archive the complete source project');
      const sha256=crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
      if (typeof file.sha256!=='string' || !/^[a-f0-9]{64}$/i.test(file.sha256) || sha256!==file.sha256.toLowerCase()) errors.push({type:'DELIVERY_DIGEST_MISMATCH',kind:file.kind,path:absolute,actual:sha256});
      verifiedFiles.push({kind:file.kind,path:absolute,size:stat.size,sha256});
    } catch(e) { errors.push({type:'DELIVERY_UNREADABLE',kind:file.kind,message:e.message}); }
  }
  return {
    ok: !errors.length && !pending.length,
    readyForHumanRelease: !errors.length && !pending.length,
    revision:plan.revision,errors,pending,verifiedFiles,
    sections:sections.map(id=>byId.get(id)).filter(Boolean),
    limitations:['Review evidence is user-supplied; the bridge checks completeness, revision and file integrity, not hardware function or document contents.',
      'SI/PI, creepage, thermal, 3D and factory DFM require project-specific engineering verification.']
  };
}
module.exports={reviewDesign,template,requiredGates,requiredFiles};
