/* ----- airline settings -----
   Name, designator and design day. These are the airline's identity rather than
   its network, so they sit beside the wordmark instead of taking a tab.

   The designator is suggested from the name and then left alone. Keeping the
   two permanently in step would produce codes that feel wrong -- Southwest is
   WN, JetBlue B6 -- and would silently overwrite a deliberate choice the next
   time somebody renamed the airline. So the suggestion applies only while the
   code is still the one we guessed. */

let airlineOpen = false;

function codeIsUntouched(){
  return !state.codeSetByUser;
}

function drawAirline(){
  const host = $("#airlinePanel"); if(!host) return;
  // Lives on the Settings tab now, so it is always drawn there; the Done button went with the header panel.
  const code = state.code || BRAND.code;
  host.innerHTML =
      `<div class="row">`
    + `<label>Airline name<input id="alName" maxlength="40" style="min-width:230px"`
    + ` value="${esc(state.brand || BRAND.name)}"></label>`
    + `<label>Code<input id="alCode" maxlength="2" class="code" style="width:64px;text-transform:uppercase"`
    + ` value="${esc(code)}"></label>`
    + `<label>Design day label<input id="alDay" maxlength="24" style="width:170px"`
    + ` value="${esc(state.designDay || BRAND.designDay || "")}"></label>`
    + `<button class="btn sm" id="btnStartOver">Start a different airline</button>`
    + `<span class="dim" style="font-size:12.5px;padding-bottom:6px">`
    + `The code prefixes every flight number. It follows the name until you change it,`
    + ` then it is yours. The design day is a caption: the schedule is one representative `
    + `day and nothing reads the date.</span>`
    + `</div>`
    + liveryPanelHTML();

  $("#alName").addEventListener("input", e=>{
    const n = e.target.value.trim().slice(0,40) || BRAND.name;
    state.brand = n;
    if(codeIsUntouched()){
      state.code = suggestCode(n);
      const f = $("#alCode"); if(f) f.value = state.code;
    }
    applyBrand(); save();
  });
  $("#alCode").addEventListener("input", e=>{
    const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,2);
    e.target.value = v;
    if(!validCode(v)) return;                 // half-typed: wait for the second character
    state.code = v; state.codeSetByUser = true;
    applyLivery();                            // a Code tail mark wears it too
    save(); draw();                           // flight numbers wear it, so redraw
  });
  $("#alDay").addEventListener("input", e=>{
    state.designDay = e.target.value.trim().slice(0,24);
    $("#designday").textContent = state.designDay ? "Design day · "+state.designDay : "";
    save();
  });
  $("#btnStartOver").addEventListener("click", ()=>{
    welcomeOpen = true; drawWelcome(); });
  wireLivery(host);
}

/* ----- livery: colours, paint and tail mark, on the aircraft that wears them ----- */
const MARK_NAME = {band:"Band", stripes:"Stripes", chevron:"Chevron", wave:"Wave", sun:"Sun", bird:"Bird",
  disc:"Disc", star:"Star", code:"Code", logo:"Logo"};
const SCHEME_NAME = {classic:"Cheatline", billboard:"Billboard", sweep:"Sweep", dipped:"Dipped", solid:"All over",
  retro:"Retro stripes", ribbon:"Ribbon", split:"Split", keel:"Keel", fade:"Fade"};
const PART_NAME = {body:"Body", belly:"Underside", tail:"Tail", engines:"Engines", winglets:"Winglets", name:"Airline name"};
const PART_EXTRA = [["White", "#FFFFFF"], ["Silver", "#C3C9CE"], ["Black", "#15181C"]];
let lvPart = "tail";                              // the part whose colour is being picked
let lvWho = "";                                   // the type being painted, or "" for the whole airline

