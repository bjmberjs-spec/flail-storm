/* Flailnaut — real 3D arena (three.js r128, local copy). Own models built in code:
   round hero with eyes, spiked wrecking ball on a chain, squishy monsters per type, crystals, coins, hearts.
   Tilted perspective camera follows the hero; the 2D canvas on top keeps HUD and menus. */
(function () {
  'use strict';
  const T = window.THREE; if (!T) { window.Arena3D = null; return; }
  const store = { get(k, d) { try { const v = localStorage.getItem('flailnaut3d_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('flailnaut3d_' + k, JSON.stringify(v)); } catch (e) {} } };
  function guessQ() { const hc = navigator.hardwareConcurrency || 4, dm = navigator.deviceMemory || 4, mob = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent); if (hc <= 2 || dm <= 2) return 0; if (mob && (hc <= 6 || dm <= 4)) return 1; return 2; }
  const AR = 1500, TILT = 56 * Math.PI / 180, FOV = 40;
  let R = null, scene, cam, hemi, sun, W = 0, H = 0, DPR = 1, Q = 2, gfx = 'auto', last = performance.now(), built = -1;
  const fps = { n: 0, sum: 0, t: 0, done: false, tries: 0 };
  function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return new T.CanvasTexture(c); }
  const glowTex = canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.3, 'rgba(255,255,255,0.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
  // arena themes (set by the game): colours of floor, sky, wall, decorations, Titan
  let TH = { id: 0, bg: 0x0d0b1e, out: 0x1e1840, f: ['#2a2550', '#2f2a5a', '#28234c', 'rgba(170,150,255,0.25)'], edgeH: 0.84, crys: [0x8a5aff, 0x3fd0ff, 0xff6bd0], rock: 0x3a3360, sky: 0xdcd6ff, gnd: 0x2a1a40, boss: 0xff3df0, dec: 'crystal' }, thId = 0;
  const floorCache = {};
  function floorFor(th) {
    if (floorCache[th.id]) return floorCache[th.id];
    const f = th.f, tx = canvasTex(256, 256, (g) => {
      g.fillStyle = f[0]; g.fillRect(0, 0, 256, 256);
      for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { g.fillStyle = (x + y) % 2 ? f[1] : f[2]; g.fillRect(x * 128 + 3, y * 128 + 3, 122, 122); g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x * 128 + 3, y * 128 + 3, 122, 8); }
      g.fillStyle = f[3]; for (const [x, y] of [[0, 0], [128, 0], [0, 128], [128, 128]]) { g.beginPath(); g.arc(x + 1, y + 1, 4, 0, 7); g.fill(); }
    });
    tx.wrapS = tx.wrapT = T.RepeatWrapping; tx.repeat.set(AR * 2 / 160, AR * 2 / 160);
    return (floorCache[th.id] = tx);
  }
  const floorTex = canvasTex(256, 256, (g) => {
    g.fillStyle = '#2a2550'; g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { g.fillStyle = (x + y) % 2 ? '#2f2a5a' : '#28234c'; g.fillRect(x * 128 + 3, y * 128 + 3, 122, 122); g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x * 128 + 3, y * 128 + 3, 122, 8); }
    g.fillStyle = 'rgba(170,150,255,0.25)'; for (const [x, y] of [[0, 0], [128, 0], [0, 128], [128, 128]]) { g.beginPath(); g.arc(x + 1, y + 1, 4, 0, 7); g.fill(); }
  });
  floorTex.wrapS = floorTex.wrapT = T.RepeatWrapping; floorTex.repeat.set(AR * 2 / 160, AR * 2 / 160);
  let grad = null; function gradTex() { if (grad) return grad; grad = new T.DataTexture(new Uint8Array([120, 120, 120, 255, 200, 200, 200, 255, 255, 255, 255, 255]), 3, 1, T.RGBAFormat); grad.minFilter = grad.magFilter = T.NearestFilter; grad.needsUpdate = true; return grad; }
  const toon = (c, extra) => new T.MeshToonMaterial(Object.assign({ color: c, gradientMap: gradTex() }, extra || {}));
  // ---------- scene ----------
  let world, dyn, enemyIM = {}, eyeW, eyeB, eliteIM, chainIM, ballGrp = [], gemIM, coinIM, heartIM, bulletIM, sparkIM, partPts, ringPool = [], player, boss, edge, shadowOn;
  function init(canvas) {
    gfx = store.get('gfx', 'auto'); Q = gfx === 'auto' ? guessQ() : Math.max(0, ['low', 'med', 'high'].indexOf(gfx));
    try { R = new T.WebGLRenderer({ canvas, antialias: Q >= 1, alpha: false, powerPreference: 'high-performance' }); } catch (e) { R = null; return false; }
    if (!R.getContext()) { R = null; return false; }
    R.setClearColor(0x0d0b1e, 1); R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap;
    cam = new T.PerspectiveCamera(FOV, 1, 10, 9000);
    return true;
  }
  function setQ(v) { gfx = v; store.set('gfx', v); Q = v === 'auto' ? guessQ() : Math.max(0, ['low', 'med', 'high'].indexOf(v)); built = -1; fps.done = v !== 'auto'; fps.n = fps.sum = fps.t = 0; fps.tries = 0; }
  const ETYPES = { blob: [0x7cf06b, 0], dasher: [0xffb43a, 1], splitter: [0xc86bff, 2], mini: [0xe3a8ff, 2], shooter: [0x4fd8ff, 3], tank: [0xff5d73, 4] };
  function IM(geo, mat, n, shadow) { const m = new T.InstancedMesh(geo, mat, n); m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.count = 0; m.frustumCulled = false; m.castShadow = !!shadow && Q >= 1; dyn.add(m); return m; }
  let ballMats = null;
  function build() {
    built = Q; thId = TH.id; if (R) R.setClearColor(TH.bg, 1);
    scene = new T.Scene(); scene.fog = new T.Fog(TH.bg, 1400, 3800);
    hemi = new T.HemisphereLight(TH.sky, TH.gnd, 0.75); sun = new T.DirectionalLight(0xffffff, 0.75); scene.add(hemi, sun, sun.target);
    shadowOn = Q >= 1; sun.castShadow = shadowOn; sun.shadow.mapSize.set(Q >= 2 ? 2048 : 1024, Q >= 2 ? 2048 : 1024); const sc = sun.shadow.camera; sc.left = -900; sc.right = 900; sc.top = 900; sc.bottom = -900; sc.near = 10; sc.far = 3000; sun.shadow.bias = -0.0015;
    world = new T.Group(); dyn = new T.Group(); scene.add(world, dyn);
    // floor + outside ground + glowing edge wall
    const out = new T.Mesh(new T.PlaneGeometry(12000, 12000), new T.MeshLambertMaterial({ color: TH.out })); out.rotation.x = -Math.PI / 2; out.position.y = -2; out.receiveShadow = shadowOn; world.add(out);
    const fl = new T.Mesh(new T.CircleGeometry(AR, [48, 96, 128][Q]), new T.MeshLambertMaterial({ map: floorFor(TH) })); fl.rotation.x = -Math.PI / 2; fl.receiveShadow = shadowOn; world.add(fl);
    edge = new T.Mesh(new T.TorusGeometry(AR, 10, 8, [64, 128, 160][Q]), new T.MeshBasicMaterial({ color: 0xff3df0 })); edge.rotation.x = Math.PI / 2; edge.position.y = 8; world.add(edge);
    const wall = new T.Mesh(new T.CylinderGeometry(AR + 4, AR + 4, 60, [64, 128, 160][Q], 1, true), new T.MeshBasicMaterial({ color: new T.Color().setHSL(TH.edgeH, 1, 0.55), transparent: true, opacity: 0.18, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending })); wall.position.y = 30; world.add(wall);
    // decorations outside the arena: crystals and rocks
    const nDec = [40, 110, 180][Q]; let s = 77; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const crys = TH.dec === 'tree' ? new T.ConeGeometry(1.2, 3.2, 7) : TH.dec === 'ice' ? new T.ConeGeometry(0.8, 3.6, 4) : TH.dec === 'cactus' ? new T.CylinderGeometry(0.5, 0.6, 3, 8) : new T.ConeGeometry(1, 3, 5), rock = new T.DodecahedronGeometry(1, 0);
    const cm = TH.crys.map(c => toon(c, { emissive: c, emissiveIntensity: TH.dec === 'tree' ? 0.05 : 0.25 })), rm = toon(TH.rock);
    for (let i = 0; i < nDec; i++) { const a = r() * Math.PI * 2, d = AR + 80 + r() * 900, isC = r() < 0.65; const m = new T.Mesh(isC ? crys : rock, isC ? cm[i % 3] : rm); const sz = isC ? 14 + r() * 26 : 14 + r() * 30; m.scale.set(sz, sz, sz); m.position.set(Math.cos(a) * d, isC ? sz * 1.4 : sz * 0.4, Math.sin(a) * d); m.rotation.set((r() - 0.5) * 0.5, r() * 6, (r() - 0.5) * 0.5); m.castShadow = shadowOn && i % 3 === 0; world.add(m); }
    // instanced actors
    const seg = [10, 16, 22][Q];
    const geoBy = [new T.SphereGeometry(1, seg, seg * 0.7 | 0), new T.ConeGeometry(1.1, 2.2, Q ? 6 : 4), new T.SphereGeometry(1, seg, seg * 0.7 | 0), new T.OctahedronGeometry(1.2, 0), new T.CylinderGeometry(1, 1.05, 1.3, 6)];
    geoBy[1].rotateZ(-Math.PI / 2); // cone nose along +x
    for (const k in ETYPES) enemyIM[k] = IM(geoBy[ETYPES[k][1]], toon(ETYPES[k][0]), 600, true);
    for (const k in enemyIM) enemyIM[k].instanceColor = new T.InstancedBufferAttribute(new Float32Array(600 * 3).fill(1), 3);
    const eg = new T.SphereGeometry(1, 10, 8);
    eyeW = IM(eg, new T.MeshBasicMaterial({ color: 0xffffff }), 1400); eyeB = IM(eg, new T.MeshBasicMaterial({ color: 0x1a1030 }), 1400);
    eliteIM = IM(new T.TorusGeometry(1, 0.08, 6, 24), new T.MeshBasicMaterial({ color: 0xffd25a }), 200);
    chainIM = IM(new T.SphereGeometry(1, 8, 6), new T.MeshPhongMaterial({ color: 0xc9c4e3, shininess: 80 }), 400, true);
    chainIM.instanceColor = new T.InstancedBufferAttribute(new Float32Array(400 * 3).fill(1), 3);
    gemIM = IM(new T.OctahedronGeometry(1, 0), new T.MeshPhongMaterial({ color: 0x4fd8ff, emissive: 0x1a6080, shininess: 120, flatShading: true }), 1500);
    const cg = new T.CylinderGeometry(1, 1, 0.3, 14); cg.rotateX(Math.PI / 2); coinIM = IM(cg, new T.MeshPhongMaterial({ color: 0xffd25a, emissive: 0x6a4a00, shininess: 100 }), 300);
    heartIM = IM(new T.SphereGeometry(1, 12, 10), toon(0xff6b8b, { emissive: 0x501020 }), 30);
    bulletIM = IM(new T.SphereGeometry(1, 10, 8), new T.MeshBasicMaterial({ color: 0xff4d6d }), 400);
    sparkIM = IM(new T.SphereGeometry(1, 10, 8), new T.MeshBasicMaterial({ color: 0xffe36b }), 8);
    // particles
    const np = 1500, pg = new T.BufferGeometry(); pg.setAttribute('position', new T.BufferAttribute(new Float32Array(np * 3), 3).setUsage(T.DynamicDrawUsage)); pg.setAttribute('color', new T.BufferAttribute(new Float32Array(np * 3), 3).setUsage(T.DynamicDrawUsage));
    partPts = new T.Points(pg, new T.PointsMaterial({ size: 14, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending })); partPts.frustumCulled = false; dyn.add(partPts);
    ringPool = []; for (let i = 0; i < 24; i++) { const m = new T.Mesh(new T.RingGeometry(0.85, 1, 40), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending })); m.rotation.x = -Math.PI / 2; m.visible = false; dyn.add(m); ringPool.push(m); }
    // hero
    player = new T.Group(); const body = new T.Mesh(new T.SphereGeometry(1, seg + 4, seg), toon(0x3ff2d0)); body.castShadow = shadowOn; player.add(body); player.userData.body = body;
    const belt = new T.Mesh(new T.TorusGeometry(1.0, 0.1, 6, seg + 4), toon(0x0e6b62)); belt.rotation.x = Math.PI / 2; belt.position.y = -0.25; player.add(belt); player.userData.belt = belt;
    const antenna = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 0.6, 6), toon(0xc9c4e3)); antenna.position.y = 1.2; player.add(antenna);
    const bulb = new T.Mesh(new T.SphereGeometry(0.17, 10, 8), new T.MeshBasicMaterial({ color: 0xffd25a })); bulb.position.y = 1.55; player.add(bulb); player.userData.bulb = bulb; player.userData.antenna = antenna;
    // hero accessories (shown by the selected hero)
    const acc = {}; const accM = toon(0xffd25a, { emissive: 0x403000 });
    acc.crown = new T.Group(); for (let k = 0; k < 5; k++) { const c = new T.Mesh(new T.ConeGeometry(0.16, 0.42, 4), accM); const a = k / 5 * Math.PI * 2; c.position.set(Math.cos(a) * 0.5, 0.95, Math.sin(a) * 0.5); acc.crown.add(c); } { const r = new T.Mesh(new T.TorusGeometry(0.52, 0.08, 6, 16), accM); r.rotation.x = Math.PI / 2; r.position.y = 0.82; acc.crown.add(r); }
    acc.cap = new T.Group(); { const c = new T.Mesh(new T.SphereGeometry(0.8, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), accM); c.position.y = 0.45; acc.cap.add(c); const v = new T.Mesh(new T.CylinderGeometry(0.55, 0.55, 0.06, 14), accM); v.position.set(0.55, 0.5, 0); acc.cap.add(v); }
    acc.horns = new T.Group(); for (const sz of [-0.45, 0.45]) { const h = new T.Mesh(new T.ConeGeometry(0.14, 0.6, 8), accM); h.position.set(0, 1.0, sz); h.rotation.x = sz > 0 ? 0.5 : -0.5; acc.horns.add(h); }
    acc.ears = new T.Group(); for (const sz of [-0.5, 0.5]) { const e = new T.Mesh(new T.ConeGeometry(0.25, 0.5, 4), accM); e.position.set(-0.1, 0.95, sz); acc.ears.add(e); }
    acc.halo = new T.Group(); { const r = new T.Mesh(new T.TorusGeometry(0.5, 0.07, 6, 20), new T.MeshBasicMaterial({ color: 0xfff08a })); r.rotation.x = Math.PI / 2; r.position.y = 1.5; acc.halo.add(r); }
    acc.leaf = new T.Group(); { const l = new T.Mesh(new T.SphereGeometry(0.35, 8, 6), accM); l.scale.set(1, 0.3, 0.6); l.position.set(0, 1.1, 0); l.rotation.z = 0.6; acc.leaf.add(l); }
    for (const k in acc) { acc[k].visible = false; player.add(acc[k]); } player.userData.acc = acc; player.userData.accM = accM;
    for (const sx of [-0.36, 0.36]) { const w = new T.Mesh(eg, new T.MeshBasicMaterial({ color: 0xffffff })); w.scale.setScalar(0.32); w.position.set(0.74, 0.45, sx); player.add(w); const b = new T.Mesh(eg, new T.MeshBasicMaterial({ color: 0x10213a })); b.scale.setScalar(0.16); b.position.set(1.0, 0.5, sx); player.add(b); }
    const halo = new T.Sprite(new T.SpriteMaterial({ map: glowTex, color: 0x3ff2d0, transparent: true, opacity: 0.35, depthWrite: false, blending: T.AdditiveBlending })); halo.scale.set(5, 5, 1); player.add(halo); player.userData.halo = halo;
    dyn.add(player);
    // balls (up to 4 flails)
    ballGrp = []; const spikeG = new T.ConeGeometry(0.22, 0.55, 6), ballG = new T.SphereGeometry(1, seg, seg * 0.7 | 0), metal = new T.MeshPhongMaterial({ color: 0x8a86a8, specular: 0xffffff, shininess: 90 }), spikeM = new T.MeshPhongMaterial({ color: 0xd8d4f0, specular: 0xffffff, shininess: 120 });
    for (let i = 0; i < 4; i++) {
      const g = new T.Group(), inner = new T.Group(); const b = new T.Mesh(ballG, metal); ballMats = { metal, spikeM }; b.castShadow = shadowOn; inner.add(b);
      const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0.7, -0.7, 0], [-0.7, -0.7, 0]];
      for (const d of dirs.slice(0, Q ? 10 : 6)) { const sp = new T.Mesh(spikeG, spikeM); const v = new T.Vector3(...d).normalize(); sp.position.copy(v).multiplyScalar(1.05); sp.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), v); inner.add(sp); }
      const gl = new T.Sprite(new T.SpriteMaterial({ map: glowTex, color: 0xffd25a, transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending })); gl.scale.set(6, 6, 1); g.add(inner, gl); g.userData = { inner, gl }; g.visible = false; dyn.add(g); ballGrp.push(g);
    }
    // boss: big spiky crowned blob
    boss = new T.Group(); const bb = new T.Mesh(new T.IcosahedronGeometry(1, Q ? 2 : 1), toon(0xff3df0, { flatShading: true })); bb.castShadow = shadowOn; boss.add(bb); boss.userData.body = bb;
    for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2, sp = new T.Mesh(new T.ConeGeometry(0.16, 0.5, 6), toon(0x7a1572)); sp.position.set(Math.cos(a) * 1.0, 0.1, Math.sin(a) * 1.0); sp.rotation.set(0, 0, 0); sp.lookAt(Math.cos(a) * 3, 0.1, Math.sin(a) * 3); sp.rotateX(Math.PI / 2); boss.add(sp); }
    for (let k = 0; k < 5; k++) { const c = new T.Mesh(new T.ConeGeometry(0.12, 0.45, 4), new T.MeshPhongMaterial({ color: 0xffd25a, shininess: 100 })); const a = k / 5 * Math.PI * 2; c.position.set(Math.cos(a) * 0.3, 1.05, Math.sin(a) * 0.3); boss.add(c); }
    for (const sz of [-0.32, 0.32]) { const w = new T.Mesh(eg, new T.MeshBasicMaterial({ color: 0xffffff })); w.scale.setScalar(0.18); w.position.set(0.88, 0.3, sz); boss.add(w); const b = new T.Mesh(eg, new T.MeshBasicMaterial({ color: 0x1a1030 })); b.scale.setScalar(0.09); b.position.set(1.04, 0.3, sz); boss.add(b); }
    boss.visible = false; dyn.add(boss);
    // flails hurt color etc.
  }
  // ---------- per-frame ----------
  const M4 = new T.Matrix4(), QQ = new T.Quaternion(), V = new T.Vector3(), S3 = new T.Vector3(), E = new T.Euler(), C = new T.Color(), WHITE = new T.Color(1, 1, 1);
  function put(im, i, x, y, z, sx, sy, sz, ry, rx) { E.set(rx || 0, ry || 0, 0); QQ.setFromEuler(E); V.set(x, y, z); S3.set(sx, sy, sz); M4.compose(V, QQ, S3); im.setMatrixAt(i, M4); }
  function done(im, n) { im.count = n; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
  function frame(o) {
    if (!R) return false;
    if (o.theme && o.theme.id !== thId) { TH = o.theme; built = -1; }
    if (built !== Q) build();
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (o.w !== W || o.h !== H || o.dpr !== DPR) { W = o.w; H = o.h; DPR = o.dpr; R.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); }
    R.setPixelRatio([1, Math.min(DPR, 1.5), Math.min(DPR, 2)][Q]);
    // camera: show about the same area as the 2D view
    const visH = (H / o.Z) * 0.92, d = visH / 2 / Math.tan(FOV / 2 * Math.PI / 180);
    const sx = o.cam.shake ? (Math.random() - 0.5) * o.cam.shake * 2 : 0, sz = o.cam.shake ? (Math.random() - 0.5) * o.cam.shake * 2 : 0;
    cam.position.set(o.cam.x + sx, d * Math.sin(TILT), o.cam.y + sz + d * Math.cos(TILT)); cam.lookAt(o.cam.x + sx, 0, o.cam.y + sz);
    sun.position.set(o.cam.x - 500, 1400, o.cam.y + 300); sun.target.position.set(o.cam.x, 0, o.cam.y);
    edge.material.color.setHSL(TH.edgeH, 1, 0.55 + Math.sin(o.t * 2) * 0.08);
    const t = o.t, P = o.P;
    // hero
    const blink = P.inv > 0 && Math.floor(P.inv * 20) % 2 === 0;
    player.visible = !blink; player.position.set(P.x, P.r * 1.05 + Math.abs(Math.sin(t * 9)) * P.r * 0.12, P.y); player.scale.setScalar(P.r); player.rotation.y = -P.face;
    const LK = o.look || {}; const pu = player.userData;
    pu.body.material.color.set(P.hurtT > 0 ? 0xff8095 : (LK.body || 0x3ff2d0)); pu.belt.material.color.set(LK.belt || 0x0e6b62); pu.halo.material.color.set(LK.body || 0x3ff2d0);
    for (const k in pu.acc) pu.acc[k].visible = LK.acc === k; if (LK.acc) { pu.accM.color.set(LK.accCol || 0xffd25a); pu.antenna.visible = pu.bulb.visible = LK.acc !== 'cap' && LK.acc !== 'crown'; } else pu.antenna.visible = pu.bulb.visible = true;
    if (ballMats) { ballMats.metal.color.set(LK.ball || 0x8a86a8); ballMats.spikeM.color.set(LK.spike || 0xd8d4f0); ballMats.metal.emissive && ballMats.metal.emissive.set(LK.ballEm || 0x000000); }
    // enemies
    const cnt = {}; for (const k in enemyIM) cnt[k] = 0; let ne = 0, nl = 0; boss.visible = false;
    const vx = o.cam.x, vy = o.cam.y, vw = W / o.Z * 0.75 + 200, vh = H / o.Z * 0.75 + 200;
    for (const e of o.enemies) {
      if (Math.abs(e.x - vx) > vw || Math.abs(e.y - vy) > vh) continue;
      const r = e.r, sq = 1 + Math.sin(e.wob || 0) * 0.08, face = Math.atan2(P.y - e.y, P.x - e.x);
      if (e.type === 'boss') { boss.visible = true; boss.position.set(e.x, r * 0.95, e.y); boss.scale.set(r, r * sq, r); boss.rotation.y = -face; boss.userData.body.material.color.set(e.flash > 0 ? 0xffffff : TH.boss); continue; }
      const im = enemyIM[e.type]; if (!im) continue; const i = cnt[e.type]++;
      const shape = ETYPES[e.type][1], hy = shape === 4 ? r * 0.65 : r * 0.95;
      if (shape === 1) put(im, i, e.x, r * 0.9, e.y, r * 0.75, r * 0.75, r * 0.75, -face);
      else put(im, i, e.x, hy, e.y, r * sq, r / sq, r * sq, shape === 3 ? t * 2 : -face);
      C.set(e.flash > 0 ? 0xffffff : ETYPES[e.type][0]); im.instanceColor.setXYZ(i, C.r, C.g, C.b);
      if (ne < 1398) { const cx = Math.cos(face), cz = Math.sin(face), px = -cz, pz = cx, es = r * 0.26, ey = (shape === 4 ? r * 1.0 : r * 1.2);
        for (const sgn of [-1, 1]) { const ex = e.x + cx * r * 0.78 + px * sgn * r * 0.32, ez = e.y + cz * r * 0.78 + pz * sgn * r * 0.32; put(eyeW, ne, ex, ey, ez, es, es, es); put(eyeB, ne, ex + cx * es * 0.6, ey, ez + cz * es * 0.6, es * 0.55, es * 0.55, es * 0.55); ne++; } }
      if (e.elite && nl < 200) { put(eliteIM, nl++, e.x, 3, e.y, r + 6, r + 6, r + 6, 0, Math.PI / 2); }
    }
    for (const k in enemyIM) done(enemyIM[k], cnt[k]); done(eyeW, ne); done(eyeB, ne); done(eliteIM, nl);
    // flails
    let nc = 0; const zap = o.zap, br = o.ballR;
    o.flails.forEach((f, fi) => {
      const p = f.pts, n = p.length;
      for (let i = 1; i < n - 1 && nc < 400; i++) { const k = i / (n - 1), h = P.r * 1.1 * (1 - k) + br * k; put(chainIM, nc, p[i].x, h, p[i].y, 4, 4, 4); C.set(zap ? 0x8ff6ff : 0xc9c4e3); chainIM.instanceColor.setXYZ(nc, C.r, C.g, C.b); nc++; }
      const g = ballGrp[fi]; if (!g) return; const b = p[n - 1]; g.visible = true; g.position.set(b.x, br, b.y); g.scale.setScalar(br); g.userData.inner.rotation.x += dt * f.speed / 40; g.userData.inner.rotation.z += dt * f.speed / 70;
      g.userData.gl.material.opacity = (o.look && o.look.ballGlow ? 0.25 : 0) + (f.speed > 420 ? Math.min(0.8, (f.speed - 420) / 600) : 0); g.userData.gl.material.color.set((o.look && o.look.ballGlow) || 0xffd25a);
    });
    for (let i = o.flails.length; i < ballGrp.length; i++) ballGrp[i].visible = false;
    done(chainIM, nc);
    // pickups
    let ng = 0, nco = 0, nh = 0;
    for (const p of o.pickups) {
      if (Math.abs(p.x - vx) > vw || Math.abs(p.y - vy) > vh) continue;
      if (p.kind === 0 && ng < 1500) { const s = p.val >= 5 ? 7 : p.val >= 2 ? 5.5 : 4.5; put(gemIM, ng++, p.x, 8 + Math.sin(t * 4 + p.x) * 2, p.y, s * 0.75, s, s * 0.75, t * 2 + p.x); }
      else if (p.kind === 1 && nco < 300) put(coinIM, nco++, p.x, 8, p.y, 6, 6, 6, t * 3 + p.y);
      else if (p.kind === 2 && nh < 30) { const s = 8 + Math.sin(t * 6); put(heartIM, nh++, p.x, 10, p.y, s, s * 0.9, s * 0.7); }
    }
    done(gemIM, ng); done(coinIM, nco); done(heartIM, nh);
    let nb = 0; for (const b of o.bullets) { if (nb >= 400) break; put(bulletIM, nb++, b.x, 14, b.y, 6, 6, 6); } done(bulletIM, nb);
    let ns = 0; if (o.sparks && o.sparks.n) for (let k = 0; k < o.sparks.n && k < 8; k++) { const a = o.sparks.ang + k / o.sparks.n * Math.PI * 2; put(sparkIM, ns++, P.x + Math.cos(a) * o.sparks.r, 16, P.y + Math.sin(a) * o.sparks.r, 6, 6, 6); } done(sparkIM, ns);
    // particles
    const pa = partPts.geometry.attributes.position.array, pc = partPts.geometry.attributes.color.array; let npn = 0;
    const lim = [400, 900, 1500][Q];
    for (const p of o.parts) { if (npn >= lim) break; const k = Math.max(0, p.life / p.max); C.set(p.col); pa[npn * 3] = p.x; pa[npn * 3 + 1] = 10 + (1 - k) * 18; pa[npn * 3 + 2] = p.y; pc[npn * 3] = C.r * k; pc[npn * 3 + 1] = C.g * k; pc[npn * 3 + 2] = C.b * k; npn++; }
    partPts.geometry.setDrawRange(0, npn); partPts.geometry.attributes.position.needsUpdate = true; partPts.geometry.attributes.color.needsUpdate = true;
    let nr = 0; for (const rg of o.rings) { if (nr >= ringPool.length) break; const m = ringPool[nr++], k = 1 - rg.life / rg.max, rr = rg.r * (0.3 + k * 0.7); m.visible = true; m.position.set(rg.x, 4, rg.y); m.scale.set(rr, rr, rr); m.material.color.set(rg.col); m.material.opacity = 1 - k; }
    for (let i = nr; i < ringPool.length; i++) ringPool[i].visible = false;
    R.render(scene, cam);
    if (gfx === 'auto' && !fps.done && o.playing) { fps.t += dt; fps.n++; fps.sum += dt; if (fps.t > 3) { const f = fps.n / fps.sum; if (f < 45 && Q > 0 && fps.tries < 2) { fps.tries++; Q--; built = -1; } else fps.done = true; fps.n = fps.sum = fps.t = 0; } }
    return true;
  }
  const PV = new T.Vector3();
  function project(x, y, h) { if (!cam) return [W / 2, H / 2]; PV.set(x, h || 0, y).project(cam); return [(PV.x + 1) / 2 * W, (1 - PV.y) / 2 * H]; }
  window.Arena3D = { init, frame, setQ, project, get gfx() { return gfx; }, get q() { return Q; } };
})();
