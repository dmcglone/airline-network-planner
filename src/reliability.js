/* ---------- reliability ----------
   What happens to the finished schedule on ordinary days. Every rotation is
   flown REL_DAYS days in a row, each flight gets a delay of its own, and a late
   aircraft leaves late on its next flight unless the ground time absorbs it.
   Like economics.js and revenue.js this only reads the model.

   A flight's own delay is drawn from a curve fitted to the US Bureau of
   Transportation Statistics, all reporting carriers, January to October 2026:
   13.76% of flights were 15 minutes late or more from something other than a
   late aircraft, and those delays came to 9.73 minutes a flight. Knock-on delay
   is left out of the fit, because here it is the answer: it comes from this
   schedule's own turns. The curve is lognormal, the shape Lan, Clarke and
   Barnhart found fits best. reliability.py works out the two numbers.

   JUDGEMENT: `early`. BTS publishes nothing on delays under 15 minutes, and most
   flights land a little early. At 10, half of them land six minutes early or
   more. The example network is 74% on time at 10, 68% at 0 and 75% at 15.

   Mirrors reliability.py. verify.py flies the same schedule through both. */

const REL_DAYS = 200;
const REL_LATE = 15;           // minutes; the DOT's definition of late
const REL_DOORS = 25;          // minutes a connecting passenger needs from one aircraft to the other
const REL_TIGHT = 5;           // a turn with less than this to spare passes nearly everything on
const REL_OWN = {mu: 1.3576, s: 1.7058, early: 10, cap: 480};
/* The same BTS table, as the figures to compare against. On time is out of the
   flights that operated: 4,933,804 of 6,396,223. */
const REL_US = {onTime: 0.7714, passed: 0.4125};

/* A small seeded generator, so the same airline always gets the same 200 days
   and a changed figure means a changed schedule. */
function relRandom(seed){
  let a = seed | 0;
  return () => { a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* Fly it. `late[d*n + i]` is how late flight i was on day d, and `got` how much
   of that it was handed by the flight before. The overnight counts as a turn, so
   a day that ends badly enough reaches tomorrow morning. */
function flyDays(m, own = REL_OWN){
  const by = new Map();
  for(const f of m.flights){ if(!by.has(f.line)) by.set(f.line, []); by.get(f.line).push(f); }
  const F = [], prev = [], slack = [], lines = [];
  for(const r of m.rots){
    const L = (by.get(r.id) || []).sort((a, b) => a.depX - b.depX), at = F.length;
    if(!L.length) continue;
    L.forEach((f, i) => { const p = i ? i - 1 : L.length - 1;
      F.push(f); prev.push(at + p);
      slack.push(f.depX + (i ? 0 : 1440) - (L[p].depX + L[p].blkMin) - SPEC[r.t].turn); });
    lines.push({r, at, n: L.length});
  }
  const n = F.length, late = new Float64Array(n*REL_DAYS), got = new Float64Array(n*REL_DAYS);
  const rnd = relRandom(20260608);
  for(const {at, n: k} of lines){
    let behind = 0;                              // how late the aircraft came in
    for(let d = 0; d < REL_DAYS; d++) for(let i = at; i < at + k; i++){
      const z = Math.sqrt(-2*Math.log(1 - rnd()))*Math.cos(2*Math.PI*rnd());
      const handed = Math.max(0, behind - slack[i]);
      behind = handed + Math.min(own.cap, Math.exp(own.mu + own.s*z)) - own.early;
      got[d*n + i] = handed; late[d*n + i] = behind;
    }
  }
  return {F, prev, slack, lines, late, got, n};
}

/* The headline figures. A late flight's minutes are split between what it was
   handed and what was its own, the way BTS prorates causes. */
function relSummary(run){
  const {F, prev, slack, lines, late, got, n} = run, ok = new Float64Array(n), day = new Float64Array(REL_DAYS);
  let lates = 0, handed = 0, mine = 0;
  for(let d = 0; d < REL_DAYS; d++) for(let i = 0; i < n; i++){
    const x = late[d*n + i];
    if(x < REL_LATE){ ok[i]++; day[d]++; continue; }
    const g = got[d*n + i]; lates++; handed += g; mine += Math.max(0, x - g);
  }
  const hours = Array.from({length: 24}, () => ({n: 0, ok: 0}));
  F.forEach((f, i) => { ok[i] /= REL_DAYS; const h = hours[Math.floor(f.dep/60)]; h.n++; h.ok += ok[i]; });
  let turns = 0, tight = 0;
  const tails = lines.map(({r, at, n: k}) => { let s = 0, t = 0;
    for(let i = at; i < at + k; i++){ s += ok[i]; if(i > at){ turns++; if(slack[i] < REL_TIGHT){ t++; tight++; } } }
    return {r, at, n: k, onTime: s/k, tight: t}; });
  return {onTime: n ? 1 - lates/(n*REL_DAYS) : 1, passed: handed + mine ? handed/(handed + mine) : 0,
          turns, tight, hours, tails, ok, day};
}

/* Connecting passengers who find the doors closed, on an average day. A
   connection onto tomorrow's flight meets tomorrow's delay. */
function relMissed(run, itins){
  const {F, late, n} = run, at = new Map(F.map((f, i) => [f.id, i]));
  let conn = 0, missed = 0;
  for(const opts of itins.values()) for(const it of opts){
    if(!it.stops || !(it.flown > 0)) continue;
    const hops = [];
    for(let i = 0; i + 1 < it.legs.length; i++){
      const a = it.legs[i], b = it.legs[i+1], w = b.depX - (a.depX + a.blkMin), over = w < MCT ? 1 : 0;
      hops.push([at.get(a.id), at.get(b.id), w + over*1440, over]);
    }
    let bad = 0;
    for(let d = 0; d < REL_DAYS; d++){
      for(const [a, b, w, over] of hops){
        const e = (d + over) % REL_DAYS;
        if(w + Math.max(0, late[e*n + b]) - late[d*n + a] < REL_DOORS){ bad++; break; }
      }
    }
    conn += it.flown; missed += it.flown*bad/REL_DAYS;
  }
  return {conn, missed};
}

/* One schedule's 200 days, flown once and kept with it. */
function relOf(m){
  if(!m.__rel){ const run = flyDays(m); m.__rel = Object.assign({run}, relSummary(run)); }
  return m.__rel;
}

/* The middle day of the 200, for showing one day rather than an average. */
function relMidDay(R){
  if(R.mid == null) R.mid = [...R.day.keys()].sort((a, b) => R.day[a] - R.day[b] || a - b)[REL_DAYS >> 1];
  return R.mid;
}
