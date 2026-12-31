/* ----- economics tab -----
   Costs from economics.js, revenue from revenue.js, joined here. Both derive
   from the finished schedule and neither feeds back into the engine, so
   nothing on this tab can move the acceptance metrics or the ten checks.

   Both models are memoised on the model object: revenueModel() builds every
   itinerary in the network twice (once for the unopposed ceiling) and a tab
   redraw must not pay that again. rebuild() replaces M, so the cache dies
   with it. */
function econOf(M){
  if(!M.__econ){
    try { M.__econ = {cost: econModel(M), rev: revenueModel(M)}; }
    catch(err){ console.error("economics failed", err); M.__econ = {err}; }
  }
  return M.__econ;
}

/* A route is `estimated` when more than a quarter of its revenue comes from
   markets with no measured demand — international, where the gravity model is
   scaled by a factor calibrated on the DB1C-domestic Caribbean. Saying a route
   loses money on that basis is a claim about the estimate, not the route. */
const EST_LIMIT = 0.25;

function econRoutes(E){
  const by = new Map();
  const rev = E.rev.legrev, est = E.rev.estrev, pax = E.rev.boarded;
  for(const {f, cost} of E.cost.flights){
    const k = pairKey(f.o, f.d);
    let a = by.get(k);
    if(!a){ a = {k, o:f.o, d:f.d, nm:f.nm, deps:0, seats:0, pax:0, rev:0,
                 est:0, direct:0, alloc:0, types:new Set()}; by.set(k, a); }
    a.deps++; a.types.add(f.t);
    a.seats += (SPEC[f.t] && SPEC[f.t].seats) || 0;
    a.pax += pax.get(f.id) || 0;
    a.rev += rev.get(f.id) || 0;
    a.est += est.get(f.id) || 0;
    a.direct += cost.direct; a.alloc += cost.allocated;
  }
  for(const a of by.values()){
    a.contrib = a.rev - a.direct;
    a.margin = a.rev > 0 ? a.contrib/a.rev : -1;
    a.lf = a.seats ? a.pax/a.seats : 0;
    a.estimated = a.rev > 0 ? a.est/a.rev > EST_LIMIT : true;
  }
  return [...by.values()].sort((x,y)=>x.contrib-y.contrib);
}

const money = n => (n<0?"−":"") + "$" + fmt(Math.abs(Math.round(n)));   // exact, for the Add route verdict

