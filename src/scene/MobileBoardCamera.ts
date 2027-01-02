import * as THREE from "three";

export type CamPreset = "board" | "hero" | "top";

export interface MobileCameraPose {
  tx: number;
  tz: number;
  yaw: number;
  elev: number;
  dist: number;
}

export interface MobileBoardCameraOptions {
  camera: THREE.PerspectiveCamera;
  domElement: HTMLElement;
  panLimit?: number;
  minDist?: number;
  maxDist?: number;
  minElev?: number;
  maxElev?: number;
  onTap?: (clientX: number, clientY: number) => void;
  onGestureUnlock?: () => void;
}

export interface MobileBoardCamera {
  target: THREE.Vector3;
  enabled: boolean;
  userHasMoved: boolean;
  applyPreset: (preset: CamPreset, instant?: boolean) => void;
  getPreset: () => CamPreset;
  savePose: () => MobileCameraPose;
  lerpToPose: (pose: MobileCameraPose) => void;
  cancelLerp: () => void;
  panTargetForTest: (x: number, z: number) => void;
  getState: () => {
    target: number[];
    position: number[];
    yawDeg: number;
    elevDeg: number;
    dist: number;
    gestureScheme: string;
    enabled: boolean;
  };
  update: (dt: number) => void;
  dispose: () => void;
}

function wrapAngle(a: number): number {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}

/**
 * Custom mobile-first 3D chessboard camera (Google Maps / Total War Mobile gesture grammar):
 * - Quick single tap (< 10px): fires onTap(clientX, clientY) for chess selection/move
 * - 1-finger drag: floor-parallel inertial Pan across the board (clamped to [-panLimit, +panLimit])
 * - 2-finger pinch: Zoom in/out
 * - 2-finger twist (Board Follows Fingers): Rotate left/right (Yaw)
 * - 2-finger vertical drag: Tilt elevation angle (Pitch) between Hero & Top-Down
 * - Desktop fallback: Left-drag = Pan, Right/Shift-drag = Rotate + Tilt, Mouse wheel = Zoom
 */
