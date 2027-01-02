/* Wind for the kite spots map. Adds itself to the Leaflet map that is already on the page.
   The page needs: map, stateLayers, visibleChild, grow, shrink, isTouch and normalizeLink.
   If the forecast cannot load, the map carries on exactly as it was. */
(function(){
'use strict';
if(typeof map==='undefined'||typeof stateLayers==='undefined'||typeof DecompressionStream==='undefined')return;
const HOME=new URL('.',document.currentScript.src).href,GUIDES='https://spots.kitingspots.com/';
const $=i=>document.getElementById('kw-'+i),esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt()+';'),R=Math.PI/180;
// Rapture colours: pearl (calm), green (send it), tangerine (Rapture), marine blue (Meet God). [knots, colour]
const SCALE=[[0,'#faebd7'],[5,'#dcebdd'],[9,'#a9dacd'],[13,'#66c0b4'],[17,'#84cba6'],[20,'#c3dd95'],[23,'#f9dd82'],[26,'#ffbb5e'],[28,'#ff9645'],[32,'#f2703f'],[36,'#cf4f5c'],[40,'#96437a'],[44,'#5a3f85'],[49,'#274a7d'],[55,'#0b3a63'],[62,'#012a4a']].map(([k,c])=>[k,[1,3,5].map(i=>parseInt(c.slice(i,i+2),16))]);
function mix(k){k=Math.min(k,SCALE.at(-1)[0]);const i=Math.max(1,SCALE.findIndex(s=>s[0]>=k)),[a,p]=SCALE[i-1],[b,q]=SCALE[i];return p.map((v,j)=>Math.round(v+(q[j]-v)*(k-a)/(b-a)))}
const windCol=k=>'rgb('+mix(k).join()+')';
// Icons are paths in a 24 by 24 box: [path, fill, stroke].
const RATE={
  foil:['Foil','#8fd0ff',[['M12 7V17.500','','#10222e'],['M2 6.500C4 4.500 19 4 22 5.500C20 8 5 8.500 2 6.500Z','#8fd0ff','#10222e'],['M4.500 19.500C8 16.500 16 16.500 19.500 19.500C16 18.700 8 18.700 4.500 19.500Z','#10222e','#10222e']]],
  send:['Send it','#1f9a8c',[['M3 11L12 21L21 11M8.5 8.2L12 21L15.500 8.2','','#10222e'],['M2 12C4 2 20 2 22 12C17.500 7.500 6.500 7.500 2 12Z','#1f9a8c','#10222e'],['M10.500 21A1.500 1.500 0 1 0 13.500 21A1.500 1.500 0 1 0 10.500 21Z','#10222e','']]],
  push:['Rapture','#f5792a',[['M3 11L12 21L21 11M8.5 8.2L12 21L15.500 8.2','','#10222e'],['M2 12C4 2 20 2 22 12C17.500 7.500 6.500 7.500 2 12Z','#f5792a','#10222e'],['M10.500 21A1.500 1.500 0 1 0 13.500 21A1.500 1.500 0 1 0 10.500 21Z','#10222e','']]],
  pub:['Pub/offshore','#faebd7',[['M15 11H20V18H15','','#10222e'],['M5 8H15.500V21H5Z','#f3a712','#10222e'],['M8.500 11.500V18M12 11.500V18','','#fff'],['M4 9C2.500 5 6.500 3.500 8 5C9.500 2 13.500 2.500 13.500 4.500C16.500 4 17.500 7 16 9Z','#fff','#10222e']]],
  big:['Meet God','#012a4a',[['M8 9.500L12 21L16 9.500M12 8V21','','#10222e'],['M6.500 10C7.500 3.500 16.500 3.500 17.500 10C15 7.500 9 7.500 6.500 10Z','#012a4a','#10222e'],['M1 13H6M2.500 17H8M18 13H23M16 17H21.500','','#012a4a'],['M10.500 21A1.500 1.500 0 1 0 13.500 21A1.500 1.500 0 1 0 10.500 21Z','#10222e','']]]};
// pearl needs a marine outline to show on white or pale shading
const swatch=k=>'background:'+RATE[k][1]+(k=='pub'||k=='foil'?';box-shadow:inset 0 0 0 1.5px #012a4a':'');
const pic=r=>`<svg viewBox="0 0 24 24" aria-hidden="true" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${RATE[r][2].map(p=>`<path d="${p[0]}" fill="${p[1]||'none'}" stroke="${p[2]||'none'}"/>`).join('')}</svg>`;

const DIR=['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'],dir=d=>DIR[Math.round(d/22.5)%16];
const wrap=(x,n)=>((x%n)+n)%n;

// ---- THE FORECAST ----
let F=null,on=false,hour=0,last=24,now=0,sel=null,timer=0,showIso=false,info={},spots=[],towns=null;
let store=[]; // store[time][level][tile]
const STEP=[1,.3,.1],KN=1.9438;
const asked=new Map();
const pause=ms=>new Promise(r=>setTimeout(r,ms));
// a dropped file is asked for again twice before giving up. A missing one (404) means a newer forecast has replaced it
async function get(f,o,tries=3){try{const r=await fetch(HOME+f,o);if(!r.ok)throw Error(f+' '+r.status);return r}catch(e){if(tries<2||/ 404$/.test(e.message))throw e;await pause(tries==3?500:1500);return get(f,o,tries-1)}}
async function unzip(f){const r=await get(f);return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())}
function rows(d,w){for(let i=0;i<d.length;i+=w)for(let j=i+1;j<i+w;j++)d[j]+=d[j-1];return d} // files hold the change from point to point
function load(n,file,done){
  const f=F,id=f.run+f.resol+'/'+n+'/'+file;
  if(!asked.has(id))asked.set(id,unzip(f.run+'/'+n+'/'+file).then(d=>{if(F===f)done(d)}).catch(e=>{asked.delete(id);if(/ 404$/.test(e.message))renew();throw e}));
  return asked.get(id);
}
const cell=n=>store[n]||(store[n]=[[],[],[],null,null]);
const tile=(n,l,y,x)=>load(n,l+'_'+y+'_'+x+'.bin',d=>{const w=l?201:361;cell(n)[l][y*18+x]={w,h:d.length/3/w,d:rows(d,w)}});
const dots=n=>load(n,'spots.bin',d=>{cell(n)[3]=rows(d,F.spots.length)});
const press=n=>load(n,'p.bin',d=>{const p=new Uint16Array(d.buffer);cell(n)[4]=rows(p,361)});
// the two forecast times either side of an hour, and how far between them it falls
function times(h){const t=now+h*3600,T=F.times;let n=0;while(n<T.length-2&&T[n+1]<=t)n++;return[n,Math.max(0,Math.min(1,(t-T[n])/(T[n+1]-T[n])))]}
function read(n,lat,lon,level,out){
  const s=store[n];if(!s)return false;
  for(let l=level;l>=0;l--){
    const gy=(90-lat)/STEP[l],gx=wrap(lon+180,360)/STEP[l],ty=l?Math.min(gy/200|0,l==1?2:8):0,tx=l?Math.min(gx/200|0,l==1?5:17):0,t=s[l][ty*18+tx];
    if(!t)continue;
    const y=Math.max(0,Math.min(t.h-1.001,gy-ty*200)),x=Math.min(t.w-1.001,gx-tx*200),j=y|0,i=x|0,b=y-j,a=x-i,w=t.w,q=w*t.h,d=t.d;
    for(let k=0,p=j*w+i;k<3;k++,p+=q)out[k]=(d[p]*(1-a)+d[p+1]*a)*(1-b)+(d[p+w]*(1-a)+d[p+w+1]*a)*b;
    return true;
  }
  return false;
}
const A=[0,0,0],B=[0,0,0];
// wind at a place: [blowing east, blowing north, gust] in knots, or null while it loads
function vec(lat,lon,h,level,tm){
  const[n,q]=tm||times(h);if(!read(n,lat,lon,level,A)||!read(n+1,lat,lon,level,B))return null;
  return blend(q);
}
const blend=q=>{const m=i=>A[i]+(B[i]-A[i])*q,u=F.unit*KN;return[(m(0)-128)*u,(m(1)-128)*u,m(2)*u]};
function wind(o,h){
  let v=null;
  if(o.i>=0){const[n,q]=times(h),a=store[n]&&store[n][3],b=store[n+1]&&store[n+1][3],c=F.spots.length;if(a&&b){for(let k=0;k<3;k++){A[k]=a[k*c+o.i];B[k]=b[k*c+o.i]}v=blend(q)}}
  else v=vec(o.lat,o.lon,h,2);
  if(!v)return null;const k=Math.hypot(v[0],v[1]);
  return{k,g:Math.max(k,v[2]),from:wrap(Math.atan2(-v[0],-v[1])/R,360)};
}
const levelFor=z=>z<5?0:z<7?1:2;
// fetch what the screen needs for an hour
function fetchView(h){
  const want=[],[n]=times(h),l=levelFor(map.getZoom()),b=map.getBounds(),s=STEP[l]*200;
  for(const t of[n,n+1]){
    want.push(tile(t,0,0,0),dots(t));if(showIso)want.push(press(t));
    if(l)for(let y=Math.max(0,Math.floor((90-Math.min(90,b.getNorth()))/s));y<=Math.min(l==1?2:8,Math.floor((90-Math.max(-89.9,b.getSouth()))/s));y++)
      for(let x=Math.floor((b.getWest()+180)/s);x<=Math.floor((b.getEast()+180)/s);x++)want.push(tile(t,l,y,wrap(x,360/s)));
  }
  return Promise.allSettled(want);
}
// true once the wind either side of an hour has arrived, for the map and for the spots
const ready=h=>{const[n]=times(h);return[n,n+1].every(t=>store[t]&&store[t][0][0]&&store[t][3])};
let turn=0;
function refresh(){if(!on||!F)return Promise.resolve();const me=++turn;return fetchView(hour).then(()=>{if(me!=turn||!on)return;draw();if(!ready(hour))setTimeout(()=>{if(me==turn)refresh()},3000)})} // never leave the map blank: keep asking

