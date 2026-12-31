/* ----- the cabin view -----
   The 3D cabin under the seatmap, and the choice of seats beside it. cabin3d.js
   does the drawing; this decides where you stand, what the light is and when to
   draw. It draws only while the picture is on the screen and not yet finished.

   Where you stand, which way you look and what is outside are how you look at an
   aircraft, not part of the airline, so they are not saved. The seats, their
   screens, their colour and the cabin lighting are part of it, and are. */

let cvAt = {cabin:"", seat:"", fwd:false, light:"day", yaw:0, tilt:0};     // where you are
let cvRun = {V:null, T:null, sig:"", thumbs:new Map(), raf:0, seen:false, slow:false, k:2, still:0, move:2, save:false, moving:0, watch:null, sent:null};
/* The picture is drawn at the screen's own size, pixel for pixel, and a machine
   that can't keep up is given less: smaller while it moves, and smaller at rest
   only if one pass alone holds the page up. Both go back up as soon as there is
   time to spare. Until December 2026 the sixth slow moment since the page was
   opened, whatever caused it, left the picture 480 pixels wide for good. */
const CV_STILL = [1, 0.75, 0.55], CV_MOVE = [1, 0.8, 0.62, 0.5], CV_WIDEST = 2560;

const CV_CLOTHS = [["Slate", CABIN_CLOTH], ["Charcoal", "#3B3F45"], ["Navy", "#1E3357"], ["Teal", "#1D5C60"], ["Forest", "#2E4A3A"],
  ["Oxblood", "#5E2A30"], ["Stone", "#8B8F94"], ["Sand", "#B8A68C"]];

/* What the sitter gets, in words: inches ahead of the seat, or the bed. */
function cvRoom(g, c, pitch){
  return seatKindOf(g, c) === "lieflat" ? "74 in bed" : `${Math.round(pitch - seatBackOf(g, c))} in legroom`;
}
const cvThumbKey = (st, g) => { const L = liveryOf(state); return [st.id, +((st.cabin === "Y" ? st.id : seatStyleOf(g, "Y").id) === "slim"), +hasScreens(g, st.cabin), L.cabin || "", L.color].join("|"); };

/* The seat designs for each cabin this aircraft has. */
function cvSeats(L, f){
  const g = f.geom || {}, lv = liveryOf(state), cloth = lv.cabin || CABIN_CLOTH;
  const card = (st, c) => {
    const on = seatStyleOf(g, c).id === st.id, key = cvThumbKey(st, g), pic = cvRun.thumbs.get(key);
    const pitch = on || st.kind === seatKindOf(g, c) ? L.pitch[c] : defaultPitchFor(st.kind, c);
    const back = st.id === "legroom" ? seatStyleOf(g, "Y").back : st.back;
    const room = st.kind === "lieflat" ? "74 in bed" : `${Math.round(pitch - back)} in legroom`;
    return `<button class="cv-seat${on ? " on" : ""}" data-cvstyle="${c}:${st.id}" aria-pressed="${on}">`
      + `<span class="cv-pic" data-cvthumb="${esc(key)}">${pic ? `<img src="${pic}" alt="">` : ""}</span>`
      + `<b>${esc(st.name)}</b><span class="cv-spec">${smSplit(abreastFor(st.kind, g.abreast && g.abreast.Y)).join("-")} · ${st.wide} in wide · ${room}</span>`
      + `<span class="cv-say">${esc(st.note)}</span></button>`; };
  const group = c => `<div class="cv-group"><div class="cv-head"><b>${esc(CABIN_NAME[c])}</b>`
    + `<label><input type="checkbox" data-cvscreen="${c}"${hasScreens(g, c) ? " checked" : ""}> Seat-back screens</label></div>`
    + `<div class="cv-cards">${SEAT_STYLES.filter(s => s.cabin === c).map(s => card(s, c)).join("")}</div></div>`;
  const has = CABINS.filter(c => L.cabins.some(x => x.c === c && x.rows));
  const custom = !CV_CLOTHS.some(x => x[1] === cloth);
  return `<div class="cv-groups">${has.map(group).join("")}</div>`
    + `<div class="lv-row cv-cloth"><span class="lv-l">Seat colour</span><div class="lv-sws">`
    +   CV_CLOTHS.map(([n, c]) => `<button class="lv-sw${cloth === c ? " on" : ""}" data-cvcloth="${c}" style="background:${c}" title="${n}" aria-label="${n} seats" aria-pressed="${cloth === c}"></button>`).join("")
    +   `<label class="lv-custom${custom ? " on" : ""}">Any colour<input type="color" data-cvclothany="1" value="${cloth.toLowerCase()}"></label></div></div>`
    + `<p class="note">Only the kind of seat changes what people pay. Seat colour and lighting are the whole airline's.</p>`;
}

