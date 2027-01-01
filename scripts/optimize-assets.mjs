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

function stripTangents() {
  return (doc) => {
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        prim.setAttribute("TANGENT", null);
      }
    }
  };
}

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

function srgbToLinear(v255) {
  const s = v255 / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/**
 * Bake the raw baseColorTexture pixels directly into linear RGB vertex colors (COLOR_0),
 * drop UV textures, and run Permissive mesh simplification down to ~4k–7k triangles.
 * Because vertex colors have no UV chart seams, Permissive simplification produces ZERO
 * UV tearing/blotches while cutting board GPU load by >10x.
 */
async function buildBoardLodGlb(io, inPath, outPath, targetTris, side) {
  const doc = await io.read(inPath);

  // Decode baseColorTexture for each material once
  const matPixels = new Map();
  for (const mat of doc.getRoot().listMaterials()) {
    const tex = mat.getBaseColorTexture();
    if (tex && tex.getImage()) {
      const { data, info } = await sharp(Buffer.from(tex.getImage()))
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      matPixels.set(mat, { data, width: info.width, height: info.height, channels: info.channels });
    }
  }

  // Slight contrast boost for White (Ashen Order) so bright ivory/gold pops on dark stone tiles
  const colorBoost = side === "white" ? 1.24 : 0.96;

  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const posAcc = prim.getAttribute("POSITION");
      const uvAcc = prim.getAttribute("TEXCOORD_0");
      const idxAcc = prim.getIndices();
      if (!posAcc || !idxAcc) continue;

      const vertCount = posAcc.getCount();
      const mat = prim.getMaterial();
      const pix = mat ? matPixels.get(mat) : null;
      const baseFactor = mat ? mat.getBaseColorFactor() : [1, 1, 1, 1];

      // Sample 4K albedo at every vertex into linear COLOR_0 (Uint8 normalized RGB)
      const colors = new Uint8Array(vertCount * 3);
      if (pix && uvAcc) {
        const uvArr = uvAcc.getArray();
        const { data, width, height, channels } = pix;
        for (let i = 0; i < vertCount; i++) {
          let u = uvArr[i * 2] % 1;
          let v = uvArr[i * 2 + 1] % 1;
          if (u < 0) u += 1;
          if (v < 0) v += 1;
          const px = Math.min(width - 1, Math.max(0, Math.round(u * (width - 1))));
          const py = Math.min(height - 1, Math.max(0, Math.round(v * (height - 1))));
          const off = (py * width + px) * channels;
          const r = Math.min(1, srgbToLinear(data[off]) * baseFactor[0] * colorBoost);
          const g = Math.min(1, srgbToLinear(data[off + 1]) * baseFactor[1] * colorBoost);
          const b = Math.min(1, srgbToLinear(data[off + 2]) * baseFactor[2] * colorBoost);
          colors[i * 3] = Math.round(r * 255);
          colors[i * 3 + 1] = Math.round(g * 255);
          colors[i * 3 + 2] = Math.round(b * 255);
        }
      } else {
        colors.fill(side === "white" ? 215 : 95);
      }

      const colorAcc = doc.createAccessor()
        .setType("VEC3")
        .setArray(colors)
        .setNormalized(true);
      prim.setAttribute("COLOR_0", colorAcc);
      prim.setAttribute("TEXCOORD_0", null);
      prim.setAttribute("TANGENT", null);

      // Run Permissive MeshoptSimplifier cleanly on vertex-colored mesh
      const posArr = new Float32Array(posAcc.getArray());
      const idxArr = new Uint32Array(idxAcc.getArray());
      const [newIdx] = MeshoptSimplifier.simplify(
        idxArr,
        posArr,
        3,
        Math.max(400, Math.floor(targetTris)) * 3,
        0.04,
        ["Permissive"],
      );

      // Compact vertex buffers so unreferenced vertices are stripped
      const remap = new Int32Array(vertCount).fill(-1);
      let nextV = 0;
      const compactedIdx = new Uint32Array(newIdx.length);
      for (let i = 0; i < newIdx.length; i++) {
        const oldV = newIdx[i];
        let mapped = remap[oldV];
        if (mapped === -1) {
          mapped = nextV++;
          remap[oldV] = mapped;
        }
        compactedIdx[i] = mapped;
      }

      for (const semantic of prim.listSemantics()) {
        const acc = prim.getAttribute(semantic);
        if (!acc) continue;
        const elemSize = acc.getElementSize();
        const oldArr = acc.getArray();
        const Ctor = oldArr.constructor;
        const newArr = new Ctor(nextV * elemSize);
        for (let oldV = 0; oldV < vertCount; oldV++) {
          const newV = remap[oldV];
          if (newV === -1) continue;
          const srcOff = oldV * elemSize;
          const dstOff = newV * elemSize;
          for (let k = 0; k < elemSize; k++) newArr[dstOff + k] = oldArr[srcOff + k];
        }
        acc.setArray(newArr);
      }

      idxAcc.setArray(nextV <= 65535 ? new Uint16Array(compactedIdx) : compactedIdx);
    }
  }

  // Strip textures from LOD materials and tune crisp metallic/roughness PBR scalars
  for (const mat of doc.getRoot().listMaterials()) {
    mat.setBaseColorTexture(null);
    mat.setNormalTexture(null);
    mat.setMetallicRoughnessTexture(null);
    mat.setOcclusionTexture(null);
    mat.setEmissiveTexture(null);
    mat.setBaseColorFactor([1, 1, 1, 1]);
    mat.setMetallicFactor(side === "white" ? 0.28 : 0.34);
    mat.setRoughnessFactor(side === "white" ? 0.56 : 0.52);
  }

  await doc.transform(
    dedup(),
    prune(),
    draco({
      quantizationBits: {
        POSITION: 11,
        NORMAL: 8,
        COLOR: 8,
        GENERIC: 8,
      },
    }),
  );

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await io.write(outPath, doc);
  const optBytes = fs.statSync(outPath).size;
  const optStats = measureDocument(doc);
  if (!optStats.hasSkin) {
    throw new Error(`Skinning lost on board LOD ${path.basename(outPath)}`);
  }
  return { optBytes, optStats };
}

