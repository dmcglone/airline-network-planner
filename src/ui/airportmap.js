/* ================= AIRPORT MAP =================
   The Map tab, close up: one airport as it is built, with the day's aircraft on
   it. src/airport.js says what is where; this draws it and takes the taps.

   It is one canvas. The ground and the buildings only change with the view, so
   each is drawn once and kept; aircraft, shadows and light are drawn every frame.
   Distances are metres, x east and y south, and `cam.z` is pixels to a metre. */

let APV = null;            // the airport being shown, or null for the route map
const AP_ZOOM = [0.035, 7], AP_CALM = matchMedia("(prefers-reduced-motion: reduce)");
/* Where the ground between runways is bare for most of the year: [south, north, west, east]. */
const AP_DRY = [[24, 42.5, -121.2, -102], [32, 39.5, -122.6, -117], [22, 32, -115, -101], [-31, -4, -82, -68.5], [27, 30, -19, -13], [35.5, 41.8, -6, -0.2], [36.5, 40.5, 28, 45]];
const AP_LIGHT = [[-1, [50, 60, 94]], [-0.2, [52, 62, 98]], [-0.09, [84, 84, 122]], [0, [186, 152, 154]], [0.1, [243, 210, 186]], [0.24, [253, 236, 212]], [0.45, [255, 253, 248]], [1, [255, 255, 252]]];
const apInk = (c, a) => `rgba(${c},${a})`;

function openAirport(code, fn){
  if(!AP[code]) return;
  const was = APV ? APV.speed : LIVE.speed;
  APV = {ap: code, Y: null, cam: null, goal: null, follow: false, gate: null, speed: was, raf: 0, last: 0};
  mapSel = null; mapMkt = null; LIVE.sel = fn || null;
  // A taxi is over in a second at the route map's speed.
  if(LIVE.speed > 30 && LIVE.left === null){ LIVE.speed = 30; $("#liveSpeed").value = "30"; }
  if(tab !== "map") goTab("map"); else drawMap();
  wantLayout(code).then(Y => guard(() => { if(!APV || APV.ap !== code) return; APV.Y = Y; fitAirport(); if(APV.enter && APV.cam){ APV.goal = Object.assign({}, APV.cam); APV.cam.z = AP_ZOOM[0]*1.3; } drawMap(); if(fn) followFlight(); }));
}
/* Back to the network. `out` is a zoom out, which ends above the country round
   the airport; anything else goes back to the view you left. */
function closeAirport(out){
  if(!APV) return; cancelAnimationFrame(APV.raf);
  if(LIVE.speed === 30 && APV.speed > 30 && LIVE.left === null){ LIVE.speed = APV.speed; $("#liveSpeed").value = String(APV.speed); }
  const ap = APV.ap; APV = null; LIVE.sel = null; climbFrom(ap, out === true); drawMap(); requestAnimationFrame(() => { restyle(); drawPlanes(); });
}
/* What the tab shows for the map it is on. */
function paintMapMode(){
  const on = !!APV; $("#pane-map").classList.toggle("ap-on", on);
  document.querySelectorAll("[data-mapmode]").forEach(b => b.setAttribute("aria-pressed", String((b.dataset.mapmode === "airport") === on)));
  $("#mapTitle").textContent = on ? AP[APV.ap][0] : "Route map";
  if(!on) return;
  $("#osmBy").hidden = !APV.Y || !!APV.Y.drawn;
  const s = $("#apPick"), served = Object.keys(M.apStats).filter(c => !STA.includes(c)).sort(), opt = c => `<option value="${c}">${c} ${esc(cityName(c))}</option>`;
  s.innerHTML = `<optgroup label="Your bases">${STA.map(opt).join("")}</optgroup>` + (served.length ? `<optgroup label="Where you fly">${served.map(opt).join("")}</optgroup>` : "")
    + (STA.includes(APV.ap) || served.includes(APV.ap) ? "" : `<optgroup label="Looking at">${opt(APV.ap)}</optgroup>`);
  s.value = APV.ap; $("#mapCount").textContent = `${APV.ap} · ${cityOf(APV.ap)}`;
}

/* ----- the view ----- */
const apSize = () => { const c = $("#apMap"); return [c.clientWidth || 800, c.clientHeight || 560]; };
function boxOf(pts, pad){ let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for(const [x, y] of pts){ a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a - pad, b - pad, c + pad, d + pad]; }
function lookAt([a, b, c, d], most){ const [w, h] = apSize(); return {x: (a + c)/2, y: (b + d)/2, z: Math.max(AP_ZOOM[0], Math.min(most || 2.4, w/(c - a), h/(d - b)))}; }
/* Your gates to begin with, or the terminals; the whole airport on request. */
function fitAirport(whole){
  const Y = APV && APV.Y; if(!Y) return; let pts = [];
  if(!whole){ const g = gatesAt(APV.ap); if(g && g.size){ const all = [...g.values()], by = all.filter(x => !x.away); pts = (by.length ? by : all).map(x => Y.st[x.i]).flatMap(s => [[s.x, s.y], [s.x - s.ux*50, s.y - s.uy*50]]); }
    else { const near = Y.st.filter(s => s.kind !== 2); pts = near.length ? near.map(s => [s.x, s.y]) : Y.tm.flatMap(t => t.r[0]); } }
  if(!pts.length) pts = Y.rw.flatMap(r => r.p).concat(Y.tm.flatMap(t => t.r[0]));
  let to = lookAt(boxOf(pts, whole ? 260 : 75));
  // A long terminal in one view is a row of specks, so begin on its middle instead.
  const near = apSize()[0] < 560 ? 0.6 : 0.72;
  if(!whole && to.z < near){ const mid = k => { const v = pts.map(p => p[k]).sort((a, b) => a - b); return v[v.length >> 1]; }, at = pts.reduce((a, p) => Math.hypot(p[0] - mid(0), p[1] - mid(1)) < Math.hypot(a[0] - mid(0), a[1] - mid(1)) ? p : a); to = {x: at[0], y: at[1], z: near}; }
  if(APV.cam && whole) APV.goal = to; else { APV.cam = to; APV.goal = null; } APV.follow = false;
}
function zoomAirport(k, px, py){
  const c = APV && APV.cam; if(!c) return; const [w, h] = apSize(), fx = (px === undefined ? 0 : px - w/2), fy = (py === undefined ? 0 : py - h/2);
  const z = Math.max(AP_ZOOM[0], Math.min(AP_ZOOM[1], c.z*k)); APV.climb = k < 1 && c.z <= AP_ZOOM[0]*1.01 ? (APV.climb || 0) - Math.log(k) : 0; c.x += fx/c.z - fx/z; c.y += fy/c.z - fy/z; c.z = z; APV.goal = null; if(px !== undefined) APV.follow = false;
}
/* The flight to show for an aircraft: the one that brought it, until the next is
   nearer than twelve hours. Any further off and the card would mean yesterday's. */
const flightOf = v => ["final", "land", "in"].includes(v.q.st) || (v.q.st === "gate" && v.p.s > -9e4 && v.p.e - v.t > 720 - v.p.b.blkMin) ? v.p.a : v.p.b;
const selStop = X => LIVE.sel === null ? null : X.stops.find(p => p.w && (p.b.fn === LIVE.sel || p.a.fn === LIVE.sel)) || null;
function followFlight(){ APV.follow = true; APV.gate = null; if(APV.cam && APV.cam.z < 2.2) APV.goal = {z: 2.6}; }

