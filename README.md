# Souls Chess 3D

A Dark Souls-inspired 3D Western Chess game built for mobile browsers with Three.js, TypeScript, and Vite.

**Live Preview:** https://sirawitchotika-boop.github.io/souls-chess-3d/

## Current Milestone — Phase 6A: Smart Tap Targeting & Dark-Gothic Audio Overhaul
- **Smart Mobile Tap Targeting (`main.ts`):** When a White piece is selected, legal destination floor tiles take priority over piece hit-cylinders, and hit-cylinders are trimmed to `1.10 m` centered on base/torso so standing warriors never block tapping the tile directly behind them
- **Dark-Gothic Souls Stingers (CC0 1.0):** Authentic "Bonfire Lit" fire whoosh + resonant bronze hum on promotion (`promote.mp3`), solemn cathedral choir/organ swell + deep church bell on victory (`victory.mp3`), hollow dark metallic drone + mournful low cello/bell groan on defeat (`defeat.mp3`), and muffled iron cathedral bell + tense low string scrape on check (`check.mp3`)
- **5-Archetype Warrior Voices (CC0 1.0):** Species-authentic attack & defeat cues across Noble Humans (`Roderic`, `Venn`, White Pawns), Queens/Valkyries (`Lualhati` crisp, `Veyra` abyssal reverb), Beast Knights (`Cernun`, `Borak`), Magma Golem (`Citrinus` tectonic stone roar + lava crackle & boulder crumble; zero human voice), and Abyssal Demons/Hollows (`Istra`, `Zoltan`, `Calderon`, Black Pawns)
- **Dual-LOD 60 FPS Mobile Architecture & Movie VFX:** ~1.3 MB initial Board LOD load (`0` resting rigs), 1F-pan / 2F-twist mobile camera, seamless 68s Gothic organ BGM, sharp/heavy 3-beat slashes, dynamic clash `PointLight`, 3D crescent wave, lens flare, Hit-Stop & slow-mo ramp

## Roadmap
- [x] Phase 1: Hero King character showcase & GitHub Pages deployment
- [x] Phase 2A–2D: Full 12-piece roster, Dual-LOD mobile FPS overhaul, clickable mobile HUD & playable 8×8 Souls Chess
- [x] Phase 3–4B: Real CC0 studio Foley, synced footsteps, warrior voices, Audio & Quick-Settings sheet, hit-stop, shake & Souls banners
- [x] Phase 5: Custom mobile gesture camera (1F Pan / 2F Twist+Tilt+Pinch), seamless 68s BGM, sharp/heavy 3-beat slashes & movie-grade attack VFX
- [x] Phase 6A: Smart tap targeting (legal floor tile priority + 1.10m hit-cylinders), Dark-Gothic Souls stingers & 5-archetype warrior voices
- [ ] Phase 6B: Class-unique attack animations & 6 signature faction-colored movie VFX
- [ ] Phase 7: Cathedral ruins arena (pillars, corner braziers, mist), one-tap Enemy Danger Zone, auto-save/resume & warrior codex

## Local Development

```bash
npm ci
npm run fetch-assets
npm run dev
```

## Asset Attribution & Licensing
- Character rigs and motion-captured animations are fetched at build time from [OpenGame Game Character Database](https://characters.opengame.io) and intentionally excluded from git history (`public/assets/opengame/` is in `.gitignore`).
- Weapon models (`claymore.glb`, `battle_axe.glb`) are CC0 models from Mint.
