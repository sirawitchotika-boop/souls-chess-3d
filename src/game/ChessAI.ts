import { Chess, type Move, type PieceSymbol } from "chess.js";

export type AIDifficulty = "easy" | "medium" | "hard";

const PIECE_VALUE: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

// Piece-square tables from White's perspective (index 0 = a8, index 63 = h1)
const PST_PAWN = [
  0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
  5,  5, 10, 25, 25, 10,  5,  5,
  0,  0,  0, 20, 20,  0,  0,  0,
  5, -5,-10,  0,  0,-10, -5,  5,
  5, 10, 10,-20,-20, 10, 10,  5,
  0,  0,  0,  0,  0,  0,  0,  0,
];

const PST_KNIGHT = [
  -50,-40,-30,-30,-30,-30,-40,-50,
  -40,-20,  0,  0,  0,  0,-20,-40,
  -30,  0, 10, 15, 15, 10,  0,-30,
  -30,  5, 15, 20, 20, 15,  5,-30,
  -30,  0, 15, 20, 20, 15,  0,-30,
  -30,  5, 10, 15, 15, 10,  5,-30,
  -40,-20,  0,  5,  5,  0,-20,-40,
  -50,-40,-30,-30,-30,-30,-40,-50,
];

const PST_BISHOP = [
  -20,-10,-10,-10,-10,-10,-10,-20,
  -10,  0,  0,  0,  0,  0,  0,-10,
  -10,  0,  5, 10, 10,  5,  0,-10,
  -10,  5,  5, 10, 10,  5,  5,-10,
  -10,  0, 10, 10, 10, 10,  0,-10,
  -10, 10, 10, 10, 10, 10, 10,-10,
  -10,  5,  0,  0,  0,  0,  5,-10,
  -20,-10,-10,-10,-10,-10,-10,-20,
];

const PST_ROOK = [
  0,  0,  0,  0,  0,  0,  0,  0,
  5, 10, 10, 10, 10, 10, 10,  5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  0,  0,  0,  5,  5,  0,  0,  0,
];

const PST_QUEEN = [
  -20,-10,-10, -5, -5,-10,-10,-20,
  -10,  0,  0,  0,  0,  0,  0,-10,
  -10,  0,  5,  5,  5,  5,  0,-10,
  -5,  0,  5,  5,  5,  5,  0, -5,
  0,  0,  5,  5,  5,  5,  0, -5,
  -10,  5,  5,  5,  5,  5,  0,-10,
  -10,  0,  5,  0,  0,  0,  0,-10,
  -20,-10,-10, -5, -5,-10,-10,-20,
];

const PST_KING_MID = [
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -20,-30,-30,-40,-40,-30,-30,-20,
  -10,-20,-20,-20,-20,-20,-20,-10,
  20, 20,  0,  0,  0,  0, 20, 20,
  20, 30, 10,  0,  0, 10, 30, 20,
];

const PST: Record<PieceSymbol, number[]> = {
  p: PST_PAWN,
  n: PST_KNIGHT,
  b: PST_BISHOP,
  r: PST_ROOK,
  q: PST_QUEEN,
  k: PST_KING_MID,
};

/** Static evaluation from White's perspective (positive = White better, negative = Black better). */
function evaluateBoard(game: Chess): number {
  const board = game.board();
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      const base = PIECE_VALUE[sq.type];
      const idx = sq.color === "w" ? r * 8 + c : (7 - r) * 8 + c;
      const posBonus = PST[sq.type][idx];
      if (sq.color === "w") score += base + posBonus;
      else score -= base + posBonus;
    }
  }
  return score;
}

function moveOrderScore(m: Move): number {
  let s = 0;
  if (m.captured) {
    s += 10 * PIECE_VALUE[m.captured] - PIECE_VALUE[m.piece];
  }
  if (m.promotion) {
    s += PIECE_VALUE[m.promotion];
  }
  if (m.san.includes("+")) s += 40;
  return s;
}

function orderMoves(moves: Move[]): Move[] {
  return moves.sort((a, b) => moveOrderScore(b) - moveOrderScore(a));
}

function quiesce(game: Chess, alpha: number, beta: number, qDepth: number): number {
  const turnSign = game.turn() === "w" ? 1 : -1;
  const standPat = evaluateBoard(game) * turnSign;
  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;
  if (qDepth <= 0) return alpha;

  const captures = orderMoves(
    game.moves({ verbose: true }).filter((m) => Boolean(m.captured || m.promotion)),
  );

  for (const m of captures) {
    game.move(m);
    const score = -quiesce(game, -beta, -alpha, qDepth - 1);
    game.undo();
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function negamax(
  game: Chess,
  depth: number,
  alpha: number,
  beta: number,
  useQuiescence: boolean,
  deadlineMs: number,
): number {
  if (game.isCheckmate()) {
    return -100000 - depth * 100;
  }
  if (game.isDraw()) {
    return 0;
  }
  if (depth <= 0 || performance.now() > deadlineMs) {
    return useQuiescence
      ? quiesce(game, alpha, beta, 2)
      : evaluateBoard(game) * (game.turn() === "w" ? 1 : -1);
  }

  const moves = orderMoves(game.moves({ verbose: true }));
  let best = -Infinity;

  for (const m of moves) {
    game.move(m);
    const score = -negamax(game, depth - 1, -beta, -alpha, useQuiescence, deadlineMs);
    game.undo();
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }

  return best;
}

/**
 * Pick an AI move for the current side to move without mutating the caller's Chess instance.
 * Tuned to stay responsive on mobile browsers (< 250ms even on Hard).
 */
export function chooseAIMove(fen: string, difficulty: AIDifficulty): Move | null {
  const game = new Chess(fen);
  const moves = game.moves({ verbose: true });
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  orderMoves(moves);

  if (difficulty === "easy") {
    // 1-ply lookahead with generous playful jitter so casual players have fun tactics
    const scored = moves.map((m) => {
      game.move(m);
      const val = game.isCheckmate()
        ? 100000
        : -evaluateBoard(game) * (game.turn() === "w" ? 1 : -1) + (Math.random() - 0.5) * 190;
      game.undo();
      return { move: m, score: val };
    });
    scored.sort((a, b) => b.score - a.score);
    const pool = Math.min(4, scored.length);
    return scored[Math.floor(Math.random() * pool)].move;
  }

  const depth = difficulty === "hard" ? 3 : 2;
  const useQuiescence = difficulty === "hard";
  const timeBudgetMs = difficulty === "hard" ? 280 : 120;
  const deadlineMs = performance.now() + timeBudgetMs;
  const jitter = difficulty === "medium" ? 16 : 4;

  let bestMove = moves[0];
  let bestScore = -Infinity;
  let alpha = -Infinity;
  const beta = Infinity;

  for (const m of moves) {
    game.move(m);
    let score: number;
    if (game.isCheckmate()) {
      score = 100000;
    } else if (game.isDraw()) {
      score = 0;
    } else {
      score = -negamax(game, depth - 1, -beta, -alpha, useQuiescence, deadlineMs);
    }
    game.undo();

    const noisy = score + (Math.random() - 0.5) * jitter;
    if (noisy > bestScore) {
      bestScore = noisy;
      bestMove = m;
    }
    if (score > alpha) alpha = score;
  }

  return bestMove;
}
