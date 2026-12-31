/* ================= THE NETWORK MAP'S PICTURE =================
   map.js holds the routes, the dots and everything you can tap, as SVG. This
   draws what is behind and in front of them, on two canvases:

     #netLand  sea, land, night and city lights, under the routes
     #netAir   aircraft, airport codes and the picked flight's path, over them

   It also moves the camera: zooming, and going down into an airport and back up.
   It reads the schedule and the clock and changes neither. */

const NET = {raf: 0, last: 0, dirty: true, view: "", land: null, dark: null, fly: null, hold: 0, push: 0, back: null, art: new Map(), artOf: "", labs: null, day: 0, lights: null, storm: null, on: null, moved: -1e9, rest: 0, sharpen: false};
const NET_W = [1.6, 260], NET_DIVE = 6;      // narrowest and widest view, in degrees; from here in, an airport under the pointer opens

const NET_SEA = "#35586F", NET_LAND = "#7B8960";
/* What the ground looks like from very high up: [lon, lat, half width, half height, colour, strength]. */
const NET_TINT = [[-112, 36, 13, 10, "#B79F74", .85], [-105, 27, 9, 8, "#B09A70", .7], [-102, 41, 9, 9, "#9C9468", .6], [-88, 34, 13, 8, "#5E7A4C", .55], [-122, 47, 6, 8, "#4C6B4A", .7],
  [-95, 55, 48, 8, "#4F6A50", .8], [-105, 70, 60, 9, "#A9AFA6", .9], [-150, 65, 16, 7, "#7E8A78", .7], [-42, 72, 22, 14, "#F0F4F5", 1], [-89, 16, 9, 6, "#4E7443", .7],
  [-62, -5, 17, 13, "#3F6B3D", .85], [-71, -22, 5, 14, "#B79B74", .85], [-68, -44, 8, 13, "#A89A74", .75], [-52, -14, 10, 9, "#7D8650", .5],
  [-4, 40, 7, 4, "#A99C6C", .7], [33, 39, 11, 4, "#AC9C70", .7], [20, 64, 18, 7, "#50694F", .75], [15, 68, 12, 5, "#98A29A", .6], [-19, 65, 6, 3, "#9AA29C", .8],
  [10, 23, 30, 8, "#C2A878", 1], [-6, 25, 14, 7, "#C2A878", .9], [46, 24, 13, 8, "#C2A878", 1], [60, 32, 12, 7, "#B19C70", .85], [65, 43, 20, 6, "#A89B70", .8], [88, 40, 22, 6, "#B5A27A", .85], [22, -3, 14, 8, "#3F6B3D", .85], [21, -24, 10, 7, "#A8946A", .7],
  [134, -25, 17, 8, "#B58F62", .95], [112, 2, 22, 9, "#416E42", .8], [77, 24, 9, 7, "#97905F", .6], [95, 61, 60, 7, "#54694F", .75], [100, 71, 60, 5, "#A3AAA2", .85]];

let netGeo = null;
/* An outline is kept as its points, fewer of them the further away it is seen from,
   and is made into a path when it is first drawn that way. The gaps are in degrees. */
const NET_GAP = [0, .02, .045, .1, .2, .4];
function netTrace(P, shut){                                    // p to fill, q to stroke: not along 180 degrees, where the data is cut in two
  const p = new Path2D(), q = new Path2D(); let last = null;
  for(const m of P){ const cut = last && Math.abs(m[0]) > 179.9 && Math.abs(last[0]) > 179.9; last ? p.lineTo(m[0], m[1]) : p.moveTo(m[0], m[1]); last && !cut ? q.lineTo(m[0], m[1]) : q.moveTo(m[0], m[1]); last = m; }
  if(shut) p.closePath(); return {p, q};
}
/* What of a ring is inside a box. It runs along the box's edge where the rest was. */
function netCrop(P, b){
  for(const [i, end, way] of [[0, b[0], 1], [0, b[2], -1], [1, b[1], 1], [1, b[3], -1]]){
    const out = []; let a = P[P.length-1], was = a && (a[i] - end)*way >= 0;
    for(const c of P){ const is = (c[i] - end)*way >= 0; if(is !== was){ const t = (end - a[i])/(c[i] - a[i]); out.push([a[0] + (c[0] - a[0])*t, a[1] + (c[1] - a[1])*t]); } if(is) out.push(c); a = c; was = is; }
    P = out;
  }
  return P;
}
/* A shape's path with points no closer than NET_GAP[lv]. A continent seen from close
   up is cropped first: nearly all of it is off the map, and it costs as much to draw. */
