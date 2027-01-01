import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";

export type AnimName = "idle" | "move" | "attack" | "defeat";

export interface WeaponAttachConfig {
  url: string;
  targetLength: number;
  gripFractionFromMin: number; // 0 = bottom pommel, 1 = blade tip (where UPPER right hand grabs)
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
  targetHeight: number;
  weapon: WeaponAttachConfig;
  animUrls: Record<AnimName, string>;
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
  currentAnim: AnimName;
  play: (name: AnimName, timeOverride?: number) => void;
  update: (dt: number) => void;
  updateWeaponGrip: () => void;
  getBladeWorldLine: () => { base: THREE.Vector3; tip: THREE.Vector3 };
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

export async function loadKing(cfg: CharacterConfig): Promise<LoadedKing> {
  const loader = createLoader();

  const [charGltf, weaponGltf, idleG, moveG, atkG, defG] = await Promise.all([
    loader.loadAsync(cfg.modelUrl),
    loader.loadAsync(cfg.weapon.url),
    loader.loadAsync(cfg.animUrls.idle),
    loader.loadAsync(cfg.animUrls.move),
    loader.loadAsync(cfg.animUrls.attack),
    loader.loadAsync(cfg.animUrls.defeat),
  ]);

  const root = new THREE.Group();
  root.name = `king_${cfg.side}`;

  const model = charGltf.scene;
  const rawBox = new THREE.Box3().setFromObject(model);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  const scale = cfg.targetHeight / Math.max(0.001, rawSize.y);
  model.scale.setScalar(scale);
  model.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(model);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y += 0.08 - scaledBox.min.y;

  const boneSet = new Set<string>();
  model.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) boneSet.add(obj.name);
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = true;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      mats.forEach((mat) => {
        if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const sm = mat as THREE.MeshStandardMaterial;
          sm.envMapIntensity = cfg.side === "white" ? 1.15 : 1.35;
          sm.roughness = Math.min(0.95, Math.max(0.22, sm.roughness * 0.92));
        }
      });
    }
  });
  root.add(model);

  // Bind animations
  const mixer = new THREE.AnimationMixer(model);
  const animMap: Record<AnimName, THREE.AnimationClip> = {
    idle: normalizeTrackNames(idleG.animations[0], boneSet),
    move: normalizeTrackNames(moveG.animations[0], boneSet),
    attack: normalizeTrackNames(atkG.animations[0], boneSet),
    defeat: normalizeTrackNames(defG.animations[0], boneSet),
  };

  const actions: Record<AnimName, THREE.AnimationAction> = {
    idle: mixer.clipAction(animMap.idle),
    move: mixer.clipAction(animMap.move),
    attack: mixer.clipAction(animMap.attack),
    defeat: mixer.clipAction(animMap.defeat),
  };
  actions.idle.setLoop(THREE.LoopRepeat, Infinity);
  actions.move.setLoop(THREE.LoopRepeat, Infinity);
  actions.attack.setLoop(THREE.LoopOnce, 1);
  actions.attack.clampWhenFinished = true;
  actions.defeat.setLoop(THREE.LoopOnce, 1);
  actions.defeat.clampWhenFinished = true;

  const durations: Record<AnimName, number> = {
    idle: animMap.idle.duration,
    move: animMap.move.duration,
    attack: animMap.attack.duration,
    defeat: animMap.defeat.duration,
  };

  // Locate both hands, finger anchors & forearm for exact per-frame palm constraint
  const leftHand = findBone(model, /mixamorig:?LeftHand$/i) ?? findBone(model, /left.*hand$/i);
  const leftMiddle = findBone(model, /mixamorig:?LeftHandMiddle1$/i) ?? findBone(model, /left.*handmiddle1$/i);
  const rightHand = findBone(model, /mixamorig:?RightHand$/i) ?? findBone(model, /right.*hand$/i);
  const rightMiddle = findBone(model, /mixamorig:?RightHandMiddle1$/i) ?? findBone(model, /right.*handmiddle1$/i);
  const rightIndex = findBone(model, /mixamorig:?RightHandIndex1$/i) ?? findBone(model, /right.*handindex1$/i);
  const rightPinky = findBone(model, /mixamorig:?RightHandPinky1$/i) ?? findBone(model, /right.*handpinky1$/i);
  const rightForeArm = findBone(model, /mixamorig:?RightForeArm$/i) ?? findBone(model, /right.*forearm$/i);

  // Normalize sculpted CC0 weapon so +Y = pommel -> blade tip, ±X = flat thickness, +Z = cutting edge / guard width
  const weaponGroup = new THREE.Group();
  weaponGroup.name = `weapon_${cfg.side}`;

  const wInner = new THREE.Group();
  const wRaw = weaponGltf.scene;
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
  wInner.scale.setScalar(wScale);
  wInner.updateMatrixWorld(true);

  const finalBox = new THREE.Box3().setFromObject(wInner);
  const finalSize = new THREE.Vector3();
  finalBox.getSize(finalSize);
  const finalCenter = new THREE.Vector3();
  finalBox.getCenter(finalCenter);

  // Center X/Z shaft straight along local (0, y, 0), and place UPPER right-hand grip at (0, 0, 0)
  const gripY = finalBox.min.y + finalSize.y * cfg.weapon.gripFractionFromMin;
  wInner.position.set(-finalCenter.x, -gripY, -finalCenter.z);

  wInner.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = true;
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

  // Live flame/trail markers along the blade/head
  const bladeBase = new THREE.Object3D();
  bladeBase.position.set(0, finalSize.y * 0.14, 0);
  const bladeTip = new THREE.Object3D();
  bladeTip.position.set(0, finalSize.y * (1 - cfg.weapon.gripFractionFromMin) * 0.96, 0);

  weaponGroup.add(wInner, bladeBase, bladeTip);
  // Attach directly to `root` (NOT inside bone hierarchy) so bone roll/scale never warps the weapon!
  root.add(weaponGroup);

  // Reusable scratch math objects for zero-GC per-frame Two-Handed Palm Constraint
  const vL = new THREE.Vector3();
  const vLM = new THREE.Vector3();
  const vR = new THREE.Vector3();
  const vRM = new THREE.Vector3();
  const vRI = new THREE.Vector3();
  const vRP = new THREE.Vector3();
  const vRFA = new THREE.Vector3();
  const vY = new THREE.Vector3();
  const vEdge = new THREE.Vector3();
  const vX = new THREE.Vector3();
  const vZ = new THREE.Vector3();
  const vTmp = new THREE.Vector3();
  const mBasis = new THREE.Matrix4();
  const qSpin = new THREE.Quaternion();
  const edgeSpinRad = cfg.weapon.edgeSpinRad ?? 0;

  const updateWeaponGrip = () => {
    if (!rightHand) return;
    root.updateMatrixWorld(true);

    // Palm centers in root-local coordinates (handles root.position/rotation cleanly!)
    rightHand.getWorldPosition(vR);
    root.worldToLocal(vR);
    if (rightMiddle) {
      rightMiddle.getWorldPosition(vRM);
      root.worldToLocal(vRM);
      vR.lerp(vRM, 0.52);
    }

    let hasTwoHands = false;
    if (leftHand) {
      leftHand.getWorldPosition(vL);
      root.worldToLocal(vL);
      if (leftMiddle) {
        leftMiddle.getWorldPosition(vLM);
        root.worldToLocal(vLM);
        vL.lerp(vLM, 0.52);
      }
      const handDist = vL.distanceTo(vR);
      if (handDist >= 0.04 && handDist < 0.36) {
        hasTwoHands = true;
      }
    }

    // Anchor upper grip dead-center in Right Palm
    weaponGroup.position.copy(vR);

    if (hasTwoHands) {
      // TWO-HANDED MODE: Weapon shaft +Y runs EXACTLY from Left Palm straight through Right Palm!
      vY.subVectors(vR, vL).normalize();

      // Cutting edge (+Z) faces outward away from the right forearm/wrist into the strike!
      if (rightForeArm) {
        rightForeArm.getWorldPosition(vRFA);
        root.worldToLocal(vRFA);
        vEdge.subVectors(vR, vRFA);
      } else {
        vEdge.set(0, 0, 1);
      }
      if (rightMiddle) {
        rightHand.getWorldPosition(vTmp);
        root.worldToLocal(vTmp);
        vTmp.subVectors(vRM, vTmp).normalize();
        if (vEdge.lengthSq() > 1e-6) vEdge.normalize().lerp(vTmp, 0.35);
        else vEdge.copy(vTmp);
      }
    } else {
      // ONE-HANDED MODE (brutal_walk / death): Shaft aligns across the closed fist (pinky -> index)
      if (rightIndex && rightPinky) {
        rightIndex.getWorldPosition(vRI);
        root.worldToLocal(vRI);
        rightPinky.getWorldPosition(vRP);
        root.worldToLocal(vRP);
        vY.subVectors(vRI, vRP);
        if (vY.lengthSq() < 1e-6) vY.set(0, 1, 0);
        else vY.normalize();
      } else {
        vY.set(0, 1, 0);
      }
      if (rightMiddle) {
        rightHand.getWorldPosition(vTmp);
        root.worldToLocal(vTmp);
        vEdge.subVectors(vRM, vTmp);
      } else {
        vEdge.set(0, 0, 1);
      }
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

  let currentAnim: AnimName = "idle";
  const play = (name: AnimName, timeOverride?: number) => {
    const next = actions[name];
    const prev = actions[currentAnim];
    if (name !== currentAnim || timeOverride !== undefined) {
      if (prev && prev !== next) prev.stop();
      next.reset();
      next.enabled = true;
      next.setEffectiveWeight(1);
      next.play();
      if (timeOverride !== undefined) {
        mixer.setTime(timeOverride);
      } else {
        mixer.update(0);
      }
      currentAnim = name;
    }
    updateWeaponGrip();
  };

  play("idle", 0.5);

  const bVec = new THREE.Vector3();
  const tVec = new THREE.Vector3();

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
    get currentAnim() {
      return currentAnim;
    },
    play,
    update(dt: number) {
      mixer.update(dt);
      updateWeaponGrip();
    },
    updateWeaponGrip,
    getBladeWorldLine() {
      bladeBase.getWorldPosition(bVec);
      bladeTip.getWorldPosition(tVec);
      return { base: bVec.clone(), tip: tVec.clone() };
    },
  };
}