export function createMobileBoardCamera(opts: MobileBoardCameraOptions): MobileBoardCamera {
  const {
    camera,
    domElement,
    panLimit = 7.4,
    minDist = 5.5,
    maxDist = 46.0,
    minElev = 0.26,
    maxElev = 1.44,
    onTap,
    onGestureUnlock,
  } = opts;

  const target = new THREE.Vector3(0, 0, 0.45);
  let enabled = true;
  let userHasMoved = false;
  let currentPreset: CamPreset = "board";

  const state: MobileCameraPose & { vx: number; vz: number } = {
    tx: 0,
    tz: 0.45,
    yaw: 0,
    elev: 0.76,
    dist: 24.0,
    vx: 0,
    vz: 0,
  };

  let lerpGoal: MobileCameraPose | null = null;

  const getPresetPose = (preset: CamPreset): MobileCameraPose => {
    const aspect = Math.max(0.42, camera.aspect || 0.65);
    const vHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    const hHalf = vHalf * aspect;
    const halfBoardWithMargin = 7.7;

    if (preset === "top") {
      const dist = Math.max(20.5, halfBoardWithMargin / hHalf + 1.2);
      return { tx: 0, tz: 0, yaw: 0, elev: 1.43, dist };
    }
    if (preset === "hero") {
      const dist = Math.max(18.0, (halfBoardWithMargin * 1.04) / hHalf + 2.6);
      return { tx: 0, tz: 0.25, yaw: 0.48, elev: 0.50, dist };
    }
    const dist = Math.max(20.0, halfBoardWithMargin / hHalf + 3.2);
    return { tx: 0, tz: 0.45, yaw: 0, elev: 0.75, dist };
  };

  const syncCameraTransform = () => {
    const cosE = Math.cos(state.elev);
    const sinE = Math.sin(state.elev);
    const sinY = Math.sin(state.yaw);
    const cosY = Math.cos(state.yaw);

    target.set(state.tx, 0, state.tz);
    camera.position.set(
      state.tx + sinY * cosE * state.dist,
      sinE * state.dist,
      state.tz + cosY * cosE * state.dist,
    );
    camera.lookAt(target);
  };

  const applyPreset = (preset: CamPreset, instant = false) => {
    currentPreset = preset;
    const pose = getPresetPose(preset);
    state.vx = 0;
    state.vz = 0;
    if (instant) {
      lerpGoal = null;
      state.tx = pose.tx;
      state.tz = pose.tz;
      state.yaw = pose.yaw;
      state.elev = pose.elev;
      state.dist = pose.dist;
      syncCameraTransform();
    } else {
      lerpGoal = pose;
    }
  };

  // Pointer tracking for 1-finger pan + 2-finger pinch/twist/tilt
  const pointers = new Map<number, { x: number; y: number; button: number }>();
  let downX = 0;
  let downY = 0;
  let downTime = 0;
  let moved = false;
  let hadMultiTouch = false;
  let rightDrag = false;
  let prevSingle: { x: number; y: number } | null = null;
  let prevTwo: { dist: number; angle: number; midY: number } | null = null;
  let pinchUnlocked = false;
  let twistUnlocked = false;
  let tiltUnlocked = false;
  let accumPinch = 0;
  let accumTwist = 0;
  let accumTilt = 0;

  const getTwoSnapshot = () => {
    const arr = [...pointers.values()];
    const a = arr[0];
    const b = arr[1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    return {
      dist: Math.hypot(dx, dy),
      angle: Math.atan2(dy, dx),
      midY: (a.y + b.y) * 0.5,
    };
  };

  const panByPixels = (dx: number, dy: number) => {
    const h = Math.max(240, domElement.clientHeight || 600);
    const focal = (h * 0.5) / Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    const scale = state.dist / Math.max(220, focal);
    const sinY = Math.sin(state.yaw);
    const cosY = Math.cos(state.yaw);
    const pitchBoost = Math.min(2.15, 1 / Math.max(0.36, Math.sin(state.elev)));

    const dRight = -dx * scale;
    const dFwd = dy * scale * pitchBoost;
    const moveX = cosY * dRight + -sinY * dFwd;
    const moveZ = -sinY * dRight + -cosY * dFwd;

    state.tx = THREE.MathUtils.clamp(state.tx + moveX, -panLimit, panLimit);
    state.tz = THREE.MathUtils.clamp(state.tz + moveZ, -panLimit, panLimit);
    state.vx = moveX * 0.55;
    state.vz = moveZ * 0.55;
  };

  const onContextMenu = (e: Event) => e.preventDefault();
  domElement.addEventListener("contextmenu", onContextMenu);

  const onPointerDown = (e: PointerEvent) => {
    onGestureUnlock?.();
    if (!enabled) return;
    domElement.setPointerCapture(e.pointerId);
    lerpGoal = null;
    state.vx = 0;
    state.vz = 0;

    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button });

    if (pointers.size === 1) {
      downX = e.clientX;
      downY = e.clientY;
      downTime = performance.now();
      moved = false;
      hadMultiTouch = false;
      rightDrag = e.button === 2 || e.shiftKey;
      prevSingle = { x: e.clientX, y: e.clientY };
      prevTwo = null;
    } else if (pointers.size === 2) {
      hadMultiTouch = true;
      moved = true;
      userHasMoved = true;
      prevSingle = null;
      prevTwo = getTwoSnapshot();
      pinchUnlocked = false;
      twistUnlocked = false;
      tiltUnlocked = false;
      accumPinch = 0;
      accumTwist = 0;
      accumTilt = 0;
    }
  };
  domElement.addEventListener("pointerdown", onPointerDown);

  const onPointerMove = (e: PointerEvent) => {
    if (!enabled || !pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button });

    if (pointers.size === 1 && prevSingle) {
      const dx = e.clientX - prevSingle.x;
      const dy = e.clientY - prevSingle.y;
      prevSingle = { x: e.clientX, y: e.clientY };

      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 10) {
        moved = true;
        userHasMoved = true;
      }
      if (!moved) return;

      if (rightDrag) {
        // Desktop right-drag / Shift+drag: rotate & tilt
        state.yaw = wrapAngle(state.yaw + dx * 0.0072);
        state.elev = THREE.MathUtils.clamp(state.elev + dy * 0.0052, minElev, maxElev);
      } else {
        // 1-finger drag: floor-parallel board Pan
        panByPixels(dx, dy);
      }
    } else if (pointers.size === 2 && prevTwo) {
      const cur = getTwoSnapshot();
      const dDist = cur.dist - prevTwo.dist;
      const dAngle = wrapAngle(cur.angle - prevTwo.angle);
      const dMidY = cur.midY - prevTwo.midY;

      accumPinch += Math.abs(dDist);
      accumTwist += Math.abs(dAngle);
      accumTilt += Math.abs(dMidY);

      if (!pinchUnlocked && accumPinch > 8) pinchUnlocked = true;
      if (!twistUnlocked && accumTwist > 0.065) twistUnlocked = true;
      if (!tiltUnlocked && accumTilt > 12) tiltUnlocked = true;

      // 1) Pinch zoom
      if (pinchUnlocked && prevTwo.dist > 10 && cur.dist > 10) {
        state.dist = THREE.MathUtils.clamp(state.dist * (prevTwo.dist / cur.dist), minDist, maxDist);
      }
      // 2) Two-finger twist rotate (Board Follows Fingers)
      if (twistUnlocked) {
        state.yaw = wrapAngle(state.yaw + dAngle * 1.15);
      }
      // 3) Two-finger vertical drag tilt
      if (tiltUnlocked) {
        state.elev = THREE.MathUtils.clamp(state.elev + dMidY * 0.0052, minElev, maxElev);
      }
      prevTwo = cur;
    }
  };
  domElement.addEventListener("pointermove", onPointerMove);

  const handlePointerEnd = (e: PointerEvent) => {
    onGestureUnlock?.();
    if (!pointers.has(e.pointerId)) return;

    const wasTap =
      enabled &&
      pointers.size === 1 &&
      !moved &&
      !hadMultiTouch &&
      !rightDrag &&
      performance.now() - downTime < 460;

    pointers.delete(e.pointerId);

    if (wasTap) {
      onTap?.(e.clientX, e.clientY);
    }

    if (pointers.size === 1) {
      const remaining = [...pointers.values()][0];
      prevSingle = { x: remaining.x, y: remaining.y };
      prevTwo = null;
      moved = true; // Never fire a stray tap when lifting finger #2
    } else if (pointers.size === 0) {
      prevSingle = null;
      prevTwo = null;
      rightDrag = false;
    }
  };

  domElement.addEventListener("pointerup", handlePointerEnd);
  domElement.addEventListener("pointercancel", handlePointerEnd);

  const onWheel = (e: WheelEvent) => {
    if (!enabled) return;
    e.preventDefault();
    lerpGoal = null;
    userHasMoved = true;
    state.dist = THREE.MathUtils.clamp(state.dist * (1 + e.deltaY * 0.0011), minDist, maxDist);
  };
  domElement.addEventListener("wheel", onWheel, { passive: false });

  return {
    target,
    get enabled() {
      return enabled;
    },
    set enabled(v: boolean) {
      enabled = v;
      if (!v) {
        pointers.clear();
        prevSingle = null;
        prevTwo = null;
        state.vx = 0;
        state.vz = 0;
      }
    },
    get userHasMoved() {
      return userHasMoved;
    },
    set userHasMoved(v: boolean) {
      userHasMoved = v;
    },
    applyPreset,
    getPreset: () => currentPreset,
    savePose: () => ({
      tx: state.tx,
      tz: state.tz,
      yaw: state.yaw,
      elev: state.elev,
      dist: state.dist,
    }),
    lerpToPose: (pose: MobileCameraPose) => {
      lerpGoal = { ...pose };
    },
    cancelLerp: () => {
      lerpGoal = null;
    },
    panTargetForTest: (x: number, z: number) => {
      lerpGoal = null;
      userHasMoved = true;
      state.tx = THREE.MathUtils.clamp(x, -panLimit, panLimit);
      state.tz = THREE.MathUtils.clamp(z, -panLimit, panLimit);
      syncCameraTransform();
    },
    getState: () => ({
      target: [state.tx, 0, state.tz],
      position: camera.position.toArray(),
      yawDeg: Math.round((state.yaw * 180) / Math.PI),
      elevDeg: Math.round((state.elev * 180) / Math.PI),
      dist: Number(state.dist.toFixed(2)),
      gestureScheme: "1F-pan_2F-twist-tilt-pinch",
      enabled,
    }),
    update(dt: number) {
      if (!enabled) return;

      if (lerpGoal) {
        const k = Math.min(1, dt * 7.2);
        state.tx += (lerpGoal.tx - state.tx) * k;
        state.tz += (lerpGoal.tz - state.tz) * k;
        state.yaw = wrapAngle(state.yaw + wrapAngle(lerpGoal.yaw - state.yaw) * k);
        state.elev += (lerpGoal.elev - state.elev) * k;
        state.dist += (lerpGoal.dist - state.dist) * k;
        if (
          Math.hypot(state.tx - lerpGoal.tx, state.tz - lerpGoal.tz) < 0.03 &&
          Math.abs(wrapAngle(state.yaw - lerpGoal.yaw)) < 0.008 &&
          Math.abs(state.elev - lerpGoal.elev) < 0.008 &&
          Math.abs(state.dist - lerpGoal.dist) < 0.05
        ) {
          state.tx = lerpGoal.tx;
          state.tz = lerpGoal.tz;
          state.yaw = lerpGoal.yaw;
          state.elev = lerpGoal.elev;
          state.dist = lerpGoal.dist;
          lerpGoal = null;
        }
      } else if (pointers.size === 0 && (Math.abs(state.vx) > 0.002 || Math.abs(state.vz) > 0.002)) {
        const decay = Math.pow(0.86, dt * 60);
        state.tx = THREE.MathUtils.clamp(state.tx + state.vx, -panLimit, panLimit);
        state.tz = THREE.MathUtils.clamp(state.tz + state.vz, -panLimit, panLimit);
        state.vx *= decay;
        state.vz *= decay;
      }

      syncCameraTransform();
    },
    dispose() {
      domElement.removeEventListener("contextmenu", onContextMenu);
      domElement.removeEventListener("pointerdown", onPointerDown);
      domElement.removeEventListener("pointermove", onPointerMove);
      domElement.removeEventListener("pointerup", handlePointerEnd);
      domElement.removeEventListener("pointercancel", handlePointerEnd);
      domElement.removeEventListener("wheel", onWheel);
      pointers.clear();
    },
  };
}
