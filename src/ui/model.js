/* ----- getting started -----
   Four things to do, not a tour. A step-through overlay teaches the chrome,
   and the chrome is the easy part here. The domain is the hard part. Each action below
   names a real button and says what it will teach, so somebody can do it, see
   something change, and understand why.

   The order is deliberate. Change something first, because the thing that makes
   this tool make sense is that the entire day rebuilds from one edit. Only then
   is it worth looking at what was built. */

const GETTING_STARTED = [
 ["Start an airline of your own",
  "Press Start a different airline in Settings. Give it a name and colours, then pick a home on the "
  + "map. The brighter the light, the more people fly from there. The planner lists the routes that "
  + "should earn most, which is an estimate from passenger numbers and fares, and you choose which "
  + "to fly. You begin with the aircraft those routes need."],
 ["Add a flight and watch the whole day change",
  "On the Network tab, find a route and type a number into one of the aircraft columns, "
  + "say a second daily A320. Then look up at the metrics along the top. Aircraft, block hours, "
  + "gates and routes all move, because the planner rebuilds every rotation from scratch "
  + "rather than patching the old schedule. That is slower, and it is why the answer stays "
  + "consistent instead of drifting as you work."],
 ["Follow one aircraft through its day",
  "Open Rotations. Each line is one aircraft: where it starts, every leg it flies, and where it "
  + "spends the night. Aircraft routinely finish somewhere other than where they began and turn "
  + "back the next morning. That is normal airline practice. This is what the schedule actually "
  + "is; everything else on these pages is a summary of it."],
 ["Ask what to do next",
  "Open Suggestions. It proposes routes that fix a problem, fill an idle aircraft, or open a "
  + "market you do not serve. It verifies the fixes by rebuilding the schedule before offering "
  + "them. It will not plan your airline for you: deciding is the interesting part, and it is "
  + "left to you."]
];

function gettingStartedHTML(){
  return `<div class="panel"><h2>Getting started `
    + `<span class="sub">Four things to try, in this order</span></h2>`
    + `<div class="pad"><p class="note">You are planning an airline. You choose which markets to `
    + `serve, how often, and with what aircraft; the planner works out every flight, which `
    + `aircraft flies it, when it goes, and where each one spends the night. Then it checks its `
    + `own work against ten rules.</p></div>`
    + GETTING_STARTED.map(([h, d], i) =>
        `<div class="pad" style="border-top:1px solid var(--line-2);display:grid;`
        + `grid-template-columns:30px 1fr;gap:13px;align-items:start">`
        + `<div class="mono" style="font-size:19px;color:var(--accent);line-height:1.2">${i+1}</div>`
        + `<div><div style="font-family:var(--disp);font-size:15.5px;font-weight:600;`
        + `margin-bottom:4px">${esc(h)}</div>`
        + `<p class="note" style="margin:0">${esc(d)}</p></div></div>`).join("")
    + `<div class="pad" style="border-top:1px solid var(--line-2)">`
    + `<p class="note"><b>When a number turns red.</b> The metric marked Checks failing is the `
    + `planner disagreeing with itself: a leg nobody flies, an aircraft in two places, a flight `
    + `inside a curfew, a route beyond an aircraft's range. Click it to see which rule broke. `
    + `Zero is the normal state, and you should be suspicious of a schedule that is not at zero.</p>`
    + `<p class="note"><b>Keeping your airline.</b> Your work is saved in this browser, which is `
    + `not permanent. Safari in particular discards it after about a week away. Share puts the `
    + `whole airline in a link you can keep or send to somebody. Save to file keeps a copy on `
    + `your computer, and Open file brings it back. Opening somebody's link sets your airline aside `
    + `first, with a button on the Network tab to go back to it. `
    + `Undo goes back twenty-five steps.</p>`
    + `<p class="note"><b>Making it yours.</b> Settings has the paint: a layout, two colours, and a colour `
    + `for any one part. Drag the name and the tail mark where you want them. Pick an aircraft type above `
    + `the picture to paint it apart from the rest. Share this design copies a link with the paint `
    + `and nothing else about your airline. On Fleet, drag the grips on the `
    + `seatmap to trade one cabin for another, pick the seats, set the cabin lighting, and click a seat to `
    + `sit in it. On the Map, `
    + `tap an aircraft in flight for who is on board and what the flight earns.</p>`
    + `<p class="note"><b>Daring somebody.</b> Win every star on a mission and Challenge a friend `
    + `copies a link with your score. It opens the mission's starting airline and leaves your `
    + `solution out. Nothing checks the score, so send it to people you trust.</p>`
    + `<p class="note"><b>Words you do not recognise</b> are dotted in the notes on every page. `
    + `Click one for its definition, or read the Glossary here. The longer explanations are under `
    + `How to read each page, and the links beside page headings go straight to them.</p></div></div>`;
}

