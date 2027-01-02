import type { CharacterConfig } from "./CharacterRig";

export type PieceType = "k" | "q" | "r" | "b" | "n" | "p";
export type PieceSide = "white" | "black";
export type VoiceArchetype =
  | "human"
  | "valkyrie"
  | "valkyrie_abyss"
  | "beast"
  | "golem"
  | "abyssal";
export type StepWeight = "light" | "heavy" | "hoof";

/**
 * 5-archetype warrior voice routing (no copy-pasted human grunts across species):
 * 1. Noble Humans/Knights: Roderic, Venn, White Pawns -> "human"
 * 2. Queens/Valkyries: Lualhati (crisp -> "valkyrie"), Veyra (darker abyssal reverb -> "valkyrie_abyss")
 * 3. Beast Knights: Cernun Stag, Borak Minotaur -> "beast"
 * 4. Magma Golem: Citrinus White Rook -> "golem" (tectonic stone roar + lava crackle / boulder crumble)
 * 5. Abyssal Demons/Hollows: Istra, Zoltan, Calderon, Black Pawns -> "abyssal"
 */
export function getPieceVoiceArchetype(side: PieceSide, piece: PieceType): VoiceArchetype {
  if (piece === "q") return side === "white" ? "valkyrie" : "valkyrie_abyss";
  if (piece === "n") return "beast";
  if (side === "white" && piece === "r") return "golem";
  if (side === "white") return "human";
  return "abyssal";
}

export function getPieceStepWeight(piece: PieceType): StepWeight {
  if (piece === "r" || piece === "k") return "heavy";
  if (piece === "n") return "hoof";
  return "light";
}

export interface PieceSpec extends CharacterConfig {
  piece: PieceType;
  roleLabel: string;
  shortName: string;
  symbol: string;
  openGameId: string;
  weaponLabel: string;
  signatureAttack: string;
  lore: string;
}

const ANIM = (name: string) => `./assets/opengame/anims/${name}.glb`;

const CLAYMORE_CURVE = (clipT: number) => {
  if (clipT < 0.68) return 1.58;
  if (clipT < 1.12) return 2.35;
  return 1.72;
};

const SPIN_CLEAVE_CURVE = (clipT: number) => {
  if (clipT < 0.30) return 1.72;
  if (clipT < 0.78) return 1.98;
  if (clipT < 1.24) return 2.28;
  return 1.68;
};

const GROUND_SLAM_CURVE = (clipT: number) => {
  if (clipT < 0.92) return 1.55;
  if (clipT < 1.48) return 2.55;
  return 1.85;
};

const SMITE_CHANNEL_CURVE = (clipT: number) => {
  if (clipT < 0.74) return 1.35;
  if (clipT < 1.22) return 2.15;
  return 1.65;
};

const LEAP_LUNGE_CURVE = (clipT: number) => {
  if (clipT < 0.85) return 1.78;
  if (clipT < 1.38) return 2.48;
  return 1.78;
};

const FAST_STRIKE_CURVE = (clipT: number) => {
  if (clipT < 0.42) return 1.65;
  if (clipT < 0.86) return 2.24;
  return 1.65;
};

