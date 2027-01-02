import * as THREE from "three";

export interface ArenaEnvInfo {
  pillars: number;
  braziers: number;
  emberCount: number;
  ashMoteCount: number;
  fallenSwords: number;
  banners: number;
  candleClusters: number;
  godRayPlanes: number;
  roseWindowZ: number;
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

interface AshMote {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  phase: number;
  swirl: number;
  size: number;
  baseAlpha: number;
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

const FALLEN_SWORD_SPECS: ReadonlyArray<{
  x: number;
  z: number;
  rotY: number;
  tiltX: number;
  tiltZ: number;
  scale: number;
}> = [
  { x: -10.5, z: -3.1, rotY: 0.52, tiltX: 0.24, tiltZ: -0.18, scale: 1.05 },
  { x: 10.7, z: -2.6, rotY: -0.84, tiltX: -0.22, tiltZ: 0.16, scale: 0.96 },
  { x: -10.9, z: 3.4, rotY: 1.25, tiltX: 0.18, tiltZ: 0.22, scale: 0.92 },
  { x: 10.4, z: 3.9, rotY: -1.35, tiltX: -0.20, tiltZ: -0.14, scale: 1.08 },
  { x: -6.4, z: -12.6, rotY: 0.32, tiltX: 0.28, tiltZ: 0.12, scale: 1.15 },
  { x: 6.7, z: -12.4, rotY: -0.46, tiltX: 0.22, tiltZ: -0.24, scale: 1.04 },
];

const BANNER_SPECS: ReadonlyArray<{
  x: number;
  z: number;
  side: "white" | "black";
  rotY: number;
  height: number;
  phase: number;
}> = [
  { x: -11.9, z: -7.2, side: "black", rotY: 0.36, height: 5.4, phase: 0.4 },
  { x: 11.9, z: -7.2, side: "black", rotY: -0.36, height: 5.4, phase: 1.9 },
  { x: -11.9, z: 6.8, side: "white", rotY: 0.42, height: 4.5, phase: 3.1 },
  { x: 11.9, z: 6.8, side: "white", rotY: -0.42, height: 4.5, phase: 4.7 },
];

const CANDLE_CLUSTER_POSITIONS: ReadonlyArray<readonly [number, number, number]> = [
  [-8.05, -0.07, -8.35],
  [8.05, -0.07, -8.35],
  [-8.35, -0.07, 8.05],
  [8.35, -0.07, 8.05],
  [-5.75, -0.07, -10.85],
  [5.75, -0.07, -10.85],
];

const ROSE_WINDOW_Z = -17.5;
const EMBERS_PER_BRAZIER = 22;
const TOTAL_EMBERS = BRAZIER_POSITIONS.length * EMBERS_PER_BRAZIER;
const TOTAL_ASH_MOTES = 120;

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

