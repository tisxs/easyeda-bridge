'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('fs'),path=require('path'),vm=require('vm'),{createRequire}=require('module');
const {SYNC}=require('../lib/sync');
const {pcbDrcSnippet}=require('../lib/drc');
const {connectivitySnippet}=require('../lib/connectivity');
const {compareRouteGeometry}=require('../lib/route-readback');
const {comparePcbRecords}=require('../lib/pcb-persist');
const {simplify,compareNetlists,compareExpected}=require('../lib/netlist');
const {inspectSnippet}=require('../lib/capabilities');
const {differentialNets}=require('../lib/differential');
const {writeExport}=require('../lib/export');
const routeWrite=require('../lib/route-write');
const {pinEscape}=require('../lib/pin-escape');
const {artifactDir}=require('../lib/artifacts');
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
test('pin escapes follow all four documented sides and reject unknown geometry',()=>{
  const pin={x:100,y:100};
  for(const [side,point] of [['left',[60,100]],['right',[140,100]],['top',[100,140]],['bottom',[100,60]]]) assert.deepEqual(pinEscape({...pin,side},40),point);
  assert.throws(()=>pinEscape({...pin,side:'unknown'},40),/unknown pin side/);
  assert.throws(()=>pinEscape({...pin,side:'left'},NaN),/invalid/);
});
test('auto-connect cleanup requires explicit primitive IDs before accessing editor data',async()=>{
  await assert.rejects(new AsyncFunction('__CLI__','eda',require('../lib/connect')())({args:{plan:{designator:'J1',cleanup:true}}},{}),/explicit cleanupIds/);
});
test('generated editor scripts compile including shared barriers and geometry helpers',()=>{
  const s=require('../lib/snippets');
  for(const code of [s.place(),s.netflag(),s.wire(),s.drc(),s.capture('pcb',0),require('../lib/pcb')(),require('../lib/connect')(),require('../lib/sch-layout')(),routeWrite(),require('../lib/pour')()])
    assert.doesNotThrow(()=>new AsyncFunction('eda','__CLI__',code));
});

