/**
 * Single source of truth for Souls Chess 3D external assets and mobile gltf-transform budgets.
 * - OpenGame characters & animations are fetched + optimized into public/assets/opengame/ (gitignored).
 * - Mint.gg CC0 weapons are fetched + optimized into public/assets/weapons/ (public domain, ~380 KB total).
 */

export const CHARACTER_ASSETS = [
  // White — Ashen Order (Gold / Silver / Ivory)
  { key: "king_white",   side: "white", piece: "k", id: "roderic-montcada",        tier: "hero",  boardCount: 1 },
  { key: "queen_white",  side: "white", piece: "q", id: "lualhati-dizon",          tier: "hero",  boardCount: 1 },
  { key: "rook_white",   side: "white", piece: "r", id: "hakan-cetin",             tier: "major", boardCount: 2 },
  { key: "bishop_white", side: "white", piece: "b", id: "cedric-beaumont",         tier: "minor", boardCount: 2 },
  { key: "knight_white", side: "white", piece: "n", id: "brann-moth",              tier: "minor", boardCount: 2 },
  { key: "pawn_white",   side: "white", piece: "p", id: "gwendolen-marlowe",       tier: "pawn",  boardCount: 8 },

  // Black — Abyssal Legion (Obsidian / Dark Iron / Blue-Steel)
  { key: "king_black",   side: "black", piece: "k", id: "istra-bastion-of-caldera", tier: "hero",  boardCount: 1 },
  { key: "queen_black",  side: "black", piece: "q", id: "veyra-dolmen",             tier: "hero",  boardCount: 1 },
  { key: "rook_black",   side: "black", piece: "r", id: "zoltan-szekely",           tier: "major", boardCount: 2 },
  { key: "bishop_black", side: "black", piece: "b", id: "calderon-baelik",          tier: "minor", boardCount: 2 },
  { key: "knight_black", side: "black", piece: "n", id: "draven-cobaltmaw",         tier: "minor", boardCount: 2 },
  { key: "pawn_black",   side: "black", piece: "p", id: "nikodemos-georgiadis",     tier: "pawn",  boardCount: 8 },
];

export const ANIMATION_ASSETS = [
  "great_sword_idle",
  "sword_and_shield_idle",
  "magic_idle",
  "sword_and_shield_run",
  "great_sword_slash",
  "great_sword_spin_attack",
  "heavy_weapon_swing",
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
 * Mobile optimization tiers tuned for Android Chrome (32 simultaneous pieces):
 * - Albedo uses higher resolution than normal/roughness maps to preserve armor paint & face detail
 *   while cutting GPU texture VRAM by ~98.6% vs raw 4K OpenGame textures (2.4 GB -> ~33 MB).
 * - Geometry uses seam-safe MeshoptSimplifier (no Permissive UV-seam collapse) so every piece
 *   drops ~70% triangles with ZERO UV tearing, then Draco-compresses for ~90% smaller downloads.
 */
export const OPTIMIZATION_TIERS = {
  hero:   { ratio: 0.25, error: 0.02, albedoSize: 512, mapSize: 256, webpQuality: 84, lockBorder: false },
  major:  { ratio: 0.20, error: 0.03, albedoSize: 512, mapSize: 256, webpQuality: 80, lockBorder: false },
  minor:  { ratio: 0.20, error: 0.03, albedoSize: 512, mapSize: 256, webpQuality: 80, lockBorder: false },
  pawn:   { ratio: 0.15, error: 0.04, albedoSize: 384, mapSize: 256, webpQuality: 76, lockBorder: false },
  weapon: { ratio: 0.25, error: 0.01, albedoSize: 256, mapSize: 256, webpQuality: 80, lockBorder: true },
};

/** Hard mobile budget guardrails enforced by scripts/optimize-assets.mjs */
export const MOBILE_BUDGET_LIMITS = {
  maxTotalAssetMB: 10.5,        // 12 chars + 10 weapons combined GLB download size (down from 92 MB raw)
  maxUniqueCharTris: 780_000,   // Combined unique triangles across all 12 character models (down from 2.18M raw)
  maxTextureVramMB: 40.0,       // Uncompressed RGBA8 + mipmaps VRAM across unique shared textures (down from 2.4 GB raw)
};
