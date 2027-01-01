import * as THREE from "three";

export interface StageResources {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  keyLightA: THREE.DirectionalLight;
  keyLightB: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  tileA: THREE.Group;
  tileB: THREE.Group;
  dispose: () => void;
}

function createStudioPMREM(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b0a10);

  const addPanel = (color: number, intensity: number, pos: [number, number, number], size: [number, number]) => {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  };

  // Warm bonfire key reflection + cool moonlit sky rim + soft front bounce for metallic PBR armor
  addPanel(0xff9e44, 5.5, [-5, 4, 4], [5, 4]);
  addPanel(0x78b4ff, 4.8, [5, 6, -5], [6, 5]);
  addPanel(0xd8e4ff, 2.2, [0, 8, 2], [8, 4]);
  addPanel(0xffcfa0, 1.4, [2, 2, 6], [6, 3]);
  addPanel(0x3a261a, 0.8, [0, -5, 0], [10, 10]);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

function createStoneTexture(baseHex: string, crackHex: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle stone mottling
  let seed = baseHex.charCodeAt(1) * 97 + 13;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 420; i++) {
    const x = rnd() * 512, y = rnd() * 512, r = 8 + rnd() * 34;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const bright = rnd() > 0.5;
    g.addColorStop(0, bright ? "rgba(255,248,236,0.045)" : "rgba(0,0,0,0.08)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Carved border grooves
  ctx.strokeStyle = crackHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(26, 26, 460, 460);
  ctx.lineWidth = 2;
  ctx.strokeRect(42, 42, 428, 428);

  // Cracks
  ctx.strokeStyle = crackHex;
  for (let c = 0; c < 12; c++) {
    let x = rnd() * 512, y = rnd() * 512;
    ctx.beginPath();
    ctx.lineWidth = 0.8 + rnd() * 1.4;
    ctx.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (rnd() - 0.5) * 75;
      y += (rnd() - 0.5) * 75;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function buildChessTile(side: "white" | "black"): THREE.Group {
  const isA = side === "white";
  const g = new THREE.Group();

  const stoneTex = createStoneTexture(isA ? "#474038" : "#252933", isA ? "#1e1915" : "#0e1016");
  const stoneMat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    roughness: 0.78,
    metalness: 0.08,
  });

  // Main beveled-feel stone slab (top at y = 0)
  const slab = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.16, 1.58), stoneMat);
  slab.position.y = -0.08;
  slab.receiveShadow = true;
  slab.castShadow = true;
  g.add(slab);

  // Raised octagonal plinth (top at y = 0.08)
  const plinthMat = new THREE.MeshStandardMaterial({
    color: isA ? 0x5c5247 : 0x2f3442,
    roughness: 0.62,
    metalness: 0.16,
  });
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.64, 0.08, 8), plinthMat);
  plinth.position.y = 0.04;
  plinth.receiveShadow = true;
  plinth.castShadow = true;
  g.add(plinth);

  // Forged team ring
  const ringMat = new THREE.MeshStandardMaterial({
    color: isA ? 0xd8aa58 : 0x4b93db,
    metalness: 0.90,
    roughness: 0.28,
    emissive: isA ? 0x5c2e08 : 0x0d3666,
    emissiveIntensity: 0.65,
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.57, 0.030, 12, 48), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.032;
  ring.receiveShadow = true;
  g.add(ring);

  // Subtle glowing inner rune circle
  const runeMat = new THREE.MeshBasicMaterial({
    color: isA ? 0xff9b33 : 0x56bfff,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
  });
  const rune = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.485, 48), runeMat);
  rune.rotation.x = -Math.PI / 2;
  rune.position.y = 0.082;
  g.add(rune);

  // Front facing chevron (+Z)
  const chevShape = new THREE.Shape();
  chevShape.moveTo(0, 0.18);
  chevShape.lineTo(0.11, 0);
  chevShape.lineTo(-0.11, 0);
  chevShape.closePath();
  const chevGeo = new THREE.ExtrudeGeometry(chevShape, { depth: 0.036, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 1 });
  const chev = new THREE.Mesh(chevGeo, ringMat);
  chev.rotation.x = Math.PI / 2;
  chev.position.set(0, 0.056, 0.56);
  g.add(chev);

  return g;
}

export function createStage(canvas: HTMLCanvasElement): StageResources {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.24;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0a10);
  scene.fog = new THREE.FogExp2(0x0b0a10, 0.068);

  const envTex = createStudioPMREM(renderer);
  scene.environment = envTex;

  const camera = new THREE.PerspectiveCamera(38, 1, 0.15, 60);
  camera.position.set(1.45, 1.68, 4.85);

  // Dramatic chiaroscuro lighting
  const hemi = new THREE.HemisphereLight(0x9ab2de, 0x3b281c, 0.65);
  scene.add(hemi);

  // Warm bonfire key light for Side A
  const keyLightA = new THREE.DirectionalLight(0xffc07a, 3.35);
  keyLightA.position.set(-2.6, 3.8, 3.4);
  keyLightA.castShadow = true;
  keyLightA.shadow.mapSize.set(1024, 1024);
  keyLightA.shadow.camera.near = 0.5;
  keyLightA.shadow.camera.far = 14;
  const s = 3.2;
  keyLightA.shadow.camera.left = -s;
  keyLightA.shadow.camera.right = s;
  keyLightA.shadow.camera.top = s;
  keyLightA.shadow.camera.bottom = -s;
  keyLightA.shadow.bias = -0.0008;
  scene.add(keyLightA);

  // Cold abyssal moonlight accent for Side B
  const keyLightB = new THREE.DirectionalLight(0x90ccff, 2.35);
  keyLightB.position.set(3.2, 3.2, 2.6);
  scene.add(keyLightB);

  // Strong cool silver rim light carving silhouettes from behind
  const rimLight = new THREE.DirectionalLight(0xcbe2ff, 2.75);
  rimLight.position.set(0.4, 3.4, -3.6);
  scene.add(rimLight);

  // Subtle crypt floor plane beneath tiles so shadows ground the arena
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x100e14, roughness: 0.94, metalness: 0.05 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.165;
  floor.receiveShadow = true;
  scene.add(floor);

  const tileA = buildChessTile("white");
  const tileB = buildChessTile("black");
  scene.add(tileA, tileB);

  return {
    renderer,
    scene,
    camera,
    keyLightA,
    keyLightB,
    rimLight,
    tileA,
    tileB,
    dispose() {
      envTex.dispose();
      renderer.dispose();
    },
  };
}
