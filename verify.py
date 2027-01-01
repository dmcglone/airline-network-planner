#!/usr/bin/env python3
"""Acceptance test for dist/planner.html.

The expected values came off the live artifact before the split. If one moves,
the split changed behaviour — find the cause; never edit the expectation.
"""
from playwright.sync_api import sync_playwright
import os, pathlib, sys, json, threading, functools
import reliability
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

# These came off a schedule known to be sound. If one moves, behaviour changed:
# find the cause, do not edit the number to match.
#
# Changed once, deliberately, when the A320E was retired from the shipped fleet.
# It was an extended-range A320 specific to this airline, and a stranger opening
# the example inherited a variant they had no context for. Nothing it flew needed
# the range — the longest was MCO-LIM at 2,441 nm against the A320's 2,900 — so
# its 27 routes and 18 pinned tails moved to the A320.
#
#   tails 366 -> 365, fleetRequired 399 -> 398, surplus 1 -> 2, gates 213 -> 211
#
# Block hours, ASMs, routes and departures did not move, because the same flying
# still happens. It got CHEAPER: the A320E carried a 60-minute turn for
# international handling, and on 45-minute turns the rotations pack slightly
# better. Retiring a sub-fleet saving an aircraft and two gates is a real result,
# not a rounding artifact.
#
# Changed a second time, deliberately, in October 2026, when gates began to be
# counted exactly. A station's gates had been the most aircraft on the ground at
# any of 96 looks a day, one every 15 minutes, and a bank's peak between two
# looks went uncounted. The gate assignment behind the Board's gate letters
# disagreed as well: it swept from midnight and gave aircraft parked across it
# gates of their own. Three counts for one thing (SJC 48, 49 and 54) became one.
#
#   gates 211 -> 218   (SJC 48 -> 49, PIT 28 -> 30, DEN 18 -> 21, MCO 29 -> 30)
#
# and in starters.json the Point-to-point base's gates 8 -> 9: LAS has nine
# aircraft on the ground for seven and a half minutes at 08:03, between looks.
# No flight moved: same schedule, same tails, same checks. Only the count did.
#
# Changed a third time, deliberately, on 30 December 2026, when SJC's curfew began
# to cover landings. The engine held departures to 23:00 and the check counted
# departures, while 11 of SJC's own aircraft came home after it, the last at 01:46.
# The decision was to hold the landings, knowing it takes both spare aircraft.
#
#   tails 365 -> 367, fleetRequired 398 -> 400, surplus 2 -> 0, gates 218 -> 217
#
# By type: A319 129 -> 130, A320 76 -> 78, A321 67 -> 66. By gates: SJC 49 -> 47,
# LAS 11 -> 12. Every flight still flies, 88 of the 1,650 at another time, and the
# operating result falls by about $100k a day.
EXPECT = {"roster":400, "surplus":0, "blockHrs":3786, "asmM":192.6, "gates":217,
          "routes":404, "deps":1650, "tails":367, "fleetRequired":400, "checksFailing":0}
CHECKS = ["unflown","extra","brkSpace","brkGround","open","brkNight","brkSpan","imb","curfew","rangeBad"]

def check_starters(pg):
    """Build every starting network and prove it is a legal airline.

    A starter is a curated artifact, and curated artifacts rot. Retime a bank,
    tighten the spacing rule, correct a range, and the network a stranger sees
    on their very first screen opens with failing checks. That is worse than
    shipping no starter at all, so every starter carries the metrics it must
    produce and this asserts them on every build.

    A starter with no `expect` block fails deliberately: a starter that declares
    nothing cannot be caught degrading.
    """
    starters = pg.evaluate("()=>(typeof STARTERS!=='undefined'?STARTERS:[])"
                           ".map(s=>({id:s.id, name:s.name, expect:s.expect||null}))")
    if not starters:
        return [("(none)", True, "no starters defined yet")]

    out = []
    for s in starters:
        sid, name = s["id"], s.get("name") or s["id"]
        loaded = pg.evaluate("(id)=>{ if(!loadStarter(id)) return false;"
                             " M=build(); save(); draw(); return true; }", sid)
        if not loaded:
            out.append((name, False, "loadStarter() refused it")); continue
        pg.wait_for_timeout(600)
        got = pg.evaluate("()=>exportState().metrics")
        chk = pg.evaluate("()=>{const c={...M.checks};c.rangeBad=c.rangeBad.length;return c;}")

        bad = [k for k in CHECKS if chk.get(k)]
        if bad:
            out.append((name, False, "checks failing: " + ", ".join(bad))); continue

        want = s.get("expect")
        if not want:
            out.append((name, False,
                        "no expect block — record its metrics so it cannot rot"))
            continue
        wrong = [f"{k} {got.get(k)} != {v}" for k, v in want.items() if got.get(k) != v]
        out.append((name, not wrong, "; ".join(wrong) if wrong
                    else f"{got.get('routes')} routes, {got.get('tails')} tails, ten checks clean"))

        # A mission is a promise that it can be won. Play its reference solution
        # and require all the stars, and require that the start does not already
        # have them, or the mission asks for nothing.
        ms = pg.evaluate("""(id)=>{ const mi = missionOf(id); if(!mi) return null;
            loadStarter(id); M = build();
            const b = missionScore(M, econOf(M), mi);
            for(const s of mi.solution) applyMissionStep(state.routes, s);
            M = build();
            const a = missionScore(M, econOf(M), mi);
            return {title: mi.title, of: mi.objectives.length, before: b.stars, after: a.stars,
                    start: mi.start, scored: beatFigure(mi.objectives[0], b.results[0].value),
                    values: a.results.map(r => Math.round(r.value))}; }""", sid)
        if ms:
            ok = ms["after"] == ms["of"] and ms["before"] < ms["of"]
            out.append((f"  mission", ok,
                        f"{ms['title']}: {ms['before']} of {ms['of']} stars at the start, "
                        f"{ms['after']} with the reference solution {ms['values']}"))
            # what a score-to-beat link compares, so an old score is not passed off as fair
            out.append(("  mission start", ms["start"] == ms["scored"],
                        f"scores {ms['scored']} on its first objective"
                        + ("" if ms["start"] == ms["scored"] else f", but starters.json says {ms['start']}")))

    # leave the page on the shipped network, so anything after this sees it
    pg.evaluate("()=>{ state = load(); applyStationConfig(state); M=build(); draw(); }")
    pg.wait_for_timeout(400)
    return out


# Strings where the planner expects a number or a short code, each written to
# close the attribute or tag it lands in and open a handler of its own.
HOSTILE_ATTR = '1000" onload="window.__xss=1" data-x="'
HOSTILE_TAG = '"><img src=x onerror="window.__xss=1">'

# One airline with a hostile value in every field the page reads. Marking the
# A320 as user-added is how a link gets past reconcileGeom(), and the Settings
# preview draws the A320, so both side views see the hostile geometry. Brand,
# the airline code and a type's name are text, escaped where they are drawn.
CRAFT = """([a, t]) => {
    const st = JSON.parse(JSON.stringify(state));
    const f = st.fleet.find(x => x.t === 'A320');
    f.origin = 'user'; f.name = t; f.f41 = t; f.Y = t; f.gnd = t;
    for(const k of ['F', 'PE', 'rng', 'kt', 'turn', 'util']) f[k] = a;
    f.geom = Object.assign({}, f.geom, {cabinLength: a, certifiedMax: a,
        abreast: {F: a, PE: t, Y: a}, pitch: {F: a, PE: t, Y: a},
        exits: [{type: t, x: 0}, {type: 'III', x: a}, {type: 'C', x: 1}],
        monuments: [{kind: t, x: a, len: t}],
        seat: {F: t, Y: a}, style: {F: t, PE: a, Y: 'door'}, screens: {F: a, Y: t}});
    const g = JSON.parse(JSON.stringify(f)); g.t = t; st.fleet.push(g);
    st.roster[t] = 1; st.roster.A320 = a; st.pinned.A320 = a;
    st.routes[0].mix[t] = 1; st.routes[0].mix.E175 = a; st.routes[0].dow = a; st.routes[1].red = t;
    st.routes.push({o: t, d: 'DEN', dow: 7, mix: {A320: 1}}, {o: 'DEN', d: t, dow: 7, mix: {A320: 1}});
    st.stations.push(t); st.roles[t] = 'Hub'; st.roles.DEN = t; st.feed[t] = 1;
    st.brand = t; st.code = t; st.spacing = t; st.spare = a; st.redeye = t;
    st.livery = {color: a, color2: a, scheme: t, mark: t, logo: t, cabin: a, light: a, lights: {night: {ceil: a, wall: t, level: t}, [t]: {level: 50}}, parts: {tail: a, body: t, [t]: '#FFFFFF'},
        nameAt: {x: a, y: t, s: a}, markAt: {x: t, y: a, s: t},
        types: {A320: {color: a, color2: t, scheme: t, mark: a, parts: {tail: t, [t]: '#FFFFFF'}, nameAt: {x: t, y: 0, s: 1}}, [t]: {color: a}, E175: t, A321: null}};
    return st; }"""

# Every tab, then the seatmap and the Settings preview for the A320. Nothing may
# throw, no element may carry an on* attribute (the page has none of its own),
# and nothing may have run.
TOUR = """() => {
    const thrown = []; let handlers = 0, imgs = 0;
    smType = 'A320';
    for(const t of [...document.querySelectorAll('.tab')].map(x => x.id.replace('tab-', ''))){
      try{ goTab(t); }catch(e){ thrown.push(t + ': ' + e.message); }
      for(const el of document.querySelectorAll('*'))
        if([...el.attributes].some(x => /^on/i.test(x.name))) handlers++;
      imgs += document.querySelectorAll('img[src="x"]').length;
    }
    return {opened: (state.fleet.find(x => x.t === 'A320') || {}).origin === 'user',
            thrown, handlers, imgs,
            // 30 Dec 2026: Settings also draws the paint layouts and a second type.
            // These are the same two views as before: the preview and the seatmap's.
            views: document.querySelectorAll('#airlinePanel .lv-view > .sideview, #seatmapPanel .sm-side .sideview').length,
            paints: document.querySelectorAll('#airlinePanel .lv-pt .sideview').length === LIVERY_SCHEMES.length,
            livery: JSON.stringify(state.livery) === JSON.stringify(LIVERY_DEFAULT),
            seats: state.fleet.every(x => { const g = x.geom || {};
              return CABINS.every(c => !g.style || !g.style[c] || (seatStyleById(g.style[c]) || {}).cabin === c)
                && CABINS.every(c => !g.seat || !g.seat[c] || CABIN_KINDS[c].includes(g.seat[c]))
                && Object.values(g.screens || {}).every(v => v === 0); })}; }"""

def check_untrusted(b, pg, page_url):
    """Open a crafted airline the three ways one arrives, and prove nothing in it runs.

    A Share link, an opened file and saved state (a link opened before a fix)
    are somebody else's data, and their codes and numbers go into markup all
    over the page. Before cleanState() a crafted link could put markup in a
    station code, a type code, a route, a range or a route's days per week,
    and before cleanGeom() in a cabin pitch; any of them ran script. Before
    21b7b38 a string cabin length made the side view throw and an exit type
    went into the seatmap unescaped.
    """
    crafted = pg.evaluate(CRAFT, [HOSTILE_ATTR, HOSTILE_TAG])
    out = []
    for how in ("Share link", "opened file", "saved state"):
        sp = b.new_page(viewport={"width":1480,"height":1050})
        errs = []; sp.on("pageerror", lambda e: errs.append(str(e)))
        try:
            out.append(_open_and_tour(sp, errs, how, pg, page_url, crafted))
        except Exception as e:      # a load that throws is a failure to report, not to stop on
            out.append((how, False, "threw: " + str(e).splitlines()[0][:160]))
        sp.close()
    out.append(_config_bounds(b, page_url))
    out.append(_geom_bounds(b, page_url))
    out.append(_flight_bounds(b, page_url))
    return out

def _flight_bounds(b, page_url):
    """The engine walks every flight, so a count from a link is a loop bound. A
    million flights on one route froze the page, 30 in every box did too, and
    a negative turn time broke it. Only cleanState() runs here, so a regression
    fails instead of hanging the test."""
    sp = b.new_page()
    try:
        sp.goto(page_url); sp.wait_for_timeout(3000)
        r = sp.evaluate("""() => { const bad = [], copy = x => JSON.parse(JSON.stringify(x));
          const look = (name, wild) => { const st = copy(state); wild(st); const left = cleanState(st);
            const v = st.routes.flatMap(r => Object.values(r.mix));
            if(v.some(x => !Number.isInteger(x) || x < 0 || x > 30)) bad.push(name + ': a count of ' + v.find(x => !Number.isInteger(x) || x < 0 || x > 30));
            if(v.reduce((a, x) => a + x, 0) > 5000) bad.push(name + ': ' + v.reduce((a, x) => a + x, 0) + ' turns');
            if(st.routes.length > 2000 || st.fleet.length > 40 || st.stations.length > 60) bad.push(name + ': a list too long');
            if(new Set(st.fleet.map(f => f.t)).size !== st.fleet.length || new Set(st.stations).size !== st.stations.length) bad.push(name + ': something listed twice');
            if(st.fleet.some(f => ['kt','gnd','turn','rng','util','F','PE','Y'].some(k => f[k] < 0))) bad.push(name + ': a number below zero');
            if(!left) bad.push(name + ': nothing reported as left out'); };
          for(const n of [1e6, 1e308, 2.5, -7]) look(String(n), st => { st.routes[0].mix = {A320: n}; });
          look('30 everywhere', st => { for(const r of st.routes) for(const t of TYPES) r.mix[t] = 30; });
          look('repeated routes', st => { const b = copy(st.routes); for(let i = 0; i < 20; i++) st.routes.push(...copy(b)); });
          look('repeated stations', st => { st.stations = Array(5000).fill(st.stations[0]); });
          look('every airport a base', st => { st.stations = Object.keys(AP); });
          look('repeated types', st => { for(let i = 0; i < 40; i++) st.fleet.push(copy(st.fleet[i % 3])); });
          look('many types', st => { for(let i = 0; i < 300; i++) st.fleet.push(Object.assign(copy(st.fleet[0]), {t: 'T' + i})); });
          look('negative times', st => { for(const f of st.fleet){ f.kt = -1; f.turn = -1e6; f.gnd = -1e6; } });
          // an airline the planner made must come through exactly as it went in
          for(const [id, st] of [['the example', state], ...STARTERS.map(s => [s.id, Object.assign(baseline(), copy(s.state))])]){
            const was = JSON.stringify(st), now = copy(st), left = cleanState(now); if(left || JSON.stringify(now) !== was) bad.push(id + ' was changed'); }
          return bad; }""")
        return ("flight counts", not r, "30 a box and 10,000 a day at most, own airlines untouched" if not r else "; ".join(r[:4]))
    except Exception as e:
        return ("flight counts", False, "threw: " + str(e).splitlines()[0][:160])
    finally:
        sp.close()

def _geom_bounds(b, page_url):
    """Cabin numbers become loop bounds too: rows by pitch, windows by cabin
    length, seats by seats across. A link with a pitch of 0 froze the page it
    was opened in, and every visit after. The sizes are checked before anything
    walks them, so a regression fails here instead of hanging the test."""
    sp = b.new_page()
    try:
        sp.goto(page_url); sp.wait_for_timeout(3000)
        r = sp.evaluate("""() => {
          const inside = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi, bad = [];
          const ok = (name, g) => { const was = bad.length;
            if(!inside(g.cabinLength, 200, 3000)) bad.push(name + ' cabin ' + g.cabinLength);
            for(const c in g.pitch) if(!inside(g.pitch[c], 20, 120)) bad.push(name + ' pitch ' + g.pitch[c]);
            for(const c in g.abreast) if(!inside(g.abreast[c], 1, 10) || g.abreast[c] % 1) bad.push(name + ' abreast ' + g.abreast[c]);
            if(g.exits.length > 40 || g.monuments.length > 40) bad.push(name + ' has too many parts');
            if(!g.exits.every(e => inside(e.x, 0, 1)) || !g.monuments.every(m => inside(m.x, 0, 1) && inside(m.len, 0, 3000))) bad.push(name + ' has a part outside the cabin');
            return bad.length === was; };
          for(const n of [0, -5, 1e-6, 2.5, 1e10, 1e308, 'x']){
            const g = cleanGeom({cabinLength: n, certifiedMax: n, abreast: {F: n, PE: n, Y: n}, pitch: {F: n, PE: n, Y: n},
              exits: Array(500).fill({type: 'III', x: n}), monuments: Array(500).fill({kind: 'galley', x: n, len: n, lavs: n})});
            if(!ok(String(n), g)) continue;
            const f = {t: 'X', F: 1e9, PE: 1e9, Y: 1e9, geom: g}, L = seatmapLayout(f);
            cabinToMarks(f, {F: 900, PE: 1800, Y: 1e9}); cvScene(f, L);
            if(L.placed > 1500) bad.push(n + ': ' + L.placed + ' seats');
          }
          // what the planner ships must come through exactly as it went in
          const flat = x => JSON.stringify(x, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v);
          for(const x of FRAMES.concat(FLEET_BASE)) if(x.geom && flat(cleanGeom(x.geom)) !== flat(x.geom)) bad.push((x.id || x.t) + ' was changed');
          return bad; }""")
        return ("cabin numbers", not r, "sizes no aircraft has are limited, shipped cabins untouched" if not r else "; ".join(r[:5]))
    except Exception as e:
        return ("cabin numbers", False, "threw: " + str(e).splitlines()[0][:160])
    finally:
        sp.close()

def _config_bounds(b, page_url):
    """A file's config numbers become loop bounds. Until 28 Oct 2026 a red-eye
    window like [0, 1e15] or a spoke push hour of -1e15 was taken, and the
    engine's 5-minute walk over it hung the page that opened the file. Refused
    values must leave the config as it was. This calls applyConfig() without a
    rebuild, so a regression fails here instead of hanging the test."""
    sp = b.new_page()
    try:
        sp.goto(page_url); sp.wait_for_timeout(3000)
        r = sp.evaluate("""() => { const was = JSON.stringify(currentConfig());
          applyConfig({redDep: [0, 1e15], redDepEvening: [1e15, 0], spokeEarliest: -1e15, redArr: 1e15, mct: -5,
                       stations: STA.concat(Array(5000).fill(STA[0])), banks: {Hub: Array(5000).fill(480), Focus: []},
                       curfew: {...CURFEW, LAX: [1e300, 1e300], BOS: [1380, 360], MCO: [-5, 1380], LAS: [360, 1e15], DEN: [600]}});
          const now = JSON.stringify(currentConfig()); return {same: was === now, now}; }""")
        return ("config numbers", r["same"], "out-of-day windows and curfews, repeated stations and endless banks refused" if r["same"]
                else "taken: " + r["now"][:220])
    except Exception as e:
        return ("config numbers", False, "threw: " + str(e).splitlines()[0][:160])
    finally:
        sp.close()

def _open_and_tour(sp, errs, how, pg, page_url, crafted):
    if how == "Share link":
        link = pg.evaluate("async (st) => '#n=z' + b64urlEncode(await gzipBytes(JSON.stringify(st)))", crafted)
        sp.goto(page_url + link); sp.wait_for_timeout(3000)
    elif how == "opened file":
        sp.goto(page_url); sp.wait_for_timeout(3000)
        sp.evaluate("""([st, a, t]) => importState({app: APP_ID, schema: STATE_SCHEMA, state: st,
            config: Object.assign(currentConfig(), {stations: [t], roles: {[t]: 'Hub', DEN: t},
              banks: {Hub: [a, 360], [t]: [1]}, curfew: {SJC: [t, 1380], [t]: [1, 2]},
              mct: a, redDep: [t, 1], redArr: t})})""", [crafted, HOSTILE_ATTR, HOSTILE_TAG])
        sp.wait_for_timeout(600)
    else:
        sp.goto(page_url); sp.wait_for_timeout(3000)
        sp.evaluate("(st) => localStorage.setItem(KEY, JSON.stringify(st))", crafted)
        sp.reload(); sp.wait_for_timeout(3000)
    r = sp.evaluate(TOUR)
    sp.wait_for_timeout(800)   # long enough for an onload or onerror to have fired
    r["ran"] = sp.evaluate("()=>!!window.__xss")
    good = r["opened"] and not r["thrown"] and r["views"] == 2 and r["paints"] and r["livery"] and r["seats"] and not r["handlers"] \
        and not r["imgs"] and not r["ran"] and not errs
    return (how, good, "opened, every tab drawn, no handler in the page, nothing ran" if good
            else json.dumps(r) + (f" page errors: {errs[:2]}" if errs else ""))


# Every airframe in the library and the fleet, at each cabin preset and with
# suites up front, drawn and measured on the page.
SEATMAPS = """() => {
    const bad = [], box = document.createElement('div'); box.style.cssText = 'position:absolute;left:0;top:0;width:1400px';
    document.body.appendChild(box); let maps = 0, seats = 0;
    const kinds = FRAMES.map(x => ({t: x.code, geom: x.geom})).concat(state.fleet.map(x => ({t: x.t, geom: x.geom})));
    for(const k of kinds) for(const p of SM_CABIN_PRESETS) for(const suites of [false, true]){
      if(suites && p.id !== 'standard') continue;
      const geom = JSON.parse(JSON.stringify(k.geom));
      if(suites){ geom.seat = Object.assign({}, geom.seat, {F: 'lieflat'}); geom.pitch = Object.assign({}, geom.pitch, {F: 44}); }
      const n = fitCabin(geom, p.pitch, p.shareF, p.sharePE); geom.pitch = applyPresetPitch(geom, p.pitch);
      const f = Object.assign({t: k.t, geom}, n), L = seatmapLayout(f), who = `${k.t} ${p.id}${suites ? ' suites' : ''}`;
      box.innerHTML = smSvg(L, f); maps++;
      const s = [...box.querySelectorAll('.sm-seat')], name = x => x.querySelector('title').textContent.split(' ')[0];
      seats += s.length;
      if(/NaN|undefined|Infinity/.test(box.innerHTML)) bad.push(who + ': a number is missing');
      if(s.length !== L.placed || !s.length) bad.push(`${who}: ${s.length} drawn, ${L.placed} placed`);
      if(new Set(s.map(name)).size !== s.length) bad.push(who + ': two seats share a number');
      const hull = box.querySelector('.pl-fuselage').getBoundingClientRect(), r = s.map(x => x.getBoundingClientRect());
      if(r.some(q => q.top < hull.top + 4 || q.bottom > hull.bottom - 4)) bad.push(who + ': a seat is through the wall');
      // chairs only: suites are sheared to interlock, so the boxes round them overlap
      const chair = s.map(x => !!x.querySelector('use'));
      for(let i = 0; i < r.length; i++) for(let j = i + 1; j < r.length && j < i + 14; j++)
        if(chair[i] && chair[j] && Math.min(r[i].right, r[j].right) - Math.max(r[i].left, r[j].left) > 1
           && Math.min(r[i].bottom, r[j].bottom) - Math.max(r[i].top, r[j].top) > 1){ bad.push(`${who}: ${name(s[i])} and ${name(s[j])} overlap`); i = j = 1e9; }
      // The nose is left, so the left side of the aircraft is the bottom: A is
      // the lowest seat of its row. Until 30 Dec 2026 the map was a mirror image.
      const row = L.rows.find(q => q.seats === q.abreast), at = i => { const q = s.find(x => name(x) === row.num + smLetter(row.abreast, i)); return q.getBoundingClientRect().top; };
      for(let i = 1; i < row.abreast; i++) if(at(i) >= at(i - 1)){ bad.push(who + ': seat A is on the right'); break; }
      if(row.abreast === 3 && at(0) - at(1) < (at(1) - at(2)) * 1.3) bad.push(who + ': the single seat is not on the left');
    }
    box.remove(); return {bad, maps, seats}; }"""

