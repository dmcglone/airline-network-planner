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
    + `<table class="sronly"><caption>Flights on time by departure hour</caption><tbody>`
    + H.map(h => `<tr><th>${hh(h.i)}:00</th><td>${pct(h.p)}</td></tr>`).join("") + `</tbody></table>`;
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
    + `<div class="panel"><h2>Turn buffer <span class="sub">Extra minutes on the ground between flights, on every aircraft</span></h2>`
    + `<div class="pad"><p class="note" id="bufSays">Rebuilding the schedule with each…</p></div>`
    + `<div class="scroll"><table class="dl-buf"><thead><tr><th>Buffer</th><th class="r">On time</th><th class="r">Aircraft</th><th class="r">Gates</th><th class="r">Ownership /day</th><th class="r">Result /day</th><th></th></tr></thead>`
    + `<tbody>${steps.map(bufferRowHTML).join("")}</tbody></table></div></div>`
    + `<div class="panel"><h2>Aircraft that run late <span class="sub">The eight least punctual days of flying, in each base's local time</span></h2>`
    + `<div class="pad"><div class="tl-legend"><span><i class="tl-sw dt-key"></i>Flight, with its chance of being on time</span>`
    + `<span><i class="tl-sw dt-keyt"></i>Turn with under ${REL_TIGHT} minutes to spare</span></div>${delayTails(R)}</div></div>`;
  fillBuffers(steps);
}

function delaysEvent(b){
  if(!b || !b.dataset) return false;
  if(b.dataset.buffer !== undefined){
    const k = +b.dataset.buffer;
    guard(() => { if(k) state.buffer = k; else delete state.buffer; commitNow("turn buffer"); });
    toast(k ? `Every turn now has ${k} more minutes` : "Turn buffer removed"); return true; }
  if(b.dataset.rotfind){
    $("#rq").value = b.dataset.rotfind; $("#rStation").value = ""; $("#rType").value = ""; goTab("rot"); return true; }
  return false;
}

/* ----- the Board's simulated day: the middle one of the 200 ----- */
function dayDelay(f){
  const R = relOf(M), n = R.run.n;
  if(!R.at) R.at = new Map(R.run.F.map((f, i) => [f.id, i]));
  const i = R.at.get(f.id), j = relMidDay(R)*n + i, late = Math.round(R.run.late[j]);
  if(late < 5) return {late: 0, why: ""};
  // Named only when the aircraft's last flight is most of the reason.
  return {late, why: R.run.got[j] > late/2 ? `aircraft late from ${R.run.F[R.run.prev[i]].o}` : ""};
}
