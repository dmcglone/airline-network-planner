/* ----- start your own airline -----
   A name, two colours, a home and a few first routes, all on one screen. The
   map is the planner's own at night, where each airport's light is as bright as
   the passengers it handles: pick a light to live there, then more lights to fly
   to. The airline being made up here is not the one that is open. It is tried
   out beside it and only replaces it when you press the button. */

const START_MOST = 9, START_OFFER = 8, START_PICK = 5;      // routes: at most, suggested, and ticked for you
const START_VIEWS = [["North America", -127, 17, -61, 53], ["South America", -84, -37, -33, 13], ["Europe", -13, 34.5, 33, 63]];
let ST = null;            // the form, while it is open

function newStart(){
  const east = -new Date().getTimezoneOffset() >= -60;      // open on the side of the Atlantic the clock says
  // blue, because the first swatch is the colour of the city lights
  return {name: "", color: (LIVERY_PALETTE.find(p => p[0] === "Sky") || LIVERY_PALETTE[0])[1], color2: "", view: east ? 2 : 0, home: "", t: "", offer: [], picks: new Map(), born: new Map(), box: null, sum: null, hover: "", note: ""};
}

/* An airline with one base and one type of aircraft. */
function ownAirline(o){
  const st = baseline();
  st.routes = []; st.stations = [o.home]; st.roles = {[o.home]: "P2P"};
  st.roster = {}; st.feed = {}; st.pinned = {};
  // One aircraft type to begin with, not the six this planner happens to ship
  // with. Starting from nothing should mean nothing, and the airframe library
  // makes adding more a few clicks.
  st.fleet = st.fleet.filter(f => f.t === (o.t || "A320"));
  st.brand = o.name || "My Airline"; st.code = o.name ? suggestCode(o.name) : "XX"; st.codeSetByUser = false;
  if(o.color) st.livery = Object.assign({color: o.color, mark: "band"}, o.color2 ? {color2: o.color2} : {});
  // Written straight in: applyAddRoute() mirrors a route to any base, and the bases
  // loaded now are still the other airline's.
  st.routes = (o.routes || []).map(([d, n]) => ({o: o.home, d, dow: 7, mix: {[st.fleet[0].t]: n}})).sort((x, y) => x.d < y.d ? -1 : 1);
  return st;
}
/* Work something out on an airline that is not open, and leave everything as it was. */
function withAirline(st, fn){
  const was = [state, STA, ROLE, SPEC], types = TYPES.slice();
  try {
    state = st; applyStationConfig(st); syncTypes(); SPEC = {}; for(const f of st.fleet){ f.seats = f.F + f.PE + f.Y; SPEC[f.t] = f; }
    return fn();
  } finally { [state, STA, ROLE, SPEC] = was; TYPES.splice(0, TYPES.length, ...types); syncPinned(); }
}

/* The routes that should earn most from an airport, and the aircraft for them. An
   A320 suits most homes. One too small to fill it gets the type that pays on the
   most of its routes. */
function startOffers(home){
  const all = ownAirline({home}); all.fleet = baseline().fleet;
  return withAirline(all, () => {
    const from = t => { const out = [];
      for(const d in AP){
        const nm = d === home ? 0 : dist(home, d); if(nm < MIN_SUGG_NM || nm > SPEC[t].rng) continue;
        const dd = demandOf(home, d); if(!(dd.v > 0) || (DOT && !dd.real)) continue;
        const e = growEconomics(home, d, t, dd.v, dd.fare); if(e.contrib == null) continue;
        out.push({d, contrib: e.contrib, n: startDaily(dd.v, t)});
      }
      out.sort((a, b) => b.contrib - a.contrib); return out.slice(0, START_OFFER); };
    const pays = l => l.filter(x => x.contrib > 0).length, worth = l => l.slice(0, START_PICK).reduce((a, x) => a + x.contrib, 0);
    let t = TYPES.includes("A320") ? "A320" : TYPES[0], list = from(t);
    if(pays(list) < START_PICK) for(const x of TYPES){ const l = from(x); if(l.length && (pays(l) > pays(list) || (pays(l) === pays(list) && worth(l) > worth(list)))){ t = x; list = l; } }
    return {t, list};
  });
}
/* Flights a day to begin with: half the passengers, on an aircraft four fifths full. */
const startDaily = (pax, t) => Math.max(1, Math.min(2, Math.round(pax*.5/(SPEC[t].seats*.8))));
const startChoice = () => ({name: ST.name.trim(), color: ST.color, color2: ST.color2, home: ST.home, t: ST.t, routes: [...ST.picks]});
function sumStart(){
  ST.sum = ST.home ? withAirline(ownAirline(startChoice()), () => { const m = build(); return {routes: ST.picks.size, deps: m.totals.deps, air: m.totals.totalFleet}; }) : null;
}

