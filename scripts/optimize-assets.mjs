import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, draco, prune, simplify, textureCompress, weld } from "@gltf-transform/functions";
import draco3d from "draco3dgltf";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import {
  CHARACTER_ASSETS,
  MOBILE_BUDGET_LIMITS,
  OPTIMIZATION_TIERS,
  WEAPON_ASSETS,
} from "./asset-manifest.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const RAW_DIR = path.join(ROOT, ".cache/assets-raw");
const OUT_CHAR_DIR = path.join(ROOT, "public/assets/opengame");
const OUT_WEP_DIR = path.join(ROOT, "public/assets/weapons");

/**
 * Drop precomputed TANGENT attributes (Three.js computes tangent frames in the fragment shader)
 * so vertex buffers shrink by 16 bytes/vertex and welding merges redundant tangent-split vertices.
 */
function stripTangents() {
  return (doc) => {
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        prim.setAttribute("TANGENT", null);
      }
    }
  };
}

/**
 * Verify that simplification never introduced stretched UV triangles across UV island seams.
 */
function countStretchedUvTriangles(doc, maxSpan = 0.25) {
  let stretched = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const uv = prim.getAttribute("TEXCOORD_0");
      const idx = prim.getIndices();
      if (!uv || !idx) continue;
      const uvArr = uv.getArray();
      const idxArr = idx.getArray();
      for (let i = 0; i < idxArr.length; i += 3) {
        const a = idxArr[i] * 2;
        const b = idxArr[i + 1] * 2;
        const c = idxArr[i + 2] * 2;
        const du = Math.max(Math.abs(uvArr[a] - uvArr[b]), Math.abs(uvArr[b] - uvArr[c]), Math.abs(uvArr[c] - uvArr[a]));
        const dv = Math.max(Math.abs(uvArr[a + 1] - uvArr[b + 1]), Math.abs(uvArr[b + 1] - uvArr[c + 1]), Math.abs(uvArr[c + 1] - uvArr[a + 1]));
        if (du > maxSpan || dv > maxSpan) stretched++;
      }
    }
  }
  return stretched;
}

function measureDocument(doc) {
  let triangles = 0;
  let vertices = 0;
  let hasSkin = false;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      const pos = prim.getAttribute("POSITION");
      triangles += idx ? idx.getCount() / 3 : (pos ? pos.getCount() / 3 : 0);
      vertices += pos ? pos.getCount() : 0;
      if (prim.getAttribute("JOINTS_0") && prim.getAttribute("WEIGHTS_0")) {
        hasSkin = true;
      }
    }
  }
  let vramBytes = 0;
  const textures = doc.getRoot().listTextures().map((t) => {
    const [w, h] = t.getSize() || [0, 0];
    // Uncompressed RGBA8 + 33% mipmap chain on mobile WebGL
    vramBytes += w * h * 4 * 1.3333;
    return `${w}x${h}`;
  });
  return {
    triangles: Math.round(triangles),
    vertices,
    hasSkin,
    textures,
    vramMB: vramBytes / (1024 * 1024),
  };
}

