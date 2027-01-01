import * as THREE from "three";
import type { Square } from "chess.js";

export const TILE_SIZE = 1.66;
const FILES = "abcdefgh";

export interface BoardHighlightState {
  selected: Square | null;
  legalQuiet: Square[];
  legalCapture: Square[];
  lastFrom: Square | null;
  lastTo: Square | null;
  checkSquare: Square | null;
}

export interface BoardStage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  tileMeshes: THREE.Mesh[];
  setHighlights: (state: BoardHighlightState) => void;
  updateEffects: (elapsedSec: number) => void;
  createPieceBase: (side: "white" | "black") => THREE.Group;
  dispose: () => void;
}

export function squareToWorld(sq: Square, out = new THREE.Vector3()): THREE.Vector3 {
  const file = sq.charCodeAt(0) - 97; // a=0..h=7
  const rank = parseInt(sq[1], 10) - 1; // 1=0..8=7
  return out.set((file - 3.5) * TILE_SIZE, 0, (3.5 - rank) * TILE_SIZE);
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

  addPanel(0xffa44c, 5.2, [-6, 5, 5], [6, 5]);
  addPanel(0x78b6ff, 4.8, [6, 6, -6], [6, 5]);
  addPanel(0xe2ecff, 2.4, [0, 9, 2], [9, 5]);
  addPanel(0xffcfa0, 1.5, [2, 3, 7], [6, 3]);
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
  for (let i = 0; i < 180; i++) {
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

  for (let c = 0; c < 6; c++) {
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
  tex.anisotropy = 4;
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
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x09080d);
  scene.fog = new THREE.FogExp2(0x09080d, 0.018);

  const envTex = createStudioPMREM(renderer);
  scene.environment = envTex;

  const camera = new THREE.PerspectiveCamera(40, 1, 0.2, 95);
  camera.position.set(0, 14.2, 14.4);

  // Atmospheric Soulslike chiaroscuro lighting covering the full 8x8 board
  const hemi = new THREE.HemisphereLight(0xa4bce8, 0x3b281c, 0.78);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffcb8c, 3.1);
  keyLight.position.set(-7.5, 16.0, 10.5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 2.0;
  keyLight.shadow.camera.far = 38.0;
  const sh = 9.2;
  keyLight.shadow.camera.left = -sh;
  keyLight.shadow.camera.right = sh;
  keyLight.shadow.camera.top = sh;
  keyLight.shadow.camera.bottom = -sh;
  keyLight.shadow.bias = -0.0007;
  scene.add(keyLight);

  const coolFill = new THREE.DirectionalLight(0x8bc8ff, 2.05);
  coolFill.position.set(9.0, 11.0, -9.5);
  scene.add(coolFill);

  const rimLight = new THREE.DirectionalLight(0xcbe2ff, 1.55);
  rimLight.position.set(0, 8.5, -13.0);
  scene.add(rimLight);

  // Crypt floor plane
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x0d0b12, roughness: 0.94, metalness: 0.06 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.34;
  floor.receiveShadow = true;
  scene.add(floor);

  // Sculpted dark obsidian + aged bronze outer frame around the 8x8 arena
  const boardSpan = TILE_SIZE * 8;
  const frameOuter = boardSpan + 1.15;
  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x17141d, roughness: 0.72, metalness: 0.24 });
  const boardPlinth = new THREE.Mesh(new THREE.BoxGeometry(frameOuter, 0.34, frameOuter), plinthMat);
  boardPlinth.position.y = -0.19;
  boardPlinth.receiveShadow = true;
  scene.add(boardPlinth);

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x8f6f44,
    roughness: 0.36,
    metalness: 0.82,
    emissive: 0x261406,
    emissiveIntensity: 0.35,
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
  const lightTex = createStoneTexture("#574e44", "#26201a", 11);
  const darkTex = createStoneTexture("#232530", "#0e1017", 29);
  const lightMat = new THREE.MeshStandardMaterial({ map: lightTex, roughness: 0.76, metalness: 0.08 });
  const darkMat = new THREE.MeshStandardMaterial({ map: darkTex, roughness: 0.80, metalness: 0.10 });
  const tileGeo = new THREE.BoxGeometry(TILE_SIZE - 0.03, 0.18, TILE_SIZE - 0.03);

  const tileMeshes: THREE.Mesh[] = [];
  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const sq = `${FILES[file]}${rank + 1}` as Square;
      const isLight = (file + rank) % 2 === 1;
      const tile = new THREE.Mesh(tileGeo, isLight ? lightMat : darkMat);
      const pos = squareToWorld(sq);
      tile.position.set(pos.x, -0.09, pos.z);
      tile.receiveShadow = true;
      tile.userData.square = sq;
      scene.add(tile);
      tileMeshes.push(tile);
    }
  }

  // Interactive 3D board highlights (pooled — zero per-click allocation)
  const highlightGroup = new THREE.Group();
  scene.add(highlightGroup);

  const frameGeo = createSquareOutlineGeometry(TILE_SIZE * 0.48, TILE_SIZE * 0.39);
  const selectedMat = new THREE.MeshBasicMaterial({
    color: 0xffbe5c,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const selectedMesh = new THREE.Mesh(frameGeo, selectedMat);
  selectedMesh.visible = false;
  highlightGroup.add(selectedMesh);

  const lastMat = new THREE.MeshBasicMaterial({
    color: 0xe6983e,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
  });
  const lastFromMesh = new THREE.Mesh(frameGeo, lastMat);
  const lastToMesh = new THREE.Mesh(frameGeo, lastMat);
  lastFromMesh.visible = false;
  lastToMesh.visible = false;
  highlightGroup.add(lastFromMesh, lastToMesh);

  const checkMat = new THREE.MeshBasicMaterial({
    color: 0xff3b3b,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const checkGeo = new THREE.RingGeometry(0.46, 0.72, 36);
  checkGeo.rotateX(-Math.PI / 2);
  const checkMesh = new THREE.Mesh(checkGeo, checkMat);
  checkMesh.visible = false;
  highlightGroup.add(checkMesh);

  const quietDotGeo = new THREE.CircleGeometry(0.24, 24);
  quietDotGeo.rotateX(-Math.PI / 2);
  const quietDotMat = new THREE.MeshBasicMaterial({
    color: 0xffb95a,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });
  const quietDots: THREE.Mesh[] = [];
  for (let i = 0; i < 32; i++) {
    const m = new THREE.Mesh(quietDotGeo, quietDotMat);
    m.visible = false;
    highlightGroup.add(m);
    quietDots.push(m);
  }

  const capRingGeo = new THREE.RingGeometry(0.50, 0.68, 32);
  capRingGeo.rotateX(-Math.PI / 2);
  const capRingMat = new THREE.MeshBasicMaterial({
    color: 0xff5a3c,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const capRings: THREE.Mesh[] = [];
  for (let i = 0; i < 16; i++) {
    const m = new THREE.Mesh(capRingGeo, capRingMat);
    m.visible = false;
    highlightGroup.add(m);
    capRings.push(m);
  }

  // Shared faction base ring assets attached to every chess piece
  const baseDiscGeo = new THREE.CylinderGeometry(0.52, 0.57, 0.04, 24);
  const baseRingGeo = new THREE.TorusGeometry(0.54, 0.028, 10, 32);
  baseRingGeo.rotateX(Math.PI / 2);

  const whiteDiscMat = new THREE.MeshStandardMaterial({ color: 0x5c5145, roughness: 0.60, metalness: 0.18 });
  const blackDiscMat = new THREE.MeshStandardMaterial({ color: 0x222634, roughness: 0.62, metalness: 0.22 });
  const whiteRingMat = new THREE.MeshStandardMaterial({
    color: 0xe6b562,
    metalness: 0.88,
    roughness: 0.26,
    emissive: 0x6b3208,
    emissiveIntensity: 0.72,
  });
  const blackRingMat = new THREE.MeshStandardMaterial({
    color: 0x56a4f0,
    metalness: 0.88,
    roughness: 0.26,
    emissive: 0x0f3b74,
    emissiveIntensity: 0.78,
  });

  const createPieceBase = (side: "white" | "black"): THREE.Group => {
    const g = new THREE.Group();
    const isW = side === "white";
    const disc = new THREE.Mesh(baseDiscGeo, isW ? whiteDiscMat : blackDiscMat);
    disc.position.y = 0.02;
    disc.receiveShadow = true;
    const ring = new THREE.Mesh(baseRingGeo, isW ? whiteRingMat : blackRingMat);
    ring.position.y = 0.032;
    g.add(disc, ring);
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
    placeOnSquare(lastFromMesh, state.lastFrom, 0.012);
    placeOnSquare(lastToMesh, state.lastTo, 0.012);
    placeOnSquare(checkMesh, state.checkSquare, 0.022);

    for (let i = 0; i < quietDots.length; i++) {
      const sq = state.legalQuiet[i] ?? null;
      placeOnSquare(quietDots[i], sq, 0.016);
    }
    for (let i = 0; i < capRings.length; i++) {
      const sq = state.legalCapture[i] ?? null;
      placeOnSquare(capRings[i], sq, 0.020);
    }
  };

  const updateEffects = (elapsedSec: number) => {
    const pulse = 0.74 + 0.26 * Math.sin(elapsedSec * 5.2);
    selectedMat.opacity = 0.76 + 0.24 * pulse;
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
  };

  return {
    renderer,
    scene,
    camera,
    tileMeshes,
    setHighlights,
    updateEffects,
    createPieceBase,
    dispose() {
      envTex.dispose();
      renderer.dispose();
    },
  };
}
