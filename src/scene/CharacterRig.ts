import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

export type AnimName = "idle" | "move" | "charge" | "attack" | "follow" | "hit" | "defeat";
export type GraphicsTier = "high" | "low";

export interface WeaponAttachConfig {
  url: string;
  targetLength: number;
  gripFractionFromMin: number; // 0 = bottom pommel, 1 = blade tip (where UPPER right hand grabs)
  bladeBaseFrac?: number;      // Offset above grip along weapon length where glowing blade/head starts (default 0.14)
  handleScaleX?: number;       // Optional flat-thickness scale (X) so fingers wrap naturally
  handleScaleZ?: number;       // Optional guard/blade-width scale (Z)
  palmOffset?: number;         // Offset along palm interior normal into curled finger hollow (meters)
  palmLerp?: number;           // Interpolation from wrist bone to middle knuckle (0..1)
  oneHandPitchRad?: number;    // Pitch tilt toward knuckles in 1-handed carry
  oneHandOutwardRad?: number;  // Outward clearance tilt away from shoulder/torso in 1-handed carry
  edgeSpinRad?: number;        // Optional spin around shaft axis (+Y) to orient cutting edge (+Z)
  tintHex?: number;
  metalness?: number;
  roughness?: number;
  emissiveHex?: number;
  emissiveIntensity?: number;
}

export interface CharacterConfig {
  side: "white" | "black";
  name: string;
  modelUrl: string;
  midModelUrl?: string;
  lowModelUrl?: string;
  targetHeight: number;
  weapon: WeaponAttachConfig;
  animUrls: Record<AnimName, string>;
  attackSpeedCurve?: (clipTime: number) => number;
  attackTrimEnd?: number;
  attackImpactTime?: number;
  baseOffsetY?: number;
}

export interface LoadedKing {
  side: "white" | "black";
  name: string;
  root: THREE.Group;
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Record<AnimName, THREE.AnimationAction>;
  durations: Record<AnimName, number>;
  weaponGroup: THREE.Group;
  bladeBase: THREE.Object3D;
  bladeTip: THREE.Object3D;
  headMarker: THREE.Object3D;
  attackImpactTime: number;
  currentAnim: AnimName;
  play: (name: AnimName, timeOverride?: number) => void;
  update: (dt: number) => void;
  updateWeaponGrip: () => void;
  getBladeWorldLine: () => { base: THREE.Vector3; tip: THREE.Vector3 };
  getGripWorldCenter: () => THREE.Vector3;
  getClipTime: () => number;
  isAttackComplete: () => boolean;
}

export interface RigPool {
  preloadBoard: (
    configs: CharacterConfig[],
    onProgress?: (loaded: number, total: number, label: string) => void,
    tier?: GraphicsTier,
  ) => Promise<void>;
  ensureTierLoaded: (
    configs: CharacterConfig[],
    tier: GraphicsTier,
    onProgress?: (loaded: number, total: number, label: string) => void,
  ) => Promise<void>;
  setGraphicsTier: (tier: GraphicsTier) => void;
  getGraphicsTier: () => GraphicsTier;
  preloadHeroesInBackground: (configs: CharacterConfig[]) => void;
  spawnStaticBoardPiece: (cfg: CharacterConfig) => THREE.Group;
  spawnAnimated: (cfg: CharacterConfig, preferHero?: boolean, idlePhase?: number) => LoadedKing;
  dispose: () => void;
}

interface FingerChain {
  j1: THREE.Object3D | null;
  j2: THREE.Object3D | null;
  j3: THREE.Object3D | null;
}

interface HandFingerBones {
  chains: FingerChain[];
  thumb1: THREE.Object3D | null;
  thumb2: THREE.Object3D | null;
  thumb3: THREE.Object3D | null;
}

function createLoader(): GLTFLoader {
  const draco = new DRACOLoader();
  draco.setDecoderPath("./draco/");
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  return loader;
}

function normalizeTrackNames(clip: THREE.AnimationClip, boneSet: Set<string>): THREE.AnimationClip {
  const cloned = clip.clone();
  const kept: THREE.KeyframeTrack[] = [];

  const byStripped = new Map<string, string>();
  boneSet.forEach((b) => {
    byStripped.set(b, b);
    byStripped.set(b.replace(/^mixamorig:?/i, ""), b);
    byStripped.set(b.replace(/^.*:/, ""), b);
  });

  for (const track of cloned.tracks) {
    const dot = track.name.indexOf(".");
    if (dot === -1) continue;
    const rawBone = track.name.slice(0, dot);
    const prop = track.name.slice(dot + 1);

    const matchedBone =
      byStripped.get(rawBone) ??
      byStripped.get(rawBone.replace(/^mixamorig:?/i, "")) ??
      byStripped.get(rawBone.replace(/^.*:/, ""));
    if (!matchedBone) continue;

    // Strip horizontal root-motion drift from Hips.position (in this Z-up rig space: X=lateral, Y=forward, Z=vertical)
    if (/hips$/i.test(matchedBone) && prop === "position") {
      const vals = track.values;
      if (vals.length >= 3) {
        const x0 = vals[0];
        const y0 = vals[1];
        for (let i = 0; i < vals.length; i += 3) {
          vals[i] = x0;
          vals[i + 1] = y0 + (vals[i + 1] - y0) * 0.08;
        }
      }
    }

    track.name = `${matchedBone}.${prop}`;
    kept.push(track);
  }
  cloned.tracks = kept;
  return cloned;
}

function findBone(root: THREE.Object3D, pattern: RegExp): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((obj) => {
    if (!found && (obj as THREE.Bone).isBone && pattern.test(obj.name)) {
      found = obj;
    }
  });
  return found;
}