// ---- THE RULES. Knots, and how the wind meets the beach. Change them here. ----
// Which way the wind meets the beach, from the way the beach faces (b) and where the wind is from.
const off=(b,from)=>Math.abs((from-b+540)%360-180);
const angle=d=>d<30?'onshore':d<60?'cross-onshore':d<=95?'cross-shore':d<150?'cross-offshore':'offshore';
// Each rating starts at this average wind. Very strong gusts lift a spot to the higher rating.
const LIMIT={foil:8,send:13,push:25,big:36},GUSTY={foil:99,send:25,push:35,big:45};
function rate(o,h){
  const w=wind(o,h);if(!w)return null;
  const k=Math.round(w.k),g=Math.round(w.g),i=o.info||{},out=(r,why,name)=>({r,why,w,name});let take='';
  if(i.ban)return out('pub','Kiting isn’t allowed here.','No kiting');
  if(k<LIMIT.foil)return out('pub','Only '+k+(k==1?' knot':' knots')+(g>=GUSTY.send?', but gusting '+g:'')+'.');
  // Winds set by hand on the check page beat everything else.
  if(i.set){
    const[p,q]=i.set,all=q-p>=360,hit=([p,q])=>wrap(w.from-p,360)<=wrap(q-p-.01,360)+.01;
    if(!all&&!hit(i.set)){
      const x=(i.also||[]).find(hit); // the guide's wind counts too
      if(x)take=x[2]?` The guide rates this wind, but it’s ${x[2]} here, so take care.`:'';
      else return out('pub',`${k} knots from the ${dir(w.from)}, but this spot works from ${i.wind}.`,'Wrong direction');
    }
    i.dirs=[[0,359]];i.sea=null; // already checked above
  }
  // The beach comes first: any wind along it or onto it is rated on strength, in the guide or not.
  // Offshore wind only counts where the guide itself lists it. A spot with no facing goes by its guide.
  const known=i.dirs&&i.dirs.length,within=give=>known&&i.dirs.some(([p,q])=>wrap(w.from-p+give,360)<=wrap(q-p,360)+2*give);
  const d=i.sea==null?null:off(i.sea,w.from),a=d==null?'':angle(d),away=d>90; // the facings can be 20 degrees or so out, so unlisted wind stops at side-on
  const listed=within(d>105?1:20),guide=known?' The guide lists '+i.wind.replace(/\.$/,'')+'.':'';
  if(!listed&&away)return out('pub',k+' knots from the '+dir(w.from)+(d<150?', which is partly offshore here':', which is offshore here')+', so it can push you out to sea.','Offshore');
  if(known&&!listed&&d==null)return out('pub',`${k} knots from the ${dir(w.from)}, but this spot wants ${i.wind}.`,'Wrong direction');
  const kn=k+' knots, gusting '+g+'.',cap=a.charAt(0).toUpperCase()+a.slice(1);
  const note=take||(listed?(d>120?' The guide lists this wind, but it looks '+a+' here, so take care.':''):!a?'':a=='onshore'?' Straight onshore here, so launching is harder.'+guide:' '+cap+' here.'+guide);
  const lv=['foil','send','push','big'].filter(r=>k>=LIMIT[r]||g>=GUSTY[r]).pop();
  if(lv=='foil')return out('foil',kn+' Foil, or your biggest kite.'+note);
  if(lv=='send')return out('send',kn+note);
  if(lv=='push')return out('push',kn+' Go smaller, and know your limits.'+note);
  return out('big',kn+(k>=45?' That is storm strength. Even experienced riders should think twice.':' Experienced riders on a small kite only.')+note);
}

