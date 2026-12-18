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
      if (this.practiceMode) {
        if (this.practiceTargets.length < 3) {
          this.practiceTargets.push(
            this.respawnSinglePracticeTarget(width, height, this.practiceTargets.length)
          );
        }
        const padX = width * 0.08;
        const minY = height * 0.16;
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
          t.hitFlash = Math.max(0, t.hitFlash - dt * 5.5);
        }
      }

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
      } catch {}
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
      const horizonY = height * 0.56;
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
      this._drawCoverBarrier(ctx, width * 0.06, horizonY - 54, 92, 82, true);
      this._drawCoverBarrier(ctx, width * 0.82, horizonY - 62, 102, 90, false);
      this._drawCoverBarrier(ctx, width * 0.42, horizonY - 30, 128, 48, true);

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

      for (const t of targets) {
        const colorInfo = SHIRT_COLORS[t.shirtColor] || SHIRT_COLORS.red;

        if (t.kind === "practice") {
          this._drawTacticalTarget(ctx, t, colorInfo.hex);
        }

        // Sleek animated AR lock-on brackets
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

        // 4 corner brackets with breathing lock-on pulse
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

        // Center chest lock-on diamond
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

        // Glassmorphic distance & callsign pill above bracket
        const distText = `> ${t.distanceM.toFixed(1)}m`;
        let label = distText;
        if (t.kind === "person" && opponents && opponents.length > 0) {
          const matched = opponents.find((o) => o.shirtColor === t.shirtColor);
          if (matched) label = `${matched.name} • ${distText}`;
        } else if (t.kind === "practice") {
          label = `${t.name} • ${distText}`;
        }

        ctx.shadowBlur = 0;
        ctx.font = "800 11px ui-monospace, SFMono-Regular, monospace";
        const textW = ctx.measureText(label).width;
        const pillW = textW + 26;
        const pillH = 22;
        const px = Math.max(8, Math.min(width - pillW - 8, bx + bw / 2 - pillW / 2));
        const py = Math.max(46, by - 32);

        ctx.fillStyle = "rgba(6, 13, 24, 0.84)";
        ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.roundRect(px, py, pillW, pillH, 6);
        ctx.fill();
        ctx.stroke();

        // Shirt color indicator dot
        ctx.fillStyle = colorInfo.hex;
        ctx.beginPath();
        ctx.arc(px + 10, py + pillH / 2, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#e0f2fe";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(label, px + 18, py + pillH / 2 + 0.5);

        // Segmented tactical health bar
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
      }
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
