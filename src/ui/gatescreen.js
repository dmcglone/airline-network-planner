/* ================= THE GATE SCREEN =================
   The monitor over one gate: the next flight, the weather where it lands, and the
   upgrade and standby lists. It turns from one to the next by itself. src/gate.js
   says what is on it and src/weather.js makes up the weather.

   Drawn as the real ones are: flat bands, plain wide letters, tables and no
   pictures. The header with the city, the status and the gate stays put while the
   panel under it turns.

   Opened from the airport map it keeps the map's clock and its delays; from the
   Board it keeps the Board's. Picking a flight moves that clock to just before it. */

let GS = null;                    // the gate being shown: {ap, label, i, map, D, leave, page, auto, turn, t0, p0, speed}
const GS_PAGES = [["flight", "Flight"], ["weather", "Weather"], ["lists", "Upgrades"]], GS_TURN = 9000, GS_LEAD = 55, GS_FAST = 30;
const gsNow = () => GS.map ? smoothClock() : mod(GS.t0 + (performance.now() - GS.p0)/60000*GS.speed, 1440);

/* `at` is {ap, label} or, from the map, {ap, i}; `fn` is a flight to show. */
function openGate(at, fn){
  const map = at.i !== undefined, D = map ? mapDay() : $("#bIrr").checked ? dayOf(M, stormNow()) : null, ap = at.ap, G = gatesAt(ap); if(!G) return;
  const label = map ? ([...G].find(([, g]) => g.i === at.i) || [])[0] : at.label;
  // On a day with delays the map moves a flight whose gate is still taken.
  const leave = map && D ? airportDay(ap, D).stops.filter(p => p.st && p.st.i === at.i) : [...leavingFrom(ap, D).values()].filter(p => label && p.b.gDep === label);
  const key = p => map && D ? p.e : mod(loc(ap, p.e), 1440); leave.sort((a, b) => key(a) - key(b));
  const s = layoutOf(ap).st[map ? at.i : (G.get(label) || {}).i], name = label ? G.get(label).name : s && (s.name || s.same) || "";
  GS = {ap, label, map, D, leave, name, place: [cityName(ap), s ? apTerm(layoutOf(ap), s) : ""].filter(Boolean).join(", "), page: "flight", auto: !AP_CALM.matches, turn: performance.now(), t0: utcNowMin(), p0: performance.now(), speed: 1, air: {}, was: {}};
  if(!econReady()) scheduleEcon();
  const d = gsDialog(); d.style.cssText = gsPaint(liveryOf(state));
  d.setAttribute("aria-label", `${gateSaid(name)} at ${cityName(ap)}`);
  d.querySelector(".gs-h").innerHTML = `<b>${esc(gateSaid(name))}</b><span>${esc(GS.place)}</span>`;
  if(!d.open) d.showModal();
  const on = gsFlight(), want = fn && leave.find(p => p.b.fn === fn); if(want && on.p !== want) gsShow(fn); else if(want) GS.pick = fn;
  gsDraw(); clearInterval(GS.timer); GS.timer = setInterval(() => guard(gsDraw), 250);
}
/* The header is the airline's colour, darkened until white letters read on it. A
   colour as light as yellow keeps its brightness and takes dark letters. Below it
   every airline has navy, as most real gates do: it sits well under any colour. */
function gsPaint(lv){
  const own = lv.color, light = lvLum(lvRgb(own)) > 0.34, band = light ? own : lvTone(own, "#FFFFFF", 4.9, -1).hex, ink = light ? lvMix(own, "#0B0F14", 0.06) : "#FFFFFF", body = lvMix(band, "#0F3056", 0.05);
  const V = {band, ink, gate: lvMix(band, "#000000", light ? 0.84 : 0.72), body, foot: lvMix(body, "#000000", 0.6), soft: "#B4C5D6", line: "rgba(255,255,255,.2)", say: light ? ink : "#FFFFFF", "say-ink": light ? "#FFFFFF" : "#14202B", late: light ? "#FF9C8F" : "#B92318"};
  return Object.entries(V).map(([k, v]) => `--gs-${k}:${v}`).join(";") + `;--livery:${ink};--fin:${ink};--livery-ink:${band}`;
}
function gsDialog(){
  let d = $("#gateScreen"); if(d) return d;
  d = el("dialog", {id: "gateScreen", class: "gs"}, `<div class="gs-bar"><span class="gs-h"></span><button type="button" class="gterm explain" data-explain="gate">How this works</button><button class="btn sm" id="gsClose" autofocus>Close</button></div>`
    + `<div class="gs-tv"><div class="gs-scr"><div class="gs-top"></div><div class="gs-mid"></div><div class="gs-bot"><span class="gs-next"></span><span class="gs-clk"></span></div></div></div>`
    + `<div class="gs-ctl"><span class="seg" role="group" aria-label="What the screen shows">${GS_PAGES.map(([k, t]) => `<button data-gspage="${k}">${t}</button>`).join("")}</span><button class="btn sm" id="gsAuto"></button></div>`
    + `<div class="gs-day" role="group" aria-label="Flights from this gate"></div><p class="gs-note">The weather and the names are made up.</p>`);
  document.body.appendChild(d);
  d.addEventListener("close", () => { if(!GS) return; clearInterval(GS.timer); const map = GS.map; GS = null; if(map) wakeAirport(); });
  d.addEventListener("click", e => guard(() => { const b = e.target.closest("button"); if(e.target === d || (b && (b.id === "gsClose" || b.dataset.explain))){ d.close(); return; } if(!b || !GS) return;
    if(b.dataset.gspage){ GS.page = b.dataset.gspage; GS.auto = false; }
    else if(b.id === "gsAuto"){ GS.auto = !GS.auto; GS.turn = performance.now(); }
    else if(b.dataset.gsfn) gsShow(+b.dataset.gsfn);
    else if(b.dataset.gsnow){ GS.pick = 0; if(GS.map) LIVE.clock = null; else Object.assign(GS, {t0: utcNowMin(), p0: performance.now(), speed: 1}); }
    gsDraw(); }));
  return d;
}