/* ----- the Model tab -----
   What this thing is, what it is not, and every place it is knowingly wrong.

   This page exists because the planner reports precise-looking numbers built on
   a mix of measured data and frank guesses, and a reader has no way to tell
   which is which from the numbers alone. Anything on this list that gets fixed
   should come off it; anything new that gets assumed should go on it. If the
   list ever reads as short and reassuring, it has stopped being true. */

const MODEL_SECTIONS = [
  {
    h: "What it does",
    p: [`Given a set of routes and a fleet, it builds a full day of flying: every
         leg, which aircraft flies it, when, and where each tail spends the night.
         Then it checks its own work against ten rules: legs flown against legs
         required, spatial continuity, turn times, rotation closure, overnight
         ground, the 24-hour span, station balance, curfews, range and gauge
         match. It tells you when it has broken one.`,
        `Flights on the same route keep the spacing you choose in Settings. When a
         flight has no time left at that spacing, it goes closer to the others.
         A curfew is the usual cause: a long trip out and back has to leave early
         enough to be home before the airport shuts.`,
        `Every edit rebuilds the whole schedule rather than patching the previous
         one. That is slower, and it is the reason the model stays provably
         consistent instead of drifting as changes accumulate.`]
  },
  {
    h: "What it is not",
    p: [`It is not an optimiser. It will not hand you the best network. The
         suggestion engine proposes candidates and you accept or reject them,
         which is the interesting part of the job and the part worth keeping.`,
        `It is not a revenue management system, a crew planning system, or a
         maintenance planning system. There is no fare mix, no crew pairing, no
         check schedule.`,
        `It is not a forecast of any real airline's performance, including the
         ones whose aircraft and cost data it borrows.`]
  },
  {
    id: "markets", h: "Where the demand numbers come from",
    p: [`United States markets use DOT DB1C Market data, the origin and
         destination product that replaced DB1B in July 2025, built from a 40%
         ticket sample and expressed per direction per day. Eleven months, July
         2025 to May 2026, processed into 12,241 markets with passengers per day, average fare and a monthly
         seasonality profile.`,
        `International markets use OAG and MIDT ticketing records for 2025–26,
         as compiled in a published sheet, PAX_DATA_2025-26: passengers and
         average fare for city pairs above 1,000 passengers a year. On the 8,270
         US markets it shares with DB1C, its passengers match at a median ratio
         of 1.00 and its fares run about 7% lower.`,
        `A market neither source lists uses a gravity model: size times size over
         distance, with a term for whether people would drive instead. That
         includes US markets under about 3 passengers a day.
         Internationally that is scaled by a factor calibrated on the Caribbean
         markets DB1C counts as domestic.`]
  },
  {
    h: "Where it is wrong",
    honest: true,
    items: [
      [`The gravity model is weak`,
       `Scored against real DB1C, it gets r² = 0.52, ranks market pairs correctly
        74.6% of the time, and is typically off by about seven times. It is fine
        for ordering candidates and useless for sizing them. An early AUC of
        0.966 was oversold: market size alone scored 0.939, so most of it was
        circular.`],
      [`International demand is someone else's compilation`,
       `The OAG and MIDT figures come from a published spreadsheet this project
        cannot audit. The sheet itself warns that split tickets can overstate or
        understate a pair. MIDT counts tickets sold through booking systems, so an
        airline selling mostly on its own website may be undercounted: 1,360 of
        the 6,941 DB1C markets above 10 passengers a day are missing from the
        sheet. Matching DB1C on US markets says the US rows are sound and says
        less about the rest.`],
      [`Competition is a single constant`,
       `Every market is modelled as having one equally attractive rival,
        regardless of whether anyone else actually flies it. Frequency buys seats
        but not share, so the model cannot express the main reason airlines add
        frequency.`],
      [`Cabin fare multipliers are judgement`,
       `A lie-flat suite is priced at 5.5 times economy, a recliner at 3, an
        extra-legroom seat at 1.6, with the lie-flat figure tapering down on
        short sectors. Those ratios are reasoned, not measured: the DB1C sample
        carries an average fare per market with no cabin split, so nothing in the
        data can separate a first-class fare from an economy one. They are
        normalised so the fleet mean is 1.0, which means a wrong multiplier never
        shows up as an implausible total. It shows up as the wrong aircraft
        looking good on the wrong route.`],
      [`Seats have no price and no weight`,
       `A lie-flat suite earns more than a recliner and costs the same to fit,
        carry and look after. Screens, seat designs, seat colour and cabin
        lighting change the picture and leave the money alone.`],
      [`Cabin mix is priced, occupancy is not`,
       `Passengers are spread across cabins in proportion to seats, so a premium
        cabin earns its fare multiplier whether or not anyone would have bought
        it. That is generous to premium-heavy aircraft.`],
      [`Spilled passengers vanish`,
       `When a flight fills, the overflow is counted and dropped. Real models
        recapture some of it onto other itineraries. This is the pessimistic end
        of the range.`],
      [`Airframe geometry is approximate`,
       `Cabin lengths, exit positions and monument placement are a careful
        reading rather than type certificate data. Where they can be checked they
        land close: the A319 arrangement computes to a real 145-seat configuration and
        the A321's to a real 220. An exit sitting a few inches off will still move
        a seat count.`],
      [`Regional costs come from one carrier each`,
       `The E175 is costed from Horizon and the E145 from Piedmont, both
        wholly-owned subsidiaries that hold their own aircraft. That makes the
        numbers real rather than distorted by capacity purchase agreements, and
        it also makes one carrier's accounting the entire basis for a type.`],
      [`Seasonality is collected and unused`,
       `A monthly profile exists for every market and nothing consumes it. The
        whole model is a single design day, so a February network and a July one
        are the same network.`],
      [`Delays come one flight at a time`,
       `The 200 days on the Delays tab give each flight its own bad luck. Real bad
        days are shared, so on-time figures here miss the worst of them. The storm
        on that tab shuts one airport on one day, when real weather moves and shuts
        several. Nothing is cancelled or diverted, no spare aircraft steps in, no
        turn is hurried and no flight waits for a connection. Being
        on time earns no revenue here either, so the money pages show what a
        buffer costs and never what it is worth.`]
    ]
  },
  {
    id: "money", h: "Where the money numbers come from", html: () => econSourcesHTML()
  },
  // What the pages themselves used to say, in the order of the tabs. Each page
  // carries a link that names the `id`.
  {
    id: "pairs", page: true, h: "Routes between two of your stations",
    p: [`A route between two of your own stations is listed once in each direction,
         and the two must match. A turn is flown by one aircraft, so four A320s out
         means four A320s back. A mismatch is balanced up to the larger side for
         the build and reported on the Checks tab.`]
  },
  {
    id: "grow", page: true, h: "How new markets are picked",
    p: [`Grow lists unserved markets within range of a type you fly. Routes under ${MIN_SUGG_NM}
         nm are left out, because there you compete with driving, and so are cities
         that station already serves.`,
        `US destinations use DB1C, or the gravity model if you choose it under
         Settings. International ones appear only where the OAG and MIDT sheet lists
         the pair, because the gravity estimate abroad is too rough to rank on.`]
  },
  {
    id: "banks", page: true, h: "How banks are drawn",
    p: [`A departure sits in the bank it is nearest to, which is how a timetable
         reads: an 08:12 departure belongs to the eight o'clock bank even though it
         is twelve minutes late to it. Connections are worked out across the whole
         day, because a passenger does not care what this view calls their flights.
         A departure nothing feeds is taking the gate cost of a bank without the
         reason for one.`]
  },
  {
    id: "rotations", page: true, h: "How to read the rotations",
    p: [`Each row is one aircraft's full day, and the day repeats: the routing
         starts and ends at the same airport. The timeline is a 24-hour clock in
         the base's local time, so a line that runs past midnight carries on at
         the left of its own row. The dotted stretch is the night, labelled with
         where the aircraft sleeps.`,
        `A 06:00 departure from a spoke city is only possible because an aircraft
         slept there. Amber marks an aircraft sitting idle for three hours or more
         between flights, and Least used first puts the emptiest days at the top.`]
  },
  {
    id: "gates", page: true, h: "How gates are counted",
    p: [`An aircraft's arrival and its next departure hold the same gate for the
         whole time it is on the ground, and no two aircraft hold a gate at once.
         Gates are assigned from the ground periods in the rotations, so the count
         is the real requirement.`,
        `On the Board, a flight's status comes from the current time at that
         airport. Show an ordinary day's delays puts one day from the Delays tab
         on the board, with its storm if you have sent one, and says when an aircraft
         came in late or the storm held it. It is off by default and the schedule
         underneath stays the same.`,
        `Gates go by the airport's own numbers. Which ones are yours is worked out
         for the airport map.`]
  },
  {
    id: "routemap", page: true, h: "How the route map works",
    p: [`Aircraft are in your colours and sized by type, far larger than life. Each
         one follows the shortest path at a steady speed, from its departure time to
         its arrival time. A real flight bends round weather and other traffic.`,
        `Point at an airport to light its routes, or click it to keep them lit and see
         its busiest markets. Click an aircraft for its flight. Zoom in on an airport
         you serve, with the wheel, two fingers or the + button, and the airport map
         opens. Zoom out of that to come back.`,
        `Night falls where it would at that hour on 8 June, the day the schedule's
         clocks are set for. Each light is an airport in the planner's table, brighter
         the more passengers it handles in the demand data, on any airline. The
         colours of the land are painted for the look of it. The shoreline is
         simplified. Where it leaves an airport in the water, often one built on made
         ground, the land is drawn out under its runways.`]
  },
  {
    id: "route", page: true, h: "What a route's card tells you",
    p: [`Click a route on the Network, Economics or Map tab and everything about it is
         on one card. Full is the share of all its seats that are taken. On time is
         the share of days its flights arrive within 15 minutes, from the Delays tab's
         simulation. After its costs is its contribution, the same figure as on the
         Economics tab.`,
        `Connecting passengers are on their way somewhere else, so a route can look
         poor by itself and still fill others. The pairs named under the bar are where
         most of them start and finish.`,
        `The card tries one flight a day more or fewer, one aircraft or all of a type
         swapped for the next size, and not flying the route. For each it rebuilds the
         whole schedule and counts passengers again over the whole network. The one it
         offers earns the most of those that break no check and leave you no shorter
         of aircraft. It is the best of what was tried, and one change at a time.`,
        `Its figure is the one the box at the bottom right reports after you make the
         change. The rebuild also moves some other flights by a few minutes. What that
         does to the day's total is left out of both, because it is chance.`]
  },
  {
    id: "logbook", page: true, h: "What counts as a first",
    p: [`The logbook sits beside the missions and takes a stamp the first time you do
         each of its sixteen things. It belongs to this browser and covers every
         airline you open in it, so a first on a practice airline counts. Each stamp
         keeps the day and the airline's name. Clearing this site's data empties it.`,
        `A first comes from a change you make. Opening an airline, a link or a file
         earns nothing, and neither does Undo or Redo. A stamp stays once it is
         earned, even if you undo the change that earned it.`,
        `The right size, Better without and Worth the loss are for one route at a
         time, and need the whole airline to earn over $250 a day more. They and
         A hundred more use the figures in the box at the bottom right after you
         edit a route. None of the four counts where demand is estimated.`,
        `Overnight needs the flight in the finished schedule, leaving in the evening
         and landing in the morning. Time to spare reads the share of arrivals on
         time from the Delays tab, on an airline with at least 40 flights a day. None short needs the shortage
         to go while you own no more aircraft than before.`]
  },
  {
    id: "airport", page: true, h: "How the airport map works",
    p: [`Runways, taxiways, terminals, jet bridges and gate numbers come from
         OpenStreetMap, as its volunteers have drawn them. Some are out of date or
         incomplete. Where a gate is on the map and its parking place is not, the
         planner puts one square to the wall beside it. An airport with few
         gates mapped, or none, gets places on its apron, and one with no runway
         mapped gets a plain layout.`,
        `Your schedule decides how many gates you need and which aircraft share one.
         The planner then picks real gates for them, close together, each with room
         for the largest aircraft that uses it. When the gates run out, the rest go
         to stands away from the terminal. One without a number is called Stand 1,
         Stand 2 and so on. Which gates an airline holds is not in the data, so
         these are a guess.`,
        `The belt loader, baggage carts, catering truck and fuel truck drive out
         from under the terminal, past the wingtip, and are gone before the
         aircraft is pushed back. A gate with no jet bridge on the map gets stairs.
         Where there is no clear way in, some of them stay away.`,
        `Gate times are your schedule's. What happens between the gate and the
         runway is worked out for the picture and changes no figure anywhere else.
         Aircraft use the longest runways, into a westerly wind, or an easterly one
         in the tropics. They taxi at about 17 knots, and each runway takes one a
         minute. To keep clear of each other, some push back or park a few minutes
         off the timetable.`,
        `Only your aircraft are shown. Other airlines, roads and car parks are left
         out. The light follows the sun at that airport on 8 June, the day the
         schedule's clocks are set for.`]
  },
  {
    id: "gate", page: true, h: "How the gate screen works",
    p: [`Open it from one of your gates on the airport map, or from a gate number on
         the Board. It shows the next flight to leave, the weather where it lands,
         and who is waiting for a seat. Pick a flight below the screen and the clock
         moves to shortly before it goes. Opened from the map it follows the map's
         clock and delays, and from the Board it follows the Board's.`,
        `The flight, its aircraft and its times are your schedule's. Boarding starts
         25 to 45 minutes before departure, earlier for a larger aircraft. On a short
         turn it waits until the aircraft has come in and emptied. Those minutes are
         judgement, and the Board uses the same ones.`,
        `The weather is made up. An airport's temperature comes from how far north it
         is and how dry the country round it is, for early June, and its sky is the
         same every day. A storm you have sent does show, at the airport it shut.`,
        `The names are made up, and so is who is waiting. How many seats are left
         comes from the passengers your schedule carries, so a full flight clears
         nobody. The lists open ${GATE.lists} minutes before departure. Upgrades
         clear in the last hour and standby after that.`]
  },
  {
    id: "delays", page: true, h: "How delays are worked out",
    p: [`Every aircraft flies its rotation ${REL_DAYS} days in a row. Each flight gets a
         delay of its own, drawn from a curve fitted to US government figures for
         January to October 2026 (BTS, all reporting airlines). An aircraft that
         lands late leaves late again, unless its time on the ground covers it.
         That is the knock-on, and it comes from your turns rather than from the
         figures. The same airline always gets the same ${REL_DAYS} days.`,
        `Late means 15 minutes or more, as the DOT counts it. A connection is
         missed when fewer than ${REL_DOORS} minutes are left between the two aircraft.
         The ${REL_DOORS} is judgement.`,
        `The government figures say nothing about delays under 15 minutes. The planner
         assumes half of all flights would land six minutes early or more if
         nothing was handed to them. That guess matters: the example airline is 74%
         on time with it, and between 68% and 75% across the guesses tried. What a
         buffer gains you depends on it too, and is larger when flights are rarely
         early.`,
        `A turn buffer adds minutes to every turn on top of the least the type needs.
         The builder plans with both, so some aircraft fit fewer flights and you
         need more of them. The ten checks still hold each turn to the least.
         Ownership is the daily cost of the aircraft needed, spares included. Result
         is the change in the whole airline's operating result: that ownership, and
         flights that sell differently at their new times. A rebuild re-times much
         of the day, which can move the result by tens of thousands of dollars on
         its own, so read the trend down the column rather than any one row.`]
  },
  {
    id: "storm", page: true, h: "How a storm is worked out",
    p: [`The storm shuts one airport for the hours you pick, on the middle day of the
         200. Flights due to leave wait. Flights bound for it wait where they are,
         even ones due to leave before it starts, because a storm is forecast. When
         it reopens they go in the order they were ready, no faster each way than
         the busiest hour that airport has in your schedule, or ${STORM_RATE} an hour if that
         is more. The limit lasts until the queue has gone. It is judgement.`,
        `Every flight keeps the luck it had on that day, so each difference is the
         storm's. A flight counts as made late when it lands 15 minutes or more after
         it otherwise would have. It either waited for the storm or was caught by an
         aircraft that had.`,
        `An airline would cancel some of these flights to save the rest. The planner
         flies them all, so a long storm looks worse here than it would be. A late
         flight can also land inside a curfew here. The ten checks read the
         schedule, never a late day.`,
        `The storm is a what-if. It is not saved or shared with your airline, and a
         reload clears it. Tick Delays on the Map to watch that day: aircraft expected
         15 minutes late or more turn red, and an hour or more get a ring. The map's
         day runs from 03:00 at the airport with the storm.`]
  },
  {
    id: "roles", page: true, h: "What a station's role changes",
    p: [`A hub builds banks, so arrivals and departures cluster and connections
         work. A focus city runs fewer banks. A point-to-point base runs a rolling
         schedule with no connecting intent. Bank times come from the role, so a
         new hub picks up the hub structure without you defining one.`,
        `Changing a role moves the aircraft count, the gate requirement and the ten
         checks. It is the cheapest way to ask whether a station is earning its
         banks.`]
  },
  {
    id: "feed", page: true, h: "How bank feed works",
    p: [`A spoke city earns a morning departure by having an aircraft sleep there.
         When a station's bank feed is on, each of its spokes is assigned to
         whichever such station serves it most, and the rotation builder prefers
         that spoke as an overnight stop. The aircraft leaves at 05:30 local and
         lands in time to connect onto the station's bank.`,
        `A station can aim its feed at a later bank instead, such as a 10:00
         Caribbean bank. Its arrivals are then spread over the two hours before it,
         so they do not all need a gate at once.`,
        `Turning a station off removes no flying. Its spokes take whatever times
         fall out of packing at the hub, usually mid-morning or later.`]
  },
  {
    id: "spares", page: true, h: "Spares and aircraft you are short of",
    p: [`Spares are carried on top of the rotations at the ratio set under Settings,
         and are assigned to no flying. Hover the Needed column on the Fleet tab for
         the baseline fleet, the requirement when the fleet was last pinned.`,
        `When you own too few of a type, its least productive rotations are the ones
         that go unflown. The Fleet tab lists them with the flying they carry, so
         you can see what you would be cancelling.`]
  },
  {
    id: "cabin", page: true, h: "What constrains a cabin",
    p: [`Length is rows times pitch plus the monuments. The seat limit is the
         type's published maximum, 180 on an A320 and 220 on an A321. Adding up
         exit ratings does not reproduce the published figures, and forcing it to
         would mean putting the exits somewhere they are not. Crew is 14 CFR
         121.391, one attendant per fifty seats, which is why cost moves in steps.`,
        `Exits are geometry here. A floor-level door needs a clear passageway, so
         the seating breaks at it. An overwing Type III exit sits beside a seat
         row, and rows are aligned to start at it so a seat is never across an
         exit. Whatever length is left at the end of a section is too short for a
         row and is lost, which is why seats do not move smoothly as pitch
         changes. On the seat map, the gap ahead of a chair is its legroom, to scale
         with the length of the cabin.`,
        `Adding economy seats always lowers cost per seat-mile, because the cost
         of a departure does not change when you add a seat. The fare index beside
         it is the other half. It is the seat-weighted cabin premium from the
         revenue model, and it falls as the cabin gets denser. Watch both, or the
         answer is always more seats.`,
        `The kind of seat changes what people pay: a recliner earns more than a
         standard seat, and a suite more again on a long flight. The design, the
         screens, the colour and the lighting change how a cabin looks and how
         much room there is, and leave fares alone. Headrests wear your livery.`]
  },
  {
    id: "block", page: true, h: "Block time, range and utilisation",
    p: [`Block time is ground time, meaning taxi plus an allowance for climb and
         descent, and then great-circle distance at cruise speed. It is calibrated
         so that San Jose to Los Angeles blocks about 1h15 and San Jose to Newark
         about 5h20.`,
        `Range is a conservative full-payload figure. The A319 sits at 2,700 nm
         against an Airbus book figure of roughly 3,590 nm at 124 seats.`,
        `Utilisation is the target the rotation builder packs toward. Raise it and
         you need fewer tails.`]
  },
  {
    id: "contribution", page: true, h: "What contribution means",
    p: [`Contribution is revenue less direct operating cost, with no ownership charge.
         The aircraft are yours whether or not a route is flown, and a route that
         fits into existing slack costs no aircraft. That is the right test for
         whether a route should exist. Whether the whole network pays is a different
         question, and the fully allocated line on the Economics tab answers it.`]
  },
  {
    id: "paint", page: true, h: "What your colours change",
    p: [`Your colour paints the tail, the airline name, the planes on the map, the
         flight bars on Rotations and the planner's accent. Colours that mean
         something, like red for a problem, stay as they are.`,
        `The second colour is trim: the lines on the aircraft and the mark on the
         tail. One part can have a colour of its own, and keeps it when you change
         the layout.`,
        `An aircraft type can have its own paint. It keeps what you changed on it
         and takes everything else from the airline, so a new airline colour still
         reaches the parts you left alone. The type's paint shows on the map, at
         the gates, on the Board and in the flight bars. The logo and the cabin
         are the same on every type.`,
        `A link from Share this design shows somebody your paint on their own
         aircraft and asks before putting it on. Their airline's name, routes,
         seats and cabin lighting stay as they were. Paint for a type they do not
         fly is left out.`]
  },
  {
    h: "How to read a number",
    p: [`Anything drawn from DB1C or Form 41 is measured. International demand
         from the OAG and MIDT sheet is measured by someone else and checked here
         only against DB1C. Anything else is estimated, and the planner marks it
         where it can. The Economics tab
         names the aircraft types it cannot cost, and route-level findings
         separate the measured ones from the estimate-dependent ones.`,
        `When a figure looks too precise for its inputs, it probably is. The
         schedule is exact because it is arithmetic. The money is not.`]
  },
  {
    h: "Sources",
    p: [`Passenger and fare data: US DOT Bureau of Transportation Statistics,
         DB1C Market. Operating cost data: US DOT Form 41, schedules P-5.2, P-6
         and T-2. Both are United States government publications.`,
        `International passenger and fare data: OAG and MIDT ticketing records,
         2025–26, as compiled in the published Google Sheet PAX_DATA_2025-26.`,
        `Aircraft type names are used descriptively and the manufacturers have no
         involvement in this. Cabin regulations cited are 14 CFR 25.807, 25.813
         and 121.391.`,
        `Delay data: US DOT Bureau of Transportation Statistics, Airline On-Time
         Statistics and Delay Causes, January to October 2026.`,
        `Coastlines, lakes and borders: Natural Earth, in the public domain.`,
        `Airport layouts: © OpenStreetMap contributors, openstreetmap.org/copyright,
         under the Open Database Licence. The layout files this site serves, and
         the runway ground added to its coastline, are offered under the same licence.`,
        `Display type: Barlow Condensed by Jeremy Tribby, under the SIL Open Font
         License, served from this site.`]
  }
];

