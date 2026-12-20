// AR Camera, Atmospheric CQB Shoot-House Arena, COCO-SSD Person Detection, Torso Color Classifier & Tactical Targets
(function () {
  const SHIRT_COLORS = {
    red: { label: "Red", hex: "#ef4444" },
    blue: { label: "Blue", hex: "#3b82f6" },
    green: { label: "Green", hex: "#22c55e" },
    yellow: { label: "Yellow", hex: "#eab308" },
    black: { label: "Black", hex: "#1f2937" },
    white: { label: "White", hex: "#f8fafc" },
  };

  const COVER_CLASSES = new Set(["chair", "couch", "dining table", "bed", "tv", "potted plant", "bench", "refrigerator", "suitcase", "laptop", "microwave", "oven", "sink", "toilet"]);


  function classifyRgbToShirtColor(r, g, b) {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    const d = max - min;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

    if (l < 0.24 && s < 0.35) return "black";
    if (l > 0.72 && s < 0.25) return "white";
    if (s < 0.18) return l < 0.5 ? "black" : "white";

    let h = 0;
    if (d !== 0) {
      if (max === rn) h = ((gn - bn) / d) % 6;
      else if (max === gn) h = (bn - rn) / d + 2;
      else h = (rn - gn) / d + 4;
      h = Math.round(h * 60);
      if (h < 0) h += 360;
    }

    if (h < 22 || h >= 335) return "red";
    if (h >= 22 && h < 72) return "yellow";
    if (h >= 72 && h < 170) return "green";
    if (h >= 170 && h < 275) return "blue";
    return "red";
  }

  function loadScript(src, timeoutMs = 12000) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        if (existing.dataset.loaded === "1") return resolve();
        existing.addEventListener("load", () => resolve());
        existing.addEventListener("error", () => reject(new Error("Script failed")));
        return;
      }
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      const timer = setTimeout(() => reject(new Error("Script timeout")), timeoutMs);
      s.onload = () => {
        clearTimeout(timer);
        s.dataset.loaded = "1";
        resolve();
      };
      s.onerror = () => {
        clearTimeout(timer);
        reject(new Error("Failed to load " + src));
      };
      document.head.appendChild(s);
    });
  }

  class AREngine {
    constructor(videoEl, onStatusChange) {
      this.video = videoEl;
      this.onStatusChange = onStatusChange || (() => {});
      this.cameraReady = false;
      this.cameraMode = "simulated";
      this.aiStatus = "idle";
      this.model = null;
      this.detecting = false;
      this.lastDetectAt = 0;
      this.realDetections = [];
      this.practiceTargets = [];
      this.practiceMode = false;
      this.coverObjects = [];
      this.coverIsReal = false;
      this.impactSparks = [];
      this.enemyShots = [];
      this.pendingPlayerDamage = 0;
      this.lastW = 844;
      this.lastH = 390;
      this.gyro = { active: false, ref: null, dx: 0, dy: 0, tx: 0, ty: 0, listening: false };
      this.coverObjects = [];
      this.coverIsReal = false;
      this.impactSparks = [];
      this.enemyShots = [];
      this.pendingPlayerDamage = 0;
      this.lastW = 844;
      this.lastH = 390;
      this.gyro = { active: false, ref: null, dx: 0, dy: 0, tx: 0, ty: 0, listening: false };

      this.sampleCanvas = document.createElement("canvas");
      this.sampleCanvas.width = 48;
      this.sampleCanvas.height = 48;
      this.sampleCtx = this.sampleCanvas.getContext("2d", { willReadFrequently: true });
    }

    async initCamera() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        this.cameraReady = false;
        this.cameraMode = "simulated";
        this._emitStatus();
        return false;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        this.video.srcObject = stream;
        this.video.setAttribute("playsinline", "");
        this.video.muted = true;
        await this.video.play();
        this.cameraReady = true;
        this.cameraMode = "camera";
        this._emitStatus();
        return true;
      } catch {
        this.cameraReady = false;
        this.cameraMode = "simulated";
        this._emitStatus();
        return false;
      }
    }

    async loadPersonDetector() {
      if (this.model || this.aiStatus === "loading") return;
      this.aiStatus = "loading";
      this._emitStatus();
      try {
        await loadScript("https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js", 12000);
        await loadScript(
          "https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js",
          12000
        );
        if (window.cocoSsd && typeof window.cocoSsd.load === "function") {
          this.model = await window.cocoSsd.load({ base: "lite_mobilenet_v2" });
          this.aiStatus = "ready";
        } else {
          this.aiStatus = "fallback";
        }
      } catch {
        this.aiStatus = "fallback";
      }
      this._emitStatus();
    }

    _emitStatus() {
      this.onStatusChange({
        cameraMode: this.cameraMode,
        aiStatus: this.aiStatus,
      });
    }

    setPracticeMode(enabled, width, height) {
      this.practiceMode = enabled;
      if (enabled && this.practiceTargets.length === 0) {
        this.spawnPracticeWave(width || window.innerWidth, height || window.innerHeight);
      }
      if (!enabled) {
        this.practiceTargets = [];
      }
    }

    spawnPracticeWave(width, height) {
      const colors = ["red", "blue", "yellow", "green"];
      const dists = [6.2, 3.2, 4.8];
      this.practiceTargets = [];
      for (let i = 0; i < 3; i++) {
        const dist = dists[i] + (Math.random() - 0.5) * 0.8;
        const boxH = Math.max(104, Math.min(height * 0.56, (0.68 / (dist / 2.2)) * height));
        const boxW = boxH * 0.46;
        this.practiceTargets.push({
          id: "drone-" + Date.now() + "-" + i + "-" + Math.floor(Math.random() * 999),
          kind: "practice",
          name: "HOSTILE " + (i + 1),
          shirtColor: colors[i % colors.length],
          x: width * (0.18 + i * 0.28) + (Math.random() - 0.5) * 30,
          y: height * 0.52 - boxH * 0.52 + (Math.random() - 0.5) * 20,
          w: boxW,
          h: boxH,
          vx: (Math.random() < 0.5 ? -1 : 1) * (38 + Math.random() * 48),
          vy: (Math.random() - 0.5) * 14,
          distanceM: dist,
          hp: 100,
          maxHp: 100,
          hitFlash: 0,
        });
      }
    }

    respawnSinglePracticeTarget(width, height, index) {
      const colors = ["red", "blue", "yellow", "green"];
      const dist = 2.6 + Math.random() * 4.8;
      const boxH = Math.max(100, Math.min(height * 0.56, (0.68 / (dist / 2.2)) * height));
      const boxW = boxH * 0.46;
      const fromLeft = Math.random() < 0.5;
      return {
        id: "drone-" + Date.now() + "-" + Math.floor(Math.random() * 9999),
        kind: "practice",
        name: "HOSTILE " + ((index % 3) + 1),
        shirtColor: colors[Math.floor(Math.random() * colors.length)],
        x: fromLeft ? width * 0.14 : width * 0.86 - boxW,
        y: height * 0.5 - boxH * 0.5 + (Math.random() - 0.5) * 24,
        w: boxW,
        h: boxH,
        vx: (fromLeft ? 1 : -1) * (44 + Math.random() * 58),
        vy: (Math.random() - 0.5) * 18,
        distanceM: dist,
        hp: 100,
        maxHp: 100,
        hitFlash: 0,
      };
    }

    update(dt, now, width, height) {
      this.lastW = width;
      this.lastH = height;
      this.lastW = width;
      this.lastH = height;
      if (this.practiceMode) {
        if (this.practiceTargets.length < 3) {
          this.practiceTargets.push(
            this.respawnSinglePracticeTarget(width, height, this.practiceTargets.length)
          );
        }
        this._updateGyro(dt);
        const covers = this.getCoverList(width, height);
        for (let i = 0; i < this.practiceTargets.length; i++) {
          const t = this.practiceTargets[i];
          if (covers) this._updateCoverAI(t, i, dt, width, height, covers);
          else this._updateRoamAI(t, dt, width, height);
          t.hitFlash = Math.max(0, t.hitFlash - dt * 5.5);
          t.flinch = Math.max(0, (t.flinch || 0) - dt * 4);
        }
      }
      this._updateFx(dt);

      if (
        this.cameraReady &&
        this.model &&
        !this.detecting &&
        now - this.lastDetectAt >= 120 &&
        this.video.readyState >= 2
      ) {
        this.lastDetectAt = now;
        this.detecting = true;
        this._runDetection(width, height).finally(() => {
          this.detecting = false;
        });
      }
    }

    async _runDetection(canvasW, canvasH) {
      try {
        const preds = await this.model.detect(this.video, 20, 0.4);
        const vw = this.video.videoWidth || 1280;
        const vh = this.video.videoHeight || 720;

        const scale = Math.max(canvasW / vw, canvasH / vh);
        const drawW = vw * scale;
        const drawH = vh * scale;
        const offsetX = (canvasW - drawW) / 2;
        const offsetY = (canvasH - drawH) / 2;

        const out = [];
        const covers = [];
        for (const p of preds) {
          const [bx, by, bw, bh] = p.bbox;
          const sx = bx * scale + offsetX;
          const sy = by * scale + offsetY;
          const sw = bw * scale;
          const sh = bh * scale;
          if (p.class === "person") {
            const heightRatio = Math.max(0.08, Math.min(1.0, sh / canvasH));
            const distanceM = Math.max(0.8, Math.min(25, (0.68 / heightRatio) * 2.2));
            const shirtColor = this._sampleTorsoColor(bx, by, bw, bh);
            out.push({
              id: "person-" + out.length,
              kind: "person",
              x: sx, y: sy, w: sw, h: sh,
              score: p.score,
              distanceM,
              shirtColor,
            });
          } else if (COVER_CLASSES.has(p.class) && p.score >= 0.45 && sw > 36 && sh > 28) {
            covers.push({ cls: p.class, x: sx, y: sy, w: sw, h: sh, score: p.score });
          }
        }
        const z = this.viewZoom || 1;
        if (z !== 1) {
          const cxz = canvasW / 2, cyz = canvasH / 2;
          for (const o of out) { o.x = cxz + (o.x - cxz) * z; o.y = cyz + (o.y - cyz) * z; o.w *= z; o.h *= z; }
          for (const o of covers) { o.x = cxz + (o.x - cxz) * z; o.y = cyz + (o.y - cyz) * z; o.w *= z; o.h *= z; }
        }
        this.realDetections = out;
        if (!this.debugCover) this._mergeCoverObjects(covers);
      } catch {}
    }

    // Temporal smoothing of cover boxes (match by class + IoU, lerp, expire unseen)
    _mergeCoverObjects(found) {
      const prev = this.coverObjects;
      const used = new Set();
      const next = [];
      for (const f of found) {
        let best = null, bestIou = 0.2;
        for (const c of prev) {
          if (c.cls !== f.cls || used.has(c)) continue;
          const ix = Math.max(0, Math.min(c.x + c.w, f.x + f.w) - Math.max(c.x, f.x));
          const iy = Math.max(0, Math.min(c.y + c.h, f.y + f.h) - Math.max(c.y, f.y));
          const inter = ix * iy;
          const iou = inter / (c.w * c.h + f.w * f.h - inter || 1);
          if (iou > bestIou) { bestIou = iou; best = c; }
        }
        if (best) {
          used.add(best);
          const k = 0.35;
          best.x += (f.x - best.x) * k;
          best.y += (f.y - best.y) * k;
          best.w += (f.w - best.w) * k;
          best.h += (f.h - best.h) * k;
          best.score = f.score;
          best.missed = 0;
          next.push(best);
        } else {
          next.push({ ...f, missed: 0 });
        }
      }
      for (const c of prev) {
        if (!used.has(c) && !next.includes(c)) {
          c.missed = (c.missed || 0) + 1;
          if (c.missed < 8) next.push(c);
        }
      }
      // largest first, cap at 6
      next.sort((a, b) => b.w * b.h - a.w * a.h);
      this.coverObjects = next.slice(0, 6);
      this.coverIsReal = this.coverObjects.length > 0;
    }

    getCoverList(width, height) {
      if (this.debugCover) { this._applyDebugCover(width, height); return this.coverObjects; }
      if (this.cameraMode === "camera" && this.coverObjects.length > 0) return this.coverObjects;
      if (this.cameraMode !== "camera") {
        const horizonY = height * 0.56;
        return [
          { cls: "barrier", x: width * 0.06, y: horizonY - 54, w: 92, h: 82, sim: true },
          { cls: "barrier", x: width * 0.82, y: horizonY - 62, w: 102, h: 90, sim: true },
          { cls: "barrier", x: width * 0.42, y: horizonY - 30, w: 128, h: 48, sim: true },
        ];
      }
      return null; // live camera but no detected furniture: targets roam in the open
    }

    _initAI(t) {
      if (t.ai) return;
      t.ai = "peek";
      t.aiT = 0.6 + Math.random() * 1.4;
      t.coverIdx = -1;
      t.side = Math.random() < 0.5 ? -1 : 1;
      t.peek = 0; // 0 hidden behind cover .. 1 fully exposed
      t.flinch = 0;
      t.telegraph = 0;
      t.muzzle = 0;
      t.lean = 0;
    }

    _assignCover(t, i, covers, width) {
      // spread targets across covers; prefer distinct covers
      const idx = i % covers.length;
      t.coverIdx = idx;
      t.side = i % 2 === 0 ? -1 : 1;
      if (covers.length === 1) t.side = i === 1 ? 1 : -1;
    }

    _coverAnchor(t, c) {
      // Position target relative to cover depending on peek side
      const h = t.h, w = t.w;
      if (t.side === 0) {
        // peek over the top
        t.tx = c.x + c.w * 0.5 - w * 0.5 + (t.topJitter || 0);
        t.ty = c.y - h * (0.42 + 0.36 * t.peek);
      } else {
        const edge = t.side < 0 ? c.x : c.x + c.w;
        // hidden: center tucked behind cover; exposed: mostly outside the edge
        const hiddenX = t.side < 0 ? c.x + w * 0.15 : c.x + c.w - w * 1.15;
        const exposedX = t.side < 0 ? edge - w * 0.92 : edge - w * 0.08;
        t.tx = hiddenX + (exposedX - hiddenX) * t.peek;
        t.ty = c.y + c.h - h * 0.98 - (t.side === 0 ? 0 : 0);
        // keep feet near cover bottom but not below it too far
        t.ty = Math.min(t.ty, c.y + c.h - h * 0.55);
        t.ty = Math.max(t.ty, c.y - h * 0.35);
      }
    }

    _updateCoverAI(t, i, dt, width, height, covers) {
      this._initAI(t);
      if (t.coverIdx < 0 || t.coverIdx >= covers.length) this._assignCover(t, i, covers, width);
      const c = covers[t.coverIdx];
      t.aiT -= dt;
      t.muzzle = Math.max(0, (t.muzzle || 0) - dt * 9);

      if (t.ai === "peek") {
        t.peek = Math.min(1, t.peek + dt * 2.6);
        if (t.aiT <= 0) {
          // decide to fire or reposition
          if (Math.random() < 0.7) { t.ai = "aim"; t.aiT = 0.75; }
          else { t.ai = "duck"; t.aiT = 0.7 + Math.random() * 0.8; }
        }
      } else if (t.ai === "aim") {
        t.peek = Math.min(1, t.peek + dt * 3);
        t.telegraph = 1 - Math.max(0, t.aiT) / 0.75;
        if (t.aiT <= 0) {
          t.telegraph = 0;
          t.muzzle = 1;
          this._enemyFire(t);
          t.ai = "peek";
          t.aiT = 1.0 + Math.random() * 1.4;
        }
      } else if (t.ai === "duck") {
        t.telegraph = 0;
        t.peek = Math.max(0, t.peek - dt * 3.4);
        if (t.aiT <= 0 && t.peek <= 0.02) {
          // pop out from a different side / top
          const r = Math.random();
          t.side = r < 0.4 ? -1 : r < 0.8 ? 1 : 0;
          t.topJitter = (Math.random() - 0.5) * c.w * 0.4;
          if (covers.length > 1 && Math.random() < 0.35) t.coverIdx = (t.coverIdx + 1) % covers.length;
          t.ai = "peek";
          t.aiT = 1.2 + Math.random() * 1.6;
        }
      } else if (t.ai === "flinch") {
        t.telegraph = 0;
        t.peek = Math.max(0.35, t.peek - dt * 1.5);
        if (t.aiT <= 0) { t.ai = "duck"; t.aiT = 0.9 + Math.random() * 0.7; }
      }

      this._coverAnchor(t, c);
      // smooth toward anchor
      const k = Math.min(1, dt * 9);
      t.x += (t.tx - t.x) * k;
      t.y += (t.ty - t.y) * k;
      // gyro room anchoring: simulated arena only (in live camera the detected
      // furniture boxes already move with the camera image)
      const useGyro = this.cameraMode !== "camera";
      t.gx = useGyro ? this.gyro.dx : 0;
      t.gy = useGyro ? this.gyro.dy : 0;
      t.cover = c;
      // keep anchored targets on screen
      if (t.x < 2) t.x = 2;
      if (t.x + t.w > width - 2) t.x = width - 2 - t.w;
      if (t.y < height * 0.1) t.y = height * 0.1;
    }

    _updateRoamAI(t, dt, width, height) {
      this._initAI(t);
      t.cover = null;
      t.gx = this.cameraMode !== "camera" ? this.gyro.dx * 0.6 : 0;
      t.gy = this.cameraMode !== "camera" ? this.gyro.dy * 0.6 : 0;
      t.aiT -= dt;
      t.muzzle = Math.max(0, (t.muzzle || 0) - dt * 9);
      if (t.ai === "flinch" || t.ai === "duck") {
        // crouch in the open
        t.peek = Math.max(0.3, t.peek - dt * 3);
        if (t.aiT <= 0) { t.ai = "peek"; t.aiT = 1.2 + Math.random(); }
      } else {
        t.peek = Math.min(1, t.peek + dt * 3);
        if (t.ai === "aim") {
          t.telegraph = 1 - Math.max(0, t.aiT) / 0.75;
          if (t.aiT <= 0) { t.telegraph = 0; t.muzzle = 1; this._enemyFire(t); t.ai = "peek"; t.aiT = 1.4 + Math.random() * 1.5; }
        } else if (t.aiT <= 0) {
          if (Math.random() < 0.55) { t.ai = "aim"; t.aiT = 0.75; }
          else t.aiT = 1 + Math.random();
        }
      }
      const speedMul = t.ai === "duck" || t.ai === "flinch" ? 0.25 : 1;
      t.x += t.vx * dt * speedMul;
      t.y += t.vy * dt * speedMul;
      const padX = width * 0.08;
      if (t.x < padX) { t.x = padX; t.vx = Math.abs(t.vx); }
      else if (t.x + t.w > width - padX) { t.x = width - padX - t.w; t.vx = -Math.abs(t.vx); }
      const minY = height * 0.16, maxY = height * 0.82;
      if (t.y < minY) { t.y = minY; t.vy = Math.abs(t.vy); }
      else if (t.y + t.h > maxY) { t.y = maxY - t.h; t.vy = -Math.abs(t.vy); }
    }

    _enemyFire(t) {
      const sx = t.x + t.w * (t.side < 0 ? 0.15 : 0.85) + (t.gx || 0);
      const sy = t.y + t.h * 0.42 + (t.gy || 0);
      const hit = Math.random() < 0.55;
      this.enemyShots.push({
        x1: sx, y1: sy,
        x2: this.lastW * 0.5 + (hit ? 0 : (Math.random() - 0.5) * this.lastW * 0.5),
        y2: this.lastH * 0.55 + (hit ? 0 : (Math.random() - 0.5) * this.lastH * 0.4),
        life: 0.16, maxLife: 0.16,
      });
      if (hit) this.pendingPlayerDamage += 6;
    }

    consumePlayerDamage() {
      const d = this.pendingPlayerDamage;
      this.pendingPlayerDamage = 0;
      return d;
    }

    // Called when the player hits a practice target (non-lethal)
    reactToHit(t, hitX, hitY) {
      if (!t || t.kind !== "practice") return;
      this._initAI(t);
      t.flinch = 1;
      t.ai = "flinch";
      t.aiT = 0.28;
      t.telegraph = 0;
      const x = (hitX != null ? hitX : t.x + t.w * 0.5) + (t.gx || 0);
      const y = (hitY != null ? hitY : t.y + t.h * 0.35) + (t.gy || 0);
      for (let i = 0; i < 9; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 90 + Math.random() * 200;
        this.impactSparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, life: 0.25 + Math.random() * 0.2, maxLife: 0.45 });
      }
      this.impactSparks.push({ x, y, flash: true, life: 0.12, maxLife: 0.12 });
    }

    _updateFx(dt) {
      for (let i = this.impactSparks.length - 1; i >= 0; i--) {
        const p = this.impactSparks[i];
        if (!p.flash) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 520 * dt; }
        p.life -= dt;
        if (p.life <= 0) this.impactSparks.splice(i, 1);
      }
      for (let i = this.enemyShots.length - 1; i >= 0; i--) {
        this.enemyShots[i].life -= dt;
        if (this.enemyShots[i].life <= 0) this.enemyShots.splice(i, 1);
      }
      // cover objects drift with gyro too
    }

    // Debug/test hook: inject cover boxes as fractions {cls,x,y,w,h} of the canvas.
    // Treated like live detections; pass null to clear.
    setDebugCover(list) {
      this.debugCover = list && list.length ? list : null;
      if (!this.debugCover) this.coverObjects = [];
    }

    _applyDebugCover(width, height) {
      if (!this.debugCover) return;
      this.coverObjects = this.debugCover.map((c) => ({
        cls: c.cls || "couch", x: c.x * width, y: c.y * height, w: c.w * width, h: c.h * height, score: 0.9, missed: 0, debug: true,
      }));
    }

    // ---------- Gyroscope room anchoring ----------
    enableGyro() {
      if (this.gyro.listening) return;
      const start = () => {
        this.gyro.listening = true;
        window.addEventListener("deviceorientation", (e) => this._onOrient(e), true);
      };
      try {
        if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
          DeviceOrientationEvent.requestPermission().then((r) => { if (r === "granted") start(); }).catch(() => {});
        } else if (typeof DeviceOrientationEvent !== "undefined") {
          start();
        }
      } catch (_) {}
    }

    _onOrient(e) {
      if (e.alpha == null && e.beta == null) return;
      const landscape = window.innerWidth >= window.innerHeight;
      // horizontal pan: alpha in portrait, beta in landscape (approx.)
      const yaw = landscape ? (e.beta || 0) : (e.alpha || 0);
      const pitch = landscape ? (e.gamma || 0) : (e.beta || 0);
      if (this.gyro.ref == null) this.gyro.ref = { yaw, pitch };
      let dyaw = yaw - this.gyro.ref.yaw;
      if (dyaw > 180) dyaw -= 360;
      if (dyaw < -180) dyaw += 360;
      const dpitch = pitch - this.gyro.ref.pitch;
      // slow re-center so drift doesn't push targets away
      this.gyro.ref.yaw += dyaw * 0.002;
      this.gyro.ref.pitch += dpitch * 0.002;
      const pxPerDeg = this.lastW / 65;
      this.gyro.tx = Math.max(-this.lastW * 0.45, Math.min(this.lastW * 0.45, -dyaw * pxPerDeg));
      this.gyro.ty = Math.max(-this.lastH * 0.35, Math.min(this.lastH * 0.35, dpitch * pxPerDeg * 0.6));
      this.gyro.active = true;
    }

    _updateGyro(dt) {
      const k = Math.min(1, dt * 10);
      this.gyro.dx += (this.gyro.tx - this.gyro.dx) * k;
      this.gyro.dy += (this.gyro.ty - this.gyro.dy) * k;
    }

    _sampleTorsoColor(bx, by, bw, bh) {
      try {
        const tx = Math.max(0, bx + bw * 0.28);
        const ty = Math.max(0, by + bh * 0.24);
        const tw = Math.max(8, bw * 0.44);
        const th = Math.max(8, bh * 0.3);
        this.sampleCtx.drawImage(this.video, tx, ty, tw, th, 0, 0, 48, 48);
        const data = this.sampleCtx.getImageData(0, 0, 48, 48).data;
        let r = 0,
          g = 0,
          b = 0,
          n = 0;
        for (let i = 0; i < data.length; i += 16) {
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          n++;
        }
        if (n === 0) return "red";
        return classifyRgbToShirtColor(r / n, g / n, b / n);
      } catch {
        return "red";
      }
    }

    getActiveTargets() {
      const list = [...this.realDetections];
      if (this.practiceMode) {
        list.push(...this.practiceTargets);
      }
      return list;
    }

    findTargetInCrosshair(cx, cy, spreadRadiusPx) {
      const targets = this.getActiveTargets();
      let best = null;
      let bestDist = Infinity;

      for (const t of targets) {
        if (t.kind === "practice" && t.cover && t.peek < 0.22) continue; // hidden behind cover
        const gx = t.gx || 0, gy = t.gy || 0;
        const tx0 = t.x + gx, ty0 = t.y + gy;
        const clampedX = Math.max(tx0, Math.min(cx, tx0 + t.w));
        const clampedY = Math.max(ty0, Math.min(cy, ty0 + t.h));
        const dx = cx - clampedX;
        const dy = cy - clampedY;
        const dist = Math.hypot(dx, dy);

        if (dist <= spreadRadiusPx) {
          const centerDist = Math.hypot(cx - (tx0 + t.w / 2), cy - (ty0 + t.h / 2));
          if (centerDist < bestDist) {
            bestDist = centerDist;
            best = t;
          }
        }
      }
      return best;
    }

    drawSimulatedArena(ctx, width, height, now) {
      const horizonY = height * 0.56;
      const gActive = this.practiceMode && this.gyro.active;
      const vpX = width * 0.5 + Math.sin(now * 0.00045) * 14;

      // 1. Atmospheric industrial shoot-house wall & ceiling gradient
      const wallGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      wallGrad.addColorStop(0, "#050911");
      wallGrad.addColorStop(0.45, "#0f1928");
      wallGrad.addColorStop(1, "#182436");
      ctx.fillStyle = wallGrad;
      ctx.fillRect(0, 0, width, horizonY);

      // 2. Concrete floor with specular depth reflection
      const floorGrad = ctx.createLinearGradient(0, horizonY, 0, height);
      floorGrad.addColorStop(0, "#101824");
      floorGrad.addColorStop(0.35, "#141f2e");
      floorGrad.addColorStop(1, "#070b12");
      ctx.fillStyle = floorGrad;
      ctx.fillRect(0, horizonY, width, height - horizonY);

      // 3. Volumetric overhead warehouse light cones (cool cyan + warm sodium accent)
      const lights = [
        { x: width * 0.24, color: "56, 189, 248" },
        { x: width * 0.5, color: "125, 211, 252" },
        { x: width * 0.76, color: "245, 158, 11" },
      ];
      for (const l of lights) {
        const cone = ctx.createRadialGradient(l.x, 0, 6, l.x, horizonY * 0.9, height * 0.65);
        cone.addColorStop(0, `rgba(${l.color}, 0.16)`);
        cone.addColorStop(0.55, `rgba(${l.color}, 0.05)`);
        cone.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = cone;
        ctx.beginPath();
        ctx.moveTo(l.x - 28, 0);
        ctx.lineTo(l.x + 28, 0);
        ctx.lineTo(l.x + 170, horizonY + 80);
        ctx.lineTo(l.x - 170, horizonY + 80);
        ctx.closePath();
        ctx.fill();

        // Ceiling lamp fixture bar
        ctx.fillStyle = `rgba(${l.color}, 0.75)`;
        ctx.fillRect(l.x - 24, 6, 48, 3);
      }

      // 4. Steel warehouse vertical columns & back bay paneling
      ctx.fillStyle = "#0b121e";
      ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
      ctx.lineWidth = 1;
      for (let i = 0; i <= 6; i++) {
        const px = (width / 6) * i;
        ctx.fillRect(px - 7, 0, 14, horizonY);
        ctx.strokeRect(px - 7, 0, 14, horizonY);
      }
      // Horizontal steel beam
      ctx.fillStyle = "#0d1523";
      ctx.fillRect(0, horizonY - 2, width, 4);

      // 5. Perspective concrete floor grid & range distance lanes
      ctx.strokeStyle = "rgba(56, 189, 248, 0.11)";
      ctx.lineWidth = 1;
      for (let i = -8; i <= 8; i++) {
        ctx.beginPath();
        ctx.moveTo(vpX + i * 26, horizonY);
        ctx.lineTo(vpX + i * 200, height);
        ctx.stroke();
      }
      for (let r = 1; r <= 6; r++) {
        const y = horizonY + Math.pow(r / 6, 1.72) * (height - horizonY);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // 6. 3D-shaded CQB tactical cover barriers & steel crates
      ctx.save();
      if (gActive) ctx.translate(this.gyro.dx, this.gyro.dy);
      this._drawCoverBarrier(ctx, width * 0.06, horizonY - 54, 92, 82, true);
      this._drawCoverBarrier(ctx, width * 0.82, horizonY - 62, 102, 90, false);
      this._drawCoverBarrier(ctx, width * 0.42, horizonY - 30, 128, 48, true);
      ctx.restore();

      // Subtle top watermark
      ctx.save();
      ctx.font = "700 10px ui-monospace, monospace";
      ctx.fillStyle = "rgba(148, 163, 184, 0.34)";
      ctx.textAlign = "center";
      ctx.fillText("CQB TACTICAL SHOOT-HOUSE • SIMULATED AR MODE", width * 0.5, height * 0.13);
      ctx.restore();
    }

    _drawCoverBarrier(ctx, x, y, w, h, leftLit) {
      ctx.save();
      const grad = ctx.createLinearGradient(x, y, x + w, y + h);
      grad.addColorStop(0, leftLit ? "#263347" : "#182231");
      grad.addColorStop(1, "#0d1420");
      ctx.fillStyle = grad;
      ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
      ctx.lineWidth = 1.4;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);

      // Top chamfered lip
      ctx.fillStyle = "rgba(148, 163, 184, 0.16)";
      ctx.fillRect(x, y, w, 5);

      // Amber tactical hazard stripe
      ctx.fillStyle = "rgba(245, 158, 11, 0.45)";
      ctx.fillRect(x + 8, y + h - 12, w - 16, 4);
      ctx.restore();
    }

    drawTargetsAndMarkers(ctx, width, height, opponents, now) {
      const targets = this.getActiveTargets();
      const pulse = 0.5 + 0.5 * Math.sin((now || performance.now()) * 0.008);

      if (this.practiceMode && (this.cameraMode === "camera" || this.debugCover) && this.coverObjects.length) {
        ctx.save();
        ctx.setLineDash([6, 5]);
        ctx.strokeStyle = "rgba(251, 191, 36, 0.55)";
        ctx.lineWidth = 1.4;
        ctx.font = "700 10px ui-monospace, monospace";
        for (const c of this.coverObjects) {
          ctx.strokeRect(c.x, c.y, c.w, c.h);
          ctx.fillStyle = "rgba(251, 191, 36, 0.75)";
          ctx.fillText("COVER - " + c.cls.toUpperCase(), c.x + 4, Math.max(12, c.y - 4));
        }
        ctx.restore();
      }

      for (const t of targets) {
        const colorInfo = SHIRT_COLORS[t.shirtColor] || SHIRT_COLORS.red;
        const gx = t.kind === "practice" ? t.gx || 0 : 0;
        const gy = t.kind === "practice" ? t.gy || 0 : 0;
        const hidden = t.kind === "practice" && t.cover && t.peek < 0.12;

        ctx.save();
        ctx.translate(gx, gy);

        const cover = t.kind === "practice" ? t.cover : null;
        if (cover) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(-gx - 4, -gy - 4, width + 8, height + 8);
          const ix0 = Math.max(cover.x, t.x - 2);
          const ix1 = Math.min(cover.x + cover.w, t.x + t.w + 2);
          if (ix1 > ix0) {
            ctx.rect(ix0, cover.y, ix1 - ix0, cover.h + 400);
          }
          ctx.clip("evenodd");
        }

        if (t.kind === "practice") {
          ctx.save();
          const cxm = t.x + t.w / 2;
          const feet = t.y + t.h;
          const crouch = t.cover ? 1 : 0.72 + 0.28 * (t.peek == null ? 1 : t.peek);
          ctx.translate(cxm, feet);
          ctx.scale(1, crouch);
          if (t.flinch > 0) ctx.rotate((t.side || 1) * 0.12 * t.flinch);
          ctx.translate(-cxm, -feet);
          this._drawTacticalTarget(ctx, t, colorInfo.hex);
          this._drawTargetGunAndTelegraph(ctx, t, now);
          ctx.restore();
        }

        if (cover) ctx.restore();

        if (hidden) {
          ctx.restore();
          continue;
        }

        const bx = t.x;
        const by = t.y;
        const bw = t.w;
        const bh = t.h;
        const corner = Math.max(11, Math.min(24, bw * 0.22));
        const pad = 3 + pulse * 2.5;

        ctx.save();
        ctx.strokeStyle = t.hitFlash > 0 ? "#ffffff" : "rgba(56, 189, 248, 0.92)";
        ctx.lineWidth = 2;
        ctx.shadowColor = t.hitFlash > 0 ? "#ffffff" : "#38bdf8";
        ctx.shadowBlur = 8;

        ctx.beginPath();
        ctx.moveTo(bx - pad, by - pad + corner);
        ctx.lineTo(bx - pad, by - pad);
        ctx.lineTo(bx - pad + corner, by - pad);
        ctx.moveTo(bx + bw + pad - corner, by - pad);
        ctx.lineTo(bx + bw + pad, by - pad);
        ctx.lineTo(bx + bw + pad, by - pad + corner);
        ctx.moveTo(bx - pad, by + bh + pad - corner);
        ctx.lineTo(bx - pad, by + bh + pad);
        ctx.lineTo(bx - pad + corner, by + bh + pad);
        ctx.moveTo(bx + bw + pad - corner, by + bh + pad);
        ctx.lineTo(bx + bw + pad, by + bh + pad);
        ctx.lineTo(bx + bw + pad, by + bh + pad - corner);
        ctx.stroke();

        const tcx = bx + bw * 0.5;
        const tcy = by + bh * 0.36;
        ctx.strokeStyle = t.hitFlash > 0 ? "#ffffff" : "rgba(255, 255, 255, 0.55)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(tcx, tcy - 7);
        ctx.lineTo(tcx + 7, tcy);
        ctx.lineTo(tcx, tcy + 7);
        ctx.lineTo(tcx - 7, tcy);
        ctx.closePath();
        ctx.stroke();

        const distText = "> " + t.distanceM.toFixed(1) + "m";
        let label = distText;
        if (t.kind === "person" && opponents && opponents.length > 0) {
          const matched = opponents.find((o) => o.shirtColor === t.shirtColor);
          if (matched) label = matched.name + " - " + distText;
        } else if (t.kind === "practice") {
          label = t.name + " - " + distText;
        }

        ctx.shadowBlur = 0;
        ctx.font = "800 11px ui-monospace, SFMono-Regular, monospace";
        const textW = ctx.measureText(label).width;
        const pillW = textW + 26;
        const pillH = 22;
        const px = Math.max(8, Math.min(width - pillW - 8, bx + bw / 2 - pillW / 2));
        const py = Math.max(46, by - 32);

        ctx.fillStyle = "rgba(6, 13, 24, 0.84)";
        ctx.strokeStyle = t.telegraph > 0 ? "rgba(248, 113, 113, 0.95)" : "rgba(56, 189, 248, 0.55)";
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.roundRect(px, py, pillW, pillH, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = colorInfo.hex;
        ctx.beginPath();
        ctx.arc(px + 10, py + pillH / 2, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#e0f2fe";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(label, px + 18, py + pillH / 2 + 0.5);

        if (t.kind === "practice") {
          const barW = Math.min(bw, 82);
          const barX = bx + (bw - barW) / 2;
          const barY = by + bh + 9;
          ctx.fillStyle = "rgba(6, 13, 24, 0.8)";
          ctx.fillRect(barX - 1, barY - 1, barW + 2, 7);
          const ratio = Math.max(0, t.hp / t.maxHp);
          ctx.fillStyle = ratio > 0.45 ? "#22c55e" : ratio > 0.22 ? "#f59e0b" : "#ef4444";
          ctx.fillRect(barX, barY, barW * ratio, 5);
        }

        ctx.restore();
        ctx.restore();
      }

      for (const p of this.impactSparks) {
        const a = Math.max(0, p.life / p.maxLife);
        if (p.flash) {
          const g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, 22);
          g.addColorStop(0, "rgba(255, 250, 220, " + a + ")");
          g.addColorStop(0.5, "rgba(255, 170, 60, " + a * 0.6 + ")");
          g.addColorStop(1, "rgba(255, 120, 20, 0)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 22, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.strokeStyle = "rgba(255, " + Math.floor(190 + 50 * a) + ", 90, " + a + ")";
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
          ctx.stroke();
        }
      }

      for (const sh of this.enemyShots) {
        const a = Math.max(0, sh.life / sh.maxLife);
        ctx.save();
        ctx.strokeStyle = "rgba(255, 70, 60, " + a + ")";
        ctx.shadowColor = "#ff3b30";
        ctx.shadowBlur = 8;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(sh.x1, sh.y1);
        ctx.lineTo(sh.x2, sh.y2);
        ctx.stroke();
        ctx.restore();
      }
    }

    _drawTargetGunAndTelegraph(ctx, t, now) {
      if (t.peek != null && t.peek < 0.3) return;
      const dir = t.side < 0 ? -1 : 1;
      const gx = t.x + t.w * (dir < 0 ? 0.2 : 0.8);
      const gy = t.y + t.h * 0.42;
      ctx.save();
      ctx.fillStyle = "#0b0f16";
      ctx.fillRect(Math.min(gx, t.x + t.w / 2), gy - 2, Math.abs(gx - (t.x + t.w / 2)) + t.w * 0.25, 4);
      if (t.telegraph > 0) {
        const blink = 0.55 + 0.45 * Math.sin((now || 0) * 0.03);
        ctx.strokeStyle = "rgba(255, 40, 40, " + (0.35 + 0.55 * t.telegraph * blink) + ")";
        ctx.lineWidth = 1.3;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(this.lastW * 0.5, this.lastH * 0.55);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(255, 50, 50, " + (0.6 + 0.4 * blink) + ")";
        ctx.beginPath();
        ctx.arc(gx, gy, 2.5 + 2 * t.telegraph, 0, Math.PI * 2);
        ctx.fill();
      }
      if (t.muzzle > 0) {
        const g = ctx.createRadialGradient(gx, gy, 1, gx, gy, 18 * t.muzzle + 4);
        g.addColorStop(0, "rgba(255, 255, 230, " + t.muzzle + ")");
        g.addColorStop(0.5, "rgba(255, 160, 40, " + t.muzzle * 0.8 + ")");
        g.addColorStop(1, "rgba(255, 80, 0, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(gx, gy, 22, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawTacticalTarget(ctx, t, accentHex) {
      const cx = t.x + t.w * 0.5;
      const w = t.w;
      const h = t.h;
      const x = t.x;
      const y = t.y;
      const flash = t.hitFlash > 0;

      ctx.save();
      // Ground shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
      ctx.beginPath();
      ctx.ellipse(cx, y + h + 2, w * 0.36, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Tactical helmeted head
      const headR = w * 0.17;
      const headY = y + headR + h * 0.03;
      ctx.fillStyle = flash ? "#ffffff" : "#1e293b";
      ctx.strokeStyle = flash ? "#ffffff" : "#64748b";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(cx, headY, headR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Tactical visor glint
      if (!flash) {
        ctx.fillStyle = accentHex;
        ctx.fillRect(cx - headR * 0.65, headY - headR * 0.15, headR * 1.3, headR * 0.35);
      }

      // Neck & broad armored shoulders/torso
      const shoulderY = headY + headR + 4;
      const torsoH = h * 0.41;

      const bodyGrad = ctx.createLinearGradient(x, shoulderY, x + w, shoulderY + torsoH);
      bodyGrad.addColorStop(0, flash ? "#ffffff" : "#283548");
      bodyGrad.addColorStop(1, flash ? "#e2e8f0" : "#111827");
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.16, shoulderY);
      ctx.lineTo(cx + w * 0.16, shoulderY);
      ctx.lineTo(x + w * 0.92, shoulderY + h * 0.07);
      ctx.lineTo(x + w * 0.84, shoulderY + torsoH);
      ctx.lineTo(x + w * 0.16, shoulderY + torsoH);
      ctx.lineTo(x + w * 0.08, shoulderY + h * 0.07);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = flash ? "#ffffff" : "rgba(148, 163, 184, 0.45)";
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Shirt-color tactical plate carrier vest on torso
      const vestX = x + w * 0.23;
      const vestY = shoulderY + h * 0.04;
      const vestW = w * 0.54;
      const vestH = torsoH * 0.78;
      ctx.fillStyle = flash ? "#ffffff" : accentHex;
      ctx.globalAlpha = flash ? 1 : 0.9;
      ctx.beginPath();
      ctx.roundRect(vestX, vestY, vestW, vestH, 6);
      ctx.fill();
      ctx.globalAlpha = 1;

      // Plate carrier MOLLE straps & center scoring rings
      ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
      ctx.lineWidth = 1.2;
      for (let r = 1; r <= 3; r++) {
        const ly = vestY + vestH * (0.25 * r);
        ctx.beginPath();
        ctx.moveTo(vestX + 4, ly);
        ctx.lineTo(vestX + vestW - 4, ly);
        ctx.stroke();
      }
      ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, vestY + vestH * 0.44, w * 0.11, 0, Math.PI * 2);
      ctx.stroke();

      // Tactical cargo legs & boots
      const legTop = shoulderY + torsoH + 2;
      const legH = Math.max(14, y + h - legTop);
      ctx.fillStyle = flash ? "#ffffff" : "#182230";
      ctx.fillRect(x + w * 0.22, legTop, w * 0.22, legH);
      ctx.fillRect(x + w * 0.56, legTop, w * 0.22, legH);
      // Knee pads
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(x + w * 0.23, legTop + legH * 0.38, w * 0.2, legH * 0.16);
      ctx.fillRect(x + w * 0.57, legTop + legH * 0.38, w * 0.2, legH * 0.16);

      ctx.restore();
    }
  }

  window.SHIRT_COLORS = SHIRT_COLORS;
  window.AREngine = AREngine;
})();
