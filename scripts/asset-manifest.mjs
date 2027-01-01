/**
 * Single source of truth for Souls Chess 3D external assets and mobile gltf-transform budgets.
 * - OpenGame characters & animations are fetched + optimized into public/assets/opengame/ (gitignored).
 *   Each character produces TWO files:
 *     1) <key>_lod.glb : ~4.5k–6.5k tri vertex-colored Board LOD (~90 KB) for silky 60 FPS with 32 pieces.
 *     2) <key>.glb     : Full PBR textured seam-safe Hero rig (~550–800 KB) for 2-piece Action-Cam duels.
 * - Mint.gg CC0 weapons are fetched + optimized into public/assets/weapons/ (public domain, ~350 KB total).
 */

export const CHARACTER_ASSETS = [
  // White — Ashen Order (Bright Gold / Ivory / Sunlit Ember)
  { key: "king_white",   side: "white", piece: "k", id: "roderic-montcada",        tier: "hero",  boardCount: 1 },
  { key: "queen_white",  side: "white", piece: "q", id: "lualhati-dizon",          tier: "hero",  boardCount: 1 },
  { key: "rook_white",   side: "white", piece: "r", id: "crystal-titan-topaz",     tier: "major", boardCount: 2 },
  { key: "bishop_white", side: "white", piece: "b", id: "venn-vale-of-glasshouse", tier: "minor", boardCount: 2 },
  { key: "knight_white", side: "white", piece: "n", id: "cernun-oakhollow",        tier: "minor", boardCount: 2 },
  { key: "pawn_white",   side: "white", piece: "p", id: "gwendolen-marlowe",       tier: "pawn",  boardCount: 8 },

  // Black — Abyssal Legion (Obsidian / Dark Iron / Blue-Steel)
  { key: "king_black",   side: "black", piece: "k", id: "istra-bastion-of-caldera", tier: "hero",  boardCount: 1 },
  { key: "queen_black",  side: "black", piece: "q", id: "veyra-dolmen",             tier: "hero",  boardCount: 1 },
  { key: "rook_black",   side: "black", piece: "r", id: "zoltan-szekely",           tier: "major", boardCount: 2 },
  { key: "bishop_black", side: "black", piece: "b", id: "calderon-baelik",          tier: "minor", boardCount: 2 },
  { key: "knight_black", side: "black", piece: "n", id: "borak-stonehoof",          tier: "minor", boardCount: 2 },
  { key: "pawn_black",   side: "black", piece: "p", id: "nikodemos-georgiadis",     tier: "pawn",  boardCount: 8 },
];

export const ANIMATION_ASSETS = [
  "great_sword_idle",
  "sword_and_shield_idle",
  "magic_idle",
  "sword_and_shield_run",
  "great_sword_slash",
  "great_sword_spin_attack",
  "great_sword_jump_attack",
  "heavy_weapon_swing",
  "magic_2h_slam",
  "magic_1h_upward",
  "sword_and_shield_slash",
  "thrust_slash",
  "falling_back_death",
  "standing_death",
];

export const WEAPON_ASSETS = [
  { key: "claymore",      slug: "claymore-greatsword",     boardCount: 1 },
  { key: "battle_axe",    slug: "viking-battle-axe",       boardCount: 1 },
  { key: "longsword",     slug: "medieval-longsword",      boardCount: 3 }, // White Q + 2 White Knights
  { key: "rapier",        slug: "rapier-sword",            boardCount: 1 }, // Black Q
  { key: "war_hammer",    slug: "medieval-war-hammer",     boardCount: 2 }, // 2 White Rooks
  { key: "flanged_mace",  slug: "medieval-flanged-mace",   boardCount: 2 }, // 2 Black Rooks
  { key: "crystal_staff", slug: "magic-crystal-staff",     boardCount: 2 }, // 2 White Bishops
  { key: "halberd",       slug: "medieval-halberd",        boardCount: 4 }, // 2 Black Bishops + 2 Black Knights
  { key: "spear",         slug: "medieval-spear",          boardCount: 8 }, // 8 White Pawns
  { key: "gladius",       slug: "roman-gladius-sword",     boardCount: 8 }, // 8 Black Pawns
];

/**
 * Dual-LOD optimization tiers tuned for real Android Chrome performance:
 * - Hero tier: seam-safe MeshoptSimplifier + WebP textures for close-up 2-piece Action-Cam duels.
 * - Board LOD tier: bakes 4K albedo pixels into linear vertex colors (COLOR_0) then simplifies
 *   to ~4.5k–6.5k triangles with ZERO UV-seam blotches and ZERO texture sampling overhead.
 */
export const OPTIMIZATION_TIERS = {
  hero:   { ratio: 0.25, error: 0.02, albedoSize: 512, mapSize: 256, webpQuality: 84, lockBorder: false, lodTris: 7000 },
  major:  { ratio: 0.20, error: 0.03, albedoSize: 512, mapSize: 256, webpQuality: 80, lockBorder: false, lodTris: 6200 },
  minor:  { ratio: 0.20, error: 0.03, albedoSize: 512, mapSize: 256, webpQuality: 80, lockBorder: false, lodTris: 6200 },
  pawn:   { ratio: 0.15, error: 0.04, albedoSize: 384, mapSize: 256, webpQuality: 76, lockBorder: false, lodTris: 4200 },
  weapon: { ratio: 0.16, error: 0.012, albedoSize: 256, mapSize: 256, webpQuality: 80, lockBorder: true, lodTris: 3000 },
};

/** Hard mobile budget guardrails enforced by scripts/optimize-assets.mjs */
export const MOBILE_BUDGET_LIMITS = {
  maxBoardLodPayloadMB: 2.2,    // 12 board LODs + 10 weapons combined initial startup payload
  maxBoard32LodTris: 285_000,   // All 32 static pieces + 32 weapons simultaneously on board (down from 3.7M!)
  maxTotalAssetMB: 11.5,        // All Hero + LOD + weapon GLBs combined
  maxTextureVramMB: 40.0,       // Uncompressed RGBA8 + mipmaps VRAM across unique shared textures
};
