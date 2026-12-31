/* ----- sharing a design -----
   Share puts the whole airline in a link. This one carries the paint and nothing
   else: the airline's livery, whatever single types do differently, and the logo.
   Names, routes and cabins stay where they are.

     #paint=z<gzipped JSON>        the same packing as a shared airline, share.js

   Opening one changes nothing by itself. The visitor sees their own aircraft in
   it first, and either puts it on or does not. Until they say, the link stays in
   the address, so a reload asks again. It is somebody else's data, so it goes
   through liveryOf() like any other livery. */

const DESIGN_PREFIX = "#paint=";
const DESIGN_KEYS = ["color", "color2", "scheme", "mark", "parts", "nameAt", "markAt", "logo", "types"];
let designOffer = null;                         // the design that came in the link, as it was sent

const designOf = L => Object.fromEntries(DESIGN_KEYS.filter(k => L[k] !== undefined).map(k => [k, L[k]]));
/* What was sent, as this airline would wear it: only types it has. */
const designHere = raw => designOf(liveryOf({livery: raw, fleet: state.fleet}));

async function designLink(){ return shareBase() + DESIGN_PREFIX + await packLink(JSON.stringify(designOf(liveryOf(state)))); }
async function sendDesign(){
  const url = await designLink();
  try{ await navigator.clipboard.writeText(url); toast("Link copied. It has the paint in it, and nothing else about your airline"); }
  catch(e){ prompt("Copy this link to share the design:", url); }
}

/* undefined when the address holds no design, null when it cannot be read. */
async function designFromHash(){
  const h = location.hash || ""; if(!h.startsWith(DESIGN_PREFIX)) return undefined;
  try{ const d = JSON.parse(await unpackLink(h.slice(DESIGN_PREFIX.length))); return d && typeof d === "object" && lvIsHex(d.color) ? d : null; }
  catch(e){ return null; }
}
function offerDesign(raw){
  if(JSON.stringify(designHere(raw)) === JSON.stringify(designOf(liveryOf(state)))){ clearLink(); designOffer = null; drawDesignOffer(); toast("Your aircraft already wear that design"); return; }
  designOffer = raw; drawDesignOffer();
}
/* Your aircraft in it, above whatever tab is open. Drawn with every tab, since
   the airline may change while it waits: a first visit picks one first. */
function drawDesignOffer(){
  const host = $("#designOffer"); if(!host) return;
  host.hidden = !designOffer || welcomeOpen; if(host.hidden){ host.innerHTML = ""; return; }
  const d = designHere(designOffer), lead = state.fleet.find(f => f.t === "A320" && !(d.types || {})[f.t]) || state.fleet.find(f => !(d.types || {})[f.t]), apart = state.fleet.filter(f => (d.types || {})[f.t]);
  const show = [...(lead ? [lead] : []), ...apart].slice(0, 4), long = Math.max(...show.map(f => sideDims(f).L)), name = esc(state.brand || "your airline");
  host.innerHTML = `<div class="pad dz"><div class="dz-say"><b>Somebody sent you a paint design.</b> <span>Here it is on ${name}. Your routes, seats and cabin lighting stay as they are.</span></div>`
    + `<div class="dz-air">${show.map(f => `<figure>${liverySideView(f, Math.round((show.length > 2 ? 230 : 330)*sideDims(f).L/long), {livery: paintOver(d, (d.types || {})[f.t])})}<figcaption>${esc(f.t)}${lead && f === lead && apart.length ? " and the rest" : ""}</figcaption></figure>`).join("")}</div>`
    + `<div class="dz-btns"><button class="btn sm primary" id="dzOn">Put it on</button><button class="btn sm" id="dzOff">No thanks</button></div></div>`;
  $("#dzOn").onclick = () => {
    const was = liveryOf(state), L = designHere(designOffer); for(const k of ["cabin", "light", "lights"]) if(was[k] !== undefined) L[k] = was[k];
    designOffer = null; clearLink(); keepLivery(L, "a shared design"); draw(); toast("Painted. Undo brings your own paint back until you reload");
  };
  $("#dzOff").onclick = () => { designOffer = null; clearLink(); drawDesignOffer(); };
}