// ---- SHADING, ARROWS AND ISOBARS ----
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
const pane=(n,z,css)=>{map.createPane(n).style.cssText+='z-index:'+z+';pointer-events:none;'+(css||'')};
pane('kw-shade',250,'mix-blend-mode:multiply');pane('kw-iso',260);pane('kw-flow',270);
const place=(c,r)=>{const s=map.getSize();L.DomUtil.setPosition(c,map.containerPointToLayerPoint([0,0]));c.width=s.x*r;c.height=s.y*r;c.style.width=s.x+'px';c.style.height=s.y+'px';return s};
const PX=8,LUT=[];for(let i=0;i<=248;i++)LUT.push(mix(i/4));
function grid(nx,ny,px,off,each){const l=levelFor(map.getZoom()),t=times(hour);for(let y=0,i=0;y<ny;y++)for(let x=0;x<nx;x++,i++){const p=map.containerPointToLatLng([(x-off)*px,(y-off)*px]);each(i,vec(p.lat,p.lng,hour,l,t))}}
const Shade=L.Layer.extend({
  onAdd(m){this.c=L.DomUtil.create('canvas','leaflet-zoom-hide',m.getPane('kw-shade'));this.small=document.createElement('canvas');m.on('moveend resize',this.lay,this);this.lay()},
  onRemove(m){cancelAnimationFrame(this.id);m.off('moveend resize',this.lay,this);this.c.remove()},
  lay(){cancelAnimationFrame(this.id);const s=place(this.c,1);this.nx=Math.ceil(s.x/PX)+1;this.ny=Math.ceil(s.y/PX)+1;this.small.width=this.nx;this.small.height=this.ny;this.f=this.field();this.paint()},
  field(){const f=new Float32Array(this.nx*this.ny).fill(-1);grid(this.nx,this.ny,PX,0,(i,v)=>{if(v)f[i]=Math.hypot(v[0],v[1])});return f},
  blow(){cancelAnimationFrame(this.id);const from=this.f.slice(),to=this.field(),t0=performance.now(),go=t=>{const q=calm?1:Math.min(1,Math.max(0,(t-t0)/600));for(let i=0;i<to.length;i++)this.f[i]=from[i]<0||to[i]<0?to[i]:from[i]+(to[i]-from[i])*q;this.paint();if(q<1)this.id=requestAnimationFrame(go)};this.id=requestAnimationFrame(go)},
  paint(){const g=this.small.getContext('2d'),d=g.createImageData(this.nx,this.ny);for(let i=0;i<this.f.length;i++){if(this.f[i]<0)continue;const c=LUT[Math.min(248,Math.round(this.f[i]*4))];d.data[i*4]=c[0];d.data[i*4+1]=c[1];d.data[i*4+2]=c[2];d.data[i*4+3]=255}
    g.putImageData(d,0,0);const o=this.c.getContext('2d');o.clearRect(0,0,this.c.width,this.c.height);o.imageSmoothingEnabled=true;o.imageSmoothingQuality='high';o.drawImage(this.small,-PX/2,-PX/2,this.nx*PX,this.ny*PX)}
});
// Streaks that follow the wind: marine in lighter wind, easing to white between 28 and 34 knots.
const CELL=28,TAIL=16;
const PACE=2.1; // screen pixels a second for each knot, so 30 knots moves exactly twice as fast as 15
const Flow=L.Layer.extend({
  onAdd(m){this.c=L.DomUtil.create('canvas','leaflet-zoom-hide',m.getPane('kw-flow'));m.on('moveend resize',this.lay,this);this.lay();
    const tick=t=>{this.id=requestAnimationFrame(tick);const dt=Math.min(.05,(t-(this.last||t))/1000);this.last=t;this.ease(dt);for(const o of this.a)this.step(o,dt);this.draw()};if(!calm)this.id=requestAnimationFrame(tick)},
  onRemove(m){cancelAnimationFrame(this.id);this.last=0;m.off('moveend resize',this.lay,this);this.c.remove()},
  lay(){const s=map.getSize(),r=devicePixelRatio||1,c=this.c;L.DomUtil.setPosition(c,map.containerPointToLayerPoint([0,0]));
    c.width=s.x*r;c.height=s.y*r;c.style.width=s.x+'px';c.style.height=s.y+'px';this.s=s;this.r=r;
    this.nx=Math.ceil(s.x/CELL)+3;this.ny=Math.ceil(s.y/CELL)+3;this.to=this.field();this.f=this.to.slice();
    const n=Math.round(s.x*s.y/2300);this.a=[];for(let i=0;i<n;i++){const o={};this.born(o);o.age=Math.random()*o.life;for(let q=0;q<TAIL*2;q++)this.step(o,.04,1);this.a.push(o)}
    if(calm)this.draw()},
  // wind over the screen as [across, down] in knots, sampled on a coarse grid
  field(){const f=new Float32Array(this.nx*this.ny*2),Z=levelFor(map.getZoom()),T=times(hour);for(let y=0;y<this.ny;y++)for(let x=0;x<this.nx;x++){const l=map.containerPointToLatLng([(x-1)*CELL,(y-1)*CELL]),v=vec(l.lat,l.lng,hour,Z,T),i=(y*this.nx+x)*2;if(v){f[i]=v[0];f[i+1]=-v[1]}}return f},
  blow(){this.to=this.field();if(calm){this.f=this.to;this.lay()}},
  ease(dt){const f=this.f,t=this.to,k=Math.min(1,dt*3.5);for(let i=0;i<f.length;i++)f[i]+=(t[i]-f[i])*k}, // swing round to the new hour
  at(x,y){x=Math.max(0,Math.min(this.nx-1.001,x/CELL+1));y=Math.max(0,Math.min(this.ny-1.001,y/CELL+1));const i=x|0,j=y|0,a=x-i,b=y-j,f=this.f,p=(j*this.nx+i)*2,q=p+this.nx*2,m=d=>(f[p+d]*(1-a)+f[p+2+d]*a)*(1-b)+(f[q+d]*(1-a)+f[q+2+d]*a)*b;return[m(0),m(1)]},
  born(o){o.x=Math.random()*(this.s.x+40)-20;o.y=Math.random()*(this.s.y+40)-20;o.age=0;o.life=2.8+Math.random()*3;o.h=[];o.gap=0},
  step(o,dt,warm){if(!warm){o.age+=dt;if(o.age>o.life||o.x<-40||o.y<-40||o.x>this.s.x+40||o.y>this.s.y+40)this.born(o)}
    const[u,v]=this.at(o.x,o.y),k=Math.hypot(u,v)||1,sp=PACE*dt;o.x+=u*sp;o.y+=v*sp;o.k=k;o.u=u/k;o.v=v/k;
    o.gap+=dt;if(o.gap>=.04){o.gap=0;o.h.push(o.x,o.y);if(o.h.length>TAIL*2)o.h.splice(0,2)}},
  draw(){const g=this.c.getContext('2d');g.setTransform(this.r,0,0,this.r,0,0);g.clearRect(0,0,this.s.x,this.s.y);
    for(const o of this.a){const h=o.h,n=h.length/2;if(n<3)continue;const{x,y}=o;
      const A=Math.max(0,Math.min(1,o.age/.7,(o.life-o.age)/.9)),grad=g.createLinearGradient(h[0],h[1],x,y);
      const q=Math.max(0,Math.min(1,(o.k-28)/6)),ink='rgba('+[1,42,74].map(v=>Math.round(v+(255-v)*q)).join()+',';grad.addColorStop(0,ink+'0)');grad.addColorStop(1,ink+'.88)');g.globalAlpha=A;g.strokeStyle=grad;g.lineWidth=1.5;g.lineCap='round';
      g.beginPath();g.moveTo(h[0],h[1]);for(let i=1;i<n;i++)g.lineTo(h[i*2],h[i*2+1]);g.lineTo(x,y);g.stroke();
      g.fillStyle=ink+'1)';g.beginPath();g.arc(x,y,1.5,0,7);g.fill()}
    g.globalAlpha=1}
});

