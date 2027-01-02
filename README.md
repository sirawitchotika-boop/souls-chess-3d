# Souls Chess 3D

A Dark Souls-inspired 3D Western Chess game built for mobile browsers with Three.js, TypeScript, and Vite.

**Live Preview:** https://sirawitchotika-boop.github.io/souls-chess-3d/

## Current Milestone — Phase 7B: Tactical Mobile UX, Auto-Save/Resume & Warrior Codex
- **Auto-Save & Instant Resume (`MatchStorage.ts`):** Persists FEN, full PGN move history, AI difficulty, and turn to `localStorage` after every move; restores automatically on reload (`Match Resumed` toast, bypassed when `?fen=` is set) and clears cleanly on `New`
- **One-Tap Enemy Danger Zone (`BoardStage.ts`):** Compact `Danger` HUD toggle highlighting every square currently attacked by Black via a single pooled `InstancedMesh` draw call (`0` draw calls when toggled off), updating automatically after every move
- **Quick Warrior Codex (`<dialog>`):** Mobile-safe modal with faction filter listing all 12 White & Black champions (symbol, name, role, weapon, signature attack, short Souls lore, and 1-tap voice audition via `SoundFX.ts`)
- **Game-Over Summary Polish:** Checkmate, Stalemate, and Draw banners now display move count, material score, and AI tier alongside `Inspect Board` and `Rematch` actions
- **Dual-LOD 60 FPS Mobile Architecture:** ~1.3 MB initial Board LOD load (`0` resting `SkinnedMesh` rigs), lazy background PBR Hero duel rigs, Gothic Cathedral Ruins arena, and 1F-pan / 2F-twist mobile camera

## Roadmap
- [x] Phase 1: Hero King character showcase & GitHub Pages deployment
- [x] Phase 2A–2D: Full 12-piece roster, Dual-LOD mobile FPS overhaul, clickable mobile HUD & playable 8×8 Souls Chess
- [x] Phase 3–4B: Real CC0 studio Foley, synced footsteps, warrior voices, Audio & Quick-Settings sheet, hit-stop, shake & Souls banners
- [x] Phase 5: Custom mobile gesture camera (1F Pan / 2F Twist+Tilt+Pinch), seamless 68s BGM, sharp/heavy 3-beat slashes & movie-grade attack VFX
- [x] Phase 6A: Smart tap targeting (legal floor tile priority + 1.10m hit-cylinders), ghost-click-safe Promotion Picker, ultra-dark Souls stingers & 5-archetype warrior voices
- [x] Phase 6B: Class-unique attack animations & 6 signature movie VFX
- [x] Phase 7A: Gothic Cathedral Ruins arena (obsidian dais, corner pillars, flickering braziers, pooled embers & floor mist)
- [x] Phase 7B: One-tap Enemy Danger Zone, auto-save/resume, Warrior Codex & Game-Over summary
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