/* ----- surfaces ----- */
const AP_TILE = {};
function apTile(name, size, per, draw){                      // a repeating texture, `per` pixels to a metre
  if(!AP_TILE[name]){ const c = el("canvas"); c.width = c.height = size; draw(c.getContext("2d"), relRandom(size + name.length)); AP_TILE[name] = {c, per}; }
  return AP_TILE[name];
}
function apFill(g, t){ const p = g.createPattern(t.c, "repeat"); p.setTransform(new DOMMatrix([1/t.per, 0, 0, 1/t.per, 0, 0])); return p; }
const apGrass = dry => apTile(dry ? "dry" : "grass", 256, 1.2, (g, r) => { g.fillStyle = dry ? "#A89B7C" : "#74845C"; g.fillRect(0, 0, 256, 256);
  for(let i = 0; i < 1500; i++){ g.fillStyle = r() < 0.5 ? apInk(dry ? "92,78,54" : "52,68,40", 0.11) : apInk(dry ? "214,200,166" : "160,172,116", 0.11); const s = 1 + r()*4; g.fillRect(r()*256, r()*256, s*2.4, s*0.8); } });
const apConcrete = () => apTile("concrete", 256, 4, (g, r) => { g.fillStyle = "#B7B8B1"; g.fillRect(0, 0, 256, 256);
  for(let x = 0; x < 8; x++) for(let y = 0; y < 8; y++){ const v = r(); g.fillStyle = v < 0.5 ? apInk("70,72,66", v*0.08) : apInk("255,255,250", (v - 0.5)*0.1); g.fillRect(x*32, y*32, 32, 32); }
  g.strokeStyle = "rgba(78,80,74,.2)"; g.lineWidth = 1; g.beginPath(); for(let i = 0; i < 8; i++){ g.moveTo(i*32 + 0.5, 0); g.lineTo(i*32 + 0.5, 256); g.moveTo(0, i*32 + 0.5); g.lineTo(256, i*32 + 0.5); } g.stroke(); });
const apRoof = () => apTile("roof", 256, 5, (g, r) => { g.fillStyle = "#D6D9DA"; g.fillRect(0, 0, 256, 256); g.fillStyle = "rgba(90,104,114,.1)"; for(let i = 0; i < 256; i += 16) g.fillRect(0, i, 256, 1);
  for(let i = 0; i < 7; i++){ const x = 10 + r()*190, y = 10 + r()*200, w = 14 + r()*22, h = 10 + r()*14; g.fillStyle = "rgba(60,72,82,.28)"; g.fillRect(x - 3, y + 3, w, h); g.fillStyle = "#AEB5B9"; g.fillRect(x, y, w, h); g.fillStyle = "rgba(255,255,255,.35)"; g.fillRect(x, y, w, 2); } });
function apPath(lines, shut){ const p = new Path2D(); for(const l of lines){ l.forEach((q, i) => i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1])); if(shut) p.closePath(); } return p; }
function apPaths(Y){
  if(Y.paths) return Y.paths;
  const big = Math.max(...Y.rw.map(r => r.w));
  // Outlines go one way round and holes the other, so two that overlap add up.
  const way = (r, hole) => { let a = 0; for(let i = 0; i + 1 < r.length; i++) a += r[i][0]*r[i+1][1] - r[i+1][0]*r[i][1]; return (a > 0) === hole ? r.slice().reverse() : r; }, areas = L => L.flatMap(p => p.map((r, i) => way(r, i > 0)));
  // Concrete under a stand whose apron nobody drew.
  const paved = p => Y.ap.some(a => insideRing(p, a[0])), pads = Y.st.filter(s => !paved([s.x - s.ux*18, s.y - s.uy*18])).map(s => [[s.x - s.ux*62, s.y - s.uy*62], [s.x + s.ux*9, s.y + s.uy*9]]);
  return Y.paths = {pads: apPath(pads), tw: apPath(Y.tw), ap: apPath(areas(Y.ap), true), tm: apPath(areas(Y.tm.map(t => t.r)), true), hg: apPath(areas(Y.hg.map(r => [r])), true), jb: apPath(Y.jb), bd: apPath(Y.bd, true),
    st: apPath(Y.st.filter(s => s.kind).map(s => s.p)), rw: Y.rw.map(r => apPath([r.p])), wide: big >= 40 ? 22 : big >= 28 ? 16 : 10};
}
function insideRing(p, r){ let hit = false; for(let i = 0; i + 1 < r.length; i++){ const a = r[i], b = r[i+1]; if((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0])*(p[1] - a[1])/(b[1] - a[1]) + a[0]) hit = !hit; } return hit; }
const apDry = ap => { const [, , la, lo] = AP[ap]; return AP_DRY.some(([s, n, w, e]) => la >= s && la <= n && lo >= w && lo <= e); };

