'use strict';
function differentialNets(raw) {
  if(!raw || typeof raw!=='object') throw new Error('DIFFERENTIAL_PAIRS_UNRECOGNIZED');
  const pairs=Array.isArray(raw)?raw:Object.values(raw);
  const nets=new Set();
  for(const p of pairs) {
    if(!p || typeof p.name!=='string' || !p.name || typeof p.positiveNet!=='string' || !p.positiveNet || typeof p.negativeNet!=='string' || !p.negativeNet || p.positiveNet===p.negativeNet) throw new Error('DIFFERENTIAL_PAIRS_UNRECOGNIZED');
    nets.add(p.positiveNet);nets.add(p.negativeNet);
  }
  return [...nets];
}
module.exports={differentialNets};