// Isobars, every 4 hPa, traced from the pressure and joined into lines
let isoKey='',iso=null;
function trace(){
  const b=map.getBounds(),d=map.getZoom()<4?1:.5,down=v=>Math.floor(v/5)*5,up=v=>Math.ceil(v/5)*5,mid=map.getCenter().lng;
  const s=Math.max(-80,down(b.getSouth()-8)),n=Math.min(80,up(b.getNorth()+8)),w=down(Math.max(mid-270,b.getWest()-8)),e=up(Math.min(mid+270,b.getEast()+8));
  const id=[F.run,hour,s,n,w,e,d].join();if(id==isoKey)return iso;
  const[t,q]=times(hour),p0=store[t]&&store[t][4],p1=store[t+1]&&store[t+1][4];if(!p0||!p1)return null;
  const at=(P,la,lo)=>{const y=90-la,x=wrap(lo+180,360),j=Math.min(179,y|0),i=Math.min(359,x|0),c=y-j,a=x-i,k=j*361+i;return(P[k]*(1-a)+P[k+1]*a)*(1-c)+(P[k+361]*(1-a)+P[k+362]*a)*c};
  const nx=Math.round((e-w)/d)+1,ny=Math.round((n-s)/d)+1,P=[];
  for(let j=0;j<ny;j++){const r=new Float32Array(nx);for(let i=0;i<nx;i++)r[i]=(at(p0,s+j*d,w+i*d)*(1-q)+at(p1,s+j*d,w+i*d)*q)/10+1e-4;P.push(r)}
  const lines=[];
  for(let lv=900;lv<=1080;lv+=4){
    const pts=new Map(),adj=new Map(),link=(a,b)=>{for(const[x,y]of[[a,b],[b,a]]){if(!adj.has(x))adj.set(x,[]);adj.get(x).push(y)}};
    const cut=(i,j,v)=>{const id=i+','+j+','+v;if(!pts.has(id)){const a=P[j][i],b=v?P[j+1][i]:P[j][i+1],t=(lv-a)/(b-a);pts.set(id,[s+(j+(v?t:0))*d,w+(i+(v?0:t))*d])}return id};
    for(let j=0;j<ny-1;j++)for(let i=0;i<nx-1;i++){
      const a=P[j][i]>lv,b=P[j][i+1]>lv,c=P[j+1][i+1]>lv,f=P[j+1][i]>lv;if(a==b&&b==c&&c==f)continue;
      const x=[];if(a!=b)x.push(cut(i,j,0));if(b!=c)x.push(cut(i+1,j,1));if(c!=f)x.push(cut(i,j+1,0));if(f!=a)x.push(cut(i,j,1));
      link(x[0],x[1]);if(x[2])link(x[2],x[3])}
    const seen=new Set(),walk=id=>{const l=[];while(id&&!seen.has(id)){seen.add(id);l.push(id);id=adj.get(id).find(q=>!seen.has(q))}return l};
    const ids=[...adj.keys()];for(const id of[...ids.filter(i=>adj.get(i).length==1),...ids]){if(seen.has(id))continue;const l=walk(id);if(l.length<8)continue;
      if(adj.get(l[0]).includes(l.at(-1)))l.push(l[0]);lines.push({lv,pts:l.map(q=>pts.get(q))})}
  }

  const marks=[],m=Math.round(7/d);
  for(let j=m;j<ny-m;j++)for(let i=m;i<nx-m;i++){const v=P[j][i];let hi=true,lo=true;
    for(let y=-m;y<=m&&(hi||lo);y+=1)for(let x=-m;x<=m;x+=1){if(!x&&!y)continue;const c=P[j+y][i+x];if(c>v)hi=false;if(c<v)lo=false;if(!hi&&!lo)break}
    const rim=(P[j-m][i]+P[j+m][i]+P[j][i-m]+P[j][i+m])/4;
    if((hi||lo)&&Math.abs(v-rim)>1.5&&!marks.some(k=>Math.hypot(k.lat-(s+j*d),k.lon-(w+i*d))<8))marks.push({hi,v,lat:s+j*d,lon:w+i*d})}
  isoKey=id;return iso={lines,marks};
}
const Iso=L.Layer.extend({
  onAdd(m){this.c=L.DomUtil.create('canvas','leaflet-zoom-hide',m.getPane('kw-iso'));m.on('moveend resize',this.draw,this);this.draw()},
  onRemove(m){m.off('moveend resize',this.draw,this);this.c.remove()},
  draw(){
    const r=devicePixelRatio||1,sz=place(this.c,r),g=this.c.getContext('2d'),t=trace();if(!t)return;g.scale(r,r);g.lineJoin='round';
    const at=(a,o)=>map.latLngToContainerPoint([a,o]),tags=[],INK='#1d2f3a',HALO='#ffffffe6';g.strokeStyle=INK;g.lineWidth=1.3;
    for(const l of t.lines){
      const q=l.pts.map(p=>at(p[0],p[1])),e=q.length-1;g.beginPath();g.moveTo(q[0].x,q[0].y);for(let i=1;i<e;i++)g.quadraticCurveTo(q[i].x,q[i].y,(q[i].x+q[i+1].x)/2,(q[i].y+q[i+1].y)/2);g.lineTo(q[e].x,q[e].y);g.stroke();
      let run=120;for(let i=3;i<e-3;i++){const p=q[i];run+=Math.hypot(p.x-q[i-1].x,p.y-q[i-1].y);
        if(run<200||p.x<30||p.y<20||p.x>sz.x-30||p.y>sz.y-20||tags.some(t=>Math.hypot(t.p.x-p.x,t.p.y-p.y)<75))continue;
        let a=Math.atan2(q[i+3].y-q[i-3].y,q[i+3].x-q[i-3].x);if(Math.abs(a)>Math.PI/2)a+=Math.PI;tags.push({p,a,lv:l.lv});run=-150}}
    g.font='600 13px system-ui,sans-serif';g.textAlign='center';
    for(const t of tags){g.save();g.translate(t.p.x,t.p.y);g.rotate(t.a);g.lineWidth=5;g.strokeStyle=HALO;g.strokeText(t.lv,0,4.5);g.fillStyle=INK;g.fillText(t.lv,0,4.5);g.restore()}
    for(const k of t.marks){const p=at(k.lat,k.lon);g.lineWidth=5;g.strokeStyle=HALO;g.fillStyle=k.hi?'#123f9c':'#b3202c';
      g.font='800 28px system-ui,sans-serif';g.strokeText(k.hi?'H':'L',p.x,p.y+8);g.fillText(k.hi?'H':'L',p.x,p.y+8);
      g.font='700 13px system-ui,sans-serif';g.strokeText(Math.round(k.v),p.x,p.y+24);g.fillText(Math.round(k.v),p.x,p.y+24)}
  }
});
const shade=new Shade(),flow=new Flow(),isoLayer=new Iso(),want={shade:true,arrow:true,iso:false};