function collectHandFingers(model: THREE.Object3D, side: "Left" | "Right"): HandFingerBones {
  const get = (name: string) =>
    findBone(model, new RegExp(`mixamorig:?${side}Hand${name}$`, "i")) ??
    findBone(model, new RegExp(`${side}.*hand${name}$`, "i"));

  const fingerNames = ["Index", "Middle", "Ring", "Pinky"];
  const chains: FingerChain[] = fingerNames.map((fn) => ({
    j1: get(`${fn}1`),
    j2: get(`${fn}2`),
    j3: get(`${fn}3`),
  }));

  return {
    chains,
    thumb1: get("Thumb1"),
    thumb2: get("Thumb2"),
    thumb3: get("Thumb3"),
  };
}

/**
 * Compute the exact center (X, Z) of the weapon shaft near gripY so asymmetric
 * heads (like a single-bit battle axe) never pull the handle off the grip axis.
 */
function computeShaftCenterXZ(
  wInner: THREE.Object3D,
  gripY: number,
  totalHeight: number,
  fallbackCenter: THREE.Vector3,
): { x: number; z: number } {
  const yMin = gripY - totalHeight * 0.06;
  const yMax = gripY + totalHeight * 0.015;
  let minX = Infinity, maxX = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  let hits = 0;

  const v = new THREE.Vector3();
  wInner.updateMatrixWorld(true);

  wInner.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const pos = mesh.geometry?.attributes?.position;
    if (!pos) return;
    const mat = mesh.matrixWorld;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mat);
      if (v.y >= yMin && v.y <= yMax) {
        if (v.x < minX) minX = v.x;
        if (v.x > maxX) maxX = v.x;
        if (v.z < minZ) minZ = v.z;
        if (v.z > maxZ) maxZ = v.z;
        hits++;
      }
    }
  });

  if (hits >= 10) {
    return { x: (minX + maxX) * 0.5, z: (minZ + maxZ) * 0.5 };
  }
  return { x: fallbackCenter.x, z: fallbackCenter.z };
}

function applySoulsFresnelRim(mat: THREE.MeshStandardMaterial, side: "white" | "black") {
  if (mat.userData.soulsRimApplied) return;
  mat.userData.soulsRimApplied = true;
  const rimColor = new THREE.Color(side === "white" ? 0xffbe68 : 0x68c4ff);
  const rimStrength = side === "white" ? 0.42 : 0.48;
  const rimPower = 2.85;

  mat.customProgramCacheKey = () => `souls_fresnel_${side}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimColor };
    shader.uniforms.uRimPower = { value: rimPower };
    shader.uniforms.uRimStrength = { value: rimStrength };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uRimColor;
        uniform float uRimPower;
        uniform float uRimStrength;`,
      )
      .replace(
        "#include <opaque_fragment>",
        `float soulsNdotV = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
        float soulsRim = pow(1.0 - soulsNdotV, uRimPower) * uRimStrength;
        outgoingLight += uRimColor * soulsRim;
        #include <opaque_fragment>`,
      );
  };
  mat.needsUpdate = true;
}

function prepareCharacterMaterials(scene: THREE.Object3D, side: "white" | "black") {
  scene.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = true;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      mats.forEach((mat) => {
        if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const sm = mat as THREE.MeshStandardMaterial;
          sm.envMapIntensity = side === "white" ? 1.15 : 1.35;
          sm.roughness = Math.min(0.95, Math.max(0.22, sm.roughness * 0.92));
          applySoulsFresnelRim(sm, side);
        }
      });
    }
  });
}