function netPath(s, lv, b){
  lv = Math.min(lv, s.top); const g = NET_GAP[lv];
  const P = s.pts[lv] || (s.pts[lv] = (last => s.pts[0].filter((m, i, l) => !i || i === l.length - 1 || Math.hypot(m[0] - last[0], m[1] - last[1]) >= g ? (last = m, true) : false))(null));
  if(s.shut && P.length > 600 && (s.b[0] < b[0] || s.b[2] > b[2] || s.b[1] < b[1] || s.b[3] > b[3])) return netTrace(netCrop(P, b), true);
  return s.at[lv] || (s.at[lv] = netTrace(P, s.shut));
}
/* Every outline, with the box it fits in. The ground's colours are one small
   picture: they are soft, so it can be stretched. */
function netShapes(light){                       // light: a small picture does not need the fine coast fetched
  if(!light) wantCoast();
  if(netGeo) return netGeo;
  const shape = shut => s => { const P = unpackLine(s).map(m => merc(m[0], m[1])), x = P.map(m => m[0]), y = P.map(m => m[1]), b = [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)], big = Math.max(b[2] - b[0], b[3] - b[1]); return {b, shut, pts: [P], at: [], top: NET_GAP.findLastIndex(d => big >= 3*d)}; };
  const c = el("canvas"), k = 3, x0 = -180, y0 = -170, g = c.getContext("2d"); c.width = 360*k; c.height = 260*k; g.fillStyle = NET_LAND; g.fillRect(0, 0, c.width, c.height);
  for(const o of [-360, 0, 360]) for(const [lon, lat, rx, ry, col, a] of NET_TINT){            // each a turn of the world either way too, so 180 degrees shows no seam
    if(lon + o + rx*1.5 < -180 || lon + o - rx*1.5 > 180) continue;
    const [x, y] = merc(lon, lat), q = Math.max(y - merc(lon, Math.min(83, lat + ry))[1], merc(lon, Math.max(-83, lat - ry))[1] - y), hex = v => col + Math.round(v*255).toString(16).padStart(2, "0");
    g.setTransform(rx*1.5*k, 0, 0, q*1.5*k, (x + o - x0)*k, (y - y0)*k); const f = g.createRadialGradient(0, 0, 0, 0, 0, 1); f.addColorStop(0, hex(a)); f.addColorStop(.45, hex(a*.75)); f.addColorStop(1, hex(0)); g.fillStyle = f; g.fillRect(-1, -1, 2, 2);
  }
  return netGeo = {land: GEO.land.map(shape(true)), lakes: GEO.lakes.map(shape(true)), isles: GEO.isles.map(shape(true)), border: GEO.border.map(shape(false)), state: GEO.state.map(shape(false)), tint: c, box: [x0, y0, 360, 260]};
}
/* How the map sits in its box: pixels to a unit, and the unit at the top left. */
function netFrame(){
  const s = $("#map"), w = s.clientWidth || 1000, h = s.clientHeight || 600, k = Math.min(w/VIEW.w, h/VIEW.h);
  return {w, h, k, x: VIEW.x + VIEW.w/2 - w/2/k, y: VIEW.y + VIEW.h/2 - h/2/k};
}
const netAt = c => { const A = AP[c], p = A.m || (A.m = merc(A[3], A[2])); return p; };

/* ----- the ground ----- */
function netSize(c, F, dpr){ const w = Math.round(F.w*dpr), h = Math.round(F.h*dpr); if(c.width !== w || c.height !== h){ c.width = w; c.height = h; } return c.getContext("2d"); }
/* The land is painted a sixth larger each way than the map, so a drag or a zoom
   can slide and stretch it. When it runs out on the way it is painted again in a
   hurry, with fewer points and no finer than the screen's plain pixels, and
   properly once you stop. `into` is a canvas of its own for a picture elsewhere. */
