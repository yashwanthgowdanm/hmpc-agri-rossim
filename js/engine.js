/* HMPC irrigation robot: simulation engine.
 * Plain JavaScript, no dependencies. Runs in the browser (window.HMPC) and in Node (require).
 * Everything the web page, the tests and the video show comes from this file.
 *
 * Units: time h or s as named, water depth mm, volume L, flow L/min, theta m3/m3, power W.
 * On the 100 m2 plot 1 mm of water is 100 L; over the 0.5 m root zone 1 mm is 0.002 m3/m3.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HMPC = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

  /* ---------- geometry of the plot ---------- */
  const BEDS = 5, CELLS = 5, CELL = 2;            // 5 beds x 5 cells, each 2 m x 2 m
  const NZ = BEDS * CELLS, CELL_AREA = CELL * CELL, AREA = NZ * CELL_AREA;
  const ZR = 500;                                 // root zone, mm (paper Table I: 0.5 m)
  const HEAD_Y = -6.6;                            // south headland lane, m
  const DOCK = { x: -7.6, y: HEAD_Y };
  const bedX = b => (b - (BEDS - 1) / 2) * CELL;
  const cellY = c => (c - (CELLS - 1) / 2) * CELL;

  /* ---------- crops (FAO-56 Tables 11 and 12) and soils ---------- */
  // kc: initial, mid, end. days: initial, development, mid, late. h: height m. p: depletion fraction (Table 22).
  const CROPS = {
    maize:   { name: 'Maize',   kc: [0.3, 1.2, 0.6],   days: [30, 40, 50, 30], h: 2.0, p: 0.55 },
    tomato:  { name: 'Tomato',  kc: [0.6, 1.15, 0.8],  days: [30, 40, 45, 30], h: 0.6, p: 0.40 },
    soybean: { name: 'Soybean', kc: [0.4, 1.15, 0.5],  days: [20, 30, 60, 25], h: 0.8, p: 0.50 },
    wheat:   { name: 'Wheat',   kc: [0.3, 1.15, 0.3],  days: [20, 25, 60, 30], h: 1.0, p: 0.55 },
    potato:  { name: 'Potato',  kc: [0.5, 1.15, 0.75], days: [25, 30, 45, 30], h: 0.6, p: 0.35 },
    cotton:  { name: 'Cotton',  kc: [0.35, 1.15, 0.6], days: [30, 50, 60, 55], h: 1.3, p: 0.65 },
    lettuce: { name: 'Lettuce', kc: [0.7, 1.0, 0.95],  days: [20, 30, 15, 10], h: 0.3, p: 0.30 }
  };
  // inf: basic infiltration rate mm/h (middle of FAO ranges). kd: drainage of water above field capacity, 1/h (assumed).
  const SOILS = {
    sandy: { name: 'Sandy loam', fc: 0.23, wp: 0.11, sat: 0.42, inf: 25,  kd: 0.10 },
    loam:  { name: 'Loam',       fc: 0.30, wp: 0.15, sat: 0.45, inf: 15,  kd: 0.05 },
    clay:  { name: 'Clay loam',  fc: 0.35, wp: 0.20, sat: 0.48, inf: 7.5, kd: 0.02 }
  };
  function kc(cropId, day) {
    const c = CROPS[cropId], [a, b, m, l] = c.days, [k0, k1, k2] = c.kc;
    if (day <= a) return k0;
    if (day <= a + b) return k0 + (k1 - k0) * (day - a) / b;
    if (day <= a + b + m) return k1;
    return k1 + (k2 - k1) * Math.min(1, (day - a - b - m) / l);
  }
  function cropHeight(cropId, day) {
    const c = CROPS[cropId], [a, b] = c.days;
    return c.h * (0.08 + 0.92 * clamp((day - a * 0.4) / (a * 0.6 + b), 0, 1));
  }

  /* ---------- evapotranspiration: FAO-56 Penman-Monteith, hourly form (paper eq. 6) ---------- */
  const es = T => 0.6108 * Math.exp(17.27 * T / (T + 237.3));
  // G W/m2, T C, RH %, u2 m/s, clearSky = G / clear-sky G (0.3..1). Returns mm/h.
  function et0(G, T, RH, u2, clearSky) {
    const eT = es(T), ea = eT * RH / 100, day = G > 5;
    const Rs = G * 0.0036;                                    // MJ/m2/h
    const Rnl = 2.043e-10 * Math.pow(T + 273.16, 4) * (0.34 - 0.14 * Math.sqrt(ea)) *
                (1.35 * clamp(clearSky, 0.3, 1) - 0.35);
    const Rn = 0.77 * Rs - Rnl, Gs = Rn * (day ? 0.1 : 0.5);
    return et0Rn(Rn, Gs, T, eT, ea, u2);
  }
  function et0Rn(Rn, Gs, T, eT, ea, u2) {
    const D = 4098 * eT / Math.pow(T + 237.3, 2), g = 0.0673;
    return Math.max(0, (0.408 * D * (Rn - Gs) + g * 37 / (T + 273) * u2 * (eT - ea)) / (D + g * (1 + 0.34 * u2)));
  }

  /* ---------- pump motor (paper eqs. 1-3) ---------- */
  // R and Kt are the paper's. The rest are not given there: chosen so 20 and 15 L/min draw the
  // power implied by the paper's energy totals (about 73 W and 56 W).
  const MOTOR = { R: 1.2, L: 1.5e-3, Kt: 0.15, Ke: 0.15, J: 1.5e-3, B: 2e-4, tau0: 0.509, k2: 3.7e-6, Kflow: 0.2, Vnom: 24 };
  function pumpElectrical(Q, m) {
    m = m || MOTOR;
    if (Q <= 0) return { V: 0, i: 0, P: 0, w: 0 };
    const w = Q / m.Kflow, i = (m.B * w + m.tau0 + m.k2 * w * w) / m.Kt, V = m.R * i + m.Ke * w;
    return { V, i, P: V * i, w };
  }
  // One 1 kHz controller step. mode: 'pi' | 'paper' (alpha*Vff + PI) | 'robust' (paper + bus compensation).
  // st = {I, tauHat, wPrev}. Returns PWM duty 0..1.
  function innerLoop(st, wRef, w, i, vbus, mode, p, dt) {
    const m = MOTOR, e = wRef - w;
    const Vff = mode === 'pi' ? 0 : p.alpha * (m.R * (m.B * wRef + st.tauHat) / m.Kt + m.Ke * wRef);
    const raw = Vff + p.Kp * e + st.I;
    const vAssumed = mode === 'robust' ? Math.max(vbus, 1) : m.Vnom;   // robust divides by the measured bus
    const duty = clamp(raw / vAssumed, 0, 1);
    if (!((duty >= 1 && e > 0) || (duty <= 0 && e < 0))) st.I += p.Ki * e * dt;       // anti-windup
    if (mode !== 'pi') {                                              // slow load-torque observer (the adaptive part)
      const tau = m.Kt * i - m.B * w - m.J * (w - st.wPrev) / dt;
      st.tauHat += (clamp(tau, 0, 1.5) - st.tauHat) * dt / 0.15;
    }
    st.wPrev = w;
    return duty;
  }
  const INNER = { Kp: 0.01, Ki: 0.11, alpha: 0.7 };
  // Millisecond simulation of the pump. vbus(t), qref(t), clog(t) are functions of seconds.
  function motorSim(o) {
    const m = MOTOR, dt = 1e-4, N = Math.round(o.T / dt), p = Object.assign({}, INNER, o.params);
    const wr0 = o.steady ? o.qref(0) / m.Kflow : 0, s0 = pumpElectrical(o.steady ? o.qref(0) : 0);
    const st = { I: 0, tauHat: m.tau0, wPrev: wr0 };
    if (o.steady) {
      const tl = m.tau0 + m.k2 * wr0 * wr0;
      st.tauHat = tl;
      st.I = s0.V - (o.mode === 'pi' ? 0 : p.alpha * (m.R * (m.B * wr0 + tl) / m.Kt + m.Ke * wr0));
    }
    let w = wr0, i = s0.i, duty = o.steady ? s0.V / m.Vnom : 0;
    const out = { t: [], q: [], qref: [], v: [], vbus: [] }, every = Math.round((o.sample || 0.01) / dt);
    for (let k = 0; k <= N; k++) {
      const t = k * dt, vb = o.vbus(t), qr = o.qref(t);
      if (k % 10 === 0) duty = innerLoop(st, qr / m.Kflow, w, i, vb, o.mode, p, 1e-3);
      const u = duty * vb;
      if (k % every === 0) { out.t.push(t); out.q.push(m.Kflow * w); out.qref.push(qr); out.v.push(u); out.vbus.push(vb); }
      const tl = w > 0.01 ? (m.tau0 + m.k2 * w * w) * (o.clog ? o.clog(t) : 1) : Math.min(m.tau0, Math.max(0, m.Kt * i));
      i += dt * (u - m.R * i - m.Ke * w) / m.L;
      if (i < 0) i = 0;
      w = Math.max(0, w + dt * (m.Kt * i - m.B * w - tl) / m.J);
    }
    return out;
  }

  /* ---------- random numbers (seeded, so every run can be repeated) ---------- */
  function rng(seed) {
    let a = seed >>> 0;
    const u = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    u.n = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
    return u;
  }

  /* ---------- scenario ---------- */
  const DEFAULTS = {
    seed: 7, days: 1,
    crop: 'maize', cropDay: 45, soil: 'loam', theta0: 0.20, patch: 0.5, targetFrac: 0.85,
    peakSun: 800, clouds: 0.25, tMin: 18, tMax: 32, rh: 40, wind: 2,
    storm: true, stormHour: 14, stormLen: 1, stormRate: 5, stormDay: 1,
    w1: 1, w2: 0.05, lookahead: 3, reliability: 0.7,
    qMax: 20, speed: 0.35, passDepth: 8, probeNoise: 0.01,
    pv: 200, battery: 480, soc0: 0.6
  };

  function makeWeather(c) {
    const n = c.days * 1440, r = rng(c.seed * 101 + 1);
    const w = { n, G: new Float32Array(n), T: new Float32Array(n), RH: new Float32Array(n), P: new Float32Array(n), clear: new Float32Array(n) };
    const ea = es(c.tMax) * c.rh / 100;
    let ar = 0, passing = 0, depth = 0;
    for (let i = 0; i < n; i++) {
      const h = (i % 1440) / 60, d = Math.floor(i / 1440) + 1;
      ar = 0.9 * ar + 0.436 * r.n();
      if (passing <= 0 && r() < c.clouds * 0.05) { passing = 5 + r() * 25; depth = 0.35 + 0.5 * r(); }
      if (passing > 0) passing--; else depth = 0;
      const sun = h > 6 && h < 18 ? Math.sin(Math.PI * (h - 6) / 12) : 0;
      let k = clamp(1 - depth * Math.min(1, c.clouds * 2) - 0.12 * c.clouds * Math.abs(ar) - 0.25 * Math.max(0, c.clouds - 0.6), 0.08, 1);
      const raining = c.storm && d === c.stormDay && h >= c.stormHour && h < c.stormHour + c.stormLen;
      let G = c.peakSun * sun * k;
      if (raining) { G = Math.min(G, 50); w.P[i] = c.stormRate; }
      w.G[i] = G; w.clear[i] = sun > 0.02 ? clamp(G / (c.peakSun * sun), 0.05, 1) : 0.7;
      w.T[i] = (c.tMin + c.tMax) / 2 + (c.tMax - c.tMin) / 2 * Math.cos(2 * Math.PI * (h - 15) / 24) - (raining ? 4 : 0);
      w.RH[i] = clamp(100 * ea / es(w.T[i]), 5, 100);
    }
    return w;
  }
  // Live disturbances from the page: change the weather from minute i on, for `len` minutes.
  function disturb(w, i, len, kind, rate) {
    for (let k = i; k < Math.min(w.n, i + len); k++) {
      if (kind === 'rain') { w.P[k] = rate; w.G[k] = Math.min(w.G[k], 50); w.clear[k] = 0.1; }
      else { w.G[k] *= 0.15; w.clear[k] *= 0.15; }
    }
  }

  /* ---------- soil: 25 cells, each a bucket with a wet surface ---------- */
  function makeField(c) {
    const r = rng(c.seed * 977 + 3), s = SOILS[c.soil], f = { s, theta: new Float64Array(NZ), pond: new Float64Array(NZ), inf: new Float64Array(NZ), et: new Float64Array(NZ) };
    const bump = () => { const a = r.n(), b = r.n(), p = r() * 6.28, q = r() * 6.28; return i => { const x = bedX(Math.floor(i / CELLS)) / 5, y = cellY(i % CELLS) / 5; return 0.6 * a * Math.sin(2 * x + p) + 0.6 * b * Math.sin(2.4 * y + q) + 0.35 * r.n(); }; };
    const b1 = bump(), b2 = bump(), b3 = bump(); let m = 0;
    for (let i = 0; i < NZ; i++) {
      f.theta[i] = b1(i) * 0.03 * c.patch; m += f.theta[i] / NZ;
      f.inf[i] = s.inf * clamp(1 + 0.35 * c.patch * b2(i), 0.4, 1.8);
      f.et[i] = clamp(1 + 0.20 * c.patch * b3(i), 0.6, 1.4);
    }
    for (let i = 0; i < NZ; i++) f.theta[i] = clamp(c.theta0 + f.theta[i] - m, s.wp + 0.005, s.sat);
    return f;
  }
  const MIN_PASS = 3;                              // mm; below this a trip is not worth the drive
  const PONDMAX = 10;                               // mm the furrow dikes hold before water runs off
  function stressKs(theta, s, p) {                  // FAO-56 eq. 84
    const taw = s.fc - s.wp; return clamp((theta - s.wp) / ((1 - p) * taw), 0, 1);
  }

  /* ---------- the MPC supervisor ---------- */
  // Finds pumping q[k] (mm per 15 min step) that minimises
  //   sum  w1 * (d[k+1]/10)^2  +  w2 * q[k] / (G[k]/1000 + 0.05)
  // with d[k+1] = d[k] + etc[k] - rain[k] - q[k],  0 <= q[k] <= qmax[k].
  // d is the root-zone deficit in mm. Accelerated projected gradient; no matrices, so it fits on an ESP32.
  const MPC_N = 96, MPC_ITERS = 300;
  function mpcSolve(d0, etc, rain, G, qmax, w1, w2, q0, iters) {
    const N = etc.length, q = new Float64Array(N), y = new Float64Array(N), prev = new Float64Array(N), g = new Float64Array(N), d = new Float64Array(N);
    const a = 2 * w1 / 100, step = 1 / (a * 0.41 * (N + 1) * (N + 1));
    for (let k = 0; k < N; k++) { q[k] = clamp(q0 ? q0[k] : 0, 0, qmax[k]); y[k] = q[k]; }
    let t = 1;
    for (let it = 0; it < (iters || MPC_ITERS); it++) {
      let x = d0; for (let k = 0; k < N; k++) { x += etc[k] - rain[k] - y[k]; d[k] = x; }
      let lam = 0; for (let k = N - 1; k >= 0; k--) { lam += a * d[k]; g[k] = w2 / (G[k] / 1000 + 0.05) - lam; }
      let dot = 0;
      for (let k = 0; k < N; k++) { prev[k] = q[k]; q[k] = clamp(y[k] - step * g[k], 0, qmax[k]); dot += (y[k] - q[k]) * (q[k] - prev[k]); }
      if (dot > 0) t = 1;                                             // restart momentum when it points uphill
      const t2 = (1 + Math.sqrt(1 + 4 * t * t)) / 2, b = (t - 1) / t2; t = t2;
      for (let k = 0; k < N; k++) y[k] = q[k] + b * (q[k] - prev[k]);
    }
    let x = d0, J = 0; for (let k = 0; k < N; k++) { x += etc[k] - rain[k] - q[k]; d[k] = x; J += w1 * x * x / 100 + w2 * q[k] / (G[k] / 1000 + 0.05); }
    return { q, d, J };
  }
  // The paper's supervisor (eqs. 9-10): one 15 min step ahead, trying every whole flow 0..Qmax.
  function paperMpc(theta, etcMm, G, P, target, qMax) {
    if (P > 0.5 || G < 100) return 0;                                 // rain rule, solar status check
    let best = 0, bestJ = Infinity;
    for (let Q = 0; Q <= qMax + 1e-9; Q++) {
      const th = theta + (Q * 15 / AREA - etcMm) / ZR, J = 1e4 * (th - target) * (th - target) + Q / (G + 1);
      if (J < bestJ) { bestJ = J; best = Q; }
    }
    return best;
  }

  // Mission layer: the bed that delivers the most water per second of work, or -1.
  // needs[25] in mm; x, y is where the rover stands.
  function pickBed(needs, x, y, qMax, speed, passDepth) {
    let best = -1, bs = 0;
    for (let b = 0; b < BEDS; b++) {
      let L = 0, far = -1;
      for (let c = 0; c < CELLS; c++) { const n = needs[b * CELLS + c]; if (n >= MIN_PASS) { L += Math.min(n, passDepth) * CELL_AREA; far = c; } }
      if (far < 0) continue;
      const sec = L / qMax * 60 + (2 * (cellY(far) - HEAD_Y) + Math.abs(x - bedX(b)) + Math.abs(y - HEAD_Y)) / speed;
      if (L / sec > bs) { bs = L / sec; best = b; }
    }
    return best;
  }

  /* ---------- one system on one copy of the field ---------- */
  // kind: 'timer' | 'threshold' | 'paper' (fixed sprinklers, one probe) | 'robot'
  class System {
    constructor(kind, c, weather) {
      this.kind = kind; this.c = c; this.w = weather; this.f = makeField(c); this.r = rng(c.seed * 31 + 11);
      this.t = 0; this.Q = 0; this.Qref = 0; this.crop = CROPS[c.crop]; this.target = c.targetFrac * SOILS[c.soil].fc;
      this.m = { water: 0, pumpWh: 0, driveWh: 0, elecWh: 0, rain: 0, drain: 0, runoff: 0, eta: 0, etc: 0, dryH: 0, distance: 0, maxLat: 0, blockedMin: 0 };
      this.log = []; this.probe = this.f.theta[12]; this.on = false; this.stored0 = this.stored();
      if (kind === 'robot') this.initRobot();
    }
    stored() { let s = 0; for (let i = 0; i < NZ; i++) s += (this.f.theta[i] * ZR + this.f.pond[i]) * CELL_AREA; return s; }
    now() { return Math.min(this.w.n - 1, Math.floor(this.t / 60)); }
    kcNow(tSec) { return kc(this.c.crop, this.c.cropDay + Math.floor(tSec / 86400)); }
    etcRate(min) { const w = this.w; return this.kcNow(min * 60) * et0(w.G[min], w.T[min], w.RH[min], this.c.wind, w.clear[min]); }
    get done() { return this.t >= this.w.n * 60; }

    /* soil, once a minute */
    soilMinute(i) {
      const f = this.f, s = f.s, dt = 1 / 60, P = this.w.P[i], etc = this.etcRate(i), m = this.m; let dry = 0;
      for (let z = 0; z < NZ; z++) {
        f.pond[z] += P * dt;
        const q = Math.min(f.pond[z], f.inf[z] * dt, Math.max(0, (s.sat - f.theta[z]) * ZR));
        f.pond[z] -= q; f.theta[z] += q / ZR;
        if (f.pond[z] > PONDMAX) { m.runoff += (f.pond[z] - PONDMAX) * CELL_AREA; f.pond[z] = PONDMAX; }
        const e = etc * f.et[z] * dt, k = stressKs(f.theta[z], s, this.crop.p), a = e * k;
        m.etc += e * CELL_AREA; m.eta += a * CELL_AREA;
        const dr = Math.max(0, f.theta[z] - s.fc) * s.kd * dt;
        f.theta[z] -= a / ZR + dr; m.drain += dr * ZR * CELL_AREA;
        if (k < 1) dry += dt / NZ;
      }
      m.rain += P * dt * AREA; m.dryH += dry;
    }
    mean() { let s = 0; for (const t of this.f.theta) s += t; return s / NZ; }
    uniformity() { const a = this.mean(); let s = 0; for (const t of this.f.theta) s += Math.abs(t - a); return 1 - s / (NZ * a); }

    /* advance dt = 1 s */
    step() {
      if (this.done) return;
      const i = this.now(), sec = this.t % 60 === 0;
      if (sec) {
        if (this.t % 900 === 0) this.supervise(i);
        if (this.kind !== 'robot') this.fixedMinute(i);
        this.soilMinute(i);
        if (this.t % 300 === 0) this.record(i);
      }
      if (this.kind === 'robot') this.robotSecond(i);
      this.t += 1;
    }
    record(i) {
      let lo = 1, hi = 0; for (const t of this.f.theta) { if (t < lo) lo = t; if (t > hi) hi = t; }
      this.log.push({ h: this.t / 3600, th: this.mean(), lo, hi, Q: this.kind === 'robot' ? (this.qAcc || 0) / 5 : this.Q, L: this.m.water, Wh: this.energy(), soc: this.soc, G: this.w.G[i], P: this.w.P[i] });
      this.qAcc = 0;
    }
    energy() { return this.m.pumpWh + this.m.driveWh + this.m.elecWh; }

    supervise(i) {
      if (this.kind === 'robot') return this.robotSupervise(i);
      const th = this.probe = this.f.theta[12] + this.r.n() * this.c.probeNoise * 0.3;     // one probe, mid field
      const h = (this.t / 3600) % 24;
      if (this.kind === 'timer') this.Qref = h >= 9 && h < 17 ? 15 : 0;
      if (this.kind === 'threshold') {
        if (th < this.target - 0.02) this.on = true; if (th >= this.target) this.on = false;
        if (this.w.G[i] < 100 && this.w.P[i] === 0) { this.Qref = 0; return; }              // solar pump: needs sun, but does not notice rain
        this.Qref = this.on ? 15 : 0;
      }
      if (this.kind === 'paper') this.Qref = paperMpc(th, this.etcRate(i) * 0.25, this.w.G[i], this.w.P[i], this.target, this.c.qMax);
    }
    fixedMinute() {
      this.Q = this.Qref; if (!this.Q) return;
      const mm = this.Q / AREA; for (let z = 0; z < NZ; z++) this.f.pond[z] += mm;
      this.m.water += this.Q; this.m.pumpWh += pumpElectrical(this.Q).P / 60;
    }

    /* ================= the robot ================= */
    initRobot() {
      this.x = DOCK.x; this.y = DOCK.y; this.lat = 0; this.latHat = 0; this.steer = 0; this.v = 0;
      this.soc = this.c.soc0; this.mode = 'docked'; this.why = 'Night: waiting for the dawn survey'; this.queue = []; this.credit = 0; this.dip = 0;
      this.est = new Float64Array(NZ).fill(this.c.theta0 + 0.01); this.var = new Float64Array(NZ).fill(9e-4); this.estPond = new Float64Array(NZ);
      this.plan = null; this.rainSeen = false; this.surveyed = -1; this.lastProbe = -1; this.cell = -1; this.pvW = 0; this.loadW = 0; this.probes = 0;
      this.fault = { probe: false, clog: false }; this.events = [];
    }
    say(s) { this.events.push({ t: this.t, s }); if (this.events.length > 60) this.events.shift(); this.why = s; }

    forecast(i) {                                      // what the robot believes about the next 24 h, 15 min steps
      const N = MPC_N, etc = new Float64Array(N), rain = new Float64Array(N), G = new Float64Array(N), qmax = new Float64Array(N);
      for (let k = 0; k < N; k++) {
        const j = (i + k * 15 + 7), h = (j / 60) % 24, sun = h > 6 && h < 18 ? Math.sin(Math.PI * (h - 6) / 12) : 0;
        // Sun and temperature: yesterday's shape. The first step uses the live sensors.
        G[k] = k === 0 ? this.w.G[i] : this.c.peakSun * sun * (1 - 0.35 * this.c.clouds);
        const T = (this.c.tMin + this.c.tMax) / 2 + (this.c.tMax - this.c.tMin) / 2 * Math.cos(2 * Math.PI * (h - 15) / 24);
        const RH = clamp(100 * es(this.c.tMax) * this.c.rh / 100 / es(T), 5, 100);
        etc[k] = this.kcNow(this.t + k * 900) * et0(G[k], T, RH, this.c.wind, 1 - 0.35 * this.c.clouds) * 0.25;
        if (k * 0.25 < this.c.lookahead) for (let u = 0; u < 15; u++) { const q = i + k * 15 + u; if (q < this.w.n) rain[k] += this.w.P[q] / 60 * this.c.reliability; }
        const raining = k === 0 ? this.w.P[i] > 0.5 : rain[k] > 0.125 * this.c.reliability;
        qmax[k] = raining ? 0 : this.c.qMax * 15 / AREA * 0.8;           // 0.8: share of time spent watering, not driving
      }
      return { etc, rain, G, qmax };
    }
    deficit(z) { return Math.max(0, (this.target - this.est[z]) * ZR - this.estPond[z]); }
    robotSupervise(i) {
      const fc = this.forecast(i); let d0 = 0; for (let z = 0; z < NZ; z++) d0 += this.deficit(z) / NZ;
      let q0 = null; if (this.plan) { q0 = new Float64Array(MPC_N); q0.set(this.plan.q.subarray(1)); }
      const s = mpcSolve(d0, fc.etc, fc.rain, fc.G, fc.qmax, this.c.w1, this.c.w2, q0);
      this.plan = { q: s.q, d: s.d, G: fc.G, rain: fc.rain, etc: fc.etc, t: this.t, d0 };
      this.Qref = s.q[0] * AREA / 15;                                  // average flow asked for, L/min
      this.credit = clamp(this.credit, -40, 60) + s.q[0] * AREA;       // litres the rover may spend
      if (s.q[0] < 1e-3 && this.credit > 0) this.credit = 0;
      let rainAhead = 0; for (const r of fc.rain) rainAhead += r;
      this.rainAhead = rainAhead;
    }
    needs(z) { const d = this.deficit(z) - this.rainHold(); return this.estPond[z] > 2 ? 0 : d; }
    rainHold() { return Math.min(this.rainAhead || 0, 10); }          // leave room for rain that is likely soon

    go(x, y, extra) { this.queue.push(Object.assign({ x, y }, extra)); }
    toHeadland() { if (this.y > HEAD_Y + 0.01) this.go(this.x, HEAD_Y); }
    choose() {                                                         // mission layer: what next?
      const i = this.now(), h = (this.t / 3600) % 24, day = Math.floor(this.t / 86400), P = this.w.P[i];
      if (P > 0.5) { if (!this.rainSeen) this.say('Rain on the gauge: pump off, back to the dock'); this.rainSeen = true; return this.home('rain'); }
      if (this.soc < 0.2 || (this.mode === 'charging' && this.soc < 0.35)) { if (this.mode !== 'charging') this.say('Battery low: charging at the dock'); return this.home('charging'); }
      if (this.rainSeen) { this.rainSeen = false; this.surveyed = day - 1; }
      if (this.surveyed < day && h >= 5.75) {
        this.surveyed = day; this.mode = 'survey'; this.say('Survey: probing all 25 cells');
        for (let b = 0; b < BEDS; b++) { this.go(bedX(b), HEAD_Y); for (let c = 0; c < CELLS; c++) this.go(bedX(b), cellY(c), { dip: b * CELLS + c }); this.go(bedX(b), HEAD_Y); }
        return;
      }
      if (this.surveyed === day && this.credit > 5) {
        const best = pickBed(Array.from({ length: NZ }, (_, z) => this.needs(z)), this.x, this.y, this.c.qMax, this.c.speed, this.c.passDepth);
        if (best >= 0) {
          const list = []; for (let c = CELLS - 1; c >= 0; c--) if (this.needs(best * CELLS + c) >= MIN_PASS) list.push(c);
          this.mode = 'watering'; this.say('Watering bed ' + (best + 1) + ': ' + list.length + (list.length > 1 ? ' cells' : ' cell'));
          this.toHeadland(); this.go(bedX(best), HEAD_Y);
          for (const c of list) { this.go(bedX(best), cellY(c) + CELL / 2, {}); this.go(bedX(best), cellY(c) - CELL / 2, { water: best * CELLS + c }); }
          this.go(bedX(best), HEAD_Y); return;
        }
      }
      const night = h < 5.75 || h > 18.5;
      const s = night ? 'Night: parked' : this.estPond.some(p => p > 1) ? 'Waiting for the last pass to soak in' : this.rainHold() > 0.5 ? 'Holding back: rain is likely soon' : 'Soil on target: parked';
      if (this.why !== s) this.say(s);
      this.home('docked');
    }
    home(mode) { this.mode = mode; if (Math.abs(this.x - DOCK.x) + Math.abs(this.y - DOCK.y) > 0.05) { this.toHeadland(); this.go(DOCK.x, DOCK.y); } }

    robotSecond(i) {
      const c = this.c, w = this.w, f = this.f; let P = 0; this.Q = 0; this.v = 0; this.cell = -1;
      if (w.P[i] > 0.5 && !this.rainSeen && this.mode !== 'docked') { this.queue.length = 0; this.choose(); }
      if (this.dip > 0) { this.dip--; if (this.dip === 0) this.measure(this.dipCell); }
      else if (!this.queue.length) { if (this.t % 30 === 0) this.choose(); }
      else {
        const g = this.queue[0], dx = g.x - this.x, dy = g.y - this.y, dist = Math.abs(dx) + Math.abs(dy); let v = c.speed;
        if (g.water !== undefined) {
          if (g.depth === undefined) g.depth = Math.min(this.needs(g.water), c.passDepth);
          if (g.depth < 0.5 || this.credit <= -20) { this.queue.shift(); return; }
          const Q = c.qMax * (this.fault.clog ? 0.6 : 1);
          v = Math.min(c.speed, Q / 60 / (CELL * g.depth));            // speed sets the depth: L/s / (m * mm)
          const use = Math.min(1, dist / v), L = Q / 60 * use;
          this.Q = Q; this.cell = g.water; f.pond[g.water] += L / CELL_AREA; this.estPond[g.water] += L / CELL_AREA;
          this.m.water += L; this.credit -= L; this.qAcc = (this.qAcc || 0) + L;
          const e = pumpElectrical(Q).P * (this.fault.clog ? 1.3 : 1); P += e; this.m.pumpWh += e / 3600;
        }
        const want = Math.abs(dy) > 0.001 && Math.abs(dx) < 0.001 ? 0 : 90;     // four-wheel steering: 0 along the bed, 90 crab
        if (dist > 0.01 && Math.abs(this.steer - want) > 1 && this.Q === 0) { this.steer += clamp(want - this.steer, -45, 45); P += 25; this.m.driveWh += 25 / 3600; }
        else {
          const mv = Math.min(dist, v); this.v = mv;
          if (Math.abs(dx) > 0.001) this.x += Math.sign(dx) * Math.min(Math.abs(dx), mv); else this.y += Math.sign(dy) * Math.min(Math.abs(dy), mv);
          this.m.distance += mv; this.guide(mv);
          if (dist > 0.001) { const e = 12 + 55 * mv; P += e; this.m.driveWh += e / 3600; }     // about 60 kg on soft soil
          if (dist - mv < 0.005) { this.x = g.x; this.y = g.y; this.queue.shift(); if (g.dip !== undefined) { this.dip = 8; this.dipCell = g.dip; } }
        }
      }
      const idle = this.mode === 'docked' && this.Q === 0 && !this.queue.length, el = idle ? 1.2 : 6; P += el; this.m.elecWh += el / 3600;
      this.pvW = c.pv * w.G[i] / 1000 * 0.85; this.loadW = P;
      this.soc = clamp(this.soc + (this.pvW - P) / 3600 / c.battery, 0, 1);
      if (this.t % 60 === 0) this.observe(i);
    }
    // Lane keeping: wheel slip pushes the rover sideways, the bed-end tags show the true offset.
    guide(d) {
      if (!d) return;
      this.lat += 0.012 * Math.sqrt(d) * this.r.n() - 0.5 * this.latHat * d;
      this.latHat += -0.5 * this.latHat * d + (this.lat - this.latHat) * Math.min(1, 0.6 * d) + 0.002 * this.r.n();
      this.m.maxLat = Math.max(this.m.maxLat, Math.abs(this.lat));
    }
    // Soil observer: between dips each cell is carried forward with the same water balance the MPC uses.
    observe(i) {
      const s = SOILS[this.c.soil], e = this.etcRate(i) / 60, P = this.w.P[i] / 60;
      for (let z = 0; z < NZ; z++) {
        this.estPond[z] += P; const q = Math.min(this.estPond[z], s.inf / 60); this.estPond[z] -= q;
        this.est[z] += (q - e * stressKs(this.est[z], s, this.crop.p)) / ZR - Math.max(0, this.est[z] - s.fc) * s.kd / 60;
        this.var[z] += 2e-9 + 4e-8 * (q > 0);
      }
    }
    measure(z) {
      this.lastProbe = z; this.probes++;
      const y = this.fault.probe ? 0.02 : this.f.theta[z] + this.r.n() * this.c.probeNoise, R = Math.max(1e-6, this.c.probeNoise ** 2);
      if (y < 0.05 || y > 0.6) { if (!this.badSaid) this.say('Probe reading impossible: ignoring it, using the water balance'); this.badSaid = true; return; }
      this.badSaid = false;
      const K = this.var[z] / (this.var[z] + R); this.est[z] += K * (y - this.est[z]); this.var[z] *= 1 - K;
    }
  }

  function runAll(cfg, kinds) {
    const c = Object.assign({}, DEFAULTS, cfg), w = makeWeather(c), out = {};
    for (const k of kinds || ['timer', 'threshold', 'paper', 'robot']) { const s = new System(k, c, w); while (!s.done) s.step(); s.record(w.n - 1); out[k] = s; }
    return out;
  }

  /* ---------- the paper's own 24 h scenario, with the paper's own soil law ---------- */
  // D = kdrain * theta (eq. 5); kdrain is not in the paper, 0.0035 1/h is read off the night-time slope of Fig. 3.
  function paperDay(o) {
    o = Object.assign({ kdrain: 0.0035, etScale: 0, seed: 3 }, o);
    const r = rng(o.seed), run = kind => {
      let th = 0.20, L = 0, Wh = 0; const log = [];
      for (let k = 0; k <= 96; k++) {
        const h = k / 4, sun = h > 6 && h < 18 ? Math.sin(Math.PI * (h - 6) / 12) : 0, rain = h >= 14 && h < 15 ? 5 : 0;
        const G = rain ? 50 : 800 * sun, etc = o.etScale * sun;
        const Q = kind === 'timer' ? (h >= 9 && h < 17 ? 15 : 0) : paperMpc(th, etc * 0.25 + o.kdrain * th * 0.25 * ZR, G, rain, 0.255, 20);
        log.push({ h, th, Q, G, rain }); if (k === 96) break;
        L += Q * 15; Wh += pumpElectrical(Q).P * 0.25;
        th += (Q * 15 / AREA + rain * 0.25 - etc * 0.25) / ZR - o.kdrain * th * 0.25;
      }
      return { L, Wh, log, end: th, peak: Math.max(...log.map(a => a.th)) };
    };
    return { timer: run('timer'), mpc: run('mpc') };
  }

  return { BEDS, CELLS, CELL, NZ, CELL_AREA, AREA, ZR, HEAD_Y, DOCK, bedX, cellY, CROPS, SOILS, MOTOR, INNER, DEFAULTS, MPC_N, MPC_ITERS, PONDMAX,
    clamp, rng, kc, cropHeight, es, et0, et0Rn, pumpElectrical, innerLoop, motorSim, makeWeather, disturb, makeField, stressKs, mpcSolve, paperMpc, pickBed, System, runAll, paperDay };
});
