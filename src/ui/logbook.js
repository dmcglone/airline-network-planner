/* ----- the logbook -----
   Sixteen things worth doing once: a stamp for each, with the day, the airline and
   what did it. It is kept in this browser and belongs to you, whichever airline is
   open, so a practice airline's firsts count too.

   A first is for something you did. Each compares the airline before an edit with
   the airline after it, so opening the full example, a link or a file earns
   nothing, and nor does Undo. Those that turn on money or connections use the
   readout's own measurement of the edit, and only where demand is measured.
   It reads the schedule and changes nothing. */

const FIRST_KEY = "anp-firsts";
/* `at` says when it can be judged: with the edit itself, or once the rebuilt day
   and its passengers are in. `ink` and `shape` are how its stamp looks. */
const FIRSTS = [
  {id: "route",  page: 0, ink: 0, shape: "rect", say: "First route", how: "Add a route"},
  {id: "abroad", page: 0, ink: 1, shape: "oval", say: "Another country", how: "Fly to a country you don't serve yet"},
  {id: "red",    page: 0, ink: 3, shape: "round", say: "Overnight", how: "Put a red-eye in the schedule"},
  {id: "size",   page: 0, ink: 2, shape: "hex", say: "The right size", how: "Swap the aircraft on a route and earn more"},
  {id: "cut",    page: 0, ink: 1, shape: "rect", say: "Better without", how: "Stop flying a route and earn more"},
  {id: "feed",   page: 0, ink: 0, shape: "round", say: "A hundred more", how: "Gain 100 connections a day with one change"},
  {id: "feeder", page: 0, ink: 2, shape: "oval", say: "Worth the loss", how: "Add a route that loses money itself and still earns the airline more"},
  {id: "none",   page: 0, ink: 3, shape: "hex", say: "From nothing", how: "Start your own airline and reach ten routes, with every check passing"},
  {id: "base",   page: 1, ink: 2, shape: "oval", say: "New base", how: "Add a station"},
  {id: "hub",    page: 1, ink: 0, shape: "hex", say: "Made a hub", how: "Turn one of your stations into a hub"},
  {id: "type",   page: 1, ink: 1, shape: "round", say: "New type", how: "Fly an aircraft type you didn't before"},
  {id: "cabin",  page: 1, ink: 3, shape: "rect", say: "Your cabin", how: "Change the seats on a type"},
  {id: "paint",  page: 1, ink: 1, shape: "hex", say: "Your paint", how: "Paint your aircraft"},
  {id: "fit",    page: 1, ink: 0, shape: "oval", say: "None short", how: "Clear a shortage of aircraft without adding any"},
  {id: "time",   page: 1, ink: 2, shape: "rect", say: "Time to spare", how: "Make the day two points more punctual with one change"},
  {id: "storm",  page: 1, ink: 3, shape: "round", say: "Storm", how: "Shut an airport and see the day recover"}
];
const FIRST_PAGES = ["The network", "The airline"];
const INKS = ["#27468A", "#A5312B", "#23654A", "#5C3A86"];

/* What is in the logbook, as {id: {at, on, what}}. Storage can hold anything, so
   only a first this planner knows is read, as a date and two short strings. */
let firstsHere = {};                      // this visit's, for a browser that will not store them
function firstsLog(){
  let all = {}; try { all = JSON.parse(localStorage.getItem(FIRST_KEY) || "{}") || {}; } catch(e){}
  const out = {}, text = v => typeof v === "string" ? v.slice(0, 40) : "";
  for(const {id} of FIRSTS){
    const v = own(firstsHere, id) ? firstsHere[id] : typeof all === "object" && own(all, id) ? all[id] : null;
    if(v && typeof v === "object" && typeof v.at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.at)) out[id] = {at: v.at, on: text(v.on), what: text(v.what)};
  }
  return out;
}
/* Log what was just done, {id: what}, and show the stamps that are new. */
function logFirsts(got){
  const was = firstsLog(), fresh = FIRSTS.filter(f => own(got, f.id) && !was[f.id]); if(!fresh.length) return;
  for(const f of fresh) firstsHere[f.id] = {at: todayISO(), on: String(state.brand || "").slice(0, 40), what: String(got[f.id]).slice(0, 40)};
  try { localStorage.setItem(FIRST_KEY, JSON.stringify(Object.assign(was, firstsHere))); } catch(e){}
  showStamps(fresh); drawKpis(); if(missionsOpen) drawMissionsPanel();
}

/* ----- noticing one ----- */
let FE = null;                            // the airline before the edits not judged yet: {was, m}
const forgetFirsts = () => { FE = null; };
/* Every edit passes through here on its way onto the Undo list, after `state` has
   changed and before the day is rebuilt. Swapping in another airline does not. */