    for (let i = 0; i < 190; i++) {
      const x = rnd() * 256;
      const y = rnd() * 256;
      const r = 6 + rnd() * 28;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const lighter = rnd() > 0.48;
      g.addColorStop(0, lighter ? "rgba(218, 210, 198, 0.052)" : "rgba(0, 0, 0, 0.16)");
      g.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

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

    ctx.strokeStyle = "rgba(8, 7, 12, 0.58)";
    for (let c = 0; c < 10; c++) {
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

/**
 * Procedural 512x512 shattered gothic stained-glass rose window behind Rank 8:
 * radial stone/lead wheel tracery, jewel-toned moonlit shards, and jagged broken panes.
 */
function createShatteredRoseWindowTexture(): THREE.CanvasTexture {
  const S = 512;
  const cx = S * 0.5;
  const cy = S * 0.5;
  const R = 236;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, S, S);

  // Outer carved stone ring
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fillStyle = "#16141d";
  ctx.fill();

  // 12 stained-glass gothic petals (several shattered/missing for ruined look)
  const shattered = new Set([1, 4, 5, 9]);
  const palette = ["#2d558f", "#6a3a7a", "#9c5e28", "#234a78", "#7d262c", "#3a6ea8"];
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI * 2;
    const a1 = ((i + 1) / 12) * Math.PI * 2;
    const mid = (a0 + a1) * 0.5;

    if (shattered.has(i)) {
      // Jagged glass shards clinging to outer rim with empty dark night hole in center
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a0) * 64, cy + Math.sin(a0) * 64);
      ctx.lineTo(cx + Math.cos(mid) * 102, cy + Math.sin(mid) * 102);
      ctx.lineTo(cx + Math.cos(a1) * 64, cy + Math.sin(a1) * 64);
      ctx.closePath();
      ctx.fillStyle = "rgba(86, 134, 210, 0.42)";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, R - 18, a0 + 0.04, a1 - 0.04);
      ctx.lineTo(cx + Math.cos(a1 - 0.08) * (R - 58), cy + Math.sin(a1 - 0.08) * (R - 58));
      ctx.lineTo(cx + Math.cos(mid) * (R - 36), cy + Math.sin(mid) * (R - 36));
      ctx.lineTo(cx + Math.cos(a0 + 0.08) * (R - 64), cy + Math.sin(a0 + 0.08) * (R - 64));
      ctx.closePath();
      ctx.fillStyle = palette[i % palette.length];
      ctx.globalAlpha = 0.65;
      ctx.fill();
      ctx.restore();
      continue;
    }

