/* Shared Ads module (rewarded + interstitial) — one file for all games.
   API:  Ads.rewarded(placement) -> Promise<boolean>   (true = reward granted)
         Ads.interstitial(placement) -> Promise<void>
         Ads.canShow(placement) -> boolean, Ads.cooldownLeft(placement) -> seconds
         Ads.onPause = fn, Ads.onResume = fn   (game pauses gameplay + sound)
   Providers: crazygames (SDK v3), gamedistribution, adsgram (Telegram), admob (Capacitor), test (GitHub Pages / localhost), none.
   Switch a provider on with one setting in ADS_CONFIG below. */
(function () {
  'use strict';
  const ADS_CONFIG = {
    provider: 'auto',            // 'auto' | 'crazygames' | 'gamedistribution' | 'adsgram' | 'admob' | 'test' | 'none'
    adsgramBlockId: '',          // Telegram: AdsGram blockId (fill in when the bot exists)
    gdGameId: '',                // GameDistribution game id
    admobRewardedId: '', admobInterstitialId: '',
    noAdsFirstSec: 90,           // no interstitials in the first minutes of a session
    interstitialGapSec: 180,     // at most once per ~3 minutes, only between levels
    testSeconds: 3,
    placements: {}               // per game: { name: { on: true, cooldownSec: 0, dailyLimit: 0 } }
  };
  const host = location.hostname;
  function pickProvider() {
    if (ADS_CONFIG.provider !== 'auto') return ADS_CONFIG.provider;
    if (/crazygames/.test(host)) return 'crazygames';
    if (window.Telegram && window.Telegram.WebApp && ADS_CONFIG.adsgramBlockId) return 'adsgram';
    if (/gamedistribution|gdgames|html5\.gamedistribution/.test(host) && ADS_CONFIG.gdGameId) return 'gamedistribution';
    if (window.Capacitor && ADS_CONFIG.admobRewardedId) return 'admob';
    if (/github\.io$|^localhost$|^127\.0\.0\.1$|^$/.test(host) || location.protocol === 'file:') return 'test';
    return 'none';
  }
  const startedAt = Date.now();
  let lastInter = 0, busy = false;
  const KEY = 'ads_state_' + (document.title || 'game').toLowerCase().replace(/[^a-z0-9]/g, '');
  let st = {}; try { st = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) {}
  const saveSt = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
  const today = () => new Date().toISOString().slice(0, 10);

  function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }

  // ---- adapters: each returns Promise<boolean> (rewarded: watched to the end) ----
  const adapters = {
    none: { rewarded: () => Promise.resolve(false), interstitial: () => Promise.resolve() },
    test: {
      show(kind) {
        return new Promise((res) => {
          const d = document.createElement('div');
          d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'test ad');
          d.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(10,20,40,.88);display:flex;flex-direction:column;align-items:center;justify-content:center;font:900 28px system-ui,sans-serif;color:#fff;text-align:center';
          const t = document.createElement('div'); d.appendChild(t);
          const sub = document.createElement('div'); sub.style.cssText = 'font:600 15px system-ui,sans-serif;opacity:.7;margin-top:10px';
          sub.textContent = kind === 'rewarded' ? 'Test mode — the real ad will play here' : 'Test break between levels'; d.appendChild(sub);
          document.body.appendChild(d);
          let n = ADS_CONFIG.testSeconds;
          const tick = () => { t.textContent = 'Ad (test) ' + n + '…'; if (n-- <= 0) { clearInterval(iv); d.remove(); res(true); } };
          tick(); const iv = setInterval(tick, 1000);
        });
      },
      rewarded() { return this.show('rewarded'); },
      interstitial() { return this.show('interstitial').then(() => {}); }
    },
    crazygames: {
      sdk() { return window.CrazyGames && window.CrazyGames.SDK; },
      req(type) {
        return new Promise((res) => {
          const sdk = this.sdk(); if (!sdk) { res(false); return; }
          let done = false; const fin = (ok) => { if (done) return; done = true; clearTimeout(to); res(ok); };
          const to = setTimeout(() => fin(false), 8000);
          try {
            sdk.ad.requestAd(type, {
              adStarted: () => { clearTimeout(to); Ads.onPause && Ads.onPause(); },
              adFinished: () => fin(true), adError: () => fin(false)
            });
          } catch (e) { fin(false); }
        });
      },
      rewarded() { return this.req('rewarded'); },
      interstitial() { return this.req('midgame').then(() => {}); }
    },
    gamedistribution: {
      ready: null,
      init() {
        if (this.ready) return this.ready;
        window.GD_OPTIONS = { gameId: ADS_CONFIG.gdGameId, onEvent: (e) => { if (e.name === 'SDK_GAME_PAUSE') Ads.onPause && Ads.onPause(); } };
        this.ready = loadScript('https://html5.api.gamedistribution.com/main.min.js').catch(() => {});
        return this.ready;
      },
      async rewarded() { try { await this.init(); await window.gdsdk.preloadAd('rewarded'); await window.gdsdk.showAd('rewarded'); return true; } catch (e) { return false; } },
      async interstitial() { try { await this.init(); await window.gdsdk.showAd(); } catch (e) {} }
    },
    adsgram: {
      ctl: null,
      async get() {
        if (this.ctl) return this.ctl;
        if (!window.Adsgram) await loadScript('https://sad.adsgram.ai/js/sad.min.js');
        this.ctl = window.Adsgram.init({ blockId: ADS_CONFIG.adsgramBlockId });
        return this.ctl;
      },
      async rewarded() { try { const c = await this.get(); const r = await c.show(); return !!(r && r.done); } catch (e) { return false; } },
      async interstitial() { /* AdsGram interstitial needs its own block; skipped by default */ }
    },
    admob: {
      plugin() { return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AdMob; },
      async rewarded() {
        const p = this.plugin(); if (!p) return false;
        try { await p.prepareRewardVideoAd({ adId: ADS_CONFIG.admobRewardedId }); const r = await p.showRewardVideoAd(); return !!r; } catch (e) { return false; }
      },
      async interstitial() { const p = this.plugin(); if (!p) return; try { await p.prepareInterstitial({ adId: ADS_CONFIG.admobInterstitialId }); await p.showInterstitial(); } catch (e) {} }
    }
  };

  function pl(name) { return ADS_CONFIG.placements[name] || { on: true, cooldownSec: 0, dailyLimit: 0 }; }
  const Ads = {
    config: ADS_CONFIG,
    provider: null,
    onPause: null, onResume: null, onMessage: null,
    configure(cfg) { Object.assign(ADS_CONFIG, cfg || {}); if (cfg && cfg.placements) ADS_CONFIG.placements = cfg.placements; this.provider = pickProvider(); },
    available() { return this.provider !== 'none'; },
    cooldownLeft(name) { const p = pl(name), last = (st.last || {})[name] || 0; return Math.max(0, Math.ceil((last + (p.cooldownSec || 0) * 1000 - Date.now()) / 1000)); },
    usedToday(name) { const d = st.day === today() ? (st.count || {}) : {}; return d[name] || 0; },
    canShow(name) {
      const p = pl(name); if (!p.on || !this.available() || busy) return false;
      if (this.cooldownLeft(name) > 0) return false;
      if (p.dailyLimit && this.usedToday(name) >= p.dailyLimit) return false;
      return true;
    },
    async rewarded(name) {
      if (!this.canShow(name)) return false;
      busy = true; this.onPause && this.onPause();
      let ok = false;
      try { ok = await adapters[this.provider].rewarded(); } catch (e) { ok = false; }
      busy = false; this.onResume && this.onResume();
      if (ok) {
        st.last = st.last || {}; st.last[name] = Date.now();
        if (st.day !== today()) { st.day = today(); st.count = {}; }
        st.count[name] = (st.count[name] || 0) + 1; saveSt();
        lastInter = Date.now(); // never stack an interstitial right after a rewarded ad
      } else this.onMessage && this.onMessage('No video right now — try again later!');
      return ok;
    },
    async interstitial(name) {
      const p = pl(name || 'between_levels'); if (!p.on || !this.available() || busy) return;
      const now = Date.now();
      if (now - startedAt < ADS_CONFIG.noAdsFirstSec * 1000) return;
      if (now - lastInter < ADS_CONFIG.interstitialGapSec * 1000) return;
      lastInter = now; busy = true; this.onPause && this.onPause();
      try { await adapters[this.provider].interstitial(); } catch (e) {}
      busy = false; this.onResume && this.onResume();
    },
    get busy() { return busy; }
  };
  Ads.provider = pickProvider();
  window.Ads = Ads;
})();
