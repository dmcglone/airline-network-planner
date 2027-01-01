/* ---------- airports up close ----------
   Real layouts, and where the schedule's aircraft are on them. Like economics.js
   and reliability.js this only reads the model.

   A layout is one airport's line of src/data/layouts.jsonl, which
   tools/airport_layouts.py makes from OpenStreetMap. The web build puts each in a
   file of its own, fetched when somebody first looks; a single-file build carries
   its own bases' and draws a plain layout for the rest.

   Four steps, each kept until the schedule or the layout changes:
     gatesAt     gives each gate the engine assigned a real stand
     taxiMap     finds the way between every stand and the runways in use
     airportDay  times each push, taxi, landing and take-off around the gate times
     whereAt     says where one aircraft is at a moment

   JUDGEMENT: the schedule knows when an aircraft leaves and reaches its gate, and
   nothing about the ground between. Everything past the gate is worked out here,
   and it never changes a gate time: which stands the airline has, which runway is
   in use, taxi speeds, and a minute between aircraft on one runway. */

const GROUND = {taxi: 9, lane: 6, slow: 3.5, push: 1.7, start: 0.8, gap: 1, land: 68, exit: 13, climb: 78, pull: 2, final: 2.4, away: 2.6};
const LAYOUTS = new Map(), LAYOUT_WAIT = new Map();

/* An aircraft from above, in metres. Lengths are the hangar's; spans are the
   published ones for the shapes the fleet list has, and in proportion otherwise. */
function topDims(f){
  const d = sideDims(f), m = 0.0254, L = d.L*m, ab = d.D >= 156 ? 6 : d.D >= 118 ? 4 : 3, wide = lvNum(d.g.abreast && d.g.abreast.Y, 1, 10, 6) > 6;
  const S = wide ? Math.min(65, L*0.95) : ab === 6 ? 35.8 : ab === 3 ? 20 : d.rear ? 24.9 : L > 34 ? 33.7 : 28.7;
  return {L, S, D: wide ? 5.8 : d.D*m, rear: d.rear, side: d};
}
const dimsOf = t => { const f = state.fleet.find(x => x.t === t); return f ? topDims(f) : {L: 36, S: 35.8, D: 4, rear: false}; };

/* ----- loading ----- */
const layoutOf = c => LAYOUTS.get(c) || null;
const hasLayout = c => !!((RAW.layouts && RAW.layouts[c]) || (RAW.layoutsUrl && !(RAW.layoutsNone || "").includes(" " + c + " ")));
function wantLayout(c){
  const need = M ? M.gateCount[c] || 0 : 0, had = LAYOUTS.get(c);
  if(had && !(had.drawn && had.st.length < need) && !had.failed) return Promise.resolve(had);
  const keep = (raw, more) => { const Y = Object.assign(readLayout(raw), more); LAYOUTS.set(c, Y); return Y; };
  if(!hasLayout(c)) return Promise.resolve(keep(drawnLayout(c, need), {drawn: true}));
  if(RAW.layouts && RAW.layouts[c]) return Promise.resolve(keep(RAW.layouts[c]));
  if(!LAYOUT_WAIT.has(c)) LAYOUT_WAIT.set(c, fetch(RAW.layoutsUrl + c + "_.json", {cache: "force-cache"})
    .then(r => r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status))).then(j => keep(j))
    .catch(e => { console.warn("airport layout unavailable", c, e); return keep(drawnLayout(c, need), {drawn: true, failed: true}); })
    .finally(() => LAYOUT_WAIT.delete(c)));
  return LAYOUT_WAIT.get(c);
}

const isGate = s => s.kind === 3 || s.kind === 1;
/* Half metres and differences, back to points in metres. */
function layoutLine(a){ const o = []; let x = 0, y = 0; for(let i = 0; i + 1 < a.length; i += 2){ x += a[i]; y += a[i+1]; o.push([x/2, y/2]); } return o; }
function readLayout(j){
  const L = layoutLine, all = v => (v || []).map(L);
  const st = (j.st || []).map(([name, kind, p], i) => { const q = L(p), e = q[q.length-1]; let k = q.length - 2;
    while(k > 0 && Math.hypot(e[0]-q[k][0], e[1]-q[k][1]) < 9) k--;
    const h = Math.atan2(e[1]-q[k][1], e[0]-q[k][0]); return {i, name, kind, p: q, x: e[0], y: e[1], h, ux: Math.cos(h), uy: Math.sin(h)}; });
  // A gate can have several lines painted into it, for different aircraft, and only
  // one of them named. A nose this close to a named gate's is at that gate.
  const named = st.filter(s => s.name && isGate(s));
  for(const s of st) if(!s.name){ let d = 15; for(const t of named){ const e = Math.hypot(t.x - s.x, t.y - s.y); if(e < d){ d = e; s.same = t.name; } } }
  const rw = j.rw.map(([ref, w, paved, p]) => { const q = L(p), a = q[0], b = q[q.length-1];
    return {ref, w: w/2, paved: !!paved, p: q, len: Math.hypot(b[0]-a[0], b[1]-a[1]), h: Math.atan2(b[1]-a[1], b[0]-a[0])}; });
  return {code: j.c, rw, tw: all(j.tw), ap: (j.ap || []).map(all), tm: (j.tm || []).map(([n, ...r]) => ({name: n, r: r.map(L)})),
    hg: all(j.hg), jb: all(j.jb), bd: all(j.bd), tr: j.tr || [], st, gates: j.gt || 0};
}