/* The lighting scenes, and the two strips and the brightness of the one that is
   on. The scenes are in livery.js, since they are saved with the livery. */
function cvLights(){
  const lv = liveryOf(state), on = cabinLight(lv), mine = lv.lights && lv.lights[on.id];
  const chip = x => { const s = cabinLight(lv, x.id), yes = s.id === on.id;
    return `<button class="btn sm cv-mood${yes ? " on" : ""}" data-cvmood="${s.id}" aria-pressed="${yes}"><i style="background:linear-gradient(${s.ceil} 45%, ${s.wall} 55%)"></i>${s.name}</button>`; };
  const pick = (k, label) => `<label class="lv-custom">${label}<input type="color" data-cvlit="${k}" value="${on[k].toLowerCase()}"></label>`;
  return `<div class="cv-lights"><div class="lv-row"><span class="lv-l">Cabin lighting</span><span class="cv-set">${CABIN_LIGHTS.map(chip).join("")}</span></div>`
    + `<div class="lv-row"><span class="lv-l">${on.name}</span>${pick("ceil", "Ceiling")}${pick("wall", "Above the windows")}`
    +   `<label class="lv-custom">Brightness<input type="range" min="10" max="120" step="5" value="${on.level}" data-cvlit="level"><output>${on.level}%</output></label>`
    +   `<button class="btn sm" data-cvlitback="1"${mine ? "" : " hidden"}>Undo my changes to ${on.name}</button></div></div>`;
}
/* One light, moved. An empty patch puts the scene back as it came. */
function cvLitPatch(patch){
  const lv = liveryOf(state), id = cabinLight(lv).id, all = Object.assign({}, lv.lights);
  if(patch) all[id] = Object.assign({}, all[id], patch); else delete all[id];
  return {lights: Object.keys(all).length ? all : undefined};
}
const cvLitValue = t => ({[t.dataset.cvlit]: t.dataset.cvlit === "level" ? +t.value : t.value.toUpperCase()});

/* Put the view in the panel. Called each time the panel is redrawn. */
function drawCabinView(f, L){
  const host = $("#cvHost"); if(!host) return;
  const cabins = CABINS.filter(c => L.cabins.some(x => x.c === c && x.rows));
  if(!cabins.includes(cvAt.cabin)) Object.assign(cvAt, {cabin: cabins[0] || "", seat: "", yaw: 0, tilt: 0});
  const btn = (k, v, on, label) => `<button class="btn sm${on ? " on" : ""}" data-cv="${k}" data-v="${v}" aria-pressed="${on}">${label}</button>`;
  host.innerHTML = `<div class="pad cv">`
    + `<div class="cv-stage" tabindex="0" role="img" aria-label="Inside the ${esc(f.t)}. Arrow keys look around."><p class="cv-note"></p><span class="cv-cap"></span></div>`
    + `<div class="cv-bar"><span class="cv-set">${cabins.map(c => btn("cabin", c, c === cvAt.cabin && !cvAt.seat, esc(CABIN_NAME[c]))).join("")}</span>`
    +   `<span class="cv-set">${btn("fwd", 0, !cvAt.fwd && !cvAt.seat, "Facing the seats")}${btn("fwd", 1, cvAt.fwd && !cvAt.seat, "From behind")}</span>`
    +   `<span class="cv-set">${btn("light", "day", cvAt.light === "day", "Day outside")}${btn("light", "evening", cvAt.light === "evening", "Dusk outside")}${btn("light", "night", cvAt.light === "night", "Night outside")}</span>`
    +   `<button class="btn sm" data-cv="save">Save picture</button></div>`
    + `<div class="cv-lit">${cvLights()}</div>` + cvSeats(L, f) + `</div>`;
  if(!cabins.length){ host.querySelector(".cv-stage").hidden = host.querySelector(".cv-bar").hidden = true; return; }
  cvRun.f = f; cvRun.L = L;
  const stage = host.querySelector(".cv-stage");
  if(CV && CV.ok) stage.prepend(CV.canvas);
  cvCaption();
  if(cvRun.watch) cvRun.watch.disconnect();
  cvRun.watch = new IntersectionObserver(es => { cvRun.seen = es[es.length-1].isIntersecting; if(cvRun.seen) cvWake(); }, {rootMargin:"120px"});
  cvRun.watch.observe(host.querySelector(".cv"));
  cvLookAround(stage);
}
function cvCaption(){
  const el = $("#cvHost .cv-cap"), f = cvRun.f, L = cvRun.L; if(!el || !f) return;
  const row = cvAt.seat && L.rows.find(r => Array.from({length:r.seats}, (_, i) => r.num + smLetter(r.abreast, i)).includes(cvAt.seat));
  if(cvAt.seat && !row) cvAt.seat = "";
  if(row){
    const i = Array.from({length:row.abreast}, (_, k) => smLetter(row.abreast, k)).indexOf(cvAt.seat.replace(/\d+/, ""));
    el.textContent = `Seat ${cvAt.seat}, ${CABIN_NAME[row.c].toLowerCase()} ${smPlace(row.abreast, i)}, ${cvRoom(f.geom, row.c, row.pitch)}`;
  } else el.textContent = `${f.t}, ${CABIN_NAME[cvAt.cabin].toLowerCase()}. Drag to look around.`;
  document.querySelectorAll("#seatmapPanel .sm-seat.on").forEach(s => s.classList.remove("on"));
  const s = cvAt.seat && document.querySelector(`#seatmapPanel [data-seat="${cvAt.seat}"]`); if(s) s.classList.add("on");
}