/* ----- the clock and the flight ----- */
const gsWait = (p, now) => GS.map && GS.D ? p.e - dayClock(GS.D, now) : mod(p.e - now + GATE.stay, 1440) - GATE.stay;
/* The flight on the screen, minutes until it goes, and the one after it. A flight
   picked by hand keeps the screen, since on a late day two can leave minutes apart. */
function gsFlight(){
  const now = gsNow(), L = GS.leave.map(p => ({p, w: gsWait(p, now)})).filter(x => x.w >= -GATE.stay).sort((a, b) => a.w - b.w);
  const i = Math.max(0, L.findIndex(x => x.p.b.fn === GS.pick && x.w <= GS_LEAD + 1)), on = L[i] || {};
  return {now, p: on.p, w: on.w, next: L[i + 1]};
}
/* Move the clock to an hour or so before a flight, or to when the one before it has gone. */
function gsShow(fn){
  const L = GS.leave, p = L.find(x => x.b.fn === fn); if(!p) return; GS.pick = fn; const others = L.filter(x => x !== p).map(x => mod(p.e - x.e, 1440)), t = mod(p.e - Math.min(GS_LEAD, ...others.map(g => Math.max(1, g - GATE.stay - 1))), 1440);
  if(GS.map){ if(LIVE.left !== null) return; LIVE.clock = t; LIVE.at = performance.now(); if(LIVE.speed < GS_FAST){ LIVE.speed = GS_FAST; $("#liveSpeed").value = String(GS_FAST); } }
  else Object.assign(GS, {t0: t, p0: performance.now(), speed: GS_FAST});
}