let helpSection = "start";

const HELP_SECTIONS = [
  ["start",    "Getting started"],
  ["glossary", "Glossary"],
  ["pages",    "How to read each page"],
  ["model",    "How the model works"],
  ["wrong",    "Where it is wrong"],
  ["sources",  "Sources"]
];

function drawModel(){
  const host = $("#modelPanel"); if(!host) return;
  const nav = `<div class="toolbar" style="flex-wrap:wrap">`
    + HELP_SECTIONS.map(([id,label]) =>
        `<button class="btn sm${helpSection===id?" on":""}" data-help="${id}">${esc(label)}</button>`
      ).join("") + `</div>`;
  if(helpSection === "start"){ host.innerHTML = nav + gettingStartedHTML(); return; }
  if(helpSection === "glossary"){
    host.innerHTML = nav + `<div class="panel"><h2>Glossary `
      + `<span class="sub">What the words on these pages mean</span></h2>`
      + glossaryHTML() + `</div>`;
    const f = $("#glossFind");
    if(f) f.addEventListener("input", e => {
      glossQuery = e.target.value;
      const box = f.closest(".panel");
      box.innerHTML = `<h2>Glossary <span class="sub">What the words on these pages mean</span></h2>`
        + glossaryHTML();
      const nf = $("#glossFind");
      if(nf){ nf.focus(); nf.setSelectionRange(nf.value.length, nf.value.length);
              nf.addEventListener("input", ev => { glossQuery = ev.target.value; drawModel();
                                                   const x=$("#glossFind"); if(x) x.focus(); }); }
    });
    return;
  }
  drawModelSections(nav);
}

