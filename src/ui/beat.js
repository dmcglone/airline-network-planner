/* ----- a score to beat -----
   Share puts the whole airline in a link. On a mission that is the answer. This
   link carries the mission's name and the figures of your best run, and nothing
   else: whoever opens it starts from the mission's own starting airline with
   your score on the mission card.

     #beat=ptp&v=712000.15.18&s=500

   v is each objective's figure in order, s is what the starting airline scores
   on the first one. Both sides know s, so a score flown on a planner whose
   figures have since moved is called out instead of posing as a fair target.
   verify.py holds `start` in starters.json to what the start really scores.

   There is no server, so nothing proves a score was flown. It is a dare between
   people who know each other. Anything ranking strangers would have to send the
   network and fly it again. */

const BEAT_PREFIX = "#beat=";
const BEAT_KEY = "anp-beat";             // the score to beat on each mission, this browser only

/* A mission is scored on its first objective, compared as it is printed: money
   to the thousand, everything else to the unit. Two scores that read the same
   are the same, whatever a browser's last decimal says. */
const beatUnit = o => o.kind === "profitMeasured" ? 1000 : 1;
const beatFigure = (o, v) => Math.round(v / beatUnit(o));
const beatHeadline = (mi, values) => beatFigure(mi.objectives[0], values[0]);

/* {id, values, start} if this is a finished run of a mission we have, else
   null. Everything in it is a number or a known id, so nothing a link says
   reaches the page as text. */
function beatClean(id, values, start){
  const mi = missionOf(id);
  const num = x => typeof x === "number" && Number.isInteger(x) && Math.abs(x) < 1e9;
  if(!mi || !Array.isArray(values) || values.length !== mi.objectives.length || !values.every(num)) return null;
  if(!mi.objectives.every((o, i) => objectiveMet(o, values[i]))) return null;
  return {id: mi.id, values, start: num(start) ? start : null};
}

/* undefined when the address holds no such link, null when it holds a bad one. */
function beatFromHash(){
  const h = location.hash || "";
  if(!h.startsWith(BEAT_PREFIX)) return undefined;
  const p = new URLSearchParams(h.slice(1)), int = s => /^-?\d{1,9}$/.test(s) ? Number(s) : NaN;
  return beatClean(p.get("beat"), (p.get("v") || "").split(".").map(int), int(p.get("s") || ""));
}

function beatAll(){
  try { const all = JSON.parse(localStorage.getItem(BEAT_KEY) || "{}");
    return all && typeof all === "object" ? all : {}; }
  catch(e){ return {}; }
}
function beatTarget(id){
  const all = beatAll(), t = own(all, id) ? all[id] : null;
  return t && typeof t === "object" ? beatClean(id, t.values, t.start) : null;
}
function setBeatTarget(id, t){
  try {
    const all = beatAll();
    if(t) all[id] = {values: t.values, start: t.start}; else delete all[id];
    localStorage.setItem(BEAT_KEY, JSON.stringify(all));
  } catch(e){}
}

/* The run a link may carry: your best, every star, on today's figures. */
function beatRun(mi){
  const rec = missionLog(mi.id);
  return rec && rec.values && rec.stars === mi.objectives.length && rec.start === mi.start
    ? beatClean(mi.id, rec.values.map((v, i) => beatFigure(mi.objectives[i], v) * beatUnit(mi.objectives[i])), mi.start)
    : null;
}
const beatLink = t => `${shareBase()}${BEAT_PREFIX}${t.id}&v=${t.values.join(".")}&s=${t.start}`;
const beatButton = mi => beatRun(mi)
  ? `<button class="btn sm" type="button" data-beatsend="${esc(mi.id)}">Challenge a friend</button>` : "";

async function sendBeat(id){
  const mi = missionOf(id), run = mi && beatRun(mi); if(!run) return;
  const url = beatLink(run);
  try{
    await navigator.clipboard.writeText(url);
    toast("Link copied. It opens the starting airline with your score to beat, and leaves your solution out");
  }catch(e){
    prompt("Copy this link to send your score:", url);
  }
}

/* "won", "match" or "behind": a finished run against the target. */
function beatStatus(mi, t, values, stars){
  if(!values || values.length !== mi.objectives.length || stars < mi.objectives.length) return "behind";
  const d = (beatHeadline(mi, values) - beatHeadline(mi, t.values)) * (mi.objectives[0].kind === "aircraftMax" ? -1 : 1);
  return d > 0 ? "won" : d === 0 ? "match" : "behind";
}
function beatAim(o, v){
  switch(o.kind){
    case "connections":    return `sell more than ${fmt(v)} connections a day through ${esc(o.at)}`;
    case "aircraftMax":    return `fly it with fewer than ${fmt(v)} aircraft`;
    case "profitMeasured": return `earn more than ${missionMoney(v)} a day on measured demand`;
    case "deps":           return `fly more than ${fmt(v)} departures a day`;
    case "routes":         return `serve more than ${fmt(v)} routes`;
  }
  return "do better on the first objective";
}

/* The band on the mission card, and in the Missions panel without its button. */
function beatBand(mi, dismiss){
  const t = beatTarget(mi.id); if(!t) return "";
  const rec = missionLog(mi.id), mine = rec && rec.start === mi.start ? rec : null, o = mi.objectives[0];
  const st = beatStatus(mi, t, mine && mine.values, mine ? mine.stars : 0), aim = beatAim(o, t.values[0]);
  const say = st === "won" ? `<b>You beat it</b> with ${objectiveShort(o, mine.values[0])}.`
    : st === "match" ? `<b>You matched it.</b> To beat it, ${aim}.`
    : `Win every star and ${aim}.`;
  return `<div class="beat ${st}"><div><span class="beat-t"><b>Score to beat</b> ${starsHTML(mi.objectives.length, mi.objectives.length)}`
    + `<span class="mb-v">${missionLogLine(mi, t)}</span></span>`
    + `<span class="beat-s">${say}`
    + (t.start !== mi.start ? ` It was flown on a different version of the planner, so it may be out of reach.` : "")
    + `</span></div>`
    + (dismiss ? `<button class="btn sm" type="button" data-beatoff="${esc(mi.id)}">Dismiss</button>` : "") + `</div>`;
}

/* Open a score to beat. On the same mission already, the run in progress is
   kept: a rematch should not cost anybody their network. Anywhere else the
   airline open is set aside and the mission starts from its beginning. */
function openBeat(t){
  const on = activeMission(), mi = missionOf(t.id);
  if(on && on.id === t.id && (practising() || isGuest())){
    setBeatTarget(t.id, t);
    drawMission(); goTab("network");
    toast("Score to beat added to the mission you have open. Start again, under Missions, goes back to its beginning");
    return true;
  }
  if(!makeWayForLink()) return true;
  setBeatTarget(t.id, t);
  startAirline(t.id);
  goTab("network");
  toast(`You were sent a score to beat on ${mi.title}`);
  return true;
}