// ---- THE SPOTS. With wind on, each dot takes the colour of its rating and a tap opens the card. ----
const plainGrow=window.grow,plainShrink=window.shrink,byLayer=new Map();
const size=()=>{const z=map.getZoom();return z<5?3:z<8?4:z<9?5.5:7.5};
function paint(o,big){
  const t=F&&rate(o,hour),c=t?RATE[t.r][1]:'#c9d3d9',r=size()+(big?3:0),id=c+r+(sel==o);if(o.drawn==id)return;o.drawn=id;
  o.m.setStyle({radius:sel==o?r+3:r,fillColor:c,fillOpacity:1,opacity:1,color:sel==o?'#10222e':t&&t.r!='pub'&&t.r!='foil'?'#fff':'#012a4a',weight:sel==o?3:r<5?1:2});
}
window.grow=l=>{const o=byLayer.get(l);if(on&&o){paint(o,true);l.bringToFront()}else plainGrow(l)};
window.shrink=(l,c)=>{const o=byLayer.get(l);if(on&&o)paint(o);else plainShrink(l,c)};
function takeSpots(){
  if(!spots.length)stateLayers.forEach(g=>g.eachLayer(x=>{
    const m=visibleChild(x),p=x.feature?x.feature.properties:m.feature.properties,ll=m.getLatLng(),url=normalizeLink(p.url||p.Link||p.Link_HTML);
    const o={m,name:String(p.name||p.Name||'').trim(),sub:'Kite spot'+(p.state?', '+p.state:''),lat:ll.lat,lon:ll.lng,url,fid:String(p.fid),info:{},plain:m.options.fillColor,pop:m.getPopup&&m.getPopup()};
    o.tap=e=>{const v=e&&e.originalEvent;if(v)v.kwDone=true;L.DomEvent.stop(v||{preventDefault(){},stopPropagation(){}});pick(o)};
    o.open=()=>{if(o.url)window.open(o.url,'_blank','noopener')};
    spots.push(o);byLayer.set(m,o)}));
}
function matchSpots(){const at=new Map(F.spots.map((f,i)=>[f,i]));for(const o of spots){const i=at.get(o.fid);o.i=i==null?-1:i;o.info=info[o.url.replace(GUIDES,'')]||{};o.drawn=''}}
function wearWind(yes){for(const o of spots){o.m.off('click');o.drawn='';if(o.pop){o.m.closePopup();o.m.unbindPopup()}
  if(yes){o.m.on('click',o.tap);paint(o)}else{plainShrink(o.m,o.plain);o.m.on('click',()=>tally(o));if(o.pop)o.m.bindPopup(o.pop);else o.m.on('click',o.open)}}}

// ---- WORDS ON SCREEN ----
const css=document.createElement('style');css.textContent=`
.kw,.kw *{box-sizing:border-box;min-width:0}
.kw{font:16px/1.45 "Avenir Next",Avenir,"Segoe UI",system-ui,sans-serif;color:#10222e;color-scheme:light}
.kw button{font:inherit;color:inherit;cursor:pointer}.kw [hidden]{display:none!important}
.kw button:focus-visible,.kw input:focus-visible,.kw a:focus-visible{outline:3px solid #ffb400;outline-offset:2px}
#kw-bar{position:fixed;left:0;right:0;bottom:0;z-index:1050;background:#fff;padding:8px 14px;display:flex;gap:8px 14px;align-items:center;box-shadow:0 -1px 8px #0b3a5533}
#kw-bar.off{right:auto;bottom:24px;left:10px;padding:0;background:none;box-shadow:none}
#kw-btns{display:flex;gap:6px}
#kw-btns button{min-height:44px;padding:0 14px;border-radius:22px;border:1.5px solid #7fa5ba;background:#fff;color:#012a4a;font-size:15px;white-space:nowrap}
#kw-btns button[aria-pressed=true]{background:#012a4a;border-color:#012a4a;color:#fff;font-weight:600}
#kw-time{display:flex;flex:1;gap:12px;align-items:center}
#kw-play{width:48px;height:44px;border-radius:22px;border:0;background:#ffa75d;flex:none;padding:0}#kw-play svg{width:16px;height:16px;fill:#012a4a;display:block;margin:auto}
#kw-track{flex:1;position:relative;padding:26px 0 18px}#kw-t{display:block;width:100%;height:24px;accent-color:#012a4a;margin:0;cursor:pointer}
#kw-when{position:absolute;top:0;background:#012a4a;color:#fff;border-radius:12px;padding:2px 10px;font-weight:600;font-size:14px;line-height:20px;white-space:nowrap;font-variant-numeric:tabular-nums;pointer-events:none}
#kw-hrs span{position:absolute;bottom:0;transform:translateX(-50%);font-size:13px;line-height:16px;color:#47606f;white-space:nowrap}#kw-hrs span:first-child{transform:none}
#kw-key{position:fixed;left:10px;bottom:94px;z-index:1040;background:#fffffff0;border-radius:8px;padding:6px 10px;font-size:13px;max-width:calc(100% - 20px);pointer-events:none}
#kw-key i{display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:5px}#kw-key .names{display:flex;gap:12px;margin-bottom:3px;white-space:nowrap}
#kw-key .bar{height:14px;border-radius:7px;margin-right:26px}#kw-key .ticks{height:18px;position:relative;margin-right:26px}#kw-key .ticks span{position:absolute;transform:translateX(-50%);white-space:nowrap}#kw-key .ticks span:first-child{transform:none}#kw-key .ticks span:last-child{transform:translateX(-8px)}#kw-key .iso{width:0;min-width:100%}
#kw-card{position:fixed;z-index:1100;right:12px;top:12px;width:350px;max-height:calc(100% - 110px);overflow:auto;background:#fff;border-radius:12px;box-shadow:0 6px 28px #0b3a5555;padding:16px}
#kw-card h2{font-size:22px;line-height:1.15;margin:0 48px 2px 0;overflow-wrap:anywhere}#kw-card h3{font-size:15px;margin:12px 0 2px}#kw-card p{margin:0 0 10px;font-size:15px}#kw-card .sub{color:#47606f}
#kw-x{position:absolute;right:6px;top:6px;width:44px;height:44px;border:0;background:none;font-size:26px!important;line-height:1}
#kw-card .now{margin:10px 0}#kw-card .now b{font-size:44px;line-height:1}
#kw-card h3 .sub{font-size:13px;font-weight:400;white-space:nowrap}#kw-card .day{display:block;width:calc(100% + 20px);margin:8px -10px 2px;text-anchor:middle;font-size:12.5px}#kw-card .day path{fill:none;stroke-linecap:round}#kw-card .day .a{fill:#012a4a}#kw-card .day .t{fill:#47606f}#kw-card .day .k{font-size:16px;font-weight:600;fill:#10222e}#kw-card .day .n{font-size:13px;font-weight:600;fill:#10222e}#kw-card .lines{display:flex;gap:18px;justify-content:center;font-size:13px;margin:0 0 12px}#kw-card .lines span{display:flex;align-items:center;gap:6px}#kw-card .lines i{width:20px;border-top:2px solid #012a4a}#kw-card .lines span+span i{border-color:#ffac6b}
#kw-card .rate{display:flex;align-items:center;gap:12px;margin:10px 0}#kw-card .rate svg{width:64px;height:64px;flex:none}#kw-card .rate img{width:150px;height:auto;flex:none;margin-left:-4px}#kw-card .rate b{display:block;font-size:24px;line-height:1.15}
#kw-card .near{list-style:none;margin:4px 0 0;padding:0}#kw-card .near button{width:100%;min-height:44px;text-align:left;background:none;border:0;border-top:1px solid #cfdbe3;display:flex;justify-content:space-between;gap:10px;align-items:center;font-size:15px;padding:0}
#kw-card dl{margin:0 0 10px;font-size:15px}#kw-card dl div{display:flex;gap:10px;padding:5px 0;border-top:1px solid #cfdbe3}#kw-card dt{flex:0 0 44px;font-weight:600}#kw-card dd{margin:0}
#kw-card .guide{display:flex;align-items:center;justify-content:center;min-height:44px;margin:10px 0 4px;border-radius:22px;background:#ffa75d;color:#012a4a;font-weight:700;text-decoration:none}#kw-card .guide:hover{background:#ff9645}
#kw-card .warn{background:#fff1cc;border-radius:8px;padding:8px 10px}
.kw-on .leaflet-tile-pane{filter:grayscale(1) contrast(1.1) brightness(1.12)}
.kw-on .leaflet-bottom{bottom:84px}
@media(max-width:700px){
#kw-bar:not(.off){flex-direction:column;align-items:stretch;padding:8px 10px 4px;gap:4px}#kw-btns{justify-content:space-between}#kw-btns button{padding:0 11px;font-size:14px;flex:1}#kw-bar.off #kw-btns button{padding:0 18px}
#kw-key{bottom:170px;padding:5px 8px}#kw-key .names{gap:8px;font-size:12px}#kw-key i{width:9px;height:9px;margin-right:3px}.kw-on .leaflet-bottom{bottom:126px}
#kw-card{left:0;right:0;top:auto;bottom:0;width:auto;max-height:62%;border-radius:14px 14px 0 0}#kw-hrs .o{display:none}}
@media(prefers-reduced-motion:reduce){.kw *{transition:none!important}}`;
document.head.append(css);
const box=document.createElement('div');box.className='kw';box.hidden=true;box.innerHTML=`<div id="kw-key"></div><section id="kw-card" hidden aria-live="polite"></section>
<div id="kw-bar"><div id="kw-btns"><button id="kw-on">Wind</button><button id="kw-shade" aria-pressed="true">Shading</button><button id="kw-arrow" aria-pressed="true">Arrows</button><button id="kw-iso" aria-pressed="false">Isobars</button></div>
<div id="kw-time"><button id="kw-play"></button><div id="kw-track"><div id="kw-when"></div><input type="range" id="kw-t" min="0" max="24" step="any" value="0" aria-label="Hours from now"><div id="kw-hrs" aria-hidden="true"></div></div></div></div>`;
document.body.append(box);

