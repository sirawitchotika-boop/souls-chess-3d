import * as THREE from "three";

export interface ArenaEnvInfo {
  pillars: number;
  braziers: number;
  emberCount: number;
  mistLayers: number;
  minPillarClearance: number;
  minBrazierClearance: number;
}

export interface ArenaEnv {
  group: THREE.Group;
  update: (elapsedSec: number, dt: number, viewportHeightPx?: number) => void;
  getInfo: () => ArenaEnvInfo;
  dispose: () => void;
}

interface BrazierState {
  light: THREE.PointLight;
  flameMat: THREE.ShaderMaterial;
  coalMat: THREE.MeshStandardMaterial;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
}

interface EmberParticle {
  brazierIdx: number;
  age: number;
  life: number;
  angle: number;
  radius: number;
  riseSpeed: number;
  swirlFreq: number;
  swirlAmp: number;
  size: number;
}

const BRAZIER_POSITIONS: ReadonlyArray<readonly [number, number]> = [
  [-9.15, -9.15],
  [9.15, -9.15],
  [-9.15, 9.15],
  [9.15, 9.15],
];

// Tall rear ruins frame the cathedral horizon; shorter front stumps stay clear of low camera angles.
const PILLAR_SPECS: ReadonlyArray<{
  x: number;
  z: number;
  height: number;
  hasArchRib: boolean;
  seed: number;
}> = [
  { x: -11.4, z: -11.4, height: 7.6, hasArchRib: true, seed: 11 },
  { x: 11.4, z: -11.4, height: 6.8, hasArchRib: true, seed: 29 },
  { x: -11.4, z: 11.4, height: 3.1, hasArchRib: false, seed: 47 },
  { x: 11.4, z: 11.4, height: 3.6, hasArchRib: false, seed: 67 },
];

const EMBERS_PER_BRAZIER = 22;
const TOTAL_EMBERS = BRAZIER_POSITIONS.length * EMBERS_PER_BRAZIER;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

