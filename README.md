# Souls Chess 3D

A Dark Souls-inspired 3D Western Chess game built for mobile browsers with Three.js, TypeScript, and Vite.

**Live Preview:** https://sirawitchotika-boop.github.io/souls-chess-3d/

## Current Milestone — Phase 5: Mobile Gesture Camera, Seamless BGM & Movie-Grade Attack VFX
- **Mobile-First Board Camera (`MobileBoardCamera.ts`):** 1-finger drag pans smoothly across the board with inertia & `±7.4` bounds, 2-finger pinch zooms, 2-finger twist rotates left/right, 2-finger vertical drag tilts elevation, and 1-tap `Board` / `Angle` / `Top` recenters cleanly
- **Movie-Grade Epic Attack VFX:** dynamic clash `PointLight` illuminating armor & stone tiles, 3D expanding crescent energy slash wave, camera-billboarded anamorphic lens flare, double arena shockwave + 360° swirling ember vortex, Hit-Stop (`75–95 ms`), slow-motion impact ramp, FOV punch-in, and impact flash frame
- **Seamless 68s Cathedral BGM & 3-Beat Slash Audio:** full-length Gothic organ & cello track with natural cadence fade + cathedral breath, sharp vs. heavy 3-beat melee cleaves (`capture.mp3` / `capture_heavy.mp3`), synced class footsteps, real human male/female warrior voices, and live Audio & Quick-Settings sheet (`All` / `Major` / `Off` Action-Cam)
- **Distinct 12-Piece Roster & Dual-LOD Performance:** ~1.3 MB initial Board LOD load (`0` resting rigs), zero-skinning idle breathing + hover lift, lazy full-PBR Hero duel models, and enemy threat-range inspection

## Roadmap
- [x] Phase 1: Hero King character showcase & GitHub Pages deployment
- [x] Phase 2A–2D: Full 12-piece roster, Dual-LOD mobile FPS overhaul, clickable mobile HUD & playable 8×8 Souls Chess
- [x] Phase 3–4B: Real CC0 studio Foley, synced footsteps, warrior voices, Audio & Quick-Settings sheet, hit-stop, shake & Souls banners
- [x] Phase 5: Custom mobile gesture camera (1F Pan / 2F Twist+Tilt+Pinch), seamless 68s BGM, sharp/heavy 3-beat slashes & movie-grade attack VFX
- [ ] Phase 6: Cathedral ruins arena (pillars, corner braziers, mist), one-tap Enemy Danger Zone, auto-save/resume & warrior codex

## Local Development

```bash
npm ci
npm run fetch-assets
npm run dev
```

## Asset Attribution & Licensing
- Character rigs and motion-captured animations are fetched at build time from [OpenGame Game Character Database](https://characters.opengame.io) and intentionally excluded from git history (`public/assets/opengame/` is in `.gitignore`).
- Weapon models (`claymore.glb`, `battle_axe.glb`) are CC0 models from Mint.
