# Souls Chess 3D — v1.0 Review & Android Chrome Test Guide

Live GitHub Pages URL (updates automatically after PRs merge to `main`):
**https://sirawitchotika-boop.github.io/souls-chess-3d/**

---

## 1. Plain-English Summary of Final 2 PRs

### PR #14 — Phase 7B: Tactical Mobile UX, Auto-Save/Resume & Warrior Codex
- **Auto-Save & Instant Resume:** Your match (board position, full move history, AI difficulty, and active turn) is automatically saved to browser storage (`localStorage`) after every move, undo, or difficulty change. Refreshing or closing Chrome brings your game right back with a subtle **Match Resumed** toast (and keeps **Undo** working). Opening a `?fen=` test link skips auto-resume without erasing your saved match, and tapping **New -> Start New** clears the saved match cleanly.
- **One-Tap Enemy Danger Zone (`Danger`):** A compact toggle in the top-right corner of the 3D arena highlights every square currently attacked by Black in subtle crimson using a single pooled GPU draw call (`0` draw calls when toggled off). The highlighted count (`Danger · 22`) updates automatically after every move and clears instantly when toggled off.
- **Quick Warrior Codex (`Codex`):** A mobile-friendly modal listing all 12 Ashen Order (White) and Abyssal Legion (Black) champions with faction filters (`All`, `Ashen`, `Abyssal`), chess symbol, name, role, weapon, signature attack, short Dark Souls lore, and a 1-tap **Voice** button to audition each champion's voice archetype.
- **Game-Over Summary Polish:** Checkmate, Stalemate, and Draw screens now display **Moves**, **Material**, and **AI** tier chips alongside **Inspect Board** and **Rematch** buttons.
- **New Game Dialog Hardening:** Replaced async form-dialog submission with direct **Cancel** / **Start New** click handlers so confirming a new game resets immediately on mobile browsers.

### PR #15 — Phase 8: Dark Souls Title Screen, PWA Installability, v1.0 Hardening & Test Guide
- **Atmospheric Dark Souls Title Screen (`Press to Begin`):** Opens over the live 3D Gothic Cathedral Ruins arena with flickering braziers and rising embers. Shows **Continue Match** (with move number & AI tier) only when a saved match exists, plus **New Game** and an **Easy | Med | Hard** difficulty selector. Your first tap unlocks WebAudio immediately so the 68-second Gothic Cathedral organ BGM plays right away on Android Chrome. Automatically bypassed when `?fen=` is present in the URL.
- **GitHub-Pages-Safe PWA Support:** Added `public/manifest.webmanifest` using relative `./` paths (`start_url`, `scope`, icons) so it installs cleanly from `/souls-chess-3d/`, custom `192×192` and `512×512` gilded crest PNG icons in `public/icons/`, and mobile standalone meta tags in `index.html`.
- **v1.0 Performance & Disposal Hardening:** Added full Three.js GPU/listener disposal across `BoardStage`, `BoardBurstVFX`, `CombatVFX`, `MobileBoardCamera`, and `main.ts` (`pagehide` teardown + `ResizeObserver` disconnect + `requestAnimationFrame` cancel). Zero impact on the Dual-LOD mobile performance budget.

---

## 2. Automated Verification Results (Verified by Tools)

All automated checks below were executed against `npm run build` (`tsc --noEmit && vite build`) and `vite preview` in headless mobile **`360×780` Chrome** (2× DPR, touch enabled, SwiftShader WebGL, autoplay unlocked):

