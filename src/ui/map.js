/* ================= ROUTE MAP ================= */
let GEO = (()=>{ try { const e=document.getElementById("geo");
  if(e) return JSON.parse(e.textContent); }
  catch(err){ console.error("geo data unreadable",err); } return {land:[],lakes:[],isles:[],border:[],state:[],per:1}; })();
/* On the web the page carries a light outline, and the fine one is fetched the
   first time the map is drawn. The light one stays if it cannot be. */
let coastWait = null;
function wantCoast(){
  return coastWait || (coastWait = !RAW.coastUrl ? Promise.resolve(true) : fetch(RAW.coastUrl, {cache: "force-cache"})
    .then(r => r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status)))
    .then(j => { GEO = j; netGeo = null; NET.sharpen = true; wakeNet(); return true; })
    .catch(e => { console.warn("fine coast unavailable", e); return false; }));
}
/* One outline, as tools/geo_natural.py packs it: steps of 1/GEO.per of a degree,
   five bits a character. */
function unpackLine(s){
  const out=[]; let i=0, x=0, y=0;
  const step=()=>{ let v=0, sh=0, c; do { c=s.charCodeAt(i++)-63; v|=(c&31)<<sh; sh+=5; } while(c>=32); return v&1 ? ~(v>>1) : v>>1; };
  while(i<s.length){ x+=step(); y+=step(); out.push([x/GEO.per,y/GEO.per]); }
  return out;
}
const merc = (lon,lat) => [lon, -(180/Math.PI)*Math.log(Math.tan(Math.PI/4 + Math.max(-84,Math.min(84,lat))*Math.PI/360))];
const RAMP = ["#8FA9B8","#A6BDC9","#BCD0DA","#D2E2EA","#E8F2F6","#FFFFFF"];      // on the map's dark ground, busier is brighter
function rampColor(f,max){ const i=Math.min(RAMP.length-1, Math.floor((f-1)/Math.max(1,max-1)*RAMP.length)); return RAMP[Math.max(0,i)]; }
let VIEW=null, mapSel=null, mapMkt=null, mapDrag=null;   // mapMkt: the tapped route, "A|B"

function gcPath(a,b){
  const A=AP[a], B=AP[b]; if(!A||!B) return "";
  const r=Math.PI/180, la1=A[2]*r, lo1=A[3]*r, la2=B[2]*r, lo2=B[3]*r;
  const d=2*Math.asin(Math.sqrt(Math.sin((la2-la1)/2)**2+Math.cos(la1)*Math.cos(la2)*Math.sin((lo2-lo1)/2)**2));
  const N=Math.max(8,Math.min(40,Math.round(d*40))), pts=[];
  for(let i=0;i<=N;i++){
    const f=i/N;
    if(d===0){ pts.push(merc(A[3],A[2])); break; }
    const s1=Math.sin((1-f)*d)/Math.sin(d), s2=Math.sin(f*d)/Math.sin(d);
    const x=s1*Math.cos(la1)*Math.cos(lo1)+s2*Math.cos(la2)*Math.cos(lo2);
    const y=s1*Math.cos(la1)*Math.sin(lo1)+s2*Math.cos(la2)*Math.sin(lo2);
    const z=s1*Math.sin(la1)+s2*Math.sin(la2);
    pts.push(merc(Math.atan2(y,x)/r, Math.atan2(z,Math.sqrt(x*x+y*y))/r));
  }
  return "M"+pts.map(p=>p[0].toFixed(2)+" "+p[1].toFixed(2)).join("L");
}
function gcPoint(a,b,f){
  const A=AP[a], B=AP[b]; if(!A||!B) return null;
  const r=Math.PI/180, la1=A[2]*r, lo1=A[3]*r, la2=B[2]*r, lo2=B[3]*r;
  const d=2*Math.asin(Math.sqrt(Math.sin((la2-la1)/2)**2+Math.cos(la1)*Math.cos(la2)*Math.sin((lo2-lo1)/2)**2));
  if(d===0) return {lat:A[2], lon:A[3]};
  const s1=Math.sin((1-f)*d)/Math.sin(d), s2=Math.sin(f*d)/Math.sin(d);
  const x=s1*Math.cos(la1)*Math.cos(lo1)+s2*Math.cos(la2)*Math.cos(lo2);
  const y=s1*Math.cos(la1)*Math.sin(lo1)+s2*Math.cos(la2)*Math.sin(lo2);
  const z=s1*Math.sin(la1)+s2*Math.sin(la2);
  return {lat: Math.atan2(z,Math.sqrt(x*x+y*y))/r, lon: Math.atan2(y,x)/r};
}
/* An airliner from above, nose up, one unit from nose to tail: wings swept 25
   degrees and spanning 0.94 of the length, as the A320's do, and a tailplane.
   The fuselage is drawn a little wider than life so it still reads at 8 px.
   Defined once in the map and placed with <use>, like the fin on the board. */
const PLANE_TOP = "M0 -.5C.035 -.5 .062 -.46 .062 -.4L.062 -.1L.47 .11L.47 .16L.062 .08L.052 .32L.17 .41L.17 .45L.028 .44L.012 .5"
  + "L-.012 .5L-.028 .44L-.17 .45L-.17 .41L-.052 .32L-.062 .08L-.47 .16L-.47 .11L-.062 -.1L-.062 -.4C-.062 -.46 -.035 -.5 0 -.5Z";