# Every paint layout and tail mark on the three shapes of aircraft, under names
# from one letter to the longest the name box takes.
PAINTS = """() => {
    const bad = [], was = JSON.stringify([state.brand, state.livery]), box = document.createElement('div'); document.body.appendChild(box); let n = 0;
    const types = ['a320', 'e175', 'e145'].map(id => { const x = FRAMES.find(f => f.id === id); return {t: x.code, geom: x.geom}; });
    for(const brand of ['I', 'Meridian Air', 'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW', 'The Very Long Airline Name Company Ltd.'])
      for(const scheme of LIVERY_SCHEMES) for(const [color2, at] of [[undefined, 0], ['#E0A526', 0], [undefined, {x: 0, y: 0, s: 2.6}], ['#E0A526', {x: 1, y: 1, s: 2.6}]]) for(const f of types){
        state.brand = brand; state.livery = liveryOf({livery: Object.assign({color: '#1F4E8C', mark: 'star', scheme, color2}, at && {nameAt: at, markAt: {x: 1, y: -1, s: 1.6}, parts: {tail: '#FFFFFF', body: '#15181C'}})}); applyLivery();
        box.innerHTML = liverySideView(f, 560); n++;
        const who = `${f.t} ${scheme}${at ? ' moved' : ''} "${brand.slice(0, 12)}"`, svg = box.firstChild, t = svg.querySelector('.pl-title');
        if(/NaN|undefined|Infinity/.test(box.innerHTML)) bad.push(who + ': a number is missing');
        if(!t){ bad.push(who + ': no name'); continue; }
        const b = t.getBBox(), d = sideDims(f);
        if(b.x < d.Ln || b.x + b.width > d.Ln + d.cab) bad.push(who + ': the name runs off the cabin');
        // each aircraft carries its own fin, since types can be painted differently
        if(at && getComputedStyle(svg.querySelector('symbol .pl-tail')).fill !== 'rgb(255, 255, 255)') bad.push(who + ': the tail is not the colour picked for it');
      }
    for(const mark of LIVERY_MARKS) if(mark !== 'logo' && !finMark({mark}, 'MA')) bad.push(mark + ' draws nothing');
    box.remove(); [state.brand, state.livery] = JSON.parse(was); applyLivery(); return {bad, n}; }"""

# What an A321 painted apart and an A320 in the airline's colours wear, read off
# the drawings: [A321, A320] for each place.
WORN = """() => { const css = c => { const d = document.createElement('i'); d.style.color = c; document.body.append(d); const v = getComputedStyle(d).color; d.remove(); return v; }, two = f => ['A321', 'A320'].map(f);
    goTab('fleet'); const hangar = two(t => getComputedStyle(document.querySelector(`[data-hgtype="${t}"] symbol .pl-tail`)).fill), mark = document.querySelectorAll('#hangar symbol g[transform] path').length === state.fleet.length;
    // the small aircraft stamped on the map: which of the two colours its pixels are nearest
    const near = t => { const a = planeArt(t, 20, '', 2).c, p = a.getContext('2d').getImageData(0, 0, a.width, a.height).data, n = {'15, 118, 110': 0, '197, 106, 18': 0};
      for(let i = 0; i < p.length; i += 4) if(p[i+3] > 200) for(const k in n) if(k.split(', ').every((v, j) => Math.abs(v - p[i+j]) < 6)) n[k]++;
      return `rgb(${Object.keys(n).sort((x, y) => n[y] - n[x])[0]})`; };
    NET.art.clear(); const art = two(near), map = two(t => css(topPaint(dimsOf(t), t).tail));
    goTab('schedule'); const fins = two(t => { const r = [...document.querySelectorAll('#tSched tbody tr')].find(x => x.cells[2].textContent === t); return getComputedStyle(r.querySelector('.fin')).getPropertyValue('--livery').trim(); });
    return {hangar, mark, map, art, fins}; }"""
TYPES_MOVE = """() => { const own = () => JSON.stringify(state.livery.types), was = own(), r = {}; goTab('settings'); document.querySelector("[data-lvwho='A321']").click();
    document.querySelector('#lvLikeRest').click(); r.back = own() === undefined && liveryFor('A321').color === state.livery.color; doUndo(); r.undone = own() === was;
    const f = state.fleet.find(x => x.t === 'A321'); smRenameRefs('A321', 'NEO'); f.t = 'NEO'; applyLivery(); r.renamed = own() === was.replace('A321', 'NEO') && lvSlot('NEO') === 1;
    state.fleet = state.fleet.filter(x => x.t !== 'NEO'); applyLivery(); r.removed = own() === undefined; return r; }"""

def check_drawings(b, page_url):
    """The seatmap and the livery, measured rather than looked at."""
    out = []; sp = b.new_page(viewport={"width":1480,"height":1050}); sp.set_default_timeout(8000)
    errs = []; sp.on("pageerror", lambda e: errs.append(str(e)))
    ready = lambda: (sp.wait_for_function("()=>typeof demandSettled !== 'undefined' && demandSettled"), sp.wait_for_timeout(400))
    try:
        sp.goto(page_url); ready()
        r = sp.evaluate(SEATMAPS)
        out.append(("seatmaps", not r["bad"], "; ".join(r["bad"][:3]) or f"{r['maps']} cabins, {r['seats']} seats, each drawn once, in its row, A on the left"))
        r = sp.evaluate(PAINTS)
        out.append(("paint", not r["bad"], "; ".join(r["bad"][:3]) or f"{r['n']} aircraft, the name fits on every one"))
        # picked with the real buttons, kept through a reload, undone in one step each
        sp.evaluate("()=>{ startAirline('__example'); goTab('settings'); }"); ready()
        for css in ("[data-lvcolor='#1F4E8C']", "[data-lvcolor2='#B3261E']", "[data-lvscheme='sweep']", "[data-lvmark='sun']"):
            sp.click(css); sp.wait_for_timeout(200)
        want = {"color": "#1F4E8C", "color2": "#B3261E", "scheme": "sweep", "mark": "sun"}
        a = sp.evaluate("()=>state.livery"); sp.reload(); ready(); z = sp.evaluate("()=>state.livery")
        out.append(("livery kept", a == want and z == want, "two colours, a layout and a mark survive a reload" if a == want == z else json.dumps([a, z])))
        # one part painted and the name dragged along the body, by mouse
        sp.evaluate("()=>goTab('settings')"); sp.wait_for_timeout(200)
        sp.click("[data-lvpick='tail']"); sp.click("[data-lvpartc='#FFFFFF']"); sp.wait_for_timeout(200)
        name = sp.locator(".lv-view [data-part='name']").first; name.scroll_into_view_if_needed(); q = name.bounding_box()
        x, y = q["x"] + q["width"]/2, q["y"] + q["height"]/2
        sp.mouse.move(x, y); sp.mouse.down(); sp.mouse.move(x + 25, y, steps=3); sp.mouse.move(x + 50, y, steps=3); sp.mouse.up(); sp.wait_for_timeout(300)
        moved = round(name.bounding_box()["x"] - q["x"]); a = sp.evaluate("()=>state.livery"); sp.reload(); ready(); z = sp.evaluate("()=>state.livery")
        good = abs(moved - 50) <= 2 and a == z and (z.get("parts") or {}).get("tail") == "#FFFFFF" and "nameAt" in z
        out.append(("painted by part", good, "a white tail and a name dragged 50 px, both kept" if good else json.dumps([moved, a, z])))
        # one type painted apart: it wears it everywhere, the rest of it follows the
        # airline, and it goes back in one press
        sp.evaluate("()=>{ startAirline('__example'); goTab('settings'); }"); ready()
        for css in ("[data-lvwho='A321']", "[data-lvcolor='#0F766E']", "[data-lvscheme='dipped']", "[data-lvwho='']", "[data-lvmark='star']", "[data-lvcolor2='#1F4E8C']"):
            sp.click(css); sp.wait_for_timeout(150)
        a = sp.evaluate("()=>state.livery"); sp.reload(); ready(); z = sp.evaluate("()=>state.livery"); r = sp.evaluate(WORN)
        want = {"color": "#C56A12", "mark": "star", "color2": "#1F4E8C", "types": {"A321": {"color": "#0F766E", "scheme": "dipped"}}}
        teal, amber = "rgb(15, 118, 110)", "rgb(197, 106, 18)"
        good = a == want and z == want and all(r[k] == [teal, amber] for k in ("hangar", "map", "art")) and r["fins"] == ["#0F766E", "#C56A12"] and r["mark"]
        out.append(("one type's paint", good, "on the hangar, the map and the flight list, kept, and the rest follows the airline" if good else json.dumps([a, z, r])[:400]))
        r = sp.evaluate(TYPES_MOVE)
        out.append(("paint and types", all(r.values()), "a renamed type keeps its paint, a removed one takes it along, Undo and Paint it like the rest" if all(r.values()) else json.dumps(r)))
    except Exception as e:
        out.append(("drawings", False, "threw: " + str(e).splitlines()[0][:160]))
    if errs: out.append(("page errors", False, str(errs[:2])))
    sp.close(); return out


# One drag of a cabin's grip must fit what it asks for, move seats and money, and
# leave the timetable alone. Until 30 Dec 2026 the fare index was always a dash,
# and a seat kind picked on a shipped type was gone after a reload.
CABIN = """() => { const f = smFleet(), g = f.geom, L = seatmapLayout(f), E = econOf(M), P = flightPremiums(M.flights);
    let rev = 0; for(const x of M.flights) if(x.t === f.t) rev += E.rev.legrev.get(x.id) || 0;
    const mean = t => { const q = M.flights.filter(x => x.t === t).map(x => P.prem.get(x.id)); return q.reduce((s, v) => s + v, 0) / q.length; };
    return {cab: [f.F, f.PE, f.Y], fits: !L.violations.length && L.placed === L.seats, rev: Math.round(rev),
      index: state.fleet.filter(x => M.flights.some(q => q.t === x.t)).every(x => { const i = fareIndex(x, M.flights, E.rev.cabins.mean, 600); return i > 0.3 && Math.abs(i - mean(x.t)) < 1e-6; }),
      shown: /Fare index\\s*\\d/i.test($('.sm-read').innerText), geom: [g.seat, g.style, g.screens],
      days: M.flights.map(x => [x.fn, x.o, x.d, x.t, x.dep, x.line].join()).join('|')}; }"""
# The 3D cabin is worked out without a graphics card: as many seats as the
# seatmap, and room parts that belong to one aircraft and no other.
SCENES = """() => { const bad = [], room = new Map(); let n = 0;
    for(const f of state.fleet){ const L = seatmapLayout(f), z = cvScene(f, L);
      if(z.seats.length !== L.placed) bad.push(`${f.t}: ${z.seats.length} seats in 3D, ${L.placed} on the map`); n += z.seats.length;
      if([...z.sets.values()].some(s => s.at.some(v => !Number.isFinite(v)))) bad.push(f.t + ': a number is missing');
      const walls = z.sets.map(s => s.key).filter(k => /^(over|room|bins|unit|end|divide|door|sign)/.test(k)); if(walls.length < 5) bad.push(`${f.t}: only ${walls.length} room parts`);
      for(const k of walls){ if(room.has(k)) bad.push(`${f.t} shares ${k.split('@')[0]} with ${room.get(k)}`); room.set(k, f.t); } }
    return {bad, n}; }"""

# Every design of First on every aircraft that has one, measured from the shapes
# themselves. In December 2026 the last suite reached into the row behind and the
# first into the galley, with no wall at either end of it. The front row behind a
# galley had an inch in front of its leg rest, and a suite's walls hid its windows,
# so both of those are measured here too: the inches at knee height, and whether a
# line from each suite's pillow reaches the middle of a window.
FITS = """() => { const bad = [], size = new Map(), was = cvLod; let n = 0; cvLod = 1;
    // how far a shape reaches fore and aft, for each 4 inches of its height, and across
    const reach = s => { if(!size.has(s.key)){ const M = s.make(), q = {x: [1e9, -1e9], z: {}}; for(let i = 0; i < M.v.length; i += 9){ const [x, y, z] = M.v.slice(i, i + 3), k = Math.floor(y/4), b = q.z[k] = q.z[k] || [1e9, -1e9];
        q.x = [Math.min(q.x[0], x), Math.max(q.x[1], x)]; q.z[k] = [Math.min(b[0], z), Math.max(b[1], z)]; } size.set(s.key, q); } return size.get(s.key); };
    const each = (z, re, fn) => { for(const s of z.sets) if(re.test(s.key)){ const q = reach(s); for(let i = 0; i < s.at.length; i += 4) fn(q, s.at[i], s.at[i+2], s.at[i+3] < 0, s.key); } };
    // does a shape stand between two points?
    const solid = new Map(), crosses = ([make, key, x, y, z, w], from, to) => { if(!solid.has(key)) solid.set(key, make()); const M = solid.get(key), s = Math.sign(w), at = p => [(p[0] - x)*s, p[1] - y, p[2] - z], a = at(from), b = at(to), d = b.map((v, i) => v - a[i]);
      const P = i => [M.v[i*9], M.v[i*9+1], M.v[i*9+2]], sub = (p, q) => [p[0]-q[0], p[1]-q[1], p[2]-q[2]], X = (p, q) => [p[1]*q[2]-p[2]*q[1], p[2]*q[0]-p[0]*q[2], p[0]*q[1]-p[1]*q[0]], D = (p, q) => p[0]*q[0]+p[1]*q[1]+p[2]*q[2];
      for(let i = 0; i < M.i.length; i += 3){ const p = P(M.i[i]), e = sub(P(M.i[i+1]), p), f = sub(P(M.i[i+2]), p), h = X(d, f), n = D(e, h); if(Math.abs(n) < 1e-9) continue;
        const t = sub(a, p), u = D(t, h)/n; if(u < 0 || u > 1) continue; const q = X(t, e), v = D(d, q)/n; if(v < 0 || u + v > 1) continue; const l = D(f, q)/n; if(l > 0.02 && l < 0.98) return true; } return false; };
    for(const f0 of state.fleet) if(f0.F) for(const st of SEAT_STYLES.filter(s => s.cabin === 'F')){
      const g = structuredClone(f0.geom || {}), f = Object.assign({}, f0, {geom: g}); g.seat = Object.assign({}, g.seat, {F: st.kind}); g.style = Object.assign({}, g.style, {F: st.id}); g.pitch = Object.assign({}, g.pitch, {F: defaultPitchFor(st.kind, 'F')});
      const L = seatmapLayout(f), z = cvScene(f, L), name = f.t + ' ' + st.id, F = L.rows.filter(r => r.c === 'F'), next = L.rows.find(r => r.c !== 'F'); if(!F.length || !next) continue; n++;
      const end = F[F.length-1].x + F[F.length-1].pitch, unit = L.blockers.find(k => k.a >= end - 1 && k.a <= next.x), walls = {}, aisle = new Map(); let wall = false;
      each(z, /^divide/, (q, x, at) => { wall = true; for(const k in q.z) walls[k] = q.z[k].map(v => v + at); });
      if(!unit && !wall) bad.push(name + ': no wall behind First');
      each(z, /^(suite|club|shell|plus|legroom|padded|slim)/, (q, x, at, flip, key) => {
        const xs = q.x.map(v => x + (flip ? -v : v)), w2 = aisle.get(at) || [-99, 99]; aisle.set(at, xs[0] + xs[1] < 0 ? [Math.max(w2[0], ...xs), w2[1]] : [w2[0], Math.min(w2[1], ...xs)]);
        for(const k in q.z){ const [a, b] = q.z[k].map(v => v + at), w = walls[k];
          if(/^suite/.test(key) && (a < F[0].x - 1 || b > (unit ? unit.a + 1 : next.x - 3))) bad.push(`${name}: a suite runs ${a.toFixed()} to ${b.toFixed()} in a cabin of ${F[0].x.toFixed()} to ${end.toFixed()}`);
          if(w && a < w[1] - 1.2 && b > w[0] + 1.2) bad.push(`${name}: ${key.slice(0, 7)} goes through the wall`); } });
      const faces = []; each(z, /^(unit|divide)/, (q, x, at) => { for(const k of [4, 5]) if(q.z[k]) faces.push([k, q.z[k][1] + at]); });
      each(z, /^(club|shell|plus|legroom|padded|slim)/, (q, x, at, flip, key) => { for(const [k, face] of faces) if(q.z[k]){ const d = q.z[k][0] + at - face; if(d > -20 && d < 8) bad.push(`${name}: ${d.toFixed(1)} in for the knees between ${key.slice(0, 7)} and the wall ahead`); } });
      const panes = [], walls3 = []; for(const s of z.sets){ if(/^window/.test(s.key)) for(let i = 0; i < s.at.length; i += 4) panes.push([Math.sign(s.at[i]), s.at[i+2]]); if(/^suite/.test(s.key)) for(let i = 0; i < s.at.length; i += 4) walls3.push([s.make, s.key, ...s.at.slice(i, i + 4)]); }
      for(const e of z.seats) if(e.row.kind === 'lieflat'){ const side = Math.sign(e.eye[0]), near = walls3.filter(k => Math.sign(k[2]) === side && Math.abs(k[4] - e.eye[2]) < 80);
        const seen = panes.filter(w => w[0] === side && Math.abs(w[1] - e.eye[2]) < 45).some(w => !near.some(k => crosses(k, e.eye, [side*(z.B.W - 1), CV_WINY, w[1]]))); if(!seen) bad.push(`${name}: no window in sight from ${e.id}`); }
      const clear = Math.min(...[...aisle.values()].map(v => v[1] - v[0])); if(clear < 16.5) bad.push(`${name}: the aisle is ${clear.toFixed(1)} in wide`); }
    cvLod = was; return {bad: [...new Set(bad)], n}; }"""

# The picture is as many pixels across as the screen gives it, and is again once a
# slow spell is over. In December 2026 six slow moments, from any cause, left it
# 480 across until the page was reloaded.
SHARP = """() => { const run = cvRun, slow = run.slow, all = () => ['still', 'move', 'seat'].forEach(what => [1, 8].forEach(n => { run.V.n = 4; cvPace({what, n}, ms); })); let ms = 900;
    run.slow = false; for(let i = 0; i < 60; i++) all(); const low = run.still; ms = 9; for(let i = 0; i < 60; i++) all();
    const box = $('#cvHost .cv-stage').getBoundingClientRect(), want = Math.round(box.width * Math.min(devicePixelRatio, 2)), kept = !run.slow; cvAim(false); const w = run.V.w;
    run.slow = slow; run.sig = ''; cvWake(); return {low, kept, w, want}; }"""

# The picture's average red, green and blue, once it has settled on a new light.
TINT = """() => { cvShow(cvRun.V); const c = document.createElement('canvas'); c.width = 48; c.height = 27; const x = c.getContext('2d'); x.drawImage(CV.canvas, 0, 0, 48, 27);
    const d = x.getImageData(0, 0, 48, 27).data, t = [0, 0, 0]; for(let i = 0; i < d.length; i++) if(i % 4 < 3) t[i % 4] += d[i]/1296; return t.map(Math.round); }"""

# How many passes the page has sent that the machine has not drawn yet, at worst.
AHEAD = """() => { const real = cvPass; let open = []; window.cvAhead = 0;
    cvPass = V => { real(V); const g = CV.gl; open.push(g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE, 0));
      open = open.filter(f => g.getSyncParameter(f, g.SYNC_STATUS) === g.UNSIGNALED); window.cvAhead = Math.max(window.cvAhead, open.length); }; }"""

