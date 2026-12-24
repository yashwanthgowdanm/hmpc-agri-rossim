// HMPC controller core: the maths of js/engine.js in single precision, no Arduino calls,
// so it can be compiled and tested on a PC (firmware/test/test_core.cpp).
#pragma once
#include <math.h>

namespace hmpc {
constexpr int BEDS = 5, CELLS = 5, NZ = BEDS * CELLS, N = 96;
constexpr float CELL = 2.0f, CELL_AREA = 4.0f, AREA = 100.0f, ZR = 500.0f, HEAD_Y = -6.6f, MIN_PASS = 3.0f;
inline float clampf(float x, float a, float b) { return x < a ? a : (x > b ? b : x); }
inline float bedX(int b) { return (b - 2) * CELL; }
inline float cellY(int c) { return (c - 2) * CELL; }

// ---------- crop water use (FAO-56 Penman-Monteith, hourly) ----------
struct Crop { const char *name; float kc[3]; int days[4]; float p; };
const Crop CROPS[] = {
    {"maize", {0.3f, 1.2f, 0.6f}, {30, 40, 50, 30}, 0.55f},   {"tomato", {0.6f, 1.15f, 0.8f}, {30, 40, 45, 30}, 0.40f},
    {"soybean", {0.4f, 1.15f, 0.5f}, {20, 30, 60, 25}, 0.50f}, {"wheat", {0.3f, 1.15f, 0.3f}, {20, 25, 60, 30}, 0.55f},
    {"potato", {0.5f, 1.15f, 0.75f}, {25, 30, 45, 30}, 0.35f}, {"cotton", {0.35f, 1.15f, 0.6f}, {30, 50, 60, 55}, 0.65f},
    {"lettuce", {0.7f, 1.0f, 0.95f}, {20, 30, 15, 10}, 0.30f}};

inline float kc(const Crop &c, float day) {
  const int a = c.days[0], b = c.days[1], m = c.days[2];
  if (day <= a) return c.kc[0];
  if (day <= a + b) return c.kc[0] + (c.kc[1] - c.kc[0]) * (day - a) / b;
  if (day <= a + b + m) return c.kc[1];
  return c.kc[1] + (c.kc[2] - c.kc[1]) * fminf(1.0f, (day - a - b - m) / c.days[3]);
}
inline float satVp(float t) { return 0.6108f * expf(17.27f * t / (t + 237.3f)); }
// sun W/m2, t C, rh %, u2 m/s, clearSky = sun / clear-sky sun. Returns mm/h.
inline float et0(float sun, float t, float rh, float u2, float clearSky) {
  const float eT = satVp(t), ea = eT * rh / 100, k = t + 273.16f;
  const float rnl = 2.043e-10f * k * k * k * k * (0.34f - 0.14f * sqrtf(ea)) * (1.35f * clampf(clearSky, 0.3f, 1.0f) - 0.35f);
  const float rn = 0.77f * sun * 0.0036f - rnl, g = rn * (sun > 5 ? 0.1f : 0.5f);
  const float d = 4098 * eT / ((t + 237.3f) * (t + 237.3f)), gam = 0.0673f;
  return fmaxf(0.0f, (0.408f * d * (rn - g) + gam * 37 / (t + 273) * u2 * (eT - ea)) / (d + gam * (1 + 0.34f * u2)));
}

// ---------- supervisor: 24 h plan by accelerated projected gradient ----------
struct Mpc {
  float etc[N], rain[N], sun[N], qmax[N];  // inputs, mm and W/m2 per 15 min step
  float q[N] = {0};                        // plan, mm per step; kept as the next warm start
  float w1 = 1.0f, w2 = 0.05f;
  void shift() { for (int k = 0; k + 1 < N; k++) q[k] = q[k + 1]; q[N - 1] = 0; }
  float solve(float d0, int iters = 300) {
    const float a = 2 * w1 / 100, step = 1.0f / (a * 0.41f * (N + 1) * (N + 1));
    float t = 1;
    for (int k = 0; k < N; k++) y[k] = q[k] = clampf(q[k], 0, qmax[k]);
    for (int it = 0; it < iters; it++) {
      float x = d0, lam = 0, dot = 0;
      for (int k = 0; k < N; k++) { x += etc[k] - rain[k] - y[k]; g[k] = x; }
      for (int k = N - 1; k >= 0; k--) { lam += a * g[k]; g[k] = w2 / (sun[k] / 1000 + 0.05f) - lam; }
      for (int k = 0; k < N; k++) { p[k] = q[k]; q[k] = clampf(y[k] - step * g[k], 0, qmax[k]); dot += (y[k] - q[k]) * (q[k] - p[k]); }
      if (dot > 0) t = 1;
      const float t2 = (1 + sqrtf(1 + 4 * t * t)) / 2, b = (t - 1) / t2;
      t = t2;
      for (int k = 0; k < N; k++) y[k] = q[k] + b * (q[k] - p[k]);
    }
    return q[0];
  }
private:
  float y[N], p[N], g[N];
};

// ---------- mission: which bed next ----------
inline int pickBed(const float *needs, float x, float y, float qMax, float speed, float passDepth) {
  int best = -1; float bs = 0;
  for (int b = 0; b < BEDS; b++) {
    float litres = 0; int far = -1;
    for (int c = 0; c < CELLS; c++) { const float n = needs[b * CELLS + c]; if (n >= MIN_PASS) { litres += fminf(n, passDepth) * CELL_AREA; far = c; } }
    if (far < 0) continue;
    const float s = litres / (litres / qMax * 60 + (2 * (cellY(far) - HEAD_Y) + fabsf(x - bedX(b)) + fabsf(y - HEAD_Y)) / speed);
    if (s > bs) { bs = s; best = b; }
  }
  return best;
}
// Driving speed (m/s) that lays `mm` of water at flow `lpm`.
inline float wateringSpeed(float lpm, float mm, float vmax) { return fminf(vmax, lpm / 60 / (CELL * fmaxf(mm, 0.1f))); }

// ---------- soil observer: one scalar Kalman filter per cell ----------
struct Soil { float fc, wp, inf, kd; };       // field capacity, wilting point, infiltration mm/h, drainage 1/h
const Soil LOAM = {0.30f, 0.15f, 15.0f, 0.05f};
struct Observer {
  float th[NZ], var[NZ], pond[NZ];
  void init(float guess) { for (int z = 0; z < NZ; z++) { th[z] = guess; var[z] = 9e-4f; pond[z] = 0; } }
  void minute(const Soil &s, float p, float etcMmH, float rainMmH) {
    for (int z = 0; z < NZ; z++) {
      pond[z] += rainMmH / 60;
      const float q = fminf(pond[z], s.inf / 60), ks = clampf((th[z] - s.wp) / ((1 - p) * (s.fc - s.wp)), 0, 1);
      pond[z] -= q; th[z] += (q - etcMmH / 60 * ks) / ZR - fmaxf(0, th[z] - s.fc) * s.kd / 60;
      var[z] += 2e-9f + (q > 0 ? 4e-8f : 0);
    }
  }
  bool measure(int z, float y, float sd) {     // false = reading rejected
    if (!(y >= 0.05f && y <= 0.6f)) return false;
    const float k = var[z] / (var[z] + sd * sd); th[z] += k * (y - th[z]); var[z] *= 1 - k; return true;
  }
};

// ---------- pump: feedforward + PI, load observer, bus compensation; call at 1 kHz ----------
struct Pump {
  float R = 1.2f, Kt = 0.15f, Ke = 0.15f, J = 1.5e-3f, B = 2e-4f, tau0 = 0.509f, Kflow = 0.2f;  // identify on your own pump
  float Kp = 0.01f, Ki = 0.11f, alpha = 0.7f;
  float integ = 0, tauHat = 0.509f, wPrev = 0;
  void reset() { integ = 0; tauHat = tau0; wPrev = 0; }
  // Speed from back-EMF: a flow meter gives only ~150 pulses/s, far too slow for a 1 kHz loop.
  float speed(float vMotor, float amps) const { return fmaxf(0, (vMotor - R * amps) / Ke); }
  float step(float lpmRef, float w, float amps, float vbus, float dt = 1e-3f) { return stepW(lpmRef / Kflow, w, amps, vbus, dt, 2); }
  float stepW(float wRef, float w, float amps, float vbus, float dt, int mode) {  // mode 0 PI, 1 paper, 2 upgraded
    const float e = wRef - w, vff = mode ? alpha * (R * (B * wRef + tauHat) / Kt + Ke * wRef) : 0;
    const float raw = vff + Kp * e + integ, duty = clampf(raw / (mode == 2 ? fmaxf(vbus, 1) : 24.0f), 0, 1);
    if (!((duty >= 1 && e > 0) || (duty <= 0 && e < 0))) integ += Ki * e * dt;
    if (mode) tauHat += (clampf(Kt * amps - B * w - J * (w - wPrev) / dt, 0, 1.5f) - tauHat) * dt / 0.15f;
    wPrev = w;
    return duty;
  }
};
}  // namespace hmpc