function paintGround(g, Y, z){
  const P = apPaths(Y), dry = apDry(Y.code), near = z > 0.22, soil = dry ? "#A3967A" : "#75845E";
  g.lineJoin = "round"; g.lineCap = "round";
  if(Y.bd.length){ g.fillStyle = dry ? "#8F8874" : "#7C8478"; g.fillRect(-2e4, -2e4, 4e4, 4e4); g.fillStyle = near ? apFill(g, apGrass(dry)) : soil; g.fill(P.bd); }
  else { g.fillStyle = near ? apFill(g, apGrass(dry)) : soil; g.fillRect(-2e4, -2e4, 4e4, 4e4); }
  g.strokeStyle = "#898B89"; g.lineWidth = P.wide + 9; g.globalAlpha = 0.55; g.stroke(P.tw); g.globalAlpha = 1;
  g.strokeStyle = "#7B7D7E"; g.lineWidth = P.wide; g.stroke(P.tw);
  g.lineCap = "butt"; g.fillStyle = g.strokeStyle = z > 0.5 ? apFill(g, apConcrete()) : "#B4B5AE"; g.fill(P.ap); g.lineWidth = 48; g.stroke(P.pads);
  Y.rw.forEach((r, i) => { g.strokeStyle = r.paved ? "#6E7071" : dry ? "#BBAA83" : "#8A9468"; g.lineWidth = r.w + (r.paved ? 14 : 0); g.stroke(P.rw[i]); });
  Y.rw.forEach((r, i) => { if(!r.paved) return; g.strokeStyle = "#53565A"; g.lineWidth = r.w; g.stroke(P.rw[i]); });
  if(z > 0.3){ g.lineCap = "round"; g.strokeStyle = "#D8B23A"; g.lineWidth = Math.max(0.45, 0.9/z); g.globalAlpha = 0.9; g.stroke(P.tw); if(z > 0.7){ g.lineWidth = Math.max(0.3, 0.8/z); g.stroke(P.st); } g.globalAlpha = 1; }
  if(z > 0.12) for(const r of Y.rw) if(r.paved) runwayPaint(g, r, z);
  if(z > 0.9){ const rnd = relRandom(11); g.fillStyle = "rgba(50,48,44,.13)";                 // oil on the stands
    for(const s of Y.st) if(s.kind !== 2) for(let i = 0; i < 5; i++){ const f = -8 - rnd()*24, o = (rnd() - 0.5)*13; g.beginPath(); g.ellipse(s.x + s.ux*f - s.uy*o, s.y + s.uy*f + s.ux*o, 0.8 + rnd()*2.6, 0.6 + rnd()*1.5, rnd()*3, 0, 7); g.fill(); } }
}
function runwayPaint(g, r, z){
  const a = r.p[0], names = r.ref.split("/"), half = r.w/2; g.save(); g.translate(a[0], a[1]); g.rotate(r.h); g.fillStyle = "#ECECE4"; g.strokeStyle = "#ECECE4"; g.lineCap = "butt";
  const thin = Math.max(0.9, 0.8/z);
  if(r.w > 28){ g.fillRect(0, -half + 0.6, r.len, thin); g.fillRect(0, half - 0.6 - thin, r.len, thin); }
  g.lineWidth = thin; g.setLineDash([36, 24]); g.beginPath(); g.moveTo(90, 0); g.lineTo(r.len - 90, 0); g.stroke(); g.setLineDash([]);
  for(const end of [0, 1]){ g.save(); if(end){ g.translate(r.len, 0); g.rotate(Math.PI); }
    const bars = r.w > 40 ? 6 : r.w > 28 ? 4 : 3; for(let i = 0; i < bars; i++) for(const s of [1, -1]) g.fillRect(6, s > 0 ? 1.6 + i*(half - 3)/bars : -1.6 - i*(half - 3)/bars - 1.7, 30, 1.7);
    if(r.len > 1200) for(const s of [1, -1]) g.fillRect(310, s > 0 ? 3.5 : -9.5, 45, 6);
    const rub = g.createLinearGradient(230, 0, 800, 0); rub.addColorStop(0, "rgba(14,14,16,0)"); rub.addColorStop(0.25, "rgba(14,14,16,.42)"); rub.addColorStop(1, "rgba(14,14,16,0)"); g.fillStyle = rub;
    if(r.len > 1500){ g.fillRect(230, -6.5, 570, 4); g.fillRect(230, 2.5, 570, 4); }
    // the number painted here is the one an aircraft landing at this end is pointing at
    const h = r.h + (end ? Math.PI : 0), brg = mod(Math.atan2(Math.cos(h), -Math.sin(h))*180/Math.PI, 360), gap = n => { const d = Math.abs(parseInt(n, 10)*10 - brg); return Math.min(d, 360 - d); };
    const name = names.filter(n => parseInt(n, 10)).sort((x, y) => gap(x) - gap(y))[0];
    if(name && gap(name) < 60 && z > 0.3){ const m = /^(\d+)([A-Z]?)/.exec(name) || []; g.translate(m[2] ? 82 : 62, 0); g.rotate(Math.PI/2); g.fillStyle = "#ECECE4"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = `600 ${r.w > 28 ? 22 : 13}px "Barlow Condensed",sans-serif`;
      g.fillText(m[1] || "", 0, 0); if(m[2]) g.fillText(m[2], 0, 23); }
    g.restore(); g.fillStyle = "#ECECE4"; }
  g.restore();
}
function paintBuildings(g, Y, z){
  const P = apPaths(Y); g.lineJoin = "round"; g.lineCap = "butt";
  if(z > 0.5){ g.strokeStyle = "#76838C"; g.lineWidth = 3.4; g.stroke(P.jb); g.strokeStyle = "#C3CACE"; g.lineWidth = 2.5; g.stroke(P.jb);
    if(z > 1.2){ g.strokeStyle = "rgba(118,131,140,.75)"; g.lineWidth = 2.5; g.setLineDash([0.35, 6]); g.stroke(P.jb); g.setLineDash([]); } }
  g.fillStyle = "#B9BDBC"; g.fill(P.hg); g.strokeStyle = "#7F898F"; g.lineWidth = Math.max(0.6, 1/z); g.stroke(P.hg);
  g.fillStyle = z > 0.6 ? apFill(g, apRoof()) : "#D3D7D8"; g.fill(P.tm);
  if(z > 0.4){ g.save(); g.clip(P.tm); g.strokeStyle = "rgba(255,255,255,.6)"; g.lineWidth = 5; g.stroke(P.tm); g.restore(); }
  g.strokeStyle = "#4F6B7E"; g.lineWidth = Math.max(1.3, 1.2/z); g.stroke(P.tm);
  for(let i = 0; i < Y.tr.length; i += 2){ const x = Y.tr[i]/2, y = Y.tr[i+1]/2; g.fillStyle = "#4F6B7E"; g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); g.fillStyle = "#DDE4E8"; g.beginPath(); g.arc(x, y, 4.6, 0, 7); g.fill(); }
}

/* ----- an aircraft from above -----
   Metres, nose along +x, the middle of the aircraft at 0. The paint follows the
   type's layout the way the side view does: where the tail's colour meets the
   body along the crown, and how far forward it reaches down the sides. */
