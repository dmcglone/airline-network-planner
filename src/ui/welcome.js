/* ----- choosing an airline to start from -----
   The first thing a visitor sees is their own airline waiting to be made
   (start.js), with small complete ones under it for anyone who would rather take
   over something that already works, and the full example for its size.

   An empty network used to be one of the choices. It showed a blank table at an
   airport nobody had picked, so the form asks for a home and offers routes. */

let welcomeOpen = false;
let welcomeFirst = false;     // opened because nothing was saved: the full example is what is loaded

function welcomeCards(){
  const cards = (typeof STARTERS !== "undefined" ? STARTERS : []).map(s => ({
    id: s.id, name: s.name, blurb: s.blurb,
    mission: s.mission ? (() => {
      const rec = typeof missionLog === "function" ? missionLog(s.id) : null;
      return {title: s.mission.title, of: s.mission.objectives.length, best: rec ? rec.stars : 0,
        // the logbook line: when and what, or that it hasn't earned a star yet. A
        // record from before the logbook has neither, and its stars say it all.
        log: !rec || !rec.stars ? "Not flown yet" : !rec.at && !missionLogLine(s.mission, rec) ? ""
          : `Best${rec.at ? " " + logDay(rec.at) : ""}`
            + (missionLogLine(s.mission, rec) ? ": " + missionLogLine(s.mission, rec) : "")}; })() : null,
    facts: s.expect ? `${fmt(s.expect.routes)} routes · ${fmt(s.expect.tails)} aircraft `
                    + `· ${fmt((s.state.fleet||[]).length)} type`
                    + `${(s.state.fleet||[]).length===1?"":"s"} · ${fmt(s.expect.gates)} gates` : ""
  }));
  cards.push({
    id: "__example", name: "The full example network",
    blurb: "Three hubs, two focus cities and three point-to-point bases. What the planner looks like at full size.",
    // Read from the network itself so the card cannot go stale.
    facts: (() => { const b = baseline();
      const n = (b.stations || []).length, t = (b.fleet || []).length;
      return `${fmt(b.routes.length)} routes · ${fmt(n)} bases · ${fmt(t)} type${t===1?"":"s"}`; })()
  });
  return cards;
}

function drawWelcome(){
  const host = $("#welcome"); if(!host) return;
  host.hidden = !welcomeOpen; drawDesignOffer();           // a design somebody sent waits behind this window
  if(!welcomeOpen){ host.innerHTML = ""; ST = null; return; }
  ST = ST || newStart();
  host.innerHTML =
      `<div class="welcome-inner" role="dialog" aria-modal="true" aria-labelledby="welcomeH">`
    + `<div class="st-top"><h2 id="welcomeH" tabindex="-1">Start your own airline</h2>`
    + (welcomeFirst ? "" : `<button class="btn sm" data-welclose="1">Keep what I have</button>`) + `</div>`
    + (designOffer ? `<p class="note"><b>Somebody sent you a paint design.</b> Pick an airline and you can put it on.</p>` : "")
    + startHTML()
    + `<h3 class="st-or">Or take over one that is already flying</h3>`
    + `<div class="welcome-grid">`
    + welcomeCards().map(c => {
        // Say which one is open behind this window. A first visit has the full
        // example loaded without anyone having chosen it.
        const now = c.id === (state.origin || (welcomeFirst ? "__example" : ""));
        return `<button class="welcome-card${now ? " now" : ""}" data-starter="${esc(c.id)}"`
        + (now ? ` aria-label="${esc(c.name)}, open now. Choosing it starts it again from scratch."` : "") + `>`
        + `<span class="wc-name">${esc(c.name)}${now ? ` <span class="wc-now">Open now</span>` : ""}</span>`
        + (c.facts ? `<span class="wc-facts">${esc(c.facts)}</span>` : "")
        + `<span class="wc-blurb">${esc(c.blurb)}</span>`
        + (c.mission ? `<span class="wc-mission">Mission: ${esc(c.mission.title)} `
            + `${starsHTML(c.mission.best, c.mission.of)}</span>`
            + (c.mission.log ? `<span class="wc-best">${c.mission.log}</span>` : "") : "")
        + `</button>`; }).join("")
    + `</div>`
    + `<p class="note st-foot">${welcomeFirst ? "" : "Starting replaces the airline you have open. Undo brings it back. "}You can start over from Settings. Nothing here is a forecast of any real airline.</p></div>`;
  wireStart();
  // a phone would put its keyboard over the map, so there the heading takes the focus
  $(matchMedia("(pointer: coarse)").matches ? "#welcomeH" : "#stName").focus({preventScroll: true});
}

function welcomeEvent(t){
  if(!t || !t.dataset) return false;
  if(t.dataset.welclose){ welcomeOpen = false; welcomeFirst = false; drawWelcome(); return true; }
  if(!t.dataset.starter) return false;
  startAirline(t.dataset.starter);
  return true;
}

/* Swap in a starting airline: a starter, the full example or an empty one, which
   `own` makes yours: the name, colours, home and routes from the start form. The
   welcome cards and the Missions panel both start here, so Undo brings the old
   airline back either way. False when the starter cannot be loaded. */
function startAirline(id, own){
  const guest = isGuest();      // read first: the lines below replace the state that says so
  if(id === "__example"){
    state = baseline();
  } else if(id === "__empty"){
    const st = ownAirline(own || {home: STA[0]});
    // you begin with the aircraft your first routes need, spares included
    if(own) for(const f of withAirline(st, build).fleet) st.roster[f.t] = st.pinned[f.t] = f.total;
    state = st;
  } else if(!loadStarter(id)){
    return false;
  }
  state.origin = id;            // which card this airline came from, for the "open now" tag
  if(guest) state.guest = 1;
  welcomeOpen = false; welcomeFirst = false; drawWelcome();
  // swapNetwork pushes the undo snapshot after the swap, which is the only order
  // that works: it stores the state as of the last finished build.
  swapNetwork(() => {}, "starting over");
  const s = (typeof STARTERS !== "undefined" ? STARTERS : []).find(x => x.id === id);
  toast(own ? `${state.brand} is flying. Add more routes on the Network tab`
    : s ? `Started from ${s.name.toLowerCase()}. Rename it under Settings` : "Network loaded");
  if(typeof drawHint === "function") drawHint();
  return true;
}