function noteFirsts(){
  const now = firstsLog(); if(FIRSTS.every(f => now[f.id])) return;
  let was; try { was = JSON.parse(committed); } catch(e){ return; }
  if(!FE) FE = {was, m: M};
  const got = {}, seats = f => JSON.stringify([f.F, f.PE, f.Y, f.geom || null]), look = L => JSON.stringify(Object.assign({}, L, {cabin: null, light: null, lights: null}));
  const base = (state.stations || []).find(c => !(was.stations || []).includes(c)); if(base) got.base = base;
  const hub = (was.stations || []).find(c => (state.roles || {})[c] === "Hub" && (was.roles || {})[c] !== "Hub"); if(hub) got.hub = hub;
  const cabin = state.fleet.find(f => { const b = was.fleet.find(x => x.t === f.t); return b && seats(b) !== seats(f); });
  if(cabin) got.cabin = `${cabin.t}, ${fmt((+cabin.F || 0) + (+cabin.PE || 0) + (+cabin.Y || 0))} seats`;
  if(look(liveryOf(was)) !== look(liveryOf(state)) && was.fleet.every((f, i) => state.fleet[i] && state.fleet[i].t === f.t)) got.paint = state.brand;
  logFirsts(got);
}
/* The rest, once the rebuilt day and its passengers are in. `R` is what the
   readout measured, when the edit was to routes and nothing else. */
function judgeFirsts(R){
  const e = FE; FE = null; if(!e || e.m === M || !econReady()) return;
  const now = firstsLog(), got = {}, want = id => !now[id], was = e.m;
  const had = new Map(was.markets.map(m => [pairKey(m.a, m.b), m])), fresh = M.markets.filter(m => !had.has(pairKey(m.a, m.b))), name = m => routeEnds(m.a, m.b).join("–");
  if(fresh.length) got.route = name(fresh[0]);
  if(want("abroad") && fresh.length){
    const land = c => AP[c] && AP[c][5], home = new Set([...STA, ...was.markets.flatMap(m => [m.a, m.b])].map(land)), to = fresh.flatMap(m => [m.a, m.b]).map(land).find(x => x && !home.has(x));
    if(to) got.abroad = to;
  }
  if(want("red")){
    const night = m => new Set(m.flights.filter(isRedeyeFlight).map(f => pairKey(f.o, f.d))), asked = new Set(state.routes.filter(r => r.red).map(r => pairKey(r.o, r.d))), before = night(was);
    const k = [...night(M)].find(k => asked.has(k) && !before.has(k)); if(k) got.red = routeEnds(...k.split("|")).join("–");
  }
  if(want("none") && state.origin === "__empty" && was.markets.length < 10 && M.markets.length >= 10 && !failsOf(M)) got.none = `${fmt(M.markets.length)} routes`;
  if(want("type") && was.flights.length && e.was.fleet.every(f => state.fleet.some(g => g.t === f.t))){      // a renamed type is not a new one
    const flown = new Set(was.flights.map(f => f.t)), f = M.flights.find(f => !flown.has(f.t)); if(f) got.type = f.t; }
  const sum = (m, k) => m.fleet.reduce((a, f) => a + f[k], 0); if(want("fit") && sum(was, "short") && !sum(M, "short") && sum(M, "roster") <= sum(was, "roster") && M.flights.length) got.fit = `${fmt(M.totals.totalFleet)} aircraft`;
  if(want("time") && was.flights.length >= 40 && M.flights.length >= 40){ const a = relOf(was).onTime, b = relOf(M).onTime; if(b - a >= .02) got.time = `${pc0(a)} to ${pc0(b)}`; }
  if(R && !R.est){
    const one = R.diff.length === 1 ? R.diff[0] : null, a = one && had.get(one.k), b = one && routeMarket(one.o, one.d), said = one && routeEnds(one.o, one.d).join("–"), more = R.net > RC_WORTH;
    if(R.conn >= 100) got.feed = `+${fmt(Math.round(R.conn))}`;
    if(more && a && b && a.freq === b.freq && JSON.stringify(Object.entries(a.mix).sort()) !== JSON.stringify(Object.entries(b.mix).sort())) got.size = said;
    if(more && a && !b) got.cut = said;
    if(more && !a && b){ const row = routeMoney().get(one.k); if(row && row.contrib < 0) got.feeder = said; }
  }
  logFirsts(got);
}

/* ----- a stamp -----
   Drawn like the one in a passport: the first's name, what did it, and the day,
   in ink that did not quite take. The same outline, dashed, is the empty place. */
