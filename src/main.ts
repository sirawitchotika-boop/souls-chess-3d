import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { createStage } from "./scene/Stage";
import { loadKing, type AnimName, type LoadedKing } from "./scene/CharacterRig";
import { createCombatVFX } from "./scene/CombatVFX";

const qs = new URLSearchParams(location.search);
const pMode = qs.get("mode") || "white";
const pAnim = (qs.get("anim") || "idle") as AnimName;
const pT = qs.has("t") ? parseFloat(qs.get("t")!) : null;
const pCam = qs.get("cam") || "hero";
const pBadge = qs.get("badge") === "1";
const pSpin = qs.get("spin") === "1";

const stageEl = document.getElementById("stage")!;
const canvas = document.getElementById("glCanvas") as HTMLCanvasElement;
const loaderEl = document.getElementById("loader")!;
const errBox = document.getElementById("errBox")!;
const errTxt = document.getElementById("errTxt")!;
const swatch = document.getElementById("swatch")!;
const label = document.getElementById("label")!;
const animPill = document.getElementById("animPill")!;
const badgeA = document.getElementById("badgeA")!;
const badgeB = document.getElementById("badgeB")!;

function showErr(e: unknown) {
  console.error("[SoulsChess3D]", e);
  errTxt.textContent = String(e);
  errBox.style.display = "block";
  loaderEl.style.display = "none";
}

window.addEventListener("error", (ev) => {
  if (ev.message?.includes("ResizeObserver")) return;
  showErr(ev.message || ev.error);
});

