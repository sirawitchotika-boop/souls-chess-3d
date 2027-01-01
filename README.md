# Souls Chess 3D

A Dark Souls-inspired 3D Western Chess game built for mobile browsers with Three.js, TypeScript, and Vite.

**Live Preview:** https://sirawitchotika-boop.github.io/souls-chess-3d/

## Current Milestone — Phase 6B: Class-Unique Attack Animations & 6 Signature Movie VFX
- **6 Distinct OpenGame Attack Animations (`PieceRoster.ts`):** Every chess class performs its own signature strike — King Execution Cleave (`great_sword_slash`), Queen Whirlwind Spin (`great_sword_spin_attack`), Rook Overhead Ground Slam (`magic_2h_slam`), Bishop Staff Channel / Smite (`magic_1h_upward`), Knight Leaping Charge (`great_sword_jump_attack`), and Pawn Fast Thrust / Slash (`thrust_slash` / `sword_and_shield_slash`)
- **6 Signature Faction-Colored Movie VFX (`CombatVFX.ts`, Gold/Amber vs. Void Cyan/Indigo):** 100% pre-allocated GPU-pooled effects with zero resting overhead — King Twin-Crescent Execution + Forked Sky Lightning, Queen 360° Blazing/Void Cyclone Ring, Rook Glowing Seismic Crater + 14 Erupting Magma/Obsidian Shards, Bishop Pre-Strike Runic Ground Sigil + Towering Vertical Cathedral Smite Beam, Knight Directional 3D Sonic-Boom Mach Cone, and Pawn Crisp Steel Spark
- **Smart Mobile Tap Targeting & Ultra-Dark Souls Audio (`main.ts`, `SoundFX.ts`):** Legal floor tile priority + `1.10 m` hit-cylinders, ghost-click-safe Promotion Picker, Dark-Gothic CC0 stingers, and 5-archetype species-authentic warrior voices
- **Dual-LOD 60 FPS Mobile Architecture:** ~1.3 MB initial Board LOD load (`0` resting `SkinnedMesh` rigs), lazy background PBR Hero duel rigs, and 1F-pan / 2F-twist mobile camera

## Roadmap
- [x] Phase 1: Hero King character showcase & GitHub Pages deployment
- [x] Phase 2A–2D: Full 12-piece roster, Dual-LOD mobile FPS overhaul, clickable mobile HUD & playable 8×8 Souls Chess
- [x] Phase 3–4B: Real CC0 studio Foley, synced footsteps, warrior voices, Audio & Quick-Settings sheet, hit-stop, shake & Souls banners
- [x] Phase 5: Custom mobile gesture camera (1F Pan / 2F Twist+Tilt+Pinch), seamless 68s BGM, sharp/heavy 3-beat slashes & movie-grade attack VFX
- [x] Phase 6A: Smart tap targeting (legal floor tile priority + 1.10m hit-cylinders), ghost-click-safe Promotion Picker, ultra-dark Souls stingers & 5-archetype warrior voices
- [x] Phase 6B: Class-unique attack animations & 6 signature faction-colored movie VFX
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
