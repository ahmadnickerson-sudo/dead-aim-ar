// AR Camera, Simulated Practice Arena, COCO-SSD Person Detection, Torso Color Classifier & Practice Drones
(function () {
  const SHIRT_COLORS = {
    red: { label: "Red", hex: "#ef4444" },
    blue: { label: "Blue", hex: "#3b82f6" },
    green: { label: "Green", hex: "#22c55e" },
    yellow: { label: "Yellow", hex: "#eab308" },
    black: { label: "Black", hex: "#1f2937" },
    white: { label: "White", hex: "#f8fafc" },
  };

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
      this.cameraMode = "simulated"; // "camera" | "simulated"
      this.aiStatus = "idle"; // "idle" | "loading" | "ready" | "fallback"
      this.model = null;
      this.detecting = false;
      this.lastDetectAt = 0;
      this.realDetections = [];
      this.practiceTargets = [];
      this.practiceMode = false;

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
      const count = 3;
      this.practiceTargets = [];
      for (let i = 0; i < count; i++) {
        const dist = 2.4 + Math.random() * 5.2;
        const boxH = Math.max(95, Math.min(height * 0.56, (0.68 / (dist / 2.2)) * height));
        const boxW = boxH * 0.44;
        this.practiceTargets.push({
          id: "drone-" + Date.now() + "-" + i + "-" + Math.floor(Math.random() * 999),
          kind: "practice",
          name: "TARGET " + (i + 1),
          shirtColor: colors[i % colors.length],
          x: width * (0.2 + i * 0.28) + (Math.random() - 0.5) * 40,
          y: height * 0.5 - boxH * 0.46 + (Math.random() - 0.5) * 28,
          w: boxW,
          h: boxH,
          vx: (Math.random() < 0.5 ? -1 : 1) * (42 + Math.random() * 52),
          vy: (Math.random() - 0.5) * 18,
          distanceM: dist,
          hp: 100,
          maxHp: 100,
          hitFlash: 0,
        });
      }
    }

    respawnSinglePracticeTarget(width, height, index) {
      const colors = ["red", "blue", "yellow", "green"];
      const dist = 2.2 + Math.random() * 5.8;
      const boxH = Math.max(90, Math.min(height * 0.56, (0.68 / (dist / 2.2)) * height));
      const boxW = boxH * 0.44;
      const fromLeft = Math.random() < 0.5;
      return {
        id: "drone-" + Date.now() + "-" + Math.floor(Math.random() * 9999),
        kind: "practice",
        name: "TARGET " + ((index % 3) + 1),
        shirtColor: colors[Math.floor(Math.random() * colors.length)],
        x: fromLeft ? width * 0.14 : width * 0.86 - boxW,
        y: height * 0.48 - boxH * 0.45 + (Math.random() - 0.5) * 32,
        w: boxW,
        h: boxH,
        vx: (fromLeft ? 1 : -1) * (48 + Math.random() * 64),
        vy: (Math.random() - 0.5) * 22,
        distanceM: dist,
        hp: 100,
        maxHp: 100,
        hitFlash: 0,
      };
    }

    update(dt, now, width, height) {
      // Update practice targets
      if (this.practiceMode) {
        if (this.practiceTargets.length < 3) {
          this.practiceTargets.push(
            this.respawnSinglePracticeTarget(width, height, this.practiceTargets.length)
          );
        }
        const padX = width * 0.08;
        const minY = height * 0.15;
        const maxY = height * 0.82;
        for (const t of this.practiceTargets) {
          t.x += t.vx * dt;
          t.y += t.vy * dt;
          if (t.x < padX) {
            t.x = padX;
            t.vx = Math.abs(t.vx);
          } else if (t.x + t.w > width - padX) {
            t.x = width - padX - t.w;
            t.vx = -Math.abs(t.vx);
          }
          if (t.y < minY) {
            t.y = minY;
            t.vy = Math.abs(t.vy);
          } else if (t.y + t.h > maxY) {
            t.y = maxY - t.h;
            t.vy = -Math.abs(t.vy);
          }
          t.hitFlash = Math.max(0, t.hitFlash - dt * 5);
        }
      }

      // Throttled COCO-SSD detection on live camera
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
        const preds = await this.model.detect(this.video, 6, 0.42);
        const vw = this.video.videoWidth || 1280;
        const vh = this.video.videoHeight || 720;

        // Map object-fit: cover coordinates from video to canvas
        const scale = Math.max(canvasW / vw, canvasH / vh);
        const drawW = vw * scale;
        const drawH = vh * scale;
        const offsetX = (canvasW - drawW) / 2;
        const offsetY = (canvasH - drawH) / 2;

        const out = [];
        for (const p of preds) {
          if (p.class !== "person") continue;
          const [bx, by, bw, bh] = p.bbox;
          const sx = bx * scale + offsetX;
          const sy = by * scale + offsetY;
          const sw = bw * scale;
          const sh = bh * scale;

          const heightRatio = Math.max(0.08, Math.min(1.0, sh / canvasH));
          const distanceM = Math.max(0.8, Math.min(25, (0.68 / heightRatio) * 2.2));
          const shirtColor = this._sampleTorsoColor(bx, by, bw, bh);

          out.push({
            id: "person-" + out.length,
            kind: "person",
            x: sx,
            y: sy,
            w: sw,
            h: sh,
            score: p.score,
            distanceM,
            shirtColor,
          });
        }
        this.realDetections = out;
      } catch {
        // Ignore transient frame errors
      }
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
        const clampedX = Math.max(t.x, Math.min(cx, t.x + t.w));
        const clampedY = Math.max(t.y, Math.min(cy, t.y + t.h));
        const dx = cx - clampedX;
        const dy = cy - clampedY;
        const dist = Math.hypot(dx, dy);

        if (dist <= spreadRadiusPx) {
          const centerDist = Math.hypot(cx - (t.x + t.w / 2), cy - (t.y + t.h / 2));
          if (centerDist < bestDist) {
            bestDist = centerDist;
            best = t;
          }
        }
      }
      return best;
    }

    drawSimulatedArena(ctx, width, height, now) {
      // Tactical indoor CQB practice range background
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, "#0b1320");
      bg.addColorStop(0.54, "#152236");
      bg.addColorStop(0.55, "#111a26");
      bg.addColorStop(1, "#090e16");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      const horizonY = height * 0.54;
      const vpX = width * 0.5 + Math.sin(now * 0.0005) * 18;

      // Perspective floor grid
      ctx.strokeStyle = "rgba(56, 189, 248, 0.14)";
      ctx.lineWidth = 1;
      for (let i = -8; i <= 8; i++) {
        ctx.beginPath();
        ctx.moveTo(vpX + i * 28, horizonY);
        ctx.lineTo(vpX + i * 190, height);
        ctx.stroke();
      }
      for (let r = 1; r <= 6; r++) {
        const y = horizonY + Math.pow(r / 6, 1.7) * (height - horizonY);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // Back wall pillars & tactical crates
      ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
      ctx.strokeStyle = "rgba(148, 163, 184, 0.18)";
      ctx.lineWidth = 1.5;
      const crates = [
        [width * 0.09, horizonY - 46, 74, 72],
        [width * 0.81, horizonY - 52, 82, 78],
        [width * 0.44, horizonY - 26, 98, 44],
      ];
      for (const [x, y, w, h] of crates) {
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
      }

      // Subtle arena watermark
      ctx.save();
      ctx.font = "600 11px ui-monospace, monospace";
      ctx.fillStyle = "rgba(148, 163, 184, 0.35)";
      ctx.textAlign = "center";
      ctx.fillText("SIMULATED AR PRACTICE ARENA • NO CAMERA DETECTED", width * 0.5, height * 0.13);
      ctx.restore();
    }

    drawTargetsAndMarkers(ctx, width, height, opponents) {
      const targets = this.getActiveTargets();

      for (const t of targets) {
        const colorInfo = SHIRT_COLORS[t.shirtColor] || SHIRT_COLORS.red;

        // Draw holographic tactical silhouette for practice targets
        if (t.kind === "practice") {
          this._drawPracticeSilhouette(ctx, t, colorInfo.hex);
        }

        // HUD AR target bracket (like the reel)
        const bx = t.x;
        const by = t.y;
        const bw = t.w;
        const bh = t.h;
        const corner = Math.max(10, Math.min(22, bw * 0.2));

        ctx.save();
        ctx.strokeStyle = t.hitFlash > 0 ? "#ffffff" : "#38bdf8";
        ctx.lineWidth = 2.2;

        // 4 corner brackets
        ctx.beginPath();
        ctx.moveTo(bx, by + corner);
        ctx.lineTo(bx, by);
        ctx.lineTo(bx + corner, by);

        ctx.moveTo(bx + bw - corner, by);
        ctx.lineTo(bx + bw, by);
        ctx.lineTo(bx + bw, by + corner);

        ctx.moveTo(bx, by + bh - corner);
        ctx.lineTo(bx, by + bh);
        ctx.lineTo(bx + corner, by + bh);

        ctx.moveTo(bx + bw - corner, by + bh);
        ctx.lineTo(bx + bw, by + bh);
        ctx.lineTo(bx + bw, by + bh - corner);
        ctx.stroke();

        // Distance pill above bracket (> 4.2m)
        const distText = `> ${t.distanceM.toFixed(1)}m`;
        let label = distText;
        if (t.kind === "person" && opponents && opponents.length > 0) {
          const matched = opponents.find((o) => o.shirtColor === t.shirtColor);
          if (matched) label = `${matched.name} • ${distText}`;
        } else if (t.kind === "practice") {
          label = `${t.name} • ${distText}`;
        }

        ctx.font = "700 12px ui-monospace, SFMono-Regular, monospace";
        const textW = ctx.measureText(label).width;
        const pillW = textW + 24;
        const pillH = 22;
        const px = Math.max(8, Math.min(width - pillW - 8, bx + bw / 2 - pillW / 2));
        const py = Math.max(46, by - 28);

        ctx.fillStyle = "rgba(8, 15, 28, 0.78)";
        ctx.strokeStyle = "rgba(56, 189, 248, 0.65)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(px, py, pillW, pillH, 6);
        ctx.fill();
        ctx.stroke();

        // Shirt color dot
        ctx.fillStyle = colorInfo.hex;
        ctx.beginPath();
        ctx.arc(px + 10, py + pillH / 2, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#e0f2fe";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(label, px + 18, py + pillH / 2 + 0.5);

        // Health bar for practice target
        if (t.kind === "practice") {
          const barW = Math.min(bw, 76);
          const barX = bx + (bw - barW) / 2;
          const barY = by + bh + 6;
          ctx.fillStyle = "rgba(0,0,0,0.6)";
          ctx.fillRect(barX, barY, barW, 5);
          ctx.fillStyle = t.hp > 40 ? "#22c55e" : "#ef4444";
          ctx.fillRect(barX, barY, barW * Math.max(0, t.hp / t.maxHp), 5);
        }

        ctx.restore();
      }
    }

    _drawPracticeSilhouette(ctx, t, accentHex) {
      const cx = t.x + t.w * 0.5;
      const headR = t.w * 0.2;
      const headY = t.y + headR + t.h * 0.04;
      const torsoTop = headY + headR + 4;
      const torsoH = t.h * 0.42;

      ctx.save();
      ctx.globalAlpha = 0.88;
      // Outer holographic glow
      ctx.shadowColor = t.hitFlash > 0 ? "#ffffff" : accentHex;
      ctx.shadowBlur = t.hitFlash > 0 ? 18 : 10;

      // Head
      ctx.fillStyle = t.hitFlash > 0 ? "#ffffff" : "#1e293b";
      ctx.strokeStyle = t.hitFlash > 0 ? "#ffffff" : accentHex;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, headY, headR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Tactical torso vest (colored by shirtColor)
      ctx.fillStyle = t.hitFlash > 0 ? "#ffffff" : accentHex;
      ctx.beginPath();
      ctx.roundRect(t.x + t.w * 0.16, torsoTop, t.w * 0.68, torsoH, 8);
      ctx.fill();
      ctx.stroke();

      // Center bullseye marker on torso
      ctx.strokeStyle = "rgba(255,255,255,0.8)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, torsoTop + torsoH * 0.45, t.w * 0.13, 0, Math.PI * 2);
      ctx.stroke();

      // Legs
      ctx.fillStyle = "#1e293b";
      const legTop = torsoTop + torsoH + 3;
      const legH = Math.max(12, t.y + t.h - legTop - 2);
      ctx.fillRect(t.x + t.w * 0.22, legTop, t.w * 0.22, legH);
      ctx.fillRect(t.x + t.w * 0.56, legTop, t.w * 0.22, legH);

      ctx.restore();
    }
  }

  window.SHIRT_COLORS = SHIRT_COLORS;
  window.AREngine = AREngine;
})();