/* A plain airport for a place nobody has mapped: one runway, two taxiways, and a
   terminal with as many gates as the schedule needs. */
function drawnLayout(code, need){
  const n = Math.max(4, need), per = 8, piers = n <= 7 ? 0 : Math.ceil(n/per), gapX = 176, row = 46, st = [], tw = [];
  const m = (...v) => { const o = []; let px = 0, py = 0; for(let i = 0; i < v.length; i += 2){ const x = Math.round(v[i]*2), y = Math.round(v[i+1]*2); o.push(x - px, y - py); px = x; py = y; } return o; };
  const box = (x, y, w, h) => m(x, y, x+w, y, x+w, y+h, x, y+h, x, y);
  const W = piers ? piers*gapX : n*row + 40, x0 = -W/2, deep = piers ? 4*row + 40 : 0, yA = deep + 95, yB = yA + 60, yR = yB + 190, R = 1250;
  const tm = [["Terminal", box(x0, -44, W, 44)]], lanes = [], letter = p => "ABCDEFGHJKLMNPQRSTUVWXYZ"[p] || "Z" + p;
  if(piers) for(let p = 0; p < piers; p++){
    const x = x0 + gapX*(p + 0.5), mine = Math.min(per, n - p*per); tm.push([`Concourse ${letter(p)}`, box(x - 10, 0, 20, Math.ceil(mine/2)*row + 10)]);
    for(let i = 0; i < mine; i++){ const s = i % 2 ? 1 : -1, y = 34 + (i >> 1)*row; st.push([letter(p) + (i + 1), 0, m(x + s*88, y, x + s*22, y)]); }
  } else for(let i = 0; i < n; i++) st.push(["A" + (i + 1), 0, m(x0 + 20 + row*(i + 0.5), 62, x0 + 20 + row*(i + 0.5), 12)]);
  if(piers) for(let p = 0; p <= piers; p++) lanes.push(x0 + gapX*p);
  for(const x of lanes) tw.push(m(x, 20, x, yA));
  if(!piers) tw.push(m(x0, 62, x0 + W, 62), m(x0, 62, x0, yA), m(x0 + W, 62, x0 + W, yA));
  const ends = [x0 - 60, ...(piers ? lanes : [x0, x0 + W]), x0 + W + 60];
  tw.push(m(...ends.flatMap(x => [x, yA])), m(-R, yB, x0 - 60, yB, x0 + W + 60, yB, R, yB));
  for(const x of [x0 - 60, x0 + W + 60]) tw.push(m(x, yA, x, yB));
  for(const x of [-R, -R*0.45, R*0.45, R]) tw.push(m(x, yB, x, yR));
  return {c: code, rw: [["09/27", 90, 1, m(-R, yR, -R*0.45, yR, R*0.45, yR, R, yR)]], tw, st, tm,
    ap: [[box(x0 - 85, -20, W + 170, yA + 40)]], bd: [box(-R - 300, -260, 2*R + 600, yR + 480)]};
}

/* ----- which real stands are the airline's ----- */
const segGap = (a, b, c, d) => { const pt = (p, a, b) => { const dx = b[0]-a[0], dy = b[1]-a[1], t = Math.max(0, Math.min(1, ((p[0]-a[0])*dx + (p[1]-a[1])*dy)/((dx*dx + dy*dy) || 1)));
    return Math.hypot(p[0]-a[0]-dx*t, p[1]-a[1]-dy*t); };
  const x = (p, q, r) => (q[0]-p[0])*(r[1]-p[1]) - (q[1]-p[1])*(r[0]-p[0]);
  if(x(a, b, c)*x(a, b, d) < 0 && x(c, d, a)*x(c, d, b) < 0) return 0;
  return Math.min(pt(a, c, d), pt(b, c, d), pt(c, a, b), pt(d, a, b)); };
/* The largest aircraft a gate takes, as its body and its wing. A shorter one has its
   wing further forward, so the wing is there twice when the gate takes both. */
function parked(s, d){
  const at = (f, r) => [s.x + s.ux*f - s.uy*r, s.y + s.uy*f + s.ux*r], wing = L => [at(4 - L/2, -d.S/2), at(4 - L/2, d.S/2)], o = [[at(4, 0), at(4 - d.L, 0)], wing(d.L)];
  if(d.min && d.L - d.min > 3) o.push(wing(d.min)); return o;
}
/* Can it roll in and out along its line with wings clear of whoever is parked at B? */
const clearLine = (s, d, B) => { for(let i = 0; i + 1 < s.p.length; i++) if(B.some(q => segGap(s.p[i], s.p[i+1], q[0], q[1]) < d.S/2 + 1)) return false; return true; };
const roomFor = (A, B, gap) => A.every(p => B.every(q => segGap(p[0], p[1], q[0], q[1]) > gap));

/* The engine's gates are letters and numbers it made up, busiest first. Each gets
   a real stand: a group as close together as the airport allows, every one with
   room for the largest aircraft that uses it beside its neighbours. When the
   gates run out the rest go to stands away from them, and an airport with no room
   left leaves some without. Returns label -> {i, name}.

   Gates with a name go first wherever most have one. Until 31 Dec 2026 the list
   began with the unnamed, so an airline with one gate at PHL stood at E1 under the
   engine's own label for it, A1, and PHL has a real A1 at its other end. The label
   shows only where nothing is named. Elsewhere a stand nobody numbered says Stand 1. */