function liveryNote(L){
  const T = liveryTones(L.color), bits = [lvWho ? `Changes here are for the ${lvWho} alone. What you leave alone follows the airline.`
    : "Your colour paints the tail, the airline name, the planes on the map, the flight bars on "
    + "Rotations and the planner's accent. The second is trim."];
  const apart = lvWho ? [] : Object.keys(liveryOf(state).types || {});
  if(apart.length) bits.push(`The ${apart.length > 1 ? `${apart.slice(0, -1).join(", ")} and ${apart[apart.length-1]} keep` : `${apart[0]} keeps`} what you changed on ${apart.length > 1 ? "them" : "it"}.`);
  if(T.darkened && !lvWho) bits.push("The aircraft wear this one as picked. On the page it is darkened a little in light mode so it stays readable on white.");
  if(L.color2 && !(L.parts && L.parts.tail) && lvContrast(lvRgb(L.color), lvRgb(L.color2)) < 1.5) bits.push("The two colours are close, so the tail mark may be hard to see.");
  const clash = lvWho ? "" : liveryClash(T.light);
  if(clash) bits.push(`Your colour is close to the ${clash}, so accents may read as warnings.`);
  return bits.join(" ");
}

/* The aircraft in the picture: the type being painted or, for the whole airline,
   the usual one with the shortest beside it, since paint sits differently on it. */
function lvShown(){
  const one = state.fleet.find(x => x.t === lvWho); if(!one) lvWho = "";
  const f = one || state.fleet.find(x => x.t === "A320") || state.fleet[0], small = f && !one && state.fleet.reduce((a, x) => sideDims(x).L < sideDims(a).L ? x : a, f);
  return small && small !== f ? [f, small] : f ? [f] : [];
}
/* Who the paint below is for: the airline, or one type, each as it looks now. */
function lvWhoHTML(own){
  const long = Math.max(1, ...state.fleet.map(x => sideDims(x).L)), w = x => Math.round(104*sideDims(x).L/long), lead = state.fleet.find(x => x.t === "A320") || state.fleet[0];
  const b = (t, x, opt, name) => `<button class="btn sm lv-w${lvWho === t ? " on" : ""}" data-lvwho="${esc(t)}" aria-pressed="${lvWho === t}">`
    + `${liverySideView(x, w(x), opt)}<span>${name}${own[t] ? `<i>own paint</i>` : ""}</span></button>`;
  return `<div class="lv-whos" role="group" aria-label="What to paint">${b("", lead, {airline: true}, "Whole airline")}${state.fleet.map(x => b(x.t, x, null, esc(x.t))).join("")}</div>`;
}