function landFrame(F){ const a = Math.round(F.w/6), b = Math.round(F.h/6); return {w: F.w + 2*a, h: F.h + 2*b, k: F.k, x: F.x - a/F.k, y: F.y - b/F.k}; }
function paintLand(F, dpr, quick, into){
  const c = into || NET.land || (NET.land = el("canvas")), g = netSize(c, F, dpr), G = netShapes(!!into), px = 1/F.k, m = 12*px, round = [-360, 0, 360];      // the world goes on past 180 degrees
  const seen = (L, slack) => { const p = new Path2D(), q = new Path2D(), least = Math.max(1.2, .8*slack)*px, lv = NET_GAP.findLastIndex(d => d*F.k < slack), M = 30*px;      // slack: how many pixels a line may stray
    for(const o of round) for(const s of L){ if(s.b[0] + o > F.x + F.w*px + m || s.b[2] + o < F.x - m || s.b[1] > F.y + F.h*px + m || s.b[3] < F.y - m || (s.b[2] - s.b[0] < least && s.b[3] - s.b[1] < least)) continue;
      const u = netPath(s, lv, [F.x - o - M, F.y - M, F.x - o + F.w*px + M, F.y + F.h*px + M]), at = new DOMMatrix([1, 0, 0, 1, o, 0]); p.addPath(u.p, at); q.addPath(u.q, at); }
    return {p, q}; };
  const fine = quick ? 3 : 1.3, land = seen(G.land, fine), wide = seen(G.land, quick ? 8 : 4), lakes = seen(G.lakes, fine), isles = seen(G.isles, fine), frame = () => g.setTransform(F.k*dpr, 0, 0, F.k*dpr, -F.x*F.k*dpr, -F.y*F.k*dpr);
  g.globalCompositeOperation = "source-over"; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); frame(); g.lineJoin = "round";
  // the ground first, with the lakes cut out of it, so its colours, its shaded edge and
  // the borders stop at the shore, then the sea in under it
  g.fillStyle = NET_LAND; g.fill(land.p); g.globalCompositeOperation = "destination-out"; g.fill(lakes.p); g.globalCompositeOperation = "source-over"; g.fill(isles.p); g.globalCompositeOperation = "source-atop"; for(const o of round) if(o - 180 < F.x + F.w*px && o + 180 > F.x) g.drawImage(G.tint, G.box[0] + o, ...G.box.slice(1));
  g.strokeStyle = "rgba(30,44,40,.22)"; g.lineWidth = 5*px; g.stroke(wide.q);
  g.strokeStyle = "rgba(255,255,250,.16)"; g.lineWidth = .8*px; g.stroke(seen(G.state, fine).q);
  g.strokeStyle = "rgba(255,255,250,.36)"; g.lineWidth = px; g.stroke(seen(G.border, fine).q);
  g.strokeStyle = "rgba(240,246,240,.3)"; g.lineWidth = 1.7*px; g.stroke(lakes.q); g.stroke(isles.q);      // half of it is over water and not drawn, nor is the edge two lakes share
  g.globalCompositeOperation = "destination-over";
  for(const [w, a] of [[6, .08], [12, .06], [20, .05]]){ g.strokeStyle = `rgba(150,196,206,${a})`; g.lineWidth = w*px; g.stroke(wide.q); }      // shallow water along the coast
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = NET_SEA; g.fillRect(0, 0, c.width, c.height); frame(); g.globalCompositeOperation = "source-over";
  g.strokeStyle = "rgba(240,246,240,.42)"; g.lineWidth = .9*px; g.stroke(land.q);
  if(!into) NET.on = Object.assign({dpr, quick}, F);
}
/* The painted land, put where the view is now. */
function layLand(g, F, dpr){
  const L = NET.on, z = L && F.k/L.k, e = .5/F.k, moving = performance.now() - NET.moved < 120, fits = L && z > .7 && z < 1.6 && L.x <= F.x + e && L.y <= F.y + e && L.x + L.w/L.k >= F.x + F.w/F.k - e && L.y + L.h/L.k >= F.y + F.h/F.k - e;
  if(!fits || (!moving && (L.quick || L.dpr !== dpr || Math.abs(z - 1) > 1e-6))) paintLand(landFrame(F), moving ? 1 : dpr, moving);
  const P = NET.on, r = F.k*dpr/(P.k*P.dpr), x = (P.x - F.x)*F.k*dpr, y = (P.y - F.y)*F.k*dpr, c = NET.land; g.setTransform(1, 0, 0, 1, 0, 0);
  if(r === 1) g.drawImage(c, Math.round(x), Math.round(y)); else { g.imageSmoothingQuality = "low"; g.drawImage(c, x, y, c.width*r, c.height*r); }
  if(moving && (P.quick || r !== 1)){ clearTimeout(NET.rest); NET.rest = setTimeout(() => { NET.sharpen = true; wakeNet(); }, 150); }
}
/* Night over it: worked out every eight pixels and stretched, which is what
   makes dusk soft. The sun is where airport.js has it. */
