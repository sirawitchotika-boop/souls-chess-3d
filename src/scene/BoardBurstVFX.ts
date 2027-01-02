import * as THREE from "three";
import type { PieceSide } from "./PieceRoster";

interface BurstParticle {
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
  r: number;
  g: number;
  b: number;
}

export interface BoardBurstVFX {
  group: THREE.Group;
  triggerMoveDust: (x: number, z: number, side: PieceSide) => void;
  triggerDefeatBurst: (x: number, z: number, fallenSide: PieceSide) => void;
  triggerPromoteBurst: (x: number, z: number, side: PieceSide) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

const MAX_PARTICLES = 96;

/**
 * Lightweight event-driven board burst VFX:
 * - Rising ember & ash dissolve cloud when a captured champion falls
 * - Vertical golden/abyssal ascension pillar + sparks on Pawn Promotion
 * Automatically hides itself (zero draw calls) whenever no burst is active.
 */
export function createBoardBurstVFX(): BoardBurstVFX {
  const group = new THREE.Group();
  group.visible = false;

  const positions = new Float32Array(MAX_PARTICLES * 3);
  const colors = new Float32Array(MAX_PARTICLES * 3);
  const sizes = new Float32Array(MAX_PARTICLES);
  const alphas = new Float32Array(MAX_PARTICLES);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute("aAlpha", new THREE.BufferAttribute(alphas, 1));

  const ptMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uViewportHeight: { value: 780.0 },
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
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp((aSize * uViewportHeight) / max(0.8, -mv.z), 1.5, 34.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.005) discard;
        vec2 d = gl_PointCoord - vec2(0.5);
        float r = length(d) * 2.0;
        if (r > 1.0) discard;
        float core = pow(1.0 - r, 2.1);
        gl_FragColor = vec4(vColor * (1.25 + core * 0.75), core * vAlpha);
      }
    `,
  });

  const points = new THREE.Points(geo, ptMat);
  points.frustumCulled = false;
  group.add(points);

  // Translucent vertical light pillar for Pawn Promotion
  const pillarGeo = new THREE.CylinderGeometry(0.42, 0.62, 4.4, 20, 1, true);
  const pillarMat = new THREE.MeshBasicMaterial({
    color: 0xffc864,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const pillarMesh = new THREE.Mesh(pillarGeo, pillarMat);
  pillarMesh.visible = false;
  group.add(pillarMesh);

  let pillarAge = -1;
  const pillarDuration = 0.95;

  const particles: BurstParticle[] = Array.from({ length: MAX_PARTICLES }, () => ({
    active: false,
    x: 0, y: -99, z: 0,
    vx: 0, vy: 0, vz: 0,
    age: 0, life: 1, size: 0.1,
    r: 1, g: 0.6, b: 0.2,
  }));

  let cursor = 0;
  const spawn = (
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    life: number, size: number,
    c: THREE.Color,
  ) => {
    const p = particles[cursor];
    cursor = (cursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.age = 0; p.life = life; p.size = size;
    p.r = c.r; p.g = c.g; p.b = c.b;
  };

  const c1 = new THREE.Color();
  const c2 = new THREE.Color();
  const cMix = new THREE.Color();

  return {
    group,

    triggerMoveDust(x, z, side) {
      group.visible = true;
      if (side === "white") {
        c1.setHex(0xdfd3be);
        c2.setHex(0xf2a54a);
      } else {
        c1.setHex(0xb8c7da);
        c2.setHex(0x4b94e6);
      }
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2 + Math.random() * 0.35;
        const rad = 0.28 + Math.random() * 0.24;
        const spd = 0.45 + Math.random() * 0.65;
        cMix.copy(c1).lerp(c2, Math.random() * 0.45);
        spawn(
          x + Math.cos(ang) * rad,
          0.08 + Math.random() * 0.14,
          z + Math.sin(ang) * rad,
          Math.cos(ang) * spd,
          0.32 + Math.random() * 0.55,
          Math.sin(ang) * spd,
          0.32 + Math.random() * 0.24,
          0.08 + Math.random() * 0.06,
          cMix,
        );
      }
    },

    triggerDefeatBurst(x, z, fallenSide) {
      group.visible = true;
      if (fallenSide === "white") {
        c1.setHex(0xffe09c);
        c2.setHex(0xd45614);
      } else {
        c1.setHex(0xc4ecff);
        c2.setHex(0x2878d8);
      }
      for (let i = 0; i < 54; i++) {
        const ang = Math.random() * Math.PI * 2;
        const rad = 0.12 + Math.random() * 0.56;
        const spd = 0.35 + Math.random() * 1.15;
        const startY = 0.12 + Math.random() * 1.35;
        cMix.copy(c1).lerp(c2, Math.random());
        spawn(
          x + Math.cos(ang) * rad,
          startY,
          z + Math.sin(ang) * rad,
          Math.cos(ang) * spd,
          0.95 + Math.random() * 1.9,
          Math.sin(ang) * spd,
          0.65 + Math.random() * 0.55,
          0.11 + Math.random() * 0.10,
          cMix,
        );
      }
    },

    triggerPromoteBurst(x, z, side) {
      group.visible = true;
      pillarAge = 0;
      pillarMesh.visible = true;
      pillarMesh.position.set(x, 2.2, z);
      pillarMat.color.setHex(side === "white" ? 0xffc966 : 0x6ac8ff);

      c1.setHex(side === "white" ? 0xfff3cc : 0xdff5ff);
      c2.setHex(side === "white" ? 0xf59536 : 0x3b8eea);
      for (let i = 0; i < 48; i++) {
        const ang = Math.random() * Math.PI * 2;
        const rad = 0.18 + Math.random() * 0.58;
        cMix.copy(c1).lerp(c2, Math.random());
        spawn(
          x + Math.cos(ang) * rad,
          0.1 + Math.random() * 0.4,
          z + Math.sin(ang) * rad,
          Math.cos(ang) * 0.45,
          2.2 + Math.random() * 2.4,
          Math.sin(ang) * 0.45,
          0.65 + Math.random() * 0.45,
          0.12 + Math.random() * 0.10,
          cMix,
        );
      }
    },

    update(dt) {
      if (!group.visible) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      ptMat.uniforms.uViewportHeight.value = Math.max(320, window.innerHeight * dpr);

      let anyAlive = false;

      if (pillarAge >= 0) {
        pillarAge += dt;
        const p = pillarAge / pillarDuration;
        if (p >= 1) {
          pillarAge = -1;
          pillarMesh.visible = false;
        } else {
          anyAlive = true;
          const fadeIn = Math.min(1, p / 0.15);
          const fadeOut = Math.pow(1 - p, 1.6);
          pillarMat.opacity = fadeIn * fadeOut * 0.42;
          const scaleXZ = 0.72 + p * 0.65;
          pillarMesh.scale.set(scaleXZ, 1, scaleXZ);
        }
      }

      const drag = Math.max(0, 1 - dt * 1.4);
      for (let i = 0; i < MAX_PARTICLES; i++) {
        const pt = particles[i];
        if (!pt.active) {
          positions[i * 3 + 1] = -99;
          alphas[i] = 0;
          sizes[i] = 0;
          continue;
        }
        pt.age += dt;
        if (pt.age >= pt.life) {
          pt.active = false;
          positions[i * 3 + 1] = -99;
          alphas[i] = 0;
          sizes[i] = 0;
          continue;
        }
        anyAlive = true;
        pt.vx *= drag;
        pt.vz *= drag;
        pt.x += pt.vx * dt + Math.sin(pt.age * 6.5 + i) * 0.25 * dt;
        pt.y += pt.vy * dt;
        pt.z += pt.vz * dt + Math.cos(pt.age * 5.8 + i) * 0.25 * dt;

        const frac = pt.age / pt.life;
        const a = Math.min(1, frac / 0.14) * Math.pow(1 - frac, 1.5);
        positions[i * 3] = pt.x;
        positions[i * 3 + 1] = pt.y;
        positions[i * 3 + 2] = pt.z;
        colors[i * 3] = pt.r;
        colors[i * 3 + 1] = pt.g;
        colors[i * 3 + 2] = pt.b;
        sizes[i] = pt.size * (1 - 0.55 * frac);
        alphas[i] = a;
      }

      geo.attributes.position.needsUpdate = true;
      geo.attributes.aColor.needsUpdate = true;
      geo.attributes.aSize.needsUpdate = true;
      geo.attributes.aAlpha.needsUpdate = true;

      if (!anyAlive) {
        group.visible = false;
      }
    },

    dispose() {
      group.removeFromParent();
      geo.dispose();
      ptMat.dispose();
      pillarGeo.dispose();
      pillarMat.dispose();
    },
  };
}