function topPaint(d, t){
  const lv = liveryFor(t), P = lv.parts || {}, k = lv.scheme || "classic", two = lv.color2, m = 0.0254, s = d.side, solid = k === "solid";
  let cut = null;
  if(s){ const fin = s.D*(s.rear ? 1.55 : s.regional ? 1.9 : 1.5)/23, tf = s.L - s.D*(s.rear ? 0.45 : 0.5) - 25.4*fin + s.D*0.2, x = s.rear ? s.Ln + s.cab*0.84 : s.L*0.57;
    const c = {sweep: [tf - 0.32*s.D, 1.4], dipped: [tf, 1.5], split: [x, 0.37], retro: [tf - 0.3*s.D, 0.9], ribbon: [tf - 0.2*s.D, 1.2], keel: null, solid: null, fade: null}[k];
    cut = c === null ? null : (c || [tf, 0.32]); if(cut) cut = [d.L/2 - cut[0]*m, cut[1]*s.D*m]; }
  const body = P.body || (solid ? lv.color : "#FFFFFF");
  return {body, tail: P.tail || lv.color, main: k === "classic" || k === "billboard" ? P.tail || lv.color : lv.color, engines: P.engines || (solid && two ? two : lv.color), tips: P.winglets || two || lv.color,
    trim: two && ["billboard", "sweep", "dipped", "split", "ribbon"].includes(k) ? two : null, fade: k === "fade" ? lv.color : null, stab: solid || P.body ? body : "#D3D8DB", cut};
}
function topShape(d){
  if(d.shape) return d.shape;
  const {n, r, rj, half, tip, wing: W, tail: H, ex, ey, el: el0, ew} = topParts(d), flip = s => ([x, y]) => [x, s*y], wing = s => W.map(flip(s)), tail = s => H.map(flip(s));
  const body = new Path2D(); body.moveTo(n, 0); body.bezierCurveTo(n - 0.4, r*0.75, n - 2.4, r, n - 5, r); body.lineTo(-n + d.L*0.27, r); body.bezierCurveTo(-n + d.L*0.13, r*0.95, -n + 2, r*0.4, -n, 0.3);
  body.lineTo(-n, -0.3); body.bezierCurveTo(-n + 2, -r*0.4, -n + d.L*0.13, -r*0.95, -n + d.L*0.27, -r); body.lineTo(n - 5, -r); body.bezierCurveTo(n - 2.4, -r, n - 0.4, -r*0.75, n, 0); body.closePath();
  const wings = apPath([wing(1), wing(-1)], true), tails = apPath([tail(1), tail(-1)], true), eng = new Path2D(), lip = new Path2D(), flap = new Path2D();
  for(const s of [1, -1]){ eng.roundRect(ex - el0 + 1.6, s*ey - ew/2, el0, ew, 0.8); lip.rect(ex + 0.8, s*ey - ew/2 + 0.1, 0.8, ew - 0.2); const w = wing(s); flap.moveTo(w[4][0] + 1.7, w[4][1]); flap.lineTo(w[3][0] + 1.4, w[3][1]); flap.lineTo(w[2][0] + 0.7, w[2][1]*0.96); }
  const all = new Path2D(); all.addPath(body); all.addPath(wings); all.addPath(tails); all.addPath(eng);
  const glass = new Path2D("M0 0"); [[-1.5, -0.42], [-2.5, -0.64], [-3, -0.5], [-2.3, 0], [-3, 0.5], [-2.5, 0.64], [-1.5, 0.42], [-1.2, 0]].forEach(([x, y], i) => i ? glass.lineTo(n + x, r*y) : glass.moveTo(n + x, r*y)); glass.closePath();
  return d.shape = {n, r, rj, body, wings, tails, eng, lip, flap, all, glass, tip, half};
}
function paintPlane(g, d, q, C, z){
  const S = topShape(d), {n, r} = S; g.save(); g.translate(q.x, q.y); g.rotate(q.h);
  const line = Math.max(0.16, 0.7/z), engines = () => { g.fillStyle = C.engines; g.fill(S.eng); if(z > 0.9){ g.fillStyle = "#C9CED1"; g.fill(S.lip); } };
  if(!S.rj) engines();
  g.fillStyle = "#CBD1D5"; g.fill(S.wings); g.strokeStyle = "rgba(48,60,70,.55)"; g.lineWidth = line; g.stroke(S.wings);
  if(z > 0.9){ g.strokeStyle = "rgba(70,82,92,.5)"; g.lineWidth = 0.22; g.stroke(S.flap); }
  if(!S.rj){ g.fillStyle = C.tips; for(const s of [1, -1]) g.fillRect(S.tip - 1.6, s > 0 ? S.half - 0.9 : -S.half, 1.8, 0.9); g.fillStyle = C.stab; g.fill(S.tails); g.stroke(S.tails); } else engines();
  g.fillStyle = C.body; g.fill(S.body);
  g.save(); g.clip(S.body);
  if(C.cut){ const [x, reach] = C.cut, edge = off => { g.beginPath(); g.moveTo(x + off + reach, -r - 0.1); g.quadraticCurveTo(x + off + reach*0.15, -r*0.5, x + off, 0); g.quadraticCurveTo(x + off + reach*0.15, r*0.5, x + off + reach, r + 0.1); };
    g.fillStyle = C.main; edge(0); g.lineTo(-n - 1, r + 0.1); g.lineTo(-n - 1, -r - 0.1); g.closePath(); g.fill(); if(C.trim){ g.strokeStyle = C.trim; g.lineWidth = 0.55; edge(0.35); g.stroke(); } }
  if(C.fade){ const f = g.createLinearGradient(n - d.L*0.42, 0, n - d.L*0.86, 0); f.addColorStop(0, C.fade + "00"); f.addColorStop(1, C.fade); g.fillStyle = f; g.fillRect(-n, -r, d.L, 2*r); }
  if(z > 0.5){ g.fillStyle = "rgba(255,255,255,.3)"; g.fillRect(-n, -r*0.42, d.L, r*0.36); g.fillStyle = "rgba(16,26,36,.17)"; g.fillRect(-n, r*0.5, d.L, r*0.5); g.fillRect(-n, -r, d.L, r*0.16); }
  g.restore(); g.strokeStyle = "rgba(48,60,70,.6)"; g.lineWidth = line; g.stroke(S.body);
  if(z > 0.7){ g.fillStyle = "#1C2730"; g.fill(S.glass); }
  if(S.rj){ g.fillStyle = C.stab; g.fill(S.tails); g.stroke(S.tails); }
  g.fillStyle = C.tail; g.fillRect(-n - 0.3, -0.27, d.L*0.16, 0.54); g.fillStyle = "rgba(0,0,0,.25)"; g.fillRect(-n - 0.3, 0.08, d.L*0.16, 0.19);
  g.restore();
}
/* One vehicle from above, its front along +x. Where each one is comes from ramp.js. */
function paintRig(g, v, sun, z){
  const {k, l, w} = v, a = l/2, b = w/2, c = Math.cos(v.h), e = Math.sin(v.h), fine = z > 2.2, box = (x, y, m, n, f) => { g.fillStyle = f; g.fillRect(x, y, m, n); }, round = (x, y, m, n, q, f) => { g.fillStyle = f; g.beginPath(); g.roundRect(x, y, m, n, q); g.fill(); };
  g.save(); g.translate(v.x, v.y); g.rotate(v.h); g.globalAlpha = v.a; const tall = k === "food" || k === "steps" ? 1.9 : k === "tug" || k === "belt" ? 0.8 : 1.3;
  round(-a + (sun[0]*c + sun[1]*e)*tall, -b + (-sun[0]*e + sun[1]*c)*tall, l, w, 0.3, "rgba(16,22,34,.26)");
  const cab = (x, m, f) => { round(x, -b, m, w, 0.45, f); box(x + m*0.52, -b + 0.22, m*0.27, w - 0.44, "#1F2B34"); box(x + m*0.1, -b + 0.3, m*0.3, w - 0.6, "rgba(255,255,255,.22)"); };
  if(k === "food"){ cab(a - 2.1, 2.1, "#2F6E9E"); round(-a, -b, l - 2.3, w, 0.2, "#F1F3F3"); box(-a, -b, l - 2.3, 0.35, "rgba(255,255,255,.7)"); box(-a, b - 0.4, l - 2.3, 0.4, "rgba(40,56,70,.16)"); box(a - 2.6, -b + 0.4, 1.3, w - 0.8, "#C9D0D3"); if(fine) for(let x = -a + 1; x < a - 2.6; x += 1) box(x, -b, 0.1, w, "rgba(60,76,88,.2)"); }
  else if(k === "fuel"){ box(-a, -b + 0.15, l - 1, w - 0.3, "#59636A"); round(-a, -b, l - 2.5, w, 0.9, "#F2F3F1"); box(-a + 0.5, -0.32, l - 3.5, 0.64, "#C6CDD0"); if(fine) for(const x of [0.25, 0.5, 0.75]) round(-a + (l - 2.5)*x - 0.35, -0.35, 0.7, 0.7, 0.35, "#8E989D"); cab(a - 2.2, 2.2, "#B23A32"); }
  else if(k === "belt"){ round(-a, -b, l*0.8, w, 0.3, "#E0B43A"); box(-a + l*0.42, -b + 0.12, 1.1, 0.62, "#3A3322"); box(-a, -b + w*0.4, l, w*0.52, "#3B4044"); if(fine) for(let x = -a + 0.4; x < a; x += 0.75) box(x, -b + w*0.4, 0.12, w*0.52, "#6B7277"); }
  else if(k === "steps"){ cab(a - 4, 1.9, "#5C7E97"); box(-a, -b, l - 1.6, w, "#DCE1E3"); for(let x = -a + 0.3; x < a - 1.8; x += fine ? 0.5 : 1) box(x, -b + 0.25, fine ? 0.16 : 0.4, w - 0.5, "#8D989E"); box(a - 1.7, -b, 1.7, w, "#C3CBCF"); box(-a, -b, l, 0.2, "#5C7E97"); box(-a, b - 0.2, l, 0.2, "#5C7E97"); }
  else if(k === "cart"){ box(a, -0.09, CART.hitch, 0.18, "#30383D"); round(-a, -b, l, w, 0.15, "#8C9AA4"); box(-a + 0.15, -b + 0.15, l - 0.3, w*0.4, "rgba(255,255,255,.28)"); if(fine) box(-0.05, -b, 0.1, w, "rgba(30,42,52,.4)"); }
  else if(k === "tug"){ round(-a, -b, l, w, 0.3, "#D96B2B"); round(-a + 0.5, -b + 0.25, l*0.36, w - 0.5, 0.2, "#33291F"); box(a - 0.5, -b + 0.2, 0.3, w - 0.4, "rgba(255,255,255,.4)"); }
  else { if(v.bar) box(a - 0.2, -0.14, CART.bar + 3.4, 0.28, "#E8C23C"); round(-a, -b, l, w, 0.5, "#E4E8EA"); round(-a + 0.4, -b + 0.3, l*0.34, w - 0.6, 0.25, "#24313A"); box(a - 1.3, -b + 0.3, 1, w - 0.6, "#D96B2B"); }
  g.restore();
}

