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

   flyStorm() flies one of those days again with an airport shut for some hours.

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
function relMissed(run, itins, days = REL_DAYS){
  // A delay of a flight's own is spent at the gate, so it leaves as late as the
  // later of what it was handed and how late it lands.
  const {F, late, got, n} = run, left = run.left || (q => Math.max(got[q], late[q])), at = new Map(F.map((f, i) => [f.id, i]));
  let conn = 0, missed = 0;
  for(const opts of itins.values()) for(const it of opts){
    if(!it.stops || !(it.flown > 0)) continue;
    const hops = [];
    for(let i = 0; i + 1 < it.legs.length; i++){
      const a = it.legs[i], b = it.legs[i+1], w = b.depX - (a.depX + a.blkMin), over = w < MCT ? 1 : 0;
      hops.push([at.get(a.id), at.get(b.id), w + over*1440, over]);
    }
    let bad = 0;
    for(let d = 0; d < days; d++){
      for(const [a, b, w, over] of hops){
        const e = (d + over) % REL_DAYS;
        if(w + left(e*n + b) - late[d*n + a] < REL_DOORS){ bad++; break; }
      }
    }
    conn += it.flown; missed += it.flown*bad/days;
  }
  return {conn, missed};
}

/* One schedule's 200 days, flown once and kept with it. */
function relOf(m){
  if(!m.__rel){ const run = flyDays(m); m.__rel = Object.assign({run}, relSummary(run)); }
  return m.__rel;
}

/* The middle day of the 200, for showing one day rather than an average. It has
   a day before it and enough after it for a storm to clear. */
function relMidDay(R){
  if(R.mid == null){
    const D = [...R.day.keys()].slice(1, REL_DAYS - STORM_DAYS + 2).sort((a, b) => R.day[a] - R.day[b] || a - b);
    R.mid = D[D.length >> 1];
  }
  return R.mid;
}

/* ---------- a storm ----------
   The middle day again, clock times and all, with one airport shut for a few
   hours. Nothing leaves it, and flights bound for it wait where they are, since
   a storm is forecast and a ground stop holds aircraft at their origin. Each
   flight keeps the luck it had, so every difference is the storm's.

   JUDGEMENT: what happens when it reopens. Flights go in the order they were
   ready, no faster each way than the airport's busiest hour in this schedule,
   and never slower than STORM_RATE an hour, until the queue has gone. Nothing is
   cancelled or diverted, so a long storm here looks worse than an airline would
   let it get. */
const STORM_DAYS = 4;          // the day before, the day itself, and two for it to clear
const STORM_RATE = 12;

/* The most flights in any sixty minutes of the day, wrapping past midnight. */
function busiestHour(times){
  const T = times.map(t => mod(t, 1440)).sort((a, b) => a - b), n = T.length;
  let best = 0;
  for(let i = 0, j = 0; i < n; i++){
    while(j < i + n && T[j % n] + (j >= n ? 1440 : 0) < T[i] + 60) j++;
    best = Math.max(best, j - i);
  }
  return best;
}

/* `storm` is {at, from, hrs}: an airport, an hour of its local day, and how long;
   null flies the day as it was. Times are minutes UTC, counted from the day the
   storm is on, and flight i of day k is at k*n + i, with the storm on day 1.
   Aircraft only meet in the queue at the shut airport, so flights are taken in
   the order they would use it. */
