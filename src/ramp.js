/* ----- the ramp: the vehicles of a turn -----
   Who serves an aircraft at its gate, and where each of them is at any minute.
   Every vehicle drives a line: out from under the terminal, along the clear strip
   past the wingtip, to its place, and back. The lines are worked out in the
   aircraft's own frame (metres, nose along +x, right wing along +y, the middle at
   0) from its real outline, so nothing parks on a wing. A line that would cross a
   building or whoever is parked next door is dropped, and that vehicle stays away.
   This only reads the day; nothing here moves an aircraft. */
const RIG = {belt: [7.2, 2.1], food: [7.8, 2.4], fuel: [8.6, 2.5], steps: [7.2, 2.2], tug: [2.9, 1.7], cart: [2.9, 1.7], push: [4.6, 2.6]};
const CART = {pace: 1.5, back: 1.2, fade: 5, strip: 2.1, hitch: 0.6, bar: 2.4};      // metres and metres a second

/* An aircraft's outline from above. The map paints this shape and the ramp keeps clear of it. */
function topParts(d){
  if(d.parts) return d.parts;
  const n = d.L/2, r = d.D/2, rj = d.rear, half = d.S/2, sw = Math.tan((rj ? 23 : 25)*Math.PI/180), root = n - d.L*(rj ? 0.43 : 0.335), chord = d.L*(rj ? 0.17 : 0.2), tip = root - half*sw;
  const wing = [[root + 1, r*0.6], [tip, half], [tip - 1.5, half], [root - chord - half*sw*0.42 + 1, half*0.36], [root - chord - 1, r*0.6]];
  const ts = rj ? d.S*0.19 : d.S*0.175, tr = rj ? -n + 2.5 : -n + 6, tail = [[tr, rj ? 0 : 0.6], [tr - ts*0.62, ts], [tr - ts*0.62 - 1.5, ts], [tr - (rj ? 3 : 4), rj ? 0 : 0.5]];
  const ey = rj ? r + 1.25 : d.S*0.163, ex = rj ? -n + 8.4 : root - ey*sw + 2.2, el = rj ? 4.4 : 4.6, ew = rj ? 1.5 : d.D > 3.5 ? 2.5 : 2.1;
  return d.parts = {n, r, rj, half, sw, root, chord, tip, wing, tail, ts, tr, ex, ey, el, ew, eng: [[ex - el + 1.6, ey - ew/2], [ex + 1.6, ey - ew/2], [ex + 1.6, ey + ew/2], [ex - el + 1.6, ey + ew/2]]};
}
/* How far a point in the aircraft's frame is from its outline; 0 inside it. */
function outlineGap(T, x, y, body = true){
  y = Math.abs(y); const p = [x, y], cx = Math.max(-T.n + T.r*1.6, Math.min(T.n - T.r, x)); let g = body ? Math.max(0, Math.hypot(x - cx, y) - T.r) : 1e9;
  for(const f of [T.wing, T.tail, T.eng]){ const o = f.concat([f[0]]); if(insideRing(p, o)) return 0; for(let i = 0; i + 1 < o.length; i++) g = Math.min(g, segGap(p, p, o[i], o[i+1])); }
  return g;
}

/* Is a point within `m` of an aircraft of size `d` that is at `q`? */
function inReach(d, q, p, m){
  const x = p[0] - q.x, y = p[1] - q.y, far = Math.max(d.L, d.S)/2 + m; if(x*x + y*y > far*far) return false;
  const c = Math.cos(q.h), e = Math.sin(q.h); return outlineGap(topParts(d), x*c + y*e, -x*e + y*c) <= m;
}

