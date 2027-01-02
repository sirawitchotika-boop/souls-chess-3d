import * as THREE from "three";

export type AttackVFXStyle = "k" | "q" | "r" | "b" | "n" | "p";

export interface VFXHandle {
  group: THREE.Group;
  resetCombat: () => void;
  prepareStrike: (pieceType: AttackVFXStyle, targetX: number, targetZ: number, strikeYaw: number) => void;
  triggerEpicImpact: (
    x: number,
    y: number,
    z: number,
    strikeYaw: number,
    heavy?: boolean,
    pieceType?: AttackVFXStyle,
  ) => void;
  update: (
    globalT: number,
    dt: number,
    animName: string,
    clipT: number,
    bladeBase: THREE.Vector3,
    bladeTip: THREE.Vector3,
    originX: number,
    originZ?: number,
    customImpactTime?: number,
    cameraQuat?: THREE.Quaternion,
  ) => void;
  dispose: () => void;
}

const TRAIL_MAX_RINGS = 28;
const TRAIL_LIFETIME = 0.24; // slightly richer slash persistence for dramatic movie arcs
const MAX_IMPACT_SPARKS = 84;
const ROOK_SHARD_COUNT = 14;

interface TrailRing {
  base: THREE.Vector3;
  tip: THREE.Vector3;
  power: number;
  age: number;
}

interface ImpactSpark {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
}

function makeRibbonMaterial(coreHex: string, innerHex: string, outerHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uCore: { value: new THREE.Color(coreHex) },
      uInner: { value: new THREE.Color(innerHex) },
      uOuter: { value: new THREE.Color(outerHex) },
      uTime: { value: 0 },
    },
    vertexShader: `
      attribute float aPower;
      varying vec2 vUv;
      varying float vPower;
      void main() {
        vUv = uv;
        vPower = aPower;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying float vPower;
      uniform vec3 uCore, uInner, uOuter;
      uniform float uTime;

      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){
        vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x),f.y);
      }

      void main() {
        if (vPower <= 0.004) discard;
        // u: 0 = oldest tail -> 1 = live leading blade edge
        // v: 0 = blade base  -> 1 = blazing blade tip
        float u = vUv.x;
        float v = vUv.y;

        float streak = noise(vec2(u * 9.0 - uTime * 11.0, v * 5.0));
        float fine = noise(vec2(u * 20.0 - uTime * 16.0, v * 9.0));

        // Tail fades cleanly to 0, leading edge peaks right behind the live blade
        float along = pow(smoothstep(0.0, 0.82, u), 1.35) * smoothstep(1.0, 0.94, u * 0.99);
        // Inner base feathers softly; outer edge forms a razor-hot arc
        float across = smoothstep(0.0, 0.36, v) * smoothstep(1.0, 0.86, v);
        float hotEdge = smoothstep(0.68, 0.96, v) * smoothstep(1.0, 0.92, v) * smoothstep(0.25, 0.95, u);

        float energy = (0.42 + 0.65 * streak + 0.35 * fine) * across + hotEdge * 1.45;
        float a = clamp(energy * along * vPower, 0.0, 1.0);
        if (a <= 0.003) discard;

        vec3 col = mix(uOuter, uInner, clamp(v * 0.85 + streak * 0.3, 0.0, 1.0));
        col = mix(col, uCore, clamp(hotEdge * 0.9 + pow(u, 3.0) * v * 0.55, 0.0, 1.0));
        gl_FragColor = vec4(col * (1.15 + hotEdge * 0.95) * a, a);
      }
    `,
  });
}

function makeEmberMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uViewportHeight: { value: 900.0 },
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aAlpha;
      varying vec3 vColor;
      varying float vAlpha;
      uniform float uViewportHeight;
      void main() {
        vColor = aColor;
        vAlpha = aAlpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(0.35, -mvPosition.z);
        float projScale = uViewportHeight * 0.5 * projectionMatrix[1][1];
        gl_PointSize = clamp(aSize * projScale / dist, 0.0, 56.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.001) discard;
        vec2 d = gl_PointCoord - vec2(0.5);
        float r = length(d) * 2.0;
        if (r >= 1.0) discard;
        // Crisp luminous ember core + soft outer halo fading smoothly to exact zero at r = 1
        float core = exp(-r * r * 11.0);
        float halo = pow(1.0 - r, 2.4) * 0.55;
        float glow = clamp(core + halo, 0.0, 1.0);
        vec3 col = mix(vColor, vec3(1.0, 0.97, 0.90), core * 0.45);
        float alpha = glow * vAlpha;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });
}

function rand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function windowEnvelope(t: number, tStart: number, tPeakIn: number, tPeakOut: number, tEnd: number): number {
  if (t <= tStart || t >= tEnd) return 0;
  return smoothstep(tStart, tPeakIn, t) * (1.0 - smoothstep(tPeakOut, tEnd, t));
}

