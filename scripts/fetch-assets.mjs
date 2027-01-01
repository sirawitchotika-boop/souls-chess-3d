import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

const CHARACTERS = [
  { id: "roderic-montcada", out: "public/assets/opengame/king_white.glb" },
  { id: "istra-bastion-of-caldera", out: "public/assets/opengame/king_black.glb" },
];

const ANIMS = [
  "great_sword_idle",
  "sword_and_shield_run",
  "great_sword_slash",
  "great_sword_spin_attack",
  "falling_back_death",
  "standing_death",
];

const WEAPONS = [
  { url: "https://mint.gg/free-3d-models/download/claymore-greatsword.glb", out: "public/assets/weapons/claymore.glb" },
  { url: "https://mint.gg/free-3d-models/download/viking-battle-axe.glb", out: "public/assets/weapons/battle_axe.glb" },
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

const DRACO_FILES = [
  "draco_decoder.js",
  "draco_decoder.wasm",
  "draco_wasm_wrapper.js",
];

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
  // Remove unused encoder if present from earlier local runs
  const unusedEncoder = path.join(outDir, "draco_encoder.js");
  if (fs.existsSync(unusedEncoder)) fs.unlinkSync(unusedEncoder);
  console.log(`[ok]   Synced ${DRACO_FILES.length} Draco decoder files -> public/draco/`);
}

async function main() {
  syncDracoDecoders();
  if (process.argv.includes("--draco-only")) {
    return;
  }
  for (const ch of CHARACTERS) {
    const meta = await fetch(`https://characters.opengame.io/v1/characters/${ch.id}`).then((r) => {
      if (!r.ok) throw new Error(`Character API HTTP ${r.status} for ${ch.id}`);
      return r.json();
    });
    const url = meta.small?.glb || meta.model?.glb;
    if (!url) throw new Error(`No GLB URL for ${ch.id}`);
    await downloadFile(url, ch.out);
  }
  for (const anim of ANIMS) {
    const meta = await fetch(`https://characters.opengame.io/v1/animations/${anim}`).then((r) => {
      if (!r.ok) throw new Error(`Animation API HTTP ${r.status} for ${anim}`);
      return r.json();
    });
    await downloadFile(meta.glb, `public/assets/opengame/anims/${anim}.glb`);
  }
  for (const w of WEAPONS) {
    await downloadFile(w.url, w.out);
  }
  console.log("All assets verified and downloaded.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