| Check | Scope | Result |
|---|---|---|
| Production Build | `tsc --noEmit && vite build` | **PASS** |
| Baseline Dual-LOD Budget | `32` pieces, `0` resting `SkinnedMesh` rigs, `<= 305,000` tris | **PASS** (`274,644` tris, `0` active rigs, `310` draw calls) |
| Title Overlay (Fresh Visit) | `Continue Match` hidden, `New Game` primary, camera locked until tap, first tap unlocks WebAudio & starts Cathedral BGM | **PASS** (`ctxState: running`, `bgmPlaying: true`) |
| Title Overlay (Saved Match) | `Continue Match` visible with move/AI summary, restores exact FEN + PGN history + `Match Resumed` toast | **PASS** |
| `?fen=` Deep-Link Bypass | Bypasses Title Overlay & auto-resume without overwriting `localStorage` | **PASS** |
| PWA Manifest & Icons | `./manifest.webmanifest` (`200`, `start_url: "./"`, `scope: "./"`), `icon-192.png` (`192×192`), `icon-512.png` (`512×512`) | **PASS** |
| Castling | Kingside castling (`e1 -> g1`) moves King to `g1` & Rook to `f1`, `activeRigs === 0` | **PASS** |
| En Passant | `e5 -> d6` captures Black pawn on `d5`, piece count drops cleanly (`32 -> 31`) | **PASS** |
| Promotion Picker & Cancel | Opening `#promoDialog`, ghost-click guard (`220ms`), **Cancel Move** keeps pawn on `e7`, reopening & picking Queen places Queen on `e8` | **PASS** |
| Undo | Restores previous position & piece count, updates `localStorage` cleanly | **PASS** |
| Danger Zone Toggle | Highlights all Black-attacked tiles (`Danger · 22`), auto-updates after moves (`29`), clears on toggle off | **PASS** |
| Warrior Codex (`<dialog>`) | All `12` champions rendered, faction filters (`6`/`6`/`12`), 1-tap voice audition, `0` overflow | **PASS** |
| Game-Over Summary | Back-rank checkmate displays `Victory Achieved`, `Moves`, `Material`, `AI`, `Inspect Board`, `Rematch` | **PASS** |
| Audio Settings Sheet | Opens `#settingsDialog`, auditions stingers, toggles haptics, closes cleanly | **PASS** |
| Mobile Viewport Resize | `360×780 -> 412×915 -> 360×780` resizes canvas cleanly with `0` horizontal overflow | **PASS** |
| Three.js Disposal Hygiene | `dispose()` tears down renderer, textures, geometries, materials, VFX, camera listeners, observer | **PASS** |
| Error Gate | Console errors, uncaught page errors, HTTP `>= 400` responses | **PASS** (`0` console, `0` page, `0` HTTP errors) |

> **Note:** Real Android touch feel, physical speaker audio loudness, and Chrome "Install app" prompt behavior require a quick real-device check on your phone (below).

---

## 3. Android Chrome Phone Testing Checklist

After merging **PR #14** and **PR #15** (and waiting ~1–2 minutes for the **Deploy to GitHub Pages** workflow to turn green), open:
**https://sirawitchotika-boop.github.io/souls-chess-3d/**

### Group A — Title Screen & Audio Unlock (3 taps)
1. Open the live URL in **Android Chrome** (portrait mode).
   - **Expected:** Dark Souls Title Overlay appears over the flickering 3D cathedral board, showing **New Game** and **Easy | Med | Hard** (no **Continue Match** button on a fresh visit).
2. Pick **Med** (or **Hard**) and tap **New Game**.
   - **Expected:** Title overlay fades smoothly, and the 68-second Gothic Cathedral organ BGM begins playing immediately on your phone speaker.
3. Tap the speaker icon (bottom right) to open **Audio & Settings**, audition **Check** or **Win**, then tap **Done**.
   - **Expected:** Clear, warm gothic stingers with no harsh clipping.

### Group B — Tactical Controls & Codex (3 taps)
1. Tap **Danger** (top-right of the 3D arena).
   - **Expected:** Subtle crimson tile highlights appear across all squares Black attacks (`Danger · 22`).
2. Make 1–2 moves (e.g., tap `e2` then `e4`) and watch the AI reply.
   - **Expected:** Crimson Danger Zone updates automatically to match Black's new attack squares; tap **Danger** again to clear it.
3. Tap **Codex** (next to **Danger**), scroll through Ashen & Abyssal champions, tap **Voice** on **Citrinus** (Magma Golem) and **Veyra** (Obsidian Queen), then tap **Close**.
   - **Expected:** Smooth vertical scrolling with no horizontal cut-off; distinct non-human golem roar and abyssal valkyrie voices play immediately.

### Group C — Auto-Save & Continue Match (2 taps)
1. Mid-match (after at least 1 move), refresh the Chrome tab (pull down to reload).
   - **Expected:** Title Overlay returns with **Continue Match** highlighted at the top showing your current move count and AI level.
2. Tap **Continue Match**, then tap **Undo** once, then tap **New -> Start New**.
   - **Expected:** **Continue Match** restores your exact board with a **Match Resumed** toast; **Undo** steps back cleanly; **New -> Start New** resets to Move 1 and removes **Continue Match** on the next reload.

### Group D — PWA Install to Home Screen (2 taps)
1. Tap Chrome's `⋮` menu -> **Add to Home screen** / **Install app**.
   - **Expected:** Shows **Souls Chess 3D** with the gilded obsidian crown-and-sword crest icon.
2. Launch it from your Android Home Screen.
   - **Expected:** Opens full-screen (`standalone`, no Chrome address bar) directly into the Dark Souls title screen.

### Safe Stop / Recovery
- If you see an older cached build right after merging, hard-refresh once (`⋮` -> reload) after the GitHub Pages deploy finishes.
- If anything clips, freezes, or fails to play audio, stop there and note which group/step failed — do not clear Chrome site data unless testing a fresh visit.
