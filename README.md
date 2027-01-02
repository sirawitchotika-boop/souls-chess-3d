# Souls Chess 3D

A Dark Souls-inspired 3D Western Chess game built for mobile browsers with Three.js, TypeScript, and Vite.

**Live Preview:** https://sirawitchotika-boop.github.io/souls-chess-3d/

## Current Milestone — Phase 7A: Gothic Cathedral Ruins Arena
- **Stepped Obsidian Sanctuary Dais (`ArenaEnv.ts`):** 3-tier sculpted obsidian sanctuary platform with aged bronze step trim and low crumbled outer gothic curbs surrounding the 8×8 board
- **4 Weathered Gothic Corner Ruins / Pillars (`ArenaEnv.ts`):** Tall arch-ribbed rear ruins framing the horizon and low broken front stumps placed at `±11.4m` (safely outside the board and `±7.4m` camera pan area — never blocking taps or camera sightlines)
- **4 Flickering Iron Braziers & Pooled Embers (`ArenaEnv.ts`):** Warm flickering bonfire lighting with crossed flame shaders and 88 GPU-pooled rising embers in a single draw call (zero per-frame allocations)
- **Masked Cathedral Floor Mist (`ArenaEnv.ts`):** 2 subtle drifting shader mist layers mathematically masked clear of the entire 8×8 playable board so chess pieces stay crisp and high-contrast
- **Dual-LOD 60 FPS Mobile Architecture:** ~1.3 MB initial Board LOD load (`0` resting `SkinnedMesh` rigs), lazy background PBR Hero duel rigs, and 1F-pan / 2F-twist mobile camera

## Roadmap
- [x] Phase 1: Hero King character showcase & GitHub Pages deployment
- [x] Phase 2A–2D: Full 12-piece roster, Dual-LOD mobile FPS overhaul, clickable mobile HUD & playable 8×8 Souls Chess
- [x] Phase 3–4B: Real CC0 studio Foley, synced footsteps, warrior voices, Audio & Quick-Settings sheet, hit-stop, shake & Souls banners
- [x] Phase 5: Custom mobile gesture camera (1F Pan / 2F Twist+Tilt+Pinch), seamless 68s BGM, sharp/heavy 3-beat slashes & movie-grade attack VFX
- [x] Phase 6A: Smart tap targeting (legal floor tile priority + 1.10m hit-cylinders), ghost-click-safe Promotion Picker, ultra-dark Souls stingers & 5-archetype warrior voices
- [x] Phase 6B: Class-unique attack animations & 6 signature faction-colored movie VFX
- [x] Phase 7A: Gothic Cathedral Ruins arena (obsidian dais, corner pillars, flickering braziers, pooled embers & floor mist)
- [ ] Phase 7B: One-tap Enemy Danger Zone, auto-save/resume, Warrior Codex & Game-Over summary
- [ ] Phase 8: Dark Souls title screen, GitHub-Pages-safe PWA installability & v1.0 polish

## Local Development

```bash
npm ci
npm run fetch-assets
npm run dev
```

## Asset Attribution & Licensing
- Character rigs and motion-captured animations are fetched at build time from [OpenGame Game Character Database](https://characters.opengame.io) and intentionally excluded from git history (`public/assets/opengame/` is in `.gitignore`).
- Weapon models (`claymore.glb`, `battle_axe.glb`) are CC0 models from Mint.
