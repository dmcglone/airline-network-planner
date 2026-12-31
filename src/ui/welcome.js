/* ----- choosing an airline to start from -----
   The planner used to open on a 404-route network with no explanation. A
   stranger saw nine tabs, 1,650 daily flights and a Checks tab, with no idea
   what any of it was or what they were allowed to change.

   Starting from nothing is not the answer either, at least not for this tool.
   Nothing it is good at exists until there is scale: no rotations to read, no
   gates contending, no banks, nothing for the suggestion engine to say. An
   empty network teaches only that the planner does nothing.

   So the opening choice is a small complete airline you can take in at a glance
   and immediately change. The full example is there for anyone who wants to see
   what it looks like at size, and an empty network for anyone who would rather
   start cold. */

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
    blurb: "The airline this planner was built around: three hubs, two focus cities, "
         + "three point-to-point bases. It is a lot to take in at once, so the smaller "
         + "ones are the gentler start, but this is what the tool looks like at scale.",
    // Read from the network itself so the card cannot go stale.
    facts: (() => { const b = baseline();
      const n = (b.stations || []).length, t = (b.fleet || []).length;
      return `${fmt(b.routes.length)} routes · ${fmt(n)} bases · ${fmt(t)} type${t===1?"":"s"}`; })()
  });
  cards.push({
    id: "__empty", name: "Nothing at all",
    blurb: "One base, one aircraft type, no routes. Everything on screen will be yours, and "
         + "most of the planner will have nothing to show until you have built enough of a "
         + "network for it to reason about.",
    facts: "0 routes · 1 type"
  });
  return cards;
}

function drawWelcome(){
  const host = $("#welcome"); if(!host) return;
  host.hidden = !welcomeOpen; drawDesignOffer();           // a design somebody sent waits behind this window
  if(!welcomeOpen){ host.innerHTML = ""; return; }
  host.innerHTML =
      `<div class="welcome-inner" role="dialog" aria-modal="true" aria-labelledby="welcomeH">`
    + `<h2 id="welcomeH">${esc(SITE.name)}</h2>`
    + `<p class="note">Build and schedule an airline network. Pick one to start from. Give it your own name and code, add and `
    + `cut routes, move the gauges around, and the planner rebuilds the whole day every time you do. `
    + `It then checks its own work against ten rules and tells you when it has broken one. `
    + `Nothing here is a forecast of any real airline.</p>`
    + (designOffer ? `<p class="note"><b>Somebody sent you a paint design.</b> Pick an airline and you can put it on.</p>` : "")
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
    + `<div class="toolbar" style="padding-left:0">`
    + `<button class="btn sm" data-welclose="1">${welcomeFirst
        ? "Explore the full example" : "Keep what I have"}</button>`
    + `<span class="dim" style="font-size:12.5px">You can start over from Settings. `
    + `Switching replaces the whole airline: routes, bases and aircraft types. Undo `
    + `brings the old one back.</span>`
    + `</div></div>`;
  const first = host.querySelector(".welcome-card"); if(first) first.focus();
}

function welcomeEvent(t){
  if(!t || !t.dataset) return false;
  if(t.dataset.welclose){ welcomeOpen = false; welcomeFirst = false; drawWelcome(); return true; }
  if(!t.dataset.starter) return false;
  startAirline(t.dataset.starter);
  return true;
}

/* Swap in a starting airline: a starter, the full example or an empty one. The
   welcome cards and the Missions panel both start here, so Undo brings the old
   airline back either way. False when the starter cannot be loaded. */
function startAirline(id){
  const guest = isGuest();      // read first: the lines below replace the state that says so
  if(id === "__example"){
    state = baseline();
  } else if(id === "__empty"){
    state = baseline();
    state.routes = [];
    state.stations = [STA[0]]; state.roles = {[STA[0]]: "P2P"};
    state.roster = {}; state.feed = {}; state.pinned = {};
    // One aircraft type to begin with, not the six this planner happens to ship
    // with. Starting from nothing should mean nothing, and the airframe library
    // makes adding more a few clicks.
    state.fleet = state.fleet.filter(f => f.t === "A320");
    state.brand = "My Airline"; state.code = "XX"; state.codeSetByUser = false;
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
  toast(s ? `Started from ${s.name.toLowerCase()}. Rename it under Settings`
          : "Network loaded");
  if(typeof drawHint === "function") drawHint();
  return true;
}