const at=h=>new Date(Math.round(now+h*3600)*1000);
// times on the slider are the viewer's own; times on a card are the ones at that spot (z is its time zone)
const hm=(h,z,m)=>at(h).toLocaleTimeString([],{hour:'numeric',minute:m,timeZone:z});
// a place's own clock, in seconds, and hm with the minutes only when there are some
const local=(h,z)=>Date.parse(at(h).toLocaleString('en-US',{timeZone:z,hourCycle:'h23'})+' UTC')/1000;
const tidy=(h,z)=>hm(h,z,local(h,z)%3600?'2-digit':undefined);
const clock=(h,z)=>tidy(h,z).replace(/\s/g,''),when=(h,z)=>h?at(h).toLocaleDateString([],{weekday:'short',timeZone:z})+' '+tidy(h,z):'Now';
// fixed times on that clock, every so many hours, as hours from now: the first is the one at or before now
const fixed=(every,z,to)=>{const s=every*3600,a=[];for(let h=-(local(0,z)%s)/3600;h<=to+.001;h+=every)a.push(h);return a};
// where the slider can stop: now, then every full hour
const stops=()=>[0,...fixed(1,undefined,last).filter(h=>h>.2)];
const ZONES={wa:'Perth',nt:'Darwin',sa:'Adelaide',qld:'Brisbane',nsw:'Sydney',vic:'Melbourne',tas:'Hobart','nsw/kirra':'Brisbane','wa/eucla':'Eucla'};
let zones=null; // the time zone lookup, only fetched for a pin that isn't one of our spots
const loadZones=()=>zones||(zones=new Promise((yes,no)=>{const e=document.createElement('script');e.src=HOME+'tz.js';e.onload=yes;e.onerror=no;document.head.append(e)}).catch(()=>{zones=null}));
function zone(o){
  if(o.tz)return o.tz;
  const m=/\/(\w+)\/([\w-]+)\/?$/.exec(o.url||''),c=m&&(ZONES[m[1]+'/'+m[2]]||ZONES[m[1]]);
  try{const z=c?'Australia/'+c:window.tzlookup?tzlookup(o.lat,o.lon):'';if(z){at(0).toLocaleString('en',{timeZone:z});o.tz=z}}catch(e){}
  return o.tz;
}
// how far a place's clock is from the viewer's, in hours
const ahead=z=>{const t=x=>Date.parse(at(0).toLocaleString('en-US',{timeZone:x,hourCycle:'h23'})+' UTC');return z?Math.round((t(z)-t())/9e5)/4:0};
const gap=n=>{const m=Math.round(Math.abs(n)*60),H=m/60|0,M=m%60;return[H&&H+(H>1?' hours':' hour'),M&&M+' min'].filter(Boolean).join(' ')+(n>0?' ahead of you':' behind you')};
const km=(a,b)=>{const x=wrap(b.lon-a.lon+180,360)-180;return 111.2*Math.hypot(x*Math.cos((a.lat+b.lat)/2*R),b.lat-a.lat)};
const near=(o,list,n)=>list.filter(x=>x!==o).map(x=>[km(o,x),x]).sort((a,b)=>a[0]-b[0]).slice(0,n);
const kms=d=>d<10?d.toFixed(1)+' km':Math.round(d)+' km',small=()=>innerWidth<=700;
// the day at a glance: fixed times with a dot and the knots, then fine lines for wind and gusts, and an arrow at the time on show
function day(o,z,off){
  const T=fixed(3,z,24).slice(0,9),X=h=>16+(h-T[0])/3*38.5,Y=k=>122-1.5*Math.min(k,40);
  const P=T.map(h=>({h,x:X(h),q:h>last||now+h*3600<F.times[0]-60?null:rate(o,h)})),L=P.filter(p=>p.q);if(L.length<2)return'';
  const curve=f=>L.map((p,i)=>{const y=Y(f(p.q.w)).toFixed(1),x=p.x.toFixed(1);if(!i)return`M${x} ${y}`;const m=((L[i-1].x+p.x)/2).toFixed(1);return`C${m} ${Y(f(L[i-1].q.w)).toFixed(1)} ${m} ${y} ${x} ${y}`}).join('');
  // how high the wind line is under the arrow
  const ax=Math.max(L[0].x,Math.min(L[L.length-1].x,X(hour))),e=Math.max(1,L.findIndex(p=>p.x>=ax)),a=L[e-1],b=L[e];let lo=0,hi=1;
  for(let i=0;i<20;i++){const t=(lo+hi)/2;if(1.5*t-1.5*t*t+t*t*t<(ax-a.x)/(b.x-a.x))lo=t;else hi=t}
  const ay=Y(a.q.w.k)+(Y(b.q.w.k)-Y(a.q.w.k))*lo*lo*(3-2*lo)+5,name=hour?clock(hour,z):'Now',deep=Math.max(ay+30,Math.max(...L.map(p=>Y(p.q.w.k)))+5);
  return`<h3>Next 24 hours, ${z?'local time':'your time'}${off?` <span class="sub">${gap(off)}</span>`:''}</h3>
<svg class="day" viewBox="0 0 340 ${Math.ceil(deep)}" role="img" aria-label="${L.map(p=>`${clock(p.h,z)} ${Math.round(p.q.w.k)} knots, gusts ${Math.round(p.q.w.g)}`).join('. ')}">${P.map(p=>`<text class="t" x="${p.x}" y="12">${clock(p.h,z)}</text>`+(p.q?`<circle cx="${p.x}" cy="28" r="${p.q.r=='pub'||p.q.r=='foil'?5.8:6.5}" fill="${RATE[p.q.r][1]}"${p.q.r=='pub'||p.q.r=='foil'?' stroke="#012a4a" stroke-width="1.4"':''}/><text class="k" x="${p.x}" y="55">${Math.round(p.q.w.k)}</text>`:'')).join('')}
<path d="${curve(w=>w.g)}" stroke="#ffac6b" stroke-width="1.4"/><path d="${curve(w=>w.k)}" stroke="#012a4a"/>
<path class="a" d="M${(ax-5.5).toFixed(1)} ${(ay+11).toFixed(1)}h11L${ax.toFixed(1)} ${ay.toFixed(1)}Z"/><text class="n" x="${Math.max(18,Math.min(322,ax)).toFixed(1)}" y="${(ay+25).toFixed(1)}">${name}</text></svg>
<div class="lines sub"><span><i></i>Wind</span><span><i></i>Gusts</span></div>`;
}
function show(){
  const o=sel,c=$('card'),top=c.scrollTop;c.hidden=!o;$('key').style.visibility=o&&small()?'hidden':'';if(!o)return;
  const spot=!!o.m,i=o.info||{},t=rate(o,hour),z=zone(o),off=ahead(z);
  let h=`<button id="kw-x" aria-label="Close">&times;</button><h2>${esc(o.name)}</h2><p class="sub">${esc(o.sub)}</p>`;
  if(o.url)h+=`<a class="guide" href="${esc(o.url)}" target="_blank" rel="noopener">Spot guide</a>`;
  if(!t)h+='<p>Getting the wind here…</p>';
  else{
    const w=t.w;h+=`<div class="now"><b>${Math.round(w.k)}</b> knots from the ${dir(w.from)}<br><span class="sub">${when(hour,z)}${off?hour?' there':', '+hm(0,z,'2-digit')+' there':''}, gusts ${Math.round(w.g)}</span></div>`;
    const good=t.r=='foil'?['send']:['send','foil'],n=fixed(1,z,last).find(n=>n>hour+.2&&good.includes((rate(o,n)||{}).r));
    const next=t.r=='send'||i.ban?'':n!=null?({pub:' Try again ',foil:' More wind from '}[t.r]||' Easier from ')+when(n,z)+'.':t.r!='pub'?'':' Nothing better in the next '+last+' hours.';
    h+=`<div class="rate">${t.r=='send'||t.r=='foil'?`<img src="${HOME}${t.r}.png" alt="Rapture kiteboarder ${t.r=='foil'?'on a foil':'riding'}">`:pic(t.r)}<div><b>${t.name||(t.r=='pub'?'Pub':RATE[t.r][0])}</b>${esc(t.why+next)}</div></div>`;
    h+=day(o,z,off);
    if(i.wind)h+='<dl>'+[['Wind',i.wind],['Tide',i.tide],['Skill',i.skill]].filter(x=>x[1]).map(x=>`<div><dt>${x[0]}</dt><dd>${esc(x[1])}</dd></div>`).join('')+'</dl>';
    if(i.warn)h+=`<p class="warn">${esc(i.warn)}</p>`;
    h+=`<p class="sub">${i.ban||i.dirs&&i.dirs.length?'':'Rated on strength only, so check the wind isn’t offshore. '}It’s a hint, not a safety call.${o.url?' This is the ECMWF forecast. The Windy forecast in the guide can use a different model, so the numbers may differ a little.':''}</p>`;
  }
  if(!spot)h+='<p class="warn">Not one of our spots, so nobody has checked it for water, rocks, swimmers or local rules.</p>';
  const list=near(o,spots,3).filter(x=>x[0]<1500);
  if(list.length)h+=`<h3>Closest kite spots</h3><ul class="near">${list.map(([d,x])=>`<li><button data-i="${spots.indexOf(x)}"><span>${esc(x.name)}</span><span class="sub">${kms(d)}</span></button></li>`).join('')}</ul>`;
  c.innerHTML=h;c.scrollTop=top;$('x').onclick=()=>pick(null);
  c.querySelectorAll('[data-i]').forEach(e=>e.onclick=()=>{const p=spots[e.dataset.i];map.setView([p.lat,p.lon],Math.max(map.getZoom(),9),{animate:false});pick(p)});
}
// counts which spots people tap, on the live map only (rapture.goatcounter.com)
const tally=o=>{try{if(/(^|\.)kitingspots\.com$/.test(location.hostname)&&window.goatcounter&&goatcounter.count)goatcounter.count({path:'map tap: '+(o.url.replace(GUIDES,'').replace(/\/$/,'')||o.name),title:o.name,event:true})}catch{}};
function pick(o){
  const old=sel;if(o&&o.m&&o!=old)tally(o);sel=o;$('card').scrollTop=0;if(mark){mark.remove();mark=null}
  if(old&&old.m)paint(old);if(o&&o.m){paint(o);o.m.bringToFront()}
  if(o&&!o.m)mark=L.circleMarker([o.lat,o.lon],{radius:8,color:'#10222e',weight:3,fillColor:'#fff',fillOpacity:1,interactive:false,pane:'pane_spots'}).addTo(map);
  show();if(!o)return;clear(o);
  // the next 24 hours for this place
  const jobs=[],[a]=times(-3),[b]=times(last);
  for(let n=a;n<=b+1;n++)jobs.push(o.i>=0?dots(n):tile(n,2,Math.min(8,(90-o.lat)/20|0),wrap(o.lon+180,360)/20|0));
  Promise.allSettled(jobs).then(()=>{if(sel==o)show()});
}
let mark=null;
function clear(o){const s=map.getSize(),p=map.latLngToContainerPoint([o.lat,o.lon]),c=$('card'),x=small()?0:Math.max(0,p.x-(s.x-c.offsetWidth-50)),y=small()?Math.max(0,p.y-(s.y-c.offsetHeight-40)):0;if(x||y)map.panBy([x,y])} // keep it out from under the card
map.on('click',e=>{
  if(!on||!F||e.originalEvent&&e.originalEvent.kwDone)return;
  const p={i:-1,lat:e.latlng.lat,lon:wrap(e.latlng.lng+180,360)-180,name:'This spot'},co=Math.abs(p.lat).toFixed(3)+'°'+(p.lat<0?'S':'N')+', '+Math.abs(p.lon).toFixed(3)+'°'+(p.lon<0?'W':'E');p.sub=co;pick(p);if(!window.tzlookup)loadZones().then(()=>{if(sel==p)show()});
  (towns||(towns=get('towns.csv').then(r=>r.text()).then(t=>t.trim().split('\n').slice(1).map(l=>{const a=l.split(',');return{name:a[0],lat:+a[1],lon:+a[2]}})))).then(list=>{
    const t=near(p,list,1)[0];if(t&&t[0]<60){p.name=t[0]<3?t[1].name:'Near '+t[1].name;p.sub=co+', '+kms(t[0])+' from '+t[1].name;if(sel==p)show()}}).catch(()=>{towns=null});
});
function key(){
  const top=SCALE[SCALE.length-1][0],pct=k=>(k/top*100).toFixed(1)+'%';
  $('key').innerHTML='<div class="names">'+['pub','foil','send','push','big'].map(k=>`<span><i style="${swatch(k)}"></i>${RATE[k][0]}</span>`).join('')+'</div>'
   +(want.shade?`<div class="bar" style="background:linear-gradient(90deg,${SCALE.map(([k])=>windCol(k)+' '+pct(k)).join()})"></div><div class="ticks">${[0,10,20,30,40,50,60].map(k=>`<span style="left:${pct(k)}">${k}${k==60?'+ kn':''}</span>`).join('')}</div>`:'')
   +(want.iso?'<div class="iso">Lines join equal air pressure. Closer lines, stronger wind.</div>':'');
}
const along=q=>`calc(8px + (100% - 16px) * ${q})`; // the time travels with the handle
function label(){const e=$('when'),q=hour/last;e.textContent=when(hour);e.style.left=along(q);e.style.transform=`translateX(${-q*100}%)`;$('t').value=hour;$('t').setAttribute('aria-valuetext',when(hour))}
function slider(){$('t').max=last;const T=fixed(3,undefined,last).filter(h=>h>(small()?4:2)&&h<last-1);$('hrs').innerHTML=[0,...T].map(h=>`<span class="${h&&local(h)/3600%6?'o':''}" style="left:${along(h/last)}">${h?clock(h):'Now'}</span>`).join('');label()}
function draw(){spots.forEach(o=>paint(o));for(const l of[shade,flow])if(map.hasLayer(l))l.blow();if(map.hasLayer(isoLayer))isoLayer.draw();if(sel)show()}
function setHour(h){hour=h;label();return refresh()}
const icon=p=>{$('play').innerHTML=p?'<svg viewBox="0 0 16 16"><path d="M3 2h4v12H3zM9 2h4v12H9z"/></svg>':'<svg viewBox="0 0 16 16"><path d="M3 1l11 7-11 7z"/></svg>';$('play').setAttribute('aria-label',p?'Pause':'Play the next 24 hours')};
function stop(){clearTimeout(timer);timer=0;icon(0)}
// waits on the hour it shows until the next one has arrived, so the map never goes blank
function step(){const S=stops(),h=S.find(h=>h>hour+.01)||0,me=timer;fetchView(h).then(()=>{if(timer!=me)return;if(!ready(h)){timer=setTimeout(step,1000);return}
  setHour(h).then(()=>{if(timer==me)timer=setTimeout(step,900)});fetchView(Math.min(last,h+3))})}
