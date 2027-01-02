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
 * Tier 1 (_low.glb): Bake the raw baseColorTexture pixels directly into linear RGB vertex colors (COLOR_0),
 * drop UV textures, and run Permissive mesh simplification down to ~4.2k–7.0k triangles (~1.3 MB startup).
 */
async function buildBoardLowGlb(io, inPath, outPath, targetTris, side) {
  const doc = await io.read(inPath);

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
    throw new Error(`Skinning lost on Low board LOD ${path.basename(outPath)}`);
  }
  return { optBytes, optStats };
}

/**
 * Tier 2 (_mid.glb): Default High PBR Board model (~9k–13k tris, ~3.5 MB startup total).
 * Uses UV-weighted Permissive simplification + exact 3D-position seam-sibling healing
 * + micro-seam bridge snapping so UV charts stay 100% stretch-free while preserving
 * 512px WebP albedo + 256px normal & metallicRoughness maps and full bone skinning.
 */
async function buildBoardMidPbrGlb(io, inPath, outPath, tierCfg) {
  const rawBytes = fs.statSync(inPath).size;
  const doc = await io.read(inPath);
  const rawStats = measureDocument(doc);
  const rawStretched = countStretchedUvTriangles(doc);

  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      prim.setAttribute("TANGENT", null);
      const posAcc = prim.getAttribute("POSITION");
      const uvAcc = prim.getAttribute("TEXCOORD_0");
      const idxAcc = prim.getIndices();
      if (!posAcc || !uvAcc || !idxAcc) continue;

      const origVertCount = posAcc.getCount();
      const posArr = new Float32Array(posAcc.getArray());
      const uvArr = new Float32Array(uvAcc.getArray());
      const idxArr = new Uint32Array(idxAcc.getArray());

      // Index seam-sibling vertices sharing the exact same 3D position across UV chart borders
      const byPos = new Map();
      const posKeys = new Array(origVertCount);
      for (let i = 0; i < origVertCount; i++) {
        const k = `${Math.round(posArr[i * 3] * 1e4)},${Math.round(posArr[i * 3 + 1] * 1e4)},${Math.round(posArr[i * 3 + 2] * 1e4)}`;
        posKeys[i] = k;
        let arr = byPos.get(k);
        if (!arr) {
          arr = [];
          byPos.set(k, arr);
        }
        arr.push(i);
      }

      const [simIdx] = MeshoptSimplifier.simplifyWithAttributes(
        idxArr,
        posArr,
        3,
        uvArr,
        2,
        [1.5, 1.5],
        null,
        Math.max(1200, Math.floor(tierCfg.midTris)) * 3,
        tierCfg.midError,
        ["Permissive"],
      );

      const uvSpan = (a, b, c) => {
        const u0 = uvArr[a * 2], v0 = uvArr[a * 2 + 1];
        const u1 = uvArr[b * 2], v1 = uvArr[b * 2 + 1];
        const u2 = uvArr[c * 2], v2 = uvArr[c * 2 + 1];
        return Math.max(
          Math.abs(u0 - u1), Math.abs(u1 - u2), Math.abs(u2 - u0),
          Math.abs(v0 - v1), Math.abs(v1 - v2), Math.abs(v2 - v0),
        );
      };
      const uvDist = (a, b) => Math.max(Math.abs(uvArr[a * 2] - uvArr[b * 2]), Math.abs(uvArr[a * 2 + 1] - uvArr[b * 2 + 1]));

      const healedIdx = new Uint32Array(simIdx);
      const extraVerts = []; // { srcVert, u, v } for micro-seam corners that need local UV snap

      for (let i = 0; i < healedIdx.length; i += 3) {
        let a = healedIdx[i];
        let b = healedIdx[i + 1];
        let c = healedIdx[i + 2];
        let span = uvSpan(a, b, c);
        if (span <= 0.18) continue;

        // Pass 1: exact UV-chart seam-sibling match at identical 3D positions
        const sa = byPos.get(posKeys[a]) || [a];
        const sb = byPos.get(posKeys[b]) || [b];
        const sc = byPos.get(posKeys[c]) || [c];
        let bestS = span;
        let ba = a, bb = b, bc = c;
        for (let ia = 0; ia < sa.length; ia++) {
          const ca = sa[ia];
          for (let ib = 0; ib < sb.length; ib++) {
            const cb = sb[ib];
            for (let ic = 0; ic < sc.length; ic++) {
              const cc = sc[ic];
              const sp = uvSpan(ca, cb, cc);
              if (sp < bestS) {
                bestS = sp;
                ba = ca;
                bb = cb;
                bc = cc;
              }
            }
          }
        }
        a = ba; b = bb; c = bc;
        healedIdx[i] = a;
        healedIdx[i + 1] = b;
        healedIdx[i + 2] = c;

        // Pass 2: if a collapsed micro-island still causes a jump > 0.18, snap outlier corner UV locally
        if (bestS > 0.18) {
          const dab = uvDist(a, b);
          const dbc = uvDist(b, c);
          const dca = uvDist(c, a);
          const addSnapped = (srcVert, u, v) => {
            const newIdx = origVertCount + extraVerts.length;
            extraVerts.push({ srcVert, u, v });
            return newIdx;
          };
          if (dab <= 0.18) {
            healedIdx[i + 2] = addSnapped(c, (uvArr[a * 2] + uvArr[b * 2]) * 0.5, (uvArr[a * 2 + 1] + uvArr[b * 2 + 1]) * 0.5);
          } else if (dbc <= 0.18) {
            healedIdx[i] = addSnapped(a, (uvArr[b * 2] + uvArr[c * 2]) * 0.5, (uvArr[b * 2 + 1] + uvArr[c * 2 + 1]) * 0.5);
          } else if (dca <= 0.18) {
            healedIdx[i + 1] = addSnapped(b, (uvArr[c * 2] + uvArr[a * 2]) * 0.5, (uvArr[c * 2 + 1] + uvArr[a * 2 + 1]) * 0.5);
          } else {
            healedIdx[i + 1] = addSnapped(b, uvArr[a * 2], uvArr[a * 2 + 1]);
            healedIdx[i + 2] = addSnapped(c, uvArr[a * 2], uvArr[a * 2 + 1]);
          }
        }
      }

      // Compact only referenced vertices (plus snapped micro-seam corners) across ALL attributes
      const totalPreCompact = origVertCount + extraVerts.length;
      const remap = new Int32Array(totalPreCompact).fill(-1);
      const revMap = [];
      const compactedIdx = new Uint32Array(healedIdx.length);
      for (let i = 0; i < healedIdx.length; i++) {
        const oldV = healedIdx[i];
        let mapped = remap[oldV];
        if (mapped === -1) {
          mapped = revMap.length;
          remap[oldV] = mapped;
          revMap.push(oldV);
        }
        compactedIdx[i] = mapped;
      }

      const finalVertCount = revMap.length;
      for (const semantic of prim.listSemantics()) {
        const acc = prim.getAttribute(semantic);
        if (!acc) continue;
        const elemSize = acc.getElementSize();
        const oldArr = acc.getArray();
        const Ctor = oldArr.constructor;
        const newArr = new Ctor(finalVertCount * elemSize);
        for (let newV = 0; newV < finalVertCount; newV++) {
          const oldV = revMap[newV];
          const dstOff = newV * elemSize;
          if (oldV < origVertCount) {
            const srcOff = oldV * elemSize;
            for (let k = 0; k < elemSize; k++) newArr[dstOff + k] = oldArr[srcOff + k];
          } else {
            const ex = extraVerts[oldV - origVertCount];
            if (semantic === "TEXCOORD_0") {
              newArr[dstOff] = ex.u;
              newArr[dstOff + 1] = ex.v;
            } else {
              const srcOff = ex.srcVert * elemSize;
              for (let k = 0; k < elemSize; k++) newArr[dstOff + k] = oldArr[srcOff + k];
            }
          }
        }
        acc.setArray(newArr);
      }
      idxAcc.setArray(finalVertCount <= 65535 ? new Uint16Array(compactedIdx) : compactedIdx);
    }
  }

  await doc.transform(
    dedup(),
    textureCompress({
      encoder: sharp,
      targetFormat: "webp",
      resize: [tierCfg.midAlbedoSize, tierCfg.midAlbedoSize],
      quality: tierCfg.midWebpQuality,
      slots: /^(baseColorTexture|emissiveTexture)$/,
    }),
    textureCompress({
      encoder: sharp,
      targetFormat: "webp",
      resize: [tierCfg.midMapSize, tierCfg.midMapSize],
      quality: tierCfg.midWebpQuality,
      slots: /^(normalTexture|metallicRoughnessTexture|occlusionTexture)$/,
    }),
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

  const optStretched = countStretchedUvTriangles(doc);
  if (optStretched > rawStretched + 25) {
    throw new Error(`UV seam corruption detected in Mid PBR ${path.basename(inPath)}: ${rawStretched} -> ${optStretched}`);
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await io.write(outPath, doc);

  const optBytes = fs.statSync(outPath).size;
  const optStats = measureDocument(doc);
  if (!optStats.hasSkin) {
    throw new Error(`Skinning lost on Mid PBR ${path.basename(outPath)}`);
  }
  return { rawBytes, optBytes, rawStats, optStats };
}

/**
 * Tier 3 (Hero .glb) & Weapons:
 * Seam-safe MeshoptSimplifier keeping WebP PBR albedo, normal, and metallicRoughness maps.
 */
async function optimizeTexturedGlb(io, inPath, outPath, opts) {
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
      ratio: opts.ratio,
      error: opts.error,
      lockBorder: opts.lockBorder,
    }),
  ];

  if (opts.isCharacter) {
    transforms.push(
      textureCompress({
        encoder: sharp,
        targetFormat: "webp",
        resize: [opts.albedoSize, opts.albedoSize],
        quality: opts.webpQuality,
        slots: /^(baseColorTexture|emissiveTexture)$/,
      }),
      textureCompress({
        encoder: sharp,
        targetFormat: "webp",
        resize: [opts.mapSize, opts.mapSize],
        quality: opts.webpQuality,
        slots: /^(normalTexture|metallicRoughnessTexture|occlusionTexture)$/,
      }),
    );
  } else {
    transforms.push(
      textureCompress({
        encoder: sharp,
        targetFormat: "webp",
        resize: [opts.albedoSize, opts.albedoSize],
        quality: opts.webpQuality,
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

  if (opts.isCharacter && !optStats.hasSkin) {
    throw new Error(`Skinning attributes lost while optimizing ${path.basename(outPath)}`);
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
  let midOptTotal = 0;
  let lowOptTotal = 0;
  let weaponOptTotal = 0;
  let board32LowTris = 0;
  let board32MidTris = 0;
  let midVramMB = 0;
  let heroVramMB = 0;

  const report = { generatedAt: new Date().toISOString(), characters: [], weapons: [], totals: {} };

  if (!weaponsOnly) {
    console.log("\n=== Optimizing 12 Characters (3-Tier PBR: Low Fast + Mid High PBR Default + Hero 1024px) ===");
    for (const ch of CHARACTER_ASSETS) {
      const inPath = path.join(RAW_DIR, "characters", `${ch.key}.glb`);
      const heroPath = path.join(OUT_CHAR_DIR, `${ch.key}.glb`);
      const midPath = path.join(OUT_CHAR_DIR, `${ch.key}_mid.glb`);
      const lowPath = path.join(OUT_CHAR_DIR, `${ch.key}_low.glb`);
      if (!fs.existsSync(inPath)) {
        throw new Error(`Missing raw character ${inPath}. Run npm run fetch-assets first.`);
      }
      const tierCfg = OPTIMIZATION_TIERS[ch.tier];
      const rawBytes = fs.statSync(inPath).size;
      const rawMtime = fs.statSync(inPath).mtimeMs;
      rawTotal += rawBytes;

      let heroRes;
      if (!force && fs.existsSync(heroPath) && fs.statSync(heroPath).mtimeMs >= rawMtime) {
        const d = await io.read(heroPath);
        heroRes = { rawBytes, optBytes: fs.statSync(heroPath).size, optStats: measureDocument(d) };
      } else {
        heroRes = await optimizeTexturedGlb(io, inPath, heroPath, {
          isCharacter: true,
          ratio: tierCfg.ratio,
          error: tierCfg.error,
          lockBorder: tierCfg.lockBorder,
          albedoSize: tierCfg.albedoSize,
          mapSize: tierCfg.mapSize,
          webpQuality: tierCfg.webpQuality,
        });
      }

      let midRes;
      if (!force && fs.existsSync(midPath) && fs.statSync(midPath).mtimeMs >= rawMtime) {
        const d = await io.read(midPath);
        midRes = { rawBytes, optBytes: fs.statSync(midPath).size, optStats: measureDocument(d) };
      } else {
        midRes = await buildBoardMidPbrGlb(io, inPath, midPath, tierCfg);
      }

      let lowRes;
      if (!force && fs.existsSync(lowPath) && fs.statSync(lowPath).mtimeMs >= rawMtime) {
        const d = await io.read(lowPath);
        lowRes = { optBytes: fs.statSync(lowPath).size, optStats: measureDocument(d) };
      } else {
        lowRes = await buildBoardLowGlb(io, inPath, lowPath, tierCfg.lowTris, ch.side);
      }

      heroOptTotal += heroRes.optBytes;
      midOptTotal += midRes.optBytes;
      lowOptTotal += lowRes.optBytes;
      board32LowTris += lowRes.optStats.triangles * ch.boardCount;
      board32MidTris += midRes.optStats.triangles * ch.boardCount;
      midVramMB += midRes.optStats.vramMB;
      heroVramMB += heroRes.optStats.vramMB;

      console.log(
        `[opt]  ${ch.key.padEnd(13)} | raw ${(rawBytes / 1024 / 1024).toFixed(2)}M -> ` +
        `Hero ${(heroRes.optBytes / 1024).toFixed(0).padStart(4)}K (${String(heroRes.optStats.triangles).padStart(5)}t) | ` +
        `Mid ${(midRes.optBytes / 1024).toFixed(0).padStart(3)}K (${String(midRes.optStats.triangles).padStart(5)}t) | ` +
        `Low ${(lowRes.optBytes / 1024).toFixed(0).padStart(3)}K (${String(lowRes.optStats.triangles).padStart(4)}t)`,
      );

      report.characters.push({
        key: ch.key,
        id: ch.id,
        tier: ch.tier,
        boardCount: ch.boardCount,
        heroKB: Math.round(heroRes.optBytes / 1024),
        heroTris: heroRes.optStats.triangles,
        midKB: Math.round(midRes.optBytes / 1024),
        midTris: midRes.optStats.triangles,
        lowKB: Math.round(lowRes.optBytes / 1024),
        lowTris: lowRes.optStats.triangles,
        midVramMB: Number(midRes.optStats.vramMB.toFixed(2)),
        heroVramMB: Number(heroRes.optStats.vramMB.toFixed(2)),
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
      res = await optimizeTexturedGlb(io, inPath, outPath, {
        isCharacter: false,
        ratio: tierCfg.ratio,
        error: tierCfg.error,
        lockBorder: tierCfg.lockBorder,
        albedoSize: tierCfg.albedoSize,
        mapSize: tierCfg.mapSize,
        webpQuality: tierCfg.webpQuality,
      });
    }

    weaponOptTotal += res.optBytes;
    board32LowTris += res.optStats.triangles * w.boardCount;
    board32MidTris += res.optStats.triangles * w.boardCount;
    midVramMB += res.optStats.vramMB;
    heroVramMB += res.optStats.vramMB;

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

  const boardLowStartupMB = Number(((lowOptTotal + weaponOptTotal) / 1024 / 1024).toFixed(2));
  const boardMidStartupMB = Number(((midOptTotal + weaponOptTotal) / 1024 / 1024).toFixed(2));
  const totalOptMB = Number(((heroOptTotal + midOptTotal + lowOptTotal + weaponOptTotal) / 1024 / 1024).toFixed(2));
  const rawMB = Number((rawTotal / 1024 / 1024).toFixed(2));

  report.totals = {
    rawMB,
    boardLowStartupMB,
    boardMidStartupMB,
    totalOptMB,
    board32LowTris,
    board32MidTris,
    midTextureVramMB: Number(midVramMB.toFixed(2)),
    heroTextureVramMB: Number(heroVramMB.toFixed(2)),
  };

  if (!weaponsOnly) {
    fs.mkdirSync(OUT_CHAR_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUT_CHAR_DIR, "asset-budget.json"), JSON.stringify(report, null, 2));
  }

  console.log("\n=== Mobile 3-Tier PBR Budget Summary ===");
  console.log(`Default High PBR Startup (12 _mid + 10 weapons): ${boardMidStartupMB} MB [limit <= ${MOBILE_BUDGET_LIMITS.maxBoardMidPayloadMB} MB]`);
  console.log(`Low Fast Startup         (12 _low + 10 weapons): ${boardLowStartupMB} MB [limit <= ${MOBILE_BUDGET_LIMITS.maxBoardLowPayloadMB} MB]`);
  console.log(`32-Piece High PBR Static Triangles             : ${board32MidTris.toLocaleString()} tris [limit <= ${MOBILE_BUDGET_LIMITS.maxBoard32MidTris.toLocaleString()}]`);
  console.log(`32-Piece Low Fast Static Triangles             : ${board32LowTris.toLocaleString()} tris [limit <= ${MOBILE_BUDGET_LIMITS.maxBoard32LowTris.toLocaleString()}]`);
  console.log(`Combined Assets (Hero + Mid + Low + Weapons)   : ${rawMB} MB -> ${totalOptMB} MB [limit <= ${MOBILE_BUDGET_LIMITS.maxTotalAssetMB} MB]`);
  console.log(`Mid PBR Texture VRAM (Default Board)           : ${report.totals.midTextureVramMB} MB [limit <= ${MOBILE_BUDGET_LIMITS.maxMidTextureVramMB} MB]`);
  console.log(`Hero Texture VRAM (Action-Cam, worst-case 12)  : ${report.totals.heroTextureVramMB} MB [limit <= ${MOBILE_BUDGET_LIMITS.maxHeroTextureVramMB} MB]`);

  const failures = [];
  if (boardLowStartupMB > MOBILE_BUDGET_LIMITS.maxBoardLowPayloadMB) {
    failures.push(`Low startup payload ${boardLowStartupMB} MB exceeds ${MOBILE_BUDGET_LIMITS.maxBoardLowPayloadMB} MB`);
  }
  if (boardMidStartupMB > MOBILE_BUDGET_LIMITS.maxBoardMidPayloadMB) {
    failures.push(`High PBR startup payload ${boardMidStartupMB} MB exceeds ${MOBILE_BUDGET_LIMITS.maxBoardMidPayloadMB} MB`);
  }
  if (board32LowTris > MOBILE_BUDGET_LIMITS.maxBoard32LowTris) {
    failures.push(`32-piece Low board triangles ${board32LowTris} exceeds ${MOBILE_BUDGET_LIMITS.maxBoard32LowTris}`);
  }
  if (board32MidTris > MOBILE_BUDGET_LIMITS.maxBoard32MidTris) {
    failures.push(`32-piece High PBR board triangles ${board32MidTris} exceeds ${MOBILE_BUDGET_LIMITS.maxBoard32MidTris}`);
  }
  if (totalOptMB > MOBILE_BUDGET_LIMITS.maxTotalAssetMB) {
    failures.push(`Combined assets ${totalOptMB} MB exceeds ${MOBILE_BUDGET_LIMITS.maxTotalAssetMB} MB`);
  }
  if (report.totals.midTextureVramMB > MOBILE_BUDGET_LIMITS.maxMidTextureVramMB) {
    failures.push(`Mid PBR VRAM ${report.totals.midTextureVramMB} MB exceeds ${MOBILE_BUDGET_LIMITS.maxMidTextureVramMB} MB`);
  }
  if (report.totals.heroTextureVramMB > MOBILE_BUDGET_LIMITS.maxHeroTextureVramMB) {
    failures.push(`Hero VRAM ${report.totals.heroTextureVramMB} MB exceeds ${MOBILE_BUDGET_LIMITS.maxHeroTextureVramMB} MB`);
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
