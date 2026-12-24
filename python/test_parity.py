"""Python must agree with the JavaScript engine, and the MPC with an independent solver."""
import json
from pathlib import Path

import numpy as np
import pytest
from scipy.optimize import lsq_linear, minimize

import hmpc

V = json.loads((Path(__file__).resolve().parents[1] / "tests" / "vectors.json").read_text())


def test_et0():
    for *a, want in V["et0"]:
        assert hmpc.et0(*a) == pytest.approx(want, abs=1e-9)


def test_kc_and_pump():
    for crop, day, want in V["kc"]:
        assert hmpc.kc(crop, day) == pytest.approx(want, abs=1e-12)
    for q, v, i, p in V["pump"]:
        e = hmpc.pump_electrical(q)
        assert (e["V"], e["i"], e["P"]) == pytest.approx((v, i, p), abs=1e-9)


def test_mpc_matches_js():
    for m in V["mpc"]:
        s = hmpc.mpc_solve(m["d0"], m["etc"], m["rain"], m["G"], m["qm"], m["w1"], m["w2"])
        assert np.allclose(s["q"], m["q"], atol=1e-6)


def test_mpc_is_optimal():
    """Compare the cost with SciPy's bounded solver."""
    for m in V["mpc"]:
        n, etc, rain, qm = 96, np.array(m["etc"]), np.array(m["rain"]), np.array(m["qm"])
        c = m["w2"] / (np.array(m["G"]) / 1000 + 0.05)
        base = m["d0"] + np.cumsum(etc - rain)
        tri = np.tril(np.ones((n, n)))

        def cost(q):
            d = base - np.cumsum(q)
            return m["w1"] * d @ d / 100 + c @ q, -2 * m["w1"] / 100 * np.cumsum(d[::-1])[::-1] + c

        start = lsq_linear(tri, base, bounds=(0, qm + 1e-9)).x
        best = minimize(cost, start, jac=True, bounds=[(0, b) for b in qm], method="L-BFGS-B",
                        options=dict(maxiter=20000, maxfun=200000, ftol=1e-14, gtol=1e-9)).fun
        assert m["J"] <= best * 1.005 + 1e-3


def test_pick_and_loop():
    for needs, x, y, want in V["pick"]:
        assert hmpc.pick_bed(needs, x, y) == want
    for run in V["loop"]:
        ctl = hmpc.InnerLoop(run["mode"])
        for wr, w, i, vb, want in run["rows"]:
            assert ctl.step(wr, w, i, vb) == pytest.approx(want, abs=1e-9)


def test_cloud():
    sag = {m: hmpc.motor_sim(m, 9, lambda t: 15, lambda t: 17 if t > 7 else 24)[1][705:].min() for m in ("pi", "robust")}
    assert sag["pi"] < 11 and sag["robust"] > 14.5
