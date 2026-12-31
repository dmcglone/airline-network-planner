/* ----- one route, all of it -----
   What a route does used to be spread over the Network, Economics, Delays and Map
   tabs. This puts it on one card. On the Map tab the card is the panel beside the
   map; anywhere else it docks at the right of the page. It is read off the finished
   schedule and the models those tabs use, so it cannot disagree with them.

   The last part tries changes. Each is a full rebuild with the change in it,
   measured by editEffect(), which also reports an edit once you have made it. So
   the figure offered is the figure you then get. Nothing here writes to the
   schedule until you press the button. */

let RC = null;                  // {o, d}: the route on the docked card. On the Map tab it is mapMkt.
let rcGen = 0, rcFrom = null;   // which run of tries is current, and what had the focus before
const RC_WORTH = 250;           // dollars a day; less than this is not worth a change

/* A route is named from your base: PIT–BOS however it is stored. */
function routeEnds(o, d){
  const rank = c => STA.includes(c) ? ({Hub: 0, Focus: 1}[ROLE[c]] ?? 2) : 3, a = rank(o), b = rank(d);
  return b < a || (a === b && d < o) ? [d, o] : [o, d];
}
const routeMarket = (o, d) => { const k = pairKey(o, d); return M.markets.find(m => pairKey(m.a, m.b) === k); };

/* ----- what the models say about it ----- */
function routeFacts(o, d){
  const m = routeMarket(o, d); if(!m) return null;
  const mine = f => (f.o === o && f.d === d) || (f.o === d && f.d === o), E = econReady(), R = relOf(M);
  const on = R.byId || (R.byId = new Map(R.run.F.map((f, i) => [f.id, R.ok[i]])));
  const legs = M.flights.filter(mine).sort((a, b) => a.dep - b.dep)
    .map(f => ({f, seats: SPEC[f.t].seats, on: on.get(f.id), pax: E ? E.rev.boarded.get(f.id) || 0 : null}));
  const r = {o, d, m, legs, failed: !!(M.__econ && M.__econ.err), seats: legs.reduce((a, x) => a + x.seats, 0),
             onTime: legs.reduce((a, x) => a + x.on, 0)/legs.length, air: R.onTime, E};
  if(!E) return r;
  r.money = routeMoney().get(pairKey(o, d));
  // everyone on board: here for this route alone, or on the way somewhere else
  r.local = 0; r.conn = 0; const via = new Map();
  for(const opts of E.rev.itins.values()) for(const it of opts){
    if(!(it.flown > 0) || !it.legs.some(mine)) continue;
    if(!it.stops){ r.local += it.flown; continue; }
    r.conn += it.flown;
    const k = pairKey(it.legs[0].o, it.legs[it.legs.length-1].d); via.set(k, (via.get(k) || 0) + it.flown);
  }
  r.via = [...via].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => { const [a, b] = k.split("|"), near = a === o || a === d; return [near ? a : b, near ? b : a, n]; });
  return r;
}

/* ----- changes to try -----
   One flight a day more on each type that can reach, one fewer, one or all of a
   type swapped for the next size up or down, and stopping. `by` is flights a day
   each way by type; null is stopping. */
