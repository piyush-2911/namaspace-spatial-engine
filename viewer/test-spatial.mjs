import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateNavigation,validatePois,searchPois,createPoiIndex,world,project,cellAt,center,clearCell,segmentClear,findRoute,distance} from '../docs/spatial.mjs';
const makeFloor=(id,cells,origin=[0,0,0])=>({id,name:id,origin,axisX:[1,0,0],axisZ:[0,0,1],up:[0,1,0],min:[0,0],cellSize:1,width:cells[0].length,height:cells.length,cells,eyeHeight:1.6,bodyRadius:.2});
const navOf=floors=>({version:1,sceneId:'test-fixture',units:'reconstruction units',metersPerUnit:null,status:'draft',floors,links:[]});
const endpoint=(x,z,floor='ground')=>({floor,x,z});
let f=makeFloor('ground',['11111','10001','11111','11111']);let n=navOf([f]);
validateNavigation(n,'test-fixture');
assert.deepEqual(project(f,world(f,3,2,1.6)),[3,2,1.6]);
assert.deepEqual(cellAt(f,center(f,2,3)),[2,3]);
assert.equal(clearCell(f,-1,0),false);
assert.equal(clearCell(f,5,0),false);
assert.equal(segmentClear(f,center(f,0,1),center(f,4,1)),false,'cannot tunnel through walls');
const route=findRoute(n,endpoint(0,1),endpoint(4,1));assert.equal(route.distance,6,'route must go around the wall');
assert.equal(route.points.length,7);
assert.equal(findRoute(n,endpoint(0,0),endpoint(0,0)).distance,0);
assert.ok(findRoute(n,endpoint(1,1),endpoint(0,0)).error);
n=navOf([makeFloor('ground',['10','01'])]);assert.ok(findRoute(n,endpoint(0,0),endpoint(1,1)).error,'no diagonal corner cutting');
assert.equal(segmentClear(n.floors[0],center(n.floors[0],0,0),center(n.floors[0],1,1)),false);
assert.throws(()=>validateNavigation({...n,sceneId:'other'},'test-fixture'),/different scene/);
assert.throws(()=>validateNavigation(navOf([{...f,cells:['111']}]),'test-fixture'),/grid/);
assert.throws(()=>validateNavigation(navOf([{...f,axisX:[2,0,0]}]),'test-fixture'),/unit/);
assert.throws(()=>validateNavigation({...navOf([f]),metersPerUnit:0},'test-fixture'),/scale/);
const upper=makeFloor('upper',['111','111','111'],[0,3,0]);f=makeFloor('ground',['111','111','111']);n=navOf([f,upper]);
n.links.push({from:endpoint(2,2),to:endpoint(0,0,'upper'),verified:true,bidirectional:true,points:[center(f,2,2,1.6),[2,3,2],center(upper,0,0,1.6)]});
validateNavigation(n,'test-fixture');assert.ok(findRoute(n,endpoint(0,0),endpoint(2,2,'upper')).points.some(p=>p.floor==='upper'));
assert.ok(!findRoute(n,endpoint(2,2,'upper'),endpoint(0,0)).error);
n.links[0].bidirectional=false;assert.ok(findRoute(n,endpoint(2,2,'upper'),endpoint(0,0)).error);
n.links[0].verified=false;assert.throws(()=>validateNavigation(n,'test-fixture'),/verified/);
// Independent Bellman-Ford oracle on random small maps, including disconnected cases.
let seed=42;const random=()=>((seed=(1664525*seed+1013904223)>>>0)/2**32);
for(let test=0;test<40;test++){
  const rows=Array.from({length:6},()=>Array.from({length:6},()=>random()>.25?'1':'0').join(''));rows[0]='1'+rows[0].slice(1);rows[5]=rows[5].slice(0,5)+'1';
  f=makeFloor('ground',rows);n=navOf([f]);const costs=Array(36).fill(Infinity);costs[0]=0;
  for(let pass=0;pass<36;pass++)for(let a=0;a<36;a++)for(let b=0;b<36;b++){
    const x=a%6,z=Math.floor(a/6),xx=b%6,zz=Math.floor(b/6),dx=Math.abs(x-xx),dz=Math.abs(z-zz);
    if(!clearCell(f,x,z)||!clearCell(f,xx,zz)||dx>1||dz>1||dx+dz===0||dx&&dz&&(!clearCell(f,x,zz)||!clearCell(f,xx,z)))continue;
    costs[b]=Math.min(costs[b],costs[a]+Math.hypot(dx,dz));
  }
  const actual=findRoute(n,endpoint(0,0),endpoint(5,5));if(costs[35]===Infinity)assert.ok(actual.error);else {assert.ok(Math.abs(actual.distance-costs[35])<1e-8);for(let i=1;i<actual.points.length;i++)assert.ok(segmentClear(f,actual.points[i-1].position,actual.points[i].position));}
}
const p={id:'tv',name:'TV wall',category:'Furniture',floor:'living',aliases:['Television','screen'],position:[0,0,0],viewPosition:[1,1,1],viewTarget:[0,0,0],destination:null};
assert.equal(searchPois([p],'television')[0].id,'tv');assert.equal(searchPois([p],'TV WALL')[0].id,'tv');assert.equal(searchPois([p],'missing').length,0);assert.equal(searchPois([p],'','other').length,0);
const indexed=createPoiIndex([p,{...p,id:'cafe',name:'Café corner',category:'Room',aliases:['Coffee counter']}]);
assert.equal(indexed.search('cafe')[0].id,'cafe');assert.equal(indexed.search('offee count')[0].id,'cafe');
assert.equal(indexed.search('co','living','Room')[0].id,'cafe');assert.equal(indexed.search('coffee','living','Furniture').length,0);
assert.equal(indexed.search('screen wall')[0].id,'tv');assert.equal(indexed.search('').length,2);
validatePois({version:1,sceneId:'s',pois:[p]},'s',null);
assert.throws(()=>validatePois({version:1,sceneId:'s',pois:[p,p]},'s',null),/unique/);
assert.throws(()=>validatePois({version:1,sceneId:'s',pois:[{...p,position:[NaN,0,0]}]},'s',null),/coordinates/);
const config=JSON.parse(readFileSync(new URL('../docs/scene.json',import.meta.url))),nav=JSON.parse(readFileSync(new URL('../docs/'+config.navigation,import.meta.url))),places=JSON.parse(readFileSync(new URL('../docs/'+config.pois,import.meta.url)));
validateNavigation(nav,config.sha256);validatePois(places,config.sha256,nav);
assert.equal(nav.evidence.walkableCells,nav.floors.reduce((s,f)=>s+f.cells.join('').split('1').length-1,0));
assert.ok(config.parts.every(p=>p.startsWith('living/')),'default scene is own capture');
console.log('Spatial checks passed: geometry schema, map transforms, wall avoidance, corner clearance, unreachable cases, multi-floor links, 40 independent shortest-path comparisons, search and shipped scene validation.');
