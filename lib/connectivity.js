'use strict';
function connectivitySnippet() {
  return `
if(typeof eda.pcb_Document.getRatlines!=='function') throw new Error('UNSUPPORTED_CAPABILITY: PCB_Document.getRatlines (4.1.93+)');
const items=[],seen=new Set();
let cursor;
for(let page=0;page<10000;page++) {
  const result=await eda.pcb_Document.getRatlines({limit:200,...(cursor?{cursor}:{})});
  if(!result||!Array.isArray(result.items)||typeof result.hasMore!=='boolean') throw new Error('RATLINE_RESULT_UNRECOGNIZED');
  items.push(...result.items);
  if(!result.hasMore) {
    if(result.total!==undefined&&result.total!==items.length) throw new Error('RATLINE_TOTAL_MISMATCH');
    return {passed:items.length===0,unroutedCount:items.length,items};
  }
  if(typeof result.nextCursor!=='string'||!result.nextCursor||seen.has(result.nextCursor)) throw new Error('RATLINE_PAGINATION_INCOMPLETE');
  cursor=result.nextCursor;seen.add(cursor);
}
throw new Error('RATLINE_PAGE_LIMIT');
`;
}
module.exports={connectivitySnippet};