def check_cabin(p, page_url):
    """The cabin: dragged, reseated, lit, and drawn in 3D.

    The 3D view gets a browser of its own that draws in software, because the
    plain one has no WebGL. Both bugs found on the day it was built needed a real
    browser: a button in the picture that a mouse could not press, and a finished
    picture that went dark when the panel round it was redrawn.
    """
    out = []; b = p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    sp = b.new_page(viewport={"width":1280,"height":1000}); sp.set_default_timeout(8000); errs = []; sp.on("pageerror", lambda e: errs.append(str(e)))
    ready = lambda: (sp.wait_for_function("()=>typeof demandSettled !== 'undefined' && demandSettled && econReady()", timeout=20000), sp.wait_for_timeout(400))
    try:
        sp.goto(page_url); ready()
        sp.evaluate("()=>{ startAirline('__example'); dismissHint(true); goTab('fleet'); smType = 'A320'; drawSeatmap(); }"); ready()
        a = sp.evaluate(CABIN); g = sp.locator("[data-smedge='F'] .sm-grip"); g.scroll_into_view_if_needed(); q = g.bounding_box()
        x, y = q["x"] + q["width"]/2, q["y"] + q["height"]/2
        sp.mouse.move(x, y); sp.mouse.down(); sp.mouse.move(x + 25, y, steps=3); sp.mouse.move(x + 50, y, steps=3); sp.mouse.up(); ready()
        z = sp.evaluate(CABIN); same = a["days"] == z["days"]
        good = z["fits"] and z["cab"][0] > a["cab"][0] and z["rev"] != a["rev"] and same
        out.append(("cabin drag", good, f"{a['cab']} to {z['cab']}, it fits, and no flight moved" if good else json.dumps([a["cab"], z["cab"], z["fits"], a["rev"], z["rev"], same])))
        out.append(("fare index", a["index"] and z["index"] and z["shown"], "the revenue model's own average, before and after" if a["index"] and z["index"] and z["shown"] else json.dumps([a["index"], z["index"], z["shown"]])))
        for css in ("[data-cvstyle='F:door']", "[data-cvstyle='Y:padded']", "[data-cvscreen='Y']"): sp.click(css); ready()
        k = sp.evaluate(CABIN); sp.reload(); ready(); sp.evaluate("()=>{ goTab('fleet'); smType = 'A320'; drawSeatmap(); }"); r = sp.evaluate(CABIN)
        good = r["geom"] == k["geom"] and r["geom"][0]["F"] == "lieflat" and r["geom"][1] == {"F": "door", "Y": "padded"} and r["geom"][2] == {"Y": 0} and r["rev"] == k["rev"] != z["rev"]
        out.append(("seats kept", good, "a suite, a padded seat and no screens survive a reload, and the suite earns differently" if good else json.dumps([k["geom"], r["geom"], z["rev"], k["rev"], r["rev"]])))
        s = sp.evaluate(SCENES)
        out.append(("cabin in 3D", not s["bad"], "; ".join(s["bad"][:3]) or f"{s['n']} seats, the seatmap's own, each aircraft in its own room"))
        s = sp.evaluate(FITS)
        out.append(("cabin fits", not s["bad"] and s["n"] >= 8, "; ".join(s["bad"][:3]) or f"{s['n']} First cabins, each with its wall, clear of the galley, the aisle and the row behind, room for knees in front, and a window from every suite"))
        if not sp.evaluate("()=>!!document.createElement('canvas').getContext('webgl2')"):
            out.append(("cabin picture", True, "NOT CHECKED: this browser has no WebGL2 at all"))
        else:
            sp.evaluate("()=>$('#cvHost').scrollIntoView({block:'start'})"); sp.evaluate(AHEAD); sp.click("[data-cv='draw']")
            sp.wait_for_selector(".cv-stage.ready", timeout=45000)
            tone = """() => { cvShow(cvRun.V); const c = document.createElement('canvas'); c.width = 48; c.height = 27; const x = c.getContext('2d'); x.drawImage(CV.canvas, 0, 0, 48, 27);
              const d = x.getImageData(0, 0, 48, 27).data, v = []; for(let i = 0; i < d.length; i += 4) v.push(d[i] + d[i+1] + d[i+2]); v.sort((m, n) => m - n);
              return [v[65], v[v.length - 65], CV.gl.getError()]; }"""
            lo, hi, err = sp.evaluate(tone)
            sp.evaluate("()=>drawSeatmap()"); back = True
            try: sp.wait_for_selector(".cv-stage.ready", timeout=45000)
            except Exception: back = False
            good = hi - lo > 150 and not err and back
            out.append(("cabin picture", good, "drawn on a real click, light and dark in it, and still there after a redraw" if good else json.dumps({"dark": lo, "light": hi, "gl": err, "after redraw": back})))
            # The light: a scene turns the picture its own colour, and a change
            # to one strip shows, undoes and lasts. None of it is worth money.
            settled = lambda: (sp.wait_for_function("()=>cvRun.V && cvRun.V.n >= 8 && cvRun.sig.includes(JSON.stringify(liveryOf(state).light || null))", timeout=45000), sp.wait_for_timeout(200))
            was = sp.evaluate(CABIN); day = sp.evaluate(TINT); lit = lambda: sp.evaluate("()=>[state.livery.light, state.livery.lights || null]")
            sp.click("[data-cvmood='night']"); settled(); night = sp.evaluate(TINT)
            sp.locator("[data-cvlit='wall']").fill("#00ff00"); sp.locator("[data-cvlit='level']").fill("90"); mine = lit()
            sp.wait_for_function("()=>cvRun.V.light.wash[1] > cvRun.V.light.wash[2] && cvRun.V.n >= 8", timeout=20000); green = sp.evaluate(TINT)
            sp.evaluate("()=>doUndo()"); ready(); back1 = lit(); sp.evaluate("()=>doRedo()"); ready(); now = sp.evaluate(CABIN)
            # Sixteen is a batch of passes and one seat picture. Until 30 Dec 2026 the
            # page sent them all at once, and this reload took 13 seconds.
            ahead = sp.evaluate("()=>window.cvAhead")
            out.append(("cabin keeps up", 0 < ahead <= 16, f"never more than {ahead} passes ahead of the drawing" if 0 < ahead <= 16 else f"{ahead} passes sent before they were drawn"))
            sp.reload(); ready(); kept = lit()
            blue = lambda t: t[2] / max(1, t[0]); want = ["night", {"night": {"wall": "#00FF00", "level": 90}}]
            good = blue(night) > 1.3 * blue(day) and green[1] / max(1, green[2]) > 1.2 * night[1] / max(1, night[2]) and mine == kept == want \
                and back1 == ["night", {"night": {"wall": "#00FF00"}}] and now["rev"] == was["rev"] and now["days"] == was["days"]
            out.append(("cabin lighting", good, "Night is bluer, a changed strip shows, undoes and survives a reload, and no fare or flight moved" if good
                else json.dumps({"day": day, "night": night, "green": green, "mine": mine, "undone": back1, "kept": kept, "money": [was["rev"], now["rev"]]})))
            # A picture for each design. Extra legroom is the economy seat, so those
            # two match. Padded once wore Slimline's as well.
            sp.evaluate("()=>{ goTab('fleet'); smType = 'A320'; drawSeatmap(); $('#cvHost').scrollIntoView({block:'start'}); }"); sp.click("[data-cv='draw']")
            sp.wait_for_function("()=>document.querySelectorAll('.cv-pic img').length === SEAT_STYLES.length", timeout=60000)
            cards = sp.evaluate("()=>[...document.querySelectorAll('.cv-pic img')].map(i => i.src)")
            alike = len(cards) - len(set(cards)); same = sp.evaluate("()=>SEAT_STYLES.length") == len(cards)
            out.append(("seat pictures", same and alike <= 1, f"{len(cards)} designs drawn, and only Extra legroom looks like another" if same and alike <= 1 else f"{len(cards)} pictures, {alike} the same as another"))
            s = sp.evaluate(SHARP); good = s["low"] > 0 and s["kept"] and s["w"] == s["want"]
            out.append(("cabin stays sharp", good, f"{s['w']} pixels across, the screen's own, after a slow spell" if good else json.dumps(s)))
    except Exception as e:
        out.append(("cabin", False, "threw: " + str(e).splitlines()[0][:160]))
    if errs: out.append(("page errors", False, str(errs[:2])))
    b.close(); return out

def check_flight(b, page_url):
    """The card for one flight must say what the models say, and keep time with
    the map. It reads the schedule and may not change it."""
    out = []; sp = b.new_page(viewport={"width":1280,"height":1000}); sp.set_default_timeout(8000); errs = []; sp.on("pageerror", lambda e: errs.append(str(e)))
    try:
        sp.goto(page_url); sp.wait_for_function("()=>typeof demandSettled !== 'undefined' && demandSettled && econReady()", timeout=20000)
        fn = sp.evaluate("""() => { startAirline('__example'); dismissHint(true); goTab('map'); LIVE.speed = 0; LIVE.clock = 1080; drawPlanes();
            return airborne(1080).filter(x => x.fr > .3 && x.fr < .6).sort((x, y) => y.f.nm - x.f.nm)[0].f.fn; }""")
        sp.wait_for_function("()=>econReady()", timeout=20000)
        sp.evaluate("fn => document.querySelector(`.plane[data-fn='${fn}'] circle`).dispatchEvent(new MouseEvent('click', {bubbles: true}))", fn); sp.wait_for_timeout(300)
        r = sp.evaluate("""fn => { const f = M.flights.find(x => x.fn === fn), E = econOf(M), c = E.cost.flights.find(x => (x.f || x).id === f.id), t = $('#mapside').innerText, ty = state.fleet.find(x => x.t === f.t);
            const rev = E.rev.legrev.get(f.id) || 0, bar = () => +$('.fl-bar').getAttribute('aria-valuenow'), at = bar(), was = JSON.stringify(M.checks);
            LIVE.clock += 20; drawPlanes(); const later = bar(); LIVE.clock = f.depU + f.blkMin + 5; drawPlanes();
            return {pax: t.includes(`${fmt(Math.round(E.rev.boarded.get(f.id) || 0))} of ${fmt(ty.F + ty.PE + ty.Y)}`), fares: t.includes(moneyK(rev)), net: t.includes(moneyK(rev - c.cost.direct)),
              ends: t.includes(f.o) && t.includes(f.d) && t.includes(hhmm(f.arr)), at, on: later > at, landed: /Landed/.test($('.fl-now').innerText), art: !!$('.fl .sideview')}; }""", fn)
        good = all(v for v in r.values())
        out.append(("flight card", good, "who is on board, fares and result are the model's, and it lands on time" if good else json.dumps(r)))
        sp.click("#clrSel"); shut = sp.locator(".fl").count() == 0
        out.append(("flight card shuts", shut, "back to the busiest markets" if shut else "still open"))
    except Exception as e:
        out.append(("flight card", False, "threw: " + str(e).splitlines()[0][:160]))
    if errs: out.append(("page errors", False, str(errs[:2])))
    sp.close(); return out


def check_route_card(b, page_url):
    """The card for one route: its figures are the other tabs' figures, trying changes
    changes nothing, and what it offers is what the readout reports once it is made."""
    out = []; sp = b.new_page(viewport={"width":1400,"height":1000}); sp.set_default_timeout(15000); errs = []; sp.on("pageerror", lambda e: errs.append(str(e)))
    ready = "()=>typeof demandSettled !== 'undefined' && demandSettled && $('#kpis').getAttribute('aria-busy') !== 'true' && !!econReady()"
    tried = "()=>!!document.querySelector('.rc-all')"
    def say(name, good, fine, bad): out.append((name, bool(good), fine if good else (bad if isinstance(bad, str) else json.dumps(bad))[:300]))
    try:
        sp.goto(page_url); sp.wait_for_function(ready); sp.evaluate("()=>{ startAirline('__example'); dismissHint(true); goTab('network'); }"); sp.wait_for_timeout(200); sp.wait_for_function(ready)
        # from the table, by a real click
        sp.locator("#tRoutes [data-route='SJC|LAS'], #tRoutes [data-route='LAS|SJC']").first.click(); sp.wait_for_selector("#routeCard .rc-bar")
        r = sp.evaluate("""() => { const t = $('#routeCard').innerText, k = 'LAS|SJC', E = econOf(M), row = routeMoney().get(k), R = relOf(M), F = M.flights.filter(f => pairKey(f.o, f.d) === k);
            const pax = F.reduce((a, f) => a + E.rev.boarded.get(f.id), 0), seats = F.reduce((a, f) => a + SPEC[f.t].seats, 0), ok = F.reduce((a, f) => a + R.ok[R.run.F.findIndex(x => x.id === f.id)], 0)/F.length;
            const f = routeFacts('SJC', 'LAS'), bars = [...document.querySelectorAll('#routeCard .rc-f')];
            return {full: t.includes(Math.round(pax/seats*100) + '%'), split: Math.abs(f.local + f.conn - pax) < 1, onTime: t.includes(Math.round(ok*100) + '%'), money: t.includes(moneyK(row.contrib)),
              flights: bars.length === F.length && F.every(x => bars.some(b => +b.dataset.rcfly === x.fn)), planes: document.querySelectorAll('#routeCard .rc-air .sideview').length === Object.keys(f.m.mix).length,
              map: (c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, s = new Set(); for(let i = 0; i < d.length; i += 404) s.add(d[i] + ',' + d[i+1] + ',' + d[i+2]); return s.size > 20; })($('.rc-map')), focus: document.activeElement === $('#routeCard h3')}; }""")
        say("route card", all(r.values()), "its load, punctuality and result are the other tabs' figures", r)
        # trying changes writes nothing, and the offer comes true: a route between two bases, one from a base, and one dropped
        was = sp.evaluate("()=>{ window.__m = M; return JSON.stringify(state.routes); }"); promise = []
        for o, d in (("SJC", "LAS"), ("SJC", "IAH"), ("PIT", "BOS")):
            sp.evaluate("([o, d])=>openRoute(o, d)", [o, d]); sp.wait_for_function(tried)
            quiet = sp.evaluate("w=>M === window.__m && JSON.stringify(state.routes) === w", was)
            # the best, and one that is not: any of them must come true
            for nth in (0, 1):
                x = sp.evaluate("""nth => { const {o, d} = RC, T = rcTries(o, d), best = bestTry(T), x = nth || !best ? T.find(x => x !== best && x.by && Math.abs(x.r.net) > 500) : best; if(!x) return null;
                    const said = {i: T.indexOf(x), say: x.say, net: netSgn(x.r.net, netK), air: x.r.aircraft.map(a => [a.t, a.d]), fails: x.r.fails[1], button: !!$('[data-rcdo]')};
                    $('#readout').hidden = true; if(x === best) $('[data-rcdo]').click(); else { changeRoute(state.routes, o, d, x.by); rebuild('try'); } return said; }""", nth)
                if not x: continue
                sp.wait_for_function("()=>!$('#readout').hidden"); sp.wait_for_function(ready)
                got = sp.evaluate("()=>({net: $('#readout .ro-v').textContent, air: Object.fromEntries(M.fleet.map(f => [f.t, f.total])), fails: failsOf(M), was: Object.fromEntries(window.__m.fleet.map(f => [f.t, f.total])), gone: !RC})")
                promise.append((f"{o}-{d} {x['say']}", got["net"].startswith(x["net"] + "/day") and all(got["air"][t] - got["was"][t] == n for t, n in x["air"]) and got["fails"] == x["fails"] and got["gone"] == (x["say"] == "Stop flying it") and quiet, x["net"], got["net"]))
                sp.evaluate("()=>doUndo()"); sp.wait_for_timeout(200); sp.wait_for_function(ready); sp.evaluate("()=>{ window.__m = M; }")
                sp.evaluate("([o, d])=>openRoute(o, d)", [o, d]); sp.wait_for_function(tried)
        back = sp.evaluate("w=>JSON.stringify(state.routes) === w", was)
        say("route card's change", len(promise) >= 5 and all(p[1] for p in promise) and back, f"{len(promise)} changes each did what the card said, and Undo took them back", {"undone": back, "wrong": [p for p in promise if not p[1]], "n": len(promise)})
        # it closes, moves into the map's panel, opens a flight, and survives a route that goes
        sp.keyboard.press("Escape"); shut = sp.evaluate("()=>$('#routeCard').hidden && !RC")
        sp.evaluate("()=>openRoute('SJC', 'BOS')"); sp.evaluate("()=>goTab('map')"); on = sp.evaluate("()=>$('#routeCard').hidden && $('#mapside .rc h3').textContent + '/' + document.querySelectorAll('.rc').length")
        fn = sp.evaluate("()=>+$('#mapside .rc-f').dataset.rcfly"); sp.click("#mapside .rc-f"); fl = sp.evaluate("()=>[LIVE.sel, !!$('#mapside .fl')]"); sp.click("#mapside .fl [data-route]"); again = sp.locator("#mapside .rc").count()
        sp.evaluate("()=>{ goTab('network'); openRoute('SJC', 'BOS'); startAirline('__empty') }"); sp.wait_for_timeout(300); gone = sp.evaluate("()=>$('#routeCard').hidden")
        say("route card moves", shut and on == "SJC–BOS/1" and fl == [fn, True] and again == 1 and gone, "Escape shuts it, the map's panel takes it over, and it goes with its route", [shut, on, fl, fn, again, gone])
        # on a phone it fits; an airline with a hub and three types; over the 180th degree
        sp.set_viewport_size({"width": 375, "height": 740}); sp.evaluate("()=>{ startAirline('hub'); goTab('network'); }"); sp.wait_for_timeout(200); sp.wait_for_function(ready)
        wide = sp.evaluate("""async () => { const m = M.markets[0]; openRoute(m.a, m.b); await new Promise(r => setTimeout(r, 200)); const c = $('#routeCard'), w = [c.scrollWidth - c.clientWidth, document.documentElement.scrollWidth - innerWidth, c.clientWidth > 360];
            state.fleet.forEach(f => f.rng = 9000); state.routes.push({o: STA[0], d: 'SYA', mix: {[state.fleet[0].t]: 1}}); rebuild('far'); return w; }"""); sp.wait_for_timeout(300); sp.wait_for_function(ready)
        sp.evaluate("()=>openRoute(STA[0], 'SYA')"); sp.wait_for_function(tried); far = sp.evaluate("()=>$('#routeCard').innerText.includes('SYA')")
        sp.reload(); sp.wait_for_function(ready); sp.evaluate("()=>{ goTab('network'); openRoute(STA[0], 'SYA'); }"); sp.wait_for_function(tried)
        say("route card on a phone", wide[0] <= 0 and wide[1] <= 0 and wide[2] and far, "fits, and still works after a reload", [wide, far])
    except Exception as e:
        out.append(("route card", False, "threw: " + str(e).splitlines()[0][:200]))
    if errs: out.append(("page errors", False, str(errs[:2])))
    sp.close(); return out


def check_start(b, page_url):
    """Starting your own airline, by hand: what you chose is what opens, trying
    things out touches nothing, and no page of an airline with nothing in it
    prints NaN. Until 31 Dec 2026 an empty airline said NaN on two of them."""
    out = []; errs = []
    ready = "()=>typeof demandSettled !== 'undefined' && demandSettled && $('#kpis').getAttribute('aria-busy') !== 'true' && !!econReady()"
    at = "(a)=>{ $('#stMap').scrollIntoView({block: 'center'}); const c = $('#stMap').getBoundingClientRect(), [x, y] = startXY(ST.F, netAt(a)); return [c.left + x, c.top + y]; }"
    look = """()=>({brand: state.brand, code: state.code, sta: STA.join(), roles: JSON.stringify(state.roles), routes: state.routes.map(r => r.o + r.d + JSON.stringify(r.mix)).join(), color: state.livery.color, color2: state.livery.color2 || '',
        fails: failsOf(M), short: M.fleet.reduce((a, f) => a + f.short, 0), air: M.totals.totalFleet, deps: M.totals.deps, tab, open: !$('#welcome').hidden})"""
    def say(name, good, fine, bad): out.append((name, bool(good), fine if good else json.dumps(bad, ensure_ascii=False)[:500]))
    # The map opens on the side of the Atlantic the visitor's clock says. GitHub's runs
    # on UTC, so until 1 Jan 2027 this clicked for Denver on a map of Europe there.
    def page(route=None, zone="America/New_York", **o):
        sp = b.new_context(timezone_id=zone, **(o or {"viewport": {"width": 1440, "height": 900}})).new_page(); sp.set_default_timeout(15000); sp.on("pageerror", lambda e: errs.append(str(e)))
        if route: sp.route("**/demand.*.json", route)
        return sp
    def settle(sp): sp.wait_for_timeout(180); sp.wait_for_function(ready)
    def home(sp, q): sp.fill("#stHome", q); sp.press("#stHome", "Enter"); sp.wait_for_timeout(150)
    try:
        # the whole way through, with a mouse
        sp = page(); sp.goto(page_url); settle(sp); was = sp.evaluate("()=>JSON.stringify([state, M.totals, STA, TYPES, FLEET_PINNED, Object.keys(SPEC)])"); first = sp.evaluate(look)
        off = sp.evaluate("()=>$('#stGo').disabled"); sp.fill("#stName", "Blue <img src=x onerror=window.__xss=1> Air"[:40]); sp.click("[data-stcol='#0F766E']"); sp.click("[data-stcol2='#C56A12']")
        sp.mouse.click(*sp.evaluate(at, "DEN")); sp.wait_for_timeout(200); offer = sp.evaluate("()=>({home: ST.home, picks: [...ST.picks.keys()], list: ST.offer.map(o => o.d)})")
        drop = offer["picks"][0]; sp.uncheck(f"[data-stpick='{drop}']"); far = sp.evaluate("()=>cityLights().slice().reverse().map(x => x[0]).find(c => !ST.offer.some(o => o.d === c) && dist('DEN', c) > 500 && dist('DEN', c) < 1500)")
        sp.mouse.click(*sp.evaluate(at, far)); sp.wait_for_timeout(150); picks = sp.evaluate("()=>[...ST.picks].map(([d, n]) => 'DEN' + d + JSON.stringify({[ST.t]: n})).sort()"); told = sp.evaluate("()=>[ST.sum.routes, ST.sum.deps, ST.sum.air]")
        still = sp.evaluate("()=>JSON.stringify([state, M.totals, STA, TYPES, FLEET_PINNED, Object.keys(SPEC)])") == was
        sp.click("#stGo"); settle(sp); a = sp.evaluate(look); earned = sp.evaluate("()=>Object.keys(firstsLog())"); sp.wait_for_timeout(300); sp.reload(); settle(sp); r = sp.evaluate(look); ran = sp.evaluate("()=>!!window.__xss || !!document.querySelector('img[src=x]')")
        good = first["open"] and off and offer["home"] == "DEN" and "SJC" in offer["list"] and still and a["sta"] == "DEN" and a["roles"] == '{"DEN":"P2P"}' and sorted(x + "}" for x in a["routes"].rstrip("}").split("},")) == picks and "DEN" + drop not in a["routes"] and "DEN" + far in a["routes"] \
            and (a["color"], a["color2"], a["fails"], a["short"], a["tab"], a["open"]) == ("#0F766E", "#C56A12", 0, 0, "map", False) and told == [len(picks), a["deps"], a["air"]] and not earned and dict(r, tab="") == dict(a, tab="") and a["brand"].startswith("Blue <img") and not ran
        say("by hand", good, f"{len(picks)} routes, {a['deps']} flights and {a['air']} aircraft open as promised, last a reload, and leave the other airline alone until then", [first["open"], off, offer, drop, far, still, picks, told, a, earned, r, ran])
        # coming back to it: keep what you have, or start another and undo it
        sp.evaluate("()=>{ goTab('settings'); dismissHint(true); }"); sp.click("#btnStartOver"); home(sp, "BOS"); sp.click("[data-welclose]"); k = sp.evaluate(look)
        sp.click("#btnStartOver"); home(sp, "BOS"); sp.click("#stGo"); settle(sp); n = sp.evaluate(look); sp.click("#btnUndo"); settle(sp); u = sp.evaluate(look); same = lambda x: all(x[i] == a[i] for i in ("brand", "routes", "sta", "color", "air"))
        say("coming back", same(k) and not k["open"] and n["sta"] == "BOS" and n["brand"] == "My Airline" and same(u), "Keep what I have changes nothing, and Undo brings the old airline back", [k, n, u])
        # The form's styles once shared a class name with the Board's Status cells, and
        # each flight took a third of the screen. Every table on every tab stays a table.
        sp.evaluate("()=>{ startAirline('__example'); dismissHint(true); }"); settle(sp)
        bent = sp.evaluate("""async ()=>{ const out = []; let cells = 0, tall = 0; $('#bWhen').value = 'all';
            for(const t of ALL_PANES){ goTab(t); await new Promise(r => setTimeout(r, 120)); for(const x of document.querySelectorAll(`#pane-${t} td, #pane-${t} th`)){ cells++; if(!/^(table-cell|none)$/.test(getComputedStyle(x).display)) out.push(`${t} ${x.className} ${getComputedStyle(x).display}`); }
              if(t === 'board') for(const r of document.querySelectorAll('.fids tbody tr')) tall = Math.max(tall, r.getBoundingClientRect().height); }
            return {bent: [...new Set(out)].slice(0, 6), cells, tall}; }""")
        say("tables stay tables", not bent["bent"] and bent["cells"] > 500 and 30 < bent["tall"] < 80, f"{bent['cells']:,} cells on every tab, and no flight on the Board taller than {bent['tall']:.0f} pixels", bent)
        # homes of every size: what the form offers is a sound airline
        m = sp.evaluate("""()=>{ welcomeOpen = true; drawWelcome(); const lit = cityLights().map(x => x[0]), homes = lit.filter((c, i) => i % 24 === 5).concat('DEN', 'SJC', 'ITH', 'LHR', 'GRU', 'HNL'), bad = [], types = new Set(); let n = 0;
            for(const h of homes){ startHome(h); if(!ST.offer.length) continue; n++; types.add(ST.t); const st = ownAirline(startChoice()), x = withAirline(st, () => { for(const f of build().fleet) state.roster[f.t] = f.total; const m = build(); return [failsOf(m), m.fleet.reduce((a, f) => a + f.short, 0), m.totals.totalFleet - ST.sum.air]; }); if(x.some(v => v) || ST.picks.size > START_MOST) bad.push([h, ...x]); }
            welcomeOpen = false; drawWelcome(); return {n, bad, types: [...types]}; }""")
        say("homes of every size", m["n"] > 25 and not m["bad"] and len(m["types"]) > 1, f"{m['n']} homes, all checks passing and enough aircraft, on {', '.join(m['types'])}", m)
        # an airline with nothing in it, on every tab, and then its tenth route
        sp.evaluate("()=>{ startAirline('__empty', {name: 'Bare', home: 'BOI', t: '', routes: []}); }"); settle(sp)
        nan = sp.evaluate("""async ()=>{ const out = []; for(const t of ALL_PANES){ goTab(t); await new Promise(r => setTimeout(r, 120)); const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while(w.nextNode()){ const x = w.currentNode; if(!/^(SCRIPT|STYLE)$/.test(x.parentElement.tagName) && /NaN|undefined|Infinity/.test(x.data)) out.push(t + ': ' + x.data.trim().slice(0, 60)); }
            for(const x of document.querySelectorAll('[style]')) if(/NaN/.test(x.getAttribute('style'))) out.push(t + ': style'); } return [...new Set(out)]; }""")
        say("nothing in it", not nan, "every tab of an empty airline reads as words or numbers", nan)
        sp.close()
        # figures that come late, and figures that never come
        held = []; sp = page(lambda x: held.append(x)); sp.goto(page_url); sp.wait_for_function("()=>!$('#welcome').hidden && !!M"); home(sp, "SEA"); w = sp.evaluate("()=>[ST.home, ST.offer.length, $('#stCap').innerText]"); held[0].continue_(); settle(sp); z = sp.evaluate("()=>[ST.home, ST.offer.length, ST.picks.size]"); sp.close()
        sp = page(lambda x: x.abort()); sp.goto(page_url); sp.wait_for_function("()=>typeof demandSettled !== 'undefined' && demandSettled && !!M"); home(sp, "SEA"); sp.click("#stGo"); sp.wait_for_timeout(500); v = sp.evaluate(look); sp.close()
        say("without the figures", w[:2] == ["SEA", 0] and "Working out" in w[2] and z[0] == "SEA" and z[1] and z[2] and (v["sta"], v["routes"], v["open"]) == ("SEA", "", False), "a home picked early gets its routes when they land, and one can start without them", [w, z, v])
        # a clock in Europe opens on Europe, and America is one button away
        sp = page(zone="Europe/London"); sp.goto(page_url); settle(sp); sides = "()=>['DEN', 'LHR'].map(c => { const [x, y] = startXY(ST.F, netAt(c)); return x > 0 && y > 0 && x < ST.F.w && y < ST.F.h; })"
        e = sp.evaluate(sides); sp.click("[data-stview='0']"); sp.wait_for_timeout(150); m = sp.evaluate(sides); sp.mouse.click(*sp.evaluate(at, "DEN")); sp.wait_for_timeout(200); d = sp.evaluate("()=>[ST.home, ST.picks.size]"); sp.close()
        say("from Europe", e == [False, True] and m == [True, False] and d[0] == "DEN" and d[1], "a clock in London opens on Europe, and one button moves it to America", [e, m, d])
        # a phone, by touch
        sp = page(viewport={"width": 375, "height": 740}, is_mobile=True, has_touch=True); sp.goto(page_url); settle(sp); sp.touchscreen.tap(*sp.evaluate(at, "SEA")); sp.wait_for_timeout(200); t = sp.evaluate("()=>[ST.home, ST.picks.size]")
        fit = sp.evaluate("""()=>{ const p = $('.welcome-inner').getBoundingClientRect(), inside = [...document.querySelectorAll('.welcome-inner *')].filter(x => x.getBoundingClientRect().height && !x.closest('svg,.lv-sw,.aclist')).filter(x => { const r = x.getBoundingClientRect(); return r.bottom > p.bottom + 1 || r.right > p.right + 1; }).map(x => x.id || x.className || x.tagName);
            $('#welcome').scrollTo(0, 0); const g = $('#stGo').getBoundingClientRect(); return [document.documentElement.scrollWidth - innerWidth, inside.slice(0, 5), g.top > 0 && g.bottom <= innerHeight]; }"""); sp.tap("#stGo"); settle(sp); h = sp.evaluate(look); sp.close()
        say("on a phone", t[0] == "SEA" and t[1] and fit == [0, [], True] and h["sta"] == "SEA" and not h["open"], "a tap picks the home, the panel holds everything, and the button stays in reach", [t, fit, h])
    except Exception as e: out.append(("ran", False, f"line {e.__traceback__.tb_lineno}: {e!r}"[:400]))
    if errs: out.append(("page errors", False, "; ".join(errs)[:300]))
    return out