/* ----- the screen ----- */
function gsDraw(){
  const d = $("#gateScreen"); if(!GS || !d) return;
  const {now, p, w, next} = gsFlight(), here = loc(GS.ap, now), put = (at, html) => { if(GS.was[at] === html) return false; GS.was[at] = html; d.querySelector(at).innerHTML = html; return true; };
  const people = p && gsPeople(p), open = people && w <= GATE.lists && w > 0 && people.first.list.length + people.standby.list.length > 0;
  if(GS.auto && performance.now() - GS.turn > GS_TURN){ const L = GS_PAGES.map(x => x[0]).filter(k => k !== "lists" || open); GS.page = L[(L.indexOf(GS.page) + 1) % L.length]; GS.turn = performance.now(); }
  put(".gs-top", gsHead(p, w, p && mod(here, 1440) + w >= 1440));
  put(".gs-clk", hhmm(Math.floor(here)));
  const day = x => mod(here, 1440) + x.w >= 1440 ? " tomorrow" : "";
  put(".gs-next", next ? `Next at this gate: ${esc(flightNo(next.p.b.fn))} ${esc(cityName(next.p.b.d))}, ${gsTimes(next.p).dep}${day(next)}` : p ? "Last flight here today" : "");
  put(".gs-mid", !p ? `<div class="gs-pg gs-idle">${GS.leave.length ? "No more flights here today" : "Nothing leaves from here"}</div>` : GS.page === "weather" ? gsWeather(p) : GS.page === "lists" ? gsLists(p, w, people) : gsAbout(p, w, day({w})));
  d.querySelectorAll("[data-gspage]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.gspage === GS.page)));
  $("#gsAuto").textContent = GS.auto ? "Pause" : "Play";
  put(".gs-day", (LIVE.left !== null && GS.map ? "" : `<button class="btn sm" data-gsnow="1">Now</button>`) + GS.leave.filter(x => !(GS.map && GS.D) || x.e < dayStart(GS.D) + 1440).map(x => `<button class="gs-f" data-gsfn="${x.b.fn}" aria-pressed="${x === p}"${LIVE.left !== null && GS.map ? " disabled" : ""}><span class="mono">${gsTimes(x).dep}</span> ${esc(x.b.d)}</button>`).join(""));
}
const gsPeople = p => { const E = econReady(); if(!E) return null; const C = GS.lists || (GS.lists = new Map()); if(!C.has(p.b.id)) C.set(p.b.id, gateLists(p.b, E.rev.boarded.get(p.b.id) || 0)); return C.get(p.b.id); };
/* The times to show, local. Under five minutes late is on time, as on the Board. */
const gsTimes = p => { const f = p.b, D = GS.D, out = D ? delayAt(D, p.q, true) : {late: 0, why: ""}, inn = D ? delayAt(D, p.q, false).late : 0;
  return Object.assign(out, {dep: hhmm(out.late ? f.dep + out.late : f.dep), arr: hhmm(f.arr + inn), inn}); };
const gsCell = (k, v, was) => `<div><span class="gs-k">${k}${was ? ` <s>${was}</s>` : ""}</span><span class="gs-v">${v}</span></div>`;
const gsRow = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`, gsMins = n => `${n} minute${n === 1 ? "" : "s"}`;
/* Where a flight stands: its word, the word's colour, and when it boards. */
function gsStand(p, w){
  const board = boardsAt(p.b.t, p.s, p.e), lead = p.e - board, call = finalCall(lead);
  return {board, lead, at: w <= 0 ? "past" : w <= call ? "final" : w <= lead ? "board" : "wait"};
}
function gsHead(p, w, tomorrow){
  const air = esc(String(state.brand || BRAND.name)), [kind, gate] = gateSaid(GS.name).split(/ (.*)/), box = `<div class="gs-gate" style="--n:${Math.max(2, gate.length)}"><span>${kind}</span><b>${esc(gate)}</b></div>`;
  if(!p) return `<div class="gs-who"><div class="gs-air1">${finUse(100)}<span>${air}</span></div></div>${box}`;
  const {at} = gsStand(p, w), late = gsTimes(p).late, to = cityName(p.b.d);
  const [cls, say] = at === "past" ? ["past", "Departed"] : at === "final" ? ["brd", "Final call"] : at === "board" ? ["brd", "Boarding"] : late ? ["late", `Delayed ${late < 100 ? late + " min" : durHM(late)}`] : ["go", tomorrow ? "Tomorrow" : "On time"];
  return `<div class="gs-who"><div class="gs-air1">${finUse(100)}<span>${air}</span><span class="gs-fn">${esc(flightNo(p.b.fn))}</span></div><div class="gs-city" style="--n:${Math.max(7, to.length)}">${esc(to)}</div></div><div class="gs-st ${cls}">${say}</div>${box}`;
}

function gsAbout(p, w, tomorrow){
  const f = p.b, ap = GS.ap, {board, lead, at} = gsStand(p, w), d = gsTimes(p), stay = p.e - p.s, x = gsSky(p), left = Math.max(1, Math.ceil(w)), till = Math.ceil(w - lead);
  const head = at === "past" ? "This flight has left" : at === "final" ? `Leaves in ${gsMins(left)}` : at === "board" ? `Now boarding, leaves in ${gsMins(left)}` : till <= 90 ? `Boards in ${gsMins(till)}` : `Boards at ${hhmm(loc(ap, board))}${tomorrow}`;
  const from = cityName(p.a.o), lands = hhmm(loc(ap, p.s)), storm = /^storm/.test(d.why) ? `Held by the storm at ${cityName(GS.D.storm.at)}. ` : "";
  const line = w <= 0 ? `Left at ${d.dep}.` : storm + (w <= stay ? `Your ${f.t} is at the gate.` : d.why && !storm ? `Waiting for its aircraft, due from ${from} at ${lands}.` : `Your ${f.t} arrives from ${from} at ${lands}.`);
  return `<div class="gs-pg gs-two"><div class="gs-main"><div><div class="gs-big">${head}</div><div class="gs-line">${esc(line)}</div></div>`
    + `<div class="gs-cells">${gsCell("Boards", hhmm(loc(ap, board)))}${gsCell("Departs", d.dep, d.late ? hhmm(f.dep) : "")}${gsCell("Arrives", d.arr, d.inn ? hhmm(f.arr) : "")}</div></div>`
    + `<dl class="gs-facts">${gsRow("Aircraft", esc(f.t))}${gsRow("Flight time", `${Math.floor(f.blkMin/60)} h ${Math.round(f.blkMin%60)} min`)}${gsRow("Weather there", `${wxIcon(x)}${x.f}°F`)}</dl></div>`;
}
/* The weather where a flight lands, when it lands or `h` hours after. */
function gsSky(p, h = 0){ const D = GS.D, t = (D ? D.arr[p.q] : p.b.depU + p.b.blkMin) + h*60; return Object.assign(weatherAt(p.b.d, D ? t : mod(t, 1440), D), {clock: loc(p.b.d, t)}); }
function gsWeather(p){
  const x = gsSky(p), on = 60 - mod(Math.round(x.clock), 60), later = [0, 3, 6, 9, 12].map(h => gsSky(p, h + on/60));
  return `<div class="gs-pg gs-two"><div class="gs-main"><div class="gs-big">When you land, ${gsTimes(p).arr}</div><div class="gs-temp">${wxIcon(x)}<b>${x.f}°F</b><span>${x.c}°C</span></div><div class="gs-sky">${x.say}<span>High ${x.hi}°, low ${x.lo}°</span></div></div>`
    + `<div class="gs-tab gs-later">${later.map(l => `<div><span>${hhmm(Math.round(l.clock))}</span><span>${wxIcon(l)}${l.say}</span><span>${l.f}°</span></div>`).join("")}</div></div>`;
}
function gsLists(p, w, L){
  const wait = t => `<div class="gs-pg gs-idle">${t}</div>`;
  if(!L) return wait("Working out who is on board…");
  if(w <= 0) return wait("This flight has gone");
  if(w > GATE.lists) return wait(`The lists open at ${hhmm(loc(GS.ap, p.e - GATE.lists))}`);
  const box = (title, x) => { const done = x.list.filter(n => n.at >= w), rest = x.list.filter(n => n.at < w), free = x.of - x.taken - (x.of < L.standby.of ? done.length : Math.min(done.length, x.left));
    return `<div class="gs-tab"><h3>${title}<span><b>${fmt(free)}</b> seat${free === 1 ? "" : "s"} left</span></h3>`
      + (x.list.length ? `<div class="gs-th"><span></span><span>Name</span><span>Seat</span></div>` : "")
      + (done.map(n => `<div class="ok"><span>Cleared</span><span>${n.name}</span><span>${n.seat}</span></div>`).join("") + rest.map((n, i) => `<div><span>${i + 1}</span><span>${n.name}</span><span></span></div>`).join("") || `<p>Nobody waiting</p>`) + `</div>`; };
  return `<div class="gs-pg gs-lists">${L.first.of ? box("First class upgrades", L.first) : ""}${box("Standby", L.standby)}</div>`;
}

/* The sky as a sign, in one colour like the rest of the screen. */
const WX_CLOUD = '<path d="M6.8 19a4.3 4.3 0 0 1-.7-8.5 5.9 5.9 0 0 1 11.3-.9A4.8 4.8 0 0 1 17 19z"/>', WX_WET = '<path d="M6.6 15a3.8 3.8 0 0 1-.5-7.5 5.6 5.6 0 0 1 10.7-.8A4.3 4.3 0 0 1 16.8 15z"/>';
const WX_SUN = '<circle cx="12" cy="12" r="4.6"/><path d="M12 1.8v3M12 19.2v3M1.8 12h3M19.2 12h3M4.8 4.8l2.1 2.1M17.1 17.1l2.1 2.1M19.2 4.8l-2.1 2.1M6.9 17.1l-2.1 2.1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>', WX_MOON = '<path d="M19.6 15.2A8.4 8.4 0 0 1 9 4.4a8.4 8.4 0 1 0 10.6 10.8z"/>';
function wxIcon(x){
  const body = x.sky === "clear" ? (x.up > 0 ? WX_SUN : WX_MOON)
    : x.sky === "few" ? `<g transform="translate(10.5 -.5) scale(.56)" opacity=".75">${x.up > 0 ? WX_SUN : WX_MOON}</g><g transform="translate(-.6 1.6)">${WX_CLOUD}</g>`
    : x.sky === "cloud" ? WX_CLOUD
    : x.sky === "rain" ? WX_WET + '<path d="M8 17.8l-1.3 3.4M12.4 17.8l-1.3 3.4M16.8 17.8l-1.3 3.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>'
    : WX_WET + '<path d="M12.9 12.4 8.6 18.3h2.9l-1 4.5 4.6-6.3h-3z" stroke="var(--gs-body)" stroke-width="1.1" paint-order="stroke"/>';
  return `<svg class="gs-ic" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${body}</svg>`;
}
