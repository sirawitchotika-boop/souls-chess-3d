/**
 * Single source of truth for Souls Chess 3D external assets and 3-tier mobile gltf-transform budgets.
 * - OpenGame characters & animations are fetched + optimized into public/assets/opengame/ (gitignored).
 *   Each character produces THREE tiers:
 *     1) <key>_low.glb : ~4.2k–7.0k tri vertex-colored Low Fast LOD (~1.3 MB total) for 1-tap Low toggle.
 *     2) <key>_mid.glb : ~9k–13k tri seam-safe High PBR Board model (~3.5 MB total, DEFAULT) with 512px WebP
 *                        albedo + 256px normal & metallicRoughness maps.
 *     3) <key>.glb     : Full close-up Action-Cam Hero rig (1024px WebP albedo + 512px normal/ORM maps),
 *                        lazy-loaded silently in the background.
 * - Mint.gg CC0 weapons are tracked in public/assets/weapons/ (~380 KB total).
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
  "fight_idle",
  "sword_and_shield_run",
  // Beat 1 anticipation / charge clips
  "great_sword_power_up",
  "sword_and_shield_power_up",
  "summon_spell",
  "roar",
  "taunt",
  "sword_and_shield_block",
  // Beat 2 signature attack clips
  "great_sword_slash",
  "great_sword_spin_attack",
  "great_sword_jump_attack",
  "heavy_weapon_swing",
  "magic_2h_slam",
  "magic_2h_beam",
  "magic_1h_upward",
  "sword_and_shield_slash",
  "thrust_slash",
  // Beat 3 heroic follow-through clips
  "pointing_forward",
  "dismissing_gesture",
  "salute",
  // Defender impact recoil & defeat clips
  "hit_reaction",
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
 * 3-Tier optimization specs tuned for real Android Chrome performance:
 * - Hero tier (.glb):      1024px WebP albedo + 512px normal/ORM maps for close-up Action-Cam duels.
 * - Mid PBR tier (_mid):   Default board tier (~9k–13k tris, 512px WebP albedo + 256px normal/ORM maps).
 * - Low Fast tier (_low):  Vertex-colored (~4.2k–7.0k tris, zero textures) for 1-tap Low toggle.
 */
export const OPTIMIZATION_TIERS = {
  hero: {
    ratio: 0.25, error: 0.02, albedoSize: 1024, mapSize: 512, webpQuality: 82, lockBorder: false,
    midTris: 12500, midError: 0.045, midAlbedoSize: 512, midMapSize: 256, midWebpQuality: 76,
    lowTris: 7000,
  },
  major: {
    ratio: 0.20, error: 0.03, albedoSize: 1024, mapSize: 512, webpQuality: 80, lockBorder: false,
    midTris: 11200, midError: 0.05, midAlbedoSize: 512, midMapSize: 256, midWebpQuality: 74,
    lowTris: 6200,
  },
  minor: {
    ratio: 0.20, error: 0.03, albedoSize: 1024, mapSize: 512, webpQuality: 80, lockBorder: false,
    midTris: 11000, midError: 0.05, midAlbedoSize: 512, midMapSize: 256, midWebpQuality: 74,
    lowTris: 6200,
  },
  pawn: {
    ratio: 0.16, error: 0.035, albedoSize: 1024, mapSize: 512, webpQuality: 78, lockBorder: false,
    midTris: 9400, midError: 0.055, midAlbedoSize: 512, midMapSize: 256, midWebpQuality: 72,
    lowTris: 4200,
  },
  weapon: {
    ratio: 0.16, error: 0.012, albedoSize: 256, mapSize: 256, webpQuality: 80, lockBorder: true,
    lowTris: 3000,
  },
};

/** Hard mobile budget guardrails enforced by scripts/optimize-assets.mjs */
export const MOBILE_BUDGET_LIMITS = {
  maxBoardLowPayloadMB: 2.2,    // 12 _low.glb + 10 weapons (~1.3 MB)
  maxBoardMidPayloadMB: 4.2,    // 12 _mid.glb + 10 weapons (~3.5 MB default High PBR startup)
  maxBoard32LowTris: 285_000,   // All 32 Low static pieces + 32 weapons
  maxBoard32MidTris: 465_000,   // All 32 High PBR static pieces + 32 weapons
  maxTotalAssetMB: 20.0,        // Combined Hero + Mid + Low + weapon GLBs
  maxMidTextureVramMB: 38.0,    // Uncompressed RGBA8 + mipmaps VRAM for 12 Mid PBR models + 10 weapons
  maxHeroTextureVramMB: 110.0,  // Worst-case VRAM if all 12 lazy-loaded Hero rigs are cached
};