def check_logbook(b, page_url):
    """Every first can be earned by an edit, nothing earns one for free, and the
    book is kept, whatever is found in the browser's storage."""
    out = []; ctx = b.new_context(viewport={"width":1400,"height":1000}); sp = ctx.new_page(); sp.set_default_timeout(15000); errs = []; sp.on("pageerror", lambda e: errs.append(str(e))); sp.on("dialog", lambda d: d.accept())
    ready = "()=>typeof demandSettled !== 'undefined' && demandSettled && $('#kpis').getAttribute('aria-busy') !== 'true' && !!econReady()"
    def say(name, good, fine, bad): out.append((name, bool(good), fine if good else json.dumps(bad)[:400]))
    def settle(): sp.wait_for_timeout(180); sp.wait_for_function(ready); sp.wait_for_function("()=>!FE || FE.m === M")
    def book(): return sp.evaluate("()=>Object.keys(firstsLog())")
    def open_(i): sp.evaluate("i=>{ startAirline(i); dismissHint(true); }", i); settle()
    add = "([o, d, t]) => { applyAddRoute(state.routes, {o, d, t, n: 1, w: 7, red: false}); rebuild('add'); }"
    try:
        sp.goto(page_url); sp.wait_for_function(ready)
        # nothing for opening airlines, for Undo and Redo across them, or for the lighting
        for i in ("hub", "ptp", "__example"): open_(i)
        sp.evaluate("()=>{ doUndo(); doUndo(); doRedo(); doRedo(); }"); settle()
        sp.evaluate("()=>setLivery({light: 'x', lights: {day: {bright: 1}}}, 'lighting')"); settle()
        free = book(); day = "()=>JSON.stringify([M.totals, M.flights.map(f => [f.fn, f.o, f.d, f.t, f.dep, f.line])])"
        # what each edit must earn, on the airline it is made on
        got = {}; seen = set(); wrong = []
        def earns(want, js, arg=None):
            sp.evaluate(js, arg) if js else None; settle(); now = set(book()); new = now - seen; seen.update(now)
            if want not in new: wrong.append([want, sorted(new)])
            got[want] = sorted(new)
        earns("paint", "()=>setLivery({color: '#1F7A5C'}, 'colour')")
        slip = sp.evaluate("()=>[$('#stampSlip').hidden, $('#stampSlip').innerText.replace(/\\s+/g, ' '), document.querySelectorAll('#stampSlip .stamp').length]")
        sp.evaluate("()=>goTab('delays')"); sp.click("[data-storm='on']"); earns("storm", None); sp.click("[data-storm='off']")
        sp.click("[data-buffer='10']"); earns("time", None)
        earns("feed", "()=>{ changeRoute(state.routes, 'PIT', 'BOS', {A320: 1}); rebuild('try'); }")
        earns("red", "()=>{ const r = state.routes.find(r => !r.red && pairKey(r.o, r.d) === pairKey('LAS', 'EWR')); r.red = 1; commitNow('red-eye'); }")
        earns("hub", "()=>{ ROLE.DEN = 'Hub'; state.roles = Object.assign({}, ROLE); rebuild('DEN role change'); }")
        open_("hub")
        earns("size", "()=>{ changeRoute(state.routes, 'DEN', 'MSY', {E175: -1, A320: 1}); rebuild('try'); }")
        earns("cut", "()=>cutMarket('DEN', 'JFK')")
        earns("feeder", add, ["DEN", "EGE", "E175"])
        sp.evaluate("()=>goTab('fleet')"); earns("cabin", "()=>{ const f = state.fleet[0]; f.Y = +f.Y - 6; rebuild(); }")
        earns("base", "()=>{ STA = STA.concat(['MSY']); ROLE.MSY = 'P2P'; state.stations = STA.slice(); state.roles = Object.assign({}, ROLE); rebuild('adding MSY'); }")
        open_("ptp"); early = book()
        # short of aircraft: not cleared by Undo, nor by owning more, but by flying less
        # (painted first, because paint rebuilds nothing and leaves its note open for the Undo after it)
        short = []; own = "n=>{ state.roster.A320 += n; commitNow('fleet owned'); }"; isShort = "()=>M.fleet.some(f => f.short)"
        sp.evaluate("()=>{ applyAddRoute(state.routes, {o: 'LAS', d: 'SEA', t: 'A320', n: 9, w: 7, red: false}); rebuild('add'); }"); settle(); short.append(sp.evaluate(isShort))
        sp.evaluate("()=>{ setLivery({color: '#27468A'}, 'colour'); doUndo(); doUndo(); }"); settle(); short.append(not sp.evaluate(isShort)); sp.evaluate("()=>doRedo()"); settle(); undone = "fit" not in book()
        sp.evaluate(own, 40); settle(); short.append(not sp.evaluate(isShort)); bought = "fit" not in book(); sp.evaluate(own, -40); settle(); short.append(sp.evaluate(isShort))
        earns("fit", "()=>cutMarket('LAS', 'SEA')")
        sp.evaluate("()=>{ state.fleet.push(Object.assign({}, state.fleet[0], {t: 'NEW9'})); rebuild('adding NEW9'); }"); settle(); parked = "type" not in book()      # owned is not flown
        earns("type", "()=>{ changeRoute(state.routes, 'LAS', 'SAN', {A320: -1, NEW9: 1}); rebuild('try'); }")
        open_("__empty"); empty = "none" not in book()
        at = sp.evaluate("()=>STA[0]")
        for d in ("LAX", "OAK", "SEA", "PDX", "ABQ", "DEN", "SAN", "SLC", "DFW"): sp.evaluate(add, [at, d, "A320"]); settle()
        nine = "none" not in book(); earns("none", add, [at, "ORD", "A320"])
        earns("abroad", add, [at, "YVR", "A320"])
        all_ = sp.evaluate("()=>FIRSTS.map(f => f.id)"); rest = sorted(set(all_) - set(book()))
        say("firsts", not wrong and not rest and len(all_) == 16, f"each of the {len(all_)} is earned by an edit that does it", {"wrong": wrong, "never": rest})
        say("firsts, not for free", not free and undone and bought and all(short) and parked and empty and nine and "type" not in early, "none for opening an airline, for Undo, for buying aircraft, for a type that stays parked or at nine routes", {"free": free, "undone": undone, "bought": bought, "short": short, "parked": parked, "empty": empty, "nine": nine})
        # the slip, the book, and the way to Help; the day itself is as it was
        was = sp.evaluate(day); log = sp.evaluate("()=>localStorage.getItem(FIRST_KEY)")
        sp.click("#kpis [data-missions]"); sp.click("#missionsPanel [data-missions='log']")
        shown = sp.evaluate("()=>[document.querySelectorAll('.lb-book li').length, document.querySelectorAll('.lb-book li .stamp:not(.none)').length, document.querySelectorAll('.lb-book .sronly').length, document.activeElement.textContent, new Set([...document.querySelectorAll('.lb-book [id]')].map(e => e.id)).size === document.querySelectorAll('.lb-book [id]').length]")
        spill = sp.evaluate("""()=>[...document.querySelectorAll('.lb-book .stamp:not(.none)')].flatMap(s => { const o = s.querySelector('.so').getBBox(); return [...s.querySelectorAll('text')].filter(t => { const b = t.getBBox(); return b.x < o.x || b.x + b.width > o.x + o.width || b.y < o.y - 1 || b.y + b.height > o.y + o.height + 3; }).map(t => t.textContent); })""")
        sp.click(".lb-book + .toolbar button"); sp.click("#kpis [data-missions]"); sp.click("#missionsPanel [data-missions='log']"); sp.click("[data-explain='logbook']")
        helped = sp.evaluate("()=>$('#missionsPanel').innerHTML === '' && document.activeElement.id === 'explain-logbook'")
        say("logbook", slip[0] is False and "Your paint" in slip[1] and slip[2] == 1 and shown == [16, 16, 16, "Logbook", True] and not spill and helped and sp.evaluate(day) == was, "a stamp each, in its outline, announced as it is earned, and the day is untouched", [slip, shown, spill, helped])
        # kept over a reload; what storage holds is only ever words; a phone
        sp.reload(); sp.wait_for_function(ready); kept = sp.evaluate("()=>localStorage.getItem(FIRST_KEY)") == log and len(book()) == 16
        bad = '<img src=x onerror="window.__p=1">'
        sp.evaluate("([k, b])=>localStorage.setItem(k, JSON.stringify({route: {at: '2026-12-01', on: b, what: b + 'W'.repeat(5000)}, red: {at: b, on: 'x', what: 'x'}, size: 5, cut: null, nope: {at: '2026-12-01', on: '', what: ''}}))", [sp.evaluate("()=>FIRST_KEY"), bad])
        sp.set_viewport_size({"width": 375, "height": 740}); sp.reload(); sp.wait_for_function(ready); sp.evaluate("()=>{ missionsLog = missionsOpen = true; drawMissionsPanel(); showStamps(FIRSTS.filter(f => f.id === 'route')); }"); sp.wait_for_timeout(300)
        safe = sp.evaluate("()=>[!window.__p, !document.querySelector('.lb-book img, .lb-slip img'), Object.keys(firstsLog()).join(), document.documentElement.scrollWidth - innerWidth, $('#missionsPanel').scrollWidth - $('#missionsPanel').clientWidth]")
        broken = []
        for v in ("[1", "7", "null", '"x"', "[]"):
            broken.append(sp.evaluate("v=>{ localStorage.setItem(FIRST_KEY, v); drawMissionsPanel(); return Object.keys(firstsLog()).length; }", v))
        # a browser that stores nothing still keeps it for the visit
        full = sp.evaluate("()=>{ localStorage.removeItem(FIRST_KEY); const set = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error('full'); }; try { logFirsts({storm: 'ORD'}); } finally { Storage.prototype.setItem = set; } return Object.keys(firstsLog()).join(); }")
        say("logbook, kept", kept and safe[:3] == [True, True, "route"] and safe[3] <= 0 and safe[4] <= 0 and broken == [0]*5 and full == "storm", "survives a reload, a full or tampered store, and a phone", [kept, safe, broken, full])
    except Exception as e:
        out.append(("logbook", False, "threw: " + str(e).splitlines()[0][:200]))
    if errs: out.append(("page errors", False, str(errs[:2])))
    ctx.close(); return out


# A visitor's own airline, unlike anything a link brings: a name and 12 routes.
OWN = """() => { startAirline('__example'); state.brand = 'Own Air'; delete state.origin;
    state.routes = state.routes.slice(0, 12); swapNetwork(() => {}, 'mine'); return JSON.stringify(state.routes); }"""
SEEN = """() => ({brand: state.brand, routes: JSON.stringify(state.routes), n: state.routes.length,
    saved: (JSON.parse(localStorage.getItem(KEY) || '{}')).brand, hash: location.hash, mission: (activeMission() || {}).id || '',
    band: ($('#missionCard').innerText || '').replace(/\\s+/g, ' '), back: !!$('#missionCard [data-backown]'),
    beat: ($('#missionCard .beat') || {className: ''}).className, welcome: !$('#welcome').hidden})"""

# Each aircraft's day as reliability.py wants it, and what the page made of it.
DELAYS = """() => { const by = new Map(), R = relOf(M); for(const f of M.flights){ if(!by.has(f.line)) by.set(f.line, []); by.get(f.line).push(f); }
    return {lines: M.rots.map(r => by.get(r.id).sort((a, b) => a.depX - b.depX).map(f => [f.depX, f.blkMin, SPEC[r.t].turn])),
      page: {onTime: R.onTime, passed: R.passed, tight: R.tight}, own: REL_OWN, us: REL_US}; }"""
# The timetable, the checks and how much each daytime turn has over its least.
TURNS = """() => { const R = relOf(M), over = []; for(const t of R.tails) for(let i = t.at + 1; i < t.at + t.n; i++) over.push(R.run.slack[i]);
    return {least: Math.min(...over), fails: failCount(), tails: M.totals.tails, onTime: R.onTime, buffer: state.buffer,
      days: M.flights.map(x => [x.fn, x.o, x.d, x.t, x.dep, x.line].join()).join('|')}; }"""

def check_delays(b, page_url):
    """The delay model, flown again in Python, and the turn buffer.

    Delays are read off the schedule, so nothing on the page may move because of
    them. The buffer does move it, and has to reach the engine, pass every check,
    last through a reload and come off with one Undo."""
    out = []; sp = b.new_page(viewport={"width":1280,"height":1000}); sp.set_default_timeout(15000)
    errs = []; sp.on("pageerror", lambda e: errs.append(str(e)))
    ready = lambda: (sp.wait_for_function("()=>typeof demandSettled !== 'undefined' && demandSettled && econReady()"), sp.wait_for_timeout(300))
    tried = lambda: sp.wait_for_function("()=>{ const s = $('#bufSays'); return s && !/Rebuilding/.test(s.textContent); }")
    try:
        sp.goto(page_url); ready(); sp.evaluate("()=>{ startAirline('__example'); dismissHint(true); }"); ready()
        was = sp.evaluate("()=>[M.flights.map(f => [f.id, f.depX, f.blkMin, f.gDep].join()).join('|'), JSON.stringify(headline()), JSON.stringify(state)]")
        d = sp.evaluate(DELAYS); mu, s = reliability.fit(); mine = reliability.fly(d["lines"], d["own"]["mu"], d["own"]["s"])
        us = [reliability.ON_TIME/(reliability.OPS - reliability.CANCELLED - reliability.DIVERTED), reliability.MINUTES["late aircraft"]/sum(reliability.MINUTES.values())]
        good = all(abs(mine[k] - d["page"][k]) < 1e-9 for k in mine) and abs(mu - d["own"]["mu"]) < 6e-5 and abs(s - d["own"]["s"]) < 6e-5 \
            and [d["own"]["early"], d["own"]["cap"]] == [reliability.EARLY, reliability.CAP] and all(abs(x - y) < 6e-5 for x, y in zip(us, [d["us"]["onTime"], d["us"]["passed"]]))
        out.append(("delays, flown twice", good, f"{mine['onTime']:.1%} on time in JS and in Python, on the curve the BTS figures give" if good else json.dumps([mine, d["page"], mu, s, d["own"], us])))
        # With no bad luck nothing is late, and none of this touches the schedule.
        calm = sp.evaluate("()=>{ const R = relSummary(flyDays(M, {mu: -50, s: 0, early: 0, cap: 480})); return [R.onTime, R.passed]; }")
        sp.evaluate("()=>goTab('delays')"); tried(); sp.wait_for_function("()=>/connecting passengers/.test($('.dl-kpis').textContent)")
        now = sp.evaluate("()=>[M.flights.map(f => [f.id, f.depX, f.blkMin, f.gDep].join()).join('|'), JSON.stringify(headline()), JSON.stringify(state)]")
        good = calm == [1, 0] and now == was
        out.append(("delays only read", good, "a calm day is all on time, and trying five buffers moved nothing" if good else json.dumps([calm, [x == y for x, y in zip(now, was)]])))
        # What the table says a buffer costs has to be what the headline then shows.
        result = "()=>{ const E = econOf(M); return Math.round(E.rev.stats.rev - E.cost.totals.allocated); }"
        op0 = sp.evaluate(result); told = sp.evaluate("()=>[Math.round(bufferTrial(10).op - bufferTrial(0).op), $('[data-bufrow=\"10\"]').cells[5].textContent]")
        a = sp.evaluate(TURNS); sp.click("[data-buffer='10']"); ready(); tried(); z = sp.evaluate(TURNS); op1 = sp.evaluate(result); sp.reload(); ready(); k = sp.evaluate(TURNS)
        sp.evaluate("()=>{ goTab('delays'); }"); tried(); sp.click("[data-buffer='0']"); ready(); u = sp.evaluate(TURNS); sp.evaluate("()=>doUndo()"); ready(); v = sp.evaluate(TURNS)
        good = z["least"] > 9.999 and z["buffer"] == 10 and not z["fails"] and z["tails"] > a["tails"] and z["onTime"] > a["onTime"] + .02 and k == z == v and u == a and u["buffer"] is None
        out.append(("turn buffer", good, f"10 minutes on every turn: {a['tails']} to {z['tails']} aircraft, {a['onTime']:.0%} to {z['onTime']:.0%} on time, kept and undone" if good
            else json.dumps([k == z, v == z, u == a] + [{q: x[q] for q in ("least", "fails", "tails", "onTime", "buffer")} for x in (a, z, k, u, v)])))
        good = abs(op1 - op0 - told[0]) <= 1 and told[0] < 0 and told[1] == f"−${-told[0]/1000:.0f}k"
        out.append(("a buffer's price", good, f"the table says {told[1]} a day, and so does the headline once it is used" if good else json.dumps([op0, op1, told])))
        r = sp.evaluate("""()=>[1e15, -5, 'x', 7.4, {}].map(v => { const st = JSON.parse(plainState()); st.buffer = v; cleanState(st); return st.buffer; })""")
        out.append(("a buffer from outside", r == [60, 0, 0, 7, 0], "held between 0 and 60 whole minutes" if r == [60, 0, 0, 7, 0] else json.dumps(r)))
        # The Board blames an aircraft only when its flight before was late.
        r = sp.evaluate("""()=>{ const bad = [], R = relOf(M), at = new Map(R.run.F.map((f, i) => [f.id, i])), d = relMidDay(R); let late = 0, why = 0;
          $('#bIrr').checked = false; const off = M.flights.some(f => delayOf(f).late); $('#bIrr').checked = true;
          for(const f of M.flights){ const x = delayOf(f); if(x.late >= 15) late++; if(!x.why) continue; why++;
            const i = at.get(f.id), t = R.tails.find(t => i >= t.at && i < t.at + t.n), p = i > t.at ? i - 1 : t.at + t.n - 1, day = i > t.at ? d : d - 1;
            if(!x.why.endsWith(R.run.F[p].o) || R.run.F[p].d !== f.o || !(R.run.late[day*R.run.n + p] >= R.run.got[d*R.run.n + i])) bad.push(f.fn); }
          boardAp = STA[0]; goTab('board'); const seen = /aircraft late from/i.test($('#fidsDep').textContent + $('#fidsArr').textContent); $('#bIrr').checked = false; drawBoard();
          return {bad, late, why, off, seen}; }""")
        good = not r["bad"] and not r["off"] and r["seen"] and r["late"] > 100 and r["why"] > 50
        out.append(("delays on the Board", good, f"{r['late']} late flights on the day shown, {r['why']} blamed on the right aircraft" if good else json.dumps(r)))
        said = sp.evaluate("""async ()=>{ const out = [], look = async n => { goTab('delays'); const t0 = Date.now();
            while(M.flights.length && /Rebuilding/.test($('#bufSays').textContent) && Date.now() - t0 < 9000) await new Promise(r => setTimeout(r, 50));
            const t = $('#delaysHost').textContent; if(t.length < 40 || /NaN|undefined|Infinity|Rebuilding/.test(t)) out.push(n + ': ' + t.slice(0, 120)); };
          for(const s of STARTERS){ startAirline(s.id); await look(s.id); }
          state.routes = state.routes.slice(0, 1); commitNow('one route'); await look('one route'); state.routes = []; commitNow('no routes'); await look('no routes'); return out; }""")
        out.append(("delays, small airlines", not said, "both starters, one route and none at all" if not said else "; ".join(said)))
    except Exception as e:
        out.append(("delays", False, "threw: " + str(e).splitlines()[0][:200]))
    if errs: out.append(("page errors", False, str(errs[:2])))
    sp.close(); return out

