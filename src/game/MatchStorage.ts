import { Chess } from "chess.js";
import type { AIDifficulty } from "./ChessAI";

const MATCH_STORAGE_KEY = "souls_chess_saved_match_v1";
export const INITIAL_CHESS_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export interface SavedMatchState {
  version: 1;
  fen: string;
  pgn: string;
  difficulty: AIDifficulty;
  turn: "w" | "b";
  moveCount: number;
  savedAt: number;
}

function isDifficulty(v: unknown): v is AIDifficulty {
  return v === "easy" || v === "medium" || v === "hard";
}

export function saveMatchState(chess: Chess, difficulty: AIDifficulty): void {
  const fen = chess.fen();
  const history = chess.history();
  // Don't persist an untouched opening board
  if (history.length === 0 && fen === INITIAL_CHESS_FEN) {
    clearSavedMatch();
    return;
  }

  const payload: SavedMatchState = {
    version: 1,
    fen,
    pgn: chess.pgn(),
    difficulty,
    turn: chess.turn(),
    moveCount: chess.moveNumber(),
    savedAt: Date.now(),
  };

  try {
    window.localStorage.setItem(MATCH_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function loadSavedMatch(): SavedMatchState | null {
  try {
    const raw = window.localStorage.getItem(MATCH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedMatchState>;
    if (!parsed || typeof parsed.fen !== "string" || !parsed.fen.trim()) return null;

    // Validate the saved FEN/PGN against chess.js before trusting it
    const probe = new Chess();
    let valid = false;
    if (typeof parsed.pgn === "string" && parsed.pgn.trim().length > 0) {
      try {
        probe.loadPgn(parsed.pgn);
        if (probe.fen() === parsed.fen) {
          valid = true;
        }
      } catch {
        // Fallback to FEN below
      }
    }
    if (!valid) {
      try {
        probe.load(parsed.fen);
        valid = true;
      } catch {
        valid = false;
      }
    }
    if (!valid) {
      clearSavedMatch();
      return null;
    }

    // Ignore untouched opening positions
    if (probe.history().length === 0 && probe.fen() === INITIAL_CHESS_FEN) {
      return null;
    }

    return {
      version: 1,
      fen: probe.fen(),
      pgn: typeof parsed.pgn === "string" ? parsed.pgn : "",
      difficulty: isDifficulty(parsed.difficulty) ? parsed.difficulty : "medium",
      turn: probe.turn(),
      moveCount: probe.moveNumber(),
      savedAt: typeof parsed.savedAt === "number" ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function applySavedMatch(chess: Chess, saved: SavedMatchState): boolean {
  if (saved.pgn && saved.pgn.trim().length > 0) {
    try {
      chess.loadPgn(saved.pgn);
      if (chess.fen() === saved.fen) return true;
    } catch {
      // Fallback to FEN below
    }
  }
  try {
    chess.load(saved.fen);
    return true;
  } catch {
    return false;
  }
}

export function hasSavedMatch(): boolean {
  return loadSavedMatch() !== null;
}

export function clearSavedMatch(): void {
  try {
    window.localStorage.removeItem(MATCH_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
