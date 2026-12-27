'use strict';
const fs=require('fs');
const path=require('path');
const CLI=require('./lib/cli');
const {artifactDir}=require('./lib/artifacts');
const {writeReport}=require('./lib/tasks');
const {reviewDesign,template}=require('./lib/design-review');
try {
  const args=CLI.parseArgs(process.argv.slice(2));
  if (args.init) {
    const file=path.resolve(args.out || path.join(artifactDir('reviews'),'design-review.json'));
    fs.writeFileSync(file,JSON.stringify(template(!!args['all-sections']),null,2)+'\n',{flag:'wx'});
    CLI.print('design_review_init',{file,status:'pending'});
  } else {
    if (!args.plan) throw new Error('usage: node design-review.js --init [--all-sections] [--out file] | --plan file');
    const file=path.resolve(args.plan);
    const result=reviewDesign(JSON.parse(fs.readFileSync(file,'utf8')),path.dirname(file));
    const report=writeReport('design-review',result);
    CLI.print('design_review',{report,...result},result.ok?null:{code:'REVIEW_INCOMPLETE',message:'see data.errors and data.pending'});
  }
} catch(e) {CLI.fail('design_review',e);}