/* Aim the camera, and send the scene if anything in it has changed. */
function cvAim(small){
  const {f, L} = cvRun, lv = liveryOf(state), stage = $("#cvHost .cv-stage"); if(!stage || !f) return false;
  const box = stage.parentNode;                          // .flat: no pictures, so no empty frames or camera buttons
  if(!cvReady()){
    stage.classList.add("off"); box.classList.add("flat");
    stage.querySelector(".cv-note").textContent = "This browser can't draw the cabin in 3D. Turning on graphics (hardware) acceleration in its settings usually fixes it. Everything else here works without it.";
    return false;
  }
  if(CV.canvas.parentNode !== stage) stage.prepend(CV.canvas);
  // Drawn without a graphics card, each pass holds the page up for a moment, so
  // on such a machine the picture waits to be asked for.
  if(CV.soft && !cvRun.asked){
    stage.classList.add("wait"); box.classList.add("flat");
    stage.querySelector(".cv-note").innerHTML = `This browser has no graphics acceleration, so the cabin takes a few seconds to draw and the page will be slow meanwhile. <button class="btn sm" data-cv="draw">Draw the cabin</button>`;
    return false;
  }
  stage.classList.remove("wait"); box.classList.remove("flat");
  if(!cvRun.timed) cvTime();
  const box1 = stage.getBoundingClientRect(), full = Math.min(box1.width*Math.min(devicePixelRatio || 1, 2), cvRun.slow ? 480 : CV_WIDEST);
  const w = Math.round(full*(small ? CV_MOVE[cvRun.move] : CV_STILL[cvRun.still])), h = Math.round(w*box1.height/Math.max(1, box1.width));
  if(w < 40 || h < 20) return false;
  const tips = topPaint(dimsOf(f.t), f.t).tips;            // the winglet outside is the type's
  const what = JSON.stringify([f.t, f.F, f.PE, f.Y, f.geom]), look = JSON.stringify([what, tips, lv.color, lv.color2, lv.cabin, lv.light, lv.lights, state.brand, cvAt, w, h, small]);
  if(cvRun.sig === look) return true;
  cvRun.sig = look;
  if(cvRun.what !== what){ cvRun.what = what; cvRun.scene = cvScene(f, L); }
  const cam = cvStand(cvRun.scene, cvAt);
  if(cvRun.V && (cvRun.V.w !== w || cvRun.V.h !== h)){ cvDrop(cvRun.V); cvRun.V = null; }
  cvRun.V = cvRun.V || cvView(w, h);
  cvSheet(); cvLook(cvRun.V, cvRun.scene, cam, cvLit(cvAt.light, cabinLight(lv)), cvColours(lv), tips, cvRun.slow, small && !cvRun.slow); cvForget([cvRun.V, cvRun.T]);
  return true;
}
/* Time one small pass before drawing a big picture. A machine with no graphics
   card can take a second over a full-size one, and the page would freeze. */