export function createCombatVFX(side: "white" | "black"): VFXHandle {
  const isA = side === "white";
  const group = new THREE.Group();

  // Dynamic particle cloud (32 weapon blade embers + 36 ambient crypt embers + 44 live impact sparks)
  const count = 32 + 36 + MAX_IMPACT_SPARKS;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const alphas = new Float32Array(count);

  const ptGeo = new THREE.BufferGeometry();
  ptGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  ptGeo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  ptGeo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  ptGeo.setAttribute("aAlpha", new THREE.BufferAttribute(alphas, 1));

  const ptMat = makeEmberMaterial();
  const points = new THREE.Points(ptGeo, ptMat);
  points.frustumCulled = false;
  group.add(points);

  // Live 3D Blade-Swept Slash Ribbon (triangle strip driven directly by bladeBase -> bladeTip)
  const maxVerts = TRAIL_MAX_RINGS * 2;
  const ribPos = new Float32Array(maxVerts * 3);
  const ribUv = new Float32Array(maxVerts * 2);
  const ribPow = new Float32Array(maxVerts);
  const ribIdx: number[] = [];
  for (let i = 0; i < TRAIL_MAX_RINGS - 1; i++) {
    const k = i * 2;
    ribIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const ribGeo = new THREE.BufferGeometry();
  ribGeo.setAttribute("position", new THREE.BufferAttribute(ribPos, 3));
  ribGeo.setAttribute("uv", new THREE.BufferAttribute(ribUv, 2));
  ribGeo.setAttribute("aPower", new THREE.BufferAttribute(ribPow, 1));
  ribGeo.setIndex(ribIdx);
  ribGeo.setDrawRange(0, 0);

  const ribMat = makeRibbonMaterial(
    isA ? "#fff5cf" : "#e8fbff",
    isA ? "#ffaa33" : "#62c8ff",
    isA ? "#d93604" : "#5638e8",
  );
  const ribbonMesh = new THREE.Mesh(ribGeo, ribMat);
  ribbonMesh.frustumCulled = false;
  group.add(ribbonMesh);

  // Impact-synced feathered radial Ground Shockwave
  const shockMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uCore: { value: new THREE.Color(isA ? "#ffdf9e" : "#ccf4ff") },
      uOuter: { value: new THREE.Color(isA ? "#ff5c12" : "#3c8cff") },
      uAlpha: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 uCore, uOuter;
      uniform float uAlpha, uTime;
      void main() {
        if (uAlpha <= 0.002) discard;
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r >= 1.0 || r <= 0.35) discard;
        // Soft inner wake + bright expanding leading rim fading smoothly to 0 at r = 1.0
        float ring = smoothstep(0.38, 0.84, r) * smoothstep(1.0, 0.88, r);
        float rim = smoothstep(0.74, 0.89, r) * smoothstep(1.0, 0.90, r);
        float ang = atan(p.y, p.x);
        float ripple = 0.78 + 0.22 * sin(ang * 10.0 + uTime * 9.0);
        float a = clamp((ring * 0.65 + rim * 0.95) * ripple * uAlpha, 0.0, 1.0);
        vec3 col = mix(uOuter, uCore, clamp(rim * 0.9, 0.0, 1.0));
        gl_FragColor = vec4(col * (1.1 + rim * 0.7) * a, a);
      }
    `,
  });
  const shockMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), shockMat);
  shockMesh.rotation.x = -Math.PI / 2;
  shockMesh.position.y = 0.095;
  shockMesh.visible = false;
  group.add(shockMesh);

  // Secondary outer expanding arena energy wave (creates multi-ring movie shockwave depth)
  const outerShockMat = shockMat.clone();
  const outerShockMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7), outerShockMat);
  outerShockMesh.rotation.x = -Math.PI / 2;
  outerShockMesh.position.y = 0.085;
  outerShockMesh.visible = false;
  group.add(outerShockMesh);

  // 3D Expanding Crescent Slash Energy Wave (Elden Ring / FFXVI wide energy arc around the strike)
  const crescentMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uCore: { value: new THREE.Color(isA ? "#fff7da" : "#eefcff") },
      uInner: { value: new THREE.Color(isA ? "#ffae38" : "#5ac8ff") },
      uOuter: { value: new THREE.Color(isA ? "#e03806" : "#5c36ee") },
      uAlpha: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 uCore, uInner, uOuter;
      uniform float uAlpha, uTime;
      void main() {
        if (uAlpha <= 0.002) discard;
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0 || r < 0.25) discard;
        // Forward-facing crescent arc centered along +Y in plane UV
        float ang = atan(p.x, p.y);
        float arcMask = smoothstep(1.55, 0.25, abs(ang));
        float innerCut = 0.44 + 0.26 * (1.0 - arcMask);
        float band = smoothstep(innerCut, 0.84, r) * smoothstep(1.0, 0.86, r);
        float hotEdge = smoothstep(0.76, 0.91, r) * smoothstep(1.0, 0.90, r) * arcMask;
        float wave = 0.82 + 0.18 * sin(ang * 14.0 - uTime * 18.0);
        float a = clamp((band * 0.85 + hotEdge * 1.1) * arcMask * wave * uAlpha, 0.0, 1.0);
        if (a <= 0.003) discard;
        vec3 col = mix(uOuter, uInner, clamp(band * 0.9, 0.0, 1.0));
        col = mix(col, uCore, clamp(hotEdge * 1.1, 0.0, 1.0));
        gl_FragColor = vec4(col * (1.25 + hotEdge * 0.95) * a, a);
      }
    `,
  });
  const crescentMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), crescentMat);
  crescentMesh.visible = false;
  crescentMesh.frustumCulled = false;
  group.add(crescentMesh);

  // Secondary 3D Crescent for King's X-Execution Twin-Crescent & Queen's dual orbital cyclone ring
  const crescentMat2 = crescentMat.clone();
  const crescentMesh2 = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 3.5), crescentMat2);
  crescentMesh2.visible = false;
  crescentMesh2.frustumCulled = false;
  group.add(crescentMesh2);

  // KING SIGNATURE: Forked Sky Lightning Flash Bolt (billboarded vertically on Y)
  const lightningMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uCore: { value: new THREE.Color("#ffffff") },
      uTint: { value: new THREE.Color(isA ? "#ffd26a" : "#7ad8ff") },
      uAlpha: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 uCore, uTint;
      uniform float uAlpha, uTime;
      float hash(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        if (uAlpha <= 0.002) discard;
        float y = vUv.y;
        float x = vUv.x * 2.0 - 1.0;
        float stepSeed = floor(uTime * 34.0);
        float seg = floor(y * 11.0);
        float j0 = (hash(seg + stepSeed * 7.3) - 0.5) * 0.42;
        float j1 = (hash(seg + 1.0 + stepSeed * 7.3) - 0.5) * 0.42;
        float center = mix(j0, j1, fract(y * 11.0)) * (1.0 - abs(y - 0.45) * 0.6);
        float dMain = abs(x - center);
        // Secondary fork branching off mid-bolt
        float forkCenter = center + (y - 0.35) * 0.68;
        float dFork = abs(x - forkCenter);
        float forkMask = smoothstep(0.32, 0.42, y) * smoothstep(0.86, 0.55, y);
        float mainCore = exp(-dMain * 34.0);
        float mainGlow = exp(-dMain * 8.5) * 0.72;
        float forkGlow = exp(-dFork * 24.0) * forkMask * 0.78;
        float vFade = smoothstep(0.0, 0.08, y) * smoothstep(1.0, 0.85, y);
        float flicker = 0.78 + 0.22 * sin(uTime * 95.0);
        float intensity = (mainCore * 1.4 + mainGlow + forkGlow) * vFade * flicker;
        float a = clamp(intensity * uAlpha, 0.0, 1.0);
        if (a <= 0.004) discard;
        vec3 col = mix(uTint, uCore, clamp(mainCore * 1.2 + forkGlow * 0.5, 0.0, 1.0));
        gl_FragColor = vec4(col * 1.55 * a, a);
      }
    `,
  });
  const lightningMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 6.2), lightningMat);
  lightningMesh.visible = false;
  lightningMesh.frustumCulled = false;
  group.add(lightningMesh);

  // QUEEN SIGNATURE: 360-degree Blazing / Void Cyclone Cylinder
  const cycloneMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uCore: { value: new THREE.Color(isA ? "#fff4cc" : "#d8f4ff") },
      uInner: { value: new THREE.Color(isA ? "#ff9224" : "#52b6ff") },
      uOuter: { value: new THREE.Color(isA ? "#b82402" : "#5c2be8") },
      uAlpha: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 uCore, uInner, uOuter;
      uniform float uAlpha, uTime;
      void main() {
        if (uAlpha <= 0.002) discard;
        float ang = vUv.x * 6.2831853;
        float y = vUv.y;
        float helix1 = sin(ang * 3.0 + y * 10.5 - uTime * 22.0);
        float helix2 = sin(ang * 5.0 - y * 7.5 - uTime * 16.0);
        float bands = smoothstep(0.05, 0.92, helix1 * 0.55 + helix2 * 0.45 + 0.38);
        float vMask = smoothstep(0.0, 0.22, y) * smoothstep(1.0, 0.18, y);
        float rim = smoothstep(0.18, 0.45, y) * smoothstep(0.85, 0.42, y);
        float a = clamp((bands * 0.95 + rim * 0.35) * vMask * uAlpha, 0.0, 1.0);
        if (a <= 0.004) discard;
        vec3 col = mix(uOuter, uInner, clamp(bands * 0.85, 0.0, 1.0));
        col = mix(col, uCore, clamp(pow(bands, 2.2) * 0.85, 0.0, 1.0));
        gl_FragColor = vec4(col * 1.35 * a, a);
      }
    `,
  });
  const cycloneGeo = new THREE.CylinderGeometry(1.55, 0.88, 2.35, 24, 1, true);
  const cycloneMesh = new THREE.Mesh(cycloneGeo, cycloneMat);
  cycloneMesh.visible = false;
  cycloneMesh.frustumCulled = false;
  group.add(cycloneMesh);

  // ROOK SIGNATURE: Glowing Seismic Crater (radial magma/obsidian fissure cracks on stone floor)
  const craterMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uCore: { value: new THREE.Color(isA ? "#fff2b8" : "#c4e8ff") },
      uHot: { value: new THREE.Color(isA ? "#ff6814" : "#448eff") },
      uOuter: { value: new THREE.Color(isA ? "#991a00" : "#4622c8") },
      uAlpha: { value: 0 },
      uProgress: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 uCore, uHot, uOuter;
      uniform float uAlpha, uProgress;
      void main() {
        if (uAlpha <= 0.002) discard;
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);
        // 7 jagged radiating seismic fracture cracks
        float spokes = abs(sin(ang * 3.5 + sin(r * 14.0) * 0.45));
        float crack = smoothstep(0.16, 0.015, spokes) * smoothstep(uProgress + 0.08, uProgress - 0.15, r) * (1.0 - r * 0.65);
        float ring = smoothstep(0.15, 0.46, r) * smoothstep(0.75, 0.46, r) * 0.55;
        float pitCore = exp(-r * r * 10.0) * 0.95;
        float energy = clamp(crack * 1.4 + ring + pitCore, 0.0, 1.6);
        float a = clamp(energy * smoothstep(1.0, 0.72, r) * uAlpha, 0.0, 1.0);
        if (a <= 0.004) discard;
        vec3 col = mix(uOuter, uHot, clamp(energy * 0.7, 0.0, 1.0));
        col = mix(col, uCore, clamp(pitCore * 0.9 + crack * 0.55, 0.0, 1.0));
        gl_FragColor = vec4(col * 1.35 * a, a);
      }
    `,
  });
  const craterMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 3.8), craterMat);
  craterMesh.rotation.x = -Math.PI / 2;
  craterMesh.position.y = 0.052;
  craterMesh.visible = false;
  group.add(craterMesh);

  // ROOK SIGNATURE: 14 Pooled 3D Erupting Magma / Obsidian Shards (zero runtime allocations)
  const shardGeo = new THREE.OctahedronGeometry(0.17, 0);
  const shardMat = new THREE.MeshStandardMaterial({
    color: isA ? 0x3b2218 : 0x161c2e,
    roughness: 0.52,
    metalness: 0.35,
    emissive: isA ? 0xff5a12 : 0x3a8bff,
    emissiveIntensity: 1.65,
  });
  interface ShardState {
    mesh: THREE.Mesh;
    active: boolean;
    vx: number;
    vy: number;
    vz: number;
    rx: number;
    ry: number;
    rz: number;
    age: number;
    life: number;
    baseScale: number;
  }
  const rookShards: ShardState[] = Array.from({ length: ROOK_SHARD_COUNT }, () => {
    const m = new THREE.Mesh(shardGeo, shardMat);
    m.visible = false;
    group.add(m);
    return { mesh: m, active: false, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, age: 0, life: 0.75, baseScale: 1 };
  });

  // BISHOP SIGNATURE: Glowing Cathedral Ground Sigil + Vertical Smite Beam
  const sigilMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uCore: { value: new THREE.Color(isA ? "#fff7d6" : "#dcf6ff") },
      uTint: { value: new THREE.Color(isA ? "#ffba42" : "#5cb8ff") },
      uOuter: { value: new THREE.Color(isA ? "#c84b08" : "#5534e6") },
      uAlpha: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 uCore, uTint, uOuter;
      uniform float uAlpha, uTime;
      void main() {
        if (uAlpha <= 0.002) discard;
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);
        float outerRing = smoothstep(0.045, 0.008, abs(r - 0.88));
        float innerRing = smoothstep(0.04, 0.008, abs(r - 0.56));
        float runes = smoothstep(0.45, 0.85, sin(ang * 12.0 + uTime * 3.0)) * smoothstep(0.09, 0.02, abs(r - 0.72));
        // Inscribed gothic cathedral 4-point cross + diamond
        float crossLine = (smoothstep(0.055, 0.01, abs(p.x)) + smoothstep(0.055, 0.01, abs(p.y))) * smoothstep(0.88, 0.78, r);
        float diamond = smoothstep(0.05, 0.01, abs(abs(p.x) + abs(p.y) - 0.78));
        float coreGlow = exp(-r * r * 6.5) * 0.75;
        float energy = clamp(outerRing * 1.15 + innerRing + runes * 0.9 + crossLine * 0.65 + diamond * 0.9 + coreGlow, 0.0, 1.6);
        float a = clamp(energy * uAlpha, 0.0, 1.0);
        if (a <= 0.004) discard;
        vec3 col = mix(uOuter, uTint, clamp(energy * 0.75, 0.0, 1.0));
        col = mix(col, uCore, clamp(coreGlow + outerRing * 0.55, 0.0, 1.0));
        gl_FragColor = vec4(col * 1.3 * a, a);
      }
    `,
  });
  const sigilMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.75, 2.75), sigilMat);
  sigilMesh.rotation.x = -Math.PI / 2;
  sigilMesh.position.y = 0.056;
  sigilMesh.visible = false;
  group.add(sigilMesh);

  const smiteBeamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uCore: { value: new THREE.Color("#ffffff") },
      uTint: { value: new THREE.Color(isA ? "#ffc454" : "#64c6ff") },
      uOuter: { value: new THREE.Color(isA ? "#db4806" : "#4e2ce6") },
      uAlpha: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      uniform vec3 uCore, uTint, uOuter;
      uniform float uAlpha, uTime;
      void main() {
        if (uAlpha <= 0.002) discard;
        float facing = abs(dot(normalize(vNormalView), normalize(vViewDir)));
        float core = pow(facing, 2.0);
        float streak = 0.72 + 0.28 * sin(vUv.x * 25.13 + uTime * 14.0) * sin(vUv.y * 14.0 - uTime * 26.0);
        float vFade = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
        float intensity = (core * 1.35 + facing * 0.65) * streak * vFade;
        float a = clamp(intensity * uAlpha, 0.0, 1.0);
        if (a <= 0.004) discard;
        vec3 col = mix(uOuter, uTint, clamp(facing * 0.9, 0.0, 1.0));
        col = mix(col, uCore, clamp(core * 1.15, 0.0, 1.0));
        gl_FragColor = vec4(col * 1.55 * a, a);
      }
    `,
  });
  const smiteBeamGeo = new THREE.CylinderGeometry(0.68, 0.88, 9.5, 20, 1, true);
  const smiteBeamMesh = new THREE.Mesh(smiteBeamGeo, smiteBeamMat);
  smiteBeamMesh.visible = false;
  smiteBeamMesh.frustumCulled = false;
  group.add(smiteBeamMesh);

  // KNIGHT SIGNATURE: Directional 3D Sonic-Boom Mach Cone
  const sonicConeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uCore: { value: new THREE.Color(isA ? "#fff6d8" : "#e6faff") },
      uTint: { value: new THREE.Color(isA ? "#ffaa38" : "#5ec8ff") },
      uOuter: { value: new THREE.Color(isA ? "#cc3404" : "#4436e8") },
      uAlpha: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 uCore, uTint, uOuter;
      uniform float uAlpha, uTime;
      void main() {
        if (uAlpha <= 0.002) discard;
        // vUv.y: 0 = wide trailing rim, 1 = sharp nose tip
        float y = vUv.y;
        float machLip = smoothstep(0.0, 0.25, y) * smoothstep(0.62, 0.18, y);
        float nose = smoothstep(0.55, 0.96, y) * smoothstep(1.0, 0.90, y) * 0.85;
        float ribs = 0.78 + 0.22 * sin(vUv.x * 31.4 - uTime * 22.0);
        float a = clamp((machLip * 1.15 + nose) * ribs * uAlpha, 0.0, 1.0);
        if (a <= 0.004) discard;
        vec3 col = mix(uOuter, uTint, clamp(y * 0.8 + machLip * 0.4, 0.0, 1.0));
        col = mix(col, uCore, clamp(machLip * 0.85 + nose * 0.8, 0.0, 1.0));
        gl_FragColor = vec4(col * 1.45 * a, a);
      }
    `,
  });
  const sonicConeGeo = new THREE.ConeGeometry(1.15, 2.45, 22, 1, true);
  // Rotate cone so tip points along +Z (strike forward heading!)
  sonicConeGeo.rotateX(Math.PI / 2);
  const sonicConeMesh = new THREE.Mesh(sonicConeGeo, sonicConeMat);
  sonicConeMesh.visible = false;
  sonicConeMesh.frustumCulled = false;
  group.add(sonicConeMesh);

  // Anamorphic Movie Impact Lens-Flare + Starburst (billboarded to camera right at Hit-Stop)
  const flareMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uCore: { value: new THREE.Color("#ffffff") },
      uTint: { value: new THREE.Color(isA ? "#ffb340" : "#60cbff") },
      uAlpha: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 uCore, uTint;
      uniform float uAlpha;
      void main() {
        if (uAlpha <= 0.002) discard;
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float core = exp(-r * r * 14.0);
        // Wide crisp horizontal anamorphic movie streak
        float streak = exp(-abs(p.y) * 18.0) * exp(-abs(p.x) * 1.9);
        // Subtle vertical & diagonal star spikes
        float vert = exp(-abs(p.x) * 24.0) * exp(-abs(p.y) * 3.6) * 0.72;
        float diag = exp(-abs(p.x * 0.7 - p.y * 0.7) * 20.0) * exp(-r * 3.2) * 0.52;
        float intensity = clamp(core * 1.5 + streak * 1.25 + vert + diag, 0.0, 1.8);
        float a = clamp(intensity * uAlpha, 0.0, 1.0);
        if (a <= 0.003) discard;
        vec3 col = mix(uTint, uCore, clamp(core * 1.1 + streak * 0.45, 0.0, 1.0));
        gl_FragColor = vec4(col * (1.25 + core * 0.85) * a, a);
      }
    `,
  });
  const flareMesh = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 2.6), flareMat);
  flareMesh.visible = false;
  flareMesh.renderOrder = 20;
  flareMesh.frustumCulled = false;
  group.add(flareMesh);

  // Dynamic Clash PointLight (blasts warriors' armor & surrounding stone tiles for 0.55s at impact!)
  const clashLight = new THREE.PointLight(isA ? 0xffd68a : 0x76d0ff, 0, 12.5, 1.7);
  clashLight.visible = false;
  group.add(clashLight);

  const cCore = new THREE.Color(isA ? 0xffe49e : 0xb8f0ff);
  const cHot = new THREE.Color(isA ? 0xff8a24 : 0x58b8ff);
  const cDeep = new THREE.Color(isA ? 0xc82804 : 0x6238e6);
  const cScratch = new THREE.Color();

  // Trail ring history & live spark pool
  const trail: TrailRing[] = [];
  const sparks: ImpactSpark[] = Array.from({ length: MAX_IMPACT_SPARKS }, () => ({
    active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 0.4, size: 0.04,
  }));
  let sparkCursor = 0;
  let sparkSeedCounter = isA ? 11 : 97;

  let hasPrevBlade = false;
  const prevBase = new THREE.Vector3();
  const prevTip = new THREE.Vector3();
  const prevDir = new THREE.Vector3();
  const curDir = new THREE.Vector3();
  const subDir = new THREE.Vector3();
  const subBase = new THREE.Vector3();
  const subTip = new THREE.Vector3();
  const tipVel = new THREE.Vector3();

  let lastClipT = -1;
  let impactTriggered = false;
  let shockAge = -1;
  const shockDuration = isA ? 0.62 : 0.68;
  let epicAge = -1;
  let epicHeavy = false;
  let epicStyle: AttackVFXStyle = "k";
  let epicYaw = 0;
  const epicDuration = 0.76;
  let epicOriginX = 0;
  let epicOriginZ = 0;
  let sigilChargeActive = false;
  let sigilChargeAge = 0;

  const spawnSpark = (
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    life: number, size: number,
  ) => {
    const s = sparks[sparkCursor];
    sparkCursor = (sparkCursor + 1) % MAX_IMPACT_SPARKS;
    s.active = true;
    s.x = x; s.y = y; s.z = z;
    s.vx = vx; s.vy = vy; s.vz = vz;
    s.age = 0;
    s.life = life;
    s.size = size;
  };

  const prepareStrike = (pieceType: AttackVFXStyle, targetX: number, targetZ: number, strikeYaw: number) => {
    epicStyle = pieceType;
    epicYaw = strikeYaw;
    if (pieceType === "b") {
      // Bishop channels a glowing runic ground sigil beneath the defender during staff windup!
      sigilChargeActive = true;
      sigilChargeAge = 0;
      sigilMesh.position.set(targetX, 0.056, targetZ);
      sigilMesh.scale.setScalar(0.55);
      sigilMesh.visible = true;
    } else {
      sigilChargeActive = false;
      sigilMesh.visible = false;
    }
  };

  const triggerEpicImpact = (
    x: number,
    y: number,
    z: number,
    strikeYaw: number,
    heavy = false,
    pieceType: AttackVFXStyle = "k",
  ) => {
    epicAge = 0;
    epicHeavy = heavy;
    epicStyle = pieceType;
    epicYaw = strikeYaw;
    epicOriginX = x;
    epicOriginZ = z;
    shockAge = 0;

    // Hide all signature meshes first, then activate only the attacking class's signature VFX
    crescentMesh.visible = false;
    crescentMesh2.visible = false;
    lightningMesh.visible = false;
    cycloneMesh.visible = false;
    craterMesh.visible = false;
    sigilMesh.visible = false;
    smiteBeamMesh.visible = false;
    sonicConeMesh.visible = false;
    for (let i = 0; i < rookShards.length; i++) {
      rookShards[i].active = false;
      rookShards[i].mesh.visible = false;
    }

    shockMesh.position.set(x, 0.06, z);
    outerShockMesh.position.set(x, 0.055, z);

    // Anamorphic movie flash right at contact point
    flareMesh.position.set(x, Math.max(0.85, y), z);
    flareMesh.visible = true;

    // Dynamic armor-illuminating clash point light
    clashLight.position.set(x, Math.max(1.05, y + 0.35), z);
    clashLight.intensity = pieceType === "k" ? 34 : pieceType === "p" ? 14 : heavy ? 28 : 22;
    clashLight.visible = true;

    const fwdX = Math.sin(strikeYaw);
    const fwdZ = Math.cos(strikeYaw);

    if (pieceType === "k") {
      // KING: Twin-Crescent Execution (criss-cross X) + Forked Sky Lightning Flash
      crescentMesh.position.set(x, Math.max(0.95, y), z);
      crescentMesh.rotation.set(-Math.PI * 0.30, strikeYaw, 0.44);
      crescentMesh.visible = true;

      crescentMesh2.position.set(x, Math.max(0.95, y), z);
      crescentMesh2.rotation.set(-Math.PI * 0.30, strikeYaw, -0.44);
      crescentMesh2.visible = true;

      lightningMesh.position.set(x, 3.1, z);
      lightningMesh.rotation.set(0, strikeYaw, 0);
      lightningMesh.visible = true;
    } else if (pieceType === "q") {
      // QUEEN: 360-degree Blazing / Void Cyclone Ring + twin horizontal orbital slashes
      cycloneMesh.position.set(x, 1.18, z);
      cycloneMesh.scale.set(0.65, 0.85, 0.65);
      cycloneMesh.visible = true;

      crescentMesh.position.set(x, Math.max(0.92, y), z);
      crescentMesh.rotation.set(-Math.PI * 0.5, strikeYaw, 0);
      crescentMesh.visible = true;

      crescentMesh2.position.set(x, Math.max(0.62, y - 0.3), z);
      crescentMesh2.rotation.set(-Math.PI * 0.5, strikeYaw + Math.PI, 0);
      crescentMesh2.visible = true;
    } else if (pieceType === "r") {
      // ROOK: Glowing Seismic Crater + 14 Erupting Magma / Obsidian Shards
      craterMesh.position.set(x, 0.052, z);
      craterMesh.rotation.set(-Math.PI / 2, 0, strikeYaw);
      craterMesh.scale.setScalar(0.55);
      craterMesh.visible = true;

      for (let i = 0; i < rookShards.length; i++) {
        sparkSeedCounter += 3.17;
        const sh = rookShards[i];
        const ang = (i / rookShards.length) * Math.PI * 2 + rand(sparkSeedCounter) * 0.4;
        const rad = 0.20 + rand(sparkSeedCounter + 1.1) * 0.45;
        const outSpd = 1.6 + rand(sparkSeedCounter + 2.3) * 2.4;
        sh.active = true;
        sh.age = 0;
        sh.life = 0.58 + rand(sparkSeedCounter + 3.7) * 0.28;
        sh.baseScale = 0.65 + rand(sparkSeedCounter + 4.9) * 0.85;
        sh.vx = Math.cos(ang) * outSpd;
        sh.vy = 4.2 + rand(sparkSeedCounter + 5.3) * 3.4;
        sh.vz = Math.sin(ang) * outSpd;
        sh.rx = (rand(sparkSeedCounter + 6.1) - 0.5) * 14;
        sh.ry = (rand(sparkSeedCounter + 7.2) - 0.5) * 14;
        sh.rz = (rand(sparkSeedCounter + 8.4) - 0.5) * 14;
        sh.mesh.position.set(x + Math.cos(ang) * rad, 0.14, z + Math.sin(ang) * rad);
        sh.mesh.scale.set(sh.baseScale * 0.85, sh.baseScale * 1.45, sh.baseScale * 0.8);
        sh.mesh.visible = true;
      }
    } else if (pieceType === "b") {
      // BISHOP: Ground Sigil Flare + Towering Vertical Cathedral Smite Beam
      sigilChargeActive = false;
      sigilMesh.position.set(x, 0.056, z);
      sigilMesh.scale.setScalar(1.05);
      sigilMesh.visible = true;

      smiteBeamMesh.position.set(x, 4.75, z);
      smiteBeamMesh.scale.set(1.0, 1.0, 1.0);
      smiteBeamMesh.visible = true;
    } else if (pieceType === "n") {
      // KNIGHT: Directional Sonic-Boom Mach Cone + Barrier Ring + Hoof Sparks
      sonicConeMesh.position.set(x + fwdX * 0.25, Math.max(0.88, y), z + fwdZ * 0.25);
      sonicConeMesh.rotation.set(0, strikeYaw, 0);
      sonicConeMesh.scale.set(0.55, 0.55, 0.65);
      sonicConeMesh.visible = true;

      crescentMesh.position.set(x, Math.max(0.88, y), z);
      crescentMesh.rotation.set(0, strikeYaw, 0);
      crescentMesh.visible = true;
    } else {
      // PAWN: Crisp Steel Spark (lean, sharp, grounded metallic flare — no giant magic dome)
      crescentMesh.position.set(x, Math.max(0.82, y), z);
      crescentMesh.rotation.set(-Math.PI * 0.38, strikeYaw, -0.22);
      crescentMesh.visible = true;
    }

    // Class-tailored spark burst pattern
    if (pieceType === "n") {
      // Knight: directional forward sonic cone + rising hoof sparks
      for (let i = 0; i < 32; i++) {
        sparkSeedCounter += 2.33;
        const spreadA = (rand(sparkSeedCounter) - 0.5) * 1.15;
        const dirA = strikeYaw + spreadA;
        const spd = 2.8 + rand(sparkSeedCounter + 1.4) * 3.8;
        const isHoof = i < 12;
        spawnSpark(
          x + (rand(sparkSeedCounter + 2.1) - 0.5) * 0.5,
          isHoof ? 0.10 : Math.max(0.55, y) + (rand(sparkSeedCounter + 3.2) - 0.5) * 0.45,
          z + (rand(sparkSeedCounter + 4.3) - 0.5) * 0.5,
          Math.sin(dirA) * spd,
          (isHoof ? 2.4 : 1.0) + rand(sparkSeedCounter + 5.1) * 2.4,
          Math.cos(dirA) * spd,
          0.32 + rand(sparkSeedCounter + 6.4) * 0.28,
          0.038 + rand(sparkSeedCounter + 7.2) * 0.032,
        );
      }
    } else if (pieceType === "p") {
      // Pawn: crisp, tight metallic steel spark fan
      for (let i = 0; i < 22; i++) {
        sparkSeedCounter += 2.19;
        const ang = strikeYaw + (rand(sparkSeedCounter) - 0.5) * 2.2;
        const spd = 2.0 + rand(sparkSeedCounter + 1.2) * 2.8;
        spawnSpark(
          x + (rand(sparkSeedCounter + 2.4) - 0.5) * 0.16,
          Math.max(0.75, y) + (rand(sparkSeedCounter + 3.5) - 0.5) * 0.20,
          z + (rand(sparkSeedCounter + 4.6) - 0.5) * 0.16,
          Math.sin(ang) * spd,
          1.2 + rand(sparkSeedCounter + 5.7) * 2.5,
          Math.cos(ang) * spd,
          0.22 + rand(sparkSeedCounter + 6.8) * 0.22,
          0.028 + rand(sparkSeedCounter + 7.9) * 0.022,
        );
      }
    } else {
      // King / Queen / Rook / Bishop: 360-degree swirling ember/light/magma vortex
      const vortexCount = pieceType === "q" || pieceType === "k" ? 38 : 30;
      for (let i = 0; i < vortexCount; i++) {
        sparkSeedCounter += 2.71;
        const ang = (i / vortexCount) * Math.PI * 2 + rand(sparkSeedCounter) * 0.35;
        const rad = pieceType === "b" ? 0.25 + rand(sparkSeedCounter + 1.3) * 0.75 : 0.45 + rand(sparkSeedCounter + 1.3) * 0.95;
        const tangentX = -Math.sin(ang);
        const tangentZ = Math.cos(ang);
        const swirlSpd = (pieceType === "q" ? 3.8 : heavy ? 2.6 : 1.9) + rand(sparkSeedCounter + 2.1) * 1.6;
        const outSpd = (pieceType === "b" ? 0.5 : 1.1) + rand(sparkSeedCounter + 3.4) * 1.5;
        spawnSpark(
          x + Math.cos(ang) * rad,
          0.14 + rand(sparkSeedCounter + 4.7) * (pieceType === "b" ? 1.8 : 0.65),
          z + Math.sin(ang) * rad,
          tangentX * swirlSpd + Math.cos(ang) * outSpd,
          (pieceType === "b" ? 3.6 : 1.6) + rand(sparkSeedCounter + 5.9) * 2.8,
          tangentZ * swirlSpd + Math.sin(ang) * outSpd,
          0.40 + rand(sparkSeedCounter + 6.3) * 0.34,
          (heavy ? 0.052 : 0.044) + rand(sparkSeedCounter + 7.1) * 0.036,
        );
      }
    }
  };

  const resetCombat = () => {
    trail.length = 0;
    ribGeo.setDrawRange(0, 0);
    hasPrevBlade = false;
    lastClipT = -1;
    impactTriggered = false;
    shockAge = -1;
    epicAge = -1;
    sigilChargeActive = false;
    sigilChargeAge = 0;
    shockMesh.visible = false;
    outerShockMesh.visible = false;
    crescentMesh.visible = false;
    crescentMesh2.visible = false;
    lightningMesh.visible = false;
    cycloneMesh.visible = false;
    craterMesh.visible = false;
    sigilMesh.visible = false;
    smiteBeamMesh.visible = false;
    sonicConeMesh.visible = false;
    flareMesh.visible = false;
    clashLight.intensity = 0;
    clashLight.visible = false;
    for (let i = 0; i < rookShards.length; i++) {
      rookShards[i].active = false;
      rookShards[i].mesh.visible = false;
    }
    for (let i = 0; i < sparks.length; i++) sparks[i].active = false;
  };

  return {
    group,
    resetCombat,
    prepareStrike,
    triggerEpicImpact,
    update(globalT, dt, animName, clipT, bladeBase, bladeTip, originX, originZ = 0, customImpactTime, cameraQuat) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      ptMat.uniforms.uViewportHeight.value = Math.max(320, window.innerHeight * dpr);
      ribMat.uniforms.uTime.value = globalT;

      const stepDt = dt > 0 ? Math.min(0.05, dt) : 0;

      // Detect fresh attack restart / rewind
      if (animName === "attack" && lastClipT >= 0 && clipT < lastClipT - 0.15) {
        resetCombat();
      }

      // Compute clip-synced active swing envelope
      let swingGate = 0;
      if (animName === "attack") {
        if (customImpactTime !== undefined) {
          swingGate = windowEnvelope(
            clipT,
            Math.max(0.08, customImpactTime - 0.28),
            Math.max(0.14, customImpactTime - 0.14),
            customImpactTime + 0.18,
            customImpactTime + 0.30,
          );
        } else if (isA) {
          swingGate = windowEnvelope(clipT, 0.70, 0.78, 1.04, 1.14);
        } else {
          const beat1 = windowEnvelope(clipT, 0.24, 0.34, 0.60, 0.70);
          const beat2 = windowEnvelope(clipT, 0.84, 0.94, 1.22, 1.30);
          swingGate = Math.max(beat1 * 0.9, beat2);
        }
      }

      // 1. Update 3D Blade-Swept Slash Ribbon (with arc-preserving subdivision for silky curves at any FPS)
      if (stepDt > 0) {
        for (let i = trail.length - 1; i >= 0; i--) {
          trail[i].age += stepDt;
          if (trail[i].age >= TRAIL_LIFETIME) {
            trail.splice(i, 1);
          }
        }
      }

      let tipSpeed = 0;
      if (hasPrevBlade && stepDt > 0) {
        tipVel.subVectors(bladeTip, prevTip).divideScalar(stepDt);
        tipSpeed = tipVel.length();
      } else {
        tipVel.set(0, 0, 0);
      }

      if (animName === "attack" && swingGate > 0.02) {
        const speedBoost = hasPrevBlade ? smoothstep(2.0, 9.0, tipSpeed) : 1.0;
        const ringPower = swingGate * (0.48 + 0.52 * speedBoost);

        if (hasPrevBlade) {
          const tipMove = bladeTip.distanceTo(prevTip);
          if (tipMove > 0.015) {
            prevDir.subVectors(prevTip, prevBase);
            curDir.subVectors(bladeTip, bladeBase);
            const prevLen = prevDir.length();
            const curLen = curDir.length();
            if (prevLen > 1e-5) prevDir.divideScalar(prevLen);
            if (curLen > 1e-5) curDir.divideScalar(curLen);

            const steps = Math.min(4, Math.max(1, Math.ceil(tipMove / 0.14)));
            for (let s = 1; s <= steps; s++) {
              const f = s / steps;
              subBase.lerpVectors(prevBase, bladeBase, f);
              subDir.lerpVectors(prevDir, curDir, f);
              if (subDir.lengthSq() > 1e-6) subDir.normalize();
              const len = prevLen + (curLen - prevLen) * f;
              subTip.copy(subBase).addScaledVector(subDir, len);
              // Slight tip extension (+8%) makes the leading energy arc read crisply on mobile screens
              subTip.addScaledVector(subDir, len * 0.08);
              trail.push({
                base: subBase.clone(),
                tip: subTip.clone(),
                power: ringPower,
                age: stepDt * (1 - f),
              });
            }
          }
        } else {
          curDir.subVectors(bladeTip, bladeBase);
          const len = curDir.length();
          if (len > 1e-5) curDir.divideScalar(len);
          trail.push({
            base: bladeBase.clone(),
            tip: bladeTip.clone().addScaledVector(curDir, len * 0.08),
            power: ringPower,
            age: 0,
          });
        }

        while (trail.length > TRAIL_MAX_RINGS) {
          trail.shift();
        }

        // Shed sparks off the moving blade during high-velocity cleave
        if (stepDt > 0 && ringPower > 0.55) {
          const emitCount = isA ? 2 : 2;
          for (let e = 0; e < emitCount; e++) {
            sparkSeedCounter += 1.37;
            const along = 0.35 + rand(sparkSeedCounter) * 0.65;
            const px = bladeBase.x + (bladeTip.x - bladeBase.x) * along;
            const py = bladeBase.y + (bladeTip.y - bladeBase.y) * along;
            const pz = bladeBase.z + (bladeTip.z - bladeBase.z) * along;
            const spread = 1.4;
            spawnSpark(
              px, py, pz,
              tipVel.x * 0.22 + (rand(sparkSeedCounter + 1.1) - 0.5) * spread,
              Math.max(0.4, tipVel.y * 0.16 + 0.6 + rand(sparkSeedCounter + 2.3) * 1.4),
              tipVel.z * 0.22 + (rand(sparkSeedCounter + 3.7) - 0.5) * spread,
              0.24 + rand(sparkSeedCounter + 4.9) * 0.22,
              0.032 + rand(sparkSeedCounter + 5.3) * 0.026,
            );
          }
        }

        // Trigger exact impact burst + ground shockwave at the measured strike peak
        const impactTime = customImpactTime ?? (isA ? 0.88 : 1.18);
        if (!impactTriggered && clipT >= impactTime) {
          impactTriggered = true;
          shockAge = 0;

          // Center ground shockwave directly under the strike impact point
          const impactX = isA ? originX + (bladeTip.x - originX) * 0.35 : bladeTip.x;
          const impactZ = isA ? originZ + (bladeTip.z - originZ) * 0.38 : originZ + (bladeTip.z - originZ) * 0.65;
          shockMesh.position.set(impactX, 0.06, impactZ);

          const burstCount = isA ? 22 : 26;
          const bx = isA ? (bladeBase.x + bladeTip.x) * 0.55 : bladeTip.x;
          const by = isA ? Math.max(0.45, (bladeBase.y + bladeTip.y) * 0.5) : Math.max(0.14, bladeTip.y);
          const bz = isA ? (bladeBase.z + bladeTip.z) * 0.55 : bladeTip.z;

          for (let b = 0; b < burstCount; b++) {
            sparkSeedCounter += 2.13;
            const az = rand(sparkSeedCounter + 0.7) * Math.PI * 2;
            const spd = (isA ? 1.4 : 1.8) + rand(sparkSeedCounter + 1.9) * 2.6;
            const up = (isA ? 0.9 : 1.6) + rand(sparkSeedCounter + 3.1) * 2.4;
            spawnSpark(
              bx + (rand(sparkSeedCounter + 4.3) - 0.5) * 0.14,
              by + (rand(sparkSeedCounter + 5.1) - 0.5) * 0.10,
              bz + (rand(sparkSeedCounter + 6.7) - 0.5) * 0.14,
              Math.cos(az) * spd + tipVel.x * (isA ? 0.18 : 0.06),
              up,
              Math.sin(az) * spd + tipVel.z * (isA ? 0.18 : 0.06),
              0.30 + rand(sparkSeedCounter + 7.9) * 0.28,
              0.038 + rand(sparkSeedCounter + 8.3) * 0.034,
            );
          }
        }
      } else if (animName !== "attack") {
        impactTriggered = false;
      }

      // Write ribbon buffer
      const activeRings = trail.length;
      if (activeRings >= 2) {
        for (let i = 0; i < activeRings; i++) {
          const r = trail[i];
          const u = i / (activeRings - 1);
          const lifeFrac = Math.max(0, 1.0 - r.age / TRAIL_LIFETIME);
          const pwr = r.power * Math.pow(lifeFrac, 1.45);
          const v0 = i * 2;
          const v1 = v0 + 1;

          ribPos[v0 * 3] = r.base.x;
          ribPos[v0 * 3 + 1] = r.base.y;
          ribPos[v0 * 3 + 2] = r.base.z;
          ribUv[v0 * 2] = u;
          ribUv[v0 * 2 + 1] = 0;
          ribPow[v0] = pwr;

          ribPos[v1 * 3] = r.tip.x;
          ribPos[v1 * 3 + 1] = r.tip.y;
          ribPos[v1 * 3 + 2] = r.tip.z;
          ribUv[v1 * 2] = u;
          ribUv[v1 * 2 + 1] = 1;
          ribPow[v1] = pwr;
        }
        ribGeo.setDrawRange(0, (activeRings - 1) * 6);
        ribGeo.attributes.position.needsUpdate = true;
        ribGeo.attributes.uv.needsUpdate = true;
        ribGeo.attributes.aPower.needsUpdate = true;
      } else {
        ribGeo.setDrawRange(0, 0);
      }

      // Update ground shockwave expansion + secondary outer wave
      if (shockAge >= 0) {
        if (stepDt > 0) shockAge += stepDt;
        const sp = shockAge / shockDuration;
        if (sp >= 1.0) {
          shockAge = -1;
          shockMesh.visible = false;
          outerShockMesh.visible = false;
        } else {
          shockMesh.visible = true;
          const eased = 1.0 - Math.pow(1.0 - sp, 2.2);
          const sc = 0.50 + eased * (epicHeavy ? 3.1 : 2.45);
          shockMesh.scale.set(sc, sc, 1);
          shockMat.uniforms.uTime.value = globalT;
          shockMat.uniforms.uAlpha.value = smoothstep(0.0, 0.10, sp) * Math.pow(1.0 - sp, 1.45) * 0.92;

          // Slightly delayed wider secondary arena shockwave
          const sp2 = Math.max(0, (shockAge - 0.05) / (shockDuration * 1.15));
          if (sp2 > 0 && sp2 < 1.0) {
            outerShockMesh.visible = true;
            const eased2 = 1.0 - Math.pow(1.0 - sp2, 2.0);
            const sc2 = 0.85 + eased2 * (epicHeavy ? 4.2 : 3.2);
            outerShockMesh.scale.set(sc2, sc2, 1);
            outerShockMat.uniforms.uTime.value = globalT * 1.25;
            outerShockMat.uniforms.uAlpha.value = smoothstep(0.0, 0.14, sp2) * Math.pow(1.0 - sp2, 1.65) * 0.68;
          } else {
            outerShockMesh.visible = false;
          }
        }
      } else {
        shockMesh.visible = false;
        outerShockMesh.visible = false;
      }

      // Bishop pre-impact windup: rotating glowing ground sigil charging beneath target
      if (sigilChargeActive && epicAge < 0) {
        if (stepDt > 0) sigilChargeAge += stepDt;
        const cp = Math.min(1, sigilChargeAge / 0.42);
        sigilMesh.visible = true;
        sigilMesh.rotation.z = globalT * 1.45;
        sigilMesh.scale.setScalar(0.55 + cp * 0.52);
        sigilMat.uniforms.uTime.value = globalT;
        sigilMat.uniforms.uAlpha.value = smoothstep(0.0, 0.25, cp) * 0.85;
      }

      // Update movie-grade class-signature impact burst
      if (epicAge >= 0) {
        if (stepDt > 0) epicAge += stepDt;
        const ep = epicAge / epicDuration;
        if (ep >= 1.0) {
          epicAge = -1;
          crescentMesh.visible = false;
          crescentMesh2.visible = false;
          lightningMesh.visible = false;
          cycloneMesh.visible = false;
          craterMesh.visible = false;
          sigilMesh.visible = false;
          smiteBeamMesh.visible = false;
          sonicConeMesh.visible = false;
          flareMesh.visible = false;
          clashLight.intensity = 0;
          clashLight.visible = false;
          for (let i = 0; i < rookShards.length; i++) {
            rookShards[i].active = false;
            rookShards[i].mesh.visible = false;
          }
        } else {
          // 1. Dynamic clash point-light flash
          const lightFrac = Math.max(0, 1.0 - ep / 0.84);
          const peakLight = epicStyle === "k" ? 34 : epicStyle === "p" ? 14 : epicHeavy ? 28 : 22;
          clashLight.visible = lightFrac > 0.01;
          clashLight.intensity = peakLight * lightFrac * lightFrac;

          const ce = 1.0 - Math.pow(1.0 - ep, 2.3);

          // 2. Class-unique signature VFX updates
          if (epicStyle === "k") {
            // KING: Twin-Crescent Execution (criss-cross X) + Forked Sky Lightning Flash
            const cScale = 0.65 + ce * 2.75;
            const cAlpha = smoothstep(0.0, 0.08, ep) * Math.pow(1.0 - ep, 1.35);
            crescentMesh.visible = true;
            crescentMesh.scale.set(cScale, cScale, 1);
            crescentMat.uniforms.uTime.value = globalT;
            crescentMat.uniforms.uAlpha.value = cAlpha;

            crescentMesh2.visible = true;
            crescentMesh2.scale.set(cScale * 0.94, cScale * 0.94, 1);
            crescentMat2.uniforms.uTime.value = globalT * 1.15;
            crescentMat2.uniforms.uAlpha.value = cAlpha * 0.96;

            const lp = Math.min(1, ep / 0.56);
            if (lp < 1.0) {
              lightningMesh.visible = true;
              lightningMesh.scale.set(0.85 + lp * 0.55, 1.0, 1.0);
              lightningMat.uniforms.uTime.value = globalT;
              lightningMat.uniforms.uAlpha.value = smoothstep(0.0, 0.05, lp) * Math.pow(1.0 - lp, 1.55);
            } else {
              lightningMesh.visible = false;
            }
          } else if (epicStyle === "q") {
            // QUEEN: 360-degree Blazing / Void Cyclone Ring + twin horizontal orbital rings
            cycloneMesh.visible = true;
            cycloneMesh.rotation.y = epicYaw + ep * 9.5;
            const cycR = 0.65 + ce * 1.35;
            const cycH = 0.95 + ep * 0.55;
            cycloneMesh.scale.set(cycR, cycH, cycR);
            cycloneMat.uniforms.uTime.value = globalT;
            cycloneMat.uniforms.uAlpha.value = smoothstep(0.0, 0.09, ep) * Math.pow(1.0 - ep, 1.3) * 0.96;

            const ringScale = 0.72 + ce * 2.55;
            const ringAlpha = smoothstep(0.0, 0.08, ep) * Math.pow(1.0 - ep, 1.35);
            crescentMesh.visible = true;
            crescentMesh.rotation.z = ep * 6.5;
            crescentMesh.scale.set(ringScale, ringScale, 1);
            crescentMat.uniforms.uTime.value = globalT;
            crescentMat.uniforms.uAlpha.value = ringAlpha;

            crescentMesh2.visible = true;
            crescentMesh2.rotation.z = -ep * 7.2;
            crescentMesh2.scale.set(ringScale * 0.85, ringScale * 0.85, 1);
            crescentMat2.uniforms.uTime.value = globalT * 1.2;
            crescentMat2.uniforms.uAlpha.value = ringAlpha * 0.90;
          } else if (epicStyle === "r") {
            // ROOK: Glowing Seismic Crater + 14 Erupting Magma / Obsidian Shards
            craterMesh.visible = true;
            const crScale = 0.65 + ce * 0.95;
            craterMesh.scale.setScalar(crScale);
            craterMat.uniforms.uProgress.value = Math.min(1.0, ep * 2.8);
            craterMat.uniforms.uAlpha.value = smoothstep(0.0, 0.07, ep) * Math.pow(1.0 - ep, 1.25);

            for (let i = 0; i < rookShards.length; i++) {
              const sh = rookShards[i];
              if (!sh.active) continue;
              if (stepDt > 0) {
                sh.age += stepDt;
                if (sh.age >= sh.life) {
                  sh.active = false;
                  sh.mesh.visible = false;
                  continue;
                }
                sh.vy -= 14.5 * stepDt;
                sh.mesh.position.x += sh.vx * stepDt;
                sh.mesh.position.y += sh.vy * stepDt;
                sh.mesh.position.z += sh.vz * stepDt;
                if (sh.mesh.position.y < 0.11) {
                  sh.mesh.position.y = 0.11;
                  sh.vy = Math.abs(sh.vy) * 0.28;
                  sh.vx *= 0.55;
                  sh.vz *= 0.55;
                }
                sh.mesh.rotation.x += sh.rx * stepDt;
                sh.mesh.rotation.y += sh.ry * stepDt;
                sh.mesh.rotation.z += sh.rz * stepDt;
              }
              const sp = sh.age / sh.life;
              const shrink = Math.max(0.01, 1.0 - smoothstep(0.65, 1.0, sp));
              sh.mesh.scale.set(sh.baseScale * 0.85 * shrink, sh.baseScale * 1.45 * shrink, sh.baseScale * 0.8 * shrink);
            }
          } else if (epicStyle === "b") {
            // BISHOP: Glowing Cathedral Ground Sigil + Towering Vertical Smite Beam
            sigilMesh.visible = true;
            sigilMesh.rotation.z = globalT * 2.2;
            sigilMesh.scale.setScalar(1.05 + ce * 0.35);
            sigilMat.uniforms.uTime.value = globalT;
            sigilMat.uniforms.uAlpha.value = smoothstep(0.0, 0.05, ep) * Math.pow(1.0 - ep, 1.25);

            const bp = Math.min(1, ep / 0.84);
            if (bp < 1.0) {
              smiteBeamMesh.visible = true;
              const width = 0.55 + smoothstep(0.0, 0.12, bp) * 0.72 * (1.0 - bp * 0.55);
              smiteBeamMesh.scale.set(width, 1.0, width);
              smiteBeamMat.uniforms.uTime.value = globalT;
              smiteBeamMat.uniforms.uAlpha.value = smoothstep(0.0, 0.06, bp) * Math.pow(1.0 - bp, 1.4);
            } else {
              smiteBeamMesh.visible = false;
            }
          } else if (epicStyle === "n") {
            // KNIGHT: Directional 3D Sonic-Boom Mach Cone + Barrier Ring
            const fwdX = Math.sin(epicYaw);
            const fwdZ = Math.cos(epicYaw);
            sonicConeMesh.visible = true;
            sonicConeMesh.position.x = epicOriginX + fwdX * (0.25 + ce * 1.25);
            sonicConeMesh.position.z = epicOriginZ + fwdZ * (0.25 + ce * 1.25);
            const coneW = 0.55 + ce * 1.25;
            const coneL = 0.72 + ce * 0.95;
            sonicConeMesh.scale.set(coneW, coneW, coneL);
            sonicConeMat.uniforms.uTime.value = globalT;
            sonicConeMat.uniforms.uAlpha.value = smoothstep(0.0, 0.07, ep) * Math.pow(1.0 - ep, 1.4);

            crescentMesh.visible = true;
            const cScale = 0.55 + ce * 1.85;
            crescentMesh.scale.set(cScale, cScale, 1);
            crescentMat.uniforms.uTime.value = globalT;
            crescentMat.uniforms.uAlpha.value = smoothstep(0.0, 0.07, ep) * Math.pow(1.0 - ep, 1.55) * 0.85;
          } else {
            // PAWN: Crisp Steel Spark (lean, quick, focused metallic slash)
            const pp = Math.min(1, ep / 0.65);
            if (pp < 1.0) {
              crescentMesh.visible = true;
              const cScale = 0.45 + pp * 1.25;
              crescentMesh.scale.set(cScale, cScale, 1);
              crescentMat.uniforms.uTime.value = globalT;
              crescentMat.uniforms.uAlpha.value = smoothstep(0.0, 0.08, pp) * Math.pow(1.0 - pp, 1.65) * 0.82;
            } else {
              crescentMesh.visible = false;
            }
          }

          // 3. Billboarded anamorphic horizontal lens-flare (peaks right during Hit-Stop!)
          const fp = Math.min(1, ep / (epicStyle === "p" ? 0.46 : 0.64));
          if (fp < 1.0) {
            flareMesh.visible = true;
            if (cameraQuat) flareMesh.quaternion.copy(cameraQuat);
            const baseScale = epicStyle === "p" ? 0.78 : epicStyle === "k" ? 1.48 : epicHeavy ? 1.32 : 1.08;
            const fScaleX = baseScale * (0.75 + fp * 0.85);
            const fScaleY = baseScale * 0.85 * (1.0 - fp * 0.35);
            flareMesh.scale.set(fScaleX, fScaleY, 1);
            flareMat.uniforms.uAlpha.value = Math.pow(1.0 - fp, 1.7) * (epicStyle === "p" ? 0.88 : 0.96);
          } else {
            flareMesh.visible = false;
          }

          // 4. Swirl boost around impact center during early burst (strongest for Queen's 360 cyclone!)
          if (stepDt > 0 && ep < 0.48 && epicStyle !== "n" && epicStyle !== "p") {
            const swirlGain = epicStyle === "q" ? 7.2 : 3.8;
            for (let i = 0; i < sparks.length; i++) {
              const s = sparks[i];
              if (!s.active) continue;
              const dx = s.x - epicOriginX;
              const dz = s.z - epicOriginZ;
              const r = Math.hypot(dx, dz);
              if (r > 0.15 && r < 2.6) {
                s.vx += (-dz / r) * stepDt * swirlGain;
                s.vz += (dx / r) * stepDt * swirlGain;
              }
            }
          }
        }
      }

      // Save blade state for next frame's velocity & curved subdivision
      prevBase.copy(bladeBase);
      prevTip.copy(bladeTip);
      hasPrevBlade = true;
      lastClipT = animName === "attack" ? clipT : -1;

      // 2. Populate Particle Cloud (blade embers + ambient crypt embers + live impact sparks)
      let idx = 0;
      const setPt = (x: number, y: number, z: number, c: THREE.Color, size: number, alpha: number) => {
        if (idx >= count) return;
        positions[idx * 3] = x;
        positions[idx * 3 + 1] = y;
        positions[idx * 3 + 2] = z;
        colors[idx * 3] = c.r;
        colors[idx * 3 + 1] = c.g;
        colors[idx * 3 + 2] = c.b;
        sizes[idx] = size;
        alphas[idx] = alpha;
        idx++;
      };

      // 2a. Live blade embers: spawn seed locked to per-particle lifecycle cycle (zero mid-flight teleports)
      for (let i = 0; i < 32; i++) {
        const rate = 0.62 + rand(i * 4.3 + 1.1) * 0.52;
        const phase = rand(i * 8.1 + 2.7);
        const rawLife = globalT * rate + phase;
        const cycle = Math.floor(rawLife);
        const life = rawLife - cycle;
        const seed = i * 37.7 + cycle * 19.3;

        const along = 0.06 + rand(seed + 1.3) * 0.90;
        const riseH = (isA ? 0.34 : 0.26) * (0.7 + rand(seed + 2.1) * 0.75);
        const rise = (life * 0.55 + life * life * 0.45) * riseH;

        const turbFreq1 = 3.2 + rand(seed + 3.4) * 3.0;
        const turbFreq2 = 2.6 + rand(seed + 4.8) * 2.8;
        const ph1 = rand(seed + 5.2) * Math.PI * 2;
        const ph2 = rand(seed + 6.7) * Math.PI * 2;
        const swayAmp = (0.032 + rand(seed + 7.9) * 0.038) * life;

        const x =
          bladeBase.x + (bladeTip.x - bladeBase.x) * along +
          (rand(seed + 8.3) - 0.5) * 0.038 +
          Math.sin(life * turbFreq1 + ph1) * swayAmp;
        const y = bladeBase.y + (bladeTip.y - bladeBase.y) * along + rise;
        const z =
          bladeBase.z + (bladeTip.z - bladeBase.z) * along +
          (rand(seed + 9.5) - 0.5) * 0.038 +
          Math.cos(life * turbFreq2 + ph2) * swayAmp;

        const fadeIn = smoothstep(0.0, 0.16, life);
        const fadeOut = 1.0 - smoothstep(0.45, 1.0, life);
        const shimmer = 0.86 + 0.14 * Math.sin(globalT * (7.0 + rand(seed + 10.1) * 5.0) + ph1);
        const alpha = fadeIn * fadeOut * fadeOut * shimmer * 0.96;

        const baseSize = 0.044 + rand(seed + 11.4) * 0.042;
        const sizeCurve = smoothstep(0.0, 0.12, life) * (1.0 - 0.72 * Math.pow(life, 1.15));

        if (life < 0.35) {
          cScratch.copy(cCore).lerp(cHot, life / 0.35);
        } else {
          cScratch.copy(cHot).lerp(cDeep, (life - 0.35) / 0.65);
        }

        setPt(x, y, z, cScratch, baseSize * sizeCurve, alpha);
      }

      // 2b. Ambient crypt embers drifting organically upward
      for (let i = 0; i < 36; i++) {
        const rate = 0.14 + rand(i * 3.1 + 4.2) * 0.15;
        const phase = rand(i * 7.5 + 9.1);
        const rawLife = globalT * rate + phase;
        const cycle = Math.floor(rawLife);
        const life = rawLife - cycle;
        const seed = i * 53.1 + cycle * 29.7;

        const baseAng = rand(seed + 1.7) * Math.PI * 2;
        const swirlDir = rand(seed + 2.3) > 0.5 ? 1 : -1;
        const ang = baseAng + swirlDir * life * (0.65 + rand(seed + 3.1) * 0.95);
        const baseRad = 0.44 + rand(seed + 4.5) * 0.82;
        const rad = baseRad + Math.sin(life * 4.2 + seed) * 0.11;

        const eddyX = Math.sin(life * (3.0 + rand(seed + 5.7) * 2.5) + seed) * 0.12 * life;
        const eddyZ = Math.cos(life * (2.7 + rand(seed + 6.9) * 2.4) + seed * 1.3) * 0.12 * life;

        const startY = 0.06 + rand(seed + 7.3) * 0.32;
        const travelY = 1.65 + rand(seed + 8.1) * 1.15;
        const easedY = 1.0 - Math.pow(1.0 - life, 1.35);

        const fadeIn = smoothstep(0.0, 0.18, life);
        const fadeOut = 1.0 - smoothstep(0.54, 1.0, life);
        const shimmer = 0.82 + 0.18 * Math.sin(globalT * (3.8 + rand(seed + 9.4) * 3.5) + seed);
        const alpha = fadeIn * fadeOut * fadeOut * shimmer * 0.86;

        const baseSize = 0.032 + rand(seed + 10.7) * 0.038;
        const sizeCurve = smoothstep(0.0, 0.14, life) * (1.0 - 0.65 * Math.pow(life, 1.2));

        cScratch.copy(cHot).lerp(cDeep, Math.min(1, life * 1.15));
        if (life < 0.2) cScratch.lerp(cCore, (0.2 - life) * 2.2);

        setPt(
          originX + Math.sin(ang) * rad + eddyX,
          startY + easedY * travelY,
          originZ + Math.cos(ang) * rad * 0.85 + eddyZ,
          cScratch,
          baseSize * sizeCurve,
          alpha,
        );
      }

      // 2c. Live ballistic impact & blade-shed sparks (gravity + drag + cooling taper)
      const dragFactor = stepDt > 0 ? Math.max(0, 1.0 - stepDt * 2.4) : 1.0;
      for (let i = 0; i < sparks.length; i++) {
        const s = sparks[i];
        if (!s.active) continue;
        if (stepDt > 0) {
          s.age += stepDt;
          if (s.age >= s.life) {
            s.active = false;
            continue;
          }
          s.vx *= dragFactor;
          s.vz *= dragFactor;
          s.vy -= 5.8 * stepDt;
          s.x += s.vx * stepDt;
          s.y += s.vy * stepDt;
          s.z += s.vz * stepDt;
          if (s.y < 0.09) {
            s.y = 0.09;
            s.vy = Math.abs(s.vy) * 0.35;
            s.vx *= 0.65;
            s.vz *= 0.65;
          }
        }
        const p = s.age / s.life;
        const sparkAlpha = smoothstep(0.0, 0.06, p) * Math.pow(1.0 - p, 1.5);
        const sparkSize = s.size * (1.0 - 0.68 * p);
        cScratch.copy(cCore).lerp(cHot, Math.min(1, p * 1.5)).lerp(cDeep, Math.max(0, (p - 0.45) / 0.55));
        setPt(s.x, s.y, s.z, cScratch, sparkSize, sparkAlpha);
      }

      // Zero out unused particles cleanly
      for (let i = idx; i < count; i++) {
        positions[i * 3 + 1] = -99;
        sizes[i] = 0;
        alphas[i] = 0;
      }
      ptGeo.attributes.position.needsUpdate = true;
      ptGeo.attributes.aColor.needsUpdate = true;
      ptGeo.attributes.aSize.needsUpdate = true;
      ptGeo.attributes.aAlpha.needsUpdate = true;
    },

    dispose() {
      group.removeFromParent();
      const geos = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh | THREE.Points | THREE.Line;
        if (mesh.geometry) geos.add(mesh.geometry);
        if (mesh.material) {
          if (Array.isArray(mesh.material)) mesh.material.forEach((m) => mats.add(m));
          else mats.add(mesh.material);
        }
      });
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