function fitView(all){
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
  // Default frame is the stations, generously padded: that is where the network
  // lives. "Fit all" widens to every airport served, Hawaii and South America
  // included.
  //
  // With ONE station the station box has no width at all, and everything
  // downstream divides by it: restyle() computes k = VIEW.w / pixels, every dot
  // gets radius zero, and the map renders blank. A single-base airline is not a
  // corner case either. Both starter networks are one base, so this was every
  // new user's first look at the map. Frame on what the airline actually serves
  // when there is only one base, then clamp the span so a degenerate box cannot
  // reach the arithmetic.
  const codes = (all || STA.length < 2) ? Object.keys(M.apStats || {}) : STA;
  for(const c of codes){ const A=AP[c]; if(!A) continue;
    const p=merc(A[3],A[2]); x0=Math.min(x0,p[0]); x1=Math.max(x1,p[0]); y0=Math.min(y0,p[1]); y1=Math.max(y1,p[1]); }
  if(x0>x1){ x0=-125; x1=-68; y0=-55; y1=-30; }         // nothing served yet: show the US
  const MIN_W = 12, MIN_H = 6;                           // mercator units
  if(x1-x0 < MIN_W){ const c=(x0+x1)/2; x0=c-MIN_W/2; x1=c+MIN_W/2; }
  if(y1-y0 < MIN_H){ const c=(y0+y1)/2; y0=c-MIN_H/2; y1=c+MIN_H/2; }
  const wide = all || STA.length < 2;
  const pad = wide ? 0.07 : 0.42;
  const px=(x1-x0)*pad, py=(y1-y0)*(wide?0.10:0.55);
  VIEW={x:x0-px, y:y0-py, w:(x1-x0)+px*2, h:(y1-y0)+py*2};
}
function applyView(){ const svg=$("#map"); if(LIVE && LIVE.on) requestAnimationFrame(drawPlanes);
  if(VIEW) svg.setAttribute("viewBox",`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`);
  restyle(); wakeNet(); }
/* The dots keep their size on the screen whatever the zoom. */
function restyle(){
  if(!VIEW) return; const k = 1/netFrame().k;
  $("#map").querySelectorAll("circle.dot").forEach(c=>c.setAttribute("r",(+c.dataset.r*k).toFixed(4)));
}

