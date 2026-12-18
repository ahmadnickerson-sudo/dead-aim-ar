const assert = require("assert");
const WebSocket = require("ws");
const { server } = require("../server");

function waitForMsg(ws, predicate, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off("message", onMsg);
      reject(new Error("Timed out waiting for WebSocket message"));
    }, timeoutMs);
    function onMsg(raw) {
      const msg = JSON.parse(String(raw));
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off("message", onMsg);
        resolve(msg);
      }
    }
    ws.on("message", onMsg);
  });
}

function connect(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

function send(ws, obj) {
  ws.send(JSON.stringify(obj));
}

async function run() {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  console.log(`[WS TEST] Server listening on port ${port}`);

  try {
    // 1. Health check
    const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
    assert.strictEqual(healthRes.status, 200);
    const health = await healthRes.json();
    assert.strictEqual(health.ok, true);

    // 2. Create 3-player FFA room (scoreLimit = 3)
    const wsA = await connect(port);
    const pJoinedA = waitForMsg(wsA, (m) => m.type === "joined");
    send(wsA, { type: "create_room", name: "Alice", mode: "ffa", shirtColor: "red", scoreLimit: 3, durationSec: 120 });
    const joinedA = await pJoinedA;
    const code = joinedA.room.code;
    assert.strictEqual(code.length, 4);
    assert.ok(joinedA.reconnectToken, "should issue reconnectToken to owner");
    assert.strictEqual(joinedA.room.players[0].reconnectToken, undefined, "must strip reconnectToken from room_state");

    // 3. Check /api/room/:code
    const roomApiRes = await fetch(`http://127.0.0.1:${port}/api/room/${code}`);
    assert.strictEqual(roomApiRes.status, 200);
    const roomApi = await roomApiRes.json();
    assert.strictEqual(roomApi.exists, true);
    assert.strictEqual(roomApi.code, code);

    // 4. Bob (blue) & Carol (green) join
    const wsB = await connect(port);
    const pJoinedB = waitForMsg(wsB, (m) => m.type === "joined");
    send(wsB, { type: "join_room", code, name: "Bob", shirtColor: "blue" });
    const joinedB = await pJoinedB;

    const wsC = await connect(port);
    const pJoinedC = waitForMsg(wsC, (m) => m.type === "joined");
    send(wsC, { type: "join_room", code, name: "Carol", shirtColor: "green" });
    const joinedC = await pJoinedC;

    // 5. Starting before ready must fail
    const pStartErr = waitForMsg(wsA, (m) => m.type === "error");
    send(wsA, { type: "start_match" });
    const startErr = await pStartErr;
    assert.ok(startErr.message.toLowerCase().includes("ready"));

    // 6. Ready up all 3 players and start match
    send(wsA, { type: "update_player", ready: true });
    send(wsB, { type: "update_player", ready: true });
    const pAllReady = waitForMsg(wsA, (m) => m.type === "room_state" && m.room.players.every((p) => p.ready));
    send(wsC, { type: "update_player", ready: true });
    await pAllReady;

    const pStartA = waitForMsg(wsA, (m) => m.type === "match_start");
    const pStartB = waitForMsg(wsB, (m) => m.type === "match_start");
    send(wsA, { type: "start_match" });
    await Promise.all([pStartA, pStartB]);
    console.log("[WS TEST] Room create, join, shirt colors, ready-up & match_start OK");

    // 7. Pistol hit (25 dmg) on Bob via shirt color "blue"
    const pDmg1 = waitForMsg(wsB, (m) => m.type === "damage_event");
    send(wsA, { type: "fire", weapon: "pistol", hit: true, detectedColor: "blue", distanceM: 3.5 });
    const dmg1 = await pDmg1;
    assert.strictEqual(dmg1.victimId, joinedB.playerId);
    assert.strictEqual(dmg1.damage, 25);
    assert.strictEqual(dmg1.victimHp, 75);

    // 8. Rifle hit (18 dmg) on Bob
    await new Promise((r) => setTimeout(r, 150));
    const pDmg2 = waitForMsg(wsB, (m) => m.type === "damage_event");
    send(wsA, { type: "fire", weapon: "rifle", hit: true, detectedColor: "blue", distanceM: 4.0 });
    const dmg2 = await pDmg2;
    assert.strictEqual(dmg2.damage, 18);
    assert.strictEqual(dmg2.victimHp, 57);

    // 9. Shotgun close-range hit (45 dmg at 3.0m) on Bob
    await new Promise((r) => setTimeout(r, 150));
    const pDmg3 = waitForMsg(wsB, (m) => m.type === "damage_event");
    send(wsA, { type: "fire", weapon: "shotgun", hit: true, detectedColor: "blue", distanceM: 3.0 });
    const dmg3 = await pDmg3;
    assert.strictEqual(dmg3.damage, 45);
    assert.strictEqual(dmg3.victimHp, 12);

    // 10. Shotgun mid-range hit (28 dmg at 6.5m) eliminates Bob (Kill #1 for Alice)
    await new Promise((r) => setTimeout(r, 680));
    const pDmg4 = waitForMsg(wsB, (m) => m.type === "damage_event");
    send(wsA, { type: "fire", weapon: "shotgun", hit: true, detectedColor: "blue", distanceM: 6.5 });
    const dmg4 = await pDmg4;
    assert.strictEqual(dmg4.damage, 28);
    assert.strictEqual(dmg4.eliminated, true);
    assert.strictEqual(dmg4.victimHp, 0);
    console.log("[WS TEST] Pistol, Rifle, Shotgun close/mid damage & elimination OK");

    // 11. Wait for Bob's 3s respawn
    const pRespawn = waitForMsg(wsB, (m) => m.type === "player_respawn" && m.playerId === joinedB.playerId, 4500);
    const respawnMsg = await pRespawn;
    const bobAfter = respawnMsg.room.players.find((p) => p.id === joinedB.playerId);
    assert.strictEqual(bobAfter.alive, true);
    assert.strictEqual(bobAfter.hp, 100);
    assert.strictEqual(bobAfter.grenades, 2);
    console.log("[WS TEST] 3-second respawn OK");

    // 12. Frag grenade throw & detonation on Carol (75 dmg) + Pistol kill (Kill #2)
    const pGrenAck = waitForMsg(wsA, (m) => m.type === "grenade_ack");
    send(wsA, { type: "grenade_throw" });
    const grenAck = await pGrenAck;
    assert.strictEqual(grenAck.grenadesLeft, 1);

    const pGrenDmg = waitForMsg(wsC, (m) => m.type === "damage_event");
    send(wsA, {
      type: "grenade_detonate",
      grenadeId: grenAck.grenadeId,
      targets: [{ detectedColor: "green", distanceM: 3.2, direct: true }],
    });
    const grenDmg = await pGrenDmg;
    assert.strictEqual(grenDmg.victimId, joinedC.playerId);
    assert.strictEqual(grenDmg.damage, 75);
    assert.strictEqual(grenDmg.victimHp, 25);

    const pKill2 = waitForMsg(wsA, (m) => m.type === "damage_event" && m.eliminated);
    send(wsA, { type: "fire", weapon: "pistol", hit: true, detectedColor: "green", distanceM: 3.0 });
    await pKill2;
    console.log("[WS TEST] Frag grenade damage & kill #2 OK");

    // 13. Final kill (#3) triggers match_end Victory/Defeat
    const pMatchEndA = waitForMsg(wsA, (m) => m.type === "match_end");
    const pMatchEndB = waitForMsg(wsB, (m) => m.type === "match_end");
    // 2 close-range shotgun blasts + 1 pistol on Bob (45 + 45 + 25 = 115)
    await new Promise((r) => setTimeout(r, 200));
    send(wsA, { type: "fire", weapon: "shotgun", hit: true, detectedColor: "blue", distanceM: 2.5 });
    await new Promise((r) => setTimeout(r, 700));
    send(wsA, { type: "fire", weapon: "shotgun", hit: true, detectedColor: "blue", distanceM: 2.5 });
    await new Promise((r) => setTimeout(r, 700));
    send(wsA, { type: "fire", weapon: "pistol", hit: true, detectedColor: "blue", distanceM: 2.5 });

    const [endA, endB] = await Promise.all([pMatchEndA, pMatchEndB]);
    assert.ok(endA.summary.winnerIds.includes(joinedA.playerId), "Alice should win");
    assert.strictEqual(endB.summary.scoreboard[0].kills, 3);
    console.log("[WS TEST] Match end victory/defeat & scoreboard OK");

    // 14. Reconnect test for Bob
    wsB.close();
    await new Promise((r) => setTimeout(r, 150));
    const wsB2 = await connect(port);
    const pRejoin = waitForMsg(wsB2, (m) => m.type === "joined");
    send(wsB2, { type: "join_room", code, reconnectToken: joinedB.reconnectToken });
    const rejoin = await pRejoin;
    assert.strictEqual(rejoin.reconnected, true);
    assert.strictEqual(rejoin.playerId, joinedB.playerId);
    console.log("[WS TEST] Reconnect by token OK");

    // 15. Back to lobby
    const pLobby = waitForMsg(wsA, (m) => m.type === "room_state" && m.room.phase === "lobby");
    send(wsA, { type: "back_to_lobby" });
    await pLobby;
    console.log("[WS TEST] Back to lobby OK");

    wsA.close();
    wsB2.close();
    wsC.close();
    console.log("ALL WEBSOCKET MULTIPLAYER TESTS PASSED!");
  } finally {
    server.close();
  }
}

run().catch((err) => {
  console.error("WS TEST FAILED:", err);
  process.exit(1);
});