/* ----- choosing ----- */
function startHome(code){
  if(!AP[code]) return;
  const {t, list} = startOffers(code), p = netAt(code);
  Object.assign(ST, {home: code, t, offer: list, picks: new Map(), born: new Map(), hover: "", note: ""});
  // what pays is ticked, or the best few where nothing does
  const good = list.filter(x => x.contrib > 0); for(const x of (good.length ? good : list).slice(0, START_PICK)) startPick(x.d, x.n);
  // the map moves to fit the home and everything offered, and stays there
  const at = [p, ...list.map(x => netAt(x.d))].map(m => [m[0] + 360*Math.round((p[0] - m[0])/360), m[1]]), x = at.map(m => m[0]), y = at.map(m => m[1]);
  ST.box = list.length ? [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)] : [p[0] - 9, p[1] - 6, p[0] + 9, p[1] + 6];
  wantCoast().then(ok => { if(ok && ST) paintStart(); });      // the finer coast: this map is close up, and the Map tab is next
  sumStart(); paintStartForm(); paintStart();
}
function startPick(d, n){ ST.picks.set(d, n); ST.born.set(d, performance.now()); }
/* A light, or a box in the list: fly there, or stop. */
function startToggle(d){
  ST.note = "";
  if(ST.picks.has(d)){ ST.picks.delete(d); ST.offer = ST.offer.filter(x => x.d !== d || !x.own); }      // one of your own leaves the list with it
  else if(ST.picks.size >= START_MOST) ST.note = `${START_MOST === 9 ? "Nine" : START_MOST} routes is plenty to start with. Add more once you are flying.`;
  else {
    const o = ST.offer.find(x => x.d === d), spec = baseline().fleet.find(f => f.t === ST.t), nm = dist(ST.home, d), dd = demandOf(ST.home, d);
    if(o) startPick(d, o.n);
    else if(nm > spec.rng) ST.note = `${cityName(d)} is ${fmt(Math.round(nm))} nm away. The ${ST.t} flies ${fmt(spec.rng)}.`;
    else if(nm < MIN_SUGG_NM) ST.note = `${cityName(d)} is only ${fmt(Math.round(nm))} nm away. People drive that.`;
    else if(!(dd.v > 0) || (DOT && !dd.real)) ST.note = `There are no passenger figures between ${cityName(ST.home)} and ${cityName(d)}.`;
    else { const n = Math.max(1, Math.min(2, Math.round(dd.v*.5/((spec.F + spec.PE + spec.Y)*.8)))); ST.offer.push({d, n, own: 1}); startPick(d, n); }
  }
  sumStart(); paintStartForm(); paintStart();
}
function startOwn(){
  const o = startChoice(); if(!o.home){ $("#stHome").focus(); return; }
  startAirline("__empty", o); goTab(o.routes.length ? "map" : "network");
}