function routeTries(o, d){
  const m = routeMarket(o, d), out = [], has = Object.keys(m.mix).filter(t => m.mix[t] > 0);
  const fits = TYPES.filter(t => m.nm <= SPEC[t].rng).sort((a, b) => SPEC[a].seats - SPEC[b].seats), add = (say, by) => out.push({say, by});
  for(const t of fits) if((m.mix[t] || 0) < MAX_FREQ) add(m.mix[t] ? `Fly one more ${t} a day` : `Add ${article(t)} ${t} a day`, {[t]: 1});
  for(const t of has){
    if(m.freq > 1) add(`Fly one fewer ${t} a day`, {[t]: -1});
    const size = SPEC[t].seats, near = [fits.filter(g => SPEC[g].seats < size).pop(), fits.find(g => SPEC[g].seats > size)];
    for(const g of near) if(g){
      if((m.mix[g] || 0) < MAX_FREQ) add(m.mix[t] > 1 ? `Swap one ${t} for ${article(g)} ${g}` : `Swap the ${t} for ${article(g)} ${g}`, {[t]: -1, [g]: 1});
      if(m.mix[t] > 1 && (m.mix[g] || 0) + m.mix[t] <= MAX_FREQ) add(`Swap all ${m.mix[t]} ${t}s for ${g}s`, {[t]: -m.mix[t], [g]: m.mix[t]});
    }
  }
  add("Stop flying it", null);
  return out;
}
/* The change itself, used both to try it and to make it. A route between two of
   your stations is stored both ways and flown at the larger side, so both are set. */
function changeRoute(routes, o, d, by){
  if(!by){ removeMarket(routes, o, d); return; }
  const ways = [[o, d], [d, o]].map(([a, b]) => routes.filter(r => r.o === a && r.d === b)).filter(w => w.length);
  for(const t in by){
    const n = Math.max(0, Math.max(...ways.map(w => w.reduce((a, r) => a + (+r.mix[t] || 0), 0))) + by[t]);
    for(const w of ways) w.forEach((r, i) => { if(!i && n) r.mix[t] = n; else delete r.mix[t]; });
  }
}
function tryRoute(x, o, d){
  const m = trialBuild(() => changeRoute(state.routes, o, d, x.by));
  const types = new Set([...Object.keys(routeMarket(o, d).mix), ...Object.keys(x.by || {})]);
  const r = editEffect(M, m, new Set([pairKey(o, d)]), types, [o, d]);
  // It has to leave the airline able to fly everything it could before, with no more checks failing.
  const lack = r.aircraft.find(a => a.more > 0), short = m.totals.shortRots - M.totals.shortRots;
  r.no = r.fails[1] > r.fails[0] ? "breaks a check" : lack ? `leaves you ${fmt(lack.short)} ${lack.t} short`
    : short > 0 ? `leaves ${fmt(short)} more rotation${short === 1 ? "" : "s"} without an aircraft` : "";
  return r;
}
const rcTries = (o, d) => { if(netCache.m !== M) netCache = {m: M, map: new Map()};
  const k = "tries|" + pairKey(o, d); if(!netCache.map.has(k)) netCache.map.set(k, routeTries(o, d)); return netCache.map.get(k); };
/* One at a time with a breath between, so the page stays live. It stops when the
   card closes or the network changes, and a redraw picks up where it left off. */