/* ----- a frame ----- */
function apLight(up){ let i = 1; while(AP_LIGHT[i][0] < up) i++; const [a, A] = AP_LIGHT[i-1], [b, B] = AP_LIGHT[i], t = (up - a)/(b - a); return A.map((v, j) => v + (B[j] - v)*t); }
const apGlow = () => apTile("glow", 64, 1, g => { const f = g.createRadialGradient(32, 32, 0, 32, 32, 32); f.addColorStop(0, "rgba(158,134,94,.95)"); f.addColorStop(0.45, "rgba(150,128,88,.42)"); f.addColorStop(1, "rgba(150,128,88,0)"); g.clearRect(0, 0, 64, 64); g.fillStyle = f; g.fillRect(0, 0, 64, 64); }).c;
/* The clock between ticks, so a replay moves every frame. */
const smoothClock = () => LIVE.clock === null || !LIVE.speed ? liveClock() : mod(LIVE.clock + Math.min(LIVE.dt*1.5, (performance.now() - (LIVE.at || performance.now()))/1000)*LIVE.speed/60, 1440);

function airportFrame(t){
  if(!APV || tab !== "map" || GS){ if(APV) APV.raf = 0; return; }
  APV.raf = requestAnimationFrame(airportFrame);
  const dt = Math.min(100, t - (APV.last || t)), idle = LIVE.speed <= 1 || AP_CALM.matches;
  if(idle && !APV.goal && !APV.drag && t - APV.last < 240 && !APV.dirty) return;
  APV.last = t; APV.dirty = false; try { paintAirport(dt || 16); } catch(e){ cancelAnimationFrame(APV.raf); APV.raf = 0; throw e; }
}
function wakeAirport(){ if(!APV) return; APV.dirty = true; if(!APV.raf && tab === "map") APV.raf = requestAnimationFrame(airportFrame); }

