/* The page: settings, clock, charts, tour. All simulation is in engine.js, all 3D in scene.js. */
{
  const H = window.HMPC, $ = id => document.getElementById(id), clamp = H.clamp;
  const dye = document.body.appendChild(document.createElement('i')); dye.hidden = true;
  const css = n => { dye.style.color = `var(${n})`; return getComputedStyle(dye).color; };      // resolves light-dark() for canvas
  const KINDS = ['timer', 'threshold', 'paper', 'robot'], NAME = { timer: 'Timer', threshold: 'Threshold', paper: 'Paper HMPC', robot: 'Robot' }, VAR = { timer: '--timer', threshold: '--thr', paper: '--paper', robot: '--robot' };
  const START = 5.67 * 3600, hhmm = t => { const m = Math.floor(t / 60) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  const n0 = x => Math.round(x).toLocaleString('en-US');

  /* ---------- settings ---------- */
  const sel = o => Object.entries(o).map(([k, v]) => [k, v.name]), pct = v => Math.round(v * 100) + '%';
  const F = {
    form: [
      ['Crop'], ['crop', 'Crop', sel(H.CROPS)], ['cropDay', 'Days since planting', 1, 150, 1, v => v + ' days'],
      ['Soil'], ['soil', 'Soil type', sel(H.SOILS)], ['theta0', 'Starting moisture', 0.12, 0.34, 0.01, pct], ['patch', 'Patchiness', 0, 1, 0.05, v => v < 0.05 ? 'uniform' : pct(v), 'How much moisture, infiltration and plant water use differ from cell to cell.'],
      ['Weather'], ['days', 'Length of run', 1, 7, 1, v => v + (v > 1 ? ' days' : ' day')], ['peakSun', 'Midday sun', 300, 1050, 10, v => v + ' W/m²'], ['clouds', 'Passing clouds', 0, 1, 0.05, pct], ['tMax', 'Afternoon high', 15, 46, 1, v => v + ' °C'], ['tMin', 'Night low', 2, 30, 1, v => v + ' °C'], ['rh', 'Afternoon humidity', 5, 90, 1, v => v + '%'], ['wind', 'Wind', 0.5, 8, 0.5, v => v + ' m/s'],
      ['storm', 'Storm', 'tick'], ['stormDay', 'Storm on day', 1, 7, 1, v => v], ['stormHour', 'Storm starts', 0, 23, 0.5, v => hhmm(v * 3600)], ['stormLen', 'Storm lasts', 0.25, 6, 0.25, v => v + ' h'], ['stormRate', 'Rain rate', 1, 40, 1, v => v + ' mm/h'],
      ['Robot'], ['qMax', 'Pump flow', 8, 20, 1, v => v + ' L/min'], ['passDepth', 'Most water per pass', 3, 15, 1, v => v + ' mm', 'More per pass means fewer trips, but water can run off heavy soil.'], ['speed', 'Driving speed', 0.1, 0.8, 0.05, v => v.toFixed(2) + ' m/s'], ['pv', 'Solar panel', 40, 400, 10, v => v + ' W'], ['battery', 'Battery', 100, 1200, 20, v => v + ' Wh'], ['soc0', 'Battery at midnight', 0.2, 1, 0.05, pct], ['probeNoise', 'Probe error', 0, 0.04, 0.005, v => '±' + (v * 100).toFixed(1) + ' points'],
      ['seed', 'Random field number', 1, 99, 1, v => v, 'A different number gives a different field and different clouds.']
    ],
    formBrain: [
      ['targetFrac', 'Moisture target', 0.6, 1, 0.01, v => pct(v) + ' of field capacity'], ['w1', 'Weight on dry soil', 0.1, 4, 0.1, v => v.toFixed(1)], ['w2', 'Weight on scarce sun', 0, 1, 0.01, v => v.toFixed(2), 'Raise it and watering moves from dawn towards midday.'],
      ['lookahead', 'Rain look-ahead', 0, 24, 1, v => v ? v + ' h' : 'none'], ['reliability', 'Trust in the rain forecast', 0, 1, 0.05, pct]
    ]
  };
  const PRESETS = {
    'The paper’s day': {}, 'Clear and hot': { storm: false, clouds: 0.05, tMax: 40, tMin: 24, rh: 20, peakSun: 950, days: 2 }, 'Broken cloud': { clouds: 0.9, storm: false, days: 2 },
    'Cloudburst': { stormRate: 25, stormLen: 1.5, stormHour: 11, lookahead: 6 }, 'Patchy field': { patch: 1, days: 3, stormDay: 2, stormRate: 12, seed: 4 }, 'Heavy clay': { soil: 'clay', theta0: 0.26, passDepth: 5 }, 'A whole week': { days: 7, stormDay: 4, stormRate: 12, cropDay: 42 }
  };
  const KEY = 'hmpc-setup-1'; let cfg = Object.assign({}, H.DEFAULTS);
  const take = o => { for (const k in H.DEFAULTS) if (o && typeof o[k] === typeof H.DEFAULTS[k] && (k !== 'crop' || H.CROPS[o[k]]) && (k !== 'soil' || H.SOILS[o[k]])) cfg[k] = o[k]; };
  const query = new URLSearchParams(location.search); try { take(JSON.parse(query.get('s') || localStorage.getItem(KEY) || '{}')); } catch (e) { /* bad link or no storage: defaults */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* private window */ } };
  let timer = 0;
  for (const id in F) {
    $(id).innerHTML = F[id].map(f => f.length === 1 ? `<h2>${f[0]}</h2>` : Array.isArray(f[2]) ? `<div class="f"><label for="i-${f[0]}">${f[1]}</label><select id="i-${f[0]}">${f[2].map(o => `<option value="${o[0]}">${o[1]}</option>`).join('')}</select></div>`
      : f[2] === 'tick' ? `<div class="f tick"><input type="checkbox" id="i-${f[0]}"><label for="i-${f[0]}">${f[1]}</label></div>`
      : `<div class="f"><label for="i-${f[0]}">${f[1]}</label><output id="o-${f[0]}"></output><input type="range" id="i-${f[0]}" min="${f[2]}" max="${f[3]}" step="${f[4]}">${f[6] ? `<small>${f[6]}</small>` : ''}</div>`).join('');
    $(id).addEventListener('input', e => {
      const f = F[id].find(q => 'i-' + q[0] === e.target.id && q.length > 1); if (!f) return;
      cfg[f[0]] = f[2] === 'tick' ? e.target.checked : Array.isArray(f[2]) ? e.target.value : +e.target.value;
      if (cfg.tMin > cfg.tMax - 2) cfg.tMin = cfg.tMax - 2; showForm(); save(); clearTimeout(timer); timer = setTimeout(() => rebuild(sim.robot.t), 160);
    });
  }
  function showForm() {
    for (const id in F) for (const f of F[id]) { if (f.length === 1) continue; const e = $('i-' + f[0]); if (f[2] === 'tick') e.checked = cfg[f[0]]; else e.value = cfg[f[0]]; const o = $('o-' + f[0]); if (o) o.textContent = f[5](cfg[f[0]]); }
    for (const k of ['stormDay', 'stormHour', 'stormLen', 'stormRate']) $('i-' + k).disabled = !cfg.storm;
    const h = H.cropHeight(cfg.crop, cfg.cropDay + cfg.days - 1); $('warn').hidden = h < 1.35; $('warn').textContent = `At this age the ${H.CROPS[cfg.crop].name.toLowerCase()} is about ${h.toFixed(1)} m tall. The rover clears about 1.4 m, so it would need a taller frame.`;
    for (const b of $('presets').children) b.setAttribute('aria-pressed', JSON.stringify(Object.assign({}, H.DEFAULTS, PRESETS[b.textContent])) === JSON.stringify(cfg));
  }
  $('presets').innerHTML = Object.keys(PRESETS).map(p => `<button type="button">${p}</button>`).join('');
  $('presets').onclick = e => { const p = PRESETS[e.target.textContent]; if (p) { cfg = Object.assign({}, H.DEFAULTS, p); showForm(); save(); acts = []; rebuild(START); play(true); } };
  $('reset').onclick = () => { cfg = Object.assign({}, H.DEFAULTS); showForm(); save(); acts = []; rebuild(START); };
  const copy = (text, el, ok) => navigator.clipboard.writeText(text).then(() => { el.textContent = ok; }, () => { el.textContent = 'Copying was blocked by the browser.'; });
  $('copySetup').onclick = () => { const s = JSON.stringify(cfg), web = /^https?:$/.test(location.protocol) && window.top === window; copy(web ? location.origin + location.pathname + '?s=' + encodeURIComponent(s) : s, $('copied'), web ? 'Link copied. Anyone who opens it gets this exact field.' : 'Settings copied as text.'); };

  /* ---------- simulation: four systems in lockstep; live pokes are kept so the timeline can be replayed ---------- */
  let sim = {}, weather, acts = [], ai = 0, prev = null, carry = 0, playing = true, pick = -1, clock = 0, tab = 'setup';
  function rebuild(t) {
    weather = H.makeWeather(cfg); sim = {}; for (const k of KINDS) sim[k] = new H.System(k, cfg, weather); ai = 0; carry = 0; acts.sort((a, b) => a.t - b.t);
    t = clamp(t, 0, weather.n * 60); while (sim.robot.t < t) tick(); prev = pose(); syncPokes(); drawAll();
  }
  function apply(a) {
    const i = Math.floor(a.t / 60);
    if (a.k === 'rain') H.disturb(weather, i, 40, 'rain', 12); else if (a.k === 'cloud') H.disturb(weather, i, 30, 'cloud'); else { sim.robot.fault[a.k] = a.on; sim.robot.say(a.k === 'probe' ? (a.on ? 'Probe fault injected' : 'Probe repaired') : a.on ? 'Filter clogged: flow down to 60%' : 'Filter cleared'); }
  }
  function tick() { while (ai < acts.length && acts[ai].t <= sim.robot.t) apply(acts[ai++]); for (const k of KINDS) sim[k].step(); }
  const pose = () => { const r = sim.robot; return { x: r.x, y: r.y, lat: r.lat, steer: r.steer }; };
  const syncPokes = () => { for (const b of document.querySelectorAll('[data-poke=probe],[data-poke=clog]')) b.setAttribute('aria-pressed', !!sim.robot.fault[b.dataset.poke]); };
  $('poke').onclick = e => { const k = e.target.dataset.poke; if (!k || sim.robot.done) return; acts = acts.filter(a => a.t <= sim.robot.t); acts.push({ t: sim.robot.t, k, on: k === 'probe' || k === 'clog' ? !sim.robot.fault[k] : true }); while (ai < acts.length) apply(acts[ai++]); syncPokes(); play(true); };

  /* ---------- 3D ---------- */
  let scene = null, heat = false; try { scene = window.createScene($('view')); scene.view('field', true); scene.onPick = z => { pick = z; showCell(); }; } catch (e) { $('nogl').hidden = false; $('views').hidden = true; console.warn(e); }
  const setView = v => { if (scene) scene.view(v); for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', b.dataset.view === v); };
  $('views').onclick = e => { const v = e.target.dataset.view; if (v) setView(v); if (e.target.id === 'heat') { heat = !heat; e.target.setAttribute('aria-pressed', heat); } };
  function showCell() {
    const c = $('cell'); c.hidden = pick < 0; if (pick < 0) return; const r = sim.robot, z = pick;
    c.innerHTML = `<b>Bed ${Math.floor(z / 5) + 1}, cell ${z % 5 + 1}</b>Soil: ${(r.f.theta[z] * 100).toFixed(1)}%<br>Robot thinks: ${(r.est[z] * 100).toFixed(1)}%<br>Target: ${(r.target * 100).toFixed(1)}%<br>Water on the surface: ${r.f.pond[z].toFixed(1)} mm<br>Water stress: ${pct(1 - H.stressKs(r.f.theta[z], r.f.s, r.crop.p))}`;
  }

  /* ---------- charts ---------- */
  function prep(id) { const c = $(id), W = c.clientWidth, V = c.clientHeight, r = Math.min(2, window.devicePixelRatio || 1); if (!W) return null; if (c.width !== Math.round(W * r) || c.height !== Math.round(V * r)) { c.width = Math.round(W * r); c.height = Math.round(V * r); } const x = c.getContext('2d'); x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, W, V); x.font = '13px Barlow, system-ui, sans-serif'; x.lineJoin = 'round'; return { x, W, V }; }
  const line = (x, pts, c, w, dash) => { x.strokeStyle = c; x.lineWidth = w; x.setLineDash(dash || []); x.beginPath(); pts.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.stroke(); x.setLineDash([]); };
  const area = (x, pts, y0, c, a) => { if (!pts.length) return; x.fillStyle = c; x.globalAlpha = a; x.beginPath(); x.moveTo(pts[0][0], y0); pts.forEach(p => x.lineTo(p[0], p[1])); x.lineTo(pts[pts.length - 1][0], y0); x.fill(); x.globalAlpha = 1; };
  const L0 = 44;
  function drawTimeline() {
    const g = prep('chart'); if (!g) return; const { x, W, V } = g, hrs = cfg.days * 24, X = h => L0 + (W - L0 - 8) * h / hrs, ink = css('--dim'), ln = css('--line'), t = sim.robot.t / 3600, y1 = 40, y2 = 52, yb = V - 18;
    const s = [], step = Math.max(5, cfg.days * 5); for (let i = 0; i < weather.n; i += step) s.push([X(i / 60), y1 - 36 * weather.G[i] / 1100]); area(x, s, y1, css('--sun'), 0.55);
    x.fillStyle = css('--water'); for (let i = 0; i < weather.n; i += 5) if (weather.P[i] > 0) { const h = Math.min(36, 8 + weather.P[i]); x.fillRect(X(i / 60), 4, Math.max(1.5, X(5 / 60) - X(0) + 0.4), h); }
    let lo = 1, hi = 0; for (const k of KINDS) for (const l of sim[k].log) { lo = Math.min(lo, l.th); hi = Math.max(hi, l.th); } const so = H.SOILS[cfg.soil]; lo = Math.min(lo, sim.robot.target) - 0.012; hi = Math.max(hi, sim.robot.target + 0.02, so.fc) + 0.008; const Y = v => yb - (yb - y2) * (v - lo) / (hi - lo);
    x.fillStyle = ink; x.textAlign = 'right'; x.fillText('Sun', L0 - 6, 24); for (const v of [so.fc, sim.robot.target]) { line(x, [[L0, Y(v)], [W - 8, Y(v)]], ln, 1.5, v === so.fc ? [2, 4] : []); x.fillText(Math.round(v * 1000) / 10 + '%', L0 - 6, Y(v) + 4); }
    x.textAlign = 'left'; x.fillText('Target', L0 + 4, Y(sim.robot.target) - 4); x.fillText('Field capacity', L0 + 4, Y(so.fc) - 4);
    x.textAlign = 'center'; const dh = hrs <= 24 ? (W < 480 ? 6 : 3) : hrs <= 72 ? 12 : 24; for (let h = 0; h <= hrs; h += dh) { const e = h === 0 ? 'left' : h === hrs ? 'right' : 'center'; x.textAlign = e; x.fillText(hrs <= 24 ? hhmm(h * 3600 % 86400) : h % 24 ? '12:00' : h === hrs ? '' : 'Day ' + (h / 24 + 1), X(h), V - 3); }
    for (const k of KINDS) line(x, sim[k].log.map(l => [X(l.h), Y(l.th)]), css(VAR[k]), k === 'robot' ? 3 : 2);
    line(x, [[X(t), 2], [X(t), yb]], css('--ink'), 1.5);
  }
  const seek = e => { const r = $('chart').getBoundingClientRect(), h = (e.clientX - r.left - L0) / (r.width - L0 - 8) * cfg.days * 24; rebuild(Math.round(clamp(h, 0, cfg.days * 24) * 3600)); };
  $('chart').onclick = seek;
  $('legend').innerHTML = KINDS.slice().reverse().map(k => `<span><i style="background:var(${VAR[k]})"></i>${NAME[k]}</span>`).join('') + '<span><i style="background:var(--water)"></i>Rain</span>';
  function drawPlan() {
    const r = sim.robot, p = r.plan, g = prep('plan'); if (!g || !p) return; const { x, W, V } = g, N = H.MPC_N, X = k => 50 + (W - 56) * k / N, t0 = p.t / 3600, ink = css('--dim'), b = V - 20, m = V * 0.52;
    area(x, Array.from(p.G, (v, k) => [X(k), m - (m - 6) * v / 1100]), m, css('--sun'), 0.5); let sum = 0, rs = 0, first = -1;
    p.q.forEach((q, k) => { sum += q; if (q > 0.02 && first < 0) first = k; x.fillStyle = css('--robot'); const h = (m - 6) * q / 3; x.fillRect(X(k), m - h, Math.max(1, X(1) - X(0) - 0.6), h); });
    p.rain.forEach((q, k) => { rs += q; if (q > 0) { x.fillStyle = css('--water'); const h = Math.min(m - 6, 6 + q * 12); x.fillRect(X(k), 6, X(1) - X(0) + 0.4, h); } });
    const mx = Math.max(6, ...p.d.map(Math.abs)), Y = v => m + 14 + (b - m - 18) * (0.25 + 0.75 * v / mx); line(x, [[50, Y(0)], [W - 6, Y(0)]], css('--line'), 1.5); line(x, [[50, Y(p.d0)], ...Array.from(p.d, (v, k) => [X(k + 1), Y(v)])].filter(q => q[1] > m), css('--ink'), 2);
    x.fillStyle = ink; x.textAlign = 'left'; x.textAlign = 'right'; x.fillText('0', 44, Y(0) + 4); x.fillText(mx.toFixed(0) + ' mm', 44, Y(mx) + 2);
    for (let k = 0; k <= N; k += 24) { x.textAlign = k ? (k === N ? 'right' : 'center') : 'left'; x.fillText(hhmm((t0 + k / 4) * 3600), X(k), V - 4); }
    $('brainP').textContent = (p.d0 < 0.3 ? 'The root zone is on target. ' : `The root zone is ${p.d0.toFixed(1)} mm short of target, ${n0(p.d0 * 100)} L across the plot. `) + (sum < 0.3 ? 'No pumping is planned.' : `It plans ${n0(sum * 100)} L over the next 24 hours${first > 0 ? ', starting around ' + hhmm(p.t + first * 900) + (Math.floor((p.t + first * 900) / 86400) > Math.floor(p.t / 86400) ? ' tomorrow' : '') : ''}.`) + (rs > 0.2 ? ` It is counting on ${rs.toFixed(1)} mm of rain and leaving room for it.` : '');
  }
  const heatCss = u => scene ? scene.heatCss(u) : `hsl(${30 + 180 * u} 60% ${75 - 35 * u}%)`;
  function grid(el, th) { const so = sim.robot.f.s; let h = ''; for (let c = 4; c >= 0; c--) for (let b = 0; b < 5; b++) { const v = th[b * 5 + c], u = clamp((v - so.wp) / (so.fc * 1.1 - so.wp), 0, 1); h += `<span style="background:${heatCss(u)};color:${u > 0.78 ? '#fff' : '#111'}">${Math.round(v * 100)}</span>`; } el.innerHTML = h; }
  function drawBrain() { drawPlan(); const r = sim.robot; grid($('mapB'), r.est); grid($('mapT'), r.f.theta); let e = 0; for (let z = 0; z < 25; z++) e += Math.abs(r.est[z] - r.f.theta[z]) / 25; $('mapN').textContent = `Moisture in percent, seen from above with the dock at the bottom left. The estimate is off by ${(e * 100).toFixed(1)} points on average after ${r.probes} probe dips.`; }

  /* results */
  const lost = m => m.drain + m.runoff;
  function drawScore() {
    const c = css, rows = [['Water, L', s => n0(s.m.water)], ['Energy, Wh', s => n0(s.energy())], ['Gained in the soil, L', s => n0(s.stored() - s.stored0)], ['Lost below roots or run off, L', s => n0(lost(s.m))], ['Crop water met', s => s.m.etc ? (100 * s.m.eta / s.m.etc).toFixed(1) + '%' : '–'], ['Evenness', s => (100 * s.uniformity()).toFixed(1) + '%'], ['Driest cell', s => (100 * Math.min(...s.f.theta)).toFixed(1) + '%']];
    $('score').innerHTML = `<table><thead><tr><th></th>${KINDS.map(k => `<th style="border-color:${c(VAR[k])}">${NAME[k]}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr><td>${r[0]}</td>${KINDS.map(k => `<td${k === 'robot' ? ' class="me"' : ''}>${r[1](sim[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    const a = sim.robot, T = sim.timer, P = sim.paper, cmp = (x, y) => y < 1 ? '' : x <= y ? `${Math.round(100 - 100 * x / y)}% less` : `${Math.round(100 * x / y - 100)}% more`;
    const saved = P.m.water - a.m.water, kept = P.stored() - a.stored();
    $('scoreP').textContent = P.m.water < 1 || T.m.water < 1 ? 'Let the run go past 09:00, when the timer starts, to compare totals.' : `So far the robot has pumped ${cmp(a.m.water, T.m.water)} water than the timer and ${cmp(a.m.water, P.m.water)} than the paper’s fixed system.`
      + (saved > 50 && kept > 0.4 * saved ? (kept > 0.95 * saved ? ` That ${n0(saved)} L gap to the fixed system is not a real saving yet: the water is still in that system’s soil.` : ` Of the ${n0(saved)} L gap to the fixed system, about ${n0(kept)} L is not a real saving yet: it is still in that system’s soil.`) : '') + ` The robot has used ${cmp(a.energy(), P.energy())} energy than the fixed system, since it also drives. Its own panel supplies that.`;
    if (!$('maps4').children.length) $('maps4').innerHTML = KINDS.map(k => `<figure><div class="grid" id="m-${k}"></div><figcaption>${NAME[k]}</figcaption></figure>`).join(''); for (const k of KINDS) grid($('m-' + k), sim[k].f.theta);
  }
  $('csv').onclick = () => { const h = ['hour']; for (const k of KINDS) h.push(k + '_theta', k + '_flow_Lmin', k + '_water_L', k + '_energy_Wh'); h.push('sun_Wm2', 'rain_mmh', 'robot_battery'); const r = [h.join()]; sim.robot.log.forEach((l, i) => { const o = [l.h.toFixed(3)]; for (const k of KINDS) { const q = sim[k].log[i]; o.push(q.th.toFixed(4), q.Q.toFixed(2), q.L.toFixed(1), q.Wh.toFixed(1)); } o.push(l.G.toFixed(0), l.P.toFixed(1), l.soc.toFixed(3)); r.push(o.join()); }); copy(r.join('\n'), $('csvN'), `${n0(r.length - 1)} rows copied, one every 5 minutes.`); };

  /* pump lab */
  const lab = { test: 'sag', q: 15, sag: 17, alpha: H.INNER.alpha, Kp: H.INNER.Kp, Ki: H.INNER.Ki }, PF = [['q', 'Flow wanted', 5, 20, 1, v => v + ' L/min'], ['sag', 'Voltage under the cloud', 10, 24, 0.5, v => v + ' V'], ['alpha', 'Feedforward share (α)', 0, 1, 0.05, v => v.toFixed(2)], ['Kp', 'Proportional gain', 0, 0.1, 0.005, v => v.toFixed(3)], ['Ki', 'Integral gain', 0.02, 0.6, 0.01, v => v.toFixed(2)]];
  $('formPump').innerHTML = PF.map(f => `<div class="f"><label for="l-${f[0]}">${f[1]}</label><output id="lo-${f[0]}"></output><input type="range" id="l-${f[0]}" min="${f[2]}" max="${f[3]}" step="${f[4]}"></div>`).join('');
  $('formPump').oninput = e => { lab[e.target.id.slice(2)] = +e.target.value; drawMotor(); }; $('labs').onclick = e => { if (!e.target.dataset.lab) return; lab.test = e.target.dataset.lab; for (const b of $('labs').children) b.setAttribute('aria-pressed', b === e.target); drawMotor(); };
  const MODES = [['pi', 'Standard PI', '--timer'], ['paper', 'Paper: feedforward + PI', '--paper'], ['robust', 'Upgrade: + voltage compensation', '--robot']];
  $('motorL').innerHTML = MODES.map(m => `<span><i style="background:var(${m[2]})"></i>${m[1]}</span>`).join('');
  function labRuns() { const T = 6, o = { T, params: { alpha: lab.alpha, Kp: lab.Kp, Ki: lab.Ki }, steady: lab.test !== 'start', qref: () => lab.q, vbus: t => lab.test === 'sag' && t > 1 && t < 4 ? lab.sag : 24, clog: t => lab.test === 'clog' && t > 1 ? 1.5 : 1 }; return MODES.map(m => H.motorSim(Object.assign({ mode: m[0] }, o))); }
  function drawMotor() {
    for (const f of PF) { $('l-' + f[0]).value = lab[f[0]]; $('lo-' + f[0]).textContent = f[5](lab[f[0]]); } $('l-sag').disabled = lab.test !== 'sag';
    const g = prep('motor'); if (!g) return; const { x, W, V } = g, R = labRuns(), mx = Math.max(lab.q * 1.15, ...R.map(r => Math.max(...r.q))) * 1.03, X = t => 34 + (W - 40) * t / 6, Y = q => V - 22 - (V - 34) * q / mx, ink = css('--dim');
    if (lab.test === 'sag') { x.fillStyle = css('--line'); x.globalAlpha = 0.5; x.fillRect(X(1), 4, X(4) - X(1), V - 26); x.globalAlpha = 1; x.fillStyle = ink; x.textAlign = 'center'; x.fillText('Cloud: ' + lab.sag + ' V', (X(1) + X(4)) / 2, V - 28); } if (lab.test === 'clog') { line(x, [[X(1), 4], [X(1), V - 22]], css('--line'), 2); x.fillStyle = ink; x.textAlign = 'left'; x.fillText('Load jumps 50%', X(1) + 5, V - 28); }
    line(x, [[X(0), Y(lab.q)], [X(6), Y(lab.q)]], ink, 1, [3, 4]); x.fillStyle = ink; x.textAlign = 'right'; x.fillText('0', 28, V - 20); x.fillText(lab.q, 28, Y(lab.q) + 4); for (let t = 0; t <= 6; t += 2) { x.textAlign = t === 6 ? 'right' : 'center'; x.fillText(t + ' s', X(t), V - 5); }
    R.forEach((r, j) => line(x, r.t.map((t, i) => [X(t), Y(r.q[i])]), css(MODES[j][2]), [6, 2, 3][j])); const low = R.map(r => Math.min(...r.q.slice(100))), need = H.pumpElectrical(lab.q).V;
    const rise = r => { const i = r.q.findIndex(q => q > 0.9 * lab.q); return i < 0 ? 'more than 6' : r.t[i].toFixed(1); };
    $('motorP').textContent = lab.test === 'start' ? `Time to reach 90% of the wanted flow: ${rise(R[0])} s with plain PI, ${rise(R[1])} s with the paper’s feedforward, ${rise(R[2])} s with the upgrade.`
      : (lab.test === 'sag' ? 'When the voltage drops' : 'When the filter clogs') + `, the flow falls to ${low[0].toFixed(1)} L/min with plain PI, ${low[1].toFixed(1)} with the paper’s controller and ${low[2].toFixed(1)} with the upgrade.` + (lab.test === 'sag' && need > lab.sag ? ` This flow needs ${need.toFixed(1)} V, more than the cloud leaves, so no controller can hold it without the battery.` : lab.test === 'sag' ? ' The paper’s feedforward does not use the measured voltage, so it sags like plain PI.' : '');
  }

  /* ---------- tabs, clock, loop ---------- */
  function openTab(t) { tab = t; for (const b of document.querySelectorAll('[role=tab]')) { b.setAttribute('aria-selected', b.dataset.tab === t); $('p-' + b.dataset.tab).hidden = b.dataset.tab !== t; } drawTab(); }
  document.querySelector('nav').onclick = e => e.target.dataset.tab && openTab(e.target.dataset.tab);
  const drawTab = () => { if (tab === 'brain') drawBrain(); if (tab === 'score') drawScore(); if (tab === 'pump') drawMotor(); };
  function drawLive() {
    const r = sim.robot, i = r.now(); $('status').textContent = r.done ? 'Run finished. Open Results to compare.' : r.why; $('gQ').textContent = r.Q.toFixed(0) + ' L/min'; $('gB').textContent = Math.round(r.soc * 100) + '%'; $('gS').textContent = Math.round(weather.G[i]) + ' W/m²'; $('gM').textContent = (r.mean() * 100).toFixed(1) + '%';
    $('clock').textContent = r.done ? 'Finished' : (cfg.days > 1 ? `Day ${Math.floor(r.t / 86400) + 1}, ` : '') + hhmm(r.t); if (pick >= 0) showCell();
  }
  function drawAll() { drawLive(); drawTimeline(); drawTab(); }
  function play(on) { playing = on && !sim.robot.done; $('play').textContent = playing ? 'Pause' : 'Play'; $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play'); }
  $('play').onclick = () => { if (sim.robot.done) { rebuild(START); play(true); } else play(!playing); };
  $('restart').onclick = () => { acts = []; rebuild(START); play(true); }; $('end').onclick = () => { rebuild(weather.n * 60); play(false); openTab('score'); };
  $('view').addEventListener('keydown', e => { if (e.key === ' ') { e.preventDefault(); $('play').click(); } });
  const quiet = r => (r.mode === 'docked' || r.mode === 'rain') && !r.queue.length;
  function advance(dt) {                               // dt in wall seconds; returns the pose to draw
    let sp = +$('speed').value; if ($('skip').checked && quiet(sim.robot) && !weather.P[sim.robot.now()] && sp > 1) sp = Math.max(sp, 1800);
    if (playing) { carry += dt * sp; let n = Math.min(4000, Math.floor(carry)); carry -= Math.floor(carry); while (n-- > 0 && !sim.robot.done) { prev = pose(); tick(); if (sp > 300 && !quiet(sim.robot) && +$('speed').value < 1800) break; } if (sim.robot.done) play(false); }
    const p = pose(), f = playing ? carry : 1, L = (a, b) => a + (b - a) * f; return { x: L(prev.x, p.x), y: L(prev.y, p.y), lat: p.lat, steer: L(prev.steer, p.steer) };
  }
  let last = 0, slow = 0;
  function frame(now) { const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now; clock += dt; const p = advance(dt); if (scene && !document.hidden) scene.render(sim.robot, p, clock, dt, { heat, pick }); if (now - slow > 200) { slow = now; drawLive(); if (playing) { drawTimeline(); if (tab === 'brain' || tab === 'score') drawTab(); } } requestAnimationFrame(frame); }

  /* ---------- tour ---------- */
  const TOUR = [
    ['A pump that knows the crop', 'Most solar pumps run on a timer. This rover works out how much water the crop has used, then carries the pump to the soil that needs it.', 5.72, 'field', 'setup'],
    ['At dawn it surveys', 'It drives every bed and pushes a probe into all 25 cells. One reading in the middle of the field would miss the dry patches.', 5.80, 'probe', 'setup'],
    ['Then it plans the day', 'Every 15 minutes the supervisor looks 24 hours ahead. Orange bars are planned pumping, yellow is expected sun, blue is likely rain.', 6.6, 'field', 'brain'],
    ['Speed sets the depth', 'The pump runs at a steady flow. Driving slower puts down more water. It never puts down more than the soil can soak up in one pass.', 6.97, 'follow', 'brain'],
    ['Clouds do not slow the pump', 'When the supply voltage drops, a normal controller lets the flow sag. This one measures the voltage and corrects within a millisecond step.', 8.1, 'follow', 'pump'],
    ['Rain is free water', 'It leaves room in the soil when rain is likely, and drives home when the gauge gets wet. The timer keeps pumping.', 14.05, 'field', 'brain'],
    ['See how it scored', 'Four controllers ran on the same field and weather. Change anything under Customize and the whole day is worked out again.', 24, 'map', 'score']
  ]; let ti = 0, before = null;
  function showTour() { const s = TOUR[ti]; $('tour').hidden = false; $('tourT').textContent = s[0]; $('tourP').textContent = s[1]; $('tourN').textContent = `${ti + 1} of ${TOUR.length}`; $('tourB').disabled = !ti; $('tourF').textContent = ti === TOUR.length - 1 ? 'Finish' : 'Next'; heat = s[3] === 'map'; $('heat').setAttribute('aria-pressed', heat); $('speed').value = '20'; setView(s[3]); openTab(s[4]); rebuild(s[2] * 3600); play(true); }
  function endTour() { $('tour').hidden = true; if (before) { cfg = before; before = null; } heat = false; $('heat').setAttribute('aria-pressed', false); $('speed').value = '60'; showForm(); setView('field'); openTab('setup'); rebuild(START); play(true); }
  $('startTour').onclick = () => { before = cfg; cfg = Object.assign({}, H.DEFAULTS); acts = []; ti = 0; showForm(); showTour(); if (innerWidth < 960) scrollTo({ top: 0, behavior: 'smooth' }); $('tourF').focus({ preventScroll: true }); };
  $('tourX').onclick = endTour; $('tourB').onclick = () => { ti--; showTour(); }; $('tourF').onclick = () => { if (++ti >= TOUR.length) { ti = 0; endTour(); } else showTour(); };

  showForm(); rebuild(START); openTab('setup'); play(true);
  new ResizeObserver(() => drawAll()).observe($('chart')); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawAll); new MutationObserver(drawAll).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  /* used by tools/render_video.py and tests/page_test.py to step the page frame by frame */
  window.SIM = { get sim() { return sim; }, get cfg() { return cfg; }, H, scene, pose, tick, advance, rebuild, play, setView, openTab, labRuns, get weather() { return weather; }, set(o) { cfg = Object.assign({}, H.DEFAULTS, o); showForm(); acts = []; rebuild(START); }, heat(v) { heat = v; } };
  if (!window.HMPC_FILM) requestAnimationFrame(frame);
}
