import * as THREE from "three";
import { Chess, type Move, type PieceSymbol, type Square } from "chess.js";
import { createBoardStage, getBaseTopY, squareToWorld, TILE_SIZE } from "./scene/BoardStage";
import { createMobileBoardCamera, type CamPreset } from "./scene/MobileBoardCamera";
import { createRigPool, type GraphicsTier, type LoadedKing } from "./scene/CharacterRig";
import { createCombatVFX } from "./scene/CombatVFX";
import { createBoardBurstVFX } from "./scene/BoardBurstVFX";
import { createArenaEnv } from "./scene/ArenaEnv";
import {
  getPieceStepWeight,
  getPieceVoiceArchetype,
  PIECE_ROSTER,
  type PieceSide,
  type PieceSpec,
  type PieceType,
} from "./scene/PieceRoster";
import { chooseAIMove, type AIDifficulty } from "./game/ChessAI";
import {
  applySavedMatch,
  clearSavedMatch,
  hasSavedMatch,
  loadSavedMatch,
  saveMatchState,
} from "./game/MatchStorage";
import { createSoundFX } from "./audio/SoundFX";
import { createGameHub, type GameHub } from "./ui/GameHub";

type ActionCamMode = "all" | "major" | "off";

const CAM_MODE_STORAGE_KEY = "souls_chess_cam_mode";
function loadActionCamMode(): ActionCamMode {
  try {
    const v = window.localStorage.getItem(CAM_MODE_STORAGE_KEY);
    if (v === "all" || v === "major" || v === "off") return v;
  } catch {
    // Ignore storage errors
  }
  return "all";
}

const GRAPHICS_TIER_STORAGE_KEY = "souls_chess_graphics_tier";
function loadGraphicsTier(): GraphicsTier {
  try {
    const v = window.localStorage.getItem(GRAPHICS_TIER_STORAGE_KEY);
    if (v === "high" || v === "low") return v;
  } catch {
    // Ignore storage errors
  }
  return "high";
}

interface BoardPiece {
  side: PieceSide;
  type: PieceType;
  spec: PieceSpec;
  root: THREE.Group;
  staticModel: THREE.Group;
  baseGroup: THREE.Group;
  hitMesh: THREE.Mesh;
  square: Square;
  phase: number;
}

interface ActiveAnim {
  update: (dt: number, elapsedSec: number) => boolean;
  skip: (silent?: boolean) => void;
}

const PIECE_VALUES: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const STARTING_COUNTS: Record<PieceSide, Record<PieceType, number>> = {
  white: { k: 1, q: 1, r: 2, b: 2, n: 2, p: 8 },
  black: { k: 1, q: 1, r: 2, b: 2, n: 2, p: 8 },
};
const CAPTURE_ORDER: PieceType[] = ["q", "r", "b", "n", "p"];
const CODEX_ORDER: PieceType[] = ["k", "q", "r", "b", "n", "p"];
const ROLE_TITLES: Record<PieceType, string> = {
  k: "King",
  q: "Queen",
  r: "Rook",
  b: "Bishop",
  n: "Knight",
  p: "Pawn",
};
const CLASS_STRIKE_TITLES: Record<PieceType, string> = {
  k: "Execution Cleave",
  q: "Whirlwind Cyclone",
  r: "Seismic Ground Slam",
  b: "Cathedral Smite",
  n: "Sonic Charge",
  p: "Steel Thrust",
};
const FILES = "abcdefgh";
const ALL_SQUARES: Square[] = [];
for (let r = 1; r <= 8; r++) {
  for (let f = 0; f < 8; f++) {
    ALL_SQUARES.push(`${FILES[f]}${r}` as Square);
  }
}

const qs = new URLSearchParams(location.search);
const initialFen = qs.get("fen");

// DOM elements
const stageEl = document.getElementById("stage")!;
const canvas = document.getElementById("glCanvas") as HTMLCanvasElement;
const impactFlashEl = document.getElementById("impactFlash")!;
const loaderEl = document.getElementById("loader")!;
const loaderText = document.getElementById("loaderText")!;
const loaderFill = document.getElementById("loaderFill")!;
const errBox = document.getElementById("errBox")!;
const errTxt = document.getElementById("errTxt")!;

const turnOrb = document.getElementById("turnOrb")!;
const turnTitle = document.getElementById("turnTitle")!;
const turnSub = document.getElementById("turnSub")!;
const capByWhiteEl = document.getElementById("capByWhite")!;
const capByBlackEl = document.getElementById("capByBlack")!;
const matWhiteEl = document.getElementById("matWhite")!;
const matBlackEl = document.getElementById("matBlack")!;

const pieceDot = document.getElementById("pieceDot")!;
const selectedLabel = document.getElementById("selectedLabel")!;
const btnDangerZone = document.getElementById("btnDangerZone") as HTMLButtonElement;
const dangerLabel = document.getElementById("dangerLabel")!;
const lastMovePill = document.getElementById("lastMovePill")!;
const btnCamCycle = document.getElementById("btnCamCycle") as HTMLButtonElement;
const camCycleTxt = document.getElementById("camCycleTxt")!;

const duelHud = document.getElementById("duelHud")!;
const duelKicker = document.getElementById("duelKicker")!;
const duelCaption = document.getElementById("duelCaption")!;
const btnSkipDuel = document.getElementById("btnSkipDuel") as HTMLButtonElement;

const soulsBanner = document.getElementById("soulsBanner")!;
const soulsBannerText = document.getElementById("soulsBannerText")!;
const soulsBannerSub = document.getElementById("soulsBannerSub")!;

const gameoverOverlay = document.getElementById("gameoverOverlay")!;
const gameoverTitle = document.getElementById("gameoverTitle")!;
const gameoverSub = document.getElementById("gameoverSub")!;
const gameoverMoves = document.getElementById("gameoverMoves")!;
const gameoverMaterial = document.getElementById("gameoverMaterial")!;
const gameoverDiff = document.getElementById("gameoverDiff")!;

const btnActionCam = document.getElementById("btnActionCam") as HTMLButtonElement;
const actionCamTxt = document.getElementById("actionCamTxt")!;
const btnUndo = document.getElementById("btnUndo") as HTMLButtonElement;

const promoDialog = document.getElementById("promoDialog") as HTMLDialogElement;
const btnCancelPromo = document.getElementById("btnCancelPromo") as HTMLButtonElement;
const settingsDialog = document.getElementById("settingsDialog") as HTMLDialogElement;
const codexDialog = document.getElementById("codexDialog") as HTMLDialogElement;
const codexList = document.getElementById("codexList")!;
const codexCount = document.getElementById("codexCount")!;
const btnCloseCodex = document.getElementById("btnCloseCodex") as HTMLButtonElement;
const btnMuteAll = document.getElementById("btnMuteAll") as HTMLButtonElement;
const rangeMusic = document.getElementById("rangeMusic") as HTMLInputElement;
const valMusic = document.getElementById("valMusic")!;
const rangeSfx = document.getElementById("rangeSfx") as HTMLInputElement;
const valSfx = document.getElementById("valSfx")!;
const rangeAmbience = document.getElementById("rangeAmbience") as HTMLInputElement;
const valAmbience = document.getElementById("valAmbience")!;
const btnHaptics = document.getElementById("btnHaptics") as HTMLButtonElement;
const graphicsTierHint = document.getElementById("graphicsTierHint")!;
const camModeHint = document.getElementById("camModeHint")!;
const btnTestAudio = document.getElementById("btnTestAudio") as HTMLButtonElement;
const btnCloseSettings = document.getElementById("btnCloseSettings") as HTMLButtonElement;
const toastEl = document.getElementById("toast")!;

let bannerTimer: number | null = null;
function showSoulsBanner(title: string, variant: "check" | "promote", sub = "") {
  soulsBannerText.textContent = title;
  soulsBannerSub.textContent = sub;
  soulsBanner.className = `souls-banner ${variant}`;
  // Force reflow so letter-spacing spread animation replays cleanly on consecutive checks
  void soulsBanner.offsetWidth;
  soulsBanner.classList.add("show");
  if (bannerTimer !== null) window.clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(() => {
    soulsBanner.classList.remove("show");
  }, 1650);
}

let toastTimer: number | null = null;
function showToast(msg: string) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), 2000);
}

function showErr(e: unknown) {
  console.error("[SoulsChess3D]", e);
  errTxt.textContent = String(e);
  errBox.style.display = "block";
  loaderEl.style.display = "none";
}

window.addEventListener("error", (ev) => {
  if (ev.message?.includes("ResizeObserver")) return;
  showErr(ev.message || ev.error);
});

// Progressive light-dismiss fallback for browsers without <dialog closedby="any">
if (!("closedBy" in HTMLDialogElement.prototype)) {
  const isOutside = (e: PointerEvent, d: HTMLDialogElement) => {
    const r = d.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  document.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]').forEach((dialog) => {
    let pressedOutside = false;
    dialog.addEventListener("pointerdown", (e) => { pressedOutside = isOutside(e, dialog); });
    dialog.addEventListener("pointerup", (e) => { if (pressedOutside && isOutside(e, dialog)) dialog.close(); });
  });
}

