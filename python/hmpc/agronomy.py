"""Crop water use: FAO-56 Penman-Monteith (hourly form) and crop coefficients."""
import math

# kc: initial, mid, end. days: initial, development, mid, late. p: depletion fraction.
CROPS = {
    "maize": dict(kc=(0.3, 1.2, 0.6), days=(30, 40, 50, 30), h=2.0, p=0.55),
    "tomato": dict(kc=(0.6, 1.15, 0.8), days=(30, 40, 45, 30), h=0.6, p=0.40),
    "soybean": dict(kc=(0.4, 1.15, 0.5), days=(20, 30, 60, 25), h=0.8, p=0.50),
    "wheat": dict(kc=(0.3, 1.15, 0.3), days=(20, 25, 60, 30), h=1.0, p=0.55),
    "potato": dict(kc=(0.5, 1.15, 0.75), days=(25, 30, 45, 30), h=0.6, p=0.35),
    "cotton": dict(kc=(0.35, 1.15, 0.6), days=(30, 50, 60, 55), h=1.3, p=0.65),
    "lettuce": dict(kc=(0.7, 1.0, 0.95), days=(20, 30, 15, 10), h=0.3, p=0.30),
}


def kc(crop, day):
    a, b, m, late = CROPS[crop]["days"]
    k0, k1, k2 = CROPS[crop]["kc"]
    if day <= a:
        return k0
    if day <= a + b:
        return k0 + (k1 - k0) * (day - a) / b
    if day <= a + b + m:
        return k1
    return k1 + (k2 - k1) * min(1, (day - a - b - m) / late)


def sat_vp(t):
    return 0.6108 * math.exp(17.27 * t / (t + 237.3))


def et0_rn(rn, g_soil, t, e_sat, e_act, u2):
    """FAO-56 eq. 53. rn, g_soil in MJ/m2/h, result in mm/h."""
    d = 4098 * e_sat / (t + 237.3) ** 2
    gamma = 0.0673
    top = 0.408 * d * (rn - g_soil) + gamma * 37 / (t + 273) * u2 * (e_sat - e_act)
    return max(0.0, top / (d + gamma * (1 + 0.34 * u2)))


def et0(sun, t, rh, u2, clear_sky):
    """sun W/m2, t deg C, rh %, u2 m/s, clear_sky = sun / clear-sky sun. mm/h."""
    e_sat = sat_vp(t)
    e_act = e_sat * rh / 100
    cs = min(1.0, max(0.3, clear_sky))
    rnl = 2.043e-10 * (t + 273.16) ** 4 * (0.34 - 0.14 * math.sqrt(e_act)) * (1.35 * cs - 0.35)
    rn = 0.77 * sun * 0.0036 - rnl
    return et0_rn(rn, rn * (0.1 if sun > 5 else 0.5), t, e_sat, e_act, u2)


def stress_ks(theta, fc, wp, p):
    return min(1.0, max(0.0, (theta - wp) / ((1 - p) * (fc - wp))))