function paintAirport(dt){
  const c = $("#apMap"), Y = APV.Y; if(!c || !Y || !APV.cam) return;
  const [w, h] = apSize(), dpr = Math.min(2, window.devicePixelRatio || 1), cw = Math.round(w*dpr), ch = Math.round(h*dpr); if(!w || !h) return;
  if(c.width !== cw || c.height !== ch){ c.width = cw; c.height = ch; }
  const D = mapDay(), X = airportDay(APV.ap, D), now = smoothClock(), all = X ? onField(X, now) : [], sel = X && selStop(X), me = sel && all.find(v => v.p === sel), cam = APV.cam;
  // following an aircraft, or gliding somewhere
  const k = AP_CALM.matches ? 1 : 1 - Math.exp(-dt/190), G = APV.goal;
  if(me && APV.follow){ cam.x += (me.q.x - cam.x)*k; cam.y += (me.q.y - cam.y)*k; }
  if(G){ cam.z *= Math.pow(G.z/cam.z, k); if(G.x !== undefined){ cam.x += (G.x - cam.x)*k; cam.y += (G.y - cam.y)*k; } if(Math.abs(cam.z/G.z - 1) < 0.004 && (G.x === undefined || Math.hypot(G.x - cam.x, G.y - cam.y) < 0.5)) APV.goal = null; }
  const z = cam.z, view = g => g.setTransform(z*dpr, 0, 0, z*dpr, cw/2 - cam.x*z*dpr, ch/2 - cam.y*z*dpr), vx = w/2/z + 60, vy = h/2/z + 60, seen = q => Math.abs(q.x - cam.x) < vx && Math.abs(q.y - cam.y) < vy;
  // the parts that only change with the view
  const key = [cam.x.toFixed(2), cam.y.toFixed(2), z.toFixed(4), cw, ch, Y.code, !!Y.failed].join();
  if(APV.key !== key){ APV.key = key;
    for(const [n, f] of [["land", paintGround], ["build", paintBuildings]]){ const o = APV[n] || (APV[n] = el("canvas")); if(o.width !== cw || o.height !== ch){ o.width = cw; o.height = ch; } const g = o.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cw, ch); view(g); f(g, Y, z); } }
  const sun = sunAt(APV.ap, now), storm = !!(D && D.storm && D.storm.at === APV.ap && dayClock(D, now) >= D.shut && dayClock(D, now) < D.open), P = apPaths(Y);
  const lit = Math.max(0, sun.up), long = lit > 0 ? Math.min(3, 1/Math.tan(Math.max(0.3, Math.asin(Math.min(1, lit))))) : 0.4, flat = Math.hypot(sun.x, sun.y) || 1, sh = [-sun.x/flat*long, -sun.y/flat*long], dark = storm ? 0.08 : lit > 0 ? 0.12 + 0.24*Math.min(1, lit*3) : 0.16;
  let amb = apLight(sun.up); if(storm) amb = amb.map(v => v*0.62); const night = Math.max(0, Math.min(1, (186 - (amb[0] + amb[1] + amb[2])/3)/100));
  const g = c.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; g.drawImage(APV.land, 0, 0); view(g);
  // shadows of the buildings, then everything that moves
  if(z > 0.2){ g.save(); g.fillStyle = g.strokeStyle = `rgba(16,22,34,${dark})`; g.translate(sh[0]*10, sh[1]*10); g.fill(P.tm); g.fill(P.hg); g.translate(-sh[0]*5, -sh[1]*5); if(z > 0.5){ g.lineWidth = 3; g.stroke(P.jb); } g.restore(); }
  const vis = all.filter(v => seen(v.q)), C = {}, paint = p => C[p.a.t] || (C[p.a.t] = topPaint(p.d, p.a.t)), shade = v => { const a = 3.4 + v.q.z; g.save(); g.translate(v.q.x + sh[0]*a, v.q.y + sh[1]*a); g.rotate(v.q.h); g.fillStyle = `rgba(16,22,34,${dark*(v.q.z ? 0.6 : 1.1)})`; g.fill(topShape(v.p.d).all); g.restore(); };
  if(z > 0.3) for(const v of vis) if(!v.q.z) shade(v);
  const crew = z > 0.8 ? all.filter(v => Math.abs(v.q.x - cam.x) < vx + 40 && Math.abs(v.q.y - cam.y) < vy + 40).flatMap(v => crewAt(X, v.p, v.t)).filter(seen) : []; for(const v of crew) paintRig(g, v, sh, z);
  for(const v of vis) if(!v.q.z) paintPlane(g, v.p.d, v.q, paint(v.p), z);
  g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(APV.build, 0, 0); view(g);
  for(const v of vis) if(v.q.z){ shade(v); paintPlane(g, v.p.d, v.q, paint(v.p), z); }
  // light: the sky's colour over everything, and floodlights on the stands after dark
  if(night > 0 || amb[2] < 246){
    const L = APV.light || (APV.light = el("canvas")), lw = Math.ceil(w/3), lh = Math.ceil(h/3); if(L.width !== lw || L.height !== lh){ L.width = lw; L.height = lh; }
    const m = L.getContext("2d"); m.globalCompositeOperation = "source-over"; m.globalAlpha = 1; m.fillStyle = `rgb(${amb.map(Math.round)})`; m.fillRect(0, 0, lw, lh);
    if(night > 0){ m.globalCompositeOperation = "lighter"; const glow = apGlow(), r = Math.max(2, 44*z/3); for(const s of Y.st){ if(s.kind === 2 || !seen(s)) continue; m.globalAlpha = night*(X && X.used.has(s.i) ? 1 : 0.55); m.drawImage(glow, (s.x - s.ux*10 - cam.x)*z/3 + lw/2 - r, (s.y - s.uy*10 - cam.y)*z/3 + lh/2 - r, 2*r, 2*r); } }
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "multiply"; g.imageSmoothingEnabled = true; g.drawImage(L, 0, 0, cw, ch); g.globalCompositeOperation = "source-over"; view(g);
  }
  if(night > 0.04) paintLights(g, Y, P, vis, crew, night, z);
  if(storm) paintRain(g, w, h, dpr, view);
  paintLabels(g, Y, X, vis, me, z, dpr, w, h, cam, D);
  if(sel && me && LIVE.sel === sel.a.fn && me.q.st === "gate" && me.t > sel.dock + 0.6 && flightOf(me) === sel.b && sel.a !== sel.b){ LIVE.sel = sel.b.fn; drawMapSide(); }
}
function paintLights(g, Y, P, vis, crew, night, z){
  g.save(); g.globalAlpha = night; g.lineCap = "round";
  const dots = (path, c, w, gap) => { g.strokeStyle = c; g.lineWidth = Math.max(w, 1.3/z); g.setLineDash([0.01, gap]); g.stroke(path); };
  if(z > 0.25) dots(P.tw, "rgba(96,226,150,.85)", 0.8, 18);
  for(const r of Y.rw){ if(!r.paved) continue; g.save(); g.translate(r.p[0][0], r.p[0][1]); g.rotate(r.h); const e = new Path2D(); for(const s of [1, -1]){ e.moveTo(0, s*(r.w/2 + 1)); e.lineTo(r.len, s*(r.w/2 + 1)); } dots(e, "rgba(255,238,196,.95)", 1.3, 60);
    g.setLineDash([]); for(const [x, c] of [[-1, "rgba(80,240,130,.95)"], [r.len + 1, "rgba(80,240,130,.95)"]]){ g.strokeStyle = c; g.setLineDash([0.01, 5]); g.lineWidth = Math.max(1.2, 1.4/z); g.beginPath(); g.moveTo(x, -r.w/2); g.lineTo(x, r.w/2); g.stroke(); } g.restore(); }
  if(z > 0.35){ g.lineCap = "butt"; g.strokeStyle = "rgba(255,222,150,.9)"; g.lineWidth = Math.max(0.9, 1.1/z); g.setLineDash([3, 2.2]); g.stroke(P.tm); }
  g.setLineDash([]);
  const dot = (x, y, r, c) => { g.fillStyle = c + ",.22)"; g.beginPath(); g.arc(x, y, r*3.2, 0, 7); g.fill(); g.fillStyle = c + ",1)"; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  if(z > 1.6) for(const v of crew) if(v.k !== "cart"){ g.save(); g.translate(v.x, v.y); g.rotate(v.h); g.globalAlpha = night*v.a; for(const y of [1, -1]) dot(v.l/2, y*(v.w/2 - 0.3), 0.16, "rgba(255,240,205"); g.restore(); }
  for(const {p, q, t} of vis){ const S = topShape(p.d), lamp = Math.max(0.42, 0.9/z); g.save(); g.translate(q.x, q.y); g.rotate(q.h);
    if(q.st !== "gate" && q.st !== "push"){ const f = g.createRadialGradient(S.n, 0, 0, S.n + 14, 0, 26); f.addColorStop(0, "rgba(255,248,220,.42)"); f.addColorStop(1, "rgba(255,248,220,0)"); g.fillStyle = f; g.beginPath(); g.moveTo(S.n - 1, 0); g.lineTo(S.n + 38, -11); g.lineTo(S.n + 38, 11); g.fill(); }
    dot(S.tip, S.half, lamp, "rgba(60,230,120"); dot(S.tip, -S.half, lamp, "rgba(255,70,60");
    if(z > 1 && (q.st !== "gate" || t - p.dock < 30 || p.e - t < 35)){ g.fillStyle = "rgba(255,226,160,.85)"; for(let x = S.n - 7; x > -S.n + p.d.L*0.32; x -= 1.5){ g.fillRect(x, S.r - 0.35, 0.7, 0.4); g.fillRect(x, -S.r - 0.05, 0.7, 0.4); } }
    g.restore(); }
  g.restore();
}
function paintRain(g, w, h, dpr, view){
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.strokeStyle = "rgba(208,222,236,.34)"; g.lineWidth = 1; g.beginPath(); const rnd = relRandom(AP_CALM.matches ? 5 : (performance.now()/60) | 0);
  for(let i = 0; i < w*h/5200; i++){ const x = rnd()*w, y = rnd()*h; g.moveTo(x, y); g.lineTo(x - 4, y + 13); } g.stroke(); view(g);
}
/* Words and signs, in screen pixels, over the light so they read at night. The
   airline's own gates first, and nothing on top of anything else. */
function paintLabels(g, Y, X, vis, me, z, dpr, w, h, cam, D){
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.textAlign = "center"; g.textBaseline = "middle"; const put = [], sx = x => (x - cam.x)*z + w/2, sy = y => (y - cam.y)*z + h/2;
  const free = (x, y, a, b) => { if(x + a < 0 || y + b < 0 || x - a > w || y - b > h) return false; for(const q of put) if(Math.abs(q[0] - x) < q[2] + a && Math.abs(q[1] - y) < q[3] + b) return false; put.push([x, y, a, b]); return true; };
  const pill = (t, x, y, bg, ink, size) => { g.font = `600 ${size}px "Barlow Condensed",sans-serif`; const a = g.measureText(t).width/2 + 4, b = size/2 + 2.5; if(!free(x, y, a, b)) return false;
    g.fillStyle = bg; g.beginPath(); g.roundRect(x - a, y - b, 2*a, 2*b, 3); g.fill(); g.fillStyle = ink; g.fillText(t, x, y + 0.5); return true; };
  if(me){ const r = me.p.d.L*0.62*z; g.strokeStyle = "#FFD24A"; g.lineWidth = 2; g.setLineDash([6, 5]); g.beginPath(); g.arc(sx(me.q.x), sy(me.q.y), Math.max(9, r), 0, 7); g.stroke(); g.setLineDash([]); }
  if(D) for(const v of vis){ const late = v.q.st === "final" || v.q.st === "land" || v.q.st === "in" ? v.p.lateIn : v.q.st === "gate" && v.t < v.p.e - 45 ? 0 : v.p.late; if(late >= REL_LATE) pill("+" + durHM(late), sx(v.q.x), sy(v.q.y) - Math.max(11, v.p.d.S*0.34*z), late >= 60 ? "#A3201A" : "#C8452F", "#FFFFFF", 11.5); }
  const T = liveryTones(liveryOf(state).color), mine = X ? X.used : new Set(), names = new Set(X ? [...X.gates.values()].map(q => q.name) : []), sign = s => [sx(s.x + s.ux*7), sy(s.y + s.uy*7)];
  APV.signs = [];
  if(X && z > 0.42) for(const [label, q] of X.gates){ const s = Y.st[q.i], [x, y] = sign(s); if(pill(q.name, x, y, T.light, T.lightInk, z > 1.4 ? 13 : 11)) APV.signs.push([x, y, s.i]); void label; }
  if(APV.gate !== null && Y.st[APV.gate]){ const s = Y.st[APV.gate], [x, y] = sign(s), q = put.find(q => q[0] === x && q[1] === y), a = q ? Math.max(16, q[2] + 5) : 16; g.strokeStyle = "#FFD24A"; g.lineWidth = 2; g.beginPath(); g.roundRect(x - a, y - 11, 2*a, 22, 5); g.stroke(); }
  if(z > 0.3){ g.font = `600 ${z > 1 ? 15 : 13}px "Barlow Condensed",sans-serif`; for(const t of nameOnce(Y)){ const c = t.mid || (t.mid = roofMid(t.r[0])), x = sx(c[0]), y = sy(c[1]), a = g.measureText(t.name).width/2 + 3; if(!free(x, y, a, 9)) continue; g.lineWidth = 3.5; g.lineJoin = "round"; g.strokeStyle = "rgba(255,255,255,.85)"; g.strokeText(t.name, x, y); g.fillStyle = "#24333F"; g.fillText(t.name, x, y); } }
  if(z > 0.95) for(const s of Y.st){ if(mine.has(s.i) || !s.name || names.has(s.name) || s.kind === 0) continue; const [x, y] = sign(s); if(pill(s.name, x, y, "rgba(30,40,50,.6)", "#F2F4F5", 10.5)) APV.signs.push([x, y, s.i]); }
}
/* A terminal mapped in parts carries its name on each: say it once, on the largest. */
function nameOnce(Y){
  if(!Y.called){ const size = t => { const [a, b, c, d] = boxOf(t.r[0], 0); return (c - a)*(d - b); }, m = new Map(); for(const t of Y.tm) if(t.name && !(m.has(t.name) && size(m.get(t.name)) >= size(t))) m.set(t.name, t); Y.called = [...m.values()]; }
  return Y.called;
}
/* A point on the roof to put the name: the middle of its longest run across. */
function roofMid(r){
  const [a, b, c, d] = boxOf(r, 0); let best = [(a + c)/2, (b + d)/2], most = 0;
  for(let i = 1; i < 8; i++){ const y = b + (d - b)*i/8, x = []; for(let j = 0; j + 1 < r.length; j++){ const p = r[j], q = r[j+1]; if((p[1] > y) !== (q[1] > y)) x.push(p[0] + (q[0] - p[0])*(y - p[1])/(q[1] - p[1])); } x.sort((m, n) => m - n);
    for(let j = 0; j + 1 < x.length; j += 2) if(x[j+1] - x[j] > most){ most = x[j+1] - x[j]; best = [(x[j] + x[j+1])/2, y]; } }
  return best;
}

/* ----- the panel beside it ----- */
const apSay = {final: "landing", land: "landing", in: "taxiing in", gate: "at the gate", push: "pushing back", out: "taxiing out", roll: "taking off", up: "taking off"};
function drawAirportMap(){
  const {ap, Y} = APV;
  // A plain layout has as many gates as the schedule needed when it was drawn.
  if(Y && Y.drawn && !Y.failed && (M.gateCount[ap] || 0) > Y.st.length) wantLayout(ap).then(Z => guard(() => { if(APV && APV.ap === ap && APV.Y !== Z){ APV.Y = Z; fitAirport(); drawMap(); } }));
  paintMapMode(); drawAirportSide(); drawPlanes(); wakeAirport();
}
function drawAirportSide(){
  const box = $("#mapside"), ap = APV.ap, Y = APV.Y, A = AP[ap]; APV.sideAt = null;
  if(!Y){ box.innerHTML = `<h3><span class="code">${ap}</span></h3><p class="note">Loading the airport…</p>`; return; }
  const X = airportDay(ap, mapDay());
  if(APV.gate !== null){ drawGateSide(box, X); return; }
  if(LIVE.sel !== null && drawFlightSide()) return;
  const uses = M.gateCount[ap] || 0, away = X ? [...X.gates.values()].filter(g => g.away).length : 0, none = X ? X.gates.size : 0, real = Y.st.filter(s => s.kind === 3 || s.kind === 1).length, row = (k, v) => `<div class="mkt"><span>${k}</span><span class="m">${v}</span></div>`;
  const say = [];
  if(Y.failed) say.push("This airport's map did not load, so a plain one is standing in. Open it again to retry.");
  else if(Y.drawn) say.push(RAW.layoutsUrl ? "Nobody has mapped this airport, so this is a plain layout with the gates you use." : "This copy of the planner carries the real layouts of the bases it ships with. Anywhere else is a plain one.");
  else if(!real) say.push("Its gates are not mapped, so aircraft are placed on the apron.");
  if(uses && away) say.push(`${fmt(away)} of your gates ${away === 1 ? "is a stand" : "are stands"} away from the terminal, because the airport runs out of gates that fit.`);
  if(uses > none) say.push(`${fmt(uses - none)} more would not fit anywhere, so ${uses - none === 1 ? "its aircraft is" : "their aircraft are"} not shown.`);
  box.innerHTML = `<h3><span class="code">${ap}</span> ${STA.includes(ap) ? `<span class="chip hub">${ROLE_LABEL[ROLE[ap]]}</span>` : ""}</h3><p class="note" style="margin:0 0 6px">${esc(A[0])}<br>${esc(cityOf(ap))}</p>`
    + (uses ? row("Gates you use", fmt(uses)) : `<p class="note">You don't fly here yet.</p>`) + (Y.drawn || !real ? "" : row("Gates here", fmt(real)))
    + say.map(s => `<p class="note" style="margin:9px 0 0">${s}</p>`).join("")
    + (uses ? `<div class="k ap-k">Next to move</div><div id="apNext"></div><button class="btn sm" id="goBoard" style="margin-top:12px">Open airport board</button>` : "");
  const b = $("#goBoard"); if(b) b.onclick = () => { boardAp = ap; $("#bAp").value = ap + " — " + AP[ap][0]; goTab("board"); };
  tickAirport();
}
/* One gate's day. */
function drawGateSide(box, X){
  const s = APV.Y.st[APV.gate], own = X && [...X.gates.values()].find(g => g.i === s.i), L = X ? X.stops.filter(p => p.st && p.st.i === s.i).sort((a, b) => mod(loc(APV.ap, a.s), 1440) - mod(loc(APV.ap, b.s), 1440)) : [], t = apTerm(APV.Y, s), clock = m => hhmm(loc(APV.ap, m));
  box.innerHTML = `<h3>${esc(own ? gateSaid(own.name) : "Gate " + (s.name || s.same || "without a number"))}</h3><p class="note" style="margin:0 0 8px">${t ? esc(t) + "<br>" : ""}${esc(cityOf(APV.ap))}</p>`
    + (L.length ? `<div class="k ap-k">Today, local time</div>` + L.map(p => `<button class="fl-leg" data-apgo="${p.b.fn}"><span class="mono">${p.s < -9e4 ? "" : clock(p.s)}–${clock(p.e)}</span><b>${esc(p.a.o)}, then ${esc(p.b.d)}</b><span class="dim">${esc(p.a.t)}</span></button>`).join("")
      : `<p class="note">${own ? "Nothing uses it today." : "Not one of your gates."}</p>`)
    + `<div class="fl-go" style="margin-top:12px">${L.length ? `<button class="btn sm primary" id="goGate">See the gate screen</button>` : ""}<button class="btn sm" id="clrSel">Back to the airport</button></div>`;
  if(L.length) $("#goGate").onclick = () => guard(() => openGate({ap: APV.ap, i: s.i}));
  $("#clrSel").onclick = () => { APV.gate = null; drawAirportSide(); wakeAirport(); };
}
function apTerm(Y, s){ let best = "", d = 70; for(const t of Y.tm) if(t.name) for(let i = 0, r = t.r[0]; i + 1 < r.length; i++){ const x = segGap([s.x, s.y], [s.x, s.y], r[i], r[i+1]); if(x < d){ d = x; best = t.name; } } return best; }
/* The figures that follow the clock. */
function tickAirport(){
  if(!APV) return; const now = liveClock(), t = loc(APV.ap, now); $("#liveClock").textContent = hhmm(Math.floor(mod(t, 1440))) + " at " + APV.ap;
  const D = mapDay(); if(D) tickStormStrip(now);
  const X = APV.Y && airportDay(APV.ap, D); if(!X || !X.stops.length){ $("#liveStat").textContent = ""; return; }
  const all = onField(X, now), at = all.filter(v => v.q.st === "gate").length;
  $("#liveStat").innerHTML = `<b>${fmt(at)}</b> at a gate · <b>${fmt(all.length - at)}</b> on the move`;
  const box = $("#apNext");
  if(box){ const W = D ? 1e9 : 1440, T = D ? dayClock(D, now) : now, soon = []; for(const p of X.stops){ if(!p.w) continue; if(p.s > -9e4) soon.push([D ? p.s - T : mod(p.s - T, W), p, 1]); soon.push([D ? p.e - T : mod(p.e - T, W), p, 0]); }
    const L = soon.filter(x => x[0] > 0).sort((x, y) => x[0] - y[0] || x[1].b.fn - y[1].b.fn).slice(0, 7), key = L.map(([, p, i]) => (i ? p.a.fn : p.b.fn) + "" + i).join();
    if(APV.sideAt !== key){ APV.sideAt = key; box.innerHTML = L.map(([, p, i]) => `<button class="fl-leg" data-apgo="${i ? p.a.fn : p.b.fn}"><span class="mono">${hhmm(loc(APV.ap, i ? p.s : p.e))}</span><b>${i ? "from" : "to"} ${esc(i ? p.a.o : p.b.d)}</b><span class="dim">${esc(gateSaid(p.gate, "gate"))}</span></button>`).join("") || `<p class="note">Nothing more today.</p>`; } }
  if(LIVE.sel !== null) tickFlightSide(now);
}

/* ----- hands ----- */
(function(){
  const c = $("#apMap"), wrap = $("#mapwrap"); if(!c) return;
  const tip = el("div", {class: "tip"}); tip.hidden = true; wrap.appendChild(tip);
  const at = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, down = new Map(); let moved = false, was = null;
  const pick = ([px, py]) => { if(!APV || !APV.Y || !APV.cam) return {}; const [w, h] = apSize(), {x, y, z} = APV.cam, mx = (px - w/2)/z + x, my = (py - h/2)/z + y, X = airportDay(APV.ap, mapDay()); let best = null, d0 = 1e9;
    if(X) for(const v of onField(X, smoothClock())){ const d = Math.hypot(v.q.x - mx, v.q.y - my); if(d < Math.max(v.p.d.L*0.5, 11/z) && d < d0){ d0 = d; best = v; } }
    const s = (APV.signs || []).find(q => Math.abs(q[0] - px) < 15 && Math.abs(q[1] - py) < 10); return s && d0 > 14/z ? {gate: s[2]} : best ? {plane: best} : s ? {gate: s[2]} : {}; };
  c.addEventListener("pointerdown", e => { down.set(e.pointerId, at(e)); moved = false; tip.hidden = true; if(APV) APV.drag = true; });
  c.addEventListener("pointermove", e => { if(!APV) return; const p = at(e);
    if(!down.has(e.pointerId)){ if(e.pointerType !== "mouse") return; const hit = pick(p), v = hit.plane; c.style.cursor = v || hit.gate !== undefined ? "pointer" : ""; tip.hidden = !v;
      if(v){ const f = flightOf(v), clock = m => hhmm(loc(APV.ap, m)), gate = v.q.st === "gate"; tip.innerHTML = `<b>${esc(flightNo(f.fn))}</b> · ${esc(f.t)}<br>`
          + (gate && v.p.s < -9e4 ? "" : gate || f === v.p.a ? `From ${esc(cityName(v.p.a.o))}, ${gate ? "in at" : "due at"} ${clock(v.p.s)}<br>` : "") + (gate || f === v.p.b ? `To ${esc(cityName(v.p.b.d))}, ${gate ? "out at" : "left at"} ${clock(v.p.e)}<br>` : "") + `${esc(gateSaid(v.p.gate))}${gate ? "" : ", " + apSay[v.q.st]}`; tip.style.left = Math.max(4, Math.min(wrap.clientWidth - 230, p[0] + 14)) + "px"; tip.style.top = Math.max(4, p[1] - 12) + "px"; }
      return; }
    if(e.pointerType === "mouse" && !e.buttons){ down.clear(); APV.drag = false; return; }
    const o = down.get(e.pointerId); if(!moved && Math.hypot(p[0] - o[0], p[1] - o[1]) < 5) return;
    if(!moved){ moved = true; for(const id of down.keys()) try { c.setPointerCapture(id); } catch(_){} c.classList.add("drag"); }
    APV.follow = false; APV.goal = null;
    if(down.size === 1 && APV.cam){ APV.cam.x -= (p[0] - o[0])/APV.cam.z; APV.cam.y -= (p[1] - o[1])/APV.cam.z; }
    down.set(e.pointerId, p);
    if(down.size === 2 && APV.cam){ const [a, b] = [...down.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0])/2, (a[1] + b[1])/2]; if(was){ zoomAirport(d/was[0], m[0], m[1]); if(APV.climb > 0.3){ down.clear(); was = null; c.classList.remove("drag"); guard(() => closeAirport(true)); return; } APV.cam.x -= (m[0] - was[1][0])/APV.cam.z; APV.cam.y -= (m[1] - was[1][1])/APV.cam.z; } was = [d, m]; }
    wakeAirport(); });
  const up = e => { down.delete(e.pointerId); was = null; if(!down.size){ c.classList.remove("drag"); if(APV) APV.drag = false; } };
  c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up); c.addEventListener("pointerleave", () => { tip.hidden = true; });
  c.addEventListener("click", e => guard(() => { if(moved){ moved = false; return; } if(!APV) return; const hit = pick(at(e));
    if(hit.plane){ LIVE.sel = flightOf(hit.plane).fn; followFlight(); } else if(hit.gate !== undefined){ APV.gate = hit.gate; LIVE.sel = null; } else { LIVE.sel = null; APV.gate = null; APV.follow = false; }
    drawAirportSide(); wakeAirport(); if((hit.plane || hit.gate !== undefined) && innerWidth <= 760) $("#mapside").scrollIntoView({behavior: "smooth", block: "nearest"}); }));
  c.addEventListener("wheel", e => { if(!APV || !APV.cam) return; e.preventDefault(); if(performance.now() < NET.hold) return; const [x, y] = at(e); zoomAirport(Math.pow(1.0016, -e.deltaY*(e.deltaMode === 1 ? 30 : 1)), x, y);
    if(APV.climb > 0.45) guard(() => closeAirport(true)); else wakeAirport(); }, {passive: false});
  $("#apGates").onclick = () => { fitAirport(); wakeAirport(); }; $("#apWhole").onclick = () => { fitAirport(true); wakeAirport(); };
  $("#apPick").onchange = e => guard(() => openAirport(e.target.value));
  attachAirportAC($("#apFind"), (code, input) => { input.value = ""; guard(() => openAirport(code)); });
  document.querySelectorAll("[data-mapmode]").forEach(b => b.onclick = () => guard(() => { if(b.dataset.mapmode === "network") closeAirport(); else if(!APV) openAirport(mapSel || $("#mStation").value || STA[0] || "ATL"); }));
  $("#mapside").addEventListener("click", e => { const b = e.target.closest("[data-apgo]"); if(!b || !APV) return; guard(() => { LIVE.sel = +b.dataset.apgo; followFlight(); drawAirportSide(); wakeAirport(); }); });
  if("ResizeObserver" in window) new ResizeObserver(wakeAirport).observe(c);
})();
