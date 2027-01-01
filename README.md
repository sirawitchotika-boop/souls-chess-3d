# Souls Chess 3D

A Dark Souls-inspired 3D Western Chess game built for mobile browsers with Three.js, TypeScript, and Vite.

**Live Preview:** https://sirawitchotika-boop.github.io/souls-chess-3d/

## Current Milestone — Phase 4A: Real CC0 Audio, BGM & Souls Combat Feel
- **Distinct 12-Piece Soulslike Roster & Dual-LOD Pipeline:** ultra-light vertex-colored Board LODs (~1.3 MB initial download, static baked idle poses with 0 resting rigs) paired with full PBR Hero models streamed lazily for Action-Cam capture duels
- **Real CC0 Audio, Gothic BGM & Torch Ambience:** 11 mastered CC0 1.0 audio assets (~422 KB total) with Gothic Cathedral organ & cello BGM, torch/wind ambience, steel sword clashes, stone footsteps, cathedral check bells, and victory/doom tolls — tuned with phone-speaker EQ + compression and Android gesture unlock
- **Souls Combat Feel ("Juice"):** 72–95 ms hit-stop impact freeze-frames, trauma-damped camera shake, full-width serif `CHECK` / `CHAMPION ASCENDED` / `YOU DIED` / `VICTORY ACHIEVED` banners, landing dust puffs, and zero-skinning idle breathing + selected warrior hover lift
- **Clamped Mobile Board Panning:** two-finger pan & pinch-zoom (`DOLLY_PAN`) across the XZ stone arena so edge files (`A`/`H`) never clip at screen borders, plus one-tap recenter via `Board` / `Angle` / `Top`
- **Full Western Chess (`chess.js`):** legal moves, enemy piece movement/threat-range inspection, castling, en passant, pawn promotion picker, Easy/Med/Hard AI, Undo, and New Game confirmation

## Roadmap
- [x] Phase 1: Hero King character showcase & GitHub Pages deployment
- [x] Phase 2A–2D: Full 12-piece roster, Dual-LOD mobile FPS overhaul, clickable mobile HUD & playable 8×8 Souls Chess
- [x] Phase 3: Clamped board panning, procedural haptics, and defeat ember / promotion burst VFX
- [x] Phase 4A: Real CC0 SFX, gothic BGM & torch ambience, phone-speaker mastering, hit-stop, camera shake, Souls banners & idle breathing
- [ ] Phase 4B: Title menu, settings panel, piece codex, auto-save/resume, play as Black & 2-player mode
- [ ] Phase 4C: Cathedral ruins arena, flickering torches, fog & installable offline PWA

## Local Development

```bash
npm ci
npm run fetch-assets
npm run dev
```

## Asset Attribution & Licensing
- Character rigs and motion-captured animations are fetched at build time from [OpenGame Game Character Database](https://characters.opengame.io) and intentionally excluded from git history (`public/assets/opengame/` is in `.gitignore`).
- Weapon models (`claymore.glb`, `battle_axe.glb`) are CC0 models from Mint.
