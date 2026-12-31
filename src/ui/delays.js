/* ----- delays -----
   How the schedule holds up on ordinary days (reliability.js), and what a few
   more minutes on the ground would buy. The first half reads the schedule and
   changes nothing. The turn buffer is a setting of the schedule, like spacing:
   Use rebuilds with it, and Undo takes it back. */

const BUFFER_STEPS = [0, 5, 10, 15, 20];
let bufGen = 0;
const pct = x => Math.round(x*100) + "%";
/* A rebuild moves the money by tens of thousands on its own, so no decimals. */
const roughly = v => v >= 1e6 ? moneyK(v) : v >= 1e3 ? `$${Math.round(v/1e3)}k` : `$${Math.round(v)}`;

/* The same network on turns `k` minutes longer than the least each type needs. */
function bufferTrial(k){
  const seen = M.__buffers || (M.__buffers = new Map());
  if(!seen.has(k)){
    const keep = state.buffer; let m;
    try{ if(k === (keep || 0)) m = M; else { state.buffer = k; m = build(); } }
    finally{ if(keep === undefined) delete state.buffer; else state.buffer = keep; }
    const {cost, rev} = econOf(m);           // econOf answers {err} if the money models fail
    seen.set(k, {onTime: relOf(m).onTime, need: m.totals.totalFleet, gates: m.totals.gates, fails: failsOf(m),
      short: m.totals.shortRots,               // the Fleet tab's count, so the two agree
      own: cost && !cost.uncosted.length ? cost.totals.own : null,
      op: cost && rev && !cost.uncosted.length ? rev.stats.rev - cost.totals.allocated : null});
  }
  return seen.get(k);
}

function delayKpis(R){
  const card = (k, v, note, title) => `<div class="kpi" title="${esc(title)}"><div class="k">${k}</div>`
    + `<div class="v">${v}</div><div class="knote">${note}</div></div>`;
  const E = econReady() && econOf(M).rev;
  if(E && !R.missed) R.missed = relMissed(R.run, E.itins);
  const c = R.missed;
  return card("On time", pct(R.onTime), `US airlines ${pct(REL_US.onTime)}`, "Flights less than 15 minutes late")
    + card("Knock-on", pct(R.passed), `of late minutes; US airlines ${pct(REL_US.passed)}`, "Share of late minutes that came from the aircraft's flight before")
    + card("Tight turns", fmt(R.tight), `of ${fmt(R.turns)} have under ${REL_TIGHT} minutes to spare`, "Daytime turns with almost nothing to absorb a late arrival")
    + card("Missed connections", !c ? "…" : c.conn ? fmt(c.missed) : "–", !c ? "working it out" : c.conn ? `a day, ${(c.missed/c.conn*100).toFixed(1)}% of connecting passengers` : "nobody connects here",
        `Passengers with under ${REL_DOORS} minutes left between aircraft`);
}

/* On time by the local hour a flight leaves in. Every hour is in the table that
   screen readers get; the picture names only its best and worst. */
function delayHours(R){
  const H = R.hours.map((h, i) => ({i, n: h.n, p: h.n ? h.ok/h.n : null})).filter(h => h.n >= 3);
  if(H.length < 2) return `<p class="note">Not enough flights to show a day.</p>`;
  const a = H[0].i, b = H[H.length-1].i, at = new Map(H.map(h => [h.i, h])), hh = i => String(i).padStart(2, "0");
  const best = H.reduce((x, h) => h.p > x.p ? h : x), worst = H.reduce((x, h) => h.p < x.p ? h : x);
  let bars = "";
  for(let i = a; i <= b; i++){ const h = at.get(i);
    bars += `<div class="dh-col"${h ? ` title="${hh(i)}:00 to ${hh(i)}:59 · ${pct(h.p)} on time · ${fmt(h.n)} flights"` : ""}>`
      + `<div class="dh-plot">${h ? `<i style="height:${(h.p*100).toFixed(1)}%"></i>${h === best || h === worst ? `<b${h === worst ? ` class="in"` : ""} style="bottom:${(h.p*100).toFixed(1)}%">${pct(h.p)}</b>` : ""}` : ""}</div>`
      + `<span>${(i - a) % 2 ? "" : hh(i)}</span></div>`; }
  return `<div class="dh" aria-hidden="true"><div class="dh-us" style="--at:${(REL_US.onTime*100).toFixed(1)}"><span>US airlines ${pct(REL_US.onTime)}</span></div>${bars}</div>`
    + `<div class="sronly"><table><caption>Flights on time by departure hour</caption><tbody>`
    + H.map(h => `<tr><th>${hh(h.i)}:00</th><td>${pct(h.p)}</td></tr>`).join("") + `</tbody></table></div>`;
}

