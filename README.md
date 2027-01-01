# Souls Chess 3D

A Dark Souls-inspired 3D Western Chess game built for mobile browsers with Three.js, TypeScript, and Vite.

**Live Preview:** https://sirawitchotika-boop.github.io/souls-chess-3d/

## Current Milestone — Phase 1: King Character Showcase
- **Side A (White — Ashen Sovereign):** Roderic Montcada wielding a two-handed Claymore Greatsword
- **Side B (Black — Cinder Warden):** Istra of Caldera wielding a two-handed Battle Axe
- Real rigged PBR `.glb` models, motion-captured animations (`Idle`, `March`, `Attack`, `Defeat`), per-frame two-handed palm grip alignment, and real-time ember/slash combat VFX
- Mobile-first single-screen controls (`A`, `B`, `A vs B`, `♔` badge, animation switcher, camera presets, auto-spin)

## Roadmap
- [x] Phase 1: Hero King character showcase & GitHub Pages deployment
- [ ] Phase 2: Source & verify remaining 5 pieces per side (Queen, Rook, Knight, Bishop, Pawn)
- [ ] Phase 3: Build-time mesh/texture optimization for smooth 32-piece mobile rendering
- [ ] Phase 4: Full Western chess (`chess.js`), Easy/Medium/Hard AI bot, Action-Cam captures (with Fast/Skip toggle), audio/haptics, and PWA support

## Local Development

```bash
npm ci
npm run fetch-assets
npm run dev
```

## Asset Attribution & Licensing
- Character rigs and motion-captured animations are fetched at build time from [OpenGame Game Character Database](https://characters.opengame.io) and intentionally excluded from git history (`public/assets/opengame/` is in `.gitignore`).
- Weapon models (`claymore.glb`, `battle_axe.glb`) are CC0 models from Mint.