const STAMP = {
  rect: {out: "M18 14H182a8 8 0 0 1 8 8V118a8 8 0 0 1 -8 8H18a8 8 0 0 1 -8 -8V22a8 8 0 0 1 8 -8Z", in: "M20 20H180a4 4 0 0 1 4 4V116a4 4 0 0 1 -4 4H20a4 4 0 0 1 -4 -4V24a4 4 0 0 1 4 -4Z", w: 156},
  hex: {out: "M42 10H158L194 70L158 130H42L6 70Z", in: "M45.4 16H154.6L187 70L154.6 124H45.4L13 70Z", w: 138},
  oval: {out: "M6 70A94 62 0 0 1 194 70A94 62 0 0 1 6 70Z", in: "M29 70A71 40 0 0 1 171 70A71 40 0 0 1 29 70Z", top: "M21 70A79 46.5 0 0 1 179 70", low: "M14 70A86 54.5 0 0 0 186 70", w: 128, ring: 160},
  round: {out: "M34 70A66 66 0 0 1 166 70A66 66 0 0 1 34 70Z", in: "M54 70A46 46 0 0 1 146 70A46 46 0 0 1 54 70Z", top: "M48.500 70A51.500 51.500 0 0 1 151.500 70", low: "M39 70A61 61 0 0 0 161 70", w: 84, ring: 140}
};
const fitType = (s, size, w, each) => Math.min(size, w/Math.max(1, s.length*each));      // letters are about `each` of their height wide
function stampSVG(f, rec){
  const s = STAMP[f.shape]; if(!rec) return `<svg class="stamp none" viewBox="0 0 200 140" aria-hidden="true"><path d="${s.out}"/></svg>`;
  const say = f.say.toUpperCase(), on = rec.on.toUpperCase(), day = logDay(rec.at).toUpperCase(), n = [...f.id].reduce((a, c) => a*31 + c.charCodeAt(0), 7), tilt = n % 13 - 6, at = n % 23*90;
  const line = (t, y, size, w, cls) => `<text class="${cls || ""}" x="100" y="${y}" font-size="${fitType(t, size, w, cls === "sd" ? .62 : .5).toFixed(1)}">${esc(t)}</text>`;
  const arc = (t, way, size) => `<path id="stamp-${f.id}-${way}" d="${s[way]}" fill="none" stroke="none"/><text class="sr" font-size="${fitType(t, size, s.ring, .62).toFixed(1)}"><textPath href="#stamp-${f.id}-${way}" startOffset="50%">${esc(t)}</textPath></text>`;
  const words = s.ring ? arc(say, "top", 13) + arc(on, "low", 11) + line(rec.what, 79, 30, s.w, "sw") + line(day, 95, 11, s.w - 14, "sd")
    : line(say, 41, 17, s.w - 16, "st") + line(rec.what, 80, 36, s.w, "sw") + line(day, 98, 12, s.w, "sd") + line(on, 114, 11, s.w - 20, "st");
  const plane = `<path class="sp" d="${PLANE_TOP}" transform="translate(100 ${s.ring ? 43 : 0}) rotate(90) scale(13)"/>`;
  return `<svg class="stamp" viewBox="0 0 200 140" style="--ink-c:${INKS[f.ink]};--tilt:${tilt}deg" aria-hidden="true"><g transform="translate(${-at})"><g filter="url(#inkWorn)"><g transform="translate(${at})"><path class="so" d="${s.out}"/><path class="si" d="${s.in}"/>${s.ring ? plane : ""}${words}</g></g></g></svg>`;      // each its own patch of the wear
}
const stampSays = (f, rec) => `${f.say}: ${rec.what}. ${rec.on ? rec.on + ", " : ""}${logDay(rec.at)}`;

/* The logbook itself, in the Missions panel. */
const firstsCount = () => Object.keys(firstsLog()).length;
function logbookHTML(){
  const log = firstsLog();
  const place = f => { const rec = log[f.id];
    return rec ? `<li title="${esc(stampSays(f, rec))}">${stampSVG(f, rec)}<span class="sronly">${esc(stampSays(f, rec))}</span></li>`
      : `<li class="todo">${stampSVG(f)}<div><b>${esc(f.say)}</b><span>${esc(f.how)}</span></div></li>`; };
  return `<p class="note lb-note">A stamp for the first time you do each of these, on any airline. Kept in this browser. `
    + `<button type="button" class="gterm explain" data-explain="logbook">What counts</button></p>`
    + `<div class="lb-book">${FIRST_PAGES.map((p, i) => `<section class="lb-page"><h3>${p}</h3><ol>${FIRSTS.filter(f => f.page === i).map(place).join("")}</ol><span class="lb-no" aria-hidden="true">${i + 1}</span></section>`).join("")}</div>`;
}

/* The moment itself: a slip of the page with the stamp coming down on it. */
let stampTimer = null;
function showStamps(list){
  const h = $("#stampSlip"); if(!h) return; const log = firstsLog(), few = list.slice(0, 3);
  h.innerHTML = `<div class="lb-slip">${few.map(f => stampSVG(f, log[f.id])).join("")}</div><div class="ss-say"><span><b>${list.length === 1 ? esc(list[0].say) : fmt(list.length) + " firsts"}</b> in your logbook</span>`
    + `<button class="btn sm" data-missions="log">Open it</button><button class="ro-x" type="button" data-slipoff="1" aria-label="Dismiss">×</button></div>`;
  h.hidden = false; const go = () => { clearTimeout(stampTimer); stampTimer = setTimeout(hideStamps, 7000); };
  h.onmouseenter = h.onfocusin = () => clearTimeout(stampTimer); h.onmouseleave = h.onfocusout = go; go();
}
function hideStamps(){ clearTimeout(stampTimer); const h = $("#stampSlip"); if(h){ h.hidden = true; h.innerHTML = ""; } }