function gatesAt(ap){
  const Y = layoutOf(ap); if(!Y || !M) return null;
  const C = M.__gates || (M.__gates = {}); if(C[ap] && C[ap].Y === Y) return C[ap].map;
  const big = new Map(), size = (g, t) => { if(!g) return; const d = dimsOf(t), b = big.get(g); big.set(g, b ? {L: Math.max(d.L, b.L), S: Math.max(d.S, b.S), min: Math.min(d.L, b.min)} : {L: d.L, S: d.S, min: d.L}); };
  for(const f of M.flights){ if(f.o === ap) size(f.gDep, f.t); if(f.d === ap) size(f.gArr, f.t); }
  const order = [...big.keys()].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : +a.slice(1) - +b.slice(1));
  const good = Y.st.filter(isGate), named = good.filter(s => s.name).concat(good.filter(s => s.same)), rest = Y.st.filter(s => s.kind === 2), any = Y.st.filter(s => s.kind === 0);
  const fill = (pool, from, start, tight) => { const got = start.slice(), used = got.map(g => [Y.st[g.i], g.d, parked(Y.st[g.i], g.d)]);
    const near = pool.map(s => [Math.hypot(s.x - from.x, s.y - from.y), s]).sort((a, b) => a[0] - b[0] || a[1].i - b[1].i);
    const free = new Set(near.map(x => x[1].i)); for(const g of got) free.delete(g.i);
    let sum = 0;
    for(const label of order){ if(got.some(g => g.label === label)) continue; const d = big.get(label);
      const hit = near.find(([, s]) => free.has(s.i) && (() => { const P = parked(s, d); return used.every(([t, e, q]) => roomFor(P, q, 3) && (tight || (clearLine(s, d, q) && clearLine(t, e, P)))); })());
      if(!hit) continue; free.delete(hit[1].i); used.push([hit[1], d, parked(hit[1], d)]); got.push({label, i: hit[1].i, d}); sum += hit[0]; }
    return {got, sum}; };
  let best = {got: [], sum: 0};
  const pool = named.length && named.length*2 >= good.length ? named : good.length ? good : any.length ? any : rest, step = Math.max(1, Math.floor(pool.length/24));
  for(let k = 0; k < pool.length; k += step){ const r = fill(pool, pool[k], []);
    if(r.got.length > best.got.length || (r.got.length === best.got.length && r.sum < best.sum)) best = r; }
  // Short of gates: first the unnamed, then the ones only reached past a neighbour, then stands away from them.
  for(const [more, tight] of [[good, false], [pool, true], [good, true], [rest, false], [rest, true], [any, true]]) if(best.got.length && best.got.length < order.length && (more !== pool || tight)){
    const c = best.got.reduce((a, g) => ({x: a.x + Y.st[g.i].x/best.got.length, y: a.y + Y.st[g.i].y/best.got.length}), {x: 0, y: 0});
    best = fill(more, c, best.got, tight); }
  // A name used twice, as two terminals' gate 1 can be, gets a letter after it.
  const map = new Map(), taken = new Set(), real = new Set(Y.st.map(s => s.name)), own = !named.length && !order.some(l => real.has(l)); let bare = 0;
  for(const g of best.got){ const n = Y.st[g.i].name || Y.st[g.i].same || (own ? g.label : "Stand " + ++bare); let name = n; for(let k = 1; taken.has(name); k++) name = n + ("abcdefghjk"[k] || "-" + k);
    taken.add(name); map.set(g.label, {i: g.i, name, away: Y.st[g.i].kind === 2 || (good.length > 0 && Y.st[g.i].kind === 0)}); }
  C[ap] = {Y, map};
  return map;
}
/* What to call a gate: the real name once the airport's layout is here. */
const gateName = (ap, label) => { const m = label && gatesAt(ap), g = m && m.get(label); return g ? g.name : label || ""; };
const gateSaid = (name, gate = "Gate") => /^Stand \d+$/.test(name) ? name : gate + " " + name;

/* ----- the way there ----- */
function shortest(G, from, dear){
  const n = G.x.length, cost = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), heap = [];
  const push = (c, i) => { let k = heap.push([c, i]) - 1; for(let p; k && heap[p = (k-1) >> 1][0] > heap[k][0]; k = p) [heap[p], heap[k]] = [heap[k], heap[p]]; };
  const pop = () => { const top = heap[0], x = heap.pop(); if(heap.length){ heap[0] = x; for(let k = 0;;){ let c = 2*k + 1; if(c >= heap.length) break;
    if(c + 1 < heap.length && heap[c+1][0] < heap[c][0]) c++; if(heap[c][0] >= heap[k][0]) break; [heap[c], heap[k]] = [heap[k], heap[c]]; k = c; } } return top; };
  for(const [i, c] of from) if(c < cost[i]){ cost[i] = c; push(c, i); }
  while(heap.length){ const [c, i] = pop(); if(c > cost[i]) continue;
    for(const [j, w0] of G.to[i]){ const w = dear && dear.has(j*n + i) ? w0*5 : w0; if(c + w < cost[j] - 1e-9){ cost[j] = c + w; prev[j] = i; push(c + w, j); } } }
  return {cost, prev};
}
/* Taxi lines, runways and lead-in lines as one network. Lines that nearly meet are
   joined, and a stand with no line of its own is joined to the one behind it.
   Taxiing along a runway costs three times as much, so it happens only where there
   is no other way, as at a small airport. */
