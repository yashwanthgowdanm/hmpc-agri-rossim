// Run: node --test tests/engine.test.js
const test = require('node:test'), ok = require('node:assert').ok, H = require('../js/engine.js');
const near = (a, b, e, m) => ok(Math.abs(a - b) <= e, `${m}: ${a} vs ${b}`);
test('FAO-56 example 19: 0.63 mm/h', () => near(H.et0Rn(1.749, 0.175, 38, H.es(38), 3.445, 3.3), 0.63, 0.005, 'ET0'));
test('no water appears or vanishes', () => { for (const c of [{}, { stormRate: 40, stormLen: 3, days: 2 }, { soil: 'clay', theta0: 0.3, patch: 1, passDepth: 15 }]) for (const s of Object.values(H.runAll(c))) near(s.stored0 + s.m.water + s.m.rain - s.m.eta - s.m.drain - s.m.runoff, s.stored(), 1e-3, s.kind); });
test('same settings give the same run', () => { const a = H.runAll({ seed: 5 }, ['robot']).robot, b = H.runAll({ seed: 5 }, ['robot']).robot; near(a.m.water, b.m.water, 0, 'water'); near(a.x, b.x, 0, 'x'); });
test('never pumps in the rain, stays on the plot, keeps the battery in range', () => {
  for (const c of [{}, { stormHour: 7, stormRate: 20 }, { battery: 120, pv: 60, days: 3 }, { soil: 'sandy', theta0: 0.14 }]) {
    const k = Object.assign({}, H.DEFAULTS, c), w = H.makeWeather(k), s = new H.System('robot', k, w);
    while (!s.done) { const i = s.now(); s.step(); if (s.Q > 0) ok(w.P[i] <= 0.5, 'pumping in rain'); ok(Math.abs(s.y) <= 6.61 && s.x >= -7.61 && s.x <= 4.01); ok(s.soc > 0.02, 'battery flat'); if (s.y > H.HEAD_Y + 0.3) ok(Math.abs(s.x / 2 - Math.round(s.x / 2)) < 1e-6, 'crossed a bed sideways'); }
  }
});
test('robot fills the root zone to target and no further', () => { const s = H.runAll({ storm: false, patch: 0 }, ['robot']).robot; ok(s.mean() > s.target - 0.012 && s.mean() < s.target + 0.006, String(s.mean())); });
test('a broken probe is ignored', () => { const k = Object.assign({}, H.DEFAULTS), s = new H.System('robot', k, H.makeWeather(k)); s.fault.probe = true; while (!s.done) s.step(); ok(s.mean() < 0.30 && s.mean() > 0.22); });
test('voltage compensation holds the flow through a cloud', () => { const f = m => Math.min(...H.motorSim({ T: 5, steady: true, mode: m, qref: () => 15, vbus: t => t > 1 && t < 4 ? 17 : 24 }).q); ok(f('robust') > 14.5); ok(f('pi') < 11); });
test('paper scenario', () => { const p = H.paperDay(); near(p.timer.L, 7200, 0, 'timer'); near(p.mpc.L, 3300, 100, 'mpc'); near(p.mpc.end, 0.2556, 0.004, 'end'); });
