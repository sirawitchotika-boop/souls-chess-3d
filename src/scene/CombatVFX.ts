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

function makeParticleTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0.0, "rgba(255,255,255,1)");
  g.addColorStop(0.28, "rgba(255,235,190,0.85)");
  g.addColorStop(0.62, "rgba(255,150,60,0.28)");
  g.addColorStop(1.0, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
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

function rand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function createCombatVFX(side: "white" | "black"): VFXHandle {
  const isA = side === "white";
  const group = new THREE.Group();

  // Dynamic particle cloud (weapon flames + ambient embers + impact sparks)
  const count = 86;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const ptGeo = new THREE.BufferGeometry();
  ptGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  ptGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const ptMat = new THREE.PointsMaterial({
    size: 0.14,
    map: makeParticleTexture(),
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
  });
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

  const cHot = new THREE.Color(isA ? 0xffb340 : 0x70d4ff);
  const cDeep = new THREE.Color(isA ? 0xff4206 : 0x7b4dff);

  return {
    group,
    update(globalT, animName, animT, bladeBase, bladeTip, originX) {
      let idx = 0;
      const setPt = (x: number, y: number, z: number, c: THREE.Color, fade: number) => {
        if (idx >= count) return;
        positions[idx * 3] = x;
        positions[idx * 3 + 1] = y;
        positions[idx * 3 + 2] = z;
        colors[idx * 3] = c.r * fade;
        colors[idx * 3 + 1] = c.g * fade;
        colors[idx * 3 + 2] = c.b * fade;
        idx++;
      };

      // 1. Live flames / abyssal wisps emitted along the real moving weapon blade!
      for (let i = 0; i < 24; i++) {
        const life = (globalT * (1.1 + rand(i * 4.3) * 0.8) + rand(i * 8.1)) % 1.0;
        const along = 0.1 + rand(i * 2.9 + Math.floor(globalT * 1.5)) * 0.88;
        const x = bladeBase.x + (bladeTip.x - bladeBase.x) * along + (rand(i * 5.7) - 0.5) * 0.06;
        const y = bladeBase.y + (bladeTip.y - bladeBase.y) * along + life * (isA ? 0.22 : 0.14);
        const z = bladeBase.z + (bladeTip.z - bladeBase.z) * along + (rand(i * 6.3) - 0.5) * 0.06;
        setPt(x, y, z, i % 2 === 0 ? cHot : cDeep, Math.sin(life * Math.PI) * 0.95);
      }

      // 2. Ambient crypt embers drifting upward
      for (let i = 0; i < 26; i++) {
        const life = (globalT * (0.2 + rand(i * 3.1) * 0.25) + rand(i * 7.5)) % 1.0;
        const ang = rand(i * 1.9) * Math.PI * 2 + life * 1.5;
        const rad = 0.42 + rand(i * 5.1) * 0.72;
        setPt(
          originX + Math.sin(ang) * rad,
          0.08 + life * 2.45,
          Math.cos(ang) * rad * 0.85,
          i % 3 === 0 ? cDeep : cHot,
          Math.sin(life * Math.PI) * 0.65,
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
          const y = 0.95 + (0.8 + rand(i * 2.5) * 2.0) * dt - 3.6 * dt * dt;
          if (y < 0.04) continue;
          setPt(
            originX + Math.sin(az) * spd * dt,
            y,
            0.35 + Math.cos(az) * spd * 0.8 * dt,
            i % 2 === 0 ? cHot : cDeep,
            (1 - p) * 1.1,
          );
        }
      }

      // Zero out unused particles
      for (let i = idx; i < count; i++) {
        positions[i * 3 + 1] = -99;
        colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = 0;
      }
      ptGeo.attributes.position.needsUpdate = true;
      ptGeo.attributes.color.needsUpdate = true;
    },
  };
}
