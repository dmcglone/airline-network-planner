/* ----- sharing a network -----
   The whole airline is a small JSON object — the 404-route example gzips to
   about 2.6 KB — so it fits in a URL and needs no server at all.

   It goes in the FRAGMENT, after the #. A fragment is never sent to the server,
   so a shared network is not in anyone's request logs, including this site's.
   That is worth more than the few characters a query string would save.

   This also answers the problem nobody asks about until it bites them: browser
   storage is not permanent. Safari discards localStorage for a site you have
   not visited in about a week, so somebody who builds a network, comes back a
   fortnight later and finds it gone will reasonably conclude the site lost
   their work. A link they can keep is the cheap fix. */

const SHARE_PREFIX = "#n=";

const b64urlEncode = bytes => {
  let s = ""; for(const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
};
const b64urlDecode = str => {
  const s = atob(str.replace(/-/g,"+").replace(/_/g,"/"));
  const out = new Uint8Array(s.length);
  for(let i=0;i<s.length;i++) out[i] = s.charCodeAt(i);
  return out;
};

async function gzipBytes(str){
  if(typeof CompressionStream !== "function") return null;   // older browser
  const cs = new CompressionStream("gzip");
  const w = cs.writable.getWriter();
  w.write(new TextEncoder().encode(str)); w.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}
async function gunzipBytes(bytes){
  if(typeof DecompressionStream !== "function") return null;
  const ds = new DecompressionStream("gzip");
  const w = ds.writable.getWriter();
  // A link cut short fails at both ends. The reader below reports it; these two
  // say the same thing again, and unheard they were errors on the page.
  w.write(bytes).catch(() => {}); w.close().catch(() => {});
  return new TextDecoder().decode(await new Response(ds.readable).arrayBuffer());
}

/* Where a shared link should point.

   NOT necessarily where this page happens to be running. A preview frame, a
   published artifact and a downloaded file all have origins that mean nothing
   to anybody else — `about:srcdoc` most obviously — so a link built from
   location would be unopenable. The canonical site address is configuration, so
   use that when it exists and fall back to the current location only when it
   is a real http(s) page. */
function shareBase(){
  const cfg = (typeof SITE !== "undefined" && SITE.url) ? SITE.url.replace(/\/+$/,"") + "/" : "";
  if(cfg) return cfg;
  return /^https?:$/.test(location.protocol)
    ? location.origin + location.pathname
    : "";
}

/* Text to and from the part of a link after its prefix. "z" is gzipped, "r" is
   raw. Naming the encoding means a browser without CompressionStream can still
   produce a link the others can read. */
async function packLink(json){
  const gz = await gzipBytes(json);
  return gz ? "z" + b64urlEncode(gz) : "r" + b64urlEncode(new TextEncoder().encode(json));
}
async function unpackLink(body){
  const bytes = b64urlDecode(body.slice(1));
  return body[0] === "z" ? await gunzipBytes(bytes) : new TextDecoder().decode(bytes);
}

/* The link for the network as it stands. */
async function shareLink(){ return shareBase() + SHARE_PREFIX + await packLink(plainState()); }

/* Read a network out of the current URL, if there is one. Returns the state or
   null; never throws, because a mangled link is a thing that happens and should
   not be a blank page. */
async function stateFromHash(){
  const h = location.hash || "";
  if(!h.startsWith(SHARE_PREFIX)) return null;
  const body = h.slice(SHARE_PREFIX.length);
  if(!body) return null;
  try{
    const json = await unpackLink(body);
    if(!json) return null;
    const st = JSON.parse(json);
    return (st && st.routes && st.fleet) ? st : null;
  }catch(e){ console.warn("shared link unreadable", e); return null; }
}

async function doShare(){
  const url = await shareLink();
  const kb = (url.length/1024).toFixed(1);
  try{
    await navigator.clipboard.writeText(url);
    toast(`Link copied. ${kb} KB, with the whole airline in it`);
  }catch(e){
    // clipboard needs a permission this context may not have; show it instead
    prompt("Copy this link to share or keep your airline:", url);
  }
  // Put it in the address bar too, so a bookmark saves the network rather than
  // the site. It comes out again at the next change: see dropStaleLink(). Replace rather than push: this is the same document. A sandboxed
  // frame refuses this outright — an opaque origin cannot rewrite its own
  // history — and that is fine: the link is already copied.
  try{
    if(/^https?:$/.test(location.protocol) && url.startsWith(location.origin)){
      history.replaceState(null, "", url.slice(location.origin.length));
      linkShown = plainState();
    }
  }catch(e){ /* sandboxed: nothing to do, and nothing wrong */ }
}

/* The address holds a link only while it is true. A link in the address wins
   over saved work when the page loads, so one left there after an edit undid
   that edit on the next reload, with nothing to undo. Share's link therefore
   leaves the address at the first change (save() calls this), and a link that
   has been opened leaves it at once. */
let linkShown = null;
function clearLink(){
  linkShown = null;
  try{ history.replaceState(null, "", location.pathname + location.search); }catch(e){ /* sandboxed */ }
}
function dropStaleLink(){ if(linkShown !== null && plainState() !== linkShown) clearLink(); }

/* ----- opening a link -----
   Three kinds arrive: a whole airline (#n=), a score to beat (#beat=, see
   beat.js) and a paint design (#paint=, see design.js). A design only makes an
   offer, so it never counts as an airline opened. The other two replace what is
   on screen, and this browser may hold the only copy of the visitor's own
   airline. Opening a link used to save straight over it. Now anything saved here
   is set aside first, the way Play does it, and a band offers the way back.
   Resolves to true when a link was dealt with. */
const savedHere = () => { try{ return localStorage.getItem(KEY); }catch(e){ return null; } };

/* Set the airline on screen aside before a link replaces it. False when it had
   to be and could not, in which case the link must not open. */
function makeWayForLink(){
  if(savedHere() === null || isGuest() || setOwnAside()) return true;
  toast("This browser has no room to set your airline aside, so the link was not opened. Save yours to a file, then try again");
  return false;
}

async function openLink(){
  const target = beatFromHash();
  if(target !== undefined){
    clearLink();
    if(!target){ toast("That score to beat could not be read"); return false; }
    return openBeat(target);
  }
  const design = await designFromHash();
  if(design !== undefined){
    if(design) offerDesign(design); else { clearLink(); toast("That design could not be read"); }
    return false;
  }
  const shared = await stateFromHash();
  if(!shared) return false;
  delete shared.guest;
  // your own link, reloaded: nothing has arrived
  if([savedHere(), plainState()].includes(JSON.stringify(shared))){ clearLink(); return true; }
  if(!makeWayForLink()) return true;
  const dropped = cleanState(shared);
  // Somebody's finished mission is their run. Opened as a mission here it would
  // log their stars as yours.
  if(missionOf(shared.origin)) delete shared.origin;
  welcomeOpen = false; welcomeFirst = false; drawWelcome();
  swapNetwork(() => { state = shared; }, "opening a shared airline");
  clearLink();
  toast(`Opened a shared airline: ${state.brand || "unnamed"}`
    + (dropped ? `. ${dropped} value${dropped === 1 ? "" : "s"} in the link could not be used as sent, so ${dropped === 1 ? "it was" : "they were"} changed or left out` : ""));
  return true;
}
// a link pasted into the address of a page already open changes only the hash
window.addEventListener("hashchange", () => { openLink(); });
