"""The paper's 24 h scenario with the paper's own soil law, D = k_drain * theta."""
import math

from .motor import pump_electrical
from .mpc import AREA, ZR, paper_mpc


def paper_day(kdrain=0.0035, et_scale=0.0):
    out = {}
    for kind in ("timer", "mpc"):
        th, litres, wh, log = 0.20, 0.0, 0.0, []
        for k in range(97):
            h = k / 4
            sun = math.sin(math.pi * (h - 6) / 12) if 6 < h < 18 else 0.0
            rain = 5.0 if 14 <= h < 15 else 0.0
            g, etc = (50.0 if rain else 800 * sun), et_scale * sun
            if kind == "timer":
                q = 15 if 9 <= h < 17 else 0
            else:
                q = paper_mpc(th, etc * 0.25 + kdrain * th * 0.25 * ZR, g, rain)
            log.append((h, th, q, g, rain))
            if k == 96:
                break
            litres += q * 15
            wh += pump_electrical(q)["P"] * 0.25
            th += (q * 15 / AREA + rain * 0.25 - etc * 0.25) / ZR - kdrain * th * 0.25
        out[kind] = dict(L=litres, Wh=wh, end=th, log=log)
    return out
