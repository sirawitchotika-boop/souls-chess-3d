import * as THREE from "three";
import type { Square } from "chess.js";
import type { PieceSide, PieceType } from "./PieceRoster";

export const TILE_SIZE = 1.66;
const FILES = "abcdefgh";

export interface BoardHighlightState {
  selected: Square | null;
  legalQuiet: Square[];
  legalCapture: Square[];
  lastFrom: Square | null;
  lastTo: Square | null;
  checkSquare: Square | null;
  enemySelected: Square | null;
  enemyReach: Square[];
  enemyThreat: Square[];
  dangerSquares: Square[];
}

export interface BoardStage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  tileMeshes: THREE.Mesh[];
  setHighlights: (state: BoardHighlightState) => void;
  updateEffects: (elapsedSec: number) => void;
  createPieceBase: (side: PieceSide, piece: PieceType) => THREE.Group;
  getBaseTopY: (piece: PieceType) => number;
  dispose: () => void;
}

const PIECE_SYMBOL: Record<PieceSide, Record<PieceType, string>> = {
  white: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  black: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" },
};

export function squareToWorld(sq: Square, out = new THREE.Vector3()): THREE.Vector3 {
  const file = sq.charCodeAt(0) - 97; // a=0..h=7
  const rank = parseInt(sq[1], 10) - 1; // 1=0..8=7
  return out.set((file - 3.5) * TILE_SIZE, 0, (3.5 - rank) * TILE_SIZE);
}

export function getBaseTopY(piece: PieceType): number {
  switch (piece) {
    case "k": return 0.11;
    case "q": return 0.095;
    case "r": return 0.085;
    case "b":
    case "n": return 0.06;
    case "p": return 0.04;
  }
}

export function createStudioPMREM(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b0a10);

  const addPanel = (color: number, intensity: number, pos: [number, number, number], size: [number, number]) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  };

  addPanel(0xffad58, 5.4, [-6, 5, 5], [6, 5]);
  addPanel(0x78b8ff, 4.8, [6, 6, -6], [6, 5]);
  addPanel(0xebf2ff, 2.6, [0, 9, 2], [9, 5]);
  addPanel(0xffd7ad, 1.8, [2, 3, 7], [6, 3]);
  addPanel(0x3a261a, 0.8, [0, -5, 0], [10, 10]);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface ProceduralPbrMaps {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
}

/**
 * Generates battle-scarred 512px procedural stone chess tile PBR maps (albedo + bump + roughness):
 * - Weathered mottling & ash dust patches
 * - Jagged fracture cracks with bright chipped bevel rims
 * - Chipped stone edges & recessed dark grout border with faint gothic moss in seams
 * - Strong light-vs-dark chess readability preserved at every camera elevation
 */