function bufferRowHTML(k){
  const now = state.buffer || 0, t = M.__buffers && M.__buffers.get(k), base = M.__buffers && M.__buffers.get(0), on = k === now;
  const cell = v => `<td class="num">${v}</td>`, wait = `<span class="dim">…</span>`;
  const plus = (v, f) => v > 0 ? "+" + f(v) : v < 0 ? "−" + f(-v) : "–";
  return `<tr data-bufrow="${k}"${on ? ` class="on"` : ""}><td>${k ? `+${k} min` : "None"}</td>`
    + (t ? cell(`<b>${pct(t.onTime)}</b>`)
        + cell(`${fmt(t.need)}${t.short ? ` <span class="chip warn" title="Rotations you do not own an aircraft for">${fmt(t.short)} short</span>` : ""}`) + cell(fmt(t.gates))
        + ["own", "op"].map(x => cell(k && base && t[x] != null && base[x] != null ? plus(t[x] - base[x], roughly) : "–")).join("")
      : cell(wait).repeat(5))
    + `<td class="r">${on ? `<span class="chip ok">in use</span>` : `<button class="btn sm" data-buffer="${k}" aria-label="Use ${k} more minutes a turn"${t && !t.fails ? "" : " disabled"}>Use</button>`}</td></tr>`;
}

/* Said once every step has been tried: how far this airline is from the US figure. */
function bufferSays(steps){
  const T = steps.map(k => [k, bufferTrial(k)]), z = bufferTrial(0), us = REL_US.onTime;
  const hit = T.find(([, t]) => t.onTime >= us - 0.005), n = hit && hit[1].need - z.need;
  if(hit && !hit[0]) return `This schedule is as punctual as US airlines with no buffer at all.`;
  if(hit) return `<b>${hit[0]} more minutes a turn puts you about level with US airlines</b> and takes ${n > 0 ? `${fmt(n)} more aircraft` : "no more aircraft"}.`;
  const [k, t] = T[T.length-1];
  return `Even ${k} more minutes a turn leaves you at ${pct(t.onTime)}, against ${pct(us)} for US airlines.`;
}

/* Each step is a full rebuild, so they are worked out one at a time after the
   page is up. A newer draw or another tab stops the ones still waiting. */
function fillBuffers(steps){
  const gen = ++bufGen, m = M;
  const next = () => {
    if(gen !== bufGen || m !== M || tab !== "delays") return;
    if(!demandSettled){ setTimeout(next, 200); return; }        // the result needs the passengers
    const k = steps.find(k => !(M.__buffers && M.__buffers.has(k)));
    if(k === undefined){ const s = $("#bufSays"); if(s) s.innerHTML = bufferSays(steps); return; }
    guard(() => bufferTrial(k));
    if(!M.__buffers || !M.__buffers.has(k)) return;
    const row = $(`[data-bufrow="${k}"]`); if(row) row.outerHTML = bufferRowHTML(k);
    setTimeout(next, 0);
  };
  setTimeout(next, 30);
}

/* The aircraft that end up latest, each flight with its chance of being on time
   and each tight turn marked, because the tight turns are the reason. */
function delayTails(R){
  const DAY = 1440, wrap = m => ((m % DAY) + DAY) % DAY, X = m => (m/DAY*100).toFixed(3);
  const pieces = (a, b) => { const s = wrap(a), e = s + Math.min(DAY, b - a); return e <= DAY ? [[s, e]] : [[s, DAY], [0, e - DAY]]; };
  const worst = R.tails.filter(t => t.n > 1).sort((a, b) => a.onTime - b.onTime || (a.r.id < b.r.id ? -1 : 1)).slice(0, 8);
  if(!worst.length) return `<p class="note">No aircraft flies more than one flight.</p>`;
  return worst.map(({r, at, n, onTime, tight}) => {
    let bars = "";
    for(let i = at; i < at + n; i++){
      const f = R.run.F[i], s = loc(r.base, f.depX), e = s + f.blkMin, p = R.ok[i];
      const say = `${flightNo(f.fn)} · ${f.o}→${f.d} · leaves ${hhmm(f.dep)} ${f.o} · ${pct(p)} on time`;
      pieces(s, e).forEach(([x0, x1], j) => { bars += `<span class="dt-fl" style="left:${X(x0)}%;width:${X(x1 - x0)}%;--late:${Math.min(100, Math.round((1 - p)*160))}%" title="${esc(say)}">${j ? "" : Math.round(p*100)}</span>`; });
      if(i + 1 < at + n){ const g = R.run.slack[i+1], near = g < REL_TIGHT;
        for(const [x0, x1] of pieces(e, loc(r.base, R.run.F[i+1].depX)))
          bars += `<i class="dt-gnd${near ? " tight" : ""}" style="left:${X(x0)}%;width:${X(x1 - x0)}%" title="${esc(`On the ground at ${f.d}, ${near ? "nothing" : durHM(g)} to spare`)}"></i>`; }
    }
    return `<div class="tl-row dt-row"><div class="tl-lab"><button class="linkbtn mono" data-rotfind="${esc(r.id)}" title="Show on Rotations">${esc(r.id)}</button></div>`
      + `<div class="tl-track">${bars}</div><div class="tl-end"><b>${pct(onTime)}</b> <span class="mono dim">${fmt(tight)} of ${fmt(n - 1)} tight</span></div></div>`;
  }).join("");
}

