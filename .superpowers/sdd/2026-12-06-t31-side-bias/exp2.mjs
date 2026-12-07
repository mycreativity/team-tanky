// exp.mjs with knobs: HQTWIN=0|1 (that side's base site and the other turned onto it about the centre),
// SCRAPTWIN=0|1 (the scrap replaced by that side's half and its turned twin), NOSCRAP=1.
import { loadLevelFromDisk } from '../../../server/level_fs.js';
import { buildNavGrid } from '../../../src/world/navgrid.js';
import { createMatch, drainEvents, stepMatch, islandCentre } from '../../../src/sim/match.js';
import { RULES } from '../../../src/sim/rules.js';
import { createBot, createBotDriver } from '../../../src/sim/bot.js';
const R=new URL('../../../', import.meta.url).pathname;
const [n,order,from]=[+process.argv[2]||100, process.argv[3]||'alt', +process.argv[4]||1];
const level = await loadLevelFromDisk(R,'island_03');
const c=islandCentre(level), tw=(p)=>({x:2*c.x-p.x,z:2*c.z-p.z});
const wrap=(h)=>Math.atan2(Math.sin(h),Math.cos(h));
if(process.env.HQTWIN){const s=+process.env.HQTWIN, a=level.baseSites.find(b=>b.side===s), b=level.baseSites.find(b=>b.side!==s); Object.assign(b,tw(a),{heading:wrap(a.heading+Math.PI)}); console.log('sites',level.baseSites.map(b=>[b.side,b.x,b.z,b.heading.toFixed(3)]));}
if(process.env.SITE0){const [x,z]=process.env.SITE0.split(',').map(Number); for(const b of level.baseSites){const q=b.side===0?{x,z}:tw({x,z}); Object.assign(b,q,{heading:Math.round(Math.atan2(c.z-q.z,c.x-q.x)*1e4)/1e4});} console.log('sites',level.baseSites.map(b=>[b.side,b.x,b.z,b.heading]));}
if(process.env.NOSCRAP) level.scrap=[];
if(process.env.SCRAPTWIN){const s=+process.env.SCRAPTWIN; const own=level.scrap.filter(it=>(it.x<c.x)===(s===0)); level.scrap=[...own,...own.map(it=>({...it,...tw(it),heading:wrap(it.heading+Math.PI)}))]; console.log('scrap',level.scrap.length);}
const w=[0,0]; let dr=0;
for (let seed=from; seed<from+n; seed++){
  const m=createMatch(level,buildNavGrid(level),{mode:'duel',seed});
  const ds=[0,1].map(s=>createBotDriver(createBot(s,{seed:seed*31+s})));
  const ord=order==='alt'?(seed%2?[0,1]:[1,0]):order==='10'?[1,0]:[0,1];
  while(!m.result&&m.time<RULES.matchTime+1){ for(const i of ord) ds[i].step(m); stepMatch(m); drainEvents(m);}
  const win=m.result?.winner; if(win===0||win===1) w[win]++; else dr++;
}
console.log('RESULT',w[0],w[1],dr);
