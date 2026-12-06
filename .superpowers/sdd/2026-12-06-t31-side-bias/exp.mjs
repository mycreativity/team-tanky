import { loadLevelFromDisk } from '/Users/jaspersteenweg/Projects/team-tanky/.worktrees/t31/server/level_fs.js';
import { buildNavGrid } from '/Users/jaspersteenweg/Projects/team-tanky/.worktrees/t31/src/world/navgrid.js';
import { createMatch, drainEvents, stepMatch } from '/Users/jaspersteenweg/Projects/team-tanky/.worktrees/t31/src/sim/match.js';
import { RULES } from '/Users/jaspersteenweg/Projects/team-tanky/.worktrees/t31/src/sim/rules.js';
import { createBot, createBotDriver } from '/Users/jaspersteenweg/Projects/team-tanky/.worktrees/t31/src/sim/bot.js';
const R='/Users/jaspersteenweg/Projects/team-tanky/.worktrees/t31';
const [n,order,from]=[+process.argv[2]||100, process.argv[3]||'01', +process.argv[4]||1];
const level = await loadLevelFromDisk(R,'island_03');
if(process.env.SWAP){level.bases.forEach(b=>b.kind=b.kind==='bay'?'massif':'bay'); level.baseSites.forEach(s=>s.side=1-s.side); console.log('swapped');}
const w=[0,0]; let dr=0;
for (let seed=from; seed<from+n; seed++){
  const m=createMatch(level,buildNavGrid(level),{mode:'duel',seed});
  if(process.env.BONUS)m.money[1]+=+process.env.BONUS;
  const ds=[0,1].map(s=>createBotDriver(createBot(s,{seed:seed*31+s})));
  const ord=order==='alt'?(seed%2?[0,1]:[1,0]):order==='10'?[1,0]:[0,1];
  while(!m.result&&m.time<RULES.matchTime+1){ for(const i of ord) ds[i].step(m); stepMatch(m); drainEvents(m);}
  const win=m.result?.winner; if(win===0||win===1) w[win]++; else dr++;
}
const p=w[0]/(w[0]+w[1]);console.log(order,w,'draw',dr,'share0',p.toFixed(3),'+-',(1.96*Math.sqrt(p*(1-p)/(w[0]+w[1]))).toFixed(3));
