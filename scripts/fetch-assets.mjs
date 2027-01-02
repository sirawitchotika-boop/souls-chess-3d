import fs from "node:fs";
import path from "node:path";
import { ANIMATION_ASSETS, CHARACTER_ASSETS, WEAPON_ASSETS } from "./asset-manifest.mjs";
import { runOptimize } from "./optimize-assets.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

const DRACO_FILES = [
  "draco_decoder.js",
  "draco_decoder.wasm",
  "draco_wasm_wrapper.js",
];

async function downloadFile(url, outRel) {
  const outPath = path.join(ROOT, outRel);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 10000) {
    console.log(`[skip] ${outRel} (${(fs.statSync(outPath).size / 1024).toFixed(0)} KB)`);
    return;
  }
  console.log(`[get]  ${url} -> ${outRel}`);
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 4 || buf.toString("ascii", 0, 4) !== "glTF") {
    throw new Error(`Invalid GLB header for ${url} (${buf.length} bytes)`);
  }
  fs.writeFileSync(outPath, buf);
  console.log(`[ok]   ${outRel} (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
}

function syncDracoDecoders() {
  const srcDir = path.join(ROOT, "node_modules/three/examples/jsm/libs/draco/gltf");
  const outDir = path.join(ROOT, "public/draco");
  fs.mkdirSync(outDir, { recursive: true });
  for (const file of DRACO_FILES) {
    const src = path.join(srcDir, file);
    const dst = path.join(outDir, file);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing Draco decoder file at ${src}. Run npm ci first.`);
    }
    fs.copyFileSync(src, dst);
  }
  const unusedEncoder = path.join(outDir, "draco_encoder.js");
  if (fs.existsSync(unusedEncoder)) fs.unlinkSync(unusedEncoder);
  console.log(`[ok]   Synced ${DRACO_FILES.length} Draco decoder files -> public/draco/`);
}

function hasCachedOptimizedAssets() {
  for (const ch of CHARACTER_ASSETS) {
    const hero = path.join(ROOT, `public/assets/opengame/${ch.key}.glb`);
    const mid = path.join(ROOT, `public/assets/opengame/${ch.key}_mid.glb`);
    const low = path.join(ROOT, `public/assets/opengame/${ch.key}_low.glb`);
    if (!fs.existsSync(hero) || fs.statSync(hero).size < 20000) return false;
    if (!fs.existsSync(mid) || fs.statSync(mid).size < 20000) return false;
    if (!fs.existsSync(low) || fs.statSync(low).size < 10000) return false;
  }
  for (const anim of ANIMATION_ASSETS) {
    const p = path.join(ROOT, `public/assets/opengame/anims/${anim}.glb`);
    if (!fs.existsSync(p) || fs.statSync(p).size < 5000) return false;
  }
  for (const w of WEAPON_ASSETS) {
    const p = path.join(ROOT, `public/assets/weapons/${w.key}.glb`);
    if (!fs.existsSync(p) || fs.statSync(p).size < 5000) return false;
  }
  return true;
}

async function main() {
  syncDracoDecoders();
  if (process.argv.includes("--draco-only")) {
    return;
  }

  const force = process.argv.includes("--force");
  if (!force && hasCachedOptimizedAssets()) {
    console.log(
      `[ok]   All ${CHARACTER_ASSETS.length} optimized characters, ${ANIMATION_ASSETS.length} animations, and ${WEAPON_ASSETS.length} weapons already present.`,
    );
    return;
  }

  // 1. Download raw OpenGame characters into gitignored .cache/assets-raw/characters/
  for (const ch of CHARACTER_ASSETS) {
    const optOut = path.join(ROOT, `public/assets/opengame/${ch.key}.glb`);
    const rawRel = `.cache/assets-raw/characters/${ch.key}.glb`;
    if (!force && fs.existsSync(optOut) && fs.statSync(optOut).size > 20000 && fs.existsSync(path.join(ROOT, rawRel))) {
      console.log(`[skip] ${ch.key} (raw + optimized cached)`);
      continue;
    }
    const meta = await fetch(`https://characters.opengame.io/v1/characters/${ch.id}`).then((r) => {
      if (!r.ok) throw new Error(`Character API HTTP ${r.status} for ${ch.id}`);
      return r.json();
    });
    const url = meta.small?.glb || meta.model?.glb;
    if (!url) throw new Error(`No GLB URL for ${ch.id}`);
    await downloadFile(url, rawRel);
  }

  // 2. Download shared Mixamo animation clips (lightweight skeleton-only GLBs)
  for (const anim of ANIMATION_ASSETS) {
    const outRel = `public/assets/opengame/anims/${anim}.glb`;
    if (!force && fs.existsSync(path.join(ROOT, outRel)) && fs.statSync(path.join(ROOT, outRel)).size > 5000) {
      console.log(`[skip] ${outRel}`);
      continue;
    }
    const meta = await fetch(`https://characters.opengame.io/v1/animations/${anim}`).then((r) => {
      if (!r.ok) throw new Error(`Animation API HTTP ${r.status} for ${anim}`);
      return r.json();
    });
    await downloadFile(meta.glb, outRel);
  }

  // 3. Download raw CC0 Mint.gg weapons into gitignored .cache/assets-raw/weapons/
  for (const w of WEAPON_ASSETS) {
    const url = `https://mint.gg/free-3d-models/download/${w.slug}.glb`;
    await downloadFile(url, `.cache/assets-raw/weapons/${w.key}.glb`);
  }

  // 4. Run mobile gltf-transform optimization pipeline
  if (!process.argv.includes("--raw-only")) {
    await runOptimize({ force });
  }
  console.log("\nAll 12 chess pieces, 11 animations, and 10 weapons fetched and optimized.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