function cvTime(){
  const f = cvRun.f, T = cvView(320, 180), scene = cvScene(f, cvRun.L), gl = CV.gl, wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.HALF_FLOAT, new Uint16Array(4));
  cvRun.timed = true; cvSheet();
  cvLook(T, scene, cvStand(scene, cvAt), cvLit("day", CABIN_LIGHTS[0]), cvColours(liveryOf(state)), "#888888");
  cvPass(T); wait();                                    // the first includes setting up
  let best = 1e9; for(let i = 0; i < 3 && best > 60; i++){ const t = performance.now(); cvPass(T); wait(); best = Math.min(best, performance.now() - t); }
  cvRun.slow = CV.soft || best > 60; cvDrop(T);            // the best of three, as the page is busy when it opens
}
/* The pictures on the screens and signs, redrawn only when they would differ. */
function cvSheet(){
  const lv = liveryOf(state), f = cvRun.f, ink = lvContrast(lvRgb(lv.color), [255, 255, 255]) >= 3 ? "#FFFFFF" : "#1A1206";
  let leg = null; for(const x of M.flights) if(x.t === f.t && (!leg || x.nm > leg.nm)) leg = x;
  const o = {name: String(state.brand || BRAND.name || "").trim(), paint: lv.color, ink, bright: liveryTones(lv.color).dark, lettering: liveryTones(lv.color).light,
    from: leg ? leg.o : STA[0] || "", to: leg ? leg.d : STA[1] || "", line: leg ? `${fmt(leg.nm)} nm` : ""};
  const face = document.fonts && document.fonts.check ? document.fonts.check("700 40px 'Barlow Condensed'") : true, sig = JSON.stringify([o, face]);
  if(!face) document.fonts.load("700 40px 'Barlow Condensed'").then(() => { cvRun.sig = ""; cvWake(); }).catch(() => {});
  if(CV.sheetSig !== sig){ CV.sheetSig = sig; cvPictures(o); }
}

function cvWake(){ if(!cvRun.raf) cvRun.raf = requestAnimationFrame(cvFrame); }
/* Sending a pass is quick however long it takes to draw, so the card is asked
   whether it has drawn the last ones before it is sent any more. Without this
   20 seconds of drawing could be queued behind a picture that said it was
   finished, and leaving or reloading the page waited for all of it. How long it
   took is also how we know what this machine can manage. */
function cvSent(what, n){ if(!CV) return; const gl = CV.gl; cvRun.sent = {sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), at: performance.now(), what, n}; gl.flush(); }
function cvBusy(){
  const S = cvRun.sent; if(!S || !CV) return false; const gl = CV.gl;
  if(gl.getSyncParameter(S.sync, gl.SYNC_STATUS) === gl.UNSIGNALED) return true;
  gl.deleteSync(S.sync); cvRun.sent = null; if(!document.hidden) cvPace(S, performance.now() - S.at); return false;
}
/* What the last batch took decides the next: how many passes at once, and how
   big a picture. The gap between "too slow" and "time to spare" is wider than
   one step in size, so it settles instead of going up and down. */
function cvPace(S, ms){
  if(cvRun.slow || S.what === "seat") return;
  const step = (k, list, slow, spare) => { cvRun[k] = Math.max(0, Math.min(list.length - 1, cvRun[k] + (ms > slow ? 1 : ms < spare ? -1 : 0))); };
  if(S.what === "move") return step("move", CV_MOVE, 52, 21);
  cvRun.k = ms > 45 ? Math.max(1, Math.floor(S.n*32/ms)) : ms < 24 ? Math.min(8, cvRun.k + 1) : cvRun.k;
  if(S.n === 1 && cvRun.V && cvRun.V.n < 12) step("still", CV_STILL, 170, 40);
}
/* One frame's work: a few more passes on the picture, then the small ones. */
function cvFrame(){
  cvRun.raf = 0;
  const stage = $("#cvHost .cv-stage"); if(!stage || !cvRun.seen || !stage.offsetParent || document.hidden) return;
  if(cvBusy()) return cvWake();
  const moving = performance.now() - cvRun.moving < 160;
  if(!cvAim(moving) || !CV) return;
  const V = cvRun.V, full = cvRun.slow ? 16 : CV_PASSES;
  if(V.n < full){
    // One round of the light's directions is the least that looks right. While you
    // look about it goes together; at rest the last picture stays up until then.
    const k = Math.min(full - V.n, cvRun.slow ? V.n ? cvRun.k : 4 : moving && !V.n ? V.order.length : cvRun.k);
    for(let i = 0; i < k; i++) cvPass(V);
    if(V.n >= V.order.length) cvShow(V);
    cvSent(moving ? "move" : "still", k);
  } else if(!stage.classList.contains("ready")) cvShow(V);       // the panel was redrawn round a finished picture
  if(V.n >= V.order.length) stage.classList.add("ready");
  if(V.n >= full && !moving && cvRun.save){ cvRun.save = false; cvShow(V); cvSave(); }
  if(V.n < full || moving || cvThumbs()) cvWake();
}
/* Draw the next seat picture that is missing, eight passes at a time so the page
   keeps moving. True when there was one. */