function drawDelays(){
  const host = $("#delaysHost"); if(!host) return;
  if(!M.flights.length){ host.innerHTML = `<div class="panel"><div class="pad"><p class="note">Add a route first. There is nothing to fly yet.</p></div></div>`; return; }
  const R = relOf(M), now = state.buffer || 0, steps = [...new Set([...BUFFER_STEPS, now])].sort((a, b) => a - b);
  host.innerHTML = `<div class="panel"><h2>Delays <span class="sub">Your schedule flown for ${REL_DAYS} ordinary days. <button type="button" class="gterm explain" data-explain="delays">How this is worked out</button></span></h2>`
    + `<div class="pad"><div class="kpis dl-kpis">${delayKpis(R)}</div></div></div>`
    + `<div class="panel"><h2>Through the day <span class="sub">Flights on time, by the local hour they leave</span></h2><div class="pad">${delayHours(R)}</div></div>`
    + stormPanel()
    + `<div class="panel"><h2>Turn buffer <span class="sub">Extra minutes on the ground between flights, on every aircraft</span></h2>`
    + `<div class="pad"><p class="note" id="bufSays">Rebuilding the schedule with each…</p></div>`
    + `<div class="scroll"><table class="dl-buf"><thead><tr><th>Buffer</th><th class="r">On time</th><th class="r">Aircraft</th><th class="r">Gates</th><th class="r">Ownership /day</th><th class="r">Result /day</th><th></th></tr></thead>`
    + `<tbody>${steps.map(bufferRowHTML).join("")}</tbody></table></div></div>`
    + `<div class="panel"><h2>Aircraft that run late <span class="sub">The eight least punctual days of flying, in each base's local time</span></h2>`
    + `<div class="pad"><div class="tl-legend"><span><i class="tl-sw dt-key"></i>Flight, with its chance of being on time</span>`
    + `<span><i class="tl-sw dt-keyt"></i>Turn with under ${REL_TIGHT} minutes to spare</span></div>${delayTails(R)}</div></div>`;
  wireStorm();
  fillBuffers(steps);
}

function delaysEvent(b){
  if(!b || !b.dataset) return false;
  if(b.dataset.storm){
    const w = b.dataset.storm;
    if(w === "on"){ STORM = Object.assign({}, stormPick); logFirsts({storm: STORM.at}); }
    if(w === "off") STORM = null;
    if(w === "map" || w === "again") playStorm();
    else if(w === "pick"){ goTab("delays"); const p = $("#stormPanel"); if(p) p.scrollIntoView({block: "center"}); }
    else { stormChanged(); const n = $("#stBtns button"); if(n && tab === "delays") n.focus(); }
    return true; }
  if(b.dataset.buffer !== undefined){
    const k = +b.dataset.buffer;
    guard(() => { if(k) state.buffer = k; else delete state.buffer; commitNow("turn buffer"); });
    toast(k ? `Every turn now has ${k} more minutes` : "Turn buffer removed"); return true; }
  if(b.dataset.rotfind){
    $("#rq").value = b.dataset.rotfind; $("#rStation").value = ""; $("#rType").value = ""; goTab("rot"); return true; }
  return false;
}

/* ----- a storm -----
   A what-if: it shuts one airport for a few hours on the middle day, and the
   map and the Board show that day too. It is never part of the airline, so it is
   not saved, shared or undone, and a reload clears it. */