def check_storm(b, page_url):
    """A storm at one airport, and the day it makes on the map and the Board.

    Python flies the same storm from the page's schedule. The rest are rules any
    storm has to keep: nothing uses the shut airport, no aircraft turns faster
    than it can, no flight leaves early, and the airline itself never changes."""
    out = []; sp = b.new_page(viewport={"width":1280,"height":1000}); sp.set_default_timeout(15000)
    errs = []; sp.on("pageerror", lambda e: errs.append(str(e)))
    ready = lambda: (sp.wait_for_function("()=>typeof demandSettled !== 'undefined' && demandSettled && econReady()"), sp.wait_for_timeout(300))
    say = lambda name, good, note, bad: out.append((name, good, note if good else json.dumps(bad)[:600]))
    try:
        sp.goto(page_url); ready(); sp.evaluate("()=>{ startAirline('__example'); dismissHint(true); }"); ready()
        kept = "()=>[M.flights.map(f => [f.id, f.depX, f.blkMin, f.gDep].join()).join('|'), JSON.stringify(headline()), JSON.stringify(state), localStorage.getItem(KEY)]"
        was = sp.evaluate(kept); d = sp.evaluate(DELAYS)
        ends = sp.evaluate("()=>{ const R = relOf(M).run; return R.lines.map(l => R.F.slice(l.at, l.at + l.n).map(f => [f.o, f.d])); }")
        known = reliability.lateness(d["lines"], d["own"]["mu"], d["own"]["s"]); worst, waits, wrong = 0.0, 0, []
        for at, start, hrs in (("PIT", 16, 3), ("MCO", 6, 2), ("ORD", 15, 6), (None, 0, 0)):
            w = sp.evaluate("""([at, from, hrs])=>{ const R = relOf(M), W = flyStorm(R.run, relMidDay(R), at ? {at, from, hrs} : null);
                return {day: relMidDay(R), shut: W.shut, open: W.open, dep: [...W.dep], arr: [...W.arr], late: [...W.late], hold: [...W.hold], n: W.n,
                    was: [...R.run.late.slice(W.base, W.base + W.n*STORM_DAYS)], at: R.run.lines.map(l => l.at)}; }""", [at, start, hrs])
            mine = reliability.storm(d["lines"], ends, known, w["day"], at, w["shut"], w["open"])
            moves = ([], [])
            for (l, step), (dep, arr, late, wait) in mine.items():
                k = len(d["lines"][l]); day, i = divmod(step, k); q = day*w["n"] + w["at"][l] + i
                worst = max(worst, *(abs(x - y) for x, y in ((dep, w["dep"][q]), (arr, w["arr"][q]), (late, w["late"][q]), (wait, w["hold"][q]))))
                o, e = ends[l][i]; plan = (day - 1)*1440 + d["lines"][l][i][0]; waits += w["hold"][q] > 0
                for side, end, t in ((0, o, w["dep"][q]), (1, e, w["arr"][q])):
                    if end == at and w["shut"] < t < w["open"] - 1e-6: wrong.append(["used it while shut", at, l, step])
                    if end == at and w["hold"][q] > 1e-6: moves[side].append(t)
                if w["dep"][q] < plan - 1e-6 or w["late"][q] < w["was"][q] - 1e-6: wrong.append(["early", at, l, step])
                if not at and abs(w["late"][q] - w["was"][q]) > 1e-6: wrong.append(["changed with no storm", l, step])
                if step:
                    p = q - 1 if i else (day - 1)*w["n"] + w["at"][l] + k - 1
                    if w["dep"][q] - w["arr"][p] < d["lines"][l][i-1][2] - 1e-6: wrong.append(["turned too fast", at, l, step])
            for m in moves:                                # five minutes is the slowest a queue may drain
                m.sort(); gaps = [y - x for x, y in zip(m, m[1:])]
                if gaps and (min(gaps) < .5 or max(gaps) > 5.001): wrong.append(["queue", at, min(gaps), max(gaps)])
        say("storm, flown twice", worst < 1e-6 and not wrong and waits > 60, f"three storms the same in JS and in Python, {waits} flights waited and none broke a rule", [worst, waits, wrong[:5]])

        sp.evaluate("()=>goTab('delays')"); sp.select_option("#stAt", "PIT"); sp.click("[data-storm='on']"); sp.wait_for_function("()=>/on top of/.test($('#stormOut').textContent)")
        r = sp.evaluate("""()=>{ const W = dayOf(M, STORM), s = W.sum, t = $('#stormOut').innerText, R = relOf(M).run, F = W.F, n = W.n; let late = 0, own = 0;
            for(let q = 0; q < W.late.length; q++) if(W.late[q] - R.late[W.base + q] >= 15 - 1e-6){ late++; if(W.hold[q]*2 >= W.late[q] - R.late[W.base + q]) own++; }
            return {st: STORM, late: [late, s.late], own: [own, s.waited], rows: s.hours.reduce((a, h) => a + (h ? h[0] + h[1] : 0), 0), shown: t.includes(fmt(late)) && t.includes(fmt(late - own)) && !/NaN|undefined/.test(t), miss: W.miss, focus: document.activeElement.dataset.storm}; }""")
        good = r["late"][0] == r["late"][1] == r["rows"] > 60 and r["own"][0] == r["own"][1] and r["shown"] and r["miss"] > 0 and r["focus"] == "map"
        say("storm panel", good, f"PIT for three hours: {r['late'][0]} flights made late, {r['own'][0]} waited, {r['miss']} more missed connections", r)

        sp.click("[data-storm='map']"); sp.wait_for_timeout(200)
        r = sp.evaluate("""()=>{ LIVE.speed = 0; const W = dayOf(M, STORM), bad = [], seen = {late: 0, hour: 0, wait: 0};
            const box = $('#stormStrip').getBoundingClientRect(), start = box.top >= 0 && box.bottom < innerHeight && tab === 'map' && $('#liveLate').checked && !$('#stormStrip').hidden && Math.abs(mod(loc('PIT', LIVE.clock) - 900, 1440)) < 60;
            for(let l = 200; l < 1600; l += 95){ LIVE.clock = mod(utc('PIT', l), 1440); LIVE.sel = null; drawPlanes(); const T = utc('PIT', l), up = new Map(); let wait = 0;
              for(let q = 0; q < W.dep.length; q++){ if(W.dep[q] <= T && T < W.arr[q]) up.set(String(W.F[q % W.n].fn), W.late[q]); if(W.hold[q] > 0 && W.dep[q] - W.hold[q] <= T && T < W.dep[q]) wait++; }
              const drawn = [...document.querySelectorAll('#planes .plane')];
              if(drawn.length !== up.size || drawn.some(p => !up.has(p.dataset.fn) || p.classList.contains('late') !== Math.round(up.get(p.dataset.fn)) >= 15 || p.classList.contains('hour') !== Math.round(up.get(p.dataset.fn)) >= 60)) bad.push([l, drawn.length, up.size]);
              const shut = l >= 960 && l < 1140; if(!!document.querySelector('.st-cloud') !== shut || !!document.querySelector('.st-ring') !== (l >= 1140 && wait > 0)) bad.push(['mark', l, wait]);
              const told = ($('#ssNow').textContent.match(/\\d+(?= (already )?waiting)/g) || []).reduce((a, x) => a + +x, 0); if(told !== wait) bad.push(['strip', l, told, wait]);
              seen.late += document.querySelectorAll('#planes .late').length; seen.hour += document.querySelectorAll('#planes .hour').length; seen.wait = Math.max(seen.wait, wait); }
            // A flight that waited says so on its card, with its real times.
            const i = [...Array(W.n).keys()].filter(i => W.hold[W.n + i] > 45 && W.arr[W.n + i] < dayStart(W) + 1430).sort((a, b) => W.hold[W.n + b] - W.hold[W.n + a])[0], q = W.n + i, f = W.F[i];
            LIVE.clock = mod((W.dep[q] + W.arr[q])/2, 1440); LIVE.sel = f.fn; drawMapSide(); drawPlanes(); const t = $('#mapside').innerText;
            const card = t.includes('waiting for the storm at PIT') && t.includes(hhmm(loc(f.o, W.dep[q]))) && t.includes(hhmm(loc(f.d, W.arr[q]))) && /to run/.test(t); if(!card) bad.push(['card', f.fn, t.slice(0, 200)]);
            LIVE.sel = null; $('#liveLate').checked = false; $('#liveLate').onchange();
            const plan = airborne(LIVE.clock).every(a => a.late === undefined && mod(LIVE.clock - a.f.depU, 1440) < a.f.blkMin) && !document.querySelector('#planes .late, .storm') && $('#stormStrip').hidden;
            return {start, bad, seen, plan}; }""")
        good = r["start"] and not r["bad"] and r["plan"] and r["seen"]["hour"] > 20 and r["seen"]["late"] > r["seen"]["hour"]
        say("storm on the map", good, "aircraft, colours, cloud, queue and card match the simulation at 15 times of day; unticked, it is the timetable", r)

        r = sp.evaluate("""()=>{ $('#bIrr').checked = true; boardAp = 'PIT'; goTab('board'); const W = dayOf(M, STORM), t = $('#fidsDep').textContent + $('#fidsArr').textContent, bad = []; let held = 0;
            W.F.forEach((f, i) => { const x = delayOf(f, f.o === 'PIT'), q = W.n + i, v = Math.round(f.o === 'PIT' ? W.left(q) : W.late[q]); if(x.late !== (v < 5 ? 0 : v)) bad.push(f.fn); if(/storm at PIT/.test(x.why)){ held++; if(!(W.hold[q] > 0)) bad.push(f.fn); } });
            const on = /storm at PIT/i.test(t) && /storm at PIT/.test($('#bIrrSay').textContent); $('#bIrr').checked = false; drawBoard(); return {bad: bad.slice(0, 4), held, on}; }""")
        say("storm on the Board", r["on"] and not r["bad"] and r["held"] > 20, f"{r['held']} flights say the storm held them, and the storm did", r)
        now = sp.evaluate(kept)
        say("a storm only reads", now == was, "the schedule, the metrics and the saved airline are untouched", [x == y for x, y in zip(now, was)])
        # Dropping the airport drops the storm; so does a reload.
        r = sp.evaluate("""()=>{ $('#liveLate').checked = true; goTab('map'); const on = !$('#stormStrip').hidden; STORM = {at: 'ORD', from: 15, hrs: 6}; paintMapDay(); state.routes = state.routes.filter(r => r.o !== 'ORD' && r.d !== 'ORD'); commitNow('no ORD');
            const gone = stormNow() === null && $('#stormStrip').hidden; doUndo(); return {on, gone}; }"""); ready()
        sp.evaluate("()=>{ STORM = {at: 'PIT', from: 16, hrs: 3}; save(); }"); sp.reload(); ready(); r["reload"] = sp.evaluate("()=>STORM === null && stormNow() === null")
        say("a storm goes", all(r.values()), "with its airport, and on a reload", r)
        said = sp.evaluate("""()=>{ const out = [], look = n => { goTab('delays'); const o = $('#stAt'); if(!M.flights.length){ if(stormNow()) out.push(n); goTab('map'); $('#liveLate').checked = true; paintMapDay(); return; }
              for(const at of [o.options[0].value, o.options[o.options.length - 1].value]) for(const from of [5, 21]){ STORM = {at, from, hrs: 6}; stormChanged(); const t = $('#stormOut').textContent; if(t.length < 40 || /NaN|undefined|Infinity/.test(t)) out.push([n, at, from, t.slice(0, 120)].join(' '));
                goTab('map'); $('#liveLate').checked = true; for(const c of [0, 400, 900, 1300]){ LIVE.clock = c; drawMap(); drawPlanes(); if(/NaN|undefined/.test($('#planes').innerHTML + $('#stormStrip').textContent)) out.push([n, at, 'map'].join(' ')); } goTab('delays'); } };
            for(const s of STARTERS){ startAirline(s.id); look(s.id); } state.routes = state.routes.slice(0, 1); commitNow('one route'); look('one route'); state.routes = []; commitNow('no routes'); look('no routes'); return out; }""")
        say("storms, small airlines", not said, "both starters, one route and none at all", said)
    except Exception as e:
        out.append(("storm", False, "threw: " + str(e).splitlines()[0][:300]))
    if errs: out.append(("page errors", False, str(errs[:2])))
    sp.close(); return out

def check_layout_file():
    """src/data/layouts.jsonl: the licence, and every airport well formed."""
    root = pathlib.Path(__file__).parent; rows = (root/"src/data/layouts.jsonl").read_text(encoding="utf-8").splitlines(); bad = []
    table = json.loads((root/"src/data/airports.json").read_text(encoding="utf-8")); codes = []
    if "OpenStreetMap" not in json.loads(rows[0]).get("licence", ""): bad.append("no licence line")
    for r in rows[1:]:
        d = json.loads(r); c = d["c"]; codes.append(c); lines = [x[3] for x in d["rw"]] + d.get("tw", []) + [s[2] for s in d.get("st", [])]
        if c not in table or not d["rw"] or any(len(q) < 4 or len(q) % 2 or not all(isinstance(v, int) for v in q) for q in lines): bad.append(c)
        elif max(abs(v) for x in d["rw"] for v in x[3][:2]) > 24000: bad.append(c + " has a runway 12 km off")
        elif any(ch in s[0] for s in d.get("st", []) for ch in "<>&\""): bad.append(c + " has markup in a gate name")
    if codes != sorted(set(codes)): bad.append("out of order, or twice")
    if len(codes) < 0.95*len(table): bad.append(f"only {len(codes)} of {len(table)}")
    return [("the layout file", not bad, f"{len(codes):,} of {len(table):,} airports, sorted and credited" if not bad else "; ".join(bad[:5]))]

AIRPORT_DAY = """async codes => { const out = [];
  for(const c of codes){ const Y = await wantLayout(c), X = airportDay(c, null), used = [...X.gates.values()], bad = [];
    const need = new Map(); for(const f of M.flights){ if(f.o === c) need.set(f.gDep, 1); if(f.d === c) need.set(f.gArr, 1); }
    if(Y.drawn) bad.push('drawn, not mapped');
    if(X.gates.size !== need.size || need.size !== M.gateCount[c]) bad.push(`${X.gates.size} real gates for ${need.size}`);
    if(new Set(used.map(g => g.i)).size !== used.length || new Set(used.map(g => g.name)).size !== used.length) bad.push('a stand or a name used twice');
    const lost = X.stops.filter(p => !p.st || !p.w); if(lost.length) bad.push(lost.length + ' aircraft with no way to a gate');
    // when each stop really is on its gate, and on the runway
    const strip = new Map(), on = (r, t) => { const L = strip.get(r) || []; L.push(((t % 1440) + 1440) % 1440); strip.set(r, L); };
    let off = 0; for(const p of X.stops){ off = Math.max(off, Math.abs(p.dock - p.s), p.gone - p.e); if(p.gone < p.e) bad.push(p.b.fn + ' left early'); on(X.rw.inn.r.ref, p.land); on(X.rw.out.r.ref, p.off); }
    if(off > 15) bad.push('a gate time moved ' + off.toFixed(1) + ' minutes');
    for(const L of strip.values()){ L.sort((a, b) => a - b); for(let i = 1; i < L.length; i++) if(L[i] - L[i-1] < GROUND.gap - 0.05){ bad.push('two on a runway at once'); break; } }
    // no two aircraft in one place while parked, at any minute
    let peak = 0; for(let t = 0; t < 1440; t += 1){ const v = onField(X, t).filter(v => v.q.st === 'gate'), at = new Set(v.map(x => x.p.st.i)); peak = Math.max(peak, v.length); if(at.size !== v.length){ bad.push('two aircraft on a stand at ' + t); break; } }
    if(!peak) bad.push('nothing ever parked');
    out.push({c, n: used.length, bad}); }
  return out; }"""

# Every vehicle of a turn, a quick turn and a long stay at each stand of the
# airports given: it has to drive the way it points, start and end out of sight,
# and keep off its aircraft, the other vehicles and everybody next door.
RAMP_TURNS = r"""(codes) => { const bad = {}, say = (k, m) => (bad[k] = bad[k] || []).push(m); let turns = 0, served = 0, seen = 0;
  const box = v => { const c = Math.cos(v.h), e = Math.sin(v.h), a = v.l/2, b = v.w/2; return [[a, b], [a, -b], [0, -b], [-a, -b], [-a, b], [0, b]].map(([x, y]) => [v.x + c*x - e*y, v.y + e*x + c*y]); };
  const hits = (d, q, v, m) => { const c = Math.cos(q.h), e = Math.sin(q.h), T = topParts(d); return Math.hypot(q.x - v.x, q.y - v.y) < 45 && box(v).some(p => outlineGap(T, (p[0] - q.x)*c + (p[1] - q.y)*e, -(p[0] - q.x)*e + (p[1] - q.y)*c) < m); };
  const touch = (v, w) => { if(Math.hypot(v.x - w.x, v.y - w.y) > 12) return false; const A = box(v), B = box(w); return A.some((p, i) => B.some((q, j) => segGap(p, A[(i + 1) % 6], q, B[(j + 1) % 6]) < 0.3)); };
  for(const c of codes){ const X = airportDay(c, null); if(!X){ say('no day', c); continue; } const Y = X.Y, roof = v => Y.tm.some(t => insideRing([v.x, v.y], t.r[0]));
    const by = new Map(); for(const p of X.stops) if(p.w && p.e - p.dock > 25){ const k = p.st.i + (p.e - p.dock > 90 ? ' long' : ''); if(!by.has(k)) by.set(k, []); by.get(k).push(p); }
    for(const L of by.values()){ const p = L[L[0].st.i % L.length]; turns++;
      const home = {x: p.w.home[0], y: p.w.home[1], h: p.st.h}, at = `${c} ${p.gate} ${p.a.t}`, kinds = new Set(); let was = new Map();
      for(let t = p.dock - 0.5; t < p.gone + 4; t += 0.012){ if(t > p.dock + 17 && t < p.e - 43){ t = p.e - 43; was = null; }
        const V = crewAt(X, p, t), now = new Map(V.map(v => [v.k + v.i + '/' + v.n, v])), old = was, still = v => { const w = old && old.get(v.k + v.i + '/' + v.n); return !!w && w.x === v.x && w.y === v.y && w.h === v.h; }, parked = V.map(still); /* measured once, when it stops */ for(const v of V) if(v.a > 0.3) kinds.add(v.k); seen += V.length;
        if(was) for(const [k, v] of now){ const w = was.get(k); if(!w){ if(v.a > 0.65 && !roof(v)) say('out of nowhere', `${at} ${k}`); continue; }
          const x = v.x - w.x, y = v.y - w.y, m = Math.hypot(x, y), h = (v.h + turnTo(v.h, w.h, 1))/2, side = Math.abs(y*Math.cos(h) - x*Math.sin(h)); if(m > 4.5) say('a jump', `${at} ${k} ${m.toFixed(1)} m`); if(m > 0.12 && side > m*0.3) say('sideways', `${at} ${k}`); }
        if(was) for(const [k, w] of was) if(!now.has(k) && w.a > 0.65 && !roof(w)) say('into thin air', `${at} ${k}`);
        if(t < p.gone) for(const [i, v] of V.entries()){ if(v.k !== 'push' && t > p.e - 2.7) say('late to leave', `${at} ${v.k}`); if(!parked[i] && hits(p.d, home, v, 0.12)) say('on its aircraft', `${at} ${v.k}`); }
        for(let i = 0; i < V.length; i++) for(let j = 0; j < i; j++) if(!(parked[i] && parked[j]) && !(V[i].k === 'cart' && V[i].n === V[j].n) && touch(V[i], V[j])) say('on each other', `${at} ${V[i].k} ${V[j].k}`);
        was = now; }
      if(kinds.has('cart') || kinds.has('food') || kinds.has('fuel')) served++; if(!kinds.has('push')) say('no pushback', at); if(kinds.has('steps') && hasBridge(Y, p.st)) say('stairs at a jet bridge', at); }
    for(let t = 0; t < 1440; t += 4){ const all = onField(X, t); for(const o of all) for(const v of crewAt(X, o.p, o.t)) for(const q of all) if(q.p !== o.p && !q.q.z && hits(q.p.d, q.q, v, 0.01)) say('on a neighbour', `${c} ${o.p.gate} ${v.k} ${q.p.gate}`); } }
  if(served < turns*0.95) say('left waiting', `${turns - served} of ${turns}`);
  return {turns, served, seen, bad: Object.fromEntries(Object.entries(bad).map(([k, L]) => [k, [L.length, ...new Set(L)].slice(0, 4)]))}; }"""