/* Open one explanation, from the link beside the heading it belongs to. */
function showExplain(id){
  const s = MODEL_SECTIONS.find(s => s.id === id); if(!s) return;
  if(missionsOpen){ missionsOpen = false; drawMissionsPanel(); }      // the logbook's own link
  helpSection = s.page ? "pages" : "model"; goTab("model"); drawModel();
  const el = document.getElementById("explain-" + id); if(!el) return;
  el.tabIndex = -1; el.focus({preventScroll:true}); el.scrollIntoView({block:"start"});
}

function drawModelSections(nav){
  const host = $("#modelPanel"); if(!host) return;
  const sec = s => {
    if(s.items)
      return `<div class="panel"><h2>${esc(s.h)}</h2><div class="pad">`
        + s.items.map(([t, d]) =>
            `<div class="mkt" style="align-items:flex-start;gap:12px;padding:9px 0;`
            + `border-top:1px solid var(--line-2)">`
            + `<span class="chip" style="flex:none;margin-top:1px">${esc(t)}</span>`
            + `<span style="font-size:13px;line-height:1.55">${esc(d.replace(/\s+/g," ").trim())}</span>`
            + `</div>`).join("")
        + `</div></div>`;
    return `<div class="panel"${s.id ? ` id="explain-${s.id}"` : ""}><h2>${esc(s.h)}</h2><div class="pad">`
      + (s.html ? s.html() : s.p.map(x=>`<p class="note">${esc(x.replace(/\s+/g," ").trim())}</p>`).join(""))
      + `</div></div>`;
  };
  const want = helpSection === "wrong"   ? s => !!s.items
             : helpSection === "sources" ? s => s.h === "Sources"
             : helpSection === "pages"   ? s => !!s.page
             : s => !s.items && !s.page && s.h !== "Sources";
  host.innerHTML = nav + MODEL_SECTIONS.filter(want).map(sec).join("");
}