function startRouteTries(o, d){
  const gen = ++rcGen, m = M, T = rcTries(o, d);
  const step = () => {
    if(gen !== rcGen || m !== M || $("#kpis").getAttribute("aria-busy") === "true") return;
    const x = T.find(x => !x.r); if(!x || !$(".rc-try")) return;            // done, or the card has gone
    try { x.r = tryRoute(x, o, d); } catch(err){ console.error("route try failed", err); x.r = {err: true, net: -Infinity, no: "could not be tried"}; }
    $(".rc-try").innerHTML = triesHTML(T);
    setTimeout(step, 30);
  };
  if(T.some(x => !x.r)) setTimeout(step, NET.fly ? 750 : 200);               // let the map finish moving first
}
const bestTry = T => T.filter(x => !x.r.no && x.r.net > RC_WORTH).sort((a, b) => b.r.net - a.r.net)[0];
const rcPill = x => x.r.err ? "" : `<span class="gi-pill ${x.r.no ? "" : x.r.net > RC_WORTH ? "ok" : x.r.net < -RC_WORTH ? "bad" : ""}">${netSgn(x.r.net, netK)} a day</span>`;
function triesHTML(T){
  const left = T.filter(x => !x.r).length;
  if(left) return `<p class="rv-checking">Trying ${fmt(T.length)} changes on your whole schedule… ${fmt(T.length - left)} done</p>`;
  const best = bestTry(T), rest = T.filter(x => x !== best).sort((a, b) => !!a.r.no - !!b.r.no || b.r.net - a.r.net);
  const row = x => `<li><span>${esc(x.say)}${x.r.no ? `<small>${esc(x.r.no)}</small>` : ""}</span>${rcPill(x)}</li>`;
  let h;
  if(best){
    const r = best.r, n = v => fmt(Math.abs(Math.round(v))), bits = [];
    if(Math.abs(r.pax) >= 1) bits.push(`${n(r.pax)} ${r.pax > 0 ? "more" : "fewer"} passengers a day across the airline.`);
    const of = way => r.aircraft.filter(a => a.d*way > 0).map(a => `${fmt(Math.abs(a.d))} ${esc(a.t)}`).join(" and "), uses = of(1), frees = of(-1);
    bits.push(uses ? `Takes ${uses} you have spare.` : "", frees ? `Frees ${frees}.` : "", uses || frees ? "" : "Takes no more aircraft.");
    h = `<div class="rc-best"><b>${esc(best.say)}</b>${rcPill(best)}<p>${bits.filter(Boolean).join(" ")}</p>`
      + `<button class="btn sm primary" data-rcdo="${T.indexOf(best)}">Make this change</button></div>`;
  } else h = `<p class="note">None of the ${fmt(T.length)} changes tried beats what you fly now.</p>`;
  return h + `<details class="rc-all"><summary>${best ? `The other ${fmt(rest.length)} tried` : "What was tried"}</summary><ul>${rest.map(row).join("")}</ul></details>`;
}

