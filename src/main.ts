import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Chess, type Move, type PieceSymbol, type Square } from "chess.js";
import { createBoardStage, squareToWorld, TILE_SIZE } from "./scene/BoardStage";
import { createRigPool, type LoadedKing } from "./scene/CharacterRig";
import { createCombatVFX } from "./scene/CombatVFX";
import { PIECE_ROSTER, type PieceSide, type PieceSpec, type PieceType } from "./scene/PieceRoster";
import { chooseAIMove, type AIDifficulty } from "./game/ChessAI";

type CamPreset = "board" | "hero" | "top";

interface BoardPiece {
  side: PieceSide;
  type: PieceType;
  spec: PieceSpec;
  rig: LoadedKing;
  hitMesh: THREE.Mesh;
  square: Square;
  idleGroup: number;
  active: boolean;
}

interface ActiveAnim {
  update: (dt: number, elapsedSec: number) => boolean; // returns true when finished
  skip: () => void;
}

const PIECE_VALUES: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const STARTING_COUNTS: Record<PieceSide, Record<PieceType, number>> = {
  white: { k: 1, q: 1, r: 2, b: 2, n: 2, p: 8 },
  black: { k: 1, q: 1, r: 2, b: 2, n: 2, p: 8 },
};
const CAPTURE_ORDER: PieceType[] = ["q", "r", "b", "n", "p"];

const qs = new URLSearchParams(location.search);
const initialFen = qs.get("fen");

// DOM elements
const stageEl = document.getElementById("stage")!;
const canvas = document.getElementById("glCanvas") as HTMLCanvasElement;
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
const camStatePill = document.getElementById("camStatePill")!;
const lastMovePill = document.getElementById("lastMovePill")!;
const stageTopHud = document.getElementById("stageTopHud")!;
const stageBottomHud = document.getElementById("stageBottomHud")!;

const duelHud = document.getElementById("duelHud")!;
const duelKicker = document.getElementById("duelKicker")!;
const duelCaption = document.getElementById("duelCaption")!;
const btnSkipDuel = document.getElementById("btnSkipDuel") as HTMLButtonElement;

const gameoverOverlay = document.getElementById("gameoverOverlay")!;
const gameoverTitle = document.getElementById("gameoverTitle")!;
const gameoverSub = document.getElementById("gameoverSub")!;

const btnActionCam = document.getElementById("btnActionCam") as HTMLButtonElement;
const actionCamTxt = document.getElementById("actionCamTxt")!;
const btnUndo = document.getElementById("btnUndo") as HTMLButtonElement;
const btnNewGame = document.getElementById("btnNewGame") as HTMLButtonElement;

const promoDialog = document.getElementById("promoDialog") as HTMLDialogElement;
const newGameDialog = document.getElementById("newGameDialog") as HTMLDialogElement;
const toastEl = document.getElementById("toast")!;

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
  // OpenGame characters face +Z in model space: White advances toward -Z, Black toward +Z
  return side === "white" ? Math.PI : 0;
}

