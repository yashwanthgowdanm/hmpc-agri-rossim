// Writes tests/vectors.json (for Python) and tests/vectors.txt (for C++) from the JavaScript engine.
const fs = require('fs'), path = require('path'), H = require('../js/engine.js'), r = H.rng(123), u = (a, b) => a + (b - a) * r();
const v = { et0: [], kc: [], pump: [], mpc: [], pick: [], loop: [] };
for (let i = 0; i < 40; i++) { const a = [i % 4 ? u(10, 1000) : 0, u(3, 42), u(10, 95), u(.5, 6), u(.1, 1)]; v.et0.push([...a, H.et0(...a)]); }
for (const c of Object.keys(H.CROPS)) for (const d of [1, 30, 45, 70, 100, 130, 200]) v.kc.push([c, d, H.kc(c, d)]);
for (const q of [0, 1, 8, 15, 20]) { const e = H.pumpElectrical(q); v.pump.push([q, e.V, e.i, e.P]); }
for (let k = 0; k < 8; k++) {
  const N = H.MPC_N, h0 = u(0, 24), etc = [], rain = [], G = [], qm = [], s = u(400, 1000), st = Math.floor(u(4, 60));
  for (let j = 0; j < N; j++) { const h = (h0 + j / 4) % 24, S = h > 6 && h < 18 ? Math.sin(Math.PI * (h - 6) / 12) : 0, R = k % 2 && j >= st && j < st + 5; G.push(S * s); etc.push(S * .15); rain.push(R ? 1 : 0); qm.push(R ? 0 : 2.4); }
  const d0 = u(-3, 30), w1 = u(.3, 3), w2 = u(0, .5), o = H.mpcSolve(d0, etc, rain, G, qm, w1, w2); v.mpc.push({ d0, w1, w2, etc, rain, G, qm, q: Array.from(o.q), J: o.J });
}
for (let k = 0; k < 20; k++) { const n = Array.from({ length: 25 }, () => u(-6, 12 - k * .4)), x = u(-7, 4), y = u(-6.6, 5); v.pick.push([n, x, y, H.pickBed(n, x, y, 20, .35, 8)]); }
for (const mode of ['pi', 'paper', 'robust']) { const s = { I: 0, tauHat: H.MOTOR.tau0, wPrev: 0 }, rows = []; for (let k = 0; k < 60; k++) { const a = [75, u(0, 90), u(0, 6), u(12, 28)]; rows.push([...a, H.innerLoop(s, ...a, mode, H.INNER, 1e-3)]); } v.loop.push({ mode, rows }); }
fs.writeFileSync(path.join(__dirname, 'vectors.json'), JSON.stringify(v));
const t = []; v.et0.forEach(a => t.push('E ' + a.join(' '))); v.kc.forEach(a => t.push('K ' + Object.keys(H.CROPS).indexOf(a[0]) + ' ' + a[1] + ' ' + a[2])); v.pump.forEach(a => t.push('P ' + a.join(' ')));
v.mpc.forEach(m => t.push(['M', m.d0, m.w1, m.w2, ...m.etc, ...m.rain, ...m.G, ...m.qm, ...m.q].join(' '))); v.pick.forEach(a => t.push(['B', ...a[0], a[1], a[2], a[3]].join(' '))); v.loop.forEach((l, i) => { t.push('R ' + i); l.rows.forEach(a => t.push('L ' + a.join(' '))); });
fs.writeFileSync(path.join(__dirname, 'vectors.txt'), t.join('\n') + '\n');