/* ----- the form ----- */
function startHTML(){
  const sw = (which, now, list) => list.map(([n, c]) => `<button type="button" class="lv-sw${now === c ? " on" : ""}" data-${which}="${c}" style="background:${c}" title="${n}" aria-label="${n}${which === "stcol2" ? " as the second colour" : ""}" aria-pressed="${now === c}"></button>`).join("");
  return `<form class="st-form" id="stForm" autocomplete="off">`
    + `<div class="st-f st-name"><label for="stName">Airline name</label><input id="stName" maxlength="40" placeholder="My Airline" value="${esc(ST.name)}"></div>`
    + `<div class="st-f st-col"><div role="group" aria-label="Main colour"><span>Colour</span><div>${sw("stcol", ST.color, LIVERY_PALETTE)}<input type="color" id="stAny" value="${ST.color.toLowerCase()}" aria-label="Any other colour" title="Any other colour"></div></div>`
    +   `<div role="group" aria-label="Second colour"><span>Second</span><div>${sw("stcol2", ST.color2, LIVERY_PALETTE)}<button type="button" class="btn sm lv-none${ST.color2 ? "" : " on"}" data-stcol2="" aria-pressed="${!ST.color2}">None</button></div></div></div>`
    + `<div class="st-plane" id="stPlane"></div>`
    + `<div class="st-f st-home"><label for="stHome">Home airport</label><span class="ac"><input id="stHome" placeholder="A city or a code, like Denver or DEN"></span></div>`
    + `<div class="st-map"><canvas id="stMap" role="img" aria-label="A map of airports at night. The Home airport box and the list of routes do the same."></canvas><div class="st-cap" id="stCap" role="status"></div><div class="st-view" id="stView"></div></div>`
    + `<div class="st-f st-routes" id="stRoutes"></div>`
    + `<div class="st-go"><button class="btn" id="stGo">Start flying</button></div></form>`;
}
/* What changes as you choose. The boxes you type in are left alone. */
function paintStartForm(){
  const T = LIVERY_PALETTE, f = $("#stForm"); if(!f) return;
  for(const b of f.querySelectorAll("[data-stcol],[data-stcol2]")){ const on = b.dataset.stcol !== undefined ? b.dataset.stcol === ST.color : b.dataset.stcol2 === ST.color2; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }
  $("#stAny").classList.toggle("on", !T.some(p => p[1] === ST.color)); $("#stAny").value = ST.color.toLowerCase();
  const L = liveryOf({livery: Object.assign({color: ST.color, mark: "band"}, ST.color2 ? {color2: ST.color2} : {})}), type = baseline().fleet.find(x => x.t === (ST.t || "A320")) || baseline().fleet[0];
  $("#stPlane").innerHTML = liverySideView(type, 520, {livery: L, name: ST.name.trim() || "My Airline"});
  const go = $("#stGo"); go.setAttribute("style", paintVars(L)); go.disabled = !ST.home; go.textContent = ST.home ? `Start ${ST.name.trim() || "My Airline"}` : "Pick a home to start";
  const s = ST.sum, many = (n, one) => `${fmt(n)} ${one}${n === 1 ? "" : "s"}`;
  const cap = !ST.home ? [`Where is home?`, !demandSettled ? "Bringing up the city lights…" : cityLights().length ? "Pick a light. The brighter it is, the more people fly from there." : "The passenger figures did not load. Type a city to start there, with no routes yet."]
    : [cityName(ST.home), !ST.offer.length ? (demandSettled ? "There are no passenger figures here, so no routes to suggest. You can start with none." : "Working out where people want to go…") : s.routes ? `${many(s.routes, "route")} and ${fmt(s.deps)} flights a day, on ${many(s.air, ST.t)}` : "No routes yet. Pick a light to fly there."];
  const capHTML = `<b>${esc(cap[0])}</b><span>${esc(cap[1])}</span>${ST.note ? `<em>${esc(ST.note)}</em>` : ""}`, box = $("#stCap"); if(box.innerHTML !== capHTML) box.innerHTML = capHTML;
  $("#stView").innerHTML = ST.home ? `<button type="button" class="btn sm" data-stagain="1">Move home</button>` : `<span class="seg" role="group" aria-label="Where to look">${START_VIEWS.map((v, i) => `<button type="button" data-stview="${i}" aria-pressed="${i === ST.view}">${v[0]}</button>`).join("")}</span>`;
  const held = document.activeElement && document.activeElement.dataset.stpick;
  $("#stRoutes").innerHTML = `<b>First routes</b>` + (ST.offer.length ? `<div class="st-list">${ST.offer.map(x => `<label><input type="checkbox" data-stpick="${esc(x.d)}"${ST.picks.has(x.d) ? " checked" : ""}><span>${esc(cityName(x.d))}</span><b>${esc(x.d)}</b><i>${x.n} a day</i></label>`).join("")}</div>`
    : `<p>${ST.home ? "Add your own on the Network tab once you have started." : "Pick a home, and the routes that should earn most from there are listed here."}</p>`);
  if(held){ const c = f.querySelector(`[data-stpick="${held}"]`); if(c) c.focus(); }
}
function wireStart(){
  const f = $("#stForm"), c = $("#stMap"), home = $("#stHome"); if(!f) return;
  f.onsubmit = e => { e.preventDefault(); startOwn(); };
  $("#stName").oninput = e => { ST.name = e.target.value.slice(0, 40); paintStartForm(); };
  $("#stAny").oninput = e => { ST.color = e.target.value.toUpperCase(); if(ST.color2 === ST.color) ST.color2 = ""; paintStartForm(); paintStart(); };
  f.onchange = e => { if(e.target.dataset.stpick) startToggle(e.target.dataset.stpick); };
  f.onclick = e => {
    const b = e.target.closest("button"); if(!b) return; const D = b.dataset;
    if(D.stcol){ ST.color = D.stcol; if(ST.color2 === ST.color) ST.color2 = ""; }
    else if(D.stcol2 !== undefined) ST.color2 = D.stcol2 === ST.color ? "" : D.stcol2;
    else if(D.stview) ST.view = +D.stview;
    else if(D.stagain){ Object.assign(ST, {home: "", offer: [], picks: new Map(), box: null, sum: null, note: "", hover: ""}); home.value = ""; home.focus(); }
    else return;
    paintStartForm(); paintStart();
  };
  attachAirportAC(home, code => { home.value = `${cityName(code)} (${code})`; startHome(code); });
  home.addEventListener("focus", () => { if(ST.home) home.select(); });
  home.addEventListener("blur", () => setTimeout(() => { if(ST && ST.home) home.value = `${cityName(ST.home)} (${ST.home})`; }, 200));      // the box says where home is, whatever was half typed
  const at = e => { const r = c.getBoundingClientRect(); return startLight(e.clientX - r.left, e.clientY - r.top, e.pointerType === "touch" ? 30 : 20); };
  c.onpointermove = e => { const h = e.pointerType === "touch" ? "" : at(e); if(h !== ST.hover){ ST.hover = h; c.style.cursor = h ? "pointer" : ""; paintStart(); } };
  c.onpointerleave = () => { if(ST && ST.hover){ ST.hover = ""; paintStart(); } };
  c.onclick = e => { const h = at(e); if(!h) return; if(ST.home) startToggle(h); else { home.value = `${cityName(h)} (${h})`; startHome(h); } };
  paintStartForm(); paintStart();
}
/* The passenger figures landed while the form was open. */
function startFigures(){ if(!ST || !welcomeOpen) return; if(ST.home && !ST.offer.length) startHome(ST.home); else { paintStartForm(); paintStart(); } }

