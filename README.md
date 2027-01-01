# Souls Chess 3D

A Dark Souls-inspired 3D Western Chess game built for mobile browsers with Three.js, TypeScript, and Vite.

**Live Preview:** https://sirawitchotika-boop.github.io/souls-chess-3d/

## Current Milestone — Phase 2: Playable 8×8 3D Souls Chess
- **Full 12-Piece Soulslike Roster** (6 White Ashen Order + 6 Black Abyssal Legion) with CC0 medieval weapons and shared Mixamo animations
- **Seam-Safe Mobile `gltf-transform` Pipeline:** reduces 92 MB raw models / ~2.4 GB raw VRAM down to ~8.3 MB download / ~33 MB shared GPU texture VRAM for smooth Android Chrome play
- **Full Western Chess (`chess.js`):** legal moves, castling, en passant, pawn promotion picker, check/checkmate/stalemate/draw, Undo, and New Game confirmation
- **Easy / Medium / Hard AI Bot:** responsive alpha-beta search with piece-square tables and mobile-safe time budgets
- **Action-Cam Capture Duels:** low-angle 3D clash camera with blade-synced slash ribbons, sparks, ground shockwaves, one-tap `Skip`, and `Fast Mode` toggle

## Roadmap
- [x] Phase 1: Hero King character showcase & GitHub Pages deployment
- [x] Phase 2A: Full 12-piece roster & seam-safe mobile `gltf-transform` optimization pipeline
- [x] Phase 2B: Clickable mobile 8×8 HUD mockup & design sign-off
- [x] Phase 2C: Full playable 8×8 3D Souls Chess (`chess.js`, Easy/Med/Hard AI, marches & Action-Cam capture duels)
- [ ] Phase 3: Combat/board audio, phone haptics, extra defeat VFX polish, and PWA support

## Local Development

```bash
npm ci
npm run fetch-assets
npm run dev
```

## Asset Attribution & Licensing
- Character rigs and motion-captured animations are fetched at build time from [OpenGame Game Character Database](https://characters.opengame.io) and intentionally excluded from git history (`public/assets/opengame/` is in `.gitignore`).
- Weapon models (`claymore.glb`, `battle_axe.glb`) are CC0 models from Mint.
