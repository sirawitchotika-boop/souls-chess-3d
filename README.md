# Souls Chess 3D

A Dark Souls-inspired 3D Western Chess game built for mobile browsers with Three.js, TypeScript, and Vite.

**Live Preview:** https://sirawitchotika-boop.github.io/souls-chess-3d/

## Current Milestone — Phase 4B: Studio Foley, Warrior Voices & Audio Settings
- **Real CC0 Studio Foley & Human Voices (`474 KB` total):** BigSoundBank footsteps (`light` boots, `heavy` golem/armor stomps, `hoof` knight leaps), warm rosewood board settle, meaty 4-layer melee cleaves + armor collapse, OpenGameArt real male/female attack grunts & defeat groans, Gothic Cathedral organ BGM, and optional soft cathedral wind
- **Audio & Quick-Settings Sheet:** tapping the bottom-right Speaker button opens live sliders for **Music**, **SFX & Voices**, **Cathedral Wind** (default OFF), **Phone Haptics**, **Mute All**, **Test Clash**, and **Action-Cam** (`All` / `Major` / `Off`)
- **Souls Combat Feel ("Juice"):** 72–95 ms hit-stop impact freeze-frames, trauma-damped camera shake, full-width serif `CHECK` / `CHAMPION ASCENDED` / `YOU DIED` / `VICTORY ACHIEVED` banners, landing dust puffs, and zero-skinning idle breathing + selected warrior hover lift
- **Distinct 12-Piece Roster, Dual-LOD & Clamped Panning:** ~1.3 MB initial Board LOD load (`0` resting rigs), lazy full-PBR Hero duel models, enemy threat-range highlights, and clamped two-finger XZ panning with 1-tap `Board` recenter

## Roadmap
- [x] Phase 1: Hero King character showcase & GitHub Pages deployment
- [x] Phase 2A–2D: Full 12-piece roster, Dual-LOD mobile FPS overhaul, clickable mobile HUD & playable 8×8 Souls Chess
- [x] Phase 3: Clamped board panning, procedural haptics, and defeat ember / promotion burst VFX
- [x] Phase 4A–4B: Real CC0 studio Foley, synced footsteps, male/female warrior voices, Gothic BGM, Audio & Quick-Settings sheet, hit-stop, shake & Souls banners
- [ ] Phase 4C: Cathedral ruins arena (pillars, corner braziers, mist), one-tap Enemy Danger Zone, auto-save/resume & warrior codex
- [ ] Phase 5: Movie-grade epic attack VFX (slow-mo impact flash, class elemental strikes, dynamic clash lighting & ground fissures)

## Local Development

```bash
npm ci
npm run fetch-assets
npm run dev
```

## Asset Attribution & Licensing
- Character rigs and motion-captured animations are fetched at build time from [OpenGame Game Character Database](https://characters.opengame.io) and intentionally excluded from git history (`public/assets/opengame/` is in `.gitignore`).
- Weapon models (`claymore.glb`, `battle_axe.glb`) are CC0 models from Mint.