function cvThumbs(){
  const want = [...document.querySelectorAll("#cvHost [data-cvthumb]")].filter(e => !cvRun.thumbs.has(e.dataset.cvthumb));
  const drop = () => { cvDrop(cvRun.T); cvRun.T = null; cvForget([cvRun.V]); };
  if(!want.length){ if(cvRun.T) drop(); return false; }
  const key = want[0].dataset.cvthumb, [id, slim, scr] = key.split("|"), lv = liveryOf(state), full = cvRun.slow ? 8 : 32;
  if(cvRun.T && cvRun.T.key !== key) drop();
  if(!cvRun.T){ const z = cvStudio(seatStyleById(id), +slim, +scr); cvRun.T = cvView(312, 216); cvRun.T.key = key; cvLook(cvRun.T, z.scene, z.cam, "studio", cvColours(lv), lv.color); }
  const T = cvRun.T; for(let i = 0; i < 8; i++) cvPass(T);
  if(T.n < full){ cvSent("seat", 8); return true; }
  const url = cvShow(T, true); drop();
  if(cvRun.thumbs.size > 60) cvRun.thumbs.clear();
  cvRun.thumbs.set(key, url);
  for(const e of want) if(e.dataset.cvthumb === key) e.innerHTML = `<img src="${url}" alt="">`;
  return true;
}
/* The card was taken away, by the browser or a sleeping laptop. Start afresh. */
function cvLost(){ Object.assign(cvRun, {V:null, T:null, sig:"", what:"", raf:0, sent:null}); setTimeout(cvWake, 400); }

function cvSave(){
  const f = cvRun.f, name = `${String(state.brand || "airline").trim()} ${f.t} ${cvAt.seat || CABIN_NAME[cvAt.cabin]}`;
  CV.canvas.toBlob(b => { if(b) saveBlob(b, name, "png"); }, "image/png");
}

/* Look around: drag, or the arrow keys. */
function cvLookAround(stage){
  let at = null;
  const turn = (dx, dy) => { cvAt.yaw = Math.max(-2.6, Math.min(2.6, cvAt.yaw + dx)); cvAt.tilt = Math.max(-0.75, Math.min(0.6, cvAt.tilt + dy)); cvRun.moving = performance.now(); cvWake(); };
  stage.addEventListener("pointerdown", e => { if(e.button > 0 || e.target.closest("button")) return;       // the capture below would swallow the click
    at = [e.clientX, e.clientY]; try{ stage.setPointerCapture(e.pointerId); }catch(err){} });
  stage.addEventListener("pointermove", e => { if(!at) return; const k = 1.5/Math.max(300, stage.clientWidth);
    turn((e.clientX - at[0])*k, (e.clientY - at[1])*k); at = [e.clientX, e.clientY]; });
  for(const ev of ["pointerup", "pointercancel"]) stage.addEventListener(ev, () => { at = null; });
  stage.addEventListener("keydown", e => { const d = {ArrowLeft:[.08,0], ArrowRight:[-.08,0], ArrowUp:[0,.06], ArrowDown:[0,-.06]}[e.key]; if(d){ e.preventDefault(); turn(d[0], d[1]); } });
}

