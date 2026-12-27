'use strict';
const fs=require('fs'),crypto=require('crypto');
const {READY}=require('./snippets');
function exportPcbSnippet(kind) {
  if(!['gerber','netlist'].includes(kind)) throw new Error('kind must be gerber or netlist');
  return `${READY}
const pcbs=await pcbsOf();
if(pcbs.length!==1) throw new Error('exactly one PCB required');
await openActive(pcbs[0].uuid);
const file=await eda.pcb_ManufactureData.${kind==='gerber'?"getGerberFile('PCB_Gerber')":"getNetlistFile('PCB_Netlist','EasyEDA')"};
if(!file||!Number.isInteger(file.size)||file.size<=0||typeof file.arrayBuffer!=='function') throw new Error('EXPORT_EMPTY_OR_UNRECOGNIZED');
const bytes=new Uint8Array(await file.arrayBuffer());
if(bytes.length!==file.size) throw new Error('EXPORT_SIZE_MISMATCH');
let binary='';
for(let i=0;i<bytes.length;i+=32768) binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
return {name:file.name,size:file.size,base64:btoa(binary)};
`;
}
function writeExport(file,kind,payload) {
  if(!['gerber','netlist'].includes(kind)) throw new Error('unsupported export kind');
  if(!payload||typeof payload.base64!=='string'||!Number.isInteger(payload.size)||payload.size<=0) throw new Error('invalid export payload');
  const data=Buffer.from(payload.base64,'base64');
  if(data.length!==payload.size||data.toString('base64')!==payload.base64) throw new Error('export payload length/base64 mismatch');
  if(kind==='gerber'&&(data.length<4||!data.subarray(0,4).equals(Buffer.from([0x50,0x4b,3,4])))) throw new Error('Gerber archive is not ZIP');
  if(kind==='netlist') {
    const parsed=JSON.parse(data.toString('utf8'));
    if(!parsed.components||typeof parsed.components!=='object'||Array.isArray(parsed.components)) throw new Error('unexpected EasyEDA netlist format');
  }
  fs.writeFileSync(file,data,{flag:'wx'});
  const read=fs.readFileSync(file);
  if(!read.equals(data)) throw new Error('export disk readback mismatch');
  return {file,bytes:read.length,sha256:crypto.createHash('sha256').update(read).digest('hex'),designValidated:false};
}
module.exports={exportPcbSnippet,writeExport};