let STORM = null;                       // {at, from, hrs}
let stormPick = null;                   // the choice in the panel before it is sent
const STORM_FROM = [5, 21], STORM_HRS = [1, 2, 3, 4, 5, 6];
/* The storm, unless the airline has stopped flying to where it was. */
function stormNow(){ if(STORM && !(M.apStats[STORM.at] && M.apStats[STORM.at].dep)) STORM = null; return STORM; }
const movements = c => M.apStats[c].dep + M.apStats[c].arr;
const clockIn = (ap, t) => { const l = loc(ap, t); return hhmm(l) + (l >= 2880 ? " two days on" : l >= 1440 + 180 ? " the next day" : ""); };

function stormChoice(){
  const served = Object.keys(M.apStats).filter(c => AP[c] && M.apStats[c].dep).sort((a, b) => movements(b) - movements(a) || (a < b ? -1 : 1));
  if(!stormPick || !served.includes(stormPick.at)) stormPick = Object.assign({from: 16, hrs: 3}, stormPick, {at: served[0]});
  return served;
}
function stormPanel(){
  const served = stormChoice(), p = stormNow() || stormPick, bases = served.filter(c => STA.includes(c)), rest = served.filter(c => !STA.includes(c));
  const opt = (v, t, on) => `<option value="${esc(String(v))}"${on ? " selected" : ""}>${esc(t)}</option>`;
  const group = (l, cs) => cs.length ? `<optgroup label="${l}">${cs.map(c => opt(c, `${c} ${cityName(c)}`, c === p.at)).join("")}</optgroup>` : "";
  let from = ""; for(let h = STORM_FROM[0]; h <= STORM_FROM[1]; h++) from += opt(h, hhmm(h*60), h === p.from);
  return `<div class="panel" id="stormPanel"><h2>Storm <span class="sub">Shut one airport for a few hours. <button type="button" class="gterm explain" data-explain="storm">How this is worked out</button></span></h2>`
    + `<div class="toolbar st-ctl"><label>Airport <select id="stAt">${group("Your stations", bases)}${group("Everywhere else", rest)}</select></label>`
    + `<label>From <select id="stFrom">${from}</select></label>`
    + `<label>For <select id="stHrs">${STORM_HRS.map(h => opt(h, h === 1 ? "1 hour" : `${h} hours`, h === p.hrs)).join("")}</select></label>`
    + `<span id="stBtns">${stormButtons()}</span></div><div id="stormOut" aria-live="polite">${stormHTML()}</div></div>`;
}
const stormButtons = () => stormNow()
  ? `<button class="btn sm primary" data-storm="map">Watch it on the map</button> <button class="btn sm" data-storm="off">Clear the storm</button>`
  : `<button class="btn sm primary" data-storm="on">Send the storm</button>`;

function stormResult(){
  const W = dayOf(M, stormNow()), run = relOf(M).run;
  if(!W.sum) W.sum = stormSummary(run, W);
  const E = econReady() && econOf(M).rev;
  if(E && W.miss == null){
    // The storm's day and the two around it, with and without it.
    const P = dayOf(M, null); if(P.miss == null) P.miss = relMissed(P, E.itins, STORM_DAYS - 1).missed;
    W.miss = Math.round((relMissed(W, E.itins, STORM_DAYS - 1).missed - P.miss)*(STORM_DAYS - 1));
  }
  return W;
}
function stormHTML(){
  const st = stormNow(); if(!st) return "";
  const W = stormResult(), s = W.sum, at = esc(st.at);
  const card = (k, v, note, title) => `<div class="kpi" title="${esc(title)}"><div class="k">${k}</div><div class="v">${v}</div><div class="knote">${note}</div></div>`;
  if(!s.late) return `<div class="pad"><p class="note">No flight lands 15 minutes later because of it. ${s.held ? `${fmt(s.held)} waited, none for long.` : `Nothing uses ${at} in those hours.`}</p></div>`;
  const knock = s.late - s.waited;
  return `<div class="pad"><div class="kpis dl-kpis">`
    + card("Waited for it", fmt(s.held), `flights, the longest ${durHM(s.longest)}`, "Flights that could not leave, or could not come, until the airport reopened and the queue reached them")
    + card("Made late", fmt(s.late), `flights, ${fmt(knock)} by an aircraft the storm had delayed`, "Flights landing 15 minutes or more after they would have without the storm")
    + card("Missed connections", W.miss == null ? "…" : W.miss > 0 ? `+${fmt(W.miss)}` : fmt(Math.max(0, W.miss)), W.miss == null ? "working it out" : "passengers, on top of an ordinary day", `Passengers with under ${REL_DOORS} minutes left between aircraft`)
    + card("Still late the next day", s.next ? fmt(s.next) : "None", `${s.next ? "flights, the last landing" : "The last one lands"} at ${clockIn(st.at, s.last).replace(" the next day", "")}, ${at} time`, "Flights made late that were planned for after 03:00 the next day")
    + `</div>${stormHours(W)}<p class="note st-say">${s.away ? `${fmt(s.away)} of the ${fmt(s.late)} late flights never touch` : `Every late flight touches`} ${at}. `
    + `The delay reached ${fmt(s.places)} other airport${s.places === 1 ? "" : "s"}.</p></div>`;
}
/* Two rows on one clock and one scale: the flights that waited, and the ones
   their aircraft were late for afterwards. Two rows rather than two colours,
   because the page's colour is whatever livery you picked. */
