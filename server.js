const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");

const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const VALID_MODES = new Set(["1v1", "ffa", "tdm"]);
const VALID_COLORS = new Set(["red", "blue", "green", "yellow", "black", "white"]);
const VALID_WEAPONS = {
  pistol: { name: "9mm Tactical", dmg: 25, cooldownMs: 140 },
  rifle: { name: "M4 Carbine", dmg: 18, cooldownMs: 85 },
  shotgun: { name: "12-Gauge Pump", dmgClose: 45, dmgMid: 28, closeRangeM: 4.5, cooldownMs: 650 },
};

const RESPAWN_MS = 3000;
const RECONNECT_GRACE_MS = 20000;
const MAX_PLAYERS_BY_MODE = { "1v1": 2, ffa: 6, tdm: 6 };

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
};

/** @type {Map<string, any>} */
const rooms = new Map();

function randomId(bytes = 6) {
  return crypto.randomBytes(bytes).toString("hex");
}

function generateRoomCode() {
  for (let attempt = 0; attempt < 200; attempt++) {
    let code = "";
    for (let i = 0; i < 4; i++) {
      code += ROOM_ALPHABET[crypto.randomInt(0, ROOM_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return randomId(2).toUpperCase();
}

function sanitizeName(name) {
  const s = String(name || "").trim().slice(0, 18);
  return s || "Operator";
}

function sanitizeColor(color) {
  const c = String(color || "red").toLowerCase();
  return VALID_COLORS.has(c) ? c : "red";
}

function sanitizePlayer(p, hostId) {
  return {
    id: p.id,
    name: p.name,
    shirtColor: p.shirtColor,
    team: p.team,
    ready: Boolean(p.ready),
    isHost: p.id === hostId,
    hp: p.hp,
    maxHp: p.maxHp,
    alive: p.alive,
    respawnAt: p.respawnAt,
    kills: p.kills,
    deaths: p.deaths,
    shotsFired: p.shotsFired,
    shotsHit: p.shotsHit,
    weapon: p.weapon,
    grenades: p.grenades,
    connected: p.connected,
  };
}

function serializeRoom(room) {
  const players = Array.from(room.players.values()).map((p) => sanitizePlayer(p, room.hostId));
  const teamScores = { red: 0, blue: 0 };
  for (const p of room.players.values()) {
    if (p.team === "red") teamScores.red += p.kills;
    if (p.team === "blue") teamScores.blue += p.kills;
  }
  const timeLeftSec =
    room.phase === "playing" && room.endsAt
      ? Math.max(0, Math.ceil((room.endsAt - Date.now()) / 1000))
      : room.durationSec;

  return {
    code: room.code,
    mode: room.mode,
    phase: room.phase,
    hostId: room.hostId,
    scoreLimit: room.scoreLimit,
    durationSec: room.durationSec,
    timeLeftSec,
    maxPlayers: MAX_PLAYERS_BY_MODE[room.mode] || 6,
    teamScores,
    players,
  };
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcast(room, payload, excludePlayerId = null) {
  const msg = JSON.stringify(payload);
  for (const p of room.players.values()) {
    if (excludePlayerId && p.id === excludePlayerId) continue;
    if (p.ws && p.ws.readyState === 1) {
      p.ws.send(msg);
    }
  }
}

function broadcastRoomState(room) {
  broadcast(room, { type: "room_state", room: serializeRoom(room) });
}

function assignTeamForJoin(room) {
  if (room.mode !== "tdm") return null;
  let red = 0;
  let blue = 0;
  for (const p of room.players.values()) {
    if (p.team === "red") red++;
    else if (p.team === "blue") blue++;
  }
  return red <= blue ? "red" : "blue";
}

function rebalanceTeamsIfTdm(room) {
  if (room.mode !== "tdm") {
    for (const p of room.players.values()) p.team = null;
    return;
  }
  let idx = 0;
  for (const p of room.players.values()) {
    if (p.team !== "red" && p.team !== "blue") {
      p.team = idx % 2 === 0 ? "red" : "blue";
    }
    idx++;
  }
}

function pickNextHost(room) {
  for (const p of room.players.values()) {
    if (p.connected) return p.id;
  }
  for (const p of room.players.values()) {
    return p.id;
  }
  return null;
}

function cleanupRoomIfEmpty(room) {
  if (room.players.size === 0) {
    if (room.matchTimer) clearInterval(room.matchTimer);
    for (const t of room.respawnTimers.values()) clearTimeout(t);
    room.respawnTimers.clear();
    rooms.delete(room.code);
  }
}

function buildMatchSummary(room, reason) {
  const players = Array.from(room.players.values()).map((p) => {
    const accuracy = p.shotsFired > 0 ? Math.round((p.shotsHit / p.shotsFired) * 100) : 0;
    const xp = p.kills * 120 + p.shotsHit * 15 + 100;
    return {
      id: p.id,
      name: p.name,
      shirtColor: p.shirtColor,
      team: p.team,
      kills: p.kills,
      deaths: p.deaths,
      shotsFired: p.shotsFired,
      shotsHit: p.shotsHit,
      accuracy,
      xp,
      weapon: p.weapon,
    };
  });

  players.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || b.accuracy - a.accuracy);

  let winnerIds = [];
  let winningTeam = null;
  if (room.mode === "tdm") {
    let red = 0;
    let blue = 0;
    for (const p of players) {
      if (p.team === "red") red += p.kills;
      if (p.team === "blue") blue += p.kills;
    }
    if (red > blue) winningTeam = "red";
    else if (blue > red) winningTeam = "blue";
    else winningTeam = "draw";
    winnerIds = winningTeam === "draw" ? [] : players.filter((p) => p.team === winningTeam).map((p) => p.id);
  } else if (players.length > 0) {
    const topKills = players[0].kills;
    winnerIds = players.filter((p) => p.kills === topKills && topKills > 0).map((p) => p.id);
    if (winnerIds.length === 0) winnerIds = [players[0].id];
  }

  return {
    reason,
    mode: room.mode,
    winnerIds,
    winningTeam,
    scoreboard: players,
  };
}

function endMatch(room, reason) {
  if (room.phase !== "playing") return;
  room.phase = "ended";
  if (room.matchTimer) {
    clearInterval(room.matchTimer);
    room.matchTimer = null;
  }
  for (const t of room.respawnTimers.values()) clearTimeout(t);
  room.respawnTimers.clear();
  room.pendingGrenades.clear();

  const summary = buildMatchSummary(room, reason);
  room.lastSummary = summary;
  broadcast(room, { type: "match_end", summary, room: serializeRoom(room) });
}

function checkMatchWinCondition(room) {
  if (room.phase !== "playing") return;
  if (room.mode === "tdm") {
    let red = 0;
    let blue = 0;
    for (const p of room.players.values()) {
      if (p.team === "red") red += p.kills;
      if (p.team === "blue") blue += p.kills;
    }
    if (red >= room.scoreLimit || blue >= room.scoreLimit) {
      endMatch(room, "score_limit");
    }
  } else {
    for (const p of room.players.values()) {
      if (p.kills >= room.scoreLimit) {
        endMatch(room, "score_limit");
        return;
      }
    }
  }
}

function resolveTarget(room, attacker, { targetId, detectedColor }) {
  const enemies = Array.from(room.players.values()).filter((p) => {
    if (p.id === attacker.id) return false;
    if (!p.alive) return false;
    if (room.mode === "tdm" && p.team && p.team === attacker.team) return false;
    return true;
  });

  if (enemies.length === 0) return null;

  if (targetId) {
    const exact = enemies.find((p) => p.id === targetId);
    if (exact) return exact;
  }

  if (room.mode === "1v1" || enemies.length === 1) {
    return enemies[0];
  }

  if (detectedColor) {
    const c = String(detectedColor).toLowerCase();
    const colorMatch = enemies.find((p) => p.shirtColor === c);
    if (colorMatch) return colorMatch;
  }

  // Fallback when lighting makes shirt color ambiguous
  return enemies[0];
}

function applyDamage(room, attacker, victim, damage, weaponKey) {
  if (!victim || !victim.alive || room.phase !== "playing") return;
  victim.hp = Math.max(0, victim.hp - damage);
  const eliminated = victim.hp <= 0;

  if (eliminated) {
    victim.alive = false;
    victim.deaths += 1;
    victim.respawnAt = Date.now() + RESPAWN_MS;
    attacker.kills += 1;

    if (room.respawnTimers.has(victim.id)) {
      clearTimeout(room.respawnTimers.get(victim.id));
    }
    const timer = setTimeout(() => {
      room.respawnTimers.delete(victim.id);
      if (room.phase !== "playing") return;
      if (!room.players.has(victim.id)) return;
      victim.hp = victim.maxHp;
      victim.alive = true;
      victim.respawnAt = null;
      victim.grenades = 2;
      broadcast(room, {
        type: "player_respawn",
        playerId: victim.id,
        room: serializeRoom(room),
      });
    }, RESPAWN_MS);
    room.respawnTimers.set(victim.id, timer);
  }

  broadcast(room, {
    type: "damage_event",
    attackerId: attacker.id,
    attackerName: attacker.name,
    victimId: victim.id,
    victimName: victim.name,
    weapon: weaponKey,
    damage,
    victimHp: victim.hp,
    eliminated,
    respawnMs: eliminated ? RESPAWN_MS : 0,
    room: serializeRoom(room),
  });

  if (eliminated) {
    checkMatchWinCondition(room);
  }
}

function startMatch(room) {
  room.phase = "playing";
  room.startedAt = Date.now();
  room.endsAt = room.startedAt + room.durationSec * 1000;
  room.lastSummary = null;
  room.pendingGrenades.clear();

  for (const p of room.players.values()) {
    p.hp = p.maxHp;
    p.alive = true;
    p.respawnAt = null;
    p.kills = 0;
    p.deaths = 0;
    p.shotsFired = 0;
    p.shotsHit = 0;
    p.grenades = 2;
    p.nextFireAt = 0;
  }

  if (room.matchTimer) clearInterval(room.matchTimer);
  room.matchTimer = setInterval(() => {
    if (room.phase !== "playing") return;
    const left = Math.max(0, Math.ceil((room.endsAt - Date.now()) / 1000));
    broadcast(room, { type: "timer_tick", timeLeftSec: left });
    if (left <= 0) {
      endMatch(room, "time_expired");
    }
  }, 1000);

  broadcast(room, { type: "match_start", room: serializeRoom(room) });
}

function resetRoomToLobby(room) {
  if (room.matchTimer) {
    clearInterval(room.matchTimer);
    room.matchTimer = null;
  }
  for (const t of room.respawnTimers.values()) clearTimeout(t);
  room.respawnTimers.clear();
  room.pendingGrenades.clear();
  room.phase = "lobby";
  room.startedAt = null;
  room.endsAt = null;

  for (const p of room.players.values()) {
    p.ready = false;
    p.hp = p.maxHp;
    p.alive = true;
    p.respawnAt = null;
    p.kills = 0;
    p.deaths = 0;
    p.shotsFired = 0;
    p.shotsHit = 0;
    p.grenades = 2;
  }
  broadcastRoomState(room);
}

// HTTP Server
const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = urlObj.pathname;

  if (pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, uptimeSec: Math.floor(process.uptime()) }));
    return;
  }

  const roomApiMatch = pathname.match(/^\/api\/room\/([A-Za-z0-9]{4,8})$/);
  if (roomApiMatch) {
    const code = roomApiMatch[1].toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ exists: false, error: "Room not found" }));
      return;
    }
    const host = room.players.get(room.hostId);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        exists: true,
        code: room.code,
        mode: room.mode,
        phase: room.phase,
        playerCount: room.players.size,
        maxPlayers: MAX_PLAYERS_BY_MODE[room.mode] || 6,
        hostName: host ? host.name : "Host",
      })
    );
    return;
  }

  // Serve index.html for / or /room/:code
  let filePath;
  if (pathname === "/" || /^\/room\/[A-Za-z0-9]{4,8}\/?$/.test(pathname)) {
    filePath = path.join(PUBLIC_DIR, "index.html");
  } else {
    const safeRel = path.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, "");
    filePath = path.join(PUBLIC_DIR, safeRel);
  }

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(data);
  });
});

