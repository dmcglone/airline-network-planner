/* ================= WEATHER =================
   Made up. No weather data is in the planner, so an airport gets a temperature
   from how far north it is, whether the country round it is dry, and its own
   code, and a sky that is the same every day. Help says so.

   weatherAt() is the only way in. Real figures for an airport's month, when there
   are some, go in fakeDay() and nothing else has to change. */
const WX_SAY = {clear: ["Sunny", "Clear"], few: ["Partly cloudy", "Partly cloudy"], cloud: ["Cloudy", "Cloudy"], rain: ["Rain", "Rain"], storm: ["Thunderstorm", "Thunderstorm"]};
const WX_COVER = {clear: 0.06, few: 0.42, cloud: 0.85, rain: 0.95, storm: 1};

/* One airport's day in early June: high and low in Fahrenheit, and its sky. */
function fakeDay(ap){
  const la = AP[ap][2], dry = apDry(ap); let seed = 7; for(const c of ap) seed = seed*31 + c.charCodeAt(0);
  const r = relRandom(seed), warm = la > 25 ? 90 - (la - 25)*0.8 : la > -5 ? 88 : 88 + (la + 5)*0.7;       // hottest near the tropic the sun is over
  const hi = Math.round(warm + (dry ? 10 : 0) + (r() - 0.5)*8), k = r();
  const sky = dry ? (k < 0.72 ? "clear" : "few") : k < 0.3 ? "clear" : k < 0.68 ? "few" : k < 0.87 ? "cloud" : "rain";
  return {hi, lo: hi - Math.round((dry ? 26 : 16) + r()*5 - (sky === "rain" ? 5 : 0)), sky};
}
/* The weather at an airport at a minute UTC. `D` is the simulated day, if one is
   being shown: its storm is the weather where it is, with rain behind it. */
function weatherAt(ap, t, D){
  const {hi, lo, sky: usual} = fakeDay(ap), up = sunHeight(AP[ap][2], AP[ap][3], t), h = mod(t/60 + AP[ap][3]/15, 24);      // hours by the sun
  const near = D && D.storm && D.storm.at === ap && t >= D.shut - 20, sky = near && t < D.open + 30 ? "storm" : near && t < D.open + 120 ? "rain" : usual;
  // coolest at five, warmest at three in the afternoon
  const k = h >= 5 && h < 15 ? 0.5 - 0.5*Math.cos((h - 5)/10*Math.PI) : 0.5 + 0.5*Math.cos(mod(h - 15, 24)/14*Math.PI);
  const f = Math.round(lo + (hi - lo)*k) - (sky !== usual ? 6 : 0);
  return {f, c: Math.round((f - 32)/1.8), hi, lo, sky, up, say: WX_SAY[sky][up > 0 ? 0 : 1], cover: WX_COVER[sky]};
}
