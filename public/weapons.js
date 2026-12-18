// Weapon specifications, first-person canvas gun renderer, shell casings & frag grenade animations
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
      recoilKick: 0.75,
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
      recoilKick: 1.7,
    },
  };

  class WeaponRenderer {
    constructor() {
      this.recoil = 0;
      this.muzzleFlash = 0;
      this.muzzleSeed = 0;
      this.pumpProgress = 0;
      this.reloadProgress = 0; // 0 = idle, 0..1 = reloading
      this.isReloading = false;
      this.reloadStart = 0;
      this.reloadDur = 1200;
      this.shells = [];
      this.grenades = [];
      this.explosions = [];
      this.shakeTime = 0;
      this.shakeIntensity = 0;
    }

    triggerFire(weaponId, width, height) {
      const spec = WEAPONS[weaponId] || WEAPONS.pistol;
      this.recoil = Math.min(1.6, this.recoil + spec.recoilKick);
      this.muzzleFlash = 1.0;
      this.muzzleSeed = Math.random() * Math.PI * 2;
      if (weaponId === "shotgun") {
        this.pumpProgress = 1.0;
        this.addShake(0.18, 9);
      } else if (weaponId === "rifle") {
        this.addShake(0.08, 3.5);
      } else {
        this.addShake(0.09, 4.5);
      }

      // Eject brass shell casing (or red 12G hull for shotgun)
      const baseX = width * 0.74;
      const baseY = height * 0.72;
      this.shells.push({
        x: baseX,
        y: baseY,
        vx: 140 + Math.random() * 110,
        vy: -190 - Math.random() * 90,
        rot: Math.random() * Math.PI,
        vrot: 10 + Math.random() * 12,
        isShotgun: weaponId === "shotgun",
        life: 0.75,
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
      const startX = width * 0.78;
      const startY = height * 0.84;
      const endX = width * 0.5 + (Math.random() - 0.5) * 40;
      const endY = height * 0.52 + (Math.random() - 0.5) * 24;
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
      this.muzzleFlash = Math.max(0, this.muzzleFlash - dt * 16);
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

      // Shells
      for (let i = this.shells.length - 1; i >= 0; i--) {
        const s = this.shells[i];
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vy += 880 * dt;
        s.rot += s.vrot * dt;
        s.life -= dt;
        if (s.life <= 0) this.shells.splice(i, 1);
      }

      // Grenades
      for (let i = this.grenades.length - 1; i >= 0; i--) {
        const g = this.grenades[i];
        g.elapsed += dt;
        if (g.elapsed >= g.fuse) {
          this.grenades.splice(i, 1);
          this.explosions.push({
            x: g.endX,
            y: g.endY,
            elapsed: 0,
            duration: 0.65,
          });
          this.addShake(0.45, 18);
          if (typeof g.onDetonate === "function") g.onDetonate();
        }
      }

      // Explosions
      for (let i = this.explosions.length - 1; i >= 0; i--) {
        const ex = this.explosions[i];
        ex.elapsed += dt;
        if (ex.elapsed >= ex.duration) this.explosions.splice(i, 1);
      }
    }

    drawEffects(ctx, width, height) {
      // Flying grenades
      for (const g of this.grenades) {
        const t = Math.min(1, g.elapsed / g.fuse);
        const flightT = Math.min(1, t / 0.68);
        const x = g.startX + (g.endX - g.startX) * flightT;
        const arc = Math.sin(flightT * Math.PI) * (height * 0.34);
        const y = g.startY + (g.endY - g.startY) * flightT - arc;
        const scale = 1.35 - flightT * 0.72;

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(t * 14);
        ctx.scale(scale, scale);

        // Frag body (olive drab pineapple/M67 style)
        ctx.fillStyle = "#3a4d34";
        ctx.strokeStyle = "#1b2418";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 2, 13, 15, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Highlight & tactical band
        ctx.fillStyle = "#d4a62a";
        ctx.fillRect(-11, -3, 22, 4);
        ctx.fillStyle = "#7a8580";
        ctx.fillRect(-5, -18, 10, 7);

        // Fuse spark pulse
        const pulse = 0.5 + 0.5 * Math.sin(g.elapsed * 32);
        ctx.fillStyle = `rgba(255, ${Math.floor(140 + pulse * 115)}, 40, ${0.75 + pulse * 0.25})`;
        ctx.beginPath();
        ctx.arc(4, -19, 4 + pulse * 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Fuse countdown ring near grenade
        const rem = Math.max(0, g.fuse - g.elapsed);
        ctx.save();
        ctx.font = "700 12px ui-monospace, monospace";
        ctx.fillStyle = rem < 0.45 ? "#ff4d4d" : "#ffd166";
        ctx.textAlign = "center";
        ctx.fillText(rem.toFixed(1) + "s", x, y - 24 * scale);
        ctx.restore();
      }

      // Explosions
      for (const ex of this.explosions) {
        const t = ex.elapsed / ex.duration;
        const maxR = Math.min(width, height) * 0.55;
        const r = maxR * (0.25 + t * 0.9);
        const alpha = Math.max(0, 1 - t);

        ctx.save();
        // Screen blast flash
        if (t < 0.25) {
          ctx.fillStyle = `rgba(255, 220, 150, ${(0.25 - t) * 1.4})`;
          ctx.fillRect(0, 0, width, height);
        }

        // Fireball gradient
        const grad = ctx.createRadialGradient(ex.x, ex.y, r * 0.08, ex.x, ex.y, r);
        grad.addColorStop(0, `rgba(255, 250, 210, ${alpha})`);
        grad.addColorStop(0.35, `rgba(255, 130, 30, ${alpha * 0.85})`);
        grad.addColorStop(0.7, `rgba(190, 45, 15, ${alpha * 0.45})`);
        grad.addColorStop(1, "rgba(30, 30, 30, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, r, 0, Math.PI * 2);
        ctx.fill();

        // Shockwave ring
        ctx.strokeStyle = `rgba(255, 235, 190, ${alpha * 0.7})`;
        ctx.lineWidth = Math.max(1, 6 * (1 - t));
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, r * 1.15, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Ejected shell casings
      for (const s of this.shells) {
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.rot);
        if (s.isShotgun) {
          ctx.fillStyle = "#c92a2a";
          ctx.fillRect(-7, -3, 10, 6);
          ctx.fillStyle = "#d9a938";
          ctx.fillRect(3, -3, 4, 6);
        } else {
          ctx.fillStyle = "#e0b341";
          ctx.fillRect(-5, -2, 10, 4);
        }
        ctx.restore();
      }
    }

    drawWeapon(ctx, weaponId, width, height, now) {
      const swayX = Math.sin(now * 0.0022) * 5;
      const swayY = Math.cos(now * 0.0044) * 3.5;

      // Reload dip animation
      const reloadDip = this.isReloading
        ? Math.sin(this.reloadProgress * Math.PI) * (height * 0.24)
        : 0;
      const reloadTilt = this.isReloading ? Math.sin(this.reloadProgress * Math.PI) * 0.35 : 0;

      const recoilY = this.recoil * 18;
      const recoilX = this.recoil * 10;
      const recoilRot = this.recoil * 0.11;

      const scale = Math.min(width / 844, height / 390) * 1.05;
      const anchorX = width * 0.71 + swayX + recoilX;
      const anchorY = height * 0.99 + swayY + recoilY + reloadDip;

      ctx.save();
      ctx.translate(anchorX, anchorY);
      ctx.scale(scale, scale);
      ctx.rotate(recoilRot + reloadTilt);

      if (weaponId === "pistol") {
        this._drawPistol(ctx);
      } else if (weaponId === "rifle") {
        this._drawRifle(ctx);
      } else {
        this._drawShotgun(ctx);
      }

      ctx.restore();
    }

    _drawMuzzleFlash(ctx, x, y, size) {
      if (this.muzzleFlash <= 0.05) return;
      const a = this.muzzleFlash;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(this.muzzleSeed);

      // Outer glow
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, size * 1.5);
      glow.addColorStop(0, `rgba(255, 250, 210, ${a})`);
      glow.addColorStop(0.45, `rgba(255, 165, 35, ${a * 0.85})`);
      glow.addColorStop(1, "rgba(255, 90, 0, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, size * 1.5, 0, Math.PI * 2);
      ctx.fill();

      // Star spikes
      ctx.fillStyle = `rgba(255, 255, 230, ${a})`;
      ctx.beginPath();
      const spikes = 7;
      for (let i = 0; i < spikes * 2; i++) {
        const rad = i % 2 === 0 ? size * (0.9 + (i % 3) * 0.25) : size * 0.28;
        const ang = (i * Math.PI) / spikes;
        const px = Math.cos(ang) * rad;
        const py = Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    _drawPistol(ctx) {
      const slideBack = this.recoil * 16;
      this._drawMuzzleFlash(ctx, -138, -156, 46);

      // Gloved hand & forearm
      ctx.fillStyle = "#22262e";
      ctx.beginPath();
      ctx.moveTo(22, 10);
      ctx.lineTo(95, 10);
      ctx.lineTo(75, -88);
      ctx.lineTo(-10, -82);
      ctx.closePath();
      ctx.fill();

      // Polymer grip
      ctx.fillStyle = "#1a1e24";
      ctx.strokeStyle = "#39424e";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-26, -110);
      ctx.lineTo(32, -106);
      ctx.lineTo(55, 8);
      ctx.lineTo(-8, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Trigger guard
      ctx.strokeStyle = "#2a313b";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-24, -108);
      ctx.lineTo(-56, -102);
      ctx.lineTo(-48, -78);
      ctx.lineTo(-16, -80);
      ctx.stroke();

      // Lower frame / picatinny rail
      ctx.fillStyle = "#262c34";
      ctx.beginPath();
      ctx.moveTo(-125, -134);
      ctx.lineTo(32, -118);
      ctx.lineTo(30, -100);
      ctx.lineTo(-120, -118);
      ctx.closePath();
      ctx.fill();

      // Upper matte-steel slide (kicks back with recoil)
      ctx.save();
      ctx.translate(slideBack * 0.85, slideBack * 0.14);
      const slideGrad = ctx.createLinearGradient(-130, -175, -120, -128);
      slideGrad.addColorStop(0, "#636e7b");
      slideGrad.addColorStop(0.35, "#3a414a");
      slideGrad.addColorStop(1, "#1e2228");
      ctx.fillStyle = slideGrad;
      ctx.strokeStyle = "#111418";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-132, -166);
      ctx.lineTo(36, -148);
      ctx.lineTo(34, -116);
      ctx.lineTo(-128, -134);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Ejection port
      ctx.fillStyle = "#101317";
      ctx.fillRect(-52, -158, 34, 13);

      // Rear serrations
      ctx.strokeStyle = "rgba(255,255,255,0.18)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo(4 + i * 5, -146);
        ctx.lineTo(2 + i * 5, -123);
        ctx.stroke();
      }

      // Iron sights with tritium dots
      ctx.fillStyle = "#15181d";
      ctx.fillRect(-130, -174, 8, 9);
      ctx.fillRect(24, -156, 10, 9);
      ctx.fillStyle = "#39ff88";
      ctx.beginPath();
      ctx.arc(-126, -170, 2, 0, Math.PI * 2);
      ctx.arc(29, -152, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    _drawRifle(ctx) {
      this._drawMuzzleFlash(ctx, -238, -172, 56);

      // Stock / shoulder support
      ctx.fillStyle = "#1f242b";
      ctx.beginPath();
      ctx.moveTo(30, -90);
      ctx.lineTo(135, -60);
      ctx.lineTo(135, 10);
      ctx.lineTo(15, 10);
      ctx.closePath();
      ctx.fill();

      // Curved 30-rd magazine
      ctx.fillStyle = "#252a32";
      ctx.strokeStyle = "#121519";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-64, -96);
      ctx.lineTo(-32, -92);
      ctx.lineTo(-42, -16);
      ctx.lineTo(-76, -24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Barrel & flash hider
      ctx.fillStyle = "#2c333c";
      ctx.beginPath();
      ctx.moveTo(-234, -178);
      ctx.lineTo(-140, -164);
      ctx.lineTo(-140, -150);
      ctx.lineTo(-234, -164);
      ctx.closePath();
      ctx.fill();
      // Muzzle brake slots
      ctx.fillStyle = "#111519";
      ctx.fillRect(-238, -180, 14, 17);

      // Quad-rail handguard
      const railGrad = ctx.createLinearGradient(-160, -175, -160, -135);
      railGrad.addColorStop(0, "#4e5866");
      railGrad.addColorStop(0.5, "#2b313a");
      railGrad.addColorStop(1, "#181c22");
      ctx.fillStyle = railGrad;
      ctx.strokeStyle = "#111418";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-168, -172);
      ctx.lineTo(-56, -154);
      ctx.lineTo(-58, -120);
      ctx.lineTo(-166, -140);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Vent holes on handguard
      ctx.fillStyle = "#13171c";
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.ellipse(-148 + i * 24, -150 + i * 3.5, 6, 3.5, 0.15, 0, Math.PI * 2);
        ctx.fill();
      }

      // Upper & lower receiver
      ctx.fillStyle = "#323944";
      ctx.beginPath();
      ctx.moveTo(-66, -156);
      ctx.lineTo(54, -138);
      ctx.lineTo(50, -86);
      ctx.lineTo(-68, -104);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Red-dot holo optic on top rail
      ctx.fillStyle = "#1d2229";
      ctx.fillRect(-38, -184, 54, 30);
      ctx.strokeStyle = "#4c5664";
      ctx.strokeRect(-38, -184, 54, 30);
      ctx.fillStyle = "rgba(0, 210, 255, 0.25)";
      ctx.fillRect(-30, -178, 38, 18);
      ctx.fillStyle = "#ff3b3b";
      ctx.beginPath();
      ctx.arc(-11, -169, 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Grip
      ctx.fillStyle = "#1a1e24";
      ctx.beginPath();
      ctx.moveTo(4, -92);
      ctx.lineTo(36, -86);
      ctx.lineTo(58, 10);
      ctx.lineTo(18, 10);
      ctx.closePath();
      ctx.fill();
    }

    _drawShotgun(ctx) {
      const pumpOffset = Math.sin(this.pumpProgress * Math.PI) * 28;
      this._drawMuzzleFlash(ctx, -242, -176, 72);

      // Stock
      ctx.fillStyle = "#2b2520";
      ctx.beginPath();
      ctx.moveTo(22, -105);
      ctx.lineTo(138, -56);
      ctx.lineTo(138, 12);
      ctx.lineTo(6, 12);
      ctx.closePath();
      ctx.fill();

      // Heavy ventilated barrel
      const barGrad = ctx.createLinearGradient(-230, -188, -230, -160);
      barGrad.addColorStop(0, "#6e7782");
      barGrad.addColorStop(0.5, "#3a4048");
      barGrad.addColorStop(1, "#1b1f24");
      ctx.fillStyle = barGrad;
      ctx.beginPath();
      ctx.moveTo(-240, -184);
      ctx.lineTo(-42, -152);
      ctx.lineTo(-44, -132);
      ctx.lineTo(-240, -164);
      ctx.closePath();
      ctx.fill();

      // Under-barrel tube magazine
      ctx.fillStyle = "#252a30";
      ctx.beginPath();
      ctx.moveTo(-222, -162);
      ctx.lineTo(-44, -132);
      ctx.lineTo(-46, -118);
      ctx.lineTo(-222, -148);
      ctx.closePath();
      ctx.fill();

      // Ribbed pump forend (animates back and forth after shot)
      ctx.save();
      ctx.translate(pumpOffset, pumpOffset * 0.16);
      ctx.fillStyle = "#3b2c20";
      ctx.strokeStyle = "#18110c";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-175, -156);
      ctx.lineTo(-96, -142);
      ctx.lineTo(-98, -112);
      ctx.lineTo(-177, -126);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Pump grip ribs
      ctx.strokeStyle = "rgba(0,0,0,0.45)";
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo(-166 + i * 12, -152 + i * 2);
        ctx.lineTo(-168 + i * 12, -126 + i * 2);
        ctx.stroke();
      }
      ctx.restore();

      // Receiver
      ctx.fillStyle = "#2d333b";
      ctx.strokeStyle = "#121519";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-54, -156);
      ctx.lineTo(44, -136);
      ctx.lineTo(38, -88);
      ctx.lineTo(-56, -108);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Brass bead front sight
      ctx.fillStyle = "#ff5533";
      ctx.beginPath();
      ctx.arc(-235, -186, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  window.WEAPONS = WEAPONS;
  window.WeaponRenderer = WeaponRenderer;
})();