/* The lines at one stand for one size of aircraft: {belt, bags, food, fuel, steps, push}. */
function standCrew(X, p){
  const s = p.st, d = p.d, key = [s.i, d.L.toFixed(1), d.S.toFixed(1)].join("|"), C = X.ramp || (X.ramp = new Map()); if(C.has(key)) return C.get(key);
  const Y = X.Y, T = topParts(d), {n, r, half, tip} = T, small = d.L < 34 ? 0.86 : 1, lane = half + CART.strip, size = k => RIG[k].map((v, i) => i ? v : v*small);
  const [hx, hy] = p.w.home, at = (x, y) => [hx + s.ux*x - s.uy*y, hy + s.uy*x + s.ux*y];
  const walls = Y.tm.filter(t => { const b = [1e9, 1e9, -1e9, -1e9]; for(const q of t.r[0]){ b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]); } return b[0] < hx + 100 && b[1] < hy + 100 && b[2] > hx - 100 && b[3] > hy - 100; });
  const roof = q => walls.some(t => insideRing(q, t.r[0]) && !t.r.slice(1).some(h => insideRing(q, h)));
  // whoever could be parked nearby, in every size this airline sends there
  if(!X.wide){ X.wide = new Map(); for(const o of X.stops) if(o.w){ X.wide.set(o.st.i + "|" + o.d.L.toFixed(1), o); } }
  const near = [...X.wide.values()].filter(o => o.st.i !== s.i && Math.hypot(o.st.x - s.x, o.st.y - s.y) < 110);
  const taken = (q, m) => near.some(o => inReach(o.d, {x: o.w.home[0], y: o.w.home[1], h: o.st.h}, q, m));
  // how far ahead the strip runs: to a wall it can come out of, or into the open
  const head = (y, from) => { for(let x = from; x < n + 60; x++){ const q = at(x, y); if(taken(q, 1.5)) return x - 3; if(roof(q)){ let e = x; while(e < x + 16 && roof(at(e + 1, y))) e++; return e; } } return n + 18; };
  // a building may hide the two ends of a line and nothing in between
  const line = (pts, r) => measure(roundLine(pts, r)), fits = (P, m = 1.7) => { let was = 0;                                       // 0 still inside, 1 out, 2 back in
    for(let t = 0; t <= P.len; t += 1.5){ const w = at(...along(P, t)); if(taken(w, m)) return false; if(roof(w)){ if(was === 1) was = 2; } else if(was === 2) return false; else was = 1; } return was > 0; };
  // driving under a jet bridge is fine, standing under one is not
  const spans = Y.jb.filter(l => l.some(q => Math.hypot(q[0] - hx, q[1] - hy) < 90)), under = v => { const [P, , S] = v.in[v.in.length-1]; return v.units.some(([, l, w, off]) => { const a = at(...along2(P, S - off)), b = at(...along2(P, S - off - l)); return spans.some(j => j.some((q, i) => i && segGap(a, b, j[i-1], q) < w/2 + 1.8)); }); };
  const o = {n: 0}, put = (k, v) => { if(under(v)){ o.skip = (o.skip || "") + k + " "; return; } const u = v.units[v.units.length-1], L = v.out[v.out.length-1]; if(L) L[2] += u[3] + u[1]/2; o[k] = v; o.n++; };
  /* Nose first up to the aircraft's side at x; then back out onto the strip and away ahead. */
  const nose = (k, x, side) => {
    const [l, w] = size(k), y = side*lane, x0 = head(y, side > 0 && x > 0 ? x - 2 : tip - 3); if(x0 < x + 9) return;
    const R = Math.min(6, lane - r - l*0.8 - 0.4), end = side*(r + 0.35), I = line([[x0, y], [x, y], [x, end]], Math.max(3.2, R)), B = line([[x - 6 - l*1.5, y], [x, y], [x, end]], Math.max(3.2, R)), A = line([[x - 6 - l*1.5, y], [x0, y]], 0), t = l*1.35;
    if(fits(I) && fits(A) && fits(B)) put(k, {units: [[k, l, w, 0]], in: [[I, 0, I.len]], out: [[B, B.len, t], [A, t, A.len]]}); };
  // the belt goes where the gap between wing and tailplane is widest; with the engines there, bags go straight from the carts
  let back = null; if(!T.rj){ const [l, w] = size("belt"); let m = -1; for(let x = T.wing[3][0]; x > T.tail[2][0]; x -= 0.2){ let g = 1e9; for(let y = r + 0.4; y < r + l + 3; y += 0.8) g = Math.min(g, outlineGap(T, x + w/2, y, false), outlineGap(T, x - w/2, y, false)); if(g > m + 0.01){ m = g; back = x; } } }
  nose("food", n - 5.4, 1);
  if(back !== null) nose("belt", back, 1);
  if(!hasBridge(Y, s)) nose("steps", n - 5.2, -1);
  // Round behind the tail and up the strip again: the baggage train by way of the hold, the fuel truck from ahead of the wing.
  const x0 = head(lane, tip - 3), [bl] = size("belt"), [tl, tw] = size("tug"), [fl, fw] = size("fuel");
  const yt = T.rj ? Math.max(T.ey + T.ew/2, T.ts) + 1.6 : r + 0.3 + bl + 0.6 + tw/2, from = [tip - 4, lane];
  if(x0 > tip + 12) for(const carts of small < 1 ? [2, 1] : [3, 2]){
    const long = tl + carts*(RIG.cart[0]*small + CART.hitch), stop = T.rj ? T.ex - 1 : back - 1.5, turn = [Math.min(back === null ? stop : back - 3, tip - 7), yt], xe = Math.min(stop - long, turn[0]) - 1.5, R = Math.min(5, (lane - yt)/2);
    const P = line([[x0, lane], from, turn, [xe - R, yt], [xe - R, lane], [x0, lane]], 5); if(!fits(P)) continue;
    // the last cart stops as near the hold as the line goes
    let best = 0, m = 1e9; for(let t = 0; t < P.len*0.7; t += 0.5){ const q = along(P, t), g = Math.hypot(q[0] - (back === null ? stop : back), q[1] - yt + 1.5); if(g < m){ m = g; best = t; } }
    const u = [["tug", tl, tw, 0]]; for(let i = 0; i < carts; i++) u.push(["cart", RIG.cart[0]*small, RIG.cart[1], tl + CART.hitch + i*(RIG.cart[0]*small + CART.hitch)]);
    const S = best + u[u.length-1][3] + RIG.cart[0]*small/2; put("bags", {units: u, in: [[P, 0, S]], out: [[P, S, P.len]]}); break; }
  { const yf = Math.min(lane - fw/2 - tw/2 - 0.8, Math.max(r + 0.35 + size("food")[0] + 0.9 + fw/2, half*0.62)), W = T.wing, edge = y => W[0][0] + (W[1][0] - W[0][0])*(y - W[0][1])/(W[1][1] - W[0][1]), front = edge(yf - fw/2) + 7.2, x2 = front + fl + 1, x1 = x2 + Math.max(2, (lane - yf)*1.2);
    if(x0 > x2 + 2){ const xe = -n - 1, R = Math.min(5.5, (lane - T.ts - 2)/2), P = line([[Math.max(x0, x1 + 3), lane], [x1, lane], [x2, yf], [front - 1.5, yf], [tip + 4, lane], [tip - 6, lane], [xe - 3, lane - 2*R], [xe - 3 - R*1.6, lane - 2*R], [xe - 3 - R*1.6, lane], [x0, lane]], 6);
      if(fits(P)){ let S = 0, m = 1e9; for(let t = 0; t < P.len/2; t += 0.25){ const q = along(P, t), g = Math.hypot(q[0] - front, q[1] - yf); if(g < m){ m = g; S = t; } } put("fuel", {units: [["fuel", fl, fw, 0]], in: [[P, 0, S]], out: [[P, S, P.len]]}); } } }
  // The pushback tug waits nose to nose, on a towbar.
  { const [l, w] = RIG.push, f = n + CART.bar; let x = f + l; while(x < n + 45 && !roof(at(x, 0))) x++; const P = line([[Math.min(x, n + 22) + l, 0], [f, 0]], 0); const c = {units: [["push", l, w, 0]], in: [[P, 0, P.len]], out: [], track: tugTrack(X, p, f + l/2)}; const G = (c.home = tugHome(p, c.track[c.track.length-1], l))[1]; o.push = c;
    for(let t = G[1]; t < G[2]; t += 2) if(taken(along2(G[0], t), 1.6)){ G[2] = Math.max(G[1] + 6, t - 3); break; } }
  C.set(key, o); return o;
}
/* Does the map draw a jet bridge to this stand's front left door? */
function hasBridge(Y, s){
  if(s.jb === undefined){ const x = s.x - s.ux*1.7 + s.uy*3, y = s.y - s.uy*1.7 - s.ux*3; s.jb = Y.jb.some(l => [l[0], l[l.length-1]].some(e => Math.hypot(e[0] - x, e[1] - y) < 20)); }
  return s.jb;
}