function taxiMap(Y){
  if(Y.taxi) return Y.taxi;
  const G = {x: [], y: [], to: []}, at = new Map(), seg = [];
  const node = (x, y) => { const k = Math.round(x*2) + "," + Math.round(y*2); let i = at.get(k); if(i === undefined){ i = G.x.length; at.set(k, i); G.x.push(x); G.y.push(y); G.to.push([]); } return i; };
  const link = (a, b, k) => { if(a === b) return; const d = Math.hypot(G.x[a]-G.x[b], G.y[a]-G.y[b])*k; G.to[a].push([b, d]); G.to[b].push([a, d]); };
  const add = (p, k, kind) => { let a = node(...p[0]); for(let i = 1; i < p.length; i++){ const b = node(...p[i]); link(a, b, k); seg.push([a, b, kind]); a = b; } };
  for(const p of Y.tw) add(p, 1, "t");
  for(const r of Y.rw) add(r.p, 3, "r");
  const taxi = seg.length;
  const drop = (i, j) => { const [a, b] = seg[j], dx = G.x[b]-G.x[a], dy = G.y[b]-G.y[a], t = Math.max(0, Math.min(1, ((G.x[i]-G.x[a])*dx + (G.y[i]-G.y[a])*dy)/((dx*dx + dy*dy) || 1)));
    const x = G.x[a] + dx*t, y = G.y[a] + dy*t; return [Math.hypot(G.x[i]-x, G.y[i]-y), x, y]; };
  const join = (i, j, x, y, k) => { const p = node(x, y), [a, b, kind] = seg[j], f = kind === "r" ? 3 : 1; link(p, a, f); link(p, b, f); link(i, p, k); };
  const nearest = (i, max, kind) => { let hit = null; for(let j = 0; j < taxi; j++){ const s = seg[j]; if(s[0] === i || s[1] === i || (kind && s[2] !== kind)) continue;
    const d = drop(i, j); if(d[0] < max){ max = d[0]; hit = [j, d[1], d[2]]; } } return hit; };
  for(const p of Y.tw) for(const e of [p[0], p[p.length-1]]){ const i = node(...e); if(G.to[i].length > 1) continue;
    const h = nearest(i, 8, "t") || nearest(i, 45, "r"); if(h) join(i, h[0], h[1], h[2], 1); }
  const known = G.x.length;                                  // points up to here belong to taxi lines and runways
  for(const s of Y.st){
    add(s.p, 1, "s"); s.node = node(s.x, s.y); const tail = node(...s.p[0]);
    if(s.p.some(q => node(...q) < known)) continue;
    // straight back from the stand first, the nearest line otherwise
    let hit = null, far = 170; const tx = G.x[tail], ty = G.y[tail];
    for(let j = 0; j < taxi; j++){ const [a, b, k] = seg[j]; if(k === "r") continue;
      const ex = G.x[b]-G.x[a], ey = G.y[b]-G.y[a], ax = G.x[a]-tx, ay = G.y[a]-ty, den = -s.ux*ey + s.uy*ex; if(Math.abs(den) < 1e-6) continue;
      const d = (ax*ey - ay*ex)/den, u = (-ax*s.uy + ay*s.ux)/den;
      if(u >= 0 && u <= 1 && d >= 0 && d < far){ far = d; hit = [j, G.x[a] + ex*u, G.y[a] + ey*u]; } }
    hit = hit || nearest(tail, 260, "t") || nearest(tail, 900);
    if(hit) join(tail, hit[0], hit[1], hit[2], 1.2);
  }
  bridgeGaps(G, Y);
  return Y.taxi = G;
}
/* Lines that stop short of the rest, as an apron's do when the way out of it was
   never drawn, are joined to it straight across by the shortest gap. */
function bridgeGaps(G, Y){
  const n = G.x.length, of = new Int32Array(n).fill(-1), size = [];
  for(let i = 0; i < n; i++){ if(of[i] >= 0) continue; const c = size.length, S = [i]; of[i] = c; let k = 0; while(S.length){ const a = S.pop(); k++; for(const [b] of G.to[a]) if(of[b] < 0){ of[b] = c; S.push(b); } } size.push(k); }
  if(size.length < 2) return;
  const main = size.indexOf(Math.max(...size)), want = new Set(Y.st.map(s => of[s.node])); for(const r of Y.rw) for(const p of r.p){ let b = -1, d = 1; for(let i = 0; i < n; i++){ const e = Math.hypot(G.x[i]-p[0], G.y[i]-p[1]); if(e < d){ d = e; b = i; } } if(b >= 0) want.add(of[b]); }
  want.delete(main); const hub = []; for(let i = 0; i < n; i++) if(of[i] === main) hub.push(i);
  for(const c of want){ let best = null, d = 1e9; for(let i = 0; i < n; i++) if(of[i] === c) for(const j of hub){ const e = Math.abs(G.x[i]-G.x[j]) + Math.abs(G.y[i]-G.y[j]); if(e < d){ d = e; best = [i, j]; } }
    if(best){ const [a, b] = best, w = Math.hypot(G.x[a]-G.x[b], G.y[a]-G.y[b])*2; G.to[a].push([b, w]); G.to[b].push([a, w]); } }
}

/* The runways in use, and which way. The longest set that points the same way;
   into a westerly wind, or an easterly one in the tropics, which is how the wind
   usually blows. With two far enough apart, one takes the landings. */