export const PIECE_ROSTER: Record<PieceSide, Record<PieceType, PieceSpec>> = {
  white: {
    k: {
      side: "white",
      piece: "k",
      openGameId: "roderic-montcada",
      name: "Roderic Montcada",
      shortName: "Roderic",
      roleLabel: "King A",
      symbol: "♔",
      weaponLabel: "Gilded Claymore",
      signatureAttack: "Execution Cleave",
      lore: "Last sworn sovereign of the Ashen Order, bound to kindle the dying throne with twin arcs of solar flame.",
      modelUrl: "./assets/opengame/king_white.glb",
      midModelUrl: "./assets/opengame/king_white_mid.glb",
      lowModelUrl: "./assets/opengame/king_white_low.glb",
      targetHeight: 2.08,
      weapon: {
        url: "./assets/weapons/claymore.glb",
        targetLength: 1.78,
        gripFractionFromMin: 0.192,
        bladeBaseFrac: 0.14,
        handleScaleX: 0.54,
        handleScaleZ: 0.64,
        palmOffset: 0.032,
        palmLerp: 0.72,
        oneHandPitchRad: 0.26,
        oneHandOutwardRad: 0.20,
        edgeSpinRad: 0,
        tintHex: 0xf4ecd8,
        metalness: 0.88,
        roughness: 0.22,
        emissiveHex: 0x5c2606,
        emissiveIntensity: 0.28,
      },
      animUrls: {
        idle: ANIM("great_sword_idle"),
        move: ANIM("sword_and_shield_run"),
        attack: ANIM("great_sword_slash"),
        defeat: ANIM("falling_back_death"),
      },
      attackSpeedCurve: CLAYMORE_CURVE,
      attackImpactTime: 0.88,
      attackTrimEnd: 1.66,
    },
    q: {
      side: "white",
      piece: "q",
      openGameId: "lualhati-dizon",
      name: "Lualhati, Solar Queen",
      shortName: "Lualhati",
      roleLabel: "Queen A",
      symbol: "♕",
      weaponLabel: "Solar Longsword",
      signatureAttack: "Whirlwind Cyclone",
      lore: "First Valkyrie of the Dawn Bell; her unbroken 360-degree tempest scours every rank clean of shadow.",
      modelUrl: "./assets/opengame/queen_white.glb",
      midModelUrl: "./assets/opengame/queen_white_mid.glb",
      lowModelUrl: "./assets/opengame/queen_white_low.glb",
      targetHeight: 1.92,
      weapon: {
        url: "./assets/weapons/longsword.glb",
        targetLength: 1.50,
        gripFractionFromMin: 0.175,
        bladeBaseFrac: 0.15,
        handleScaleX: 0.52,
        handleScaleZ: 0.62,
        palmOffset: 0.030,
        palmLerp: 0.72,
        oneHandPitchRad: 0.24,
        oneHandOutwardRad: 0.22,
        edgeSpinRad: 0,
        tintHex: 0xffe8b8,
        metalness: 0.90,
        roughness: 0.18,
        emissiveHex: 0x6b3208,
        emissiveIntensity: 0.34,
      },
      animUrls: {
        idle: ANIM("great_sword_idle"),
        move: ANIM("sword_and_shield_run"),
        attack: ANIM("great_sword_spin_attack"),
        defeat: ANIM("falling_back_death"),
      },
      attackSpeedCurve: SPIN_CLEAVE_CURVE,
      attackImpactTime: 1.08,
      attackTrimEnd: 1.78,
    },
    r: {
      side: "white",
      piece: "r",
      openGameId: "crystal-titan-topaz",
      name: "Citrinus, Magma Golem",
      shortName: "Citrinus",
      roleLabel: "Rook A",
      symbol: "♖",
      weaponLabel: "Molten War Hammer",
      signatureAttack: "Seismic Ground Slam",
      lore: "An animate kiln-bastion carved from topaz slag, shattering cathedral stone beneath every tectonic stride.",
      modelUrl: "./assets/opengame/rook_white.glb",
      midModelUrl: "./assets/opengame/rook_white_mid.glb",
      lowModelUrl: "./assets/opengame/rook_white_low.glb",
      targetHeight: 1.84,
      weapon: {
        url: "./assets/weapons/war_hammer.glb",
        targetLength: 1.60,
        gripFractionFromMin: 0.30,
        bladeBaseFrac: 0.42,
        handleScaleX: 0.54,
        handleScaleZ: 0.64,
        palmOffset: 0.034,
        palmLerp: 0.72,
        oneHandPitchRad: 0.28,
        oneHandOutwardRad: 0.24,
        edgeSpinRad: 0,
        tintHex: 0xffdfa8,
        metalness: 0.85,
        roughness: 0.26,
        emissiveHex: 0x703006,
        emissiveIntensity: 0.32,
      },
      animUrls: {
        idle: ANIM("great_sword_idle"),
        move: ANIM("sword_and_shield_run"),
        attack: ANIM("magic_2h_slam"),
        defeat: ANIM("standing_death"),
      },
      attackSpeedCurve: GROUND_SLAM_CURVE,
      attackImpactTime: 1.28,
      attackTrimEnd: 2.15,
    },
    b: {
      side: "white",
      piece: "b",
      openGameId: "venn-vale-of-glasshouse",
      name: "Venn, Ivory Prelate",
      shortName: "Venn",
      roleLabel: "Bishop A",
      symbol: "♗",
      weaponLabel: "Ivory Crystal Staff",
      signatureAttack: "Cathedral Smite",
      lore: "Seer of the shattered Glasshouse who inscribes golden sigils to call down pillars of judgement.",
      modelUrl: "./assets/opengame/bishop_white.glb",
      midModelUrl: "./assets/opengame/bishop_white_mid.glb",
      lowModelUrl: "./assets/opengame/bishop_white_low.glb",
      targetHeight: 1.78,
      weapon: {
        url: "./assets/weapons/crystal_staff.glb",
        targetLength: 1.76,
        gripFractionFromMin: 0.42,
        bladeBaseFrac: 0.32,
        handleScaleX: 0.54,
        handleScaleZ: 0.54,
        palmOffset: 0.030,
        palmLerp: 0.72,
        oneHandPitchRad: 0.18,
        oneHandOutwardRad: 0.22,
        edgeSpinRad: 0,
        tintHex: 0xffebb8,
        metalness: 0.72,
        roughness: 0.24,
        emissiveHex: 0x8f4508,
        emissiveIntensity: 0.48,
      },
      animUrls: {
        idle: ANIM("sword_and_shield_idle"),
        move: ANIM("sword_and_shield_run"),
        attack: ANIM("magic_1h_upward"),
        defeat: ANIM("falling_back_death"),
      },
      attackSpeedCurve: SMITE_CHANNEL_CURVE,
      attackImpactTime: 0.92,
      attackTrimEnd: 1.72,
    },
    n: {
      side: "white",
      piece: "n",
      openGameId: "cernun-oakhollow",
      name: "Cernun, Stag-Knight",
      shortName: "Cernun",
      roleLabel: "Knight A",
      symbol: "♘",
      weaponLabel: "Runed Longsword",
      signatureAttack: "Sonic Charge",
      lore: "Horned warden of Oakhollow who vaults over unbroken phalanxes in a thunderous shock-cone lunge.",
      modelUrl: "./assets/opengame/knight_white.glb",
      midModelUrl: "./assets/opengame/knight_white_mid.glb",
      lowModelUrl: "./assets/opengame/knight_white_low.glb",
      targetHeight: 1.78,
      weapon: {
        url: "./assets/weapons/longsword.glb",
        targetLength: 1.42,
        gripFractionFromMin: 0.175,
        bladeBaseFrac: 0.15,
        handleScaleX: 0.54,
        handleScaleZ: 0.64,
        palmOffset: 0.032,
        palmLerp: 0.72,
        oneHandPitchRad: 0.26,
        oneHandOutwardRad: 0.22,
        edgeSpinRad: 0,
        tintHex: 0xf4ead2,
        metalness: 0.88,
        roughness: 0.22,
        emissiveHex: 0x4d2206,
        emissiveIntensity: 0.24,
      },
      animUrls: {
        idle: ANIM("sword_and_shield_idle"),
        move: ANIM("sword_and_shield_run"),
        attack: ANIM("great_sword_jump_attack"),
        defeat: ANIM("falling_back_death"),
      },
      attackSpeedCurve: LEAP_LUNGE_CURVE,
      attackImpactTime: 1.18,
      attackTrimEnd: 1.88,
    },
    p: {
      side: "white",
      piece: "p",
      openGameId: "gwendolen-marlowe",
      name: "Gwendolen, Sunlit Footman",
      shortName: "Gwendolen",
      roleLabel: "Pawn A",
      symbol: "♙",
      weaponLabel: "Sunlit Spear",
      signatureAttack: "Steel Thrust",
      lore: "Humble ash-sworn spearman marching toward the eighth rank to earn ascension by fire.",
      modelUrl: "./assets/opengame/pawn_white.glb",
      midModelUrl: "./assets/opengame/pawn_white_mid.glb",
      lowModelUrl: "./assets/opengame/pawn_white_low.glb",
      targetHeight: 1.34,
      weapon: {
        url: "./assets/weapons/spear.glb",
        targetLength: 1.48,
        gripFractionFromMin: 0.42,
        bladeBaseFrac: 0.36,
        handleScaleX: 0.58,
        handleScaleZ: 0.58,
        palmOffset: 0.028,
        palmLerp: 0.72,
        oneHandPitchRad: 0.22,
        oneHandOutwardRad: 0.22,
        edgeSpinRad: 0,
        tintHex: 0xf0e4ca,
        metalness: 0.82,
        roughness: 0.28,
        emissiveHex: 0x471f06,
        emissiveIntensity: 0.18,
      },
      animUrls: {
        idle: ANIM("sword_and_shield_idle"),
        move: ANIM("sword_and_shield_run"),
        attack: ANIM("thrust_slash"),
        defeat: ANIM("falling_back_death"),
      },
      attackSpeedCurve: FAST_STRIKE_CURVE,
      attackImpactTime: 0.80,
      attackTrimEnd: 1.38,
    },
  },

  black: {
    k: {
      side: "black",
      piece: "k",
      openGameId: "istra-bastion-of-caldera",
      name: "Istra of Caldera",
      shortName: "Istra",
      roleLabel: "King B",
      symbol: "♚",
      weaponLabel: "Caldera Battle Axe",
      signatureAttack: "Execution Cleave",
      lore: "Abyssal usurper of the sunken caldera whose iron greataxe splits light into cold blue lightning.",
      modelUrl: "./assets/opengame/king_black.glb",
      midModelUrl: "./assets/opengame/king_black_mid.glb",
      lowModelUrl: "./assets/opengame/king_black_low.glb",
      targetHeight: 2.12,
      weapon: {
        url: "./assets/weapons/battle_axe.glb",
        targetLength: 1.66,
        gripFractionFromMin: 0.31,
        bladeBaseFrac: 0.34,
        handleScaleX: 0.56,
        handleScaleZ: 0.66,
        palmOffset: 0.032,
        palmLerp: 0.72,
        oneHandPitchRad: 0.30,
        oneHandOutwardRad: 0.28,
        edgeSpinRad: 0,
        tintHex: 0xb8c4d8,
        metalness: 0.86,
        roughness: 0.26,
        emissiveHex: 0x0d2f5e,
        emissiveIntensity: 0.36,
      },
      animUrls: {
        idle: ANIM("great_sword_idle"),
        move: ANIM("sword_and_shield_run"),
        attack: ANIM("great_sword_slash"),
        defeat: ANIM("standing_death"),
      },
      attackSpeedCurve: CLAYMORE_CURVE,
      attackImpactTime: 0.88,
      attackTrimEnd: 1.66,
    },
    q: {
      side: "black",
      piece: "q",
      openGameId: "veyra-dolmen",
      name: "Veyra, Obsidian Queen",
      shortName: "Veyra",
      roleLabel: "Queen B",
      symbol: "♛",
      weaponLabel: "Abyssal Rapier",
      signatureAttack: "Whirlwind Cyclone",
      lore: "Matriarch of the Dolmen choir who dances across open files in a whistling void-blade vortex.",
      modelUrl: "./assets/opengame/queen_black.glb",
      midModelUrl: "./assets/opengame/queen_black_mid.glb",
      lowModelUrl: "./assets/opengame/queen_black_low.glb",
      targetHeight: 1.92,
      weapon: {
        url: "./assets/weapons/rapier.glb",
        targetLength: 1.46,
        gripFractionFromMin: 0.16,
        bladeBaseFrac: 0.16,
        handleScaleX: 0.54,
        handleScaleZ: 0.60,
        palmOffset: 0.030,
        palmLerp: 0.72,
        oneHandPitchRad: 0.22,
        oneHandOutwardRad: 0.22,
        edgeSpinRad: 0,
        tintHex: 0xb2c8e8,
        metalness: 0.90,
        roughness: 0.20,
        emissiveHex: 0x0d3670,
        emissiveIntensity: 0.40,
      },
      animUrls: {
        idle: ANIM("sword_and_shield_idle"),
        move: ANIM("sword_and_shield_run"),
        attack: ANIM("great_sword_spin_attack"),
        defeat: ANIM("standing_death"),
      },
      attackSpeedCurve: SPIN_CLEAVE_CURVE,
      attackImpactTime: 1.08,
      attackTrimEnd: 1.78,
    },
    r: {
      side: "black",
      piece: "r",
      openGameId: "zoltan-szekely",
      name: "Zoltan, Iron Tower",
      shortName: "Zoltan",
      roleLabel: "Rook B",
      symbol: "♜",
      weaponLabel: "Iron Flanged Mace",
      signatureAttack: "Seismic Ground Slam",
      lore: "Siege-warden entombed in riveted iron whose overhead hammerfall erupts jagged void basalt.",
      modelUrl: "./assets/opengame/rook_black.glb",
      midModelUrl: "./assets/opengame/rook_black_mid.glb",
      lowModelUrl: "./assets/opengame/rook_black_low.glb",
      targetHeight: 1.86,
      weapon: {
        url: "./assets/weapons/flanged_mace.glb",
        targetLength: 1.42,
        gripFractionFromMin: 0.22,
        bladeBaseFrac: 0.40,
        handleScaleX: 0.62,
        handleScaleZ: 0.62,
        palmOffset: 0.032,
        palmLerp: 0.72,
        oneHandPitchRad: 0.28,
        oneHandOutwardRad: 0.26,
        edgeSpinRad: 0,
        tintHex: 0xa4b4cc,
        metalness: 0.88,
        roughness: 0.28,
        emissiveHex: 0x0d2f5e,
        emissiveIntensity: 0.34,
      },
      animUrls: {
        idle: ANIM("great_sword_idle"),
        move: ANIM("sword_and_shield_run"),
        attack: ANIM("magic_2h_slam"),
        defeat: ANIM("standing_death"),
      },
      attackSpeedCurve: GROUND_SLAM_CURVE,
      attackImpactTime: 1.28,
      attackTrimEnd: 2.15,
    },
    b: {
      side: "black",
      piece: "b",
      openGameId: "calderon-baelik",
      name: "Calderon, Mitre Inquisitor",
      shortName: "Calderon",
      roleLabel: "Bishop B",
      symbol: "♝",
      weaponLabel: "Inquisitor Halberd",
      signatureAttack: "Cathedral Smite",
      lore: "Excommunicated deacon who channels profane lunar seals to rend heretics from across the nave.",
      modelUrl: "./assets/opengame/bishop_black.glb",
      midModelUrl: "./assets/opengame/bishop_black_mid.glb",
      lowModelUrl: "./assets/opengame/bishop_black_low.glb",
      targetHeight: 1.78,
      weapon: {
        url: "./assets/weapons/halberd.glb",
        targetLength: 1.76,
        gripFractionFromMin: 0.38,
        bladeBaseFrac: 0.38,
        handleScaleX: 0.56,
        handleScaleZ: 0.64,
        palmOffset: 0.032,
        palmLerp: 0.72,
        oneHandPitchRad: 0.24,
        oneHandOutwardRad: 0.24,
        edgeSpinRad: 0,
        tintHex: 0xadc0dc,
        metalness: 0.88,
        roughness: 0.24,
        emissiveHex: 0x0d346b,
        emissiveIntensity: 0.40,
      },
      animUrls: {
        idle: ANIM("great_sword_idle"),
        move: ANIM("sword_and_shield_run"),
        attack: ANIM("magic_1h_upward"),
        defeat: ANIM("standing_death"),
      },
      attackSpeedCurve: SMITE_CHANNEL_CURVE,
      attackImpactTime: 0.92,
      attackTrimEnd: 1.72,
    },
    n: {
      side: "black",
      piece: "n",
      openGameId: "borak-stonehoof",
      name: "Borak, Minotaur Vanguard",
      shortName: "Borak",
      roleLabel: "Knight B",
      symbol: "♞",
      weaponLabel: "Minotaur Halberd",
      signatureAttack: "Sonic Charge",
      lore: "Feral labyrinth breaker who leaps clear over shields to crush flank formations on landing.",
      modelUrl: "./assets/opengame/knight_black.glb",
      midModelUrl: "./assets/opengame/knight_black_mid.glb",
      lowModelUrl: "./assets/opengame/knight_black_low.glb",
      targetHeight: 1.80,
      weapon: {
        url: "./assets/weapons/halberd.glb",
        targetLength: 1.68,
        gripFractionFromMin: 0.38,
        bladeBaseFrac: 0.38,
        handleScaleX: 0.56,
        handleScaleZ: 0.64,
        palmOffset: 0.032,
        palmLerp: 0.72,
        oneHandPitchRad: 0.26,
        oneHandOutwardRad: 0.26,
        edgeSpinRad: 0,
        tintHex: 0x9ab8e2,
        metalness: 0.88,
        roughness: 0.22,
        emissiveHex: 0x103c7c,
        emissiveIntensity: 0.38,
      },
      animUrls: {
        idle: ANIM("great_sword_idle"),
        move: ANIM("sword_and_shield_run"),
        attack: ANIM("great_sword_jump_attack"),
        defeat: ANIM("standing_death"),
      },
      attackSpeedCurve: LEAP_LUNGE_CURVE,
      attackImpactTime: 1.18,
      attackTrimEnd: 1.88,
    },
    p: {
      side: "black",
      piece: "p",
      openGameId: "nikodemos-georgiadis",
      name: "Nikodemos, Iron Footman",
      shortName: "Nikodemos",
      roleLabel: "Pawn B",
      symbol: "♟",
      weaponLabel: "Obsidian Gladius",
      signatureAttack: "Steel Thrust",
      lore: "Hollowed legionnaire bound by an iron oath to hold the line or claim a fallen crown.",
      modelUrl: "./assets/opengame/pawn_black.glb",
      midModelUrl: "./assets/opengame/pawn_black_mid.glb",
      lowModelUrl: "./assets/opengame/pawn_black_low.glb",
      targetHeight: 1.34,
      weapon: {
        url: "./assets/weapons/gladius.glb",
        targetLength: 0.96,
        gripFractionFromMin: 0.16,
        bladeBaseFrac: 0.18,
        handleScaleX: 0.58,
        handleScaleZ: 0.66,
        palmOffset: 0.028,
        palmLerp: 0.72,
        oneHandPitchRad: 0.24,
        oneHandOutwardRad: 0.22,
        edgeSpinRad: 0,
        tintHex: 0xadb9cc,
        metalness: 0.86,
        roughness: 0.26,
        emissiveHex: 0x0d2f5e,
        emissiveIntensity: 0.30,
      },
      animUrls: {
        idle: ANIM("sword_and_shield_idle"),
        move: ANIM("sword_and_shield_run"),
        attack: ANIM("sword_and_shield_slash"),
        defeat: ANIM("standing_death"),
      },
      attackSpeedCurve: FAST_STRIKE_CURVE,
      attackImpactTime: 0.74,
      attackTrimEnd: 1.28,
    },
  },
};