test('schematic barrier rejects unavailable, timeout and unknown results',async()=>{
  const run=new AsyncFunction('eda',SYNC+'return requireSchematicConsistent();');
  for(const value of [undefined,true,{ok:false,timeout:false},{ok:false,timeout:true},{}])
    await assert.rejects(run({sch_Document:{waitForAllDocsConsistent:async()=>value}}),/NOT_CONSISTENT/);
  await assert.rejects(run({}),/UNSUPPORTED_CAPABILITY/);
  assert.equal((await run({sch_Document:{waitForAllDocsConsistent:async()=>({ok:true})}})).ok,true);
});
test('persistence accepts documented cloud notApplicable, refuses missing or failed results',async()=>{
  const run=new AsyncFunction('eda',SYNC+"return requirePersisted('project');");
  for(const value of [undefined,{}, {ok:false,error:{code:'PERSIST_FAILED'}},{ok:false,error:{code:'PERSIST_TIMEOUT'}}])
    await assert.rejects(run({sch_SourceDocument:{waitForPersistReady:async()=>value}}),/PERSISTENCE_FAILED/);
  assert.equal((await run({sch_SourceDocument:{waitForPersistReady:async()=>({ok:true,value:{notApplicable:true}})}})).ok,true);
});
test('detailed DRC rejects incomplete results even with no violations',async()=>{
  const run=new AsyncFunction('eda',pcbDrcSnippet());
  const good={state:'passed',failedItems:0,totalCount:0,violations:[]};
  assert.equal((await run({pcb_Drc:{checkDetailed:async()=>good}})).passed,true);
  for(const value of [null,{}, {...good,state:'checking'}, {...good,state:'incomplete'}, {...good,failedItems:1}, {...good,totalCount:1}, {...good,violations:[{}]}])
    assert.equal((await run({pcb_Drc:{checkDetailed:async()=>value}})).passed,false);
  await assert.rejects(run({pcb_Drc:{checkDetailed:async()=>{throw new Error('INCOMPLETE_RESULT');}}}),/INCOMPLETE_RESULT/);
});
test('ratline pagination cannot pass on an empty first page or repeated cursor',async()=>{
  const run=new AsyncFunction('eda',connectivitySnippet());
  let i=0;
  const pages=[{items:[],hasMore:true,nextCursor:'x'},{items:[{net:'A'}],hasMore:false,total:1}];
  assert.equal((await run({pcb_Document:{getRatlines:async()=>pages[i++]}})).passed,false);
  await assert.rejects(run({pcb_Document:{getRatlines:async()=>({items:[],hasMore:true,nextCursor:'x'})}}),/PAGINATION/);
  await assert.rejects(run({pcb_Document:{getRatlines:async()=>({items:[],hasMore:false,total:2})}}),/TOTAL_MISMATCH/);
  assert.equal((await run({pcb_Document:{getRatlines:async()=>({items:[],hasMore:false,total:0})}})).passed,true);
});
test('geometry readback tolerates native split/reversal but rejects missing, extra or wrong-net copper',()=>{
  const line={net:'A',layer:1,x1:0,y1:0,x2:100,y2:0,width:10};
  assert.deepEqual(compareRouteGeometry([line],[{...line,x2:50},{...line,x1:100,x2:50}]),[]);
  for(const actual of [[{...line,x2:99}],[{...line,net:'B'}],[{...line,width:11}],[line,{...line,y1:20,y2:20}]]) assert.ok(compareRouteGeometry([line],actual).length);
});
test('disk verification scopes records by PCB UUID and compares actual values',()=>{
  const records=[{header:{type:'DOCHEAD'},body:{docType:'FOOTPRINT',uuid:'f'}},{header:{type:'LINE',id:'l'},body:{width:10}},
    {header:{type:'DOCHEAD'},body:{docType:'PCB',uuid:'p'}},{header:{type:'LINE',id:'l'},body:{width:8}}];
  const want=[{type:'LINE',id:'l',fields:{width:10}}];
  assert.equal(comparePcbRecords(records,'p',want)[0].type,'DISK_PROPERTY_MISMATCH');
  assert.equal(comparePcbRecords(records,'missing',want)[0].type,'PCB_DOCUMENT_MISSING');
  assert.deepEqual(comparePcbRecords(records,'p',[{...want[0],fields:{width:8}}]),[]);
});
test('netlist intent rejects omitted connected nets and empty or duplicated designators',()=>{
  assert.throws(()=>simplify({}),/UNRECOGNIZED/);
  const s=simplify({components:{a:{props:{Designator:'J1'},pinInfoMap:{1:{net:'A'},2:{net:'B'}}}}});
  assert.ok(compareExpected(s,{A:['J1.1']}).some(e=>e.type==='UNSPECIFIED_PIN'));
  assert.ok(compareNetlists({parts:[]},{parts:[]}).some(e=>e.type==='EMPTY_NETLIST'));
  assert.ok(compareNetlists({parts:[s.parts[0],s.parts[0]]},s).some(e=>e.type==='INVALID_OR_DUPLICATE_DESIGNATOR'));
});
test('runtime capability inspection does not claim presence means support',async()=>{
  const env=Object.fromEntries(['getEditorCurrentVersion','isClient','isOnlineMode','isHalfOfflineMode','isOfflineMode'].map(k=>[k,()=>k==='getEditorCurrentVersion'?'4.1.140':false]));
  const r=await new AsyncFunction('eda',inspectSnippet())({sys_Environment:env,pcb_Drc:{createDifferentialPair:()=>true}});
  assert.equal(r.capabilities.find(c=>c.method==='createDifferentialPair').status,'present-unverified');
  assert.equal(r.differentialQualification,'not-assessed');
});
test('differential metadata accepts both documented shapes and rejects unknown values',()=>{
  const pair={name:'USB',positiveNet:'DP',negativeNet:'DN'};
  assert.deepEqual(differentialNets([pair]),['DP','DN']);
  assert.deepEqual(differentialNets({USB:pair}),['DP','DN']);
  for(const bad of [null,true,{USB:['DP','DN']},[{...pair,negativeNet:'DP'}]]) assert.throws(()=>differentialNets(bad),/UNRECOGNIZED/);
});
test('pad reads preserve native precision and include standalone pads; defined pairs are blocked',async()=>{
  const pad={getState_PrimitiveId:()=> 'p',getState_PadNumber:()=> '1',getState_Net:()=> 'DP',getState_X:()=>0.123456789,getState_Y:()=>2.987654321,getState_Layer:()=>1};
  const eda={dmt_Pcb:{getAllPcbsInfo:async()=>[{uuid:'pcb'}]},dmt_EditorControl:{openDocument:async()=> 'tab',activateDocument:async()=>true,waitForDocumentReady:async()=>true},pcb_PrimitiveComponent:{getAll:async()=>[]},pcb_PrimitivePad:{getAll:async()=>[pad]},pcb_Drc:{getAllDifferentialPairs:async()=>[]}};
  const run=new AsyncFunction('__CLI__','eda',routeWrite.readPadsSnippet());
  const r=await run({args:{plan:{}}},eda);assert.equal(r.pads.length,1);assert.equal(r.pads[0].x,0.123456789);assert.equal(r.pads[0].y,2.987654321);
  eda.pcb_Drc.getAllDifferentialPairs=async()=>[{name:'USB',positiveNet:'DP',negativeNet:'DN'}];
  await assert.rejects(run({args:{plan:{}}},eda),/dedicated route/);
});
test('exports reject corrupt/truncated payloads and never overwrite existing files',()=>{
  const dir=fs.mkdtempSync(path.join(artifactDir('tests'),'export-')),file=path.join(dir,'out.json');
  const data=Buffer.from(JSON.stringify({components:{}})),payload={size:data.length,base64:data.toString('base64')};
  try {
    assert.throws(()=>writeExport(file,'netlist',{...payload,size:payload.size+1}),/mismatch/);
    assert.throws(()=>writeExport(file,'gerber',payload),/ZIP/);
    assert.equal(writeExport(file,'netlist',payload).designValidated,false);
    assert.throws(()=>writeExport(file,'netlist',payload),e=>e.code==='EEXIST');
    assert.deepEqual(fs.readFileSync(file),data);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});

function mockCli(handler) {
  const file=path.resolve(__dirname,'../lib/cli.js'), calls=[];
  const native=createRequire(file), module={exports:{}};
  const request=name=>name==='child_process'?{spawnSync:(bin,args)=>{calls.push(args);return handler(args);}}:native(name);
  const wrapper=vm.runInThisContext('(function(require,module,exports,__dirname){'+fs.readFileSync(file,'utf8')+'\n})');
  wrapper(request,module,module.exports,path.dirname(file));
  return {cli:module.exports,calls};
}
const envelope=(value,ok=true)=>({status:ok?0:1,stdout:JSON.stringify(ok?{ok,value}:{ok,error:value})});
test('open failures are never retried and original CLI error code survives',()=>{
  const {cli,calls}=mockCli(()=>envelope({code:'REQUEST_TIMEOUT',message:'late execution'},false));
  assert.throws(()=>cli.openProject(__filename),e=>e.code==='REQUEST_TIMEOUT');
  assert.equal(calls.filter(c=>c[0]==='open').length,1);
});
test('timed-out invocation preserves owned session and original structured cause',()=>{
  const {cli,calls}=mockCli(args=>args[0]==='open'?envelope({sessionId:'owned'}):envelope({code:'REQUEST_TIMEOUT',cause:{executionState:'running'}},false));
  assert.throws(()=>cli.withProject({cli:__filename},(bin,s)=>cli.invoke(bin,s,'await never();')),e=>e.code==='REQUEST_TIMEOUT'&&e.outcomeUnknown&&e.sessionId==='owned'&&e.details.cause.executionState==='running');
  assert.equal(calls.filter(c=>c[0]==='session').length,0);
});
test('close failure is observable; caller-owned sessions are never closed',()=>{
  const {cli,calls}=mockCli(args=>args[0]==='open'?envelope({sessionId:'owned'}):envelope({code:'CLOSE_ERROR'},false));
  assert.throws(()=>cli.withProject({cli:__filename},()=>42),e=>e.code==='CLOSE_ERROR');
  calls.length=0;assert.equal(cli.withProject({cli:__filename,session:'user'},()=>42),42);assert.equal(calls.length,0);
});
test('business failure keeps the owned session for recovery',()=>{
  const {cli,calls}=mockCli(()=>envelope({sessionId:'owned'}));
  const value=cli.withProject({cli:__filename},()=>({ok:false,saveError:'not saved'}));
  assert.equal(value.sessionRetained,true);assert.equal(value.sessionId,'owned');
  assert.equal(calls.filter(c=>c[0]==='session').length,0);
});
test('ambiguous directories and malformed invocation arguments fail before spawning',()=>{
  const dir=fs.mkdtempSync(path.join(artifactDir('tests'),'ambiguous-'));
  const {cli,calls}=mockCli(()=>{throw new Error('must not spawn');});
  try {
    fs.writeFileSync(path.join(dir,'a.eprj3'),'{}');fs.writeFileSync(path.join(dir,'b.eprj3'),'{}');
    assert.throws(()=>cli.projectIndex(dir),e=>e.code==='AMBIGUOUS_PROJECT');
    assert.throws(()=>cli.invoke(__filename,'s','return 1',{args:[]}),/JSON object/);
    assert.throws(()=>cli.invoke(__filename,'s','return 1',{timeout:-1}),/timeout/);
    assert.throws(()=>cli.invoke(__filename,'s','return 1',{timeout:0}),/timeout/);
    assert.equal(calls.length,0);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