const netDark = up => Math.max(0, Math.min(1, (.05 - up)/.3));
function paintDark(g, F, now, dpr){
  const n = 8, w = Math.ceil(F.w/n) + 1, h = Math.ceil(F.h/n) + 1, c = NET.dark || (NET.dark = el("canvas")); if(c.width !== w || c.height !== h){ c.width = w; c.height = h; }
  const x = c.getContext("2d"), im = x.createImageData(w, h), d = im.data, r = Math.PI/180, cos = new Float32Array(w), sd = Math.sin(SUN_DEC*r), cd = Math.cos(SUN_DEC*r);
  for(let i = 0; i < w; i++) cos[i] = Math.cos((now/4 + F.x + i*n/F.k - 180)*r);
  for(let j = 0, o = 0; j < h; j++){
    const la = Math.atan(Math.sinh(-(F.y + j*n/F.k)*r)), a = Math.sin(la)*sd, b = Math.cos(la)*cd;
    for(let i = 0; i < w; i++, o += 4){ const t = netDark(a + b*cos[i]), u = Math.min(1, t*2.2); d[o] = 74 - 66*u; d[o+1] = 46 - 32*u; d[o+2] = 66 - 28*u; d[o+3] = 186*Math.pow(t, .8); }
  }
  x.putImageData(im, 0, 0); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.drawImage(c, -n/2, -n/2, w*n, h*n);
}
/* How brightly each city shines: the passengers its airport handles, measured
   where the demand data has them and by the gravity model's size where not. */
function cityLights(){
  const src = DOT || DEM; if(NET.lights && NET.lights.src === src) return NET.lights;
  const v = {}, add = (k, n) => { for(const c of [k.slice(0, 3), k.slice(3)]) v[c] = (v[c] || 0) + n; };
  if(DOT){ for(const k in DOT.rows) add(k, DOT.rows[k][0]); const R = DEM.intlPax && DEM.intlPax.rows; for(const k in R) if(!DOT.rows[k]) add(k, R[k][0]); }
  else for(const c in DEM.size) v[c] = DEM.size[c]*60;
  const top = Math.max(1, ...Object.values(v)), L = Object.entries(v).filter(([c]) => AP[c]).map(([c, n]) => [c, Math.pow(n/top, .4)]).filter(x => x[1] > .07).sort((a, b) => a[1] - b[1]);
  return NET.lights = Object.assign(L, {src});
}
const netGlow = () => apTile("city", 64, 1, g => { const f = g.createRadialGradient(32, 32, 0, 32, 32, 32); f.addColorStop(0, "rgba(255,232,184,1)"); f.addColorStop(.12, "rgba(255,206,130,.7)"); f.addColorStop(.4, "rgba(255,176,84,.18)"); f.addColorStop(1, "rgba(255,160,60,0)"); g.clearRect(0, 0, 64, 64); g.fillStyle = f; g.fillRect(0, 0, 64, 64); }).c;
function paintCities(g, F, now){
  const S = netGlow(), big = Math.min(3.2, Math.max(.75, Math.pow(F.k/13, .45))); g.globalCompositeOperation = "lighter";
  for(const [c, v] of cityLights()){
    const p = netAt(c), x = (p[0] - F.x)*F.k, y = (p[1] - F.y)*F.k; if(x < -40 || y < -40 || x > F.w + 40 || y > F.h + 40) continue;
    const t = netDark(sunAt(c, now).up); if(t < .12) continue; const r = (2 + 17*v)*big; g.globalAlpha = Math.min(1, t*1.3)*Math.min(1, .35 + v); g.drawImage(S, x - r, y - r, 2*r, 2*r);
  }
  g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
}