function liveryPanelHTML(){
  const [f, small] = lvShown(), all = liveryOf(state), L = lvWho ? liveryFor(lvWho) : all, own = all.types || {}, as = lvWho ? null : {airline: true};
  const custom = !LIVERY_PALETTE.some(p => p[1] === L.color);
  const sw = LIVERY_PALETTE.map(([n, c]) =>
    `<button class="lv-sw${L.color === c ? " on" : ""}" data-lvcolor="${c}" style="background:${c}"`
    + ` title="${n}" aria-label="${n}" aria-pressed="${L.color === c}"></button>`).join("");
  const custom2 = L.color2 && !LIVERY_PALETTE.some(p => p[1] === L.color2);
  const sw2 = `<button class="btn sm lv-none${L.color2 ? "" : " on"}" data-lvcolor2="" aria-pressed="${!L.color2}">None</button>`
    + LIVERY_PALETTE.filter(p => p[1] !== L.color).map(([n, c]) =>
    `<button class="lv-sw${L.color2 === c ? " on" : ""}" data-lvcolor2="${c}" style="background:${c}"`
    + ` title="${n}" aria-label="${n} as the second colour" aria-pressed="${L.color2 === c}"></button>`).join("");
  const now = L.scheme || "classic";
  const paints = f ? LIVERY_SCHEMES.map(s =>
    `<button class="btn sm lv-pt${now === s ? " on" : ""}" data-lvscheme="${s}" aria-pressed="${now === s}">`
    + `${liverySideView(f, 104, Object.assign({scheme: s}, as))}<span>${SCHEME_NAME[s]}</span></button>`).join("") : "";
  const marks = LIVERY_MARKS.filter(m => m !== "logo" || L.logo).map(m =>
    `<button class="btn sm lv-mk${L.mark === m ? " on" : ""}" data-lvmark="${m}" aria-pressed="${L.mark === m}">`
    + `${finInline(Object.assign({}, L, {mark: m}), state.code, 26, lvWho)}<span>${MARK_NAME[m]}</span></button>`).join("");
  const P = L.parts || {}, pc = P[lvPart];
  const parts = LIVERY_PARTS.map(k => `<button class="btn sm lv-part${k === lvPart ? " on" : ""}" data-lvpick="${k}" aria-pressed="${k === lvPart}">`
    + (P[k] ? `<i style="background:${P[k]}"></i>` : "") + `${PART_NAME[k]}</button>`).join("");
  const partSw = `<button class="btn sm lv-none${pc ? "" : " on"}" data-lvpartc="" aria-pressed="${!pc}">As the layout</button>`
    + [...PART_EXTRA, ...LIVERY_PALETTE].map(([n, c]) => `<button class="lv-sw${pc === c ? " on" : ""}" data-lvpartc="${c}" style="background:${c}"`
      + ` title="${n}" aria-label="${PART_NAME[lvPart]} in ${n.toLowerCase()}" aria-pressed="${pc === c}"></button>`).join("");
  const pcCustom = pc && ![...PART_EXTRA, ...LIVERY_PALETTE].some(x => x[1] === pc);
  const na = L.nameAt || {s:1}, ma = L.markAt || {s:1}, edge = EDGE_MARKS.includes(L.mark);
  const size = (k, at, hi, off) => `<label class="lv-size">Size<input type="range" min="0.5" max="${hi}" step="0.05" value="${at.s}" data-lvsize="${k}"${off ? " disabled" : ""}></label>`
    + `<button class="btn sm" data-lvback="${k}"${(lvWho ? own[lvWho] || {} : L)[k] ? "" : " disabled"}>Put back</button>`;
  return (f ? lvWhoHTML(own) : "") + `<div class="livery">`
    + `<div class="lv-view">${f ? liverySideView(f, 560, as) : ""}`
    +   (small ? `<div style="max-width:${(100 * sideDims(small).L / sideDims(f).L).toFixed(1)}%">${liverySideView(small, 560, as)}</div>` : "")
    +   `<div class="lv-tools">` + (lvWho ? `<button class="btn sm" id="lvLikeRest"${own[lvWho] ? "" : " disabled"}>Paint it like the rest</button>` : "")
    +   `<button class="btn sm" id="lvSave">Save picture</button><button class="btn sm" id="lvSend" title="A link with the paint of every type in it, and nothing else about your airline">Share this design</button>`
    +   `<span class="dim">Click a part to pick its colour. Drag the name along the body, or the mark around the tail.</span></div></div>`
    + `<div class="lv-ctl">`
    +   `<div class="lv-row"><span class="lv-l">Colour</span><div class="lv-sws">${sw}`
    +     `<label class="lv-custom${custom ? " on" : ""}">Any colour`
    +     `<input type="color" id="lvCustom" value="${L.color.toLowerCase()}"></label></div></div>`
    +   `<div class="lv-row"><span class="lv-l">Second colour</span><div class="lv-sws">${sw2}`
    +     `<label class="lv-custom${custom2 ? " on" : ""}">Any colour`
    +     `<input type="color" id="lvCustom2" value="${(L.color2 || "#FFFFFF").toLowerCase()}"></label></div></div>`
    +   (paints ? `<div class="lv-row"><span class="lv-l">Paint</span><div class="lv-pts">${paints}</div></div>` : "")
    +   `<div class="lv-row"><span class="lv-l">One part</span><div class="lv-partbox"><div class="lv-sws">${parts}</div><div class="lv-sws">${partSw}`
    +     `<label class="lv-custom${pcCustom ? " on" : ""}">Any colour<input type="color" id="lvPartC" value="${(pc || "#FFFFFF").toLowerCase()}"></label></div></div></div>`
    +   `<div class="lv-row"><span class="lv-l">Tail mark</span><div class="lv-mks">${marks}</div></div>`
    +   `<div class="lv-row"><span class="lv-l">Mark</span><div class="lv-sws">${size("markAt", ma, 1.6, edge)}${edge ? `<span class="dim lv-hint">This one runs edge to edge, so it only moves up and down.</span>` : ""}</div></div>`
    +   `<div class="lv-row"><span class="lv-l">Airline name</span><div class="lv-sws">${size("nameAt", na, 2.6)}</div></div>`
    +   (lvWho ? "" : `<div class="lv-row"><span class="lv-l">Logo</span><div class="lv-logo">`
    +     `<button class="btn sm" id="lvUpload">${L.logo ? "Replace logo…" : "Upload a logo…"}</button>`
    +     (L.logo ? `<button class="btn sm" id="lvNoLogo">Remove logo</button>` : "")
    +     `<input type="file" id="lvFile" accept="image/*" hidden>`
    +     `<span class="dim" id="lvLogoMsg">Kept as a small PNG on the tail. It goes with Save to file and Share links.</span>`
    +   `</div></div>`)
    +   `<p class="note" id="lvNote">${esc(liveryNote(L))}</p>`
    + `</div></div>`;
}