async function optimizeHeroOrWeaponGlb(io, inPath, outPath, tierCfg, isCharacter) {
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
    throw new Error(`UV seam corruption detected in ${path.basename(inPath)}: ${rawStretched} -> ${optStretched}`);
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

  let rawTotal = 0;
  let heroOptTotal = 0;
  let lodOptTotal = 0;
  let weaponOptTotal = 0;
  let board32LodTris = 0;
  let totalVramMB = 0;

  const report = { generatedAt: new Date().toISOString(), characters: [], weapons: [], totals: {} };

  if (!weaponsOnly) {
    console.log("\n=== Optimizing 12 Characters (Dual-LOD: Action-Cam Hero + Fast Board LOD) ===");
    for (const ch of CHARACTER_ASSETS) {
      const inPath = path.join(RAW_DIR, "characters", `${ch.key}.glb`);
      const heroPath = path.join(OUT_CHAR_DIR, `${ch.key}.glb`);
      const lodPath = path.join(OUT_CHAR_DIR, `${ch.key}_lod.glb`);
      if (!fs.existsSync(inPath)) {
        throw new Error(`Missing raw character ${inPath}. Run npm run fetch-assets first.`);
      }
      const tierCfg = OPTIMIZATION_TIERS[ch.tier];
      const rawBytes = fs.statSync(inPath).size;
      rawTotal += rawBytes;

      let heroRes;
      if (!force && fs.existsSync(heroPath) && fs.statSync(heroPath).mtimeMs >= fs.statSync(inPath).mtimeMs) {
        const d = await io.read(heroPath);
        heroRes = { rawBytes, optBytes: fs.statSync(heroPath).size, optStats: measureDocument(d) };
      } else {
        heroRes = await optimizeHeroOrWeaponGlb(io, inPath, heroPath, tierCfg, true);
      }

      let lodRes;
      if (!force && fs.existsSync(lodPath) && fs.statSync(lodPath).mtimeMs >= fs.statSync(inPath).mtimeMs) {
        const d = await io.read(lodPath);
        lodRes = { optBytes: fs.statSync(lodPath).size, optStats: measureDocument(d) };
      } else {
        lodRes = await buildBoardLodGlb(io, inPath, lodPath, tierCfg.lodTris, ch.side);
      }

      heroOptTotal += heroRes.optBytes;
      lodOptTotal += lodRes.optBytes;
      board32LodTris += lodRes.optStats.triangles * ch.boardCount;
      totalVramMB += heroRes.optStats.vramMB;

      console.log(
        `[opt]  ${ch.key.padEnd(13)} | raw ${(rawBytes / 1024 / 1024).toFixed(2)}M -> ` +
        `Hero ${(heroRes.optBytes / 1024).toFixed(0).padStart(3)}K (${String(heroRes.optStats.triangles).padStart(5)}t) | ` +
        `LOD ${(lodRes.optBytes / 1024).toFixed(0).padStart(3)}K (${String(lodRes.optStats.triangles).padStart(4)}t)`,
      );

      report.characters.push({
        key: ch.key,
        id: ch.id,
        tier: ch.tier,
        boardCount: ch.boardCount,
        heroKB: Math.round(heroRes.optBytes / 1024),
        heroTris: heroRes.optStats.triangles,
        lodKB: Math.round(lodRes.optBytes / 1024),
        lodTris: lodRes.optStats.triangles,
        vramMB: Number(heroRes.optStats.vramMB.toFixed(2)),
      });
    }
  }

  console.log("\n=== Optimizing 10 CC0 Weapons ===");
  for (const w of WEAPON_ASSETS) {
    const inPath = path.join(RAW_DIR, "weapons", `${w.key}.glb`);
    const outPath = path.join(OUT_WEP_DIR, `${w.key}.glb`);
    if (!fs.existsSync(inPath)) {
      throw new Error(`Missing raw weapon ${inPath}. Run npm run fetch-assets first.`);
    }
    const tierCfg = OPTIMIZATION_TIERS.weapon;
    const rawBytes = fs.statSync(inPath).size;
    rawTotal += rawBytes;

    let res;
    if (!force && fs.existsSync(outPath) && fs.statSync(outPath).mtimeMs >= fs.statSync(inPath).mtimeMs) {
      const d = await io.read(outPath);
      res = { rawBytes, optBytes: fs.statSync(outPath).size, optStats: measureDocument(d) };
    } else {
      res = await optimizeHeroOrWeaponGlb(io, inPath, outPath, tierCfg, false);
    }

    weaponOptTotal += res.optBytes;
    board32LodTris += res.optStats.triangles * w.boardCount;
    totalVramMB += res.optStats.vramMB;

    console.log(
      `[opt]  ${w.key.padEnd(13)} | ${(rawBytes / 1024).toFixed(0).padStart(4)}K -> ${(res.optBytes / 1024).toFixed(0).padStart(2)}K | ${String(res.optStats.triangles).padStart(4)} tris`,
    );

    report.weapons.push({
      key: w.key,
      optKB: Math.round(res.optBytes / 1024),
      triangles: res.optStats.triangles,
      boardCount: w.boardCount,
    });
  }

  const boardStartupMB = Number(((lodOptTotal + weaponOptTotal) / 1024 / 1024).toFixed(2));
  const totalOptMB = Number(((heroOptTotal + lodOptTotal + weaponOptTotal) / 1024 / 1024).toFixed(2));
  const rawMB = Number((rawTotal / 1024 / 1024).toFixed(2));

  report.totals = {
    rawMB,
    boardStartupMB,
    totalOptMB,
    board32LodTris,
    textureVramMB: Number(totalVramMB.toFixed(2)),
  };

  if (!weaponsOnly) {
    fs.mkdirSync(OUT_CHAR_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUT_CHAR_DIR, "asset-budget.json"), JSON.stringify(report, null, 2));
  }

  console.log("\n=== Mobile Dual-LOD Budget Summary ===");
  console.log(`Initial Board Startup (12 LODs + 10 weapons): ${boardStartupMB} MB [limit <= ${MOBILE_BUDGET_LIMITS.maxBoardLodPayloadMB} MB]`);
  console.log(`32-Piece Board Static Triangles             : ${board32LodTris.toLocaleString()} tris [limit <= ${MOBILE_BUDGET_LIMITS.maxBoard32LodTris.toLocaleString()}]`);
  console.log(`Combined Assets (Hero + LOD + Weapons)      : ${rawMB} MB -> ${totalOptMB} MB [limit <= ${MOBILE_BUDGET_LIMITS.maxTotalAssetMB} MB]`);
  console.log(`Hero Texture VRAM (Action-Cam)              : ${report.totals.textureVramMB} MB [limit <= ${MOBILE_BUDGET_LIMITS.maxTextureVramMB} MB]`);

  const failures = [];
  if (boardStartupMB > MOBILE_BUDGET_LIMITS.maxBoardLodPayloadMB) {
    failures.push(`Board startup payload ${boardStartupMB} MB exceeds ${MOBILE_BUDGET_LIMITS.maxBoardLodPayloadMB} MB`);
  }
  if (board32LodTris > MOBILE_BUDGET_LIMITS.maxBoard32LodTris) {
    failures.push(`32-piece board triangles ${board32LodTris} exceeds ${MOBILE_BUDGET_LIMITS.maxBoard32LodTris}`);
  }
  if (totalOptMB > MOBILE_BUDGET_LIMITS.maxTotalAssetMB) {
    failures.push(`Combined assets ${totalOptMB} MB exceeds ${MOBILE_BUDGET_LIMITS.maxTotalAssetMB} MB`);
  }
  if (report.totals.textureVramMB > MOBILE_BUDGET_LIMITS.maxTextureVramMB) {
    failures.push(`VRAM ${report.totals.textureVramMB} MB exceeds ${MOBILE_BUDGET_LIMITS.maxTextureVramMB} MB`);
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