/* ----- the map ----- */
function startFrame(c){
  const w = c.clientWidth || 700, h = c.clientHeight || 380, tall = w < 520, v = START_VIEWS[ST.view], a = ST.box || [...merc(v[1], v[4]), ...merc(v[3], v[2])];
  // room for the words at the top, the buttons at the bottom and names at the sides
  const m = ST.box ? {x: tall ? 44 : 84, t: tall ? 92 : 88, b: 48} : {x: 8, t: tall ? 70 : 40, b: 10};
  const k = Math.min(ST.box ? 34 : 60, (w - 2*m.x)/Math.max(.01, a[2] - a[0]), (h - m.t - m.b)/Math.max(.01, a[3] - a[1]));
  return {w, h, k, x: (a[0] + a[2])/2 - w/2/k, y: (a[1] + a[3])/2 - (m.t + (h - m.t - m.b)/2)/k};
}
const startXY = (F, m) => [(m[0] + 360*Math.round((F.x + F.w/2/F.k - m[0])/360) - F.x)*F.k, (m[1] - F.y)*F.k];
/* The nearest light to a point. A bright one is easier to hit than its neighbours. */
function startLight(x, y, reach){
  const F = ST.F; if(!F) return ""; let best = "", least = 0;
  for(const [c, v] of cityLights()){ if(c === ST.home) continue; const [X, Y] = startXY(F, netAt(c)), d = Math.hypot(X - x, Y - y); if(d > reach) continue; const s = d - 14*v - (ST.picks.has(c) || ST.offer.some(o => o.d === c) ? 8 : 0); if(!best || s < least){ best = c; least = s; } }
  return best;
}
/* Land, night and lights, kept until the view changes. */
function startGround(F, dpr){
  const sig = [F.w, F.h, F.k, F.x, F.y, dpr, cityLights().length].join(); if(ST.ground && ST.groundOf === sig && ST.geo === netGeo) return ST.ground;
  const c = el("canvas"); paintLand(F, dpr, false, c); const g = c.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = "rgba(8,14,38,.76)"; g.fillRect(0, 0, F.w, F.h);
  const S = netGlow(), big = Math.min(2.4, Math.max(.7, Math.pow(F.k/11, .45))); g.globalCompositeOperation = "lighter";
  for(const [a, v] of cityLights()){ const [x, y] = startXY(F, netAt(a)); if(x < -40 || y < -40 || x > F.w + 40 || y > F.h + 40) continue; const r = (2.4 + 17*v)*big; g.globalAlpha = Math.min(1, .4 + v); g.drawImage(S, x - r, y - r, 2*r, 2*r); }
  Object.assign(ST, {ground: c, groundOf: sig, geo: netGeo}); return c;
}
let startRaf = 0;
function paintStart(){
  const c = $("#stMap"); if(!c || !ST || !c.clientWidth) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1), F = ST.F = startFrame(c), g = netSize(c, F, dpr), base = startGround(F, dpr);
  g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(base, 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.lineCap = g.lineJoin = "round"; g.textBaseline = "middle"; g.textAlign = "center";
  const tone = liveryTones(ST.color).dark, still = matchMedia("(prefers-reduced-motion: reduce)").matches, now = performance.now(); let moving = false;
  for(const d of ST.picks.keys()){
    const u = still ? 1 : Math.min(1, (now - ST.born.get(d))/650), end = 1 - Math.pow(1 - u, 3); if(u < 1) moving = true;
    g.beginPath(); for(let i = 0; i <= 40; i++){ const p = gcPoint(ST.home, d, end*i/40); g[i ? "lineTo" : "moveTo"](...startXY(F, merc(p.lon, p.lat))); }
    g.strokeStyle = "rgba(255,255,255,.26)"; g.lineWidth = 5; g.stroke(); g.strokeStyle = tone; g.lineWidth = 2.4; g.stroke();
  }
  // the places, then their names, home first and nothing on top of anything else
  const put = [], dot = (a, r, fill, ring) => { const [x, y] = startXY(F, netAt(a)); g.beginPath(); g.arc(x, y, r, 0, 7); if(fill){ g.fillStyle = fill; g.fill(); } g.strokeStyle = ring; g.lineWidth = 1.6; g.stroke(); };
  const name = (a, size, ink, must) => { const [x, y] = startXY(F, netAt(a)), s = cityName(a); if(x < 0 || y < 0 || x > F.w || y > F.h || (!must && put.some(q => q[4] === s))) return;
    g.font = `600 ${size}px "Barlow Condensed",sans-serif`; const w = g.measureText(s).width/2 + 3, r = size*.95, spots = [[0, -r], [0, r], [w + 7, 0], [-w - 7, 0]].map(([p, q]) => [x + p, y + q]).filter(([X]) => X - w > 2 && X + w < F.w - 2);
    const to = spots.find(([X, Y]) => !put.some(q => Math.abs(q[0] - X) < q[2] + w && Math.abs(q[1] - Y) < q[3] + size*.5)) || (must && spots[0]); if(!to) return;
    put.push([to[0], to[1], w, size*.5, s]); g.lineWidth = 3.5; g.strokeStyle = "rgba(8,14,30,.85)"; g.strokeText(s, ...to); g.fillStyle = ink; g.fillText(s, ...to); };
  if(ST.home){
    for(const o of ST.offer) dot(o.d, ST.picks.has(o.d) ? 4 : 3.4, ST.picks.has(o.d) ? tone : "", ST.picks.has(o.d) ? "#fff" : "rgba(255,255,255,.75)");
    dot(ST.home, 6.5, tone, "#fff"); name(ST.home, 18, "#fff", true);
    if(ST.hover){ dot(ST.hover, 7, "", "#fff"); name(ST.hover, 16, "#fff", true); }
    for(const o of ST.offer) if(ST.picks.has(o.d) && o.d !== ST.hover) name(o.d, 14, "#fff"); for(const o of ST.offer) if(!ST.picks.has(o.d) && o.d !== ST.hover) name(o.d, 13, "rgba(255,255,255,.72)");
  } else {
    if(ST.hover){ dot(ST.hover, 8, "", "#fff"); name(ST.hover, 18, "#fff", true); }
    let n = 0; for(const [a] of cityLights().slice().reverse()){ if(n > (F.w < 520 ? 9 : 16)) break; const [x, y] = startXY(F, netAt(a)); if(a === ST.hover || x < 10 || y < 74 || x > F.w - 10 || y > F.h - 46) continue; const had = put.length; name(a, 13, "rgba(255,255,255,.82)"); if(put.length > had) n++; }
  }
  cancelAnimationFrame(startRaf); if(moving) startRaf = requestAnimationFrame(paintStart);
}
window.addEventListener("resize", () => { if(ST && welcomeOpen) paintStart(); });