/* Clicks and changes in this part of the panel. */
function cvEvent(t){
  const d = t.dataset || {}, f = smFleet();
  if(d.cv){
    if(d.cv === "save"){ cvRun.save = cvRun.asked = true; cvWake(); return true; }
    if(d.cv === "draw"){ cvRun.asked = true; cvWake(); return true; }
    if(d.cv === "light") cvAt.light = d.v;
    else Object.assign(cvAt, {seat:"", yaw:0, tilt:0}, d.cv === "cabin" ? {cabin: d.v} : {fwd: d.v === "1"});
    cvPick(); return true;
  }
  if(!f) return false;
  if(d.cvstyle){
    const [c, id] = d.cvstyle.split(":"), st = seatStyleById(id); if(!st) return true;
    const was = seatKindOf(f.geom, c);
    if(seatStyleOf(f.geom, c).id === id) return true;
    f.geom.style = Object.assign({}, f.geom.style, {[c]: id}); cvAt.cabin = c; cvAt.seat = "";
    if(was === st.kind){ smLook(`${f.t} seats`); return true; }
    f.geom.seat = Object.assign({}, f.geom.seat, {[c]: st.kind});
    f.geom.pitch = Object.assign({}, f.geom.pitch, {[c]: defaultPitchFor(st.kind, c)});
    rebuild(`${f.t} seats`); return true;
  }
  if(d.cvscreen){
    const s = Object.assign({}, f.geom.screens); if(t.checked) delete s[d.cvscreen]; else s[d.cvscreen] = 0;
    f.geom.screens = s; smLook(`${f.t} screens`); return true;
  }
  if(d.cvmood){
    const x = CABIN_LIGHTS.find(s => s.id === d.cvmood); if(!x) return true;
    cvAt.light = x.out; setLivery({light: x.id === CABIN_LIGHTS[0].id ? undefined : x.id}, "cabin lighting"); cvLitShow(); cvPick(); return true;
  }
  if(d.cvlitback){ setLivery(cvLitPatch(null), "cabin lighting"); cvLitShow(); cvWake(); return true; }
  if(d.cvlit){                                           // still choosing: show it
    state.livery = Object.assign({}, liveryOf(state), cvLitPatch(cvLitValue(t))); if(t.nextElementSibling) t.nextElementSibling.textContent = `${t.value}%`; cvWake(); return true; }
  if(d.cvcloth){ setLivery({cabin: d.cvcloth}, "seat colour"); drawSeatmap(); return true; }
  if(d.cvclothany){ state.livery = Object.assign({}, liveryOf(state), {cabin: t.value.toUpperCase()}); cvWake(); return true; }   // still choosing: show it
  return false;
}
/* The lighting controls again, for the scene that is on now. The picture and the
   rest of the panel stay as they are. */
function cvLitShow(){ const el = $("#cvHost .cv-lit"); if(!el) return; const was = document.activeElement, k = was && el.contains(was) ? Object.entries(was.dataset)[0] : null;
  el.innerHTML = cvLights(); if(k){ const to = [...el.querySelectorAll("button, input")].find(b => b.dataset[k[0]] === k[1]); if(to && !to.hidden) to.focus(); } }
/* Show which buttons are down without rebuilding the panel round the picture. */
function cvPick(){
  document.querySelectorAll("#cvHost [data-cv]").forEach(b => { const k = b.dataset.cv, v = b.dataset.v; if(k === "save" || k === "draw") return;
    const on = k === "light" ? cvAt.light === v : !cvAt.seat && (k === "cabin" ? cvAt.cabin === v : cvAt.fwd === (v === "1"));
    b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
  cvCaption(); cvWake();
}
/* A click on a seat in the seatmap sits you in it. */
(function(){
  const host = $("#seatmapPanel"); if(!host) return;
  host.addEventListener("change", e => { const t = e.target;
    if(t.dataset && t.dataset.cvlit){ setLivery(cvLitPatch(cvLitValue(t)), {ceil:"ceiling light", wall:"light above the windows", level:"cabin brightness"}[t.dataset.cvlit]); cvLitShow(); }
    if(t.dataset && t.dataset.cvclothany){ setLivery({cabin: t.value.toUpperCase()}, "seat colour"); drawSeatmap(); } });
  host.addEventListener("click", e => {
    const s = e.target.closest && e.target.closest("[data-seat]"), stage = $("#cvHost .cv-stage"); if(!s || !stage) return;
    const row = cvRun.L.rows.find(r => r.num === parseInt(s.dataset.seat, 10));
    Object.assign(cvAt, {seat: s.dataset.seat, yaw:0, tilt:0}, row ? {cabin: row.c} : {}); cvPick();
    const r = stage.getBoundingClientRect(); if(r.bottom > innerHeight || r.top < 0) stage.scrollIntoView({behavior:"smooth", block:"nearest"});
  });
})();
