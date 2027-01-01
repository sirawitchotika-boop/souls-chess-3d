import * as THREE from "three";

export interface VFXHandle {
  group: THREE.Group;
  update: (
    globalT: number,
    animName: string,
    animT: number,
    bladeBase: THREE.Vector3,
    bladeTip: THREE.Vector3,
    originX: number,
  ) => void;
}

function makeSlashArcGeometry(radius: number, width: number, arcAngle: number): THREE.BufferGeometry {
  const segs = 40;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const a = -arcAngle * 0.5 + t * arcAngle;
    const rIn = radius - width * (0.2 + 0.8 * Math.sin(t * Math.PI));
    const sa = Math.sin(a), ca = Math.cos(a);
    positions.push(sa * rIn, 0, ca * rIn);
    uvs.push(t, 0);
    positions.push(sa * radius, 0, ca * radius);
    uvs.push(t, 1);
  }
  for (let i = 0; i < segs; i++) {
    const k = i * 2;
    indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeSlashMaterial(innerHex: string, outerHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uInner: { value: new THREE.Color(innerHex) },
      uOuter: { value: new THREE.Color(outerHex) },
      uAlpha: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 uInner, uOuter;
      uniform float uAlpha, uTime;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){
        vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
      }
      void main() {
        float u = vUv.x, v = vUv.y;
        float streak = noise(vec2(u * 14.0 - uTime * 7.0, v * 5.0));
        float body = pow(smoothstep(0.0, 0.58, v) * smoothstep(1.0, 0.64, v), 1.25);
        float edge = smoothstep(0.68, 0.94, v) * smoothstep(1.0, 0.90, v);
        float fadeU = smoothstep(0.0, 0.25, u) * smoothstep(1.0, 0.52, u);
        float a = clamp((0.35 + 0.9 * streak) * (body + edge * 1.4) * fadeU * uAlpha, 0.0, 1.0);
        vec3 col = mix(uOuter, uInner, clamp(edge * 0.95 + streak * 0.35, 0.0, 1.0));
        gl_FragColor = vec4(col * (1.1 + edge * 0.8) * a, a);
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

export function createCombatVFX(side: "white" | "black"): VFXHandle {
  const isA = side === "white";
  const group = new THREE.Group();

  // Dynamic particle cloud (32 weapon blade embers + 36 ambient crypt embers + 36 impact sparks)
  const count = 104;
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

  // Slash Crescent & Ground Shockwave
  const slashMat = makeSlashMaterial(isA ? "#ffe48c" : "#d0f2ff", isA ? "#ff4e08" : "#4478ff");
  const slashMesh = new THREE.Mesh(makeSlashArcGeometry(1.48, 0.38, isA ? Math.PI * 0.95 : Math.PI * 1.45), slashMat);
  slashMesh.visible = false;
  group.add(slashMesh);

  const shockMat = new THREE.MeshBasicMaterial({
    color: isA ? 0xff7a1e : 0x56b2ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const shockMesh = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.72, 48), shockMat);
  shockMesh.rotation.x = -Math.PI / 2;
  shockMesh.position.y = 0.095;
  shockMesh.visible = false;
  group.add(shockMesh);

  const cCore = new THREE.Color(isA ? 0xffe49e : 0xb8f0ff);
  const cHot = new THREE.Color(isA ? 0xff8a24 : 0x58b8ff);
  const cDeep = new THREE.Color(isA ? 0xc82804 : 0x6238e6);
  const cScratch = new THREE.Color();

  return {
    group,
    update(globalT, animName, animT, bladeBase, bladeTip, originX) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      ptMat.uniforms.uViewportHeight.value = Math.max(320, window.innerHeight * dpr);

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

      // 1. Live blade embers: each particle's spawn seed is locked to its own lifecycle cycle
      //    (Math.floor(rawLife)), so it only respawns when alpha === 0 (zero mid-flight teleports).
      for (let i = 0; i < 32; i++) {
        const rate = 0.62 + rand(i * 4.3 + 1.1) * 0.52;
        const phase = rand(i * 8.1 + 2.7);
        const rawLife = globalT * rate + phase;
        const cycle = Math.floor(rawLife);
        const life = rawLife - cycle; // smooth [0, 1)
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

        // Smooth ease-in from 0 and ease-out to exact 0 before respawn
        const fadeIn = smoothstep(0.0, 0.16, life);
        const fadeOut = 1.0 - smoothstep(0.45, 1.0, life);
        const shimmer = 0.86 + 0.14 * Math.sin(globalT * (7.0 + rand(seed + 10.1) * 5.0) + ph1);
        const alpha = fadeIn * fadeOut * fadeOut * shimmer * 0.96;

        // Gradual size taper as each ember rises and cools
        const baseSize = 0.044 + rand(seed + 11.4) * 0.042;
        const sizeCurve = smoothstep(0.0, 0.12, life) * (1.0 - 0.72 * Math.pow(life, 1.15));

        // Temperature color ramp: bright core -> hot flame -> cooling deep ember
        if (life < 0.35) {
          cScratch.copy(cCore).lerp(cHot, life / 0.35);
        } else {
          cScratch.copy(cHot).lerp(cDeep, (life - 0.35) / 0.65);
        }

        setPt(x, y, z, cScratch, baseSize * sizeCurve, alpha);
      }

      // 2. Ambient crypt embers drifting organically upward with continuous turbulence & cooling taper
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
        // Buoyant upward ease: rises smoothly and decelerates gently as the ember cools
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
          Math.cos(ang) * rad * 0.85 + eddyZ,
          cScratch,
          baseSize * sizeCurve,
          alpha,
        );
      }

      // 3. Attack crescent wave & impact spark shower timed to mocap swings
      const winStart = isA ? 0.58 : 0.45;
      const winEnd = isA ? 1.32 : 1.55;
      slashMesh.visible = false;
      shockMesh.visible = false;

      if (animName === "attack" && animT >= winStart && animT <= winEnd) {
        const p = (animT - winStart) / (winEnd - winStart);
        slashMesh.visible = true;
        slashMesh.position.set(originX, isA ? 1.24 : 1.18, isA ? 0.16 : 0.08);
        slashMesh.rotation.set(isA ? 0.30 : 0.12, isA ? -0.45 + p * 1.15 : p * Math.PI * 2.2, isA ? -0.42 : 0.18);
        slashMat.uniforms.uAlpha.value = Math.sin(p * Math.PI) * 0.96;
        slashMat.uniforms.uTime.value = globalT;

        shockMesh.visible = true;
        shockMesh.position.x = originX;
        const sc = 0.55 + p * 1.95;
        shockMesh.scale.set(sc, sc, 1);
        shockMat.opacity = (1 - p) * 0.58;

        for (let i = 0; i < 36; i++) {
          const dt = p * 0.65;
          const az = -1.8 + rand(i * 4.4) * 3.6;
          const spd = 1.2 + rand(i * 6.9) * 2.4;
          const drag = 1.0 - 0.32 * p;
          const y = 0.95 + (0.8 + rand(i * 2.5) * 2.0) * dt - 3.6 * dt * dt;
          if (y < 0.04) continue;

          const sparkFade = smoothstep(0.0, 0.08, p) * Math.pow(1.0 - p, 1.35);
          const sparkSize = (0.032 + rand(i * 8.3) * 0.028) * (1.0 - 0.65 * p);
          cScratch.copy(cCore).lerp(cHot, Math.min(1, p * 1.4)).lerp(cDeep, Math.max(0, (p - 0.45) / 0.55));

          setPt(
            originX + Math.sin(az) * spd * drag * dt,
            y,
            0.35 + Math.cos(az) * spd * 0.8 * drag * dt,
            cScratch,
            sparkSize,
            sparkFade * 1.0,
          );
        }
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
