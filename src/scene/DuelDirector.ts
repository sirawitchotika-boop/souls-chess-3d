import * as THREE from "three";
import type { LoadedKing } from "./CharacterRig";
import type { VFXHandle } from "./CombatVFX";
import type { BoardBurstVFX } from "./BoardBurstVFX";
import type { PieceSide, PieceType, StepWeight, VoiceArchetype } from "./PieceRoster";
import type { SoundController } from "../audio/SoundFX";

export type DuelCut = 0 | 1 | 2 | 3;

export interface DuelStateSnapshot {
  active: boolean;
  cut: DuelCut;
  beatLabel: string;
  elapsed: number;
  defenderState: "ready" | "hit" | "defeat";
  desiredFov: number;
}

export interface DuelDirectorCallbacks {
  onHitStop: (sec: number) => void;
  onSlowMo: (sec: number) => void;
  onFovPunch: (deg: number) => void;
  onShake: (amount: number) => void;
  onImpactFlash: (side: PieceSide) => void;
  onDefenderDissolved?: () => void;
  onComplete: (silent: boolean) => void;
}

export interface DuelStartConfig {
  camera: THREE.PerspectiveCamera;
  baseFov: number;
  attackerSide: PieceSide;
  defenderSide: PieceSide;
  attackerType: PieceType;
  attackerHeight: number;
  atkRig: LoadedKing;
  defRig: LoadedKing;
  startPos: THREE.Vector3;
  defPos: THREE.Vector3;
  claimPos?: THREE.Vector3;
  finalYaw?: number;
  isHeavy: boolean;
  atkVoice: VoiceArchetype;
  defVoice: VoiceArchetype;
  stepWeight: StepWeight;
  vfx: VFXHandle;
  burstVfx: BoardBurstVFX;
  sound: SoundController;
  savedCamPos: THREE.Vector3;
  savedCamTarget: THREE.Vector3;
  callbacks: DuelDirectorCallbacks;
}

export interface ActiveDuelHandle {
  update: (dt: number, elapsedSec: number) => boolean;
  skip: (silent?: boolean) => void;
  getState: () => DuelStateSnapshot;
  getActiveVfxTarget: () => {
    side: PieceSide;
    rig: LoadedKing;
    originX: number;
    originZ: number;
    impactTime: number;
  } | null;
}

