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

function createStoneTexture(baseHex: string, crackHex: string, seedOffset: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  let seed = seedOffset * 97 + 13;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 160; i++) {
    const x = rnd() * 256;
    const y = rnd() * 256;
    const r = 6 + rnd() * 22;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const bright = rnd() > 0.5;
    g.addColorStop(0, bright ? "rgba(255,248,236,0.055)" : "rgba(0,0,0,0.09)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  ctx.strokeStyle = crackHex;
  ctx.lineWidth = 3;
  ctx.strokeRect(12, 12, 232, 232);
  ctx.lineWidth = 1.2;
  ctx.strokeRect(20, 20, 216, 216);

  for (let c = 0; c < 5; c++) {
    let x = rnd() * 256;
    let y = rnd() * 256;
    ctx.beginPath();
    ctx.lineWidth = 0.7 + rnd() * 0.9;
    ctx.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      x += (rnd() - 0.5) * 44;
      y += (rnd() - 0.5) * 44;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  return tex;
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
  // High-contrast dark medallion with gilded ember or abyssal blue ring
  ctx.beginPath();
  ctx.arc(64, 64, 56, 0, Math.PI * 2);
  ctx.fillStyle = isW ? "#1f150c" : "#0b1424";
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = isW ? "#ffbe5c" : "#5cbfff";
  ctx.stroke();

  // Crisp Staunton chess icon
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
  ctx.font = "700 32px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(214, 184, 134, 0.72)";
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

  // Subtle translucent crimson wash with a crisp danger border that reads on both light and dark stone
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
  // Cap pixelRatio to 1.5 on high-DPR Android phones (~44% fewer fragment pixels, crisp visual quality)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.28;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Disable expensive dynamic 32-piece shadow map pass; use baked contact shadow discs under each piece instead
  renderer.shadowMap.enabled = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x09080d);
  scene.fog = new THREE.FogExp2(0x09080d, 0.015);

  const envTex = createStudioPMREM(renderer);
  scene.environment = envTex;

  const camera = new THREE.PerspectiveCamera(40, 1, 0.2, 95);
  camera.position.set(0, 14.2, 14.4);

  // Bright, sculpted Soulslike chiaroscuro lighting tuned for clear White vs Black distinction
  const hemi = new THREE.HemisphereLight(0xb2c8f0, 0x473022, 0.92);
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
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.34;
  scene.add(floor);

  // Sculpted obsidian + aged bronze outer frame around the 8x8 arena
  const boardSpan = TILE_SIZE * 8;
  const frameOuter = boardSpan + 1.15;
  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x17141d, roughness: 0.72, metalness: 0.24 });
  const boardPlinth = new THREE.Mesh(new THREE.BoxGeometry(frameOuter, 0.34, frameOuter), plinthMat);
  boardPlinth.position.y = -0.19;
  scene.add(boardPlinth);

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x997648,
    roughness: 0.36,
    metalness: 0.82,
    emissive: 0x261406,
    emissiveIntensity: 0.38,
  });
  const trimGeo = createSquareOutlineGeometry(boardSpan * 0.5 + 0.14, boardSpan * 0.5 + 0.02);
  const trimMesh = new THREE.Mesh(trimGeo, trimMat);
  trimMesh.position.y = 0.008;
  scene.add(trimMesh);

  // Rank & file gilded border coordinates
  const fileTex = createLabelStripTexture(["A", "B", "C", "D", "E", "F", "G", "H"]);
  const fileMat = new THREE.MeshBasicMaterial({ map: fileTex, transparent: true, depthWrite: false });
  const fileStrip = new THREE.Mesh(new THREE.PlaneGeometry(boardSpan, 0.42), fileMat);
  fileStrip.rotation.x = -Math.PI / 2;
  fileStrip.position.set(0, 0.006, boardSpan * 0.5 + 0.35);
  scene.add(fileStrip);

  const rankTex = createLabelStripTexture(["8", "7", "6", "5", "4", "3", "2", "1"]);
  const rankMat = new THREE.MeshBasicMaterial({ map: rankTex, transparent: true, depthWrite: false });
  const rankStrip = new THREE.Mesh(new THREE.PlaneGeometry(boardSpan, 0.42), rankMat);
  rankStrip.rotation.x = -Math.PI / 2;
  rankStrip.rotation.z = Math.PI / 2;
  rankStrip.position.set(-(boardSpan * 0.5 + 0.35), 0.006, 0);
  scene.add(rankStrip);

  // 64 raycastable stone chess tiles sharing 2 materials & 1 geometry
  const lightTex = createStoneTexture("#5b5247", "#26201a", 11);
  const darkTex = createStoneTexture("#232632", "#0e1017", 29);
  const lightMat = new THREE.MeshStandardMaterial({ map: lightTex, roughness: 0.78, metalness: 0.08 });
  const darkMat = new THREE.MeshStandardMaterial({ map: darkTex, roughness: 0.82, metalness: 0.10 });
  const tileGeo = new THREE.BoxGeometry(TILE_SIZE - 0.03, 0.18, TILE_SIZE - 0.03);

  const tileMeshes: THREE.Mesh[] = [];
  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const sq = `${FILES[file]}${rank + 1}` as Square;
      const isLight = (file + rank) % 2 === 1;
      const tile = new THREE.Mesh(tileGeo, isLight ? lightMat : darkMat);
      const pos = squareToWorld(sq);
      tile.position.set(pos.x, -0.09, pos.z);
      tile.userData.square = sq;
      scene.add(tile);
      tileMeshes.push(tile);
    }
  }

  // === Interactive 3D Board Highlights (Pooled — zero per-tap allocation) ===
  const highlightGroup = new THREE.Group();
  scene.add(highlightGroup);

  const frameGeo = createSquareOutlineGeometry(TILE_SIZE * 0.48, TILE_SIZE * 0.39);

  // Friendly White selection
  const selectedMat = new THREE.MeshBasicMaterial({ color: 0xffbe5c, transparent: true, opacity: 0.92, depthWrite: false });
  const selectedMesh = new THREE.Mesh(frameGeo, selectedMat);
  selectedMesh.visible = false;
  highlightGroup.add(selectedMesh);

  // Enemy Black inspection selection (cool abyssal blue)
  const enemySelectedMat = new THREE.MeshBasicMaterial({ color: 0x56c2ff, transparent: true, opacity: 0.92, depthWrite: false });
  const enemySelectedMesh = new THREE.Mesh(frameGeo, enemySelectedMat);
  enemySelectedMesh.visible = false;
  highlightGroup.add(enemySelectedMesh);

  // Last move outline
  const lastMat = new THREE.MeshBasicMaterial({ color: 0xe6983e, transparent: true, opacity: 0.46, depthWrite: false });
  const lastFromMesh = new THREE.Mesh(frameGeo, lastMat);
  const lastToMesh = new THREE.Mesh(frameGeo, lastMat);
  lastFromMesh.visible = false;
  lastToMesh.visible = false;
  highlightGroup.add(lastFromMesh, lastToMesh);

  // King in Check pulsing ring
  const checkMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.92, depthWrite: false });
  const checkGeo = new THREE.RingGeometry(0.48, 0.74, 32);
  checkGeo.rotateX(-Math.PI / 2);
  const checkMesh = new THREE.Mesh(checkGeo, checkMat);
  checkMesh.visible = false;
  highlightGroup.add(checkMesh);

  // Quiet legal move dots (White)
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

  // Capturable target rings (White attacking Black)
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

  // Enemy reach dots (empty squares inspected enemy can move to)
  const enemyDotMat = new THREE.MeshBasicMaterial({ color: 0x58b8ff, transparent: true, opacity: 0.72, depthWrite: false });
  const enemyDots: THREE.Mesh[] = [];
  for (let i = 0; i < 32; i++) {
    const m = new THREE.Mesh(quietDotGeo, enemyDotMat);
    m.visible = false;
    highlightGroup.add(m);
    enemyDots.push(m);
  }

  // Enemy threat rings (friendly White pieces threatened by inspected enemy)
  const enemyThreatMat = new THREE.MeshBasicMaterial({ color: 0xff4c78, transparent: true, opacity: 0.92, depthWrite: false });
  const enemyThreatRings: THREE.Mesh[] = [];
  for (let i = 0; i < 16; i++) {
    const m = new THREE.Mesh(capRingGeo, enemyThreatMat);
    m.visible = false;
    highlightGroup.add(m);
    enemyThreatRings.push(m);
  }

  // One-tap Enemy Danger Zone (all squares currently attacked by Black, rendered in a single pooled draw call)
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

  // Distinct plinth shapes per piece tier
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

  // Cached base-stamped emblem materials (12 total — zero duplicate textures)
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

    // Baked soft contact shadow right on the stone tile (2 triangles!)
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
      // Unmistakable Square Castle Plinth for Rooks!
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

    // Crisp base-stamped chess emblem facing the player's camera (+Z in world space!)
    // White pieces have root.rotation.y = PI (so local -Z faces player); Black pieces have rotation.y = 0 (local +Z faces player)
    const badge = new THREE.Mesh(emblemGeo, getEmblemMat(side, piece));
    const dirZ = isW ? -1 : 1;
    badge.position.set(0, 0.14, dirZ * badgeRadius);
    badge.rotation.order = "YXZ";
    badge.rotation.y = isW ? Math.PI : 0;
    badge.rotation.x = -0.62; // tilted up toward the 3/4 & Top-Down board camera for effortless readability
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
        trimGeo,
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
        trimMat,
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
        lightTex,
        darkTex,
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