/* ----- an aircraft, small -----
   Under 26 pixels the real proportions are a smudge, so the drawing is the
   map's old silhouette with the livery's body and tail on it. Above that it is
   the airport map's own aircraft. Each is painted once a size and then stamped. */
const NET_TAIL = "M.058 .17L.052 .32L.17 .41L.17 .45L.028 .44L.012 .5L-.012 .5L-.028 .44L-.17 .45L-.17 .41L-.052 .32L-.058 .17Z";
const NET_BODY = "M0 -.5C.035 -.5 .062 -.46 .062 -.4L.062 .1L.052 .32L.012 .5L-.012 .5L-.052 .32L-.062 .1L-.062 -.4C-.062 -.46 -.035 -.5 0 -.5Z";
const NET_LATE = "#E8321C";
/* Throw the kept ones away when they would come out differently: a new size of
   aircraft, or paint. A livery that changes is a new object. */
function freshArt(dpr){
  const sig = [dpr, ...state.fleet.map(f => sideDims(f).L)].join();
  if(NET.artOf !== state.livery || NET.artAt !== sig || NET.art.size > 160){ NET.artOf = state.livery; NET.artAt = sig; NET.art.clear(); }
}
function planeArt(t, px, look, dpr){
  const key = t + px + look; let a = NET.art.get(key); if(a) return a;
  const d = dimsOf(t), C = topPaint(d, t), tail = px*1.1, s = Math.ceil((px*1.3 + tail)*dpr), c = el("canvas"); c.width = Math.ceil(px*1.3*dpr); c.height = s;
  const g = c.getContext("2d"); g.translate(c.width/2, px*.65*dpr);
  // the air behind it
  const f = g.createLinearGradient(0, px*.4*dpr, 0, (px*.4 + tail)*dpr); f.addColorStop(0, "rgba(255,255,255,.42)"); f.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = f; for(const e of [-1, 1]) g.fillRect((e*px*.07 - .45)*dpr, px*.3*dpr, .9*dpr, tail*dpr);
  if(px >= 26 && !look){ g.scale(dpr*px/d.L, dpr*px/d.L); paintPlane(g, d, {x: 0, y: 0, h: -Math.PI/2}, C, px/d.L); }
  else {
    const all = new Path2D(PLANE_TOP); g.scale(px*dpr, px*dpr); g.lineJoin = "round"; g.strokeStyle = look ? "rgba(255,255,255,.9)" : "rgba(20,32,42,.62)"; g.lineWidth = 1.5/px; g.stroke(all);
    g.fillStyle = look ? NET_LATE : "#E9EEF1"; g.fill(all);
    if(!look){ g.fillStyle = C.body; g.fill(new Path2D(NET_BODY)); g.fillStyle = C.tail; g.fill(new Path2D(NET_TAIL)); }
  }
  a = {c, w: c.width/dpr, h: c.height/dpr, y: px*.65}; NET.art.set(key, a); return a;
}

/* ----- codes beside the airports -----
   Yours first, then the busiest, and nothing on top of anything else. */