GATE_DAY = """()=>{
  // Every departure at every base, on the timetable and on the day with delays:
  // nobody may board an aircraft that has not come in, and the words on the Board
  // must follow the same minutes.
  const out = {n: 0, late: 0, waits: 0, bad: [], lists: 0, cleared: 0, wrong: []}, E = econReady(), W0 = dayOf(M, null);
  for(const W of [null, W0]) for(const ap of STA) for(const p of leavingFrom(ap, W).values()){
    const f = p.b, at = boardsAt(f.t, p.s, p.e), lead = p.e - at, say = d => statusDep(p.e, p.e - d, 0, lead)[1]; out.n++;
    if(W && W.left(p.q) >= 5) out.late++; if(lead < boardLead(SPEC[f.t].seats) - 5.01) out.waits++;
    if(p.a.line !== f.line || p.a.d !== ap) out.bad.push(`${f.fn} comes in on ${p.a.fn}`);
    if(at < p.s + 8 && lead > 10.01) out.bad.push(`${f.fn} at ${ap} boards ${Math.round(at - p.s)} min after it came in`);
    if(lead < 9.9 || lead > 50) out.bad.push(`${f.fn} at ${ap} boards ${Math.round(lead)} min before`);
    if(say(lead + 1) === "Boarding" || say(lead - 0.5) !== "Boarding" || say(1) !== "Final call") out.bad.push(`${f.fn}: the Board says ${say(lead + 1)}, ${say(lead - 0.5)}, ${say(1)}`);
  }
  // The lists: only seats that exist, each to one person, and no more than are left.
  for(const f of M.flights){
    const type = state.fleet.find(x => x.t === f.t), pax = E.rev.boarded.get(f.id) || 0, L = gateLists(f, pax), again = gateLists(f, pax); out.lists++;
    const rows = new Map(seatmapLayout(type).rows.flatMap(x => Array.from({length: x.seats}, (_, i) => [x.num + smLetter(x.abreast, i), x.c])));
    for(const [x, cabins] of [[L.first, "F"], [L.standby, "PE Y"]]){ const on = x.list.filter(n => n.seat); out.cleared += on.length;
      if(on.length > x.left || x.taken > x.of || x.list.length > 7 || new Set(on.map(n => n.seat)).size !== on.length || on.some(n => !cabins.split(" ").includes(rows.get(n.seat)) || n.at <= 0 || n.at > GATE.lists)) out.wrong.push(f.fn); }
    if(JSON.stringify(L) !== JSON.stringify(again) || (!type.F && L.first.list.length)) out.wrong.push(f.fn);
  }
  return out;
}"""

GATE_LOOK = """async ()=>{
  // Every city the airline flies to and the forty longest names there are, on the
  // latest flight of a late day, when the most has to fit, and the longest lists there
  // can be: no words may touch other words or leave their band. Then every livery colour.
  const ap = STA[0], was = $('#liveLate').checked; $('#liveLate').checked = true; LIVE.speed = 0; const X = airportDay(ap, mapDay()), late = p => gsLate(p), seen = new Set(), bad = []; let n = 0;
  function gsLate(p){ return delayAt(mapDay(), p.q, true).late; }
  const p0 = X.stops.filter(p => p.st).sort((a, b) => late(b) - late(a))[0]; openGate({ap, i: p0.st.i}, p0.b.fn); GS.auto = false; LIVE.clock = mod(p0.e - 50, 1440);
  const long = Object.keys(AP).sort((a, b) => cityName(b).length - cityName(a).length).slice(0, 40), all = [...new Set(M.flights.map(f => f.d).concat(long))], after = Object.assign({}, p0, {e: p0.e + 200, b: Object.assign({}, p0.b, {id: -1, fn: 9999, d: long[0]})});
  const who = (k, at) => Array.from({length: k}, (_, i) => ({name: "MCG/W", seat: i < 3 ? "28F" : "", at: i < 3 ? 70 : -1})); GS.lists = new Map([[p0.b.id, {first: {of: 20, taken: 17, left: 3, list: who(7)}, standby: {of: 180, taken: 150, left: 30, list: who(6)}}]]);
  const look = name => { const R = []; for(const band of ["top", "mid", "bot"]){ const box = $(".gs-" + band).getBoundingClientRect(), walk = document.createTreeWalker($(".gs-" + band), NodeFilter.SHOW_TEXT);
      while(walk.nextNode()){ const t = walk.currentNode, range = document.createRange(), cut = t.parentElement.closest(".gs-next,.gs-air1>span"), c = cut && cut.getBoundingClientRect(); if(!t.data.trim()) continue; range.selectNodeContents(t); const own = t.parentElement.closest('.gs-who,.gs-gate,.gs-main,.gs-facts,.gs-tab'), edge = own ? own.getBoundingClientRect().right + 1 : box.right - 2;
        for(const r of range.getClientRects()){ const q = {l: r.left, r: c ? Math.min(r.right, c.right) : r.right, t: r.top + r.height*0.16, b: r.bottom - r.height*0.16, s: t.data, node: t}; if(q.r > edge || q.l < box.left + 2 || q.b > box.bottom || q.t < box.top) bad.push(`${name}: "${q.s}" runs out`); R.push(q); } } }
    R.forEach((a, i) => R.slice(i + 1).forEach(b => { if(a.node !== b.node && a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1) bad.push(`${name}: "${a.s}" on "${b.s}"`); })); n++; };
  for(const d of all){ GS.leave = [Object.assign({}, p0, {a: Object.assign({}, p0.a, {o: d}), b: Object.assign({}, p0.b, {d})}), after]; for(const page of ["flight", "weather"]){ GS.page = page; gsDraw(); look(`${cityName(d)}, ${page}`); } }
  GS.page = "lists"; gsDraw(); look("the lists"); const rows = document.querySelectorAll(".gs-lists .gs-tab>div:not(.gs-th)").length, by = late(p0); $("#gateScreen").close(); $('#liveLate').checked = was; const dull = [];
  for(const hex of LIVERY_PALETTE.map(p => p[1]).concat("#F5C400", "#FFFFFF", "#000000", "#FF5A00", "#7ED957", "#5BB8F0", "#808080", "#E6007E")){ const v = Object.fromEntries(gsPaint(Object.assign({}, liveryOf(state), {color: hex})).split(";").map(x => x.split(":"))), c = (a, b) => lvContrast(lvRgb(v["--gs-" + a] || a), lvRgb(v["--gs-" + b]));
    if(c("ink", "band") < 4.5 || c("ink", "gate") < 4.5 || c("#FFFFFF", "body") < 7 || c("soft", "body") < 4.5 || c("#FFFFFF", "foot") < 7 || c("say-ink", "say") < 7 || c("late", "say") < 4.5) dull.push(hex); }
  return {n: all.length, looks: n, rows, by, bad: [...new Set(bad)], dull};
}"""


def check_gate_screen(b, page_url):
    """The monitor at one gate. Its weather and names are made up, so what is tested is
    the rest: the schedule's times, seats that exist, boarding that waits for the
    aircraft, and that looking at it changes nothing."""
    out = []; sp = b.new_page(viewport={"width":1280,"height":900}); sp.set_default_timeout(15000)
    errs = []; sp.on("pageerror", lambda e: errs.append(str(e)))
    ready = lambda: (sp.wait_for_function("()=>typeof demandSettled !== 'undefined' && demandSettled && econReady()"), sp.wait_for_timeout(300))
    seen = "()=>[M.flights.map(f => [f.id, f.depX, f.blkMin, f.gDep, f.gArr].join()).join('|'), JSON.stringify(headline()), JSON.stringify(state)]"
    now = "()=>GS && {fn: $('.gs-fn').textContent, mid: ($('.gs-top').innerText + ' ' + $('.gs-mid').innerText).replace(/\\s+/g, ' '), clk: $('.gs-clk').textContent, open: $('#gateScreen').open}"
    try:
        sp.goto(page_url); ready(); sp.evaluate("()=>{ startAirline('__example'); dismissHint(true); }"); ready(); was = sp.evaluate(seen)
        r = sp.evaluate(GATE_DAY); good = not r["bad"] and r["n"] > 1500 and r["late"] > 100 and r["waits"] > 50
        out.append(("boarding waits", good, f"{r['n']:,} departures, {r['late']} of them late: none boards before its aircraft is in and empty, and {r['waits']} wait for it" if good else json.dumps([r["n"], r["late"], r["waits"], r["bad"][:4]])))
        good = not r["wrong"] and r["cleared"] > 500
        out.append(("upgrades and standby", good, f"{r['lists']:,} flights, {r['cleared']:,} people cleared, each into a seat that is there and free" if good else json.dumps([r["cleared"], r["wrong"][:6]])))
        # By hand from the Board: a departure's gate, the same times as its row, and back to where you were.
        sp.click("#tab-board"); sp.select_option("#bWhen", "all"); sp.wait_for_timeout(300); cell = sp.locator("#fidsDep [data-gatefn]").nth(5); row = cell.evaluate("e => e.closest('tr').textContent"); fn, name = cell.get_attribute("data-gatefn"), cell.text_content()
        f = sp.evaluate("fn => { const f = M.flights.find(f => f.fn === fn); return {fn: flightNo(f.fn), dep: hhmm(f.dep), arr: hhmm(f.arr), to: cityName(f.d)}; }", int(fn)); cell.click(); sp.wait_for_timeout(300); a = sp.evaluate(now); held = [sp.evaluate("()=>getComputedStyle(document.documentElement).overflowY")]
        pages = [(sp.click(f"[data-gspage='{k}']"), sp.wait_for_timeout(60), sp.evaluate(now)["mid"])[2] for k in ("weather", "lists", "flight")]; sp.keyboard.press("Escape"); sp.wait_for_timeout(150)
        held.append(sp.evaluate("()=>getComputedStyle(document.documentElement).overflowY")); back = sp.evaluate("()=>[!GS, !$('#gateScreen').open, document.activeElement.dataset.gatefn]")
        good = a and a["fn"] == f["fn"] and f["fn"] in row and all(x in a["mid"] for x in (f["to"], f["dep"], f["arr"], "On time")) and "When you land, " + f["arr"] in pages[0] and "°F" in pages[0] and ("Standby" in pages[1] or "The lists open at" in pages[1]) and back == [True, True, fn] and held == ["hidden", "visible"]
        out.append(("from the Board", bool(good), f"gate {name}, {f['fn']}: flight, weather and lists, then back to the same row" if good else json.dumps([a, f, pages, back])))
        # With a day's delays and a storm on, each row and its gate screen still agree.
        r = sp.evaluate("""async ()=>{ STORM = {at: STA[4], from: 13, hrs: 4}; $('#bIrr').checked = true; const bad = []; let n = 0, late = 0;
          for(const ap of [STA[0], STA[4]]){ boardAp = ap; await wantLayout(ap); drawBoard(); for(const c of [...document.querySelectorAll('#fidsDep [data-gatefn]')]){ const fn = +c.dataset.gatefn, f = M.flights.find(f => f.fn === fn), d = dayDelay(f, true).late, home = dayDelay(f, false).late, cells = c.closest('tr').cells[0].textContent;
            openGate({ap, label: c.dataset.gate}, fn); GS.auto = false; const at = [...document.querySelectorAll('.gs-v')].map(v => v.textContent), was = [...document.querySelectorAll('.gs-cells>div')].map(v => (v.querySelector('s') || {textContent: ''}).textContent), say = $('.gs-st').textContent; n++; if(d) late++;
            if($('.gs-fn').textContent !== flightNo(fn) || at[1] !== hhmm(f.dep + d) || !cells.includes(hhmm(f.dep + d)) || at[2] !== hhmm(f.arr + home) || was[1] !== (d ? hhmm(f.dep) : '') || was[2] !== (home ? hhmm(f.arr) : '') || (d ? say === 'On time' : say.startsWith('Delayed'))) bad.push([ap, f.fn, cells, ...at, say].join(' ')); $('#gateScreen').close(); } }
          STORM = null; $('#bIrr').checked = false; return {n, late, bad}; }"""); good = r["n"] > 150 and r["late"] > 50 and not r["bad"]
        out.append(("a late, stormy day", good, f"{r['n']} rows of the Board, {r['late']} of them late, each the same on its gate screen" if good else json.dumps([r["n"], r["late"], r["bad"][:4]])))
        # From the map: its clock, and a flight picked below the screen moves it.
        sp.evaluate("()=>openAirport(STA[0])"); sp.wait_for_function("()=>APV && APV.Y && APV.cam"); pick = sp.evaluate("""()=>{ const X = airportDay(APV.ap, null), L = [...X.turn].sort((a, b) => b[1].length - a[1].length)[0][1].slice().sort((a, b) => mod(loc(APV.ap, a.e), 1440) - mod(loc(APV.ap, b.e), 1440)), k = L[2], p = L[1];
          LIVE.speed = 0; LIVE.clock = mod(p.e - 3, 1440); APV.gate = p.st.i; drawMapSide(); return [flightNo(p.b.fn), k.b.fn, flightNo(k.b.fn), hhmm(loc(APV.ap, p.e - 3))]; }"""); sp.click("#goGate"); sp.wait_for_timeout(300); a = sp.evaluate(now)
        sp.click(f"[data-gsfn='{pick[1]}']"); sp.wait_for_timeout(300); c = sp.evaluate(now); moved = sp.evaluate("fn => { const f = M.flights.find(f => f.fn === fn), w = mod(f.depU - LIVE.clock, 1440); return Math.round(w); }", pick[1]); sp.click("#gsClose"); sp.wait_for_timeout(200); alive = sp.evaluate("()=>!GS && !!APV.raf")
        good = a["fn"] == pick[0] and "Final call" in a["mid"] and a["clk"] == pick[3] and c["fn"] == pick[2] and 0 < moved <= 56 and alive
        out.append(("from the airport map", good, f"{pick[0]} on final call, then {pick[2]} with the map's clock {moved} minutes before it" if good else json.dumps([pick, a, c, moved, alive])))
        big = sp.evaluate(GATE_LOOK); sp.set_viewport_size({"width":390,"height":844}); small = sp.evaluate(GATE_LOOK); sp.set_viewport_size({"width":1280,"height":900}); bad = big["bad"] + [x + " (phone)" for x in small["bad"]] + big["dull"] + ([] if big["rows"] == 13 and big["by"] >= 30 else [f"only {big['rows']} names, {big['by']} minutes late"])
        out.append(("it all fits and reads", not bad, f"{big['n']} cities on a large screen and a phone, {big['by']} minutes late, and two full lists, in 16 livery colours" if not bad else "; ".join(bad[:6])))
        w = sp.evaluate("""()=>{ const bad = []; let n = 0; for(const ap of Object.keys(AP)) for(const t of [0, 400, 800, 1200]){ const x = weatherAt(ap, t, null); n++; if(![x.f, x.c, x.hi, x.lo].every(Number.isFinite) || x.f < x.lo || x.f > x.hi || x.lo >= x.hi || x.hi > 118 || x.lo < 10 || !x.say || Math.abs((x.f - 32)/1.8 - x.c) > 0.51) bad.push(ap); }
          const at = STA[1], D = dayOf(M, {at, from: 15, hrs: 3}), mid = (D.shut + D.open)/2; return {n, bad, storm: [weatherAt(at, mid, D).sky, weatherAt(at, D.open + 60, D).sky, weatherAt(at, mid, null).sky, weatherAt(STA[0], mid, D).sky, weatherAt(at, D.open + 600, D).sky]}; }""")
        good = not w["bad"] and w["storm"][:2] == ["storm", "rain"] and "storm" not in w["storm"][2:]
        out.append(("made-up weather", good, f"{w['n']:,} looked up, all plausible; a storm shows where and when it is" if good else json.dumps([w["bad"][:5], w["storm"]])))
        sp.evaluate("()=>{ drawMapSide(); $('#goGate').click(); }"); sp.click("#gateScreen [data-explain]"); sp.wait_for_timeout(200); told = sp.evaluate("()=>{ const e = $('#explain-gate'), r = e && e.getBoundingClientRect(); return !GS && !!r && r.height > 60 && r.top >= 0 && r.top < innerHeight; }")
        out.append(("its Help", told, "the link closes the screen and opens its section" if told else "the link does not open its section"))
        same = sp.evaluate(seen) == was; sp.reload(); ready(); shut = sp.evaluate("()=>!GS && !$('#gateScreen')")
        out.append(("only looks", same and shut and not errs, "the schedule, the money and the airline are as they were, also after a reload" if same and shut and not errs else json.dumps([same, shut, errs[:2]])))
    except Exception as e: out.append(("gate screen", False, f"{type(e).__name__}: {str(e)[:400]} {errs[:2]}"))
    sp.close(); return out


def check_airport(b, page_url):
    """An airport up close. The layout is OpenStreetMap's, so what is tested is what
    the planner does with it: a real gate for every gate the engine counted, no two
    aircraft in one, gate times kept, and the schedule left alone."""
    out = []; sp = b.new_page(viewport={"width":1280,"height":1000}); sp.set_default_timeout(15000)
    errs = []; sp.on("pageerror", lambda e: errs.append(str(e)))
    ready = lambda: (sp.wait_for_function("()=>typeof demandSettled !== 'undefined' && demandSettled && econReady()"), sp.wait_for_timeout(300))
    opened = lambda c: sp.wait_for_function("c => APV && APV.ap === c && APV.Y && APV.land", arg=c)
    seen = "()=>[M.flights.map(f => [f.id, f.depX, f.blkMin, f.gDep, f.gArr].join()).join('|'), JSON.stringify(headline()), JSON.stringify(state)]"
    try:
        sp.goto(page_url); ready(); sp.evaluate("()=>{ startAirline('__example'); dismissHint(true); }"); ready(); was = sp.evaluate(seen)
        r = sp.evaluate(AIRPORT_DAY, sp.evaluate("()=>STA")); bad = [f"{x['c']}: {', '.join(x['bad'][:3])}" for x in r if x["bad"]]
        out.append(("real gates", not bad, f"{sum(x['n'] for x in r)} gates at {len(r)} bases, each on a real one, for a whole day" if not bad else "; ".join(bad)))
        # Through the page: open one, tap an aircraft, tap a gate, look somewhere unserved, come back.
        sp.click("#tab-map"); sp.click("[data-mapmode='airport']"); home = sp.evaluate("()=>APV.ap"); opened(home)
        busy = sp.evaluate("()=>{ LIVE.speed = 0; const X = airportDay(APV.ap, null); let best = 0, n = -1; for(let t = 0; t < 1440; t += 10){ const k = onField(X, t).filter(v => v.q.st === 'gate').length; if(k > n){ n = k; best = t; } } LIVE.clock = best; drawPlanes(); return n; }")
        spot = "()=>{ const X = airportDay(APV.ap, mapDay()), [w, h] = apSize(), v = onField(X, smoothClock()).find(v => v.q.st === 'gate' && Math.hypot(v.q.x - APV.cam.x, v.q.y - APV.cam.y) < 260/APV.cam.z); return [(v.q.x - APV.cam.x)*APV.cam.z + w/2, (v.q.y - APV.cam.y)*APV.cam.z + h/2, flightNo(flightOf(v).fn)]; }"
        sp.wait_for_timeout(500); box = sp.locator("#apMap").bounding_box(); x, y, no = sp.evaluate(spot); sp.mouse.click(box["x"] + x, box["y"] + y); card = sp.evaluate("()=>$('#mapside h3').textContent")
        sp.click("#clrSel"); sp.click("#apGates"); sp.wait_for_timeout(500); gx, gy, name = sp.evaluate("()=>{ const s = APV.signs.find(s => s[0] > 150 && s[1] > 60 && s[0] < apSize()[0] - 40 && s[1] < apSize()[1] - 60 && airportDay(APV.ap, null).used.has(s[2])); return [s[0], s[1], [...gatesAt(APV.ap).values()].find(g => g.i === s[2]).name]; }")
        sp.mouse.click(box["x"] + gx, box["y"] + gy); gate = sp.evaluate("()=>$('#mapside h3').textContent + '/' + document.querySelectorAll('#mapside [data-apgo]').length")
        paint = sp.evaluate("()=>{ const c = $('#apMap'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, n = new Set(); for(let i = 0; i < d.length; i += 4*997) n.add(d[i] >> 4 << 8 | d[i+1] >> 4 << 4 | d[i+2] >> 4); return n.size; }")
        credit = sp.evaluate("()=>{ const a = $('#osmBy'), r = a.getBoundingClientRect(); return r.width > 60 && a.href; }")
        sp.fill("#apFind", "CDG"); sp.locator("#mapBar .aclist div").first.dispatch_event("mousedown"); opened("CDG"); away = sp.evaluate("()=>$('#mapside').textContent + ' ' + APV.Y.drawn"); sp.click("[data-mapmode='network']"); back = sp.evaluate("()=>[APV, $('#map').getBoundingClientRect().width > 300, $('#apMap').getBoundingClientRect().width]")
        good = busy > 9 and card == no and gate.startswith(f"Gate {name}/") and not gate.endswith("/0") and paint > 25 and credit == "https://www.openstreetmap.org/copyright" and "fly here yet" in away and "undefined" in away and back == [None, True, 0]
        out.append(("airport, by hand", good, f"{busy} parked at {home}: an aircraft, gate {name}, an airport nobody serves and back" if good else json.dumps([busy, card, no, gate, name, paint, credit, away[:90], back])))
        # The Board, the gate chart and the map have to call one gate the same thing.
        r = sp.evaluate("""async ()=>{ const ap = STA[1], f = M.flights.filter(f => f.o === ap).sort((a, b) => a.dep - b.dep)[0], X = airportDay(ap, null), want = X.stops.find(p => p.b === f).gate;
          boardAp = ap; $('#bWhen').value = 'all'; goTab('board'); const row = [...document.querySelectorAll('#fidsDep tr')].find(r => r.textContent.includes(flightNo(f.fn))); const board = row.querySelector('.gate').textContent; $('#bWhen').value = 'now';
          gateSt = ap; goTab('stations'); const chart = [...document.querySelectorAll('#gateChart .tl-fl')].find(b => b.title.includes(`out ${state.code || BRAND.code} ${f.fn} `)).title.split(' ')[1]; return {want, board, chart, engine: f.gDep}; }""")
        good = r["want"] == r["board"] == r["chart"]
        out.append(("one name for a gate", good, f"gate {r['want']} on the map, the Board and the gate chart" if good else json.dumps(r)))
        # A late day, with a storm there: still one aircraft to a stand, and nothing outside the map moves.
        r = sp.evaluate("""()=>{ $('#liveLate').checked = true; const X = airportDay(STA[1], mapDay()); let worst = 0, n = 0; for(let t = 0; t < 1440; t += 5){ const v = onField(X, t); n += v.length; worst = Math.max(worst, v.length); if(v.some(x => !isFinite(x.q.x + x.q.y + x.q.h))) return 'an aircraft nowhere'; } $('#liveLate').checked = false; return n > 1000 ? '' : 'empty: ' + n; }""")
        now = sp.evaluate(seen); good = not r and now == was
        out.append(("airports only read", good, "a delayed day flown there, and the schedule, headline and airline are as they were" if good else json.dumps([r, [x == y for x, y in zip(now, was)]])))
        # Nobody has mapped it, or the file does not come: a plain layout with enough gates.
        r = sp.evaluate("""()=>{ const bad = []; for(const n of [0, 1, 7, 8, 30, 75]){ const Y = readLayout(drawnLayout('ZZZ', n)), G = taxiMap(Y), r = shortest(G, [[0, 0]]); if(Y.st.length < n || new Set(Y.st.map(s => s.name)).size !== Y.st.length) bad.push(n + ' gates'); if(Y.st.some(s => !isFinite(r.cost[s.node]))) bad.push(n + ': a stand cut off'); }
          for(let i = 0; i < 3; i++) for(const s of [3, 30, 60]){ const Y = readLayout(drawnLayout('ZZZ', s)), d = {L: 44.5, S: 35.8, min: 32}, P = Y.st.map(q => parked(q, d)); if(P.some((a, i) => P.some((b, j) => j > i && !roomFor(a, b, 3)))) bad.push(s + ': stands too close'); } return bad; }""")
        sp.route("**/ap.*/**", lambda x: x.abort()); lone = sp.evaluate("()=>Object.keys(M.apStats).find(c => !layoutOf(c) && hasLayout(c))"); sp.evaluate("c=>openAirport(c)", lone); opened(lone); said = sp.evaluate("()=>$('#mapside').textContent")
        sp.unroute("**/ap.*/**"); sp.evaluate("()=>closeAirport()"); sp.evaluate("c=>openAirport(c)", lone); sp.wait_for_function("()=>APV.Y && !APV.Y.drawn"); again = sp.evaluate("()=>$('#mapside').textContent")
        good = not r and "did not load" in said and "did not load" not in again
        out.append(("a plain layout", good, f"up to 75 gates with room between; {lone} got one offline, and the real one on the next look" if good else json.dumps([r, said[:120], again[:120]])))
        # The engine's own labels are A1, A2 and so on, and airports have real gates called that.
        # Last, because it loads every layout and the check above wants one still to load.
        r = sp.evaluate("""async ()=>{ const bad = []; let n = 0, aps = 0; const phl = {};
          for(const id of ['hub', 'ptp', '__example']){ startAirline(id); const L = Object.keys(M.gateCount); await Promise.all(L.map(wantLayout));
            for(const c of L){ const Y = layoutOf(c), G = gatesAt(c), here = Y.st.filter(s => s.name && (s.kind === 1 || s.kind === 3)); if(!here.length) continue; aps++;
              for(const q of G.values()){ const s = Y.st[q.i], near = s.name || (here.map(t => [Math.hypot(t.x - s.x, t.y - s.y), t.name]).filter(t => t[0] < 15).sort((a, b) => a[0] - b[0])[0] || [])[1]; n++;
                if(near ? q.name !== near && q.name.slice(0, -1) !== near : !/^Stand \\d+$/.test(q.name)) bad.push(`${id} ${c}: ${q.name} is ${near || 'not numbered'}`); }
              if(here.length*2 > Y.st.filter(s => s.kind === 1 || s.kind === 3).length && G.size === 1 && !Y.st[[...G.values()][0].i].name) bad.push(`${id} ${c}: its one gate has no number, and others do`); }
            if(id === 'hub'){ const s = [...gatesAt('PHL').values()][0]; phl.name = s.name; phl.sign = layoutOf('PHL').st[s.i].name; phl.twins = layoutOf('PHL').st.filter(s => !s.name && s.kind === 3).map(s => s.same).join(); } }
          return {bad: bad.slice(0, 6), n, aps, phl}; }""")
        good = not r["bad"] and r["aps"] > 120 and r["phl"]["name"] == r["phl"]["sign"] != "" and r["phl"]["twins"] == "E1,E1"
        out.append(("the airport's own names", good, f"{r['n']} gates at {r['aps']} airports under the number painted there, or as a stand without one" if good else json.dumps(r)))
        # The vehicles, at every base and at the small fields that need stairs.
        r = sp.evaluate(RAMP_TURNS, sp.evaluate("()=>STA.concat(['AVP', 'PNS', 'MCI'])"))
        out.append(("vehicles on the ramp", not r["bad"] and r["turns"] > 300, f"{r['turns']} turns, {r['served']} of them served: nose first, out from under the terminal and back, and clear of every aircraft" if not r["bad"] else json.dumps(r["bad"])[:900]))
        sp.evaluate("()=>{ startAirline('hub'); }"); ready(); sp.wait_for_timeout(300); kept = sp.evaluate("()=>[APV.ap, $('#mapside').textContent.length > 20]"); sp.reload(); ready(); sp.click("#tab-map"); sp.wait_for_timeout(300); after = sp.evaluate("()=>[APV, document.querySelectorAll('#dots circle').length > 20]")
        good = kept[1] and after == [None, True]
        out.append(("airport, then reload", good, "changing airline keeps the view, and a reload opens on the network" if good else json.dumps([kept, after])))
    except Exception as e:
        out.append(("airport", False, "threw: " + str(e).splitlines()[0][:200]))
    if errs: out.append(("page errors", False, str(errs[:2])))
    sp.close(); return out