function buildRigInstance(
  cfg: CharacterConfig,
  model: THREE.Object3D,
  wRaw: THREE.Object3D,
  rawClips: Record<AnimName, THREE.AnimationClip>,
  idlePhase = 0.5,
  cloneWeaponMat = false,
): LoadedKing {
  const root = new THREE.Group();
  root.name = `piece_${cfg.side}_${cfg.name.replace(/\s+/g, "_")}`;

  const rawBox = new THREE.Box3().setFromObject(model);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  const scale = cfg.targetHeight / Math.max(0.001, rawSize.y);
  model.scale.setScalar(scale);
  model.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(model);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);
  const baseOffsetY = cfg.baseOffsetY ?? 0.08;
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y += baseOffsetY - scaledBox.min.y;

  const boneSet = new Set<string>();
  model.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) boneSet.add(obj.name);
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
  root.add(model);

  // Bind animations (including 3-beat cinema choreography & defender impact recoil)
  const mixer = new THREE.AnimationMixer(model);
  const animMap: Record<AnimName, THREE.AnimationClip> = {
    idle: normalizeTrackNames(rawClips.idle, boneSet),
    move: normalizeTrackNames(rawClips.move, boneSet),
    charge: normalizeTrackNames(rawClips.charge, boneSet),
    attack: normalizeTrackNames(rawClips.attack, boneSet),
    follow: normalizeTrackNames(rawClips.follow, boneSet),
    hit: normalizeTrackNames(rawClips.hit, boneSet),
    defeat: normalizeTrackNames(rawClips.defeat, boneSet),
  };

  const actions: Record<AnimName, THREE.AnimationAction> = {
    idle: mixer.clipAction(animMap.idle),
    move: mixer.clipAction(animMap.move),
    charge: mixer.clipAction(animMap.charge),
    attack: mixer.clipAction(animMap.attack),
    follow: mixer.clipAction(animMap.follow),
    hit: mixer.clipAction(animMap.hit),
    defeat: mixer.clipAction(animMap.defeat),
  };
  actions.idle.setLoop(THREE.LoopRepeat, Infinity);
  actions.move.setLoop(THREE.LoopRepeat, Infinity);
  actions.move.timeScale = 0.72; // Heavy armored combat march cadence
  actions.charge.setLoop(THREE.LoopOnce, 1);
  actions.charge.clampWhenFinished = true;
  actions.attack.setLoop(THREE.LoopOnce, 1);
  actions.attack.clampWhenFinished = true;
  actions.follow.setLoop(THREE.LoopOnce, 1);
  actions.follow.clampWhenFinished = true;
  actions.hit.setLoop(THREE.LoopOnce, 1);
  actions.hit.clampWhenFinished = true;
  actions.defeat.setLoop(THREE.LoopOnce, 1);
  actions.defeat.clampWhenFinished = true;

  const durations: Record<AnimName, number> = {
    idle: animMap.idle.duration,
    move: animMap.move.duration,
    charge: animMap.charge.duration,
    attack: animMap.attack.duration,
    follow: animMap.follow.duration,
    hit: animMap.hit.duration,
    defeat: animMap.defeat.duration,
  };

  // Locate both hands, finger landmarks & forearm for palm-hollow weapon anchoring
  const leftHand = findBone(model, /mixamorig:?LeftHand$/i) ?? findBone(model, /left.*hand$/i);
  const leftMiddle = findBone(model, /mixamorig:?LeftHandMiddle1$/i) ?? findBone(model, /left.*handmiddle1$/i);
  const leftIndex = findBone(model, /mixamorig:?LeftHandIndex1$/i) ?? findBone(model, /left.*handindex1$/i);
  const leftPinky = findBone(model, /mixamorig:?LeftHandPinky1$/i) ?? findBone(model, /left.*handpinky1$/i);

  const rightHand = findBone(model, /mixamorig:?RightHand$/i) ?? findBone(model, /right.*hand$/i);
  const rightMiddle = findBone(model, /mixamorig:?RightHandMiddle1$/i) ?? findBone(model, /right.*handmiddle1$/i);
  const rightIndex = findBone(model, /mixamorig:?RightHandIndex1$/i) ?? findBone(model, /right.*handindex1$/i);
  const rightPinky = findBone(model, /mixamorig:?RightHandPinky1$/i) ?? findBone(model, /right.*handpinky1$/i);
  const rightForeArm = findBone(model, /mixamorig:?RightForeArm$/i) ?? findBone(model, /right.*forearm$/i);

  const leftFingers = collectHandFingers(model, "Left");
  const rightFingers = collectHandFingers(model, "Right");

  // Normalize sculpted CC0 weapon so +Y = pommel -> blade tip, ±X = flat thickness, +Z = cutting edge / guard width
  const weaponGroup = new THREE.Group();
  weaponGroup.name = `weapon_${cfg.side}`;

  const wInner = new THREE.Group();
  wInner.add(wRaw);
  const wBox = new THREE.Box3().setFromObject(wRaw);
  const wSize = new THREE.Vector3();
  wBox.getSize(wSize);
  if (wSize.z > wSize.y && wSize.z >= wSize.x) {
    wInner.rotation.x = -Math.PI / 2;
  } else if (wSize.x > wSize.y && wSize.x >= wSize.z) {
    wInner.rotation.z = Math.PI / 2;
  }
  wInner.updateMatrixWorld(true);

  const alignedBox = new THREE.Box3().setFromObject(wInner);
  const alignedSize = new THREE.Vector3();
  alignedBox.getSize(alignedSize);
  const wScale = cfg.weapon.targetLength / Math.max(0.001, alignedSize.y);
  const scaleX = cfg.weapon.handleScaleX ?? 1;
  const scaleZ = cfg.weapon.handleScaleZ ?? 1;
  wInner.scale.set(wScale * scaleX, wScale, wScale * scaleZ);
  wInner.updateMatrixWorld(true);

  const finalBox = new THREE.Box3().setFromObject(wInner);
  const finalSize = new THREE.Vector3();
  finalBox.getSize(finalSize);
  const finalCenter = new THREE.Vector3();
  finalBox.getCenter(finalCenter);

  // Center X/Z straight along the actual handle shaft (not asymmetric axe head bounds) and place UPPER grip at (0,0,0)
  const gripY = finalBox.min.y + finalSize.y * cfg.weapon.gripFractionFromMin;
  const shaftCenter = computeShaftCenterXZ(wInner, gripY, finalSize.y, finalCenter);
  wInner.position.set(-shaftCenter.x, -gripY, -shaftCenter.z);

  wInner.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = true;
      if (cloneWeaponMat) {
        m.material = Array.isArray(m.material)
          ? m.material.map((mt) => mt.clone())
          : m.material.clone();
      }
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      mats.forEach((mat) => {
        if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const sm = mat as THREE.MeshStandardMaterial;
          if (cfg.weapon.tintHex !== undefined) sm.color.multiply(new THREE.Color(cfg.weapon.tintHex));
          if (cfg.weapon.metalness !== undefined) sm.metalness = cfg.weapon.metalness;
          if (cfg.weapon.roughness !== undefined) sm.roughness = cfg.weapon.roughness;
          if (cfg.weapon.emissiveHex !== undefined) {
            sm.emissive = new THREE.Color(cfg.weapon.emissiveHex);
            sm.emissiveIntensity = cfg.weapon.emissiveIntensity ?? 0.35;
          }
          sm.envMapIntensity = 2.15;
        }
      });
    }
  });

  // Live flame/trail markers along the forged blade/head
  const bladeBase = new THREE.Object3D();
  bladeBase.position.set(0, finalSize.y * (cfg.weapon.bladeBaseFrac ?? 0.14), 0);
  const bladeTip = new THREE.Object3D();
  bladeTip.position.set(0, finalSize.y * (1 - cfg.weapon.gripFractionFromMin) * 0.96, 0);

  weaponGroup.add(wInner, bladeBase, bladeTip);
  // Attach directly to `root` (NOT inside bone hierarchy) so bone roll/scale never warps the weapon!
  root.add(weaponGroup);

  // Reusable scratch math objects for zero-GC per-frame Palm-Hollow Grip Constraint & Finger Clamping
  const vL = new THREE.Vector3();
  const vLHand = new THREE.Vector3();
  const vLMid = new THREE.Vector3();
  const vLIdx = new THREE.Vector3();
  const vLPnk = new THREE.Vector3();
  const vLFwd = new THREE.Vector3();
  const vLAcross = new THREE.Vector3();
  const vLNorm = new THREE.Vector3();

  const vR = new THREE.Vector3();
  const vRHand = new THREE.Vector3();
  const vRMid = new THREE.Vector3();
  const vRIdx = new THREE.Vector3();
  const vRPnk = new THREE.Vector3();
  const vRFwd = new THREE.Vector3();
  const vRAcross = new THREE.Vector3();
  const vRNorm = new THREE.Vector3();

  const vRFA = new THREE.Vector3();
  const vY = new THREE.Vector3();
  const vEdge = new THREE.Vector3();
  const vX = new THREE.Vector3();
  const vZ = new THREE.Vector3();
  const vTmp = new THREE.Vector3();
  const mBasis = new THREE.Matrix4();
  const qSpin = new THREE.Quaternion();
  const eScratch = new THREE.Euler(0, 0, 0, "XYZ");

  const edgeSpinRad = cfg.weapon.edgeSpinRad ?? 0;
  const palmOffset = cfg.weapon.palmOffset ?? 0.033;
  const palmLerp = cfg.weapon.palmLerp ?? 0.72;
  const oneHandPitchRad = cfg.weapon.oneHandPitchRad ?? 0.26;
  const oneHandOutwardRad = cfg.weapon.oneHandOutwardRad ?? 0.20;

  const DEG = Math.PI / 180;

  /**
   * Procedurally clamp gripping hand fingers into a natural wrapped fist around
   * the handle so animations that leave fingers straight/splayed (e.g. RightHandIndex1)
   * wrap cleanly without clipping through the grip.
   */
  const clampHandFingers = (hand: HandFingerBones, side: "left" | "right") => {
    const s = side === "left" ? 1 : -1;

    for (let f = 0; f < hand.chains.length; f++) {
      const chain = hand.chains[f];
      // Index slightly tighter at base than animation default (33 deg -> >= 66 deg)
      const minJ1 = (f === 0 ? 66 : 70) * DEG;
      const maxJ1 = 88 * DEG;
      const minJ2 = 60 * DEG;
      const maxJ2 = 86 * DEG;
      const minJ3 = 34 * DEG;
      const maxJ3 = 66 * DEG;

      if (chain.j1) {
        eScratch.setFromQuaternion(chain.j1.quaternion, "XYZ");
        eScratch.x = THREE.MathUtils.clamp(eScratch.x, minJ1, maxJ1);
        eScratch.z = THREE.MathUtils.clamp(eScratch.z, -10 * DEG, 10 * DEG);
        chain.j1.quaternion.setFromEuler(eScratch);
      }
      if (chain.j2) {
        eScratch.setFromQuaternion(chain.j2.quaternion, "XYZ");
        eScratch.x = THREE.MathUtils.clamp(eScratch.x, minJ2, maxJ2);
        eScratch.z = THREE.MathUtils.clamp(eScratch.z, -6 * DEG, 6 * DEG);
        chain.j2.quaternion.setFromEuler(eScratch);
      }
      if (chain.j3) {
        eScratch.setFromQuaternion(chain.j3.quaternion, "XYZ");
        eScratch.x = THREE.MathUtils.clamp(eScratch.x, minJ3, maxJ3);
        chain.j3.quaternion.setFromEuler(eScratch);
      }
    }

    // Clamp thumb opposition and inward wrap snugly across the handle / index finger
    if (hand.thumb1) {
      eScratch.setFromQuaternion(hand.thumb1.quaternion, "XYZ");
      eScratch.x = THREE.MathUtils.clamp(eScratch.x, 34 * DEG, 56 * DEG);
      const zSigned = eScratch.z * s;
      eScratch.z = THREE.MathUtils.clamp(zSigned, 4 * DEG, 22 * DEG) * s;
      hand.thumb1.quaternion.setFromEuler(eScratch);
    }
    if (hand.thumb2) {
      eScratch.setFromQuaternion(hand.thumb2.quaternion, "XYZ");
      eScratch.x = THREE.MathUtils.clamp(eScratch.x, 6 * DEG, 34 * DEG);
      const zWrap = -eScratch.z * s; // Left thumb wraps -Z, Right thumb wraps +Z
      eScratch.z = -THREE.MathUtils.clamp(zWrap, 34 * DEG, 58 * DEG) * s;
      hand.thumb2.quaternion.setFromEuler(eScratch);
    }
    if (hand.thumb3) {
      eScratch.setFromQuaternion(hand.thumb3.quaternion, "XYZ");
      eScratch.x = THREE.MathUtils.clamp(eScratch.x, 4 * DEG, 44 * DEG);
      const zTip = -eScratch.z * s;
      eScratch.z = -THREE.MathUtils.clamp(zTip, 36 * DEG, 64 * DEG) * s;
      hand.thumb3.quaternion.setFromEuler(eScratch);
    }
  };

  let currentAnim: AnimName = "idle";

  const computePalmHollow = (
    handBone: THREE.Object3D,
    midBone: THREE.Object3D | null,
    idxBone: THREE.Object3D | null,
    pnkBone: THREE.Object3D | null,
    isRight: boolean,
    outHand: THREE.Vector3,
    outMid: THREE.Vector3,
    outIdx: THREE.Vector3,
    outPnk: THREE.Vector3,
    outFwd: THREE.Vector3,
    outAcross: THREE.Vector3,
    outNorm: THREE.Vector3,
    outHollow: THREE.Vector3,
  ) => {
    handBone.getWorldPosition(outHand);
    root.worldToLocal(outHand);
    outHollow.copy(outHand);

    if (midBone) {
      midBone.getWorldPosition(outMid);
      root.worldToLocal(outMid);
      outFwd.subVectors(outMid, outHand);
      if (outFwd.lengthSq() > 1e-8) outFwd.normalize();
      else outFwd.set(0, 1, 0);
      outHollow.lerp(outMid, palmLerp);
    } else {
      outFwd.set(0, 1, 0);
    }

    if (idxBone && pnkBone) {
      idxBone.getWorldPosition(outIdx);
      root.worldToLocal(outIdx);
      pnkBone.getWorldPosition(outPnk);
      root.worldToLocal(outPnk);
      outAcross.subVectors(outIdx, outPnk);
      if (outAcross.lengthSq() > 1e-8) outAcross.normalize();
      else outAcross.set(isRight ? 1 : -1, 0, 0);

      // Right hand: Across (+X) x Forward (+Y) = Palm Interior (+Z)
      // Left hand:  Forward (+Y) x Across (-X) = Palm Interior (+Z)
      if (isRight) outNorm.crossVectors(outAcross, outFwd);
      else outNorm.crossVectors(outFwd, outAcross);

      if (outNorm.lengthSq() > 1e-8) {
        outNorm.normalize();
        outHollow.addScaledVector(outNorm, palmOffset);
      }
    } else {
      outAcross.set(isRight ? 1 : -1, 0, 0);
      outNorm.set(0, 0, 1);
    }
  };

  const updateWeaponGrip = () => {
    if (!rightHand) return;

    // 1. Check wrist spacing to detect two-handed vs one-handed carry before clamping left hand
    root.updateMatrixWorld(true);
    rightHand.getWorldPosition(vRHand);
    root.worldToLocal(vRHand);

    let hasTwoHands = false;
    if (leftHand && currentAnim !== "defeat") {
      leftHand.getWorldPosition(vLHand);
      root.worldToLocal(vLHand);
      const wristDist = vLHand.distanceTo(vRHand);
      if (wristDist >= 0.04 && wristDist < 0.36) {
        hasTwoHands = true;
      }
    }

    // 2. Procedurally clamp gripping fingers so they wrap cleanly around the hilt/shaft
    if (currentAnim !== "defeat") {
      clampHandFingers(rightFingers, "right");
      if (hasTwoHands) {
        clampHandFingers(leftFingers, "left");
      }
      root.updateMatrixWorld(true);
    }

    // 3. Compute exact palm-interior hollow anchors for Right (and Left when two-handed)
    computePalmHollow(
      rightHand, rightMiddle, rightIndex, rightPinky, true,
      vRHand, vRMid, vRIdx, vRPnk, vRFwd, vRAcross, vRNorm, vR,
    );

    if (leftHand && hasTwoHands) {
      computePalmHollow(
        leftHand, leftMiddle, leftIndex, leftPinky, false,
        vLHand, vLMid, vLIdx, vLPnk, vLFwd, vLAcross, vLNorm, vL,
      );
      const hollowDist = vL.distanceTo(vR);
      if (hollowDist < 0.035 || hollowDist > 0.38) {
        hasTwoHands = false;
      }
    }

    // Anchor upper grip dead-center in Right palm interior hollow
    weaponGroup.position.copy(vR);

    if (hasTwoHands) {
      // TWO-HANDED MODE: Weapon shaft +Y runs EXACTLY from Left palm hollow through Right palm hollow
      vY.subVectors(vR, vL).normalize();

      // Cutting edge (+Z) faces outward away from the right forearm & knuckles into the strike
      if (rightForeArm) {
        rightForeArm.getWorldPosition(vRFA);
        root.worldToLocal(vRFA);
        vEdge.subVectors(vR, vRFA);
      } else {
        vEdge.set(0, 0, 1);
      }
      if (vEdge.lengthSq() > 1e-6) {
        vEdge.normalize().lerp(vRFwd, 0.38);
      } else {
        vEdge.copy(vRFwd);
      }
    } else {
      // ONE-HANDED MODE (sword_and_shield_run / defeat): Shaft aligns along curled fist hollow (pinky -> index),
      // tilted slightly forward (+vRFwd) and outward (-vRNorm) so the weapon clears the wrist and shoulder pauldron
      vY.copy(vRAcross)
        .addScaledVector(vRFwd, Math.tan(oneHandPitchRad))
        .addScaledVector(vRNorm, -Math.tan(oneHandOutwardRad));
      if (vY.lengthSq() < 1e-6) vY.set(0, 1, 0);
      else vY.normalize();

      // Cutting edge faces outward along fingers/knuckles
      vEdge.copy(vRFwd);
      if (vEdge.lengthSq() < 1e-6) vEdge.set(0, 0, 1);
    }

    // Orthonormal basis: X = flat of blade, Y = shaft, Z = cutting edge (+Z)
    vX.crossVectors(vY, vEdge);
    if (vX.lengthSq() < 1e-5) {
      vTmp.set(0, 1, 0);
      if (Math.abs(vY.dot(vTmp)) > 0.9) vTmp.set(1, 0, 0);
      vX.crossVectors(vY, vTmp);
    }
    vX.normalize();
    vZ.crossVectors(vX, vY).normalize();

    mBasis.makeBasis(vX, vY, vZ);
    weaponGroup.quaternion.setFromRotationMatrix(mBasis);

    if (edgeSpinRad !== 0) {
      qSpin.setFromAxisAngle(vY, edgeSpinRad);
      weaponGroup.quaternion.premultiply(qSpin);
    }
  };

  // Head badge marker
  const headBone = findBone(model, /mixamorig:?Head$/i) ?? findBone(model, /head$/i);
  const headMarker = new THREE.Object3D();
  if (headBone) {
    headMarker.position.set(0, 0.34 / scale, 0);
    headBone.add(headMarker);
  } else {
    headMarker.position.set(0, cfg.targetHeight + 0.25, 0);
    root.add(headMarker);
  }

  const attackSpeedAt = cfg.attackSpeedCurve ?? (() => 1.65);
  const attackEnd = Math.min(durations.attack, cfg.attackTrimEnd ?? durations.attack);

  const play = (name: AnimName, timeOverride?: number) => {
    const next = actions[name];
    const prev = actions[currentAnim];
    const isOneShot =
      name === "attack" || name === "charge" || name === "follow" || name === "hit";
    const shouldStart = name !== currentAnim || timeOverride !== undefined || isOneShot;
    if (shouldStart) {
      if (timeOverride !== undefined) {
        if (prev && prev !== next) prev.stop();
        next.timeScale = name === "move" ? 0.72 : 1;
        next.reset();
        next.enabled = true;
        next.setEffectiveWeight(1);
        next.play();
        mixer.setTime(timeOverride);
      } else {
        if (name === "attack") {
          next.timeScale = attackSpeedAt(0);
        } else if (name === "move") {
          next.timeScale = 0.72;
        } else if (name === "charge") {
          next.timeScale = 1.24;
        } else if (name === "hit") {
          next.timeScale = 1.32;
        } else if (name === "follow") {
          next.timeScale = 1.08;
        } else {
          next.timeScale = 1;
        }
        next.reset();
        next.enabled = true;
        next.setEffectiveWeight(1);
        next.play();
        if (prev && prev !== next && prev.isRunning()) {
          const fadeDur =
            name === "attack" || name === "hit"
              ? 0.065
              : name === "charge" || name === "follow"
                ? 0.11
                : 0.14;
          next.crossFadeFrom(prev, fadeDur, false);
        } else if (prev && prev !== next) {
          prev.stop();
        }
        mixer.update(0);
      }
      currentAnim = name;
    }
    updateWeaponGrip();
  };

  play("idle", idlePhase);

  const bVec = new THREE.Vector3();
  const tVec = new THREE.Vector3();
  const gVec = new THREE.Vector3();
  const attackImpactTime = cfg.attackImpactTime ?? Math.min(attackEnd * 0.56, cfg.side === "white" ? 0.88 : 1.05);

  return {
    side: cfg.side,
    name: cfg.name,
    root,
    model,
    mixer,
    actions,
    durations,
    weaponGroup,
    bladeBase,
    bladeTip,
    headMarker,
    attackImpactTime,
    get currentAnim() {
      return currentAnim;
    },
    play,
    update(dt: number) {
      if (currentAnim === "attack") {
        actions.attack.timeScale = attackSpeedAt(actions.attack.time);
      }
      mixer.update(dt);
      updateWeaponGrip();
    },
    updateWeaponGrip,
    getBladeWorldLine() {
      bladeBase.getWorldPosition(bVec);
      bladeTip.getWorldPosition(tVec);
      return { base: bVec.clone(), tip: tVec.clone() };
    },
    getGripWorldCenter() {
      weaponGroup.getWorldPosition(gVec);
      return gVec.clone();
    },
    getClipTime() {
      return actions[currentAnim].time;
    },
    isAttackComplete() {
      return currentAnim === "attack" && actions.attack.time >= attackEnd;
    },
  };
}