function netLabels(F){
  if(!$("#mLab").checked) return [];
  const st = M.apStats, busy = c => st[c] ? st[c].dep + st[c].arr : 0, codes = STA.concat(Object.keys(st).filter(c => !STA.includes(c)).sort((a, b) => busy(b) - busy(a))), most = VIEW.w < 22 ? 90 : VIEW.w < 46 ? 34 : 14, put = [], out = [];
  for(const c of new Set(mapSel ? [mapSel, ...codes] : codes)){
    if(!AP[c]) continue; if(out.length >= most) break; const p = netAt(c), x = (p[0] - F.x)*F.k, y = (p[1] - F.y)*F.k; if(x < 0 || y < 0 || x > F.w || y > F.h) continue;
    const own = STA.includes(c), size = own || c === mapSel ? 14 : 12, w = size*1.42, r = netDot(c) + 3;
    for(const [a, b] of [[r + w/2, 0], [-r - w/2, 0], [0, -r - size/2], [0, r + size/2]]){
      const X = x + a, Y = y + b; if(put.some(q => Math.abs(q[0] - X) < q[2] + w/2 && Math.abs(q[1] - Y) < q[3] + size/2)) continue;
      put.push([X, Y, w/2 + 2, size/2]); out.push([c, X, Y, size, own]); break;
    }
  }
  return out;
}
const netDot = c => { const s = M.apStats[c], v = s ? s.dep + s.arr : 0; return (STA.includes(c) ? 3.4 : 1.5) + Math.min(2.8, Math.sqrt(v)/6.5); };

/* ----- a frame ----- */
function paintNet(){
  const L = $("#netLand"), A = $("#netAir"); if(!L || !VIEW || APV) return;
  const F = netFrame(), dpr = Math.min(2, window.devicePixelRatio || 1), now = AP_CALM.matches ? liveClock() : smoothClock(), D = mapDay(); if(!F.w || !F.h || !(F.k > 0)) return;
  const view = [F.x.toFixed(4), F.y.toFixed(4), F.k.toFixed(4), F.w, F.h, dpr].join();
  if(NET.view && NET.view !== view) NET.moved = performance.now();
  // dusk crosses a phone's width in half an hour of the day, so it need not be redrawn every frame
  if(NET.view !== view || NET.sharpen || NET.lights !== cityLights() || Math.abs(now - NET.day) > .15){ const g = netSize(L, F, dpr); layLand(g, F, dpr); NET.sharpen = false; paintDark(g, F, now, dpr); paintCities(g, F, now); NET.day = now; }
  if(NET.view !== view || !NET.labs) NET.labs = netLabels(F);
  NET.view = view;
  const g = netSize(A, F, dpr); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, A.width, A.height); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  if(LIVE.on) paintFlights(g, F, now, D, dpr);
  g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
  for(const [c, x, y, size, own] of NET.labs){ g.font = `${own ? 700 : 600} ${size}px "Barlow Condensed",sans-serif`; g.lineWidth = 3.5; g.strokeStyle = "rgba(18,30,40,.78)"; g.strokeText(c, x, y + .5); g.fillStyle = own ? "#FFFFFF" : "#DCE6EC"; g.fillText(c, x, y + .5); }
  if(LIVE.on && NET.storm){ const S = NET.storm, x = (S.p[0] - F.x)*F.k, y = (S.p[1] - F.y)*F.k + 42*S.k; g.font = `700 14px "Barlow Condensed",sans-serif`; const w = g.measureText(S.say).width/2 + 7;
    g.fillStyle = S.shut ? "#A3201A" : "#3C5566"; g.beginPath(); g.roundRect(x - w, y - 10, 2*w, 20, 4); g.fill(); g.fillStyle = "#FFFFFF"; g.fillText(S.say, x, y + .5); }
}
/* The longest type's length in pixels: small over a whole network, where two
   hundred aircraft share the view, and larger as you come down. */