function drawMap(){
  if(APV){ drawAirportMap(); return; }
  if($("#pane-map").classList.contains("ap-on")) paintMapMode();
  const fs=$("#mStation").value, ft=$("#mType").value;
  const svg=$("#map");
  if(!VIEW){ NET.fly = null; fitView(); }
  const mkts=M.markets.filter(m=>{
    if(ft && !(m.mix[ft]>0)) return false;
    return true;
  });
  const maxF=Math.max(1,...M.markets.map(m=>m.freq));
  $("#rampMax").textContent=maxF;
  $("#ramp").innerHTML=RAMP.map(c=>`<i style="background:${c}"></i>`).join("");
  $("#mapCount").textContent=`${fmt(mkts.length)} markets · ${fmt(Object.keys(M.apStats).length)} airports`;
  mkts.sort((x,y)=>x.freq-y.freq);                      // the busiest on top
  let h = `<defs><path id="planeTop" d="${PLANE_TOP}"/></defs><g id="arcs"${fs||mapSel?' class="lit"':""}>`;
  // A route line is a pixel or three wide, too thin to tap on a phone, so each
  // one gets a wide transparent twin on top that takes the hover and the tap.
  let hits = "";
  for(const m of mkts){
    const on = (!fs || m.a===fs || m.b===fs) && (!mapSel || m.a===mapSel || m.b===mapSel);
    const w = (0.6 + Math.min(m.freq,12)*0.12).toFixed(2), d = gcPath(m.a,m.b);
    h += `<path class="arc${on?(fs||mapSel?" near":""):" mute"}${mapMkt===m.a+"|"+m.b?" hot":""}" d="${d}" stroke="${rampColor(m.freq,maxF)}"`
       + ` stroke-width="${w}" data-a="${m.a}" data-b="${m.b}"/>`;
    hits += `<path class="archit" d="${d}" data-a="${m.a}" data-b="${m.b}"/>`;
  }
  h += hits + `</g><g id="dots">`;
  const codes=Object.keys(M.apStats).sort((a,b)=>(M.apStats[b].dep+M.apStats[b].arr)-(M.apStats[a].dep+M.apStats[a].arr));
  for(const c of codes){
    const A=AP[c]; if(!A) continue;
    const p=merc(A[3],A[2]), st=STA.includes(c);
    const r=netDot(c);
    const dim = (fs && !st && !M.markets.some(m=>(m.a===c||m.b===c)&&(m.a===fs||m.b===fs))) || (mapSel && c!==mapSel && !M.markets.some(m=>(m.a===c||m.b===c)&&(m.a===mapSel||m.b===mapSel)));
    h += `<circle class="dot ${st?"stn":"spk"}${dim?" mute":""}" cx="${p[0].toFixed(3)}" cy="${p[1].toFixed(3)}" r="0" data-r="${r.toFixed(2)}" data-c="${c}"><title>${c} — ${esc(A[0])}</title></circle>`;
  }
  svg.innerHTML=h+`</g>`; freshNet();
  applyView();
  drawMapSide();
  paintMapBits();
}
/* A tapped route: the market, both directions, with the day's departures. */
function drawMarketSide(){
  const box=$("#mapside"), [a,b]=mapMkt.split("|");
  const m=M.markets.find(x=>x.a===a&&x.b===b);
  if(!m){ mapMkt=null; drawMapSide(); return; }
  const dd=demandOf(a,b);
  const pax=dd.v>0 ? fmt(Math.round(dd.v))+(!dd.real?` <span class="dim">estimate</span>`
    : dd.src==="intl"?` <span class="dim">OAG/MIDT sheet</span>`:"") : "—";
  const mix=Object.entries(m.mix).sort((x,y)=>y[1]-x[1]).map(([k,v])=>v+"× "+k).join(", ");
  const deps=(o,d)=>M.flights.filter(f=>f.o===o&&f.d===d).map(f=>mod(loc(o,f.depU),1440))
    .sort((x,y)=>x-y).map(hhmm).join(" · ") || "—";
  box.innerHTML=`<h3><span class="code">${a}–${b}</span></h3>`
    +`<p class="note" style="margin:0 0 4px">${esc(cityName(a))} – ${esc(cityName(b))}</p>`
    +`<div class="mkt"><span>Flights a day each way</span><span class="m">${m.freq}</span></div>`
    +`<div class="mkt"><span>Gauges</span><span class="m">${esc(mix)}</span></div>`
    +`<div class="mkt"><span>Distance</span><span class="m">${fmt(m.nm)} nm</span></div>`
    +`<div class="mkt"><span>Passengers a day</span><span class="m">${pax}</span></div>`
    +`<p class="note" style="margin:11px 0 2px"><b>${a} → ${b}</b> departs, local time</p>`
    +`<p class="mono" style="margin:0;font-size:12.5px">${deps(a,b)}</p>`
    +`<p class="note" style="margin:8px 0 2px"><b>${b} → ${a}</b> departs, local time</p>`
    +`<p class="mono" style="margin:0;font-size:12.5px">${deps(b,a)}</p>`
    +`<button class="btn sm" id="clrSel" style="margin-top:11px">Clear</button>`;
  $("#clrSel").onclick=()=>{ mapMkt=null; drawMap(); };
}
function drawMapSide(){
  const box=$("#mapside");
  if(APV){ drawAirportSide(); return; }
  if(mapMkt){ drawMarketSide(); return; }
  if(!mapSel && LIVE.sel!==null && drawFlightSide()) return;
  if(!mapSel){
    const top=M.markets.slice().sort((a,b)=>b.freq-a.freq).slice(0,14);
    box.innerHTML=`<h3>Busiest markets</h3><p class="note" style="margin:0 0 9px">Click an airport or an aircraft to see more. Keep zooming in on an airport to land there.</p>`
      + top.map(m=>`<div class="mkt"><span class="m">${m.a}–${m.b}</span><span>${m.freq} a day<span class="dim"> · ${fmt(m.nm)} nm</span></span></div>`).join("");
    return;
  }
  const A=AP[mapSel], st=M.apStats[mapSel]||{dep:0,arr:0};
  const mine=M.markets.filter(m=>m.a===mapSel||m.b===mapSel).sort((a,b)=>b.freq-a.freq);
  box.innerHTML=`<h3><span class="code">${mapSel}</span> ${STA.includes(mapSel)?`<span class="chip hub">${ROLE_LABEL[ROLE[mapSel]]}</span>`:""}</h3>`
    +`<p class="note" style="margin:0 0 4px">${esc(A[0])}<br>${esc(cityOf(mapSel))}</p>`
    +`<div class="mkt"><span>Departures / day</span><span class="m">${st.dep}</span></div>`
    +`<div class="mkt"><span>Markets</span><span class="m">${mine.length}</span></div>`
    +`<div class="mkt"><span>Gates in use</span><span class="m">${M.gateCount[mapSel]||0}</span></div>`
    +`<div style="display:flex;gap:6px;margin:11px 0;flex-wrap:wrap">`
    +`<button class="btn sm primary" id="goAirport">See the airport</button>`
    +`<button class="btn sm" id="goBoard">Open airport board</button>`
    +`<button class="btn sm" id="clrSel">Clear</button></div>`
    + mine.map(m=>{const o=m.a===mapSel?m.b:m.a;
        return `<div class="mkt"><span class="m">${o}</span><span>${m.freq} a day<span class="dim"> · ${fmt(m.nm)} nm</span></span></div>`;}).join("");
  $("#goAirport").onclick=()=>guard(()=>diveTo(mapSel));
  $("#goBoard").onclick=()=>{ boardAp=mapSel; $("#bAp").value=mapSel+" — "+AP[mapSel][0];
    tab="board"; drawTabs(); TABS.forEach(([x])=>$("#pane-"+x).hidden=x!=="board"); draw(); };
  $("#clrSel").onclick=()=>{ mapSel=null; drawMap(); };
}
/* ---------- one flight ----------
   The card beside the map for the aircraft you tapped. Who is on board and what
   it earns come from the same models as the Economics tab, for this flight on
   the design day; the clock only moves the aircraft along. */
/* The selected flight at this moment: t minutes since it left, run minutes in
   the air. As planned, or on the simulated day when Delays is on. */