// WebSocket Server
const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  let currentRoom = null;
  let currentPlayer = null;

  function detachFromRoom(graceful) {
    if (!currentRoom || !currentPlayer) return;
    const room = currentRoom;
    const player = currentPlayer;
    currentRoom = null;
    currentPlayer = null;

    if (graceful) {
      if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
      room.players.delete(player.id);
      if (room.hostId === player.id) {
        room.hostId = pickNextHost(room);
      }
      broadcastRoomState(room);
      cleanupRoomIfEmpty(room);
      return;
    }

    // Unexpected disconnect: 20s reconnect window
    player.connected = false;
    player.ws = null;
    if (room.hostId === player.id) {
      const nextConnected = Array.from(room.players.values()).find((p) => p.connected && p.id !== player.id);
      if (nextConnected) room.hostId = nextConnected.id;
    }
    broadcastRoomState(room);

    player.disconnectTimer = setTimeout(() => {
      if (player.connected) return;
      room.players.delete(player.id);
      if (room.hostId === player.id) {
        room.hostId = pickNextHost(room);
      }
      broadcastRoomState(room);
      cleanupRoomIfEmpty(room);
    }, RECONNECT_GRACE_MS);
  }

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      sendJson(ws, { type: "error", message: "Invalid JSON" });
      return;
    }

    switch (msg.type) {
      case "create_room": {
        detachFromRoom(true);
        const mode = VALID_MODES.has(msg.mode) ? msg.mode : "1v1";
        const code = generateRoomCode();
        const playerId = randomId(6);
        const reconnectToken = randomId(12);
        const scoreLimit = Math.max(3, Math.min(50, Number(msg.scoreLimit) || 10));
        const durationSec = Math.max(30, Math.min(600, Number(msg.durationSec) || 180));

        const room = {
          code,
          mode,
          phase: "lobby",
          hostId: playerId,
          scoreLimit,
          durationSec,
          startedAt: null,
          endsAt: null,
          matchTimer: null,
          respawnTimers: new Map(),
          pendingGrenades: new Map(),
          lastSummary: null,
          players: new Map(),
        };

        const player = {
          id: playerId,
          reconnectToken,
          name: sanitizeName(msg.name),
          shirtColor: sanitizeColor(msg.shirtColor),
          team: mode === "tdm" ? "red" : null,
          ready: false,
          hp: 100,
          maxHp: 100,
          alive: true,
          respawnAt: null,
          kills: 0,
          deaths: 0,
          shotsFired: 0,
          shotsHit: 0,
          weapon: "pistol",
          grenades: 2,
          nextFireAt: 0,
          connected: true,
          disconnectTimer: null,
          ws,
        };

        room.players.set(playerId, player);
        rooms.set(code, room);
        currentRoom = room;
        currentPlayer = player;

        sendJson(ws, {
          type: "joined",
          playerId,
          reconnectToken,
          room: serializeRoom(room),
        });
        break;
      }

      case "join_room": {
        const code = String(msg.code || "").trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: "error", message: "Room not found. Check the 4-letter code." });
          return;
        }

        // Attempt reconnect by token
        if (msg.reconnectToken) {
          const existing = Array.from(room.players.values()).find(
            (p) => p.reconnectToken === msg.reconnectToken
          );
          if (existing) {
            if (existing.disconnectTimer) {
              clearTimeout(existing.disconnectTimer);
              existing.disconnectTimer = null;
            }
            existing.ws = ws;
            existing.connected = true;
            currentRoom = room;
            currentPlayer = existing;
            sendJson(ws, {
              type: "joined",
              playerId: existing.id,
              reconnectToken: existing.reconnectToken,
              reconnected: true,
              room: serializeRoom(room),
            });
            broadcastRoomState(room);
            return;
          }
        }

        if (room.phase !== "lobby") {
          sendJson(ws, { type: "error", message: "Match already in progress." });
          return;
        }

        const maxPlayers = MAX_PLAYERS_BY_MODE[room.mode] || 6;
        if (room.players.size >= maxPlayers) {
          sendJson(ws, { type: "error", message: "Room is full." });
          return;
        }

        detachFromRoom(true);
        const playerId = randomId(6);
        const reconnectToken = randomId(12);
        const player = {
          id: playerId,
          reconnectToken,
          name: sanitizeName(msg.name),
          shirtColor: sanitizeColor(msg.shirtColor),
          team: assignTeamForJoin(room),
          ready: false,
          hp: 100,
          maxHp: 100,
          alive: true,
          respawnAt: null,
          kills: 0,
          deaths: 0,
          shotsFired: 0,
          shotsHit: 0,
          weapon: "pistol",
          grenades: 2,
          nextFireAt: 0,
          connected: true,
          disconnectTimer: null,
          ws,
        };

        room.players.set(playerId, player);
        currentRoom = room;
        currentPlayer = player;

        sendJson(ws, {
          type: "joined",
          playerId,
          reconnectToken,
          room: serializeRoom(room),
        });
        broadcastRoomState(room);
        break;
      }

      case "leave_room": {
        detachFromRoom(true);
        sendJson(ws, { type: "left_room" });
        break;
      }

      case "update_player": {
        if (!currentRoom || !currentPlayer) return;
        if (msg.name !== undefined) currentPlayer.name = sanitizeName(msg.name);
        if (msg.shirtColor !== undefined) currentPlayer.shirtColor = sanitizeColor(msg.shirtColor);
        if (msg.team !== undefined && currentRoom.mode === "tdm") {
          if (msg.team === "red" || msg.team === "blue") currentPlayer.team = msg.team;
        }
        if (msg.ready !== undefined && currentRoom.phase === "lobby") {
          currentPlayer.ready = Boolean(msg.ready);
        }
        broadcastRoomState(currentRoom);
        break;
      }

      case "update_room": {
        if (!currentRoom || !currentPlayer) return;
        if (currentRoom.hostId !== currentPlayer.id || currentRoom.phase !== "lobby") return;
        if (msg.mode && VALID_MODES.has(msg.mode)) {
          currentRoom.mode = msg.mode;
          rebalanceTeamsIfTdm(currentRoom);
        }
        if (msg.scoreLimit !== undefined) {
          currentRoom.scoreLimit = Math.max(3, Math.min(50, Number(msg.scoreLimit) || 10));
        }
        if (msg.durationSec !== undefined) {
          currentRoom.durationSec = Math.max(30, Math.min(600, Number(msg.durationSec) || 180));
        }
        broadcastRoomState(currentRoom);
        break;
      }

      case "start_match": {
        if (!currentRoom || !currentPlayer) return;
        if (currentRoom.hostId !== currentPlayer.id) {
          sendJson(ws, { type: "error", message: "Only the host can start the match." });
          return;
        }
        if (currentRoom.phase !== "lobby") return;

        const connected = Array.from(currentRoom.players.values()).filter((p) => p.connected);
        if (connected.length < 2) {
          sendJson(ws, { type: "error", message: "Need at least 2 players to start." });
          return;
        }
        const allReady = connected.every((p) => p.ready);
        if (!allReady) {
          sendJson(ws, { type: "error", message: "Everyone must ready up before starting." });
          return;
        }

        startMatch(currentRoom);
        break;
      }

      case "switch_weapon": {
        if (!currentRoom || !currentPlayer) return;
        if (VALID_WEAPONS[msg.weapon]) {
          currentPlayer.weapon = msg.weapon;
        }
        break;
      }

      case "fire": {
        if (!currentRoom || !currentPlayer) return;
        if (currentRoom.phase !== "playing" || !currentPlayer.alive) return;

        const weaponKey = VALID_WEAPONS[msg.weapon] ? msg.weapon : currentPlayer.weapon;
        const spec = VALID_WEAPONS[weaponKey];
        const now = Date.now();
        if (now < (currentPlayer.nextFireAt || 0)) {
          return; // rate limit
        }
        currentPlayer.nextFireAt = now + spec.cooldownMs * 0.7;
        currentPlayer.weapon = weaponKey;
        currentPlayer.shotsFired += 1;

        if (!msg.hit) return;

        const victim = resolveTarget(currentRoom, currentPlayer, {
          targetId: msg.targetId,
          detectedColor: msg.detectedColor,
        });
        if (!victim) return;

        currentPlayer.shotsHit += 1;
        let dmg = spec.dmg;
        if (weaponKey === "shotgun") {
          const dist = Number(msg.distanceM);
          dmg = Number.isFinite(dist) && dist > spec.closeRangeM ? spec.dmgMid : spec.dmgClose;
        }
        applyDamage(currentRoom, currentPlayer, victim, dmg, weaponKey);
        break;
      }

      case "grenade_throw": {
        if (!currentRoom || !currentPlayer) return;
        if (currentRoom.phase !== "playing" || !currentPlayer.alive) return;
        if (currentPlayer.grenades <= 0) {
          sendJson(ws, { type: "error", message: "No grenades left." });
          return;
        }
        currentPlayer.grenades -= 1;
        const grenadeId = randomId(4);
        currentRoom.pendingGrenades.set(grenadeId, {
          attackerId: currentPlayer.id,
          thrownAt: Date.now(),
        });
        sendJson(ws, { type: "grenade_ack", grenadeId, grenadesLeft: currentPlayer.grenades });
        broadcast(
          currentRoom,
          { type: "grenade_thrown", grenadeId, attackerId: currentPlayer.id, attackerName: currentPlayer.name },
          currentPlayer.id
        );
        break;
      }

      case "grenade_detonate": {
        if (!currentRoom || !currentPlayer) return;
        if (currentRoom.phase !== "playing") return;
        const pending = currentRoom.pendingGrenades.get(msg.grenadeId);
        if (!pending || pending.attackerId !== currentPlayer.id) return;
        currentRoom.pendingGrenades.delete(msg.grenadeId);

        const targets = Array.isArray(msg.targets) ? msg.targets : [];
        const hitVictims = new Set();

        for (const t of targets) {
          const victim = resolveTarget(currentRoom, currentPlayer, {
            targetId: t.targetId,
            detectedColor: t.detectedColor,
          });
          if (victim && !hitVictims.has(victim.id)) {
            hitVictims.add(victim.id);
            const dmg = t.direct ? 75 : 55;
            applyDamage(currentRoom, currentPlayer, victim, dmg, "grenade");
          }
        }

        // Splash fallback in 1v1 if grenade exploded while opponent was nearby/on-screen
        if (hitVictims.size === 0 && msg.splashFallback) {
          const victim = resolveTarget(currentRoom, currentPlayer, {});
          if (victim) {
            applyDamage(currentRoom, currentPlayer, victim, 50, "grenade");
          }
        }
        break;
      }

      case "back_to_lobby": {
        if (!currentRoom || !currentPlayer) return;
        if (currentRoom.phase !== "ended" && currentRoom.hostId !== currentPlayer.id) return;
        resetRoomToLobby(currentRoom);
        break;
      }

      case "ping": {
        sendJson(ws, { type: "pong", t: msg.t });
        break;
      }
    }
  });

  ws.on("close", () => {
    detachFromRoom(false);
  });
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`DEAD AIM AR server listening on http://localhost:${PORT}`);
  });
}

module.exports = { server, wss, rooms };