async function boot() {
  const stage = createBoardStage(canvas);
  const { renderer, scene, camera, tileMeshes, setHighlights, updateEffects, createPieceBase } = stage;

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 8.0;
  controls.maxDistance = 52.0;
  controls.maxPolarAngle = Math.PI * 0.455;
  controls.minPolarAngle = 0.14;

  // Shared GPU-pooled hit collider geometry for intuitive piece tapping on narrow touchscreens
  const hitGeo = new THREE.CylinderGeometry(0.45, 0.50, 1.55, 8);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });

  // Combat VFX (1 sunlit ember pool + 1 abyssal blue pool, activated during capture duels)
  const vfxWhite = createCombatVFX("white");
  const vfxBlack = createCombatVFX("black");
  vfxWhite.group.visible = false;
  vfxBlack.group.visible = false;
  scene.add(vfxWhite.group, vfxBlack.group);

  // Preload all 12 unique characters + 10 unique weapons + 11 animations ONCE
  const pool = createRigPool();
  const allSpecs: PieceSpec[] = [
    ...Object.values(PIECE_ROSTER.white),
    ...Object.values(PIECE_ROSTER.black),
  ];

  await pool.preload(allSpecs, (loaded, total, label) => {
    const pct = Math.max(6, Math.round((loaded / Math.max(1, total)) * 100));
    loaderText.textContent = `${label} (${loaded}/${total})`;
    loaderFill.style.width = `${pct}%`;
  });

  // Chess state
  const chess = new Chess();
  if (initialFen) {
    try {
      chess.load(initialFen);
    } catch {
      console.warn("Invalid ?fen param ignored");
    }
  }

  let aiDifficulty: AIDifficulty = "medium";
  let actionCamEnabled = true;
  let camPreset: CamPreset = "board";
  let selectedSquare: Square | null = null;
  let lastMove: { from: Square; to: Square; san: string; moveNum: number; side: "w" | "b" } | null = null;
  let pendingPromotion: { from: Square; to: Square } | null = null;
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

  const pieceGroup = new THREE.Group();
  scene.add(pieceGroup);

  const piecesBySquare = new Map<Square, BoardPiece>();
  const extraAnimatedPieces = new Set<BoardPiece>(); // defeated pieces playing death anim
  let spawnCounter = 0;

  // Exact trig-based camera framing so all 8 files (A-H) + outer border fit cleanly on 360px portrait phones
  const getCamTargetPose = (preset: CamPreset): { pos: THREE.Vector3; target: THREE.Vector3 } => {
    const aspect = Math.max(0.42, camera.aspect || 0.65);
    const vHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    const hHalf = vHalf * aspect;
    // Account for perspective widening on the near White rank (z = +5.8m)
    const halfBoardWithMargin = 7.7;

    if (preset === "top") {
      const dist = Math.max(21.0, halfBoardWithMargin / hHalf + 1.2);
      return {
        pos: new THREE.Vector3(0, dist, 2.2),
        target: new THREE.Vector3(0, 0, 0),
      };
    }
    if (preset === "hero") {
      const baseDist = Math.max(18.5, (halfBoardWithMargin * 1.06) / hHalf + 2.8);
      return {
        pos: new THREE.Vector3(baseDist * 0.42, baseDist * 0.48, baseDist * 0.77),
        target: new THREE.Vector3(0, 0.25, 0.3),
      };
    }
    // "board" default: dramatic elevated 3/4 view fitting all 8 files A-H cleanly
    const dist = Math.max(20.0, halfBoardWithMargin / hHalf + 3.4);
    return {
      pos: new THREE.Vector3(0, dist * 0.68, dist * 0.73),
      target: new THREE.Vector3(0, 0, 0.45),
    };
  };

  let camLerpTarget: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;

  const applyCameraPreset = (preset: CamPreset, instant = false) => {
    camPreset = preset;
    document.querySelectorAll<HTMLButtonElement>("[data-cam]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.cam === preset));
    });
    const pose = getCamTargetPose(preset);
    if (instant) {
      camLerpTarget = null;
      camera.position.copy(pose.pos);
      controls.target.copy(pose.target);
      controls.update();
    } else {
      camLerpTarget = pose;
    }
  };

  const createBoardPiece = (side: PieceSide, type: PieceType, sq: Square): BoardPiece => {
    const spec = PIECE_ROSTER[side][type];
    const idlePhase = ((spawnCounter * 0.37) % 2.1) + 0.15;
    const rig = pool.spawn({ ...spec, baseOffsetY: 0.04 }, idlePhase);
    const baseDisc = createPieceBase(side);
    rig.root.add(baseDisc);

    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    hitMesh.position.y = 0.85;
    hitMesh.userData.square = sq;
    rig.root.add(hitMesh);

    const pos = squareToWorld(sq);
    rig.root.position.set(pos.x, 0, pos.z);
    rig.root.rotation.y = defaultFacing(side);
    pieceGroup.add(rig.root);

    const bp: BoardPiece = {
      side,
      type,
      spec,
      rig,
      hitMesh,
      square: sq,
      idleGroup: spawnCounter % 3,
      active: false,
    };
    spawnCounter++;
    return bp;
  };

  const removeBoardPiece = (bp: BoardPiece) => {
    pieceGroup.remove(bp.rig.root);
    extraAnimatedPieces.delete(bp);
  };

  const syncAllPiecesFromChess = () => {
    // Clear existing pieces cleanly
    for (const bp of piecesBySquare.values()) removeBoardPiece(bp);
    piecesBySquare.clear();
    for (const bp of Array.from(extraAnimatedPieces)) removeBoardPiece(bp);
    extraAnimatedPieces.clear();

    const files = "abcdefgh";
    const board = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = board[r][c];
        if (!cell) continue;
        const sq = `${files[c]}${8 - r}` as Square;
        const side: PieceSide = cell.color === "w" ? "white" : "black";
        const type = cell.type as PieceType;
        piecesBySquare.set(sq, createBoardPiece(side, type, sq));
      }
    }
  };

  const findKingSquare = (color: "w" | "b"): Square | null => {
    const files = "abcdefgh";
    const board = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = board[r][c];
        if (cell && cell.type === "k" && cell.color === color) {
          return `${files[c]}${8 - r}` as Square;
        }
      }
    }
    return null;
  };

  const updateBoardHighlights = () => {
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
    const checkSquare = chess.inCheck() ? findKingSquare(chess.turn()) : null;
    setHighlights({
      selected: selectedSquare,
      legalQuiet,
      legalCapture,
      lastFrom: lastMove?.from ?? null,
      lastTo: lastMove?.to ?? null,
      checkSquare,
    });
  };

  const updateHud = () => {
    const fullMove = chess.moveNumber();
    const isGameOver = chess.isGameOver();
    const inCheck = chess.inCheck();

    // Turn bar & status orb
    turnOrb.className = "turn-orb";
    if (isGameOver && !activeAnim) {
      if (chess.isCheckmate()) {
        const whiteWon = chess.turn() === "b";
        turnOrb.classList.add(whiteWon ? "white" : "black");
        turnTitle.textContent = whiteWon ? "Checkmate · White Wins" : "Checkmate · Black Wins";
        turnSub.textContent = `Move ${fullMove} · Match Complete`;
      } else {
        turnTitle.textContent = "Draw · Stalemate";
        turnSub.textContent = `Move ${fullMove} · Match Complete`;
      }
    } else if (activeAnim && lastMove) {
      const movingWhite = lastMove.side === "w";
      turnOrb.classList.add(movingWhite ? "white" : "black");
      turnTitle.textContent = movingWhite ? "Ashen Order · Advancing" : "Abyssal Legion · Advancing";
      turnSub.textContent = `Move ${lastMove.moveNum} · ${lastMove.san}`;
    } else if (aiThinking || chess.turn() === "b") {
      turnOrb.classList.add(inCheck ? "check" : "black");
      const diffName = aiDifficulty === "easy" ? "Easy" : aiDifficulty === "medium" ? "Medium" : "Hard";
      turnTitle.textContent = inCheck ? `Check! · AI (${diffName})` : `AI Thinking · ${diffName}`;
      turnSub.textContent = `Move ${fullMove} · Abyssal Legion`;
    } else {
      if (inCheck) turnOrb.classList.add("check");
      turnTitle.textContent = inCheck ? "Check! · Your Turn" : "Your Turn · White";
      turnSub.textContent = `Move ${fullMove} · Ashen Order`;
    }

    // Selected piece pill
    if (selectedSquare) {
      const bp = piecesBySquare.get(selectedSquare);
      if (bp) {
        pieceDot.className = "pill-dot" + (bp.side === "black" ? " abyss" : "");
        const role = bp.spec.roleLabel.replace(/ [AB]$/, "");
        selectedLabel.textContent = `${selectedSquare} · ${bp.spec.shortName} (${role})`;
      } else {
        pieceDot.className = "pill-dot";
        selectedLabel.textContent = "Tap a White warrior to move";
      }
    } else if (inCheck && !isGameOver) {
      pieceDot.className = "pill-dot" + (chess.turn() === "b" ? " abyss" : "");
      selectedLabel.textContent = chess.turn() === "w" ? "Defend your King!" : "Black King in Check!";
    } else {
      pieceDot.className = "pill-dot";
      selectedLabel.textContent = chess.turn() === "w" ? "Tap a White warrior to move" : "Abyssal Legion advancing…";
    }

    camStatePill.textContent = actionCamEnabled ? "Action-Cam: ON" : "Fast Mode";
    lastMovePill.textContent = lastMove
      ? `Last: ${lastMove.moveNum}${lastMove.side === "w" ? "." : "…"} ${lastMove.san}`
      : "Opening Position";

    // Compute captured pieces & material advantage cleanly from live board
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

    // Game Over overlay
    if (isGameOver && !gameOverDismissed && !activeAnim) {
      gameoverOverlay.classList.add("active");
      if (chess.isCheckmate()) {
        const whiteWon = chess.turn() === "b";
        gameoverTitle.textContent = whiteWon ? "Victory Achieved" : "You Died";
        gameoverSub.textContent = whiteWon
          ? "Checkmate — The Ashen Order claims the throne."
          : "Checkmate — The Abyssal Legion prevails.";
      } else if (chess.isStalemate()) {
        gameoverTitle.textContent = "Stalemate";
        gameoverSub.textContent = "No legal moves remain. Drawn match.";
      } else {
        gameoverTitle.textContent = "Match Drawn";
        gameoverSub.textContent = "Draw by repetition, material, or 50-move rule.";
      }
    } else {
      gameoverOverlay.classList.remove("active");
    }

    updateBoardHighlights();
  };

  const stopDuelVisuals = () => {
    activeDuelVfx = null;
    vfxWhite.group.visible = false;
    vfxBlack.group.visible = false;
    vfxWhite.resetCombat();
    vfxBlack.resetCombat();
    duelHud.classList.remove("active");
    stageTopHud.style.display = "flex";
    stageBottomHud.style.display = "flex";
    controls.enabled = true;
  };

  /**
   * Execute a validated chess.js Move and animate the 3D march or Action-Cam capture duel.
   */
  const playMove = (move: Move) => {
    const attacker = piecesBySquare.get(move.from);
    if (!attacker) {
      syncAllPiecesFromChess();
      updateHud();
      return;
    }

    // Determine captured square (handles en passant where victim sits behind move.to)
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

    // Handle castling partner rook
    let castleRook: { bp: BoardPiece; from: Square; to: Square; startPos: THREE.Vector3; endPos: THREE.Vector3 } | null = null;
    if (move.flags.includes("k") || move.flags.includes("q")) {
      const rank = move.color === "w" ? "1" : "8";
      const rFrom = (move.flags.includes("k") ? `h${rank}` : `a${rank}`) as Square;
      const rTo = (move.flags.includes("k") ? `f${rank}` : `d${rank}`) as Square;
      const rBp = piecesBySquare.get(rFrom);
      if (rBp) {
        castleRook = {
          bp: rBp,
          from: rFrom,
          to: rTo,
          startPos: squareToWorld(rFrom),
          endPos: squareToWorld(rTo),
        };
      }
    }

    // Update logical map ownership immediately (defender kept alive in extraAnimatedPieces until death finishes)
    piecesBySquare.delete(move.from);
    if (captureSq && defender) {
      piecesBySquare.delete(captureSq);
      extraAnimatedPieces.add(defender);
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
    attacker.active = true;
    if (castleRook) castleRook.bp.active = true;
    if (defender) defender.active = true;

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

    const finishMoveCommon = () => {
      stopDuelVisuals();
      if (defender) {
        removeBoardPiece(defender);
      }

      // Apply pawn promotion swap if needed
      let finalPiece = attacker;
      if (move.promotion) {
        const promoType = move.promotion as PieceType;
        removeBoardPiece(attacker);
        const promoted = createBoardPiece(attacker.side, promoType, move.to);
        piecesBySquare.set(move.to, promoted);
        finalPiece = promoted;
      }

      finalPiece.rig.root.position.set(endPos.x, 0, endPos.z);
      finalPiece.rig.root.rotation.y = finalYaw;
      finalPiece.rig.play("idle");
      finalPiece.active = false;

      if (castleRook) {
        castleRook.bp.rig.root.position.set(castleRook.endPos.x, 0, castleRook.endPos.z);
        castleRook.bp.rig.root.rotation.y = defaultFacing(castleRook.bp.side);
        castleRook.bp.rig.play("idle");
        castleRook.bp.active = false;
      }

      activeAnim = null;
      updateHud();

      if (!chess.isGameOver() && chess.turn() === "b") {
        scheduleAIMove();
      }
    };

    // === CASE 1: QUIET MOVE OR CASTLING ===
    if (!defender) {
      const dur = Math.max(0.42, Math.min(0.88, 0.30 + dist * 0.085));
      let elapsed = 0;
      const startYaw = attacker.rig.root.rotation.y;
      attacker.rig.play("move");
      if (castleRook) castleRook.bp.rig.play("move");

      activeAnim = {
        update(dt) {
          elapsed += dt;
          const p = Math.min(1, elapsed / dur);
          const e = smoothstep01(p);
          const arcY = isKnight ? Math.sin(p * Math.PI) * 1.15 : 0;
          attacker.rig.root.position.set(
            THREE.MathUtils.lerp(startPos.x, endPos.x, e),
            arcY,
            THREE.MathUtils.lerp(startPos.z, endPos.z, e),
          );
          attacker.rig.root.rotation.y = p < 0.82
            ? lerpAngle(startYaw, moveYaw, Math.min(1, p * 5.0))
            : lerpAngle(moveYaw, finalYaw, (p - 0.82) / 0.18);

          if (castleRook) {
            const ry = Math.atan2(
              castleRook.endPos.x - castleRook.startPos.x,
              castleRook.endPos.z - castleRook.startPos.z,
            );
            castleRook.bp.rig.root.position.set(
              THREE.MathUtils.lerp(castleRook.startPos.x, castleRook.endPos.x, e),
              0,
              THREE.MathUtils.lerp(castleRook.startPos.z, castleRook.endPos.z, e),
            );
            castleRook.bp.rig.root.rotation.y = p < 0.82
              ? ry
              : lerpAngle(ry, defaultFacing(castleRook.bp.side), (p - 0.82) / 0.18);
          }

          if (p >= 1) {
            finishMoveCommon();
            return true;
          }
          return false;
        },
        skip() {
          finishMoveCommon();
        },
      };
      updateHud();
      return;
    }

    // === CASE 2: CAPTURE MOVE (Action-Cam Duel OR Fast Mode) ===
    const dirToDef = new THREE.Vector3().subVectors(endPos, startPos);
    const totalDist = Math.max(0.01, dirToDef.length());
    dirToDef.divideScalar(totalDist);
    const strikeDist = Math.min(1.52, totalDist * 0.72);
    const strikePos = new THREE.Vector3().copy(endPos).addScaledVector(dirToDef, -strikeDist);

    const defPos = squareToWorld(captureSq!);
    const atkFaceYaw = Math.atan2(defPos.x - strikePos.x, defPos.z - strikePos.z);
    const defFaceYaw = Math.atan2(strikePos.x - defPos.x, strikePos.z - defPos.z);
    const defStartYaw = defender.rig.root.rotation.y;

    const savedCamPos = camera.position.clone();
    const savedCamTarget = controls.target.clone();

    // Compute dramatic side-3/4 Action-Cam framing centered on the duel
    const duelMid = new THREE.Vector3().addVectors(strikePos, defPos).multiplyScalar(0.5);
    const sidePerp = new THREE.Vector3(-dirToDef.z, 0, dirToDef.x);
    if (sidePerp.z < 0) sidePerp.negate(); // prefer camera on viewer side of board
    const duelCamPos = new THREE.Vector3()
      .copy(duelMid)
      .addScaledVector(sidePerp, 3.85)
      .addScaledVector(dirToDef, -1.05);
    duelCamPos.y = 2.05;
    const duelCamTarget = new THREE.Vector3(duelMid.x, 1.05, duelMid.z);

    if (actionCamEnabled) {
      controls.enabled = false;
      camLerpTarget = null;
      duelKicker.textContent = move.color === "w" ? "Ashen Order Cleave" : "Abyssal Legion Strike";
      duelCaption.textContent = `${attacker.spec.shortName} strikes ${defender.spec.shortName}`;
      duelHud.classList.add("active");
      stageTopHud.style.display = "none";
      stageBottomHud.style.display = "none";
    }

    const approachDur = actionCamEnabled
      ? Math.max(0.32, Math.min(0.68, totalDist * 0.08))
      : Math.max(0.24, Math.min(0.42, totalDist * 0.055));
    const claimDur = actionCamEnabled ? 0.34 : 0.22;

    let phase: "approach" | "strike" | "claim" = "approach";
    let phaseT = 0;
    let defenderHit = false;
    let postHitT = 0;
    const startYaw = attacker.rig.root.rotation.y;
    attacker.rig.play("move");

    const vfx = attacker.side === "white" ? vfxWhite : vfxBlack;

    const finalizeDuel = () => {
      if (actionCamEnabled) {
        camLerpTarget = { pos: savedCamPos, target: savedCamTarget };
      }
      finishMoveCommon();
    };

    activeAnim = {
      update(dt) {
        phaseT += dt;

        if (phase === "approach") {
          const p = Math.min(1, phaseT / approachDur);
          const e = smoothstep01(p);
          const arcY = isKnight ? Math.sin(p * Math.PI) * 1.1 : 0;
          attacker.rig.root.position.set(
            THREE.MathUtils.lerp(startPos.x, strikePos.x, e),
            arcY,
            THREE.MathUtils.lerp(startPos.z, strikePos.z, e),
          );
          attacker.rig.root.rotation.y = lerpAngle(startYaw, atkFaceYaw, Math.min(1, p * 3.5));
          defender.rig.root.rotation.y = lerpAngle(defStartYaw, defFaceYaw, e);

          if (actionCamEnabled) {
            camera.position.lerp(duelCamPos, Math.min(1, dt * 6.5));
            controls.target.lerp(duelCamTarget, Math.min(1, dt * 7.5));
            camera.lookAt(controls.target);
          }

          if (p >= 1) {
            phase = "strike";
            phaseT = 0;
            attacker.rig.root.position.set(strikePos.x, 0, strikePos.z);
            attacker.rig.root.rotation.y = atkFaceYaw;
            defender.rig.root.rotation.y = defFaceYaw;
            attacker.rig.play("attack");

            vfx.resetCombat();
            vfx.group.visible = true;
            activeDuelVfx = {
              side: attacker.side,
              rig: attacker.rig,
              originX: defPos.x,
              originZ: defPos.z,
              impactTime: attacker.rig.attackImpactTime,
            };
          }
          return false;
        }

        if (phase === "strike") {
          if (actionCamEnabled) {
            // Subtle cinematic push-in during the cleave
            camera.position.lerp(duelCamPos, Math.min(1, dt * 6.0));
            controls.target.lerp(duelCamTarget, Math.min(1, dt * 6.5));
            camera.lookAt(controls.target);
          }

          const clipT = attacker.rig.getClipTime();
          if (!defenderHit && (clipT >= attacker.rig.attackImpactTime || phaseT >= 0.55)) {
            defenderHit = true;
            defender.rig.play("defeat");
          }

          if (defenderHit) {
            postHitT += dt;
            // After defender starts collapsing, gently sink them into the stone
            if (postHitT > 0.42) {
              const sink = Math.min(1, (postHitT - 0.42) / 0.36);
              defender.rig.root.position.y = -sink * 1.45;
            }
          }

          const strikeDone = actionCamEnabled
            ? (attacker.rig.isAttackComplete() && postHitT >= 0.62) || phaseT >= 1.55
            : (defenderHit && postHitT >= 0.36) || phaseT >= 0.85;

          if (strikeDone) {
            phase = "claim";
            phaseT = 0;
            activeDuelVfx = null;
            vfx.group.visible = false;
            removeBoardPiece(defender);
            attacker.rig.play("move");
          }
          return false;
        }

        // phase === "claim": attacker steps onto the captured tile & camera glides back
        const p = Math.min(1, phaseT / claimDur);
        const e = smoothstep01(p);
        attacker.rig.root.position.set(
          THREE.MathUtils.lerp(strikePos.x, endPos.x, e),
          0,
          THREE.MathUtils.lerp(strikePos.z, endPos.z, e),
        );
        attacker.rig.root.rotation.y = lerpAngle(atkFaceYaw, finalYaw, e);

        if (actionCamEnabled) {
          camera.position.lerp(savedCamPos, Math.min(1, dt * 5.2));
          controls.target.lerp(savedCamTarget, Math.min(1, dt * 5.2));
          camera.lookAt(controls.target);
        }

        if (p >= 1) {
          finalizeDuel();
          return true;
        }
        return false;
      },
      skip() {
        finalizeDuel();
      },
    };
    updateHud();
  };

  const scheduleAIMove = () => {
    if (aiTimer !== null) window.clearTimeout(aiTimer);
    aiThinking = true;
    updateHud();

    const delayMs = aiDifficulty === "easy" ? 360 : aiDifficulty === "medium" ? 420 : 480;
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
    if (activeAnim || aiThinking || chess.isGameOver() || chess.turn() !== "w") return;

    if (selectedSquare) {
      if (selectedSquare === sq) {
        selectedSquare = null;
        updateHud();
        return;
      }
      const legalFromSelected = chess.moves({ square: selectedSquare, verbose: true });
      const matching = legalFromSelected.filter((m) => m.to === sq);
      if (matching.length > 0) {
        // Check if this is a pawn promotion
        if (matching.some((m) => m.promotion)) {
          pendingPromotion = { from: selectedSquare, to: sq };
          promoDialog.showModal();
          return;
        }
        const executed = chess.move({ from: selectedSquare, to: sq });
        if (executed) {
          playMove(executed);
          return;
        }
      }
    }

    // Select a friendly White piece if present on tapped square
    const piece = chess.get(sq);
    if (piece && piece.color === "w") {
      selectedSquare = sq;
    } else {
      selectedSquare = null;
    }
    updateHud();
  };

  // Raycasting tap detection with drag/orbit disambiguation for Android touchscreens
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let downX = 0;
  let downY = 0;
  let downTime = 0;
  let pointerMoved = false;

  canvas.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary) return;
    downX = e.clientX;
    downY = e.clientY;
    downTime = performance.now();
    pointerMoved = false;
    camLerpTarget = null; // User took manual orbit control
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!e.isPrimary) return;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 10) {
      pointerMoved = true;
    }
  });

  canvas.addEventListener("pointerup", (e) => {
    if (!e.isPrimary) return;
    if (pointerMoved || performance.now() - downTime > 480) return;

    const rect = canvas.getBoundingClientRect();
    pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNdc, camera);

    // Check piece hit-cylinders first so tapping tall warriors selects their exact square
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

    const tileHits = raycaster.intersectObjects(tileMeshes, false);
    if (tileHits.length > 0) {
      const sq = tileHits[0].object.userData.square as Square | undefined;
      if (sq) tryPlayerSquareTap(sq);
    }
  });

  // Promotion dialog handler (resets returnValue per Modern Web Guidance)
  promoDialog.addEventListener("close", () => {
    const choice = promoDialog.returnValue as PieceSymbol | "";
    promoDialog.returnValue = "";
    if (choice && pendingPromotion) {
      const { from, to } = pendingPromotion;
      pendingPromotion = null;
      const executed = chess.move({ from, to, promotion: choice });
      if (executed) {
        playMove(executed);
        showToast(`Promoted to ${PIECE_ROSTER.white[choice as PieceType].shortName}`);
      }
    } else {
      pendingPromotion = null;
    }
  });

  // New Game reset
  const startNewGame = () => {
    if (aiTimer !== null) {
      window.clearTimeout(aiTimer);
      aiTimer = null;
    }
    aiThinking = false;
    if (activeAnim) {
      activeAnim.skip();
      activeAnim = null;
    }
    stopDuelVisuals();
    chess.reset();
    selectedSquare = null;
    lastMove = null;
    gameOverDismissed = false;
    syncAllPiecesFromChess();
    applyCameraPreset(camPreset, false);
    updateHud();
    showToast("New match started");
  };

  btnNewGame.addEventListener("click", () => {
    if (chess.history().length === 0) {
      startNewGame();
    } else {
      newGameDialog.showModal();
    }
  });

  newGameDialog.addEventListener("close", () => {
    const choice = newGameDialog.returnValue;
    newGameDialog.returnValue = "";
    if (choice === "confirm") startNewGame();
  });

  document.getElementById("btnRematch")!.addEventListener("click", startNewGame);
  document.getElementById("btnInspectBoard")!.addEventListener("click", () => {
    gameOverDismissed = true;
    gameoverOverlay.classList.remove("active");
  });

  // Undo (pops back to player's turn cleanly)
  btnUndo.addEventListener("click", () => {
    if (activeAnim || chess.history().length === 0) return;
    if (aiTimer !== null) {
      window.clearTimeout(aiTimer);
      aiTimer = null;
    }
    aiThinking = false;
    gameOverDismissed = false;

    const undone1 = chess.undo();
    // If it was player's turn (so Black just moved), also undo White's move so it's White's turn again
    if (undone1 && undone1.color === "b" && chess.history().length > 0) {
      chess.undo();
    }
    selectedSquare = null;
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
    syncAllPiecesFromChess();
    updateHud();
    showToast("Move undone");
  });

  // Action-Cam toggle
  btnActionCam.addEventListener("click", () => {
    actionCamEnabled = !actionCamEnabled;
    btnActionCam.setAttribute("aria-pressed", String(actionCamEnabled));
    actionCamTxt.textContent = actionCamEnabled ? "Action-Cam" : "Fast Mode";
    updateHud();
    showToast(actionCamEnabled ? "Action-Cam duels enabled" : "Fast captures enabled");
  });

  btnSkipDuel.addEventListener("click", () => {
    activeAnim?.skip();
  });

  // AI difficulty selector
  document.querySelectorAll<HTMLButtonElement>(".ai-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const level = btn.dataset.ai as AIDifficulty;
      aiDifficulty = level;
      document.querySelectorAll<HTMLButtonElement>(".ai-btn").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      const labels: Record<AIDifficulty, string> = {
        easy: "Easy AI (Casual)",
        medium: "Medium AI (Tactical)",
        hard: "Hard AI (Ruthless)",
      };
      showToast(labels[level]);
      updateHud();
    });
  });

  // Camera presets
  document.querySelectorAll<HTMLButtonElement>("[data-cam]").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyCameraPreset(btn.dataset.cam as CamPreset, false);
    });
  });

  // Safe responsive sizing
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
  };
  resize();
  if ("ResizeObserver" in window) {
    new ResizeObserver(resize).observe(stageEl);
  }
  window.addEventListener("resize", resize);

  // Spawn all 32 pieces and frame the board
  syncAllPiecesFromChess();
  applyCameraPreset("board", true);
  updateHud();
  loaderEl.style.display = "none";

  // Expose lightweight debug hook for automated smoke verification
  (window as unknown as Record<string, unknown>).__soulsChess = {
    chess,
    tapSquare: tryPlayerSquareTap,
    skipDuel: () => activeAnim?.skip(),
    getPieceCount: () => piecesBySquare.size,
    getSquareWorld: (sq: Square) => squareToWorld(sq),
    tileSize: TILE_SIZE,
  };

  // Main render loop with mobile-friendly staggered idle updates
  let lastNow = performance.now();
  let elapsedSec = 0;
  let frameIdx = 0;

  const tick = (now: number) => {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;
    elapsedSec += dt;
    frameIdx++;

    // Smooth camera preset transitions
    if (camLerpTarget && !activeAnim) {
      camera.position.lerp(camLerpTarget.pos, Math.min(1, dt * 6.0));
      controls.target.lerp(camLerpTarget.target, Math.min(1, dt * 6.0));
      if (camera.position.distanceTo(camLerpTarget.pos) < 0.04) {
        camera.position.copy(camLerpTarget.pos);
        controls.target.copy(camLerpTarget.target);
        camLerpTarget = null;
      }
    }

    if (controls.enabled) {
      controls.update();
    }

    // Active move / duel choreography
    if (activeAnim) {
      activeAnim.update(dt, elapsedSec);
    }

    // Update 3D piece rigs: 60Hz for active/selected pieces, staggered 20Hz for resting pieces
    const activeGroup = frameIdx % 3;
    for (const bp of piecesBySquare.values()) {
      const highPriority = bp.active || bp.square === selectedSquare;
      if (highPriority) {
        bp.rig.update(dt);
      } else if (bp.idleGroup === activeGroup) {
        bp.rig.update(dt * 3);
      }
    }
    for (const bp of extraAnimatedPieces) {
      bp.rig.update(dt);
    }

    // Update live blade-synced Combat VFX during Action-Cam duels
    if (activeDuelVfx) {
      const vfx = activeDuelVfx.side === "white" ? vfxWhite : vfxBlack;
      const line = activeDuelVfx.rig.getBladeWorldLine();
      vfx.update(
        elapsedSec,
        dt,
        activeDuelVfx.rig.currentAnim,
        activeDuelVfx.rig.getClipTime(),
        line.base,
        line.tip,
        activeDuelVfx.originX,
        activeDuelVfx.originZ,
        activeDuelVfx.impactTime,
      );
    }

    updateEffects(elapsedSec);
    renderer.render(scene, camera);
  };

  requestAnimationFrame(tick);
}

boot().catch(showErr);
