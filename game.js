/* Flailnaut — original arena survival game. All code, art and sound are generated procedurally. */
(() => {
  'use strict';

  // ---------- Platform adapter (CrazyGames SDK v3 only on crazygames domains) ----------
  const Platform = {
    sdk: null, ready: false, loaded: false, sdkMute: false, adMute: false,
    init() {
      if (!/crazygames/.test(location.hostname)) return;
      const s = document.createElement('script');
      s.src = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
      s.onload = async () => {
        try {
          await window.CrazyGames.SDK.init(); this.sdk = window.CrazyGames.SDK; this.ready = true;
          if (this.loaded) { try { this.sdk.game.loadingStop(); } catch (e) {} }
          try {
            const st = this.sdk.game.settings; this.sdkMute = !!(st && st.muteAudio); Sound.apply();
            this.sdk.game.addSettingsChangeListener((ns) => { this.sdkMute = !!(ns && ns.muteAudio); Sound.apply(); });
          } catch (e) {}
        } catch (e) {}
      };
      document.head.appendChild(s);
    },
    loadingStop() { this.loaded = true; try { this.ready && this.sdk.game.loadingStop(); } catch (e) {} },
    gameplayStart() { try { this.ready && this.sdk.game.gameplayStart(); } catch (e) {} },
    gameplayStop() { try { this.ready && this.sdk.game.gameplayStop(); } catch (e) {} },
    happytime() { try { this.ready && this.sdk.game.happytime(); } catch (e) {} },
    midgame(done) {
      if (!this.ready) { done(); return; }
      let finished = false;
      const fin = () => { if (finished) return; finished = true; this.adMute = false; Sound.apply(); done(); };
      const to = setTimeout(fin, 4000);
      try {
        this.sdk.ad.requestAd('midgame', {
          adStarted: () => { clearTimeout(to); this.adMute = true; Sound.apply(); },
          adFinished: fin, adError: () => { clearTimeout(to); fin(); }
        });
      } catch (e) { clearTimeout(to); fin(); }
    }
  };
  Platform.init();

  // ---------- Background music (own tune, WebAudio; quieter than effects, only while playing) ----------
  const Music = {
    on: true, step: 0, next: 0, timer: null,
    scale: [0, 2, 4, 7, 9, 12, 14, 16],
    bass: [0, 0, -5, -5, -3, -3, -7, -7],
    toggle() { this.on = !this.on; store.set('music', this.on); },
    tick() {
      const c = Sound.ctx; if (!c || !Sound.master) return;
      const want = this.on && mode === 'play'; if (!want) { this.next = 0; return; }
      if (!this.next || this.next < c.currentTime) this.next = c.currentTime + 0.05;
      const bpm = 118 + Math.min(30, (R ? R.t : 0) / 12), stepD = 60 / bpm / 2;
      while (this.next < c.currentTime + 0.25) {
        const st = this.step++, bar = Math.floor(st / 8) % 8, root = 220 * Math.pow(2, this.bass[bar] / 12), t0 = this.next;
        const tone = (f, d, type, v) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(v, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d); o.connect(g); g.connect(Sound.master); o.start(t0); o.stop(t0 + d + 0.02); };
        if (st % 4 === 0) tone(root / 2, stepD * 3, 'triangle', 0.07);
        if ((st * 7 + bar) % 3 !== 1) tone(root * Math.pow(2, this.scale[(st * 5 + bar * 3) % 8] / 12), stepD * 0.9, 'square', 0.018);
        if (st % 2 === 1 && R && R.t > 60) tone(6000, 0.03, 'square', 0.006);
        this.next += stepD;
      }
    }
  };
  setInterval(() => { try { Music.tick(); } catch (e) {} }, 100);

  // ---------- Rewarded ads (shared Ads module; all placements in one config) ----------
  const ADS = window.Ads || { rewarded: () => Promise.resolve(false), interstitial: () => Promise.resolve(), canShow: () => false, cooldownLeft: () => 0, configure() {} };
  ADS.configure({
    placements: {
      revive: { on: true, cooldownSec: 0, dailyLimit: 0 },          // second chance, 1 per run
      coins_x2: { on: true, cooldownSec: 0, dailyLimit: 0 },        // double coins after a run
      shop_coins: { on: true, cooldownSec: 300, dailyLimit: 12 },   // free coins in the upgrade shop
      reroll: { on: true, cooldownSec: 0, dailyLimit: 0 },          // new power choices, 1 per run
      daily_x2: { on: true, cooldownSec: 0, dailyLimit: 1 },        // daily gift x2
      try_hero: { on: true, cooldownSec: 180, dailyLimit: 10 },     // play one run with a hero you don't own yet
      between_runs: { on: true }                                    // interstitial only on PLAY AGAIN
    }
  });
  let note = null; // small message shown on any screen
  const say = (text, col) => { note = { text, col: col || '#fff', until: performance.now() + 2600 }; };
  ADS.onPause = () => { Platform.adMute = true; Sound.apply(); };
  ADS.onResume = () => { Platform.adMute = false; Sound.apply(); };
  ADS.onMessage = (m) => say(m, '#ffd25a');

  const store = {
    get(k, d) { try { const v = localStorage.getItem('flailstorm_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('flailstorm_' + k, JSON.stringify(v)); } catch (e) {} }
  };

  Music.on = store.get('music', true);
  // ---------- Sound ----------
  const Sound = {
    ctx: null, master: null, muted: store.get('muted', false), noiseBuf: null, last: {},
    ensure() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      this.ctx = new AC(); this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination); this.apply();
      const len = this.ctx.sampleRate * 0.3, b = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      this.noiseBuf = b;
    },
    apply() { if (this.master) this.master.gain.value = (this.muted || Platform.sdkMute || Platform.adMute) ? 0 : 0.42; },
    toggle() { this.muted = !this.muted; store.set('muted', this.muted); this.apply(); },
    gate(k, ms) { const n = performance.now(); if (this.last[k] && n - this.last[k] < ms) return false; this.last[k] = n; return true; },
    tone(f, d, type = 'sine', v = 0.2, slide = 0, delay = 0) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + d);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + d + 0.03);
    },
    noise(d, v, freq, delay = 0) {
      if (!this.ctx || !this.noiseBuf) return;
      const t = this.ctx.currentTime + delay, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      s.buffer = this.noiseBuf; f.type = 'lowpass'; f.frequency.value = freq;
      g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + d + 0.02);
    },
    smash(power) { if (!this.gate('smash', 45)) return; const p = Math.min(1, power); this.noise(0.12 + p * 0.1, 0.18 + p * 0.25, 600 + p * 1800); this.tone(140 + p * 90, 0.12, 'square', 0.06 + p * 0.06, -80); },
    kill() { if (!this.gate('kill', 40)) return; this.tone(520 + Math.random() * 200, 0.09, 'triangle', 0.09, 300); },
    gem() { if (!this.gate('gem', 35)) return; this.tone(1200 + Math.random() * 300, 0.05, 'sine', 0.05); },
    coin() { if (!this.gate('coin', 50)) return; this.tone(1568, 0.06, 'square', 0.04); this.tone(2093, 0.09, 'square', 0.04, 0, 0.05); },
    hurt() { this.tone(180, 0.2, 'sawtooth', 0.12, -100); this.noise(0.15, 0.15, 900); },
    boom() { if (!this.gate('boom', 80)) return; this.noise(0.35, 0.3, 500); this.tone(90, 0.3, 'sine', 0.2, -50); },
    level() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.14, 0, i * 0.07)); },
    pick() { this.tone(784, 0.1, 'triangle', 0.12); this.tone(1175, 0.16, 'triangle', 0.1, 0, 0.06); },
    click() { this.tone(660, 0.05, 'sine', 0.08); },
    deny() { this.tone(160, 0.12, 'sawtooth', 0.07); },
    whoosh(p) { if (!this.gate('whoosh', 260)) return; this.noise(0.18, 0.05 + p * 0.06, 2500); },
    roar() { this.tone(70, 1.0, 'sawtooth', 0.18, 40); this.tone(105, 1.0, 'sawtooth', 0.12, -30); this.noise(0.8, 0.2, 400); },
    win() { [523, 659, 784, 1046, 1318, 1568].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.15, 0, i * 0.1)); },
    over() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.12, 0, i * 0.12)); }
  };

  // ---------- Canvas ----------
  const cv = document.getElementById('c'), ctx = cv.getContext('2d');
  let W = 0, H = 0, DPR = 1, Z = 1, U = 1;
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    Z = Math.max(0.66, Math.min(1.5, Math.min(W, H) / 600));
    U = Math.min(W, H) / 100;
  }
  window.addEventListener('resize', resize); resize();

  const TAU = Math.PI * 2;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const AR = 1500; // arena radius
  const STEP = 1 / 120;
  const BOSS_T = 300;

  // ---------- Meta progression ----------
  const PERM = [
    { id: 'hp', name: 'Toughness', desc: '+15 max HP', max: 10, base: 15 },
    { id: 'dmg', name: 'Might', desc: '+10% smash damage', max: 10, base: 20 },
    { id: 'spd', name: 'Agility', desc: '+5% move speed', max: 6, base: 25 },
    { id: 'mag', name: 'Greed', desc: '+15% coins & pickup range', max: 8, base: 20 },
    { id: 'xp', name: 'Wisdom', desc: '+8% experience', max: 8, base: 30 },
    { id: 'reg', name: 'Recovery', desc: '+0.2 HP per second', max: 5, base: 60 },
    { id: 'grd', name: 'Guard', desc: '-4% damage taken', max: 6, base: 50 },
    { id: 'rch', name: 'Reach', desc: '+5% chain length', max: 5, base: 45 },
    { id: 'hft', name: 'Heft', desc: '+5% ball size', max: 5, base: 45 },
    { id: 'st', name: 'Head Start', desc: 'Start a run with +1 power', max: 3, base: 150 },
    { id: 'tit', name: 'Titan Slayer', desc: '+12% damage to the Titan', max: 5, base: 120 },
    { id: 'gld', name: 'Gold Rush', desc: '+1 coin per 20 s survived', max: 5, base: 80 }
  ];
  const permCost = (p, lv) => Math.round(p.base * Math.pow(1.55, lv));
  const pv = (id) => (meta.perm && meta.perm[id]) || 0;
  const meta = Object.assign({ coins: 0, best: 0, bestKills: 0, runs: 0, wins: 0, perm: {}, arena: 0, open: 1, beat: [], kills: 0, time: 0, ach: {}, bossKills: 0, heroes: { bolt: 1 }, hero: 'bolt', balls: { iron: 1 }, ball: 'iron', tryHero: '' }, store.get('meta', {}));
  if (meta.wins > 0 && meta.open < 2) meta.open = 2;   // migration: an old Titan win opens arena 2
  if (!Array.isArray(meta.beat)) meta.beat = [];
  if (meta.wins > 0 && !meta.beat[0]) meta.beat[0] = 1;
  PERM.forEach(p => { if (!meta.perm[p.id]) meta.perm[p.id] = 0; });
  const saveMeta = () => store.set('meta', meta);
  const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  function dailyCheck() {
    if (!meta.daily || meta.daily.day !== todayStr()) meta.daily = { day: todayStr(), claimed: false, doubled: false, amt: Math.min(400, 40 + meta.runs * 3 + meta.wins * 20) };
    return meta.daily;
  }
  dailyCheck();
  const permTotal = () => PERM.reduce((a, p) => a + (meta.perm[p.id] || 0), 0);
  const shopGift = () => Math.min(600, 40 + permTotal() * 20);

  // ---------- Run upgrades ----------
  const UP = [
    { id: 'heavy', name: 'Heavy Ball', desc: '+30% smash damage', max: 8, icon: 'ball' },
    { id: 'chain', name: 'Long Chain', desc: '+18% chain length', max: 5, icon: 'chain' },
    { id: 'twin', name: 'Extra Flail', desc: '+1 wrecking ball', max: 3, icon: 'twin' },
    { id: 'swift', name: 'Swift Boots', desc: '+10% move speed', max: 5, icon: 'boot' },
    { id: 'magnet', name: 'Magnet', desc: '+45% pickup range', max: 5, icon: 'magnet' },
    { id: 'vital', name: 'Vitality', desc: '+25 max HP, full heal', max: 6, icon: 'heart' },
    { id: 'shock', name: 'Shockwave', desc: 'Hard smashes explode', max: 5, icon: 'shock' },
    { id: 'sparks', name: 'Orbit Sparks', desc: '+1 spark circles you', max: 5, icon: 'spark' },
    { id: 'static', name: 'Static Chain', desc: 'The chain zaps enemies', max: 4, icon: 'bolt' },
    { id: 'regen', name: 'Regeneration', desc: '+0.6 HP per second', max: 5, icon: 'plus' },
    { id: 'armor', name: 'Armor', desc: '-12% damage taken', max: 5, icon: 'shield' },
    { id: 'size', name: 'Big Ball', desc: '+18% ball size', max: 5, icon: 'big' }
  ];

  // ---------- Enemy types ----------
  const ET = {
    blob: { r: 13, hp: 10, spd: 88, dmg: 9, xp: 1, col: '#7cf06b', dark: '#2f8f3a', shape: 0 },
    dasher: { r: 12, hp: 14, spd: 70, dmg: 13, xp: 2, col: '#ffb43a', dark: '#a8631a', shape: 1 },
    splitter: { r: 18, hp: 28, spd: 62, dmg: 12, xp: 3, col: '#c86bff', dark: '#6b2f9c', shape: 2 },
    mini: { r: 9, hp: 6, spd: 115, dmg: 6, xp: 1, col: '#e3a8ff', dark: '#8a4fb0', shape: 2 },
    shooter: { r: 14, hp: 20, spd: 78, dmg: 10, xp: 3, col: '#4fd8ff', dark: '#1f7896', shape: 3 },
    tank: { r: 27, hp: 120, spd: 44, dmg: 22, xp: 9, col: '#ff5d73', dark: '#97283a', shape: 4 },
    boss: { r: 64, hp: 5200, spd: 58, dmg: 30, xp: 150, col: '#ff3df0', dark: '#7a1572', shape: 5 }
  };

  // ---------- Arenas (worlds): beat the Titan to open the next one ----------
  const ARENAS = [
    { name: 'Crystal Cave', rule: 'The classic arena', hp: 1, dmg: 1, spd: 1, coin: 1, boss: 1, w: {},
      th: { id: 0, bg: 0x0d0b1e, out: 0x1e1840, f: ['#2a2550', '#2f2a5a', '#28234c', 'rgba(170,150,255,0.25)'], edgeH: 0.84, crys: [0x8a5aff, 0x3fd0ff, 0xff6bd0], rock: 0x3a3360, sky: 0xdcd6ff, gnd: 0x2a1a40, boss: 0xff3df0, dec: 'crystal' } },
    { name: 'Whisper Woods', rule: 'Lots of splitting slimes', hp: 1.35, dmg: 1.15, spd: 1, coin: 1.5, boss: 1.5, w: { splitter: 2.2 },
      th: { id: 1, bg: 0x0f1f14, out: 0x1c3a1e, f: ['#1f3a1d', '#264522', '#1c331a', 'rgba(190,255,150,0.25)'], edgeH: 0.3, crys: [0x3f9a3a, 0x58b84a, 0x2e7a34], rock: 0x5a4a3a, sky: 0xe8ffd8, gnd: 0x1a3010, boss: 0x7ad04a, dec: 'tree' } },
    { name: 'Sunny Dunes', rule: 'Dashers everywhere', hp: 1.8, dmg: 1.3, spd: 1.05, coin: 2.2, boss: 2.2, w: { dasher: 2.5 },
      th: { id: 2, bg: 0x2a1a10, out: 0x6a5030, f: ['#9a7444', '#a67e4a', '#8e6a3e', 'rgba(255,240,180,0.35)'], edgeH: 0.1, crys: [0x4a9a4a, 0x5aaa50, 0x3a8a40], rock: 0xa07a50, sky: 0xfff0d0, gnd: 0x6a4a20, boss: 0xffa03a, dec: 'cactus' } },
    { name: 'Frosty Peaks', rule: 'Slow but tough monsters', hp: 2.8, dmg: 1.45, spd: 0.85, coin: 3, boss: 3.2, w: { tank: 1.8 },
      th: { id: 3, bg: 0x0e1a2a, out: 0x5a7898, f: ['#42608a', '#4a6a94', '#3c5a82', 'rgba(255,255,255,0.4)'], edgeH: 0.55, crys: [0xbfe8ff, 0x8fd0ff, 0xe8f6ff], rock: 0x7a90a8, sky: 0xb8d0f0, gnd: 0x5a7090, boss: 0x6ac8ff, dec: 'ice' } },
    { name: 'Lava Rocks', rule: 'Shooters come early', hp: 3.6, dmg: 1.65, spd: 1.05, coin: 4, boss: 4.5, w: { shooter: 2.6 },
      th: { id: 4, bg: 0x1a0806, out: 0x2a1410, f: ['#3a2420', '#46282a', '#33201c', 'rgba(255,120,40,0.45)'], edgeH: 0.04, crys: [0xff5a2a, 0xffa03a, 0xff3a1a], rock: 0x2a1a18, sky: 0xffc8a0, gnd: 0x3a1008, boss: 0xff4a2a, dec: 'crystal' } },
    { name: 'Star Station', rule: 'Golden elites are common', hp: 4.8, dmg: 1.9, spd: 1.1, coin: 5.5, boss: 6, w: {}, elite: 3,
      th: { id: 5, bg: 0x05040f, out: 0x0c0a20, f: ['#1a1a3a', '#22224a', '#16163a', 'rgba(120,220,255,0.35)'], edgeH: 0.5, crys: [0xfff08a, 0x8ae8ff, 0xd08aff], rock: 0x30304a, sky: 0xc8d8ff, gnd: 0x10102a, boss: 0xffd25a, dec: 'crystal' } }
  ];
  let ARN = ARENAS[0], curET = ET;

  // ---------- Collection: heroes (skins with a small bonus) and wrecking balls, each with ★1–5 ----------
  // bonus kinds: hp, spd, mag, coin, dmg, xp, armor (less damage taken), regen (HP/s)
  const HEROES = [
    ['bolt', 'Bolt', 0x3ff2d0, 0x0e6b62, '', 0, null, 0, 0], ['pip', 'Pip', 0xff8ab0, 0xa03a60, 'ears', 0xffd0e0, 'spd', 0.08, 300],
    ['rocco', 'Rocco', 0xffb43a, 0x8a5010, 'cap', 0xff5a3a, 'hp', 0.10, 500], ['mint', 'Mint', 0x8affc0, 0x2a8a5a, 'leaf', 0x3ad07a, 'regen', 0.4, 800],
    ['sky', 'Sky', 0x6ac8ff, 0x1f5a8a, 'cap', 0xff5a5a, 'mag', 0.12, 1000], ['nugget', 'Nugget', 0xffd25a, 0x8a6010, 'cap', 0x6a3aff, 'coin', 0.10, 1500],
    ['grape', 'Grape', 0xa86aff, 0x4a2a8a, 'horns', 0xfff0c0, 'dmg', 0.08, 2000], ['coco', 'Coco', 0xa8784a, 0x5a3a20, 'ears', 0xffc0a0, 'xp', 0.10, 2500],
    ['frosty', 'Frosty', 0xd8f0ff, 0x6a9ac8, 'cap', 0x3a8aff, 'armor', 0.08, 3500], ['ember', 'Ember', 0xff6a3a, 0x8a2a10, 'horns', 0xffd25a, 'dmg', 0.12, 5000],
    ['bubbles', 'Bubbles', 0x7ae8ff, 0x2a8aa8, 'halo', 0xfff08a, 'hp', 0.15, 6000], ['sprout', 'Sprout', 0x6ad04a, 0x2a6a1a, 'leaf', 0xff8ab0, 'regen', 0.7, 7500],
    ['zip', 'Zip', 0xfff06a, 0xa88a10, 'ears', 0xffa03a, 'spd', 0.14, 9000], ['penny', 'Penny', 0xffc0d8, 0xc0608a, 'crown', 0xffd25a, 'coin', 0.20, 12000],
    ['shadow', 'Shadow', 0x6a6a9a, 0x2a2a3a, 'horns', 0xff3df0, 'dmg', 0.15, 15000], ['sage', 'Sage', 0xc0a0ff, 0x6a4aa8, 'halo', 0xfff08a, 'xp', 0.20, 18000],
    ['tank', 'Tank', 0x8a9aa8, 0x3a4a58, 'cap', 0xffd25a, 'armor', 0.14, 22000], ['magnetta', 'Magnetta', 0xff5a8a, 0x8a1a3a, 'ears', 0xd8d4f0, 'mag', 0.25, 26000],
    ['woodsy', 'Woodsy', 0x3a8a3a, 0x5a3a1a, 'leaf', 0xa8e070, 'regen', 1.0, -1], ['sandy', 'Sandy', 0xe8c070, 0x8a6a30, 'cap', 0x3aa0ff, 'spd', 0.18, -2],
    ['glacia', 'Glacia', 0xbfe8ff, 0x5a8ac0, 'crown', 0x8fd0ff, 'armor', 0.18, -3], ['magma', 'Magma', 0xff4a2a, 0x5a1008, 'horns', 0xffd25a, 'dmg', 0.22, -4],
    ['astro', 'Astro', 0xfff0c0, 0x8a7a40, 'halo', 0x8ae8ff, 'coin', 0.30, -5]
  ].map(a => ({ id: a[0], name: a[1], body: a[2], belt: a[3], acc: a[4], accCol: a[5], kind: a[6], val: a[7], price: a[8] }));
  const BALLS = [
    ['iron', 'Iron Ball', 0x8a86a8, 0xd8d4f0, 0, null, 0, 0], ['copper', 'Copper Ball', 0xc87a4a, 0xffc8a0, 0, 'dmg', 0.08, 400],
    ['bouncy', 'Bouncy Ball', 0xff6ab0, 0xffd0e8, 0, 'size', 0.12, 800], ['reach', 'Long Arm', 0x6a8aff, 0xc8d4ff, 0, 'chain', 0.12, 1200],
    ['gold', 'Gold Ball', 0xffd25a, 0xfff0c0, 0xffd25a, 'coin', 0.12, 2000], ['ruby', 'Ruby Ball', 0xff3a5a, 0xffc0c8, 0xff3a5a, 'dmg', 0.15, 3500],
    ['emerald', 'Emerald Ball', 0x3ad07a, 0xc0ffd8, 0x3ad07a, 'size', 0.18, 5000], ['comet', 'Comet Ball', 0x8ae8ff, 0xffffff, 0x8ae8ff, 'chain', 0.20, 7000],
    ['lava', 'Lava Ball', 0xff6a1a, 0xffd25a, 0xff6a1a, 'dmg', 0.22, 10000], ['frost', 'Frost Ball', 0xbfe8ff, 0xffffff, 0xbfe8ff, 'size', 0.25, 14000],
    ['star', 'Star Ball', 0xfff08a, 0xffffff, 0xfff08a, 'coin', 0.25, 20000], ['crusher', 'Titan Crusher', 0xff3df0, 0xffd25a, 0xff3df0, 'dmg', 0.35, -10]
  ].map(a => ({ id: a[0], name: a[1], ball: a[2], spike: a[3], glow: a[4], kind: a[5], val: a[6], price: a[7] }));
  const KIND_TXT = { hp: '% max HP', spd: '% speed', mag: '% pickup range', coin: '% coins', dmg: '% smash damage', xp: '% experience', armor: '% less damage', regen: ' HP per second', size: '% ball size', chain: '% chain length' };
  const bonusTxt = (it, st) => it.kind ? '+' + (it.kind === 'regen' ? (it.val * starK(st)).toFixed(1) : Math.round(it.val * starK(st) * 100)) + KIND_TXT[it.kind] : 'No bonus — a true classic';
  const starK = (st) => 1 + 0.25 * (Math.max(1, st) - 1);
  const starCost = (it, st) => Math.round((it.price > 0 ? it.price * 0.5 : 400) * st);
  const lockTxt = (it) => it.price === -10 ? 'Beat 10 Titans' : it.price < 0 ? 'Beat the Titan in ' + ARENAS[-it.price].name : '';
  const unlockedFree = (it) => it.price === -10 ? meta.wins >= 10 : it.price < 0 ? !!meta.beat[-it.price] : false;

  function arenaET(A) {
    const o = {};
    for (const k in ET) { const d = ET[k]; o[k] = Object.assign({}, d, { hp: d.hp * (k === 'boss' ? A.boss : A.hp), dmg: d.dmg * A.dmg, spd: d.spd * A.spd }); }
    return o;
  }

  // ---------- Pools ----------
  function Pool(make) { this.act = []; this.spare = []; this.make = make; }
  Pool.prototype.get = function () { const o = this.spare.pop() || this.make(); this.act.push(o); return o; };
  Pool.prototype.kill = function (i) { const a = this.act, o = a[i]; a[i] = a[a.length - 1]; a.pop(); this.spare.push(o); };
  Pool.prototype.clear = function () { while (this.act.length) this.spare.push(this.act.pop()); };

  const enemies = new Pool(() => ({}));
  const pickups = new Pool(() => ({}));
  const bullets = new Pool(() => ({}));
  const parts = new Pool(() => ({}));
  const rings = new Pool(() => ({}));

  // ---------- Flail physics ----------
  const NPTS = 10;
  function makeFlail(x, y, ang) {
    const pts = [];
    for (let i = 0; i < NPTS; i++) pts.push({ x: x + Math.cos(ang) * i * 8, y: y + Math.sin(ang) * i * 8, px: 0, py: 0 });
    pts.forEach(p => { p.px = p.x; p.py = p.y; });
    return { pts, ang, speed: 0, trail: [], zapCd: 0 };
  }
  function stepFlail(f, ax, ay, len, ballR, h, assist) {
    const p = f.pts, n = p.length, seg = len / (n - 1);
    if (assist) { // keeps the ball circling while the player moves
      const b = p[n - 1], rx = b.x - ax, ry = b.y - ay, rl = Math.hypot(rx, ry) || 1;
      const vx = (b.x - b.px) / h, vy = (b.y - b.py) / h;
      const tan = (rx * vy - ry * vx) / rl, dir = tan >= 0 ? 1 : -1;
      if (Math.abs(tan) < 520 && rl > len * 0.5) { const k = assist * h * h; b.x += -ry / rl * dir * k; b.y += rx / rl * dir * k; }
    }
    const a = p[0]; a.x = ax; a.y = ay; a.px = ax; a.py = ay;
    for (let i = 1; i < n; i++) {
      const q = p[i], damp = i === n - 1 ? 0.9985 : 0.985;
      const vx = (q.x - q.px) * damp, vy = (q.y - q.py) * damp;
      q.px = q.x; q.py = q.y; q.x += vx; q.y += vy;
    }
    const invBall = 0.22;
    for (let it = 0; it < 6; it++) {
      for (let i = 1; i < n; i++) {
        const s = p[i - 1], q = p[i];
        const dx = q.x - s.x, dy = q.y - s.y, d = Math.sqrt(dx * dx + dy * dy) || 0.0001;
        if (d <= seg) continue;
        const ws = i - 1 === 0 ? 0 : 1, wq = i === n - 1 ? invBall : 1, w = ws + wq;
        const k = (d - seg) / d / w;
        s.x += dx * k * ws; s.y += dy * k * ws;
        q.x -= dx * k * wq; q.y -= dy * k * wq;
      }
    }
    const b = p[n - 1], dd = Math.hypot(b.x, b.y);
    if (dd > AR - ballR) { const k = (AR - ballR) / dd; b.x *= k; b.y *= k; }
    f.speed = Math.hypot(b.x - b.px, b.y - b.py) / h;
  }

  // ---------- Game state ----------
  let mode = 'menu', R = null, choices = [], buttons = [], tPrev = performance.now(), acc = 0, gameTime = 0;
  let deaths = 0, wonShown = false, toast = null;
  const input = { kx: 0, ky: 0, jx: 0, jy: 0, jActive: false, jox: 0, joy: 0, jpx: 0, jpy: 0, id: null, keys: {} };
  const cam = { x: 0, y: 0, shake: 0 };
  const demo = { t: 0, x: 0, y: 0, flail: makeFlail(0, 0, 0) };

  function newRun() {
    enemies.clear(); pickups.clear(); bullets.clear(); parts.clear(); rings.clear();
    meta.arena = Math.max(0, Math.min(meta.open - 1, meta.arena || 0)); ARN = ARENAS[meta.arena]; curET = arenaET(ARN);
    runHero = meta.tryHero ? HEROES.find(h => h.id === meta.tryHero) || null : null; if (meta.tryHero) { meta.tryHero = ''; saveMeta(); }
    const pm = meta.perm, hpM = 1 + bon('hp');
    R = {
      t: 0, kills: 0, coins: 0, level: 1, xp: 0, need: 5, pending: 0, boss: null, bossDone: false,
      spawnAcc: 0, nextRing: 60, hitstop: 0, hint: 9,
      up: {}, sparkAng: 0,
      P: { x: 0, y: 0, vx: 0, vy: 0, r: 15, hp: Math.round((100 + pm.hp * 15) * hpM), maxHp: Math.round((100 + pm.hp * 15) * hpM), inv: 0, face: 0, hurtT: 0 },
      flails: []
    };
    UP.forEach(u => R.up[u.id] = 0);
    rebuildFlails();
    cam.x = 0; cam.y = 0; cam.shake = 0;
  }
  let runHero = null, runBall = null;
  function curHero() { return runHero || HEROES.find(h => h.id === meta.hero) || HEROES[0]; }
  function curBall() { return runBall || BALLS.find(b => b.id === meta.ball) || BALLS[0]; }
  function bon(kind) {
    let v = 0; const h = curHero(), b = curBall();
    if (h.kind === kind) v += h.val * starK(meta.heroes[h.id] || 1);
    if (b.kind === kind) v += b.val * starK(meta.balls[b.id] || 1);
    return v;
  }
  const lookOf = () => { const h = curHero(), b = curBall(); return { body: h.body, belt: h.belt, acc: h.acc, accCol: h.accCol, ball: b.ball, spike: b.spike, ballGlow: b.glow }; };
  function stats() {
    const u = R.up, pm = meta.perm;
    return {
      dmg: 16 * Math.pow(1.3, u.heavy) * (1 + pm.dmg * 0.1) * (1 + bon('dmg')),
      len: 120 * (1 + u.chain * 0.18) * (1 + bon('chain')) * (1 + pv('rch') * 0.05),
      ballR: 15 * (1 + u.size * 0.18) * (1 + bon('size')) * (1 + pv('hft') * 0.05),
      speed: 255 * (1 + u.swift * 0.1) * (1 + pm.spd * 0.05) * (1 + bon('spd')),
      magnet: 110 * (1 + u.magnet * 0.45) * (1 + pm.mag * 0.15) * (1 + bon('mag')),
      armor: Math.pow(0.88, u.armor) * (1 - Math.min(0.5, bon('armor'))) * (1 - pv('grd') * 0.04),
      regen: u.regen * 0.6 + bon('regen') + pv('reg') * 0.2,
      xpMul: (1 + pm.xp * 0.08) * (1 + bon('xp')),
      coinMul: (1 + pm.mag * 0.15) * (1 + bon('coin'))
    };
  }
  let S = null;
  function rebuildFlails() {
    const n = 1 + R.up.twin;
    while (R.flails.length < n) R.flails.push(makeFlail(R.P.x, R.P.y, R.flails.length * 2));
    S = stats();
  }

  // ---------- Spawning ----------
  function spawnEnemy(type, x, y) {
    const d = curET[type], e = enemies.get();
    const scale = type === 'boss' ? 1 : (1 + R.t / 110) * (R.t > BOSS_T ? 1 + (R.t - BOSS_T) / 60 : 1);
    e.type = type; e.d = d; e.x = x; e.y = y; e.vx = 0; e.vy = 0; e.kx = 0; e.ky = 0;
    e.r = d.r; e.hp = d.hp * scale; e.maxHp = e.hp; e.flash = 0; e.hitCd = 0; e.zapCd = 0; e.sparkCd = 0;
    e.st = 0; e.timer = rnd(0.5, 2); e.dx = 0; e.dy = 0; e.wob = rnd(0, TAU); e.elite = false;
    if (type !== 'boss' && R.t > 90 && Math.random() < 0.04 * (ARN.elite || 1)) { e.elite = true; e.r *= 1.5; e.hp *= 4; e.maxHp = e.hp; }
    return e;
  }
  function spawnAround(type) {
    const ang = rnd(0, TAU), dist = Math.max(W, H) / Z * 0.62 + rnd(20, 120);
    let x = R.P.x + Math.cos(ang) * dist, y = R.P.y + Math.sin(ang) * dist;
    const dd = Math.hypot(x, y); if (dd > AR - 40) { const k = (AR - 40) / dd; x *= k; y *= k; }
    return spawnEnemy(type, x, y);
  }
  function pickType() {
    const t = R.t, w = [['blob', 10]];
    if (t > 40) w.push(['dasher', 3 + t / 60]);
    if (t > 70) w.push(['splitter', 2 + t / 80]);
    if (t > 100) w.push(['shooter', 2 + t / 90]);
    if (t > 135) w.push(['tank', 1 + t / 120]);
    if (ARN.w.shooter && t > 45 && t <= 100) w.push(['shooter', 2]);
    for (const a of w) if (ARN.w[a[0]]) a[1] *= ARN.w[a[0]];
    let s = 0; w.forEach(a => s += a[1]); let r = Math.random() * s;
    for (const a of w) { r -= a[1]; if (r <= 0) return a[0]; }
    return 'blob';
  }
  function director(dt) {
    const t = R.t;
    let rate = 0.9 + t / 22;
    if (R.boss) rate *= 0.45;
    if (t < 3) rate = 0.6;
    R.spawnAcc += rate * dt;
    while (R.spawnAcc >= 1) {
      R.spawnAcc -= 1;
      if (enemies.act.length < 380) spawnAround(pickType());
    }
    if (t >= R.nextRing && t < BOSS_T - 5) {
      R.nextRing += 60;
      const n = 18 + Math.floor(t / 20), rr = Math.max(W, H) / Z * 0.55;
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU;
        let x = R.P.x + Math.cos(a) * rr, y = R.P.y + Math.sin(a) * rr;
        const dd = Math.hypot(x, y); if (dd > AR - 30) { const k = (AR - 30) / dd; x *= k; y *= k; }
        if (enemies.act.length < 420) spawnEnemy(t > 150 ? 'splitter' : 'blob', x, y);
      }
      banner('SWARM INCOMING!', '#ffd25a');
    }
    if (t >= BOSS_T && !R.boss && !R.bossDone) {
      const a = rnd(0, TAU), rr = Math.max(W, H) / Z * 0.6;
      let x = R.P.x + Math.cos(a) * rr, y = R.P.y + Math.sin(a) * rr;
      const dd = Math.hypot(x, y); if (dd > AR - 120) { const k = (AR - 120) / dd; x *= k; y *= k; }
      R.boss = spawnEnemy('boss', x, y); R.boss.timer = 3; R.boss.t2 = 5;
      banner('THE TITAN AWAKENS', '#ff3df0'); Sound.roar(); cam.shake = 14;
    }
  }

  function banner(text, col) { toast = { text, col, t: 2.6 }; }

  // ---------- Effects ----------
  function burst(x, y, col, n, sp, life, size) {
    for (let i = 0; i < n; i++) {
      if (parts.act.length > 700) return;
      const p = parts.get(), a = rnd(0, TAU), s = rnd(sp * 0.3, sp);
      p.x = x; p.y = y; p.vx = Math.cos(a) * s; p.vy = Math.sin(a) * s; p.life = p.max = rnd(life * 0.5, life); p.col = col; p.size = rnd(size * 0.5, size);
    }
  }
  function ring(x, y, r, col, life) { const o = rings.get(); o.x = x; o.y = y; o.r = r; o.col = col; o.life = o.max = life; }

  function dropLoot(e) {
    let xp = e.d.xp * (e.elite ? 5 : 1) * (1 + R.t / 150);
    const n = Math.max(1, Math.min(Math.round(xp), e.type === 'boss' ? 15 : 3));
    for (let i = 0; i < n; i++) {
      const p = pickups.get(); p.kind = 0; p.val = xp / n; p.x = e.x + rnd(-e.r, e.r) * 0.6; p.y = e.y + rnd(-e.r, e.r) * 0.6; p.fly = false; p.v = 0; p.age = 0;
    }
    const cc = e.type === 'boss' ? 60 : e.elite ? 5 : (Math.random() < 0.13 ? 1 : 0);
    for (let i = 0; i < cc; i++) {
      const p = pickups.get(); p.kind = 1; p.val = 1; p.x = e.x + rnd(-e.r, e.r); p.y = e.y + rnd(-e.r, e.r); p.fly = false; p.v = 0; p.age = 0;
    }
    if (Math.random() < (e.elite ? 1 : 0.006)) { const p = pickups.get(); p.kind = 2; p.val = 30; p.x = e.x; p.y = e.y; p.fly = false; p.v = 0; p.age = 0; }
    if (pickups.act.length > 450) { // merge oldest xp gems into one
      for (let i = 0; i < 60; i++) { const a = pickups.act[0]; if (a.kind === 0) { const b = pickups.act[pickups.act.length - 1]; if (b.kind === 0) b.val += a.val; } pickups.kill(0); }
    }
  }

  function damageEnemy(e, dmg, kx, ky, power) {
    e.hp -= e.type === 'boss' ? dmg * (1 + pv('tit') * 0.12) : dmg; e.flash = 0.1;
    const kb = e.type === 'boss' ? 0.15 : e.type === 'tank' ? 0.45 : 1;
    e.kx += kx * kb; e.ky += ky * kb;
    if (e.hp <= 0) { killEnemy(e); return true; }
    return false;
  }
  function killEnemy(e) {
    e.dead = true;
    R.kills++;
    burst(e.x, e.y, e.d.col, e.type === 'boss' ? 80 : 10, e.type === 'boss' ? 500 : 260, 0.5, e.type === 'boss' ? 7 : 4);
    Sound.kill();
    dropLoot(e);
    if (e.type === 'splitter') { for (let i = 0; i < 2; i++) { const m = spawnEnemy('mini', e.x + rnd(-8, 8), e.y + rnd(-8, 8)); m.kx = rnd(-200, 200); m.ky = rnd(-200, 200); } }
    if (e.type === 'boss') {
      R.boss = null; R.bossDone = true; cam.shake = 20; Sound.win(); Platform.happytime();
      ring(e.x, e.y, 300, '#ff3df0', 1);
      setTimeout(() => { if (mode === 'play' && R && R.bossDone && !wonShown) { wonShown = true; R.coins += 100; setMode('win'); } }, 1600);
    }
  }

  // ---------- Simulation ----------
  function sim(h) {
    const P = R.P;
    R.t += h;
    // movement input
    let mx = input.kx, my = input.ky;
    if (input.jActive) { mx = input.jx; my = input.jy; }
    if (window.__ffAuto) { const a = autopilot(); mx = a[0]; my = a[1]; }
    const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
    const tvx = mx * S.speed, tvy = my * S.speed;
    const accel = 1 - Math.pow(0.0005, h);
    P.vx += (tvx - P.vx) * accel; P.vy += (tvy - P.vy) * accel;
    P.x += P.vx * h; P.y += P.vy * h;
    const pd = Math.hypot(P.x, P.y); if (pd > AR - P.r) { const k = (AR - P.r) / pd; P.x *= k; P.y *= k; }
    if (ml > 0.1) P.face = Math.atan2(my, mx);
    if (P.inv > 0) P.inv -= h;
    if (S.regen && P.hp < P.maxHp) P.hp = Math.min(P.maxHp, P.hp + S.regen * h);

    // flails
    const nf = R.flails.length;
    for (let i = 0; i < nf; i++) {
      const f = R.flails[i], a = R.t * 1.2 + i / nf * TAU;
      stepFlail(f, P.x + Math.cos(a) * (nf > 1 ? 6 : 0), P.y + Math.sin(a) * (nf > 1 ? 6 : 0), S.len * (1 + i * 0.08), S.ballR, h, ml > 0.1 ? 900 : 250);
    }
    R.sparkAng += h * 3.2;
  }

  function autopilot() { // used only by automated tests
    const P = R.P; let rx = 0, ry = 0, cx = 0, cy = 0, cn = 0;
    for (const e of enemies.act) {
      const dx = P.x - e.x, dy = P.y - e.y, d = Math.hypot(dx, dy) || 1;
      if (d < 110 + e.r) { const w = (110 + e.r - d) / 40; rx += dx / d * w; ry += dy / d * w; }
      if (d < 500) { cx += e.x; cy += e.y; cn++; }
    }
    for (const b of bullets.act) { const dx = P.x - b.x, dy = P.y - b.y, d = Math.hypot(dx, dy) || 1; if (d < 70) { rx += dx / d; ry += dy / d; } }
    let mx = 0, my = 0;
    if (cn) { cx /= cn; cy /= cn; const dx = cx - P.x, dy = cy - P.y, d = Math.hypot(dx, dy) || 1; const want = d > 170 ? 0.6 : -0.2; mx = dx / d * want - dy / d * 0.9; my = dy / d * want + dx / d * 0.9; }
    else { mx = Math.cos(R.t); my = Math.sin(R.t); }
    if (Math.hypot(P.x, P.y) > AR * 0.6) { mx -= P.x / AR; my -= P.y / AR; }
    return [mx + rx * 1.5, my + ry * 1.5];
  }

  function update(dt) {
    const P = R.P;
    if (R.hitstop > 0) { R.hitstop -= dt; return; }
    // fixed-step physics for player + flails
    acc += dt; let steps = 0;
    while (acc >= STEP && steps < 8) { sim(STEP); acc -= STEP; steps++; }
    if (steps >= 8) acc = 0;
    if (R.hint > 0 && (input.jActive || input.kx || input.ky || R.t > 4)) R.hint -= dt;
    director(dt);

    // spatial hash for separation
    const cell = 48, grid = new Map();
    const ea = enemies.act;
    for (let i = 0; i < ea.length; i++) {
      const e = ea[i], k = ((e.x / cell) | 0) * 7919 + ((e.y / cell) | 0);
      let c = grid.get(k); if (!c) { c = []; grid.set(k, c); } c.push(e);
    }
    const balls = R.flails.map(f => f.pts[f.pts.length - 1]);
    const bR = S.ballR;
    const sTh = 130;
    let anyHit = false;

    for (let i = 0; i < ea.length; i++) {
      const e = ea[i];
      if (e.dead) continue;
      const d = e.d;
      e.flash -= dt; e.hitCd -= dt; e.zapCd -= dt; e.sparkCd -= dt; e.wob += dt * 6;
      const dx = P.x - e.x, dy = P.y - e.y, dist = Math.hypot(dx, dy) || 1;
      let ux = dx / dist, uy = dy / dist, sp = d.spd * (e.elite ? 0.85 : 1);
      if (e.type === 'dasher') {
        e.timer -= dt;
        if (e.st === 0) { if (dist < 240 && e.timer <= 0) { e.st = 1; e.timer = 0.55; e.dx = ux; e.dy = uy; } }
        else if (e.st === 1) { sp = 0; if (e.timer <= 0) { e.st = 2; e.timer = 0.45; } }
        else if (e.st === 2) { ux = e.dx; uy = e.dy; sp = 520; if (e.timer <= 0) { e.st = 0; e.timer = rnd(1.2, 2.2); } }
      } else if (e.type === 'shooter') {
        e.timer -= dt;
        if (dist < 230) { ux = -ux; uy = -uy; sp *= 0.7; } else if (dist < 320) sp = 0;
        if (e.timer <= 0 && dist < 520) { e.timer = rnd(1.8, 2.6); shoot(e.x, e.y, dx / dist, dy / dist, 210, 9); }
      } else if (e.type === 'boss') {
        e.timer -= dt; e.t2 -= dt;
        if (e.timer <= 0) { e.timer = 4.5; for (let k = 0; k < 8; k++) { const a = k / 8 * TAU; const m = spawnEnemy('mini', e.x + Math.cos(a) * 80, e.y + Math.sin(a) * 80); m.kx = Math.cos(a) * 250; m.ky = Math.sin(a) * 250; } ring(e.x, e.y, 120, '#ff3df0', 0.5); }
        if (e.t2 <= 0) { e.t2 = 6; for (let k = 0; k < 16; k++) { const a = k / 16 * TAU + R.t; shoot(e.x, e.y, Math.cos(a), Math.sin(a), 180, 12); } Sound.boom(); }
      }
      e.kx *= Math.pow(0.02, dt); e.ky *= Math.pow(0.02, dt);
      e.x += (ux * sp + e.kx) * dt; e.y += (uy * sp + e.ky) * dt;
      // separation
      const gx = (e.x / cell) | 0, gy = (e.y / cell) | 0;
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
        const c = grid.get((gx + ox) * 7919 + gy + oy); if (!c) continue;
        for (let j = 0; j < c.length; j++) {
          const o = c[j]; if (o === e) continue;
          const sx = e.x - o.x, sy = e.y - o.y, rr = e.r + o.r, q = sx * sx + sy * sy;
          if (q < rr * rr && q > 0.01) { const dd = Math.sqrt(q), push = (rr - dd) * 0.5 / dd; const wE = e.type === 'boss' ? 0.1 : 1; e.x += sx * push * wE; e.y += sy * push * wE; }
        }
      }
      const ed = Math.hypot(e.x, e.y); if (ed > AR - e.r) { const k = (AR - e.r) / ed; e.x *= k; e.y *= k; }
      // touch player
      const pdx = P.x - e.x, pdy = P.y - e.y;
      if (pdx * pdx + pdy * pdy < (e.r + P.r) * (e.r + P.r)) hurtPlayer(d.dmg * (e.elite ? 1.5 : 1));
      // balls
      for (let b = 0; b < balls.length; b++) {
        const ball = balls[b], f = R.flails[b];
        const bx = e.x - ball.x, by = e.y - ball.y, rr = e.r + bR;
        const q = bx * bx + by * by;
        if (q >= rr * rr) continue;
        const dd = Math.sqrt(q) || 1, nx = bx / dd, ny = by / dd;
        if (f.speed > sTh && e.hitCd <= 0) {
          const pw = f.speed / 380;
          const dmg = S.dmg * clamp(pw, 0.35, 3.2);
          e.hitCd = 0.16;
          const kb = 120 + f.speed * 0.55;
          const died = damageEnemy(e, dmg, nx * kb, ny * kb, pw);
          burst(ball.x + nx * bR, ball.y + ny * bR, '#fff3c4', 5 + Math.min(10, pw * 4), 220 + f.speed * 0.3, 0.3, 3);
          Sound.smash(pw * 0.6);
          if (pw > 1.6) { cam.shake = Math.max(cam.shake, Math.min(7, pw * 2.4)); if (!died || e.type === 'tank') R.hitstop = Math.max(R.hitstop, 0.025); }
          if (R.up.shock && f.speed > 520) shockwave(ball.x, ball.y, e);
          // ball loses a little energy
          ball.px += (ball.x - ball.px) * (e.type === 'boss' || e.type === 'tank' ? 0.4 : 0.08);
          ball.py += (ball.y - ball.py) * (e.type === 'boss' || e.type === 'tank' ? 0.4 : 0.08);
          anyHit = true;
          if (died) break;
        } else {
          const push = (rr - dd);
          if (e.type === 'boss') { ball.x -= nx * push; ball.y -= ny * push; }
          else { e.x += nx * push * 0.7; e.y += ny * push * 0.7; ball.x -= nx * push * 0.3; ball.y -= ny * push * 0.3; }
        }
      }
      if (e.dead) continue;
      // static chain
      if (R.up.static && e.zapCd <= 0) {
        for (const f of R.flails) {
          let hit = false;
          for (let k = 2; k < f.pts.length - 1; k += 2) { const p = f.pts[k], zx = e.x - p.x, zy = e.y - p.y; if (zx * zx + zy * zy < (e.r + 7) * (e.r + 7)) { hit = true; break; } }
          if (hit) { e.zapCd = 0.45; burst(e.x, e.y, '#8ff6ff', 4, 160, 0.25, 2.5); if (damageEnemy(e, S.dmg * (0.2 + R.up.static * 0.12), 0, 0, 0)) break; }
        }
      }
      if (e.dead) continue;
      // sparks
      if (R.up.sparks && e.sparkCd <= 0) {
        const n = R.up.sparks, sr = 62 + S.ballR;
        for (let k = 0; k < n; k++) {
          const a = R.sparkAng + k / n * TAU, sx = P.x + Math.cos(a) * sr, sy = P.y + Math.sin(a) * sr;
          const zx = e.x - sx, zy = e.y - sy;
          if (zx * zx + zy * zy < (e.r + 8) * (e.r + 8)) { e.sparkCd = 0.5; burst(sx, sy, '#ffe36b', 4, 150, 0.2, 2.5); damageEnemy(e, S.dmg * 0.55, zx * 3, zy * 3, 0); break; }
        }
      }
    }
    for (let i = ea.length - 1; i >= 0; i--) if (ea[i].dead) { ea[i].dead = false; enemies.kill(i); }
    for (const f of R.flails) if (f.speed > 650) Sound.whoosh(Math.min(1, f.speed / 1200));

    // bullets
    for (let i = bullets.act.length - 1; i >= 0; i--) {
      const b = bullets.act[i];
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      let gone = b.life <= 0;
      if (!gone && (P.x - b.x) ** 2 + (P.y - b.y) ** 2 < (P.r + 5) ** 2) { hurtPlayer(b.dmg); gone = true; }
      if (!gone) for (const ball of balls) if ((ball.x - b.x) ** 2 + (ball.y - b.y) ** 2 < (bR + 6) ** 2) { gone = true; burst(b.x, b.y, '#ff7a8a', 5, 140, 0.25, 2.5); break; }
      if (gone) bullets.kill(i);
    }

    // pickups
    const mag = S.magnet;
    for (let i = pickups.act.length - 1; i >= 0; i--) {
      const p = pickups.act[i]; p.age += dt;
      const dx = P.x - p.x, dy = P.y - p.y, d = Math.hypot(dx, dy) || 1;
      if (!p.fly && (d < mag || p.vac)) p.fly = true;
      if (p.fly) { p.v = Math.min(900, p.v + 1400 * dt); p.x += dx / d * p.v * dt; p.y += dy / d * p.v * dt; }
      if (d < P.r + 8) {
        if (p.kind === 0) { R.xp += p.val * S.xpMul; Sound.gem(); }
        else if (p.kind === 1) { R.coins += p.val; Sound.coin(); }
        else { P.hp = Math.min(P.maxHp, P.hp + p.val); Sound.pick(); burst(P.x, P.y, '#ff6b8b', 12, 200, 0.4, 3); }
        pickups.kill(i);
      }
    }
    while (R.xp >= R.need) { R.xp -= R.need; R.level++; R.need = Math.floor(5 + R.level * 3 + R.level * R.level * 0.35); R.pending++; }
    if (R.pending > 0 && mode === 'play') openLevelUp();

    // particles & rings
    for (let i = parts.act.length - 1; i >= 0; i--) {
      const p = parts.act[i]; p.life -= dt; if (p.life <= 0) { parts.kill(i); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.92;
    }
    for (let i = rings.act.length - 1; i >= 0; i--) { const o = rings.act[i]; o.life -= dt; if (o.life <= 0) rings.kill(i); }
    for (const f of R.flails) { const b = f.pts[f.pts.length - 1]; f.trail.push(b.x, b.y); if (f.trail.length > 16) f.trail.splice(0, 2); }

    // camera
    cam.x += (P.x - cam.x) * Math.min(1, dt * 8); cam.y += (P.y - cam.y) * Math.min(1, dt * 8);
    cam.shake *= Math.pow(0.003, dt);
    if (toast) { toast.t -= dt; if (toast.t <= 0) toast = null; }
    P.hurtT -= dt;
  }

  function shoot(x, y, ux, uy, sp, dmg) {
    if (bullets.act.length > 200) return;
    const b = bullets.get(); b.x = x; b.y = y; b.vx = ux * sp; b.vy = uy * sp; b.life = 4; b.dmg = dmg * (1 + R.t / 300);
  }
  function shockwave(x, y, src) {
    const r = 55 + R.up.shock * 18, dmg = S.dmg * (0.35 + R.up.shock * 0.1);
    ring(x, y, r, '#ffd25a', 0.35); Sound.boom();
    for (const e of enemies.act) {
      if (e === src || e.dead) continue;
      const dx = e.x - x, dy = e.y - y, q = dx * dx + dy * dy;
      if (q < (r + e.r) * (r + e.r)) { const d = Math.sqrt(q) || 1; damageEnemy(e, dmg, dx / d * 260, dy / d * 260, 0); }
    }
  }
  function hurtPlayer(dmg) {
    const P = R.P;
    if (P.inv > 0 || mode !== 'play') return;
    P.hp -= dmg * S.armor * (1 + R.t / 400); P.inv = 0.6; P.hurtT = 0.25; cam.shake = Math.max(cam.shake, 8);
    Sound.hurt(); burst(P.x, P.y, '#ff4d6d', 14, 260, 0.4, 3.5);
    if (navigator.vibrate) { try { navigator.vibrate(30); } catch (e) {} }
    if (P.hp <= 0) { P.hp = 0; gameOver(); }
  }

  // ---------- Modes ----------
  function setMode(m) {
    const wasPlay = mode === 'play';
    mode = m; if (m === 'menu' || m === 'shop' || m === 'collect') runHero = null;
    if (m === 'play' && !wasPlay) Platform.gameplayStart();
    if (m !== 'play' && wasPlay) Platform.gameplayStop();
    input.jActive = false; input.id = null;
  }
  function startRun() {
    Sound.ensure(); newRun(); wonShown = false; meta.runs++; saveMeta();
    setMode('play');
    if (pv('st') > 0) { R.pending += pv('st'); openLevelUp(); }
  }
  function openLevelUp() {
    const avail = UP.filter(u => R.up[u.id] < u.max);
    choices = [];
    const pool = avail.slice();
    // favour things that make the core loop stronger early
    while (choices.length < 3 && pool.length) {
      const i = Math.floor(Math.random() * pool.length); choices.push(pool.splice(i, 1)[0]);
    }
    if (!choices.length) { R.pending = 0; R.P.hp = R.P.maxHp; return; }
    Sound.level();
    setMode('levelup');
  }
  function choose(i) {
    const u = choices[i]; if (!u) return;
    R.up[u.id]++;
    if (u.id === 'vital') { R.P.maxHp += 25; R.P.hp = R.P.maxHp; }
    rebuildFlails();
    R.pending--; Sound.pick();
    R.P.inv = Math.max(R.P.inv, 0.8);
    if (R.pending > 0) openLevelUp(); else setMode('play');
  }
  function finishRun() {
    const earned = Math.round((R.coins * S.coinMul + Math.floor(R.t / 10) + Math.floor(R.t / 20) * pv('gld')) * ARN.coin);
    if (R.paid) meta.coins -= R.paid;
    meta.coins += earned; R.earned = earned; R.paid = earned; R.doubled = false;
    R.newBest = R.t > meta.best;
    if (R.t > meta.best) meta.best = R.t;
    if (R.kills > meta.bestKills) meta.bestKills = R.kills;
    if (R.bossDone && !R.winCounted) {
      meta.wins++; R.winCounted = true; meta.beat[meta.arena] = (meta.beat[meta.arena] || 0) + 1;
      if (meta.arena + 1 < ARENAS.length && meta.open < meta.arena + 2) { meta.open = meta.arena + 2; R.newArena = ARENAS[meta.arena + 1].name; }
    }
    if (!R.statsCounted) { R.statsCounted = { k: 0, t: 0 }; }
    taskAdd('kills', R.kills - R.statsCounted.k); taskAdd('surv', Math.floor(R.t), true); taskAdd('lvl', R.level, true); taskAdd('coins', R.coins - (R.statsCounted.c || 0));
    if (!R.statsCounted.r) taskAdd('runs', 1);
    meta.kills += R.kills - R.statsCounted.k; meta.time += R.t - R.statsCounted.t; R.statsCounted = { k: R.kills, t: R.t, c: R.coins, r: 1 };
    checkAch();
    saveMeta();
  }
  const ACH = [
    ['k1', 'First Smash', 'Smash 100 monsters', () => meta.kills >= 100, 50], ['k2', 'Monster Mash', 'Smash 1,000 monsters', () => meta.kills >= 1000, 150],
    ['k3', 'Swarm Breaker', 'Smash 10,000 monsters', () => meta.kills >= 10000, 600], ['k4', 'Legend of the Ball', 'Smash 50,000 monsters', () => meta.kills >= 50000, 2000],
    ['r1', 'Hot Streak', '300 smashes in one run', () => meta.bestKills >= 300, 100], ['r2', 'Unstoppable', '1,000 smashes in one run', () => meta.bestKills >= 1000, 400],
    ['s1', 'Survivor', 'Survive 2 minutes', () => meta.best >= 120, 60], ['s2', 'Tough Cookie', 'Survive 5 minutes', () => meta.best >= 300, 200], ['s3', 'Iron Will', 'Survive 8 minutes', () => meta.best >= 480, 600],
    ['t1', 'Titan Tamer', 'Beat a Titan', () => meta.wins >= 1, 200], ['t2', 'Titan Hunter', 'Beat 5 Titans', () => meta.wins >= 5, 500], ['t3', 'Titan Legend', 'Beat 20 Titans', () => meta.wins >= 20, 1500],
    ['a1', 'Into the Woods', 'Open Whisper Woods', () => meta.open >= 2, 100], ['a2', 'Sand Surfer', 'Open Sunny Dunes', () => meta.open >= 3, 200], ['a3', 'Snow Day', 'Open Frosty Peaks', () => meta.open >= 4, 400],
    ['a4', 'Hot Feet', 'Open Lava Rocks', () => meta.open >= 5, 800], ['a5', 'Star Sailor', 'Open Star Station', () => meta.open >= 6, 1500], ['a6', 'Master of Arenas', 'Beat the Titan in Star Station', () => !!meta.beat[5], 4000],
    ['p1', 'Getting Stronger', 'Buy 10 upgrade levels', () => PERM.reduce((a, q) => a + meta.perm[q.id], 0) >= 10, 150], ['p2', 'Fully Loaded', 'Buy 30 upgrade levels', () => PERM.reduce((a, q) => a + meta.perm[q.id], 0) >= 30, 800],
    ['g1', 'Regular', 'Play 10 runs', () => meta.runs >= 10, 80], ['g2', 'Arena Fan', 'Play 50 runs', () => meta.runs >= 50, 300], ['g3', 'Lifer', 'Play 200 runs', () => meta.runs >= 200, 1000],
    ['h1', 'Marathon', 'Play 1 hour in total', () => meta.time >= 3600, 400],
    ['c1', 'New Friend', 'Unlock a new hero', () => Object.keys(meta.heroes).length >= 2, 100], ['c2', 'Crew of Ten', 'Unlock 10 heroes', () => Object.keys(meta.heroes).length >= 10, 1500],
    ['c3', 'Ball Collector', 'Unlock 6 balls', () => Object.keys(meta.balls).length >= 6, 1000], ['c4', 'Shiny Star', 'Get any hero or ball to ★5', () => Object.values(meta.heroes).concat(Object.values(meta.balls)).some(v => v >= 5), 800]
  ];
  let achNew = 0, achScroll = 0;
  const DT = [
    ['kills', 'Smash {n} monsters', [150, 300, 600]], ['surv', 'Survive {n} s in one run', [90, 150, 240]], ['runs', 'Play {n} runs', [2, 3, 5]],
    ['coins', 'Pick up {n} coins', [20, 40, 80]], ['lvl', 'Reach level {n} in a run', [8, 12, 16]], ['ups', 'Buy {n} upgrade(s) in the shop', [1, 2, 3]]
  ];
  function dailyTasks() {
    const d = todayStr();
    if (!meta.dly || meta.dly.day !== d) {
      let seed = 0; for (const ch of d) seed = (seed * 31 + ch.charCodeAt(0)) % 100003;
      const rnd2 = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pool = DT.slice(), tasks = [];
      while (tasks.length < 3) { const t = pool.splice(Math.floor(rnd2() * pool.length), 1)[0]; tasks.push({ k: t[0], n: t[2][Math.floor(rnd2() * 3)], p: 0, got: false }); }
      meta.dly = { day: d, tasks, chest: false };
    }
    return meta.dly;
  }
  function taskAdd(k, v, isMax) {
    const D = dailyTasks(); let ch = false;
    for (const t of D.tasks) if (t.k === k && !t.got) { const np = isMax ? Math.max(t.p, v) : t.p + v; if (np !== t.p) { t.p = Math.min(t.n, np); ch = true; } }
    return ch;
  }
  const taskReward = () => 80 + 40 * (meta.open - 1);
  function claimTask(i) { const D = dailyTasks(), t = D.tasks[i]; if (!t || t.got || t.p < t.n) return; t.got = true; meta.coins += taskReward(); saveMeta(); Sound.coin(); say('Task done! +' + taskReward(), '#7cf06b'); }
  function claimChest() { const D = dailyTasks(); if (D.chest || !D.tasks.every(t => t.got)) return; D.chest = true; const a = taskReward() * 4; meta.coins += a; saveMeta(); Sound.level(); say('Daily chest +' + a + '!', '#ffd25a'); }
  const dailyReady = () => { const D = dailyTasks(); return D.tasks.some(t => !t.got && t.p >= t.n) || (!D.chest && D.tasks.every(t => t.got)); };
  function checkAch() {
    let got = 0;
    for (const a of ACH) if (!meta.ach[a[0]] && a[3]()) { meta.ach[a[0]] = 1; meta.coins += a[4]; got++; say('🏆 ' + a[1] + '  +' + a[4], '#ffd25a'); }
    if (got) { achNew += got; saveMeta(); }
  }
  function gameOver() {
    finishRun(); Sound.over(); deaths++;
    setMode('over');
  }
  function retry() {
    if (deaths >= 2) ADS.interstitial('between_runs').then(() => startRun()); else startRun();
  }
  function revive() {
    if (!R || R.revived || R.quit || mode !== 'over') return;
    ADS.rewarded('revive').then(ok => {
      if (!ok || !R || mode !== 'over') return;
      R.revived = true;
      if (R.paid) { meta.coins -= R.paid; R.paid = 0; R.earned = 0; saveMeta(); }
      const P = R.P; P.hp = Math.round(P.maxHp * 0.6); P.inv = 3;
      for (let i = enemies.act.length - 1; i >= 0; i--) { const e = enemies.act[i]; if (e.type === 'boss') continue; const d = Math.hypot(e.x - P.x, e.y - P.y); if (d < 420) { const k = (420 - d) + 200; e.x += (e.x - P.x) / (d || 1) * k; e.y += (e.y - P.y) / (d || 1) * k; } }
      bullets.clear(); ring(P.x, P.y, 60, '#7cf06b', 0.7); burst(P.x, P.y, '#7cf06b', 30, 380, 0.7, 4);
      Sound.level(); say('Second chance!', '#7cf06b'); setMode('play');
    });
  }
  function doubleCoins() {
    if (!R || R.doubled || !(R.earned > 0)) return;
    ADS.rewarded('coins_x2').then(ok => { if (!ok || !R || R.doubled) return; R.doubled = true; meta.coins += R.earned; R.paid += R.earned; R.earned *= 2; saveMeta(); Sound.coin(); say('Coins doubled!', '#ffd25a'); });
  }
  function rerollChoices() {
    if (!R || R.rerolled || mode !== 'levelup') return;
    ADS.rewarded('reroll').then(ok => {
      if (!ok || !R || mode !== 'levelup') return;
      R.rerolled = true;
      const old = choices.map(c => c.id), avail = UP.filter(u => R.up[u.id] < u.max), fresh = avail.filter(u => old.indexOf(u.id) < 0), pool = (fresh.length >= 3 ? fresh : avail).slice();
      choices = []; while (choices.length < 4 && pool.length) choices.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      Sound.level(); say('Fresh powers!', '#4fd8ff');
    });
  }
  function claimDaily() { const d = dailyCheck(); if (d.claimed) return; d.claimed = true; meta.coins += d.amt; saveMeta(); Sound.coin(); say('Daily gift +' + d.amt + ' coins!', '#ffd25a'); }
  function doubleDaily() { const d = dailyCheck(); if (!d.claimed || d.doubled) return; ADS.rewarded('daily_x2').then(ok => { if (!ok) return; d.doubled = true; meta.coins += d.amt; saveMeta(); Sound.coin(); say('Gift doubled! +' + d.amt, '#ffd25a'); }); }
  function shopCoins() { ADS.rewarded('shop_coins').then(ok => { if (!ok) return; const a = shopGift(); meta.coins += a; saveMeta(); Sound.coin(); say('+' + a + ' coins!', '#ffd25a'); }); }
  const cdTxt = (pl) => { const c = ADS.cooldownLeft(pl); return c > 0 ? Math.floor(c / 60) + ':' + String(c % 60).padStart(2, '0') : 'Later'; };

  // ---------- Input ----------
  const KEYMAP = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1] };
  function updKeys() {
    let x = 0, y = 0;
    for (const k in KEYMAP) if (input.keys[k]) { x += KEYMAP[k][0]; y += KEYMAP[k][1]; }
    input.kx = x; input.ky = y;
  }
  window.addEventListener('keydown', (e) => {
    Sound.ensure();
    if (KEYMAP[e.code]) { input.keys[e.code] = true; updKeys(); e.preventDefault(); }
    if (e.repeat) return;
    if (e.code === 'KeyM') Sound.toggle();
    if (e.code === 'KeyN') Music.toggle();
    if (mode === 'play' && (e.code === 'KeyP' || e.code === 'Escape')) setMode('pause');
    else if (mode === 'pause' && (e.code === 'KeyP' || e.code === 'Escape' || e.code === 'Space' || e.code === 'Enter')) setMode('play');
    else if (mode === 'levelup' && /Digit[1234]/.test(e.code)) choose(+e.code.slice(5) - 1);
    else if ((mode === 'menu') && (e.code === 'Space' || e.code === 'Enter')) startRun();
    else if (mode === 'over' && (e.code === 'Space' || e.code === 'Enter')) retry();
    else if (mode === 'win' && (e.code === 'Space' || e.code === 'Enter')) setMode('play');
  });
  window.addEventListener('keyup', (e) => { if (KEYMAP[e.code]) { input.keys[e.code] = false; updKeys(); } });
  window.addEventListener('blur', () => { input.keys = {}; updKeys(); input.jActive = false; if (mode === 'play') setMode('pause'); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') setMode('pause'); });

  function hitButton(x, y) {
    for (let i = buttons.length - 1; i >= 0; i--) { const b = buttons[i]; if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b; }
    return null;
  }
  cv.addEventListener('pointerdown', (e) => {
    Sound.ensure();
    const x = e.clientX, y = e.clientY;
    const b = hitButton(x, y);
    if (b) { if (!b.off) { Sound.click(); b.fn(); } else Sound.deny(); return; }
    if (mode === 'play' && input.id === null) {
      input.id = e.pointerId; input.jActive = true; input.jox = x; input.joy = y; input.jpx = x; input.jpy = y; input.jx = 0; input.jy = 0;
      try { cv.setPointerCapture(e.pointerId); } catch (er) {}
    }
  });
  cv.addEventListener('pointermove', (e) => {
    if (e.pointerId !== input.id) return;
    const R0 = Math.max(40, U * 9);
    let dx = e.clientX - input.jox, dy = e.clientY - input.joy;
    const d = Math.hypot(dx, dy);
    if (d > R0) { input.jox += dx / d * (d - R0); input.joy += dy / d * (d - R0); dx = e.clientX - input.jox; dy = e.clientY - input.joy; }
    input.jpx = e.clientX; input.jpy = e.clientY;
    const m = Math.hypot(dx, dy);
    input.jx = m > 4 ? dx / R0 : 0; input.jy = m > 4 ? dy / R0 : 0;
  });
  const endPtr = (e) => { if (e.pointerId === input.id) { input.id = null; input.jActive = false; input.jx = input.jy = 0; } };
  cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
  cv.addEventListener('contextmenu', e => e.preventDefault());

  // ---------- Drawing helpers ----------
  const FONT = 'system-ui,-apple-system,Segoe UI,Roboto,sans-serif';
  function font(px, w = 800) { ctx.font = `${w} ${Math.round(px)}px ${FONT}`; }
  function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function button(label, x, y, w, h, fn, opt = {}) {
    buttons.push({ x, y, w, h, fn, off: !!opt.off });
    rr(x, y + h * 0.08, w, h, h * 0.3); ctx.fillStyle = opt.off ? '#3a3550' : (opt.dark || '#a8631a'); ctx.fill();
    rr(x, y, w, h, h * 0.3); ctx.fillStyle = opt.off ? '#4b4566' : (opt.col || '#ffd25a'); ctx.fill();
    ctx.fillStyle = opt.off ? '#8d87a8' : (opt.tc || '#2a1a05'); font(h * (opt.fs || 0.42)); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  }
  function iconBtn(kind, x, y, s, fn) {
    buttons.push({ x, y, w: s, h: s, fn });
    rr(x, y, s, s, s * 0.28); ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = s * 0.08; ctx.lineCap = 'round';
    const cx = x + s / 2, cy = y + s / 2;
    if (kind === 'pause') { ctx.fillRect(cx - s * 0.17, cy - s * 0.2, s * 0.11, s * 0.4); ctx.fillRect(cx + s * 0.06, cy - s * 0.2, s * 0.11, s * 0.4); }
    else {
      ctx.beginPath(); ctx.moveTo(cx - s * 0.24, cy - s * 0.08); ctx.lineTo(cx - s * 0.12, cy - s * 0.08); ctx.lineTo(cx + s * 0.02, cy - s * 0.2); ctx.lineTo(cx + s * 0.02, cy + s * 0.2); ctx.lineTo(cx - s * 0.12, cy + s * 0.08); ctx.lineTo(cx - s * 0.24, cy + s * 0.08); ctx.closePath(); ctx.fill();
      if (Sound.muted) { ctx.beginPath(); ctx.moveTo(cx + s * 0.1, cy - s * 0.1); ctx.lineTo(cx + s * 0.26, cy + s * 0.1); ctx.moveTo(cx + s * 0.26, cy - s * 0.1); ctx.lineTo(cx + s * 0.1, cy + s * 0.1); ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(cx + s * 0.04, cy, s * 0.16, -0.8, 0.8); ctx.stroke(); }
    }
  }
  const fmtT = (t) => { t = Math.max(0, Math.floor(t)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };

  // pre-rendered ball sprite
  const ballSpr = document.createElement('canvas'); ballSpr.width = ballSpr.height = 128;
  (() => {
    const c = ballSpr.getContext('2d'), m = 64;
    c.fillStyle = '#3d3a52';
    for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; c.beginPath(); c.moveTo(m + Math.cos(a - 0.22) * 40, m + Math.sin(a - 0.22) * 40); c.lineTo(m + Math.cos(a) * 62, m + Math.sin(a) * 62); c.lineTo(m + Math.cos(a + 0.22) * 40, m + Math.sin(a + 0.22) * 40); c.fill(); }
    const g = c.createRadialGradient(m - 14, m - 14, 4, m, m, 46);
    g.addColorStop(0, '#f4f1ff'); g.addColorStop(0.35, '#a9a3c9'); g.addColorStop(1, '#3a3552');
    c.fillStyle = g; c.beginPath(); c.arc(m, m, 44, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 3; c.stroke();
  })();
  const glowSpr = document.createElement('canvas'); glowSpr.width = glowSpr.height = 64;
  (() => { const c = glowSpr.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); })();

  function drawEnemy(e) {
    const d = e.d, r = e.r, x = e.x, y = e.y;
    const flash = e.flash > 0;
    const sq = 1 + Math.sin(e.wob) * 0.06;
    ctx.fillStyle = flash ? '#ffffff' : d.col;
    ctx.strokeStyle = d.dark; ctx.lineWidth = 2.5;
    ctx.beginPath();
    if (d.shape === 0 || d.shape === 2) { ctx.ellipse(x, y, r * sq, r / sq, 0, 0, TAU); }
    else if (d.shape === 1) { const a = Math.atan2(R.P.y - y, R.P.x - x); for (let k = 0; k < 3; k++) { const b = a + k / 3 * TAU; k ? ctx.lineTo(x + Math.cos(b) * r * 1.25, y + Math.sin(b) * r * 1.25) : ctx.moveTo(x + Math.cos(b) * r * 1.35, y + Math.sin(b) * r * 1.35); } ctx.closePath(); }
    else if (d.shape === 3) { ctx.moveTo(x, y - r * 1.2); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r * 1.2); ctx.lineTo(x - r, y); ctx.closePath(); }
    else if (d.shape === 4) { for (let k = 0; k < 6; k++) { const b = k / 6 * TAU + 0.5; k ? ctx.lineTo(x + Math.cos(b) * r, y + Math.sin(b) * r) : ctx.moveTo(x + Math.cos(b) * r, y + Math.sin(b) * r); } ctx.closePath(); }
    else { for (let k = 0; k < 24; k++) { const b = k / 24 * TAU + R.t * 0.4, rr2 = k % 2 ? r : r * 1.18; k ? ctx.lineTo(x + Math.cos(b) * rr2, y + Math.sin(b) * rr2) : ctx.moveTo(x + Math.cos(b) * rr2, y + Math.sin(b) * rr2); } ctx.closePath(); }
    ctx.fill(); ctx.stroke();
    if (e.type === 'dasher' && e.st === 1) { ctx.strokeStyle = 'rgba(255,255,255,' + (0.5 + Math.sin(R.t * 40) * 0.4) + ')'; ctx.lineWidth = 3; ctx.stroke(); }
    if (e.elite) { ctx.strokeStyle = '#ffd25a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, r + 5, 0, TAU); ctx.stroke(); }
    // eyes
    const a = Math.atan2(R.P.y - y, R.P.x - x), ex = Math.cos(a) * r * 0.25, ey = Math.sin(a) * r * 0.25;
    const es = r * (e.type === 'boss' ? 0.16 : 0.24);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(x + ex - r * 0.3, y + ey - r * 0.12, es, 0, TAU); ctx.arc(x + ex + r * 0.3, y + ey - r * 0.12, es, 0, TAU); ctx.fill();
    ctx.fillStyle = '#1a1030';
    ctx.beginPath(); ctx.arc(x + ex * 1.4 - r * 0.3, y + ey * 1.4 - r * 0.12, es * 0.5, 0, TAU); ctx.arc(x + ex * 1.4 + r * 0.3, y + ey * 1.4 - r * 0.12, es * 0.5, 0, TAU); ctx.fill();
    if ((e.type === 'tank' || e.elite) && e.hp < e.maxHp) {
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x - r, y - r - 10, r * 2, 4);
      ctx.fillStyle = '#ff5d73'; ctx.fillRect(x - r, y - r - 10, r * 2 * Math.max(0, e.hp / e.maxHp), 4);
    }
  }

  function drawFlail(f, alpha) {
    const p = f.pts, n = p.length, b = p[n - 1], br = S ? S.ballR : 15;
    // trail
    if (f.speed > 260 && f.trail.length >= 4) {
      ctx.globalCompositeOperation = 'lighter';
      const a = Math.min(0.55, (f.speed - 260) / 900);
      ctx.strokeStyle = `rgba(255,210,90,${a * alpha})`; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = br * 1.5;
      ctx.beginPath(); ctx.moveTo(f.trail[0], f.trail[1]); for (let i = 2; i < f.trail.length; i += 2) ctx.lineTo(f.trail[i], f.trail[i + 1]); ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
    }
    // chain
    const zap = R && R.up && R.up.static;
    ctx.strokeStyle = zap ? '#8ff6ff' : '#8c86ab'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(p[0].x, p[0].y); for (let i = 1; i < n; i++) ctx.lineTo(p[i].x, p[i].y); ctx.stroke();
    ctx.fillStyle = zap ? '#d6fdff' : '#c9c4e3';
    for (let i = 1; i < n - 1; i++) { ctx.beginPath(); ctx.arc(p[i].x, p[i].y, 3.2, 0, TAU); ctx.fill(); }
    if (f.speed > 420) { ctx.globalAlpha = Math.min(0.8, (f.speed - 420) / 600); ctx.drawImage(glowSpr, b.x - br * 2.6, b.y - br * 2.6, br * 5.2, br * 5.2); ctx.globalAlpha = 1; }
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate((R ? R.t : demo.t) * (f.speed / 60)); ctx.drawImage(ballSpr, -br * 1.45, -br * 1.45, br * 2.9, br * 2.9); ctx.restore();
  }

  function drawPlayer(P) {
    if (P.inv > 0 && Math.floor(P.inv * 20) % 2 === 0) return;
    ctx.globalAlpha = 0.5; ctx.drawImage(glowSpr, P.x - 36, P.y - 36, 72, 72); ctx.globalAlpha = 1;
    ctx.fillStyle = P.hurtT > 0 ? '#ff8095' : '#3ff2d0'; ctx.strokeStyle = '#0e6b62'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(P.x, P.y, P.r, 0, TAU); ctx.fill(); ctx.stroke();
    const ex = Math.cos(P.face) * 5, ey = Math.sin(P.face) * 5;
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(P.x + ex - 5, P.y + ey - 3, 4.5, 0, TAU); ctx.arc(P.x + ex + 5, P.y + ey - 3, 4.5, 0, TAU); ctx.fill();
    ctx.fillStyle = '#10213a'; ctx.beginPath(); ctx.arc(P.x + ex * 1.3 - 5, P.y + ey * 1.3 - 3, 2.2, 0, TAU); ctx.arc(P.x + ex * 1.3 + 5, P.y + ey * 1.3 - 3, 2.2, 0, TAU); ctx.fill();
    // hp bar
    if (P.hp < P.maxHp) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; rr(P.x - 22, P.y + P.r + 8, 44, 6, 3); ctx.fill();
      ctx.fillStyle = P.hp / P.maxHp < 0.3 ? '#ff4d6d' : '#7cf06b'; rr(P.x - 22, P.y + P.r + 8, 44 * P.hp / P.maxHp, 6, 3); ctx.fill();
    }
  }

  function drawWorld(cx, cy, shake) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = '#0d0b1e'; ctx.fillRect(0, 0, W, H);
    const sx = shake ? rnd(-shake, shake) : 0, sy = shake ? rnd(-shake, shake) : 0;
    ctx.setTransform(DPR * Z, 0, 0, DPR * Z, DPR * (W / 2 - cx * Z + sx), DPR * (H / 2 - cy * Z + sy));
    const vw = W / Z / 2 + 60, vh = H / Z / 2 + 60;
    // arena floor
    ctx.fillStyle = '#151230'; ctx.beginPath(); ctx.arc(0, 0, AR, 0, TAU); ctx.fill();
    // grid
    ctx.strokeStyle = 'rgba(140,120,255,0.07)'; ctx.lineWidth = 1.5; ctx.beginPath();
    const g = 80, x0 = Math.floor((cx - vw) / g) * g, y0 = Math.floor((cy - vh) / g) * g;
    for (let x = x0; x < cx + vw; x += g) { ctx.moveTo(x, cy - vh); ctx.lineTo(x, cy + vh); }
    for (let y = y0; y < cy + vh; y += g) { ctx.moveTo(cx - vw, y); ctx.lineTo(cx + vw, y); }
    ctx.stroke();
    // dots
    ctx.fillStyle = 'rgba(160,140,255,0.12)';
    for (let x = x0; x < cx + vw; x += g) for (let y = y0; y < cy + vh; y += g) ctx.fillRect(x - 2, y - 2, 4, 4);
    // arena edge
    ctx.strokeStyle = 'rgba(255,61,240,0.55)'; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(0, 0, AR, 0, TAU); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,61,240,0.15)'; ctx.lineWidth = 30; ctx.stroke();
    return { vw, vh };
  }

  let A3D = null;
  function ensure3D() { if (A3D === null) { A3D = false; try { const c3 = document.getElementById('g3'); A3D = !!(c3 && window.Arena3D && !/[?&]flat/.test(location.search) && window.Arena3D.init(c3)); if (!A3D && c3) c3.style.display = 'none'; } catch (e) { A3D = false; } } return A3D; }
  function frame3D(o) { if (!ensure3D()) return false; try { return !!window.Arena3D.frame(o); } catch (e) { console.error(e); A3D = false; const c3 = document.getElementById('g3'); if (c3) c3.style.display = 'none'; return false; } }
  function drawNote() {
    if (!note) return; const left = note.until - performance.now(); if (left <= 0) { note = null; return; }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.globalAlpha = Math.min(1, left / 400);
    font(Math.max(16, U * 3.6), 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(note.text).width + 40, th = Math.max(36, U * 7), ty = Math.max(14, U * 3);
    rr(W / 2 - tw / 2, ty, tw, th, th / 2); ctx.fillStyle = 'rgba(20,14,50,0.9)'; ctx.fill();
    ctx.fillStyle = note.col; ctx.fillText(note.text, W / 2, ty + th / 2 + 1); ctx.globalAlpha = 1;
  }
  function render() { render0(); drawNote(); }
  function render0() {
    buttons = [];
    if (mode === 'menu' || mode === 'shop' || mode === 'awards' || mode === 'collect') { renderMenu(); return; }
    const P = R.P;
    if (frame3D({ look: lookOf(), theme: ARN.th, w: W, h: H, dpr: DPR, Z, cam, t: R.t, P, flails: R.flails, ballR: S.ballR, zap: !!(R.up && R.up.static), enemies: enemies.act, pickups: pickups.act, bullets: bullets.act, parts: parts.act, rings: rings.act, sparks: R.up.sparks ? { n: R.up.sparks, ang: R.sparkAng, r: 62 + S.ballR } : null, playing: mode === 'play' })) {
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, W, H);
      const [px, py] = window.Arena3D.project(P.x, P.y, P.r * 2.2);
      if (P.hp < P.maxHp) { const [hx, hy] = window.Arena3D.project(P.x, P.y, 0); ctx.fillStyle = 'rgba(0,0,0,0.55)'; rr(hx - 24, hy + 14 * Z, 48, 7, 3); ctx.fill(); ctx.fillStyle = P.hp / P.maxHp < 0.3 ? '#ff4d6d' : '#7cf06b'; rr(hx - 24, hy + 14 * Z, 48 * P.hp / P.maxHp, 7, 3); ctx.fill(); }
      if (R.hint > 0) {
        ctx.globalAlpha = Math.min(1, R.hint); font(18 * Math.min(1.2, Z), 800); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillText('Keep moving to swing the ball!', px + 1, py - 30 + 1); ctx.fillStyle = '#fff'; ctx.fillText('Keep moving to swing the ball!', px, py - 30);
        font(14 * Math.min(1.2, Z), 700); ctx.fillStyle = '#ffd25a'; ctx.fillText(matchMedia('(pointer:coarse)').matches ? 'Drag anywhere to move' : 'WASD / arrows, or drag with the mouse', px, py - 8); ctx.globalAlpha = 1;
      }
      if (!window.__ffNoHud) renderHUD();
      return;
    }
    const { vw, vh } = drawWorld(cam.x, cam.y, cam.shake);
    const inView = (x, y, r) => Math.abs(x - cam.x) < vw + r && Math.abs(y - cam.y) < vh + r;
    // pickups
    ctx.fillStyle = '#4fd8ff'; ctx.beginPath();
    for (const p of pickups.act) if (p.kind === 0 && inView(p.x, p.y, 10)) { const s = p.val >= 5 ? 7 : p.val >= 2 ? 5.5 : 4.5; ctx.moveTo(p.x, p.y - s); ctx.lineTo(p.x + s * 0.75, p.y); ctx.lineTo(p.x, p.y + s); ctx.lineTo(p.x - s * 0.75, p.y); ctx.closePath(); }
    ctx.fill();
    ctx.fillStyle = '#ffd25a'; ctx.strokeStyle = '#a8631a'; ctx.lineWidth = 1.5; ctx.beginPath();
    for (const p of pickups.act) if (p.kind === 1 && inView(p.x, p.y, 10)) { ctx.moveTo(p.x + 5.5, p.y); ctx.arc(p.x, p.y, 5.5, 0, TAU); }
    ctx.fill(); ctx.stroke();
    for (const p of pickups.act) if (p.kind === 2) { ctx.fillStyle = '#ff6b8b'; ctx.beginPath(); const s = 7 + Math.sin(R.t * 6) * 1; ctx.moveTo(p.x, p.y + s); ctx.bezierCurveTo(p.x - s * 2, p.y - s * 0.6, p.x - s * 0.6, p.y - s * 1.8, p.x, p.y - s * 0.6); ctx.bezierCurveTo(p.x + s * 0.6, p.y - s * 1.8, p.x + s * 2, p.y - s * 0.6, p.x, p.y + s); ctx.fill(); }
    // enemies
    for (const e of enemies.act) if (inView(e.x, e.y, e.r * 1.4)) drawEnemy(e);
    // bullets
    ctx.fillStyle = '#ff4d6d'; ctx.beginPath();
    for (const b of bullets.act) if (inView(b.x, b.y, 8)) { ctx.moveTo(b.x + 6, b.y); ctx.arc(b.x, b.y, 6, 0, TAU); }
    ctx.fill();
    ctx.fillStyle = '#ffd0d8'; ctx.beginPath();
    for (const b of bullets.act) if (inView(b.x, b.y, 8)) { ctx.moveTo(b.x + 2.5, b.y); ctx.arc(b.x, b.y, 2.5, 0, TAU); }
    ctx.fill();
    // sparks
    if (R.up.sparks) {
      const n = R.up.sparks, sr = 62 + S.ballR;
      ctx.globalCompositeOperation = 'lighter';
      for (let k = 0; k < n; k++) { const a = R.sparkAng + k / n * TAU; const x = P.x + Math.cos(a) * sr, y = P.y + Math.sin(a) * sr; ctx.drawImage(glowSpr, x - 16, y - 16, 32, 32); }
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#ffe36b';
      for (let k = 0; k < n; k++) { const a = R.sparkAng + k / n * TAU; ctx.beginPath(); ctx.arc(P.x + Math.cos(a) * sr, P.y + Math.sin(a) * sr, 6, 0, TAU); ctx.fill(); }
    }
    drawPlayer(P);
    for (const f of R.flails) drawFlail(f, 1);
    // particles
    ctx.globalCompositeOperation = 'lighter';
    for (const p of parts.act) { ctx.globalAlpha = p.life / p.max; ctx.fillStyle = p.col; ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size); }
    ctx.globalAlpha = 1;
    for (const o of rings.act) { const k = 1 - o.life / o.max; ctx.strokeStyle = o.col; ctx.globalAlpha = 1 - k; ctx.lineWidth = 6 * (1 - k) + 1; ctx.beginPath(); ctx.arc(o.x, o.y, o.r * (0.3 + k * 0.7), 0, TAU); ctx.stroke(); }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    // tutorial hint in world
    if (R.hint > 0) {
      ctx.globalAlpha = Math.min(1, R.hint);
      font(18, 800); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillText('Keep moving to swing the ball!', P.x + 1, P.y - 62 + 1);
      ctx.fillStyle = '#fff'; ctx.fillText('Keep moving to swing the ball!', P.x, P.y - 62);
      font(14, 700); ctx.fillStyle = '#ffd25a';
      ctx.fillText(matchMedia('(pointer:coarse)').matches ? 'Drag anywhere to move' : 'WASD / arrows, or drag with the mouse', P.x, P.y - 40);
      ctx.globalAlpha = 1;
    }
    if (!window.__ffNoHud) renderHUD();
  }

  function renderHUD() {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const P = R.P, pad = Math.max(10, U * 2), s = Math.max(14, U * 3.2);
    // xp bar
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(0, 0, W, Math.max(8, U * 1.4));
    ctx.fillStyle = '#4fd8ff'; ctx.fillRect(0, 0, W * Math.min(1, R.xp / R.need), Math.max(8, U * 1.4));
    const top = Math.max(8, U * 1.4) + pad * 0.6;
    // hp
    const hw = Math.min(W * 0.32, 220), hh = Math.max(14, U * 2.6);
    rr(pad, top, hw, hh, hh / 2); ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fill();
    rr(pad, top, Math.max(hh, hw * P.hp / P.maxHp), hh, hh / 2); ctx.fillStyle = P.hp / P.maxHp < 0.3 ? '#ff4d6d' : '#7cf06b'; ctx.fill();
    font(hh * 0.68); ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(Math.ceil(P.hp) + ' / ' + P.maxHp, pad + hh * 0.5, top + hh / 2 + 1);
    font(s * 0.85); ctx.fillStyle = '#4fd8ff'; ctx.fillText('LV ' + R.level, pad, top + hh + s * 0.8);
    ctx.fillStyle = '#ffd25a'; ctx.fillText('● ' + R.coins, pad + s * 3.6, top + hh + s * 0.8);
    ctx.fillStyle = '#ff8095'; ctx.fillText('☠ ' + R.kills, pad + s * 6.6, top + hh + s * 0.8);
    // timer
    ctx.textAlign = 'center'; font(s * 1.3); ctx.fillStyle = '#fff';
    ctx.fillText(fmtT(R.t), W / 2, top + s * 0.75);
    font(s * 0.62, 700); ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText(R.bossDone ? 'ENDLESS' : R.t < BOSS_T ? 'TITAN IN ' + fmtT(BOSS_T - R.t) : 'DEFEAT THE TITAN', W / 2, top + s * 1.85);
    // buttons
    const bs = Math.max(36, U * 7.5);
    iconBtn('pause', W - pad - bs, top, bs, () => setMode('pause'));
    iconBtn('sound', W - pad * 2 - bs * 2, top, bs, () => Sound.toggle());
    // boss bar + pointer
    const B = R.boss;
    if (B) {
      const bw = Math.min(W * 0.7, 520), bx = (W - bw) / 2, by = H - pad - s * 1.6;
      font(s * 0.7); ctx.fillStyle = '#ff3df0'; ctx.fillText('THE TITAN', W / 2, by - s * 0.5);
      rr(bx, by, bw, s * 0.7, s * 0.35); ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fill();
      rr(bx, by, Math.max(s * 0.7, bw * B.hp / B.maxHp), s * 0.7, s * 0.35); ctx.fillStyle = '#ff3df0'; ctx.fill();
      const dx = B.x - cam.x, dy = B.y - cam.y;
      if (Math.abs(dx) * Z > W / 2 || Math.abs(dy) * Z > H / 2) {
        const a = Math.atan2(dy, dx), m = Math.min(W, H) * 0.42;
        const ax = W / 2 + Math.cos(a) * Math.min(W / 2 - 30, m * 1.4), ay = H / 2 + Math.sin(a) * Math.min(H / 2 - 30, m * 1.4);
        ctx.save(); ctx.translate(ax, ay); ctx.rotate(a); ctx.fillStyle = '#ff3df0';
        ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-8, -11); ctx.lineTo(-8, 11); ctx.fill(); ctx.restore();
      }
    }
    // toast
    if (toast) {
      ctx.globalAlpha = Math.min(1, toast.t * 2); font(s * 1.5, 900); ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillText(toast.text, W / 2 + 2, H * 0.28 + 2);
      ctx.fillStyle = toast.col; ctx.fillText(toast.text, W / 2, H * 0.28); ctx.globalAlpha = 1;
    }
    // joystick
    if (input.jActive && mode === 'play') {
      const R0 = Math.max(40, U * 9);
      ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(input.jox, input.joy, R0, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.beginPath(); ctx.arc(input.jox + input.jx * R0, input.joy + input.jy * R0, R0 * 0.42, 0, TAU); ctx.fill();
    }
    if (mode === 'levelup') renderLevelUp();
    else if (mode === 'pause') renderPause();
    else if (mode === 'over') renderOver();
    else if (mode === 'win') renderWin();
  }

  function panel(w, h) {
    ctx.fillStyle = 'rgba(8,6,20,0.72)'; ctx.fillRect(0, 0, W, H);
    const x = (W - w) / 2, y = (H - h) / 2;
    rr(x, y, w, h, Math.min(28, w * 0.06)); ctx.fillStyle = '#211b45'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 2; ctx.stroke();
    return { x, y };
  }

  function drawIcon(kind, x, y, s) {
    ctx.save(); ctx.translate(x, y); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const c = (col) => { ctx.fillStyle = col; ctx.strokeStyle = col; };
    ctx.lineWidth = s * 0.1;
    if (kind === 'ball' || kind === 'big') { ctx.drawImage(ballSpr, -s * (kind === 'big' ? 0.6 : 0.42), -s * (kind === 'big' ? 0.6 : 0.42), s * (kind === 'big' ? 1.2 : 0.84), s * (kind === 'big' ? 1.2 : 0.84)); }
    else if (kind === 'chain') { c('#c9c4e3'); for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.ellipse(-s * 0.33 + i * s * 0.22, 0, s * 0.14, s * 0.09, 0, 0, TAU); ctx.stroke(); } }
    else if (kind === 'twin') { ctx.drawImage(ballSpr, -s * 0.5, -s * 0.35, s * 0.6, s * 0.6); ctx.drawImage(ballSpr, -s * 0.05, -s * 0.2, s * 0.6, s * 0.6); }
    else if (kind === 'boot') { c('#3ff2d0'); ctx.beginPath(); ctx.moveTo(-s * 0.2, -s * 0.35); ctx.lineTo(s * 0.05, -s * 0.35); ctx.lineTo(s * 0.05, s * 0.05); ctx.lineTo(s * 0.38, s * 0.15); ctx.lineTo(s * 0.38, s * 0.32); ctx.lineTo(-s * 0.2, s * 0.32); ctx.closePath(); ctx.fill(); c('#fff'); ctx.beginPath(); ctx.moveTo(-s * 0.45, -s * 0.1); ctx.lineTo(-s * 0.3, -s * 0.1); ctx.moveTo(-s * 0.48, s * 0.1); ctx.lineTo(-s * 0.3, s * 0.1); ctx.stroke(); }
    else if (kind === 'magnet') { ctx.lineWidth = s * 0.16; c('#ff5d73'); ctx.beginPath(); ctx.arc(0, -s * 0.02, s * 0.26, Math.PI, 0); ctx.stroke(); c('#ddd'); ctx.beginPath(); ctx.moveTo(-s * 0.26, 0); ctx.lineTo(-s * 0.26, s * 0.3); ctx.moveTo(s * 0.26, 0); ctx.lineTo(s * 0.26, s * 0.3); ctx.stroke(); }
    else if (kind === 'heart') { c('#ff6b8b'); const k = s * 0.3; ctx.beginPath(); ctx.moveTo(0, k); ctx.bezierCurveTo(-k * 2, -k * 0.6, -k * 0.6, -k * 1.8, 0, -k * 0.6); ctx.bezierCurveTo(k * 0.6, -k * 1.8, k * 2, -k * 0.6, 0, k); ctx.fill(); }
    else if (kind === 'shock') { c('#ffd25a'); ctx.beginPath(); ctx.arc(0, 0, s * 0.14, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.arc(0, 0, s * 0.3, 0, TAU); ctx.stroke(); ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.arc(0, 0, s * 0.44, 0, TAU); ctx.stroke(); }
    else if (kind === 'spark') { c('#ffe36b'); ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.arc(0, 0, s * 0.32, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1; for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; ctx.beginPath(); ctx.arc(Math.cos(a) * s * 0.32, Math.sin(a) * s * 0.32, s * 0.09, 0, TAU); ctx.fill(); } }
    else if (kind === 'bolt') { c('#8ff6ff'); ctx.beginPath(); ctx.moveTo(s * 0.08, -s * 0.42); ctx.lineTo(-s * 0.2, s * 0.05); ctx.lineTo(0, s * 0.05); ctx.lineTo(-s * 0.08, s * 0.42); ctx.lineTo(s * 0.22, -s * 0.08); ctx.lineTo(s * 0.02, -s * 0.08); ctx.closePath(); ctx.fill(); }
    else if (kind === 'plus') { ctx.lineWidth = s * 0.16; c('#7cf06b'); ctx.beginPath(); ctx.moveTo(-s * 0.28, 0); ctx.lineTo(s * 0.28, 0); ctx.moveTo(0, -s * 0.28); ctx.lineTo(0, s * 0.28); ctx.stroke(); }
    else if (kind === 'shield') { c('#9db4ff'); ctx.beginPath(); ctx.moveTo(0, -s * 0.38); ctx.lineTo(s * 0.32, -s * 0.24); ctx.quadraticCurveTo(s * 0.3, s * 0.2, 0, s * 0.4); ctx.quadraticCurveTo(-s * 0.3, s * 0.2, -s * 0.32, -s * 0.24); ctx.closePath(); ctx.fill(); }
    ctx.restore();
  }

  function renderLevelUp() {
    const portrait = H > W * 1.1;
    const cw0 = portrait ? Math.min(W * 0.86, 380) : Math.min(W * (choices.length > 3 ? 0.21 : 0.27), 250), cw = cw0, ch = portrait ? Math.min(H * 0.17, 120) : Math.min(H * 0.5, 280);
    const gap = Math.max(10, U * 2), ch0 = ch;
    ctx.fillStyle = 'rgba(8,6,20,0.72)'; ctx.fillRect(0, 0, W, H);
    const nC = choices.length, chP = portrait && nC > 3 ? ch * 0.8 : ch;
    const totalW = portrait ? cw : cw * nC + gap * (nC - 1), totalH = portrait ? chP * nC + gap * (nC - 1) : ch;
    const x0 = (W - totalW) / 2, y0 = (H - totalH) / 2 + U * 3;
    font(Math.max(24, U * 6), 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#4fd8ff';
    ctx.fillText('LEVEL UP!', W / 2, y0 - Math.max(30, U * 7));
    font(Math.max(13, U * 2.4), 700); ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText('Choose a power', W / 2, y0 - Math.max(10, U * 2.6));
    choices.forEach((u, i) => {
      const x = portrait ? x0 : x0 + i * (cw + gap), y = portrait ? y0 + i * (chP + gap) : y0;
      const ch = portrait ? chP : ch0;
      buttons.push({ x, y, w: cw, h: ch, fn: () => choose(i) });
      rr(x, y, cw, ch, 18); ctx.fillStyle = '#2b2358'; ctx.fill(); ctx.strokeStyle = '#4fd8ff'; ctx.lineWidth = 2.5; ctx.stroke();
      const lv = R.up[u.id];
      if (portrait) {
        drawIcon(u.icon, x + ch * 0.5, y + ch / 2, ch * 0.6);
        ctx.textAlign = 'left'; font(ch * 0.2, 900); ctx.fillStyle = '#fff'; ctx.fillText(u.name, x + ch, y + ch * 0.3);
        font(ch * 0.15, 600); ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillText(u.desc, x + ch, y + ch * 0.55);
        for (let k = 0; k < u.max; k++) { ctx.fillStyle = k < lv ? '#ffd25a' : k === lv ? '#4fd8ff' : 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.arc(x + ch + k * 13 + 5, y + ch * 0.8, 4.5, 0, TAU); ctx.fill(); }
        ctx.textAlign = 'right'; font(ch * 0.16, 800); ctx.fillStyle = 'rgba(255,255,255,0.35)'; if (!matchMedia('(pointer:coarse)').matches) ctx.fillText(String(i + 1), x + cw - 14, y + ch * 0.3);
      } else {
        drawIcon(u.icon, x + cw / 2, y + ch * 0.3, cw * 0.36);
        ctx.textAlign = 'center'; font(cw * 0.095, 900); ctx.fillStyle = '#fff'; ctx.fillText(u.name, x + cw / 2, y + ch * 0.58);
        font(cw * 0.068, 600); ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillText(u.desc, x + cw / 2, y + ch * 0.7);
        const dw = u.max * 13; for (let k = 0; k < u.max; k++) { ctx.fillStyle = k < lv ? '#ffd25a' : k === lv ? '#4fd8ff' : 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.arc(x + cw / 2 - dw / 2 + k * 13 + 6, y + ch * 0.84, 4.5, 0, TAU); ctx.fill(); }
        font(cw * 0.07, 800); ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillText('[' + (i + 1) + ']', x + cw / 2, y + ch * 0.95);
      }
    });
    if (!R.rerolled && ADS.canShow('reroll')) {
      const bw = Math.min(W * 0.7, 300), bh = Math.max(40, U * 8);
      button('▶ NEW POWERS (4 cards)', (W - bw) / 2, Math.min(H - bh - 10, y0 + totalH + gap * 1.5), bw, bh, rerollChoices, { col: '#8a5aff', dark: '#4a2a9c', tc: '#fff', fs: 0.36 });
    }
  }

  function renderPause() {
    const w = Math.min(W * 0.86, 360), h = Math.min(H * 0.6, 330), { x, y } = panel(w, h);
    font(h * 0.12, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff';
    ctx.fillText('PAUSED', W / 2, y + h * 0.16);
    const bw = w * 0.7, bh = h * 0.17;
    button('RESUME', (W - bw) / 2, y + h * 0.34, bw, bh, () => setMode('play'));
    button(Sound.muted ? 'SOUND: OFF' : 'SOUND: ON', (W - bw) / 2, y + h * 0.56, bw * 0.48, bh, () => Sound.toggle(), { col: '#4b4f8a', dark: '#2b2d55', tc: '#fff', fs: 0.34 });
    button(Music.on ? 'MUSIC: ON' : 'MUSIC: OFF', (W - bw) / 2 + bw * 0.52, y + h * 0.56, bw * 0.48, bh, () => Music.toggle(), { col: '#4b4f8a', dark: '#2b2d55', tc: '#fff', fs: 0.34 });
    button('QUIT RUN', (W - bw) / 2, y + h * 0.78, bw, bh, () => { R.quit = true; finishRun(); setMode('over'); }, { col: '#ff5d73', dark: '#97283a', tc: '#fff' });
  }

  function statLines(x, y, w, h) {
    const lines = [[R.newBest ? 'Survived (NEW BEST!)' : 'Survived', fmtT(R.t)], ['Monsters smashed', R.kills], ['Level reached', R.level], ['Coins earned', '+' + (R.earned || 0)]];
    font(Math.min(h * 0.055, w * 0.05), 700);
    lines.forEach((l, i) => {
      const yy = y + i * h * 0.085;
      ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillText(l[0], x + w * 0.1, yy);
      ctx.textAlign = 'right'; ctx.fillStyle = i === 3 ? '#ffd25a' : (i === 0 && R.newBest ? '#7cf06b' : '#fff'); ctx.fillText(String(l[1]), x + w * 0.9, yy);
    });
  }
  function renderOver() {
    const canRev = !R.revived && !R.quit && ADS.canShow('revive'), canX2 = !R.doubled && R.earned > 0 && ADS.canShow('coins_x2');
    const extra = (canRev ? 1 : 0) + (canX2 ? 1 : 0);
    const w = Math.min(W * 0.9, 400), h = Math.min(H * 0.92, 440 + extra * 70), { x, y } = panel(w, h);
    const k = 440 / (440 + extra * 70);
    font(h * 0.09 * k, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ff5d73';
    ctx.fillText(R.bossDone ? 'RUN OVER' : 'YOU FELL', W / 2, y + h * 0.11 * k);
    statLines(x, y + h * 0.25 * k, w, h * k);
    const bw = w * 0.74, bh = h * 0.13 * k;
    let yy = y + h * 0.6 * k;
    if (canRev) { button('▶ SECOND CHANCE', (W - bw) / 2, yy, bw, bh, revive, { col: '#7cf06b', dark: '#2f8f3a', fs: 0.36 }); yy += bh * 1.3; }
    if (canX2) { button('▶ x2 COINS  (+' + R.earned + ')', (W - bw) / 2, yy, bw, bh, doubleCoins, { col: '#8a5aff', dark: '#4a2a9c', tc: '#fff', fs: 0.36 }); yy += bh * 1.3; }
    button('PLAY AGAIN', (W - bw) / 2, yy, bw, bh, retry); yy += bh * 1.3;
    button('UPGRADES & MENU', (W - bw) / 2, yy, bw, bh, () => setMode('shop'), { col: '#4b4f8a', dark: '#2b2d55', tc: '#fff', fs: 0.34 });
  }
  function renderWin() {
    const w = Math.min(W * 0.9, 420), h = Math.min(H * 0.8, 400), { x, y } = panel(w, h);
    font(h * 0.085, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffd25a';
    ctx.fillText('TITAN SMASHED!', W / 2, y + h * 0.13);
    font(h * 0.045, 700); ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText(meta.arena + 1 < ARENAS.length && meta.open < meta.arena + 2 ? 'New arena opens: ' + ARENAS[meta.arena + 1].name + '!' : '+100 bonus coins!', W / 2, y + h * 0.24);
    ctx.fillText('How long can you last?', W / 2, y + h * 0.3);
    font(h * 0.05, 700); ctx.fillStyle = '#fff';
    ctx.fillText('Time ' + fmtT(R.t) + '   ·   Kills ' + R.kills, W / 2, y + h * 0.4);
    const bw = w * 0.72, bh = h * 0.15;
    button('KEEP SMASHING', (W - bw) / 2, y + h * 0.52, bw, bh, () => setMode('play'));
    button('CASH OUT', (W - bw) / 2, y + h * 0.74, bw, bh, () => { R.quit = true; finishRun(); setMode('over'); }, { col: '#4b4f8a', dark: '#2b2d55', tc: '#fff' });
  }

  function renderMenu() {
    // demo flail swinging behind the title
    demo.t += 1 / 60;
    const t = demo.t;
    demo.x = Math.sin(t * 0.9) * 160; demo.y = Math.sin(t * 1.8) * 70;
    stepFlail(demo.flail, demo.x, demo.y, 130, 15, 1 / 60);
    const dP = { x: demo.x, y: demo.y, r: 15, inv: 0, face: Math.atan2(Math.cos(t * 1.8) * 126, Math.cos(t * 0.9) * 144), hp: 1, maxHp: 1, hurtT: 0 };
    if (frame3D({ look: lookOf(), theme: ARENAS[Math.min(meta.open - 1, meta.arena || 0)].th, w: W, h: H, dpr: DPR, Z, cam: { x: 0, y: 0, shake: 0 }, t, P: dP, flails: [demo.flail], ballR: 15, zap: false, enemies: [], pickups: [], bullets: [], parts: [], rings: [], sparks: null, playing: false })) { ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, W, H); } else {
    drawWorld(0, 0, 0);
    const save = R; if (!R) R = { t, up: {}, P: { x: demo.x, y: demo.y } };
    drawPlayer({ x: demo.x, y: demo.y, r: 15, inv: 0, face: Math.atan2(Math.cos(t * 1.8) * 126, Math.cos(t * 0.9) * 144), hp: 1, maxHp: 1, hurtT: 0 });
    const S0 = S; S = { ballR: 15 }; drawFlail(demo.flail, 1); S = S0;
    R = save; }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = 'rgba(13,11,30,0.35)'; ctx.fillRect(0, 0, W, H);
    const s = Math.min(W / 7, H / 7.5);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    font(s * 1.05, 900);
    ctx.fillStyle = '#a8631a'; ctx.fillText('FLAIL', W / 2 + 4, H * 0.17 + 5); ctx.fillText('NAUT', W / 2 + 4, H * 0.17 + s * 1.0 + 5);
    ctx.fillStyle = '#ffd25a'; ctx.fillText('FLAIL', W / 2, H * 0.17); ctx.fillStyle = '#3ff2d0'; ctx.fillText('NAUT', W / 2, H * 0.17 + s * 1.0);
    font(Math.max(13, s * 0.22), 700); ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText('Swing the ball. Smash the swarm. Beat the Titan.', W / 2, H * 0.17 + s * 1.75);
    if (mode === 'menu') {
      const bw = Math.min(W * 0.7, 320), bh = Math.min(H * 0.1, 70);
      { const ai = Math.min(meta.open - 1, meta.arena || 0), A = ARENAS[ai], ay = H * 0.62 - Math.max(38, bh * 0.7) * 1.35 - Math.max(44, bh * 0.75) - 8, ah = Math.max(44, bh * 0.75), aw = bw;
        rr((W - aw) / 2, ay, aw, ah, ah * 0.3); ctx.fillStyle = 'rgba(20,14,50,0.82)'; ctx.fill();
        font(ah * 0.34, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.fillText(A.name + (meta.beat[ai] ? '  ✓' : ''), W / 2, ay + ah * 0.36);
        font(ah * 0.22, 700); ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.fillText((ai + 1) + '/' + ARENAS.length + ' · ' + A.rule + (A.coin > 1 ? ' · coins x' + A.coin : ''), W / 2, ay + ah * 0.72);
        const ab = ah * 0.8;
        button('◀', (W - aw) / 2 - ab - 6, ay + (ah - ab) / 2, ab, ab, () => { meta.arena = Math.max(0, ai - 1); saveMeta(); }, { off: ai <= 0, fs: 0.5 });
        const locked = ai + 1 >= meta.open;
        button(locked && ai + 1 < ARENAS.length ? '🔒' : '▶', (W + aw) / 2 + 6, ay + (ah - ab) / 2, ab, ab, () => { if (ai + 1 < meta.open) { meta.arena = ai + 1; saveMeta(); } else if (ai + 1 < ARENAS.length) say('Beat the Titan here to open ' + ARENAS[ai + 1].name, '#fff'); }, { off: ai + 1 >= ARENAS.length, fs: locked ? 0.4 : 0.5 }); }
      button('PLAY', (W - bw) / 2, H * 0.62, bw, bh, startRun, { fs: 0.5 });
      const bw3 = Math.min(W * 0.9, 420), bx3 = (W - bw3) / 2, by3 = H * 0.62 + bh * 1.3, bh3 = bh * 0.85;
      button('UPGRADES', bx3, by3, bw3 * 0.42 - 4, bh3, () => setMode('shop'), { col: '#4b4f8a', dark: '#2b2d55', tc: '#fff', fs: 0.32 });
      button('HEROES', bx3 + bw3 * 0.42 + 4, by3, bw3 * 0.32 - 8, bh3, () => { colScroll = 0; setMode('collect'); }, { col: '#3ff2d0', dark: '#0e6b62', tc: '#06302b', fs: 0.34 });
      const nAch = Object.keys(meta.ach).length;
      const dr = dailyReady(); button((dr ? '! ' : '') + '🏆 ' + nAch + '/' + ACH.length, bx3 + bw3 * 0.74 + 4, by3, bw3 * 0.26 - 4,  bh3, () => { achScroll = 0; achNew = 0; awTab = dr || !achNew ? 0 : 1; setMode('awards'); }, { col: achNew || dr ? '#ffd25a' : '#4b4f8a', dark: achNew || dr ? '#a8631a' : '#2b2d55', tc: achNew || dr ? '#2a1a05' : '#fff', fs: 0.32 });
      font(Math.max(13, U * 2.6), 700); ctx.fillStyle = 'rgba(255,255,255,0.65)';
      { const d = dailyCheck(), gw = Math.min(W * 0.7, 320), gh = Math.max(38, bh * 0.7), gy = H * 0.62 - gh * 1.35;
        if (!d.claimed) button('🎁 DAILY GIFT  +' + d.amt, (W - gw) / 2, gy, gw, gh, claimDaily, { col: '#7cf06b', dark: '#2f8f3a', fs: 0.38 });
        else if (!d.doubled && ADS.canShow('daily_x2')) button('▶ DOUBLE TODAY\'S GIFT  +' + d.amt, (W - gw) / 2, gy, gw, gh, doubleDaily, { col: '#8a5aff', dark: '#4a2a9c', tc: '#fff', fs: 0.34 }); }
      ctx.fillStyle = '#ffd25a'; ctx.fillText('● ' + meta.coins + ' coins', W / 2, H * 0.62 + bh * 2.65 + Math.max(18, U * 3.8)); ctx.fillStyle = 'rgba(255,255,255,0.65)';
      if (meta.best > 0) ctx.fillText('Best: ' + fmtT(meta.best) + '   ·   Most kills: ' + meta.bestKills + (meta.wins ? '   ·   Titans: ' + meta.wins : ''), W / 2, H * 0.62 + bh * 2.65);
      const bs = Math.max(36, U * 7.5), pad = Math.max(10, U * 2);
      iconBtn('sound', W - pad - bs, pad, bs, () => Sound.toggle());
      if (A3D && window.Arena3D) { const gl = { auto: 'AUTO', low: 'LOW', med: 'MID', high: 'HIGH' }[window.Arena3D.gfx] || 'AUTO', gw = Math.max(130, U * 26); button('Graphics: ' + gl, W - pad - gw, H - pad - bs, gw, bs, () => { const Lq = ['auto', 'low', 'med', 'high']; window.Arena3D.setQ(Lq[(Lq.indexOf(window.Arena3D.gfx) + 1) % 4]); }, { col: '#4b4f8a', dark: '#2b2d55', tc: '#fff', fs: 0.36 }); }
    } else if (mode === 'awards') renderAwards(); else if (mode === 'collect') renderCollect(); else renderShop();
  }
  let colTab = 0, colScroll = 0, shopScroll = 0, awTab = 0;
  function colAct(it, isHero) {
    const own = isHero ? meta.heroes : meta.balls, st = own[it.id] || 0, sel = isHero ? meta.hero : meta.ball;
    if (!st) {
      if (it.price < 0) { if (unlockedFree(it)) { own[it.id] = 1; saveMeta(); Sound.level(); say(it.name + ' joined!', '#7cf06b'); } else say(lockTxt(it), '#fff'); return; }
      if (meta.coins < it.price) { Sound.deny(); return; }
      meta.coins -= it.price; own[it.id] = 1; if (isHero) meta.hero = it.id; else meta.ball = it.id; saveMeta(); Sound.level(); say(it.name + ' unlocked!', '#7cf06b'); checkAch(); return;
    }
    if (sel !== it.id) { if (isHero) meta.hero = it.id; else meta.ball = it.id; saveMeta(); Sound.pick(); return; }
    if (st >= 5) return;
    const c = starCost(it, st); if (meta.coins < c) { Sound.deny(); return; }
    meta.coins -= c; own[it.id] = st + 1; saveMeta(); Sound.pick(); say(it.name + ' ★' + (st + 1), '#ffd25a');
  }
  function tryHero(it) { ADS.rewarded('try_hero').then(ok => { if (!ok) return; meta.tryHero = it.id; saveMeta(); say('Next run: ' + it.name + '!', '#7cf06b'); }); }
  function renderCollect() {
    const isHero = colTab === 0, list = isHero ? HEROES : BALLS, own = isHero ? meta.heroes : meta.balls, sel = isHero ? meta.hero : meta.ball;
    const w = Math.min(W * 0.96, 540), rowH = Math.max(46, Math.min(H * 0.085, 60)), vis = Math.max(4, Math.floor((H * 0.9 - rowH * 3.1) / rowH)), h = rowH * (vis + 3.1), { x, y } = panel(w, h);
    const tw = Math.min(w * 0.3, 140), th = rowH * 0.7;
    button('HEROES', x + 14, y + 12, tw, th, () => { colTab = 0; colScroll = 0; }, { col: isHero ? '#3ff2d0' : '#4b4f8a', dark: isHero ? '#0e6b62' : '#2b2d55', tc: isHero ? '#06302b' : '#fff', fs: 0.4 });
    button('BALLS', x + 22 + tw, y + 12, tw, th, () => { colTab = 1; colScroll = 0; }, { col: !isHero ? '#ffd25a' : '#4b4f8a', dark: !isHero ? '#a8631a' : '#2b2d55', tc: !isHero ? '#2a1a05' : '#fff', fs: 0.4 });
    font(rowH * 0.34, 900); ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffd25a'; ctx.fillText('● ' + meta.coins, x + w - 16, y + 12 + th / 2);
    const maxS = Math.max(0, list.length - vis); colScroll = Math.max(0, Math.min(maxS, colScroll));
    for (let i = 0; i < vis && i + colScroll < list.length; i++) {
      const it = list[i + colScroll], st = own[it.id] || 0, yy = y + rowH * 1.25 + i * rowH, isSel = sel === it.id, cr = rowH * 0.32, cx = x + 16 + cr, cy = yy + rowH / 2;
      if (isSel) { rr(x + 6, yy + 2, w - 12, rowH - 4, 10); ctx.fillStyle = 'rgba(63,242,208,0.12)'; ctx.fill(); }
      const hex = (n) => '#' + n.toString(16).padStart(6, '0');
      ctx.globalAlpha = st || unlockedFree(it) ? 1 : 0.55;
      ctx.fillStyle = hex(isHero ? it.body : it.ball); ctx.beginPath(); ctx.arc(cx, cy, cr, 0, TAU); ctx.fill();
      if (isHero) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx + cr * 0.3, cy - cr * 0.15, cr * 0.26, 0, TAU); ctx.arc(cx - cr * 0.3, cy - cr * 0.15, cr * 0.26, 0, TAU); ctx.fill(); ctx.fillStyle = '#10213a'; ctx.beginPath(); ctx.arc(cx + cr * 0.34, cy - cr * 0.12, cr * 0.12, 0, TAU); ctx.arc(cx - cr * 0.26, cy - cr * 0.12, cr * 0.12, 0, TAU); ctx.fill(); if (it.acc) { ctx.fillStyle = hex(it.accCol || 0xffd25a); ctx.fillRect(cx - cr * 0.5, cy - cr * 1.15, cr, cr * 0.28); } }
      else { ctx.fillStyle = hex(it.spike); for (let k = 0; k < 8; k++) { const a = k / 8 * TAU; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * cr, cy + Math.sin(a) * cr, cr * 0.18, 0, TAU); ctx.fill(); } }
      ctx.globalAlpha = 1;
      ctx.textAlign = 'left'; font(rowH * 0.3, 800); ctx.fillStyle = '#fff'; ctx.fillText(it.name + (st ? '  ' + '★'.repeat(st) + '☆'.repeat(5 - st) : ''), cx + cr + 12, yy + rowH * 0.33);
      font(rowH * 0.22, 600); ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.fillText(bonusTxt(it, Math.max(1, st)) + (st && st < 5 && isSel ? '  →  ' + bonusTxt(it, st + 1).split(/[ %]/)[0] : ''), cx + cr + 12, yy + rowH * 0.7);
      const bw = Math.min(w * 0.27, 124), bh = rowH * 0.62, bx0 = x + w - bw - 12, by0 = yy + (rowH - bh) / 2;
      let label, opt = { fs: 0.36 };
      if (!st) {
        if (it.price < 0) { const ok = unlockedFree(it); label = ok ? 'CLAIM' : '🔒'; opt = ok ? { col: '#7cf06b', dark: '#2f8f3a', fs: 0.38 } : { col: '#4b4f8a', dark: '#2b2d55', tc: '#fff', fs: 0.38 }; }
        else { label = '● ' + it.price; opt.off = meta.coins < it.price; }
      } else if (!isSel) { label = 'USE'; opt = { col: '#3ff2d0', dark: '#0e6b62', tc: '#06302b', fs: 0.38 }; }
      else if (st >= 5) { label = 'MAX ★'; opt = { off: true, fs: 0.36 }; }
      else { label = '★ ● ' + starCost(it, st); opt.off = meta.coins < starCost(it, st); }
      button(label, bx0, by0, bw, bh, () => colAct(it, isHero), opt);
      if (isHero && !st && it.price > 0 && meta.tryHero !== it.id && ADS.canShow('try_hero')) button('▶ TRY', bx0 - bw * 0.62 - 6, by0, bw * 0.62, bh, () => tryHero(it), { col: '#8a5aff', dark: '#4a2a9c', tc: '#fff', fs: 0.34 });
      else if (isHero && meta.tryHero === it.id) { ctx.textAlign = 'right'; font(rowH * 0.22, 800); ctx.fillStyle = '#7cf06b'; ctx.fillText('next run!', bx0 - 8, cy); }
    }
    const bw = Math.min(w * 0.3, 140), bh = rowH * 0.75, by0 = y + h - bh - rowH * 0.25;
    button('▲', x + 14, by0, bh * 1.4, bh, () => { colScroll -= vis; }, { off: colScroll <= 0, col: '#4b4f8a', dark: '#2b2d55', tc: '#fff' });
    button('▼', x + 22 + bh * 1.4, by0, bh * 1.4, bh, () => { colScroll += vis; }, { off: colScroll >= maxS, col: '#4b4f8a', dark: '#2b2d55', tc: '#fff' });
    if (w >= 470) button('PLAY', x + w - bw * 2 - 22, by0, bw, bh, startRun);
    button('BACK', x + w - bw - 14, by0, bw, bh, () => setMode('menu'), { col: '#4b4f8a', dark: '#2b2d55', tc: '#fff' });
  }
  function renderAwards() {
    const w = Math.min(W * 0.94, 520), rowH = Math.max(34, Math.min(H * 0.07, 46)), vis = Math.max(5, Math.floor((H * 0.86 - rowH * 2.6) / rowH)), h = rowH * (vis + 2.6), { x, y } = panel(w, h);
    const tw = Math.min(w * 0.36, 170), th = rowH * 0.8;
    button('DAILY' + (dailyReady() ? ' •' : ''), x + 14, y + 10, tw, th, () => { awTab = 0; }, { col: awTab === 0 ? '#7cf06b' : '#4b4f8a', dark: awTab === 0 ? '#2f8f3a' : '#2b2d55', tc: awTab === 0 ? '#0a2a0a' : '#fff', fs: 0.4 });
    button('AWARDS ' + Object.keys(meta.ach).length + '/' + ACH.length, x + 22 + tw, y + 10, tw, th, () => { awTab = 1; }, { col: awTab === 1 ? '#ffd25a' : '#4b4f8a', dark: awTab === 1 ? '#a8631a' : '#2b2d55', tc: awTab === 1 ? '#2a1a05' : '#fff', fs: 0.36 });
    if (awTab === 0) {
      const D = dailyTasks();
      D.tasks.forEach((t, i) => {
        const yy = y + rowH * 1.5 + i * rowH * 1.25, txt = DT.find(q => q[0] === t.k)[1].replace('{n}', t.n);
        rr(x + 12, yy, w - 24, rowH * 1.1, 12); ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fill();
        ctx.textAlign = 'left'; font(rowH * 0.34, 800); ctx.fillStyle = t.got ? '#7cf06b' : '#fff'; ctx.fillText((t.got ? '✓ ' : '') + txt, x + 26, yy + rowH * 0.36);
        const pw = w * 0.45; rr(x + 26, yy + rowH * 0.66, pw, rowH * 0.2, rowH * 0.1); ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fill();
        rr(x + 26, yy + rowH * 0.66, Math.max(rowH * 0.2, pw * t.p / t.n), rowH * 0.2, rowH * 0.1); ctx.fillStyle = '#4fd8ff'; ctx.fill();
        font(rowH * 0.24, 700); ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillText(t.p + '/' + t.n, x + 34 + pw, yy + rowH * 0.77);
        const bw2 = Math.min(w * 0.26, 120), bh2 = rowH * 0.7, ready = !t.got && t.p >= t.n;
        button(t.got ? '✓' : ready ? 'CLAIM' : '● ' + taskReward(), x + w - bw2 - 24, yy + rowH * 0.2, bw2, bh2, () => claimTask(i), { off: !ready, col: '#7cf06b', dark: '#2f8f3a', fs: 0.38 });
      });
      const cy = y + rowH * 1.5 + 3 * rowH * 1.25 + rowH * 0.2, all = D.tasks.every(t => t.got);
      const cw = Math.min(w * 0.7, 300), chh = rowH * 0.85;
      button(D.chest ? 'Chest opened — see you tomorrow!' : '🎁 DAILY CHEST  ● ' + taskReward() * 4, (W - cw) / 2, Math.min(cy, y + h - rowH * 2.2), cw, chh, claimChest, { off: D.chest || !all, fs: 0.34 });
      const bw = Math.min(w * 0.3, 140), bh = rowH * 0.85;
      button('BACK', x + w - bw - 16, y + h - bh - rowH * 0.3, bw, bh, () => setMode('menu'), { col: '#4b4f8a', dark: '#2b2d55', tc: '#fff' });
      return;
    }
    const maxS = Math.max(0, ACH.length - vis); achScroll = Math.max(0, Math.min(maxS, achScroll));
    for (let i = 0; i < vis && i + achScroll < ACH.length; i++) {
      const a = ACH[i + achScroll], got = !!meta.ach[a[0]], yy = y + rowH * 1.4 + i * rowH;
      ctx.textAlign = 'left'; font(rowH * 0.36, 800); ctx.fillStyle = got ? '#7cf06b' : '#fff'; ctx.fillText((got ? '✓ ' : '• ') + a[1], x + 16, yy + rowH * 0.32);
      font(rowH * 0.27, 600); ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fillText(a[2], x + 34, yy + rowH * 0.72);
      ctx.textAlign = 'right'; font(rowH * 0.34, 800); ctx.fillStyle = got ? 'rgba(255,210,90,0.5)' : '#ffd25a'; ctx.fillText('● ' + a[4], x + w - 16, yy + rowH * 0.5);
    }
    const bw = Math.min(w * 0.3, 140), bh = rowH * 0.85, by0 = y + h - bh - rowH * 0.3;
    button('▲', x + 16, by0, bh * 1.4, bh, () => { achScroll -= vis; }, { off: achScroll <= 0, col: '#4b4f8a', dark: '#2b2d55', tc: '#fff' });
    button('▼', x + 24 + bh * 1.4, by0, bh * 1.4, bh, () => { achScroll += vis; }, { off: achScroll >= maxS, col: '#4b4f8a', dark: '#2b2d55', tc: '#fff' });
    button('BACK', x + w - bw - 16, by0, bw, bh, () => setMode('menu'), { col: '#4b4f8a', dark: '#2b2d55', tc: '#fff' });
  }

  function renderShop() {
    const w = Math.min(W * 0.92, 460), rowH = Math.max(46, Math.min(H * 0.085, 66)), visN = Math.max(4, Math.min(PERM.length + 1, Math.floor((H * 0.92) / rowH - 2.4))), h = rowH * visN + rowH * 2.4;
    const allRows = PERM.length + 1; shopScroll = Math.max(0, Math.min(allRows - visN, shopScroll));
    const { x, y } = panel(w, h);
    font(rowH * 0.42, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff';
    ctx.fillText('UPGRADES', W / 2 - w * 0.12, y + rowH * 0.6);
    ctx.fillStyle = '#ffd25a'; font(rowH * 0.36, 900); ctx.textAlign = 'right'; ctx.fillText('● ' + meta.coins, x + w - 18, y + rowH * 0.6);
    PERM.forEach((p, i0) => {
      const i = i0 - shopScroll; if (i < 0 || i >= visN) return;
      const yy = y + rowH * 1.2 + i * rowH, lv = meta.perm[p.id], maxed = lv >= p.max, cost = permCost(p, lv);
      ctx.textAlign = 'left'; font(rowH * 0.26, 800); ctx.fillStyle = '#fff'; ctx.fillText(p.name + '  ' + lv + '/' + p.max, x + 18, yy + rowH * 0.32);
      font(rowH * 0.2, 600); ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.fillText(p.desc, x + 18, yy + rowH * 0.64);
      const bw = Math.min(w * 0.3, 130), bh = rowH * 0.62;
      button(maxed ? 'MAX' : '● ' + cost, x + w - bw - 14, yy + (rowH - bh) / 2, bw, bh, () => {
        if (meta.coins >= cost && !maxed) { meta.coins -= cost; meta.perm[p.id]++; taskAdd('ups', 1); saveMeta(); Sound.pick(); checkAch(); }
      }, { off: maxed || meta.coins < cost, fs: 0.4 });
    });
    if (PERM.length - shopScroll < visN) { const yy = y + rowH * 1.2 + (PERM.length - shopScroll) * rowH, ok = ADS.canShow('shop_coins'), bw2 = Math.min(w * 0.3, 130), bh2 = rowH * 0.62;
      ctx.textAlign = 'left'; font(rowH * 0.26, 800); ctx.fillStyle = '#c9b3ff'; ctx.fillText('Free coins', x + 18, yy + rowH * 0.32);
      font(rowH * 0.2, 600); ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.fillText('Watch a short video: +' + shopGift(), x + 18, yy + rowH * 0.64);
      button(ok ? '▶ +' + shopGift() : cdTxt('shop_coins'), x + w - bw2 - 14, yy + (rowH - bh2) / 2, bw2, bh2, shopCoins, { off: !ok, col: '#8a5aff', dark: '#4a2a9c', tc: '#fff', fs: 0.36 }); }
    const bw = Math.min(w * 0.34, 170), bh = rowH * 0.75;
    if (allRows > visN) {
      button('▲', x + 14, y + h - bh - rowH * 0.3, bh * 1.2, bh, () => { shopScroll -= visN - 1; }, { off: shopScroll <= 0, col: '#4b4f8a', dark: '#2b2d55', tc: '#fff' });
      button('▼', x + 20 + bh * 1.2, y + h - bh - rowH * 0.3, bh * 1.2, bh, () => { shopScroll += visN - 1; }, { off: shopScroll >= allRows - visN, col: '#4b4f8a', dark: '#2b2d55', tc: '#fff' });
    }
    if (w >= 440 || allRows <= visN) button('PLAY', x + w - bw * 2 - 20, y + h - bh - rowH * 0.3, bw, bh, startRun);
    button('BACK', x + w - bw - 14, y + h - bh - rowH * 0.3, bw, bh, () => setMode('menu'), { col: '#4b4f8a', dark: '#2b2d55', tc: '#fff' });
  }

  // ---------- Loop ----------
  function frame(now) {
    let dt = (now - tPrev) / 1000; tPrev = now;
    if (dt > 0.1) dt = 0.1;
    if (mode === 'play' && R) update(dt);
    else if ((mode === 'win' || mode === 'over') && R) { for (let i = parts.act.length - 1; i >= 0; i--) { const p = parts.act[i]; p.life -= dt; if (p.life <= 0) parts.kill(i); else { p.x += p.vx * dt; p.y += p.vy * dt; } } }
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame((t) => { tPrev = t; frame(t); Platform.loadingStop(); });

  // test hooks (harmless in production)
  window.__ff = { Music, dailyTasks, claimTask, claimChest, taskAdd, HEROES, BALLS, colAct, tryHero, stats: () => S, get runHero() { return runHero; }, ARENAS, ACH, checkAch, get ARN() { return ARN; }, get mode() { return mode; }, get R() { return R; }, get choices() { return choices; }, enemies, start: startRun, choose, meta, setMode, revive, doubleCoins, rerollChoices, claimDaily, doubleDaily, shopCoins, hurt: (d) => hurtPlayer(d), openLevelUp: () => { R.pending = 1; openLevelUp(); } };
})();