def check_network_map(b, page_url):
    """The network map's picture. The aircraft, the night and the way into an airport
    are painted on canvases, so what is tested is that the paint agrees with the
    schedule and the sun, and that nothing under it moves."""
    out = []; sp = b.new_page(viewport={"width":1280,"height":1000}); sp.set_default_timeout(15000)
    errs = []; sp.on("pageerror", lambda e: errs.append(str(e)))
    ready = lambda: (sp.wait_for_function("()=>typeof demandSettled !== 'undefined' && demandSettled && econReady()"), sp.wait_for_timeout(300))
    seen = "()=>[M.flights.map(f => [f.id, f.depX, f.blkMin, f.gDep, f.gArr].join()).join('|'), JSON.stringify(headline()), JSON.stringify(state)]"
    spot = "c=>{ const F = netFrame(), p = netAt(c), r = $('#map').getBoundingClientRect(); return [r.left + (p[0] - F.x)*F.k, r.top + (p[1] - F.y)*F.k]; }"
    still = lambda: (sp.wait_for_function("()=>!NET.fly"), sp.wait_for_timeout(120))
    try:
        sp.goto(page_url); ready(); sp.evaluate("()=>{ startAirline('__example'); dismissHint(true); }"); ready(); was = sp.evaluate(seen)
        sp.click("#tab-map"); sp.evaluate("()=>{ LIVE.speed = 0; LIVE.clock = 1080; drawPlanes(); }"); sp.wait_for_timeout(250)
        # Every aircraft in the air is painted under the circle you tap, and none where there is none.
        r = sp.evaluate("""()=>{ const c = $('#netAir'), g = c.getContext('2d'), box = $('#map').getBoundingClientRect(), k = c.width/box.width; let n = 0, on = 0;
          $('#mLab').checked = false; drawMap(); drawPlanes(); paintNet();
          for(const e of document.querySelectorAll('#planes .plane circle')){ const q = e.getBoundingClientRect(), x = q.left + q.width/2 - box.left, y = q.top + q.height/2 - box.top; if(x < 2 || y < 2 || x > box.width - 2 || y > box.height - 2) continue; n++; if(g.getImageData(Math.round(x*k), Math.round(y*k), 1, 1).data[3] > 200) on++; }
          const air = airborne(liveClock()).length, all = document.querySelectorAll('#planes .plane').length; LIVE.on = false; paintNet(); const d = g.getImageData(0, 0, c.width, c.height).data; let left = 0; for(let i = 3; i < d.length; i += 4) if(d[i]) left++; LIVE.on = true; $('#mLab').checked = true; drawMap(); drawPlanes();
          return {n, on, air, all, left}; }""")
        good = r["n"] > 100 and r["on"] == r["n"] and r["air"] == r["all"] and r["left"] == 0
        out.append(("aircraft painted", good, f"{r['on']} of {r['n']} on the screen, each under its circle" if good else json.dumps(r)))
        # Night. Sunrise and sunset on 8 June are from almanacs, to within ten minutes; then the paint has to follow.
        r = sp.evaluate("""()=>{ const late = [], T = {PIT: [589, 50], SJC: [768, 206], MCO: [627, 22]};                   // minutes of the day, UTC
          for(const c in T) T[c].forEach((want, i) => { let hit = null; for(let t = 0; t < 1440; t++){ const a = sunAt(c, t).up > -.0145, b = sunAt(c, t + 1).up > -.0145; if(a !== b && b === !i) hit = t; } if(hit === null || Math.abs((hit - want + 720 + 1440)%1440 - 720) > 10) late.push([c, i ? 'sunset' : 'sunrise', hit, want]); });
          const lum = (lon, lat, t) => { LIVE.clock = t; VIEW = null; drawMap(); paintNet(); const F = netFrame(), m = merc(lon, lat), c = $('#netLand'), k = c.width/F.w, d = c.getContext('2d').getImageData(Math.round((m[0] - F.x)*F.k*k), Math.round((m[1] - F.y)*F.k*k), 1, 1).data; return d[0] + d[1] + d[2]; };
          const W = [-116.9, 40.1], E = [-82.6, 32.4], v = {eveningW: lum(...W, 130), eveningE: lum(...E, 130), noonW: lum(...W, 1140), noonE: lum(...E, 1140), morningW: lum(...W, 670), morningE: lum(...E, 670)}; LIVE.clock = 1080; drawMap(); return {late, v}; }""")
        v = r["v"]; good = not r["late"] and v["eveningW"] > 1.5*v["eveningE"] and v["morningE"] > 1.5*v["morningW"] and v["noonW"] > 300 and v["noonE"] > 300
        out.append(("night where it is", good, "dark in the east first, light in the east first, and three airports' sunrise and sunset to ten minutes" if good else json.dumps(r)))
        # The land under it all: lakes and seas are water, shores are where they should be, and it is painted finely again once a move stops.
        r = sp.evaluate("""async ()=>{ await wantCoast(); const bad = [], at = (lon, lat, w) => { const m = merc(lon, lat); VIEW = {x: m[0] - w/2, y: m[1] - w/4, w, h: w/2}; NET.moved = -1e9; NET.sharpen = true; paintNet(); const F = netFrame(), P = NET.on, k = P.k*P.dpr, d = NET.land.getContext('2d').getImageData(Math.round((m[0] - P.x)*k), Math.round((m[1] - P.y)*k), 1, 1).data; return d[2] > d[1]; };
          for(const [n, lon, lat, wet] of [['Lake Michigan', -87, 43.5, 1], ['Lake Superior', -87.5, 47.7, 1], ['Lake Erie', -81.2, 42.2, 1], ['the Caspian', 51, 41.5, 1], ['the Gulf', -90, 25, 1], ['Hudson Bay', -85, 60, 1], ['Chicago', -88.3, 41.9, 0], ['Manitoulin, in Lake Huron', -82.2, 45.72, 0], ['Long Island', -73, 40.87, 0], ['Oahu', -158, 21.5, 0], ['Puerto Rico', -66.4, 18.2, 0], ['Madagascar', 46.5, -19.5, 0], ['Chukotka', -175, 66.5, 0], ['Chukotka from the west', 185, 66.5, 0]]) for(const w of [80, 20]) if(at(lon, lat, w) !== !!wet) bad.push(n + ' at ' + w);
          VIEW = null; drawMap(); for(let i = 0; i < 12; i++){ zoomNet(1.2, 300, 200); paintNet(); } const rough = NET.on.quick; await new Promise(r => setTimeout(r, 700)); const F = netFrame(); if(!rough || NET.on.quick || Math.abs(NET.on.k/F.k - 1) > 1e-6) bad.push('moving ' + rough + ', then ' + NET.on.quick); VIEW = null; drawMap(); drawPlanes(); return bad; }""")
        out.append(("land and water", not r, "the Great Lakes, islands and the date line, near and far; sharp again after a zoom" if not r else json.dumps(r)))
        # Every airport stands on the land the map draws. In December 2026 one in ten was in the water: on ground made since the shore was mapped, or on an island too small for it.
        r = sp.evaluate("""async ()=>{ const fine = await wantCoast(), bad = [], n = Object.keys(AP).length, rings = k => GEO[k].map(s => { const P = unpackLine(s), x = P.map(p => p[0]), y = P.map(p => p[1]); return {P, b: [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]}; });
          const G = {land: rings('land'), lakes: rings('lakes'), isles: rings('isles')}, on = (k, x, y) => G[k].some(({P, b}) => { if(x < b[0] || x > b[2] || y < b[1] || y > b[3]) return false; let c = false; for(let i = 0, j = P.length - 1; i < P.length; j = i++) if((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0])*(y - P[i][1])/(P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; });
          for(const c in AP){ const [, , lat, lon] = AP[c]; if(!on('land', lon, lat) || (on('lakes', lon, lat) && !on('isles', lon, lat))) bad.push(c); }
          const url = RAW.coastUrl, was = coastWait; let kept = true; if(url){ RAW.coastUrl = 'missing.json'; coastWait = null; const G0 = GEO; kept = await wantCoast() === false && GEO === G0; RAW.coastUrl = url; coastWait = was; } return {fine, bad, n, kept}; }""")
        out.append(("airports on land", r["fine"] and r["kept"] and not r["bad"], f"all {r['n']:,} of them, and the light outline stays if the fine one does not load" if r["fine"] and r["kept"] and not r["bad"] else json.dumps(r)[:200]))
        # Point at an airport and its routes are the ones that light up.
        sp.evaluate("()=>{ LIVE.on = false; drawMap(); drawPlanes(); }"); still(); x, y = sp.evaluate(spot, "DEN"); sp.mouse.move(x, y); sp.wait_for_timeout(100)
        r = sp.evaluate("()=>[$('#arcs').classList.contains('lit'), document.querySelectorAll('#arcs .arc.near').length, M.markets.filter(m => m.a === 'DEN' || m.b === 'DEN').length]"); sp.mouse.move(20, 20); sp.wait_for_timeout(80); r.append(sp.evaluate("()=>$('#arcs').classList.contains('lit')"))
        good = r[0] and r[1] == r[2] > 10 and not r[3]
        out.append(("routes light up", good, f"{r[1]} from Denver, and dark again after" if good else json.dumps(r)))
        # Zoom in on an airport until it opens, out until the map is back; and in by the button and back to the same view.
        sp.evaluate("()=>{ LIVE.on = true; LIVE.speed = 120; drawMap(); drawPlanes(); }"); sp.wait_for_timeout(150); x, y = sp.evaluate(spot, "PIT"); sp.mouse.move(x, y); n = 0
        while n < 60 and sp.evaluate("()=>!APV && !NET.fly"): sp.mouse.wheel(0, -120); sp.wait_for_timeout(20); n += 1
        sp.wait_for_function("()=>APV && APV.Y"); r = {"in": sp.evaluate("()=>APV.ap"), "notches": n}; sp.wait_for_timeout(900); n = 0
        while n < 80 and sp.evaluate("()=>!!APV"): sp.mouse.wheel(0, 120); sp.wait_for_timeout(20); n += 1
        still(); r["out"] = sp.evaluate("()=>{ const p = netAt('PIT'); return !APV && VIEW.w > 6 && VIEW.w < 30 && p[0] > VIEW.x && p[0] < VIEW.x + VIEW.w && LIVE.speed === 120; }")
        sp.evaluate("()=>{ LIVE.speed = 0; VIEW = null; mapSel = 'DEN'; drawMap(); drawMapSide(); }"); a = sp.evaluate("()=>JSON.stringify(VIEW)"); sp.click("#goAirport"); sp.wait_for_function("()=>APV && APV.ap === 'DEN'"); sp.click("[data-mapmode='network']"); still(); r["same"] = sp.evaluate("()=>JSON.stringify(VIEW)") == a
        r["sea"] = sp.evaluate("()=>{ VIEW = {x: -140, y: -30, w: 30, h: 15}; applyView(); for(let i = 0; i < 80; i++) zoomNet(1.2, 200, 200); return !APV && !NET.fly && Math.abs(VIEW.w - NET_W[0]) < 1e-9; }")
        good = r["in"] == "PIT" and r["out"] and r["same"] and r["sea"]
        out.append(("into an airport", good, f"Pittsburgh after {r['notches']} turns of the wheel and out again; the button and back to the same view; open sea opens nothing" if good else json.dumps(r)))
        # Two fingers, which must never count as a tap.
        r = sp.evaluate("""()=>{ VIEW = null; mapSel = null; LIVE.sel = null; drawMap(); const s = $('#map'), b = s.getBoundingClientRect(), x = b.left + b.width/2, y = b.top + b.height/2, w = VIEW.w, send = (t, id, dx) => s.dispatchEvent(new PointerEvent(t, {pointerId: id, isPrimary: id === 11, pointerType: 'touch', clientX: x + dx, clientY: y, bubbles: true}));
          send('pointerdown', 11, -40); send('pointerdown', 12, 40); for(let i = 1; i <= 8; i++){ send('pointermove', 11, -40 - 5*i); send('pointermove', 12, 40 + 5*i); } send('pointerup', 11, -80); send('pointerup', 12, 80); return [w/VIEW.w, mapSel, LIVE.sel, APV]; }""")
        good = 1.9 < r[0] < 2.1 and r[1:] == [None, None, None]
        out.append(("pinch", good, "fingers twice as far apart, the map twice as large" if good else json.dumps(r)))
        now = sp.evaluate(seen); good = now == was
        out.append(("the map only reads", good, "the schedule, headline and airline are as they were" if good else json.dumps([x == y for x, y in zip(now, was)])))
        # New colours reach the aircraft, and a reload paints it all again.
        green = "()=>{ paintNet(); const c = $('#netAir'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for(let i = 0; i < d.length; i += 4) if(d[i+3] > 200 && d[i+1] > 150 && d[i] < 90 && d[i+2] < 90) n++; return n; }"
        sp.evaluate("()=>{ VIEW = null; LIVE.clock = 1080; drawMap(); }"); n0 = sp.evaluate(green); sp.evaluate("()=>{ state.livery = Object.assign({}, state.livery, {color: '#10D030'}); rebuild(); goTab('map'); }"); sp.wait_for_timeout(500); n1 = sp.evaluate(green)
        sp.reload(); ready(); sp.click("#tab-map"); sp.wait_for_timeout(400); sp.evaluate("()=>{ LIVE.speed = 0; LIVE.clock = 1080; drawPlanes(); }"); sp.wait_for_timeout(150); n2 = sp.evaluate(green)
        good = n0 < 20 and n1 > 300 and n2 > 300
        out.append(("their colours", good, "a new tail colour is on the map at once and after a reload" if good else json.dumps([n0, n1, n2])))
    except Exception as e:
        out.append(("network map", False, "threw: " + str(e).splitlines()[0][:200]))
    if errs: out.append(("page errors", False, str(errs[:2])))
    sp.close(); return out

def _link_cases(b, page_url):
    """What every link test needs: a page of its own, a way to open a link, a look at the result."""
    out = []
    def case(name, fn):
        sp = b.new_page(viewport={"width":1480,"height":1050})
        sp.set_default_timeout(8000)                    # a missing button fails now, not in 30 seconds
        errs = []; sp.on("pageerror", lambda e: errs.append(str(e)))
        sp.on("dialog", lambda d: d.dismiss())          # Share's fallback where there is no clipboard
        try: note, good = fn(sp)
        except Exception as e: note, good = "threw: " + str(e).splitlines()[0][:160], False
        out.append((name, good and not errs, note + (f" page errors: {errs[:2]}" if errs else "")))
        sp.close()
    def go(sp, frag=""):
        sp.goto("about:blank"); sp.goto(page_url + frag); settle(sp)
    def settle(sp):
        sp.wait_for_function("()=>demandSettled && econReady()", timeout=20000); sp.wait_for_timeout(500)
    def look(sp): return sp.evaluate(SEEN)
    return out, case, go, settle, look