function createObsidianTexture(baseHex: string, veinHex: string, seed: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const rnd = mulberry32(seed);
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle weathered stone mottling
    for (let i = 0; i < 190; i++) {
      const x = rnd() * 256;
      const y = rnd() * 256;
      const r = 6 + rnd() * 28;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const lighter = rnd() > 0.48;
      g.addColorStop(0, lighter ? "rgba(218, 210, 198, 0.048)" : "rgba(0, 0, 0, 0.14)");
      g.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    // Carved ashlar mortar seams
    ctx.strokeStyle = veinHex;
    ctx.lineWidth = 1.6;
    for (let row = 0; row < 4; row++) {
      const y = row * 64;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();

      const offset = row % 2 === 0 ? 0 : 64;
      for (let col = 0; col < 2; col++) {
        const x = (col * 128 + offset) % 256;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 64);
        ctx.stroke();
      }
    }

    // Fine fracture cracks
    ctx.strokeStyle = "rgba(8, 7, 12, 0.55)";
    for (let c = 0; c < 8; c++) {
      let x = rnd() * 256;
      let y = rnd() * 256;
      ctx.beginPath();
      ctx.lineWidth = 0.7 + rnd() * 1.1;
      ctx.moveTo(x, y);
      for (let s = 0; s < 4; s++) {
        x += (rnd() - 0.5) * 42;
        y += (rnd() - 0.5) * 42;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = 2;
  return tex;
}

function createFlameMaterial(phase: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uPhase: { value: phase },
      uFlicker: { value: 1 },
    },
    vertexShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uPhase;
      void main() {
        vUv = uv;
        vec3 p = position;
        float tip = smoothstep(0.15, 1.0, uv.y);
        p.x += sin(uTime * 8.4 + uPhase + uv.y * 4.5) * 0.08 * tip;
        p.z += cos(uTime * 6.9 + uPhase * 1.4 + uv.y * 3.8) * 0.06 * tip;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uPhase;
      uniform float uFlicker;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        float x = vUv.x * 2.0 - 1.0;
        float y = vUv.y;
        float n = noise(vec2(vUv.x * 3.6 + uPhase, y * 4.8 - uTime * 5.6));
        float n2 = noise(vec2(vUv.x * 7.0 - uPhase * 0.7, y * 7.2 - uTime * 8.4));
        float width = mix(0.68, 0.06, pow(max(y, 0.0001), 0.85));
        float sway = (n - 0.5) * 0.34 * smoothstep(0.05, 0.9, y);
        float d = abs(x - sway) / max(0.05, width);
        float body = (1.0 - smoothstep(0.16, 1.0, d)) * smoothstep(0.0, 0.12, y) * (1.0 - smoothstep(0.18, 1.0, y));
        float tongue = (0.55 + 0.45 * n2) * body * uFlicker;
        if (tongue <= 0.015) discard;

        vec3 outerCol = vec3(0.92, 0.24, 0.04);
        vec3 midCol = vec3(1.0, 0.58, 0.14);
        vec3 coreCol = vec3(1.0, 0.93, 0.72);
        vec3 col = mix(outerCol, midCol, smoothstep(0.18, 0.65, tongue));
        col = mix(col, coreCol, smoothstep(0.62, 0.96, tongue * (1.0 - y * 0.5)));
        float alpha = clamp(tongue * 0.95, 0.0, 1.0);
        gl_FragColor = vec4(col * (1.15 + alpha * 0.55), alpha);
      }
    `,
  });
}

function createMistMaterial(opacity: number, tintHex: string, driftSpeed: number, phase: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: opacity },
      uTint: { value: new THREE.Color(tintHex) },
      uSpeed: { value: driftSpeed },
      uPhase: { value: phase },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uTint;
      uniform float uSpeed;
      uniform float uPhase;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.5;
        for (int i = 0; i < 3; i++) {
          v += amp * noise(p);
          p *= 2.04;
          amp *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float sqDist = max(abs(p.x), abs(p.y));
        float rad = length(p);
        // Keep the entire 8x8 board & coordinate border strictly clear (0 alpha inside +/-7.5m).
        float innerClear = smoothstep(0.32, 0.49, sqDist);
        float outerFade = 1.0 - smoothstep(0.68, 1.0, max(rad, sqDist));
        float mask = innerClear * outerFade;
        if (mask <= 0.004) discard;

        vec2 uv1 = p * 2.6 + vec2(uTime * uSpeed + uPhase, -uTime * uSpeed * 0.45);
        vec2 uv2 = p * 4.1 + vec2(-uTime * uSpeed * 0.65, uTime * uSpeed * 0.52 + uPhase);
        float wisp = smoothstep(0.28, 0.82, fbm(uv1) * 0.62 + fbm(uv2) * 0.38);
        float alpha = mask * wisp * uOpacity;
        if (alpha <= 0.004) discard;
        gl_FragColor = vec4(uTint, alpha);
      }
    `,
  });
}

function createEmberMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uViewportHeight: { value: 780.0 },
    },
    vertexShader: `
      attribute float aSize;
      attribute float aAlpha;
      attribute vec3 aColor;
      varying float vAlpha;
      varying vec3 vColor;
      uniform float uViewportHeight;
      void main() {
        vAlpha = aAlpha;
        vColor = aColor;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float dist = max(0.8, -mv.z);
        gl_PointSize = clamp((aSize * uViewportHeight) / dist, 1.2, 18.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        if (vAlpha <= 0.008) discard;
        vec2 d = gl_PointCoord - vec2(0.5);
        float r = length(d) * 2.0;
        if (r >= 1.0) discard;
        float glow = pow(max(1.0 - r, 0.0001), 2.2);
        vec3 col = mix(vColor, vec3(1.0, 0.94, 0.78), glow * 0.55);
        gl_FragColor = vec4(col * (1.15 + glow * 0.4), glow * vAlpha);
      }
    `,
  });
}

/**
 * Gothic Cathedral Ruins sanctuary arena around the 8x8 Souls Chess board:
 * - 3-tier stepped obsidian sanctuary dais with aged bronze trim
 * - 4 weathered gothic corner ruins/pillars positioned safely outside the ±7.4 pan area
 * - 4 flickering iron corner braziers with warm firelight & GPU-pooled rising embers (zero per-frame allocations)
 * - 2 subtle low-lying cathedral floor mist planes masked away from the playable board tiles
 */
