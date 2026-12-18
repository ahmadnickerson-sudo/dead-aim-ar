# DEAD AIM AR

Browser-based AR phone-camera multiplayer shooter with regular guns, real-time person detection, and a built-in Solo Practice arena.

## Features
- **Rear Camera AR View** (`getUserMedia` environment camera, iOS Safari `playsinline muted autoplay`) with automatic fallback to a **Simulated AR Practice Arena** when no camera is available.
- **In-Browser Person Detection**: Lazy-loads TensorFlow.js + COCO-SSD (`lite_mobilenet_v2`) to bracket detected players with live distance readouts (`> 4.2m`) and torso shirt-color matching for 3+ player matches.
- **Regular Guns & Frag Grenades**:
  - **9mm Tactical Pistol** (semi-auto, 12-rd mag, infinite reserve, 25 dmg)
  - **M4 Carbine** (full-auto hold-to-fire, 30-rd mag, 90 reserve, 18 dmg)
  - **12-Gauge Pump Shotgun** (wide spread reticle, 6 shells, 24 reserve, 45 close / 28 mid dmg)
  - **Frag Grenade** (2 per life, 1.5s fuse arc, blast shake & splash damage)
- **Multiplayer over WebSockets**:
  - 4-letter room codes, `/?room=CODE` invite links, `/api/room/CODE` status API, host handover, ready-up, 20s reconnect grace period.
  - Modes: **1v1**, **Free-for-All** (up to 6), **Team Deathmatch** (Red vs Blue).
- **Synthesized Web Audio SFX** (distinct gun cracks, shotgun pump, explosion boom, reload clicks, hitmarker tick, mute toggle saved in `localStorage`).

## Run Locally
```bash
npm install
npm start
```
Open `http://localhost:3000` (HTTPS is required on phones for camera access — Render provides HTTPS automatically).

## Deploy on Render
Connect this repository to Render as a Node Web Service (or use the included `render.yaml`):
- Build Command: `npm install`
- Start Command: `npm start`
