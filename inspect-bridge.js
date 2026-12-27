'use strict';
const CLI=require('./lib/cli');
const {inspectSnippet}=require('./lib/capabilities');
const {writeReport}=require('./lib/tasks');
if(require.main===module) {
  try {
    const args=CLI.parseArgs(process.argv.slice(2)), bin=CLI.findCli(args.cli);
    const doctor=CLI.run(bin,['doctor']);
    if(doctor.ok!==true) throw Object.assign(new Error('doctor failed'),{code:doctor.error?.code,details:doctor.error});
    const report={doctor:doctor.value};
    if(args.session) {
      const mode=CLI.run(bin,['mode','query','--session',String(args.session)]);
      if(mode.ok!==true) throw Object.assign(new Error('session mode query failed'),{code:mode.error?.code,details:mode.error});
      report.mode=mode.value;
      report.runtime=CLI.invoke(bin,args.session,inspectSnippet(!!args.pcb),{timeout:120000});
    }
    CLI.print('inspect_bridge',{...report,report:writeReport('capabilities',report)});
  } catch(e) {CLI.fail('inspect_bridge',e);}
}