export function createArenaEnv(): ArenaEnv {
  const group = new THREE.Group();
  group.name = "cathedral_ruins_arena";

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  // === Shared Procedural Materials ===
  const obsidianTex = trackTex(createObsidianTexture("#1a1720", "#0b090f", 313));
  const pillarStoneTex = trackTex(createObsidianTexture("#2d2a33", "#121017", 521));

  const daisMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: obsidianTex,
      roughness: 0.74,
      metalness: 0.22,
    }),
  );
  const daisTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7c5e3a,
      roughness: 0.40,
      metalness: 0.80,
      emissive: 0x1e0e04,
      emissiveIntensity: 0.26,
    }),
  );
  const pillarMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: pillarStoneTex,
      roughness: 0.86,
      metalness: 0.08,
    }),
  );
  const pillarDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e1b24,
      roughness: 0.90,
      metalness: 0.12,
    }),
  );
  const ironMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a272e,
      roughness: 0.56,
      metalness: 0.78,
    }),
  );

  // === 1. Stepped Dark Obsidian Sanctuary Dais ===
  const tierSpecs = [
    { size: 16.2, height: 0.16, centerY: -0.16, trimOuter: 8.10, trimInner: 7.98, trimY: -0.078 },
    { size: 18.6, height: 0.16, centerY: -0.24, trimOuter: 9.30, trimInner: 9.18, trimY: -0.158 },
    { size: 21.4, height: 0.16, centerY: -0.32, trimOuter: 10.70, trimInner: 10.56, trimY: -0.238 },
  ];

  for (const tier of tierSpecs) {
    const slab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(tier.size, tier.height, tier.size)), daisMat);
    slab.position.y = tier.centerY;
    group.add(slab);

    const trim = new THREE.Mesh(trackGeo(createSquareOutlineGeometry(tier.trimOuter, tier.trimInner)), daisTrimMat);
    trim.position.y = tier.trimY;
    group.add(trim);
  }

  // Low outer corner bastions & subtle crumbled gothic edge curbs (safely outside ±10.7)
  const curbGeo = trackGeo(new THREE.BoxGeometry(3.6, 0.44, 0.52));
  const curbCapGeo = trackGeo(new THREE.BoxGeometry(3.85, 0.10, 0.64));
  const curbCoords: ReadonlyArray<{ x: number; z: number; rotY: number }> = [
    { x: -4.2, z: -11.35, rotY: 0 },
    { x: 4.2, z: -11.35, rotY: 0 },
    { x: -11.35, z: -4.0, rotY: Math.PI / 2 },
    { x: 11.35, z: -4.0, rotY: Math.PI / 2 },
  ];
  for (const c of curbCoords) {
    const block = new THREE.Mesh(curbGeo, pillarMat);
    block.position.set(c.x, -0.02, c.z);
    block.rotation.y = c.rotY;
    group.add(block);

    const cap = new THREE.Mesh(curbCapGeo, pillarDarkMat);
    cap.position.set(c.x, 0.24, c.z);
    cap.rotation.y = c.rotY;
    group.add(cap);
  }

  // === 2. Four Weathered Gothic Corner Ruins / Pillars ===
  const plinthGeo = trackGeo(new THREE.BoxGeometry(2.55, 0.58, 2.55));
  const collarGeo = trackGeo(new THREE.CylinderGeometry(1.06, 1.24, 0.42, 8));
  const colonnetteGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.21, 1.0, 6));
  const shaftGeo = trackGeo(new THREE.CylinderGeometry(0.76, 0.88, 1.0, 8));
  const rubbleGeo = trackGeo(new THREE.BoxGeometry(0.78, 0.34, 0.62));
  const capShardGeo = trackGeo(new THREE.BoxGeometry(0.92, 0.52, 0.86));
  const ribGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.68, 1.55));

  for (const spec of PILLAR_SPECS) {
    const rnd = mulberry32(spec.seed);
    const pGroup = new THREE.Group();
    pGroup.position.set(spec.x, -0.34, spec.z);

    // Base plinth + beveled octagonal collar
    const plinth = new THREE.Mesh(plinthGeo, pillarDarkMat);
    plinth.position.y = 0.29;
    pGroup.add(plinth);

    const collar = new THREE.Mesh(collarGeo, pillarMat);
    collar.position.y = 0.78;
    collar.rotation.y = Math.PI / 8;
    pGroup.add(collar);

    // Main clustered gothic shaft
    const shaftH = spec.height;
    const shaft = new THREE.Mesh(shaftGeo, pillarMat);
    shaft.scale.set(1, shaftH, 1);
    shaft.position.y = 0.98 + shaftH * 0.5;
    shaft.rotation.y = Math.PI / 8;
    pGroup.add(shaft);

    // 4 engaged gothic colonnettes around shaft
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      const colH = shaftH * (0.72 + rnd() * 0.28);
      const col = new THREE.Mesh(colonnetteGeo, pillarDarkMat);
      col.scale.set(1, colH, 1);
      col.position.set(Math.cos(ang) * 0.78, 0.98 + colH * 0.5, Math.sin(ang) * 0.78);
      pGroup.add(col);
    }

    // Broken jagged top stones / weathered gothic crown
    const topY = 0.98 + shaftH;
    for (let s = 0; s < 3; s++) {
      const shard = new THREE.Mesh(capShardGeo, pillarMat);
      const ang = rnd() * Math.PI * 2;
      shard.position.set(
        Math.cos(ang) * (0.24 + rnd() * 0.22),
        topY + 0.14 + rnd() * 0.26,
        Math.sin(ang) * (0.24 + rnd() * 0.22),
      );
      shard.rotation.set((rnd() - 0.5) * 0.28, rnd() * Math.PI, (rnd() - 0.5) * 0.28);
      shard.scale.set(0.6 + rnd() * 0.65, 0.65 + rnd() * 0.85, 0.6 + rnd() * 0.65);
      pGroup.add(shard);
    }

    // Tall rear ruins get ruined arch springers curving outward/sideways (never toward board center)
    if (spec.hasArchRib) {
      const dirX = spec.x < 0 ? 1 : -1;
      const rib = new THREE.Mesh(ribGeo, pillarDarkMat);
      rib.position.set(dirX * 0.85, topY - 0.55, 0);
      rib.rotation.order = "YXZ";
      rib.rotation.y = Math.PI / 2;
      rib.rotation.x = dirX * 0.48;
      pGroup.add(rib);

      const rib2 = new THREE.Mesh(ribGeo, pillarMat);
      rib2.position.set(0, topY - 0.92, 0.78);
      rib2.rotation.x = 0.42;
      pGroup.add(rib2);
    }

    // Fallen rubble slabs around pillar base (pushed away from inner dais corner)
    for (let r = 0; r < 3; r++) {
      const rubble = new THREE.Mesh(rubbleGeo, r % 2 === 0 ? pillarMat : pillarDarkMat);
      const outAng = Math.atan2(spec.z, spec.x) + (rnd() - 0.5) * 2.2;
      const dist = 1.65 + rnd() * 0.85;
      rubble.position.set(Math.cos(outAng) * dist, 0.16, Math.sin(outAng) * dist);
      rubble.rotation.set((rnd() - 0.5) * 0.18, rnd() * Math.PI, (rnd() - 0.5) * 0.18);
      rubble.scale.set(0.6 + rnd() * 0.8, 0.65 + rnd() * 0.9, 0.6 + rnd() * 0.7);
      pGroup.add(rubble);
    }

    group.add(pGroup);
  }

  // === 3. Four Flickering Iron Corner Braziers ===
  const brazierPadGeo = trackGeo(new THREE.BoxGeometry(1.55, 0.22, 1.55));
  const tripodLegGeo = trackGeo(new THREE.BoxGeometry(0.10, 1.05, 0.10));
  const braceRingGeo = trackGeo(new THREE.TorusGeometry(0.32, 0.032, 6, 12));
  braceRingGeo.rotateX(Math.PI / 2);
  const bowlGeo = trackGeo(new THREE.CylinderGeometry(0.56, 0.26, 0.30, 10));
  const coalGeo = trackGeo(new THREE.CylinderGeometry(0.45, 0.36, 0.09, 8));
  const flameQuadGeo = trackGeo(new THREE.PlaneGeometry(0.76, 1.18, 1, 5));
  flameQuadGeo.translate(0, 0.54, 0);

  const braziers: BrazierState[] = [];
  BRAZIER_POSITIONS.forEach(([bx, bz], idx) => {
    const phase = idx * 1.73 + 0.4;
    const bGroup = new THREE.Group();
    bGroup.position.set(bx, -0.16, bz);

    const pad = new THREE.Mesh(brazierPadGeo, pillarDarkMat);
    pad.position.y = 0.11;
    bGroup.add(pad);

    // 3 forged iron tripod legs
    for (let l = 0; l < 3; l++) {
      const ang = (l / 3) * Math.PI * 2 + Math.PI / 6;
      const leg = new THREE.Mesh(tripodLegGeo, ironMat);
      leg.position.set(Math.cos(ang) * 0.30, 0.68, Math.sin(ang) * 0.30);
      leg.rotation.order = "YXZ";
      leg.rotation.y = -ang + Math.PI / 2;
      leg.rotation.x = 0.16;
      bGroup.add(leg);
    }

    const ring = new THREE.Mesh(braceRingGeo, ironMat);
    ring.position.y = 0.62;
    bGroup.add(ring);

    const bowl = new THREE.Mesh(bowlGeo, ironMat);
    bowl.position.y = 1.18;
    bGroup.add(bowl);

    const coalMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2b1206,
        emissive: 0xff5a12,
        emissiveIntensity: 1.55,
        roughness: 0.72,
        metalness: 0.18,
      }),
    );
    const coals = new THREE.Mesh(coalGeo, coalMat);
    coals.position.y = 1.32;
    bGroup.add(coals);

    // Crossed billboard-feel shader flame planes (reads cleanly from any yaw/tilt)
    const flameMat = trackMat(createFlameMaterial(phase));
    for (let f = 0; f < 3; f++) {
      const flame = new THREE.Mesh(flameQuadGeo, flameMat);
      flame.position.y = 1.28;
      flame.rotation.y = (f * Math.PI) / 3;
      bGroup.add(flame);
    }

    // Warm local bonfire PointLight touching the obsidian dais & pillars
    const light = new THREE.PointLight(0xff8e36, 12.5, 15.5, 1.85);
    light.position.set(0, 1.92, 0);
    bGroup.add(light);

    group.add(bGroup);
    braziers.push({
      light,
      flameMat,
      coalMat,
      baseX: bx,
      baseY: 1.24,
      baseZ: bz,
      phase,
    });
  });

  // === 4. GPU-Pooled Rising Brazier Embers (Single Points draw call, zero per-frame allocations) ===
  const emberPositions = new Float32Array(TOTAL_EMBERS * 3);
  const emberSizes = new Float32Array(TOTAL_EMBERS);
  const emberAlphas = new Float32Array(TOTAL_EMBERS);
  const emberColors = new Float32Array(TOTAL_EMBERS * 3);

  const emberRnd = mulberry32(9001);
  const emberPool: EmberParticle[] = Array.from({ length: TOTAL_EMBERS }, (_, i) => {
    const brazierIdx = i % BRAZIER_POSITIONS.length;
    const isHot = emberRnd() > 0.35;
    emberColors[i * 3] = 1.0;
    emberColors[i * 3 + 1] = isHot ? 0.56 + emberRnd() * 0.24 : 0.32 + emberRnd() * 0.16;
    emberColors[i * 3 + 2] = isHot ? 0.14 + emberRnd() * 0.12 : 0.04;
    const life = 1.7 + emberRnd() * 1.9;
    return {
      brazierIdx,
      age: emberRnd() * life,
      life,
      angle: emberRnd() * Math.PI * 2,
      radius: 0.06 + emberRnd() * 0.36,
      riseSpeed: 0.85 + emberRnd() * 1.05,
      swirlFreq: 1.4 + emberRnd() * 2.2,
      swirlAmp: 0.12 + emberRnd() * 0.22,
      size: 0.12 + emberRnd() * 0.16,
    };
  });

  const emberGeo = trackGeo(new THREE.BufferGeometry());
  const posAttr = new THREE.BufferAttribute(emberPositions, 3);
  const sizeAttr = new THREE.BufferAttribute(emberSizes, 1);
  const alphaAttr = new THREE.BufferAttribute(emberAlphas, 1);
  const colorAttr = new THREE.BufferAttribute(emberColors, 3);
  emberGeo.setAttribute("position", posAttr);
  emberGeo.setAttribute("aSize", sizeAttr);
  emberGeo.setAttribute("aAlpha", alphaAttr);
  emberGeo.setAttribute("aColor", colorAttr);

  const emberMat = trackMat(createEmberMaterial());
  const emberPoints = new THREE.Points(emberGeo, emberMat);
  emberPoints.frustumCulled = false;
  group.add(emberPoints);

  // === 5. Subtle Low-Lying Cathedral Floor Mist (Masked out of the 8x8 board) ===
  const mistMatLow = trackMat(createMistMaterial(0.24, "#5d6278", 0.028, 0.0));
  const mistLow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(48, 48)), mistMatLow);
  mistLow.rotation.x = -Math.PI / 2;
  mistLow.position.y = -0.14;
  group.add(mistLow);

  const mistMatHigh = trackMat(createMistMaterial(0.16, "#7b6c6a", -0.021, 3.1));
  const mistHigh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(52, 52)), mistMatHigh);
  mistHigh.rotation.x = -Math.PI / 2;
  mistHigh.position.y = 0.24;
  group.add(mistHigh);

  const updateEmbers = (dt: number, viewportHeightPx?: number) => {
    if (viewportHeightPx && viewportHeightPx > 0) {
      emberMat.uniforms.uViewportHeight.value = viewportHeightPx;
    }
    for (let i = 0; i < TOTAL_EMBERS; i++) {
      const e = emberPool[i];
      e.age += dt;
      if (e.age >= e.life) {
        e.age %= e.life;
      }
      const p = e.age / e.life;
      const b = braziers[e.brazierIdx];
      const swirlX = Math.sin(e.age * e.swirlFreq + e.angle) * e.swirlAmp * (0.35 + p);
      const swirlZ = Math.cos(e.age * e.swirlFreq * 0.85 + e.angle) * e.swirlAmp * (0.35 + p);
      emberPositions[i * 3] = b.baseX + Math.cos(e.angle) * e.radius * (1 - p * 0.35) + swirlX;
      emberPositions[i * 3 + 1] = b.baseY + e.age * e.riseSpeed;
      emberPositions[i * 3 + 2] = b.baseZ + Math.sin(e.angle) * e.radius * (1 - p * 0.35) + swirlZ;

      const fadeIn = Math.min(1, p / 0.14);
      const fadeOut = Math.pow(1 - p, 1.45);
      emberAlphas[i] = fadeIn * fadeOut * 0.92;
      emberSizes[i] = e.size * (1.0 - p * 0.45);
    }
    posAttr.needsUpdate = true;
    sizeAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
  };

  // Seed initial ember positions immediately so frame 0 looks alive
  updateEmbers(0, 780);

  return {
    group,

    update(elapsedSec: number, dt: number, viewportHeightPx?: number) {
      for (let i = 0; i < braziers.length; i++) {
        const b = braziers[i];
        const flicker =
          0.84 +
          0.12 * Math.sin(elapsedSec * 7.3 + b.phase) +
          0.07 * Math.sin(elapsedSec * 16.9 + b.phase * 1.7) +
          0.04 * Math.cos(elapsedSec * 27.1 + b.phase * 0.6);
        b.light.intensity = 12.5 * flicker;
        b.coalMat.emissiveIntensity = 1.45 * flicker;
        b.flameMat.uniforms.uTime.value = elapsedSec;
        b.flameMat.uniforms.uFlicker.value = flicker;
      }

      mistMatLow.uniforms.uTime.value = elapsedSec;
      mistMatHigh.uniforms.uTime.value = elapsedSec;
      updateEmbers(dt, viewportHeightPx);
    },

    getInfo(): ArenaEnvInfo {
      return {
        pillars: PILLAR_SPECS.length,
        braziers: BRAZIER_POSITIONS.length,
        emberCount: TOTAL_EMBERS,
        mistLayers: 2,
        minPillarClearance: Math.min(...PILLAR_SPECS.map((p) => Math.max(Math.abs(p.x), Math.abs(p.z)))),
        minBrazierClearance: Math.min(...BRAZIER_POSITIONS.map(([x, z]) => Math.max(Math.abs(x), Math.abs(z)))),
      };
    },

    dispose() {
      group.removeFromParent();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
