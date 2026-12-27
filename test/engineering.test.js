'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs');
const path=require('path');
const crypto=require('crypto');
const {artifactDir,artifactRoot}=require('../lib/artifacts');
const {checkPcbRules}=require('../lib/pcb-rules');
const {planRoutes}=require('../lib/route');
const {validateRouteStyle}=require('../lib/route-style');
const {normalizeDrc,pcbDrcSnippet}=require('../lib/drc');
const {rectOf,edgeCheck}=require('../lib/board-edge');
const {simplify,compareExpected}=require('../lib/netlist');
const {validatePlan,chunkBySize}=require('../lib/plans');
const {reviewDesign,template,requiredGates,requiredFiles}=require('../lib/design-review');
const routeWrite=require('../lib/route-write');
const pour=require('../lib/pour');
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const t=(net='N',y=0)=>({net,layer:1,width:10,x1:0,y1:y,x2:100,y2:y});

test('schematic DRC rejects unknown/null results and severity, preserves warnings',()=>{
  for (const raw of [null,undefined,true,{},[{type:'unexpected'}],['error']]) assert.equal(normalizeDrc(raw).passed,false);
  assert.equal(normalizeDrc([]).passed,true);
  assert.equal(normalizeDrc([{type:'warn'}]).passed,true);
  assert.equal(normalizeDrc([{type:'fatalError'}]).passed,false);
});
test('legacy PCB DRC results cannot certify completeness without checkDetailed',async()=>{
  const run=new AsyncFunction('eda',pcbDrcSnippet());
  for (const [groups,gate,expected] of [[[],true,true],[[],false,false],[[{children:[{message:'short'}]}],true,false],[null,true,false],[[],1,false]]) {
    const calls=[];
    const r=await run({pcb_Drc:{check:async(...a)=>{calls.push(a);return a[2]?groups:gate;}}});
    assert.equal(r.passed,false);assert.match(r.error,/COMPLETENESS_UNVERIFIED/);assert.deepEqual(calls,[[true,false,true],[true,false,false]]);
  }
});
test('same-net crossing in both segment interiors cannot hide a right angle',()=>{
  assert.ok(validateRouteStyle([t(),{...t(),x1:50,y1:-50,x2:50,y2:50}]).length);
});
test('PCB rules enforce width, annulus, holes, units and explicit finite settings',()=>{
  for (const p of [{units:'mm'},{viaHole:0},{viaHole:24,viaDiameter:24},{clearance:-1},{rules:{minViaHole:13}},{rules:{minAnnularRing:7}},{rules:[]},{rules:{unknown:1}}]) assert.ok(checkPcbRules([t()],[],p).errors.length);
  assert.ok(checkPcbRules([t()],[],{rules:{minWidth:12}}).errors.some(x=>x.type==='TRACK_TOO_NARROW'));
  assert.deepEqual(checkPcbRules([t()],[],{rules:{minWidth:10}}).errors,[]);
});
test('via-to-track and via-to-via copper clearance include diameters',()=>{
  assert.ok(checkPcbRules([t('A')],[{net:'B',x:50,y:20}],{}).errors.some(x=>x.type==='VIA_TRACK_CLEARANCE'));
  assert.ok(checkPcbRules([],[{net:'A',x:0,y:0},{net:'B',x:29,y:0}],{}).errors.some(x=>x.type==='VIA_VIA_CLEARANCE'));
  assert.deepEqual(checkPcbRules([],[{net:'A',x:0,y:0},{net:'B',x:30,y:0}],{}).errors,[]);
});
test('board bounds and keepout checks include full segments, widths and via radii',()=>{
  const board={minX:-10,maxX:110,minY:-10,maxY:110};
  assert.ok(checkPcbRules([t()],[],{board,rules:{edgeClearance:6}}).errors.some(x=>x.type==='BOARD_EDGE'));
  assert.ok(checkPcbRules([t()],[],{keepouts:[{minX:40,maxX:60,minY:-1,maxY:1}]}).errors.some(x=>x.type==='KEEPOUT'));
  assert.deepEqual(checkPcbRules([t()],[],{keepouts:[{minX:40,maxX:60,minY:-1,maxY:1,layers:[2]}]}).errors,[]);
});
test('net length, via count, allowed layers and minimum width are checked',()=>{
  const r=checkPcbRules([t()],[{net:'N',x:0,y:0}],{netRules:{N:{minWidth:11,layers:[2],maxLength:90,maxVias:0}}});
  for (const type of ['TRACK_TOO_NARROW','NET_LAYER','NET_LIMIT']) assert.ok(r.errors.some(x=>x.type===type));
  assert.equal(r.nets.N.length,100);
});
test('channel planner refuses declared high-speed, clock and RF nets and incompatible pads',()=>{
  const pads=[{net:'N',x:0,y:0},{net:'N',x:500,y:0}];
  for (const kind of ['differential','clock','rf','analog','unknown']) assert.throws(()=>planRoutes(pads,{netRules:{N:{kind}}}),/dedicated route/);
  assert.throws(()=>planRoutes(pads,{netRules:{N:{kind:'power'}}}),/minWidth/);
  assert.throws(()=>planRoutes([{...pads[0],layer:2},pads[1]],{}),/entry layer/);
  assert.throws(()=>planRoutes(pads,{bottomLayer:11}),/copper layers/);
});
test('board-edge check subtracts rotated pad extents and refuses unknown geometry',()=>{
  const r=rectOf({polygon:['R',0,100,100,100,0,0]});
  const pad={ref:'U1',pad:'1',x:90,y:50,rotation:0,shape:['RECT',30,10]};
  assert.equal(edgeCheck(r,{pads:[pad]},0).passed,false);
  assert.equal(edgeCheck(r,{pads:[{...pad,rotation:90}]},0).passed,true);
  assert.equal(edgeCheck(r,{pads:[{...pad,shape:['CUSTOM']}]},0).passed,false);
  assert.throws(()=>rectOf(['R',0,100,100,100,5,0]),/rectangular/);
  assert.throws(()=>edgeCheck(r,{},NaN),/finite/);
});
test('generic net intent detects shorts, missing pins and intentional NC conflicts',()=>{
  const raw={components:{a:{props:{Designator:'U1'},pinInfoMap:{1:{net:'A'},2:{net:''}}},b:{props:{Designator:'J1'},pinInfoMap:{1:{net:'A'}}}}};
  const s=simplify(raw);
  assert.deepEqual(compareExpected(s,{A:['U1.1','J1.1']},['U1.2']),[]);
  assert.ok(compareExpected(s,{A:['U1.1']},['U1.2']).some(x=>x.type==='NET_MEMBERS'));
  assert.ok(compareExpected(s,{B:['U1.1','J1.1']},[]).some(x=>x.type==='NET_MISMATCH'));
  assert.ok(compareExpected(s,{A:['U1.1','J1.1']},['U1.1']).some(x=>x.type==='NC_CONFLICT'));
});
test('reserved JavaScript property names remain ordinary net names',()=>{
  const raw={components:{a:{props:{Designator:'U1'},pinInfoMap:{1:{net:'__proto__'},2:{net:'constructor'}}}}};
  assert.deepEqual(simplify(raw).nets.__proto__,['U1.1']);
});
test('malformed schematic plans and oversized single operations fail before editor access',()=>{
  for (const p of [{components:{}},{components:[null]},{wires:[{points:[null,[0,0]]}]},{components:[{deviceName:'x',designator:'R1',x:0,y:0},{deviceName:'y',designator:'R1',x:1,y:1}]}]) assert.throws(()=>validatePlan(p));
  assert.throws(()=>chunkBySize([{x:'a'.repeat(100)}],50),/exceeds/);
});
test('route read phase never moves or saves components, rejects unapplied placement',async()=>{
  let writes=0;
  const comp={getState_Designator:()=> 'U1',getState_X:()=>0,getState_Y:()=>0,getState_Rotation:()=>0,getState_PrimitiveId:()=> 'c'};
  const eda={dmt_Pcb:{getAllPcbsInfo:async()=>[{uuid:'p'}]},dmt_EditorControl:{openDocument:async()=> 'tab',activateDocument:async()=>true,waitForDocumentReady:async()=>true},
    pcb_PrimitivePad:{getAll:async()=>[]},pcb_Drc:{getAllDifferentialPairs:async()=>[]},
    pcb_PrimitiveComponent:{getAll:async()=>[comp],getAllPinsByPrimitiveId:async()=>[],modify:async()=>{writes++;}},pcb_Document:{save:async()=>{writes++;}}};
  const run=new AsyncFunction('__CLI__','eda',routeWrite.readPadsSnippet());
  await run({args:{plan:{layout:[{designator:'U1',x:0,y:0}]}}},eda);
  await assert.rejects(run({args:{plan:{layout:[{designator:'U1',x:10,y:0}]}}},eda),/apply placement/);
  assert.equal(writes,0);
});
test('route preflight rejects existing copper before writes',async()=>{
  const eda={pcb_PrimitiveLine:{getAll:async()=>[{getState_Layer:()=>1}]},pcb_PrimitiveVia:{getAll:async()=>[]},pcb_PrimitivePour:{getAll:async()=>[]}};
  await assert.rejects(new AsyncFunction('__CLI__','eda',routeWrite())({args:{plan:{tracks:[t()],vias:[]}}},eda),/unrouted PCB/);
});
test('save returning false is an operation failure even after successful creation',async()=>{
  const eda={pcb_PrimitiveLine:{getAll:async()=>[],create:async()=>({getState_PrimitiveId:()=> 'l'})},pcb_PrimitiveVia:{getAll:async()=>[]},pcb_PrimitivePour:{getAll:async()=>[]},pcb_Document:{save:async()=>false}};
  eda.pcb_PrimitiveArc={getAll:async()=>[]};eda.pcb_PrimitivePolyline={getAll:async()=>[]};
  eda.pcb_Drc={getAllDifferentialPairs:async()=>[]};
  const r=await new AsyncFunction('__CLI__','eda','setTimeout',routeWrite())({args:{plan:{tracks:[t()],vias:[]}}},eda,fn=>fn());
  assert.equal(r.ok,false);assert.match(r.saveError,/returned false/);
});
test('invalid pour rectangle is refused before any editor call',async()=>{
  const eda=new Proxy({},{get(){throw new Error('unexpected access');}});
  await assert.rejects(new AsyncFunction('__CLI__','eda',pour())({args:{plan:{rect:{x:0,y:0,width:-1,height:10}}}},eda),/rectangle required/);
});
test('source coverage has all fetched sections, unique IDs and explicit review limits',()=>{
  const c=require('../docs/learning-center-coverage.json');
  assert.equal(c.pageCount,c.sections.length);assert.equal(c.sections.length,162);
  assert.equal(new Set(c.sections.map(s=>s.id)).size,c.sections.length);
  for(const s of c.sections) {assert.match(s.htmlSha256,/^[0-9a-f]{64}$/);assert.ok(s.focus&&s.implementation&&s.url.startsWith(c.source));}
});
test('release review requires evidence and revision, detects changed files',()=>{
  const dir=fs.mkdtempSync(path.join(artifactDir('tests'),'review-'));
  try {
    const file=path.join(dir,'delivery.txt');fs.writeFileSync(file,'fixture contents');
    const digest=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    const plan=template();delete plan.routing;plan.revision='test-rev';
    const approval={status:'passed',revision:'test-rev',reviewer:'test fixture',evidence:'mock review only'};
    plan.reviews=Object.fromEntries(plan.sections.map(id=>[id,{...approval}]));
    plan.gates=Object.fromEntries(requiredGates.map(id=>[id,{...approval}]));
    plan.files=requiredFiles.map(kind=>({kind,path:'delivery.txt',sha256:digest}));
    assert.equal(reviewDesign(plan,dir).ok,true);
    plan.gates.erc.revision='old';assert.equal(reviewDesign(plan,dir).ok,false);plan.gates.erc.revision='test-rev';
    fs.appendFileSync(file,'changed');assert.ok(reviewDesign(plan,dir).errors.some(e=>e.type==='DELIVERY_DIGEST_MISMATCH'));
    assert.equal(reviewDesign(template(),dir).ok,false);
  } finally {assert.equal(path.dirname(dir),artifactDir('tests'));fs.rmSync(dir,{recursive:true,force:true});}
});
test('runtime artifact root is outside the checkout',()=>{
  const repo=path.resolve(__dirname,'..');
  assert.ok(!artifactRoot().startsWith(repo+path.sep));
});