const netPlane = F => Math.max(F.w < 560 ? 9.5 : 13.5, Math.min(34, 3.5*Math.pow(F.k, .46)));
function paintFlights(g, F, now, D, dpr){
  const list = airborne(now, {st: $("#mStation").value, ty: $("#mType").value}), top = netPlane(F), len = {}; let most = 1;
  for(const f of state.fleet){ len[f.t] = sideDims(f).L; most = Math.max(most, len[f.t]); }
  const at = p => { const m = merc(p.lon, p.lat); return [(m[0] - F.x)*F.k, (m[1] - F.y)*F.k]; }, me = LIVE.sel === null ? null : M.flights.find(f => f.fn === LIVE.sel), up = me && list.find(a => a.f.fn === LIVE.sel);
  if(me){                                                       // its path: flown, and still to fly
    const line = (a, b, dash) => { g.beginPath(); for(let i = 0; i <= 40; i++){ const [x, y] = at(gcPoint(me.o, me.d, a + (b - a)*i/40)); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.setLineDash(dash); g.stroke(); g.setLineDash([]); }, fr = up ? up.fr : 0;
    g.lineCap = "round"; g.strokeStyle = "rgba(18,30,40,.5)"; g.lineWidth = 4.5; line(0, 1, []); g.strokeStyle = "#FFD24A"; g.lineWidth = 2.2; if(fr < 1) line(fr, 1, [2, 6]); if(fr > 0) line(0, fr, []);
  }
  if(D) list.sort((a, b) => a.late - b.late);                   // the latest on top
  freshArt(dpr);
  const all = []; for(const a of list){ const [x, y] = at(a.p); if(x < -40 || y < -40 || x > F.w + 40 || y > F.h + 40) continue; const [u, v] = at(a.q), px = Math.round(top*(len[a.f.t] || most)/most*(a === up ? 1.35 : 1)*2)/2; all.push([a, x, y, Math.atan2(v - y, u - x) + Math.PI/2, px]); }
  g.fillStyle = "rgba(12,20,28,.2)"; const shade = NET.shade || (NET.shade = new Path2D(PLANE_TOP));
  for(const [, x, y, h, px] of all){ g.save(); g.translate(x + px*.16, y + px*.24); g.rotate(h); g.scale(px, px); g.fill(shade); g.restore(); }
  const glow = netGlow(); g.globalCompositeOperation = "lighter";
  for(const [a, x, y, , px] of all){ const t = netDark(sunHeight(a.p.lat, a.p.lon, now)); if(t < .3) continue; g.globalAlpha = t*.5; const r = px*.8; g.drawImage(glow, x - r, y - r, 2*r, 2*r); }
  g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
  for(const [a, x, y, h, px] of all){ const late = D && a.late >= REL_LATE, s = planeArt(a.f.t, px, late ? "late" : "", dpr); g.save(); g.translate(x, y);
    if(late && a.late >= 60){ g.strokeStyle = "rgba(255,255,255,.7)"; g.lineWidth = 2.6; g.beginPath(); g.arc(0, 0, px*.62, 0, 7); g.stroke(); g.strokeStyle = NET_LATE; g.lineWidth = 1.5; g.stroke(); }
    if(a === up){ g.strokeStyle = "#FFD24A"; g.lineWidth = 2; g.setLineDash([5, 4]); g.beginPath(); g.arc(0, 0, px*.78, 0, 7); g.stroke(); g.setLineDash([]); }
    g.rotate(h); g.drawImage(s.c, -s.w/2, -s.y, s.w, s.h); g.restore(); }
}
/* Runs only while something moves: the clock, the camera, or a change to show. */
function netTick(t){
  NET.raf = 0; if(APV || tab !== "map" || !VIEW) return;
  const live = LIVE.on && LIVE.speed > 1 && LIVE.clock !== null && !AP_CALM.matches;
  if(NET.fly) flyStep(t);
  if(APV) return;                                               // the flight ended in an airport
  if(live || NET.fly) NET.raf = requestAnimationFrame(netTick);
  if(!NET.dirty && !NET.fly && t - NET.last < 30) return;
  NET.last = t; NET.dirty = false; try { paintNet(); } catch(e){ cancelAnimationFrame(NET.raf); NET.raf = 0; throw e; }
}
function wakeNet(){ NET.dirty = true; if(!NET.raf && tab === "map" && !APV) NET.raf = requestAnimationFrame(netTick); }
/* The schedule or a choice changed: the codes may too. */
function freshNet(){ NET.labs = null; wakeNet(); }
if(document.fonts && document.fonts.load) document.fonts.load("700 14px 'Barlow Condensed'").then(freshNet, () => {});      // codes drawn before the font came

/* ----- the camera ----- */
const netBox = (c, w) => { const p = netAt(c), h = w*VIEW.h/VIEW.w; return {x: p[0] - w/2, y: p[1] - h/2, w, h}; };
function flyView(to, ms, done){
  if(AP_CALM.matches || tab !== "map"){ NET.fly = null; VIEW = to; if(done) done(); else applyView(); return; }
  NET.fly = {from: Object.assign({}, VIEW), to, ms, at: 0, done}; wakeNet();
}
function flyStep(t){
  const f = NET.fly, a = f.from, b = f.to; f.at = f.at || t; const u = Math.min(1, (t - f.at)/f.ms), e = u*u*(3 - 2*u), w = a.w*Math.pow(b.w/a.w, e), h = a.h*Math.pow(b.h/a.h, e);
  // going in or out, the place it is heading for keeps still on the screen
  const s = Math.abs(a.w/b.w - 1) < .05 ? 1 - e : (w - b.w)/(a.w - b.w), mid = (p, q, n, m) => q + m/2 + (p + n/2 - q - m/2)*s;
  VIEW = {x: mid(a.x, b.x, a.w, b.w) - w/2, y: mid(a.y, b.y, a.h, b.h) - h/2, w, h};
  if(u >= 1){ NET.fly = null; VIEW = Object.assign({}, b); if(f.done){ f.done(); return; } }
  applyView();
}
/* The airport you serve nearest a point on the screen, within r pixels. */
function netNear(x, y, r){
  const F = netFrame(); let best = null; for(const c of Object.keys(M.apStats)){ if(!AP[c]) continue; const p = netAt(c), d = Math.hypot((p[0] - F.x)*F.k - x, (p[1] - F.y)*F.k - y); if(d < r){ r = d; best = c; } } return best;
}
function zoomNet(k, px, py){
  if(!VIEW || performance.now() < NET.hold) return; const F = netFrame(), mid = px === undefined; if(mid){ px = F.w/2; py = F.h/2; }
  NET.fly = null;
  if(k > 1 && VIEW.w <= NET_DIVE){                              // still coming down on an airport: go in
    const c = netNear(px, py, VIEW.w <= NET_W[0]*1.02 ? F.w*.4 : mid ? 130 : 46); NET.push = c ? NET.push + Math.log(k) : 0; if(c && NET.push > .22){ diveTo(c); return; }
  } else NET.push = 0;
  const r = Math.max(NET_W[0], Math.min(NET_W[1], VIEW.w/k))/VIEW.w, x = F.x + px/F.k, y = F.y + py/F.k;
  VIEW = {x: x - (x - VIEW.x)*r, y: y - (y - VIEW.y)*r, w: VIEW.w*r, h: VIEW.h*r}; applyView();
}
/* Down into an airport, fetching its layout on the way. */
function diveTo(code){
  NET.push = 0; if(!AP[code]) return; if(APV || !VIEW || tab !== "map" || AP_CALM.matches){ openAirport(code); return; }
  NET.back = Object.assign({}, NET.fly ? NET.fly.from : VIEW); NET.hold = performance.now() + 1100; wantLayout(code);
  flyView(netBox(code, .8), 520 + 90*Math.log2(Math.max(1, VIEW.w/2)), () => { openAirport(code); if(APV) APV.enter = true; });
}
/* And back up: to where you were, or to the country round the airport. */
function climbFrom(code, out){
  const back = NET.back; NET.back = null; if(!VIEW || (!back && !out)) return;
  VIEW = Object.assign({}, back || VIEW); const to = out ? netBox(code, 13) : back; NET.hold = performance.now() + 500;
  if(AP_CALM.matches || tab !== "map") VIEW = to; else { VIEW = netBox(code, .8); flyView(to, 620); }
}
/* Point at an airport and only its routes stay lit. */
function lightRoutes(c){
  const g = $("#arcs"); if(!g) return; g.classList.toggle("lit", !!c);
  g.querySelectorAll(".arc").forEach(p => p.classList.toggle("near", !!c && (p.dataset.a === c || p.dataset.b === c)));
}
