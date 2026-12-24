"""Supervisors: the paper's one-step search and the upgraded 24 h receding-horizon planner."""
import math

import numpy as np

MPC_N, MPC_ITERS = 96, 300
AREA, ZR = 100.0, 500.0          # m2, mm
HEAD_Y, MIN_PASS, CELL_AREA = -6.6, 3.0, 4.0


def mpc_solve(d0, etc, rain, sun, qmax, w1=1.0, w2=0.05, q0=None, iters=MPC_ITERS):
    """Pumping q[k] in mm per 15 min that minimises
        sum w1 (d[k+1]/10)^2 + w2 q[k] / (sun[k]/1000 + 0.05),
    with d[k+1] = d[k] + etc[k] - rain[k] - q[k] and 0 <= q <= qmax.
    Accelerated projected gradient, as on the robot."""
    etc, rain, sun, qmax = (np.asarray(v, float) for v in (etc, rain, sun, qmax))
    n = len(etc)
    q = np.clip(np.zeros(n) if q0 is None else np.asarray(q0, float), 0, qmax)
    y, t = q.copy(), 1.0
    a = 2 * w1 / 100
    step = 1 / (a * 0.41 * (n + 1) ** 2)
    price = w2 / (sun / 1000 + 0.05)
    for _ in range(iters):
        d = d0 + np.cumsum(etc - rain - y)
        grad = price - a * np.cumsum(d[::-1])[::-1]
        prev, q = q, np.clip(y - step * grad, 0, qmax)
        if np.dot(y - q, q - prev) > 0:
            t = 1.0
        t2 = (1 + math.sqrt(1 + 4 * t * t)) / 2
        y = q + (t - 1) / t2 * (q - prev)
        t = t2
    d = d0 + np.cumsum(etc - rain - q)
    return dict(q=q, d=d, J=float(np.sum(w1 * d * d / 100 + price * q)))


def paper_mpc(theta, etc_mm, sun, rain, target=0.255, qmax=20):
    """Paper eqs. 9-10: one 15 min step ahead, every whole flow from 0 to qmax."""
    if rain > 0.5 or sun < 100:
        return 0
    best, best_j = 0, math.inf
    for q in range(int(qmax) + 1):
        th = theta + (q * 15 / AREA - etc_mm) / ZR
        j = 1e4 * (th - target) ** 2 + q / (sun + 1)
        if j < best_j:
            best, best_j = q, j
    return best


def pick_bed(needs, x, y, qmax=20.0, speed=0.35, pass_depth=8.0):
    """Mission layer: the bed that delivers most water per second of work, or -1."""
    best, best_s = -1, 0.0
    for b in range(5):
        row = [(c, needs[b * 5 + c]) for c in range(5) if needs[b * 5 + c] >= MIN_PASS]
        if not row:
            continue
        litres = sum(min(n, pass_depth) for _, n in row) * CELL_AREA
        far = row[-1][0]
        drive = 2 * ((far - 2) * 2 - HEAD_Y) + abs(x - (b - 2) * 2) + abs(y - HEAD_Y)
        s = litres / (litres / qmax * 60 + drive / speed)
        if s > best_s:
            best, best_s = b, s
    return best