function flightNow(f, now){
  const D = mapDay();
  if(!D){ const t = mod(now - f.depU, 1440), up = t < f.blkMin;
    return {t, run: f.blkMin, up, landed: !up && t - f.blkMin < 720, dep: f.dep, arr: f.arr, key: "", late: 0, left: 0}; }
  const T = dayClock(D, now), i = D.F.findIndex(x => x.id === f.id); let q = i;
  while(q + D.n < D.dep.length && D.arr[q] + 720 <= T) q += D.n;      // the one flying, just landed or next to go
  const t = T - D.dep[q], run = D.arr[q] - D.dep[q];
  return {t, run, up: t >= 0 && t < run, landed: t >= run, dep: loc(f.o, D.dep[q]), arr: loc(f.d, D.arr[q]),
    key: D.key + "/" + (q - i)/D.n, late: Math.round(D.late[q]), left: Math.round(D.left(q)), D, q, i};
}
/* Why it is late, in minutes, largest reason first. */
function lateWhy(x){
  const {D, q, i} = x, own = D.late[q] - D.got[q] - D.hold[q], from = D.F[relOf(M).run.prev[i]].o;
  return [[D.hold[q], n => `${n} waiting for the storm at ${D.storm && D.storm.at}`],
    [D.got[q], n => `${n} because the aircraft came in late from ${from}`], [own, n => `${n} lost on this flight itself`]]
    .filter(([v]) => v >= 5).sort((a, b) => b[0] - a[0]).map(([v, say]) => esc(say(durHM(v)))).join(", ");
}
function drawFlightSide(){
  const f = M.flights.find(x=>x.fn===LIVE.sel), box = $("#mapside"); if(!f || !box) return false;
  const type = state.fleet.find(x=>x.t===f.t), rot = M.rots.find(r=>r.id===f.line), E = econReady();
  const legs = M.flights.filter(x=>x.line===f.line).sort((a,b)=>a.depX-b.depX);
  const seats = type ? type.F+type.PE+type.Y : 0;
  let nums = `<p class="note fl-wait">Working out who is on board…</p>`;
  if(E){
    const pax = Math.round(E.rev.boarded.get(f.id)||0), rev = E.rev.legrev.get(f.id)||0, c = E.cost.flights.find(x=>x.f===f || x.f.id===f.id);
    const net = c ? rev - c.cost.direct : null, est = rev > 0 && (E.rev.estrev.get(f.id)||0)/rev > EST_LIMIT;
    const cell = (k,v,n,bad) => `<div class="mkt"><span>${k}</span><span class="m${bad?" bad":""}">${v}<small>${n}</small></span></div>`;
    nums = `<div>` + cell("On board", `${fmt(pax)} of ${fmt(seats)}`, seats ? `${Math.round(pax/seats*100)}% full` : "")
      + cell("Fares", moneyK(rev), pax ? `${money(rev/pax)} a passenger` : "nobody on board")
      + (net===null ? cell("After its costs", "—", "no cost figures for this type")
        : cell("After its costs", moneyK(net), net<0 ? "costs more than it earns" : "before ownership and overhead", net<0)) + `</div>`
      + (est ? `<p class="note">Most of this flight's demand is estimated, so treat its money as a rough guide.</p>` : "");
  }
  // the end it is at, or going to; nothing when that airport is already on screen
  const X = flightNow(f, liveClock()), endAt = X.up || X.landed ? f.d : f.o, seeAt = APV && APV.ap === endAt ? null : endAt, lateAt = x => { if(!X.D) return ""; const j = X.D.F.findIndex(y => y.id === x.id), v = Math.round(X.D.late[X.q - X.i + j]);
    return v >= REL_LATE ? `<span class="fl-l">+${durHM(v)}</span>` : ""; };
  const end = (ap, word, t, plan) => `<div><b>${esc(ap)}</b><span>${esc(cityName(ap))}</span><span class="mono">${word} ${hhmm(t)}</span>`
    + (Math.abs(mod(Math.round(t) - plan + 720, 1440) - 720) >= 5 ? `<span class="dim">planned ${hhmm(plan)}</span>` : "") + `</div>`;
  box.innerHTML = `<div class="fl" data-flfn="${f.fn}" data-flday="${esc(X.key)}"><div class="fl-top"><h3>${esc(flightNo(f.fn))}</h3><span class="chip">${esc(f.t)}</span>`
    + `<button class="btn sm" id="clrSel" aria-label="Close this flight">Close</button></div>`
    + `<div class="fl-air">${type ? liverySideView(type, 300, {flying:true}) : ""}</div>`
    + `<div class="fl-od">${end(f.o, "left", X.dep, f.dep)}${end(f.d, "arrives", X.arr, f.arr)}</div>`
    + (X.late >= REL_LATE ? `<p class="fl-why"><b>${durHM(X.late)} late:</b> ${lateWhy(X)}</p>` : "")
    + `<div class="fl-bar" role="progressbar" aria-label="How far along the flight is" aria-valuemin="0" aria-valuemax="100"><i></i><svg viewBox="-.5 -.5 1 1" aria-hidden="true"><use href="#planeTop" transform="rotate(90)"/></svg></div>`
    + `<p class="fl-now" aria-live="off"></p>` + nums
    + `<div class="fl-day"><span class="k">This aircraft today</span>${legs.map(x=>
        `<button class="fl-leg${x===f?" on":""}" data-flgo="${x.fn}"${x===f?` aria-current="true"`:""}><span class="mono">${hhmm(x.dep)}</span><b>${esc(x.o)}–${esc(x.d)}</b><span class="dim">${lateAt(x)}${hrsHM(x.blkMin/60)}</span></button>`).join("")}</div>`
    + (rot ? `<p class="note">${hrsHM(rot.block)} of flying, then overnight at ${esc(cityName(rot.ron))}. Times are local.</p>` : "")
    + `<div class="fl-go"><button class="btn sm" id="flSeats">Look inside</button>${seeAt ? `<button class="btn sm" id="flSee">See it at ${esc(seeAt)}</button>` : ""}</div></div>`;
  $("#clrSel").onclick = ()=>{ LIVE.sel=null; if(APV) APV.follow=false; drawMapSide(); drawPlanes(); };
  if(seeAt) $("#flSee").onclick = ()=>guard(()=>openAirport(seeAt, f.fn));
  $("#flSeats").onclick = ()=>{ smType=f.t; smAdding=false; smRenaming=false; goTab("fleet"); const p=$("#cvHost")||$("#seatmapPanel"); if(p) p.scrollIntoView({block:"start"}); };
  box.querySelectorAll("[data-flgo]").forEach(b=>b.onclick=()=>{ LIVE.sel=+b.dataset.flgo; drawMapSide(); drawPlanes(); });
  tickFlightSide(liveClock());
  if(!E) scheduleEcon();
  return true;
}
/* The parts of the card that follow the clock. */
function tickFlightSide(now){
  const el = $("#mapside .fl"); if(!el) return;
  if(+el.dataset.flfn !== LIVE.sel || (econReady() && el.querySelector(".fl-wait"))){ drawMapSide(); return; }
  const f = M.flights.find(x=>x.fn===LIVE.sel); if(!f) return;
  const {t, run, up, landed, dep, arr, key} = flightNow(f, now), fr = up ? t/run : landed ? 1 : 0, left = Math.max(1, Math.round(run - t));
  if(key !== el.dataset.flday){ drawMapSide(); return; }      // another day of the simulation, or another storm
  const bar = el.querySelector(".fl-bar"); bar.style.setProperty("--fr", (fr*100).toFixed(2)+"%"); bar.setAttribute("aria-valuenow", Math.round(fr*100));
  const say = up ? `<b>${left >= 60 ? hrsHM(left/60) : left+" min"}</b> to run, ${fmt(Math.round(f.nm*fr))} of ${fmt(Math.round(f.nm))} nm`
    : fr ? `<b>Landed</b> at ${hhmm(arr)}` : `<b>Leaves</b> at ${hhmm(dep)}`;
  const p = el.querySelector(".fl-now"); if(p.innerHTML !== say) p.innerHTML = say;
}
/* ---------- live traffic ---------- */
// left: minutes of simulated time still to play, for a run that stops itself
// (a won mission's day); null runs for ever. onEnd and onTick are its hooks.
let LIVE={on:true, speed:1, clock:null, timer:null, sel:null, dt:0.25, left:null, onEnd:null, onTick:null};
function utcNowMin(){ const d=new Date(); return d.getUTCHours()*60+d.getUTCMinutes()+d.getUTCSeconds()/60; }
function liveClock(){ return LIVE.clock===null ? utcNowMin() : LIVE.clock; }
/* The simulated day the map is flying, or null for the timetable. The map's
   clock loops, so it covers the 24 hours from 03:00 where the storm is, when
   least is in the air. */