function stormHours(W){
  const {hours, waited, late} = W.sum, st = W.storm, a = Math.min(st.from, hours.findIndex(Boolean));
  const b = Math.min(hours.length - 1, a + 23), beyond = hours.slice(b + 1).reduce((n, h) => n + (h ? h[0] + h[1] : 0), 0);
  const top = Math.max(1, ...hours.flatMap(h => h || [])), hh = i => String(mod(i, 24)).padStart(2, "0"), at = esc(st.at);
  const row = (j, name, n) => { let cols = "";
    for(let i = a; i <= Math.max(b, a + 5); i++){ const v = hours[i] ? hours[i][j] : 0, shut = i >= st.from && i < st.from + st.hrs;
      cols += `<div class="sh-col${shut ? " shut" : ""}" title="${hh(i)}:00 to ${hh(i)}:59 · ${fmt(v)} flight${v === 1 ? "" : "s"}${shut ? ` · ${at} shut` : ""}">`
        + `${v ? `<i style="height:${(v/top*80).toFixed(1)}%"></i>${v === top ? `<b style="bottom:${(v/top*80).toFixed(1)}%">${fmt(v)}</b>` : ""}` : ""}</div>`; }
    return `<div class="sh-lab"><b>${fmt(n)}</b> ${name}</div><div class="sh-row">${cols}</div>`; };
  let axis = ""; for(let i = a; i <= Math.max(b, a + 5); i++) axis += `<span>${(i - a) % 2 ? "" : hh(i)}</span>`;
  return `<div class="sh" aria-hidden="true"><div class="sh-cap">Flights made late, by the hour they should have left, ${at} time. Shaded: ${at} shut.</div>`
    + row(0, "waited for the storm", waited) + row(1, "caught by a late aircraft", late - waited)
    + `<div></div><div class="sh-axis">${axis}</div></div>` + (beyond ? `<p class="note">${fmt(beyond)} more after that.</p>` : "")
    + `<div class="sronly"><table><caption>Flights made late by the hour they should have left</caption><tbody>`
    + hours.map((h, i) => h ? `<tr><th>${hh(i)}:00</th><td>${h[0]} waited for the storm</td><td>${h[1]} caught by a late aircraft</td></tr>` : "").join("") + `</tbody></table></div>`;
}
/* Everything that shows the storm, after it changes. The controls stay put, so
   the one being used keeps its focus. */
function stormChanged(){
  const o = $("#stormOut"), b = $("#stBtns");
  if(b) b.innerHTML = stormButtons();
  if(o) o.innerHTML = stormHTML();
  if(typeof paintMapDay === "function") paintMapDay();
}
function wireStorm(){
  for(const id of ["stAt", "stFrom", "stHrs"]){ const e = $("#" + id); if(!e) continue;
    e.onchange = () => guard(() => {
      stormPick = {at: $("#stAt").value, from: +$("#stFrom").value, hrs: +$("#stHrs").value};
      if(STORM){ STORM = Object.assign({}, stormPick); stormChanged(); } }); }
}

/* ----- the day the Board shows ----- */
function dayDelay(f, leaving){
  const W = dayOf(M, stormNow()), n = W.n;
  if(!W.idx) W.idx = new Map(W.F.map((f, i) => [f.id, i]));
  const i = W.idx.get(f.id), q = n + i, late = Math.round(leaving ? W.left(q) : W.late[q]);
  if(late < 5) return {late: 0, why: ""};
  // Named only when it is most of the reason.
  return {late, why: W.hold[q] > late/2 ? `storm at ${W.storm.at}` : W.got[q] > late/2 ? `aircraft late from ${W.F[relOf(M).run.prev[i]].o}` : ""};
}