function runwaysFor(Y, lat, from){
  const hard = Y.rw.filter(r => r.paved), all0 = hard.length ? hard : Y.rw, long = Math.max(...all0.map(r => r.len));
  const ok = all0.filter(r => r.len >= Math.min(1700, long*0.98));
  const off = (a, b) => { const d = Math.abs(Math.atan2(Math.sin(a-b), Math.cos(a-b))); return Math.min(d, Math.PI - d); };
  let set = [], most = 0;
  for(const r of ok){ const g = ok.filter(x => off(x.h, r.h) < 0.2), sum = g.reduce((a, x) => a + x.len, 0); if(sum > most){ most = sum; set = g; } }
  const wind = Math.abs(lat) < 23.5 ? 0 : Math.PI, lead = set[0], way = Math.cos(lead.h - wind) >= 0 ? lead.h : lead.h + Math.PI;
  const aim = r => { const flip = Math.cos(r.h - way) < 0, p = flip ? r.p.slice().reverse() : r.p; return {r, p, h: flip ? r.h + Math.PI : r.h, len: r.len, x: p[0][0], y: p[0][1]}; };
  const side = r => (r.x - from.x)*-Math.sin(way) + (r.y - from.y)*Math.cos(way), all = set.map(aim).sort((a, b) => Math.abs(side(a)) - Math.abs(side(b)));
  const out = all[0], inn = all.find(r => r !== out && Math.abs(side(r) - side(out)) > 180) || out;
  return {out, inn};
}
/* Rounded corners, so nothing turns on the spot. */
function roundLine(p, r){
  const o = [p[0]];
  for(let i = 1; i < p.length - 1; i++){ const a = o[o.length-1], b = p[i], c = p[i+1], u = Math.hypot(a[0]-b[0], a[1]-b[1]), v = Math.hypot(c[0]-b[0], c[1]-b[1]), q = Math.min(r, u*0.9, v/2);
    const bend = u && v ? ((b[0]-a[0])*(c[0]-b[0]) + (b[1]-a[1])*(c[1]-b[1]))/(u*v) : 1;
    if(q < 0.5 || bend > 0.985){ o.push(b); continue; }
    const s = [b[0] + (a[0]-b[0])/u*q, b[1] + (a[1]-b[1])/u*q], e = [b[0] + (c[0]-b[0])/v*q, b[1] + (c[1]-b[1])/v*q];
    for(let k = 0; k <= 6; k++){ const t = k/6, w = 1 - t; o.push([w*w*s[0] + 2*w*t*b[0] + t*t*e[0], w*w*s[1] + 2*w*t*b[1] + t*t*e[1]]); } }
  o.push(p[p.length-1]); return o;
}
function measure(p){ const d = [0]; for(let i = 1; i < p.length; i++) d.push(d[i-1] + Math.hypot(p[i][0]-p[i-1][0], p[i][1]-p[i-1][1])); return {p, d, len: d[d.length-1]}; }
function along(P, s){
  if(s <= 0) return P.p[0]; if(s >= P.len) return P.p[P.p.length-1];
  let a = 0, b = P.d.length - 1; while(b - a > 1){ const m = (a + b) >> 1; if(P.d[m] <= s) a = m; else b = m; }
  const t = (s - P.d[a])/((P.d[b] - P.d[a]) || 1); return [P.p[a][0] + (P.p[b][0]-P.p[a][0])*t, P.p[a][1] + (P.p[b][1]-P.p[a][1])*t];
}
const cutLine = (P, a, b) => { const o = [along(P, a)]; P.p.forEach((q, i) => { if(P.d[i] > a + 0.01 && P.d[i] < b - 0.01) o.push(q); }); o.push(along(P, b)); return o; };

/* The way out of a stand and the way in, for one length of aircraft. */
function standWays(Y, R, s, d){
  const key = s.i + "|" + d.L.toFixed(1), C = R.ways; if(C.has(key)) return C.get(key);
  const G = R.G, trace = T => { if(!isFinite(T.cost[s.node])) return null; const p = []; for(let i = s.node; i >= 0; i = T.prev[i]) p.push([G.x[i], G.y[i]]); return p.length > 1 ? p : null; };
  const back = d.L/2 - 4, home = [s.x - s.ux*back, s.y - s.uy*back];       // the middle of the aircraft when it is parked
  const plan = p => {
    if(!p) return null; const P = measure(p), whole = [home, ...cutLine(P, Math.min(back, P.len*0.5), P.len)], Q = measure(whole);
    // where the lead-in meets the lane: the first real bend, or as far back as a tug would push
    let j = 60; for(let t = back + 14; t < Math.min(130, Q.len - 30); t += 4){ const a = along(Q, t), b = along(Q, t + 12), c = ((b[0]-a[0])*-s.ux + (b[1]-a[1])*-s.uy)/12; j = t; if(c < 0.6) break; }
    return {Q, j: Math.min(j + 6, Q.len*0.5)}; };
  const o = plan(trace(R.dep)), i = plan(trace(R.arr)); let ways = null;
  if(o && i){
    const J = along(o.Q, o.j), N = along(o.Q, o.j + 26), n = Math.hypot(N[0]-J[0], N[1]-J[1]) || 1, t = [(N[0]-J[0])/n, (N[1]-J[1])/n], B = [J[0] - t[0]*20, J[1] - t[1]*20];
    ways = {home, push: {J, B, h: Math.atan2(t[1], t[0])}, lead: cutLine(o.Q, 4, o.j).reverse(), out: measure(roundLine([B, ...cutLine(o.Q, o.j, o.Q.len)], 16)), in: measure(roundLine(i.Q.p.slice().reverse(), 16))};
  }
  C.set(key, ways); return ways;
}

/* ----- the day ----- */
/* Every stop here: in on one flight, out on the same aircraft's next. Minutes UTC,
   by the timetable, or as flown on the simulated day `D`. */