const mapDay = () => $("#liveLate").checked && M.flights.length ? dayOf(M, stormNow()) : null;
const dayStart = D => 180 - off(D.storm ? D.storm.at : STA[0]);
const dayClock = (D, now) => dayStart(D) + mod(now - dayStart(D), 1440);
function airborne(now,filt){
  const fs=filt?filt.st:"", ft=filt?filt.ty:"";
  const out=[], D=mapDay();
  if(D){
    const T=dayClock(D,now);
    for(let at=0; at<D.dep.length; at++){
      if(!(D.dep[at]<=T && T<D.arr[at])) continue;
      const f=D.F[at%D.n];
      if((fs && f.o!==fs && f.d!==fs) || (ft && f.t!==ft)) continue;
      const fr=(T-D.dep[at])/(D.arr[at]-D.dep[at]), p=gcPoint(f.o,f.d,fr); if(!p) continue;
      out.push({f,fr,p,q:gcPoint(f.o,f.d,Math.min(1,fr+0.01)),mins:Math.round(D.arr[at]-T),late:Math.round(D.late[at])});
    }
    return out;
  }
  for(const f of M.flights){
    if(fs && f.o!==fs && f.d!==fs) continue;
    if(ft && f.t!==ft) continue;
    const t=mod(now-f.depU,1440);
    if(t<f.blkMin){
      const fr=t/f.blkMin;
      const p=gcPoint(f.o,f.d,fr); if(!p) continue;
      const q=gcPoint(f.o,f.d,Math.min(1,fr+0.01));
      out.push({f,fr,p,q,mins:Math.round(f.blkMin-t)});
    }
  }
  return out;
}
function drawPlanes(){
  if(APV){ tickAirport(); wakeAirport(); return; }
  const svg=$("#map"); if(!svg||!VIEW) return;
  let g=svg.querySelector("#planes");
  if(!g){ g=document.createElementNS("http://www.w3.org/2000/svg","g"); g.id="planes"; svg.insertBefore(g, svg.querySelector("#dots")); }      // under the dots: a tap on an airport is for the airport
  let st=svg.querySelector("#stormMark");               // over the dots: the airport it has shut is under it
  if(!st){ st=document.createElementNS("http://www.w3.org/2000/svg","g"); st.id="stormMark"; svg.appendChild(st); }
  if(!LIVE.on){ g.innerHTML=st.innerHTML=""; $("#liveStat").textContent=""; wakeNet(); return; }
  const fs=$("#mStation").value, ft=$("#mType").value;
  const now=liveClock(), all=airborne(now), list=airborne(now,{st:fs,ty:ft});
  // netmap.js paints the aircraft. What is here is what you tap: a clear circle
  // where each one is, never smaller than a small plane needs.
  const F=netFrame(), k=1/F.k, D=mapDay(), r=(Math.max(7,netPlane(F)*.6)*k).toFixed(4);
  if(D) list.sort((a,b)=>a.late-b.late);                 // the latest on top
  g.setAttribute("class", D ? "days" : "");
  st.innerHTML=D ? stormMark(D,now,k*(F.w<560 ? .7 : 1)) : (NET.storm=null, "");
  g.innerHTML=list.map(a=>{
    const m=merc(a.p.lon,a.p.lat);
    return `<g class="plane${LIVE.sel===a.f.fn?" on":""}${D && a.late>=REL_LATE ? a.late>=60 ? " late hour" : " late" : ""}" data-fn="${a.f.fn}">`
      + `<circle cx="${m[0].toFixed(3)}" cy="${m[1].toFixed(3)}" r="${r}"/></g>`;
  }).join("");
  wakeNet();
  // Filtered to a station, the clock is that station's: banks are planned in local time.
  const t=mod(fs ? loc(fs,now) : now,1440), hh=Math.floor(t/60), mm=Math.floor(t%60);
  $("#liveClock").textContent=String(hh).padStart(2,"0")+":"+String(mm).padStart(2,"0")+(fs ? " at "+fs : " UTC");
  const scoped=!!(fs||ft);
  $("#liveStat").innerHTML=`<b>${fmt(list.length)}</b> airborne`
    + (scoped ? ` <span style="opacity:.7">of ${fmt(all.length)} network-wide</span> · `
              : ` · ${fmt(M.totals.tails-all.length)} on the ground · `)
    + (D ? `<b class="bad">${fmt(list.filter(a=>a.late>=REL_LATE).length)}</b> running late`
         : `${fmt(list.reduce((s,a)=>s+a.f.nm,0))} nm in the air`);
  if(D) tickStormStrip(now);
  tickFlightSide(now);
}
/* ----- the simulated day on the map ----- */
/* Flights the storm is holding on the ground right now, there and elsewhere. */
function stormHolds(D, T){
  let here = 0, away = 0;
  for(let q = 0; q < D.dep.length; q++) if(D.hold[q] > 0 && D.dep[q] - D.hold[q] <= T && T < D.dep[q]){ if(D.F[q % D.n].o === D.storm.at) here++; else away++; }
  return {here, away};
}
/* The storm over its airport: cloud and a closed sign while it is shut, then a
   dashed ring until nothing is waiting any more. netmap.js writes the
   words. */
