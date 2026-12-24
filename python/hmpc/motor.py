"""Pump motor (paper eqs. 1-3) and the 1 kHz inner loop (eqs. 11-12)."""
from dataclasses import dataclass

import numpy as np

# R and Kt come from the paper. The others are assumptions; see docs/REVIEW.md.
MOTOR = dict(R=1.2, L=1.5e-3, Kt=0.15, Ke=0.15, J=1.5e-3, B=2e-4, tau0=0.509, k2=3.7e-6, Kflow=0.2, Vnom=24.0)
INNER = dict(Kp=0.01, Ki=0.11, alpha=0.7)


def pump_electrical(q):
    """Steady voltage, current and power to pump q L/min."""
    m = MOTOR
    if q <= 0:
        return dict(V=0.0, i=0.0, P=0.0)
    w = q / m["Kflow"]
    i = (m["B"] * w + m["tau0"] + m["k2"] * w * w) / m["Kt"]
    v = m["R"] * i + m["Ke"] * w
    return dict(V=v, i=i, P=v * i)


@dataclass
class InnerLoop:
    """mode: 'pi', 'paper' (feedforward + PI) or 'robust' (paper + bus-voltage compensation)."""
    mode: str = "robust"
    Kp: float = INNER["Kp"]
    Ki: float = INNER["Ki"]
    alpha: float = INNER["alpha"]
    integral: float = 0.0
    tau_hat: float = MOTOR["tau0"]
    w_prev: float = 0.0

    def step(self, w_ref, w, i, vbus, dt=1e-3):
        m = MOTOR
        e = w_ref - w
        vff = 0.0
        if self.mode != "pi":
            vff = self.alpha * (m["R"] * (m["B"] * w_ref + self.tau_hat) / m["Kt"] + m["Ke"] * w_ref)
        raw = vff + self.Kp * e + self.integral
        assumed = max(vbus, 1.0) if self.mode == "robust" else m["Vnom"]
        duty = min(1.0, max(0.0, raw / assumed))
        if not ((duty >= 1 and e > 0) or (duty <= 0 and e < 0)):
            self.integral += self.Ki * e * dt
        if self.mode != "pi":
            tau = m["Kt"] * i - m["B"] * w - m["J"] * (w - self.w_prev) / dt
            self.tau_hat += (min(1.5, max(0.0, tau)) - self.tau_hat) * dt / 0.15
        self.w_prev = w
        return duty


def motor_sim(mode, seconds, qref, vbus):
    """Cold start. qref and vbus are functions of time. Returns t, flow (every 10 ms)."""
    m, dt = MOTOR, 1e-4
    ctl, w, i, duty = InnerLoop(mode), 0.0, 0.0, 0.0
    ts, qs = [], []
    for k in range(round(seconds / dt) + 1):
        t = k * dt
        vb = vbus(t)
        if k % 10 == 0:
            duty = ctl.step(qref(t) / m["Kflow"], w, i, vb)
        if k % 100 == 0:
            ts.append(t)
            qs.append(m["Kflow"] * w)
        load = m["tau0"] + m["k2"] * w * w if w > 0.01 else min(m["tau0"], max(0.0, m["Kt"] * i))
        i = max(0.0, i + dt * (duty * vb - m["R"] * i - m["Ke"] * w) / m["L"])
        w = max(0.0, w + dt * (m["Kt"] * i - m["B"] * w - load) / m["J"])
    return np.array(ts), np.array(qs)