async function boot() {
  const stage = createStage(canvas);
  const { renderer, scene, camera, tileA, tileB } = stage;

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 2.0;
  controls.maxDistance = 12.0;
  controls.maxPolarAngle = Math.PI * 0.485;

  // Load both real sculpted Soulslike Kings + motion-captured clips + CC0 weapons in parallel
  const [kingA, kingB] = await Promise.all([
    loadKing({
      side: "white",
      name: "Roderic Montcada",
      modelUrl: "./assets/opengame/king_white.glb",
      targetHeight: 1.88,
      weapon: {
        url: "./assets/weapons/claymore.glb",
        targetLength: 1.66,
        gripFractionFromMin: 0.192,
        bladeBaseFrac: 0.14,
        handleScaleX: 0.54,
        handleScaleZ: 0.64,
        palmOffset: 0.032,
        palmLerp: 0.72,
        oneHandPitchRad: 0.26,
        oneHandOutwardRad: 0.20,
        edgeSpinRad: 0,
        tintHex: 0xe2e6ee,
        metalness: 0.88,
        roughness: 0.22,
        emissiveHex: 0x3b1804,
        emissiveIntensity: 0.22,
      },
      animUrls: {
        idle: "./assets/opengame/anims/great_sword_idle.glb",
        move: "./assets/opengame/anims/sword_and_shield_run.glb",
        attack: "./assets/opengame/anims/great_sword_slash.glb",
        defeat: "./assets/opengame/anims/falling_back_death.glb",
      },
      // Snappy claymore rhythm: crisp coil -> explosive cleave (0.68..1.10s) -> athletic guard recovery (~0.91s total)
      attackSpeedCurve: (clipT: number) => {
        if (clipT < 0.68) return 1.70;
        if (clipT < 1.10) return 2.35;
        return 1.72;
      },
      attackTrimEnd: 1.66,
    }),
    loadKing({
      side: "black",
      name: "Istra of Caldera",
      modelUrl: "./assets/opengame/king_black.glb",
      targetHeight: 1.92,
      weapon: {
        url: "./assets/weapons/battle_axe.glb",
        targetLength: 1.54,
        gripFractionFromMin: 0.31,
        bladeBaseFrac: 0.34,
        handleScaleX: 0.56,
        handleScaleZ: 0.66,
        palmOffset: 0.032,
        palmLerp: 0.72,
        oneHandPitchRad: 0.30,
        oneHandOutwardRad: 0.28,
        edgeSpinRad: 0,
        tintHex: 0xb8c4d8,
        metalness: 0.86,
        roughness: 0.26,
        emissiveHex: 0x0d2f5e,
        emissiveIntensity: 0.32,
      },
      animUrls: {
        idle: "./assets/opengame/anims/great_sword_idle.glb",
        move: "./assets/opengame/anims/sword_and_shield_run.glb",
        attack: "./assets/opengame/anims/great_sword_spin_attack.glb",
        defeat: "./assets/opengame/anims/standing_death.glb",
      },
      // Relentless 2-beat whirlwind + weighty ground slam (~1.01s total)
      attackSpeedCurve: (clipT: number) => {
        if (clipT < 0.26) return 1.72;
        if (clipT < 0.68) return 1.95;
        if (clipT < 0.84) return 1.58;
        if (clipT < 1.26) return 2.20;
        if (clipT < 1.38) return 1.20; // brief weighty settle as axe bites stone
        return 1.68;
      },
      attackTrimEnd: 1.80,
    }),
  ]);

  const vfxA = createCombatVFX("white");
  const vfxB = createCombatVFX("black");
  scene.add(kingA.root, kingB.root, vfxA.group, vfxB.group);

  let mode: "white" | "black" | "compare" = ["white", "black", "compare"].includes(pMode) ? (pMode as "white" | "black" | "compare") : "white";
  let anim: AnimName = ["idle", "move", "attack", "defeat"].includes(pAnim) ? pAnim : "idle";
  let animT = pT !== null && !Number.isNaN(pT) ? pT : 0;
  let frozenT = pT !== null && !Number.isNaN(pT);
  let camPreset: "hero" | "board" | "top" = ["hero", "board", "top"].includes(pCam) ? (pCam as "hero" | "board" | "top") : "hero";
  let showBadge = pBadge;
  let autoSpin = pSpin;

  const setCam = (preset: "hero" | "board" | "top") => {
    camPreset = preset;
    document.querySelectorAll<HTMLButtonElement>("[data-cam]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.cam === preset));
    });
    if (mode === "compare") {
      if (preset === "hero") { camera.position.set(0.0, 1.95, 7.65); controls.target.set(0, 1.0, 0); }
      else if (preset === "board") { camera.position.set(1.6, 4.6, 7.2); controls.target.set(0, 0.72, 0); }
      else { camera.position.set(0.0, 7.8, 0.65); controls.target.set(0, 0.15, 0); }
    } else {
      if (preset === "hero") { camera.position.set(1.45, 1.68, 4.85); controls.target.set(0, 1.02, 0); }
      else if (preset === "board") { camera.position.set(1.35, 3.45, 4.15); controls.target.set(0, 0.75, 0); }
      else { camera.position.set(0.0, 5.2, 0.45); controls.target.set(0, 0.12, 0); }
    }
    controls.update();
  };

  const applyMode = (m: "white" | "black" | "compare") => {
    mode = m;
    document.getElementById("btnWhite")!.setAttribute("aria-pressed", String(m === "white"));
    document.getElementById("btnBlack")!.setAttribute("aria-pressed", String(m === "black"));
    document.getElementById("btnCompare")!.setAttribute("aria-pressed", String(m === "compare"));

    const showA = m === "white" || m === "compare";
    const showB = m === "black" || m === "compare";
    kingA.root.visible = showA; tileA.visible = showA; vfxA.group.visible = showA;
    kingB.root.visible = showB; tileB.visible = showB; vfxB.group.visible = showB;

    if (m === "compare") {
      kingA.root.position.set(-0.92, 0, 0); kingA.root.rotation.y = 0.78;
      tileA.position.set(-0.92, 0, 0);
      kingB.root.position.set(0.92, 0, 0); kingB.root.rotation.y = -0.78;
      tileB.position.set(0.92, 0, 0);
      swatch.style.background = "linear-gradient(90deg,#f59536,#5cbfff)";
      label.textContent = "Roderic vs Istra";
    } else {
      kingA.root.position.set(0, 0, 0); kingA.root.rotation.y = 0.0; tileA.position.set(0, 0, 0);
      kingB.root.position.set(0, 0, 0); kingB.root.rotation.y = 0.0; tileB.position.set(0, 0, 0);
      swatch.style.background = m === "white" ? "#f59536" : "#5cbfff";
      label.textContent = m === "white" ? "Roderic · King A" : "Istra · King B";
    }
    setCam(camPreset);
    vfxA.resetCombat();
    vfxB.resetCombat();
  };

  const applyAnim = (a: AnimName, overrideT?: number) => {
    anim = a;
    animT = overrideT ?? 0;
    frozenT = overrideT !== undefined;
    document.querySelectorAll<HTMLButtonElement>("[data-anim]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.anim === a));
    });
    const labels: Record<AnimName, string> = {
      idle: "Idle",
      move: "March",
      attack: mode === "black" ? "Spin Cleave" : (mode === "white" ? "GS Slash" : "Dual Strike"),
      defeat: "Death",
    };
    animPill.textContent = labels[a];
    if (a === "attack" || overrideT !== undefined) {
      vfxA.resetCombat();
      vfxB.resetCombat();
    }
    kingA.play(a, overrideT);
    kingB.play(a, overrideT);
  };

  // UI listeners
  document.getElementById("btnWhite")!.addEventListener("click", () => applyMode("white"));
  document.getElementById("btnBlack")!.addEventListener("click", () => applyMode("black"));
  document.getElementById("btnCompare")!.addEventListener("click", () => applyMode("compare"));
  document.getElementById("btnBadge")!.addEventListener("click", (e) => {
    showBadge = !showBadge;
    (e.currentTarget as HTMLButtonElement).setAttribute("aria-pressed", String(showBadge));
    if (!showBadge) { badgeA.style.display = "none"; badgeB.style.display = "none"; }
  });
  document.getElementById("btnSpin")!.addEventListener("click", (e) => {
    autoSpin = !autoSpin;
    (e.currentTarget as HTMLButtonElement).setAttribute("aria-pressed", String(autoSpin));
  });
  document.querySelectorAll<HTMLButtonElement>("[data-anim]").forEach((b) => {
    b.addEventListener("click", () => applyAnim(b.dataset.anim as AnimName));
  });
  document.querySelectorAll<HTMLButtonElement>("[data-cam]").forEach((b) => {
    b.addEventListener("click", () => setCam(b.dataset.cam as "hero" | "board" | "top"));
  });

  // Initial state
  applyMode(mode);
  applyAnim(anim, frozenT ? animT : undefined);
  document.getElementById("btnBadge")!.setAttribute("aria-pressed", String(showBadge));
  document.getElementById("btnSpin")!.setAttribute("aria-pressed", String(autoSpin));

  // Safe sizing
  let w = 1, h = 1;
  const resize = () => {
    const r = stageEl.getBoundingClientRect();
    const nw = Math.max(1, Math.floor(r.width));
    const nh = Math.max(1, Math.floor(r.height));
    if (nw === w && nh === h) return;
    w = nw; h = nh;
    renderer.setSize(nw, nh, false);
    camera.aspect = nw / nh;
    camera.updateProjectionMatrix();
  };
  resize();
  if ("ResizeObserver" in window) {
    let raf = 0;
    new ResizeObserver(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; resize(); }); }).observe(stageEl);
  } else {
    globalThis.addEventListener("resize", resize);
  }

  const headWorld = new THREE.Vector3();
  const updateBadge = (el: HTMLElement, k: LoadedKing) => {
    if (!showBadge || !k.root.visible) { el.style.display = "none"; return; }
    k.headMarker.getWorldPosition(headWorld);
    headWorld.project(camera);
    if (headWorld.z > 1) { el.style.display = "none"; return; }
    const x = Math.max(66, Math.min(w - 66, (headWorld.x * 0.5 + 0.5) * w));
    const y = Math.max(38, (-headWorld.y * 0.5 + 0.5) * h);
    el.style.left = `${x.toFixed(1)}px`;
    el.style.top = `${y.toFixed(1)}px`;
    el.style.display = "inline-flex";
  };

  // Expose helpers for deterministic multi-frame GIF & close-up grip capture in headless Chrome
  let last = performance.now();
  let globalT = frozenT ? animT : 0;
  let frameCount = 0;

  (window as unknown as Record<string, unknown>).__SOULS_SEEK = (newMode: "white" | "black" | "compare", newAnim: AnimName, tSec: number, newCam?: "hero" | "board" | "top") => {
    controls.minDistance = 2.0;
    applyMode(newMode);
    if (newCam) setCam(newCam);
    globalT = tSec;
    applyAnim(newAnim, tSec);
    renderOnce(0);
  };

  (window as unknown as Record<string, unknown>).__SOULS_START_LIVE = (newMode: "white" | "black" | "compare", newAnim: AnimName, newCam?: "hero" | "board" | "top") => {
    controls.minDistance = 2.0;
    applyMode(newMode);
    if (newCam) setCam(newCam);
    applyAnim(newAnim);
    frozenT = true; // let __SOULS_STEP drive deterministic real-time dt steps
    renderOnce(0);
  };

  (window as unknown as Record<string, unknown>).__SOULS_STEP = (stepDt: number) => {
    frozenT = false;
    renderOnce(stepDt);
    frozenT = true;
    return {
      anim,
      clipA: kingA.getClipTime(),
      clipB: kingB.getClipTime(),
    };
  };

  (window as unknown as Record<string, unknown>).__SOULS_FOCUS_GRIP = (
    newMode: "white" | "black",
    newAnim: AnimName,
    tSec: number,
    dist = 0.95,
    yawDeg = 24,
    pitchDeg = 10,
  ) => {
    applyMode(newMode);
    globalT = tSec;
    applyAnim(newAnim, tSec);
    const k = newMode === "white" ? kingA : kingB;
    k.updateWeaponGrip();
    scene.updateMatrixWorld(true);
    const grip = k.getGripWorldCenter();
    const yaw = (yawDeg * Math.PI) / 180;
    const pitch = (pitchDeg * Math.PI) / 180;
    controls.minDistance = 0.3;
    controls.target.copy(grip);
    camera.position.set(
      grip.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      grip.y + Math.sin(pitch) * dist,
      grip.z + Math.cos(yaw) * Math.cos(pitch) * dist,
    );
    controls.update();
    renderOnce(0);
  };

  function renderOnce(dt: number) {
    const activeDt = !frozenT && dt > 0 ? dt : 0;
    if (activeDt > 0) {
      globalT += activeDt;
      animT += activeDt;
      if (kingA.root.visible) kingA.update(activeDt);
      if (kingB.root.visible) kingB.update(activeDt);
      if (anim === "attack") {
        const doneA = !kingA.root.visible || kingA.isAttackComplete();
        const doneB = !kingB.root.visible || kingB.isAttackComplete();
        if (doneA && doneB) {
          applyAnim("idle");
        }
      }
      if (autoSpin) {
        controls.autoRotate = true;
        controls.autoRotateSpeed = 1.6;
      } else {
        controls.autoRotate = false;
      }
    }
    controls.update();
    if (kingA.root.visible) kingA.updateWeaponGrip();
    if (kingB.root.visible) kingB.updateWeaponGrip();
    scene.updateMatrixWorld(true);

    if (kingA.root.visible) {
      const b = kingA.getBladeWorldLine();
      vfxA.update(globalT, activeDt, anim, kingA.getClipTime(), b.base, b.tip, kingA.root.position.x);
    }
    if (kingB.root.visible) {
      const b = kingB.getBladeWorldLine();
      vfxB.update(globalT, activeDt, anim, kingB.getClipTime(), b.base, b.tip, kingB.root.position.x);
    }

    renderer.render(scene, camera);
    updateBadge(badgeA, kingA);
    updateBadge(badgeB, kingB);

    frameCount++;
    if (frameCount === 2) {
      loaderEl.style.display = "none";
      document.body.dataset.ready = "true";
    }
  }

  function loop(now: number) {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) * 0.001));
    last = now;
    renderOnce(dt);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}

boot().catch(showErr);