export async function loadKing(cfg: CharacterConfig): Promise<LoadedKing> {
  const loader = createLoader();

  const [charGltf, weaponGltf, idleG, moveG, chargeG, atkG, followG, hitG, defG] = await Promise.all([
    loader.loadAsync(cfg.modelUrl),
    loader.loadAsync(cfg.weapon.url),
    loader.loadAsync(cfg.animUrls.idle),
    loader.loadAsync(cfg.animUrls.move),
    loader.loadAsync(cfg.animUrls.charge),
    loader.loadAsync(cfg.animUrls.attack),
    loader.loadAsync(cfg.animUrls.follow),
    loader.loadAsync(cfg.animUrls.hit),
    loader.loadAsync(cfg.animUrls.defeat),
  ]);

  prepareCharacterMaterials(charGltf.scene, cfg.side);
  return buildRigInstance(
    cfg,
    charGltf.scene,
    weaponGltf.scene,
    {
      idle: idleG.animations[0],
      move: moveG.animations[0],
      charge: chargeG.animations[0],
      attack: atkG.animations[0],
      follow: followG.animations[0],
      hit: hitG.animations[0],
      defeat: defG.animations[0],
    },
    0.5,
    false,
  );
}

/**
 * Bake a posed rigged character + gripped weapon into a plain non-skinned THREE.Group.
 * Skins BOTH vertex `position` AND authored vertex `normal` through the active bone matrices
 * so all 32 resting sculpted PBR pieces retain crisp normal-mapped armor/cloth shading with
 * ZERO SkinnedMesh shader overhead and ZERO AnimationMixer CPU cost.
 */
