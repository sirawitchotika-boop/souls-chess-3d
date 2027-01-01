import * as THREE from "three";

export interface VFXHandle {
  group: THREE.Group;
  resetCombat: () => void;
  triggerEpicImpact: (x: number, y: number, z: number, strikeYaw: number, heavy?: boolean) => void;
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
}

const TRAIL_MAX_RINGS = 28;
const TRAIL_LIFETIME = 0.24; // slightly richer slash persistence for dramatic movie arcs
const MAX_IMPACT_SPARKS = 84;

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
  const epicDuration = 0.68;
  let epicOriginX = 0;
  let epicOriginZ = 0;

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

  const triggerEpicImpact = (x: number, y: number, z: number, strikeYaw: number, heavy = false) => {
    epicAge = 0;
    epicHeavy = heavy;
    epicOriginX = x;
    epicOriginZ = z;
    shockAge = 0;

    shockMesh.position.set(x, 0.06, z);
    outerShockMesh.position.set(x, 0.055, z);

    // 3D Crescent Energy Slash tilted dramatically along the strike heading
    crescentMesh.position.set(x, Math.max(0.75, y), z);
    crescentMesh.rotation.set(-Math.PI * 0.36, strikeYaw, heavy ? 0.32 : -0.22);
    crescentMesh.visible = true;

    // Anamorphic movie flash right at contact point
    flareMesh.position.set(x, Math.max(0.85, y), z);
    flareMesh.visible = true;

    // Dynamic armor-illuminating clash point light
    clashLight.position.set(x, Math.max(1.05, y + 0.3), z);
    clashLight.intensity = heavy ? 26 : 18;
    clashLight.visible = true;

    // 360-degree swirling ember/ash vortex around the clash zone
    const vortexCount = heavy ? 34 : 24;
    for (let i = 0; i < vortexCount; i++) {
      sparkSeedCounter += 2.71;
      const ang = (i / vortexCount) * Math.PI * 2 + rand(sparkSeedCounter) * 0.35;
      const rad = 0.45 + rand(sparkSeedCounter + 1.3) * 0.95;
      const tangentX = -Math.sin(ang);
      const tangentZ = Math.cos(ang);
      const swirlSpd = (heavy ? 2.6 : 1.9) + rand(sparkSeedCounter + 2.1) * 1.6;
      const outSpd = 0.9 + rand(sparkSeedCounter + 3.4) * 1.4;
      spawnSpark(
        x + Math.cos(ang) * rad,
        0.14 + rand(sparkSeedCounter + 4.7) * 0.65,
        z + Math.sin(ang) * rad,
        tangentX * swirlSpd + Math.cos(ang) * outSpd,
        1.5 + rand(sparkSeedCounter + 5.9) * 2.6,
        tangentZ * swirlSpd + Math.sin(ang) * outSpd,
        0.38 + rand(sparkSeedCounter + 6.3) * 0.34,
        (heavy ? 0.052 : 0.042) + rand(sparkSeedCounter + 7.1) * 0.036,
      );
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
    shockMesh.visible = false;
    outerShockMesh.visible = false;
    crescentMesh.visible = false;
    flareMesh.visible = false;
    clashLight.intensity = 0;
    clashLight.visible = false;
    for (let i = 0; i < sparks.length; i++) sparks[i].active = false;
  };

  return {
    group,
    resetCombat,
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

      // Update movie-grade impact burst: dynamic clash light + 3D crescent wave + anamorphic flare
      if (epicAge >= 0) {
        if (stepDt > 0) epicAge += stepDt;
        const ep = epicAge / epicDuration;
        if (ep >= 1.0) {
          epicAge = -1;
          crescentMesh.visible = false;
          flareMesh.visible = false;
          clashLight.intensity = 0;
          clashLight.visible = false;
        } else {
          // 1. Dynamic clash point-light flash
          const lightFrac = Math.max(0, 1.0 - ep / 0.82);
          clashLight.visible = lightFrac > 0.01;
          clashLight.intensity = (epicHeavy ? 26 : 18) * lightFrac * lightFrac;

          // 2. Expanding 3D crescent energy wave
          crescentMesh.visible = true;
          const ce = 1.0 - Math.pow(1.0 - ep, 2.3);
          const cScale = 0.55 + ce * (epicHeavy ? 2.65 : 2.05);
          crescentMesh.scale.set(cScale, cScale, 1);
          crescentMat.uniforms.uTime.value = globalT;
          crescentMat.uniforms.uAlpha.value = smoothstep(0.0, 0.08, ep) * Math.pow(1.0 - ep, 1.35) * 1.0;

          // 3. Billboarded anamorphic horizontal lens-flare (peaks right during Hit-Stop!)
          const fp = Math.min(1, ep / 0.62);
          if (fp < 1.0) {
            flareMesh.visible = true;
            if (cameraQuat) flareMesh.quaternion.copy(cameraQuat);
            const fScaleX = (epicHeavy ? 1.35 : 1.05) * (0.75 + fp * 0.85);
            const fScaleY = (epicHeavy ? 1.15 : 0.90) * (1.0 - fp * 0.35);
            flareMesh.scale.set(fScaleX, fScaleY, 1);
            flareMat.uniforms.uAlpha.value = Math.pow(1.0 - fp, 1.7) * 0.95;
          } else {
            flareMesh.visible = false;
          }

          // Subtle swirl boost around impact center during early burst
          if (stepDt > 0 && ep < 0.45) {
            for (let i = 0; i < sparks.length; i++) {
              const s = sparks[i];
              if (!s.active) continue;
              const dx = s.x - epicOriginX;
              const dz = s.z - epicOriginZ;
              const r = Math.hypot(dx, dz);
              if (r > 0.15 && r < 2.4) {
                s.vx += (-dz / r) * stepDt * 3.8;
                s.vz += (dx / r) * stepDt * 3.8;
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
  };
}
