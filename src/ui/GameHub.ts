import type { AIDifficulty } from "../game/ChessAI";
import { PIECE_ROSTER, type PieceSide, type PieceType } from "../scene/PieceRoster";

export type HubMode = "title" | "match" | "showcase";

export interface SavedMatchMeta {
  hasSave: boolean;
  moveNum: number;
  difficulty: AIDifficulty;
}

export interface GameHubCallbacks {
  onUnlockAudio: () => void;
  onSelectSound: () => void;
  onContinueMatch: () => void;
  onStartNewMatch: (difficulty: AIDifficulty) => void;
  onEnterShowcase: (side: PieceSide, piece: PieceType) => void;
  onExitShowcase: (returnTo: "title" | "match") => void;
  onSelectShowcaseChampion: (side: PieceSide, piece: PieceType) => void;
  onTriggerShowcaseStrike: (side: PieceSide, piece: PieceType) => void;
  onAuditionShowcaseVoice: (side: PieceSide, piece: PieceType) => void;
  onOpenCodex: () => void;
  onOpenSettings: () => void;
  onReturnToTitle: () => void;
}

export interface GameHub {
  getMode: () => HubMode;
  getReturnMode: () => "title" | "match";
  getShowcaseSelection: () => { side: PieceSide; piece: PieceType };
  enterTitle: (meta: SavedMatchMeta) => void;
  enterMatch: () => void;
  enterShowcase: (side?: PieceSide, piece?: PieceType, returnTo?: "title" | "match") => void;
  openPause: () => void;
  closePause: () => void;
  openNewMatch: (hasActiveMatch: boolean, currentDifficulty: AIDifficulty) => void;
  syncShowcaseState: (side: PieceSide, piece: PieceType, isStriking: boolean) => void;
  setDuelOverlayActive: (active: boolean) => void;
  dispose: () => void;
}

const DIFF_LABELS: Record<AIDifficulty, string> = {
  easy: "Easy",
  medium: "Med",
  hard: "Hard",
};

const DIFF_HINTS: Record<AIDifficulty, string> = {
  easy: "Forgiving Abyssal foe — ideal for casual play and learning duels.",
  medium: "Balanced tactical Abyssal AI with sharp counter-captures.",
  hard: "Relentless deep-search Abyssal AI that punishes every blunder.",
};

/**
 * Coordinates the Dark Souls / Elden Ring full-screen UI hub:
 * - Vertical serif Title Menu over the live orbiting cathedral
 * - Minimal translucent edge HUD ribbons during matches
 * - Chamfered gothic Pause Menu & New Match difficulty modal
 * - Interactive Duel Showcase sandbox HUD (non-destructive to saved matches)
 */