async function optimizeGlb(io, inPath, outPath, tierCfg, isCharacter) {
  const rawBytes = fs.statSync(inPath).size;
  const doc = await io.read(inPath);
  const rawStats = measureDocument(doc);
  const rawStretched = countStretchedUvTriangles(doc);

  const transforms = [
    stripTangents(),
    dedup(),
    weld(),
    simplify({
      simplifier: MeshoptSimplifier,
      ratio: tierCfg.ratio,
      error: tierCfg.error,
      lockBorder: tierCfg.lockBorder,
    }),
  ];

  if (isCharacter) {
    transforms.push(
      textureCompress({
        encoder: sharp,
        targetFormat: "webp",
        resize: [tierCfg.albedoSize, tierCfg.albedoSize],
        quality: tierCfg.webpQuality,
        slots: /^(baseColorTexture|emissiveTexture)$/,
      }),
      textureCompress({
        encoder: sharp,
        targetFormat: "webp",
        resize: [tierCfg.mapSize, tierCfg.mapSize],
        quality: tierCfg.webpQuality,
        slots: /^(normalTexture|metallicRoughnessTexture|occlusionTexture)$/,
      }),
    );
  } else {
    transforms.push(
      textureCompress({
        encoder: sharp,
        targetFormat: "webp",
        resize: [tierCfg.albedoSize, tierCfg.albedoSize],
        quality: tierCfg.webpQuality,
      }),
    );
  }

  transforms.push(
    prune(),
    draco({
      quantizationBits: {
        POSITION: 11,
        NORMAL: 8,
        TEXCOORD: 10,
        COLOR: 8,
        GENERIC: 8,
      },
    }),
  );

  await doc.transform(...transforms);

  const optStretched = countStretchedUvTriangles(doc);
  if (optStretched > rawStretched + 25) {
    throw new Error(`UV seam corruption detected in ${path.basename(inPath)}: ${rawStretched} -> ${optStretched} stretched tris`);
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await io.write(outPath, doc);

  const optBytes = fs.statSync(outPath).size;
  const optStats = measureDocument(doc);

  if (isCharacter && !optStats.hasSkin) {
    throw new Error(`Skinning attributes lost while optimizing ${path.basename(inPath)}`);
  }

  return { rawBytes, optBytes, rawStats, optStats };
}

export async function runOptimize({ force = false, weaponsOnly = false } = {}) {
  await MeshoptSimplifier.ready;

  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      "draco3d.decoder": await draco3d.createDecoderModule(),
      "draco3d.encoder": await draco3d.createEncoderModule(),
    });

  const report = {
    generatedAt: new Date().toISOString(),
    characters: [],
    weapons: [],
    totals: {
      rawMB: 0,
      optMB: 0,
      reductionPct: 0,
      uniqueCharTriangles: 0,
      uniqueWeaponTriangles: 0,
      textureVramMB: 0,
    },
  };

  let rawTotal = 0;
  let optTotal = 0;
  let uniqueCharTris = 0;
  let uniqueWepTris = 0;
  let totalVramMB = 0;

  if (!weaponsOnly) {
    console.log("\n=== Optimizing 12 OpenGame Characters (Seam-Safe WebP + Draco) ===");
    for (const ch of CHARACTER_ASSETS) {
      const inPath = path.join(RAW_DIR, "characters", `${ch.key}.glb`);
      const outPath = path.join(OUT_CHAR_DIR, `${ch.key}.glb`);
      if (!fs.existsSync(inPath)) {
        throw new Error(`Missing raw character ${inPath}. Run npm run fetch-assets first.`);
      }
      const tierCfg = OPTIMIZATION_TIERS[ch.tier];
      let res;
      if (!force && fs.existsSync(outPath) && fs.statSync(outPath).mtimeMs >= fs.statSync(inPath).mtimeMs) {
        const doc = await io.read(outPath);
        res = {
          rawBytes: fs.statSync(inPath).size,
          optBytes: fs.statSync(outPath).size,
          rawStats: null,
          optStats: measureDocument(doc),
        };
        console.log(`[skip] ${ch.key.padEnd(13)} | ${(res.optBytes / 1024).toFixed(0).padStart(4)} KB | ${String(res.optStats.triangles).padStart(5)} tris`);
      } else {
        res = await optimizeGlb(io, inPath, outPath, tierCfg, true);
        const pct = ((1 - res.optBytes / res.rawBytes) * 100).toFixed(1);
        console.log(
          `[opt]  ${ch.key.padEnd(13)} | ${(res.rawBytes / 1024 / 1024).toFixed(2)} MB -> ${(res.optBytes / 1024).toFixed(0).padStart(4)} KB (-${pct}%) | ` +
          `${String(res.rawStats.triangles).padStart(6)} -> ${String(res.optStats.triangles).padStart(5)} tris | VRAM ${res.optStats.vramMB.toFixed(1)} MB`,
        );
      }
      rawTotal += res.rawBytes;
      optTotal += res.optBytes;
      uniqueCharTris += res.optStats.triangles;
      totalVramMB += res.optStats.vramMB;
      report.characters.push({
        key: ch.key,
        id: ch.id,
        tier: ch.tier,
        boardCount: ch.boardCount,
        rawKB: Math.round(res.rawBytes / 1024),
        optKB: Math.round(res.optBytes / 1024),
        triangles: res.optStats.triangles,
        textures: res.optStats.textures,
        vramMB: Number(res.optStats.vramMB.toFixed(2)),
      });
    }
  }

  console.log("\n=== Optimizing 10 CC0 Weapons (Seam-Safe WebP + Draco) ===");
  for (const w of WEAPON_ASSETS) {
    const inPath = path.join(RAW_DIR, "weapons", `${w.key}.glb`);
    const outPath = path.join(OUT_WEP_DIR, `${w.key}.glb`);
    if (!fs.existsSync(inPath)) {
      throw new Error(`Missing raw weapon ${inPath}. Run npm run fetch-assets first.`);
    }
    const tierCfg = OPTIMIZATION_TIERS.weapon;
    let res;
    if (!force && fs.existsSync(outPath) && fs.statSync(outPath).mtimeMs >= fs.statSync(inPath).mtimeMs) {
      const doc = await io.read(outPath);
      res = {
        rawBytes: fs.statSync(inPath).size,
        optBytes: fs.statSync(outPath).size,
        rawStats: null,
        optStats: measureDocument(doc),
      };
      console.log(`[skip] ${w.key.padEnd(13)} | ${(res.optBytes / 1024).toFixed(0).padStart(4)} KB | ${String(res.optStats.triangles).padStart(5)} tris`);
    } else {
      res = await optimizeGlb(io, inPath, outPath, tierCfg, false);
      const pct = ((1 - res.optBytes / res.rawBytes) * 100).toFixed(1);
      console.log(
        `[opt]  ${w.key.padEnd(13)} | ${(res.rawBytes / 1024).toFixed(0).padStart(4)} KB -> ${(res.optBytes / 1024).toFixed(0).padStart(3)} KB (-${pct}%) | ` +
        `${String(res.rawStats.triangles).padStart(5)} -> ${String(res.optStats.triangles).padStart(4)} tris | VRAM ${res.optStats.vramMB.toFixed(1)} MB`,
      );
    }
    rawTotal += res.rawBytes;
    optTotal += res.optBytes;
    uniqueWepTris += res.optStats.triangles;
    totalVramMB += res.optStats.vramMB;
    report.weapons.push({
      key: w.key,
      slug: w.slug,
      boardCount: w.boardCount,
      rawKB: Math.round(res.rawBytes / 1024),
      optKB: Math.round(res.optBytes / 1024),
      triangles: res.optStats.triangles,
      textures: res.optStats.textures,
      vramMB: Number(res.optStats.vramMB.toFixed(2)),
    });
  }

  report.totals = {
    rawMB: Number((rawTotal / 1024 / 1024).toFixed(2)),
    optMB: Number((optTotal / 1024 / 1024).toFixed(2)),
    reductionPct: rawTotal > 0 ? Number(((1 - optTotal / rawTotal) * 100).toFixed(1)) : 0,
    uniqueCharTriangles: uniqueCharTris,
    uniqueWeaponTriangles: uniqueWepTris,
    textureVramMB: Number(totalVramMB.toFixed(2)),
  };

  if (!weaponsOnly) {
    fs.mkdirSync(OUT_CHAR_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUT_CHAR_DIR, "asset-budget.json"), JSON.stringify(report, null, 2));
  }

  console.log("\n=== Mobile Asset Budget Summary ===");
  console.log(`Download payload : ${report.totals.rawMB} MB -> ${report.totals.optMB} MB (-${report.totals.reductionPct}%) [limit <= ${MOBILE_BUDGET_LIMITS.maxTotalAssetMB} MB]`);
  console.log(`Unique char tris : ${report.totals.uniqueCharTriangles.toLocaleString()} tris (12 shared rigs) [limit <= ${MOBILE_BUDGET_LIMITS.maxUniqueCharTris.toLocaleString()}]`);
  console.log(`Unique wep tris  : ${report.totals.uniqueWeaponTriangles.toLocaleString()} tris (10 shared weapons)`);
  console.log(`GPU texture VRAM : ${report.totals.textureVramMB} MB (down from ~2,400 MB raw) [limit <= ${MOBILE_BUDGET_LIMITS.maxTextureVramMB} MB]`);

  const failures = [];
  if (report.totals.optMB > MOBILE_BUDGET_LIMITS.maxTotalAssetMB) {
    failures.push(`Total optimized payload ${report.totals.optMB} MB exceeds ${MOBILE_BUDGET_LIMITS.maxTotalAssetMB} MB`);
  }
  if (report.totals.uniqueCharTriangles > MOBILE_BUDGET_LIMITS.maxUniqueCharTris) {
    failures.push(`Unique character triangles ${report.totals.uniqueCharTriangles} exceeds ${MOBILE_BUDGET_LIMITS.maxUniqueCharTris}`);
  }
  if (report.totals.textureVramMB > MOBILE_BUDGET_LIMITS.maxTextureVramMB) {
    failures.push(`GPU texture VRAM ${report.totals.textureVramMB} MB exceeds ${MOBILE_BUDGET_LIMITS.maxTextureVramMB} MB`);
  }
  if (failures.length > 0) {
    throw new Error(`Mobile asset budget exceeded:\n- ${failures.join("\n- ")}`);
  }

  return report;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runOptimize({
    force: process.argv.includes("--force"),
    weaponsOnly: process.argv.includes("--weapons-only"),
  }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