/* Who comes when. Minutes from the start of the visit; `W` is how long it lasts. A
   quick turn squeezes the same order into less, and a long stay is served twice:
   once on the way in and once on the way out. */
function crewTimes(W){
  const o = [], add = (k, a, b) => o.push([k, a, b]);
  if(W < 6) return o;
  const day = (B, W) => { const k = Math.min(1, W/34), full = W >= 18;
    add("steps", B + 0.2, B + W - 1); add("belt", B, B + W - 1.3); if(!full){ add("bags", B + 1, B + W - 3); return; }
    add("bags", B + 1, B + 8.5*k); add("food", B + 2.2, B + 10.6*k); add("fuel", B + 12.4*k, B + W - 3.4); add("bags", B + 14.4*k, B + W - 5.2); };
  if(W <= 85) day(0, W); else { add("steps", 0.2, 12); add("belt", 0, 11); add("bags", 1, 9); day(W - 40, 40); }
  return o;
}
const legTime = (L, v) => Math.abs(L[2] - L[1])/(L[3] || (L[2] < L[1] ? CART.back : v))/60;
/* Where a vehicle's front is after `u` minutes of these legs, or null when it has finished. */
function onLegs(legs, u, v){ for(const L of legs){ const T = legTime(L, v); if(u < T){ const f = u/T; return [L[0], L[1] + (L[2] - L[1])*f*f*(3 - 2*f)]; } u -= T; } return null; }
function crewPose(out, units, P, s, put, seen){
  units.forEach(([k, l, w, off], i) => { const a = along2(P, s - off - l*0.2), b = along2(P, s - off - l*0.8), h = Math.atan2(a[1] - b[1], a[0] - b[0]), q = put((a[0] + b[0])/2, (a[1] + b[1])/2, h); q.k = k; q.i = i; q.l = l; q.w = w; q.a = seen(s - off - l/2); if(q.a > 0) out.push(q); });
}
/* Along a line, and straight on past either end of it. */
function along2(P, s){
  if(s >= 0 && s <= P.len) return along(P, s); const [a, b] = s < 0 ? [P.p[0], along(P, Math.min(P.len, 1))] : [P.p[P.p.length-1], along(P, Math.max(0, P.len - 1))], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, o = s < 0 ? s : P.len - s;
  return [a[0] + (b[0] - a[0])/L*o, a[1] + (b[1] - a[1])/L*o];
}
/* Out of sight at the end of its line, and all there a few metres on. */
const shows = m => Math.max(0, Math.min(1, m/CART.fade));
/* A visit's trips, less any that would be under a neighbour's wing as it pulls in or pushes back. */
function crewTrips(X, p, start, W){
  const C = standCrew(X, p), near = X.stops.filter(o => o.w && o !== p && o.st !== p.st && Math.hypot(o.st.x - p.st.x, o.st.y - p.st.y) < 120), out = [];
  for(const T of crewTimes(W)){ const c = C[T[0]]; if(!c) continue; const a = start + T[1], b = start + T[2] + 1.5;
    const met = near.some(o => (X.D ? [0] : [-1440, 0, 1440]).some(k => [[o.gone, o.gone + GROUND.push + 0.4], [o.dock - 0.8, o.dock]].some(([u, v]) => { u = Math.max(a, u + k); v = Math.min(b, v + k);
      for(let t = u; t < v; t += 0.12){ const q = whereAt(X, o, t - k); if(!q || q.z) continue; const L = []; tripPose(L, c, T, p, start, t); if(L.some(w => [-0.5, 0, 0.5].some(f => inReach(o.d, q, [w.x + Math.cos(w.h)*w.l*f, w.y + Math.sin(w.h)*w.l*f], 1.6)))) return true; } return false; })));
    if(!met) out.push(T); }
  return out;
}
function tripPose(out, c, [, a, b], p, start, t){
  if(t < start + a) return; const [hx, hy] = p.w.home, u = p.st, i = onLegs(c.in, t - start - a, CART.pace), o = t < start + b ? null : onLegs(c.out, t - start - b, CART.pace);
  if(t >= start + b && !o) return; const L = c.in[c.in.length-1], [P, s] = o || i || [L[0], L[2]], last = c.out[c.out.length-1][0];
  crewPose(out, c.units, P, s, (x, y, h) => ({n: a, x: hx + u.ux*x - u.uy*y, y: hy + u.uy*x + u.ux*y, h: h + u.h}), v => shows(o ? P === last ? P.len - v : 99 : v));
}
/* Everything serving stop `p` at minute `t`: [{k, x, y, h, l, w, a}], in the
   airport's metres; `a` is how much of it shows, `n` which visit and `i` its place in a train. */