function stopsAt(ap, D){
  const out = [];
  if(D){
    const run = relOf(M).run, t0 = dayStart(D), t1 = t0 + 1440;
    for(const {at, n: k} of run.lines) for(let s = -1; s + 1 < k*STORM_DAYS; s++){
      const q = j => Math.floor(j/k)*D.n + at + j % k, a = run.F[at + (s + k) % k], b = run.F[at + (s + 1) % k]; if(a.d !== ap) continue;
      const S = s < 0 ? -1e5 : D.arr[q(s)], E = D.dep[q(s + 1)]; if(E < t0 - 40 || S > t1 + 40) continue;
      out.push({a, b, s: S, e: Math.max(E, S + 5), q: q(s + 1), late: Math.round(D.late[q(s + 1)]), lateIn: s < 0 ? 0 : Math.round(D.late[q(s)])}); }
    return out;
  }
  const by = new Map(); for(const f of M.flights){ if(!by.has(f.line)) by.set(f.line, []); by.get(f.line).push(f); }
  for(const L of by.values()){ L.sort((x, y) => x.depX - y.depX);
    L.forEach((a, i) => { if(a.d !== ap) return; const last = i === L.length - 1, b = L[last ? 0 : i + 1], s = a.depX + a.blkMin, e = b.depX + (last ? 1440 : 0), k = Math.floor(s/1440)*1440;
      out.push({a, b, s: s - k, e: e - k, late: 0, lateIn: 0}); }); }
  return out;
}
/* Times taken on a runway or a patch of taxiway, to keep aircraft apart. */
class Taken{
  constructor(day){ this.m = new Map(); this.day = day; }           // `day` when the clock goes round: 23:59 is next to 00:00
  free(k, t, need){ const L = this.m.get(k); if(!L) return t; for(let go = true; go;){ go = false; for(const [a, b] of L) if(t < b && t + need > a){ t = b; go = true; } } return t; }
  take(k, a, b){ const L = this.m.get(k) || [], W = this.day; L.push([a, b]); if(W && b > W) L.push([a - W, b - W]); if(W && a < 60) L.push([a + W, b + W]); this.m.set(k, L); }
}
function airportDay(ap, D){
  const Y = layoutOf(ap), gates = gatesAt(ap); if(!Y || !gates) return null;
  const C = M.__apday || (M.__apday = {}), key = D ? D.key + "~" : ""; if(C[ap] && C[ap].Y === Y && C[ap].key === key) return C[ap];
  const stops = stopsAt(ap, D).sort((a, b) => a.s - b.s), G = taxiMap(Y), use = [...gates.values()].map(g => Y.st[g.i]);
  const mid = use.length ? {x: use.reduce((a, s) => a + s.x, 0)/use.length, y: use.reduce((a, s) => a + s.y, 0)/use.length} : {x: 0, y: 0};
  const rw = runwaysFor(Y, AP[ap][2], mid), id = p => { let b = 0, d = 1e9; for(let i = 0; i < G.x.length; i++){ const e = Math.hypot(G.x[i]-p[0], G.y[i]-p[1]); if(e < d){ d = e; b = i; } } return b; };
  const down = 330, on = (r, i) => { const dx = G.x[i]-r.x, dy = G.y[i]-r.y, a = dx*Math.cos(r.h) + dy*Math.sin(r.h), b = -dx*Math.sin(r.h) + dy*Math.cos(r.h); return Math.abs(b) < 3 && a > -5 && a < r.len + 5 ? a : null; };
  const joins = i => G.to[i].length > 2, from = (r, pick) => { const o = []; for(let i = 0; i < G.x.length; i++){ const a = on(r, i); if(a !== null && joins(i)){ const c = pick(a); if(c !== null) o.push([i, c]); } } return o; };
  const roll = Math.min(rw.inn.len*0.72, 1350), dep = from(rw.out, a => a < Math.min(rw.out.len*0.35, 900) ? a*2 : null), arr = from(rw.inn, a => a >= roll ? (a - roll)*0.5 : null);
  dep.push([id(rw.out.p[0]), 400]); arr.push([id(rw.inn.p[rw.inn.p.length-1]), 400]);
  // Arrivals keep off the lines departures use the other way, wherever there is another.
  const out = shortest(G, dep), flow = new Set(); for(const u of use) for(let i = u.node; i >= 0 && out.prev[i] >= 0; i = out.prev[i]) flow.add(i*G.x.length + out.prev[i]);
  const R = {G, dep: out, arr: shortest(G, arr, flow), ways: new Map()}, W = 1440, cells = new Taken(D ? 0 : W), strip = new Taken(D ? 0 : W);
  const X = C[ap] = {Y, key, D, stops, gates, rw, short: 0, down, turn: new Map(), used: new Set([...gates.values()].map(g => g.i))};
  const pace = (P, home) => { const n = Math.max(2, Math.ceil(P.len/20)), t = new Float64Array(n + 1); for(let i = 1; i <= n; i++){ const s = (i - 0.5)*P.len/n, left = home ? P.len - s : s;
    t[i] = P.len/n/(left < 45 ? GROUND.slow : left < 200 ? GROUND.lane : GROUND.taxi)/60; } return t; };
  for(const p of stops){
    p.d = dimsOf(p.a.t); p.gone = p.e; let g = gates.get(p.a.gArr);
    if(g && D){                                              // a late aircraft can still be on the gate: use another
      const busy = i => (X.turn.get(i) || []).some(x => x.s < p.e + 8 && p.s < x.e + 8);
      if(busy(g.i)){ const here = Y.st[g.i], far = x => Math.hypot(Y.st[x.i].x - here.x, Y.st[x.i].y - here.y), alt = [...gates.values()].filter(x => !busy(x.i)).sort((a, b) => far(a) - far(b))[0]; if(alt) g = alt; } }
    if(!g){ X.short++; continue; }
    p.st = Y.st[g.i]; p.gate = g.name; p.w = standWays(Y, R, p.st, p.d); if(!p.w) continue;
    if(!X.turn.has(g.i)) X.turn.set(g.i, []); X.turn.get(g.i).push(p);
    p.ti = pace(p.w.in, true); p.to = pace(p.w.out, false);
    const e = p.w.in.p[0], roll = Math.max(200, (e[0]-rw.inn.x)*Math.cos(rw.inn.h) + (e[1]-rw.inn.y)*Math.sin(rw.inn.h) - down);
    p.rollT = roll/((GROUND.land + GROUND.exit)/2)/60;
  }
  const day = t => D ? t : mod(t, W), cell = p => Math.round(p[0]/28)*100003 + Math.round(p[1]/28);
  // when it reaches each 20 m of its way, giving way to whoever is ahead
  const follow = (P, step, t0, open, hold) => {
    const n = step.length - 1, at = new Float64Array(n + 1), key = []; at[0] = t0;
    for(let i = 0; i <= n; i++) key.push(cell(along(P, i*P.len/n)));
    for(let i = 1; i <= n; i++){ let t = at[i-1] + step[i]; if(!open(i*P.len/n)) t = cells.free(key[i], t, 0.12); at[i] = Math.min(t, at[i-1] + step[i] + 12); if(hold) at[i] = hold(i, at[i], at); }
    return {at, keep: () => { for(let i = 0; i <= n; i++) if(!open(i*P.len/n)) cells.take(key[i], at[i], at[Math.min(n, i + 4)] + 0.02); }}; };
  /* Would it touch anybody, on the ground between minutes a and b? Everyone already
     placed is noted every three seconds; everyone parked is where the timetable has them. */
  const TICK = 0.05, busy = new Map(), tick = t => Math.round(day(t)/TICK) % (D ? 1e9 : W/TICK);
  const shape = (q, d) => { const c = Math.cos(q.h), n = Math.sin(q.h), l = d.L/2, w = d.S/2; return [[[q.x + c*l, q.y + n*l], [q.x - c*l, q.y - n*l]], [[q.x - n*w, q.y + c*w], [q.x + n*w, q.y - c*w]]]; };
  const stood = (x, t) => { const s = x.dock === undefined ? x.s : x.dock; return D ? s <= t && t < x.gone : mod(t - s, W) < x.gone - s; };
  const touches = (p, a, b, most) => { let n = 0;
    for(let t = a; t < b && n < most; t += TICK){ const q = whereAt(X, p, t); if(!q || q.z) continue; let S = null;
      const hit = o => { const dx = o.x - q.x, dy = o.y - q.y; return dx*dx + dy*dy < 2300 && !roomFor(S || (S = shape(q, p.d)), o.shape || (o.shape = shape(o, o.d)), 1.5); };
      let bad = (busy.get(tick(t)) || []).some(hit);
      if(!bad) for(const [i, L] of X.turn){ const s = Y.st[i]; if(Math.abs(s.x - q.x) > 75 || Math.abs(s.y - q.y) > 75) continue;
        if(L.some(x => x !== p && stood(x, t) && hit(x.at || (x.at = {x: x.w.home[0], y: x.w.home[1], h: s.h, d: x.d})))){ bad = true; break; } }
      if(bad) n++; }
    return n; };
  const note = (p, a, b) => { for(let t = a; t < b; t += TICK){ const q = whereAt(X, p, t); if(!q || q.z) continue; const k = tick(t), L = busy.get(k); q.d = p.d; if(L) L.push(q); else busy.set(k, [q]); } };
  const place = (p, tries, put) => { let best = null; for(const k of tries){ const r = put(k), n = touches(p, r.a, r.b, best ? best.n : 1e9); if(!best || n < best.n) best = {n, k}; if(!best.n) break; }
    const r = put(best.k); r.keep(); note(p, r.a, r.b); if(best.n) X.close++; };
  X.close = 0;
  const here = stops.filter(p => p.w), later = [0, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 8], about = [0, -1, 1, -2, 2, -3, 3, -4, 4, 5, 6, 8, 10, 13];
  // Departures first, in order: they wait at the gate for a clear way and queue for the runway.
  for(const p of here.slice().sort((x, y) => x.e - y.e || x.a.id - y.a.id)) place(p, later, k => {
    const w = p.w, n = p.to.length - 1, stay = Math.max(1, n - Math.ceil(80/(w.out.len/n))), id = rw.out.r.ref; let rest = 0; for(let q = stay + 1; q <= n; q++) rest += p.to[q];
    p.gone = p.e + k; const off = p.gone + GROUND.push + GROUND.start, f = follow(w.out, p.to, day(off), s => s < 30, (i, x, at) => i < stay ? x : i === stay ? strip.free(id, x + rest, GROUND.gap) - rest : at[i-1] + p.to[i]), sh = off - f.at[0];
    p.outAt = f.at.map(x => x + sh); p.off = p.outAt[n];
    return {a: p.gone, b: p.off + 0.4, keep: () => { f.keep(); strip.take(id, day(p.off) - 0.02, day(p.off) + GROUND.gap); }}; });
  // Then arrivals, which can come a few minutes either side of the timetable to fit.
  for(const p of here.filter(p => p.s > -9e4).sort((x, y) => x.s - y.s || x.a.id - y.a.id)) place(p, about, k => {
    const w = p.w, id = rw.inn.r.ref, due = p.s + k - p.ti.reduce((a, b) => a + b, 0) - p.rollT, base = day(due), land = strip.free(id, base, GROUND.gap) - base + due, a = land + p.rollT;
    const f = follow(w.in, p.ti, day(a), s => w.in.len - s < 60), sh = a - f.at[0]; p.land = land; p.inAt = f.at.map(x => x + sh); p.dock = p.inAt[p.inAt.length-1];
    return {a, b: p.dock + 0.3, keep: () => { f.keep(); strip.take(id, day(land) - 0.02, day(land) + GROUND.gap); }}; });
  return X;
}