$('t').oninput=e=>{stop();const v=+e.target.value;setHour(stops().reduce((a,b)=>Math.abs(b-v)<Math.abs(a-v)?b:a))}; // settles on a full hour
$('play').onclick=()=>{if(timer)return stop();icon(1);timer=setTimeout(step,1)};
addEventListener('keydown',e=>{if(e.key=='Escape'&&sel)pick(null)});

// ---- ON, OFF AND UP TO DATE ----
const CREDIT='Wind: <a href="https://www.ecmwf.int/" target="_blank" rel="noopener">ECMWF</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>, adapted), towns: GeoNames';
function layers(){for(const[l,yes]of[[shade,want.shade],[flow,want.arrow],[isoLayer,want.iso]])if(on&&yes)l.addTo(map);else l.remove()}
function wind_(yes){
  if(on==yes)return;if(!yes){stop();if(sel)pick(null)}
  on=yes;document.documentElement.classList.toggle('kw-on',on);$('bar').classList.toggle('off',!on);$('on').setAttribute('aria-pressed',on);
  for(const i of['shade','arrow','iso','time','key'])$(i).hidden=!on;
  map.attributionControl[on?'addAttribution':'removeAttribution'](CREDIT);
  if(on)takeSpots();wearWind(on);layers();key();if(on)refresh();
}
for(const i of['shade','arrow','iso'])$(i).onclick=()=>{want[i]=!want[i];$(i).setAttribute('aria-pressed',want[i]);showIso=want.iso;layers();key();refresh()};
$('on').onclick=()=>wind_(!on);
map.on('moveend',()=>{if(on)refresh()});// full colour close in, softer zoomed out so the land shows through
const soften=()=>{map.getPane('kw-shade').style.opacity=Math.min(1,Math.max(.75,.75+(map.getZoom()-4)*.0834))};map.on('zoomend',soften);soften();
map.on('zoomend',()=>{if(on)spots.forEach(o=>paint(o))});
function clockNow(){const then=now+hour*3600;now=Math.floor(Date.now()/1000);if(hour)hour=Math.max(0,(then-now)/3600);if(hour<.2)hour=0;last=Math.min(24,Math.floor((F.times[F.times.length-1]-now)/3600))}
let checking=null;
function renew(){return checking||(checking=get('manifest.json',{cache:'no-cache'}).then(r=>r.json()).then(f=>{
  if(f.times[f.times.length-1]-Date.now()/1000<6*3600)throw Error('the forecast has run out');
  if(!F||F.run!=f.run||F.resol!=f.resol){F=f;store=[];asked.clear();isoKey='';matchSpots()}
  clockNow();hour=Math.min(hour,last);slider();return refresh()
}).finally(()=>{setTimeout(()=>{checking=null},10000)}))}
const lost=e=>{console.warn('Wind:',e.message);if(!F||F.times[F.times.length-1]-Date.now()/1000<6*3600){wind_(false);box.hidden=true}};
setInterval(()=>{if(!document.hidden)renew().then(()=>{box.hidden=false},lost)},20*60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&F&&Date.now()/1000-now>1200)renew().then(()=>{box.hidden=false},lost)});

// People can go anywhere in the world, and the map always comes back to the copy that holds our spots.
map.setMaxBounds([[-85,-1e4],[85,1e4]]);map.setMinZoom(2);
map.on('moveend',()=>{const c=map.getCenter();if(Math.abs(c.lng)>180)map.setView([c.lat,wrap(c.lng+180,360)-180],map.getZoom(),{animate:false})});

icon(0);takeSpots();
// a guide can send people back to its own spot: ?spot=nsw/dees-corner
{const q=new URLSearchParams(location.search).get('spot'),o=q&&spots.find(o=>o.url.replace(GUIDES,'').replace(/\/$/,'')==q.replace(/\/$/,''));
  if(o){map.setView([o.lat,o.lon],11,{animate:false});const ring=L.circleMarker([o.lat,o.lon],{radius:16,color:'#f5792a',weight:3,fill:false,interactive:false,pane:'pane_spots'}).addTo(map);map.once('click',()=>ring.remove());o.m.once('click',()=>ring.remove())}}
get('spotinfo.json').then(r=>r.json()).then(i=>{info=i}).catch(()=>{}).then(renew).then(()=>{box.hidden=false;wind_(true)}).catch(lost);
})();