function createBattleScarredStoneMaps(isLight: boolean, seed: number): ProceduralPbrMaps {
  const S = 512;
  const rnd = mulberry32(seed);

  const albedoCanvas = document.createElement("canvas");
  albedoCanvas.width = S;
  albedoCanvas.height = S;
  const actx = albedoCanvas.getContext("2d")!;

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = S;
  bumpCanvas.height = S;
  const bctx = bumpCanvas.getContext("2d")!;

  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = S;
  roughCanvas.height = S;
  const rctx = roughCanvas.getContext("2d")!;

  // Base stone tone (strong chess contrast: warm weathered limestone vs deep obsidian-slate)
  actx.fillStyle = isLight ? "#6b6052" : "#212531";
  actx.fillRect(0, 0, S, S);
  bctx.fillStyle = "#888888";
  bctx.fillRect(0, 0, S, S);
  rctx.fillStyle = isLight ? "#c6c6c6" : "#b8b8b8";
  rctx.fillRect(0, 0, S, S);

  // Stone grain mottling, mineral veins & worn ash dust
  for (let i = 0; i < 360; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 10 + rnd() * 48;
    const bright = rnd() > 0.48;

    const ag = actx.createRadialGradient(x, y, 0, x, y, r);
    if (isLight) {
      ag.addColorStop(0, bright ? "rgba(232, 218, 194, 0.085)" : "rgba(24, 18, 14, 0.11)");
    } else {
      ag.addColorStop(0, bright ? "rgba(130, 145, 175, 0.068)" : "rgba(5, 6, 11, 0.16)");
    }
    ag.addColorStop(1, "rgba(0, 0, 0, 0)");
    actx.fillStyle = ag;
    actx.fillRect(x - r, y - r, r * 2, r * 2);

    const bg = bctx.createRadialGradient(x, y, 0, x, y, r * 0.85);
    bg.addColorStop(0, bright ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.09)");
    bg.addColorStop(1, "rgba(0,0,0,0)");
    bctx.fillStyle = bg;
    bctx.fillRect(x - r, y - r, r * 2, r * 2);

    const rg = rctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, bright ? "rgba(255,255,255,0.08)" : "rgba(70,70,70,0.08)");
    rg.addColorStop(1, "rgba(0,0,0,0)");
    rctx.fillStyle = rg;
    rctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Fine stone pitting speckles
  for (let i = 0; i < 650; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const sz = 1 + rnd() * 2.6;
    const dark = rnd() > 0.35;
    actx.fillStyle = dark ? "rgba(8, 7, 10, 0.18)" : "rgba(235, 224, 206, 0.10)";
    actx.fillRect(x, y, sz, sz);
    bctx.fillStyle = dark ? "rgba(35, 35, 35, 0.25)" : "rgba(215, 215, 215, 0.18)";
    bctx.fillRect(x, y, sz, sz);
  }

  // Subtle ash dust drifting near edges & corners
  for (let i = 0; i < 24; i++) {
    const onEdge = rnd() > 0.35;
    const x = onEdge ? (rnd() > 0.5 ? rnd() * 88 : S - rnd() * 88) : rnd() * S;
    const y = onEdge ? rnd() * S : (rnd() > 0.5 ? rnd() * 88 : S - rnd() * 88);
    const r = 24 + rnd() * 44;
    const g = actx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, isLight ? "rgba(182, 174, 162, 0.13)" : "rgba(116, 122, 134, 0.11)");
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    actx.fillStyle = g;
    actx.fillRect(x - r, y - r, r * 2, r * 2);

    const rg = rctx.createRadialGradient(x, y, 2, x, y, r);
    rg.addColorStop(0, "rgba(245, 245, 245, 0.26)");
    rg.addColorStop(1, "rgba(0, 0, 0, 0)");
    rctx.fillStyle = rg;
    rctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Recessed outer grout seam + faint cathedral moss nestled in dark grout
  actx.strokeStyle = isLight ? "rgba(26, 21, 16, 0.85)" : "rgba(7, 8, 13, 0.92)";
  actx.lineWidth = 14;
  actx.strokeRect(7, 7, S - 14, S - 14);

  bctx.strokeStyle = "#1a1a1a";
  bctx.lineWidth = 16;
  bctx.strokeRect(8, 8, S - 16, S - 16);

  rctx.strokeStyle = "#f2f2f2";
  rctx.lineWidth = 18;
  rctx.strokeRect(9, 9, S - 18, S - 18);

  // Subtle muted moss wisps strictly inside the outer grout seam
  for (let m = 0; m < 16; m++) {
    const side = Math.floor(rnd() * 4);
    const t = 22 + rnd() * (S - 44);
    const mx = side === 0 ? t : side === 1 ? S - 10 - rnd() * 14 : side === 2 ? t : 10 + rnd() * 14;
    const my = side === 0 ? 10 + rnd() * 14 : side === 1 ? t : side === 2 ? S - 10 - rnd() * 14 : t;
    const mr = 8 + rnd() * 16;
    const mg = actx.createRadialGradient(mx, my, 1, mx, my, mr);
    mg.addColorStop(0, isLight ? "rgba(56, 72, 46, 0.34)" : "rgba(42, 62, 48, 0.32)");
    mg.addColorStop(1, "rgba(42, 58, 40, 0)");
    actx.fillStyle = mg;
    actx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
  }

  // Carved inner bevel inset framing the tile
  actx.strokeStyle = isLight ? "rgba(218, 200, 172, 0.24)" : "rgba(110, 128, 160, 0.16)";
  actx.lineWidth = 2.4;
  actx.strokeRect(24, 24, S - 48, S - 48);
  bctx.strokeStyle = "#b8b8b8";
  bctx.lineWidth = 3;
  bctx.strokeRect(24, 24, S - 48, S - 48);

  actx.strokeStyle = isLight ? "rgba(28, 22, 16, 0.44)" : "rgba(8, 10, 15, 0.62)";
  actx.lineWidth = 2.0;
  actx.strokeRect(32, 32, S - 64, S - 64);
  bctx.strokeStyle = "#484848";
  bctx.lineWidth = 2.4;
  bctx.strokeRect(32, 32, S - 64, S - 64);

  // Chipped edge notches along stone perimeter
  for (let ch = 0; ch < 9; ch++) {
    const edge = Math.floor(rnd() * 4);
    const pos = 44 + rnd() * (S - 88);
    const cx = edge === 0 ? pos : edge === 1 ? S - 16 : edge === 2 ? pos : 16;
    const cy = edge === 0 ? 16 : edge === 1 ? pos : edge === 2 ? S - 16 : pos;
    const rad = 5 + rnd() * 11;
    actx.fillStyle = isLight ? "rgba(32, 26, 20, 0.56)" : "rgba(8, 9, 14, 0.72)";
    actx.beginPath();
    actx.moveTo(cx - rad, cy - rad * 0.5);
    actx.lineTo(cx + rad * 0.6, cy - rad);
    actx.lineTo(cx + rad, cy + rad * 0.5);
    actx.lineTo(cx - rad * 0.4, cy + rad * 0.8);
    actx.closePath();
    actx.fill();

    bctx.fillStyle = "#2c2c2c";
    bctx.beginPath();
    bctx.arc(cx, cy, rad * 0.85, 0, Math.PI * 2);
    bctx.fill();
  }

  // Jagged battle-scarred fracture cracks (dark fissure + bright chipped micro-edge + deep bump channel)
  for (let c = 0; c < 9; c++) {
    let x = 36 + rnd() * (S - 72);
    let y = 36 + rnd() * (S - 72);
    const pts: Array<[number, number]> = [[x, y]];
    const segs = 4 + Math.floor(rnd() * 4);
    let ang = rnd() * Math.PI * 2;
    for (let s = 0; s < segs; s++) {
      ang += (rnd() - 0.5) * 1.15;
      const len = 18 + rnd() * 42;
      x = Math.max(14, Math.min(S - 14, x + Math.cos(ang) * len));
      y = Math.max(14, Math.min(S - 14, y + Math.sin(ang) * len));
      pts.push([x, y]);
    }
    const w = 1.2 + rnd() * 1.9;

    // Bright chipped highlight edge
    actx.beginPath();
    actx.strokeStyle = isLight ? "rgba(232, 218, 192, 0.24)" : "rgba(130, 146, 178, 0.16)";
    actx.lineWidth = w + 1.0;
    actx.moveTo(pts[0][0] + 1.5, pts[0][1] + 1.5);
    for (let i = 1; i < pts.length; i++) actx.lineTo(pts[i][0] + 1.5, pts[i][1] + 1.5);
    actx.stroke();

    // Dark fissure core
    actx.beginPath();
    actx.strokeStyle = isLight ? "rgba(22, 17, 13, 0.68)" : "rgba(6, 7, 12, 0.84)";
    actx.lineWidth = w;
    actx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) actx.lineTo(pts[i][0], pts[i][1]);
    actx.stroke();

    // Deep bump groove & high roughness along crack
    bctx.beginPath();
    bctx.strokeStyle = "#141414";
    bctx.lineWidth = w + 1.4;
    bctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) bctx.lineTo(pts[i][0], pts[i][1]);
    bctx.stroke();

    rctx.beginPath();
    rctx.strokeStyle = "#f4f4f4";
    rctx.lineWidth = w + 2.4;
    rctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) rctx.lineTo(pts[i][0], pts[i][1]);
    rctx.stroke();
  }

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = 4;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.anisotropy = 4;

  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.anisotropy = 4;

  return { albedo, bump, roughness };
}

