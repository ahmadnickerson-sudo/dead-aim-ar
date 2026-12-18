// Web Audio API synthesized realistic tactical sound effects (iOS Safari compatible)
(function () {
  const MUTE_KEY = "deadaim_mute";

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.noiseBuffer = null;
      this.muted = localStorage.getItem(MUTE_KEY) === "1";
    }

    unlock() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this._buildNoiseBuffer();
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
    }

    toggleMute() {
      this.muted = !this.muted;
      localStorage.setItem(MUTE_KEY, this.muted ? "1" : "0");
      return this.muted;
    }

    isMuted() {
      return this.muted;
    }

    _buildNoiseBuffer() {
      const sr = this.ctx.sampleRate;
      const len = sr * 1.5;
      const buf = this.ctx.createBuffer(1, len, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }

    _ready() {
      if (this.muted) return false;
      this.unlock();
      return Boolean(this.ctx && this.noiseBuffer);
    }

    playPistol() {
      if (!this._ready()) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;

      // Sharp supersonic 9mm crack
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(1600, now);
      bp.Q.value = 0.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.65, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      src.connect(bp).connect(g).connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.16);

      // Punchy low-mid thump
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(55, now + 0.08);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.55, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(og).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);

      // Metallic slide snap
      const snap = ctx.createOscillator();
      snap.type = "square";
      snap.frequency.setValueAtTime(2800, now + 0.03);
      snap.frequency.exponentialRampToValueAtTime(900, now + 0.07);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.08, now + 0.03);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      snap.connect(sg).connect(ctx.destination);
      snap.start(now + 0.03);
      snap.stop(now + 0.08);
    }

    playRifle() {
      if (!this._ready()) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;

      // High-velocity 5.56 crack
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.setValueAtTime(750, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.55, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      src.connect(hp).connect(g).connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.12);

      // Tight mechanical punch
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.065);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.45, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.connect(og).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    }

    playShotgun() {
      if (!this._ready()) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;

      // Heavy wide 12-gauge blast
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(2400, now);
      lp.frequency.exponentialRampToValueAtTime(320, now + 0.34);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.95, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      src.connect(lp).connect(g).connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.4);

      // Deep sub-bass boom
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(32, now + 0.22);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.8, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.connect(og).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.26);

      // Pump action chk-chk
      this._clickAt(now + 0.28, 950, 0.06, 0.18);
      this._clickAt(now + 0.41, 1300, 0.06, 0.22);
    }

    playGrenadeThrow() {
      if (!this._ready()) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      // Pin pull metallic clink
      this._clickAt(now, 3200, 0.04, 0.16);
      // Throw whoosh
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
      src.connect(bp).connect(g).connect(ctx.destination);
      src.start(now + 0.05);
      src.stop(now + 0.3);
    }

    playExplosion() {
      if (!this._ready()) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;

      // Concussive shockwave boom
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(900, now);
      lp.frequency.exponentialRampToValueAtTime(110, now + 0.9);
      const g = ctx.createGain();
      g.gain.setValueAtTime(1.0, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
      src.connect(lp).connect(g).connect(ctx.destination);
      src.start(now);
      src.stop(now + 1.1);

      const sub = ctx.createOscillator();
      sub.type = "sine";
      sub.frequency.setValueAtTime(95, now);
      sub.frequency.exponentialRampToValueAtTime(22, now + 0.55);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.9, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
      sub.connect(sg).connect(ctx.destination);
      sub.start(now);
      sub.stop(now + 0.62);
    }

    playReload() {
      if (!this._ready()) return;
      const now = this.ctx.currentTime;
      this._clickAt(now, 820, 0.04, 0.2);
      this._clickAt(now + 0.28, 1180, 0.05, 0.22);
      this._clickAt(now + 0.55, 1650, 0.06, 0.25);
    }

    playDryFire() {
      if (!this._ready()) return;
      this._clickAt(this.ctx.currentTime, 2400, 0.025, 0.16);
    }

    playHitmarker() {
      if (!this._ready()) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(2100, now);
      osc.frequency.exponentialRampToValueAtTime(1400, now + 0.05);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.06);
    }

    playKillConfirm() {
      if (!this._ready()) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      [880, 1320].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.06);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.22, now + idx * 0.06);
        g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.06 + 0.16);
        osc.connect(g).connect(ctx.destination);
        osc.start(now + idx * 0.06);
        osc.stop(now + idx * 0.06 + 0.18);
      });
    }

    playDamageTaken() {
      if (!this._ready()) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(130, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.16);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.55, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.2);
    }

    playVictory() {
      if (!this._ready()) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now + i * 0.11);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.2, now + i * 0.11);
        g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.42);
        osc.connect(g).connect(ctx.destination);
        osc.start(now + i * 0.11);
        osc.stop(now + i * 0.11 + 0.45);
      });
    }

    playDefeat() {
      if (!this._ready()) return;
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
        osc.connect(lp).connect(g).connect(ctx.destination);
        osc.start(now + i * 0.14);
        osc.stop(now + i * 0.14 + 0.4);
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
      src.connect(bp).connect(g).connect(ctx.destination);
      src.start(t);
      src.stop(t + dur + 0.01);
    }
  }

  window.SoundEngine = new SoundEngine();
})();
