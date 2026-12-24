/* 3D view of the plot, the rover and the weather. Reads the simulation, never changes it.
 * World: x = east, z = south (z is minus the engine's y), y = up, metres. */
(function () {
  'use strict';
  const H = window.HMPC, T3 = window.THREE;
  const lerp = (a, b, t) => a + (b - a) * t;
  const DECK = 1.75;                                   // deck height; clearance under the frame is about 1.4 m

  function createScene(canvas) {
    const renderer = new T3.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: !!window.HMPC_FILM });
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = T3.PCFSoftShadowMap;
    renderer.toneMapping = T3.ACESFilmicToneMapping;
    const scene = new T3.Scene(), camera = new T3.PerspectiveCamera(38, 1, 0.1, 400);
    scene.fog = new T3.Fog(0xcfe3ee, 45, 190);
    const mat = (c, o) => new T3.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.85 }, o));
    const add = (p, g, m, x, y, z, o) => { const e = new T3.Mesh(g, m); e.position.set(x || 0, y || 0, z || 0); e.castShadow = !(o && o.noCast); e.receiveShadow = true; p.add(e); return e; };
    const box = (a, b, c) => new T3.BoxGeometry(a, b, c), cyl = (r, h, n, r2) => new T3.CylinderGeometry(r2 === undefined ? r : r2, r, h, n || 20);
    const rnd = H.rng(42);

    /* sky and light */
    const sky = new T3.Mesh(new T3.SphereGeometry(250, 32, 16), new T3.ShaderMaterial({
      side: T3.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new T3.Color() }, low: { value: new T3.Color() }, sun: { value: new T3.Vector3(0, 1, 0) }, glow: { value: 0 } },
      vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 low; uniform vec3 sun; uniform float glow; varying vec3 p; void main(){ vec3 n = normalize(p); float h = pow(clamp(n.y*1.5,0.,1.),.6); vec3 c = mix(low, top, h); float s = max(dot(n, normalize(sun)),0.); c += vec3(1.,.82,.5)*(pow(s,700.)*3. + pow(s,14.)*.32)*glow; gl_FragColor = vec4(c,1.); #include <colorspace_fragment>\n }'
        .replace('#include', '\n#include')
    }));
    scene.add(sky);
    const hemi = new T3.HemisphereLight(0xffffff, 0x8a6a48, 1); scene.add(hemi);
    const sun = new T3.DirectionalLight(0xffffff, 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 5, far: 90 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    scene.add(sun, sun.target);

    /* land */
    const ground = new T3.Mesh(new T3.CircleGeometry(200, 48).rotateX(-Math.PI / 2), mat(0x9aa35a)); ground.position.y = -0.06; ground.receiveShadow = true; scene.add(ground);
    for (let i = 0; i < 9; i++) {                       // neighbouring fields, long strips
      const s = new T3.Mesh(new T3.PlaneGeometry(26, 60).rotateX(-Math.PI / 2), mat([0xb79a5b, 0x7f9a48, 0xc2ab66, 0x94813f][i % 4]));
      s.position.set((i - 4) * 27 + 6, -0.05, -52 - (i % 3) * 4); s.receiveShadow = true; scene.add(s);
    }
    const yard = add(scene, new T3.PlaneGeometry(17.5, 15.4).rotateX(-Math.PI / 2), mat(0x8d6b47), -0.9, -0.035, 0.9, { noCast: 1 });
    yard.castShadow = false;
    const hill = mat(0x6d8a55, { fog: true });
    for (let i = 0; i < 13; i++) { const m = new T3.Mesh(new T3.SphereGeometry(1, 20, 10), hill); m.scale.set(30 + rnd() * 26, 5 + rnd() * 9, 16); m.position.set(-170 + i * 28, -2, -140 - rnd() * 25); scene.add(m); }
    { // trees
      const tg = new T3.InstancedMesh(new T3.IcosahedronGeometry(1, 1), mat(0x4e7a3a, { flatShading: true }), 90), tr = new T3.InstancedMesh(cyl(0.14, 1.6, 6), mat(0x6b4a30), 45), M = new T3.Matrix4(), q = new T3.Quaternion();
      for (let i = 0; i < 45; i++) {
        const x = i < 28 ? -60 + i * 4.6 + rnd() * 2 : (rnd() < 0.5 ? -1 : 1) * (22 + rnd() * 30), z = i < 28 ? -24 - rnd() * 3 : -18 + rnd() * 26, s = 1.1 + rnd() * 1.1;
        tr.setMatrixAt(i, M.compose(new T3.Vector3(x, 0.7 * s, z), q, new T3.Vector3(s, s, s)));
        tg.setMatrixAt(i * 2, M.compose(new T3.Vector3(x, 2.1 * s, z), q, new T3.Vector3(s, s * 1.1, s)));
        tg.setMatrixAt(i * 2 + 1, M.compose(new T3.Vector3(x + 0.5 * s, 2.7 * s, z + 0.2), q, new T3.Vector3(s * 0.7, s * 0.75, s * 0.7)));
      }
      tg.castShadow = tr.castShadow = false; scene.add(tg, tr);
    }
    { // barn
      const b = new T3.Group(), red = mat(0xa63d2a), roof = mat(0x5b5f63, { metalness: 0.3, roughness: 0.5 }); b.position.set(15, 0, -15); b.rotation.y = -0.5;
      add(b, box(7, 3.2, 5), red, 0, 1.6, 0); const sh = new T3.Shape(); sh.moveTo(-2.8, 0); sh.lineTo(0, 2); sh.lineTo(2.8, 0);
      const g = new T3.ExtrudeGeometry(sh, { depth: 7.4, bevelEnabled: false }); const e = add(b, g, roof, -3.7, 3.15, 0); e.rotation.y = Math.PI / 2;
      add(b, box(0.08, 2.3, 2), mat(0xf1ece0), -3.53, 1.15, 0); add(b, box(1.6, 1.8, 0.08), mat(0xf1ece0), 0, 1.2, 2.53); scene.add(b);
    }

    /* the 25 cells */
    const cells = [], dry = new T3.Color(0xc79a63), wet = new T3.Color(0x4a2f1c), map = [[0xc9822b, 0], [0xe6b65c, .3], [0xd9dfb4, .46], [0x5fb0d6, .62], [0x1450a8, 1]].map(a => [new T3.Color(a[0]), a[1]]);
    const cg = new T3.PlaneGeometry(1.62, 1.96, 10, 12).rotateX(-Math.PI / 2);
    { const p = cg.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i) / 0.81; p.setY(i, 0.10 * (1 - x * x * x * x) + 0.012 * Math.sin(i * 12.9) * (1 - x * x)); } cg.computeVertexNormals(); }
    for (let z = 0; z < H.NZ; z++) {
      const m = mat(0xffffff, { roughness: 1 }), c = new T3.Mesh(cg, m); c.position.set(H.bedX(Math.floor(z / H.CELLS)), 0, -H.cellY(z % H.CELLS)); c.receiveShadow = true; c.userData.z = z;
      const w = new T3.Mesh(new T3.PlaneGeometry(1.6, 1.96).rotateX(-Math.PI / 2), new T3.MeshStandardMaterial({ color: 0x5f97bd, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0 })); w.position.y = 0.05; c.add(w); c.userData.water = w;
      cells.push(c); scene.add(c);
    }
    const mark = new T3.LineSegments(new T3.EdgesGeometry(box(1.95, 0.02, 1.98)), new T3.LineBasicMaterial({ color: 0xffffff })); mark.visible = false; mark.position.y = 0.16; scene.add(mark);
    for (let b = 0; b < H.BEDS; b++) for (const s of [-1, 1]) {   // bed-end tags the rover navigates by
      const x = H.bedX(b), z = s * 5.45; add(scene, cyl(0.025, 0.5, 8), mat(0x55585c), x, 0.25, z); add(scene, box(0.24, 0.24, 0.02), mat(0xffffff), x, 0.55, z); add(scene, box(0.15, 0.15, 0.03), mat(0x151515), x, 0.55, z);
    }

    /* crop */
    let plants = null, plantKey = '';
    function leafGeometry(kind) {
      const pos = [], idx = [], r = H.rng(5);
      const leaf = (yaw, y0, len, w, up, droop) => {
        const n = 5, b = pos.length / 3, c = Math.cos(yaw), s = Math.sin(yaw);
        for (let i = 0; i <= n; i++) { const t = i / n, d = len * t, y = y0 + up * t - droop * t * t, ww = w * Math.sin(Math.PI * (0.12 + 0.88 * t)) * 0.5; pos.push(d * c - ww * s, y + ww * 0.3, d * s + ww * c, d * c, y, d * s, d * c + ww * s, y + ww * 0.3, d * s - ww * c); }
        for (let i = 0; i < n; i++) { const a = b + i * 3; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); }
      };
      if (kind === 'maize') for (let i = 0; i < 8; i++) leaf(i * 2.75, 0.08 + i * 0.1, 0.42 - i * 0.02, 0.075, 0.36, 0.3);
      else if (kind === 'wheat') for (let i = 0; i < 14; i++) leaf(r() * 6.28, 0, 0.16 + r() * 0.08, 0.03, 1, 0.12);
      else if (kind === 'lettuce') for (let i = 0; i < 15; i++) leaf(i * 2.4, 0, 0.62 - i * 0.02, 0.5, 0.3 + i * 0.05, 0.12);
      else for (let i = 0; i < 26; i++) { const a = i * 2.4, k = i / 26; leaf(a, 0.15 + k * 0.6, 0.45 - k * 0.22, 0.2, 0.2, 0.14); }
      if (kind === 'maize') { const b = pos.length / 3; for (const [y, w] of [[0, .025], [0.95, .012]]) for (let i = 0; i < 4; i++) pos.push(w * Math.cos(i * 1.57), y, w * Math.sin(i * 1.57)); for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; idx.push(b + i, b + 4 + i, b + j, b + j, b + 4 + i, b + 4 + j); } }
      const g = new T3.BufferGeometry(); g.setAttribute('position', new T3.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
    }
    function setCrop(crop, h) {
      const key = crop + h.toFixed(2); if (key === plantKey) return; plantKey = key;
      if (plants) { scene.remove(plants); plants.geometry.dispose(); }
      const per = crop === 'lettuce' ? 6 : 5, n = H.NZ * 2 * per, M = new T3.Matrix4(), q = new T3.Quaternion(), Y = new T3.Vector3(0, 1, 0), r = H.rng(9);
      plants = new T3.InstancedMesh(leafGeometry(crop), mat(0xffffff, { side: T3.DoubleSide, roughness: 0.7 }), n); plants.castShadow = true; plants.receiveShadow = true; let k = 0;
      const wide = crop === 'maize' ? Math.max(0.5, h * 0.75) : crop === 'wheat' ? 0.9 : clampW(h);
      function clampW(a) { return Math.min(0.85, Math.max(0.25, a * 1.1)); }
      for (let z = 0; z < H.NZ; z++) for (let row = 0; row < 2; row++) for (let i = 0; i < per; i++) {
        const s = 0.85 + r() * 0.3; q.setFromAxisAngle(Y, r() * 6.28);
        plants.setMatrixAt(k++, M.compose(new T3.Vector3(H.bedX(Math.floor(z / 5)) + (row - 0.5) * 0.8 + (r() - 0.5) * 0.07, 0.08, -H.cellY(z % 5) - 0.95 + (i + 0.5) * 1.9 / per + (r() - 0.5) * 0.06), q, new T3.Vector3(wide * s, h * s, wide * s)));
      }
      plants.userData.per = per * 2; plants.setColorAt(0, new T3.Color(1, 1, 1)); scene.add(plants);
    }

    /* dock: header tank, hose reel, weather mast */
    const dx = H.DOCK.x, dz = -H.DOCK.y, steel = mat(0x8d949a, { metalness: 0.6, roughness: 0.4 }), dark = mat(0x23282b, { roughness: 0.6 }), orange = mat(0xff6a22, { roughness: 0.45 }), blue = mat(0x2a6fb5, { roughness: 0.4 });
    { const g = new T3.Group(); g.position.set(dx - 1.9, 0, dz - 3.6); for (const a of [-1, 1]) for (const b of [-1, 1]) add(g, cyl(0.06, 2.4, 8), steel, a * 0.7, 1.2, b * 0.7); add(g, box(1.8, 0.08, 1.8), steel, 0, 2.4, 0); add(g, cyl(0.95, 1.7, 28), blue, 0, 3.3, 0); add(g, cyl(0.95, 0.25, 28, 0.35), blue, 0, 4.27, 0); add(g, cyl(0.04, 2.4, 8), dark, 0.5, 1.2, 0.9); scene.add(g); }
    { const g = new T3.Group(); g.position.set(dx - 1.75, 0, dz); const r = add(g, cyl(0.5, 0.5, 26), dark, 0, 0.62, 0); r.rotation.x = Math.PI / 2; for (const s of [-1, 1]) { const f = add(g, new T3.TorusGeometry(0.6, 0.035, 8, 30), orange, 0, 0.62, s * 0.28); f.castShadow = true; } add(g, box(1.1, 0.08, 0.9), steel, 0, 0.04, 0); scene.add(g); }
    { const g = new T3.Group(); g.position.set(dx - 1.6, 0, dz + 1.9); add(g, cyl(0.035, 2.6, 8), steel, 0, 1.3, 0); add(g, cyl(0.09, 0.26, 14), mat(0xf5f5f0), 0.3, 2.45, 0); add(g, box(0.6, 0.03, 0.03), steel, 0, 2.3, 0); add(g, cyl(0.07, 0.05, 14), dark, -0.28, 2.36, 0); scene.add(g); }
    const pad = add(scene, box(2.7, 0.03, 2.5), mat(0xb9b4a8), dx, -0.02, dz, { noCast: 1 }); pad.castShadow = false;

    /* the rover */
    const rover = new T3.Group(); scene.add(rover);
    const wheels = [], wg = new T3.Group();
    { const rubber = mat(0x1b1d1e, { roughness: 0.95 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const leg = new T3.Group(); leg.position.set(sx * 1.0, 0, sz * 0.72); add(leg, box(0.09, DECK - 0.55, 0.09), orange, 0, (DECK + 0.45) / 2, 0); add(leg, cyl(0.075, 0.2, 14), dark, 0, 0.62, 0);
        const st = new T3.Group(); leg.add(st); add(st, box(0.05, 0.42, 0.07), steel, sx * 0.1, 0.42, 0); const w = new T3.Group(); w.position.y = 0.23; st.add(w);
        const tyre = add(w, cyl(0.23, 0.13, 26), rubber); tyre.rotation.z = Math.PI / 2; const hub = add(w, cyl(0.11, 0.145, 12), orange); hub.rotation.z = Math.PI / 2;
        for (let i = 0; i < 12; i++) { const l = add(w, box(0.14, 0.03, 0.05), rubber, 0, Math.cos(i * 0.5236) * 0.235, Math.sin(i * 0.5236) * 0.235); l.rotation.x = i * 0.5236; }
        wheels.push({ st, w }); wg.add(leg);
      }
      rover.add(wg);
      for (const sz of [-1, 1]) add(rover, box(2.09, 0.09, 0.09), orange, 0, DECK, sz * 0.72); for (const sx of [-1, 1]) add(rover, box(0.09, 0.09, 1.5), orange, sx * 1.0, DECK, 0); add(rover, box(1.95, 0.03, 1.36), dark, 0, DECK, 0);
    }
    { // solar canopy
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 340; const x = cv.getContext('2d'); x.fillStyle = '#10264a'; x.fillRect(0, 0, 512, 340); x.strokeStyle = '#8fa8c8'; for (let i = 0; i <= 12; i++) { x.lineWidth = i % 6 ? 1.5 : 5; x.beginPath(); x.moveTo(i * 512 / 12, 0); x.lineTo(i * 512 / 12, 340); x.stroke(); } for (let i = 0; i <= 8; i++) { x.lineWidth = i % 4 ? 1.5 : 5; x.beginPath(); x.moveTo(0, i * 42.5); x.lineTo(512, i * 42.5); x.stroke(); }
      const tx = new T3.CanvasTexture(cv); tx.colorSpace = T3.SRGBColorSpace; tx.anisotropy = 4; const top = new T3.MeshStandardMaterial({ map: tx, roughness: 0.25, metalness: 0.2 }), side = mat(0xc8cdd1, { metalness: 0.5, roughness: 0.4 });
      const p = new T3.Mesh(box(1.7, 0.04, 1.1), [side, side, top, side, side, side]); p.position.set(0.05, DECK + 0.62, -0.05); p.rotation.x = 0.16; p.castShadow = true; rover.add(p);
      for (const a of [-1, 1]) for (const b of [-1, 1]) add(rover, cyl(0.018, 0.58, 6), steel, a * 0.7, DECK + 0.3, b * 0.4);
    }
    add(rover, box(0.5, 0.26, 0.36), mat(0xe9ebe8, { roughness: 0.4 }), -0.55, DECK + 0.15, 0.4);              // controller box
    add(rover, box(0.42, 0.22, 0.3), dark, -0.5, DECK + 0.13, -0.3);                                           // battery
    { const m = add(rover, cyl(0.11, 0.36, 20), blue, 0.4, DECK + 0.16, 0.25); m.rotation.z = Math.PI / 2; const v = add(rover, cyl(0.15, 0.12, 20), steel, 0.65, DECK + 0.16, 0.25); v.rotation.z = Math.PI / 2; }   // motor and pump
    const led = new T3.Mesh(new T3.SphereGeometry(0.05, 12, 8), new T3.MeshBasicMaterial({ color: 0x35d07f })); led.position.set(-0.93, DECK + 0.98, 0.62); rover.add(led); add(rover, cyl(0.02, 0.95, 8), steel, -0.93, DECK + 0.48, 0.62);
    const headlight = new T3.SpotLight(0xfff1cf, 0, 14, 0.6, 0.6, 1.2); headlight.position.set(0, DECK - 0.1, 0.8); headlight.target.position.set(0, 0, 5); rover.add(headlight, headlight.target);
    const boomY = 1.32; { const b = add(rover, cyl(0.025, 1.8, 10), steel, 0, boomY, -0.45); b.rotation.z = Math.PI / 2; for (const s of [-1, 1]) add(rover, box(0.03, DECK - boomY, 0.03), steel, s * 0.6, (DECK + boomY) / 2, -0.45); for (let i = 0; i < 5; i++) add(rover, cyl(0.03, 0.09, 8, 0.02), orange, (i - 2) * 0.36, boomY - 0.05, -0.45); }
    const probe = new T3.Group(); { add(probe, cyl(0.022, 1.25, 8), steel, 0, 0.62, 0); add(probe, cyl(0.004, 0.18, 8, 0.022), orange, 0, -0.08, 0); add(probe, box(0.1, 0.12, 0.1), orange, 0, 1.2, 0); probe.position.set(0, 0.95, 0.3); rover.add(probe); }
    /* spray and rain, drawn as short streaks */
    const streaks = (n, color, op) => { const g = new T3.BufferGeometry(); g.setAttribute('position', new T3.BufferAttribute(new Float32Array(n * 6), 3)); const l = new T3.LineSegments(g, new T3.LineBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false })); l.frustumCulled = false; l.visible = false; return l; };
    const NS = 700, spray = streaks(NS, 0xe4f4ff, 0.75), sd = Array.from({ length: NS }, () => [(Math.floor(rnd() * 5) - 2) * 0.36, (rnd() - 0.5) * 2, (rnd() - 0.5) * 2, rnd()]); rover.add(spray);
    const NR = 2600, rainL = streaks(NR, 0xb8d3e6, 0.5), rd = Array.from({ length: NR }, () => [(rnd() - 0.5) * 44, (rnd() - 0.5) * 44, rnd()]); scene.add(rainL);
    /* clouds */
    const clouds = []; { const cm = () => new T3.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.9, fog: false });
      for (let i = 0; i < 9; i++) { const g = new T3.Group(), m = cm(); for (let k = 0; k < 7; k++) { const s = new T3.Mesh(new T3.SphereGeometry(1, 14, 10), m); s.position.set((k - 3) * 2.6 + rnd() * 2, rnd() * 1.4, rnd() * 3); s.scale.set(3 + rnd() * 2, 1.4 + rnd() * 1.4 - Math.abs(k - 3) * 0.2, 2.6); g.add(s); } g.position.set(-90 + i * 22, 30 + rnd() * 12, -75 - rnd() * 40); g.userData = { m, x: g.position.x }; clouds.push(g); scene.add(g); } }
    /* hose: from the reel, along the headland, up the bed to the rover */
    let hose = null, hoseKey = ''; const hoseMat = mat(0x1f4f86, { roughness: 0.5 });
    function setHose(x, z) {
      const key = x.toFixed(2) + z.toFixed(2); if (key === hoseKey) return; hoseKey = key;
      const p = [new T3.Vector3(dx - 1.75, 0.2, dz), new T3.Vector3(dx - 1.1, 0.03, dz + 0.25)], ex = x - 0.1; if (ex > dx + 0.3) p.push(new T3.Vector3(lerp(dx, ex, 0.5), 0.03, dz + 0.3), new T3.Vector3(ex - 0.35, 0.03, dz + 0.15));
      if (z < dz - 1.2) { p.push(new T3.Vector3(ex, 0.05, dz - 0.7)); if (z < dz - 3) p.push(new T3.Vector3(ex + 0.04, 0.17, (z + dz) / 2)); }
      p.push(new T3.Vector3(ex, 0.2, z + 0.95), new T3.Vector3(ex + 0.15, DECK - 0.1, z + 0.62));
      const g = new T3.TubeGeometry(new T3.CatmullRomCurve3(p, false, 'centripetal'), 60, 0.026, 6);
      if (hose) { hose.geometry.dispose(); hose.geometry = g; } else { hose = new T3.Mesh(g, hoseMat); hose.castShadow = true; scene.add(hose); }
    }

    /* camera: drag to orbit, wheel or pinch to zoom */
    const cam = { yaw: -0.55, pitch: 0.5, dist: 21, tx: -0.8, ty: 0.6, tz: 0.3, mode: 'field' }, want = Object.assign({}, cam);
    const VIEWS = { field: { yaw: -0.5, pitch: 0.36, dist: 23, tx: -1.9, ty: 0.9, tz: 1.6 }, follow: { yaw: -0.75, pitch: 0.3, dist: 7.5, ty: 1.0 }, map: { yaw: 0, pitch: 1.5, dist: 23, tx: -1, ty: 0, tz: 0.7 }, probe: { yaw: -0.8, pitch: 0.36, dist: 6, ty: 0.7 } };
    function view(name, snap) { Object.assign(want, VIEWS[name], { mode: name }); if (snap) Object.assign(cam, want); }
    const ptr = new Map(); let pinch = 0, moved = 0, onPick = null;
    canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; });
    canvas.addEventListener('pointermove', e => {
      const p = ptr.get(e.pointerId); if (!p) return; const mx = e.clientX - p[0], my = e.clientY - p[1]; ptr.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(mx) + Math.abs(my);
      if (ptr.size === 1) { want.yaw -= mx * 0.006; want.pitch = H.clamp(want.pitch + my * 0.005, 0.06, 1.55); }
      else { const a = [...ptr.values()], d = Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]); if (pinch) want.dist = H.clamp(want.dist * pinch / d, 3, 60); pinch = d; }
    });
    const up = e => { if (ptr.size === 1 && moved < 6 && e.type === 'pointerup' && onPick) { const r = canvas.getBoundingClientRect(), ray = new T3.Raycaster(); ray.setFromCamera(new T3.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), camera); const hit = ray.intersectObjects(cells, false)[0]; onPick(hit ? hit.object.userData.z : -1); } ptr.delete(e.pointerId); pinch = 0; };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', e => { e.preventDefault(); want.dist = H.clamp(want.dist * Math.exp(e.deltaY * 0.001), 3, 60); }, { passive: false });

    const col = new T3.Color(), c2 = new T3.Color(); let sprayLvl = 0, rainLvl = 0, probeY = 0, roll = 0, lastX = 0, lastZ = 0;
    const heat = (u, out) => { u = H.clamp(u, 0, 1); for (let i = 1; i < map.length; i++) if (u <= map[i][1]) return out.lerpColors(map[i - 1][0], map[i][0], (u - map[i - 1][1]) / (map[i][1] - map[i - 1][1])); return out.copy(map[map.length - 1][0]); };
    /* s: robot System, pose {x,y,lat,steer}, clock = seconds of animation, dt = seconds since last frame */
    function render(s, pose, clock, dt, opt) {
      const w = s.w, i = s.now(), h = (s.t / 3600) % 24, k = 1 - Math.exp(-dt * 5);
      setCrop(s.c.crop, H.cropHeight(s.c.crop, s.c.cropDay + Math.floor(s.t / 86400)));
      const el = Math.sin(Math.PI * (h - 6) / 12), day = H.clamp(el * 4 + 0.45, 0, 1), low = H.clamp(1 - Math.abs(el) * 3.2, 0, 1), clear = w.clear[i], P = w.P[i];
      const a = Math.PI * (h - 6) / 12, sv = new T3.Vector3(Math.cos(a) * 1.0, Math.max(el, -0.3), 0.42).normalize();
      const over = P > 0 ? 1 : H.clamp(1 - clear, 0, 1) * 0.8; render.over = lerp(render.over === undefined ? over : render.over, over, k); const o = render.over;
      sky.material.uniforms.top.value.set(0x0b1a33).lerp(col.set(0x3f8fd2), day).lerp(col.set(0x6d7f8c), o * 0.85 * day);
      sky.material.uniforms.low.value.set(0x223350).lerp(col.set(0xcfe6f2), day).lerp(col.set(0xf6b078), low * 0.75 * (1 - o)).lerp(col.set(0xa9b5bb), o * 0.8 * day);
      sky.material.uniforms.sun.value.copy(sv); sky.material.uniforms.glow.value = (1 - o) * H.clamp(el * 6 + 1, 0, 1);
      scene.fog.color.copy(sky.material.uniforms.low.value);
      const night = el <= 0; sun.position.copy(night ? new T3.Vector3(-0.4, 0.8, 0.5) : sv).multiplyScalar(45); sun.color.set(night ? 0x8fb0ff : 0xfff3df).lerp(col.set(0xff9d55), night ? 0 : low * 0.8);
      sun.intensity = night ? 0.5 : lerp(0.3, 3.1, H.clamp(el * 3, 0, 1)) * (1 - o * 0.85); hemi.intensity = lerp(0.85, 1.3, day) * (1 - o * 0.15); renderer.toneMappingExposure = 1.3;
      clouds.forEach((c, j) => { c.position.x = ((c.userData.x + clock * 0.5 + 100) % 200) - 100; c.userData.m.opacity = 0.93 * H.clamp(s.c.clouds * 9 - j * 0.8 + 1.2 + o * 9, 0, 1); c.userData.m.color.set(0xffffff).lerp(col.set(0x7c868d), o * 0.8); c.visible = c.userData.m.opacity > 0.02; });
      // soil and plants
      const so = s.f.s; for (let z = 0; z < H.NZ; z++) {
        const c = cells[z], u = (s.f.theta[z] - so.wp) / (so.fc - so.wp), surf = H.clamp(u * 0.55 + s.f.pond[z] * 0.5, 0, 1);
        if (opt.heat) heat((s.f.theta[z] - so.wp) / (so.fc * 1.1 - so.wp), col).multiplyScalar(0.55); else col.lerpColors(dry, wet, surf);
        c.material.color.lerp(col, Math.min(1, k * 2)); c.userData.water.material.opacity = opt.heat ? 0 : H.clamp(s.f.pond[z] / 9, 0, 0.62);
        const ks = H.stressKs(s.f.theta[z], so, s.crop.p); c2.set(0x5f9e3a).lerp(col.set(0xb8a24a), (1 - ks) * 1.0); for (let q = 0; q < plants.userData.per; q++) plants.setColorAt(z * plants.userData.per + q, c2);
      }
      plants.instanceColor.needsUpdate = true; plants.visible = !opt.hideCrop;
      mark.visible = opt.pick >= 0; if (mark.visible) { mark.position.x = cells[opt.pick].position.x; mark.position.z = cells[opt.pick].position.z; }
      // rover
      const x = pose.x + pose.lat, z = -pose.y; rover.position.set(x, 0, z); const mz = Math.abs(z - lastZ) + Math.abs(x - lastX); roll += Math.min(mz, 0.6) * Math.sign(lastZ - z || x - lastX || 1) / 0.23; lastX = x; lastZ = z;
      wheels.forEach(q => { q.st.rotation.y = pose.steer * Math.PI / 180; q.w.rotation.x = -roll; });
      setHose(x, z); probeY = lerp(probeY, s.dip > 0 ? 1 : 0, 1 - Math.exp(-dt * 9)); probe.position.y = 0.95 - 0.92 * probeY;
      led.material.color.set(s.mode === 'watering' ? 0x3aa0ff : s.mode === 'survey' ? 0xffc21a : s.mode === 'charging' ? 0xff4a3a : 0x35d07f); headlight.intensity = (1 - day) * 25 * (s.mode === 'docked' ? 0 : 1);
      sprayLvl = lerp(sprayLvl, s.Q > 0 ? 1 : 0, 1 - Math.exp(-dt * 10)); spray.visible = sprayLvl > 0.03;
      if (spray.visible) { const p = spray.geometry.attributes.position.array; for (let q = 0; q < NS; q++) { const d = sd[q], u = (clock * 2.4 + d[3]) % 1, u2 = Math.min(1, u + 0.07), f = (v, n) => { p[n] = d[0] + d[1] * 0.32 * v; p[n + 1] = boomY - 0.1 - (boomY - 0.18) * (0.35 * v + 0.65 * v * v); p[n + 2] = -0.45 + d[2] * 0.26 * v; }; f(u, q * 6); f(u2, q * 6 + 3); } spray.geometry.attributes.position.needsUpdate = true; spray.material.opacity = 0.75 * sprayLvl; }
      rainLvl = lerp(rainLvl, P > 0 ? 1 : 0, 1 - Math.exp(-dt * 4)); rainL.visible = rainLvl > 0.03;
      if (rainL.visible) { const p = rainL.geometry.attributes.position.array; for (let q = 0; q < NR; q++) { const d = rd[q], y = 16 * (1 - (clock * 1.5 + d[2]) % 1), n = q * 6; p[n] = d[0]; p[n + 1] = y; p[n + 2] = d[1]; p[n + 3] = d[0] + 0.05; p[n + 4] = y + 0.55; p[n + 5] = d[1]; } rainL.geometry.attributes.position.needsUpdate = true; rainL.material.opacity = 0.5 * rainLvl; }
      // camera
      if (want.mode === 'follow' || want.mode === 'probe') { want.tx = x; want.tz = z; }
      const kc = opt.camK || k; for (const q of ['yaw', 'pitch', 'dist', 'tx', 'ty', 'tz']) cam[q] = lerp(cam[q], want[q], kc);
      const W = canvas.clientWidth || 1, V = canvas.clientHeight || 1, pr = Math.min(window.devicePixelRatio || 1, 2); if (render.W !== W || render.V !== V) { render.W = W; render.V = V; renderer.setPixelRatio(pr); renderer.setSize(W, V, false); camera.aspect = W / V; camera.updateProjectionMatrix(); }
      const D = cam.dist * Math.max(1, 1.25 / camera.aspect), cp = Math.cos(cam.pitch);
      camera.position.set(cam.tx + D * cp * Math.sin(cam.yaw), Math.max(0.25, cam.ty + D * Math.sin(cam.pitch)), cam.tz + D * cp * Math.cos(cam.yaw)); camera.lookAt(cam.tx, cam.ty, cam.tz);
      renderer.render(scene, camera);
    }
    return { render, view, cam, want, set onPick(f) { onPick = f; }, project(x, y, z) { const v = new T3.Vector3(x, y, z).project(camera); return [(v.x + 1) / 2 * canvas.clientWidth, (1 - v.y) / 2 * canvas.clientHeight]; }, heatCss(u) { return '#' + heat(u, col).getHexString(); } };
  }
  window.createScene = createScene;
})();
