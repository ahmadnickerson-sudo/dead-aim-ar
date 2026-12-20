// Sound engine: synthesized tactical SFX with robust mobile/iOS unlock + HTML5 <audio> fallback
(function () {
  const MUTE_KEY = "deadaim_mute";

  // ---------- tiny PCM WAV encoder (16-bit mono) ----------
  function encodeWav(samples, sampleRate) {
    const n = samples.length;
    const buf = new ArrayBuffer(44 + n * 2);
    const v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVE");
    str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, "data"); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    let bin = "";
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 0x2000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x2000));
    return "data:audio/wav;base64," + btoa(bin);
  }

  const SR = 22050;

  // Offline renderers for the HTML5 fallback clips (used only if Web Audio is not running)
  function renderGun(kind) {
    const dur = kind === "shotgun" ? 0.62 : kind === "explosion" ? 1.1 : kind === "rifle" ? 0.14 : 0.18;
    const n = Math.floor(SR * dur);
    const out = new Float32Array(n);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const noise = Math.random() * 2 - 1;
      let s = 0;
      if (kind === "pistol") {
        s += noise * 0.7 * Math.exp(-t * 38);
        s += Math.sin(2 * Math.PI * (220 - 1600 * t) * t) * 0.6 * Math.exp(-t * 45);
      } else if (kind === "rifle") {
        s += noise * 0.65 * Math.exp(-t * 48);
        s += Math.sin(2 * Math.PI * (190 - 1900 * t) * t) * 0.5 * Math.exp(-t * 55);
      } else if (kind === "shotgun") {
        lp += (noise - lp) * Math.max(0.05, 0.5 - t * 0.9);
        s += lp * 2.2 * Math.exp(-t * 9);
        s += Math.sin(2 * Math.PI * (140 - 400 * t) * t) * 0.8 * Math.exp(-t * 14);
        if (t > 0.28 && t < 0.34) s += noise * 0.2 * Math.exp(-(t - 0.28) * 60);
        if (t > 0.41 && t < 0.47) s += noise * 0.25 * Math.exp(-(t - 0.41) * 60);
      } else if (kind === "explosion") {
        lp += (noise - lp) * Math.max(0.02, 0.25 - t * 0.2);
        s += lp * 2.6 * Math.exp(-t * 3.6);
        s += Math.sin(2 * Math.PI * (95 - 60 * t) * t) * 0.9 * Math.exp(-t * 6);
      }
      out[i] = Math.tanh(s * 1.3) * 0.9;
    }
    return out;
  }

  function renderClicks(times, freqs, dur) {
    const n = Math.floor(SR * dur);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      let s = 0;
      times.forEach((st, k) => {
        if (t >= st) {
          const dt = t - st;
          s += (Math.random() * 2 - 1) * 0.5 * Math.exp(-dt * 90) * Math.sin(2 * Math.PI * freqs[k] * dt) ;
          s += Math.sin(2 * Math.PI * freqs[k] * dt) * 0.25 * Math.exp(-dt * 70);
        }
      });
      out[i] = Math.tanh(s * 1.4) * 0.8;
    }
    return out;
  }

  function renderTone(f0, f1, dur, type) {
    const n = Math.floor(SR * dur);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const f = f0 + (f1 - f0) * (t / dur);
      out[i] = Math.sin(2 * Math.PI * f * t) * (type === "hit" ? 0.45 : 0.7) * Math.exp(-t * (6 / dur));
    }
    return out;
  }

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.noiseBuffer = null;
      this.muted = localStorage.getItem(MUTE_KEY) === "1";
      this.silentEl = null;
      this.htmlUnlocked = false;
      this.fallback = {};
      this.fallbackPools = {};
      this.stats = { webPlays: 0, fallbackPlays: 0, unlocks: 0 };
      this._setPlaybackSession();
      this._buildFallbackClips();
    }

    _setPlaybackSession() {
      // iOS 17+: "playback" session ignores the hardware silent switch
      try {
        if (navigator.audioSession) navigator.audioSession.type = "playback";
      } catch (_) {}
    }

    _buildFallbackClips() {
      try {
        this.fallback = {
          pistol: encodeWav(renderGun("pistol"), SR),
          rifle: encodeWav(renderGun("rifle"), SR),
          shotgun: encodeWav(renderGun("shotgun"), SR),
          explosion: encodeWav(renderGun("explosion"), SR),
          reload: encodeWav(renderClicks([0, 0.28, 0.55], [820, 1180, 1650], 0.7), SR),
          hitmarker: encodeWav(renderTone(2100, 1400, 0.06, "hit"), SR),
          click: encodeWav(renderClicks([0], [1800], 0.09), SR),
          silent: encodeWav(new Float32Array(Math.floor(SR * 0.05)), SR),
        };
      } catch (_) {}
    }

    _ensureSilentEl() {
      if (this.silentEl || !this.fallback.silent) return;
      const a = document.createElement("audio");
      a.setAttribute("playsinline", "");
      a.setAttribute("webkit-playsinline", "");
      a.preload = "auto";
      a.src = this.fallback.silent;
      a.style.display = "none";
      document.body.appendChild(a);
      this.silentEl = a;
    }

    _playSilentHtml() {
      this._ensureSilentEl();
      if (!this.silentEl || this.htmlUnlocked) return;
      try {
        this.silentEl.currentTime = 0;
        const p = this.silentEl.play();
        if (p && p.then) p.then(() => { this.htmlUnlocked = true; }).catch(() => {});
        else this.htmlUnlocked = true;
      } catch (_) {}
    }

    unlock() {
      this.stats.unlocks++;
      this._setPlaybackSession();
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          try {
            this.ctx = new AudioCtx();
          } catch (_) {
            this.ctx = null;
          }
          if (this.ctx) {
            this._buildNoiseBuffer();
            this._buildMaster();
          }
        }
      }
      if (this.ctx) {
        // Covers both "suspended" and iOS "interrupted" (camera start, tab switch, calls)
        if (this.ctx.state !== "running") {
          try { this.ctx.resume().catch(() => {}); } catch (_) {}
        }
        // Classic iOS unlock: play a 1-sample silent buffer inside the gesture
        try {
          const b = this.ctx.createBuffer(1, 1, 22050);
          const s = this.ctx.createBufferSource();
          s.buffer = b;
          s.connect(this.ctx.destination);
          s.start(0);
        } catch (_) {}
      }
      // HTML media playback inside the gesture switches iOS to the playback audio session
      this._playSilentHtml();
    }

    _buildMaster() {
      const ctx = this.ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 5;
      comp.attack.value = 0.002;
      comp.release.value = 0.18;
      const gain = ctx.createGain();
      gain.gain.value = 1.35;
      gain.connect(comp).connect(ctx.destination);
      this.master = gain;
      this.compressor = comp;
    }

    _out() {
      return this.master || this.ctx.destination;
    }

    toggleMute() {
      this.muted = !this.muted;
      localStorage.setItem(MUTE_KEY, this.muted ? "1" : "0");
      if (!this.muted) {
        this.unlock();
        this._dispatch("click", () => this._synthClick());
      }
      return this.muted;
    }

    isMuted() {
      return this.muted;
    }

    getDebugState() {
      return {
        ctxState: this.ctx ? this.ctx.state : "none",
        muted: this.muted,
        htmlUnlocked: this.htmlUnlocked,
        fallbackClips: Object.keys(this.fallback).length,
        audioSession: navigator.audioSession ? navigator.audioSession.type : "unsupported",
        stats: { ...this.stats },
      };
    }

    _buildNoiseBuffer() {
      const sr = this.ctx.sampleRate;
      const len = sr * 1.5;
      const buf = this.ctx.createBuffer(1, len, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
    }

    // Decide Web Audio vs HTML5 fallback. Returns true if Web Audio synthesis should run.
    _ready(fallbackKey) {
      if (this.muted) return false;
      this.unlock();
      if (this.ctx && this.noiseBuffer && this.ctx.state === "running") {
        this.stats.webPlays++;
        return true;
      }
      if (fallbackKey) this._playFallback(fallbackKey);
      return false;
    }

    _dispatch(fallbackKey, synth) {
      if (!this._ready(fallbackKey)) return;
      try {
        synth();
      } catch (_) {
        if (fallbackKey) this._playFallback(fallbackKey);
      }
    }

    _playFallback(key) {
      const uri = this.fallback[key];
      if (!uri || this.muted) return;
      try {
        const pool = this.fallbackPools[key] || (this.fallbackPools[key] = []);
        let a = pool.find((el) => el.paused || el.ended);
        if (!a) {
          if (pool.length >= 4) a = pool[0];
          else {
            a = new Audio(uri);
            a.setAttribute("playsinline", "");
            a.preload = "auto";
            pool.push(a);
          }
        }
        a.currentTime = 0;
        a.volume = 1;
        const p = a.play();
        if (p && p.catch) p.catch(() => {});
        this.stats.fallbackPlays++;
      } catch (_) {}
    }

    playPistol() {
      this._dispatch("pistol", () => {
        const ctx = this.ctx;
        const now = ctx.currentTime;
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(1600, now);
        bp.Q.value = 0.8;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.65, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        src.connect(bp).connect(g).connect(this._out());
        src.start(now);
        src.stop(now + 0.16);

        const osc = ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(55, now + 0.08);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.55, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        osc.connect(og).connect(this._out());
        osc.start(now);
        osc.stop(now + 0.1);

        const snap = ctx.createOscillator();
        snap.type = "square";
        snap.frequency.setValueAtTime(2800, now + 0.03);
        snap.frequency.exponentialRampToValueAtTime(900, now + 0.07);
        const sg = ctx.createGain();
        sg.gain.setValueAtTime(0.08, now + 0.03);
        sg.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
        snap.connect(sg).connect(this._out());
        snap.start(now + 0.03);
        snap.stop(now + 0.08);
      });
    }

    playRifle() {
      this._dispatch("rifle", () => {
        const ctx = this.ctx;
        const now = ctx.currentTime;
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.setValueAtTime(750, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.55, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        src.connect(hp).connect(g).connect(this._out());
        src.start(now);
        src.stop(now + 0.12);

        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(190, now);
        osc.frequency.exponentialRampToValueAtTime(48, now + 0.065);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.45, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
        osc.connect(og).connect(this._out());
        osc.start(now);
        osc.stop(now + 0.08);
      });
    }

    playShotgun() {
      this._dispatch("shotgun", () => {
        const ctx = this.ctx;
        const now = ctx.currentTime;
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.setValueAtTime(2400, now);
        lp.frequency.exponentialRampToValueAtTime(320, now + 0.34);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.95, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        src.connect(lp).connect(g).connect(this._out());
        src.start(now);
        src.stop(now + 0.4);

        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(32, now + 0.22);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.8, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
        osc.connect(og).connect(this._out());
        osc.start(now);
        osc.stop(now + 0.26);

        this._clickAt(now + 0.28, 950, 0.06, 0.18);
        this._clickAt(now + 0.41, 1300, 0.06, 0.22);
      });
    }

    playGrenadeThrow() {
      this._dispatch("click", () => {
        const ctx = this.ctx;
        const now = ctx.currentTime;
        this._clickAt(now, 3200, 0.04, 0.16);
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(400, now + 0.05);
        bp.frequency.exponentialRampToValueAtTime(1400, now + 0.22);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, now + 0.05);
        g.gain.linearRampToValueAtTime(0.22, now + 0.14);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        src.connect(bp).connect(g).connect(this._out());
        src.start(now + 0.05);
        src.stop(now + 0.3);
      });
    }

    playExplosion() {
      this._dispatch("explosion", () => {
        const ctx = this.ctx;
        const now = ctx.currentTime;
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.setValueAtTime(900, now);
        lp.frequency.exponentialRampToValueAtTime(110, now + 0.9);
        const g = ctx.createGain();
        g.gain.setValueAtTime(1.0, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
        src.connect(lp).connect(g).connect(this._out());
        src.start(now);
        src.stop(now + 1.1);

        const sub = ctx.createOscillator();
        sub.type = "sine";
        sub.frequency.setValueAtTime(95, now);
        sub.frequency.exponentialRampToValueAtTime(22, now + 0.55);
        const sg = ctx.createGain();
        sg.gain.setValueAtTime(0.9, now);
        sg.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
        sub.connect(sg).connect(this._out());
        sub.start(now);
        sub.stop(now + 0.62);
      });
    }

    playReload() {
      this._dispatch("reload", () => {
        const now = this.ctx.currentTime;
        this._clickAt(now, 820, 0.04, 0.2);
        this._clickAt(now + 0.28, 1180, 0.05, 0.22);
        this._clickAt(now + 0.55, 1650, 0.06, 0.25);
      });
    }

    playDryFire() {
      this._dispatch("click", () => this._clickAt(this.ctx.currentTime, 2400, 0.025, 0.16));
    }

    _synthClick() {
      const now = this.ctx.currentTime;
      this._clickAt(now, 1800, 0.05, 0.3);
      const osc = this.ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(1320, now + 0.05);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.2, now + 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(g).connect(this._out());
      osc.start(now + 0.05);
      osc.stop(now + 0.17);
    }

    playHitmarker() {
      this._dispatch("hitmarker", () => {
        const ctx = this.ctx;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(2100, now);
        osc.frequency.exponentialRampToValueAtTime(1400, now + 0.05);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.28, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
        osc.connect(g).connect(this._out());
        osc.start(now);
        osc.stop(now + 0.06);
      });
    }

    playKillConfirm() {
      this._dispatch("hitmarker", () => {
        const ctx = this.ctx;
        const now = ctx.currentTime;
        [880, 1320].forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          osc.type = "sine";
          osc.frequency.setValueAtTime(freq, now + idx * 0.06);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.22, now + idx * 0.06);
          g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.06 + 0.16);
          osc.connect(g).connect(this._out());
          osc.start(now + idx * 0.06);
          osc.stop(now + idx * 0.06 + 0.18);
        });
      });
    }

    playDamageTaken() {
      this._dispatch(null, () => {
        const ctx = this.ctx;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(130, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.16);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.55, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.connect(g).connect(this._out());
        osc.start(now);
        osc.stop(now + 0.2);
      });
    }

    playVictory() {
      this._dispatch(null, () => {
        const ctx = this.ctx;
        const now = ctx.currentTime;
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(freq, now + i * 0.11);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.2, now + i * 0.11);
          g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.42);
          osc.connect(g).connect(this._out());
          osc.start(now + i * 0.11);
          osc.stop(now + i * 0.11 + 0.45);
        });
      });
    }

    playDefeat() {
      this._dispatch(null, () => {
        const ctx = this.ctx;
        const now = ctx.currentTime;
        [392, 349.23, 311.13, 261.63].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          osc.type = "sawtooth";
          osc.frequency.setValueAtTime(freq, now + i * 0.14);
          const lp = ctx.createBiquadFilter();
          lp.type = "lowpass";
          lp.frequency.value = 900;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.14, now + i * 0.14);
          g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.36);
          osc.connect(lp).connect(g).connect(this._out());
          osc.start(now + i * 0.14);
          osc.stop(now + i * 0.14 + 0.4);
        });
      });
    }

    _clickAt(t, freq, dur, vol) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(freq, t);
      bp.Q.value = 4.0;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(bp).connect(g).connect(this._out());
      src.start(t);
      src.stop(t + dur + 0.01);
    }
  }

  window.SoundEngine = new SoundEngine();
})();
