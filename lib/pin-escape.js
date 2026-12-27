'use strict';
function pinEscape(pin, distance) {
  if(!pin || ![pin.x,pin.y,distance].every(Number.isFinite) || distance<=0) throw new Error('invalid pin geometry or stub length');
  const vectors={left:[-1,0],right:[1,0],top:[0,1],bottom:[0,-1]};
  if(!Object.hasOwn(vectors,pin.side)) throw new Error('unknown pin side; cannot infer a safe escape');
  const [dx,dy]=vectors[pin.side];
  return [pin.x+dx*distance,pin.y+dy*distance];
}
module.exports={pinEscape};