function crewAt(X, p, t){
  if(!p.w || t > p.gone + 6) return [];
  const out = [], C = standCrew(X, p), [hx, hy] = p.w.home, u = p.st, spot = (x, y, h) => ({x: hx + u.ux*x - u.uy*y, y: hy + u.uy*x + u.ux*y, h: h + u.h}), start = (p.dock === undefined ? p.s : p.dock) + 1.2, W = p.e - 3 - start;
  if(t > start && t < p.e - 0.5) for(const T of p.crew || (p.crew = crewTrips(X, p, start, W))) tripPose(out, C[T[0]], T, p, start, t);
  // pushback: up to the nose, back with the aircraft, then home along the line it pushed down
  const off = p.gone + GROUND.push, c = C.push, T = legTime(c.in[0], CART.pace), come = p.e - 1 - T;
  if(t >= come && t < p.gone){ const [P, s] = onLegs(c.in, t - come, CART.pace) || [c.in[0][0], c.in[0][2]]; crewPose(out, c.units, P, s, spot, shows); if(out.length) out[out.length-1].bar = t > p.e - 1; }
  else if(t >= p.gone && t < off + 4){
    const [k, l, w] = c.units[0], f = p.d.L/2 + CART.bar;
    if(t < off){ const u = (t - p.gone)/GROUND.push*(c.track.length - 1), i = Math.floor(u), A = c.track[i], B = c.track[Math.min(i + 1, c.track.length - 1)], v = u - i; out.push({k, i: 0, l, w, a: 1, bar: true, x: A[0] + (B[0] - A[0])*v, y: A[1] + (B[1] - A[1])*v, h: turnTo(A[2], B[2], v)}); }
    else { if(p.clears === undefined) p.clears = (X.turn.get(p.st.i) || []).some(o => { let w = o.dock - p.gone; if(!X.D) w -= Math.round(w/1440)*1440; return o !== p && w > -5 && w < GROUND.push + 2; });
      const [R, G] = c.home, end = p.clears ? Math.min(34, G[2]) : G[2], g = onLegs([R, [G[0], G[1], end]], t - off, 3.4); if(g) crewPose(out, c.units, g[0], g[1], (x, y, h) => ({x, y, h}), v => g[0] === G[0] ? shows(end - l/2 - v) : 1); } }
  return out;
}
/* The tug holds the nose wheel by a bar and follows where it goes, as a trailer would, so it swings out as the nose does and never slides. */
function tugTrack(X, p, m){
  const g = p.d.L/2 - 4, o = [], N = 90, D = m - g; let c = null;
  for(let i = 0; i <= N; i++){ const v = whereAt(X, {w: p.w, st: p.st, gone: 0}, i/N*GROUND.push), x = v.x + Math.cos(v.h)*g, y = v.y + Math.sin(v.h)*g, h = c ? Math.atan2(y - c[1], x - c[0]) : v.h + Math.PI; c = [x - Math.cos(h)*D, y - Math.sin(h)*D]; o.push([...c, h]); }
  return o;
}
/* Then it backs off, turns, and goes in where it came out. */
function tugHome(p, [x, y, h], l){
  const s = p.st, on = m => [x + Math.cos(h)*m, y + Math.sin(h)*m], K = on(-13), up = m => [s.x + s.ux*m, s.y + s.uy*m], gap = q => Math.hypot(q[0] - s.x, q[1] - s.y);
  const lead = p.w.lead.filter(q => gap(q) < gap(K) - 9), to = lead[0] || up(0), turn = Math.atan2(to[1] - K[1], to[0] - K[0]) - h, b = h + Math.max(-1.6, Math.min(1.6, Math.atan2(Math.sin(turn), Math.cos(turn)))), far = [K[0] - Math.cos(b)*(l*1.5 + 9), K[1] - Math.sin(b)*(l*1.5 + 9)];
  const R = measure(roundLine([far, K, on(l/2)], 6)), G = measure(roundLine([far, K, ...lead, up(0), up(24)], 7));
  return [[R, R.len, l*1.4, 2.4], [G, l*1.4, G.len + l/2]];
}