function drawEcon(){
  const E = econOf(M);
  if(E.err){ $("#econ").innerHTML =
    `<p class="note">The cost model could not run: ${esc(String(E.err))}</p>`;
    return; }
  // Nothing flown costs nothing and earns nothing, and every share of that is a division by none.
  if(!M.flights.length){
    $("#econKpis").innerHTML = `<p class="note">Nothing is flying yet. Add a route on the Network tab and what it costs and earns is worked out here.</p>`;
    for(const id of ["econBases", "econCost", "econStage", "econType", "econWorst", "econRouteNote", "econBest"]) $("#" + id).innerHTML = "";
    $("#econBasesPanel").hidden = true; return;
  }
  const C = E.cost, R = E.rev, T = C.totals;
  const contrib = R.stats.rev - T.direct, op = R.stats.rev - T.allocated;

  const kpi = (k,v,note,flag) =>
    `<div class="kpi${flag?" flag":""}"><div class="k">${esc(k)}</div>`
    + `<div class="v">${v}</div>`
    + (note?`<div class="knote">${esc(note)}</div>`:"") + `</div>`;
  $("#econKpis").innerHTML = [
    kpi("Revenue/day", moneyK(R.stats.rev),
        `${Math.round((1-R.stats.estRev/R.stats.rev)*100)}% measured`),
    kpi("Direct cost/day", moneyK(T.direct), "excludes ownership"),
    kpi("Contribution/day", moneyK(contrib),
        `${Math.round(contrib/R.stats.rev*100)}% of revenue`, contrib<0),
    kpi("Allocated cost/day", moneyK(T.allocated), "with ownership + overhead"),
    kpi("Operating result", moneyK(op), op<0?"loss":"profit", op<0),
    kpi("Load factor", (R.lf*100).toFixed(1)+"%",
        `ceiling ${(R.ceiling*100).toFixed(1)}% unopposed`),
    kpi("RASM", R.rasm.toFixed(2)+"¢", "per available seat mile"),
    kpi("CASM", C.casm.toFixed(2)+"¢", "fully allocated"),
    kpi("Yield", R.yield.toFixed(2)+"¢", "per revenue passenger mile"),
    kpi("Connecting", Math.round(R.stats.conn/R.stats.pax*100)+"%",
        `${fmt(Math.round(R.stats.conn))} of ${fmt(Math.round(R.stats.pax))} passengers`)
  ].join("");

  // contribution by base: every flight belongs to one rotation and so to one
  // base, so the bases add up to the contribution in the figures above
  const bases = new Map();
  for(const {f, cost} of C.flights){
    const b = bases.get(f.base) || bases.set(f.base, {b:f.base, rev:0, direct:0}).get(f.base);
    b.rev += R.legrev.get(f.id) || 0; b.direct += cost.direct;
  }
  const bl = [...bases.values()].map(x => Object.assign(x, {c: x.rev - x.direct,
    tails: M.rots.filter(r => r.base === x.b).length})).sort((x,y) => y.c - x.c);
  // one base is the figure above again, so the chart only shows from two
  $("#econBasesPanel").hidden = bl.length < 2;
  const lo = Math.min(0, ...bl.map(x => x.c)), hi = Math.max(0, ...bl.map(x => x.c)), span = (hi - lo) || 1;
  const zero = -lo / span * 100;
  $("#econBases").innerHTML = bl.map(x => {
    const w = Math.abs(x.c) / span * 100, left = x.c < 0 ? zero - w : zero, role = ROLE[x.b] || "P2P";
    return `<div class="bb-row" title="${esc(x.b)}: revenue ${moneyK(x.rev)}, direct cost ${moneyK(x.direct)} a day">`
      + `<span class="code">${esc(x.b)}</span>`
      + `<span><span class="chip${role === "Hub" ? " hub" : role === "Focus" ? " focus" : ""}">${esc(ROLE_SHORT[role] || role)}</span></span>`
      + `<span class="bb-track">${lo < 0 ? `<i class="bb-zero" style="left:${zero.toFixed(2)}%"></i>` : ""}`
      + `<i class="bb-bar${x.c < 0 ? " neg" : ""}" style="left:${left.toFixed(2)}%;width:${w.toFixed(2)}%"></i></span>`
      + `<span class="num mono${x.c < 0 ? " bad" : ""}">${moneyK(x.c)}</span>`
      + `<span class="dim bb-n">${fmt(x.tails)} aircraft</span></div>`;
  }).join("");

  // cost stack: overhead is listed so the shares add up to the whole
  const els = [["fuel","Fuel"],["crew","Crew"],["maint","Maintenance"],
               ["landing","Landing fees"],["handling","Ground handling"],
               ["own","Ownership"],["overhead","Overhead"]];
  const part = k => k === "overhead" ? T.allocated - T.direct - T.own : T[k];
  const topShare = Math.max(...els.map(([k]) => part(k) / T.allocated));
  let h = `<table><thead><tr><th>Cost element</th><th class="num">Per day</th>`
    + `<th class="num">¢/ASM</th><th>Share of fully allocated</th></tr></thead><tbody>`;
  for(const [k,label] of els){
    const s = part(k) / T.allocated;
    h += `<tr><td>${label}</td><td class="num mono">${moneyK(part(k))}</td>`
      + `<td class="num mono">${(part(k)/T.asm*100).toFixed(2)}</td>`
      + `<td style="width:38%"><span class="sharecell"><span class="tbar" style="width:${(s/topShare*82).toFixed(1)}%"></span>`
      + `<span class="mono dim">${Math.round(s*100)}%</span></span></td></tr>`;
  }
  h += `<tr><td><b>Direct</b></td><td class="num mono"><b>${moneyK(T.direct)}</b></td>`
    + `<td class="num mono"><b>${(T.direct/T.asm*100).toFixed(2)}</b></td><td></td></tr>`;
  h += `<tr><td><b>Fully allocated</b></td><td class="num mono"><b>${moneyK(T.allocated)}</b></td>`
    + `<td class="num mono"><b>${C.casm.toFixed(2)}</b></td><td></td></tr></tbody></table>`;
  $("#econCost").innerHTML = h;

  // unit cost against stage length — the curve the model exists to show
  const worst = Math.max(...C.byStage.map(b=>b.casm));
  h = `<table><thead><tr><th>Stage length</th><th class="num">Departures</th>`
    + `<th class="num">CASM ¢</th><th class="num">$/departure</th><th></th>`
    + `</tr></thead><tbody>`;
  for(const b of C.byStage){
    const label = b.hi > 1e8 ? `${fmt(b.lo)}+ nm` : `${fmt(b.lo)}–${fmt(b.hi)} nm`;
    h += `<tr><td>${label}</td><td class="num mono">${fmt(b.deps)}</td>`
      + `<td class="num mono">${b.casm.toFixed(2)}</td>`
      + `<td class="num mono">${fmt(Math.round(b.perDep))}</td>`
      + `<td style="width:38%"><span class="tbar" style="width:${(b.casm/worst*100).toFixed(1)}%"></span></td></tr>`;
  }
  h += `</tbody></table>`;
  $("#econStage").innerHTML = h;

  // by fleet type
  h = `<table><thead><tr><th>Type</th><th class="num">Departures</th>`
    + `<th class="num">Avg stage</th><th class="num">Block/dep</th>`
    + `<th class="num">$/departure</th><th class="num">CASM ¢</th>`
    + `<th>Rates from</th></tr></thead><tbody>`;
  for(const t of TYPES){
    const a = C.byType.find(x=>x.t===t); if(!a) continue;
    const r = econRate(t);
    h += `<tr><td class="mono">${t}</td><td class="num mono">${fmt(a.deps)}</td>`
      + `<td class="num mono">${fmt(Math.round(a.nm/a.deps))}</td>`
      + `<td class="num mono">${hrsHM(a.blk/a.deps)}</td>`
      + `<td class="num mono">${fmt(Math.round(a.allocated/a.deps))}</td>`
      + `<td class="num mono">${(a.allocated/a.asm*100).toFixed(2)}</td>`
      + `<td class="dim">${r?esc(r.f41):"—"}`
      + (r && r.flags.length?` <span class="chip bad" title="see tools/f41_rates.py">${esc(r.flags.join(", "))}</span>`:"")
      + `</td></tr>`;
  }
  h += `</tbody></table>`;
  $("#econType").innerHTML = h;

  // routes, worst first — the point of the tab
  const rows = econRoutes(E);
  const neg = rows.filter(r=>r.contrib<0);
  const negM = neg.filter(r=>!r.estimated);
  const N = 20;
  const routeRows = (rs, act) => rs.map(r=>
    `<tr data-pair="${esc(r.k)}"><td class="mono"><button class="linkbtn" data-route="${esc(r.k)}">${r.o}–${r.d}</button></td>`
    + `<td class="num mono">${fmt(r.deps)}</td>`
    + `<td class="num mono">${fmt(Math.round(r.nm))}</td>`
    + `<td class="num mono">${(r.lf*100).toFixed(0)}%</td>`
    + `<td class="num mono">${fmt(Math.round(r.rev/r.deps))}</td>`
    + `<td class="num mono">${fmt(Math.round(r.direct/r.deps))}</td>`
    + `<td class="num mono"${r.contrib<0?' style="color:var(--bad)"':""}>`
    + `${moneyK(r.contrib)}</td>`
    + `<td class="dim">${[...r.types].join(", ")}`
    + (r.estimated?` <span class="chip bad" title="More than a quarter of this route's revenue comes from markets with no measured demand, so this number is an estimate.">est</span>`:"")
    + `</td>` + (act ? cutCell(r) : "") + `</tr>`).join("");
  const head = `<table><thead><tr><th>Route</th><th class="num">Deps</th>`
    + `<th class="num">nm</th><th class="num">LF</th><th class="num">Rev/dep</th>`
    + `<th class="num">Cost/dep</th><th class="num">Contribution/day</th>`
    + `<th>Gauge</th>`;
  const losing = rows.slice(0,N).filter(r=>r.contrib<0);
  $("#econWorst").innerHTML = `<p class="note" id="cutProgress"></p>`
    + head + `<th>If you cut it</th><th></th></tr></thead><tbody>`
    + routeRows(losing, true) + `</tbody></table>`;
  startCutChecks(losing);
  $("#econBest").innerHTML = head + `</tr></thead><tbody>`
    + routeRows(rows.slice(-N).reverse()) + `</tbody></table>`;

  $("#econRouteNote").innerHTML =
    `<b>${fmt(neg.length)} of ${fmt(rows.length)} routes do not cover their `
    + `direct cost</b>, ${fmt(negM.length)} of them on measured demand.`;
}