/* The aircraft as a picture file. An SVG drawn as an image can see nothing
   outside itself, so it takes along the styles, colours, shapes and typeface it
   uses. Nothing is fetched. */
async function liveryPicture(f, opt){
  const box = document.createElement("div"); box.style.cssText = "position:absolute;left:-9999px"; box.innerHTML = liverySideView(f, 1200, opt); document.body.appendChild(box);
  try {
    const svg = box.firstChild, live = getComputedStyle(svg), sprite = document.querySelector("#liverySprite defs");
    const rules = [], walk = l => { for(const r of l){ if(r.type === 5 && /Barlow Condensed/.test(r.cssText)) rules.push(r.cssText);
      else if(r.selectorText && /\.pl-|\.sideview/.test(r.selectorText)) rules.push(r.cssText); } };
    for(const s of document.styleSheets){ try { walk(s.cssRules); } catch(err){} }          // a browser extension's sheet can refuse to be read
    svg.querySelector("defs").insertAdjacentHTML("beforeend", sprite.innerHTML);
    const need = new Set([...(rules.join() + svg.outerHTML).matchAll(/var\((--[\w-]+)/g)].map(m => m[1]));
    for(const v of need){ const c = live.getPropertyValue(v); if(c) svg.style.setProperty(v, c.trim()); }
    const st = document.createElementNS("http://www.w3.org/2000/svg", "style"); st.textContent = rules.join("\n"); svg.prepend(st);
    const [, , vw, vh] = svg.getAttribute("viewBox").split(" ").map(Number), W = 2400, pad = 120, w = W - pad*2, h = Math.round(w*vh/vw);
    svg.setAttribute("xmlns", "http://www.w3.org/2000/svg"); svg.setAttribute("width", w); svg.setAttribute("height", h);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], {type: "image/svg+xml"}));
    try {
      const img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error("the drawing did not load")); img.src = url; });
      await new Promise(ok => setTimeout(ok, 120));                    // the typeface inside it settles just after it loads
      const c = document.createElement("canvas"); c.width = W; c.height = h + pad*2;
      const x = c.getContext("2d"), g = x.createLinearGradient(0, 0, 0, c.height); g.addColorStop(0, "#DCE6EE"); g.addColorStop(0.72, "#F4F7F9"); g.addColorStop(1, "#E3E8EC");
      x.fillStyle = g; x.fillRect(0, 0, W, c.height); x.drawImage(img, pad, pad, w, h);
      return await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error("no picture")), "image/png"));
    } finally { URL.revokeObjectURL(url); }
  } finally { box.remove(); }
}