function stormMark(D, now, k){
  NET.storm = null; if(!D.storm) return "";
  const T = dayClock(D, now), A = AP[D.storm.at], shut = T >= D.shut && T < D.open; if(!A) return "";
  const {here, away} = stormHolds(D, T); if(T < D.shut || (!shut && !(here + away))) return "";
  const p = merc(A[3], A[2]);
  const puff = [[0, 0, 24], [-17, 7, 17], [18, 6, 18], [-6, -13, 17], [12, -11, 15]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join("");
  NET.storm = {p, shut, k: k*netFrame().k, say: `${D.storm.at} ${shut ? `shut to ${hhmm((D.storm.from + D.storm.hrs)*60)}` : "clearing"}`};
  return `<g class="storm" transform="translate(${p[0].toFixed(3)} ${p[1].toFixed(3)}) scale(${k.toFixed(5)})">`
    + (shut ? `<g class="st-cloud">${puff}</g><path class="st-bolt" d="M4 -19L-9 3H-1L-5 19L10 -5H2Z"/>` : `<circle class="st-ring" r="26"/>`) + `</g>`;
}
/* What goes with Delays being on or off, or the storm changing: the legend, the
   strip above the map, the flight card and the aircraft. */
function paintMapDay(){ paintMapBits(); if(tab === "map"){ drawMapSide(); drawPlanes(); } }
function paintMapBits(){
  const D = mapDay(), C = topPaint(dimsOf((state.fleet[0] || {}).t)), lp = (cls, t) => `<span class="lg-p"><svg class="legplane ${cls}" viewBox="-.62 -.62 1.24 1.24" aria-hidden="true"><circle r=".6"/><use href="#planeTop"/>`
    + (/late/.test(cls) ? "" : `<path d="${NET_BODY}" fill="${C.body}"/><path d="${NET_TAIL}" fill="${C.tail}"/>`) + `</svg>${t}</span>`;
  $("#legPlanes").innerHTML = D ? `<div class="k">Expected in</div>${lp("ot", "On time")}${lp("late", "15 minutes late or more")}${lp("late hour", "An hour late or more")}` : lp("", "Aircraft in flight");
  const s = $("#stormStrip"); s.hidden = !(D && D.storm);
  if(!s.hidden) s.innerHTML = `<b>Storm at ${esc(cityName(D.storm.at))}</b><span class="dim">${hhmm(D.storm.from*60)} to ${hhmm((D.storm.from + D.storm.hrs)*60)}</span>`
    + `<span class="ps-v" id="ssTime"></span><span class="ps-v" id="ssNow"></span><span class="ps-btns"><button class="btn sm" data-storm="again">Replay</button>`
    + `<button class="btn sm" data-storm="pick">Change it</button><button class="btn sm" data-storm="off">Clear the storm</button></span>`;
}
function tickStormStrip(now){
  const D = mapDay(), t = $("#ssTime"), n = $("#ssNow"); if(!D || !D.storm || !t || !n) return;
  const T = dayClock(D, now), {here, away} = stormHolds(D, T), at = D.storm.at, W = here + away;
  t.textContent = `${hhmm(loc(at, T))} at ${at}`;
  // Flights bound for it start waiting before it shuts, long ones hours before.
  n.textContent = T < D.shut ? `shuts in ${durHM(Math.max(1, D.shut - T))}${away ? `, ${fmt(away)} already waiting elsewhere to come` : ""}`
    : W ? `${fmt(here)} waiting to leave ${at}, ${fmt(away)} waiting elsewhere to come` : T < D.open ? "nothing waiting yet" : "nothing waiting; late aircraft still flying it off";
}
/* From an hour before it begins, fast enough that a day takes two minutes. */
function playStorm(){
  const st = stormNow(); if(!st) return;
  if(typeof stopMissionDay === "function") stopMissionDay();
  if(APV) closeAirport();
  $("#liveLate").checked = $("#liveOn").checked = LIVE.on = true; $("#mStation").value = ""; $("#mType").value = "";
  LIVE.sel = null; mapSel = null; mapMkt = null; VIEW = null;
  LIVE.clock = mod(utc(st.at, st.from*60 - 60), 1440); LIVE.speed = 600; $("#liveSpeed").value = "600"; liveStart(0.1);
  if(tab !== "map") goTab("map"); else drawMap();
  paintMapDay();
  $("#stormStrip").scrollIntoView({block: "start"});       // sent from halfway down the Delays page
}
function liveTick(){
  if(LIVE.clock!==null && LIVE.speed>0){
    let step=LIVE.speed*LIVE.dt/60;
    if(LIVE.left!==null){ step=Math.min(step,LIVE.left); LIVE.left-=step; }
    LIVE.clock=mod(LIVE.clock+step,1440); LIVE.at=performance.now();
    if(LIVE.left===0){ LIVE.left=null; LIVE.speed=0; if(LIVE.onEnd) LIVE.onEnd(); }
  }
  if(tab==="map") drawPlanes();
  if(LIVE.onTick) LIVE.onTick();
}
// dt is seconds between frames: a quarter second normally, finer for a fast replay
function liveStart(dt){ LIVE.dt=dt||0.25; clearInterval(LIVE.timer); LIVE.timer=setInterval(liveTick,LIVE.dt*1000); }
/* map interaction */
(function(){
  const wrap=$("#mapwrap"), svg=$("#map");
  // A pan that ends over a route or an aircraft must not select it on release.
  let dragMoved=false, lit=null, pinch=null; const down=new Map();
  const tip=el("div",{class:"tip"}); tip.hidden=true; wrap.appendChild(tip);
  svg.addEventListener("mousemove",e=>{
    const t=e.target;
    const pl=t.closest && t.closest(".plane");
    const over=t.classList.contains("dot") && !mapSel && !$("#mStation").value ? t.dataset.c : null;
    if(over!==lit){ lit=over; if(!mapSel && !$("#mStation").value) lightRoutes(lit); }
    if(pl){
      const fn=+pl.dataset.fn, a=airborne(liveClock()).find(x=>x.f.fn===fn);
      if(a){ const f=a.f;
        tip.innerHTML=`<b>${esc(flightNo(f.fn))}</b> ${f.o} → ${f.d} · ${f.t}<br>${esc(cityName(f.o))} to ${esc(cityName(f.d))}<br>`
          +`${Math.round(a.fr*100)}% flown · ${a.mins} min to run · ${fmt(f.nm)} nm<br>`
          +(a.late>=REL_LATE ? `<b>${durHM(a.late)} late</b><br>` : "")
          +`<span style="opacity:.75">rotation ${f.line}</span>`;
        tip.hidden=false;
        const r=wrap.getBoundingClientRect();
        tip.style.left=Math.min(r.width-260, e.clientX-r.left+14)+"px";
        tip.style.top=Math.max(4, e.clientY-r.top-12)+"px";
        return; }
    }
    if(t.classList.contains("arc") || t.classList.contains("archit")){
      const m=M.markets.find(x=>x.a===t.dataset.a&&x.b===t.dataset.b); if(!m) return;
      const mix=Object.entries(m.mix).sort((a,b)=>b[1]-a[1]).map(([k,v])=>v+"× "+k).join(", ");
      tip.innerHTML=`<b>${m.a}–${m.b}</b><br>${esc(cityName(m.a))} – ${esc(cityName(m.b))}<br>`
        +`${m.freq} flights/day each way · ${fmt(m.nm)} nm<br><span style="opacity:.75">${esc(mix)}</span>`;
    } else if(t.classList.contains("dot")){
      const c=t.dataset.c, s=M.apStats[c]||{dep:0,arr:0};
      tip.innerHTML=`<b>${c}</b> ${esc(AP[c][0])}<br>${esc(cityOf(c))}<br>${s.dep} departures · ${s.arr} arrivals`;
    } else { tip.hidden=true; return; }
    tip.hidden=false;
    const r=wrap.getBoundingClientRect();
    tip.style.left=Math.min(r.width-260, e.clientX-r.left+14)+"px";
    tip.style.top=Math.max(4, e.clientY-r.top-12)+"px";
  });
  svg.addEventListener("mouseleave",()=>{ tip.hidden=true; if(lit){ lit=null; lightRoutes(null); } });
  $("#liveOn").onchange=e=>{ LIVE.on=e.target.checked; drawPlanes(); wakeNet(); };
  $("#liveLate").onchange=()=>guard(paintMapDay);
  $("#liveNow").onclick=()=>{ LIVE.clock=null; drawPlanes(); };
  $("#liveSpeed").onchange=e=>{ LIVE.speed=+e.target.value;
    if(LIVE.speed>1 && LIVE.clock===null) LIVE.clock=utcNowMin(); };
  LIVE.speed=120; LIVE.clock=utcNowMin(); liveStart();
  svg.addEventListener("click",e=>{
    if(dragMoved){ dragMoved=false; return; }        // the end of a pan, not a tap
    const pl=e.target.closest && e.target.closest(".plane");
    if(pl){ const fn=+pl.dataset.fn;
      LIVE.sel = LIVE.sel===fn ? null : fn;
      if(mapMkt){ mapMkt=null; drawMap(); }
      if(mapSel){ mapSel=null; lit=null; drawMap(); } else drawMapSide();
      if(LIVE.sel && innerWidth<=760) $("#mapside").scrollIntoView({behavior:"smooth", block:"nearest"});
      drawPlanes(); return; }
    if(e.target.classList.contains("archit")){       // the panel says it all; a tap leaves no stray hover tip
      mapMkt=e.target.dataset.a+"|"+e.target.dataset.b; mapSel=null; LIVE.sel=null; tip.hidden=true; drawMap(); drawPlanes(); }
    else if(e.target.classList.contains("dot")){ mapSel=e.target.dataset.c; mapMkt=null; LIVE.sel=null; drawMap(); }
    else if(e.target.tagName==="svg"){ mapSel=null; mapMkt=null; drawMap(); }
  });
  svg.addEventListener("wheel",e=>{
    if(!VIEW) return; e.preventDefault(); const p=at(e);
    guard(()=>zoomNet(Math.pow(1.0016,-e.deltaY*(e.deltaMode===1?30:1)),p[0],p[1]));
  },{passive:false});
  // Capture the pointer only once the press has become a drag. Capturing on the
  // press itself retargeted every mouse click to the map background, so clicking
  // a route or an aircraft cleared the selection instead of making one.
  const at=e=>{ const r=svg.getBoundingClientRect(); return [e.clientX-r.left,e.clientY-r.top]; };
  const spread=()=>{ const [a,b]=[...down.values()]; return {d:Math.max(20,Math.hypot(a[0]-b[0],a[1]-b[1])), m:[(a[0]+b[0])/2,(a[1]+b[1])/2]}; };
  svg.addEventListener("pointerdown",e=>{
    if(e.isPrimary) down.clear(); down.set(e.pointerId,at(e));
    if(down.size===2){                             // a second finger: a pinch, and never a tap
      dragMoved=true; mapDrag=null; pinch=spread(); for(const id of down.keys()) try{ svg.setPointerCapture(id); }catch(_){} return; }
    dragMoved=false; if(!VIEW || performance.now()<NET.hold || e.target.classList.contains("dot")) return;
    if(NET.fly) NET.fly=null;
    mapDrag={x:e.clientX,y:e.clientY,vx:VIEW.x,vy:VIEW.y,id:e.pointerId}; });
  svg.addEventListener("pointermove",e=>{
    if(down.has(e.pointerId)) down.set(e.pointerId,at(e));
    if(pinch && down.size===2){ const n=spread(), k=netFrame().k; VIEW.x-=(n.m[0]-pinch.m[0])/k; VIEW.y-=(n.m[1]-pinch.m[1])/k; const by=n.d/pinch.d; pinch=n; guard(()=>zoomNet(by,n.m[0],n.m[1])); return; }
    if(!mapDrag) return;
    if(!e.buttons){ end(); return; }               // released outside the map before it was a drag
    if(!dragMoved){
      if(Math.abs(e.clientX-mapDrag.x)+Math.abs(e.clientY-mapDrag.y)<=5) return;
      dragMoved=true; svg.classList.add("drag"); svg.setPointerCapture(mapDrag.id);
    }
    const k=netFrame().k;
    VIEW.x=mapDrag.vx-(e.clientX-mapDrag.x)/k;
    VIEW.y=mapDrag.vy-(e.clientY-mapDrag.y)/k; applyView(); });
  const end=e=>{ mapDrag=null; pinch=null; if(e) down.delete(e.pointerId); svg.classList.remove("drag"); };
  svg.addEventListener("pointerup",end); svg.addEventListener("pointercancel",end);
  $("#mIn").onclick=()=>{ if(APV){ zoomAirport(1.35); wakeAirport(); return; } stepIn(1.6); };
  $("#mOut").onclick=()=>{ if(APV){ zoomAirport(1/1.35); if(APV.climb>.4) closeAirport(true); else wakeAirport(); return; } stepIn(1/1.6); };
  // A button's step glides there. Close in on an airport it goes down into it.
  function stepIn(k){ if(!VIEW || performance.now()<NET.hold) return; if(NET.fly) VIEW=NET.fly.to; const was=Object.assign({},VIEW); guard(()=>zoomNet(k)); if(!NET.fly && !APV){ const to=VIEW; VIEW=was; flyView(to,200); } }
  $("#mFit").onclick=()=>{ const was=VIEW; fitView(true); const to=VIEW; if(was){ VIEW=was; flyView(to,520); } else applyView(); };
  if("ResizeObserver" in window) new ResizeObserver(()=>{ if(VIEW && !APV){ restyle(); NET.labs=null; wakeNet(); } }).observe(svg);
})();