function smoothstep01(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

const BEAT1_DURATION = 0.76;
const BEAT1_FOV = 34;
const BEAT3_DURATION = 0.86;
const BEAT3_FOV = 36;
const POST_HIT_RECOIL_DUR = 0.40;
const CUT2_LUNGE_DUR = 0.24;

/**
 * 3-Beat Movie Choreography + 3-Cut Camera Director for Souls Chess 3D v2.0.
 * Drives skippable 2.5-3.2s cinematic duels for both Action-Cam captures and Duel Showcase:
 *  - Cut 1 (Beat 1, ~0.76s, fov 34°): Tight Hero close-up on attacker charging + anticipation VFX.
 *  - Cut 2 (Beat 2, ~1.05-1.35s, fov 40°): Whip-pan clash + signature attack + defender hit_reaction
 *    + 95ms hit-stop + 0.22x slow-mo + pooled flash PointLight + grand class VFX impact.
 *  - Cut 3 (Beat 3, ~0.86s, fov 36°): Low-angle heroic follow-through while defender enters defeat
 *    and dissolves into ash/embers.
 */
export function startCinematicDuel(cfg: DuelStartConfig): ActiveDuelHandle {
  const {
    camera,
    baseFov,
    attackerSide,
    defenderSide,
    attackerType,
    attackerHeight,
    atkRig,
    defRig,
    startPos,
    defPos,
    claimPos,
    finalYaw,
    isHeavy,
    atkVoice,
    defVoice,
    stepWeight,
    vfx,
    burstVfx,
    sound,
    savedCamPos,
    savedCamTarget,
    callbacks,
  } = cfg;

  const dirToDef = new THREE.Vector3().subVectors(defPos, startPos);
  const rawDist = Math.max(0.01, dirToDef.length());
  dirToDef.divideScalar(rawDist);

  // Strike distance tuned so both champions stand in crisp close-quarters combat without overlapping
  const strikeDist = Math.min(1.52, Math.max(1.26, rawDist * 0.72));
  const strikePos = new THREE.Vector3().copy(defPos).addScaledVector(dirToDef, -strikeDist);

  // Beat 1 anticipation stance sits slightly behind strikePos so Cut 2 opens with a kinetic forward lunge
  const lungeBack = Math.min(0.56, Math.max(0.28, rawDist - strikeDist));
  const beat1Pos = new THREE.Vector3().copy(strikePos).addScaledVector(dirToDef, -lungeBack);

  const atkFaceYaw = Math.atan2(defPos.x - strikePos.x, defPos.z - strikePos.z);
  const defFaceYaw = Math.atan2(strikePos.x - defPos.x, strikePos.z - defPos.z);

  const sidePerp = new THREE.Vector3(-dirToDef.z, 0, dirToDef.x);
  if (sidePerp.z < 0) sidePerp.negate();

  const isPortrait = (camera.aspect || 0.65) < 0.65;
  const duelMid = new THREE.Vector3().addVectors(strikePos, defPos).multiplyScalar(0.5);

  // === Cut 1 Camera: Tight Hero Close-Up (fov 34°, portrait-safe crown & weapon headroom) ===
  const cut1StartCam = new THREE.Vector3()
    .copy(beat1Pos)
    .addScaledVector(dirToDef, isPortrait ? 3.25 : 2.45)
    .addScaledVector(sidePerp, isPortrait ? 2.05 : 1.48);
  cut1StartCam.y = Math.max(1.32, attackerHeight * 0.78);
  const cut1EndCam = new THREE.Vector3()
    .copy(beat1Pos)
    .addScaledVector(dirToDef, isPortrait ? 2.88 : 2.15)
    .addScaledVector(sidePerp, isPortrait ? 1.82 : 1.28);
  cut1EndCam.y = Math.max(1.24, attackerHeight * 0.74);
  const cut1Target = new THREE.Vector3(beat1Pos.x, attackerHeight * 0.58, beat1Pos.z);

  // === Cut 2 Camera: Whip-Pan Clash Framing (portrait-safe distance so neither hero clips) ===
  const cut2SideDist = isPortrait ? 6.35 : 4.15;
  const cut2CamPos = new THREE.Vector3()
    .copy(duelMid)
    .addScaledVector(sidePerp, cut2SideDist)
    .addScaledVector(dirToDef, isPortrait ? -0.22 : -0.62);
  cut2CamPos.y = isPortrait ? 2.42 : 2.02;
  const cut2Target = new THREE.Vector3(duelMid.x, 1.04, duelMid.z);

  // === Cut 3 Camera: Dramatic Low-Angle Heroic Follow-Through (fov 36°) ===
  const cut3CamStart = new THREE.Vector3()
    .copy(strikePos)
    .addScaledVector(dirToDef, isPortrait ? 3.15 : 2.45)
    .addScaledVector(sidePerp, isPortrait ? 2.85 : 2.05);
  cut3CamStart.y = 0.88;
  const cut3CamEnd = new THREE.Vector3()
    .copy(strikePos)
    .addScaledVector(dirToDef, isPortrait ? 2.85 : 2.15)
    .addScaledVector(sidePerp, isPortrait ? 3.15 : 2.35);
  cut3CamEnd.y = 1.05;
  const cut3Target = new THREE.Vector3(
    THREE.MathUtils.lerp(strikePos.x, duelMid.x, 0.30),
    attackerHeight * 0.56,
    THREE.MathUtils.lerp(strikePos.z, duelMid.z, 0.30),
  );

  const curCamPos = new THREE.Vector3().copy(cut1StartCam);
  const curLookTarget = new THREE.Vector3().copy(cut1Target);
  const isKnight = attackerType === "n";

  // Place rigs at Beat 1 positions and begin Cut 1 immediately
  atkRig.root.position.set(beat1Pos.x, 0, beat1Pos.z);
  atkRig.root.rotation.y = atkFaceYaw;
  defRig.root.position.set(defPos.x, 0, defPos.z);
  defRig.root.rotation.y = defFaceYaw;
  defRig.root.scale.setScalar(1);

  atkRig.play("charge");
  // Seek slightly into longer Beat 1 clips so the peak roar/summon/power-up lands right inside Cut 1
  if (attackerType === "r" || attackerType === "b" || attackerType === "k") {
    atkRig.actions.charge.time = 0.24;
    atkRig.update(0);
  }
  defRig.play("idle");

  vfx.resetCombat();
  vfx.prepareBeat1(attackerType, beat1Pos.x, beat1Pos.z, defPos.x, defPos.z, atkFaceYaw);
  vfx.group.visible = true;
  sound.playAttackVoice(atkVoice);

  camera.position.copy(cut1StartCam);
  camera.lookAt(cut1Target);
  camera.fov = BEAT1_FOV;
  camera.updateProjectionMatrix();

  let cut: DuelCut = 1;
  let cutT = 0;
  let totalElapsed = 0;
  let impactFired = false;
  let postHitT = 0;
  let defenderDissolved = false;
  let finished = false;
  let desiredFov = BEAT1_FOV;
  let defenderState: "ready" | "hit" | "defeat" = "ready";
  let vfxOriginX = beat1Pos.x;
  let vfxOriginZ = beat1Pos.z;
  let vfxActive = true;

  const enterCut2 = () => {
    cut = 2;
    cutT = 0;
    desiredFov = baseFov;

    atkRig.play("attack");
    sound.playSwing();
    sound.playFootstep(stepWeight);

    vfx.prepareStrike(attackerType, defPos.x, defPos.z, atkFaceYaw);
    vfx.group.visible = true;
    vfxOriginX = defPos.x;
    vfxOriginZ = defPos.z;
    vfxActive = true;
  };

  const fireImpact = () => {
    if (impactFired) return;
    impactFired = true;
    defenderState = "hit";

    // Defender reels cleanly with Mixamo hit_reaction before collapsing in Cut 3
    defRig.play("hit");
    sound.playCaptureImpact(isHeavy);
    sound.playDefeatVoice(defVoice);

    const bladeLine = atkRig.getBladeWorldLine();
    const isGroundTargeted = attackerType === "b" || attackerType === "r";
    const hitX = isGroundTargeted ? defPos.x : (bladeLine.tip.x + defPos.x) * 0.5;
    const hitY = isGroundTargeted
      ? 1.05
      : Math.max(0.85, (bladeLine.base.y + bladeLine.tip.y) * 0.5);
    const hitZ = isGroundTargeted ? defPos.z : (bladeLine.tip.z + defPos.z) * 0.5;

    vfx.triggerEpicImpact(hitX, hitY, hitZ, atkFaceYaw, isHeavy, attackerType);
    burstVfx.triggerDefeatBurst(defPos.x, defPos.z, defenderSide);

    // Locked-in movie impact juice: 95ms hit-stop, 0.22x slow-mo ramp, flash, FOV punch & shake
    callbacks.onImpactFlash(attackerSide);
    callbacks.onHitStop(0.095);
    callbacks.onSlowMo(isHeavy ? 0.34 : 0.26);
    callbacks.onFovPunch(isHeavy ? 7.2 : 5.0);
    callbacks.onShake(isHeavy ? 0.84 : 0.58);
  };

  const enterCut3 = () => {
    cut = 3;
    cutT = 0;
    desiredFov = BEAT3_FOV;
    defenderState = "defeat";

    atkRig.root.position.set(strikePos.x, 0, strikePos.z);
    atkRig.root.rotation.y = atkFaceYaw;
    atkRig.play("follow");
    if (attackerType === "k") {
      atkRig.actions.follow.time = 0.16;
      atkRig.update(0);
    }

    // Transition defender from hit_reaction into full defeat collapse + ash dissolve burst
    defRig.play("defeat");
    burstVfx.triggerDefeatBurst(defPos.x, defPos.z, defenderSide);

    // Instant heroic low-angle cut
    curCamPos.copy(cut3CamStart);
    curLookTarget.copy(cut3Target);
    camera.position.copy(curCamPos);
    camera.lookAt(curLookTarget);
  };

  const finish = (silent: boolean) => {
    if (finished) return;
    finished = true;
    vfxActive = false;
    cut = 0;
    desiredFov = baseFov;

    if (!silent && !impactFired) {
      impactFired = true;
      sound.playCaptureImpact(isHeavy);
      sound.playDefeatVoice(defVoice);
      vfx.triggerEpicImpact(defPos.x, 1.05, defPos.z, atkFaceYaw, isHeavy, attackerType);
      burstVfx.triggerDefeatBurst(defPos.x, defPos.z, defenderSide);
      callbacks.onShake(isHeavy ? 0.52 : 0.34);
    }

    camera.fov = baseFov;
    camera.updateProjectionMatrix();
    callbacks.onComplete(silent);
  };

  return {
    update(dt: number) {
      if (finished) return true;
      totalElapsed += dt;
      cutT += dt;

      // === CUT 1: Tight Hero Close-Up (Beat 1 Anticipation) ===
      if (cut === 1) {
        const p = Math.min(1, cutT / BEAT1_DURATION);
        const e = smoothstep01(p);
        curCamPos.lerpVectors(cut1StartCam, cut1EndCam, e);
        curLookTarget.copy(cut1Target);
        camera.position.copy(curCamPos);
        camera.lookAt(curLookTarget);

        if (p >= 1) {
          enterCut2();
        }
        return false;
      }

      // === CUT 2: Whip-Pan Clash + Impact + Defender hit_reaction ===
      if (cut === 2) {
        // Rapid whip-pan from Cut 1 into wide clash frame
        const whipLerp = Math.min(1, dt * 11.5);
        curCamPos.lerp(cut2CamPos, whipLerp);
        curLookTarget.lerp(cut2Target, Math.min(1, dt * 12.5));
        camera.position.copy(curCamPos);
        camera.lookAt(curLookTarget);

        // Kinetic forward lunge into strike position at the start of Cut 2
        if (cutT <= CUT2_LUNGE_DUR) {
          const lp = Math.min(1, cutT / CUT2_LUNGE_DUR);
          const le = smoothstep01(lp);
          const arcY = isKnight ? Math.sin(lp * Math.PI) * 0.92 : 0;
          atkRig.root.position.set(
            THREE.MathUtils.lerp(beat1Pos.x, strikePos.x, le),
            arcY,
            THREE.MathUtils.lerp(beat1Pos.z, strikePos.z, le),
          );
        } else {
          atkRig.root.position.set(strikePos.x, 0, strikePos.z);
        }
        atkRig.root.rotation.y = atkFaceYaw;
        defRig.root.rotation.y = defFaceYaw;

        const clipT = atkRig.getClipTime();
        if (!impactFired && (clipT >= atkRig.attackImpactTime || cutT >= 0.86)) {
          fireImpact();
        }

        if (impactFired) {
          postHitT += dt;
          // Subtle physical knockback recoil on defender during hit_reaction
          const recoil = smoothstep01(Math.min(1, postHitT / 0.22)) * 0.24;
          defRig.root.position.set(
            defPos.x + dirToDef.x * recoil,
            0,
            defPos.z + dirToDef.z * recoil,
          );

          if (postHitT >= POST_HIT_RECOIL_DUR || cutT >= 1.38) {
            enterCut3();
          }
        }
        return false;
      }

      // === CUT 3: Low-Angle Heroic Follow-Through + Defender Defeat Dissolve ===
      const p3 = Math.min(1, cutT / BEAT3_DURATION);
      const e3 = smoothstep01(p3);

      // Defender sinks & tapers smoothly into rising ash/embers while playing defeat
      const dissolveFrac = smoothstep01(Math.max(0, (p3 - 0.14) / 0.68));
      defRig.root.position.y = -dissolveFrac * 1.65;
      const shrinkXZ = 1 - dissolveFrac * 0.22;
      defRig.root.scale.set(shrinkXZ, 1 - dissolveFrac * 0.12, shrinkXZ);
      if (dissolveFrac >= 0.96 && !defenderDissolved) {
        defenderDissolved = true;
        defRig.root.visible = false;
        callbacks.onDefenderDissolved?.();
      }

      // Optional claim glide onto captured tile during final third of Cut 3
      if (claimPos && p3 > 0.62) {
        const cp = smoothstep01((p3 - 0.62) / 0.38);
        atkRig.root.position.set(
          THREE.MathUtils.lerp(strikePos.x, claimPos.x, cp),
          0,
          THREE.MathUtils.lerp(strikePos.z, claimPos.z, cp),
        );
        if (finalYaw !== undefined) {
          atkRig.root.rotation.y = lerpAngle(atkFaceYaw, finalYaw, cp);
        }
        // Begin easing camera smoothly back toward board pose
        curCamPos.lerpVectors(cut3CamEnd, savedCamPos, cp * 0.55);
        curLookTarget.lerpVectors(cut3Target, savedCamTarget, cp * 0.55);
        desiredFov = THREE.MathUtils.lerp(BEAT3_FOV, baseFov, cp);
      } else {
        curCamPos.lerpVectors(cut3CamStart, cut3CamEnd, e3);
        curLookTarget.copy(cut3Target);
      }

      camera.position.copy(curCamPos);
      camera.lookAt(curLookTarget);

      if (p3 >= 1) {
        finish(false);
        return true;
      }
      return false;
    },

    skip(silent = false) {
      finish(silent);
    },

    getState(): DuelStateSnapshot {
      const beatLabel =
        cut === 1
          ? "Beat 1 · Anticipation"
          : cut === 2
            ? "Beat 2 · Clash"
            : cut === 3
              ? "Beat 3 · Follow-Through"
              : "Idle";
      return {
        active: !finished,
        cut,
        beatLabel,
        elapsed: totalElapsed,
        defenderState,
        desiredFov,
      };
    },

    getActiveVfxTarget() {
      if (!vfxActive || finished) return null;
      return {
        side: attackerSide,
        rig: atkRig,
        originX: vfxOriginX,
        originZ: vfxOriginZ,
        impactTime: atkRig.attackImpactTime,
      };
    },
  };
}