    const grad = ctx.createRadialGradient(cx, cy, 24, cx, cy, R - 14);
    grad.addColorStop(0, "#d8e9ff");
    grad.addColorStop(0.28, palette[i % palette.length]);
    grad.addColorStop(0.84, palette[(i + 2) % palette.length]);
    grad.addColorStop(1, "#161826");

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R - 16, a0 + 0.02, a1 - 0.02);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Inner gothic lancet highlight
    ctx.beginPath();
    ctx.arc(cx + Math.cos(mid) * 145, cy + Math.sin(mid) * 145, 22, 0, Math.PI * 2);
    ctx.fillStyle = i % 2 === 0 ? "rgba(182, 220, 255, 0.45)" : "rgba(255, 194, 112, 0.36)";
    ctx.fill();
  }

  // Central moonlit oculus
  const coreG = ctx.createRadialGradient(cx, cy, 6, cx, cy, 58);
  coreG.addColorStop(0, "#e6f2ff");
  coreG.addColorStop(0.5, "#6a98dc");
  coreG.addColorStop(1, "#1b243b");
  ctx.beginPath();
  ctx.arc(cx, cy, 58, 0, Math.PI * 2);
  ctx.fillStyle = coreG;
  ctx.fill();

  // Heavy lead/stone tracery spokes & concentric rings
  ctx.strokeStyle = "#110f17";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, R - 8, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(cx, cy, 178, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, 60, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 6;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 58, cy + Math.sin(a) * 58);
    ctx.lineTo(cx + Math.cos(a) * (R - 10), cy + Math.sin(a) * (R - 10));
    ctx.stroke();
  }

  // Punch transparent night-sky openings inside shattered panes
  ctx.globalCompositeOperation = "destination-out";
  for (const idx of shattered) {
    const mid = ((idx + 0.5) / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(mid) * 136, cy + Math.sin(mid) * 136, 30, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Procedural tattered heraldic banner texture (Ashen Order gold/crimson vs Abyssal Legion cobalt/slate).
 */
function createBannerTexture(side: "white" | "black"): THREE.CanvasTexture {
  const W = 256;
  const H = 512;
  const rnd = mulberry32(side === "white" ? 4111 : 8221);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, W, H);

  // Tattered cloth silhouette
  ctx.beginPath();
  ctx.moveTo(18, 0);
  ctx.lineTo(W - 18, 0);
  ctx.lineTo(W - 14, H * 0.72);
  ctx.lineTo(W - 36, H * 0.88);
  ctx.lineTo(W - 62, H * 0.74);
  ctx.lineTo(W * 0.56, H * 0.96);
  ctx.lineTo(W * 0.44, H * 0.79);
  ctx.lineTo(54, H * 0.92);
  ctx.lineTo(30, H * 0.75);
  ctx.lineTo(16, H * 0.82);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, 0, 0, H);
  if (side === "white") {
    grad.addColorStop(0, "#4c1b14");
    grad.addColorStop(0.55, "#3a1511");
    grad.addColorStop(1, "#1e0c0a");
  } else {
    grad.addColorStop(0, "#12233d");
    grad.addColorStop(0.55, "#0d192c");
    grad.addColorStop(1, "#080d17");
  }
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.save();
  ctx.clip();

  // Weathered cloth grime & scorched streaks
  for (let i = 0; i < 65; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const r = 12 + rnd() * 34;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rnd() > 0.5 ? "rgba(0,0,0,0.22)" : "rgba(255,240,210,0.06)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Side gold / silver trim stripes
  ctx.fillStyle = side === "white" ? "rgba(218, 164, 78, 0.72)" : "rgba(110, 174, 232, 0.68)";
  ctx.fillRect(28, 0, 7, H);
  ctx.fillRect(W - 35, 0, 7, H);

  // Heraldic crest sigil (Ashen Solar Crown vs Abyssal Eclipse)
  ctx.strokeStyle = side === "white" ? "rgba(242, 194, 108, 0.85)" : "rgba(128, 198, 255, 0.82)";
  ctx.lineWidth = 6;
  const cx = W * 0.5;
  const cy = H * 0.36;
  ctx.beginPath();
  ctx.arc(cx, cy, 46, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  if (side === "white") {
    // Sunburst diamond & spear
    ctx.moveTo(cx, cy - 72);
    ctx.lineTo(cx, cy + 72);
    ctx.moveTo(cx - 32, cy);
    ctx.lineTo(cx, cy - 32);
    ctx.lineTo(cx + 32, cy);
    ctx.lineTo(cx, cy + 32);
    ctx.closePath();
  } else {
    // Abyssal crescent & inverted spire
    ctx.arc(cx + 12, cy, 34, 0.6, Math.PI * 2 - 0.6);
    ctx.moveTo(cx, cy - 68);
    ctx.lineTo(cx, cy + 76);
  }
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBannerMaterial(tex: THREE.Texture, phase: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: tex },
      uTime: { value: 0 },
      uPhase: { value: phase },
    },
    vertexShader: `
      varying vec2 vUv;
      varying float vShade;
      uniform float uTime;
      uniform float uPhase;
      void main() {
        vUv = uv;
        vec3 p = position;
        float hang = 1.0 - uv.y;
        float wave = sin(uTime * 2.1 + uPhase + hang * 4.2 + p.x * 1.4) * 0.14 * hang * hang;
        float flutter = cos(uTime * 3.8 + uPhase * 1.3 + hang * 7.5) * 0.045 * hang;
        p.z += wave + flutter;
        p.x += sin(uTime * 1.5 + uPhase + hang * 2.4) * 0.03 * hang;
        vShade = 0.78 + 0.22 * (0.5 + 0.5 * cos(uTime * 2.1 + uPhase + hang * 4.2));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying float vShade;
      uniform sampler2D uMap;
      void main() {
        vec4 texel = texture2D(uMap, vUv);
        if (texel.a < 0.35) discard;
        gl_FragColor = vec4(texel.rgb * vShade, texel.a);
      }
    `,
  });
}

function createGodRayMaterial(phase: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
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
      uniform float uPhase;
      void main() {
        float x = abs(vUv.x * 2.0 - 1.0);
        float beam = pow(max(0.0, 1.0 - x), 2.1);
        float topFade = smoothstep(1.0, 0.78, vUv.y);
        float bottomFade = smoothstep(0.0, 0.55, vUv.y);
        float shimmer = 0.86 + 0.14 * sin(uTime * 0.65 + uPhase + vUv.y * 3.0);
        float alpha = beam * topFade * bottomFade * 0.135 * shimmer;
        if (alpha <= 0.002) discard;
        vec3 col = mix(vec3(0.46, 0.64, 0.94), vec3(0.76, 0.86, 1.0), vUv.y * 0.6);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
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

function createAshMoteMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uViewportHeight: { value: 780.0 },
    },
    vertexShader: `
      attribute float aSize;
      attribute float aAlpha;
      varying float vAlpha;
      uniform float uViewportHeight;
      void main() {
        vAlpha = aAlpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float dist = max(1.0, -mv.z);
        gl_PointSize = clamp((aSize * uViewportHeight) / dist, 1.0, 9.5);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.005) discard;
        vec2 d = gl_PointCoord - vec2(0.5);
        float r = length(d) * 2.0;
        if (r >= 1.0) discard;
        float soft = pow(max(1.0 - r, 0.0), 1.6);
        gl_FragColor = vec4(0.78, 0.75, 0.72, soft * vAlpha);
      }
    `,
  });
}