/* A livery change is an edit: saved, and one step on Undo. setLivery() is for the
   airline's, setPaint() for whichever is being painted. */
function keepLivery(L, label){
  state.livery = L;
  applyLivery(); save();
  if(typeof pushUndo === "function"){ pushUndo(label); markCommitted(); }
}
const setLivery = (patch, label) => keepLivery(liveryWith("", patch), label);
const setPaint = (patch, label) => keepLivery(liveryWith(lvWho, patch), lvWho ? `${lvWho} ${label}` : label);

/* A change still under way: the aircraft are redrawn, the controls left alone. */
function tryPaint(host, patch){
  state.livery = liveryWith(lvWho, patch); applyLivery();
  const v = host.querySelectorAll(".lv-view .sideview");
  lvShown().forEach((x, i) => { if(v[i]){ const d = document.createElement("div"); d.innerHTML = liverySideView(x, 560, lvWho ? null : {airline: true}); v[i].replaceWith(d.firstChild); } });
}
/* Drag the name or the tail mark on the aircraft. What moves is a fraction of
   the room it has, read off the drawing, so it lands somewhere that fits on
   every type. A press that goes nowhere picks the part instead. */
function wireLiveryDrag(host){
  const box = host.querySelector(".lv-view"); if(!box) return;
  box.addEventListener("pointerdown", e => {
    const el = e.target.closest && e.target.closest("[data-part]"); if(!el || e.button > 0) return;
    const k = el.dataset.part, svg = el.ownerSVGElement, m = svg.getScreenCTM(), L = liveryFor(lvWho), x0 = e.clientX, y0 = e.clientY;
    const key = k === "name" ? "nameAt" : k === "tail" && el.tagName === "use" ? "markAt" : "";
    const now = L[key] || (k === "name" ? {x: 0, y: +el.dataset.y, s: 1} : {x: 0, y: 0, s: 1}); let went = false, last = null;
    const hold = (v, lo) => +Math.max(lo, Math.min(1, v)).toFixed(3);
    const move = v => {
      const dx = (v.clientX - x0)/m.a, dy = (v.clientY - y0)/m.d;
      if(!key || !went && Math.hypot(v.clientX - x0, v.clientY - y0) < 4) return;
      went = true; const d = el.dataset, u = +d.unit || 1;
      const at = k === "name" ? {x: hold(now.x + (+d.free > 1 ? dx/d.free : 0), 0), y: hold(now.y + dy/Math.max(1, d.drop), 0), s: now.s}
        : {x: hold(now.x + dx/u/5, -1), y: hold(now.y + dy/u/8, -1), s: now.s};
      last = at; tryPaint(host, {[key]: at});
    };
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
      if(went) setPaint({[key]: last}, k === "name" ? "name position" : "mark position"); else lvPart = k;
      drawAirline(); };
    e.preventDefault(); addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  });
}

