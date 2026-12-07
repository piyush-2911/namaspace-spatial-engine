import * as THREE from 'three';
import {validateNavigation,validatePois,createPoiIndex,project,world,cellAt,clearCell,center,segmentClear,findRoute,distance} from './spatial.mjs';
const $=id=>document.getElementById(id);
const option=(value,text)=>{const o=document.createElement('option');o.value=value;o.textContent=text;return o;};
export async function setupSpatial({camera,viewer,config,clearInput,onCameraChange}){
  let nav=null,pois=[],selected=null,draft=null,picking=false,choosingStart=false,route=null,following=false,routeIndex=0,currentFloor='',lastMap=0,noticeTimer;
  const key='namaspace:'+config.sha256+':round2';
  let poiIndex=createPoiIndex([]);
  const markers=new Map(), map=$('minimap'),ctx=map.getContext('2d'),mapImages=new Map();
  const line=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({color:0xd0f297,depthTest:false}));
  const overlay=new THREE.Scene();
  line.frustumCulled=false;line.renderOrder=100;line.visible=false;overlay.add(line);
  const preview=new THREE.Mesh(new THREE.SphereGeometry(.045,12,8),new THREE.MeshBasicMaterial({color:0xffc979,depthTest:false}));
  preview.visible=false;overlay.add(preview);
  function notify(text){$('notice').textContent=text;$('notice').hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('notice').hidden=true,6500);}
  function tab(name){$('explorer').hidden=false;$('toggle-panel').setAttribute('aria-expanded','true');document.querySelectorAll('[data-tab]').forEach(b=>{const active=b.dataset.tab===name;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;$(b.dataset.tab+'-pane').hidden=!active;});}
  document.querySelectorAll('[data-tab]').forEach(b=>{b.onclick=()=>tab(b.dataset.tab);b.onkeydown=e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();const buttons=[...document.querySelectorAll('[data-tab]')],i=buttons.indexOf(b),next=buttons[(i+(e.key==='ArrowRight'?1:2))%3];tab(next.dataset.tab);next.focus();};});
  $('toggle-panel').onclick=()=>{$('explorer').hidden=!$('explorer').hidden;$('toggle-panel').setAttribute('aria-expanded',String(!$('explorer').hidden));};
  const floor=id=>nav?.floors.find(f=>f.id===id);
  const activeFloor=()=>floor(currentFloor);
  function save(){try{localStorage.setItem(key,JSON.stringify({navigation:nav,places:{version:1,sceneId:config.sha256,pois}}));$('storage-status').textContent='Saved on this browser. Export to share.';}catch{$('storage-status').textContent='Browser storage is unavailable or full. Export your changes before closing.';}}
  async function json(url){const r=await fetch(url);if(!r.ok)throw Error('Could not load '+url);return r.json();}
  let publishedNav=null,publishedPois=[];
  try{if(config.navigation)publishedNav=validateNavigation(await json(config.navigation),config.sha256);}catch(e){notify(e.message);}
  try{if(config.pois)publishedPois=validatePois(await json(config.pois),config.sha256,publishedNav).pois;}catch(e){notify(e.message);}
  nav=structuredClone(publishedNav);pois=structuredClone(publishedPois);
  try{const saved=JSON.parse(localStorage.getItem(key)||'null');if(saved){const n=saved.navigation?validateNavigation(saved.navigation,config.sha256):null;const p=validatePois(saved.places,config.sha256,n);nav=n;pois=p.pois;$('storage-status').textContent='Restored your local scene edits.';}}catch{$('storage-status').textContent='Stored data could not be validated. Published data is loaded; export changes to keep a backup.';}
  function fillFloors(){
    for(const id of ['floor-filter','poi-floor','map-floor']){const value=$(id).value;$(id).replaceChildren();if(id==='floor-filter')$(id).append(option('','All floors'));for(const f of nav?.floors||[{id:'living',name:'Living room'}])$(id).append(option(f.id,f.name));if([...$(id).options].some(o=>o.value===value))$(id).value=value;}
    currentFloor=nav?.floors[0]?.id||'';mapImages.clear();
    let clear=0;
    for(const f of nav?.floors||[]){
      const c=document.createElement('canvas');c.width=f.width;c.height=f.height;const cx=c.getContext('2d'),im=cx.createImageData(f.width,f.height);
      for(let z=0;z<f.height;z++)for(let x=0;x<f.width;x++){const i=z*f.width+x,color=f.mapColors?.[i]||[35,46,40],walk=clearCell(f,x,z);if(walk)clear++;im.data.set([...(walk?[64,118,86]:color.map(v=>Math.round(v*.65))),255],i*4);}cx.putImageData(im,0,0);mapImages.set(f.id,c);
    }
    $('set-start').disabled=!clear;
    $('export-nav').disabled=!nav;
    $('nav-quality').textContent=nav?`${nav.status==='reviewed'?'Reviewed':'Draft'} navigation map · ${clear} clear cells. ${nav.limitations||''}`:'No navigation map supplied. Import reconstructed geometry to enable routing.';
    $('nav-evidence').textContent=nav?.evidence?`${nav.evidence.inputGaussians?.toLocaleString()||'—'} captured Gaussians · ${nav.evidence.floorInliers?.toLocaleString()||'—'} floor inliers. ${nav.method||''}`:'';
    $('map-status').textContent=clear?`${nav.status==='draft'?'Draft estimate. ':''}Green cells have modeled clearance. Unknown space is blocked.`:'Position map only. Current capture has no reliably clear walking cells. Better floor geometry is needed.';
  }
  function rebuildMarkers(){for(const b of markers.values())b.remove();markers.clear();for(const p of pois){const b=document.createElement('button');b.className='poi-marker';b.textContent=p.name;b.setAttribute('aria-label','Select '+p.name);b.onclick=()=>choose(p.id);$('markers').append(b);markers.set(p.id,b);}}
  function refreshResults(){
    const found=poiIndex.search($('search').value,$('floor-filter').value,$('category-filter').value);$('poi-results').replaceChildren();$('result-count').textContent=found.length?`${found.length} ${found.length===1?'place':'places'}`:'No matching places. Try a different name or clear the filters.';
    for(const p of found){const b=document.createElement('button');b.classList.toggle('active',p.id===selected);const title=document.createElement('span'),meta=document.createElement('small');title.textContent=p.name;meta.textContent=`${p.category} · ${floor(p.floor)?.name||p.floor}`;b.append(title,meta);b.onclick=()=>choose(p.id);$('poi-results').append(b);}
  }
  function refresh(){
    const previous=$('category-filter').value;$('category-filter').replaceChildren(option('','All categories'));for(const c of [...new Set(pois.map(p=>p.category))].sort())$('category-filter').append(option(c,c));if([...$('category-filter').options].some(o=>o.value===previous))$('category-filter').value=previous;
    poiIndex=createPoiIndex(pois);rebuildMarkers();refreshResults();$('export-pois').disabled=false;
    const p=pois.find(p=>p.id===selected);$('poi-detail').hidden=!p;if(p){$('poi-title').textContent=p.name;$('poi-meta').textContent=`${p.category} · ${floor(p.floor)?.name||p.floor}${p.destination?' · Walking destination assigned':' · No walking destination yet'}`;}
  }
  function choose(id){selected=id;clearRoute();tab('explore');refresh();const p=pois.find(p=>p.id===id);if(p&&floor(p.floor))$('map-floor').value=p.floor;}
  ['search','floor-filter','category-filter'].forEach(id=>$(id).addEventListener(id==='search'?'input':'change',refreshResults));
  function clearRoute(message='Select a place to plan a route.'){
    route=null;following=false;routeIndex=0;line.geometry.dispose();line.geometry=new THREE.BufferGeometry();line.visible=false;
    $('route-status').textContent=message;$('follow-route').disabled=true;$('follow-route').textContent='Walk route';$('cancel-route').disabled=true;
  }
  function pauseRoute(){if(following){following=false;$('follow-route').textContent='Resume walking';$('route-status').textContent=$('route-status').textContent.replace('Following route','Paused');}}
  function stop(){pauseRoute();picking=false;choosingStart=false;document.body.classList.remove('picking');}
  function cameraChanged(){camera.updateMatrixWorld(true);onCameraChange();}
  function reset(){stop();clearRoute();$('movement-mode').value='fly';}
  $('view-poi').onclick=()=>{const p=pois.find(p=>p.id===selected);if(!p)return;reset();camera.position.fromArray(p.viewPosition);camera.up.fromArray(floor(p.floor)?.up||config.up);camera.lookAt(new THREE.Vector3(...p.viewTarget));currentFloor=p.floor;clearInput();cameraChanged();notify('Moved to saved viewpoint. This is a view jump, not a walking route.');};
  function edit(p=null){stop();draft=p?structuredClone(p):null;preview.visible=!!draft;if(draft)preview.position.fromArray(draft.position);$('poi-id').value=p?.id||'';$('poi-name').value=p?.name||'';$('poi-category').value=p?.category||'Place';$('poi-aliases').value=p?.aliases.join(', ')||'';$('poi-floor').value=p?.floor||currentFloor;$('save-poi').disabled=!draft;$('delete-poi').disabled=!p;$('pick-status').textContent=p?'Marker selected. Pick another surface to reposition it.':'Choose a visible point in the room.';destinationStatus();tab('edit');}
  function destinationStatus(){$('destination-status').textContent=draft?.destination?'Standing destination assigned on '+(floor(draft.destination.floor)?.name||draft.destination.floor)+'.':'No walking destination assigned. It must be on clear floor.';}
  $('edit-poi').onclick=()=>edit(pois.find(p=>p.id===selected));$('new-poi').onclick=()=>edit();
  $('pick-poi').disabled=false;$('pick-poi').onclick=()=>{picking=true;choosingStart=false;clearInput();following=false;document.body.classList.add('picking');$('pick-status').textContent='Click a surface in the 3D room. Escape cancels.';notify('Click a visible surface to place the marker.');};
  function pick(e){
    if(!picking)return false;
    const rect=$('viewport').getBoundingClientRect(),hits=[];camera.updateMatrixWorld(true);viewer.raycaster.setFromCameraAndScreenPosition(camera,new THREE.Vector2(e.clientX-rect.left,e.clientY-rect.top),new THREE.Vector2(rect.width,rect.height));viewer.raycaster.intersectSplatMesh(viewer.splatMesh,hits);
    if(!hits.length){notify('No reconstructed surface here. Choose a clearly visible surface.');return true;}
    const direction=new THREE.Vector3();camera.getWorldDirection(direction);
    draft={...(draft||{}),id:draft?.id||crypto.randomUUID(),position:hits[0].origin.toArray(),viewPosition:camera.position.toArray(),viewTarget:camera.position.clone().add(direction).toArray(),floor:$('poi-floor').value,destination:draft?.destination||null};
    preview.position.fromArray(draft.position);preview.visible=true;$('save-poi').disabled=false;$('pick-status').textContent='Surface selected. Name the place and save it.';stop();return true;
  }
  $('assign-destination').onclick=()=>{const f=activeFloor();if(!draft){notify('Pick a marker first.');return;}if(!f||!clearCell(f,...cellAt(f,camera.position.toArray()))){notify('Current position is not on mapped clear floor. Import better geometry, or choose a valid walking start on the map.');return;}const [x,z]=cellAt(f,camera.position.toArray());draft.destination={floor:f.id,position:center(f,x,z)};destinationStatus();};
  $('poi-form').onsubmit=e=>{e.preventDefault();if(!draft)return;const p={...draft,name:$('poi-name').value.trim(),category:$('poi-category').value.trim(),aliases:$('poi-aliases').value.split(',').map(x=>x.trim()).filter(Boolean),floor:$('poi-floor').value};try{validatePois({version:1,sceneId:config.sha256,pois:[p]},config.sha256,nav);const i=pois.findIndex(x=>x.id===p.id);if(i<0){if(pois.length>=1000)throw Error('Scene supports at most 1000 places.');pois.push(p);}else pois[i]=p;save();preview.visible=false;choose(p.id);notify('Place saved on this browser. Export to share it.');}catch(err){notify(err.message);}};
  $('delete-poi').onclick=()=>{const id=$('poi-id').value,p=pois.find(p=>p.id===id);if(!p||!confirm(`Delete “${p.name}” from this browser's places?`))return;pois=pois.filter(p=>p.id!==id);selected=null;clearRoute();save();edit();refresh();notify('Place removed.');};
  function currentStart(){const f=activeFloor();if(!f)return null;const [x,z]=cellAt(f,camera.position.toArray());return {floor:f.id,x,z};}
  function distanceLabel(n){return nav?.metersPerUnit?`${(n*nav.metersPerUnit).toFixed(1)} m`:`${n.toFixed(1)} reconstruction units`;}
  function plan(){
    clearRoute();const p=pois.find(p=>p.id===selected);if(!nav||!p?.destination){clearRoute('This place has no valid walking destination yet. Assign one on clear floor after validating the map.');return;}
    const start=currentStart(),f=floor(p.destination.floor);if(!start||!f){clearRoute('Choose a walking start on the map.');return;}
    const [x,z]=cellAt(f,p.destination.position),result=findRoute(nav,start,{floor:f.id,x,z});
    if(result.error){clearRoute(result.error);return;}
    const sf=activeFloor(),actual=world(sf,...project(sf,camera.position.toArray()).slice(0,2),sf.eyeHeight);
    if(!segmentClear(sf,actual,result.points[0].position)){clearRoute('Cannot safely connect current position to the walking grid. Choose a clear start cell.');return;}
    result.distance+=distance(actual,result.points[0].position);result.points.unshift({position:actual,floor:sf.id});route=result;routeIndex=1;
    camera.position.fromArray(actual);camera.up.fromArray(sf.up);$('movement-mode').value='walk';cameraChanged();
    const points=result.points.map(p=>{const f=floor(p.floor);return new THREE.Vector3(...p.position).addScaledVector(new THREE.Vector3(...f.up),-f.eyeHeight+.06);});
    line.geometry.dispose();line.geometry=new THREE.BufferGeometry().setFromPoints(points);line.visible=true;
    $('route-status').textContent=`${p.name} · ${distanceLabel(result.distance)} · ${nav.status==='draft'?'draft geometry; verify before use':'reviewed map'}. Shortest path on this grid.`;$('follow-route').disabled=false;$('cancel-route').disabled=false;
  }
  $('navigate-poi').onclick=plan;$('cancel-route').onclick=()=>clearRoute();
  $('follow-route').onclick=()=>{if(!route)return;if(following){pauseRoute();return;}following=true;clearInput();$('follow-route').textContent='Pause walking';};
  $('movement-mode').onchange=()=>{stop();if($('movement-mode').value==='walk'){const f=activeFloor(),p=camera.position.toArray();if(!f||!clearCell(f,...cellAt(f,p))){$('movement-mode').value='fly';notify('This position has no clear walking floor. Choose a valid start on the map.');return;}camera.position.fromArray(world(f,...project(f,p).slice(0,2),f.eyeHeight));camera.up.fromArray(f.up);cameraChanged();}clearRoute();};
  $('set-start').onclick=()=>{choosingStart=true;picking=false;notify('Click a green clear-floor cell on the map to set your walking start.');};
  function mapTransform(f){const scale=Math.min((map.width-24)/f.width,(map.height-24)/f.height);return {scale,left:(map.width-f.width*scale)/2,top:(map.height-f.height*scale)/2};}
  map.onclick=e=>{const f=floor($('map-floor').value);if(!f)return;const r=map.getBoundingClientRect(),px=(e.clientX-r.left)*map.width/r.width,py=(e.clientY-r.top)*map.height/r.height,t=mapTransform(f),x=Math.floor((px-t.left)/t.scale),z=Math.floor((py-t.top)/t.scale);
    if(choosingStart){if(!clearCell(f,x,z)){notify('That cell is blocked or unobserved. Choose a green cell.');return;}stop();clearRoute();currentFloor=f.id;camera.position.fromArray(center(f,x,z,f.eyeHeight));camera.up.fromArray(f.up);$('movement-mode').value='walk';clearInput();cameraChanged();notify('Walking start selected. Choose a destination.');return;}
    const candidates=pois.filter(p=>p.floor===f.id).map(p=>{const q=project(f,p.position);return {p,d:Math.hypot(t.left+(q[0]-f.min[0])/f.cellSize*t.scale-px,t.top+(q[1]-f.min[1])/f.cellSize*t.scale-py)};}).sort((a,b)=>a.d-b.d);if(candidates[0]?.d<16)choose(candidates[0].p.id);
  };
  function download(filename,data){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  $('export-pois').onclick=()=>download('pois.json',{version:1,sceneId:config.sha256,pois});$('export-nav').onclick=()=>{if(nav)download('navigation.json',nav);};
  for(const kind of ['pois','nav'])$('import-'+kind).onchange=async e=>{try{const file=e.target.files[0];if(!file)return;if(file.size>8*1024*1024)throw Error('JSON file must be smaller than 8 MB.');const data=JSON.parse(await file.text());if(kind==='pois'){const p=validatePois(data,config.sha256,nav);if(!confirm(`Replace local places with ${p.pois.length} imported places? Export current places first if needed.`))return;pois=p.pois;}else{const n=validateNavigation(data,config.sha256);if(!confirm('Replace this browser’s navigation map? Only import geometry reviewed against your capture.'))return;nav=n;for(const p of pois){if(!floor(p.floor))p.floor=nav.floors[0].id;if(p.destination){const f=floor(p.destination.floor);if(!f||!clearCell(f,...cellAt(f,p.destination.position)))p.destination=null;}}fillFloors();}reset();selected=null;draft=null;preview.visible=false;save();refresh();notify('Imported and saved on this browser.');}catch(err){notify(err.message);}finally{e.target.value='';}};
  $('restore-data').onclick=()=>{if(!confirm('Restore published places and map? This replaces your local edits. Export them first if needed.'))return;nav=structuredClone(publishedNav);pois=structuredClone(publishedPois);selected=null;draft=null;preview.visible=false;reset();fillFloors();save();refresh();};
  window.addEventListener('keydown',e=>{if(e.code==='Escape'){stop();clearInput();}});window.addEventListener('blur',stop);document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
  function move(delta){
    if(!delta.lengthSq())return;following=false;$('follow-route').textContent='Walk route';
    if($('movement-mode').value==='fly'){camera.position.add(delta);return;}
    const f=activeFloor();if(!f)return;delta.addScaledVector(new THREE.Vector3(...f.up),-delta.dot(new THREE.Vector3(...f.up)));
    const before=camera.position.toArray(),after=camera.position.clone().add(delta).toArray();
    if(segmentClear(f,before,after))camera.position.fromArray(world(f,...project(f,after).slice(0,2),f.eyeHeight));
    // A manual move invalidates the route start; regenerate from the new location.
    if(route)plan();
  }
  function drawMap(){
    const f=floor($('map-floor').value);ctx.clearRect(0,0,map.width,map.height);if(!f)return;const t=mapTransform(f),image=mapImages.get(f.id);ctx.imageSmoothingEnabled=false;if(image)ctx.drawImage(image,t.left,t.top,f.width*t.scale,f.height*t.scale);
    const coords=p=>{const q=project(f,p);return [t.left+(q[0]-f.min[0])/f.cellSize*t.scale,t.top+(q[1]-f.min[1])/f.cellSize*t.scale];};
    if(route){ctx.strokeStyle='#d0f297';ctx.lineWidth=2;ctx.beginPath();let previous=false;for(const point of route.points){if(point.floor!==f.id){previous=false;continue;}const [x,y]=coords(point.position);if(previous)ctx.lineTo(x,y);else ctx.moveTo(x,y);previous=true;}ctx.stroke();}
    for(const p of pois.filter(p=>p.floor===f.id)){const [x,y]=coords(p.position);ctx.fillStyle=p.id===selected?'#fff':'#ffc979';ctx.beginPath();ctx.arc(x,y,p.id===selected?5:3,0,Math.PI*2);ctx.fill();}
    if(currentFloor===f.id){const [x,y]=coords(camera.position.toArray()),dir=new THREE.Vector3();camera.getWorldDirection(dir);const angle=Math.atan2(dir.dot(new THREE.Vector3(...f.axisZ)),dir.dot(new THREE.Vector3(...f.axisX)));ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.fillStyle='#d0f297';ctx.strokeStyle='#102019';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(9,0);ctx.lineTo(-6,-5);ctx.lineTo(-4,0);ctx.lineTo(-6,5);ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();}
  }
  function update(dt,time){
    let changed=false;
    if(following&&route){
      let budget=dt*config.movementScale*Number($('speed').value);
      while(budget>0&&routeIndex<route.points.length){const next=route.points[routeIndex],v=new THREE.Vector3(...next.position),d=camera.position.distanceTo(v);if(d<=budget+1e-7){camera.position.copy(v);budget-=d;currentFloor=next.floor;routeIndex++;}else{camera.position.lerp(v,budget/d);budget=0;}changed=true;}
      const next=route.points[routeIndex];if(next){camera.up.fromArray(activeFloor().up);camera.lookAt(new THREE.Vector3(...next.position));const remaining=distance(camera.position.toArray(),next.position)+route.points.slice(routeIndex+1).reduce((s,p,i)=>s+distance(p.position,route.points[routeIndex+i].position),0);$('route-status').textContent=`Following route · ${distanceLabel(remaining)} remaining${nav.status==='draft'?' · draft geometry':''}`;}else{following=false;$('follow-route').disabled=true;$('follow-route').textContent='Arrived';$('route-status').textContent='Arrived at '+(pois.find(p=>p.id===selected)?.name||'destination')+'.';}
      $('map-floor').value=currentFloor;cameraChanged();
    }
    if(time-lastMap>80){lastMap=time;drawMap();camera.updateMatrixWorld(true);for(const p of pois){const b=markers.get(p.id),v=new THREE.Vector3(...p.position).project(camera);b.hidden=v.z<-1||v.z>1||Math.abs(v.x)>1||Math.abs(v.y)>1||p.floor!==currentFloor;b.style.left=(v.x*.5+.5)*innerWidth+'px';b.style.top=(-v.y*.5+.5)*innerHeight+'px';b.classList.toggle('active',p.id===selected);}}
    return changed;
  }
  fillFloors();refresh();tab('explore');
  return {pick,move,update,reset,stop,renderOverlay(renderer){const previous=renderer.autoClear;renderer.autoClear=false;renderer.render(overlay,camera);renderer.autoClear=previous;},isPicking:()=>picking,isWalking:()=>$('movement-mode').value==='walk',walkUp:()=>activeFloor()?.up||config.up};
}
