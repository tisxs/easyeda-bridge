'use strict';
const path=require('path'),fs=require('fs');
const CLI=require('./lib/cli');
const {exportPcbSnippet,writeExport}=require('./lib/export');
if(require.main===module) {
  try {
    const args=CLI.parseArgs(process.argv.slice(2));
    if(!args.session||!args.out||!args.kind) throw new Error('usage: node export-pcb.js --session <id> --kind gerber|netlist --out <new file>');
    const file=path.resolve(args.out),code=exportPcbSnippet(args.kind);
    if(fs.existsSync(file)) throw new Error('export target already exists');
    const payload=CLI.invoke(CLI.findCli(args.cli),args.session,code,{timeout:Number(args.timeout)||120000});
    CLI.print('export_pcb',writeExport(file,args.kind,payload));
  } catch(e) {CLI.fail('export_pcb',e);}
}
