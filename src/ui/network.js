/* ----- network tab ----- */
function redCell(r,i){
  const typ=TYPES.find(t=>+r.mix[t]>0)||TYPES[0];
  const v=redeyeInfo(r.o,r.d,typ);
  if(!v.ok) return `<span class="dim" title="${esc(v.why)}">—</span>`;
  const keys=new Set(state.routes.map(x=>x.o+"|"+x.d));
  const carrier = r.o===v.from || !keys.has(v.from+"|"+v.to);
  if(!carrier) return `<span class="dim" title="The overnight direction is ${v.from}→${v.to}; tick it on that row.">${v.from}→${v.to}</span>`;
  return `<label style="display:flex;gap:5px;align-items:center;white-space:nowrap;cursor:pointer" title="Departs ${hhmm(v.dep)}, lands ${hhmm(v.arr)} next morning">`
    + `<input type="checkbox" data-red="${i}"${r.red?" checked":""}>`
    + `<span class="mono" style="font-size:11px">${v.from}→${v.to} ${hhmm(v.dep)}</span></label>`;
}
function drawRoutes(){
  const q=$("#q").value.trim().toUpperCase(), fs=$("#fStation").value, ft=$("#fType").value, fr=$("#fRed").value;
  // "SJC-BOS", "SJC–BOS" or "SJC BOS" means that market, both directions.
  const pm=q.match(/^([A-Z0-9]{3})\s*[-–\s]\s*([A-Z0-9]{3})$/);
  const pk=pm?pairKey(pm[1],pm[2]):null;
  let rows=state.routes.filter(r=>{
    if(pk) return pairKey(r.o,r.d)===pk;
    if(fs&&r.o!==fs) return false;
    if(ft&&!(+r.mix[ft]>0)) return false;
    if(fr==="on" && !r.red) return false;
    if(fr==="ok" && !redeyeInfo(r.o,r.d,TYPES.find(t=>+r.mix[t]>0)||TYPES[0]).ok) return false;
    if(!q) return true;
    return (r.o+r.d+(AP[r.d]?AP[r.d][0]+AP[r.d][1]+AP[r.d][5]:"")).toUpperCase().includes(q);
  });
  const so=($("#fSort")||{}).value||"";
  if(so){
    if(demandSettled) econOf(M);                  // sorting needs the money now
    const mm=routeMoney()||new Map();
    const c=r=>{ const x=mm.get(pairKey(r.o,r.d)); return x?x.contrib:0; };
    rows=rows.slice().sort((a,b)=> so==="worst" ? c(a)-c(b) : c(b)-c(a));
  }
  $("#routeCount").textContent = rows.length+" of "+state.routes.length+" routes shown";
  const t=$("#tRoutes");
  t.innerHTML = "<thead><tr><th>From</th><th>To</th><th class='r'>Distance</th>"
    + TYPES.map(x=>`<th class='r'>${x}</th>`).join("")
    + "<th class='r'>Flights/day</th><th class='r' title='Passengers a day, each way, from DB1C unless marked. † is international, from OAG and MIDT ticketing records via a published sheet. * is an estimate from the gravity model, often off by several times.'>Pax/day</th><th class='r' title='Revenue less direct cost a day, for the market in both directions. Before aircraft ownership and overhead.'>Contribution/day</th><th>Season</th><th class='r'>Days/wk</th><th>Red-eye"
    // off for the airline: say so, since a ticked route then flies by day
    + (state.redeye ? "" : "<span class='redoff' title='Red-eyes are switched off for this airline, so ticked routes fly by day. Ticking one switches them on.'>off · <button class='linkbtn' data-goto='settings'>Settings</button></span>")
    + "</th><th></th></tr></thead>";
  const tb=el("tbody");
  for(const r of rows){
    const i=state.routes.indexOf(r), nm=dist(r.o,r.d), n=TYPES.reduce((a,x)=>a+(+r.mix[x]||0),0);
    const dd=demandOf(r.o,r.d), sc=seasonCurve(dd.season);
    const over=TYPES.some(x=>(+r.mix[x]||0)>0 && nm>SPEC[x].rng);
    const tr=el("tr");
    tr.innerHTML = `<td><span class="code">${r.o}</span> <span class="chip ${ROLE[r.o]==="Hub"?"hub":ROLE[r.o]==="Focus"?"focus":""}">${ROLE_SHORT[ROLE[r.o]]}</span></td>`
      + `<td><button class="linkbtn code" data-route="${esc(r.o)}|${esc(r.d)}" title="${esc((AP[r.d]?AP[r.d][0]:r.d)+" · "+cityOf(r.d))}. Everything about this route">${r.d}</button>${STA.includes(r.d)?' <span class="chip">trunk</span>':""}</td>`
      + `<td class="num">${fmt(nm)} nm${over?' <span class="chip bad">range</span>':""}</td>`
      // Without a label a screen reader reads this whole grid as "edit, blank".
      // The column header and the row give sighted users the context; these give
      // it to everyone else.
      + TYPES.map(x=>`<td class="num"><input type="number" min="0" max="${MAX_FREQ}" data-i="${i}" data-t="${x}"`
          + ` aria-label="${esc(x+" flights per day, "+r.o+" to "+r.d)}"`
          + ` value="${+r.mix[x]||""}"></td>`).join("")
      + `<td class="num"><b>${n}</b></td>`
      + `<td class="num">${dd.v>0?fmt(dd.v)+(!dd.real?`<span title="Estimated by the gravity model, not measured">*</span>`
          : dd.src==="intl"?`<span class="srcmark" title="OAG and MIDT ticketing records, 2025–26, via a published sheet">†</span>`:""):"—"}</td>`
      + `<td class="num" data-money="${pairKey(r.o,r.d)}">${moneyCell(pairKey(r.o,r.d))}</td>`
      + `<td class="mono" style="font-size:13px" title="${sc?`Jul 2025 → May 2026 · peak ${sc.peak} ${sc.peakX.toFixed(1)}×, trough ${sc.trough} ${sc.troughX.toFixed(1)}×`:"no monthly data"}">${sc?sc.spark:""}</td>`
      + `<td class="num"><input type="number" min="1" max="7" data-i="${i}" data-w="1"`
      + ` aria-label="${esc("Days per week, "+r.o+" to "+r.d)}" value="${r.dow||7}"></td>`
      + `<td>${redCell(r,i)}</td>`
      + `<td><button class="iconbtn" data-del="${i}" title="Remove route">&times;</button></td>`;
    tb.appendChild(tr);
  }
  t.appendChild(tb);
}