export function createGameHub(callbacks: GameHubCallbacks): GameHub {
  const titleHub = document.getElementById("titleHub")!;
  const btnHubContinue = document.getElementById("btnHubContinue") as HTMLButtonElement;
  const hubContinueMeta = document.getElementById("hubContinueMeta")!;
  const btnHubNewMatch = document.getElementById("btnHubNewMatch") as HTMLButtonElement;
  const btnHubShowcase = document.getElementById("btnHubShowcase") as HTMLButtonElement;
  const btnHubCodex = document.getElementById("btnHubCodex") as HTMLButtonElement;
  const btnHubSettings = document.getElementById("btnHubSettings") as HTMLButtonElement;

  const matchTopHud = document.getElementById("matchTopHud")!;
  const matchBottomHud = document.getElementById("matchBottomHud")!;
  const btnPauseMenu = document.getElementById("btnPauseMenu") as HTMLButtonElement;

  const showcaseTopHud = document.getElementById("showcaseTopHud")!;
  const showcaseBottomHud = document.getElementById("showcaseBottomHud")!;
  const btnShowcaseExit = document.getElementById("btnShowcaseExit") as HTMLButtonElement;
  const showcaseChampName = document.getElementById("showcaseChampName")!;
  const showcaseChampMeta = document.getElementById("showcaseChampMeta")!;
  const btnShowcaseStrike = document.getElementById("btnShowcaseStrike") as HTMLButtonElement;
  const btnShowcaseVoice = document.getElementById("btnShowcaseVoice") as HTMLButtonElement;

  const pauseDialog = document.getElementById("pauseDialog") as HTMLDialogElement;
  const btnPauseResume = document.getElementById("btnPauseResume") as HTMLButtonElement;
  const btnPauseNewMatch = document.getElementById("btnPauseNewMatch") as HTMLButtonElement;
  const btnPauseShowcase = document.getElementById("btnPauseShowcase") as HTMLButtonElement;
  const btnPauseCodex = document.getElementById("btnPauseCodex") as HTMLButtonElement;
  const btnPauseSettings = document.getElementById("btnPauseSettings") as HTMLButtonElement;
  const btnPauseTitle = document.getElementById("btnPauseTitle") as HTMLButtonElement;

  const newMatchDialog = document.getElementById("newMatchDialog") as HTMLDialogElement;
  const newMatchDiffDesc = document.getElementById("newMatchDiffDesc")!;
  const newMatchWarn = document.getElementById("newMatchWarn")!;
  const btnCancelNewMatch = document.getElementById("btnCancelNewMatch") as HTMLButtonElement;
  const btnConfirmNewMatch = document.getElementById("btnConfirmNewMatch") as HTMLButtonElement;

  const newMatchAiBtns = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-new-ai]"));
  const showcaseSideBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>("[data-showcase-side]"),
  );
  const showcasePieceBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>("[data-showcase-piece]"),
  );

  let mode: HubMode = "title";
  let returnMode: "title" | "match" = "title";
  let duelOverlayActive = false;
  let pendingDifficulty: AIDifficulty = "medium";
  let showcaseSide: PieceSide = "white";
  let showcasePiece: PieceType = "q";
  let titleFadeTimer: number | null = null;

  const cleanups: Array<() => void> = [];
  const listen = <K extends keyof HTMLElementEventMap>(
    el: EventTarget,
    type: K | string,
    fn: EventListener,
    opts?: AddEventListenerOptions,
  ) => {
    el.addEventListener(type, fn, opts);
    cleanups.push(() => el.removeEventListener(type, fn, opts));
  };

  const syncVisibility = () => {
    const inTitle = mode === "title";
    const inMatch = mode === "match" && !duelOverlayActive;
    const inShowcase = mode === "showcase" && !duelOverlayActive;

    matchTopHud.hidden = !inMatch;
    matchBottomHud.hidden = !inMatch;
    showcaseTopHud.hidden = !inShowcase;
    showcaseBottomHud.hidden = !inShowcase;

    if (inTitle) {
      if (titleFadeTimer !== null) {
        window.clearTimeout(titleFadeTimer);
        titleFadeTimer = null;
      }
      titleHub.hidden = false;
      titleHub.classList.remove("closing");
    } else if (!titleHub.hidden && !titleHub.classList.contains("closing")) {
      titleHub.classList.add("closing");
      if (titleFadeTimer !== null) window.clearTimeout(titleFadeTimer);
      titleFadeTimer = window.setTimeout(() => {
        titleHub.hidden = true;
        titleHub.classList.remove("closing");
        titleFadeTimer = null;
      }, 280);
    }
  };

  const syncNewMatchDifficulty = (diff: AIDifficulty) => {
    pendingDifficulty = diff;
    for (const btn of newMatchAiBtns) {
      btn.setAttribute("aria-pressed", String(btn.dataset.newAi === diff));
    }
    newMatchDiffDesc.textContent = DIFF_HINTS[diff];
  };

  const syncShowcaseUI = (side: PieceSide, piece: PieceType, isStriking: boolean) => {
    showcaseSide = side;
    showcasePiece = piece;
    const spec = PIECE_ROSTER[side][piece];

    showcaseChampName.textContent = `${spec.symbol} ${spec.name}`;
    showcaseChampMeta.textContent = `${spec.weaponLabel} · ${spec.signatureAttack}`;

    for (const btn of showcaseSideBtns) {
      btn.setAttribute("aria-pressed", String(btn.dataset.showcaseSide === side));
    }
    for (const btn of showcasePieceBtns) {
      const pt = btn.dataset.showcasePiece as PieceType;
      btn.setAttribute("aria-pressed", String(pt === piece));
      const glyphEl = btn.querySelector<HTMLElement>(".sc-glyph");
      if (glyphEl) {
        glyphEl.textContent = PIECE_ROSTER[side][pt].symbol;
      }
    }

    btnShowcaseStrike.disabled = isStriking;
    btnShowcaseStrike.textContent = isStriking ? "STRIKING…" : "◆ UNLEASH STRIKE";
  };

  const openNewMatchDialog = (hasActiveMatch: boolean, currentDifficulty: AIDifficulty) => {
    syncNewMatchDifficulty(currentDifficulty);
    newMatchWarn.hidden = !hasActiveMatch;
    if (!newMatchDialog.open) {
      newMatchDialog.showModal();
    }
  };

  // First tap anywhere on the Title Menu unlocks WebAudio cathedral BGM immediately
  listen(titleHub, "pointerdown", () => {
    callbacks.onUnlockAudio();
  });

  // Main Menu actions
  listen(btnHubContinue, "click", () => {
    callbacks.onUnlockAudio();
    callbacks.onSelectSound();
    mode = "match";
    syncVisibility();
    callbacks.onContinueMatch();
  });

  listen(btnHubNewMatch, "click", () => {
    callbacks.onUnlockAudio();
    callbacks.onSelectSound();
    const hasSave = !btnHubContinue.hidden;
    openNewMatchDialog(hasSave, pendingDifficulty);
  });

  listen(btnHubShowcase, "click", () => {
    callbacks.onUnlockAudio();
    callbacks.onSelectSound();
    returnMode = "title";
    mode = "showcase";
    syncVisibility();
    syncShowcaseUI(showcaseSide, showcasePiece, false);
    callbacks.onEnterShowcase(showcaseSide, showcasePiece);
  });

  listen(btnHubCodex, "click", () => {
    callbacks.onUnlockAudio();
    callbacks.onSelectSound();
    callbacks.onOpenCodex();
  });

  listen(btnHubSettings, "click", () => {
    callbacks.onUnlockAudio();
    callbacks.onSelectSound();
    callbacks.onOpenSettings();
  });

  // Pause Menu trigger & actions
  listen(btnPauseMenu, "click", () => {
    callbacks.onUnlockAudio();
    callbacks.onSelectSound();
    if (!pauseDialog.open) pauseDialog.showModal();
  });

  listen(btnPauseResume, "click", () => {
    callbacks.onSelectSound();
    if (pauseDialog.open) pauseDialog.close();
  });

  listen(btnPauseNewMatch, "click", () => {
    callbacks.onSelectSound();
    if (pauseDialog.open) pauseDialog.close();
    openNewMatchDialog(true, pendingDifficulty);
  });

  listen(btnPauseShowcase, "click", () => {
    callbacks.onSelectSound();
    if (pauseDialog.open) pauseDialog.close();
    returnMode = "match";
    mode = "showcase";
    syncVisibility();
    syncShowcaseUI(showcaseSide, showcasePiece, false);
    callbacks.onEnterShowcase(showcaseSide, showcasePiece);
  });

  listen(btnPauseCodex, "click", () => {
    callbacks.onSelectSound();
    if (pauseDialog.open) pauseDialog.close();
    callbacks.onOpenCodex();
  });

  listen(btnPauseSettings, "click", () => {
    callbacks.onSelectSound();
    if (pauseDialog.open) pauseDialog.close();
    callbacks.onOpenSettings();
  });

  listen(btnPauseTitle, "click", () => {
    callbacks.onSelectSound();
    if (pauseDialog.open) pauseDialog.close();
    callbacks.onReturnToTitle();
  });

  // New Match Dialog
  for (const btn of newMatchAiBtns) {
    listen(btn, "click", () => {
      callbacks.onUnlockAudio();
      callbacks.onSelectSound();
      syncNewMatchDifficulty(btn.dataset.newAi as AIDifficulty);
    });
  }

  listen(btnCancelNewMatch, "click", () => {
    if (newMatchDialog.open) newMatchDialog.close();
  });

  listen(btnConfirmNewMatch, "click", () => {
    callbacks.onUnlockAudio();
    callbacks.onSelectSound();
    if (newMatchDialog.open) newMatchDialog.close();
    mode = "match";
    syncVisibility();
    callbacks.onStartNewMatch(pendingDifficulty);
  });

  // Duel Showcase controls
  for (const btn of showcaseSideBtns) {
    listen(btn, "click", () => {
      callbacks.onUnlockAudio();
      callbacks.onSelectSound();
      const nextSide = btn.dataset.showcaseSide as PieceSide;
      if (nextSide === showcaseSide) return;
      syncShowcaseUI(nextSide, showcasePiece, false);
      callbacks.onSelectShowcaseChampion(nextSide, showcasePiece);
    });
  }

  for (const btn of showcasePieceBtns) {
    listen(btn, "click", () => {
      callbacks.onUnlockAudio();
      callbacks.onSelectSound();
      const nextPiece = btn.dataset.showcasePiece as PieceType;
      if (nextPiece === showcasePiece) return;
      syncShowcaseUI(showcaseSide, nextPiece, false);
      callbacks.onSelectShowcaseChampion(showcaseSide, nextPiece);
    });
  }

  listen(btnShowcaseStrike, "click", () => {
    callbacks.onUnlockAudio();
    callbacks.onTriggerShowcaseStrike(showcaseSide, showcasePiece);
  });

  listen(btnShowcaseVoice, "click", () => {
    callbacks.onUnlockAudio();
    callbacks.onAuditionShowcaseVoice(showcaseSide, showcasePiece);
  });

  listen(btnShowcaseExit, "click", () => {
    callbacks.onSelectSound();
    const target = returnMode;
    callbacks.onExitShowcase(target);
  });

  return {
    getMode: () => mode,
    getReturnMode: () => returnMode,
    getShowcaseSelection: () => ({ side: showcaseSide, piece: showcasePiece }),

    enterTitle(meta) {
      mode = "title";
      duelOverlayActive = false;
      pendingDifficulty = meta.difficulty;
      btnHubContinue.hidden = !meta.hasSave;
      if (meta.hasSave) {
        hubContinueMeta.textContent = `Move ${meta.moveNum} · ${DIFF_LABELS[meta.difficulty]} AI`;
      }
      syncVisibility();
    },

    enterMatch() {
      mode = "match";
      duelOverlayActive = false;
      syncVisibility();
    },

    enterShowcase(side, piece, nextReturnTo) {
      if (nextReturnTo) returnMode = nextReturnTo;
      else if (mode !== "showcase") returnMode = mode;
      mode = "showcase";
      duelOverlayActive = false;
      const s = side ?? showcaseSide;
      const p = piece ?? showcasePiece;
      syncVisibility();
      syncShowcaseUI(s, p, false);
      callbacks.onEnterShowcase(s, p);
    },

    openPause() {
      if (!pauseDialog.open) pauseDialog.showModal();
    },

    closePause() {
      if (pauseDialog.open) pauseDialog.close();
    },

    openNewMatch(hasActiveMatch, currentDifficulty) {
      openNewMatchDialog(hasActiveMatch, currentDifficulty);
    },

    syncShowcaseState(side, piece, isStriking) {
      syncShowcaseUI(side, piece, isStriking);
    },

    setDuelOverlayActive(active) {
      duelOverlayActive = active;
      syncVisibility();
    },

    dispose() {
      if (titleFadeTimer !== null) {
        window.clearTimeout(titleFadeTimer);
        titleFadeTimer = null;
      }
      for (const fn of cleanups) fn();
      cleanups.length = 0;
    },
  };
}