function shortestAngleDiff(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function lerpAngle(from: number, to: number, t: number): number {
  return from + shortestAngleDiff(from, to) * t;
}

function smoothstep01(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

function defaultFacing(side: PieceSide): number {
  return side === "white" ? Math.PI : 0;
}

/**
 * Compute all reachable squares and threatened White targets for an inspected enemy (Black) piece,
 * even while it is currently White's turn to move.
 */
function computeEnemyRange(chess: Chess, sq: Square): { reach: Square[]; threat: Square[] } {
  const piece = chess.get(sq);
  if (!piece || piece.color !== "b") return { reach: [], threat: [] };

  const f0 = sq.charCodeAt(0) - 97;
  const r0 = parseInt(sq[1], 10) - 1; // 0..7 (rank 1..8)
  const reach: Square[] = [];
  const threat: Square[] = [];

  const inB = (f: number, r: number) => f >= 0 && f < 8 && r >= 0 && r < 8;
  const toSq = (f: number, r: number) => `${FILES[f]}${r + 1}` as Square;

  const addSlide = (dirs: Array<[number, number]>) => {
    for (const [df, dr] of dirs) {
      let f = f0 + df;
      let r = r0 + dr;
      while (inB(f, r)) {
        const tSq = toSq(f, r);
        const occ = chess.get(tSq);
        if (!occ) {
          reach.push(tSq);
        } else {
          if (occ.color === "w") threat.push(tSq);
          break;
        }
        f += df;
        r += dr;
      }
    }
  };

  if (piece.type === "p") {
    // Black pawns advance downward (rank - 1) and attack diagonally downward
    if (inB(f0, r0 - 1) && !chess.get(toSq(f0, r0 - 1))) {
      reach.push(toSq(f0, r0 - 1));
      if (r0 === 6 && !chess.get(toSq(f0, r0 - 2))) {
        reach.push(toSq(f0, r0 - 2));
      }
    }
    for (const df of [-1, 1]) {
      if (inB(f0 + df, r0 - 1)) {
        const dSq = toSq(f0 + df, r0 - 1);
        const occ = chess.get(dSq);
        if (occ && occ.color === "w") threat.push(dSq);
        else if (!occ) reach.push(dSq); // show diagonal threat zone too
      }
    }
  } else if (piece.type === "n") {
    for (const [df, dr] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
      if (!inB(f0 + df, r0 + dr)) continue;
      const tSq = toSq(f0 + df, r0 + dr);
      const occ = chess.get(tSq);
      if (!occ) reach.push(tSq);
      else if (occ.color === "w") threat.push(tSq);
    }
  } else if (piece.type === "k") {
    for (let df = -1; df <= 1; df++) {
      for (let dr = -1; dr <= 1; dr++) {
        if (!df && !dr) continue;
        if (!inB(f0 + df, r0 + dr)) continue;
        const tSq = toSq(f0 + df, r0 + dr);
        const occ = chess.get(tSq);
        if (!occ) reach.push(tSq);
        else if (occ.color === "w") threat.push(tSq);
      }
    }
  } else if (piece.type === "r") {
    addSlide([[1,0],[-1,0],[0,1],[0,-1]]);
  } else if (piece.type === "b") {
    addSlide([[1,1],[1,-1],[-1,1],[-1,-1]]);
  } else if (piece.type === "q") {
    addSlide([[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]);
  }

  return { reach, threat };
}

function computeBlackAttackedSquares(chess: Chess): Square[] {
  const attacked: Square[] = [];
  for (let i = 0; i < ALL_SQUARES.length; i++) {
    const sq = ALL_SQUARES[i];
    if (chess.isAttacked(sq, "b")) {
      attacked.push(sq);
    }
  }
  return attacked;
}

async function boot() {
  const stage = createBoardStage(canvas);
  const { renderer, scene, camera, tileMeshes, setHighlights, updateEffects, createPieceBase } = stage;

  // Gothic cathedral ruins sanctuary around the board (non-interactive, outside ±7.4 pan area)
  const arena = createArenaEnv();
  scene.add(arena.group);

  // Shared hit collider geometry centered on base/torso (~1.10m) so tall warriors never block the tile behind them
  const hitGeo = new THREE.CylinderGeometry(0.42, 0.48, 1.10, 8);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });

  // Procedural & CC0 Souls audio + mobile haptics
  const sound = createSoundFX();

  // Custom mobile-first camera: 1-finger Pan, 2-finger Twist Rotate + Vertical Tilt + Pinch Zoom
  const boardCam = createMobileBoardCamera({
    camera,
    domElement: canvas,
    panLimit: 7.4,
    minDist: 5.5,
    maxDist: 46.0,
    onTap: (x, y) => handleCanvasTap(x, y),
    onGestureUnlock: () => sound.unlock(),
  });

  // Combat VFX pools (activated only during capture duels) & event-driven defeat/promotion bursts
  const vfxWhite = createCombatVFX("white");
  const vfxBlack = createCombatVFX("black");
  vfxWhite.group.visible = false;
  vfxBlack.group.visible = false;
  const burstVfx = createBoardBurstVFX();
  scene.add(vfxWhite.group, vfxBlack.group, burstVfx.group);

  // 3-Tier PBR Asset Pool: default High PBR (~2.9 MB) or 1-tap Low Fast (~1.3 MB), baked once into 12 static meshes!
  let graphicsTier: GraphicsTier = loadGraphicsTier();
  let graphicsSwitching = false;
  const pool = createRigPool();
  const allSpecs: PieceSpec[] = [
    ...Object.values(PIECE_ROSTER.white),
    ...Object.values(PIECE_ROSTER.black),
  ];
  const boardConfigs = allSpecs.map((s) => ({ ...s, baseOffsetY: getBaseTopY(s.piece) }));

  await pool.preloadBoard(
    boardConfigs,
    (loaded, total, label) => {
      const pct = Math.max(6, Math.round((loaded / Math.max(1, total)) * 100));
      loaderText.textContent = `${label} (${loaded}/${total})`;
      loaderFill.style.width = `${pct}%`;
    },
    graphicsTier,
  );

  // Chess state (bypass auto-save restore when ?fen= debug param is explicitly provided)
  const chess = new Chess();
  let aiDifficulty: AIDifficulty = "medium";
  let resumedFromSave = false;
  if (initialFen) {
    try {
      chess.load(initialFen);
    } catch {
      console.warn("Invalid ?fen param ignored");
    }
  } else {
    const saved = loadSavedMatch();
    if (saved && applySavedMatch(chess, saved)) {
      aiDifficulty = saved.difficulty;
      resumedFromSave = true;
    }
  }

  let actionCamMode: ActionCamMode = loadActionCamMode();
  let camPreset: CamPreset = "board";
  let dangerZoneActive = false;
  let selectedSquare: Square | null = null;
  let inspectedEnemySquare: Square | null = null;
  let lastMove: { from: Square; to: Square; san: string; moveNum: number; side: "w" | "b" } | null = null;
  if (resumedFromSave) {
    const hist = chess.history({ verbose: true });
    if (hist.length > 0) {
      const prev = hist[hist.length - 1];
      lastMove = {
        from: prev.from,
        to: prev.to,
        san: prev.san,
        moveNum: Math.ceil(hist.length / 2),
        side: prev.color,
      };
    }
  }
  let pendingPromotion: { from: Square; to: Square } | null = null;
  let promoArmedAt = 0;
  let aiTimer: number | null = null;
  let aiThinking = false;
  let activeAnim: ActiveAnim | null = null;
  let activeDuelVfx: {
    side: PieceSide;
    rig: LoadedKing;
    originX: number;
    originZ: number;
    impactTime: number;
  } | null = null;
  let gameOverDismissed = false;

  const persistMatch = () => {
    if (initialFen) return;
    saveMatchState(chess, aiDifficulty);
  };

  let hub: GameHub | null = null;
  const formatDiffShort = (d: AIDifficulty) => (d === "easy" ? "Easy" : d === "medium" ? "Med" : "Hard");

  const pieceGroup = new THREE.Group();
  const activeRigGroup = new THREE.Group();
  const showcaseGroup = new THREE.Group();
  showcaseGroup.visible = false;
  scene.add(pieceGroup, activeRigGroup, showcaseGroup);

  const piecesBySquare = new Map<Square, BoardPiece>();
  // Only 1-2 animated rigs exist at any moment (zero skinning on the other 30-32 resting pieces!)
  const liveAnimatedRigs = new Set<LoadedKing>();

  const CAM_PRESET_LABELS: Record<CamPreset, string> = {
    board: "View · Board",
    hero: "View · Angle",
    top: "View · Top",
  };

  const applyCameraPreset = (preset: CamPreset, instant = false) => {
    camPreset = preset;
    camCycleTxt.textContent = CAM_PRESET_LABELS[preset];
    boardCam.applyPreset(preset, instant);
  };

  const createBoardPiece = (side: PieceSide, type: PieceType, sq: Square): BoardPiece => {
    const spec = PIECE_ROSTER[side][type];
    const baseOffsetY = getBaseTopY(type);
    const root = new THREE.Group();
    root.name = `board_${side}_${type}_${sq}`;

    const staticModel = pool.spawnStaticBoardPiece({ ...spec, baseOffsetY });
    const baseGroup = createPieceBase(side, type);

    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    hitMesh.position.y = 0.56;
    hitMesh.userData.square = sq;

    root.add(baseGroup, staticModel, hitMesh);

    const pos = squareToWorld(sq);
    root.position.set(pos.x, 0, pos.z);
    root.rotation.y = defaultFacing(side);
    pieceGroup.add(root);

    const phase = (sq.charCodeAt(0) * 1.7 + sq.charCodeAt(1) * 2.3) % (Math.PI * 2);
    return { side, type, spec, root, staticModel, baseGroup, hitMesh, square: sq, phase };
  };

  const removeBoardPiece = (bp: BoardPiece) => {
    pieceGroup.remove(bp.root);
  };

  const clearAnimatedRigs = () => {
    for (const rig of liveAnimatedRigs) {
      activeRigGroup.remove(rig.root);
    }
    liveAnimatedRigs.clear();
  };

  const mountAnimatedRig = (bp: BoardPiece, preferHero: boolean): LoadedKing => {
    const baseOffsetY = getBaseTopY(bp.type);
    const rig = pool.spawnAnimated({ ...bp.spec, baseOffsetY }, preferHero, 0.5);
    rig.root.add(createPieceBase(bp.side, bp.type));
    rig.root.position.copy(bp.root.position);
    rig.root.rotation.copy(bp.root.rotation);
    bp.root.visible = false;
    activeRigGroup.add(rig.root);
    liveAnimatedRigs.add(rig);
    return rig;
  };

  const syncAllPiecesFromChess = () => {
    clearAnimatedRigs();
    for (const bp of piecesBySquare.values()) removeBoardPiece(bp);
    piecesBySquare.clear();

    const board = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = board[r][c];
        if (!cell) continue;
        const sq = `${FILES[c]}${8 - r}` as Square;
        const side: PieceSide = cell.color === "w" ? "white" : "black";
        const type = cell.type as PieceType;
        piecesBySquare.set(sq, createBoardPiece(side, type, sq));
      }
    }
  };

  const findKingSquare = (color: "w" | "b"): Square | null => {
    const board = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = board[r][c];
        if (cell && cell.type === "k" && cell.color === color) {
          return `${FILES[c]}${8 - r}` as Square;
        }
      }
    }
    return null;
  };

  const clearBoardHighlights = () => {
    setHighlights({
      selected: null,
      legalQuiet: [],
      legalCapture: [],
      lastFrom: null,
      lastTo: null,
      checkSquare: null,
      enemySelected: null,
      enemyReach: [],
      enemyThreat: [],
      dangerSquares: [],
    });
  };

  const updateBoardHighlights = () => {
    if (hub && hub.getMode() === "showcase") {
      clearBoardHighlights();
      return;
    }

    const legalQuiet: Square[] = [];
    const legalCapture: Square[] = [];
    if (selectedSquare && !activeAnim && !aiThinking && chess.turn() === "w" && !chess.isGameOver()) {
      const moves = chess.moves({ square: selectedSquare, verbose: true });
      const seen = new Set<string>();
      for (const m of moves) {
        if (seen.has(m.to)) continue;
        seen.add(m.to);
        if (m.captured) legalCapture.push(m.to);
        else legalQuiet.push(m.to);
      }
    }

    let enemyReach: Square[] = [];
    let enemyThreat: Square[] = [];
    if (inspectedEnemySquare && !activeAnim && !chess.isGameOver()) {
      const res = computeEnemyRange(chess, inspectedEnemySquare);
      enemyReach = res.reach;
      enemyThreat = res.threat;
    }

    const checkSquare = chess.inCheck() ? findKingSquare(chess.turn()) : null;
    const dangerSquares =
      dangerZoneActive && !activeAnim ? computeBlackAttackedSquares(chess) : [];
    btnDangerZone.setAttribute("aria-pressed", String(dangerZoneActive));
    dangerLabel.textContent = dangerZoneActive ? `Danger · ${dangerSquares.length}` : "Danger";

    setHighlights({
      selected: selectedSquare,
      legalQuiet,
      legalCapture,
      lastFrom: lastMove?.from ?? null,
      lastTo: lastMove?.to ?? null,
      checkSquare,
      enemySelected: inspectedEnemySquare,
      enemyReach,
      enemyThreat,
      dangerSquares,
    });
  };

  const updateHud = () => {
    const fullMove = chess.moveNumber();
    const isGameOver = chess.isGameOver();
    const inCheck = chess.inCheck();
    const diffShort = formatDiffShort(aiDifficulty);

    // Top translucent turn ribbon & status diamond sigil
    turnOrb.className = "turn-sigil";
    if (isGameOver && !activeAnim) {
      if (chess.isCheckmate()) {
        const whiteWon = chess.turn() === "b";
        turnOrb.classList.add(whiteWon ? "white" : "black");
        turnTitle.textContent = whiteWon ? "Checkmate · White Wins" : "Checkmate · Black Wins";
        turnSub.textContent = `Move ${fullMove} · ${diffShort} AI`;
      } else {
        turnTitle.textContent = "Draw · Stalemate";
        turnSub.textContent = `Move ${fullMove} · ${diffShort} AI`;
      }
    } else if (activeAnim && lastMove) {
      const movingWhite = lastMove.side === "w";
      turnOrb.classList.add(movingWhite ? "white" : "black");
      turnTitle.textContent = movingWhite ? "Ashen Order · Advancing" : "Abyssal Legion · Advancing";
      turnSub.textContent = `Move ${lastMove.moveNum} · ${lastMove.san}`;
    } else if (aiThinking || chess.turn() === "b") {
      turnOrb.classList.add(inCheck ? "check" : "black");
      turnTitle.textContent = inCheck ? `Check · ${diffShort} AI` : `AI Thinking · ${diffShort}`;
      turnSub.textContent = `Move ${fullMove} · Abyssal Legion`;
    } else {
      if (inCheck) turnOrb.classList.add("check");
      turnTitle.textContent = inCheck ? "Check · Your Turn" : "Your Turn · White";
      turnSub.textContent = `Move ${fullMove} · ${diffShort} AI`;
    }

    // Selected piece OR inspected enemy whisper readout
    if (selectedSquare) {
      const bp = piecesBySquare.get(selectedSquare);
      if (bp) {
        pieceDot.className = "whisper-diamond";
        const role = bp.spec.roleLabel.replace(/ [AB]$/, "");
        selectedLabel.textContent = `${selectedSquare} · ${bp.spec.symbol} ${bp.spec.shortName} (${role})`;
      }
    } else if (inspectedEnemySquare) {
      const bp = piecesBySquare.get(inspectedEnemySquare);
      if (bp) {
        pieceDot.className = "whisper-diamond abyss";
        const role = bp.spec.roleLabel.replace(/ [AB]$/, "");
        const rng = computeEnemyRange(chess, inspectedEnemySquare);
        const totalSq = rng.reach.length + rng.threat.length;
        const threatTxt = rng.threat.length > 0 ? ` · ${rng.threat.length} threat` : "";
        selectedLabel.textContent = `${inspectedEnemySquare} · ${bp.spec.symbol} ${role} · ${totalSq} sq${threatTxt}`;
      }
    } else if (inCheck && !isGameOver) {
      pieceDot.className = "whisper-diamond" + (chess.turn() === "b" ? " abyss" : "");
      selectedLabel.textContent = chess.turn() === "w" ? "Defend your King!" : "Black King in Check!";
    } else {
      pieceDot.className = "whisper-diamond";
      selectedLabel.textContent = chess.turn() === "w" ? "Tap White · Black to inspect" : "Abyssal Legion advancing…";
    }

    lastMovePill.textContent = lastMove
      ? `${lastMove.moveNum}${lastMove.side === "w" ? "." : "…"} ${lastMove.san}`
      : "Opening";

    // Captured pieces & material advantage
    const current: Record<PieceSide, Record<PieceType, number>> = {
      white: { k: 0, q: 0, r: 0, b: 0, n: 0, p: 0 },
      black: { k: 0, q: 0, r: 0, b: 0, n: 0, p: 0 },
    };
    let whiteMat = 0;
    let blackMat = 0;
    for (const row of chess.board()) {
      for (const cell of row) {
        if (!cell) continue;
        const side: PieceSide = cell.color === "w" ? "white" : "black";
        const pt = cell.type as PieceType;
        current[side][pt]++;
        if (side === "white") whiteMat += PIECE_VALUES[pt];
        else blackMat += PIECE_VALUES[pt];
      }
    }

    const capWhiteGlyphs: string[] = [];
    const capBlackGlyphs: string[] = [];
    for (const pt of CAPTURE_ORDER) {
      const lostBlack = Math.max(0, STARTING_COUNTS.black[pt] - current.black[pt]);
      for (let i = 0; i < lostBlack; i++) capWhiteGlyphs.push(PIECE_ROSTER.black[pt].symbol);
      const lostWhite = Math.max(0, STARTING_COUNTS.white[pt] - current.white[pt]);
      for (let i = 0; i < lostWhite; i++) capBlackGlyphs.push(PIECE_ROSTER.white[pt].symbol);
    }

    capByWhiteEl.textContent = capWhiteGlyphs.join("") || "—";
    capByBlackEl.textContent = capBlackGlyphs.join("") || "—";

    const diff = whiteMat - blackMat;
    if (diff > 0) {
      matWhiteEl.hidden = false;
      matWhiteEl.textContent = `+${diff}`;
      matBlackEl.hidden = true;
    } else if (diff < 0) {
      matBlackEl.hidden = false;
      matBlackEl.textContent = `+${-diff}`;
      matWhiteEl.hidden = true;
    } else {
      matWhiteEl.hidden = true;
      matBlackEl.hidden = true;
    }

    btnUndo.disabled = chess.history().length === 0 || Boolean(activeAnim);

    const inMatch = !hub || hub.getMode() === "match";
    if (inMatch && isGameOver && !gameOverDismissed && !activeAnim) {
      gameoverOverlay.classList.remove("victory", "defeat", "draw");
      gameoverOverlay.classList.add("active");
      if (chess.isCheckmate()) {
        const whiteWon = chess.turn() === "b";
        gameoverOverlay.classList.add(whiteWon ? "victory" : "defeat");
        gameoverTitle.textContent = whiteWon ? "Victory Achieved" : "You Died";
        gameoverSub.textContent = whiteWon
          ? "Checkmate — The Ashen Order claims the throne."
          : "Checkmate — The Abyssal Legion prevails.";
      } else if (chess.isStalemate()) {
        gameoverOverlay.classList.add("draw");
        gameoverTitle.textContent = "Stalemate";
        gameoverSub.textContent = "No legal moves remain. Drawn match.";
      } else {
        gameoverOverlay.classList.add("draw");
        gameoverTitle.textContent = "Match Drawn";
        gameoverSub.textContent = "Draw by repetition, material, or 50-move rule.";
      }

      const plyCount = chess.history().length;
      const moveTotal = plyCount > 0 ? Math.ceil(plyCount / 2) : fullMove;
      gameoverMoves.innerHTML = `Moves: <strong>${moveTotal}</strong>`;
      gameoverMaterial.classList.toggle("abyss", diff < 0);
      if (diff > 0) {
        gameoverMaterial.innerHTML = `Material: <strong>White +${diff}</strong>`;
      } else if (diff < 0) {
        gameoverMaterial.innerHTML = `Material: <strong>Black +${-diff}</strong>`;
      } else {
        gameoverMaterial.innerHTML = `Material: <strong>Even (${whiteMat}–${blackMat})</strong>`;
      }
      gameoverDiff.innerHTML = `AI: <strong>${diffShort}</strong>`;
    } else {
      gameoverOverlay.classList.remove("active", "victory", "defeat", "draw");
    }

    updateBoardHighlights();
  };

  const stopDuelVisuals = () => {
    activeDuelVfx = null;
    sound.setDuelIntensity(false);
    vfxWhite.group.visible = false;
    vfxBlack.group.visible = false;
    vfxWhite.resetCombat();
    vfxBlack.resetCombat();
    duelHud.classList.remove("active");
    hub?.setDuelOverlayActive(false);
    boardCam.enabled = !hub || hub.getMode() !== "title";
  };

  /**
   * Execute a validated chess.js Move:
   * - Temporarily spawns animated rigged warrior(s) ONLY for the moving/dueling piece(s),
   *   then restores ultra-light static non-skinned meshes when settled.
   */
  const playMove = (move: Move) => {
    persistMatch();
    const attacker = piecesBySquare.get(move.from);
    if (!attacker) {
      syncAllPiecesFromChess();
      updateHud();
      return;
    }

    let captureSq: Square | null = null;
    if (move.captured) {
      if (move.flags.includes("e")) {
        const epRank = move.color === "w" ? parseInt(move.to[1], 10) - 1 : parseInt(move.to[1], 10) + 1;
        captureSq = `${move.to[0]}${epRank}` as Square;
      } else {
        captureSq = move.to;
      }
    }
    const defender = captureSq ? (piecesBySquare.get(captureSq) ?? null) : null;

    let castleRook: {
      bp: BoardPiece;
      rig: LoadedKing | null;
      from: Square;
      to: Square;
      startPos: THREE.Vector3;
      endPos: THREE.Vector3;
    } | null = null;

    if (move.flags.includes("k") || move.flags.includes("q")) {
      const rank = move.color === "w" ? "1" : "8";
      const rFrom = (move.flags.includes("k") ? `h${rank}` : `a${rank}`) as Square;
      const rTo = (move.flags.includes("k") ? `f${rank}` : `d${rank}`) as Square;
      const rBp = piecesBySquare.get(rFrom);
      if (rBp) {
        castleRook = {
          bp: rBp,
          rig: null,
          from: rFrom,
          to: rTo,
          startPos: squareToWorld(rFrom),
          endPos: squareToWorld(rTo),
        };
      }
    }

    // Update logical map ownership immediately
    piecesBySquare.delete(move.from);
    if (captureSq && defender) {
      piecesBySquare.delete(captureSq);
    }
    if (castleRook) {
      piecesBySquare.delete(castleRook.from);
      piecesBySquare.set(castleRook.to, castleRook.bp);
      castleRook.bp.square = castleRook.to;
      castleRook.bp.hitMesh.userData.square = castleRook.to;
    }

    piecesBySquare.set(move.to, attacker);
    attacker.square = move.to;
    attacker.hitMesh.userData.square = move.to;

    const startPos = squareToWorld(move.from);
    const endPos = squareToWorld(move.to);
    const dist = startPos.distanceTo(endPos);
    const moveYaw = Math.atan2(endPos.x - startPos.x, endPos.z - startPos.z);
    const finalYaw = defaultFacing(attacker.side);
    const isKnight = move.piece === "n";

    lastMove = {
      from: move.from,
      to: move.to,
      san: move.san,
      moveNum: chess.moveNumber() - (move.color === "b" ? 1 : 0),
      side: move.color,
    };
    selectedSquare = null;
    inspectedEnemySquare = null;

    const finishMoveCommon = (silent = false) => {
      stopDuelVisuals();
      clearAnimatedRigs();
      if (defender) removeBoardPiece(defender);

      // Apply pawn promotion swap if needed
      let finalPiece = attacker;
      if (move.promotion) {
        const promoType = move.promotion as PieceType;
        removeBoardPiece(attacker);
        const promoted = createBoardPiece(attacker.side, promoType, move.to);
        piecesBySquare.set(move.to, promoted);
        finalPiece = promoted;
      }

      finalPiece.root.position.set(endPos.x, 0, endPos.z);
      finalPiece.root.rotation.y = finalYaw;
      finalPiece.root.visible = true;

      if (castleRook) {
        castleRook.bp.root.position.set(castleRook.endPos.x, 0, castleRook.endPos.z);
        castleRook.bp.root.rotation.y = defaultFacing(castleRook.bp.side);
        castleRook.bp.root.visible = true;
      }

      if (!silent) {
        const isHeavyPiece =
          move.piece === "r" || move.piece === "q" || move.piece === "k" || move.piece === "n";

        if (move.promotion) {
          sound.playPromote();
          burstVfx.triggerPromoteBurst(endPos.x, endPos.z, finalPiece.side);
          showSoulsBanner("Champion Ascended", "promote", finalPiece.spec.shortName);
          addCameraShake(0.28);
        } else if (!defender) {
          sound.playMove(isHeavyPiece);
          burstVfx.triggerMoveDust(endPos.x, endPos.z, finalPiece.side);
          addCameraShake(isHeavyPiece ? 0.14 : 0.06);
        }

        if (chess.isGameOver()) {
          const whiteWon = chess.isCheckmate() && chess.turn() === "b";
          sound.playGameOver(whiteWon);
          addCameraShake(0.36);
        } else if (chess.inCheck()) {
          sound.playCheck();
          showSoulsBanner(
            "Check",
            "check",
            chess.turn() === "w" ? "Defend Your King" : "Abyssal King Threatened",
          );
          addCameraShake(0.26);
        }
      }

      activeAnim = null;
      persistMatch();
      updateHud();

      if (!chess.isGameOver() && chess.turn() === "b") {
        scheduleAIMove();
      }
    };

    // === CASE 1: QUIET MOVE OR CASTLING (uses fast LOD rig for smooth 60 FPS march) ===
    const stepWeight = getPieceStepWeight(attacker.type);
    const stepCadence = stepWeight === "heavy" ? 0.24 : 0.19;

    if (!defender) {
      const atkRig = mountAnimatedRig(attacker, false);
      if (castleRook) {
        castleRook.rig = mountAnimatedRig(castleRook.bp, false);
        castleRook.rig.play("move");
      }

      const dur = Math.max(0.42, Math.min(0.86, 0.30 + dist * 0.082));
      let elapsed = 0;
      let nextStepT = 0.07;
      let knightLeapt = false;
      const startYaw = atkRig.root.rotation.y;
      atkRig.play("move");

      activeAnim = {
        update(dt) {
          elapsed += dt;
          const p = Math.min(1, elapsed / dur);
          const e = smoothstep01(p);

          if (isKnight) {
            if (!knightLeapt && p >= 0.08) {
              knightLeapt = true;
              sound.playFootstep("hoof");
            }
          } else if (elapsed >= nextStepT && p < 0.86) {
            sound.playFootstep(stepWeight);
            nextStepT += stepCadence;
          }

          const arcY = isKnight ? Math.sin(p * Math.PI) * 1.15 : 0;
          atkRig.root.position.set(
            THREE.MathUtils.lerp(startPos.x, endPos.x, e),
            arcY,
            THREE.MathUtils.lerp(startPos.z, endPos.z, e),
          );
          atkRig.root.rotation.y = p < 0.82
            ? lerpAngle(startYaw, moveYaw, Math.min(1, p * 5.0))
            : lerpAngle(moveYaw, finalYaw, (p - 0.82) / 0.18);

          if (castleRook && castleRook.rig) {
            const ry = Math.atan2(
              castleRook.endPos.x - castleRook.startPos.x,
              castleRook.endPos.z - castleRook.startPos.z,
            );
            castleRook.rig.root.position.set(
              THREE.MathUtils.lerp(castleRook.startPos.x, castleRook.endPos.x, e),
              0,
              THREE.MathUtils.lerp(castleRook.startPos.z, castleRook.endPos.z, e),
            );
            castleRook.rig.root.rotation.y = p < 0.82
              ? ry
              : lerpAngle(ry, defaultFacing(castleRook.bp.side), (p - 0.82) / 0.18);
          }

          if (p >= 1) {
            finishMoveCommon(false);
            return true;
          }
          return false;
        },
        skip(silent = false) {
          finishMoveCommon(silent);
        },
      };
      updateHud();
      return;
    }

    // === CASE 2: CAPTURE DUEL (uses full PBR Hero rigs when Action-Cam triggers!) ===
    const useActionCam =
      actionCamMode === "all" ||
      (actionCamMode === "major" && (defender.type !== "p" || chess.inCheck() || chess.isCheckmate()));
    const useHeroRigs = useActionCam;
    const isHeavyCapture =
      attacker.type === "k" ||
      attacker.type === "q" ||
      attacker.type === "r" ||
      defender.type === "q" ||
      defender.type === "r" ||
      chess.isCheckmate();
    const atkVoice = getPieceVoiceArchetype(attacker.side, attacker.type);
    const defVoice = getPieceVoiceArchetype(defender.side, defender.type);

    const atkRig = mountAnimatedRig(attacker, useHeroRigs);
    const defRig = mountAnimatedRig(defender, useHeroRigs);

    const dirToDef = new THREE.Vector3().subVectors(endPos, startPos);
    const totalDist = Math.max(0.01, dirToDef.length());
    dirToDef.divideScalar(totalDist);
    const strikeDist = Math.min(1.52, totalDist * 0.72);
    const strikePos = new THREE.Vector3().copy(endPos).addScaledVector(dirToDef, -strikeDist);

    const defPos = squareToWorld(captureSq!);
    const atkFaceYaw = Math.atan2(defPos.x - strikePos.x, defPos.z - strikePos.z);
    const defFaceYaw = Math.atan2(strikePos.x - defPos.x, strikePos.z - defPos.z);
    const defStartYaw = defRig.root.rotation.y;

    const savedCamPose = boardCam.savePose();
    const savedCamPos = camera.position.clone();
    const savedCamTarget = boardCam.target.clone();
    const duelLookTarget = boardCam.target.clone();

    const duelMid = new THREE.Vector3().addVectors(strikePos, defPos).multiplyScalar(0.5);
    const sidePerp = new THREE.Vector3(-dirToDef.z, 0, dirToDef.x);
    if (sidePerp.z < 0) sidePerp.negate();
    const duelCamPos = new THREE.Vector3()
      .copy(duelMid)
      .addScaledVector(sidePerp, 3.85)
      .addScaledVector(dirToDef, -1.05);
    duelCamPos.y = 2.05;
    const duelCamTarget = new THREE.Vector3(duelMid.x, 1.05, duelMid.z);

    if (useActionCam) {
      boardCam.enabled = false;
      boardCam.cancelLerp();
      sound.setDuelIntensity(true);
      duelKicker.textContent = CLASS_STRIKE_TITLES[attacker.type];
      duelCaption.textContent = `${attacker.spec.symbol} ${attacker.spec.shortName} strikes ${defender.spec.symbol} ${defender.spec.shortName}`;
      duelHud.classList.add("active");
      hub?.setDuelOverlayActive(true);
    }

    const approachDur = useActionCam
      ? Math.max(0.32, Math.min(0.68, totalDist * 0.08))
      : Math.max(0.24, Math.min(0.42, totalDist * 0.055));
    const claimDur = useActionCam ? 0.34 : 0.22;

    let phase: "approach" | "strike" | "claim" = "approach";
    let phaseT = 0;
    let nextApproachStepT = 0.07;
    let defenderHit = false;
    let postHitT = 0;
    const startYaw = atkRig.root.rotation.y;
    atkRig.play("move");

    const vfx = attacker.side === "white" ? vfxWhite : vfxBlack;

    const finalizeDuel = (silent = false) => {
      if (!silent && !defenderHit) {
        defenderHit = true;
        sound.playCaptureImpact(isHeavyCapture);
        sound.playDefeatVoice(defVoice);
        vfx.triggerEpicImpact(defPos.x, 1.05, defPos.z, atkFaceYaw, isHeavyCapture, attacker.type);
        burstVfx.triggerDefeatBurst(defPos.x, defPos.z, defender.side);
        addCameraShake(isHeavyCapture ? 0.52 : 0.34);
      }
      if (useActionCam) {
        boardCam.lerpToPose(savedCamPose);
      }
      finishMoveCommon(silent);
    };

    activeAnim = {
      update(dt) {
        phaseT += dt;

        if (phase === "approach") {
          const p = Math.min(1, phaseT / approachDur);
          const e = smoothstep01(p);
          if (phaseT >= nextApproachStepT && p < 0.88) {
            sound.playFootstep(stepWeight);
            nextApproachStepT += isKnight ? 9.0 : stepCadence;
          }

          const arcY = isKnight ? Math.sin(p * Math.PI) * 1.1 : 0;
          atkRig.root.position.set(
            THREE.MathUtils.lerp(startPos.x, strikePos.x, e),
            arcY,
            THREE.MathUtils.lerp(startPos.z, strikePos.z, e),
          );
          atkRig.root.rotation.y = lerpAngle(startYaw, atkFaceYaw, Math.min(1, p * 3.5));
          defRig.root.rotation.y = lerpAngle(defStartYaw, defFaceYaw, e);

          if (useActionCam) {
            camera.position.lerp(duelCamPos, Math.min(1, dt * 6.5));
            duelLookTarget.lerp(duelCamTarget, Math.min(1, dt * 7.5));
            camera.lookAt(duelLookTarget);
          }

          if (p >= 1) {
            phase = "strike";
            phaseT = 0;
            atkRig.root.position.set(strikePos.x, 0, strikePos.z);
            atkRig.root.rotation.y = atkFaceYaw;
            defRig.root.rotation.y = defFaceYaw;
            atkRig.play("attack");
            sound.playSwing();
            sound.playAttackVoice(atkVoice);

            vfx.resetCombat();
            vfx.prepareStrike(attacker.type, defPos.x, defPos.z, atkFaceYaw);
            vfx.group.visible = true;
            activeDuelVfx = {
              side: attacker.side,
              rig: atkRig,
              originX: defPos.x,
              originZ: defPos.z,
              impactTime: atkRig.attackImpactTime,
            };
          }
          return false;
        }

        if (phase === "strike") {
          if (useActionCam) {
            camera.position.lerp(duelCamPos, Math.min(1, dt * 6.0));
            duelLookTarget.lerp(duelCamTarget, Math.min(1, dt * 6.5));
            camera.lookAt(duelLookTarget);
          }

          const clipT = atkRig.getClipTime();
          if (!defenderHit && (clipT >= atkRig.attackImpactTime || phaseT >= 0.95)) {
            defenderHit = true;
            defRig.play("defeat");
            sound.playCaptureImpact(isHeavyCapture);
            sound.playDefeatVoice(defVoice);

            // Signature class-unique movie impact burst: Bishop Smite & Rook Seismic Crater anchor directly on defender tile
            const bladeLine = atkRig.getBladeWorldLine();
            const isGroundTargeted = attacker.type === "b" || attacker.type === "r";
            const hitX = isGroundTargeted ? defPos.x : (bladeLine.tip.x + defPos.x) * 0.5;
            const hitY = isGroundTargeted
              ? 1.05
              : Math.max(0.85, (bladeLine.base.y + bladeLine.tip.y) * 0.5);
            const hitZ = isGroundTargeted ? defPos.z : (bladeLine.tip.z + defPos.z) * 0.5;
            vfx.triggerEpicImpact(hitX, hitY, hitZ, atkFaceYaw, isHeavyCapture, attacker.type);
            burstVfx.triggerDefeatBurst(defPos.x, defPos.z, defender.side);
            if (useActionCam) {
              triggerImpactFlash(attacker.side);
              triggerSlowMo(isHeavyCapture ? 0.30 : 0.22);
              punchCameraFov(isHeavyCapture ? 7.5 : 4.8);
            }
            triggerHitStop(isHeavyCapture ? 0.095 : 0.075);
            addCameraShake(isHeavyCapture ? 0.80 : 0.54);
          }

          if (defenderHit) {
            postHitT += dt;
            if (postHitT > 0.42) {
              const sink = Math.min(1, (postHitT - 0.42) / 0.36);
              defRig.root.position.y = -sink * 1.45;
            }
          }

          const strikeDone = useActionCam
            ? (atkRig.isAttackComplete() && postHitT >= 0.72) || phaseT >= 1.85
            : (defenderHit && postHitT >= 0.38) || phaseT >= 1.05;

          if (strikeDone) {
            phase = "claim";
            phaseT = 0;
            activeDuelVfx = null;
            vfx.group.visible = false;
            activeRigGroup.remove(defRig.root);
            liveAnimatedRigs.delete(defRig);
            removeBoardPiece(defender);
            atkRig.play("move");
          }
          return false;
        }

        const p = Math.min(1, phaseT / claimDur);
        const e = smoothstep01(p);
        atkRig.root.position.set(
          THREE.MathUtils.lerp(strikePos.x, endPos.x, e),
          0,
          THREE.MathUtils.lerp(strikePos.z, endPos.z, e),
        );
        atkRig.root.rotation.y = lerpAngle(atkFaceYaw, finalYaw, e);

        if (useActionCam) {
          camera.position.lerp(savedCamPos, Math.min(1, dt * 5.2));
          duelLookTarget.lerp(savedCamTarget, Math.min(1, dt * 5.2));
          camera.lookAt(duelLookTarget);
        }

        if (p >= 1) {
          finalizeDuel(false);
          return true;
        }
        return false;
      },
      skip(silent = false) {
        finalizeDuel(silent);
      },
    };
    updateHud();
  };

  const scheduleAIMove = () => {
    if (aiTimer !== null) window.clearTimeout(aiTimer);
    aiThinking = true;
    updateHud();

    const delayMs = aiDifficulty === "easy" ? 340 : aiDifficulty === "medium" ? 400 : 460;
    aiTimer = window.setTimeout(() => {
      aiTimer = null;
      if (chess.isGameOver() || chess.turn() !== "b") {
        aiThinking = false;
        updateHud();
        return;
      }
      const chosen = chooseAIMove(chess.fen(), aiDifficulty);
      aiThinking = false;
      if (!chosen) {
        updateHud();
        return;
      }
      const executed = chess.move({
        from: chosen.from,
        to: chosen.to,
        promotion: chosen.promotion,
      });
      if (executed) {
        playMove(executed);
      } else {
        updateHud();
      }
    }, delayMs);
  };

  const tryPlayerSquareTap = (sq: Square) => {
    if ((hub && hub.getMode() !== "match") || activeAnim || aiThinking || chess.isGameOver()) return;

    // 1. If White piece is selected and it's White's turn, check legal move/capture first
    if (selectedSquare && chess.turn() === "w") {
      if (selectedSquare === sq) {
        selectedSquare = null;
        updateHud();
        return;
      }
      const legalFromSelected = chess.moves({ square: selectedSquare, verbose: true });
      const matching = legalFromSelected.filter((m) => m.to === sq);
      if (matching.length > 0) {
        if (matching.some((m) => m.promotion)) {
          if (promoDialog.open) return;
          pendingPromotion = { from: selectedSquare, to: sq };
          // Defer opening past the current pointerup -> synthetic click cycle on Android Chrome
          // so the tap on rank 8 never clicks through onto the Queen card.
          window.setTimeout(() => {
            if (!pendingPromotion || promoDialog.open) return;
            promoArmedAt = performance.now() + 220;
            sound.playPromoOpen();
            promoDialog.showModal();
          }, 45);
          return;
        }
        const executed = chess.move({ from: selectedSquare, to: sq });
        if (executed) {
          playMove(executed);
          return;
        }
      }
    }

    const piece = chess.get(sq);
    // 2. Tap friendly White piece -> select it
    if (piece && piece.color === "w" && chess.turn() === "w") {
      selectedSquare = sq;
      inspectedEnemySquare = null;
      sound.playSelect();
      updateHud();
      return;
    }

    // 3. Tap enemy Black piece -> toggle enemy movement & threat range inspection!
    if (piece && piece.color === "b") {
      selectedSquare = null;
      inspectedEnemySquare = inspectedEnemySquare === sq ? null : sq;
      if (inspectedEnemySquare) sound.playInspect();
      updateHud();
      return;
    }

    // 4. Tap empty non-legal square -> clear selection / inspection
    selectedSquare = null;
    inspectedEnemySquare = null;
    updateHud();
  };

  // Raycasting tap detection invoked by MobileBoardCamera only on clean single taps (<10px, non-multitouch)
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  const handleCanvasTap = (clientX: number, clientY: number) => {
    if (hub && hub.getMode() !== "match") return;
    const rect = canvas.getBoundingClientRect();
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNdc, camera);

    const tileHits = raycaster.intersectObjects(tileMeshes, false);
    const hitTileSq =
      tileHits.length > 0 ? (tileHits[0].object.userData.square as Square | undefined) : undefined;

    // Smart tap priority: when a White piece is already selected, prioritize tapping
    // a legal destination floor tile FIRST so standing warriors never block the tile behind them.
    if (
      hitTileSq &&
      selectedSquare &&
      !activeAnim &&
      !aiThinking &&
      chess.turn() === "w" &&
      !chess.isGameOver()
    ) {
      const legalFromSelected = chess.moves({ square: selectedSquare, verbose: true });
      if (legalFromSelected.some((m) => m.to === hitTileSq)) {
        tryPlayerSquareTap(hitTileSq);
        return;
      }
    }

    const hitMeshes: THREE.Object3D[] = [];
    for (const bp of piecesBySquare.values()) hitMeshes.push(bp.hitMesh);
    const pieceHits = raycaster.intersectObjects(hitMeshes, false);
    if (pieceHits.length > 0) {
      const sq = pieceHits[0].object.userData.square as Square | undefined;
      if (sq) {
        tryPlayerSquareTap(sq);
        return;
      }
    }

    if (hitTileSq) {
      tryPlayerSquareTap(hitTileSq);
    }
  };

  // Promotion dialog handlers (explicit buttons + 220ms ghost-click guard + Cancel Move)
  document.querySelectorAll<HTMLButtonElement>("[data-promo]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (performance.now() < promoArmedAt) return;
      const choice = btn.dataset.promo as PieceSymbol | undefined;
      const pending = pendingPromotion;
      pendingPromotion = null;
      if (promoDialog.open) promoDialog.close();
      if (!choice || !pending) return;
      const executed = chess.move({ from: pending.from, to: pending.to, promotion: choice });
      if (executed) {
        playMove(executed);
        showToast(`Promoted to ${PIECE_ROSTER.white[choice as PieceType].shortName}`);
      }
    });
  });

  btnCancelPromo.addEventListener("click", () => {
    if (performance.now() < promoArmedAt) return;
    pendingPromotion = null;
    if (promoDialog.open) promoDialog.close();
    showToast("Promotion canceled");
  });

  promoDialog.addEventListener("close", () => {
    // Guard against stale async close events firing after the player already reopened the picker
    if (!promoDialog.open) {
      pendingPromotion = null;
    }
  });

  const baseFov = camera.fov;
  let hitStopTimer = 0;
  let slowMoTimer = 0;
  let slowMoDuration = 0.28;
  let fovPunch = 0;
  let shakeTrauma = 0;
  let impactFlashTimer: number | null = null;

  const triggerHitStop = (sec: number) => {
    hitStopTimer = Math.max(hitStopTimer, sec);
  };
  const triggerSlowMo = (sec: number) => {
    slowMoDuration = sec;
    slowMoTimer = Math.max(slowMoTimer, sec);
  };
  const punchCameraFov = (deg: number) => {
    fovPunch = Math.max(fovPunch, deg);
  };
  const addCameraShake = (amount: number) => {
    shakeTrauma = Math.min(1, shakeTrauma + amount);
  };
  const triggerImpactFlash = (side: PieceSide) => {
    impactFlashEl.className = `impact-flash ${side}`;
    void impactFlashEl.offsetWidth;
    impactFlashEl.classList.add("flash");
    if (impactFlashTimer !== null) window.clearTimeout(impactFlashTimer);
    impactFlashTimer = window.setTimeout(() => {
      impactFlashEl.classList.remove("flash");
    }, 90);
  };

  // === Interactive Duel Showcase Sandbox (non-destructive to saved match & chess state) ===
  interface ShowcaseStaticPair {
    side: PieceSide;
    piece: PieceType;
    attackerRoot: THREE.Group;
    attackerStatic: THREE.Group;
    defenderRoot: THREE.Group;
    defenderStatic: THREE.Group;
  }
  let showcasePair: ShowcaseStaticPair | null = null;
  let showcaseStriking = false;

  const clearShowcaseModels = () => {
    while (showcaseGroup.children.length > 0) {
      showcaseGroup.remove(showcaseGroup.children[0]);
    }
    showcasePair = null;
  };

  const getShowcaseCameraPose = () => {
    const aspect = Math.max(0.42, camera.aspect || 0.65);
    const dist = aspect < 0.68 ? 10.8 : 8.6;
    return { tx: 0, tz: 0.1, yaw: 0.44, elev: 0.36, dist };
  };

  const stageShowcaseChampion = (side: PieceSide, piece: PieceType) => {
    if (activeAnim) {
      activeAnim.skip(true);
      activeAnim = null;
    }
    showcaseStriking = false;
    stopDuelVisuals();
    clearAnimatedRigs();
    clearShowcaseModels();

    const oppSide: PieceSide = side === "white" ? "black" : "white";
    const atkSpec = PIECE_ROSTER[side][piece];
    const defSpec = PIECE_ROSTER[oppSide][piece];

    const atkPos = new THREE.Vector3(-1.08, 0, 0.72);
    const defPos = new THREE.Vector3(1.08, 0, -0.72);
    const atkYaw = Math.atan2(defPos.x - atkPos.x, defPos.z - atkPos.z);
    const defYaw = Math.atan2(atkPos.x - defPos.x, atkPos.z - defPos.z);

    const attackerRoot = new THREE.Group();
    const attackerStatic = pool.spawnStaticBoardPiece({ ...atkSpec, baseOffsetY: getBaseTopY(piece) });
    attackerRoot.add(createPieceBase(side, piece), attackerStatic);
    attackerRoot.position.copy(atkPos);
    attackerRoot.rotation.y = atkYaw;

    const defenderRoot = new THREE.Group();
    const defenderStatic = pool.spawnStaticBoardPiece({ ...defSpec, baseOffsetY: getBaseTopY(piece) });
    defenderRoot.add(createPieceBase(oppSide, piece), defenderStatic);
    defenderRoot.position.copy(defPos);
    defenderRoot.rotation.y = defYaw;

    showcaseGroup.add(attackerRoot, defenderRoot);
    showcaseGroup.visible = true;
    showcasePair = { side, piece, attackerRoot, attackerStatic, defenderRoot, defenderStatic };

    boardCam.userHasMoved = false;
    boardCam.enabled = true;
    boardCam.lerpToPose(getShowcaseCameraPose());
    hub?.syncShowcaseState(side, piece, false);
  };

  const enterShowcaseSandbox = (side: PieceSide, piece: PieceType) => {
    if (aiTimer !== null) {
      window.clearTimeout(aiTimer);
      aiTimer = null;
    }
    aiThinking = false;
    if (activeAnim) {
      activeAnim.skip(true);
      activeAnim = null;
    }
    selectedSquare = null;
    inspectedEnemySquare = null;
    gameoverOverlay.classList.remove("active");
    pieceGroup.visible = false;
    clearBoardHighlights();
    stageShowcaseChampion(side, piece);
  };

  const triggerShowcaseStrike = (side: PieceSide, piece: PieceType) => {
    if (showcaseStriking || !showcasePair) return;
    showcaseStriking = true;
    hub?.syncShowcaseState(side, piece, true);

    const oppSide: PieceSide = side === "white" ? "black" : "white";
    const atkSpec = PIECE_ROSTER[side][piece];
    const defSpec = PIECE_ROSTER[oppSide][piece];
    const isHeavy = piece === "k" || piece === "q" || piece === "r";
    const atkVoice = getPieceVoiceArchetype(side, piece);
    const defVoice = getPieceVoiceArchetype(oppSide, piece);
    const stepWeight = getPieceStepWeight(piece);
    const isKnight = piece === "n";

    const startPos = new THREE.Vector3(-1.55, 0, 1.05);
    const defPos = new THREE.Vector3(1.08, 0, -0.72);
    const dirToDef = new THREE.Vector3().subVectors(defPos, startPos).normalize();
    const strikePos = new THREE.Vector3().copy(defPos).addScaledVector(dirToDef, -1.48);
    const atkFaceYaw = Math.atan2(defPos.x - strikePos.x, defPos.z - strikePos.z);
    const defFaceYaw = Math.atan2(strikePos.x - defPos.x, strikePos.z - defPos.z);

    showcasePair.attackerRoot.visible = false;
    showcasePair.defenderRoot.visible = false;

    const atkRig = pool.spawnAnimated({ ...atkSpec, baseOffsetY: getBaseTopY(piece) }, true, 0.5);
    atkRig.root.add(createPieceBase(side, piece));
    atkRig.root.position.copy(startPos);
    atkRig.root.rotation.y = atkFaceYaw;

    const defRig = pool.spawnAnimated({ ...defSpec, baseOffsetY: getBaseTopY(piece) }, true, 0.5);
    defRig.root.add(createPieceBase(oppSide, piece));
    defRig.root.position.copy(defPos);
    defRig.root.rotation.y = defFaceYaw;

    activeRigGroup.add(atkRig.root, defRig.root);
    liveAnimatedRigs.add(atkRig);
    liveAnimatedRigs.add(defRig);

    const savedPose = boardCam.savePose();
    const duelMid = new THREE.Vector3().addVectors(strikePos, defPos).multiplyScalar(0.5);
    const sidePerp = new THREE.Vector3(-dirToDef.z, 0, dirToDef.x);
    if (sidePerp.z < 0) sidePerp.negate();
    const portraitSideDist = camera.aspect < 0.65 ? 5.35 : 3.95;
    const duelCamPos = new THREE.Vector3()
      .copy(duelMid)
      .addScaledVector(sidePerp, portraitSideDist)
      .addScaledVector(dirToDef, -0.65);
    duelCamPos.y = camera.aspect < 0.65 ? 2.35 : 2.05;
    const duelCamTarget = new THREE.Vector3(duelMid.x, 1.05, duelMid.z);
    const duelLookTarget = boardCam.target.clone();

    boardCam.enabled = false;
    boardCam.cancelLerp();
    sound.setDuelIntensity(true);
    duelKicker.textContent = CLASS_STRIKE_TITLES[piece];
    duelCaption.textContent = `${atkSpec.symbol} ${atkSpec.shortName} unleashes ${atkSpec.signatureAttack}`;
    duelHud.classList.add("active");
    hub?.setDuelOverlayActive(true);

    const vfx = side === "white" ? vfxWhite : vfxBlack;
    const approachDur = 0.42;
    let phase: "approach" | "strike" = "approach";
    let phaseT = 0;
    let nextStepT = 0.08;
    let defenderHit = false;
    let postHitT = 0;
    atkRig.play("move");

    const finishShowcaseStrike = (silent = false) => {
      if (!silent && !defenderHit) {
        defenderHit = true;
        sound.playCaptureImpact(isHeavy);
        sound.playDefeatVoice(defVoice);
        vfx.triggerEpicImpact(defPos.x, 1.05, defPos.z, atkFaceYaw, isHeavy, piece);
        burstVfx.triggerDefeatBurst(defPos.x, defPos.z, oppSide);
      }
      showcaseStriking = false;
      activeAnim = null;
      stopDuelVisuals();
      clearAnimatedRigs();
      if (showcasePair && hub?.getMode() === "showcase") {
        showcasePair.attackerRoot.visible = true;
        showcasePair.defenderRoot.visible = true;
        boardCam.enabled = true;
        boardCam.lerpToPose(savedPose);
        hub.syncShowcaseState(showcasePair.side, showcasePair.piece, false);
      }
    };

    activeAnim = {
      update(dt) {
        phaseT += dt;
        if (phase === "approach") {
          const p = Math.min(1, phaseT / approachDur);
          const e = smoothstep01(p);
          if (phaseT >= nextStepT && p < 0.88) {
            sound.playFootstep(stepWeight);
            nextStepT += isKnight ? 9.0 : 0.2;
          }
          const arcY = isKnight ? Math.sin(p * Math.PI) * 1.05 : 0;
          atkRig.root.position.set(
            THREE.MathUtils.lerp(startPos.x, strikePos.x, e),
            arcY,
            THREE.MathUtils.lerp(startPos.z, strikePos.z, e),
          );
          camera.position.lerp(duelCamPos, Math.min(1, dt * 6.5));
          duelLookTarget.lerp(duelCamTarget, Math.min(1, dt * 7.2));
          camera.lookAt(duelLookTarget);

          if (p >= 1) {
            phase = "strike";
            phaseT = 0;
            atkRig.root.position.set(strikePos.x, 0, strikePos.z);
            atkRig.play("attack");
            sound.playSwing();
            sound.playAttackVoice(atkVoice);
            vfx.resetCombat();
            vfx.prepareStrike(piece, defPos.x, defPos.z, atkFaceYaw);
            vfx.group.visible = true;
            activeDuelVfx = {
              side,
              rig: atkRig,
              originX: defPos.x,
              originZ: defPos.z,
              impactTime: atkRig.attackImpactTime,
            };
          }
          return false;
        }

        camera.position.lerp(duelCamPos, Math.min(1, dt * 6.0));
        duelLookTarget.lerp(duelCamTarget, Math.min(1, dt * 6.5));
        camera.lookAt(duelLookTarget);

        const clipT = atkRig.getClipTime();
        if (!defenderHit && (clipT >= atkRig.attackImpactTime || phaseT >= 0.95)) {
          defenderHit = true;
          defRig.play("defeat");
          sound.playCaptureImpact(isHeavy);
          sound.playDefeatVoice(defVoice);
          const bladeLine = atkRig.getBladeWorldLine();
          const isGroundTargeted = piece === "b" || piece === "r";
          const hitX = isGroundTargeted ? defPos.x : (bladeLine.tip.x + defPos.x) * 0.5;
          const hitY = isGroundTargeted
            ? 1.05
            : Math.max(0.85, (bladeLine.base.y + bladeLine.tip.y) * 0.5);
          const hitZ = isGroundTargeted ? defPos.z : (bladeLine.tip.z + defPos.z) * 0.5;
          vfx.triggerEpicImpact(hitX, hitY, hitZ, atkFaceYaw, isHeavy, piece);
          burstVfx.triggerDefeatBurst(defPos.x, defPos.z, oppSide);
          triggerImpactFlash(side);
          triggerSlowMo(isHeavy ? 0.30 : 0.22);
          punchCameraFov(isHeavy ? 7.5 : 4.8);
          triggerHitStop(isHeavy ? 0.095 : 0.075);
          addCameraShake(isHeavy ? 0.80 : 0.54);
        }

        if (defenderHit) {
          postHitT += dt;
          if (postHitT > 0.44) {
            const sink = Math.min(1, (postHitT - 0.44) / 0.36);
            defRig.root.position.y = -sink * 1.45;
          }
        }

        if ((atkRig.isAttackComplete() && postHitT >= 0.78) || phaseT >= 1.95) {
          finishShowcaseStrike(false);
          return true;
        }
        return false;
      },
      skip(silent = false) {
        finishShowcaseStrike(silent);
      },
    };
  };

  const exitShowcaseSandbox = (returnTo: "title" | "match") => {
    if (activeAnim) {
      activeAnim.skip(true);
      activeAnim = null;
    }
    showcaseStriking = false;
    stopDuelVisuals();
    clearAnimatedRigs();
    clearShowcaseModels();
    showcaseGroup.visible = false;
    pieceGroup.visible = true;

    if (returnTo === "title") {
      boardCam.enabled = false;
      hub?.enterTitle({
        hasSave: hasSavedMatch() || chess.history().length > 0,
        moveNum: chess.moveNumber(),
        difficulty: aiDifficulty,
      });
      updateBoardHighlights();
    } else {
      hub?.enterMatch();
      boardCam.enabled = true;
      boardCam.userHasMoved = false;
      applyCameraPreset(camPreset, false);
      updateHud();
      if (!chess.isGameOver() && chess.turn() === "b") {
        scheduleAIMove();
      }
    }
  };

  const startNewGame = (nextDifficulty?: AIDifficulty) => {
    if (nextDifficulty) {
      aiDifficulty = nextDifficulty;
    }
    pendingPromotion = null;
    if (promoDialog.open) promoDialog.close();
    if (aiTimer !== null) {
      window.clearTimeout(aiTimer);
      aiTimer = null;
    }
    aiThinking = false;
    if (activeAnim) {
      activeAnim.skip(true);
      activeAnim = null;
    }
    showcaseStriking = false;
    clearShowcaseModels();
    showcaseGroup.visible = false;
    pieceGroup.visible = true;
    stopDuelVisuals();
    soulsBanner.classList.remove("show");
    impactFlashEl.classList.remove("flash");
    hitStopTimer = 0;
    slowMoTimer = 0;
    fovPunch = 0;
    shakeTrauma = 0;
    chess.reset();
    clearSavedMatch();
    resumedFromSave = false;
    selectedSquare = null;
    inspectedEnemySquare = null;
    lastMove = null;
    gameOverDismissed = false;
    boardCam.enabled = true;
    boardCam.userHasMoved = false;
    syncAllPiecesFromChess();
    applyCameraPreset(camPreset, false);
    updateHud();
    showToast(`New Match · ${formatDiffShort(aiDifficulty)} AI`);
  };

  document.getElementById("btnRematch")!.addEventListener("click", () => startNewGame());
  document.getElementById("btnInspectBoard")!.addEventListener("click", () => {
    gameOverDismissed = true;
    gameoverOverlay.classList.remove("active");
  });

  btnUndo.addEventListener("click", () => {
    if (activeAnim || chess.history().length === 0) return;
    if (aiTimer !== null) {
      window.clearTimeout(aiTimer);
      aiTimer = null;
    }
    aiThinking = false;
    gameOverDismissed = false;

    const undone1 = chess.undo();
    if (undone1 && undone1.color === "b" && chess.history().length > 0) {
      chess.undo();
    }
    selectedSquare = null;
    inspectedEnemySquare = null;
    const hist = chess.history({ verbose: true });
    if (hist.length > 0) {
      const prev = hist[hist.length - 1];
      lastMove = {
        from: prev.from,
        to: prev.to,
        san: prev.san,
        moveNum: Math.ceil(hist.length / 2),
        side: prev.color,
      };
    } else {
      lastMove = null;
    }
    persistMatch();
    syncAllPiecesFromChess();
    updateHud();
    showToast("Move undone");
  });

  const toggleDangerZone = (announce = true) => {
    sound.unlock();
    dangerZoneActive = !dangerZoneActive;
    if (dangerZoneActive) sound.playInspect();
    else sound.playSelect();
    updateBoardHighlights();
    if (announce) {
      const count = dangerZoneActive ? computeBlackAttackedSquares(chess).length : 0;
      showToast(dangerZoneActive ? `Danger Zone: ${count} sq` : "Danger Zone hidden");
    }
  };

  btnDangerZone.addEventListener("click", () => toggleDangerZone(true));

  btnCamCycle.addEventListener("click", () => {
    sound.unlock();
    sound.playSelect();
    const next: CamPreset = camPreset === "board" ? "hero" : camPreset === "hero" ? "top" : "board";
    boardCam.userHasMoved = false;
    applyCameraPreset(next, false);
  });

  // === Warrior Codex (<dialog>) with Voice Audition & Direct Showcase Jump ===
  let codexFilter: "all" | PieceSide = "all";

  const createSpeakerIconSvg = (): SVGSVGElement => {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const poly = document.createElementNS(ns, "polygon");
    poly.setAttribute("points", "11 5 6 9 2 9 2 15 6 15 11 19 11 5");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M15.54 8.46a5 5 0 0 1 0 7.07");
    svg.append(poly, path);
    return svg;
  };

  const renderCodex = () => {
    codexList.textContent = "";
    const sides: PieceSide[] =
      codexFilter === "all" ? ["white", "black"] : [codexFilter];
    let rendered = 0;

    for (const side of sides) {
      const sec = document.createElement("div");
      sec.className = side === "black" ? "codex-section-label black" : "codex-section-label";
      sec.textContent = side === "white" ? "Ashen Order · White" : "Abyssal Legion · Black";
      codexList.appendChild(sec);

      for (const pt of CODEX_ORDER) {
        const spec = PIECE_ROSTER[side][pt];
        rendered++;

        const entry = document.createElement("article");
        entry.className = side === "black" ? "codex-entry black" : "codex-entry";
        entry.dataset.codexPiece = `${side}_${pt}`;

        const top = document.createElement("div");
        top.className = "codex-entry-top";

        const glyph = document.createElement("span");
        glyph.className = "codex-emblem";
        glyph.setAttribute("aria-hidden", "true");
        glyph.textContent = spec.symbol;

        const ident = document.createElement("div");
        ident.className = "codex-ident";
        const nameEl = document.createElement("h2");
        nameEl.className = "codex-name";
        nameEl.textContent = spec.name;
        const roleEl = document.createElement("p");
        roleEl.className = "codex-role";
        const factionName = side === "white" ? "White" : "Black";
        roleEl.textContent = `${factionName} ${ROLE_TITLES[pt]}`;
        ident.append(nameEl, roleEl);

        const actions = document.createElement("div");
        actions.className = "codex-actions";

        const voiceBtn = document.createElement("button");
        voiceBtn.type = "button";
        voiceBtn.className = "codex-mini-btn";
        voiceBtn.setAttribute("aria-label", `Audition ${spec.shortName} voice`);
        voiceBtn.append(createSpeakerIconSvg(), document.createTextNode("Voice"));
        voiceBtn.addEventListener("click", () => {
          if (sound.isMuted()) {
            sound.updateSettings({ muted: false });
            syncSettingsUI();
          }
          sound.unlock();
          sound.playAttackVoice(getPieceVoiceArchetype(side, pt));
          voiceBtn.classList.add("playing");
          window.setTimeout(() => voiceBtn.classList.remove("playing"), 520);
        });

        const duelBtn = document.createElement("button");
        duelBtn.type = "button";
        duelBtn.className = "codex-mini-btn";
        duelBtn.setAttribute("aria-label", `Preview ${spec.shortName} in Duel Showcase`);
        duelBtn.textContent = "Duel";
        duelBtn.addEventListener("click", () => {
          sound.unlock();
          sound.playSelect();
          if (codexDialog.open) codexDialog.close();
          hub?.enterShowcase(side, pt);
        });

        actions.append(voiceBtn, duelBtn);
        top.append(glyph, ident, actions);

        const meta = document.createElement("div");
        meta.className = "codex-meta";

        const weaponSpan = document.createElement("span");
        const wBold = document.createElement("b");
        wBold.textContent = "Weapon:";
        weaponSpan.append(wBold, document.createTextNode(` ${spec.weaponLabel}`));

        const atkSpan = document.createElement("span");
        const aBold = document.createElement("b");
        aBold.textContent = "Strike:";
        atkSpan.append(aBold, document.createTextNode(` ${spec.signatureAttack}`));

        meta.append(weaponSpan, atkSpan);

        const lore = document.createElement("p");
        lore.className = "codex-lore";
        lore.textContent = spec.lore;

        entry.append(top, meta, lore);
        codexList.appendChild(entry);
      }
    }

    codexCount.textContent =
      codexFilter === "all"
        ? `${rendered} Champions`
        : codexFilter === "white"
          ? `${rendered} Ashen Order`
          : `${rendered} Abyssal Legion`;
  };

  renderCodex();

  document.querySelectorAll<HTMLButtonElement>("[data-codex-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const f = btn.dataset.codexFilter as "all" | PieceSide;
      codexFilter = f;
      document.querySelectorAll<HTMLButtonElement>("[data-codex-filter]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      renderCodex();
      codexList.scrollTop = 0;
    });
  });

  btnCloseCodex.addEventListener("click", () => {
    codexDialog.close();
  });

  const CAM_MODE_LABELS: Record<ActionCamMode, { btn: string; hint: string; toast: string }> = {
    all: {
      btn: "Cam · All",
      hint: "Every capture",
      toast: "Action-Cam: All captures",
    },
    major: {
      btn: "Cam · Major",
      hint: "Non-pawn & mate captures",
      toast: "Action-Cam: Major pieces & mates",
    },
    off: {
      btn: "Fast Mode",
      hint: "No close-up camera",
      toast: "Fast captures enabled",
    },
  };

  const syncSettingsUI = () => {
    const s = sound.getSettings();

    btnMuteAll.setAttribute("aria-pressed", String(s.muted));
    btnMuteAll.textContent = s.muted ? "Unmute" : "Mute All";

    const mPct = Math.round(s.musicVol * 100);
    const sPct = Math.round(s.sfxVol * 100);
    const aPct = Math.round(s.ambienceVol * 100);
    rangeMusic.value = String(mPct);
    valMusic.textContent = `${mPct}%`;
    rangeSfx.value = String(sPct);
    valSfx.textContent = `${sPct}%`;
    rangeAmbience.value = String(aPct);
    valAmbience.textContent = aPct === 0 ? "OFF" : `${aPct}%`;

    btnHaptics.setAttribute("aria-pressed", String(s.haptics));
    btnHaptics.textContent = s.haptics ? "ON" : "OFF";

    const meta = CAM_MODE_LABELS[actionCamMode];
    btnActionCam.setAttribute("aria-pressed", String(actionCamMode !== "off"));
    actionCamTxt.textContent = meta.btn;
    camModeHint.textContent = meta.hint;
    document.querySelectorAll<HTMLButtonElement>("[data-cam-mode]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.camMode === actionCamMode));
    });

    graphicsTierHint.textContent = graphicsSwitching
      ? "Switching board models…"
      : graphicsTier === "high"
        ? "Sculpted PBR (~2.9 MB)"
        : "Fast Vertex LOD (~1.3 MB)";
    document.querySelectorAll<HTMLButtonElement>("[data-graphics-tier]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.graphicsTier === graphicsTier));
      b.disabled = graphicsSwitching;
    });
  };

  const setGraphicsTier = async (tier: GraphicsTier, announce = true) => {
    if (tier === graphicsTier || graphicsSwitching) return;
    graphicsSwitching = true;
    syncSettingsUI();
    try {
      await pool.ensureTierLoaded(boardConfigs, tier);
      graphicsTier = tier;
      pool.setGraphicsTier(tier);
      try {
        window.localStorage.setItem(GRAPHICS_TIER_STORAGE_KEY, tier);
      } catch {
        // Ignore storage errors
      }
      if (!activeAnim) {
        syncAllPiecesFromChess();
        if (hub?.getMode() === "showcase" && showcasePair) {
          stageShowcaseChampion(showcasePair.side, showcasePair.piece);
        }
      }
      if (announce) {
        showToast(tier === "high" ? "High PBR Models Active" : "Low Fast Models Active");
      }
    } catch (err) {
      console.error("[SoulsChess3D] Failed switching graphics tier", err);
      showToast("Could not switch model tier");
    } finally {
      graphicsSwitching = false;
      syncSettingsUI();
    }
  };

  const setActionCamMode = (mode: ActionCamMode, announce = true) => {
    actionCamMode = mode;
    try {
      window.localStorage.setItem(CAM_MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage errors
    }
    syncSettingsUI();
    updateHud();
    if (announce) showToast(CAM_MODE_LABELS[mode].toast);
  };

  btnActionCam.addEventListener("click", () => {
    const next: ActionCamMode =
      actionCamMode === "all" ? "major" : actionCamMode === "major" ? "off" : "all";
    setActionCamMode(next, true);
  });

  btnSkipDuel.addEventListener("click", () => {
    activeAnim?.skip();
  });

  syncSettingsUI();

  btnMuteAll.addEventListener("click", () => {
    const muted = sound.toggleMute();
    syncSettingsUI();
    showToast(muted ? "All audio & haptics muted" : "Audio & haptics enabled");
  });

  rangeMusic.addEventListener("input", () => {
    const vol = Number(rangeMusic.value) / 100;
    sound.updateSettings({ musicVol: vol, muted: false });
    syncSettingsUI();
  });

  rangeSfx.addEventListener("input", () => {
    const vol = Number(rangeSfx.value) / 100;
    sound.updateSettings({ sfxVol: vol, muted: false });
    syncSettingsUI();
  });

  rangeAmbience.addEventListener("input", () => {
    const vol = Number(rangeAmbience.value) / 100;
    sound.updateSettings({ ambienceVol: vol, muted: false });
    syncSettingsUI();
  });

  btnHaptics.addEventListener("click", () => {
    const cur = sound.getSettings().haptics;
    sound.updateSettings({ haptics: !cur });
    syncSettingsUI();
    if (!cur) sound.playSelect();
  });

  document.querySelectorAll<HTMLButtonElement>("[data-graphics-tier]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sound.unlock();
      sound.playSelect();
      void setGraphicsTier(btn.dataset.graphicsTier as GraphicsTier, true);
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-cam-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      setActionCamMode(btn.dataset.camMode as ActionCamMode, false);
    });
  });

  btnTestAudio.addEventListener("click", () => {
    if (sound.isMuted()) {
      sound.updateSettings({ muted: false });
      syncSettingsUI();
    }
    sound.playPreviewClash();
  });

  document.querySelectorAll<HTMLButtonElement>("[data-audition-cue]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (sound.isMuted()) {
        sound.updateSettings({ muted: false });
        syncSettingsUI();
      }
      sound.unlock();
      const cue = btn.dataset.auditionCue;
      if (cue === "check") sound.playCheck();
      else if (cue === "promote") sound.playPromote();
      else if (cue === "victory") sound.playGameOver(true);
      else if (cue === "defeat") sound.playGameOver(false);
    });
  });

  btnCloseSettings.addEventListener("click", () => {
    settingsDialog.close();
  });

  // === GameHub Controller (Title Menu, Match Edge HUD, Pause, New Match, Duel Showcase) ===
  hub = createGameHub({
    onUnlockAudio: () => sound.unlock(),
    onSelectSound: () => sound.playSelect(),
    onContinueMatch: () => {
      persistMatch();
      boardCam.enabled = true;
      boardCam.userHasMoved = false;
      applyCameraPreset(camPreset, false);
      updateHud();
      showToast("Match Resumed");
      if (!chess.isGameOver() && chess.turn() === "b") {
        scheduleAIMove();
      }
    },
    onStartNewMatch: (difficulty) => {
      startNewGame(difficulty);
    },
    onEnterShowcase: (side, piece) => {
      enterShowcaseSandbox(side, piece);
    },
    onExitShowcase: (returnTo) => {
      exitShowcaseSandbox(returnTo);
    },
    onSelectShowcaseChampion: (side, piece) => {
      stageShowcaseChampion(side, piece);
    },
    onTriggerShowcaseStrike: (side, piece) => {
      triggerShowcaseStrike(side, piece);
    },
    onAuditionShowcaseVoice: (side, piece) => {
      if (sound.isMuted()) {
        sound.updateSettings({ muted: false });
        syncSettingsUI();
      }
      sound.playAttackVoice(getPieceVoiceArchetype(side, piece));
    },
    onOpenCodex: () => {
      if (!codexDialog.open) codexDialog.showModal();
    },
    onOpenSettings: () => {
      syncSettingsUI();
      if (!settingsDialog.open) settingsDialog.showModal();
    },
    onReturnToTitle: () => {
      if (aiTimer !== null) {
        window.clearTimeout(aiTimer);
        aiTimer = null;
      }
      aiThinking = false;
      if (activeAnim) {
        activeAnim.skip(true);
        activeAnim = null;
      }
      selectedSquare = null;
      inspectedEnemySquare = null;
      gameoverOverlay.classList.remove("active");
      boardCam.enabled = false;
      hub?.enterTitle({
        hasSave: hasSavedMatch() || chess.history().length > 0,
        moveNum: chess.moveNumber(),
        difficulty: aiDifficulty,
      });
      updateBoardHighlights();
    },
  });

  let vpW = 1;
  let vpH = 1;

  const resize = () => {
    const r = stageEl.getBoundingClientRect();
    const nw = Math.max(1, Math.floor(r.width));
    const nh = Math.max(1, Math.floor(r.height));
    if (nw === vpW && nh === vpH) return;
    vpW = nw;
    vpH = nh;
    renderer.setSize(nw, nh, false);
    camera.aspect = nw / nh;
    camera.updateProjectionMatrix();
    if (hub?.getMode() === "match" && !activeAnim && !boardCam.userHasMoved) {
      applyCameraPreset(camPreset, true);
    }
  };
  resize();
  let resizeObserver: ResizeObserver | null = null;
  if ("ResizeObserver" in window) {
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(stageEl);
  }
  window.addEventListener("resize", resize);

  // Spawn all 32 static posed board pieces immediately and start background Hero preloading
  syncAllPiecesFromChess();
  applyCameraPreset("board", true);
  updateHud();
  loaderEl.style.display = "none";
  pool.preloadHeroesInBackground(boardConfigs);

  // Enter Title Hub with slowly orbiting live cathedral camera unless ?fen= debug param is passed
  let titleOrbitAngle = 0.42;
  const titleLookTarget = new THREE.Vector3(0, 0.55, 0.2);

  const updateTitleOrbitCamera = (dt: number) => {
    titleOrbitAngle += dt * 0.11;
    const aspect = Math.max(0.42, camera.aspect || 0.65);
    const orbitDist = aspect < 0.65 ? 24.5 : 19.5;
    const elev = 0.46;
    const cosE = Math.cos(elev);
    camera.position.set(
      Math.sin(titleOrbitAngle) * cosE * orbitDist,
      Math.sin(elev) * orbitDist,
      Math.cos(titleOrbitAngle) * cosE * orbitDist,
    );
    camera.lookAt(titleLookTarget);
  };

  if (!initialFen) {
    boardCam.enabled = false;
    hub.enterTitle({
      hasSave: resumedFromSave,
      moveNum: chess.moveNumber(),
      difficulty: aiDifficulty,
    });
    updateTitleOrbitCamera(0);
  } else {
    hub.enterMatch();
    boardCam.enabled = true;
    updateHud();
  }

  let rafId = 0;
  let disposed = false;

  const disposeAll = () => {
    if (disposed) return;
    disposed = true;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (aiTimer !== null) window.clearTimeout(aiTimer);
    if (bannerTimer !== null) window.clearTimeout(bannerTimer);
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    if (impactFlashTimer !== null) window.clearTimeout(impactFlashTimer);
    resizeObserver?.disconnect();
    window.removeEventListener("resize", resize);
    hub?.dispose();
    clearShowcaseModels();
    clearAnimatedRigs();
    boardCam.dispose();
    arena.dispose();
    vfxWhite.dispose();
    vfxBlack.dispose();
    burstVfx.dispose();
    pool.dispose();
    hitGeo.dispose();
    hitMat.dispose();
    stage.dispose();
  };
  window.addEventListener("pagehide", disposeAll, { once: true });

  // Debug & perf telemetry hook
  (window as unknown as Record<string, unknown>).__soulsChess = {
    chess,
    tapSquare: tryPlayerSquareTap,
    tapCanvasClient: handleCanvasTap,
    getSelectedSquare: () => selectedSquare,
    getInspectedEnemySquare: () => inspectedEnemySquare,
    getDangerZone: () => ({
      active: dangerZoneActive,
      squares: dangerZoneActive ? computeBlackAttackedSquares(chess) : [],
    }),
    toggleDangerZone: () => toggleDangerZone(true),
    openCodex: () => codexDialog.showModal(),
    closeCodex: () => codexDialog.close(),
    openPause: () => hub?.openPause(),
    closePause: () => hub?.closePause(),
    getHubMode: () => hub?.getMode() ?? "match",
    isTitleVisible: () => hub?.getMode() === "title",
    enterShowcase: (side: PieceSide = "white", piece: PieceType = "q") => hub?.enterShowcase(side, piece),
    triggerShowcaseStrike: () => {
      const sel = hub?.getShowcaseSelection();
      if (sel) triggerShowcaseStrike(sel.side, sel.piece);
    },
    exitShowcase: () => {
      if (hub) exitShowcaseSandbox(hub.getReturnMode());
    },
    hasSavedMatch,
    getSavedMatch: loadSavedMatch,
    projectSquareToClient: (sq: Square, yOffset = 0) => {
      const world = squareToWorld(sq);
      world.y = yOffset;
      world.project(camera);
      const rect = canvas.getBoundingClientRect();
      return {
        x: rect.left + (world.x * 0.5 + 0.5) * rect.width,
        y: rect.top + (-world.y * 0.5 + 0.5) * rect.height,
      };
    },
    skipDuel: () => activeAnim?.skip(),
    getPieceCount: () => piecesBySquare.size,
    getCameraState: () => boardCam.getState(),
    panTargetForTest: (x: number, z: number) => boardCam.panTargetForTest(x, z),
    sound,
    getJuiceState: () => ({ hitStopTimer, slowMoTimer, fovPunch, shakeTrauma }),
    getRenderInfo: () => ({
      triangles: renderer.info.render.triangles,
      calls: renderer.info.render.calls,
      activeRigs: liveAnimatedRigs.size,
      pixelRatio: renderer.getPixelRatio(),
    }),
    getGraphicsTier: () => graphicsTier,
    setGraphicsTier: (tier: GraphicsTier) => setGraphicsTier(tier, false),
    applyCameraPreset: (preset: CamPreset, instant = true) => applyCameraPreset(preset, instant),
    getArenaInfo: () => arena.getInfo(),
    tileSize: TILE_SIZE,
    dispose: disposeAll,
  };

  let lastNow = performance.now();
  let elapsedSec = 0;

  const tick = (now: number) => {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;
    elapsedSec += dt;

    if (hub?.getMode() === "title" && !activeAnim) {
      updateTitleOrbitCamera(dt);
    } else if (boardCam.enabled) {
      boardCam.update(dt);
    }

    // Brief Souls impact freeze-frame (hit-stop) followed by dramatic action-movie slow-mo ramp
    const frozenByHitStop = hitStopTimer > 0;
    if (frozenByHitStop) {
      hitStopTimer = Math.max(0, hitStopTimer - dt);
    } else {
      let animDt = dt;
      if (slowMoTimer > 0) {
        slowMoTimer = Math.max(0, slowMoTimer - dt);
        const frac = 1 - slowMoTimer / Math.max(0.01, slowMoDuration);
        const timeScale = 0.24 + 0.76 * (frac * frac);
        animDt = dt * timeScale;
      }

      if (activeAnim) {
        activeAnim.update(animDt, elapsedSec);
      }

      // ONLY animate the 1-2 active marching/dueling rigs (ZERO bone updates on resting board pieces!)
      for (const rig of liveAnimatedRigs) {
        rig.update(animDt);
      }
    }

    // Zero-skinning idle breathing sway + selected warrior ready-lift across resting static pieces
    const liftLerp = Math.min(1, dt * 11.0);
    if (pieceGroup.visible) {
      for (const bp of piecesBySquare.values()) {
        if (!bp.root.visible) continue;
        bp.staticModel.scale.y = 1 + Math.sin(elapsedSec * 2.15 + bp.phase) * 0.013;
        bp.staticModel.rotation.z = Math.sin(elapsedSec * 1.35 + bp.phase) * 0.010;
        const targetY =
          selectedSquare === bp.square && !activeAnim
            ? 0.17 + Math.sin(elapsedSec * 4.6) * 0.035
            : 0;
        if (Math.abs(bp.root.position.y - targetY) > 0.0005) {
          bp.root.position.y += (targetY - bp.root.position.y) * liftLerp;
        }
      }
    } else if (showcasePair && showcasePair.attackerRoot.visible) {
      showcasePair.attackerStatic.scale.y = 1 + Math.sin(elapsedSec * 2.2) * 0.014;
      showcasePair.defenderStatic.scale.y = 1 + Math.sin(elapsedSec * 2.2 + 1.9) * 0.014;
    }

    // Cinematic camera FOV punch-in springback on strike impact
    if (fovPunch > 0.02 || Math.abs(camera.fov - baseFov) > 0.02) {
      const targetFov = baseFov - fovPunch;
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 18.0);
      fovPunch *= Math.pow(0.84, dt * 60);
      if (fovPunch < 0.02) fovPunch = 0;
      if (Math.abs(camera.fov - baseFov) < 0.02 && fovPunch === 0) camera.fov = baseFov;
      camera.updateProjectionMatrix();
    }

    if (activeDuelVfx) {
      const vfx = activeDuelVfx.side === "white" ? vfxWhite : vfxBlack;
      const line = activeDuelVfx.rig.getBladeWorldLine();
      const vfxDt = slowMoTimer > 0 ? dt * 0.65 : dt;
      vfx.update(
        elapsedSec,
        vfxDt,
        activeDuelVfx.rig.currentAnim,
        activeDuelVfx.rig.getClipTime(),
        line.base,
        line.tip,
        activeDuelVfx.originX,
        activeDuelVfx.originZ,
        activeDuelVfx.impactTime,
        camera.quaternion,
      );
    }

    arena.update(elapsedSec, dt, Math.max(320, vpH * renderer.getPixelRatio()));
    burstVfx.update(dt);
    updateEffects(elapsedSec);

    // Trauma-damped camera shake applied purely around render so camera target/position never drift
    if (shakeTrauma > 0.002) {
      const inCloseDuel = duelHud.classList.contains("active");
      const mag = shakeTrauma * shakeTrauma * (inCloseDuel ? 0.24 : 0.34);
      const sx = Math.sin(elapsedSec * 67.0) * mag;
      const sy = Math.cos(elapsedSec * 83.0) * mag * 0.72;
      const sz = Math.sin(elapsedSec * 53.0 + 1.4) * mag;
      camera.position.x += sx;
      camera.position.y += sy;
      camera.position.z += sz;
      renderer.render(scene, camera);
      camera.position.x -= sx;
      camera.position.y -= sy;
      camera.position.z -= sz;
      shakeTrauma = Math.max(0, shakeTrauma - dt * 2.4);
    } else {
      shakeTrauma = 0;
      renderer.render(scene, camera);
    }
  };

  rafId = requestAnimationFrame(tick);
}

boot().catch(showErr);
