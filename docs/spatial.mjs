// Shared pure spatial model. Unknown/outside cells are never traversable.
export const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
export const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
export const finiteVector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
export function project(f,p){const q=p.map((v,i)=>v-f.origin[i]);return [dot(q,f.axisX),dot(q,f.axisZ),dot(q,f.up)];}
export function world(f,x,z,height=0){return f.origin.map((v,i)=>v+f.axisX[i]*x+f.axisZ[i]*z+f.up[i]*height);}
export function cellAt(f,p){const q=project(f,p);return [Math.floor((q[0]-f.min[0])/f.cellSize),Math.floor((q[1]-f.min[1])/f.cellSize)];}
export function clearCell(f,x,z){return Number.isInteger(x)&&Number.isInteger(z)&&x>=0&&z>=0&&x<f.width&&z<f.height&&f.cells[z][x]==='1';}
export function center(f,x,z,height=0){return world(f,f.min[0]+(x+.5)*f.cellSize,f.min[1]+(z+.5)*f.cellSize,height);}
export function segmentClear(f,a,b){
  const qa=project(f,a),qb=project(f,b),n=Math.max(1,Math.ceil(distance(qa,qb)/(f.cellSize*.2)));
  let previous=cellAt(f,a);
  for(let i=0;i<=n;i++){
    const p=a.map((v,k)=>v+(b[k]-v)*i/n), c=cellAt(f,p);
    if(!clearCell(f,...c))return false;
    if(c[0]!==previous[0]&&c[1]!==previous[1]&&(!clearCell(f,c[0],previous[1])||!clearCell(f,previous[0],c[1])))return false;
    previous=c;
  }
  return true;
}
export function validateNavigation(n,sceneId){
  if(!n||n.version!==1||n.sceneId!==sceneId)throw Error('Navigation belongs to a different scene or schema version.');
  if(!['draft','reviewed'].includes(n.status))throw Error('Navigation status must be draft or reviewed.');
  if(n.metersPerUnit!==null&&!(Number.isFinite(n.metersPerUnit)&&n.metersPerUnit>0))throw Error('Invalid metric scale.');
  if(!Array.isArray(n.floors)||!n.floors.length||n.floors.length>20)throw Error('Expected 1–20 floors.');
  const ids=new Set(); let total=0;
  for(const f of n.floors){
    if(typeof f.id!=='string'||!f.id||ids.has(f.id))throw Error('Floor IDs must be unique.');ids.add(f.id);
    if(typeof f.name!=='string'||f.name.length>100)throw Error('Invalid floor name.');
    for(const key of ['origin','axisX','axisZ','up'])if(!finiteVector(f[key]))throw Error('Invalid floor coordinate frame.');
    for(const a of [f.axisX,f.axisZ,f.up])if(Math.abs(dot(a,a)-1)>.001)throw Error('Floor axes must be unit length.');
    if(Math.abs(dot(f.axisX,f.axisZ))+Math.abs(dot(f.up,f.axisX))+Math.abs(dot(f.up,f.axisZ))>.001)throw Error('Floor axes must be orthogonal.');
    if(!Array.isArray(f.min)||f.min.length!==2||!f.min.every(Number.isFinite))throw Error('Invalid map bounds.');
    if(!Number.isFinite(f.cellSize)||f.cellSize<=0||!Number.isFinite(f.eyeHeight)||f.eyeHeight<=0)throw Error('Invalid floor scale or eye height.');
    if(!Number.isFinite(f.bodyRadius)||f.bodyRadius<=0)throw Error('Navigation must include positive body clearance.');
    if(!Number.isInteger(f.width)||!Number.isInteger(f.height)||f.width<1||f.height<1||(total+=f.width*f.height)>250000)throw Error('Invalid or oversized navigation grid.');
    if(!Array.isArray(f.cells)||f.cells.length!==f.height||f.cells.some(row=>typeof row!=='string'||row.length!==f.width||/[^01]/.test(row)))throw Error('Malformed walkability grid.');
    if(f.mapColors&&(!Array.isArray(f.mapColors)||f.mapColors.length!==f.width*f.height||f.mapColors.some(c=>!finiteVector(c)||c.some(v=>v<0||v>255))))throw Error('Invalid map colors.');
  }
  if(!Array.isArray(n.links)||n.links.length>1000)throw Error('Invalid floor links.');
  for(const l of n.links){
    if(l.verified!==true||!Array.isArray(l.points)||l.points.length<2||l.points.length>2000||!l.points.every(finiteVector))throw Error('Floor links require verified captured paths.');
    for(const end of [l.from,l.to]){const f=n.floors.find(x=>x.id===end?.floor);if(!f||!clearCell(f,end.x,end.z))throw Error('Link endpoint is not walkable.');}
    const a=n.floors.find(x=>x.id===l.from.floor),b=n.floors.find(x=>x.id===l.to.floor);
    if(distance(l.points[0],center(a,l.from.x,l.from.z,a.eyeHeight))>.001||distance(l.points.at(-1),center(b,l.to.x,l.to.z,b.eyeHeight))>.001)throw Error('Link paths must meet endpoint eye positions.');
  }
  return n;
}
export function validatePois(data,sceneId,nav){
  if(!data||data.version!==1||data.sceneId!==sceneId||!Array.isArray(data.pois)||data.pois.length>1000)throw Error('Invalid POI file or wrong scene.');
  const ids=new Set();
  for(const p of data.pois){
    if(typeof p.id!=='string'||!p.id||ids.has(p.id))throw Error('POI IDs must be unique.'); ids.add(p.id);
    if(typeof p.name!=='string'||!p.name.trim()||p.name.length>100||typeof p.category!=='string'||p.category.length>60||typeof p.floor!=='string')throw Error('Invalid POI label.');
    if(!Array.isArray(p.aliases)||p.aliases.length>20||p.aliases.some(x=>typeof x!=='string'||x.length>100))throw Error('Invalid aliases.');
    if(!finiteVector(p.position)||!finiteVector(p.viewPosition)||!finiteVector(p.viewTarget))throw Error('Invalid POI coordinates.');
    if(nav&&!nav.floors.some(f=>f.id===p.floor))throw Error('POI refers to an unknown floor.');
    if(p.destination!==null&&(!p.destination||typeof p.destination.floor!=='string'||!finiteVector(p.destination.position)))throw Error('Invalid standing destination.');
    if(p.destination&&nav){const f=nav.floors.find(f=>f.id===p.destination.floor);if(!f||!clearCell(f,...cellAt(f,p.destination.position)))throw Error('POI destination is not on walkable floor.');}
  }
  return data;
}
const normalize=s=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export function createPoiIndex(pois){
  const rows=pois.map(p=>({p,name:normalize(p.name),text:normalize([p.name,...p.aliases,p.category,p.floor].join(' '))})),postings=new Map();
  rows.forEach((row,i)=>{for(let j=0;j<=row.text.length-3;j++){const gram=row.text.slice(j,j+3);if(!postings.has(gram))postings.set(gram,new Set());postings.get(gram).add(i);}});
  return {search(query='',floor='',category=''){
    const normalized=normalize(query),tokens=normalized.split(/\s+/).filter(Boolean);let candidates=null;
    for(const token of tokens)for(let j=0;j<=token.length-3;j++){
      const matches=postings.get(token.slice(j,j+3))||new Set();
      candidates=candidates===null?new Set(matches):new Set([...candidates].filter(i=>matches.has(i)));
      if(!candidates.size)return [];
    }
    const eligible=candidates===null?rows:[...candidates].map(i=>rows[i]);
    return eligible.filter(({p,text})=>(!floor||p.floor===floor)&&(!category||p.category===category)&&tokens.every(t=>text.includes(t)))
      .map(({p,name})=>({p,score:name===normalized?100:tokens.reduce((s,t)=>s+(name.startsWith(t)?10:name.includes(t)?5:1),0)}))
      .sort((a,b)=>b.score-a.score||a.p.name.localeCompare(b.p.name)).map(x=>x.p);
  }};
}
export function searchPois(pois,query='',floor='',category=''){return createPoiIndex(pois).search(query,floor,category);}
class Heap{
  constructor(){this.a=[];}
  push(v){let i=this.a.push(v)-1;while(i){const p=(i-1)>>1;if(this.a[p].priority<=v.priority)break;this.a[i]=this.a[p];i=p;}this.a[i]=v;}
  pop(){const root=this.a[0],v=this.a.pop();if(this.a.length){let i=0;while(i*2+1<this.a.length){let c=i*2+1;if(c+1<this.a.length&&this.a[c+1].priority<this.a[c].priority)c++;if(this.a[c].priority>=v.priority)break;this.a[i]=this.a[c];i=c;}this.a[i]=v;}return root;}
}
// Dijkstra is A* with h=0. This remains optimal with arbitrary verified stair links.
export function findRoute(nav,start,goal){
  const floors=new Map(nav.floors.map(f=>[f.id,f]));
  const key=p=>JSON.stringify([p.floor,p.x,p.z]);
  for(const p of [start,goal])if(!floors.has(p.floor)||!clearCell(floors.get(p.floor),p.x,p.z))return {error:'Start or destination is outside the walkable map.'};
  const sk=key(start),gk=key(goal),queue=new Heap(),cost=new Map([[sk,0]]),parents=new Map(),nodes=new Map([[sk,start]]);
  queue.push({key:sk,priority:0});let visited=0;
  while(queue.a.length){
    const entry=queue.pop(),k=entry.key;if(entry.priority!==cost.get(k))continue;visited++;
    if(k===gk){
      const edges=[];let at=gk;while(at!==sk){const e=parents.get(at);edges.push(e);at=e.previous;}edges.reverse();
      const first=floors.get(start.floor);const points=[{position:center(first,start.x,start.z,first.eyeHeight),floor:start.floor}];
      for(const e of edges)points.push(...e.points);
      return {points,distance:cost.get(gk),visited};
    }
    const p=nodes.get(k),f=floors.get(p.floor),edges=[];
    for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
      if(!dx&&!dz)continue;const x=p.x+dx,z=p.z+dz;
      if(!clearCell(f,x,z)||dx&&dz&&(!clearCell(f,p.x+dx,p.z)||!clearCell(f,p.x,p.z+dz)))continue;
      edges.push({to:{floor:f.id,x,z},weight:Math.hypot(dx,dz)*f.cellSize,points:[{position:center(f,x,z,f.eyeHeight),floor:f.id}]});
    }
    for(const l of nav.links){
      const forward=key(l.from)===k,reverse=key(l.to)===k&&l.bidirectional!==false;
      if(!forward&&!reverse)continue;
      const to=forward?l.to:l.from,path=forward?l.points:[...l.points].reverse();
      edges.push({to,weight:path.slice(1).reduce((s,v,i)=>s+distance(v,path[i]),0),points:path.slice(1).map((v,i)=>({position:v,floor:i===path.length-2?to.floor:p.floor,connector:true}))});
    }
    for(const e of edges){const nk=key(e.to),value=cost.get(k)+e.weight;if(value<(cost.get(nk)??Infinity)){cost.set(nk,value);nodes.set(nk,e.to);parents.set(nk,{previous:k,points:e.points});queue.push({key:nk,priority:value});}}
  }
  return {error:'No connected walking path. Unknown areas and obstacles remain blocked.',visited};
}