const turnTo = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a))*t;
function onWay(P, at, t){
  const n = at.length - 1; let a = 0, b = n; if(t >= at[n]) a = n - 1; else while(b - a > 1){ const m = (a + b) >> 1; if(at[m] <= t) a = m; else b = m; }
  const f = Math.max(0, Math.min(1, (t - at[a])/((at[a+1] - at[a]) || 1e-9))), s = (a + f)*P.len/n, q = along(P, s), u = along(P, Math.max(0, s - 9)), v = along(P, Math.min(P.len, s + 7));
  return {x: q[0], y: q[1], h: Math.atan2(v[1]-u[1], v[0]-u[0]), s, still: at[a+1] - at[a] > 0.4};
}
/* Where one aircraft is at minute t of its stop, or null when it is not here. */
function whereAt(X, p, t){
  if(!p.w) return null;
  const w = p.w, {inn, out} = X.rw, on = (r, s, more) => Object.assign({x: r.x + Math.cos(r.h)*s, y: r.y + Math.sin(r.h)*s, h: r.h, z: 0}, more);
  if(p.land === undefined || t >= p.dock){
    if(t < p.gone) return {x: w.home[0], y: w.home[1], h: p.st.h, z: 0, st: "gate"};
    const u = (t - p.gone)/GROUND.push;
    if(u < 1){ const k = u*u*(3 - 2*u), v = 1 - k, {J, B, h} = w.push;
      return {x: v*v*w.home[0] + 2*v*k*J[0] + k*k*B[0], y: v*v*w.home[1] + 2*v*k*J[1] + k*k*B[1], h: turnTo(p.st.h, h, k), z: 0, st: "push"}; }
    if(t < p.gone + GROUND.push + GROUND.start) return {x: w.push.B[0], y: w.push.B[1], h: w.push.h, z: 0, st: "push", wait: true};
    if(t < p.off) return Object.assign(onWay(w.out, p.outAt, t), {z: 0, st: "out"});
    const s = (t - p.off)*60, lift = GROUND.climb/GROUND.pull, e = w.out.p[w.out.p.length-1], s0 = (e[0]-out.x)*Math.cos(out.h) + (e[1]-out.y)*Math.sin(out.h);
    if(s > lift + GROUND.away*60) return null;
    const run = s < lift ? GROUND.pull*s*s/2 : GROUND.climb*GROUND.climb/GROUND.pull/2 + GROUND.climb*(s - lift), f = Math.min(1, s/6);
    const q = on(out, s0 + run, {z: Math.max(0, s - lift)*12, st: s < lift ? "roll" : "up"}); q.h = turnTo(onWay(w.out, p.outAt, p.off).h, out.h, f); return q;
  }
  const s = (t - p.land)*60;
  if(s < 0){ if(s < -GROUND.final*60) return null; return on(inn, X.down + s*GROUND.land, {z: -s*GROUND.land*0.052, st: "final"}); }
  if(t < p.land + p.rollT){ const f = s/(p.rollT*60), v0 = GROUND.land, v1 = GROUND.exit, T = p.rollT*60; return on(inn, X.down + v0*s - (v0 - v1)*s*s/(2*T), {st: "land", f}); }
  return Object.assign(onWay(w.in, p.inAt, t), {z: 0, st: "in"});
}
/* Everything here at clock minute `now` (UTC): [{p, q, t}]. */
function onField(X, now){
  const out = [], T = X.D ? [dayClock(X.D, now)] : [now - 1440, now, now + 1440];
  for(const p of X.stops) for(const t of T){ if(!p.w || t > p.off + 4 || (p.land !== undefined && t < p.land - GROUND.final)) continue; const q = whereAt(X, p, t); if(q){ out.push({p, q, t}); break; } }
  return out;
}
/* The sun on 8 June, the day the clock offsets in airports.json are for: it is
   overhead at 22.8 north. How high it stands is the sine of its height, 0 on the
   horizon; which way it lies is east and south, as the airport map has them. */
const SUN_DEC = 22.8;
function sunHeight(lat, lon, now){ const r = Math.PI/180; return Math.sin(lat*r)*Math.sin(SUN_DEC*r) + Math.cos(lat*r)*Math.cos(SUN_DEC*r)*Math.cos((now/4 + lon - 180)*r); }
function sunAt(ap, now){
  const A = AP[ap], r = Math.PI/180, la = A[2]*r, ha = (now/4 + A[3] - 180)*r, d = SUN_DEC*r;
  return {up: sunHeight(A[2], A[3], now), x: -Math.cos(d)*Math.sin(ha), y: Math.sin(la)*Math.cos(d)*Math.cos(ha) - Math.cos(la)*Math.sin(d)};
}
