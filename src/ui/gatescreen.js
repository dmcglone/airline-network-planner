/* ================= THE GATE SCREEN =================
   The monitor over one gate, in the airline's colours: the next flight, the weather
   where it lands, and the upgrade and standby lists. It turns from one to the next
   by itself. src/gate.js says what is on it and src/weather.js makes up the weather.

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
  d.querySelector(".gs-top").innerHTML = `<span class="gs-air1">${finUse(100)}<span>${esc(String(state.brand || BRAND.name))}</span></span><span class="gs-fn"></span><span>${esc(gateSaid(name))}</span>`;
  if(!d.open) d.showModal();
  const on = gsFlight(), want = fn && leave.find(p => p.b.fn === fn); if(want && on.p !== want) gsShow(fn); else if(want) GS.pick = fn;
  gsDraw(); clearInterval(GS.timer); GS.timer = setInterval(() => guard(gsDraw), 250);
}
/* The airline's colour fills the screen under white letters, darkened until they
   read. A colour as light as yellow would turn to mud, so it stays as it is, with
   dark letters and dark bands. */
function gsPaint(lv){
  const own = lv.color, T = liveryTones(own), tail = (lv.parts || {}).tail, light = lvLum(lvRgb(own)) > 0.34;
  const g = light ? own : lvTone(own, "#FFFFFF", 5.6, -1).hex, ink = light ? lvMix(own, "#000000", 0.1) : "#FFFFFF", foot = light ? ink : lvMix(g, "#000000", 0.66);
  const V = {g, ink, foot, "foot-ink": light ? lvMix(own, "#FFFFFF", 0.7) : ink, top: light ? ink : "#FFFFFF", head: light ? own : T.light, livery: light ? own : T.light, "livery-ink": light ? ink : T.lightInk, fin: tail ? liveryTones(tail)[light ? "dark" : "light"] : "initial",
    lift: lvMix(g, "#FFFFFF", light ? 0.72 : 0.93), soft: lvMix(g, ink, light ? 0.24 : 0.14), line: lvMix(g, ink, 0.66), call: light ? ink : "#FFD24A", "call-ink": light ? own : "#2A1D00"};
  return Object.entries(V).map(([k, v]) => `--${/^(livery|livery-ink|fin)$/.test(k) ? k : "gs-" + k}:${v}`).join(";");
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
  put(".gs-fn", p ? esc(flightNo(p.b.fn)) : "");
  put(".gs-clk", hhmm(Math.floor(here)));
  const day = x => mod(here, 1440) + x.w >= 1440 ? " tomorrow" : "";
  put(".gs-next", next ? `Next at this gate: ${esc(flightNo(next.p.b.fn))} ${esc(cityName(next.p.b.d))}, ${gsTimes(next.p).dep}${day(next)}` : "");
  const fresh = put(".gs-mid", !p ? `<div class="gs-pg gs-idle">${finUse(100)}<span>${GS.leave.length ? "No more flights here today" : "Nothing leaves from here"}</span></div>` : GS.page === "weather" ? gsWeather(p) : GS.page === "lists" ? gsLists(p, w, people) : gsAbout(p, w, day({w})));
  if(fresh && p && GS.page === "weather") paintSky(d.querySelector("canvas"), GS.sky, p.b.d, topPaint(dimsOf(p.b.t), p.b.t).tips);
  d.querySelectorAll("[data-gspage]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.gspage === GS.page)));
  $("#gsAuto").textContent = GS.auto ? "Pause" : "Play";
  put(".gs-day", (LIVE.left !== null && GS.map ? "" : `<button class="btn sm" data-gsnow="1">Now</button>`) + GS.leave.filter(x => !(GS.map && GS.D) || x.e < dayStart(GS.D) + 1440).map(x => `<button class="gs-f" data-gsfn="${x.b.fn}" aria-pressed="${x === p}"${LIVE.left !== null && GS.map ? " disabled" : ""}><span class="mono">${gsTimes(x).dep}</span> ${esc(x.b.d)}</button>`).join(""));
}
const gsPeople = p => { const E = econReady(); if(!E) return null; const C = GS.lists || (GS.lists = new Map()); if(!C.has(p.b.id)) C.set(p.b.id, gateLists(p.b, E.rev.boarded.get(p.b.id) || 0)); return C.get(p.b.id); };
/* The times to show, local. Under five minutes late is on time, as on the Board. */
const gsTimes = p => { const f = p.b, D = GS.D, out = D ? delayAt(D, p.q, true) : {late: 0, why: ""}, inn = D ? delayAt(D, p.q, false).late : 0;
  return Object.assign(out, {dep: hhmm(out.late ? f.dep + out.late : f.dep), arr: hhmm(f.arr + inn), inn}); };
const gsCell = (k, v, was) => `<div><span class="gs-k">${k}</span><span class="gs-v">${was ? `<s>${was}</s> ` : ""}${v}</span></div>`;
const gsCity = (name, more) => `<div class="gs-city" style="--n:${Math.max(7, name.length)}">${esc(name)}</div>${more || ""}`;

function gsAbout(p, w, tomorrow){
  const f = p.b, ap = GS.ap, board = boardsAt(f.t, p.s, p.e), lead = p.e - board, D = GS.D, d = gsTimes(p), stay = p.e - p.s, to = cityName(f.d);
  const [cls, say] = w <= 0 ? ["past", "Departed"] : w <= finalCall(lead) ? ["brd", "Final call"] : w <= lead ? ["brd", "Boarding"] : d.late ? ["late", `Delayed ${d.late < 100 ? d.late + " minutes" : durHM(d.late)}`] : tomorrow ? ["go", "Tomorrow"] : ["go", "On time"];
  const from = cityName(p.a.o), lands = hhmm(loc(ap, p.s)), storm = /^storm/.test(d.why) ? `Held by the storm at ${cityName(D.storm.at)}. ` : "";
  const line = w <= 0 ? `Left at ${d.dep}.` : storm + (w <= stay ? `Your ${f.t} is at the gate.` : d.why && !storm ? `Waiting for its aircraft, due from ${from} at ${lands}.` : `Your ${f.t} arrives from ${from} at ${lands}.`);
  const air = GS.air[f.t] || (GS.air[f.t] = liverySideView(state.fleet.find(x => x.t === f.t) || SPEC[f.t], 900));
  return `<div class="gs-pg gs-about">${gsCity(to)}<div class="gs-st ${cls}">${say}</div>`
    + `<div class="gs-cells">${gsCell("Boards", hhmm(loc(ap, board)))}${gsCell("Departs", d.dep, d.late ? hhmm(f.dep) : "")}${gsCell("Arrives", d.arr, d.inn ? hhmm(f.arr) : "")}</div>`
    + `<div class="gs-line">${esc(line)}</div><div class="gs-plane" aria-hidden="true">${air}</div></div>`;
}
function gsWeather(p){
  const f = p.b, D = GS.D, lands = D ? D.arr[p.q] : f.depU + f.blkMin, x = GS.sky = weatherAt(f.d, D ? lands : mod(lands, 1440), D);
  return `<div class="gs-pg gs-wx"><div>${gsCity(cityName(f.d))}<div class="gs-line">When you land, ${gsTimes(p).arr}</div>`
    + `<div class="gs-temp">${x.f}°<small>F</small> <i>${x.c}°C</i></div><div class="gs-sky">${x.say}</div><div class="gs-cells">${gsCell("High", x.hi + "°")}${gsCell("Low", x.lo + "°")}</div></div>`
    + `<div class="gs-win"><canvas role="img" aria-label="${x.say}, through an aircraft window"></canvas></div></div>`;
}
function gsLists(p, w, L){
  const wait = t => `<div class="gs-pg gs-idle"><span>${t}</span></div>`;
  if(!L) return wait("Working out who is on board…");
  if(w <= 0) return wait("This flight has gone");
  if(w > GATE.lists) return wait(`The lists open at ${hhmm(loc(GS.ap, p.e - GATE.lists))}`);
  const box = (title, x) => { const done = x.list.filter(n => n.at >= w), rest = x.list.filter(n => n.at < w);
    return `<div class="gs-list"><b>${title}</b><span class="gs-k">${fmt(x.taken + (x.of < L.standby.of ? done.length : Math.min(done.length, x.left)))} of ${fmt(x.of)} seats taken</span>`
      + (done.map(n => `<div class="ok"><span>${n.name}</span><span>Cleared</span><span>${n.seat}</span></div>`).join("") + rest.map((n, i) => `<div><span>${i + 1}. ${n.name}</span><span>Waiting</span><span></span></div>`).join("") || `<p>Nobody waiting</p>`) + `</div>`; };
  return `<div class="gs-pg gs-lists">${L.first.of ? box("Upgrades to First", L.first) : ""}${box("Standby", L.standby)}</div>`;
}

/* ----- the view on the weather screen -----
   What a window seat shows on the way down: sky by the sun's height there, cloud by
   the weather, the country below and the end of the wing in the type's paint. */
const SKY = [[-0.3, "#04070F", "#0A1122", "#131D33"], [-0.1, "#0D1630", "#2A3157", "#5D4A63"], [0, "#2B437A", "#A2759A", "#F09A5C"], [0.12, "#4B7DBE", "#A9BEDB", "#FBD9A6"], [0.35, "#2F78C4", "#79B3E4", "#D3E8F5"], [1, "#1F68BC", "#66A9E2", "#CBE4F5"]];
function skyAt(up){ let i = 1; while(i < SKY.length - 1 && SKY[i][0] < up) i++; const a = SKY[i-1], b = SKY[i], t = Math.max(0, Math.min(1, (up - a[0])/(b[0] - a[0]))); return [1, 2, 3].map(k => lvMix(b[k], a[k], t)); }
function paintSky(c, x, ap, tips){
  if(!c) return; const dpr = Math.min(2, window.devicePixelRatio || 1), W = c.width = Math.max(40, Math.round(c.clientWidth*dpr)), H = c.height = Math.max(40, Math.round(c.clientHeight*dpr)), g = c.getContext("2d");
  let seed = 3; for(const k of ap) seed = seed*31 + k.charCodeAt(0); const r = relRandom(seed), day = Math.max(0, Math.min(1, (x.up + 0.12)/0.32)), wet = x.sky === "rain" || x.sky === "storm", dull = x.cover > 0.7 ? (x.cover - 0.45)*1.25 : 0, hor = H*0.62;
  const grey = lvMix(x.sky === "storm" ? "#3D4650" : wet ? "#77838D" : "#AEB9C2", "#0B1018", 0.12 + 0.88*day), S = skyAt(x.up).map(k => lvMix(grey, k, dull));
  const sky = g.createLinearGradient(0, 0, 0, hor); S.forEach((k, i) => sky.addColorStop([0, 0.6, 1][i], k)); g.fillStyle = sky; g.fillRect(0, 0, W, H);
  const glow = (px, py, R, col, a) => { const f = g.createRadialGradient(px, py, 0, px, py, R); f.addColorStop(0, `rgba(${col},${a})`); f.addColorStop(1, `rgba(${col},0)`); g.fillStyle = f; g.fillRect(px - R, py - R, 2*R, 2*R); };
  if(day < 0.35 && !dull) for(let i = 0; i < 90; i++){ g.fillStyle = `rgba(255,255,255,${(0.9 - day*2.4)*r()})`; const s = W*(0.002 + r()*0.004); g.fillRect(r()*W, r()*hor*0.9, s, s); }
  if(!dull){ const px = W*0.36, py = hor - Math.max(-0.05, x.up)*H*0.55; if(x.up > -0.05){ glow(px, py, W*0.8, "255,240,205", 0.55); glow(px, py, W*0.17, "255,253,240", 1); } else { glow(W*0.36, H*0.2, W*0.3, "205,220,255", 0.25); g.fillStyle = "#EEF2FA"; g.beginPath(); g.arc(W*0.36, H*0.2, W*0.045, 0, 7); g.fill(); } }
  // the country, further off the paler
  const dry = apDry(ap), lie = AP[ap][2], land = (dry ? ["#B9A184", "#A98A63", "#8E7048"] : ["#7E9C8F", "#5E8468", "#476B45"]).map((k, i) => lvMix(lvMix("#0A1018", k, 0.88*(1 - day)), S[2], [0.45, 0.7, 0.9][i])), hills = dry || Math.abs(lie) > 39 ? 0.05 : 0.018;
  land.forEach((k, j) => { g.fillStyle = k; g.beginPath(); g.moveTo(0, H); const y0 = hor + H*[0, 0.055, 0.15][j], p = [r()*6, r()*6, r()*6]; for(let i = 0; i <= 40; i++){ const u = i/40; g.lineTo(u*W, y0 - H*hills*[1.2, 0.8, 0.4][j]*(Math.sin(u*7 + p[0]) + 0.6*Math.sin(u*15 + p[1]) + 0.35*Math.sin(u*31 + p[2]))); } g.lineTo(W, H); g.fill(); });
  if(day < 0.5) for(let i = 0; i < 170; i++){ const v = r()*r(), y = hor + H*(0.07 + v*0.32), px = W*(0.5 + (r() - 0.5)*(0.5 + v*1.4)); g.fillStyle = `rgba(255,${200 + r()*40 | 0},${130 + r()*60 | 0},${(1 - day*2)*(0.35 + r()*0.6)})`; const s = W*(0.004 + v*0.008); g.fillRect(px, y, s, s*0.7); }
  const haze = g.createLinearGradient(0, hor - H*0.06, 0, hor + H*0.14), hz = lvRgb(S[2]).join(); haze.addColorStop(0, `rgba(${hz},0)`); haze.addColorStop(0.4, `rgba(${hz},.75)`); haze.addColorStop(1, `rgba(${hz},0)`); g.fillStyle = haze; g.fillRect(0, hor - H*0.06, W, H*0.2);
  // cloud: heaps with a lit top and a flat, darker foot
  const lamp = 0.1 + 0.9*Math.max(0, Math.min(1, (x.up + 0.14)/0.2)), gold = Math.max(0, Math.min(1, (0.3 - x.up)/0.25)), lit = lvRgb(lvMix(lvMix(lvMix("#FFD9B4", "#FFFFFF", gold), grey, 1 - dull*0.75), "#141B29", lamp)), foot = lvRgb(lvMix(lvMix(lvMix("#B08F9C", "#9FB0C2", gold), grey, 1 - dull*0.6), "#0C121D", lamp));
  const puff = (px, py, R, col, a) => { const f = g.createRadialGradient(px, py - R*0.2, R*0.1, px, py, R); f.addColorStop(0, `rgba(${col},${a})`); f.addColorStop(0.55, `rgba(${col},${a*0.7})`); f.addColorStop(1, `rgba(${col},0)`); g.fillStyle = f; g.beginPath(); g.arc(px, py, R, 0, 7); g.fill(); };
  const heap = (px, py, s) => { const L = Array.from({length: 26}, () => { const u = r()*2 - 1; return [px + u*s, py - (1 - u*u)*s*0.42*r(), s*(0.16 + 0.2*(1 - Math.abs(u))*r() + 0.05)]; }); for(const [a, b, R] of L) puff(a, b + R*0.45, R*1.1, foot, 0.5); for(const [a, b, R] of L.sort((a, b) => a[1] - b[1])) puff(a, b, R, lit, 0.62); };
  const n = Math.round(x.cover*9); if(x.cover > 0.1 && x.cover < 0.7) for(let i = 0; i < n; i++){ const v = i/n; heap(W*(r()*1.2 - 0.1), hor*(0.94 - v*0.62), W*(0.1 + v*0.3)); }
  if(dull) for(let i = 0; i < 46; i++){ const y = hor*(0.86*r()*r()), R = W*(0.16 + r()*0.26); puff(r()*W, y, R, r() < 0.45 ? lit : foot, 0.34); }
  if(x.sky === "storm"){ glow(W*0.32, hor*0.55, W*0.5, "214,226,255", 0.5); g.strokeStyle = "#F4F7FF"; g.lineWidth = W*0.009; g.lineJoin = "round"; g.beginPath(); let px = W*0.33, py = hor*0.38; g.moveTo(px, py); while(py < hor*1.02){ px += (r() - 0.5)*W*0.09; py += H*0.045; g.lineTo(px, py); } g.stroke(); }
  // the wing, from the lower right out to its tip
  const P = pts => { g.beginPath(); pts.forEach(([a, b], i) => i ? g.lineTo(a*W, b*H) : g.moveTo(a*W, b*H)); g.closePath(); }, dim = k => lvMix(k, "#0B1018", 0.16 + 0.84*Math.max(day, 0)*(1 - dull*0.25));
  P([[1.02, 0.775], [0.3, 0.7], [0.27, 0.712], [0.34, 0.735], [1.02, 0.985]]); const wing = g.createLinearGradient(0, H*0.7, 0, H*0.98); wing.addColorStop(0, dim("#EEF2F5")); wing.addColorStop(1, dim("#A9B4BD")); g.fillStyle = wing; g.fill();
  g.strokeStyle = dim("#8A97A2"); g.lineWidth = Math.max(1, W*0.004); g.beginPath(); g.moveTo(W*0.42, H*0.742); g.lineTo(W*1.02, H*0.925); g.stroke();
  P([[0.275, 0.708], [0.185, 0.53], [0.222, 0.525], [0.35, 0.707], [0.33, 0.722]]); g.fillStyle = dim(tips || "#E7ECF0"); g.fill();
  if(wet){ g.lineCap = "round"; for(let i = 0; i < 90; i++){ const px = r()*W, py = r()*H, l = H*(0.02 + r()*0.05); g.strokeStyle = `rgba(232,240,248,${0.12 + r()*0.3})`; g.lineWidth = W*(0.003 + r()*0.004); g.beginPath(); g.moveTo(px, py); g.lineTo(px + l*0.9, py + l*0.35); g.stroke(); } }
}
