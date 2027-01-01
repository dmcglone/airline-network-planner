/* ================= A GATE'S DAY =================
   What one gate has leaving it, when each flight boards, and who is waiting for a
   seat. The Board and the gate screen both ask here, so they agree. It reads the
   schedule and the simulated day; it changes neither. All minutes are UTC. */
const GATE = {final: 15, lists: 75, stay: 4};          // minutes before a flight goes: final call, the lists open; and after it, the screen moves on

/* When boarding starts. A larger aircraft takes longer to fill, and nobody boards
   until it has come in and emptied: `s` is when it reached the gate, `e` when it
   goes. On a short turn that is what decides. */
const boardLead = seats => Math.round((20 + seats/10)/5)*5;
function boardsAt(t, s, e){
  const seats = SPEC[t] ? SPEC[t].seats : 150;
  return Math.min(e - 10, Math.ceil(Math.max(e - boardLead(seats), s + 6 + seats/25)/5 - 1e-6)*5);
}
const finalCall = lead => Math.min(GATE.final, lead/2);

/* A flight on the simulated day `W`: how late, and the main reason. */
function delayAt(W, q, leaving){
  const late = Math.round(leaving ? W.left(q) : W.late[q]), i = q % W.n;
  if(late < 5) return {late: 0, why: ""};
  // Named only when it is most of the reason.
  return {late, why: W.hold[q] > late/2 ? `storm at ${W.storm.at}` : W.got[q] > late/2 ? `aircraft late from ${W.F[relOf(M).run.prev[i]].o}` : ""};
}

/* Every departure from an airport by flight id: {a, b, s, e, q}. In on `a`, out on
   `b`, at the gate from s to e. `W` is the simulated day, and then it is that
   day's flight `q`; without one it is the timetable. */
function leavingFrom(ap, W){
  if(!W) return new Map(stopsAt(ap, null).map(p => [p.b.id, p]));
  const out = new Map(), prev = relOf(M).run.prev;
  W.F.forEach((b, i) => { if(b.o !== ap) return; const q = W.n + i, j = prev[i], s = W.arr[j < i ? W.n + j : j];
    out.set(b.id, {a: W.F[j], b, s, e: Math.max(W.dep[q], s + 5), q}); });
  return out;
}

/* ----- who is waiting for a seat -----
   Made up: the planner knows how many are on a flight and nothing about them. The
   lists are shorter on an empty flight, nobody gets a seat that is not there, and
   the same flight always has the same people. */
const LIST_NAMES = "ABE ADA ALV AND BAK BAR BEC BEN BRO CAM CAR CHE CLA COL CRU DAV DEL DIA DUN EDW ELL EVA FER FIS FOS GAR GOM GRA GUP HAL HAR HER HIL HUG IBR JAC JEN JOH KAP KEL KHA KIM KOW LAM LEE LEW LIN LOP MAR MCG MEN MIL MOR MUR NAK NEL NGU NOV OBR OKA ORT OWE PAR PAT PER PHI RAM REI RIV ROS RUS SAN SCH SIL SIN SMI SOT TAN TAY THO TOR TUR VAN VAS WAL WAT WIL WON YAM YOU ZHA ZIM".split(" ");
function gateLists(f, pax){
  const type = state.fleet.find(x => x.t === f.t); if(!type) return null;
  const r = relRandom(f.fn*7919 + 17), pick = (lo, hi) => lo + Math.floor(r()*(hi - lo + 1)), total = type.F + type.PE + type.Y, on = Math.min(total, Math.max(0, Math.round(pax))), full = total ? on/total : 0, used = new Set();
  const name = () => { let n; do n = LIST_NAMES[pick(0, LIST_NAMES.length - 1)] + "/" + "ABCDEGHJKLMNPRST"[pick(0, 15)]; while(used.has(n)); used.add(n); return n; };
  const seats = c => seatmapLayout(type).rows.filter(x => c.includes(x.c)).flatMap(x => Array.from({length: x.seats}, (_, i) => x.num + smLetter(x.abreast, i)));
  const free = c => { const L = seats(c), out = []; return n => { while(out.length < n && L.length) out.push(L.splice(Math.floor(r()*L.length), 1)[0]); return out; }; };
  // Somebody with nowhere to sit in first is still on the flight, so `on` counts everyone.
  const first = Math.min(type.F, Math.floor(on*0.5), Math.round(type.F*Math.min(1, 0.4 + 0.5*full + r()*0.12))), left = type.F - first;
  const want = type.F ? Math.min(7, on - first, Math.round((on - first)*0.05 + r()*2)) : 0, stand = Math.min(6, Math.round(full*full*4 + r()*1.6)), room = total - on;
  // The first to clear is an hour out, the last twenty minutes; standby later still.
  const list = (n, open, seat, a, b) => { const k = Math.min(n, open), S = seat(k); return Array.from({length: n}, (_, i) => ({name: name(), seat: i < k ? S[i] : "", at: i < k ? a - (a - b)*(i + 0.5)/k : -1})); };
  return {first: {of: type.F, taken: first, left, list: list(want, left, free(["F"]), 62, 22)}, standby: {of: total, taken: on, left: room, list: list(stand, room, free(["PE", "Y"]), 34, 14)}};
}
