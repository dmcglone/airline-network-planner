#!/usr/bin/env python3
"""The delay model, Python side. src/reliability.js mirrors it.

    python reliability.py      fits the delay curve and prints its two numbers

verify.py calls fly() with the schedule the page built and compares the answers.
"""
from math import cos, erf, exp, log, pi, sqrt

# Bureau of Transportation Statistics, Airline On-Time Statistics and Delay
# Causes, all carriers and airports, January to October 2026, tabular version:
# https://www.transtats.bts.gov/OT_Delay/OT_DelayCause1.asp
OPS, ON_TIME, CANCELLED, DIVERTED = 6_544_851, 4_933_804, 127_949, 20_679
FLIGHTS = {"carrier": 448_411, "weather": 52_925, "airspace": 396_443, "security": 2_813, "late aircraft": 561_662}
MINUTES = {"carrier": 34_995_170, "weather": 6_490_560, "airspace": 22_076_545, "security": 142_645,
           "late aircraft": 44_732_350}

DAYS, LATE, TIGHT, EARLY, CAP = 200, 15, 5, 10, 480
SEED = 20260608


def fit(early=EARLY, cap=CAP):
    """The lognormal whose delays of 15 minutes or more match BTS, both in how
    often they happen and in the minutes they add. Late aircraft are left out:
    the simulation makes its own."""
    own = [k for k in FLIGHTS if k != "late aircraft"]
    share = sum(FLIGHTS[k] for k in own) / OPS
    mins = sum(MINUTES[k] for k in own) / OPS
    below = lambda x: .5 * (1 + erf(x / sqrt(2)))
    lo, hi = -8.0, 8.0
    for _ in range(200):
        z = (lo + hi) / 2
        lo, hi = (z, hi) if below(z) < 1 - share else (lo, z)
    at = LATE + early                       # a delay of 15 is a draw of 15 + early
    def minutes(mu, s):
        upto = lambda q: exp(mu + s*s/2) * below((mu + s*s - log(q)) / s)
        return upto(at) - upto(cap) + cap * (1 - below((log(cap) - mu) / s)) - early * share
    lo, hi = .2, 4.0
    for _ in range(100):
        s = (lo + hi) / 2
        lo, hi = (s, hi) if minutes(log(at) - z*s, s) < mins else (lo, s)
    return log(at) - z*s, s


def rng(seed):
    """mulberry32, the generator in src/reliability.js."""
    m, a = 0xFFFFFFFF, seed
    while True:
        a = (a + 0x6D2B79F5) & m
        t = ((a ^ (a >> 15)) * (1 | a)) & m
        t = ((t + (((t ^ (t >> 7)) * (61 | t)) & m)) & m) ^ t
        yield ((t ^ (t >> 14)) & m) / 4294967296


def fly(lines, mu, s, early=EARLY, cap=CAP):
    """`lines` is one list per aircraft of (departure, block, least turn), in
    minutes and in order. Returns on time, the share of late minutes handed down
    by a late aircraft, and the turns with under five minutes to spare."""
    r = rng(SEED); flights = lates = tight = 0; handed = mine = 0.0
    for legs in lines:
        slack = [dep + (0 if i else 1440) - legs[i-1][0] - legs[i-1][1] - turn
                 for i, (dep, _, turn) in enumerate(legs)]
        tight += sum(x < TIGHT for x in slack[1:])
        behind = 0.0
        for _ in range(DAYS):
            for spare in slack:
                z = sqrt(-2 * log(1 - next(r))) * cos(2 * pi * next(r))
                got = max(0.0, behind - spare)
                behind = got + min(cap, exp(mu + s*z)) - early
                flights += 1
                if behind >= LATE:
                    lates += 1; handed += got; mine += max(0.0, behind - got)
    return {"onTime": 1 - lates/flights, "passed": handed/(handed + mine), "tight": tight}


if __name__ == "__main__":
    mu, s = fit()
    print(f"own delay: lognormal mu {mu:.4f}, sigma {s:.4f}, less {EARLY} minutes, at most {CAP}")
    print(f"US airlines: {ON_TIME/(OPS - CANCELLED - DIVERTED):.4f} of flown flights on time, "
          f"{MINUTES['late aircraft']/sum(MINUTES.values()):.4f} of late minutes from a late aircraft")
