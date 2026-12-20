// Main game controller: HUD, Lobby, WebSocket multiplayer, Solo Practice & 60fps loop
(function () {
  const $ = (id) => document.getElementById(id);

  const videoEl = $("camera-video");
  const canvas = $("game-canvas");
  const ctx = canvas.getContext("2d");

  const hudEl = $("hud");
  const lobbyOverlay = $("lobby-overlay");
  const lobbyHome = $("lobby-home");
  const lobbyRoom = $("lobby-room");
  const endOverlay = $("end-overlay");
  const respawnOverlay = $("respawn-overlay");
  const damageVignette = $("damage-vignette");
  const portraitBanner = $("portrait-banner");
  const toastEl = $("toast");

  const state = {
    screen: "lobby", // "lobby" | "playing" | "ended"
    isSolo: false,
    playerName: localStorage.getItem("deadaim_name") || "Player 1",
    shirtColor: localStorage.getItem("deadaim_color") || "red",
    selectedMode: "1v1",

    // Multiplayer
    ws: null,
    playerId: null,
    reconnectToken: null,
    room: null,

    // Local combat state
    weapon: "pistol",
    ammo: {
      pistol: { mag: 12, res: Infinity },
      rifle: { mag: 30, res: 90 },
      shotgun: { mag: 6, res: 24 },
    },
    grenades: 2,
    hp: 100,
    alive: true,
    respawnAt: null,
    lastFireAt: 0,
    firingHeld: false,
    reloadTimer: null,
    pendingGrenadeId: null,

    // Solo match stats
    soloKills: 0,
    soloDeaths: 0,
    soloShots: 0,
    soloHits: 0,
    soloScoreLimit: 10,
    soloTimeLeft: 120,
    soloTimerInterval: null,

    portraitDismissed: false,

    // Aim Down Sights
    adsOn: false,
    adsProgress: 0,
  };

  const weaponRenderer = new window.WeaponRenderer();
  const arEngine = new window.AREngine(videoEl, updateAiBadge);

  let hitmarkerTimer = null;
  let vignetteTimer = null;
  let bloomTimer = null;
  let toastTimer = null;

  // Initialize name & color inputs
  $("input-name").value = state.playerName;
  document.querySelectorAll("#color-picker .swatch").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.color === state.shirtColor);
  });

  // Check URL for room invite code: /?room=ABCD or /room/ABCD
  const urlParams = new URLSearchParams(window.location.search);
  const pathMatch = window.location.pathname.match(/^\/room\/([A-Za-z0-9]{4,8})\/?$/);
  const inviteCode = (urlParams.get("room") || (pathMatch ? pathMatch[1] : "")).toUpperCase();
  if (inviteCode) {
    $("input-room-code").value = inviteCode;
  }

  // Unlock audio on first gesture (iOS Safari)
  // Keep re-unlocking on every gesture: iOS can re-suspend/interrupt audio after camera start or tab switches
  const unlockAudio = () => window.SoundEngine.unlock();
  ["touchstart", "touchend", "pointerdown", "click", "keydown"].forEach((ev) =>
    window.addEventListener(ev, unlockAudio, { passive: true, capture: true })
  );
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") unlockAudio();
  });
  window.addEventListener("pageshow", unlockAudio);
  window.addEventListener("focus", unlockAudio);

  // Canvas resize
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    checkOrientation();
  }
  window.addEventListener("resize", resize);
  resize();

  function checkOrientation() {
    const isPortrait = window.innerHeight > window.innerWidth;
    if (isPortrait && !state.portraitDismissed && state.screen === "playing") {
      portraitBanner.classList.remove("hidden");
    } else {
      portraitBanner.classList.add("hidden");
    }
  }

  $("dismiss-portrait").addEventListener("click", () => {
    state.portraitDismissed = true;
    portraitBanner.classList.add("hidden");
  });

  function showToast(text) {
    toastEl.textContent = text;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2400);
  }

  function showLobbyError(msg) {
    const el = $("lobby-error");
    if (!msg) {
      el.classList.add("hidden");
      el.textContent = "";
    } else {
      el.textContent = msg;
      el.classList.remove("hidden");
    }
  }

  function updateAiBadge(info) {
    const badge = $("hud-ai-badge");
    const cam = info.cameraMode === "camera" ? "CAM" : "ARENA";
    let ai = "TARGETS";
    if (info.aiStatus === "loading") ai = "AI LOADING...";
    else if (info.aiStatus === "ready") ai = "AI ACTIVE";
    badge.textContent = `${cam} • ${ai}`;
  }

  function updateMuteButton() {
    $("btn-mute").textContent = window.SoundEngine.isMuted() ? "🔇" : "🔊";
  }
  updateMuteButton();

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return String(m).padStart(2, "0") + ":" + String(r).padStart(2, "0");
  }

  function addKillFeed(text) {
    const feed = $("kill-feed");
    const div = document.createElement("div");
    div.className = "kill-item";
    div.textContent = text;
    feed.appendChild(div);
    while (feed.children.length > 4) feed.removeChild(feed.firstChild);
    setTimeout(() => {
      if (div.parentNode) div.parentNode.removeChild(div);
    }, 3500);
  }

  // ===== HUD UPDATES =====
  function updateHealthUI() {
    const hp = Math.max(0, Math.min(100, Math.round(state.hp)));
    $("hud-hp-num").textContent = String(hp);
    const segs = $("health-segments").children;
    const activeCount = Math.ceil(hp / 10);
    const isLow = hp <= 30;
    for (let i = 0; i < segs.length; i++) {
      segs[i].classList.toggle("on", i < activeCount && !isLow);
      segs[i].classList.toggle("low", i < activeCount && isLow);
    }
  }

  function updateAmmoUI() {
    const a = state.ammo[state.weapon];
    $("hud-ammo-mag").textContent = String(a.mag);
    $("hud-ammo-res").textContent = a.res === Infinity ? "∞" : String(a.res);
    $("hud-grenade-count").textContent = String(state.grenades);
    $("reload-status").classList.toggle("hidden", !weaponRenderer.isReloading);
  }

  function updateScoreTimerUI() {
    if (state.isSolo) {
      $("hud-room-label").textContent = "SOLO PRACTICE";
      $("hud-score-label").textContent = "KILLS";
      $("hud-score-val").textContent = `${state.soloKills} / ${state.soloScoreLimit}`;
      $("hud-timer").textContent = formatTime(state.soloTimeLeft);
      return;
    }
    if (!state.room) return;
    $("hud-room-label").textContent = "ROOM " + state.room.code;
    if (state.room.mode === "tdm") {
      $("hud-score-label").textContent = "RED / BLU";
      $("hud-score-val").textContent = `${state.room.teamScores.red} - ${state.room.teamScores.blue}`;
    } else {
      const me = state.room.players.find((p) => p.id === state.playerId);
      $("hud-score-label").textContent = "KILLS";
      $("hud-score-val").textContent = `${me ? me.kills : 0} / ${state.room.scoreLimit}`;
    }
    $("hud-timer").textContent = formatTime(state.room.timeLeftSec);
  }

  function flashHitmarker() {
    const hm = $("hitmarker");
    hm.classList.add("show");
    clearTimeout(hitmarkerTimer);
    hitmarkerTimer = setTimeout(() => hm.classList.remove("show"), 130);
  }

  function flashDamageVignette() {
    damageVignette.classList.add("active");
    clearTimeout(vignetteTimer);
    vignetteTimer = setTimeout(() => damageVignette.classList.remove("active"), 260);
    if (navigator.vibrate) {
      try { navigator.vibrate(110); } catch {}
    }
  }

  function flashReticleBloom() {
    const r = $("reticle");
    r.classList.add("bloom");
    clearTimeout(bloomTimer);
    bloomTimer = setTimeout(() => r.classList.remove("bloom"), 95);
  }

  // ===== WEAPONS & COMBAT =====
  function resetCombatLoadout() {
    state.weapon = "pistol";
    state.ammo = {
      pistol: { mag: 12, res: Infinity },
      rifle: { mag: 30, res: 90 },
      shotgun: { mag: 6, res: 24 },
    };
    state.grenades = 2;
    state.hp = 100;
    state.alive = true;
    state.respawnAt = null;
    state.firingHeld = false;
    cancelReload();
    exitAds();
    selectWeapon("pistol", true);
    updateHealthUI();
    updateAmmoUI();
    respawnOverlay.classList.add("hidden");
  }

  function selectWeapon(weaponId, silent) {
    if (!window.WEAPONS[weaponId]) return;
    cancelReload();
    state.weapon = weaponId;
    document.querySelectorAll(".weapon-bar .w-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.weapon === weaponId);
    });
    const ret = $("reticle");
    ret.className = "reticle reticle-" + weaponId;
    updateAmmoUI();
    if (!silent && !state.isSolo && state.ws && state.ws.readyState === 1) {
      state.ws.send(JSON.stringify({ type: "switch_weapon", weapon: weaponId }));
    }
  }

  function cancelReload() {
    if (state.reloadTimer) {
      clearTimeout(state.reloadTimer);
      state.reloadTimer = null;
    }
    weaponRenderer.cancelReload();
    $("reload-status").classList.add("hidden");
  }

  function startReload() {
    if (state.screen !== "playing" || !state.alive) return;
    if (weaponRenderer.isReloading) return;
    const spec = window.WEAPONS[state.weapon];
    const a = state.ammo[state.weapon];
    if (a.mag >= spec.magSize) return;
    if (a.res <= 0) {
      showToast("No reserve ammo!");
      return;
    }

    exitAds();
    window.SoundEngine.playReload();
    weaponRenderer.startReload(spec.reloadMs);
    updateAmmoUI();

    const reloadingWeapon = state.weapon;
    state.reloadTimer = setTimeout(() => {
      state.reloadTimer = null;
      const cur = state.ammo[reloadingWeapon];
      const wSpec = window.WEAPONS[reloadingWeapon];
      const needed = wSpec.magSize - cur.mag;
      if (cur.res === Infinity) {
        cur.mag = wSpec.magSize;
      } else {
        const take = Math.min(needed, cur.res);
        cur.mag += take;
        cur.res -= take;
      }
      updateAmmoUI();
    }, spec.reloadMs);
  }

  function tryFire() {
    if (state.screen !== "playing" || !state.alive) return;
    if (weaponRenderer.isReloading) return;
    const spec = window.WEAPONS[state.weapon];
    const now = performance.now();
    if (now - state.lastFireAt < spec.fireRateMs) return;

    const a = state.ammo[state.weapon];
    if (a.mag <= 0) {
      window.SoundEngine.playDryFire();
      if (a.res > 0) startReload();
      return;
    }

    state.lastFireAt = now;
    a.mag -= 1;
    updateAmmoUI();

    // Sound & Visuals
    if (state.weapon === "pistol") window.SoundEngine.playPistol();
    else if (state.weapon === "rifle") window.SoundEngine.playRifle();
    else window.SoundEngine.playShotgun();

    weaponRenderer.triggerFire(state.weapon, window.innerWidth, window.innerHeight, state.adsProgress);
    flashReticleBloom();

    // Hit detection at center crosshair
    const cx = window.innerWidth * 0.5;
    const cy = window.innerHeight * 0.5;
    const adsBlend = state.adsProgress;
    const spread = spec.spreadRadiusPx * (1 - (1 - (spec.adsSpreadMul || 0.6)) * adsBlend);
    const target = arEngine.findTargetInCrosshair(cx, cy, spread);

    if (state.isSolo) {
      state.soloShots += 1;
      if (target) {
        state.soloHits += 1;
        let dmg = spec.damage;
        if (state.weapon === "shotgun") {
          dmg = target.distanceM <= spec.closeRangeM ? spec.damageClose : spec.damageMid;
        }
        applySoloTargetDamage(target, dmg);
      }
    } else if (state.ws && state.ws.readyState === 1) {
      const payload = {
        type: "fire",
        weapon: state.weapon,
        hit: Boolean(target),
      };
      if (target) {
        payload.detectedColor = target.shirtColor;
        payload.distanceM = Number(target.distanceM.toFixed(2));
        // Match opponent by shirtColor if 3+ players
        if (state.room) {
          const opponents = getAliveOpponents();
          const byColor = opponents.find((o) => o.shirtColor === target.shirtColor);
          if (byColor) payload.targetId = byColor.id;
        }
      }
      state.ws.send(JSON.stringify(payload));
    }

    // Auto-reload when mag empties
    if (a.mag === 0 && a.res > 0) {
      setTimeout(() => {
        if (state.ammo[state.weapon].mag === 0 && !weaponRenderer.isReloading) {
          startReload();
        }
      }, 220);
    }
  }

  function applySoloTargetDamage(target, dmg) {
    flashHitmarker();
    window.SoundEngine.playHitmarker();
    const tx = target.x + target.w * 0.5;
    const ty = target.y + target.h * 0.25;
    if (target.kind === "practice") {
      target.hp -= dmg;
      target.hitFlash = 1.0;
      const killed = target.hp <= 0;
      if (!killed) arEngine.reactToHit(target, tx + (target.gx || 0), ty + (target.gy || 0));
      weaponRenderer.addDamageNumber(tx + (target.gx || 0), ty + (target.gy || 0), killed ? "ELIMINATED!" : "-" + dmg, killed);
      if (killed) {
        window.SoundEngine.playKillConfirm();
        state.soloKills += 1;
        addKillFeed(`ELIMINATED ${target.name}`);
        const idx = arEngine.practiceTargets.indexOf(target);
        if (idx >= 0) arEngine.practiceTargets.splice(idx, 1);
        updateScoreTimerUI();
        if (state.soloKills >= state.soloScoreLimit) {
          endSoloMatch(true);
        }
      }
    } else {
      // Real person detected in Solo mode
      state.soloKills += 1;
      addKillFeed("TAGGED PERSON TARGET");
      updateScoreTimerUI();
      if (state.soloKills >= state.soloScoreLimit) {
        endSoloMatch(true);
      }
    }
  }

  function throwGrenade() {
    if (state.screen !== "playing" || !state.alive) return;
    if (state.grenades <= 0) {
      showToast("No grenades left (refills on respawn)");
      return;
    }
    exitAds();
    state.grenades -= 1;
    updateAmmoUI();
    window.SoundEngine.playGrenadeThrow();

    let serverGrenadeId = null;
    if (!state.isSolo && state.ws && state.ws.readyState === 1) {
      state.ws.send(JSON.stringify({ type: "grenade_throw" }));
    }

    weaponRenderer.launchGrenade(window.innerWidth, window.innerHeight, () => {
      window.SoundEngine.playExplosion();
      const targets = arEngine.getActiveTargets();

      if (state.isSolo) {
        const hitList = [...targets];
        for (const t of hitList) {
          applySoloTargetDamage(t, 80);
        }
        if (hitList.length > 0) addKillFeed(`FRAG BLAST • ${hitList.length} HIT`);
      } else if (state.ws && state.ws.readyState === 1) {
        const gid = state.pendingGrenadeId || serverGrenadeId;
        state.pendingGrenadeId = null;
        const opponents = getAliveOpponents();
        const hitPayload = targets.map((t) => {
          const matched = opponents.find((o) => o.shirtColor === t.shirtColor);
          return {
            targetId: matched ? matched.id : undefined,
            detectedColor: t.shirtColor,
            distanceM: Number(t.distanceM.toFixed(2)),
            direct: true,
          };
        });
        if (gid) {
          state.ws.send(
            JSON.stringify({
              type: "grenade_detonate",
              grenadeId: gid,
              targets: hitPayload,
              splashFallback: hitPayload.length === 0 && state.room && state.room.mode === "1v1",
            })
          );
        }
      }
    });
  }

  function getAliveOpponents() {
    if (!state.room) return [];
    const me = state.room.players.find((p) => p.id === state.playerId);
    return state.room.players.filter((p) => {
      if (p.id === state.playerId || !p.alive) return false;
      if (state.room.mode === "tdm" && me && me.team === p.team) return false;
      return true;
    });
  }

  // ===== AIM DOWN SIGHTS =====
  function setAds(on) {
    if (on && (state.screen !== "playing" || !state.alive || weaponRenderer.isReloading)) on = false;
    state.adsOn = Boolean(on);
    const b = $("btn-ads");
    b.classList.toggle("active", state.adsOn);
    b.setAttribute("aria-pressed", state.adsOn ? "true" : "false");
  }
  function toggleAds() {
    setAds(!state.adsOn);
  }
  function exitAds() {
    if (state.adsOn) setAds(false);
  }
  function adsZoom() {
    const spec = window.WEAPONS[state.weapon] || window.WEAPONS.pistol;
    const e = state.adsProgress * state.adsProgress * (3 - 2 * state.adsProgress);
    return 1 + ((spec.adsZoom || 1.2) - 1) * e;
  }

  $("btn-ads").addEventListener("click", (e) => {
    e.preventDefault();
    toggleAds();
  });
  // Desktop: right-click toggles ADS (hold also works: press to aim, release to leave if held > 250ms)
  let rmbDownAt = 0;
  window.addEventListener("contextmenu", (e) => {
    if (state.screen === "playing") e.preventDefault();
  });
  window.addEventListener("mousedown", (e) => {
    if (e.button !== 2 || state.screen !== "playing") return;
    e.preventDefault();
    rmbDownAt = performance.now();
    if (!state.adsOn) setAds(true);
    else setAds(false);
  });
  window.addEventListener("mouseup", (e) => {
    if (e.button !== 2) return;
    if (state.adsOn && performance.now() - rmbDownAt > 250) setAds(false);
  });

  // ===== SOLO PRACTICE MODE =====
  async function startSoloPractice() {
    state.isSolo = true;
    state.screen = "playing";
    state.soloKills = 0;
    state.soloDeaths = 0;
    state.soloShots = 0;
    state.soloHits = 0;
    state.soloTimeLeft = 120;

    lobbyOverlay.classList.add("hidden");
    endOverlay.classList.add("hidden");
    hudEl.classList.remove("hidden");

    resetCombatLoadout();
    updateScoreTimerUI();
    checkOrientation();

    arEngine.setPracticeMode(true, window.innerWidth, window.innerHeight);
    arEngine.initCamera().then((ok) => {
      window.SoundEngine.unlock(); // camera start can interrupt iOS audio
      if (ok) arEngine.loadPersonDetector();
    });

    clearInterval(state.soloTimerInterval);
    state.soloTimerInterval = setInterval(() => {
      if (state.screen !== "playing" || !state.isSolo) return;
      state.soloTimeLeft -= 1;
      updateScoreTimerUI();
      if (state.soloTimeLeft <= 0) {
        endSoloMatch(state.soloKills >= 5);
      }
    }, 1000);
  }

  function endSoloMatch(won) {
    clearInterval(state.soloTimerInterval);
    state.screen = "ended";
    arEngine.setPracticeMode(false);
    hudEl.classList.add("hidden");
    const acc = state.soloShots > 0 ? Math.round((state.soloHits / state.soloShots) * 100) : 0;
    const summary = {
      winnerIds: won ? ["solo"] : [],
      scoreboard: [
        {
          id: "solo",
          name: state.playerName,
          kills: state.soloKills,
          deaths: state.soloDeaths,
          accuracy: acc,
          xp: state.soloKills * 120 + state.soloHits * 15 + 100,
          weapon: state.weapon,
        },
      ],
    };
    showEndScreen(summary, "solo");
  }

  // ===== MULTIPLAYER WEBSOCKET =====
  function ensureWs() {
    return new Promise((resolve, reject) => {
      if (state.ws && state.ws.readyState === 1) return resolve(state.ws);
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${proto}//${window.location.host}`);
      state.ws = ws;

      ws.onopen = () => resolve(ws);
      ws.onerror = () => reject(new Error("Could not connect to game server"));
      ws.onclose = () => {
        if (state.room && state.reconnectToken && state.screen !== "lobby") {
          showToast("Disconnected — reconnecting...");
          setTimeout(() => attemptReconnect(), 1500);
        }
      };
      ws.onmessage = (ev) => {
        try {
          handleServerMessage(JSON.parse(ev.data));
        } catch {}
      };
    });
  }

  async function attemptReconnect() {
    if (!state.room || !state.reconnectToken) return;
    try {
      const ws = await ensureWs();
      ws.send(
        JSON.stringify({
          type: "join_room",
          code: state.room.code,
          reconnectToken: state.reconnectToken,
        })
      );
    } catch {}
  }

  function handleServerMessage(msg) {
    switch (msg.type) {
      case "error":
        showLobbyError(msg.message);
        showToast(msg.message);
        break;

      case "joined":
        state.playerId = msg.playerId;
        state.reconnectToken = msg.reconnectToken;
        state.room = msg.room;
        state.isSolo = false;
        showLobbyError("");
        renderRoomLobby();
        if (msg.reconnected) showToast("Reconnected to room " + msg.room.code);
        break;

      case "left_room":
        state.room = null;
        state.playerId = null;
        state.reconnectToken = null;
        showHomeLobby();
        break;

      case "room_state":
        state.room = msg.room;
        if (msg.room.phase === "lobby") {
          state.screen = "lobby";
          hudEl.classList.add("hidden");
          endOverlay.classList.add("hidden");
          lobbyOverlay.classList.remove("hidden");
          renderRoomLobby();
        } else if (msg.room.phase === "playing") {
          updateScoreTimerUI();
        }
        break;

      case "match_start":
        state.room = msg.room;
        state.isSolo = false;
        state.screen = "playing";
        lobbyOverlay.classList.add("hidden");
        endOverlay.classList.add("hidden");
        hudEl.classList.remove("hidden");
        resetCombatLoadout();
        updateScoreTimerUI();
        checkOrientation();
        arEngine.setPracticeMode(false);
        arEngine.initCamera().then((ok) => {
          window.SoundEngine.unlock();
          if (ok) arEngine.loadPersonDetector();
        });
        break;

      case "timer_tick":
        if (state.room) {
          state.room.timeLeftSec = msg.timeLeftSec;
          updateScoreTimerUI();
        }
        break;

      case "grenade_ack":
        state.pendingGrenadeId = msg.grenadeId;
        state.grenades = msg.grenadesLeft;
        updateAmmoUI();
        break;

      case "grenade_thrown":
        addKillFeed(`${msg.attackerName} threw a FRAG!`);
        break;

      case "damage_event":
        state.room = msg.room;
        updateScoreTimerUI();
        if (msg.attackerId === state.playerId) {
          flashHitmarker();
          window.SoundEngine.playHitmarker();
          weaponRenderer.addDamageNumber(
            window.innerWidth * 0.5,
            window.innerHeight * 0.42,
            msg.eliminated ? "ELIMINATED!" : "-" + msg.damage,
            msg.eliminated
          );
          if (msg.eliminated) {
            window.SoundEngine.playKillConfirm();
            addKillFeed(`ELIMINATED ${msg.victimName}`);
          }
        }
        if (msg.victimId === state.playerId) {
          state.hp = msg.victimHp;
          updateHealthUI();
          flashDamageVignette();
          window.SoundEngine.playDamageTaken();
          if (msg.eliminated) {
            state.alive = false;
            state.respawnAt = Date.now() + (msg.respawnMs || 3000);
            $("respawn-by").textContent = `Eliminated by ${msg.attackerName}`;
            respawnOverlay.classList.remove("hidden");
          }
        } else if (msg.eliminated && msg.attackerId !== state.playerId) {
          addKillFeed(`${msg.attackerName} eliminated ${msg.victimName}`);
        }
        break;

      case "player_respawn":
        state.room = msg.room;
        if (msg.playerId === state.playerId) {
          state.hp = 100;
          state.alive = true;
          state.respawnAt = null;
          state.grenades = 2;
          updateHealthUI();
          updateAmmoUI();
          respawnOverlay.classList.add("hidden");
        }
        break;

      case "match_end":
        state.room = msg.room;
        state.screen = "ended";
        hudEl.classList.add("hidden");
        respawnOverlay.classList.add("hidden");
        showEndScreen(msg.summary, state.playerId);
        break;
    }
  }

  // ===== LOBBY UI =====
  function showHomeLobby() {
    state.screen = "lobby";
    clearInterval(state.soloTimerInterval);
    arEngine.setPracticeMode(false);
    hudEl.classList.add("hidden");
    endOverlay.classList.add("hidden");
    lobbyOverlay.classList.remove("hidden");
    lobbyHome.classList.remove("hidden");
    lobbyRoom.classList.add("hidden");
  }

  function renderRoomLobby() {
    if (!state.room) return;
    lobbyHome.classList.add("hidden");
    lobbyRoom.classList.remove("hidden");

    $("room-code-display").textContent = state.room.code;
    const modeNames = { "1v1": "1v1 DUEL", ffa: "FREE-FOR-ALL", tdm: "TEAM DEATHMATCH" };
    $("room-mode-pill").textContent = modeNames[state.room.mode] || state.room.mode;
    $("room-limit-pill").textContent = `${state.room.scoreLimit} KILLS • ${formatTime(state.room.durationSec)}`;

    const listEl = $("room-players");
    listEl.innerHTML = "";
    const me = state.room.players.find((p) => p.id === state.playerId);

    for (const p of state.room.players) {
      const sw = (window.SHIRT_COLORS[p.shirtColor] || window.SHIRT_COLORS.red).hex;
      const card = document.createElement("div");
      card.className = "player-card";
      const teamTag = p.team ? ` [${p.team.toUpperCase()}]` : "";
      const hostTag = p.isHost ? " ★" : "";
      card.innerHTML = `
        <div class="p-left">
          <span class="p-swatch" style="background:${sw}"></span>
          <span class="p-name">${escapeHtml(p.name)}${hostTag}${teamTag}</span>
        </div>
        <span class="p-badge ${p.ready ? "ready" : ""}">${p.ready ? "READY" : "NOT READY"}</span>
      `;
      listEl.appendChild(card);
    }

    $("tdm-team-switch").classList.toggle("hidden", state.room.mode !== "tdm");

    const readyBtn = $("btn-ready");
    readyBtn.textContent = me && me.ready ? "READY ✓" : "READY UP";
    readyBtn.classList.toggle("is-ready", Boolean(me && me.ready));

    const startBtn = $("btn-start-match");
    const isHost = Boolean(me && me.isHost);
    startBtn.classList.toggle("hidden", !isHost);

    const connected = state.room.players.filter((p) => p.connected);
    const allReady = connected.length >= 2 && connected.every((p) => p.ready);
    startBtn.disabled = !allReady;

    if (connected.length < 2) {
      $("room-status-hint").textContent = "Share the room code or invite link — need at least 2 players.";
    } else if (!allReady) {
      $("room-status-hint").textContent = "Waiting for all players to tap READY UP...";
    } else {
      $("room-status-hint").textContent = isHost
        ? "Everyone is ready! Tap START MATCH."
        : "Everyone is ready! Waiting for host to start.";
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // ===== BLUE VICTORY / DEFEAT END SCREEN =====
  function getWeaponSvgMarkup(weaponId) {
    const spec = window.WEAPONS[weaponId] || window.WEAPONS.pistol;
    return `<img src="${spec.asset}" alt="${spec.name}" class="end-weapon-img" />`;
  }

  function showEndScreen(summary, myId) {
    const won = summary.winnerIds && summary.winnerIds.includes(myId);
    const titleEl = $("end-title");
    titleEl.textContent = won ? "VICTORY" : "DEFEAT";
    titleEl.classList.toggle("defeat", !won);
    $("end-result-badge").textContent = state.isSolo ? "SOLO PRACTICE COMPLETE" : "MATCH COMPLETE";

    const me = summary.scoreboard.find((p) => p.id === myId) || summary.scoreboard[0] || {
      kills: 0, deaths: 0, accuracy: 0, xp: 100, weapon: state.weapon,
    };

    $("end-weapon-art").innerHTML = getWeaponSvgMarkup(me.weapon || state.weapon);
    $("end-kills").textContent = String(me.kills);
    $("end-deaths").textContent = String(me.deaths);
    $("end-accuracy").textContent = me.accuracy + "%";

    const xpList = $("end-xp-list");
    xpList.innerHTML = `
      <div class="xp-row"><span>Elimination Bonus</span><span>+${me.kills * 120} XP</span></div>
      <div class="xp-row"><span>Accuracy Bonus</span><span>+${Math.round(me.accuracy * 2)} XP</span></div>
      <div class="xp-row"><span>Match Completed</span><span>+100 XP</span></div>
    `;

    const sb = $("end-scoreboard");
    sb.innerHTML = "";
    for (const row of summary.scoreboard) {
      const div = document.createElement("div");
      div.className = "sb-row";
      div.innerHTML = `<span>${escapeHtml(row.name)}</span><span>${row.kills}K / ${row.deaths}D • ${row.accuracy}%</span>`;
      sb.appendChild(div);
    }

    endOverlay.classList.remove("hidden");
    if (won) window.SoundEngine.playVictory();
    else window.SoundEngine.playDefeat();
  }

  // ===== EVENT WIRING =====
  $("input-name").addEventListener("input", (e) => {
    state.playerName = e.target.value.trim() || "Operator";
    localStorage.setItem("deadaim_name", state.playerName);
  });

  document.querySelectorAll("#color-picker .swatch").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.shirtColor = btn.dataset.color;
      localStorage.setItem("deadaim_color", state.shirtColor);
      document.querySelectorAll("#color-picker .swatch").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
    });
  });

  document.querySelectorAll("#mode-picker .mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedMode = btn.dataset.mode;
      document.querySelectorAll("#mode-picker .mode-btn").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
    });
  });

  $("btn-solo").addEventListener("click", () => startSoloPractice());

  $("btn-create-room").addEventListener("click", async () => {
    showLobbyError("");
    try {
      const ws = await ensureWs();
      ws.send(
        JSON.stringify({
          type: "create_room",
          name: $("input-name").value.trim() || "Player 1",
          mode: state.selectedMode,
          shirtColor: state.shirtColor,
        })
      );
    } catch (e) {
      showLobbyError(e.message);
    }
  });

  $("btn-join-room").addEventListener("click", async () => {
    const code = $("input-room-code").value.trim().toUpperCase();
    if (code.length < 4) {
      showLobbyError("Enter a 4-letter room code.");
      return;
    }
    showLobbyError("");
    try {
      const ws = await ensureWs();
      ws.send(
        JSON.stringify({
          type: "join_room",
          code,
          name: $("input-name").value.trim() || "Player 2",
          shirtColor: state.shirtColor,
        })
      );
    } catch (e) {
      showLobbyError(e.message);
    }
  });

  $("btn-copy-invite").addEventListener("click", () => {
    if (!state.room) return;
    const url = `${window.location.origin}/?room=${state.room.code}`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(() => showToast("Invite link copied!")).catch(() => showToast(url));
    } else {
      showToast(url);
    }
  });

  $("hud-room-pill").addEventListener("click", () => {
    if (state.isSolo || !state.room) return;
    const url = `${window.location.origin}/?room=${state.room.code}`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(() => showToast("Invite link copied!")).catch(() => showToast(url));
    }
  });

  $("btn-leave-room").addEventListener("click", () => {
    if (state.ws && state.ws.readyState === 1) {
      state.ws.send(JSON.stringify({ type: "leave_room" }));
    }
    showHomeLobby();
  });

  $("btn-ready").addEventListener("click", () => {
    if (!state.room || !state.ws) return;
    const me = state.room.players.find((p) => p.id === state.playerId);
    state.ws.send(JSON.stringify({ type: "update_player", ready: !(me && me.ready) }));
  });

  $("btn-team-red").addEventListener("click", () => {
    if (state.ws) state.ws.send(JSON.stringify({ type: "update_player", team: "red" }));
  });
  $("btn-team-blue").addEventListener("click", () => {
    if (state.ws) state.ws.send(JSON.stringify({ type: "update_player", team: "blue" }));
  });

  $("btn-start-match").addEventListener("click", () => {
    if (state.ws) state.ws.send(JSON.stringify({ type: "start_match" }));
  });

  // Weapon buttons
  document.querySelectorAll(".weapon-bar .w-btn").forEach((btn) => {
    btn.addEventListener("click", () => selectWeapon(btn.dataset.weapon));
  });

  // Fire button (tap & hold-to-fire for full-auto M4)
  const fireBtn = $("btn-fire");
  fireBtn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    state.firingHeld = true;
    tryFire();
  });
  const stopFire = () => {
    state.firingHeld = false;
  };
  fireBtn.addEventListener("pointerup", stopFire);
  fireBtn.addEventListener("pointercancel", stopFire);
  fireBtn.addEventListener("pointerleave", stopFire);

  $("btn-reload").addEventListener("click", () => startReload());
  $("btn-grenade").addEventListener("click", () => throwGrenade());
  $("btn-mute").addEventListener("click", () => {
    window.SoundEngine.toggleMute();
    updateMuteButton();
  });
  $("btn-menu").addEventListener("click", () => {
    if (state.isSolo) {
      showHomeLobby();
    } else if (state.ws && state.ws.readyState === 1) {
      state.ws.send(JSON.stringify({ type: "leave_room" }));
      showHomeLobby();
    } else {
      showHomeLobby();
    }
  });

  $("btn-play-again").addEventListener("click", () => {
    if (state.isSolo) {
      startSoloPractice();
    } else if (state.ws && state.ws.readyState === 1) {
      state.ws.send(JSON.stringify({ type: "back_to_lobby" }));
    }
  });
  $("btn-back-lobby").addEventListener("click", () => {
    if (state.isSolo) {
      showHomeLobby();
    } else if (state.ws && state.ws.readyState === 1) {
      state.ws.send(JSON.stringify({ type: "back_to_lobby" }));
    } else {
      showHomeLobby();
    }
  });

  // Keyboard shortcuts for desktop testing & play
  window.addEventListener("keydown", (e) => {
    if (document.activeElement && document.activeElement.tagName === "INPUT") return;
    if (e.code === "Space") {
      e.preventDefault();
      state.firingHeld = true;
      tryFire();
    } else if (e.key === "1") selectWeapon("pistol");
    else if (e.key === "2") selectWeapon("rifle");
    else if (e.key === "3") selectWeapon("shotgun");
    else if (e.key === "r" || e.key === "R") startReload();
    else if ((e.key === "Shift" || e.key === "e" || e.key === "E") && !e.repeat) toggleAds();
    else if (e.key === "g" || e.key === "G") throwGrenade();
    else if (e.key === "m" || e.key === "M") {
      window.SoundEngine.toggleMute();
      updateMuteButton();
    }
  });
  window.addEventListener("keyup", (e) => {
    if (e.code === "Space") state.firingHeld = false;
  });

  // ===== 60 FPS RENDER LOOP =====
  let lastTs = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;

    const w = window.innerWidth;
    const h = window.innerHeight;

    // Auto-fire for M4 when holding fire button
    if (state.firingHeld && state.screen === "playing" && window.WEAPONS[state.weapon].auto) {
      tryFire();
    }

    // Respawn countdown display
    if (!state.alive && state.respawnAt) {
      const rem = Math.max(0, Math.ceil((state.respawnAt - Date.now()) / 1000));
      $("respawn-sec").textContent = String(rem);
    }

    // ADS progress ~140ms with smooth easing
    if (state.adsOn && (state.screen !== "playing" || !state.alive || weaponRenderer.isReloading)) exitAds();
    const adsTarget = state.adsOn ? 1 : 0;
    const adsStep = dt / 0.14;
    if (state.adsProgress < adsTarget) state.adsProgress = Math.min(adsTarget, state.adsProgress + adsStep);
    else if (state.adsProgress > adsTarget) state.adsProgress = Math.max(adsTarget, state.adsProgress - adsStep);
    const ads = state.screen === "playing" ? state.adsProgress : 0;
    const zoom = adsZoom();

    const vid = videoEl;
    const vidScale = arEngine.cameraMode === "camera" ? zoom : 1;
    if (vid.dataset.zoom !== vidScale.toFixed(3)) {
      vid.dataset.zoom = vidScale.toFixed(3);
      vid.style.transform = vidScale === 1 ? "" : "scale(" + vidScale.toFixed(3) + ")";
    }
    const ret = $("reticle");
    ret.style.opacity = String(Math.max(0, 1 - ads * 1.25));

    weaponRenderer.update(dt, now);
    arEngine.viewZoom = vidScale;
    arEngine.update(dt, now, w, h);
    if (state.isSolo && state.screen === "playing") {
      const edmg = arEngine.consumePlayerDamage();
      if (edmg > 0 && state.hp > 0) {
        state.hp = Math.max(0, state.hp - edmg);
        flashDamageVignette();
        updateHealthUI();
      }
    } else {
      arEngine.consumePlayerDamage();
    }

    ctx.clearRect(0, 0, w, h);

    const shake = weaponRenderer.getShakeOffset();
    ctx.save();
    ctx.translate(shake.x, shake.y);

    // Optical zoom on the world (arena + targets); weapons are drawn unzoomed
    ctx.save();
    if (zoom !== 1) {
      ctx.translate(w / 2, h / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-w / 2, -h / 2);
    }
    if (arEngine.cameraMode !== "camera") {
      arEngine.drawSimulatedArena(ctx, w, h, now);
    }
    if (state.screen === "playing") {
      const opponents = state.isSolo ? [] : getAliveOpponents();
      arEngine.drawTargetsAndMarkers(ctx, w, h, opponents, now);
    }
    ctx.restore();

    if (state.screen === "playing") {
      weaponRenderer.drawAdsVignette(ctx, w, h, ads);
      weaponRenderer.drawEffects(ctx, w, h);
      weaponRenderer.drawWeapon(ctx, state.weapon, w, h, now, ads);
      weaponRenderer.drawAdsWeapon(ctx, state.weapon, w, h, now, ads);
    }

    ctx.restore();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Read-only state hook for automated verification
  // Gyroscope room anchoring (iOS needs requestPermission inside a user gesture)
  const enableGyroOnce = () => { try { arEngine.enableGyro(); } catch (_) {} };
  ["touchend", "pointerdown", "click"].forEach((ev) =>
    window.addEventListener(ev, enableGyroOnce, { passive: true, capture: true })
  );

  window.__DEADAIM__ = {
    getState: () => ({
      screen: state.screen,
      isSolo: state.isSolo,
      weapon: state.weapon,
      ammo: state.ammo[state.weapon],
      grenades: state.grenades,
      hp: state.hp,
      soloKills: state.soloKills,
      practiceTargetCount: arEngine.practiceTargets.length,
      coverCount: arEngine.coverObjects.length,
      gyroActive: arEngine.gyro.active,
      practiceAI: arEngine.practiceTargets.map((t) => ({
        ai: t.ai, peek: Number((t.peek || 0).toFixed(2)), side: t.side, cover: t.cover ? t.cover.cls : null,
        x: Math.round(t.x + (t.gx || 0)), y: Math.round(t.y + (t.gy || 0)), hp: t.hp,
      })),
      adsOn: state.adsOn,
      adsProgress: Number(state.adsProgress.toFixed(3)),
    }),
    setDebugCover: (l) => arEngine.setDebugCover(l),
    reactAll: () => arEngine.practiceTargets.forEach((t) => arEngine.reactToHit(t)),
  };
})();
