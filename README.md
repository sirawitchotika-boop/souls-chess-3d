# Souls Chess 3D

A Dark Souls-inspired 3D Western Chess game built for mobile browsers with Three.js, TypeScript, and Vite.

**Live Preview:** https://sirawitchotika-boop.github.io/souls-chess-3d/

## v1.0 Complete — Feature Summary
- **Atmospheric Dark Souls Title Overlay (`index.html`, `src/main.ts`):** Live 3D cathedral backdrop with `Press to Begin`, `Continue Match` (shown when a saved match exists), `New Game`, `Easy | Med | Hard` selector, and instant first-tap WebAudio BGM unlock (bypassed when `?fen=` is set)
- **GitHub-Pages-Safe PWA Support (`public/manifest.webmanifest`, `public/icons/`):** Installable portrait mobile web app with relative `./` paths for `/souls-chess-3d/`, `192×192` & `512×512` gilded crest icons, and mobile full-screen meta tags
- **Tactical Mobile UX (`MatchStorage.ts`, `BoardStage.ts`, `PieceRoster.ts`):** Auto-save & instant resume (`localStorage`), one-tap crimson Enemy Danger Zone toggle (1 pooled draw call), 12-champion Warrior Codex with 1-tap voice audition, and polished Game-Over summary
- **Dual-LOD 60 FPS Mobile Architecture:** ~1.3 MB initial Board LOD load (`0` resting `SkinnedMesh` rigs, `274,644` tris), lazy background PBR Hero duel rigs, Gothic Cathedral Ruins arena, 6 class-unique signature movie VFX, and 1F-pan / 2F-twist mobile camera

See [docs/TEST_GUIDE_V1.md](./docs/TEST_GUIDE_V1.md) for v1.0 automated verification results and an Android Chrome testing checklist.

## Roadmap (v1.0 Complete)
- [x] Phase 1: Hero King character showcase & GitHub Pages deployment
- [x] Phase 2A–2D: Full 12-piece roster, Dual-LOD mobile FPS overhaul, clickable mobile HUD & playable 8×8 Souls Chess
- [x] Phase 3–4B: Real CC0 studio Foley, synced footsteps, warrior voices, Audio & Quick-Settings sheet, hit-stop, shake & Souls banners
- [x] Phase 5: Custom mobile gesture camera (1F Pan / 2F Twist+Tilt+Pinch), seamless 68s BGM, sharp/heavy 3-beat slashes & movie-grade attack VFX
- [x] Phase 6A: Smart tap targeting (legal floor tile priority + 1.10m hit-cylinders), ghost-click-safe Promotion Picker, ultra-dark Souls stingers & 5-archetype warrior voices
- [x] Phase 6B: Class-unique attack animations & 6 signature movie VFX
- [x] Phase 7A: Gothic Cathedral Ruins arena (obsidian dais, corner pillars, flickering braziers, pooled embers & floor mist)
- [x] Phase 7B: One-tap Enemy Danger Zone, auto-save/resume, Warrior Codex & Game-Over summary
- [x] Phase 8: Dark Souls title screen, GitHub-Pages-safe PWA installability, Three.js disposal hardening & v1.0 test guide

## Local Development

```bash
npm ci
npm run fetch-assets
npm run dev
```

## Asset Attribution & Licensing
- Character rigs and motion-captured animations are fetched at build time from [OpenGame Game Character Database](https://characters.opengame.io) and intentionally excluded from git history (`public/assets/opengame/` is in `.gitignore`).
- Weapon models (`claymore.glb`, `battle_axe.glb`) are CC0 models from Mint.