/**
 * Generates a 512x128 tarnished engraved runic bronze strip texture set for the board border frame.
 */
function createRunicBronzeMaps(): ProceduralPbrMaps {
  const W = 512;
  const H = 128;
  const rnd = mulberry32(7717);

  const aCanvas = document.createElement("canvas");
  aCanvas.width = W;
  aCanvas.height = H;
  const actx = aCanvas.getContext("2d")!;

  const bCanvas = document.createElement("canvas");
  bCanvas.width = W;
  bCanvas.height = H;
  const bctx = bCanvas.getContext("2d")!;

  const rCanvas = document.createElement("canvas");
  rCanvas.width = W;
  rCanvas.height = H;
  const rctx = rCanvas.getContext("2d")!;

  // Aged tarnished bronze base
  const grad = actx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#684d2c");
  grad.addColorStop(0.22, "#9a7644");
  grad.addColorStop(0.5, "#836238");
  grad.addColorStop(0.78, "#9b7846");
  grad.addColorStop(1, "#5c4326");
  actx.fillStyle = grad;
  actx.fillRect(0, 0, W, H);

  bctx.fillStyle = "#8c8c8c";
  bctx.fillRect(0, 0, W, H);
  rctx.fillStyle = "#7c7c7c";
  rctx.fillRect(0, 0, W, H);

  // Tarnish & verdigris oxidation flecks
  for (let i = 0; i < 140; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const rx = 6 + rnd() * 24;
    const ry = 4 + rnd() * 14;
    const patina = rnd() > 0.72;
    actx.fillStyle = patina ? "rgba(62, 92, 78, 0.24)" : "rgba(28, 18, 10, 0.22)";
    actx.beginPath();
    actx.ellipse(x, y, rx, ry, rnd() * Math.PI, 0, Math.PI * 2);
    actx.fill();

    rctx.fillStyle = patina ? "rgba(235, 235, 235, 0.35)" : "rgba(180, 180, 180, 0.22)";
    rctx.beginPath();
    rctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    rctx.fill();
  }

  // Engraved double border rails
  for (const ry of [16, H - 16]) {
    actx.strokeStyle = "#312111";
    actx.lineWidth = 4;
    actx.beginPath();
    actx.moveTo(0, ry);
    actx.lineTo(W, ry);
    actx.stroke();

    bctx.strokeStyle = "#222222";
    bctx.lineWidth = 5;
    bctx.beginPath();
    bctx.moveTo(0, ry);
    bctx.lineTo(W, ry);
    bctx.stroke();
  }

  // Etched gothic geometric runes repeated along the bronze border
  const runeCount = 16;
  const step = W / runeCount;
  for (let i = 0; i < runeCount; i++) {
    const cx = (i + 0.5) * step;
    const cy = H * 0.5;
    const drawRune = (ctx: CanvasRenderingContext2D, color: string, width: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      // Central spear stem + angular gothic serifs
      ctx.moveTo(cx, cy - 26);
      ctx.lineTo(cx, cy + 26);
      if (i % 3 === 0) {
        ctx.moveTo(cx - 10, cy - 10);
        ctx.lineTo(cx, cy - 24);
        ctx.lineTo(cx + 10, cy - 10);
        ctx.moveTo(cx - 9, cy + 8);
        ctx.lineTo(cx + 9, cy - 4);
      } else if (i % 3 === 1) {
        ctx.moveTo(cx - 10, cy);
        ctx.lineTo(cx, cy - 18);
        ctx.lineTo(cx + 10, cy);
        ctx.lineTo(cx, cy + 18);
        ctx.closePath();
      } else {
        ctx.moveTo(cx - 10, cy - 16);
        ctx.lineTo(cx + 10, cy + 16);
        ctx.moveTo(cx + 10, cy - 14);
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    };
    drawRune(actx, "#2a1b0d", 3.4);
    drawRune(actx, "rgba(232, 190, 114, 0.42)", 1.3);
    drawRune(bctx, "#1c1c1c", 4.2);
    drawRune(rctx, "#dcdcdc", 4.0);
  }

  const albedo = new THREE.CanvasTexture(aCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.repeat.set(4, 1);
  albedo.anisotropy = 4;

  const bump = new THREE.CanvasTexture(bCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.repeat.set(4, 1);
  bump.anisotropy = 4;

  const roughness = new THREE.CanvasTexture(rCanvas);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.repeat.set(4, 1);
  roughness.anisotropy = 4;

  return { albedo, bump, roughness };
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
  g.addColorStop(0, "rgba(0, 0, 0, 0.74)");
  g.addColorStop(0.58, "rgba(0, 0, 0, 0.42)");
  g.addColorStop(1, "rgba(0, 0, 0, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

function createEmblemTexture(side: PieceSide, piece: PieceType): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 128, 128);

  const isW = side === "white";
  ctx.beginPath();
  ctx.arc(64, 64, 56, 0, Math.PI * 2);
  ctx.fillStyle = isW ? "#1f150c" : "#0b1424";
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = isW ? "#ffbe5c" : "#5cbfff";
  ctx.stroke();

  ctx.font = "700 72px 'DejaVu Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = isW ? "#fff3d6" : "#d9f0ff";
  ctx.fillText(PIECE_SYMBOL[side][piece], 64, 69);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLabelStripTexture(labels: string[]): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 1024, 64);
  ctx.font = "700 30px Georgia, 'Times New Roman', serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(222, 188, 130, 0.78)";
  const step = 1024 / labels.length;
  for (let i = 0; i < labels.length; i++) {
    ctx.fillText(labels[i], step * (i + 0.5), 34);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDangerTileTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 128, 128);

  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
  g.addColorStop(0, "rgba(218, 42, 54, 0.26)");
  g.addColorStop(0.76, "rgba(186, 26, 40, 0.44)");
  g.addColorStop(1, "rgba(235, 58, 68, 0.72)");
  ctx.fillStyle = g;
  ctx.fillRect(4, 4, 120, 120);

  ctx.strokeStyle = "rgba(255, 92, 102, 0.78)";
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 116, 116);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSquareOutlineGeometry(outerHalf: number, innerHalf: number): THREE.ShapeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-outerHalf, -outerHalf);
  shape.lineTo(outerHalf, -outerHalf);
  shape.lineTo(outerHalf, outerHalf);
  shape.lineTo(-outerHalf, outerHalf);
  shape.closePath();

  const hole = new THREE.Path();
  hole.moveTo(-innerHalf, -innerHalf);
  hole.moveTo(-innerHalf, -innerHalf);
  hole.lineTo(-innerHalf, innerHalf);
  hole.lineTo(innerHalf, innerHalf);
  hole.lineTo(innerHalf, -innerHalf);
  hole.closePath();
  shape.holes.push(hole);

  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

export function createBoardStage(canvas: HTMLCanvasElement): BoardStage {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.26;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x09080d);
  scene.fog = new THREE.FogExp2(0x09080d, 0.0135);

  const envTex = createStudioPMREM(renderer);
  scene.environment = envTex;

  const camera = new THREE.PerspectiveCamera(40, 1, 0.2, 115);
  camera.position.set(0, 14.2, 14.4);

  // Sculpted Soulslike chiaroscuro lighting tuned for clear White vs Black distinction
  const hemi = new THREE.HemisphereLight(0xb2c8f0, 0x473022, 0.90);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffd29a, 3.25);
  keyLight.position.set(-7.5, 16.0, 11.5);
  scene.add(keyLight);

  const coolFill = new THREE.DirectionalLight(0x8ecbff, 2.2);
  coolFill.position.set(9.0, 11.0, -9.5);
  scene.add(coolFill);

  const rimLight = new THREE.DirectionalLight(0xd2e6ff, 1.65);
  rimLight.position.set(0, 8.5, -13.0);
  scene.add(rimLight);

  // Crypt floor plane
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x0d0b12, roughness: 0.94, metalness: 0.06 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(110, 110), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.34;
  scene.add(floor);

  // Sculpted obsidian plinth + tarnished engraved runic bronze border framing the 8x8 grid
  const boardSpan = TILE_SIZE * 8;
  const frameOuter = boardSpan + 1.24;
  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x15121b, roughness: 0.74, metalness: 0.22 });
  const boardPlinth = new THREE.Mesh(new THREE.BoxGeometry(frameOuter, 0.34, frameOuter), plinthMat);
  boardPlinth.position.y = -0.19;
  scene.add(boardPlinth);

  const bronzeMaps = createRunicBronzeMaps();
  const runicBronzeMat = new THREE.MeshStandardMaterial({
    map: bronzeMaps.albedo,
    bumpMap: bronzeMaps.bump,
    bumpScale: 0.032,
    roughnessMap: bronzeMaps.roughness,
    roughness: 0.56,
    metalness: 0.80,
    emissive: 0x241305,
    emissiveIntensity: 0.34,
  });

  const stripLen = boardSpan + 0.52;
  const stripWidth = 0.26;
  const runicStripGeo = new THREE.BoxGeometry(stripLen, 0.048, stripWidth);
  const runicOffset = boardSpan * 0.5 + stripWidth * 0.5 + 0.01;
  const runicBorders: Array<{ x: number; z: number; rotY: number }> = [
    { x: 0, z: runicOffset, rotY: 0 },
    { x: 0, z: -runicOffset, rotY: Math.PI },
    { x: -runicOffset, z: 0, rotY: Math.PI / 2 },
    { x: runicOffset, z: 0, rotY: -Math.PI / 2 },
  ];
  for (const rb of runicBorders) {
    const bar = new THREE.Mesh(runicStripGeo, runicBronzeMat);
    bar.position.set(rb.x, -0.014, rb.z);
    bar.rotation.y = rb.rotY;
    scene.add(bar);
  }

  // Corner forged bronze bosses where the 4 runic rails meet
  const cornerBossGeo = new THREE.BoxGeometry(0.36, 0.072, 0.36);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const boss = new THREE.Mesh(cornerBossGeo, runicBronzeMat);
      boss.position.set(sx * runicOffset, -0.006, sz * runicOffset);
      scene.add(boss);
    }
  }

  // Rank & file engraved serif border coordinates
  const fileTex = createLabelStripTexture(["A", "B", "C", "D", "E", "F", "G", "H"]);
  const fileMat = new THREE.MeshBasicMaterial({ map: fileTex, transparent: true, depthWrite: false });
  const fileStrip = new THREE.Mesh(new THREE.PlaneGeometry(boardSpan, 0.40), fileMat);
  fileStrip.rotation.x = -Math.PI / 2;
  fileStrip.position.set(0, 0.012, boardSpan * 0.5 + 0.44);
  scene.add(fileStrip);

  const rankTex = createLabelStripTexture(["8", "7", "6", "5", "4", "3", "2", "1"]);
  const rankMat = new THREE.MeshBasicMaterial({ map: rankTex, transparent: true, depthWrite: false });
  const rankStrip = new THREE.Mesh(new THREE.PlaneGeometry(boardSpan, 0.40), rankMat);
  rankStrip.rotation.x = -Math.PI / 2;
  rankStrip.rotation.z = Math.PI / 2;
  rankStrip.position.set(-(boardSpan * 0.5 + 0.44), 0.012, 0);
  scene.add(rankStrip);

  // 64 raycastable battle-scarred 512px PBR stone chess tiles (bump + roughness maps)
  const lightMaps = createBattleScarredStoneMaps(true, 1103);
  const darkMaps = createBattleScarredStoneMaps(false, 2909);
  const lightMat = new THREE.MeshStandardMaterial({
    map: lightMaps.albedo,
    bumpMap: lightMaps.bump,
    bumpScale: 0.036,
    roughnessMap: lightMaps.roughness,
    roughness: 0.86,
    metalness: 0.08,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    map: darkMaps.albedo,
    bumpMap: darkMaps.bump,
    bumpScale: 0.042,
    roughnessMap: darkMaps.roughness,
    roughness: 0.84,
    metalness: 0.12,
  });
  const tileGeo = new THREE.BoxGeometry(TILE_SIZE - 0.032, 0.18, TILE_SIZE - 0.032);

  const tileMeshes: THREE.Mesh[] = [];
  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const sq = `${FILES[file]}${rank + 1}` as Square;
      const isLight = (file + rank) % 2 === 1;
      const tile = new THREE.Mesh(tileGeo, isLight ? lightMat : darkMat);
      const pos = squareToWorld(sq);
      tile.position.set(pos.x, -0.09, pos.z);
      // Vary 90-degree tile rotation deterministically so battle cracks feel hand-laid & non-repetitive
      const rotSteps = ((file * 7 + rank * 13) & 3);
      tile.rotation.y = rotSteps * (Math.PI / 2);
      tile.userData.square = sq;
      scene.add(tile);
      tileMeshes.push(tile);
    }
  }

  // === Interactive 3D Board Highlights (Pooled — zero per-tap allocation) ===
  const highlightGroup = new THREE.Group();
  scene.add(highlightGroup);

  const frameGeo = createSquareOutlineGeometry(TILE_SIZE * 0.48, TILE_SIZE * 0.39);

  const selectedMat = new THREE.MeshBasicMaterial({ color: 0xffbe5c, transparent: true, opacity: 0.92, depthWrite: false });
  const selectedMesh = new THREE.Mesh(frameGeo, selectedMat);
  selectedMesh.visible = false;
  highlightGroup.add(selectedMesh);

  const enemySelectedMat = new THREE.MeshBasicMaterial({ color: 0x56c2ff, transparent: true, opacity: 0.92, depthWrite: false });
  const enemySelectedMesh = new THREE.Mesh(frameGeo, enemySelectedMat);
  enemySelectedMesh.visible = false;
  highlightGroup.add(enemySelectedMesh);

  const lastMat = new THREE.MeshBasicMaterial({ color: 0xe6983e, transparent: true, opacity: 0.46, depthWrite: false });
  const lastFromMesh = new THREE.Mesh(frameGeo, lastMat);
  const lastToMesh = new THREE.Mesh(frameGeo, lastMat);
  lastFromMesh.visible = false;
  lastToMesh.visible = false;
  highlightGroup.add(lastFromMesh, lastToMesh);

  const checkMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.92, depthWrite: false });
  const checkGeo = new THREE.RingGeometry(0.48, 0.74, 32);
  checkGeo.rotateX(-Math.PI / 2);
  const checkMesh = new THREE.Mesh(checkGeo, checkMat);
  checkMesh.visible = false;
  highlightGroup.add(checkMesh);

  const quietDotGeo = new THREE.CircleGeometry(0.24, 20);
  quietDotGeo.rotateX(-Math.PI / 2);
  const quietDotMat = new THREE.MeshBasicMaterial({ color: 0xffb95a, transparent: true, opacity: 0.84, depthWrite: false });
  const quietDots: THREE.Mesh[] = [];
  for (let i = 0; i < 32; i++) {
    const m = new THREE.Mesh(quietDotGeo, quietDotMat);
    m.visible = false;
    highlightGroup.add(m);
    quietDots.push(m);
  }

  const capRingGeo = new THREE.RingGeometry(0.52, 0.70, 28);
  capRingGeo.rotateX(-Math.PI / 2);
  const capRingMat = new THREE.MeshBasicMaterial({ color: 0xff5a3c, transparent: true, opacity: 0.92, depthWrite: false });
  const capRings: THREE.Mesh[] = [];
  for (let i = 0; i < 16; i++) {
    const m = new THREE.Mesh(capRingGeo, capRingMat);
    m.visible = false;
    highlightGroup.add(m);
    capRings.push(m);
  }

  const enemyDotMat = new THREE.MeshBasicMaterial({ color: 0x58b8ff, transparent: true, opacity: 0.72, depthWrite: false });
  const enemyDots: THREE.Mesh[] = [];
  for (let i = 0; i < 32; i++) {
    const m = new THREE.Mesh(quietDotGeo, enemyDotMat);
    m.visible = false;
    highlightGroup.add(m);
    enemyDots.push(m);
  }

  const enemyThreatMat = new THREE.MeshBasicMaterial({ color: 0xff4c78, transparent: true, opacity: 0.92, depthWrite: false });
  const enemyThreatRings: THREE.Mesh[] = [];
  for (let i = 0; i < 16; i++) {
    const m = new THREE.Mesh(capRingGeo, enemyThreatMat);
    m.visible = false;
    highlightGroup.add(m);
    enemyThreatRings.push(m);
  }

  // One-tap Enemy Danger Zone (all squares currently attacked by Black, single pooled draw call)
  const dangerTileGeo = new THREE.PlaneGeometry(TILE_SIZE - 0.08, TILE_SIZE - 0.08);
  dangerTileGeo.rotateX(-Math.PI / 2);
  const dangerTileTex = createDangerTileTexture();
  const dangerTileMat = new THREE.MeshBasicMaterial({
    map: dangerTileTex,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const dangerMesh = new THREE.InstancedMesh(dangerTileGeo, dangerTileMat, 64);
  dangerMesh.count = 0;
  dangerMesh.visible = false;
  dangerMesh.frustumCulled = false;
  highlightGroup.add(dangerMesh);
  const dangerMatrix = new THREE.Matrix4();

  // === Shared Distinct Plinth Geometries, Contact Shadows & Stamped Chess Emblems ===
  const contactShadowTex = createContactShadowTexture();
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
  });
  const shadowQuadGeo = new THREE.PlaneGeometry(1.48, 1.48);
  shadowQuadGeo.rotateX(-Math.PI / 2);

  const whiteStoneMat = new THREE.MeshStandardMaterial({ color: 0x766959, roughness: 0.56, metalness: 0.18 });
  const blackStoneMat = new THREE.MeshStandardMaterial({ color: 0x1e2230, roughness: 0.62, metalness: 0.24 });
  const whiteTrimMat = new THREE.MeshStandardMaterial({
    color: 0xf4c46a,
    metalness: 0.90,
    roughness: 0.24,
    emissive: 0x7a3808,
    emissiveIntensity: 0.75,
  });
  const blackTrimMat = new THREE.MeshStandardMaterial({
    color: 0x58a8f5,
    metalness: 0.90,
    roughness: 0.24,
    emissive: 0x10407d,
    emissiveIntensity: 0.80,
  });

  const kingTier1Geo = new THREE.CylinderGeometry(0.60, 0.65, 0.06, 8);
  const kingTier2Geo = new THREE.CylinderGeometry(0.49, 0.54, 0.05, 8);
  const kingRingGeo = new THREE.TorusGeometry(0.61, 0.032, 8, 8);
  kingRingGeo.rotateX(Math.PI / 2);

  const queenTier1Geo = new THREE.CylinderGeometry(0.57, 0.62, 0.055, 20);
  const queenTier2Geo = new THREE.CylinderGeometry(0.47, 0.51, 0.04, 20);
  const queenRingGeo = new THREE.TorusGeometry(0.58, 0.030, 8, 24);
  queenRingGeo.rotateX(Math.PI / 2);

  const rookBaseGeo = new THREE.BoxGeometry(1.12, 0.085, 1.12);
  const rookTrimGeo = createSquareOutlineGeometry(0.61, 0.52);

  const minorDiscGeo = new THREE.CylinderGeometry(0.52, 0.57, 0.06, 20);
  const minorRingGeo = new THREE.TorusGeometry(0.54, 0.028, 8, 24);
  minorRingGeo.rotateX(Math.PI / 2);

  const pawnDiscGeo = new THREE.CylinderGeometry(0.42, 0.46, 0.04, 16);
  const pawnRingGeo = new THREE.TorusGeometry(0.44, 0.024, 8, 20);
  pawnRingGeo.rotateX(Math.PI / 2);

  const emblemGeo = new THREE.PlaneGeometry(0.40, 0.40);
  const emblemMats = new Map<string, THREE.MeshBasicMaterial>();
  const getEmblemMat = (side: PieceSide, piece: PieceType) => {
    const k = `${side}_${piece}`;
    let mat = emblemMats.get(k);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        map: createEmblemTexture(side, piece),
        transparent: true,
        depthWrite: false,
      });
      emblemMats.set(k, mat);
    }
    return mat;
  };

  const createPieceBase = (side: PieceSide, piece: PieceType): THREE.Group => {
    const g = new THREE.Group();
    const isW = side === "white";
    const stone = isW ? whiteStoneMat : blackStoneMat;
    const trim = isW ? whiteTrimMat : blackTrimMat;

    const sh = new THREE.Mesh(shadowQuadGeo, contactShadowMat);
    const shScale = piece === "p" ? 0.78 : piece === "k" || piece === "q" ? 1.06 : 0.96;
    sh.scale.setScalar(shScale);
    sh.position.y = 0.004;
    g.add(sh);

    let badgeRadius = 0.56;
    if (piece === "k") {
      const t1 = new THREE.Mesh(kingTier1Geo, stone);
      t1.position.y = 0.03;
      const t2 = new THREE.Mesh(kingTier2Geo, stone);
      t2.position.y = 0.085;
      const ring = new THREE.Mesh(kingRingGeo, trim);
      ring.position.y = 0.048;
      ring.rotation.z = Math.PI / 8;
      g.add(t1, t2, ring);
      badgeRadius = 0.63;
    } else if (piece === "q") {
      const t1 = new THREE.Mesh(queenTier1Geo, stone);
      t1.position.y = 0.028;
      const t2 = new THREE.Mesh(queenTier2Geo, stone);
      t2.position.y = 0.075;
      const ring = new THREE.Mesh(queenRingGeo, trim);
      ring.position.y = 0.046;
      g.add(t1, t2, ring);
      badgeRadius = 0.60;
    } else if (piece === "r") {
      const slab = new THREE.Mesh(rookBaseGeo, stone);
      slab.position.y = 0.042;
      const rim = new THREE.Mesh(rookTrimGeo, trim);
      rim.position.y = 0.088;
      g.add(slab, rim);
      badgeRadius = 0.61;
    } else if (piece === "p") {
      const disc = new THREE.Mesh(pawnDiscGeo, stone);
      disc.position.y = 0.02;
      const ring = new THREE.Mesh(pawnRingGeo, trim);
      ring.position.y = 0.034;
      g.add(disc, ring);
      badgeRadius = 0.47;
    } else {
      const disc = new THREE.Mesh(minorDiscGeo, stone);
      disc.position.y = 0.03;
      const ring = new THREE.Mesh(minorRingGeo, trim);
      ring.position.y = 0.048;
      g.add(disc, ring);
      badgeRadius = 0.56;
    }

    const badge = new THREE.Mesh(emblemGeo, getEmblemMat(side, piece));
    const dirZ = isW ? -1 : 1;
    badge.position.set(0, 0.14, dirZ * badgeRadius);
    badge.rotation.order = "YXZ";
    badge.rotation.y = isW ? Math.PI : 0;
    badge.rotation.x = -0.62;
    g.add(badge);

    return g;
  };

  const posTmp = new THREE.Vector3();
  const placeOnSquare = (obj: THREE.Object3D, sq: Square | null, y: number) => {
    if (!sq) {
      obj.visible = false;
      return;
    }
    squareToWorld(sq, posTmp);
    obj.position.set(posTmp.x, y, posTmp.z);
    obj.visible = true;
  };

  const setHighlights = (state: BoardHighlightState) => {
    placeOnSquare(selectedMesh, state.selected, 0.018);
    placeOnSquare(enemySelectedMesh, state.enemySelected, 0.018);
    placeOnSquare(lastFromMesh, state.lastFrom, 0.012);
    placeOnSquare(lastToMesh, state.lastTo, 0.012);
    placeOnSquare(checkMesh, state.checkSquare, 0.022);

    for (let i = 0; i < quietDots.length; i++) {
      placeOnSquare(quietDots[i], state.legalQuiet[i] ?? null, 0.016);
    }
    for (let i = 0; i < capRings.length; i++) {
      placeOnSquare(capRings[i], state.legalCapture[i] ?? null, 0.020);
    }
    for (let i = 0; i < enemyDots.length; i++) {
      placeOnSquare(enemyDots[i], state.enemyReach[i] ?? null, 0.016);
    }
    for (let i = 0; i < enemyThreatRings.length; i++) {
      placeOnSquare(enemyThreatRings[i], state.enemyThreat[i] ?? null, 0.020);
    }

    const dangerCount = Math.min(64, state.dangerSquares.length);
    dangerMesh.count = dangerCount;
    dangerMesh.visible = dangerCount > 0;
    for (let i = 0; i < dangerCount; i++) {
      squareToWorld(state.dangerSquares[i], posTmp);
      dangerMatrix.makeTranslation(posTmp.x, 0.009, posTmp.z);
      dangerMesh.setMatrixAt(i, dangerMatrix);
    }
    if (dangerCount > 0) {
      dangerMesh.instanceMatrix.needsUpdate = true;
    }
  };

  const updateEffects = (elapsedSec: number) => {
    const pulse = 0.74 + 0.26 * Math.sin(elapsedSec * 5.2);
    selectedMat.opacity = 0.76 + 0.24 * pulse;
    enemySelectedMat.opacity = 0.76 + 0.24 * pulse;
    if (dangerMesh.visible) {
      dangerTileMat.opacity = 0.64 + 0.14 * Math.sin(elapsedSec * 3.1);
    }
    if (checkMesh.visible) {
      checkMat.opacity = 0.55 + 0.45 * Math.abs(Math.sin(elapsedSec * 6.5));
      const s = 0.96 + 0.08 * Math.sin(elapsedSec * 6.5);
      checkMesh.scale.set(s, 1, s);
    }
    for (let i = 0; i < capRings.length; i++) {
      if (!capRings[i].visible) break;
      const s = 0.96 + 0.06 * Math.sin(elapsedSec * 5.0 + i);
      capRings[i].scale.set(s, 1, s);
    }
    for (let i = 0; i < enemyThreatRings.length; i++) {
      if (!enemyThreatRings[i].visible) break;
      const s = 0.95 + 0.07 * Math.sin(elapsedSec * 5.5 + i);
      enemyThreatRings[i].scale.set(s, 1, s);
    }
  };

  return {
    renderer,
    scene,
    camera,
    tileMeshes,
    setHighlights,
    updateEffects,
    createPieceBase,
    getBaseTopY,
    dispose() {
      const disposedGeos = new Set<THREE.BufferGeometry>([
        floor.geometry,
        boardPlinth.geometry,
        runicStripGeo,
        cornerBossGeo,
        fileStrip.geometry,
        rankStrip.geometry,
        tileGeo,
        frameGeo,
        checkGeo,
        quietDotGeo,
        capRingGeo,
        dangerTileGeo,
        shadowQuadGeo,
        kingTier1Geo,
        kingTier2Geo,
        kingRingGeo,
        queenTier1Geo,
        queenTier2Geo,
        queenRingGeo,
        rookBaseGeo,
        rookTrimGeo,
        minorDiscGeo,
        minorRingGeo,
        pawnDiscGeo,
        pawnRingGeo,
        emblemGeo,
      ]);
      const disposedMats = new Set<THREE.Material>([
        floorMat,
        plinthMat,
        runicBronzeMat,
        fileMat,
        rankMat,
        lightMat,
        darkMat,
        selectedMat,
        enemySelectedMat,
        lastMat,
        checkMat,
        quietDotMat,
        capRingMat,
        enemyDotMat,
        enemyThreatMat,
        dangerTileMat,
        contactShadowMat,
        whiteStoneMat,
        blackStoneMat,
        whiteTrimMat,
        blackTrimMat,
      ]);
      const disposedTex = new Set<THREE.Texture>([
        envTex,
        fileTex,
        rankTex,
        lightMaps.albedo,
        lightMaps.bump,
        lightMaps.roughness,
        darkMaps.albedo,
        darkMaps.bump,
        darkMaps.roughness,
        bronzeMaps.albedo,
        bronzeMaps.bump,
        bronzeMaps.roughness,
        dangerTileTex,
        contactShadowTex,
      ]);
      for (const mat of emblemMats.values()) {
        if (mat.map) disposedTex.add(mat.map);
        disposedMats.add(mat);
      }
      emblemMats.clear();
      disposedGeos.forEach((g) => g.dispose());
      disposedMats.forEach((m) => m.dispose());
      disposedTex.forEach((t) => t.dispose());
      scene.environment = null;
      renderer.dispose();
    },
  };
}