/**
 * Gritty Ruined Cathedral Sanctuary around the 8x8 Souls Chess board:
 * - 3-tier stepped obsidian sanctuary dais with tarnished bronze trim
 * - Towering ruined gothic nave arches & shattered stained-glass rose window behind Rank 8 (z = -17.5)
 *   with 3 subtle moonlit volumetric god-ray planes (6 tris)
 * - 4 weathered gothic corner ruins/pillars + scattered masonry rubble
 * - 6 fallen rusted greatswords planted into outer flagstones
 * - 4 tattered wind-sway Ashen/Abyssal heraldic banners
 * - 6 melted cathedral wax candle clusters
 * - 4 flickering iron corner braziers with GPU-pooled rising embers
 * - 120 GPU-pooled drifting ash motes + 2 subtle floor mist layers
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
      roughness: 0.76,
      metalness: 0.22,
    }),
  );
  const daisTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7c5e3a,
      roughness: 0.42,
      metalness: 0.78,
      emissive: 0x1e0e04,
      emissiveIntensity: 0.26,
    }),
  );
  const pillarMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: pillarStoneTex,
      roughness: 0.88,
      metalness: 0.08,
    }),
  );
  const pillarDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e1b24,
      roughness: 0.92,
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
  const rustedSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x52453e,
      roughness: 0.72,
      metalness: 0.76,
    }),
  );
  const gripLeatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x231915,
      roughness: 0.90,
      metalness: 0.10,
    }),
  );
  const waxMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd9ccb2,
      roughness: 0.84,
      metalness: 0.02,
      emissive: 0x3b220a,
      emissiveIntensity: 0.18,
    }),
  );
  const candleFlameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffd27a,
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

  // Low outer gothic edge curbs (outside ±10.7)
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

    const plinth = new THREE.Mesh(plinthGeo, pillarDarkMat);
    plinth.position.y = 0.29;
    pGroup.add(plinth);

    const collar = new THREE.Mesh(collarGeo, pillarMat);
    collar.position.y = 0.78;
    collar.rotation.y = Math.PI / 8;
    pGroup.add(collar);

    const shaftH = spec.height;
    const shaft = new THREE.Mesh(shaftGeo, pillarMat);
    shaft.scale.set(1, shaftH, 1);
    shaft.position.y = 0.98 + shaftH * 0.5;
    shaft.rotation.y = Math.PI / 8;
    pGroup.add(shaft);

    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      const colH = shaftH * (0.72 + rnd() * 0.28);
      const col = new THREE.Mesh(colonnetteGeo, pillarDarkMat);
      col.scale.set(1, colH, 1);
      col.position.set(Math.cos(ang) * 0.78, 0.98 + colH * 0.5, Math.sin(ang) * 0.78);
      pGroup.add(col);
    }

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

  // === 3. Towering Ruined Gothic Arches & Shattered Stained-Glass Rose Window Behind Rank 8 (z = -17.5) ===
  const naveGroup = new THREE.Group();
  naveGroup.name = "ruined_cathedral_nave_wall";
  naveGroup.position.set(0, -0.34, ROSE_WINDOW_Z);

  const navePierGeo = trackGeo(new THREE.BoxGeometry(1.75, 1.0, 1.85));
  const naveWallLowGeo = trackGeo(new THREE.BoxGeometry(22.5, 4.4, 1.15));
  const naveLintelGeo = trackGeo(new THREE.BoxGeometry(4.8, 1.1, 1.25));
  const archSegmentGeo = trackGeo(new THREE.BoxGeometry(1.55, 0.85, 1.28));

  // Ruined lower sanctuary back wall below the rose window
  const backWallLow = new THREE.Mesh(naveWallLowGeo, pillarDarkMat);
  backWallLow.position.set(0, 1.9, 0);
  naveGroup.add(backWallLow);

  // 4 towering cathedral nave piers framing the central rose bay and broken side lancets
  const navePierSpecs = [
    { x: -10.8, h: 10.2 },
    { x: -4.85, h: 12.6 },
    { x: 4.85, h: 12.2 },
    { x: 10.8, h: 9.6 },
  ];
  for (const np of navePierSpecs) {
    const pier = new THREE.Mesh(navePierGeo, pillarMat);
    pier.scale.set(1, np.h, 1);
    pier.position.set(np.x, np.h * 0.5, 0);
    naveGroup.add(pier);

    // Jagged crumbled crown stones atop each ruined nave pier
    const crown = new THREE.Mesh(capShardGeo, pillarDarkMat);
    crown.position.set(np.x, np.h + 0.3, 0);
    crown.scale.set(1.3, 1.1, 1.2);
    crown.rotation.z = np.x < 0 ? 0.14 : -0.18;
    naveGroup.add(crown);
  }

  // Pointed gothic arch ribs crowning the central rose window
  const archPoints: ReadonlyArray<{ x: number; y: number; rotZ: number }> = [
    { x: -4.1, y: 10.6, rotZ: 0.92 },
    { x: -2.9, y: 11.9, rotZ: 0.62 },
    { x: -1.4, y: 12.8, rotZ: 0.30 },
    { x: 0.0, y: 13.1, rotZ: 0.02 },
    { x: 1.5, y: 12.7, rotZ: -0.32 },
    { x: 3.1, y: 11.6, rotZ: -0.68 },
    { x: 4.1, y: 10.4, rotZ: -0.94 },
  ];
  for (const ap of archPoints) {
    const seg = new THREE.Mesh(archSegmentGeo, pillarMat);
    seg.position.set(ap.x, ap.y, 0.12);
    seg.rotation.z = ap.rotZ;
    naveGroup.add(seg);
  }

  // Broken side arch springers on left & right bays
  const leftArch = new THREE.Mesh(naveLintelGeo, pillarDarkMat);
  leftArch.position.set(-7.9, 8.6, 0);
  leftArch.rotation.z = 0.24;
  naveGroup.add(leftArch);

  const rightArch = new THREE.Mesh(naveLintelGeo, pillarDarkMat);
  rightArch.position.set(7.8, 8.1, 0);
  rightArch.rotation.z = -0.28;
  naveGroup.add(rightArch);

  // Shattered stained-glass rose window centered cleanly below the top HUD in default Board view
  const roseTex = trackTex(createShatteredRoseWindowTexture());
  const roseMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: roseTex,
      emissiveMap: roseTex,
      emissive: 0x8bb6f8,
      emissiveIntensity: 0.95,
      transparent: true,
      alphaTest: 0.15,
      roughness: 0.32,
      metalness: 0.15,
      side: THREE.DoubleSide,
    }),
  );
  const roseWindow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(6.8, 6.8)), roseMat);
  roseWindow.position.set(0, 7.9, 0.08);
  naveGroup.add(roseWindow);

  // 3 subtle moonlit volumetric god-ray planes (3 x 2 = 6 tris total!) slanting from the rose window
  const godRayGeo = trackGeo(new THREE.PlaneGeometry(3.4, 14.2, 1, 1));
  const godRayMats: THREE.ShaderMaterial[] = [];
  const godRayConfigs: ReadonlyArray<{ x: number; rotY: number; rotZ: number; phase: number }> = [
    { x: -2.0, rotY: 0.18, rotZ: -0.14, phase: 0.0 },
    { x: 0.0, rotY: 0.0, rotZ: 0.0, phase: 2.1 },
    { x: 2.0, rotY: -0.18, rotZ: 0.14, phase: 4.2 },
  ];
  for (const cfg of godRayConfigs) {
    const mat = trackMat(createGodRayMaterial(cfg.phase));
    godRayMats.push(mat);
    const ray = new THREE.Mesh(godRayGeo, mat);
    ray.position.set(cfg.x, 4.5, 3.6);
    ray.rotation.order = "YXZ";
    ray.rotation.y = cfg.rotY;
    ray.rotation.x = 0.56;
    ray.rotation.z = cfg.rotZ;
    naveGroup.add(ray);
  }

  group.add(naveGroup);

  // === 4. Six Fallen Rusted Greatswords Planted in Outer Flagstones ===
  const swordBladeGeo = trackGeo(new THREE.BoxGeometry(0.11, 1.82, 0.026));
  const swordGuardGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.065, 0.068));
  const swordGripGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.036, 0.42, 6));
  const swordPommelGeo = trackGeo(new THREE.OctahedronGeometry(0.065, 0));

  for (const sw of FALLEN_SWORD_SPECS) {
    const sg = new THREE.Group();
    sg.position.set(sw.x, -0.34, sw.z);
    sg.rotation.order = "YXZ";
    sg.rotation.y = sw.rotY;
    sg.rotation.x = sw.tiltX;
    sg.rotation.z = sw.tiltZ;
    sg.scale.setScalar(sw.scale);

    // Blade driven ~0.4m into stone flagstones, hilt rising heroically above
    const blade = new THREE.Mesh(swordBladeGeo, rustedSteelMat);
    blade.position.y = 0.62;
    const guard = new THREE.Mesh(swordGuardGeo, ironMat);
    guard.position.y = 1.52;
    const grip = new THREE.Mesh(swordGripGeo, gripLeatherMat);
    grip.position.y = 1.76;
    const pommel = new THREE.Mesh(swordPommelGeo, rustedSteelMat);
    pommel.position.y = 2.00;

    sg.add(blade, guard, grip, pommel);
    group.add(sg);
  }

  // === 5. Scattered Masonry Rubble on Outer Flagstones ===
  const rubbleRnd = mulberry32(6047);
  const rubbleRingCount = 16;
  const rubbleDrumGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.50, 0.64, 7));
  for (let i = 0; i < rubbleRingCount; i++) {
    const ang = (i / rubbleRingCount) * Math.PI * 2 + (rubbleRnd() - 0.5) * 0.25;
    const dist = 12.2 + rubbleRnd() * 3.8;
    const rx = Math.cos(ang) * dist;
    const rz = Math.sin(ang) * dist;
    const useDrum = i % 4 === 0;
    const piece = new THREE.Mesh(useDrum ? rubbleDrumGeo : rubbleGeo, i % 2 === 0 ? pillarMat : pillarDarkMat);
    piece.position.set(rx, -0.22 + rubbleRnd() * 0.14, rz);
    piece.rotation.set(
      useDrum ? Math.PI * 0.44 + (rubbleRnd() - 0.5) * 0.2 : (rubbleRnd() - 0.5) * 0.28,
      rubbleRnd() * Math.PI * 2,
      (rubbleRnd() - 0.5) * 0.24,
    );
    const sc = 0.65 + rubbleRnd() * 0.85;
    piece.scale.set(sc, 0.7 + rubbleRnd() * 0.7, sc);
    group.add(piece);
  }

  // === 6. Four Tattered Wind-Sway Ashen & Abyssal Banners ===
  const whiteBannerTex = trackTex(createBannerTexture("white"));
  const blackBannerTex = trackTex(createBannerTexture("black"));
  const bannerPoleGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.072, 1.0, 6));
  const bannerCrossbarGeo = trackGeo(new THREE.CylinderGeometry(0.038, 0.038, 1.56, 6));
  bannerCrossbarGeo.rotateZ(Math.PI / 2);
  const bannerClothGeo = trackGeo(new THREE.PlaneGeometry(1.38, 3.2, 4, 12));
  bannerClothGeo.translate(0, -1.6, 0);

  const bannerMats: THREE.ShaderMaterial[] = [];
  for (const bs of BANNER_SPECS) {
    const bGroup = new THREE.Group();
    bGroup.position.set(bs.x, -0.34, bs.z);
    bGroup.rotation.y = bs.rotY;

    const pole = new THREE.Mesh(bannerPoleGeo, ironMat);
    pole.scale.set(1, bs.height, 1);
    pole.position.y = bs.height * 0.5;
    bGroup.add(pole);

    const crossbar = new THREE.Mesh(bannerCrossbarGeo, ironMat);
    crossbar.position.y = bs.height - 0.22;
    bGroup.add(crossbar);

    const mat = trackMat(createBannerMaterial(bs.side === "white" ? whiteBannerTex : blackBannerTex, bs.phase));
    bannerMats.push(mat);
    const cloth = new THREE.Mesh(bannerClothGeo, mat);
    cloth.position.set(0, bs.height - 0.24, 0.04);
    bGroup.add(cloth);

    group.add(bGroup);
  }

  // === 7. Cathedral Wax Candle Clusters ===
  const candleBodyGeo = trackGeo(new THREE.CylinderGeometry(0.052, 0.062, 1.0, 6));
  const candleTipGeo = trackGeo(new THREE.ConeGeometry(0.034, 0.11, 5));
  const candleRnd = mulberry32(3319);
  const candleFlameMeshes: Array<{ mesh: THREE.Mesh; phase: number; baseY: number }> = [];

  for (let ci = 0; ci < CANDLE_CLUSTER_POSITIONS.length; ci++) {
    const [cx, cy, cz] = CANDLE_CLUSTER_POSITIONS[ci];
    const cGroup = new THREE.Group();
    cGroup.position.set(cx, cy, cz);
    const count = 4;
    for (let k = 0; k < count; k++) {
      const ang = (k / count) * Math.PI * 2 + candleRnd() * 0.5;
      const rad = 0.06 + candleRnd() * 0.20;
      const h = 0.22 + candleRnd() * 0.34;
      const lx = Math.cos(ang) * rad;
      const lz = Math.sin(ang) * rad;

      const body = new THREE.Mesh(candleBodyGeo, waxMat);
      body.scale.set(1, h, 1);
      body.position.set(lx, h * 0.5, lz);
      cGroup.add(body);

      const flame = new THREE.Mesh(candleTipGeo, candleFlameMat);
      flame.position.set(lx, h + 0.065, lz);
      cGroup.add(flame);
      candleFlameMeshes.push({ mesh: flame, phase: ci * 1.9 + k * 2.3, baseY: h + 0.065 });
    }
    group.add(cGroup);
  }

  // === 8. Four Flickering Iron Corner Braziers ===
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

    const flameMat = trackMat(createFlameMaterial(phase));
    for (let f = 0; f < 3; f++) {
      const flame = new THREE.Mesh(flameQuadGeo, flameMat);
      flame.position.y = 1.28;
      flame.rotation.y = (f * Math.PI) / 3;
      bGroup.add(flame);
    }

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

  // === 9. GPU-Pooled Rising Brazier Embers (Single Points draw call) ===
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

  // === 10. 120 GPU-Pooled Drifting Cathedral Ash Motes (Single Points draw call) ===
  const ashPositions = new Float32Array(TOTAL_ASH_MOTES * 3);
  const ashSizes = new Float32Array(TOTAL_ASH_MOTES);
  const ashAlphas = new Float32Array(TOTAL_ASH_MOTES);
  const ashRnd = mulberry32(4242);

  const ashPool: AshMote[] = Array.from({ length: TOTAL_ASH_MOTES }, () => ({
    x: (ashRnd() - 0.5) * 30.0,
    y: 0.3 + ashRnd() * 10.5,
    z: -16.5 + ashRnd() * 29.0,
    vx: 0.18 + ashRnd() * 0.24,
    vy: -0.14 - ashRnd() * 0.22,
    vz: (ashRnd() - 0.5) * 0.18,
    phase: ashRnd() * Math.PI * 2,
    swirl: 0.22 + ashRnd() * 0.38,
    size: 0.08 + ashRnd() * 0.11,
    baseAlpha: 0.24 + ashRnd() * 0.34,
  }));

  const ashGeo = trackGeo(new THREE.BufferGeometry());
  const ashPosAttr = new THREE.BufferAttribute(ashPositions, 3);
  const ashSizeAttr = new THREE.BufferAttribute(ashSizes, 1);
  const ashAlphaAttr = new THREE.BufferAttribute(ashAlphas, 1);
  ashGeo.setAttribute("position", ashPosAttr);
  ashGeo.setAttribute("aSize", ashSizeAttr);
  ashGeo.setAttribute("aAlpha", ashAlphaAttr);

  const ashMat = trackMat(createAshMoteMaterial());
  const ashPoints = new THREE.Points(ashGeo, ashMat);
  ashPoints.frustumCulled = false;
  group.add(ashPoints);

  // === 11. Subtle Low-Lying Cathedral Floor Mist (Masked out of the 8x8 board) ===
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

  const updateAshMotes = (elapsedSec: number, dt: number, viewportHeightPx?: number) => {
    if (viewportHeightPx && viewportHeightPx > 0) {
      ashMat.uniforms.uViewportHeight.value = viewportHeightPx;
    }
    for (let i = 0; i < TOTAL_ASH_MOTES; i++) {
      const m = ashPool[i];
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.z += m.vz * dt;
      if (m.y < 0.25) m.y = 10.8;
      if (m.x > 15.5) m.x = -15.5;
      if (m.z > 13.0) m.z = -16.5;
      if (m.z < -16.5) m.z = 13.0;

      ashPositions[i * 3] = m.x + Math.sin(elapsedSec * 0.7 + m.phase) * m.swirl;
      ashPositions[i * 3 + 1] = m.y;
      ashPositions[i * 3 + 2] = m.z + Math.cos(elapsedSec * 0.6 + m.phase) * m.swirl;
      ashSizes[i] = m.size;
      const heightFade = Math.min(1, (m.y - 0.2) / 1.4) * Math.min(1, (11.0 - m.y) / 1.6);
      ashAlphas[i] = m.baseAlpha * Math.max(0, heightFade);
    }
    ashPosAttr.needsUpdate = true;
    ashSizeAttr.needsUpdate = true;
    ashAlphaAttr.needsUpdate = true;
  };

  updateEmbers(0, 780);
  updateAshMotes(0, 0, 780);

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

      for (let i = 0; i < bannerMats.length; i++) {
        bannerMats[i].uniforms.uTime.value = elapsedSec;
      }
      for (let i = 0; i < godRayMats.length; i++) {
        godRayMats[i].uniforms.uTime.value = elapsedSec;
      }
      for (let i = 0; i < candleFlameMeshes.length; i++) {
        const cf = candleFlameMeshes[i];
        const s = 0.86 + 0.22 * Math.sin(elapsedSec * 11.4 + cf.phase);
        cf.mesh.scale.set(0.92, s, 0.92);
        cf.mesh.position.y = cf.baseY + (s - 1.0) * 0.03;
      }

      mistMatLow.uniforms.uTime.value = elapsedSec;
      mistMatHigh.uniforms.uTime.value = elapsedSec;
      updateEmbers(dt, viewportHeightPx);
      updateAshMotes(elapsedSec, dt, viewportHeightPx);
    },

    getInfo(): ArenaEnvInfo {
      return {
        pillars: PILLAR_SPECS.length,
        braziers: BRAZIER_POSITIONS.length,
        emberCount: TOTAL_EMBERS,
        ashMoteCount: TOTAL_ASH_MOTES,
        fallenSwords: FALLEN_SWORD_SPECS.length,
        banners: BANNER_SPECS.length,
        candleClusters: CANDLE_CLUSTER_POSITIONS.length,
        godRayPlanes: godRayConfigs.length,
        roseWindowZ: ROSE_WINDOW_Z,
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