function wireLivery(host){
  wireLiveryDrag(host);
  host.querySelectorAll("[data-lvwho]").forEach(b => b.addEventListener("click", () => { const at = b.parentNode.scrollLeft; lvWho = b.dataset.lvwho; drawAirline();
    const on = host.querySelector(".lv-w.on"); if(on){ on.parentNode.scrollLeft = at; on.focus({preventScroll: true}); } }));
  const like = $("#lvLikeRest"); if(like) like.addEventListener("click", () => { setPaint(null, "paint"); drawAirline(); });
  const send = $("#lvSend"); if(send) send.addEventListener("click", sendDesign);
  host.querySelectorAll("[data-lvpick]").forEach(b => b.addEventListener("click", () => { lvPart = b.dataset.lvpick; drawAirline(); }));
  const setPart = (c, done) => { const p = {parts: {[lvPart]: c ? c.toUpperCase() : null}};
    if(done){ setPaint(p, `${PART_NAME[lvPart].toLowerCase()} colour`); drawAirline(); } else tryPaint(host, p); };
  host.querySelectorAll("[data-lvpartc]").forEach(b => b.addEventListener("click", () => setPart(b.dataset.lvpartc, true)));
  const pc = $("#lvPartC");
  if(pc){ pc.addEventListener("input", e => setPart(e.target.value, false)); pc.addEventListener("change", e => setPart(e.target.value, true)); }
  host.querySelectorAll("[data-lvsize]").forEach(r => {
    const k = r.dataset.lvsize, name = k === "nameAt", put = () => { const t = host.querySelector(".lv-view [data-part=name]");
      return Object.assign({x: 0, y: name && t ? +t.dataset.y : 0}, liveryFor(lvWho)[k], {s: +r.value}); };
    r.addEventListener("input", () => tryPaint(host, {[k]: put()}));
    r.addEventListener("change", () => { setPaint({[k]: put()}, name ? "name size" : "mark size"); drawAirline(); }); });
  host.querySelectorAll("[data-lvback]").forEach(b => b.addEventListener("click", () => {
    setPaint({[b.dataset.lvback]: undefined}, b.dataset.lvback === "nameAt" ? "name position" : "mark position"); drawAirline(); }));
  const sv = $("#lvSave"); if(sv) sv.addEventListener("click", async () => {
    const f = lvShown()[0];
    try { saveBlob(await liveryPicture(f, lvWho ? null : {airline: true}), `${state.brand || "airline"} ${f.t} livery`, "png"); }
    catch(err){ console.error(err); toast("This browser couldn't make the picture"); } });
  host.querySelectorAll("[data-lvcolor]").forEach(b => b.addEventListener("click", () => {
    setPaint({color: b.dataset.lvcolor}, "livery colour"); drawAirline(); }));
  host.querySelectorAll("[data-lvcolor2]").forEach(b => b.addEventListener("click", () => {
    setPaint({color2: b.dataset.lvcolor2 || null}, "second colour"); drawAirline(); }));
  host.querySelectorAll("[data-lvscheme]").forEach(b => b.addEventListener("click", () => {
    setPaint({scheme: b.dataset.lvscheme}, "paint"); drawAirline(); }));
  const cu2 = $("#lvCustom2");
  if(cu2) cu2.addEventListener("change", e => { setPaint({color2: e.target.value.toUpperCase()}, "second colour"); drawAirline(); });
  host.querySelectorAll("[data-lvmark]").forEach(b => b.addEventListener("click", () => {
    setPaint({mark: b.dataset.lvmark}, "tail mark"); drawAirline(); }));
  const cu = $("#lvCustom");
  if(cu){
    // Dragging the picker repaints at once; letting go makes it an edit.
    cu.addEventListener("input", e => {
      tryPaint(host, {color: e.target.value.toUpperCase()});
      const n = $("#lvNote"); if(n) n.textContent = liveryNote(liveryFor(lvWho));
    });
    cu.addEventListener("change", e => { setPaint({color: e.target.value.toUpperCase()}, "livery colour"); drawAirline(); });
  }
  const up = $("#lvUpload"), file = $("#lvFile");
  if(up && file){
    up.addEventListener("click", () => file.click());
    file.addEventListener("change", async e => {
      const f = e.target.files && e.target.files[0]; e.target.value = "";
      if(!f) return;
      try { const logo = await liveryLogoFrom(f); setLivery({logo, mark: "logo"}, "logo"); drawAirline(); toast("Logo on the tail"); }
      catch(err){ const m = $("#lvLogoMsg"); if(m) m.textContent = err.message || String(err); }
    });
  }
  const nl = $("#lvNoLogo");
  if(nl) nl.addEventListener("click", () => {
    const L = liveryOf(state);
    setLivery({logo: undefined, mark: L.mark === "logo" ? "band" : L.mark}, "logo"); drawAirline(); });
}
