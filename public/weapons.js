// Weapon specs, AAA first-person weapon sprite renderer, muzzle VFX, tracers, smoke, shells, grenades & floating damage numbers
(function () {
  const WEAPONS = {
    pistol: {
      id: "pistol",
      name: "9mm Tactical",
      shortName: "9MM",
      auto: false,
      magSize: 12,
      reserveMax: Infinity,
      fireRateMs: 180,
      reloadMs: 1150,
      damage: 25,
      spreadRadiusPx: 22,
      recoilKick: 1.0,
      asset: "/assets/gun-pistol.png",
      // Anchor & muzzle offsets relative to sprite box (0..1)
      scaleW: 0.41,
      offsetX: 0.56,
      offsetY: 0.99,
      muzzleNorm: [0.06, 0.14],
      ejectNorm: [0.36, 0.18],
      adsAsset: "/assets/gun-pistol-ads.png",
      adsSight: [0.5, 248 / 720],
      adsZoom: 1.2,
      adsSpreadMul: 0.55,
    },
    rifle: {
      id: "rifle",
      name: "M4 Carbine",
      shortName: "M4",
      auto: true,
      magSize: 30,
      reserveMax: 90,
      fireRateMs: 105,
      reloadMs: 1650,
      damage: 18,
      spreadRadiusPx: 30,
      recoilKick: 0.72,
      asset: "/assets/gun-rifle.png",
      scaleW: 0.56,
      offsetX: 0.49,
      offsetY: 1.01,
      muzzleNorm: [0.03, 0.24],
      ejectNorm: [0.58, 0.52],
      adsAsset: "/assets/gun-rifle-ads.png",
      adsSight: [0.5, 198 / 720],
      adsZoom: 1.35,
      adsSpreadMul: 0.5,
      adsWindow: [487 / 1280, 37 / 720, 793 / 1280, 359 / 720],
    },
    shotgun: {
      id: "shotgun",
      name: "12-Gauge Pump",
      shortName: "12G",
      auto: false,
      magSize: 6,
      reserveMax: 24,
      fireRateMs: 780,
      reloadMs: 1850,
      damageClose: 45,
      damageMid: 28,
      closeRangeM: 4.5,
      spreadRadiusPx: 74,
      recoilKick: 1.65,
      asset: "/assets/gun-shotgun.png",
      scaleW: 0.56,
      offsetX: 0.48,
      offsetY: 1.01,
      muzzleNorm: [0.04, 0.09],
      ejectNorm: [0.54, 0.45],
      adsAsset: "/assets/gun-shotgun-ads.png",
      adsSight: [0.5, 193 / 720],
      adsZoom: 1.2,
      adsSpreadMul: 0.68,
    },
  };

  function loadImg(src) {
    const img = new Image();
    img.decoding = "async";
    img.src = src;
    return img;
  }

  class WeaponRenderer {
    constructor() {
      this.sprites = {
        pistol: loadImg(WEAPONS.pistol.asset),
        rifle: loadImg(WEAPONS.rifle.asset),
        shotgun: loadImg(WEAPONS.shotgun.asset),
        grenade: loadImg("/assets/grenade.png"),
        pistolAds: loadImg(WEAPONS.pistol.adsAsset),
        rifleAds: loadImg(WEAPONS.rifle.adsAsset),
        shotgunAds: loadImg(WEAPONS.shotgun.adsAsset),
      };
      this.adsKick = 0;

      this.recoil = 0;
      this.muzzleFlash = 0;
      this.muzzleSeed = 0;
      this.pumpProgress = 0;
      this.reloadProgress = 0;
      this.isReloading = false;
      this.reloadStart = 0;
      this.reloadDur = 1200;

      this.shells = [];
      this.tracers = [];
      this.smoke = [];
      this.flashSparks = [];
      this.embers = [];
      this.grenades = [];
      this.explosions = [];
      this.damageNumbers = [];
      this.shakeTime = 0;
      this.shakeIntensity = 0;
    }

    _getWeaponBox(weaponId, width, height) {
      const spec = WEAPONS[weaponId] || WEAPONS.pistol;
      const img = this.sprites[weaponId];
      const aspect = img && img.naturalWidth > 0 ? img.naturalHeight / img.naturalWidth : 0.6;
      const drawW = Math.min(width * spec.scaleW, height * 1.18);
      const drawH = drawW * aspect;
      const x = width * spec.offsetX;
      const y = height * spec.offsetY - drawH;
      return { x, y, w: drawW, h: drawH, spec, img };
    }

    triggerFire(weaponId, width, height, adsAmount) {
      const ads = Math.max(0, Math.min(1, adsAmount || 0));
      this.adsKick = Math.min(1.4, this.adsKick + (weaponId === "shotgun" ? 1.3 : 1.0));
      const spec = WEAPONS[weaponId] || WEAPONS.pistol;
      this.recoil = Math.min(1.6, this.recoil + spec.recoilKick);
      this.muzzleFlash = 1.0;
      this.muzzleSeed = Math.random() * Math.PI * 2;

      if (weaponId === "shotgun") {
        this.pumpProgress = 1.0;
        this.addShake(0.2, 10);
      } else if (weaponId === "rifle") {
        this.addShake(0.08, 3.8);
      } else {
        this.addShake(0.09, 4.8);
      }

      const box = this._getWeaponBox(weaponId, width, height);
      let mx = box.x + box.w * spec.muzzleNorm[0];
      let my = box.y + box.h * spec.muzzleNorm[1];
      let ex = box.x + box.w * spec.ejectNorm[0];
      let ey = box.y + box.h * spec.ejectNorm[1];
      if (ads > 0.5) {
        const lay = this._getAdsLayout(weaponId, width, height);
        mx = width * 0.5;
        my = height * 0.5 + (weaponId === "rifle" ? 10 : weaponId === "shotgun" ? 26 : 30) * (lay.s / 0.6);
        ex = width * 0.5 + width * 0.2;
        ey = height * 0.72;
      }

      // Bullet tracer(s) from barrel tip toward center crosshair
      const tracerCount = weaponId === "shotgun" ? 5 : 1;
      for (let i = 0; i < tracerCount; i++) {
        const spread = weaponId === "shotgun" ? 58 : weaponId === "rifle" ? 14 : 6;
        this.tracers.push({
          x1: mx,
          y1: my,
          x2: width * 0.5 + (Math.random() - 0.5) * spread,
          y2: height * 0.5 + (Math.random() - 0.5) * spread,
          life: 0.085,
          maxLife: 0.085,
        });
      }

      // Volumetric muzzle smoke puffs drifting upward
      for (let i = 0; i < (weaponId === "shotgun" ? 4 : 2); i++) {
        this.smoke.push({
          x: mx + (Math.random() - 0.5) * 10,
          y: my + (Math.random() - 0.5) * 8,
          vx: -18 - Math.random() * 24,
          vy: -36 - Math.random() * 34,
          r: 10 + Math.random() * 10,
          grow: 28 + Math.random() * 18,
          alpha: 0.28,
          life: 0.55 + Math.random() * 0.3,
          maxLife: 0.85,
        });
      }

      // Hot sparks flung from the muzzle
      const sparkN = weaponId === "shotgun" ? 9 : weaponId === "rifle" ? 6 : 4;
      for (let i = 0; i < sparkN; i++) {
        const ang = -Math.PI * 0.75 + (Math.random() - 0.5) * 1.6;
        const sp = 140 + Math.random() * 260;
        this.flashSparks.push({ x: mx, y: my, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 0.12 + Math.random() * 0.14, maxLife: 0.26 });
      }
      if (this.flashSparks.length > 40) this.flashSparks.splice(0, this.flashSparks.length - 40);

      // Eject spinning brass shell (or red 12G hull)
      this.shells.push({
        x: ex,
        y: ey,
        vx: 150 + Math.random() * 115,
        vy: -195 - Math.random() * 95,
        rot: Math.random() * Math.PI,
        vrot: 12 + Math.random() * 14,
        isShotgun: weaponId === "shotgun",
        life: 0.75,
      });
    }

    // Placement of the straight-on ADS sprite so its sight point lands on screen center
    _getAdsLayout(weaponId, width, height) {
      const spec = WEAPONS[weaponId] || WEAPONS.pistol;
      const img = this.sprites[weaponId + "Ads"];
      const iw = img && img.naturalWidth > 0 ? img.naturalWidth : 1280;
      const ih = img && img.naturalHeight > 0 ? img.naturalHeight : 720;
      const s = Math.max(height / ih, width / iw) * 1.12;
      const dw = iw * s;
      const dh = ih * s;
      const x = width * 0.5 - spec.adsSight[0] * dw;
      const y = height * 0.5 - spec.adsSight[1] * dh;
      return { x, y, w: dw, h: dh, s, img, spec };
    }

    drawAdsVignette(ctx, width, height, ads) {
      if (ads <= 0.01) return;
      ctx.save();
      const r0 = Math.min(width, height) * 0.42;
      const r1 = Math.hypot(width, height) * 0.55;
      const g = ctx.createRadialGradient(width / 2, height / 2, r0, width / 2, height / 2, r1);
      g.addColorStop(0, "rgba(2, 6, 14, 0)");
      g.addColorStop(0.7, "rgba(2, 6, 14, " + (0.32 * ads) + ")");
      g.addColorStop(1, "rgba(0, 0, 0, " + (0.72 * ads) + ")");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    _drawAdsSightReticle(ctx, weaponId, width, height, alpha, lay) {
      if (alpha <= 0.01) return;
      const cx = width * 0.5;
      const cy = height * 0.5;
      const k = lay.s / 0.6;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (weaponId === "rifle") {
        const ring = 17 * k;
        ctx.shadowColor = "rgba(255, 40, 40, 0.9)";
        ctx.shadowBlur = 7;
        ctx.strokeStyle = "rgba(255, 48, 48, 0.92)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, cy, ring, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = "#ff2a2a";
        ctx.beginPath();
        ctx.arc(cx, cy, 2.1, 0, Math.PI * 2);
        ctx.fill();
      } else if (weaponId === "pistol") {
        ctx.shadowColor = "rgba(90, 255, 170, 0.95)";
        ctx.shadowBlur = 6;
        ctx.fillStyle = "#6dffb0";
        const dot = (x, y, r) => {
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        };
        dot(cx, cy + 7 * k, 2.6 * k);
        dot(cx - 21 * k, cy + 5 * k, 2.3 * k);
        dot(cx + 21 * k, cy + 5 * k, 2.3 * k);
      } else {
        ctx.shadowColor = "rgba(255, 60, 40, 0.95)";
        ctx.shadowBlur = 8;
        ctx.fillStyle = "#ff3b2f";
        ctx.beginPath();
        ctx.arc(cx, cy, 3.2 * k, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    drawAdsWeapon(ctx, weaponId, width, height, now, ads) {
      if (ads <= 0.001) return;
      const lay = this._getAdsLayout(weaponId, width, height);
      const e = ads * ads * (3 - 2 * ads);
      const swayX = Math.sin(now * 0.0019) * 1.6 * e;
      const swayY = Math.cos(now * 0.0037) * 1.2 * e;
      const kick = this.adsKick;
      const rise = (1 - e) * height * 0.42;
      const recoilUp = kick * (weaponId === "shotgun" ? 16 : 9);
      const recoilScale = 1 + kick * 0.035;

      ctx.save();
      ctx.globalAlpha = Math.min(1, ads * 1.35);
      ctx.translate(width * 0.5 + swayX, height * 0.5 + swayY + rise - recoilUp * 0.35);
      ctx.scale(recoilScale, recoilScale);
      ctx.translate(-width * 0.5, -height * 0.5 + recoilUp);
      ctx.rotate(kick * (weaponId === "shotgun" ? -0.012 : -0.006));

      const img = lay.img;
      if (img && img.complete && img.naturalWidth > 0) {
        if (weaponId === "rifle" && lay.spec.adsWindow) {
          const [wx0, wy0, wx1, wy1] = lay.spec.adsWindow;
          ctx.save();
          ctx.fillStyle = "rgba(120, 210, 255, 0.11)";
          const gx = lay.x + wx0 * lay.w;
          const gy = lay.y + wy0 * lay.h;
          const gw = (wx1 - wx0) * lay.w;
          const gh = (wy1 - wy0) * lay.h;
          ctx.beginPath();
          ctx.roundRect(gx, gy, gw, gh, 10 * lay.s);
          ctx.fill();
          ctx.restore();
        }
        ctx.drawImage(img, lay.x, lay.y, lay.w, lay.h);
      } else {
        ctx.fillStyle = "rgba(20, 26, 36, 0.9)";
        ctx.fillRect(width * 0.42, height * 0.55, width * 0.16, height * 0.45);
      }

      if (this.muzzleFlash > 0.04) {
        const my = height * 0.5 + (weaponId === "rifle" ? 10 : weaponId === "shotgun" ? -2 : 4) * (lay.s / 0.6);
        this._drawMuzzleFlash(ctx, width * 0.5, my, (weaponId === "shotgun" ? 30 : 22) * (lay.s / 0.6));
      }
      ctx.restore();

      this._drawAdsSightReticle(ctx, weaponId, width, height, Math.max(0, (ads - 0.55) / 0.45), lay);
    }

    addDamageNumber(x, y, text, isKill) {
      this.damageNumbers.push({
        x: x + (Math.random() - 0.5) * 26,
        y,
        vy: -58,
        text: String(text),
        isKill: Boolean(isKill),
        life: isKill ? 1.05 : 0.72,
        maxLife: isKill ? 1.05 : 0.72,
      });
    }

    startReload(durationMs) {
      this.isReloading = true;
      this.reloadStart = performance.now();
      this.reloadDur = durationMs;
      this.reloadProgress = 0;
    }

    cancelReload() {
      this.isReloading = false;
      this.reloadProgress = 0;
    }

    launchGrenade(width, height, onDetonate) {
      const startX = width * 0.8;
      const startY = height * 0.86;
      const endX = width * 0.5 + (Math.random() - 0.5) * 44;
      const endY = height * 0.52 + (Math.random() - 0.5) * 26;
      this.grenades.push({
        startX,
        startY,
        endX,
        endY,
        elapsed: 0,
        fuse: 1.5,
        onDetonate,
      });
    }

    addShake(durationSec, intensity) {
      this.shakeTime = Math.max(this.shakeTime, durationSec);
      this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    }

    getShakeOffset() {
      if (this.shakeTime <= 0) return { x: 0, y: 0 };
      return {
        x: (Math.random() - 0.5) * 2 * this.shakeIntensity,
        y: (Math.random() - 0.5) * 2 * this.shakeIntensity,
      };
    }

    update(dt, now) {
      this.recoil = Math.max(0, this.recoil - dt * 6.8);
      this.adsKick = Math.max(0, this.adsKick - dt * 7.5);
      this.muzzleFlash = Math.max(0, this.muzzleFlash - dt * 15);
      this.pumpProgress = Math.max(0, this.pumpProgress - dt * 2.2);

      if (this.isReloading) {
        this.reloadProgress = Math.min(1, (now - this.reloadStart) / this.reloadDur);
        if (this.reloadProgress >= 1) {
          this.isReloading = false;
          this.reloadProgress = 0;
        }
      }

      if (this.shakeTime > 0) {
        this.shakeTime = Math.max(0, this.shakeTime - dt);
        this.shakeIntensity *= Math.pow(0.08, dt);
      }

      for (let i = this.tracers.length - 1; i >= 0; i--) {
        this.tracers[i].life -= dt;
        if (this.tracers[i].life <= 0) this.tracers.splice(i, 1);
      }

      for (let i = this.smoke.length - 1; i >= 0; i--) {
        const p = this.smoke[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.r += p.grow * dt;
        p.life -= dt;
        if (p.life <= 0) this.smoke.splice(i, 1);
      }

      for (let i = this.embers.length - 1; i >= 0; i--) {
        const e = this.embers[i];
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.vy += 420 * dt;
        e.life -= dt;
        if (e.life <= 0) this.embers.splice(i, 1);
      }

      for (let i = this.flashSparks.length - 1; i >= 0; i--) {
        const p = this.flashSparks[i];
        p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 380 * dt; p.vx *= 0.96;
        p.life -= dt;
        if (p.life <= 0) this.flashSparks.splice(i, 1);
      }
      for (let i = this.shells.length - 1; i >= 0; i--) {
        const s = this.shells[i];
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vy += 900 * dt;
        s.rot += s.vrot * dt;
        s.life -= dt;
        if (s.life <= 0) this.shells.splice(i, 1);
      }

      for (let i = this.damageNumbers.length - 1; i >= 0; i--) {
        const d = this.damageNumbers[i];
        d.y += d.vy * dt;
        d.vy *= Math.pow(0.25, dt);
        d.life -= dt;
        if (d.life <= 0) this.damageNumbers.splice(i, 1);
      }

      for (let i = this.grenades.length - 1; i >= 0; i--) {
        const g = this.grenades[i];
        g.elapsed += dt;
        if (g.elapsed >= g.fuse) {
          this.grenades.splice(i, 1);
          this.explosions.push({ x: g.endX, y: g.endY, elapsed: 0, duration: 0.85 });
          // Spawn glowing embers & dark blast smoke
          for (let k = 0; k < 26; k++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 120 + Math.random() * 340;
            this.embers.push({
              x: g.endX,
              y: g.endY,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 90,
              size: 2 + Math.random() * 3,
              life: 0.5 + Math.random() * 0.45,
              maxLife: 0.95,
            });
          }
          for (let k = 0; k < 6; k++) {
            this.smoke.push({
              x: g.endX + (Math.random() - 0.5) * 40,
              y: g.endY + (Math.random() - 0.5) * 30,
              vx: (Math.random() - 0.5) * 50,
              vy: -55 - Math.random() * 55,
              r: 26 + Math.random() * 20,
              grow: 65,
              alpha: 0.5,
              life: 0.9 + Math.random() * 0.4,
              maxLife: 1.3,
              dark: true,
            });
          }
          this.addShake(0.48, 20);
          if (typeof g.onDetonate === "function") g.onDetonate();
        }
      }

      for (let i = this.explosions.length - 1; i >= 0; i--) {
        const ex = this.explosions[i];
        ex.elapsed += dt;
        if (ex.elapsed >= ex.duration) this.explosions.splice(i, 1);
      }
    }

    drawEffects(ctx, width, height) {
      // Bullet tracers
      for (const tr of this.tracers) {
        const a = Math.max(0, tr.life / tr.maxLife);
        ctx.save();
        const grad = ctx.createLinearGradient(tr.x1, tr.y1, tr.x2, tr.y2);
        grad.addColorStop(0, "rgba(255, 210, 120, 0)");
        grad.addColorStop(0.55, `rgba(255, 225, 140, ${a * 0.85})`);
        grad.addColorStop(1, `rgba(255, 255, 240, ${a})`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(tr.x1, tr.y1);
        ctx.lineTo(tr.x2, tr.y2);
        ctx.stroke();
        ctx.restore();
      }

      // Smoke puffs
      for (const p of this.smoke) {
        const a = Math.max(0, (p.life / p.maxLife) * p.alpha);
        ctx.save();
        const grad = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.r);
        if (p.dark) {
          grad.addColorStop(0, `rgba(35, 38, 44, ${a})`);
          grad.addColorStop(1, "rgba(20, 22, 26, 0)");
        } else {
          grad.addColorStop(0, `rgba(215, 225, 238, ${a})`);
          grad.addColorStop(1, "rgba(180, 195, 215, 0)");
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Flying frag grenades (using crisp generated PNG sprite)
      const gImg = this.sprites.grenade;
      for (const g of this.grenades) {
        const t = Math.min(1, g.elapsed / g.fuse);
        const flightT = Math.min(1, t / 0.68);
        const x = g.startX + (g.endX - g.startX) * flightT;
        const arc = Math.sin(flightT * Math.PI) * (height * 0.34);
        const y = g.startY + (g.endY - g.startY) * flightT - arc;
        const scale = 1.25 - flightT * 0.68;

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(t * 14);
        ctx.scale(scale, scale);

        if (gImg && gImg.complete && gImg.naturalWidth > 0) {
          const gw = 38;
          const gh = gw * (gImg.naturalHeight / gImg.naturalWidth);
          ctx.drawImage(gImg, -gw / 2, -gh / 2, gw, gh);
        } else {
          ctx.fillStyle = "#3f5338";
          ctx.beginPath();
          ctx.ellipse(0, 2, 13, 16, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        // Blinking red/amber tactical fuse spark
        const pulse = 0.5 + 0.5 * Math.sin(g.elapsed * 34);
        const sparkGrad = ctx.createRadialGradient(4, -22, 1, 4, -22, 11 + pulse * 6);
        sparkGrad.addColorStop(0, "rgba(255, 255, 220, 0.95)");
        sparkGrad.addColorStop(0.4, `rgba(255, 90, 30, ${0.75 + pulse * 0.25})`);
        sparkGrad.addColorStop(1, "rgba(255, 40, 0, 0)");
        ctx.fillStyle = sparkGrad;
        ctx.beginPath();
        ctx.arc(4, -22, 11 + pulse * 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Fuse countdown pill
        const rem = Math.max(0, g.fuse - g.elapsed);
        ctx.save();
        ctx.font = "800 12px ui-monospace, monospace";
        ctx.fillStyle = rem < 0.45 ? "#ff4d4d" : "#ffd166";
        ctx.textAlign = "center";
        ctx.fillText(rem.toFixed(1) + "s", x, y - 34 * scale);
        ctx.restore();
      }

      // Explosions
      for (const ex of this.explosions) {
        const t = ex.elapsed / ex.duration;
        const maxR = Math.min(width, height) * 0.62;
        const r = maxR * (0.22 + Math.pow(t, 0.65) * 0.95);
        const alpha = Math.max(0, 1 - t);

        ctx.save();
        if (t < 0.22) {
          ctx.fillStyle = `rgba(255, 225, 165, ${(0.22 - t) * 1.6})`;
          ctx.fillRect(0, 0, width, height);
        }

        const grad = ctx.createRadialGradient(ex.x, ex.y, r * 0.06, ex.x, ex.y, r);
        grad.addColorStop(0, `rgba(255, 255, 230, ${alpha})`);
        grad.addColorStop(0.28, `rgba(255, 155, 35, ${alpha * 0.92})`);
        grad.addColorStop(0.62, `rgba(205, 50, 15, ${alpha * 0.55})`);
        grad.addColorStop(1, "rgba(20, 20, 20, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, r, 0, Math.PI * 2);
        ctx.fill();

        // Shockwave distortion ring
        ctx.strokeStyle = `rgba(255, 240, 200, ${alpha * 0.85})`;
        ctx.lineWidth = Math.max(1.5, 8 * (1 - t));
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, r * 1.18, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Glowing embers
      for (const e of this.embers) {
        const a = Math.max(0, e.life / e.maxLife);
        ctx.fillStyle = `rgba(255, ${Math.floor(150 + a * 90)}, 40, ${a})`;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // Hot muzzle sparks (short glowing streaks)
      for (const p of this.flashSparks) {
        const a = Math.max(0, p.life / p.maxLife);
        ctx.strokeStyle = "rgba(255, " + Math.floor(170 + 70 * a) + ", " + Math.floor(60 + 120 * a) + ", " + a + ")";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025);
        ctx.stroke();
      }

      // Spinning metallic shell casings
      for (const s of this.shells) {
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.rot);
        if (s.isShotgun) {
          ctx.fillStyle = "#dc2626";
          ctx.fillRect(-8, -3.5, 11, 7);
          ctx.fillStyle = "#facc15";
          ctx.fillRect(3, -3.5, 4.5, 7);
          ctx.fillStyle = "rgba(255,255,255,0.45)";
          ctx.fillRect(-7, -2.5, 9, 1.5);
        } else {
          const cg = ctx.createLinearGradient(0, -2.2, 0, 2.2);
          cg.addColorStop(0, "#fff3b0");
          cg.addColorStop(0.35, "#e0b23a");
          cg.addColorStop(0.7, "#9a6f14");
          cg.addColorStop(1, "#f6d36b");
          ctx.fillStyle = cg;
          ctx.fillRect(-6, -2.2, 12, 4.4);
          ctx.fillStyle = "#7a5610";
          ctx.fillRect(-6.6, -2.2, 1.2, 4.4);
          ctx.fillStyle = "rgba(255,255,255,0.75)";
          ctx.fillRect(-5, -1.6, 10, 0.9);
        }
        ctx.restore();
      }

      // Floating damage numbers
      for (const d of this.damageNumbers) {
        const a = Math.max(0, Math.min(1, d.life / d.maxLife));
        ctx.save();
        ctx.font = d.isKill
          ? "900 18px -apple-system, BlinkMacSystemFont, sans-serif"
          : "900 15px ui-monospace, SFMono-Regular, monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = d.isKill ? `rgba(250, 204, 21, ${a})` : `rgba(255, 90, 90, ${a})`;
        ctx.strokeStyle = `rgba(5, 10, 20, ${a * 0.9})`;
        ctx.lineWidth = 3.5;
        ctx.strokeText(d.text, d.x, d.y);
        ctx.fillText(d.text, d.x, d.y);
        ctx.restore();
      }
    }

    drawWeapon(ctx, weaponId, width, height, now, ads) {
      const a = Math.max(0, Math.min(1, ads || 0));
      if (a >= 0.999) return;
      const swayX = Math.sin(now * 0.0021) * 5;
      const swayY = Math.cos(now * 0.0042) * 3.5;

      const reloadDip = this.isReloading
        ? Math.sin(this.reloadProgress * Math.PI) * (height * 0.28)
        : 0;
      const reloadTilt = this.isReloading ? Math.sin(this.reloadProgress * Math.PI) * 0.34 : 0;

      // Subtle pump kick for shotgun
      const pumpBack = weaponId === "shotgun" ? Math.sin(this.pumpProgress * Math.PI) * 14 : 0;

      const recoilY = this.recoil * 16 + pumpBack * 0.35;
      const recoilX = this.recoil * 12 + pumpBack * 0.6;
      const recoilRot = this.recoil * 0.085;

      const box = this._getWeaponBox(weaponId, width, height);
      const { x, y, w, h, spec, img } = box;

      const pivotX = x + w * 0.78;
      const pivotY = y + h * 0.85;

      ctx.save();
      if (a > 0) {
        ctx.globalAlpha = 1 - a;
        ctx.translate(a * width * 0.06, a * height * 0.3);
      }
      ctx.translate(pivotX + swayX + recoilX, pivotY + swayY + recoilY + reloadDip);
      ctx.rotate(recoilRot + reloadTilt + this.recoil * 0.02 * Math.sin(this.recoil * 9));
      ctx.translate(-pivotX, -pivotY);
      // Slide / bolt blowback: gun body snaps back along its axis on firing
      const blow = this.recoil * (weaponId === "pistol" ? 9 : 5);
      ctx.translate(blow * 0.8, blow * 0.6);

      // Muzzle flash behind/at barrel tip
      const mx = x + w * spec.muzzleNorm[0];
      const my = y + h * spec.muzzleNorm[1];
      this._drawMuzzleFlash(ctx, mx, my, weaponId === "shotgun" ? 84 : weaponId === "rifle" ? 64 : 52);

      if (img && img.complete && img.naturalWidth > 0) {
        // Subtle tactical drop shadow for depth over real camera feed
        ctx.save();
        ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 8;
        ctx.drawImage(img, x, y, w, h);
        ctx.restore();

        // Warm specular muzzle-flash glint sweeping across the receiver
        if (this.muzzleFlash > 0.08) {
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          const sx0 = x + w * (0.25 + 0.3 * (1 - this.muzzleFlash));
          const sg = ctx.createLinearGradient(sx0, y + h * 0.2, sx0 + w * 0.22, y + h * 0.55);
          sg.addColorStop(0, "rgba(255, 210, 130, 0)");
          sg.addColorStop(0.5, "rgba(255, 225, 160, " + this.muzzleFlash * 0.28 + ")");
          sg.addColorStop(1, "rgba(255, 210, 130, 0)");
          ctx.fillStyle = sg;
          ctx.fillRect(x, y, w, h);
          const lightR = w * 0.48;
          const lg = ctx.createRadialGradient(mx, my, 4, mx + w * 0.14, my + h * 0.1, lightR);
          lg.addColorStop(0, `rgba(255, 190, 80, ${this.muzzleFlash * 0.45})`);
          lg.addColorStop(1, "rgba(255, 120, 20, 0)");
          ctx.fillStyle = lg;
          ctx.fillRect(x, y, w, h);
          ctx.restore();
        }
      } else {
        // Ultra-fast loading fallback silhouette
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(x + w * 0.15, y + h * 0.3, w * 0.75, h * 0.4);
      }

      ctx.restore();
    }

    _drawMuzzleFlash(ctx, x, y, size) {
      if (this.muzzleFlash <= 0.04) return;
      const a = this.muzzleFlash;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(this.muzzleSeed);

      // Outer orange/amber bloom
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, size * 1.65);
      glow.addColorStop(0, `rgba(255, 255, 235, ${a})`);
      glow.addColorStop(0.32, `rgba(255, 185, 55, ${a * 0.9})`);
      glow.addColorStop(0.68, `rgba(255, 95, 15, ${a * 0.42})`);
      glow.addColorStop(1, "rgba(255, 60, 0, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, size * 1.65, 0, Math.PI * 2);
      ctx.fill();

      // Dynamic multi-spike hot plasma core
      ctx.fillStyle = `rgba(255, 252, 230, ${a})`;
      ctx.beginPath();
      const spikes = 9;
      for (let i = 0; i < spikes * 2; i++) {
        const rad = i % 2 === 0 ? size * (0.78 + ((i * 7) % 5) * 0.12) : size * 0.22;
        const ang = (i * Math.PI) / spikes;
        const px = Math.cos(ang) * rad;
        const py = Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();

      // Fiery elongated petals licking out along the barrel axis (up-left in hip view)
      ctx.globalCompositeOperation = "lighter";
      const petals = 4;
      for (let i = 0; i < petals; i++) {
        const ang = -Math.PI * 0.72 + (i - (petals - 1) / 2) * 0.42 + Math.sin(this.muzzleSeed * 3 + i) * 0.12;
        const len = size * (0.9 + 0.35 * ((i * 3) % 3) / 2) * (0.6 + 0.4 * a);
        const wdt = size * 0.16;
        ctx.save();
        ctx.rotate(ang);
        const pg = ctx.createLinearGradient(0, 0, len, 0);
        pg.addColorStop(0, "rgba(255, 250, 220, " + a * 0.95 + ")");
        pg.addColorStop(0.45, "rgba(255, 170, 40, " + a * 0.75 + ")");
        pg.addColorStop(1, "rgba(255, 70, 10, 0)");
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.moveTo(0, -wdt);
        ctx.quadraticCurveTo(len * 0.6, -wdt * 0.7, len, 0);
        ctx.quadraticCurveTo(len * 0.6, wdt * 0.7, 0, wdt);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  window.WEAPONS = WEAPONS;
  window.WeaponRenderer = WeaponRenderer;
})();