/* ----- drawing it ----- */
const pc0 = v => `${Math.round(v*100)}%`;
/* A day of departures one way: where in the day each leaves, and how full it goes. */
function rcWay(r, o, d){
  const L = r.legs.filter(x => x.f.o === o);
  const col = ({f, seats, pax, on}) => { const say = `${hhmm(f.dep)} ${o} to ${d}, ${flightNo(f.fn)}, ${f.t}. `
      + (pax === null ? "" : `${fmt(Math.round(pax))} of ${fmt(seats)} seats taken. `) + `On time ${pc0(on)} of days.`;
    return `<button class="rc-f${lvClass(f.t)}" style="left:${(f.dep/14.4).toFixed(2)}%" data-rcfly="${f.fn}" title="${esc(say)}" aria-label="${esc(say)}"><i style="height:${pax === null ? 0 : Math.round(pax/seats*100)}%"></i></button>`; };
  return `<div class="rc-way"><div class="rc-wl"><b>${o} → ${d}</b><span class="mono">${L.map(x => hhmm(x.f.dep)).join(" · ")}</span></div>`
    + `<div class="rc-trk">${L.map(col).join("")}</div></div>`;
}
function rcSeason(r){
  const s = seasonCurve(demandOf(r.o, r.d).season); if(!s) return "";
  const top = Math.max(...s.v), x = v => v.toFixed(1) + "×";
  return `<div class="rc-sea" role="img" aria-label="Passengers by month, busiest in ${s.peak}, quietest in ${s.trough}">${s.v.map((v, i) => `<span${v === s.peakX ? ' class="hi"' : ""} title="${DOT.months[i]}: ${x(v)} an average month"><i style="height:${Math.round(v/top*38)}px"></i>${DOT.months[i][0]}</span>`).join("")}</div>`
    + `<p class="note">Busiest in ${s.peak}, ${x(s.peakX)} an average month. Quietest in ${s.trough}, ${x(s.troughX)}.</p>`;
}
function routeCardHTML(o, d, docked){
  const r = routeFacts(o, d); if(!r) return "";
  const {m} = r, planes = state.fleet.filter(f => m.mix[f.t] > 0).sort((a, b) => sideDims(b).L - sideDims(a).L), long = Math.max(...planes.map(f => sideDims(f).L));
  const fig = (k, v, n, bad) => `<div><span class="rc-k">${k}</span><b${bad ? ' class="bad"' : ""}>${v}</b><small>${n}</small></div>`, wait = r.failed ? "—" : "…";
  const mk = marketOf(o, d), each = r.E ? r.local/2 : 0, by = r.E && r.seats ? n => n/r.seats*100 : null, src = {db1c: "", intl: " in the OAG and MIDT records", subthreshold: ", an estimate", estimated: ", an estimate"}[mk.src] || "";
  const worst = r.legs.reduce((a, x) => x.on < a.on ? x : a, r.legs[0]);
  const board = !r.E ? `<p class="note">${r.failed ? "The passenger model could not run." : "Working out who is on board…"}</p>`
    : `<div class="rc-bar" role="img" aria-label="${pc0(r.local/r.seats)} of seats taken by people flying only this route, ${pc0(r.conn/r.seats)} by people connecting"><i style="width:${by(r.local).toFixed(1)}%"></i><i class="cx" style="width:${by(r.conn).toFixed(1)}%"></i></div>`
      + `<div class="rc-leg"><span><i></i>Only this route <b>${fmt(Math.round(r.local))}</b></span><span><i class="cx"></i>Connecting <b>${fmt(Math.round(r.conn))}</b></span><span><i class="no"></i>Empty <b>${fmt(Math.max(0, Math.round(r.seats - r.local - r.conn)))}</b></span></div>`
      + (r.via.length && r.via[0][2] >= .5 ? `<p class="note">Most of the connections: ${r.via.filter(v => v[2] >= .5).map(([a, b, n]) => `<b>${a}–${b}</b> ${fmt(Math.round(n))}`).join(", ")}.</p>` : "");
  return `<div class="rc" data-rc="${o}|${d}"><div class="rc-top"><h3 tabindex="-1"><span class="code">${o}–${d}</span></h3><button class="btn sm" data-rcclose="1">Close</button></div>`
    + `<p class="rc-sub">${esc(cityName(o))} to ${esc(cityName(d))} · ${fmt(m.nm)} nm · ${hrsHM(r.legs[0].f.blk)} · ${fmt(m.freq)} a day each way</p>`
    + (docked ? `<canvas class="rc-map" role="img" aria-label="${o} to ${d} on the map"></canvas>` : "")
    + `<div class="rc-air">${planes.map(f => `<figure style="width:${(sideDims(f).L/long*(planes.length > 1 ? 47 : 82)).toFixed(1)}%">${liverySideView(f, 300, {flying: true})}<figcaption>${fmt(m.mix[f.t])}× ${esc(f.t)}</figcaption></figure>`).join("")}</div>`
    + `<div class="rc-figs">` + fig("Full", r.E ? pc0((r.local + r.conn)/r.seats) : wait, r.E ? `airline ${pc0(r.E.rev.lf)}` : "&nbsp;")
    +   fig("On time", pc0(r.onTime), `airline ${pc0(r.air)}`, r.onTime < r.air - .1)
    +   fig("After its costs", r.money ? moneyK(r.money.contrib) : wait, "a day, both ways", r.money && r.money.contrib < 0) + `</div>`
    + `<h4>Try a change <button type="button" class="gterm explain" data-explain="route">How it is tested</button></h4><div class="rc-try">${demandSettled && r.E ? triesHTML(rcTries(o, d)) : `<p class="rv-checking">${r.failed ? "Nothing can be tried without the passenger model." : "Waiting for the passenger figures…"}</p>`}</div>`
    + `<h4>The day</h4><div class="rc-day">${rcWay(r, o, d)}${rcWay(r, d, o)}<div class="rc-ax" aria-hidden="true"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div></div>`
    + `<p class="note">Local time where it leaves. The taller the fill, the fuller the flight.${r.legs.length > 2 && r.onTime - worst.on > .05 ? ` The ${hhmm(worst.f.dep)} from ${worst.f.o} is late most often: on time ${pc0(worst.on)} of days.` : ""}</p>`
    + `<h4>Who is on board</h4>${board}`
    + `<h4>Who wants to fly it</h4>` + (mk.pax > 0 ? `<p class="note"><b>${fmt(Math.round(mk.pax))}</b> passengers a day each way${src}.${r.E ? ` You carry <b>${fmt(Math.round(each))}</b> of them, ${pc0(each/mk.pax)}.` : ""}</p>` : `<p class="note">There are no figures for how many people fly between these two.</p>`) + rcSeason(r)
    + (r.money && r.money.estimated ? `<p class="note">Much of the demand behind this route is estimated, so treat its money as a rough guide.</p>` : "")
    + `<div class="rc-go">${docked ? `<button class="btn sm" data-rcmap="1">See it on the map</button>` : ""}${tab === "network" ? "" : `<button class="btn sm" data-rcedit="1">Change it by hand</button>`}</div></div>`;
}
/* The route over the ground, painted as the map paints it, with its aircraft on the way. */
function paintRoutePic(c, o, d){
  const w = c.clientWidth || 380, h = c.clientHeight || 180, dpr = Math.min(2, window.devicePixelRatio || 1), P = [];
  for(let i = 0; i <= 48; i++){ const p = gcPoint(o, d, i/48), m = merc(p.lon, p.lat); if(i) m[0] += 360*Math.round((P[i-1][0] - m[0])/360); P.push(m); }      // over 180 degrees it carries on
  const x = P.map(p => p[0]), y = P.map(p => p[1]), lo = [Math.min(...x), Math.min(...y)], hi = [Math.max(...x), Math.max(...y)];
  const k = Math.min(46, (w - 96)/Math.max(.01, hi[0] - lo[0]), (h - 64)/Math.max(.01, hi[1] - lo[1])), F = {w, h, k, x: (lo[0] + hi[0])/2 - w/2/k, y: (lo[1] + hi[1])/2 - h/2/k};
  paintLand(F, dpr, false, c);
  const g = c.getContext("2d"), at = p => [(p[0] - F.x)*k, (p[1] - F.y)*k]; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.lineCap = g.lineJoin = "round";
  g.beginPath(); P.forEach((p, i) => g[i ? "lineTo" : "moveTo"](...at(p))); g.strokeStyle = "rgba(18,30,40,.5)"; g.lineWidth = 4.5; g.stroke(); g.strokeStyle = "#FFD24A"; g.lineWidth = 2.2; g.stroke();
  for(const [ap, i, j] of [[o, 0, 6], [d, 48, 42]]){ const [X, Y] = at(P[i]), [u, v] = at(P[j]), s = Math.hypot(X - u, Y - v) || 1, own = STA.includes(ap);
    g.beginPath(); g.arc(X, Y, own ? 5 : 4, 0, 7); g.fillStyle = own ? getComputedStyle(document.documentElement).getPropertyValue("--paint") || "#fff" : "#fff"; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 1.8; g.stroke();
    const lx = X + (X - u)/s*24, ly = Y + (Y - v)/s*16; g.font = `700 17px "Barlow Condensed",sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.lineWidth = 4; g.strokeStyle = "rgba(18,30,40,.8)"; g.strokeText(ap, lx, ly); g.fillStyle = "#fff"; g.fillText(ap, lx, ly); }
  const big = Object.keys(routeMarket(o, d).mix).filter(t => SPEC[t]).sort((a, b) => sideDims(SPEC[b]).L - sideDims(SPEC[a]).L)[0], [X, Y] = at(P[24]), [u, v] = at(P[25]);
  freshArt(dpr); const s = planeArt(big, 38, "", dpr); g.translate(X, Y); g.rotate(Math.atan2(v - Y, u - X) + Math.PI/2); g.drawImage(s.c, -s.w/2, -s.y, s.w, s.h);
}
/* Put it in its host, keeping your place in it when only the figures changed. */
function putRouteCard(host, o, d, docked){
  const was = host.querySelector(".rc"), same = was && was.dataset.rc === o + "|" + d, top = host.scrollTop, open = same && !!host.querySelector(".rc-all[open]"), held = host.contains(document.activeElement);
  host.innerHTML = routeCardHTML(o, d, docked); host.scrollTop = same ? top : 0;
  if(open){ const a = host.querySelector(".rc-all"); if(a) a.open = true; }
  if(held) host.querySelector("h3").focus({preventScroll: true});
  const c = host.querySelector(".rc-map"); if(c) paintRoutePic(c, o, d);
  if(demandSettled && econReady()) startRouteTries(o, d);
}

/* ----- opening and closing ----- */
/* Called with every redraw. On the Map tab the panel beside the map takes over. */
function drawRouteCard(){
  const host = $("#routeCard"); if(!host) return;
  if(RC && !routeMarket(RC.o, RC.d)) closeRoute();                      // you stopped flying it
  if(RC && tab === "map"){ const {o, d} = RC; RC = null; showRouteOnMap(o, d); }
  const on = !!RC; host.hidden = !on; document.body.classList.toggle("rc-open", on);
  if(on) putRouteCard(host, RC.o, RC.d, true); else { host.innerHTML = ""; if(!mapMkt || tab !== "map") rcGen++; }
}
/* The money has arrived: fill it in wherever the card is. */
function routeMoneyIn(){ if(RC) drawRouteCard(); else if(tab === "map" && mapMkt && !APV) drawMapSide(); }
function openRoute(a, b){
  if(!routeMarket(a, b)) return; const [o, d] = routeEnds(a, b);
  if(tab === "map"){ if(APV) closeAirport(); showRouteOnMap(o, d); return; }
  if(!RC) rcFrom = document.activeElement;
  RC = {o, d}; drawRouteCard(); $("#routeCard h3").focus({preventScroll: true});
  if(!econReady()) scheduleEcon();
}
function closeRoute(){
  if(!RC) return; RC = null; drawRouteCard();
  if(rcFrom && rcFrom.isConnected) rcFrom.focus({preventScroll: true}); rcFrom = null;
}
function showRouteOnMap(o, d){
  const m = routeMarket(o, d); if(!m) return; mapMkt = m.a + "|" + m.b; mapSel = null; LIVE.sel = null;
  drawMap(); drawPlanes();
  if(!VIEW) return; const p = netAt(o), q = netAt(d), w = Math.max(5, Math.abs(p[0] - q[0])*1.5, Math.abs(p[1] - q[1])*1.6*VIEW.w/VIEW.h), h = w*VIEW.h/VIEW.w;
  flyView({x: (p[0] + q[0])/2 - w/2, y: (p[1] + q[1])/2 - h/2, w, h}, 600);
}
/* Clicks from the page's one delegated handler (events.js). */
function routeEvent(b){
  const D = b.dataset; if(!D) return false;
  if(D.route){ const [o, d] = D.route.split("|"); openRoute(o, d); return true; }
  const card = b.closest && b.closest(".rc"); if(!card) return false; const [o, d] = card.dataset.rc.split("|");
  if(D.rcclose){ if(RC) closeRoute(); else { mapMkt = null; drawMap(); } return true; }
  if(D.rcmap){ goTab("map"); return true; }
  if(D.rcedit){ reviewMarket(o, d); return true; }
  if(D.rcfly){ RC = null; mapMkt = null; mapSel = null; LIVE.sel = +D.rcfly; goTab("map"); return true; }
  if(D.rcdo){ const x = rcTries(o, d)[+D.rcdo]; if(!x || !x.r) return true;
    changeRoute(state.routes, o, d, x.by); rebuild(`${o}–${d}: ${x.say[0].toLowerCase()}${x.say.slice(1)}`); return true; }
  return false;
}
document.addEventListener("keydown", e => {
  if(e.key === "Escape" && RC && !welcomeOpen && !missionsOpen && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) closeRoute();
});