function bakeStaticIdleTemplate(rig: LoadedKing): THREE.Group {
  rig.root.position.set(0, 0, 0);
  rig.root.rotation.set(0, 0, 0);
  rig.root.scale.set(1, 1, 1);
  rig.play("idle", 0.5);
  rig.update(0);
  rig.root.updateMatrixWorld(true);

  const staticGroup = new THREE.Group();
  staticGroup.name = `static_${rig.name.replace(/\s+/g, "_")}`;

  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const skinMat = new THREE.Matrix4();
  const finalMat = new THREE.Matrix4();
  const worldBindInv = new THREE.Matrix4();
  const normalMat3 = new THREE.Matrix3();
  const se = skinMat.elements;

  rig.model.traverse((obj) => {
    const sm = obj as THREE.SkinnedMesh;
    if (sm.isSkinnedMesh && sm.geometry) {
      sm.skeleton.update();
      const srcGeo = sm.geometry;
      const posAttr = srcGeo.getAttribute("position");
      if (!posAttr) return;

      const normAttr = srcGeo.getAttribute("normal");
      const skinIdxAttr = srcGeo.getAttribute("skinIndex");
      const skinWgtAttr = srcGeo.getAttribute("skinWeight");
      const boneMats = sm.skeleton.boneMatrices;

      const bakedPos = new Float32Array(posAttr.count * 3);
      const bakedNorm = normAttr ? new Float32Array(posAttr.count * 3) : null;

      worldBindInv.multiplyMatrices(sm.matrixWorld, sm.bindMatrixInverse);

      if (skinIdxAttr && skinWgtAttr && boneMats) {
        const bindMat = sm.bindMatrix;
        for (let i = 0; i < posAttr.count; i++) {
          const w0 = skinWgtAttr.getX(i);
          const w1 = skinWgtAttr.getY(i);
          const w2 = skinWgtAttr.getZ(i);
          const w3 = skinWgtAttr.getW(i);
          const wSum = w0 + w1 + w2 + w3;
          const invW = wSum > 1e-6 ? 1 / wSum : 1;
          const nw0 = w0 * invW;
          const nw1 = w1 * invW;
          const nw2 = w2 * invW;
          const nw3 = w3 * invW;

          const b0 = skinIdxAttr.getX(i) * 16;
          const b1 = skinIdxAttr.getY(i) * 16;
          const b2 = skinIdxAttr.getZ(i) * 16;
          const b3 = skinIdxAttr.getW(i) * 16;

          for (let k = 0; k < 16; k++) {
            se[k] =
              boneMats[b0 + k] * nw0 +
              boneMats[b1 + k] * nw1 +
              boneMats[b2 + k] * nw2 +
              boneMats[b3 + k] * nw3;
          }

          // finalMat = matrixWorld * bindMatrixInverse * skinMat * bindMatrix
          finalMat.multiplyMatrices(worldBindInv, skinMat);
          finalMat.multiply(bindMat);

          v.fromBufferAttribute(posAttr, i).applyMatrix4(finalMat);
          bakedPos[i * 3] = v.x;
          bakedPos[i * 3 + 1] = v.y;
          bakedPos[i * 3 + 2] = v.z;

          if (bakedNorm && normAttr) {
            normalMat3.getNormalMatrix(finalMat);
            n.fromBufferAttribute(normAttr, i).applyMatrix3(normalMat3).normalize();
            bakedNorm[i * 3] = n.x;
            bakedNorm[i * 3 + 1] = n.y;
            bakedNorm[i * 3 + 2] = n.z;
          }
        }
      } else {
        normalMat3.getNormalMatrix(sm.matrixWorld);
        for (let i = 0; i < posAttr.count; i++) {
          v.fromBufferAttribute(posAttr, i).applyMatrix4(sm.matrixWorld);
          bakedPos[i * 3] = v.x;
          bakedPos[i * 3 + 1] = v.y;
          bakedPos[i * 3 + 2] = v.z;
          if (bakedNorm && normAttr) {
            n.fromBufferAttribute(normAttr, i).applyMatrix3(normalMat3).normalize();
            bakedNorm[i * 3] = n.x;
            bakedNorm[i * 3 + 1] = n.y;
            bakedNorm[i * 3 + 2] = n.z;
          }
        }
      }

      const bakedGeo = new THREE.BufferGeometry();
      bakedGeo.setAttribute("position", new THREE.BufferAttribute(bakedPos, 3));
      if (bakedNorm) {
        bakedGeo.setAttribute("normal", new THREE.BufferAttribute(bakedNorm, 3));
      }
      const colAttr = srcGeo.getAttribute("color");
      if (colAttr) bakedGeo.setAttribute("color", colAttr);
      const uvAttr = srcGeo.getAttribute("uv");
      if (uvAttr) bakedGeo.setAttribute("uv", uvAttr);
      if (srcGeo.index) bakedGeo.setIndex(srcGeo.index);
      if (!bakedNorm) bakedGeo.computeVertexNormals();
      bakedGeo.computeBoundingSphere();

      const mesh = new THREE.Mesh(bakedGeo, sm.material);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      staticGroup.add(mesh);
    }
  });

  // Clone the already-gripped weapon in rig.root local space
  const weaponClone = rig.weaponGroup.clone(true);
  weaponClone.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });
  staticGroup.add(weaponClone);

  return staticGroup;
}