/* Where the figures come from, with this airline's own counts in it. Help draws
   it, under How the model works. */
function econSourcesHTML(){
  const E = econOf(M); if(E.err) return `<p class="note">The cost model could not run: ${esc(String(E.err))}</p>`;
  const R = E.rev;
  const cal = (INTL.calibration||{});
  const ip = DEM.intlPax || {}, chk = ip.checkAgainstDB1C;
  const pctRev = v => Math.round(v/R.stats.rev*100);
  return `<p class="note"><b>Costs</b> are US DOT Form 41 Schedule `
    + `P-5.2 and P-6 joined to T-100, calendar 2025, domestic entities only, `
    + `peer set <span class="mono">${esc((ECON.meta||{}).peerSet||"?")}</span>. `
    + `Each element is a per-cycle plus a per-hour rate, which is why unit cost `
    + `falls with stage length. Form 41 cannot measure that split, because the `
    + `cross-carrier regression returns negative cycle fuel, so the level is `
    + `measured and only the shape is assumed, through `
    + `<span class="mono">cycleEquivHours</span>.</p><p class="note">`
    + `<b>Demand.</b> ${fmt(R.stats.real)} markets carry measured DB1C `
    + `origin-and-destination demand. `
    + (R.stats.intlMarkets
        ? `${fmt(R.stats.intlMarkets)} international markets use OAG and MIDT `
          + `ticketing records for 2025–26, as compiled in the published sheet `
          + (ip.url ? `<a href="${esc(ip.url)}" target="_blank" rel="noopener">PAX_DATA_2025-26</a>`
                    : `PAX_DATA_2025-26`)
          + `, and ${pctRev(R.stats.intlRev)}% of revenue rests on them. `
          + (chk ? `They are third-party figures. On the ${fmt(chk.markets)} US markets both `
                 + `sources cover, the sheet's passengers match DB1C at a median of `
                 + `×${chk.paxRatioMedian.toFixed(2)} and its fares run `
                 + `${Math.round((1-chk.fareRatioMedian)*100)}% lower. `
                 : "")
        : "")
    + `${fmt(R.stats.estMarkets)} international markets `
    + (R.stats.intlMarkets ? `the sheet does not list ` : "")
    + `are estimated: gravity demand scaled ×${INTL.demandFactor} from `
    + `${fmt((cal.markets)||0)} real Caribbean markets that DB1C counts as `
    + `domestic. Those routes are marked <span class="chip bad">est</span> and `
    + `${pctRev(R.stats.estRev)}% of revenue rests on them.</p><p class="note">`
    + `<b>Connections.</b> The schedule offers ${fmt(R.itineraries.nonstop)} `
    + `nonstop, ${fmt(R.itineraries.onestop)} one-stop and ${fmt(R.itineraries.twostop)} `
    + `two-stop itineraries. Each `
    + `fare is prorated across the legs that carried it by distance, so a `
    + `connecting passenger is counted once rather than once per leg. Market `
    + `share is quality-of-service against one rival of equal schedule quality; `
    + `load factor is an output of that, not a target.</p><p class="note">`
    + `<b>Two-stops.</b> A trip over two of your stations is offered only in a `
    + `measured market you give no nonstop or one-stop. Its rival is assumed to `
    + `fly the market nonstop once it has ${fmt(REV_RIVAL_NONSTOP_PAX)} passengers a `
    + `day each way, since the data does not say who flies what. Two-stop passengers `
    + `take only seats left empty after everyone else, so they never displace a `
    + `better fare: ${fmt(Math.round(R.stats.twoStop))} a day, `
    + `${pctRev(R.stats.twoStopRev)}% of revenue.</p>`;
}
