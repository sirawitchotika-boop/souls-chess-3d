# Souls Chess 3D

A Dark Souls-inspired 3D Western Chess game built for mobile browsers with Three.js, TypeScript, and Vite.

**Live Preview:** https://sirawitchotika-boop.github.io/souls-chess-3d/

## Current Milestone — Phase 3: Camera Panning, Audio, Haptics & Combat VFX
- **Distinct 12-Piece Soulslike Roster & Dual-LOD Pipeline:** ultra-light vertex-colored Board LODs (~1.3 MB initial download, static baked idle poses with 0 resting rigs) paired with full PBR Hero models streamed lazily for Action-Cam capture duels
- **Full Western Chess (`chess.js`):** legal moves, enemy piece movement/threat-range inspection, castling, en passant, pawn promotion picker, check/checkmate/stalemate/draw, Undo, and New Game confirmation
- **Clamped Mobile Board Panning:** two-finger pan & pinch-zoom (`DOLLY_PAN`) across the XZ stone arena so edge files (`A`/`H`) never get stuck at screen borders, plus one-tap recenter via `Board` / `Angle` / `Top`
- **Procedural Dark Souls Audio & Mobile Haptics:** zero-download Web Audio SFX (stone moves, steel cleave impacts, cathedral check gongs, promotion chimes) paired with Android vibration feedback and a compact Mute toggle in the bottom deck
- **Action-Cam Duels & Burst VFX:** blade-synced slash ribbons, sparks, ground shockwaves, rising ember defeat dissolve clouds, and vertical pawn-promotion ascension pillars

## Roadmap
- [x] Phase 1: Hero King character showcase & GitHub Pages deployment
- [x] Phase 2A: Full 12-piece roster & seam-safe mobile `gltf-transform` optimization pipeline
- [x] Phase 2B: Clickable mobile 8×8 HUD mockup & design sign-off
- [x] Phase 2C: Full playable 8×8 3D Souls Chess (`chess.js`, Easy/Med/Hard AI, marches & Action-Cam capture duels)
- [x] Phase 2D: Dual-LOD mobile FPS overhaul, distinct roster silhouettes & enemy threat-range highlights
- [x] Phase 3: Clamped board panning, procedural Souls audio/haptics, and defeat ember / promotion burst VFX

## Local Development

```bash
npm ci
npm run fetch-assets
npm run dev
```

## Asset Attribution & Licensing
- Character rigs and motion-captured animations are fetched at build time from [OpenGame Game Character Database](https://characters.opengame.io) and intentionally excluded from git history (`public/assets/opengame/` is in `.gitignore`).
- Weapon models (`claymore.glb`, `battle_axe.glb`) are CC0 models from Mint.
