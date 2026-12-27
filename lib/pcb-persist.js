'use strict';
const fs = require('fs');
const path = require('path');
const CLI = require('./cli');
const {readRecords, safeName} = require('./eprj3');

function pcbFileForSession(bin, session) {
  const list=CLI.run(bin,['session','list']);
  if(list.ok!==true || !Array.isArray(list.value)) throw new Error('cannot resolve session project for disk verification');
  const entry=list.value.find(s=>String(s.sessionId)===String(session) && s.status!=='closed');
  if(!entry?.path || path.extname(entry.path).toLowerCase()!=='.eprj3') throw new Error('PCB persistence verification requires a local eprj3 session');
  const index=path.resolve(entry.path), manifest=JSON.parse(fs.readFileSync(index,'utf8'));
  const pcbs=Object.values(manifest.profile?.pcbs || {});
  if(pcbs.length!==1 || !safeName(pcbs[0].title)) throw new Error('exactly one safely named PCB required for disk verification');
  return {file:path.join(path.dirname(index),'pcb',pcbs[0].title+'.epcb2'),uuid:pcbs[0].uuid};
}

function comparePcbRecords(records, uuid, expected) {
  let active=false;
  const map=new Map(), errors=[];
  for(const r of records) {
    if(r.header.type==='DOCHEAD') active=r.body.docType==='PCB' && r.body.uuid===uuid;
    else if(active) map.set(r.header.type+':'+r.header.id,r.body);
  }
  if(!map.size) return [{type:'PCB_DOCUMENT_MISSING',uuid}];
  for(const item of expected) {
    const body=map.get(item.type+':'+item.id);
    if(!body) { errors.push({type:'DISK_PRIMITIVE_MISSING',id:item.id}); continue; }
    for(const [key,wanted] of Object.entries(item.fields)) {
      const actual=body[key];
      const same=typeof wanted==='number' ? Number.isFinite(actual)&&Math.abs(actual-wanted)<1e-6 : actual===wanted;
      if(!same) errors.push({type:'DISK_PROPERTY_MISMATCH',id:item.id,key,wanted,actual});
    }
  }
  return errors;
}

function verifyPcbPersisted(target, expected, timeoutMs=15000) {
  if(!Array.isArray(expected) || !expected.length) return {verified:false,error:'NO_PERSISTENCE_ASSERTIONS'};
  const deadline=Date.now()+timeoutMs;
  let problems;
  do {
    try { problems=comparePcbRecords(readRecords(target.file),target.uuid,expected); }
    catch(e) { problems=[{type:'DISK_READ_FAILED',message:e.message}]; }
    if(!problems.length) return {verified:true,file:target.file,checkedPrimitives:expected.length};
    if(Date.now()>=deadline) break;
    CLI.sleep(100); // read-only polling, never replay a write
  } while(true);
  return {verified:false,file:target.file,problems};
}
function routeAssertions(snapshot) {
  return [...snapshot.tracks.map(t=>({type:'LINE',id:t.id,fields:{netName:t.net,layerId:t.layer,startX:t.x1,startY:t.y1,endX:t.x2,endY:t.y2,width:t.width}})),
    ...snapshot.vias.map(v=>({type:'VIA',id:v.id,fields:{netName:v.net,centerX:v.x,centerY:v.y,holeDiameter:v.hole,viaDiameter:v.diameter}}))];
}
module.exports={pcbFileForSession,comparePcbRecords,verifyPcbPersisted,routeAssertions};