/**
 * 3-Tier PBR Mobile Asset Pool for the 8×8 chess board:
 * 1) Default High PBR ("high"): loads 12 sculpted _mid.glb models (~3.5 MB total w/ weapons) keeping
 *    512px WebP albedo + 256px normal & metallicRoughness maps, baked once with bone-skinned normals.
 * 2) Low Fast ("low"): 1-tap toggle in Settings loads 12 tiny vertex-colored _low.glb models (~1.3 MB).
 * 3) Hero rigs (.glb, 1024px WebP albedo + 512px normal/ORM): lazy-loaded silently for Action-Cam duels.
 */
export function createRigPool(): RigPool {
  const draco = new DRACOLoader();
  draco.setDecoderPath("./draco/");
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);

  const charCache = new Map<string, GLTF>();
  const weaponCache = new Map<string, GLTF>();
  const animCache = new Map<string, THREE.AnimationClip>();
  const staticCache = new Map<string, THREE.Group>();
  const bakedGeos: THREE.BufferGeometry[] = [];
  let activeTier: GraphicsTier = "high";
  let heroPreloadStarted = false;

  const getBoardUrl = (cfg: CharacterConfig, tier: GraphicsTier): string => {
    if (tier === "low") return cfg.lowModelUrl ?? cfg.midModelUrl ?? cfg.modelUrl;
    return cfg.midModelUrl ?? cfg.lowModelUrl ?? cfg.modelUrl;
  };

  const getCacheKey = (cfg: CharacterConfig, tier: GraphicsTier): string =>
    `${tier}_${cfg.side}_${cfg.name}_${cfg.baseOffsetY ?? 0.04}`;

  const spawnFromUrl = (cfg: CharacterConfig, charUrl: string, idlePhase: number): LoadedKing => {
    const charGltf = charCache.get(charUrl);
    const weaponGltf = weaponCache.get(cfg.weapon.url);
    if (!charGltf) throw new Error(`Character not preloaded: ${charUrl}`);
    if (!weaponGltf) throw new Error(`Weapon not preloaded: ${cfg.weapon.url}`);

    const rawClips: Record<AnimName, THREE.AnimationClip> = {
      idle: animCache.get(cfg.animUrls.idle)!,
      move: animCache.get(cfg.animUrls.move)!,
      charge: animCache.get(cfg.animUrls.charge)!,
      attack: animCache.get(cfg.animUrls.attack)!,
      follow: animCache.get(cfg.animUrls.follow)!,
      hit: animCache.get(cfg.animUrls.hit)!,
      defeat: animCache.get(cfg.animUrls.defeat)!,
    };
    if (
      !rawClips.idle ||
      !rawClips.move ||
      !rawClips.charge ||
      !rawClips.attack ||
      !rawClips.follow ||
      !rawClips.hit ||
      !rawClips.defeat
    ) {
      throw new Error(`Animation clip not preloaded for ${cfg.name}`);
    }

    const clonedModel = SkeletonUtils.clone(charGltf.scene);
    const clonedWeapon = weaponGltf.scene.clone(true);
    return buildRigInstance(cfg, clonedModel, clonedWeapon, rawClips, idlePhase, true);
  };

  const loadTierAssets = async (
    configs: CharacterConfig[],
    tier: GraphicsTier,
    onProgress?: (loaded: number, total: number, label: string) => void,
  ) => {
    const charTasks = new Map<string, "white" | "black">();
    const weaponUrls = new Set<string>();
    const animUrls = new Set<string>();

    for (const c of configs) {
      const boardUrl = getBoardUrl(c, tier);
      if (!charCache.has(boardUrl)) charTasks.set(boardUrl, c.side);
      if (!weaponCache.has(c.weapon.url)) weaponUrls.add(c.weapon.url);
      for (const a of Object.values(c.animUrls)) {
        if (!animCache.has(a)) animUrls.add(a);
      }
    }

    const queue: Array<{ label: string; run: () => Promise<void> }> = [];
    for (const url of animUrls) {
      queue.push({
        label: "Loading animations…",
        run: async () => {
          const g = await loader.loadAsync(url);
          animCache.set(url, g.animations[0]);
        },
      });
    }
    for (const url of weaponUrls) {
      queue.push({
        label: "Forging weapons…",
        run: async () => {
          const g = await loader.loadAsync(url);
          weaponCache.set(url, g);
        },
      });
    }
    for (const [url, side] of charTasks.entries()) {
      queue.push({
        label: tier === "high" ? "Summoning PBR champions…" : "Summoning fast champions…",
        run: async () => {
          const g = await loader.loadAsync(url);
          prepareCharacterMaterials(g.scene, side);
          charCache.set(url, g);
        },
      });
    }

    if (queue.length > 0) {
      let done = 0;
      const total = queue.length;
      const concurrency = 4;
      let cursor = 0;

      const worker = async () => {
        while (cursor < queue.length) {
          const item = queue[cursor++];
          await item.run();
          done++;
          onProgress?.(done, total, item.label);
        }
      };

      await Promise.all(Array.from({ length: Math.min(concurrency, total) }, worker));
    }

    // Bake all 12 static posed board templates for this tier once (~20ms total)
    for (const c of configs) {
      const cacheKey = getCacheKey(c, tier);
      if (!staticCache.has(cacheKey)) {
        const boardUrl = getBoardUrl(c, tier);
        const tempRig = spawnFromUrl(c, boardUrl, 0.5);
        const baked = bakeStaticIdleTemplate(tempRig);
        baked.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh && m.geometry && m.parent === baked) {
            bakedGeos.push(m.geometry);
          }
        });
        staticCache.set(cacheKey, baked);
      }
    }
  };

  return {
    async preloadBoard(configs, onProgress, tier = "high") {
      activeTier = tier;
      await loadTierAssets(configs, tier, onProgress);
    },

    async ensureTierLoaded(configs, tier, onProgress) {
      await loadTierAssets(configs, tier, onProgress);
    },

    setGraphicsTier(tier) {
      activeTier = tier;
    },

    getGraphicsTier() {
      return activeTier;
    },

    preloadHeroesInBackground(configs) {
      if (heroPreloadStarted) return;
      heroPreloadStarted = true;

      const pending = configs.filter((c) => !charCache.has(c.modelUrl));
      let idx = 0;
      const loadNext = () => {
        if (idx >= pending.length) return;
        const c = pending[idx++];
        loader
          .loadAsync(c.modelUrl)
          .then((g) => {
            prepareCharacterMaterials(g.scene, c.side);
            charCache.set(c.modelUrl, g);
          })
          .catch(() => {
            // Non-fatal: Action-Cam gracefully falls back to active board tier if Hero fetch fails
          })
          .finally(() => {
            window.setTimeout(loadNext, 120);
          });
      };
      window.setTimeout(loadNext, 800);
    },

    spawnStaticBoardPiece(cfg) {
      const cacheKey = getCacheKey(cfg, activeTier);
      let template = staticCache.get(cacheKey);
      if (!template) {
        const boardUrl = getBoardUrl(cfg, activeTier);
        const tempRig = spawnFromUrl(cfg, boardUrl, 0.5);
        template = bakeStaticIdleTemplate(tempRig);
        template.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh && m.geometry && m.parent === template) {
            bakedGeos.push(m.geometry);
          }
        });
        staticCache.set(cacheKey, template);
      }
      return template.clone(true);
    },

    spawnAnimated(cfg, preferHero = false, idlePhase = 0.5) {
      const heroReady = preferHero && charCache.has(cfg.modelUrl);
      const url = heroReady ? cfg.modelUrl : getBoardUrl(cfg, activeTier);
      return spawnFromUrl(cfg, url, idlePhase);
    },

    dispose() {
      draco.dispose();
      for (const g of bakedGeos) g.dispose();
      bakedGeos.length = 0;
      charCache.clear();
      weaponCache.clear();
      animCache.clear();
      staticCache.clear();
    },
  };
}