function flyStorm(run, day, storm){
  const {F, slack, lines, late: was, got: gave, n} = run, N = n*STORM_DAYS, base = (day - 1)*n;
  const dep = new Float64Array(N), arr = new Float64Array(N), late = new Float64Array(N), got = new Float64Array(N), hold = new Float64Array(N);
  const at = storm ? storm.at : null, shut = storm ? storm.from*60 - off(at) : 0, open = storm ? shut + storm.hrs*60 : 0;
  const queue = ts => ({free: open, gap: 60/Math.max(STORM_RATE, busiestHour(ts)), gone: false});
  const out = queue(F.filter(f => f.o === at).map(f => f.depX)), inn = queue(F.filter(f => f.d === at).map(f => f.depX + f.blkMin));
  const slot = (q, t) => { if(t < shut || q.gone) return t;
    if(t >= q.free){ q.gone = true; return t; }
    const s = q.free; q.free += q.gap; return s; };
  const heap = [], before = (a, b) => a.key - b.key || a.l - b.l;
  const push = x => { let i = heap.push(x) - 1;
    for(let p; i && before(heap[i], heap[p = (i - 1) >> 1]) < 0; i = p) [heap[i], heap[p]] = [heap[p], heap[i]]; };
  const pop = () => { const top = heap[0], x = heap.pop();
    if(heap.length){ heap[0] = x;
      for(let i = 0;;){ let c = 2*i + 1; if(c >= heap.length) break;
        if(c + 1 < heap.length && before(heap[c+1], heap[c]) < 0) c++;
        if(before(heap[c], heap[i]) >= 0) break;
        [heap[i], heap[c]] = [heap[c], heap[i]]; i = c; } }
    return top; };
  const next = (l, step, behind) => { const {at: a, n: k} = lines[l]; if(step >= k*STORM_DAYS) return;
    const d = Math.floor(step/k), i = a + step % k, q = d*n + i, own = was[base + q] - gave[base + q];
    const handed = step ? Math.max(0, behind - slack[i]) : gave[base + q];
    const ready = (d - 1)*1440 + F[i].depX + handed + Math.max(0, own), fly = F[i].blkMin + Math.min(0, own);
    push({key: ready + (F[i].d === at ? fly : 0), l, step, i, q, own, handed, ready, fly}); };
  for(let l = 0; l < lines.length; l++) next(l, 0, 0);
  while(heap.length){
    const x = pop(), f = F[x.i];
    const go = !storm ? x.ready : f.o === at ? slot(out, x.ready) : f.d === at ? slot(inn, x.ready + x.fly) - x.fly : x.ready;
    const wait = Math.max(0, go - x.ready);
    dep[x.q] = x.ready + wait; arr[x.q] = dep[x.q] + x.fly; got[x.q] = x.handed; hold[x.q] = wait; late[x.q] = x.handed + x.own + wait;
    next(x.l, x.step + 1, late[x.q]);
  }
  return {F, n, base, storm, shut, open, dep, arr, late, got, hold,
          left: q => dep[q] - ((Math.floor(q/n) - 1)*1440 + F[q % n].depX)};
}

/* What the storm did, against the same day without it. A flight counts as made
   late when it lands 15 minutes or more after it otherwise would have. It waited
   for the storm if that is at least half the reason; the rest were caught by an
   aircraft that had. `next` counts those planned for after 03:00 the next day. */
function stormSummary(run, W){
  const {F, n, base, late, hold, arr} = W, at = W.storm.at, hits = [], hours = [], places = new Set();
  let held = 0, longest = 0, waited = 0, away = 0, next = 0, last = null;
  for(let q = 0; q < late.length; q++){
    if(hold[q] >= 1){ held++; longest = Math.max(longest, hold[q]); }
    const extra = late[q] - run.late[base + q]; if(extra < REL_LATE - 1e-6) continue;
    const f = F[q % n], mine = hold[q] >= extra/2;
    hits.push(q); places.add(f.o).add(f.d); if(last === null || arr[q] > last) last = arr[q];
    if(mine) waited++;
    if(f.o !== at && f.d !== at) away++;
    const h = Math.max(0, Math.floor(((Math.floor(q/n) - 1)*1440 + f.depX + off(at))/60));   // the hour it should have left, on that airport's clock
    (hours[h] || (hours[h] = [0, 0]))[mine ? 0 : 1]++;
    if(h >= 27) next++;
  }
  places.delete(at);
  return {held, longest, late: hits.length, waited, away, hours, places: places.size, next, last};
}

/* The day the map and the Board show, with or without a storm. The plain one is
   kept with the schedule, and so is the last storm flown. */
function dayOf(m, storm){
  const R = relOf(m), key = storm ? `${storm.at}|${storm.from}|${storm.hrs}` : "";
  const C = m.__day || (m.__day = {});
  const slot = storm ? "storm" : "plain";
  if(!C[slot] || C[slot].key !== key) C[slot] = Object.assign({key}, flyStorm(R.run, relMidDay(R), storm));
  return C[slot];
}