def check_links(b, page_url):
    """Opening a link must not cost anybody their airline, and a score to beat
    must not give the answer away.

    Until 30 Dec 2026 a Share link was saved straight over the visitor's own
    airline with nothing to undo, and the link Share leaves in the address undid
    every later edit on the next reload. Each case ends in a reload, because
    that is where both were lost.
    """
    out, case, go, settle, look = _link_cases(b, page_url)

    # what the two links are made from: a friend's airline, and each mission won
    mk = b.new_page(); mk.goto(page_url); settle(mk)
    friend = mk.evaluate("""async () => { loadStarter('hub'); state.origin = 'hub'; state.brand = 'Friend Air'; state.guest = 1;
        const l = await shareLink(); return l.slice(l.indexOf('#')); }""")
    beats = {}
    for mid in mk.evaluate("()=>allMissions().map(x=>x.mi.id)"):
        mk.evaluate("""(id) => { startAirline(id); for(const s of missionOf(id).solution) applyMissionStep(state.routes, s);
            swapNetwork(() => {}, 'solve'); }""", mid)
        settle(mk)
        beats[mid] = mk.evaluate("(id)=>{ const r = beatRun(missionOf(id)); if(!r) return null;"
                                 " const l = beatLink(r); return l.slice(l.indexOf('#')); }", mid)
    mk.close()

    def over_saved(sp):
        go(sp); mine = sp.evaluate(OWN); sp.wait_for_timeout(300)
        go(sp, friend); a = look(sp)
        sp.reload(); settle(sp); r = look(sp)
        sp.click("#missionCard [data-backown]"); settle(sp); z = look(sp)
        sp.reload(); settle(sp); zz = look(sp)
        good = (a["brand"], a["back"], a["hash"], a["mission"]) == ("Friend Air", True, "", "") and r["brand"] == "Friend Air" \
            and r["back"] and all(x["brand"] == "Own Air" and x["routes"] == mine and not x["back"] for x in (z, zz))
        return ("set aside, still there after a reload, and Back restores it exactly" if good
                else json.dumps([{k: v for k, v in x.items() if k != "routes"} for x in (a, r, z, zz)])), good
    case("over saved work", over_saved)

    def two_links(sp):
        go(sp); mine = sp.evaluate(OWN); sp.wait_for_timeout(300)
        go(sp, friend); go(sp, beats["ptp"]); a = look(sp)
        sp.evaluate("()=>startAirline('__empty')"); settle(sp); e = look(sp)
        sp.click("#missionCard [data-backown]"); settle(sp); z = look(sp)
        good = a["mission"] == "ptp" and a["back"] and e["back"] and z["routes"] == mine
        return ("a second link and starting over both leave yours aside" if good else str([a["band"][:120], e["band"][:120], z["brand"]])), good
    case("link after link", two_links)

    def undo_keep(sp):
        go(sp); mine = sp.evaluate(OWN); sp.wait_for_timeout(300)
        go(sp, friend); sp.click("#btnUndo"); settle(sp); u = look(sp)
        sp.evaluate("()=>{ state.routes.pop(); rebuild(); }"); sp.wait_for_timeout(500); settle(sp); edited = look(sp)["routes"]
        go(sp, friend); sp.click("#missionCard [data-backown]"); settle(sp); again = look(sp)
        go(sp, friend); sp.click("#missionCard [data-keepguest]"); settle(sp); k = look(sp)
        sp.click("#btnUndo"); settle(sp); ku = look(sp)
        good = u["routes"] == mine and not u["back"] and again["routes"] == edited and k["brand"] == "Friend Air" \
            and not k["back"] and ku["routes"] == edited
        return ("Undo brings yours back, a later link sets aside the newer copy, Keep can be undone" if good
                else str([u["brand"], u["back"], again["n"], k["brand"], k["back"], ku["n"]])), good
    case("Undo and Keep", undo_keep)

    def share_edit(sp):
        go(sp); sp.evaluate(OWN); sp.wait_for_timeout(300)
        sp.evaluate("async()=>{ SITE.url = ''; await doShare(); }"); h = look(sp)["hash"]
        sp.evaluate("()=>{ state.routes.pop(); rebuild(); }"); sp.wait_for_timeout(500)
        sp.reload(); settle(sp); a = look(sp)
        good = h.startswith("#n=") and a["n"] == 11 and a["hash"] == "" and not a["back"]
        return ("the edit survives and the link has left the address" if good else str([h[:8], a["n"], a["hash"][:8], a["back"]])), good
    case("Share, edit, reload", share_edit)

    for mid, frag in beats.items():
        def score(sp, mid=mid, frag=frag):
            import re
            if not frag or not re.fullmatch(r"#beat=\w+&v=[\d.]+&s=-?\d+", frag): return f"link carries more than a score: {frag}", False
            go(sp); mine = sp.evaluate(OWN); sp.wait_for_timeout(300)
            go(sp, frag); a = look(sp)
            fresh = sp.evaluate("(id)=>JSON.stringify(state.routes) === JSON.stringify(STARTERS.find(s=>s.id===id).state.routes)", mid)
            sp.reload(); settle(sp); r = look(sp)
            solve = """(id) => { for(const s of missionOf(id).solution) applyMissionStep(state.routes, s); swapNetwork(() => {}, 'solve'); }"""
            sp.evaluate(solve, mid); settle(sp); m = look(sp)
            # a lower score to the same mission keeps the run in progress, and is beaten by it
            low = sp.evaluate("(id)=>beatLink({id, start: missionOf(id).start, values: missionOf(id).objectives.map(o=>o.min ?? o.max)}).split('#')[1]", mid)
            sp.evaluate("(h)=>{ location.hash = h; }", low); sp.wait_for_timeout(500); settle(sp); w = look(sp)
            sp.click("#missionCard [data-backown]"); settle(sp); z = look(sp)
            good = a["mission"] == mid and fresh and "behind" in a["beat"] and a["back"] and not a["welcome"] and "behind" in r["beat"] \
                and "match" in m["beat"] and "won" in w["beat"] and w["routes"] == m["routes"] and z["routes"] == mine
            return ("opens the start with only the score, then matched, then beaten" if good
                    else json.dumps({"fresh": fresh, "beats": [x["beat"] for x in (a, r, m, w)], "back": z["brand"]})), good
        case(f"score to beat: {mid}", score)

    def bad(sp):
        hits = []
        for frag in ("#beat=ptp&v=%3Cimg%20src%3Dx%20onerror%3D1%3E.15.18&s=500", "#beat=nope&v=1.2.3&s=1", "#beat=ptp&v=1.15.18&s=500",
                     "#beat=ptp&v=900000.15&s=500", "#beat=__proto__&v=1&s=1", "#beat="):
            go(sp, frag); s = look(sp)
            if not s["welcome"] or s["beat"] or s["hash"] or s["saved"]: hits.append(frag)
        return ("six bad links ignored, first-visit screen still shown" if not hits else f"taken: {hits}"), not hits
    case("bad score links", bad)

    def old(sp):
        go(sp, beats["ptp"].rsplit("=", 1)[0] + "=123"); s = look(sp)
        good = "different version" in s["band"]
        return ("called out as flown on different figures" if good else s["band"][:160]), good
    case("score from old figures", old)
    return out

def check_designs(b, page_url):
    """A link with paint in it. It must change nothing until the visitor says so."""
    out, case, go, settle, look = _link_cases(b, page_url)
    # A design: offered on the visitor's own aircraft, and nothing happens until they say
    LOOK = "()=>({offer: !$('#designOffer').hidden, views: document.querySelectorAll('#designOffer .sideview').length, hash: location.hash.slice(0, 7), livery: JSON.stringify(state.livery), brand: state.brand, routes: state.routes.length, back: !!document.querySelector('[data-backown]')})"
    mk = b.new_page(); mk.goto(page_url); settle(mk)
    paint = mk.evaluate("""async () => { state.brand = 'Secret Air'; state.livery = {color: '#0F766E', color2: '#C56A12', mark: 'bird', cabin: '#5E2A30', light: 'night', types: {A321: {scheme: 'solid'}, E175: {color: '#1F4E8C'}}}; applyLivery();
        const l = await designLink(); return l.slice(l.indexOf('#')); }"""); inside = mk.evaluate("(h)=>unpackLink(h.slice(7))", paint); mk.close()

    def design(sp):
        go(sp); sp.evaluate(OWN); sp.evaluate("()=>{ setLivery({cabin: '#8B8F94', light: 'sunset'}, 'x'); }"); sp.wait_for_timeout(300)
        was = sp.evaluate(LOOK); go(sp, paint); a = sp.evaluate(LOOK); sp.reload(); settle(sp); r = sp.evaluate(LOOK)
        sp.click("#dzOn"); sp.wait_for_timeout(300); on = sp.evaluate(LOOK); sp.reload(); settle(sp); k = sp.evaluate(LOOK)
        go(sp, paint); same = sp.evaluate(LOOK); L = json.loads(k["livery"]); fleet = sp.evaluate("()=>state.fleet.map(f=>f.t)")
        own = {t: p for t, p in {"A321": {"scheme": "solid"}, "E175": {"color": "#1F4E8C"}}.items() if t in fleet}
        good = "Secret" not in inside and "cabin" not in inside and a["offer"] and a["views"] and a["livery"] == was["livery"] and r["offer"] and r["hash"] == "#paint=" \
            and L == dict({"color": "#0F766E", "mark": "bird", "color2": "#C56A12", "cabin": "#8B8F94", "light": "sunset"}, **({"types": own} if own else {})) \
            and on["livery"] == k["livery"] and not k["offer"] and not same["offer"] and all(x["routes"] == was["routes"] and x["brand"] == was["brand"] and not x["back"] for x in (a, r, on, k)) and on["hash"] == ""
        return ("shown first, then worn and kept, with your cabin, name and routes as they were" if good else json.dumps([inside, was, a, r, on, k, same])[:600]), good
    case("a design link", design)

    def design_first(sp):
        go(sp, paint); w = sp.evaluate("()=>({welcome: !$('#welcome').hidden, said: /paint design/.test($('#welcome').innerText), offer: !$('#designOffer').hidden})")
        sp.click(".welcome-card[data-starter='hub']"); settle(sp); a = sp.evaluate(LOOK); sp.click("#dzOff"); sp.wait_for_timeout(200); n = sp.evaluate(LOOK)
        hits = []
        for frag in ("#paint=", "#paint=zzz", "#paint=r" + "bnVsbA", "#paint=r" + __import__("base64").b64encode(b'{"color":"red\\"><img src=x onerror=window.__xss=1>"}').decode().rstrip("=")):
            go(sp, frag); s = sp.evaluate(LOOK); hits += [frag] if s["offer"] or s["hash"] or sp.evaluate("()=>!!window.__xss") else []
        nasty = __import__("base64").urlsafe_b64encode(json.dumps({"color": "#112233", "color2": "<img src=x onerror=window.__xss=1>", "logo": "x\"><img src=x onerror=window.__xss=1>", "mark": "logo", "types": {"<img src=x>": {"color": "#FFFFFF"}, "A320": {"parts": {"tail": "<img>"}}}}).encode()).decode().rstrip("=")
        go(sp, "#paint=r" + nasty); s = sp.evaluate(LOOK); sp.click("#dzOn"); sp.wait_for_timeout(400); x = json.loads(sp.evaluate(LOOK)["livery"]); ran = sp.evaluate("()=>!!window.__xss || !!document.querySelector('img[src=\"x\"]')")
        good = w == {"welcome": True, "said": True, "offer": False} and a["offer"] and not n["offer"] and n["livery"] == a["livery"] and n["hash"] == "" and not hits and s["offer"] and x["color"] == "#112233" and set(x) <= {"color", "mark", "cabin", "light", "lights"} and not ran
        return ("a first visit picks an airline and is then asked; bad ones are ignored" if good else json.dumps([w, a, n, hits, s, x, ran])[:600]), good
    case("a design, first visit", design_first)
    return out


def check_retimed(pg):
    """An edit re-times the whole schedule, so a rule the builder honours on only
    some paths breaks somewhere the edit never touched. Until 28 Oct 2026 a day
    turn checked the curfew at its base and not at the far end: making RDU-SJC
    one A320 and two A321s re-timed a LAS aircraft to turn at SJC and leave at
    23:15. Every check must pass on that edit."""
    c = pg.evaluate("""() => { const keep = JSON.stringify(state.routes);
      for (const r of state.routes) if (pairKey(r.o, r.d) === pairKey('RDU', 'SJC')) r.mix = {A320: 1, A321: 2};
      M = build(); const c = {...M.checks}; c.rangeBad = c.rangeBad.length;
      state.routes = JSON.parse(keep); M = build();
      return c; }""")
    failing = [k for k in CHECKS if c.get(k)]
    out = [("RDU-SJC 1 A320, 2 A321", not failing,
            "all ten checks pass" if not failing else "failing: " + ", ".join(f"{k} {c[k]}" for k in failing))]
    # The most the box takes. Until 30 Dec 2026 an aircraft that found no free
    # time on a packed route was kept with no flights, and the build threw.
    r = pg.evaluate("""() => { const keep = JSON.stringify(state.routes), out = [];
      for (const [a, b] of [['AUS', 'LAS'], ['DEN', 'OKC'], ['COS', 'LGA']]) {
        state.routes = JSON.parse(keep); let hit = 0;
        for (const r of state.routes) if (pairKey(r.o, r.d) === pairKey(a, b)) { r.mix = {A320: MAX_FREQ}; hit++; }
        try { const m = build(), c = {...m.checks}; c.rangeBad = c.rangeBad.length;
          if (!hit || Object.values(c).some(x => x) || !m.rots.every(x => x.legs)) out.push(`${a}-${b} ${JSON.stringify(c)}`); }
        catch (e) { out.push(`${a}-${b} threw: ${e.message}`); }
      }
      state.routes = JSON.parse(keep); M = build(); return out; }""")
    out.append(("30 a day on one route", not r, "three routes, all ten checks pass" if not r else "; ".join(r)))

    # A curfew covers landings. Until 30 Dec 2026 nothing looked at them, neither
    # the engine nor the check, so this reads the flights itself. The edits are
    # mostly to SJC's own routes and turn red-eyes on and off.
    r = pg.evaluate("""() => { const keep = JSON.stringify(state.routes), bad = []; let s = 5;
      const rnd = n => { s = (s*1103515245 + 12345) & 0x7fffffff; return Math.floor(s/0x80000000*n); };
      const shut = (ap, m) => CURFEW[ap] && (m < CURFEW[ap][0] || m > CURFEW[ap][1]);
      const count = m => m.flights.reduce((a, f) => a + (shut(f.o, f.dep) ? 1 : 0) + (shut(f.d, f.arr) ? 1 : 0), 0);
      const look = (name, m) => { const f = [failsIn(m), count(m), checkParity(m)]; if (f[0].length || f[1] || f[2].length) bad.push([name, ...f]); };
      const failsIn = m => Object.entries({...m.checks, rangeBad: m.checks.rangeBad.length}).filter(x => x[1]).map(x => x.join(' '));
      look('as shipped', M); const lands = M.flights.filter(f => f.d === 'SJC').map(f => f.arr).sort((a, b) => a - b);
      for (let i = 0; i < 20; i++) { state.routes = JSON.parse(keep); const sjc = state.routes.filter(r => r.o === 'SJC' || r.d === 'SJC');
        for (let k = 0; k < 4; k++) { const from = k < 3 ? sjc : state.routes, x = from[rnd(from.length)], ty = TYPES.filter(t => rangeOK(x.o, x.d, t));
          x.mix = {...x.mix, [ty[rnd(ty.length)]]: rnd(4)}; if (rnd(5) < 2) x.red = !x.red; }
        look('edit ' + i, build()); }
      // An overnight from Hawaii has to land once the airport is open.
      state.routes = JSON.parse(keep); let hnl = state.routes.find(r => pairKey(r.o, r.d) === pairKey('SJC', 'HNL'));
      if (!hnl) state.routes.push(hnl = {o: 'SJC', d: 'HNL'}); hnl.mix = {A321: 1}; hnl.red = true;
      const h = build(), red = h.flights.find(f => f.o === 'HNL' && f.d === 'SJC'); look('HNL red-eye', h);
      // Somebody's file can hold an airport that opens late. That build threw.
      state.routes = JSON.parse(keep); const was = CURFEW.SJC; let late = null;
      try { CURFEW.SJC = [600, 1000]; const m = build(); late = [m.checks.curfew, count(m), validateModel(m).curfew]; } catch (e) { late = e.message; }
      CURFEW.SJC = was; M = build();
      // The check has to see a landing that breaks it, and the Checks tab has to name it.
      const f = M.flights.find(f => f.d === 'SJC' && f.arr > 1200), arr = f.arr; f.arr = 1395; const seen = validateModel(M).curfew;
      M.checks.curfew = 1; drawChecks(); const text = document.querySelector('#pane-checks').textContent; f.arr = arr; M.checks.curfew = 0; drawChecks();
      return {bad: bad.slice(0, 4), first: hhmm(lands[0]), last: hhmm(lands[lands.length - 1]), red: red && red.dep > 1200 && red.arr >= 360 && red.arr < 540,
              late, seen, named: text.includes(`${f.o}–SJC lands 23:15 on ${f.line}`), clear: !/lands 23:15/.test(document.querySelector('#pane-checks').textContent)}; }""")
    good = not r["bad"] and r["red"] and r["seen"] == 1 and r["named"] and r["clear"] and isinstance(r["late"], list) and len(set(r["late"])) == 1
    out.append(("landings and the curfew", good,
                f"SJC lands {r['first']} to {r['last']}; 20 edits and a red-eye keep it, and a late one is counted and named" if good else json.dumps(r)[:600]))
    return out

def check_explanations(pg):
    """The pages carry links to the longer explanations in Help. A link whose
    section was renamed or removed would do nothing when clicked, silently."""
    r = pg.evaluate("""()=>{
      const keys = [...new Set([...document.documentElement.outerHTML.matchAll(/data-explain="(\\w+)"/g)].map(m=>m[1]))];
      const dead = keys.filter(k=>{
        helpSection = "start"; showExplain(k);
        const e = document.getElementById("explain-"+k), q = e && e.getBoundingClientRect();
        return !(q && q.height > 60 && q.top >= 0 && q.top < innerHeight && !/undefined|NaN/.test(e.textContent));
      });
      return {n: keys.length, dead};
    }""")
    return [("links into Help", r["n"] >= 10 and not r["dead"],
             f"{r['n']} links, each opens its section" if not r["dead"] else f"these open nothing: {r['dead']}")]


def on_github(failed):
    """Put each failure on the run's public page. GitHub shows a log only to people
    who are signed in, and ten errors a step at most."""
    if os.environ.get("GITHUB_ACTIONS") != "true": return
    if len(failed) > 10: failed = failed[:9] + [("and more", f"{len(failed) - 9} others failed")]
    clean = lambda t: str(t).replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")
    for name, note in failed:
        print(f"::error title={clean(name).replace(':', '%3A').replace(',', '%2C')}::{clean(note)[:1500] or 'failed'}", flush=True)


def main():
    # Serve dist/ over HTTP and load the ROOT URL, because that is how Cloudflare
    # will serve it — not file://. The difference is not cosmetic: a missing
    # <meta charset> makes a browser decode this UTF-8 page as Latin-1, which
    # turns a regex range into a syntax error and kills the boot script. file://
    # sniffs the encoding and hides that entirely.
    root = pathlib.Path(__file__).parent / "dist"
    srv = ThreadingHTTPServer(("127.0.0.1", 0),
          functools.partial(SimpleHTTPRequestHandler, directory=str(root)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    page_url = f"http://127.0.0.1:{srv.server_address[1]}/"
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page(viewport={"width":1480,"height":1050})
        errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(page_url); pg.wait_for_timeout(3000)
        got = pg.evaluate("()=>exportState().metrics")
        checks = pg.evaluate("()=>{const c={...M.checks};c.rangeBad=c.rangeBad.length;return c;}")
        tails = pg.evaluate("()=>M.rots.map(r=>r.id).sort()")
        gates = pg.evaluate("()=>M.stations.map(s=>[s.code,s.gates]).sort()")
        # every tab must render without throwing
        for t in pg.evaluate("()=>[...document.querySelectorAll('.tab')].map(t=>t.textContent.trim())"):
            pg.evaluate("(t)=>{document.querySelectorAll('.tab').forEach(b=>{if(b.textContent.trim()===t)b.click();})}", t)
            pg.wait_for_timeout(400)
        help_report = check_explanations(pg)
        retimed_report = check_retimed(pg)
        starter_report = check_starters(pg)
        shared_report = check_untrusted(b, pg, page_url)
        links_report = check_links(b, page_url) + check_designs(b, page_url)
        delays_report = check_delays(b, page_url)
        storm_report = check_storm(b, page_url)
        airport_report = check_airport(b, page_url) + check_layout_file()
        gate_report = check_gate_screen(b, page_url)
        network_report = check_network_map(b, page_url)
        drawings_report = check_drawings(b, page_url) + check_flight(b, page_url) + check_cabin(p, page_url)
        route_report = check_route_card(b, page_url)
        logbook_report = check_logbook(b, page_url)
        start_report = check_start(b, page_url)
        b.close()
    srv.shutdown()

    ok = True
    print("metric            expected        got")
    for k, want in EXPECT.items():
        good = got.get(k) == want
        ok &= good
        print(f"  {k:<16}{str(want):<16}{got.get(k)}  {'ok' if good else '<-- MISMATCH'}")
    print("\nten checks (all must be 0):")
    for c in CHECKS:
        good = checks.get(c) == 0
        ok &= good
        print(f"  {c:<14}{checks.get(c)}  {'ok' if good else '<-- FAIL'}")
    print("\nan edit that re-times the schedule (all ten checks must still pass):")
    for name, good, note in retimed_report:
        ok &= good
        print(f"  {name:<24}{'ok  ' if good else 'FAIL'}  {note}")
    print("\nstarting networks (each must build and pass all ten checks):")
    for name, good, note in starter_report:
        ok &= good
        print(f"  {name:<24}{'ok  ' if good else 'FAIL'}  {note}")
    print("\nthe explanations in Help:")
    for name, good, note in help_report:
        ok &= good
        print(f"  {name:<24}{'ok  ' if good else 'FAIL'}  {note}")
    print("\na crafted airline (somebody else's data must not run here):")
    for name, good, note in shared_report:
        ok &= good
        print(f"  {name:<24}{'ok  ' if good else 'FAIL'}  {note}")

    print("\nopening a link (nobody's own airline may be lost):")
    for name, good, note in links_report:
        ok &= good
        print(f"  {name:<24}{'ok  ' if good else 'FAIL'}  {note}")

    print("\none route's card (what it offers is what you get):")
    for name, good, note in route_report:
        ok &= good
        print(f"  {name:<24}{'ok  ' if good else 'FAIL'}  {note}")

    print("\nthe logbook (every first earned by an edit, none for free):")
    for name, good, note in logbook_report:
        ok &= good
        print(f"  {name:<24}{'ok  ' if good else 'FAIL'}  {note}")

    print("\nstarting your own airline (by mouse, by touch, and without the figures):")
    for name, good, note in start_report:
        ok &= good
        print(f"  {name:<24}{'ok  ' if good else 'FAIL'}  {note}")

    print("\ndelays (read off the schedule, and flown again in Python):")
    for name, good, note in delays_report:
        ok &= good
        print(f"  {name:<24}{'ok  ' if good else 'FAIL'}  {note}")

    print("\na storm (flown again in Python, then read off the page):")
    for name, good, note in storm_report:
        ok &= good
        print(f"  {name:<24}{'ok  ' if good else 'FAIL'}  {note}")

    print("\nan airport up close (OpenStreetMap's layout, the planner's day):")
    for name, good, note in airport_report:
        ok &= good
        print(f"  {name:<24}{'ok  ' if good else 'FAIL'}  {note}")
    print("\nthe screen at one gate (the schedule's times, made-up weather and names):")
    for name, good, note in gate_report:
        ok &= good
        print(f"  {name:<24}{'ok  ' if good else 'FAIL'}  {note}")

    print("\nthe network map (the picture against the schedule and the sun):")
    for name, good, note in network_report:
        ok &= good
        print(f"  {name:<24}{'ok  ' if good else 'FAIL'}  {note}")

    print("\nthe drawings (measured on the page):")
    for name, good, note in drawings_report:
        ok &= good
        print(f"  {name:<24}{'ok  ' if good else 'FAIL'}  {note}")

    if errs:
        ok = False
        print("\npage errors:", errs[:5])
    reports = [retimed_report, starter_report, help_report, shared_report, links_report, delays_report, storm_report, airport_report, network_report, drawings_report, route_report, logbook_report, start_report]
    on_github([(k, f"expected {want}, got {got.get(k)}") for k, want in EXPECT.items() if got.get(k) != want]
              + [(c, f"must be 0, got {checks.get(c)}") for c in CHECKS if checks.get(c) != 0]
              + [(name, note) for report in reports for name, good, note in report if not good]
              + [("page errors", e) for e in errs[:3]])
    json.dump({"tails":tails,"gates":gates,"metrics":got},
              open(pathlib.Path(__file__).parent/"fingerprint.json","w"), indent=1)
    print("\n" + ("PASS — the split is clean" if ok else "FAIL — do not publish"))
    sys.exit(0 if ok else 1)

if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        on_github([("verify.py stopped", f"{type(e).__name__}: {e}")])
        raise
