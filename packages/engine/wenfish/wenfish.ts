/// <reference lib="webworker" />
/**
 * WenFish 1.0 — 单文件版中国象棋引擎（参考 Pikafish / Stockfish 架构原创实现）
 *
 * 特点：
 *   - 零外部依赖，零权重文件下载，可直接复制到任意 TypeScript 项目中修改和使用。
 *   - 支持三种运行模式：
 *       1) Node.js / 脚本 / 同步调用：import { UCIEngine } from './wenfish'
 *       2) 浏览器 Web Worker（自动 Self-Worker）：直接作为 Worker 加载即可收发消息
 *       3) 浏览器异步客户端：import { EngineClient, LEVELS } from './wenfish'
 *
 * 常用修改入口（可搜索对应分区标题）：
 *   - 搜索深度/难度档位：   「13. 客户端封装与难度档位」中的 LEVELS
 *   - 子力价值 / PSQT / 棋理：「7. 双阶段静态评估」
 *   - 剪枝 / 延伸 / LMR 参数：「11. 主搜索引擎」
 *   - 默认置换表大小：       「12. UCI 协议适配器」中的 new Searcher(16)
 *   - 引擎名称 / 作者：      「12. UCI 协议适配器」中的 ENGINE_NAME / ENGINE_AUTHOR
 *
 * License: GPL-3.0-or-later
 */

// ============================================================================
// 1. 基础类型、棋子/格子/着法位编码与核心常量 (types.ts)
// ============================================================================

// WenFish 基础类型、棋子/格子/着法位编码与核心常量。
// 棋子编号与坐标体系与 @xq/core 保持一致，便于校验与互操作。

export const BOARD_SIZE = 90;
export const NUM_RANKS = 10;
export const NUM_FILES = 9;

export const RED = 0;
export const BLACK = 1;
export type Color = 0 | 1;

export const EMPTY = 0;
export const KING = 1;
export const ADVISOR = 2;
export const BISHOP = 3;
export const KNIGHT = 4;
export const ROOK = 5;
export const CANNON = 6;
export const PAWN = 7;
export const BLACK_FLAG = 8;

/** 棋子编号范围：0=空，1..7=红子，9..15=黑子 */
export const PIECE_NB = 16;
export const PIECE_TYPE_NB = 8;

export const INITIAL_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

/** 搜索边界与分值常量 */
export const MAX_PLY = 128;
export const MAX_MOVES = 128;
export const MAX_GAME_PLY = 1024;

export const SCORE_NONE = -32001;
export const SCORE_INF = 32000;
export const SCORE_MATE = 30000;
export const SCORE_MATE_IN_MAX_PLY = SCORE_MATE - MAX_PLY;
export const SCORE_REP_WIN = 20000;
export const SCORE_REP_LOSS = -20000;
export const SCORE_DRAW = 0;

/** 着法编码：bits 0..6 = from，bits 7..13 = to，bits 14..18 = captured */
export const NO_MOVE = 0;
export const MOVE_KEY_MASK = 0x3fff;

export const encodeMove = (from: number, to: number, captured: number = 0): number =>
  from | (to << 7) | (captured << 14);
export const moveFrom = (m: number): number => m & 0x7f;
export const moveTo = (m: number): number => (m >>> 7) & 0x7f;
export const moveCaptured = (m: number): number => (m >>> 14) & 0x1f;
export const moveKey = (m: number): number => m & MOVE_KEY_MASK;

export const pieceColor = (p: number): Color => (p >>> 3) as Color;
export const pieceType = (p: number): number => p & 7;
export const makePiece = (c: Color, t: number): number => (c << 3) | t;
export const opposite = (c: Color): Color => (c ^ 1) as Color;

export const sqOf = (row: number, col: number): number => row * 9 + col;
export const rowOf = (s: number): number => (s / 9) | 0;
export const colOf = (s: number): number => s % 9;
export const mirrorSq = (s: number): number => (9 - ((s / 9) | 0)) * 9 + (s % 9);

const TYPE_CHARS = ' KABNRCP';
const CHAR_TYPES: Record<string, number> = {
  k: KING,
  a: ADVISOR,
  b: BISHOP,
  e: BISHOP,
  n: KNIGHT,
  h: KNIGHT,
  r: ROOK,
  c: CANNON,
  p: PAWN,
};

export function pieceToChar(p: number): string {
  const ch = TYPE_CHARS[pieceType(p)];
  return pieceColor(p) === RED ? ch : ch.toLowerCase();
}

export function charToPiece(ch: string): number {
  const t = CHAR_TYPES[ch.toLowerCase()];
  if (!t) throw new Error(`非法棋子字符: ${ch}`);
  return makePiece(ch === ch.toUpperCase() ? RED : BLACK, t);
}

const FILES = 'abcdefghi';

export function squareName(s: number): string {
  return FILES[s % 9] + String(9 - ((s / 9) | 0));
}

export function parseSquare(name: string): number {
  if (name.length !== 2) return -1;
  const col = name.charCodeAt(0) - 97;
  const rank = name.charCodeAt(1) - 48;
  if (col < 0 || col > 8 || rank < 0 || rank > 9) return -1;
  return (9 - rank) * 9 + col;
}

export function moveToUci(m: number): string {
  if (m === NO_MOVE) return '(none)';
  return squareName(moveFrom(m)) + squareName(moveTo(m));
}

export function uciToMoveKey(s: string): number {
  const t = s.trim().toLowerCase().replace('-', '');
  if (t.length !== 4) return NO_MOVE;
  const from = parseSquare(t.slice(0, 2));
  const to = parseSquare(t.slice(2, 4));
  if (from < 0 || to < 0) return NO_MOVE;
  return from | (to << 7);
}

export function isMateScore(score: number): boolean {
  return score > SCORE_MATE_IN_MAX_PLY || score < -SCORE_MATE_IN_MAX_PLY;
}

/** 与 Stockfish / Pikafish 一致的 mate 步数转换 */
export function scoreToMate(score: number): number | null {
  if (score > SCORE_MATE_IN_MAX_PLY) {
    return (SCORE_MATE - score + 1) >> 1;
  }
  if (score < -SCORE_MATE_IN_MAX_PLY) {
    const m = -((SCORE_MATE + score) >> 1);
    return m === 0 ? -1 : m;
  }
  return null;
}

/** 置换表节点边界标志 */
export const BOUND_NONE = 0;
export const BOUND_UPPER = 1;
export const BOUND_LOWER = 2;
export const BOUND_EXACT = 3;

/** 重复局面裁决状态 */
export const REP_NONE = 0;
export const REP_DRAW = 1;
export const REP_WIN = 2;
export const REP_LOSS = 3;

/** 棋子最大合理数量（用于 pieceList 索引上限） */
export const MAX_PIECE_COUNT = 16;

/** 游戏阶段权重（总和初始 = 40：双方各 2车*4 + 2马*2 + 2炮*2 + 2士*1 + 2象*1 = 20） */
export const PHASE_WEIGHT = new Int8Array([0, 0, 1, 1, 2, 4, 2, 0]);
export const MAX_PHASE = 2 * (4 * 2 + 2 * 2 + 2 * 2 + 1 * 2 + 1 * 2); // 40

// ============================================================================
// 2. 双 32 位确定性 Zobrist 哈希表 (zobrist.ts)
// ============================================================================

// 双 32 位确定性 Zobrist 哈希表（无 BigInt 堆分配，V8 下纯寄存器运算）。

function createPrng(seed: number) {
  // SplitMix32 变体，分布均匀且完全可复现
  let state = seed >>> 0;
  return () => {
    state = (state + 0x9e3779b9) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 16), 0x85ebca6b) >>> 0;
    t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35) >>> 0;
    return (t ^ (t >>> 16)) >>> 0;
  };
}

const nextRand = createPrng(0x57656e46); // "WenF"

/** 按 [piece * 90 + sq] 索引 */
export const ZOBRIST_PSQ_LO = new Uint32Array(PIECE_NB * BOARD_SIZE);
export const ZOBRIST_PSQ_HI = new Uint32Array(PIECE_NB * BOARD_SIZE);

for (let p = 1; p < PIECE_NB; p++) {
  if (p === 8) continue;
  for (let s = 0; s < BOARD_SIZE; s++) {
    const idx = p * BOARD_SIZE + s;
    ZOBRIST_PSQ_LO[idx] = nextRand();
    ZOBRIST_PSQ_HI[idx] = nextRand();
  }
}

export const ZOBRIST_SIDE_LO = nextRand();
export const ZOBRIST_SIDE_HI = nextRand();

/** 用于评估哈希 / 修正历史的简化键 */
export const ZOBRIST_PAWN_LO = new Uint32Array(PIECE_NB * BOARD_SIZE);
export const ZOBRIST_PAWN_HI = new Uint32Array(PIECE_NB * BOARD_SIZE);
for (let p = 1; p < PIECE_NB; p++) {
  const t = p & 7;
  if (t === 1 || t === 2 || t === 3 || t === 7) {
    for (let s = 0; s < BOARD_SIZE; s++) {
      const idx = p * BOARD_SIZE + s;
      ZOBRIST_PAWN_LO[idx] = nextRand();
      ZOBRIST_PAWN_HI[idx] = nextRand();
    }
  }
}

// ============================================================================
// 3. 预计算棋盘几何表、走法目标表与反向攻击表 (attacks.ts)
// ============================================================================

// 预计算棋盘几何表、走法目标 CSR 表与反向攻击表。
// 所有热路径查询均避免越界判断与堆分配。

export const ROW = new Int8Array(BOARD_SIZE);
export const COL = new Int8Array(BOARD_SIZE);
export const MIRROR_SQ = new Int8Array(BOARD_SIZE);
export const DIST_UP = new Int8Array(BOARD_SIZE);
export const DIST_DOWN = new Int8Array(BOARD_SIZE);
export const DIST_LEFT = new Int8Array(BOARD_SIZE);
export const DIST_RIGHT = new Int8Array(BOARD_SIZE);

/** [color * 90 + sq] */
export const IN_PALACE = new Uint8Array(2 * BOARD_SIZE);
export const OWN_SIDE = new Uint8Array(2 * BOARD_SIZE);
export const CROSSED_RIVER = new Uint8Array(2 * BOARD_SIZE);

/** 四个正交方向步长：上、下、左、右 */
export const ORTHO_DELTA = new Int8Array([-9, 9, -1, 1]);

function onBoard(r: number, c: number): boolean {
  return r >= 0 && r < 10 && c >= 0 && c < 9;
}

function inPalaceRC(c: Color, r: number, col: number): boolean {
  return col >= 3 && col <= 5 && (c === RED ? r >= 7 : r <= 2);
}

function ownSideRC(c: Color, r: number): boolean {
  return c === RED ? r >= 5 : r <= 4;
}

// 基础坐标与边界距离
for (let s = 0; s < BOARD_SIZE; s++) {
  const r = rowOf(s);
  const c = colOf(s);
  ROW[s] = r;
  COL[s] = c;
  MIRROR_SQ[s] = (9 - r) * 9 + c;
  DIST_UP[s] = r;
  DIST_DOWN[s] = 9 - r;
  DIST_LEFT[s] = c;
  DIST_RIGHT[s] = 8 - c;

  for (const color of [RED, BLACK] as const) {
    const idx = color * BOARD_SIZE + s;
    if (inPalaceRC(color, r, c)) IN_PALACE[idx] = 1;
    if (ownSideRC(color, r)) OWN_SIDE[idx] = 1;
    else CROSSED_RIVER[idx] = 1;
  }
}

export const DIST_BY_DIR = [DIST_UP, DIST_DOWN, DIST_LEFT, DIST_RIGHT];

interface CsrPairs {
  start: Int16Array;
  fromOrTo: Int8Array;
  block: Int8Array;
}

function buildPairTable(lists: Array<Array<[number, number]>>): CsrPairs {
  const start = new Int16Array(BOARD_SIZE + 1);
  let total = 0;
  for (let s = 0; s < BOARD_SIZE; s++) {
    start[s] = total;
    total += lists[s].length;
  }
  start[BOARD_SIZE] = total;
  const fromOrTo = new Int8Array(total);
  const block = new Int8Array(total);
  let p = 0;
  for (let s = 0; s < BOARD_SIZE; s++) {
    for (const [target, blk] of lists[s]) {
      fromOrTo[p] = target;
      block[p] = blk;
      p++;
    }
  }
  return { start, fromOrTo, block };
}

interface CsrSingles {
  start: Int16Array;
  sq: Int8Array;
}

function buildSingleTable(lists: number[][]): CsrSingles {
  const start = new Int16Array(BOARD_SIZE + 1);
  let total = 0;
  for (let s = 0; s < BOARD_SIZE; s++) {
    start[s] = total;
    total += lists[s].length;
  }
  start[BOARD_SIZE] = total;
  const sq = new Int8Array(total);
  let p = 0;
  for (let s = 0; s < BOARD_SIZE; s++) {
    for (const target of lists[s]) sq[p++] = target;
  }
  return { start, sq };
}

// ---- 将帅与士走法表 ----
const ORTHO_RC: ReadonlyArray<readonly [number, number]> = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const DIAG_RC: ReadonlyArray<readonly [number, number]> = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const KNIGHT_RC: ReadonlyArray<readonly [number, number, number, number]> = [
  // [dr, dc, legDr, legDc]
  [-2, -1, -1, 0],
  [-2, 1, -1, 0],
  [2, -1, 1, 0],
  [2, 1, 1, 0],
  [-1, -2, 0, -1],
  [1, -2, 0, -1],
  [-1, 2, 0, 1],
  [1, 2, 0, 1],
];

const kingLists: number[][] = Array.from({ length: BOARD_SIZE }, () => []);
const advisorLists: number[][] = Array.from({ length: BOARD_SIZE }, () => []);
const bishopLists: Array<Array<[number, number]>> = Array.from({ length: BOARD_SIZE }, () => []);
const knightLists: Array<Array<[number, number]>> = Array.from({ length: BOARD_SIZE }, () => []);
const knightAtkLists: Array<Array<[number, number]>> = Array.from({ length: BOARD_SIZE }, () => []);
const bishopAtkLists: Array<Array<[number, number]>> = Array.from({ length: BOARD_SIZE }, () => []);
const pawnMoveLists: number[][][] = [
  Array.from({ length: BOARD_SIZE }, () => []),
  Array.from({ length: BOARD_SIZE }, () => []),
];
const pawnAtkLists: number[][][] = [
  Array.from({ length: BOARD_SIZE }, () => []),
  Array.from({ length: BOARD_SIZE }, () => []),
];

for (let s = 0; s < BOARD_SIZE; s++) {
  const r = ROW[s];
  const c = COL[s];

  // 将帅（按所处半场区分红黑九宫）
  for (const color of [RED, BLACK] as const) {
    if (IN_PALACE[color * BOARD_SIZE + s]) {
      for (const [dr, dc] of ORTHO_RC) {
        const nr = r + dr;
        const nc = c + dc;
        if (onBoard(nr, nc) && inPalaceRC(color, nr, nc)) kingLists[s].push(sqOf(nr, nc));
      }
      for (const [dr, dc] of DIAG_RC) {
        const nr = r + dr;
        const nc = c + dc;
        if (onBoard(nr, nc) && inPalaceRC(color, nr, nc)) advisorLists[s].push(sqOf(nr, nc));
      }
    }
  }

  // 象（走田且不越河，同时填充象反向攻击表）
  for (const color of [RED, BLACK] as const) {
    if (OWN_SIDE[color * BOARD_SIZE + s]) {
      for (const [dr, dc] of DIAG_RC) {
        const nr = r + 2 * dr;
        const nc = c + 2 * dc;
        if (onBoard(nr, nc) && ownSideRC(color, nr)) {
          const to = sqOf(nr, nc);
          const eye = sqOf(r + dr, c + dc);
          bishopLists[s].push([to, eye]);
          bishopAtkLists[to].push([s, eye]);
        }
      }
    }
  }

  // 马（正向生成 + 直接反填反向攻击表，保证马腿偏移绝无错误）
  for (const [dr, dc, ldr, ldc] of KNIGHT_RC) {
    const nr = r + dr;
    const nc = c + dc;
    if (onBoard(nr, nc)) {
      const to = sqOf(nr, nc);
      const leg = sqOf(r + ldr, c + ldc);
      knightLists[s].push([to, leg]);
      knightAtkLists[to].push([s, leg]);
    }
  }

  // 兵卒（正向走法 + 反向攻击表）
  for (const color of [RED, BLACK] as const) {
    const fwd = color === RED ? -1 : 1;
    const fr = r + fwd;
    if (onBoard(fr, c)) {
      const to = sqOf(fr, c);
      pawnMoveLists[color][s].push(to);
      pawnAtkLists[color][to].push(s);
    }
    if (CROSSED_RIVER[color * BOARD_SIZE + s]) {
      if (c > 0) {
        const to = sqOf(r, c - 1);
        pawnMoveLists[color][s].push(to);
        pawnAtkLists[color][to].push(s);
      }
      if (c < 8) {
        const to = sqOf(r, c + 1);
        pawnMoveLists[color][s].push(to);
        pawnAtkLists[color][to].push(s);
      }
    }
  }
}

export const KING_MOVES = buildSingleTable(kingLists);
export const ADVISOR_MOVES = buildSingleTable(advisorLists);
export const BISHOP_MOVES = buildPairTable(bishopLists);
export const KNIGHT_MOVES = buildPairTable(knightLists);
export const KNIGHT_ATTACKERS = buildPairTable(knightAtkLists);
export const BISHOP_ATTACKERS = buildPairTable(bishopAtkLists);
export const PAWN_MOVES = [buildSingleTable(pawnMoveLists[RED]), buildSingleTable(pawnMoveLists[BLACK])];
export const PAWN_ATTACKERS = [buildSingleTable(pawnAtkLists[RED]), buildSingleTable(pawnAtkLists[BLACK])];

/**
 * 极速将军检测：只检查车、炮、马、兵与将帅照面（士象不可能将军）。
 */
export function isSquareAttackedForKing(board: Int8Array, kingSq: number, by: Color): boolean {
  const byRook = makePiece(by, ROOK);
  const byCannon = makePiece(by, CANNON);
  const byKing = makePiece(by, KING);
  const byKnight = makePiece(by, KNIGHT);
  const byPawn = makePiece(by, PAWN);

  // 上方向（可遭遇车、炮、将帅照面）
  let dist = DIST_UP[kingSq];
  let cur = kingSq;
  let screen = false;
  for (let i = 0; i < dist; i++) {
    cur -= 9;
    const p = board[cur];
    if (p !== 0) {
      if (!screen) {
        if (p === byRook || p === byKing) return true;
        screen = true;
      } else {
        if (p === byCannon) return true;
        break;
      }
    }
  }

  // 下方向（可遭遇车、炮、将帅照面）
  dist = DIST_DOWN[kingSq];
  cur = kingSq;
  screen = false;
  for (let i = 0; i < dist; i++) {
    cur += 9;
    const p = board[cur];
    if (p !== 0) {
      if (!screen) {
        if (p === byRook || p === byKing) return true;
        screen = true;
      } else {
        if (p === byCannon) return true;
        break;
      }
    }
  }

  // 左方向（车、炮）
  dist = DIST_LEFT[kingSq];
  cur = kingSq;
  screen = false;
  for (let i = 0; i < dist; i++) {
    cur -= 1;
    const p = board[cur];
    if (p !== 0) {
      if (!screen) {
        if (p === byRook) return true;
        screen = true;
      } else {
        if (p === byCannon) return true;
        break;
      }
    }
  }

  // 右方向（车、炮）
  dist = DIST_RIGHT[kingSq];
  cur = kingSq;
  screen = false;
  for (let i = 0; i < dist; i++) {
    cur += 1;
    const p = board[cur];
    if (p !== 0) {
      if (!screen) {
        if (p === byRook) return true;
        screen = true;
      } else {
        if (p === byCannon) return true;
        break;
      }
    }
  }

  // 马
  const kStart = KNIGHT_ATTACKERS.start[kingSq];
  const kEnd = KNIGHT_ATTACKERS.start[kingSq + 1];
  for (let i = kStart; i < kEnd; i++) {
    if (board[KNIGHT_ATTACKERS.fromOrTo[i]] === byKnight && board[KNIGHT_ATTACKERS.block[i]] === 0) {
      return true;
    }
  }

  // 兵
  const pTbl = PAWN_ATTACKERS[by];
  const pStart = pTbl.start[kingSq];
  const pEnd = pTbl.start[kingSq + 1];
  for (let i = pStart; i < pEnd; i++) {
    if (board[pTbl.sq[i]] === byPawn) return true;
  }

  return false;
}

/**
 * 通用格子受攻检测（包含士、象、将帅、车、炮、马、兵），用于威胁/王安全等评估。
 */
export function isSquareAttacked(board: Int8Array, target: number, by: Color): boolean {
  if (isSquareAttackedForKing(board, target, by)) return true;

  const byKing = makePiece(by, KING);
  const byAdvisor = makePiece(by, ADVISOR);
  const byBishop = makePiece(by, BISHOP);

  if (IN_PALACE[by * BOARD_SIZE + target]) {
    const kmStart = KING_MOVES.start[target];
    const kmEnd = KING_MOVES.start[target + 1];
    for (let i = kmStart; i < kmEnd; i++) {
      if (board[KING_MOVES.sq[i]] === byKing) return true;
    }
    const amStart = ADVISOR_MOVES.start[target];
    const amEnd = ADVISOR_MOVES.start[target + 1];
    for (let i = amStart; i < amEnd; i++) {
      if (board[ADVISOR_MOVES.sq[i]] === byAdvisor) return true;
    }
  }

  if (OWN_SIDE[by * BOARD_SIZE + target]) {
    const bStart = BISHOP_ATTACKERS.start[target];
    const bEnd = BISHOP_ATTACKERS.start[target + 1];
    for (let i = bStart; i < bEnd; i++) {
      if (board[BISHOP_ATTACKERS.fromOrTo[i]] === byBishop && board[BISHOP_ATTACKERS.block[i]] === 0) {
        return true;
      }
    }
  }

  return false;
}

/** 判断某着法走完后是否不会出现将帅照面或己方被将（仅用于轻量校验） */
export function isPieceSlider(p: number): boolean {
  const t = pieceType(p);
  return t === ROOK || t === CANNON;
}

export function isNonPawnOrDefender(p: number): boolean {
  const t = pieceType(p);
  return t === ROOK || t === KNIGHT || t === CANNON;
}

export function sameColor(p1: number, p2: number): boolean {
  return p1 !== 0 && p2 !== 0 && pieceColor(p1) === pieceColor(p2);
}

// ============================================================================
// 4. 高性能棋盘状态机（含增量评估缓存与长将检测） (position.ts)
// ============================================================================

// 高性能棋盘状态机（参考 Pikafish Position 结构）。
// 维护：
//   - Int8Array(90) 棋盘
//   - 双方棋子列表（O(1) 增删，遍历子力无需扫描 90 格）
//   - 双 32 位 Zobrist 哈希 + 兵/士/象辅助键
//   - 增量双阶段 PSQT 分数（mgScore / egScore，红方视角）与 gamePhase
//   - 零分配撤销栈、哈希历史与将军历史（精确处理重复局面与长将判负）

// 在 eval 初始化前注入 PSQT 查找函数，避免循环依赖
let psqtMgTable: Int16Array = new Int16Array(PIECE_NB * BOARD_SIZE);
let psqtEgTable: Int16Array = new Int16Array(PIECE_NB * BOARD_SIZE);

export function registerPsqtTables(mg: Int16Array, eg: Int16Array): void {
  psqtMgTable = mg;
  psqtEgTable = eg;
}

export const PIECE_LIST_CAP = 16;

export class Position {
  readonly board = new Int8Array(BOARD_SIZE);
  /** 双方棋子所在格子：pieceList[color * 16 + i] */
  readonly pieceList = new Int8Array(32);
  readonly pieceListCount = new Int8Array(2);
  /** 棋盘格 -> pieceList 中的下标（0..15），空格为 -1 */
  readonly pieceIndex = new Int8Array(BOARD_SIZE);
  /** 双方各类棋子数量：[color * 8 + type] */
  readonly pieceCounts = new Int8Array(2 * PIECE_TYPE_NB);
  /** 双方将帅所在格 */
  readonly kingSq = new Int8Array(2);

  turn: Color = RED;
  halfmove = 0;
  fullmove = 1;

  /** 双 32 位 Zobrist 哈希 */
  keyLo = 0;
  keyHi = 0;
  /** 兵、士、象、将位置哈希（用于 Correction History） */
  pawnKeyLo = 0;
  pawnKeyHi = 0;

  /** 增量双阶段评估分（红方视角：正数利红） */
  mgScore = 0;
  egScore = 0;
  phase = 0;

  /** 游戏历史与零分配撤销栈 */
  historyPly = 0;
  private readonly histKeyLo = new Uint32Array(MAX_GAME_PLY);
  private readonly histKeyHi = new Uint32Array(MAX_GAME_PLY);
  private readonly histMove = new Int32Array(MAX_GAME_PLY);
  private readonly histMovedPiece = new Int8Array(MAX_GAME_PLY);
  private readonly histCaptured = new Int8Array(MAX_GAME_PLY);
  private readonly histHalfmove = new Int16Array(MAX_GAME_PLY);
  private readonly histPliesFromNull = new Int16Array(MAX_GAME_PLY);
  private readonly histInCheck = new Uint8Array(MAX_GAME_PLY);
  private readonly histGaveCheck = new Uint8Array(MAX_GAME_PLY);
  private readonly histMg = new Int16Array(MAX_GAME_PLY);
  private readonly histEg = new Int16Array(MAX_GAME_PLY);
  private readonly histPhase = new Int8Array(MAX_GAME_PLY);
  private readonly histPawnLo = new Uint32Array(MAX_GAME_PLY);
  private readonly histPawnHi = new Uint32Array(MAX_GAME_PLY);

  pliesFromNull = 0;
  currentInCheck = false;

  constructor() {
    this.pieceList.fill(-1);
    this.pieceIndex.fill(-1);
    this.kingSq.fill(-1);
  }

  static fromFen(fen: string = INITIAL_FEN): Position {
    const pos = new Position();
    pos.setFen(fen);
    return pos;
  }

  setFen(fen: string): void {
    this.board.fill(0);
    this.pieceList.fill(-1);
    this.pieceListCount.fill(0);
    this.pieceIndex.fill(-1);
    this.pieceCounts.fill(0);
    this.kingSq.fill(-1);
    this.keyLo = 0;
    this.keyHi = 0;
    this.pawnKeyLo = 0;
    this.pawnKeyHi = 0;
    this.mgScore = 0;
    this.egScore = 0;
    this.phase = 0;
    this.historyPly = 0;
    this.pliesFromNull = 0;

    const parts = fen.trim().split(/\s+/);
    const rows = parts[0].split('/');
    if (rows.length !== 10) throw new Error('FEN 行数错误');

    for (let r = 0; r < 10; r++) {
      let c = 0;
      for (let i = 0; i < rows[r].length; i++) {
        const ch = rows[r][i];
        if (ch >= '1' && ch <= '9') {
          c += ch.charCodeAt(0) - 48;
        } else {
          if (c > 8) throw new Error('FEN 列数错误');
          const p = charToPiece(ch);
          this.putPiece(p, sqOf(r, c));
          c++;
        }
      }
      if (c !== 9) throw new Error('FEN 列数错误');
    }

    if (this.kingSq[RED] < 0 || this.kingSq[BLACK] < 0) {
      throw new Error('FEN 缺少将帅');
    }

    this.turn = parts[1] === 'b' ? BLACK : RED;
    if (this.turn === BLACK) {
      this.keyLo = (this.keyLo ^ ZOBRIST_SIDE_LO) >>> 0;
      this.keyHi = (this.keyHi ^ ZOBRIST_SIDE_HI) >>> 0;
    }
    this.halfmove = Number(parts[4] ?? 0) || 0;
    this.fullmove = Number(parts[5] ?? 1) || 1;
    this.currentInCheck = this.inCheck(this.turn);

    this.histKeyLo[0] = this.keyLo;
    this.histKeyHi[0] = this.keyHi;
    this.histMove[0] = NO_MOVE;
    this.histMovedPiece[0] = 0;
    this.histCaptured[0] = 0;
    this.histHalfmove[0] = this.halfmove;
    this.histPliesFromNull[0] = 0;
    this.histInCheck[0] = this.currentInCheck ? 1 : 0;
    this.histGaveCheck[0] = 0;
  }

  /** 注册 PSQT 后重新计算增量分值 */
  refreshEvalCache(): void {
    let mg = 0;
    let eg = 0;
    let ph = 0;
    for (let c = 0; c < 2; c++) {
      const base = c * PIECE_LIST_CAP;
      const cnt = this.pieceListCount[c];
      for (let i = 0; i < cnt; i++) {
        const s = this.pieceList[base + i];
        const p = this.board[s];
        const idx = p * BOARD_SIZE + s;
        mg += psqtMgTable[idx];
        eg += psqtEgTable[idx];
        ph += PHASE_WEIGHT[p & 7];
      }
    }
    this.mgScore = mg;
    this.egScore = eg;
    this.phase = ph;
  }

  private putPiece(p: number, s: number): void {
    const c = pieceColor(p);
    const t = pieceType(p);
    const base = c * PIECE_LIST_CAP;
    const cnt = this.pieceListCount[c];
    this.board[s] = p;
    this.pieceCounts[c * PIECE_TYPE_NB + t]++;
    if (cnt < PIECE_LIST_CAP) {
      this.pieceList[base + cnt] = s;
      this.pieceIndex[s] = cnt;
      this.pieceListCount[c] = cnt + 1;
    } else {
      // 容错：异常摆子超出 16 子时仍保证棋盘可运行
      this.pieceIndex[s] = -1;
    }
    if (t === KING) this.kingSq[c] = s;
    const idx = p * BOARD_SIZE + s;
    this.keyLo = (this.keyLo ^ ZOBRIST_PSQ_LO[idx]) >>> 0;
    this.keyHi = (this.keyHi ^ ZOBRIST_PSQ_HI[idx]) >>> 0;
    this.pawnKeyLo = (this.pawnKeyLo ^ ZOBRIST_PAWN_LO[idx]) >>> 0;
    this.pawnKeyHi = (this.pawnKeyHi ^ ZOBRIST_PAWN_HI[idx]) >>> 0;
    this.mgScore += psqtMgTable[idx];
    this.egScore += psqtEgTable[idx];
    this.phase += PHASE_WEIGHT[t];
  }

  private removePiece(s: number): void {
    const p = this.board[s];
    const c = pieceColor(p);
    const t = pieceType(p);
    this.board[s] = 0;
    this.pieceCounts[c * PIECE_TYPE_NB + t]--;
    const listIdx = this.pieceIndex[s];
    if (listIdx >= 0) {
      const base = c * PIECE_LIST_CAP;
      const lastPos = this.pieceListCount[c] - 1;
      const lastSq = this.pieceList[base + lastPos];
      this.pieceList[base + listIdx] = lastSq;
      this.pieceIndex[lastSq] = listIdx;
      this.pieceList[base + lastPos] = -1;
      this.pieceListCount[c] = lastPos;
      this.pieceIndex[s] = -1;
    }
    const idx = p * BOARD_SIZE + s;
    this.keyLo = (this.keyLo ^ ZOBRIST_PSQ_LO[idx]) >>> 0;
    this.keyHi = (this.keyHi ^ ZOBRIST_PSQ_HI[idx]) >>> 0;
    this.pawnKeyLo = (this.pawnKeyLo ^ ZOBRIST_PAWN_LO[idx]) >>> 0;
    this.pawnKeyHi = (this.pawnKeyHi ^ ZOBRIST_PAWN_HI[idx]) >>> 0;
    this.mgScore -= psqtMgTable[idx];
    this.egScore -= psqtEgTable[idx];
    this.phase -= PHASE_WEIGHT[t];
  }

  private movePieceInline(from: number, to: number, p: number): void {
    const c = pieceColor(p);
    this.board[from] = 0;
    this.board[to] = p;
    const listIdx = this.pieceIndex[from];
    if (listIdx >= 0) {
      this.pieceList[c * PIECE_LIST_CAP + listIdx] = to;
      this.pieceIndex[to] = listIdx;
      this.pieceIndex[from] = -1;
    }
    if ((p & 7) === KING) this.kingSq[c] = to;
    const fi = p * BOARD_SIZE + from;
    const ti = p * BOARD_SIZE + to;
    this.keyLo = (this.keyLo ^ ZOBRIST_PSQ_LO[fi] ^ ZOBRIST_PSQ_LO[ti]) >>> 0;
    this.keyHi = (this.keyHi ^ ZOBRIST_PSQ_HI[fi] ^ ZOBRIST_PSQ_HI[ti]) >>> 0;
    this.pawnKeyLo = (this.pawnKeyLo ^ ZOBRIST_PAWN_LO[fi] ^ ZOBRIST_PAWN_LO[ti]) >>> 0;
    this.pawnKeyHi = (this.pawnKeyHi ^ ZOBRIST_PAWN_HI[fi] ^ ZOBRIST_PAWN_HI[ti]) >>> 0;
    this.mgScore += psqtMgTable[ti] - psqtMgTable[fi];
    this.egScore += psqtEgTable[ti] - psqtEgTable[fi];
  }

  toFen(): string {
    const rows: string[] = [];
    for (let r = 0; r < 10; r++) {
      let s = '';
      let empty = 0;
      for (let c = 0; c < 9; c++) {
        const p = this.board[sqOf(r, c)];
        if (p === 0) empty++;
        else {
          if (empty > 0) {
            s += empty;
            empty = 0;
          }
          s += pieceToChar(p);
        }
      }
      if (empty > 0) s += empty;
      rows.push(s);
    }
    return `${rows.join('/')} ${this.turn === RED ? 'w' : 'b'} - - ${this.halfmove} ${this.fullmove}`;
  }

  inCheck(color: Color = this.turn): boolean {
    const k = this.kingSq[color];
    if (k < 0) return true;
    return isSquareAttackedForKing(this.board, k, opposite(color));
  }

  /**
   * 尝试执行伪合法着法；若走完后己方处于被将军/照面状态，则自动回滚并返回 false。
   * 返回 true 时历史栈已推进，调用者必须配对调用 unmakeMove()。
   */
  makeMove(move: number): boolean {
    const from = moveFrom(move);
    const to = moveTo(move);
    const moved = this.board[from];
    const captured = this.board[to];
    const us = this.turn;
    const them = opposite(us);
    const hp = this.historyPly;

    this.histMove[hp + 1] = move;
    this.histMovedPiece[hp + 1] = moved;
    this.histCaptured[hp + 1] = captured;
    this.histHalfmove[hp + 1] = this.halfmove;
    this.histPliesFromNull[hp + 1] = this.pliesFromNull;
    this.histMg[hp + 1] = this.mgScore;
    this.histEg[hp + 1] = this.egScore;
    this.histPhase[hp + 1] = this.phase;
    this.histPawnLo[hp + 1] = this.pawnKeyLo;
    this.histPawnHi[hp + 1] = this.pawnKeyHi;

    if (captured !== 0) this.removePiece(to);
    this.movePieceInline(from, to, moved);

    // 校验己方是否被将或将帅照面
    const myKing = this.kingSq[us];
    if (myKing < 0 || isSquareAttackedForKing(this.board, myKing, them)) {
      // 立即撤销恢复，不推进 historyPly
      this.movePieceInline(to, from, moved);
      if (captured !== 0) this.putPiece(captured, to);
      this.mgScore = this.histMg[hp + 1];
      this.egScore = this.histEg[hp + 1];
      this.phase = this.histPhase[hp + 1];
      this.pawnKeyLo = this.histPawnLo[hp + 1];
      this.pawnKeyHi = this.histPawnHi[hp + 1];
      return false;
    }

    this.turn = them;
    this.keyLo = (this.keyLo ^ ZOBRIST_SIDE_LO) >>> 0;
    this.keyHi = (this.keyHi ^ ZOBRIST_SIDE_HI) >>> 0;
    this.halfmove = captured !== 0 ? 0 : this.halfmove + 1;
    this.pliesFromNull++;
    if (us === BLACK) this.fullmove++;

    const np = hp + 1;
    this.historyPly = np;
    this.histKeyLo[np] = this.keyLo;
    this.histKeyHi[np] = this.keyHi;
    const oppInCheck = isSquareAttackedForKing(this.board, this.kingSq[them], us);
    this.currentInCheck = oppInCheck;
    this.histInCheck[np] = oppInCheck ? 1 : 0;
    // histGaveCheck[np] 记录第 np 步（由 us 走出）是否给对方造成将军
    this.histGaveCheck[np] = oppInCheck ? 1 : 0;
    return true;
  }

  unmakeMove(): void {
    const hp = this.historyPly;
    const move = this.histMove[hp];
    const from = moveFrom(move);
    const to = moveTo(move);
    const moved = this.histMovedPiece[hp];
    const captured = this.histCaptured[hp];

    this.turn = opposite(this.turn);
    if (this.turn === BLACK) this.fullmove--;
    this.keyLo = (this.keyLo ^ ZOBRIST_SIDE_LO) >>> 0;
    this.keyHi = (this.keyHi ^ ZOBRIST_SIDE_HI) >>> 0;

    this.movePieceInline(to, from, moved);
    if (captured !== 0) this.putPiece(captured, to);

    this.halfmove = this.histHalfmove[hp];
    this.pliesFromNull = this.histPliesFromNull[hp];
    this.mgScore = this.histMg[hp];
    this.egScore = this.histEg[hp];
    this.phase = this.histPhase[hp];
    this.pawnKeyLo = this.histPawnLo[hp];
    this.pawnKeyHi = this.histPawnHi[hp];
    this.historyPly = hp - 1;
    this.currentInCheck = this.histInCheck[hp - 1] !== 0;
  }

  /** 执行空着（Null Move），仅在非被将状态下调用 */
  makeNullMove(): void {
    const np = this.historyPly + 1;
    this.histMove[np] = NO_MOVE;
    this.histMovedPiece[np] = 0;
    this.histCaptured[np] = 0;
    this.histHalfmove[np] = this.halfmove;
    this.histPliesFromNull[np] = this.pliesFromNull;
    this.histGaveCheck[np] = 0;
    this.histInCheck[np] = 0;
    this.turn = opposite(this.turn);
    this.keyLo = (this.keyLo ^ ZOBRIST_SIDE_LO) >>> 0;
    this.keyHi = (this.keyHi ^ ZOBRIST_SIDE_HI) >>> 0;
    this.histKeyLo[np] = this.keyLo;
    this.histKeyHi[np] = this.keyHi;
    this.halfmove++;
    this.pliesFromNull = 0;
    this.currentInCheck = false;
    this.historyPly = np;
  }

  unmakeNullMove(): void {
    const hp = this.historyPly;
    this.turn = opposite(this.turn);
    this.keyLo = (this.keyLo ^ ZOBRIST_SIDE_LO) >>> 0;
    this.keyHi = (this.keyHi ^ ZOBRIST_SIDE_HI) >>> 0;
    this.halfmove = this.histHalfmove[hp];
    this.pliesFromNull = this.histPliesFromNull[hp];
    this.historyPly = hp - 1;
    this.currentInCheck = this.histInCheck[hp - 1] !== 0;
  }

  /** 上一步（距今 1 ply 或 2 ply）的着法与棋子，用于 ContinuationHistory / CounterMove */
  lastMove(back: number = 1): number {
    const idx = this.historyPly - (back - 1);
    return idx > 0 ? this.histMove[idx] : NO_MOVE;
  }

  lastMovedPiece(back: number = 1): number {
    const idx = this.historyPly - (back - 1);
    return idx > 0 ? this.histMovedPiece[idx] : 0;
  }

  lastCaptured(back: number = 1): number {
    const idx = this.historyPly - (back - 1);
    return idx > 0 ? this.histCaptured[idx] : 0;
  }

  /** 己方是否拥有可做进攻/等待的强子（车、马、炮），用于防止 Null Move 陷入 zugzwang */
  hasAttackers(color: Color = this.turn): boolean {
    const base = color * PIECE_TYPE_NB;
    return (
      this.pieceCounts[base + ROOK] > 0 ||
      this.pieceCounts[base + KNIGHT] > 0 ||
      this.pieceCounts[base + CANNON] > 0
    );
  }

  /** 双方是否都没有能过河进攻的子力 */
  insufficientMaterial(): boolean {
    for (let c = 0; c < 2; c++) {
      const base = c * PIECE_TYPE_NB;
      if (
        this.pieceCounts[base + ROOK] > 0 ||
        this.pieceCounts[base + KNIGHT] > 0 ||
        this.pieceCounts[base + CANNON] > 0 ||
        this.pieceCounts[base + PAWN] > 0
      ) {
        return false;
      }
    }
    return true;
  }

  /**
   * 重复局面与长将判负检测（相对于当前走子方 this.turn 视角）。
   * 返回：REP_NONE / REP_DRAW / REP_WIN / REP_LOSS
   */
  repetitionStatus(searchPly: number): number {
    const end = Math.min(this.halfmove, this.pliesFromNull);
    if (end < 4) return REP_NONE;

    const hp = this.historyPly;
    const lo = this.keyLo;
    const hi = this.keyHi;
    const limit = Math.max(0, hp - end);
    let ourPerp = true;
    let theirPerp = true;

    // 每次向前跳 2 个半回合（同一走子方）
    for (let i = hp - 2; i >= limit; i -= 2) {
      // 检查区间内是否出现将军中断
      // i+1 这一步由当前走子方走出（刚从 hp 回看：hp 这步由对方走出，hp-1 这步由我方走出）
      if (this.histGaveCheck[i + 2] === 0) theirPerp = false;
      if (this.histGaveCheck[i + 1] === 0) ourPerp = false;

      if (this.histKeyLo[i] === lo && this.histKeyHi[i] === hi) {
        // 如果是在搜索树内部发生的首次重复，或者是对局历史上的第 3 次（含当前）
        if (i >= hp - searchPly) {
          if (ourPerp && !theirPerp) return REP_LOSS;
          if (theirPerp && !ourPerp) return REP_WIN;
          return REP_DRAW;
        }
        // 在搜索开始前历史中出现过一次，再向前寻找是否有更早出现构成三次
        if (ourPerp && !theirPerp) return REP_LOSS;
        if (theirPerp && !ourPerp) return REP_WIN;
        return REP_DRAW;
      }
    }
    return REP_NONE;
  }

  /** 判断着法 key (from | to<<7) 在当前局面是否伪合法（用于检验 TT move / Killer） */
  isPseudoLegal(move: number): boolean {
    if (move === NO_MOVE) return false;
    const from = moveFrom(move);
    const to = moveTo(move);
    if (from === to || from >= BOARD_SIZE || to >= BOARD_SIZE) return false;

    const p = this.board[from];
    if (p === 0 || pieceColor(p) !== this.turn) return false;

    const target = this.board[to];
    if (target !== 0 && pieceColor(target) === this.turn) return false;

    const t = pieceType(p);
    const fr = ROW[from];
    const fc = COL[from];
    const tr = ROW[to];
    const tc = COL[to];
    const dr = tr - fr;
    const dc = tc - fc;

    switch (t) {
      case KING: {
        if (!IN_PALACE[this.turn * BOARD_SIZE + to]) return false;
        const ks = KING_MOVES.start[from];
        const ke = KING_MOVES.start[from + 1];
        for (let i = ks; i < ke; i++) if (KING_MOVES.sq[i] === to) return true;
        return false;
      }
      case ADVISOR: {
        if (!IN_PALACE[this.turn * BOARD_SIZE + to]) return false;
        const as = ADVISOR_MOVES.start[from];
        const ae = ADVISOR_MOVES.start[from + 1];
        for (let i = as; i < ae; i++) if (ADVISOR_MOVES.sq[i] === to) return true;
        return false;
      }
      case BISHOP: {
        if (!OWN_SIDE[this.turn * BOARD_SIZE + to]) return false;
        const bs = BISHOP_MOVES.start[from];
        const be = BISHOP_MOVES.start[from + 1];
        for (let i = bs; i < be; i++) {
          if (BISHOP_MOVES.fromOrTo[i] === to) return this.board[BISHOP_MOVES.block[i]] === 0;
        }
        return false;
      }
      case KNIGHT: {
        const ns = KNIGHT_MOVES.start[from];
        const ne = KNIGHT_MOVES.start[from + 1];
        for (let i = ns; i < ne; i++) {
          if (KNIGHT_MOVES.fromOrTo[i] === to) return this.board[KNIGHT_MOVES.block[i]] === 0;
        }
        return false;
      }
      case ROOK: {
        if (dr !== 0 && dc !== 0) return false;
        const step = dr === 0 ? (dc > 0 ? 1 : -1) : dr > 0 ? 9 : -9;
        for (let s = from + step; s !== to; s += step) {
          if (this.board[s] !== 0) return false;
        }
        return true;
      }
      case CANNON: {
        if (dr !== 0 && dc !== 0) return false;
        const step = dr === 0 ? (dc > 0 ? 1 : -1) : dr > 0 ? 9 : -9;
        let screens = 0;
        for (let s = from + step; s !== to; s += step) {
          if (this.board[s] !== 0) screens++;
        }
        return target === 0 ? screens === 0 : screens === 1;
      }
      case PAWN: {
        const pTbl = PAWN_MOVES[this.turn];
        const ps = pTbl.start[from];
        const pe = pTbl.start[from + 1];
        for (let i = ps; i < pe; i++) if (pTbl.sq[i] === to) return true;
        return false;
      }
    }
    return false;
  }

  /** 判断着法走完后是否会造成己方或对方被将（仅用于评估/辅助） */
  givesCheck(move: number): boolean {
    if (!this.makeMove(move)) return false;
    const chk = this.currentInCheck;
    this.unmakeMove();
    return chk;
  }

  /** 完整合法性测试（供 perft / UCI move 匹配使用） */
  isLegal(move: number): boolean {
    if (!this.isPseudoLegal(move)) return false;
    if (!this.makeMove(move)) return false;
    this.unmakeMove();
    return true;
  }

  /** 将无 captured 位的 uci move key 补全为带 captured 的完整着法 */
  completeMove(key: number): number {
    const from = moveFrom(key);
    const to = moveTo(key);
    if (from >= BOARD_SIZE || to >= BOARD_SIZE) return NO_MOVE;
    const cap = this.board[to];
    return from | (to << 7) | (cap << 14);
  }

  /** 快速计算当前局面某个颜色的子力总数 */
  totalPieces(): number {
    return this.pieceListCount[RED] + this.pieceListCount[BLACK];
  }

  /** 供评估器快速查询是否过河 */
  static isCrossedRiver(color: Color, sq: number): boolean {
    return CROSSED_RIVER[color * BOARD_SIZE + sq] !== 0;
  }
}

// ============================================================================
// 5. 零分配分层着法生成器与 Perft (movegen.ts)
// ============================================================================

// 零分配分层着法生成器（参考 Pikafish movegen 设计）。
// 外部传入预分配的 Int32Array 缓冲与起始偏移，返回写入后的结束偏移。

export const GEN_ALL = 0;
export const GEN_CAPTURES = 1;
export const GEN_QUIETS = 2;

/**
 * 生成伪合法着法写入 moves[offset..end]，返回 end。
 * mode:
 *   GEN_ALL      生成全部伪合法着法
 *   GEN_CAPTURES 仅生成吃子着法（用于 QSearch 与 MovePicker 吃子阶段）
 *   GEN_QUIETS   仅生成非吃子着法
 */
export function generateMoves(
  pos: Position,
  moves: Int32Array,
  offset: number,
  mode: number = GEN_ALL,
): number {
  const us: Color = pos.turn;
  const board = pos.board;
  const base = us * PIECE_LIST_CAP;
  const count = pos.pieceListCount[us];
  const wantCap = mode !== GEN_QUIETS;
  const wantQuiet = mode !== GEN_CAPTURES;
  let n = offset;

  for (let i = 0; i < count; i++) {
    const from = pos.pieceList[base + i];
    const p = board[from];
    if (p === 0) continue;
    const t = pieceType(p);

    switch (t) {
      case ROOK: {
        // 上
        let dist = DIST_UP[from];
        let to = from;
        for (let k = 0; k < dist; k++) {
          to -= 9;
          const cap = board[to];
          if (cap === 0) {
            if (wantQuiet) moves[n++] = encodeMove(from, to, 0);
          } else {
            if (wantCap && pieceColor(cap) !== us) moves[n++] = encodeMove(from, to, cap);
            break;
          }
        }
        // 下
        dist = DIST_DOWN[from];
        to = from;
        for (let k = 0; k < dist; k++) {
          to += 9;
          const cap = board[to];
          if (cap === 0) {
            if (wantQuiet) moves[n++] = encodeMove(from, to, 0);
          } else {
            if (wantCap && pieceColor(cap) !== us) moves[n++] = encodeMove(from, to, cap);
            break;
          }
        }
        // 左
        dist = DIST_LEFT[from];
        to = from;
        for (let k = 0; k < dist; k++) {
          to -= 1;
          const cap = board[to];
          if (cap === 0) {
            if (wantQuiet) moves[n++] = encodeMove(from, to, 0);
          } else {
            if (wantCap && pieceColor(cap) !== us) moves[n++] = encodeMove(from, to, cap);
            break;
          }
        }
        // 右
        dist = DIST_RIGHT[from];
        to = from;
        for (let k = 0; k < dist; k++) {
          to += 1;
          const cap = board[to];
          if (cap === 0) {
            if (wantQuiet) moves[n++] = encodeMove(from, to, 0);
          } else {
            if (wantCap && pieceColor(cap) !== us) moves[n++] = encodeMove(from, to, cap);
            break;
          }
        }
        break;
      }

      case CANNON: {
        // 上
        let dist = DIST_UP[from];
        let to = from;
        let jumped = false;
        for (let k = 0; k < dist; k++) {
          to -= 9;
          const cap = board[to];
          if (!jumped) {
            if (cap === 0) {
              if (wantQuiet) moves[n++] = encodeMove(from, to, 0);
            } else {
              jumped = true;
            }
          } else if (cap !== 0) {
            if (wantCap && pieceColor(cap) !== us) moves[n++] = encodeMove(from, to, cap);
            break;
          }
        }
        // 下
        dist = DIST_DOWN[from];
        to = from;
        jumped = false;
        for (let k = 0; k < dist; k++) {
          to += 9;
          const cap = board[to];
          if (!jumped) {
            if (cap === 0) {
              if (wantQuiet) moves[n++] = encodeMove(from, to, 0);
            } else {
              jumped = true;
            }
          } else if (cap !== 0) {
            if (wantCap && pieceColor(cap) !== us) moves[n++] = encodeMove(from, to, cap);
            break;
          }
        }
        // 左
        dist = DIST_LEFT[from];
        to = from;
        jumped = false;
        for (let k = 0; k < dist; k++) {
          to -= 1;
          const cap = board[to];
          if (!jumped) {
            if (cap === 0) {
              if (wantQuiet) moves[n++] = encodeMove(from, to, 0);
            } else {
              jumped = true;
            }
          } else if (cap !== 0) {
            if (wantCap && pieceColor(cap) !== us) moves[n++] = encodeMove(from, to, cap);
            break;
          }
        }
        // 右
        dist = DIST_RIGHT[from];
        to = from;
        jumped = false;
        for (let k = 0; k < dist; k++) {
          to += 1;
          const cap = board[to];
          if (!jumped) {
            if (cap === 0) {
              if (wantQuiet) moves[n++] = encodeMove(from, to, 0);
            } else {
              jumped = true;
            }
          } else if (cap !== 0) {
            if (wantCap && pieceColor(cap) !== us) moves[n++] = encodeMove(from, to, cap);
            break;
          }
        }
        break;
      }

      case KNIGHT: {
        const s = KNIGHT_MOVES.start[from];
        const e = KNIGHT_MOVES.start[from + 1];
        for (let k = s; k < e; k++) {
          if (board[KNIGHT_MOVES.block[k]] !== 0) continue;
          const to = KNIGHT_MOVES.fromOrTo[k];
          const cap = board[to];
          if (cap === 0) {
            if (wantQuiet) moves[n++] = encodeMove(from, to, 0);
          } else if (wantCap && pieceColor(cap) !== us) {
            moves[n++] = encodeMove(from, to, cap);
          }
        }
        break;
      }

      case PAWN: {
        const pTbl = PAWN_MOVES[us];
        const s = pTbl.start[from];
        const e = pTbl.start[from + 1];
        for (let k = s; k < e; k++) {
          const to = pTbl.sq[k];
          const cap = board[to];
          if (cap === 0) {
            if (wantQuiet) moves[n++] = encodeMove(from, to, 0);
          } else if (wantCap && pieceColor(cap) !== us) {
            moves[n++] = encodeMove(from, to, cap);
          }
        }
        break;
      }

      case BISHOP: {
        const s = BISHOP_MOVES.start[from];
        const e = BISHOP_MOVES.start[from + 1];
        for (let k = s; k < e; k++) {
          if (board[BISHOP_MOVES.block[k]] !== 0) continue;
          const to = BISHOP_MOVES.fromOrTo[k];
          const cap = board[to];
          if (cap === 0) {
            if (wantQuiet) moves[n++] = encodeMove(from, to, 0);
          } else if (wantCap && pieceColor(cap) !== us) {
            moves[n++] = encodeMove(from, to, cap);
          }
        }
        break;
      }

      case ADVISOR: {
        const s = ADVISOR_MOVES.start[from];
        const e = ADVISOR_MOVES.start[from + 1];
        for (let k = s; k < e; k++) {
          const to = ADVISOR_MOVES.sq[k];
          const cap = board[to];
          if (cap === 0) {
            if (wantQuiet) moves[n++] = encodeMove(from, to, 0);
          } else if (wantCap && pieceColor(cap) !== us) {
            moves[n++] = encodeMove(from, to, cap);
          }
        }
        break;
      }

      case KING: {
        const s = KING_MOVES.start[from];
        const e = KING_MOVES.start[from + 1];
        for (let k = s; k < e; k++) {
          const to = KING_MOVES.sq[k];
          const cap = board[to];
          if (cap === 0) {
            if (wantQuiet) moves[n++] = encodeMove(from, to, 0);
          } else if (wantCap && pieceColor(cap) !== us) {
            moves[n++] = encodeMove(from, to, cap);
          }
        }
        break;
      }
    }
  }

  return n;
}

const _perftBuf = new Int32Array(2048);

/** 精确 Perft（用于规则与走法生成验证） */
export function perft(pos: Position, depth: number, bufOffset: number = 0): number {
  if (depth === 0) return 1;
  const end = generateMoves(pos, _perftBuf, bufOffset, GEN_ALL);
  if (depth === 1) {
    let nodes = 0;
    for (let i = bufOffset; i < end; i++) {
      if (pos.makeMove(_perftBuf[i])) {
        nodes++;
        pos.unmakeMove();
      }
    }
    return nodes;
  }
  let nodes = 0;
  for (let i = bufOffset; i < end; i++) {
    if (pos.makeMove(_perftBuf[i])) {
      nodes += perft(pos, depth - 1, end);
      pos.unmakeMove();
    }
  }
  return nodes;
}

// ============================================================================
// 6. 静态交换评估（SEE） (see.ts)
// ============================================================================

// 静态交换评估（SEE - Static Exchange Evaluation）。
// 在中国象棋中，挪走棋子会动态改变炮架、蹩马腿与车射线（X-ray），
// 因此直接记录移除的格子并在结束后原地还原，保证精确且零堆分配。

/** SEE 子力交换基准值 */
export const SEE_VALUES = new Int16Array([0, 20000, 185, 185, 425, 960, 455, 125]);

// 复用栈缓冲，避免热路径分配
const MAX_SEE_DEPTH = 24;
const gainBuf = new Int32Array(MAX_SEE_DEPTH);
const savedSq = new Int8Array(MAX_SEE_DEPTH);
const savedPiece = new Int8Array(MAX_SEE_DEPTH);

/** 找出 by 方攻击 target 格的最小价值棋子所在格；无则返回 -1 */
function findLeastValuableAttacker(board: Int8Array, target: number, by: Color): number {
  let bestSq = -1;
  let bestVal = 30000;

  // 1. 兵（价值最低，找到即可立即返回）
  const byPawn = makePiece(by, PAWN);
  const pTbl = PAWN_ATTACKERS[by];
  for (let i = pTbl.start[target], e = pTbl.start[target + 1]; i < e; i++) {
    const s = pTbl.sq[i];
    if (board[s] === byPawn) return s;
  }

  // 2. 士
  if (IN_PALACE[by * BOARD_SIZE + target]) {
    const byAdvisor = makePiece(by, ADVISOR);
    for (let i = ADVISOR_MOVES.start[target], e = ADVISOR_MOVES.start[target + 1]; i < e; i++) {
      const s = ADVISOR_MOVES.sq[i];
      if (board[s] === byAdvisor) {
        bestSq = s;
        bestVal = SEE_VALUES[ADVISOR];
        break;
      }
    }
  }

  // 3. 象
  if (bestVal > SEE_VALUES[BISHOP] && OWN_SIDE[by * BOARD_SIZE + target]) {
    const byBishop = makePiece(by, BISHOP);
    for (let i = BISHOP_ATTACKERS.start[target], e = BISHOP_ATTACKERS.start[target + 1]; i < e; i++) {
      const s = BISHOP_ATTACKERS.fromOrTo[i];
      if (board[s] === byBishop && board[BISHOP_ATTACKERS.block[i]] === 0) {
        bestSq = s;
        bestVal = SEE_VALUES[BISHOP];
        break;
      }
    }
  }

  // 4. 马
  if (bestVal > SEE_VALUES[KNIGHT]) {
    const byKnight = makePiece(by, KNIGHT);
    for (let i = KNIGHT_ATTACKERS.start[target], e = KNIGHT_ATTACKERS.start[target + 1]; i < e; i++) {
      const s = KNIGHT_ATTACKERS.fromOrTo[i];
      if (board[s] === byKnight && board[KNIGHT_ATTACKERS.block[i]] === 0) {
        bestSq = s;
        bestVal = SEE_VALUES[KNIGHT];
        break;
      }
    }
  }

  // 5. 正交扫描：车、炮、将帅照面（内联展开，消除闭包分配）
  const byRook = makePiece(by, ROOK);
  const byCannon = makePiece(by, CANNON);
  const byKing = makePiece(by, KING);

  if (bestVal > SEE_VALUES[CANNON]) {
    let s = target;
    let screen = false;
    for (let k = DIST_UP[target]; k > 0; k--) {
      s -= 9;
      const p = board[s];
      if (p !== 0) {
        if (!screen) {
          if (p === byRook && bestVal > SEE_VALUES[ROOK]) { bestSq = s; bestVal = SEE_VALUES[ROOK]; }
          screen = true;
        } else {
          if (p === byCannon && bestVal > SEE_VALUES[CANNON]) { bestSq = s; bestVal = SEE_VALUES[CANNON]; }
          break;
        }
      }
    }
    s = target;
    screen = false;
    for (let k = DIST_DOWN[target]; k > 0; k--) {
      s += 9;
      const p = board[s];
      if (p !== 0) {
        if (!screen) {
          if (p === byRook && bestVal > SEE_VALUES[ROOK]) { bestSq = s; bestVal = SEE_VALUES[ROOK]; }
          screen = true;
        } else {
          if (p === byCannon && bestVal > SEE_VALUES[CANNON]) { bestSq = s; bestVal = SEE_VALUES[CANNON]; }
          break;
        }
      }
    }
    s = target;
    screen = false;
    for (let k = DIST_LEFT[target]; k > 0; k--) {
      s -= 1;
      const p = board[s];
      if (p !== 0) {
        if (!screen) {
          if (p === byRook && bestVal > SEE_VALUES[ROOK]) { bestSq = s; bestVal = SEE_VALUES[ROOK]; }
          screen = true;
        } else {
          if (p === byCannon && bestVal > SEE_VALUES[CANNON]) { bestSq = s; bestVal = SEE_VALUES[CANNON]; }
          break;
        }
      }
    }
    s = target;
    screen = false;
    for (let k = DIST_RIGHT[target]; k > 0; k--) {
      s += 1;
      const p = board[s];
      if (p !== 0) {
        if (!screen) {
          if (p === byRook && bestVal > SEE_VALUES[ROOK]) { bestSq = s; bestVal = SEE_VALUES[ROOK]; }
          screen = true;
        } else {
          if (p === byCannon && bestVal > SEE_VALUES[CANNON]) { bestSq = s; bestVal = SEE_VALUES[CANNON]; }
          break;
        }
      }
    }
  }

  // 6. 将帅近身
  if (bestSq === -1 && IN_PALACE[by * BOARD_SIZE + target]) {
    for (let i = KING_MOVES.start[target], e = KING_MOVES.start[target + 1]; i < e; i++) {
      const s = KING_MOVES.sq[i];
      if (board[s] === byKing) return s;
    }
  }

  return bestSq;
}

/** 计算走法 move 后的静态交换净得分（相对走子方视角） */
export function see(pos: Position, move: number): number {
  const from = moveFrom(move);
  const to = moveTo(move);
  const board = pos.board;
  const attacker = board[from];
  if (attacker === 0) return 0;

  let cap = moveCaptured(move);
  if (cap === 0) cap = board[to];

  let d = 0;
  gainBuf[0] = cap !== 0 ? SEE_VALUES[pieceType(cap)] : 0;

  // 若能直接吃掉对方将帅，直接返回高分
  if (cap !== 0 && pieceType(cap) === KING) return SEE_VALUES[KING];

  const origTo = board[to];
  let savedCount = 0;

  // 临时执行第一手
  savedSq[savedCount] = from;
  savedPiece[savedCount] = attacker;
  savedCount++;
  board[from] = 0;
  board[to] = attacker;

  let onSquareVal = SEE_VALUES[pieceType(attacker)];
  let side: Color = opposite(pieceColor(attacker));

  while (d + 1 < MAX_SEE_DEPTH) {
    const atkSq = findLeastValuableAttacker(board, to, side);
    if (atkSq < 0) break;

    d++;
    gainBuf[d] = onSquareVal - gainBuf[d - 1];

    // 早停：即使对方全赢也已不如不走
    if (Math.max(-gainBuf[d - 1], gainBuf[d]) < 0) break;

    const atkPiece = board[atkSq];
    savedSq[savedCount] = atkSq;
    savedPiece[savedCount] = atkPiece;
    savedCount++;

    board[atkSq] = 0;
    board[to] = atkPiece;
    onSquareVal = SEE_VALUES[pieceType(atkPiece)];
    side = opposite(side);

    // 若将帅参与吃子，下一手不能被对方再反吃（仅用于简单估算停止）
    if (pieceType(atkPiece) === KING) break;
  }

  // 原地还原棋盘
  for (let i = savedCount - 1; i >= 0; i--) {
    board[savedSq[i]] = savedPiece[i];
  }
  board[to] = origTo;

  // 从后向前 minimax 折叠
  while (--d >= 0) {
    gainBuf[d] = -Math.max(-gainBuf[d], gainBuf[d + 1]);
  }
  return gainBuf[0];
}

/** 快速阈值判定：SEE(move) >= threshold */
export function seeGe(pos: Position, move: number, threshold: number = 0): boolean {
  const cap = moveCaptured(move) || pos.board[moveTo(move)];
  const gain = cap !== 0 ? SEE_VALUES[pieceType(cap)] : 0;
  if (gain < threshold) return false;
  const attacker = pos.board[moveFrom(move)];
  if (attacker !== 0 && gain - SEE_VALUES[pieceType(attacker)] >= threshold) return true;
  return see(pos, move) >= threshold;
}

// ============================================================================
// 7. 双阶段静态评估（PSQT + 象棋专项棋理 + 攻击图威胁） (eval.ts)
// ============================================================================

// 双阶段精细静态评估（Tapered Eval：中残局分离 PSQT + 中国象棋专项棋理 + 评估哈希缓存）。
// 所有分值均为原创手工调优经验值（红方视角累加，返回当前走子方视角）。

// ---- 基础子力价值（中局 / 残局） ----
export const MG_PIECE_VAL = new Int16Array([0, 0, 195, 195, 415, 940, 455, 70]);
export const EG_PIECE_VAL = new Int16Array([0, 0, 200, 200, 465, 1000, 410, 130]);

// ---- 位置价值表 PSQT（红方视角：row 0 黑底，row 9 红底；90 格） ----
const PSQT_KING_MG = [
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, -24, -18, -24, 0, 0, 0,
  0, 0, 0, -10, -2, -10, 0, 0, 0,
  0, 0, 0, 4, 14, 4, 0, 0, 0,
];

const PSQT_KING_EG = [
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, -8, -4, -8, 0, 0, 0,
  0, 0, 0, 0, 8, 0, 0, 0, 0,
  0, 0, 0, 6, 12, 6, 0, 0, 0,
];

const PSQT_ADVISOR = [
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, -4, 0, -4, 0, 0, 0,
  0, 0, 0, 0, 18, 0, 0, 0, 0,
  0, 0, 0, 6, 0, 6, 0, 0, 0,
];

const PSQT_BISHOP = [
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 10, 0, 0, 0, 10, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  -4, 0, 0, 0, 20, 0, 0, 0, -4,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 4, 0, 0, 0, 4, 0, 0,
];

const PSQT_ROOK_MG = [
  12, 16, 10, 28, 20, 28, 10, 16, 12,
  18, 24, 20, 38, 30, 38, 20, 24, 18,
  10, 16, 12, 28, 20, 28, 12, 16, 10,
  10, 18, 14, 30, 22, 30, 14, 18, 10,
  8, 18, 14, 28, 22, 28, 14, 18, 8,
  8, 18, 14, 26, 18, 26, 14, 18, 8,
  4, 14, 10, 22, 14, 22, 10, 14, 4,
  -2, 10, 6, 18, 10, 18, 6, 10, -2,
  -6, 8, 4, 18, 10, 18, 4, 8, -6,
  -24, 10, 2, 22, 6, 22, 2, 10, -24,
];

const PSQT_ROOK_EG = [
  18, 20, 18, 30, 24, 30, 18, 20, 18,
  22, 26, 24, 36, 30, 36, 24, 26, 22,
  14, 18, 18, 28, 24, 28, 18, 18, 14,
  14, 18, 18, 28, 24, 28, 18, 18, 14,
  10, 14, 14, 24, 20, 24, 14, 14, 10,
  6, 10, 10, 18, 14, 18, 10, 10, 6,
  2, 8, 8, 16, 12, 16, 8, 8, 2,
  0, 6, 6, 12, 10, 12, 6, 6, 0,
  -4, 4, 4, 10, 8, 10, 4, 4, -4,
  -10, 4, 2, 12, 4, 12, 2, 4, -10,
];

const PSQT_KNIGHT_MG = [
  -26, -8, 6, 8, 0, 8, 6, -8, -26,
  -14, 8, 24, 32, 14, 32, 24, 8, -14,
  -12, 14, 38, 42, 22, 42, 38, 14, -12,
  -12, 14, 26, 30, 28, 30, 26, 14, -12,
  -14, 12, 24, 24, 24, 24, 24, 12, -14,
  -16, 10, 18, 18, 20, 18, 18, 10, -16,
  -18, 6, 12, 12, 14, 12, 12, 6, -18,
  -20, 2, 22, 10, 10, 10, 22, 2, -20,
  -22, -4, 0, 8, -4, 8, 0, -4, -22,
  -26, -14, -6, -4, -10, -4, -6, -14, -26,
];

const PSQT_KNIGHT_EG = [
  -18, -8, 2, 4, -4, 4, 2, -8, -18,
  -6, 6, 20, 24, 10, 24, 20, 6, -6,
  -4, 14, 30, 34, 18, 34, 30, 14, -4,
  0, 14, 24, 26, 24, 26, 24, 14, 0,
  -2, 12, 22, 24, 22, 24, 22, 12, -2,
  -6, 8, 16, 18, 16, 18, 16, 8, -6,
  -10, 4, 10, 12, 12, 12, 10, 4, -10,
  -14, 2, 10, 6, 6, 6, 10, 2, -14,
  -18, -6, -2, 4, -4, 4, -2, -6, -18,
  -24, -14, -10, -8, -12, -8, -10, -14, -24,
];

const PSQT_CANNON_MG = [
  2, 4, 8, 16, 24, 16, 8, 4, 2,
  2, 4, 10, 12, 14, 12, 10, 4, 2,
  4, 6, 12, 14, 18, 14, 12, 6, 4,
  4, 4, 8, 10, 22, 10, 8, 4, 4,
  2, 4, 6, 8, 20, 8, 6, 4, 2,
  0, 2, 4, 6, 18, 6, 4, 2, 0,
  -2, 0, 2, 6, 18, 6, 2, 0, -2,
  -2, 6, 4, 8, 26, 8, 4, 6, -2,
  -4, 2, 2, 4, 12, 4, 2, 2, -4,
  -4, 0, 2, 2, 6, 2, 2, 0, -4,
];

const PSQT_CANNON_EG = [
  4, 4, 6, 12, 16, 12, 6, 4, 4,
  2, 2, 6, 8, 10, 8, 6, 2, 2,
  2, 4, 6, 8, 12, 8, 6, 4, 2,
  2, 2, 4, 6, 12, 6, 4, 2, 2,
  0, 2, 4, 4, 10, 4, 4, 2, 0,
  -2, 0, 2, 4, 8, 4, 2, 0, -2,
  -4, -2, 0, 2, 8, 2, 0, -2, -4,
  -4, 0, 0, 2, 10, 2, 0, 0, -4,
  -6, -2, -2, 0, 4, 0, -2, -2, -6,
  -6, -4, -2, 0, 2, 0, -2, -4, -6,
];

const PSQT_PAWN_MG = [
  6, 10, 14, 18, 16, 18, 14, 10, 6,
  20, 38, 62, 84, 92, 84, 62, 38, 20,
  22, 40, 66, 90, 96, 90, 66, 40, 22,
  18, 34, 52, 70, 74, 70, 52, 34, 18,
  14, 26, 38, 48, 52, 48, 38, 26, 14,
  2, 0, 10, 0, 14, 0, 10, 0, 2,
  0, 0, 4, 0, 8, 0, 4, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
];

const PSQT_PAWN_EG = [
  10, 18, 26, 34, 30, 34, 26, 18, 10,
  40, 68, 98, 130, 142, 130, 98, 68, 40,
  44, 72, 106, 140, 152, 140, 106, 72, 44,
  36, 58, 84, 110, 118, 110, 84, 58, 36,
  26, 42, 60, 76, 82, 76, 60, 42, 26,
  4, 0, 14, 0, 18, 0, 14, 0, 4,
  0, 0, 6, 0, 10, 0, 6, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
];

const MG_TABLES = [
  null,
  PSQT_KING_MG,
  PSQT_ADVISOR,
  PSQT_BISHOP,
  PSQT_KNIGHT_MG,
  PSQT_ROOK_MG,
  PSQT_CANNON_MG,
  PSQT_PAWN_MG,
];

const EG_TABLES = [
  null,
  PSQT_KING_EG,
  PSQT_ADVISOR,
  PSQT_BISHOP,
  PSQT_KNIGHT_EG,
  PSQT_ROOK_EG,
  PSQT_CANNON_EG,
  PSQT_PAWN_EG,
];

export const PSQT_MG = new Int16Array(PIECE_NB * BOARD_SIZE);
export const PSQT_EG = new Int16Array(PIECE_NB * BOARD_SIZE);

for (let t = 1; t <= 7; t++) {
  const mgTbl = MG_TABLES[t]!;
  const egTbl = EG_TABLES[t]!;
  const rBase = makePiece(RED, t) * BOARD_SIZE;
  const bBase = makePiece(BLACK, t) * BOARD_SIZE;
  for (let s = 0; s < BOARD_SIZE; s++) {
    const ms = MIRROR_SQ[s];
    // 红方正分，黑方镜像负分
    PSQT_MG[rBase + s] = MG_PIECE_VAL[t] + mgTbl[s];
    PSQT_EG[rBase + s] = EG_PIECE_VAL[t] + egTbl[s];
    PSQT_MG[bBase + s] = -(MG_PIECE_VAL[t] + mgTbl[ms]);
    PSQT_EG[bBase + s] = -(EG_PIECE_VAL[t] + egTbl[ms]);
  }
}

let evalInitialized = false;
export function initEval(): void {
  if (evalInitialized) return;
  registerPsqtTables(PSQT_MG, PSQT_EG);
  evalInitialized = true;
}
initEval();

// ---- 机动性非线性奖励表（参考 Pikafish/Stockfish） ----
const ROOK_MOB_MG = new Int8Array([-28, -18, -10, -4, 0, 4, 8, 12, 16, 20, 24, 27, 30, 33, 35, 37, 39, 40]);
const ROOK_MOB_EG = new Int8Array([-24, -14, -8, -2, 2, 6, 10, 14, 18, 22, 26, 29, 32, 34, 36, 38, 40, 41]);
const KNIGHT_MOB_MG = new Int8Array([-32, -16, -6, 2, 10, 18, 26, 32, 38]);
const KNIGHT_MOB_EG = new Int8Array([-30, -14, -4, 4, 12, 20, 28, 34, 40]);
const CANNON_MOB_MG = new Int8Array([-12, -6, -2, 2, 5, 8, 10, 12, 14, 15, 16, 17, 18, 19, 20, 20, 20, 20]);

// ---- 王安全非线性危险值表（攻击单元 -> 扣分） ----
const SAFETY_TABLE = new Int16Array(64);
for (let i = 0; i < 64; i++) {
  SAFETY_TABLE[i] = Math.min(540, Math.round(i * i * 0.62));
}

// ---- 评估哈希表（65536 直接映射槽位） ----
const EVAL_HASH_SIZE = 1 << 16;
const EVAL_HASH_MASK = EVAL_HASH_SIZE - 1;
const evalHashKeyLo = new Uint32Array(EVAL_HASH_SIZE);
const evalHashKeyHi = new Uint32Array(EVAL_HASH_SIZE);
const evalHashScore = new Int16Array(EVAL_HASH_SIZE);
const evalHashValid = new Uint8Array(EVAL_HASH_SIZE);

export function clearEvalHash(): void {
  evalHashValid.fill(0);
}

/** 计算某个格子是否在 color 方九宫周边进攻区（用于王安全） */
const KING_ZONE_DIST = new Uint8Array(2 * BOARD_SIZE);
for (let c = 0; c < 2; c++) {
  const krCenter = c === RED ? 8 : 1;
  for (let s = 0; s < BOARD_SIZE; s++) {
    const r = ROW[s];
    const col = COL[s];
    const dr = Math.abs(r - krCenter);
    const dc = Math.abs(col - 4);
    if (dr <= 2 && dc <= 2) {
      KING_ZONE_DIST[c * BOARD_SIZE + s] = 2; // 九宫核心区
    } else if (dr <= 3 && dc <= 3) {
      KING_ZONE_DIST[c * BOARD_SIZE + s] = 1; // 九宫外围区
    }
  }
}

// 复用零分配攻击图缓冲：记录每格被 color 攻击次数与最小攻击者价值等级（1=兵,2=士,3=象,4=马,5=炮,6=车,7=将）
const ATK_RANK = new Uint8Array([0, 7, 2, 3, 4, 6, 5, 1]);
const atkCount = new Uint8Array(2 * BOARD_SIZE);
const atkMinRank = new Uint8Array(2 * BOARD_SIZE);

function recordAttack(colorBase: number, sq: number, rank: number): void {
  atkCount[colorBase + sq]++;
  const cur = atkMinRank[colorBase + sq];
  if (cur === 0 || rank < cur) atkMinRank[colorBase + sq] = rank;
}

/**
 * 评估当前局面并返回走子方视角的静态分值（单位：近似厘兵）。
 */
export function evaluate(pos: Position): number {
  const hashIdx = pos.keyLo & EVAL_HASH_MASK;
  if (
    evalHashValid[hashIdx] === 1 &&
    evalHashKeyLo[hashIdx] === pos.keyLo &&
    evalHashKeyHi[hashIdx] === pos.keyHi
  ) {
    return evalHashScore[hashIdx];
  }

  const board = pos.board;
  let mg = pos.mgScore;
  let eg = pos.egScore;
  atkCount.fill(0);
  atkMinRank.fill(0);

  // ---- 1. 子力协同与防线完整度 ----
  const rBase = RED * PIECE_TYPE_NB;
  const bBase = BLACK * PIECE_TYPE_NB;
  const rRooks = pos.pieceCounts[rBase + ROOK];
  const bRooks = pos.pieceCounts[bBase + ROOK];
  const rKnights = pos.pieceCounts[rBase + KNIGHT];
  const bKnights = pos.pieceCounts[bBase + KNIGHT];
  const rCannons = pos.pieceCounts[rBase + CANNON];
  const bCannons = pos.pieceCounts[bBase + CANNON];
  const rAdvisors = pos.pieceCounts[rBase + ADVISOR];
  const bAdvisors = pos.pieceCounts[bBase + ADVISOR];
  const rBishops = pos.pieceCounts[rBase + BISHOP];
  const bBishops = pos.pieceCounts[bBase + BISHOP];

  // 双士双象防线奖励
  if (rAdvisors === 2) { mg += 28; eg += 20; }
  if (bAdvisors === 2) { mg -= 28; eg -= 20; }
  if (rBishops === 2) { mg += 24; eg += 18; }
  if (bBishops === 2) { mg -= 24; eg -= 18; }

  // 一车十子寒：有车对无车显著优势
  if (rRooks > 0 && bRooks === 0) { mg += 55; eg += 85; }
  else if (bRooks > 0 && rRooks === 0) { mg -= 55; eg -= 85; }

  // 缺士怕双车，缺象怕双炮与过河兵
  if (rAdvisors < 2 && bRooks >= 2) { const pen = (2 - rAdvisors) * 46; mg -= pen; eg -= pen; }
  if (bAdvisors < 2 && rRooks >= 2) { const pen = (2 - bAdvisors) * 46; mg += pen; eg += pen; }
  if (rBishops < 2 && bCannons >= 1) { const pen = (2 - rBishops) * (18 + bCannons * 12); mg -= pen; eg -= pen; }
  if (bBishops < 2 && rCannons >= 1) { const pen = (2 - bBishops) * (18 + rCannons * 12); mg += pen; eg += pen; }

  // 双车 / 马炮联动奖励
  if (rRooks >= 2) { mg += 32; eg += 26; }
  if (bRooks >= 2) { mg -= 32; eg -= 26; }
  if (rKnights >= 1 && rCannons >= 1) { mg += 16; eg += 14; }
  if (bKnights >= 1 && bCannons >= 1) { mg -= 16; eg -= 14; }

  // 棋子拥挤度微调：子多利炮，子少利马
  const totalPieces = pos.pieceListCount[RED] + pos.pieceListCount[BLACK];
  const cannonAdj = (totalPieces - 20) * 3;
  const knightAdj = (20 - totalPieces) * 2;
  mg += (rCannons - bCannons) * cannonAdj;
  eg += (rCannons - bCannons) * (cannonAdj - 6);
  eg += (rKnights - bKnights) * knightAdj;

  // ---- 2. 机动性、特殊位置、攻击图与王安全攻击累计 ----
  let rAtkUnits = 0;
  let bAtkUnits = 0;
  let rAttackers = 0;
  let bAttackers = 0;
  let rHollowCannon = 0;
  let bHollowCannon = 0;
  let rCrossedPawns = 0;
  let bCrossedPawns = 0;

  const rKing = pos.kingSq[RED];
  const bKing = pos.kingSq[BLACK];
  const rKingRow = ROW[rKing];
  const rKingCol = COL[rKing];
  const bKingRow = ROW[bKing];
  const bKingCol = COL[bKing];

  for (let color = 0; color < 2; color++) {
    const sign = color === RED ? 1 : -1;
    const opp: Color = opposite(color as Color);
    const oppKing = opp === RED ? rKing : bKing;
    const oppKingRow = opp === RED ? rKingRow : bKingRow;
    const oppKingCol = opp === RED ? rKingCol : bKingCol;
    const oppZoneBase = opp * BOARD_SIZE;
    const myAtkBase = color * BOARD_SIZE;
    const listBase = color * PIECE_LIST_CAP;
    const cnt = pos.pieceListCount[color];
    const oppBase = opp * PIECE_TYPE_NB;

    let atkUnits = 0;
    let attackers = 0;
    let mobMg = 0;
    let mobEg = 0;
    let extraMg = 0;
    let extraEg = 0;
    let hollowCannon = 0;
    let crossedPawns = 0;

    for (let i = 0; i < cnt; i++) {
      const s = pos.pieceList[listBase + i];
      const p = board[s];
      if (p === 0) continue;
      const t = pieceType(p);

      if (t === ROOK) {
        let mob = 0;
        let hitZone = false;
        const r = ROW[s];
        const c = COL[s];
        const oppKingPiece = makePiece(opp, KING);

        // 四个方向扫描机动性、攻击图与王翼攻击
        for (let dir = 0; dir < 4; dir++) {
          const step = ORTHO_DELTA[dir];
          const dist = dir === 0 ? DIST_UP[s] : dir === 1 ? DIST_DOWN[s] : dir === 2 ? DIST_LEFT[s] : DIST_RIGHT[s];
          let cur = s;
          for (let k = 0; k < dist; k++) {
            cur += step;
            const target = board[cur];
            recordAttack(myAtkBase, cur, ATK_RANK[ROOK]);
            if (target === 0) {
              mob++;
              if (KING_ZONE_DIST[oppZoneBase + cur] === 2) hitZone = true;
            } else {
              if (pieceColor(target) !== color) {
                mob++;
                if (target === oppKingPiece) {
                  atkUnits += 8;
                  hitZone = true;
                } else {
                  const tt = pieceType(target);
                  if (tt === ROOK || tt === KNIGHT || tt === CANNON) extraMg += 6;
                  if (KING_ZONE_DIST[oppZoneBase + cur] > 0) hitZone = true;
                }
              }
              break;
            }
          }
        }

        if (mob > 17) mob = 17;
        mobMg += ROOK_MOB_MG[mob];
        mobEg += ROOK_MOB_EG[mob];

        // 车占肋道（d/f 线）或与敌将同线
        if (c === 3 || c === 5) {
          extraMg += 10;
          extraEg += 8;
        }
        if (c === oppKingCol) {
          const top = Math.min(r, oppKingRow);
          const bot = Math.max(r, oppKingRow);
          let blockers = 0;
          for (let rr = top + 1; rr < bot; rr++) {
            if (board[rr * 9 + c] !== 0) blockers++;
          }
          if (blockers <= 1) {
            atkUnits += blockers === 0 ? 6 : 3;
            hitZone = true;
          }
        }
        // 霸王车/敌方底线或二线横车威胁
        const relR = color === RED ? r : 9 - r;
        if (relR <= 1) {
          extraMg += 8;
          extraEg += 12;
          atkUnits += 2;
        }
        if (hitZone) {
          atkUnits += 5;
          attackers++;
        }
      } else if (t === KNIGHT) {
        let mob = 0;
        let blockedLegs = 0;
        let hitZone = false;
        const ks = KNIGHT_MOVES.start[s];
        const ke = KNIGHT_MOVES.start[s + 1];
        for (let k = ks; k < ke; k++) {
          if (board[KNIGHT_MOVES.block[k]] !== 0) {
            blockedLegs++;
            continue;
          }
          const to = KNIGHT_MOVES.fromOrTo[k];
          recordAttack(myAtkBase, to, ATK_RANK[KNIGHT]);
          const target = board[to];
          if (target === 0 || pieceColor(target) !== color) {
            mob++;
            if (KING_ZONE_DIST[oppZoneBase + to] === 2) hitZone = true;
            if (target === makePiece(opp, KING)) atkUnits += 6;
          }
        }
        if (mob > 8) mob = 8;
        mobMg += KNIGHT_MOB_MG[mob] - blockedLegs * 4;
        mobEg += KNIGHT_MOB_EG[mob] - blockedLegs * 3;

        // 卧槽马 / 挂角马 / 钓鱼马接近敌将
        const r = ROW[s];
        const c = COL[s];
        const dr = Math.abs(r - oppKingRow);
        const dc = Math.abs(c - oppKingCol);
        const distToKing = dr + dc;
        if (distToKing <= 3) {
          extraMg += (4 - distToKing) * 10;
          atkUnits += 4;
          hitZone = true;
        }
        if (hitZone) {
          atkUnits += 4;
          attackers++;
        }
      } else if (t === CANNON) {
        let mob = 0;
        let hitZone = false;
        const r = ROW[s];
        const c = COL[s];

        for (let dir = 0; dir < 4; dir++) {
          const step = ORTHO_DELTA[dir];
          const dist = dir === 0 ? DIST_UP[s] : dir === 1 ? DIST_DOWN[s] : dir === 2 ? DIST_LEFT[s] : DIST_RIGHT[s];
          let cur = s;
          let screen = false;
          for (let k = 0; k < dist; k++) {
            cur += step;
            const target = board[cur];
            if (!screen) {
              if (target === 0) mob++;
              else screen = true;
            } else {
              recordAttack(myAtkBase, cur, ATK_RANK[CANNON]);
              if (target !== 0) {
                if (pieceColor(target) !== color) {
                  const tt = pieceType(target);
                  if (tt === KING) {
                    atkUnits += 6;
                    hitZone = true;
                  } else if (tt === ROOK) {
                    extraMg += 10;
                  } else if (tt === ADVISOR || tt === BISHOP) {
                    extraMg += 5;
                  }
                  if (KING_ZONE_DIST[oppZoneBase + cur] > 0) hitZone = true;
                }
                break;
              }
            }
          }
        }

        if (mob > 17) mob = 17;
        mobMg += CANNON_MOB_MG[mob];

        // 空头炮 / 中炮 / 闷宫检测
        if (c === oppKingCol) {
          const top = Math.min(r, oppKingRow);
          const bot = Math.max(r, oppKingRow);
          let blockers = 0;
          for (let rr = top + 1; rr < bot; rr++) {
            if (board[rr * 9 + c] !== 0) blockers++;
          }
          if (blockers === 0) {
            hollowCannon++;
            extraMg += 95;
            extraEg += 65;
            atkUnits += 10;
            hitZone = true;
          } else if (blockers === 1) {
            extraMg += 24;
            atkUnits += 5;
            hitZone = true;
          } else if (blockers === 2) {
            extraMg += 10;
            atkUnits += 2;
          }
        } else if (r === oppKingRow) {
          const left = Math.min(c, oppKingCol);
          const right = Math.max(c, oppKingCol);
          let blockers = 0;
          for (let cc = left + 1; cc < right; cc++) {
            if (board[r * 9 + cc] !== 0) blockers++;
          }
          if (blockers === 0) {
            extraMg += 48;
            extraEg += 32;
            atkUnits += 6;
            hitZone = true;
          } else if (blockers === 1) {
            extraMg += 14;
            atkUnits += 3;
            hitZone = true;
          }
        }

        const relR = color === RED ? r : 9 - r;
        if (relR === 0) {
          extraMg += 10;
          extraEg += 6;
        }
        if (hitZone) {
          atkUnits += 3;
          attackers++;
        }
        void oppKing;
      } else if (t === PAWN) {
        const pTbl = PAWN_MOVES[color];
        for (let k = pTbl.start[s], e = pTbl.start[s + 1]; k < e; k++) {
          recordAttack(myAtkBase, pTbl.sq[k], ATK_RANK[PAWN]);
        }
        if (CROSSED_RIVER[color * BOARD_SIZE + s]) {
          crossedPawns++;
          const r = ROW[s];
          const c = COL[s];
          const dr = Math.abs(r - oppKingRow);
          const dc = Math.abs(c - oppKingCol);
          if (dr + dc <= 3) atkUnits += 2;
          if (c < 8 && board[s + 1] === p) {
            extraMg += 16;
            extraEg += 24;
          }
        }
      } else if (t === ADVISOR) {
        for (let k = ADVISOR_MOVES.start[s], e = ADVISOR_MOVES.start[s + 1]; k < e; k++) {
          recordAttack(myAtkBase, ADVISOR_MOVES.sq[k], ATK_RANK[ADVISOR]);
        }
      } else if (t === BISHOP) {
        for (let k = BISHOP_MOVES.start[s], e = BISHOP_MOVES.start[s + 1]; k < e; k++) {
          if (board[BISHOP_MOVES.block[k]] === 0) {
            recordAttack(myAtkBase, BISHOP_MOVES.fromOrTo[k], ATK_RANK[BISHOP]);
          }
        }
      } else if (t === KING) {
        for (let k = KING_MOVES.start[s], e = KING_MOVES.start[s + 1]; k < e; k++) {
          recordAttack(myAtkBase, KING_MOVES.sq[k], ATK_RANK[KING]);
        }
      }
    }

    if (pos.pieceCounts[color * PIECE_TYPE_NB + ROOK] === 0 && attackers <= 1) {
      atkUnits = atkUnits >> 1;
    }

    const oppDefMiss = (2 - pos.pieceCounts[oppBase + ADVISOR]) + (2 - pos.pieceCounts[oppBase + BISHOP]);
    if (oppDefMiss > 0) {
      atkUnits += oppDefMiss * (attackers >= 2 ? 3 : 1);
    }

    mg += sign * (mobMg + extraMg);
    eg += sign * (mobEg + extraEg);

    if (color === RED) {
      rAtkUnits = atkUnits;
      rAttackers = attackers;
      rHollowCannon = hollowCannon;
      rCrossedPawns = crossedPawns;
    } else {
      bAtkUnits = atkUnits;
      bAttackers = attackers;
      bHollowCannon = hollowCannon;
      bCrossedPawns = crossedPawns;
    }
  }

  // ---- 2.5 受攻威胁与无根子惩罚（复用攻击图，O(子力数)） ----
  for (let color = 0; color < 2; color++) {
    const sign = color === RED ? 1 : -1;
    const oppBase = opposite(color as Color) * BOARD_SIZE;
    const myBase = color * BOARD_SIZE;
    const listBase = color * PIECE_LIST_CAP;
    const cnt = pos.pieceListCount[color];
    let threatPen = 0;

    for (let i = 0; i < cnt; i++) {
      const s = pos.pieceList[listBase + i];
      const p = board[s];
      if (p === 0) continue;
      const t = pieceType(p);
      if (t === KING) continue;

      const enemyAtk = atkCount[oppBase + s];
      if (enemyAtk === 0) continue;

      const minE = atkMinRank[oppBase + s];
      const defended = atkCount[myBase + s] > 0;
      const myRank = ATK_RANK[t];

      if (t === ROOK) {
        // 被更低价值的棋子（兵/士/象/马/炮）攻击
        if (minE > 0 && minE < myRank) threatPen += defended ? 34 : 52;
        else if (!defended) threatPen += 18;
      } else if (t === KNIGHT || t === CANNON) {
        if (minE > 0 && minE < myRank) threatPen += defended ? 24 : 42;
        else if (!defended) threatPen += 24;
      } else if ((t === ADVISOR || t === BISHOP || (t === PAWN && CROSSED_RIVER[myBase + s])) && !defended) {
        threatPen += 12;
      }
    }

    mg -= sign * threatPen;
    eg -= sign * (threatPen >> 1);
  }

  // 缺象对敌方过河兵的额外惩罚
  if (rBishops < 2 && bCrossedPawns > 0) {
    const pen = (2 - rBishops) * bCrossedPawns * 14;
    mg -= pen;
    eg -= pen + 12;
  }
  if (bBishops < 2 && rCrossedPawns > 0) {
    const pen = (2 - bBishops) * rCrossedPawns * 14;
    mg += pen;
    eg += pen + 12;
  }

  // ---- 3. 应用非线性王安全分数 ----
  const rDanger = rAttackers >= 2 || rHollowCannon > 0 ? SAFETY_TABLE[Math.min(63, rAtkUnits)] : SAFETY_TABLE[Math.min(20, rAtkUnits >> 1)];
  const bDanger = bAttackers >= 2 || bHollowCannon > 0 ? SAFETY_TABLE[Math.min(63, bAtkUnits)] : SAFETY_TABLE[Math.min(20, bAtkUnits >> 1)];
  mg += rDanger - bDanger;
  eg += (rDanger - bDanger) >> 1;

  // ---- 4. 将帅照面/露中轻微惩罚 ----
  if (rKingCol === bKingCol) {
    const top = Math.min(rKingRow, bKingRow);
    const bot = Math.max(rKingRow, bKingRow);
    let mid = 0;
    for (let rr = top + 1; rr < bot; rr++) {
      if (board[rr * 9 + rKingCol] !== 0) mid++;
    }
    if (mid === 1) {
      // 中间仅 1 子，存在牵制风险
      if (rAdvisors < bAdvisors) mg -= 12;
      else if (bAdvisors < rAdvisors) mg += 12;
    }
  }

  // ---- 5. 中残局平滑插值 ----
  let phase = pos.phase;
  if (phase > MAX_PHASE) phase = MAX_PHASE;
  if (phase < 0) phase = 0;
  let score = Math.trunc((mg * phase + eg * (MAX_PHASE - phase)) / MAX_PHASE);

  // ---- 6. 转化为当前走子方视角并加上先手奖励 ----
  if (pos.turn === BLACK) score = -score;
  const tempo = Math.trunc((16 * phase + 10 * (MAX_PHASE - phase)) / MAX_PHASE);
  score += tempo;

  // 写入 Eval Hash
  evalHashKeyLo[hashIdx] = pos.keyLo;
  evalHashKeyHi[hashIdx] = pos.keyHi;
  evalHashScore[hashIdx] = score;
  evalHashValid[hashIdx] = 1;

  return score;
}

// ============================================================================
// 8. 置换表（Transposition Table） (tt.ts)
// ============================================================================

// 置换表（Transposition Table）：扁平 TypedArray + 2 槽/桶 Cluster 结构。
// 替换策略参考 Pikafish/Stockfish：优先匹配键、空槽，否则按深度与代际替换。

const CLUSTER_SIZE = 2;
/** 单槽逻辑占用估算（用于按 MB 计算桶数） */
const BYTES_PER_ENTRY = 18;

export interface TTProbeResult {
  hit: boolean;
  move: number;
  score: number;
  staticEval: number;
  depth: number;
  bound: number;
  isPv: boolean;
}

export function scoreToTT(score: number, ply: number): number {
  if (score > SCORE_MATE_IN_MAX_PLY) return score + ply;
  if (score < -SCORE_MATE_IN_MAX_PLY) return score - ply;
  return score;
}

export function scoreFromTT(score: number, ply: number): number {
  if (score === SCORE_NONE) return SCORE_NONE;
  if (score > SCORE_MATE_IN_MAX_PLY) return score - ply;
  if (score < -SCORE_MATE_IN_MAX_PLY) return score + ply;
  return score;
}

export class TranspositionTable {
  private clusterCount = 0;
  private clusterMask = 0;
  private entryCount = 0;
  private generation = 0;

  private keyLo!: Uint32Array;
  private keyHi!: Uint32Array;
  private move!: Int32Array;
  private score!: Int16Array;
  private staticEval!: Int16Array;
  private depth!: Int8Array;
  /** bits 0..1 = bound, bit 2 = isPv, bits 3..7 = generation (0..31) */
  private meta!: Uint8Array;

  /** 复用 probe 返回对象，避免热路径分配 */
  readonly probeOut: TTProbeResult = {
    hit: false,
    move: 0,
    score: SCORE_NONE,
    staticEval: SCORE_NONE,
    depth: 0,
    bound: BOUND_NONE,
    isPv: false,
  };

  constructor(sizeMB: number = 16) {
    this.resize(sizeMB);
  }

  resize(sizeMB: number): void {
    const clamped = Math.max(1, Math.min(256, Math.floor(sizeMB)));
    const targetEntries = Math.floor((clamped * 1024 * 1024) / BYTES_PER_ENTRY);
    const targetClusters = Math.max(1024, Math.floor(targetEntries / CLUSTER_SIZE));
    // 向下取 2 的幂，便于位掩码取模
    let clusters = 1;
    while ((clusters << 1) <= targetClusters) clusters <<= 1;

    this.clusterCount = clusters;
    this.clusterMask = clusters - 1;
    this.entryCount = clusters * CLUSTER_SIZE;
    this.generation = 0;

    this.keyLo = new Uint32Array(this.entryCount);
    this.keyHi = new Uint32Array(this.entryCount);
    this.move = new Int32Array(this.entryCount);
    this.score = new Int16Array(this.entryCount);
    this.staticEval = new Int16Array(this.entryCount);
    this.depth = new Int8Array(this.entryCount);
    this.meta = new Uint8Array(this.entryCount);
    this.score.fill(SCORE_NONE);
    this.staticEval.fill(SCORE_NONE);
  }

  clear(): void {
    this.keyLo.fill(0);
    this.keyHi.fill(0);
    this.move.fill(0);
    this.score.fill(SCORE_NONE);
    this.staticEval.fill(SCORE_NONE);
    this.depth.fill(0);
    this.meta.fill(0);
    this.generation = 0;
  }

  newSearch(): void {
    this.generation = (this.generation + 1) & 31;
  }

  /** 查询结果写入 this.probeOut（零分配） */
  probe(keyLo: number, keyHi: number, ply: number): TTProbeResult {
    const base = (keyLo & this.clusterMask) * CLUSTER_SIZE;
    const out = this.probeOut;

    for (let i = 0; i < CLUSTER_SIZE; i++) {
      const idx = base + i;
      const m = this.meta[idx];
      if ((m & 3) !== BOUND_NONE && this.keyLo[idx] === keyLo && this.keyHi[idx] === keyHi) {
        out.hit = true;
        out.move = this.move[idx];
        out.score = scoreFromTT(this.score[idx], ply);
        out.staticEval = this.staticEval[idx];
        out.depth = this.depth[idx];
        out.bound = m & 3;
        out.isPv = (m & 4) !== 0;
        return out;
      }
    }

    out.hit = false;
    out.move = 0;
    out.score = SCORE_NONE;
    out.staticEval = SCORE_NONE;
    out.depth = 0;
    out.bound = BOUND_NONE;
    out.isPv = false;
    return out;
  }

  store(
    keyLo: number,
    keyHi: number,
    move: number,
    score: number,
    staticEval: number,
    depth: number,
    bound: number,
    isPv: boolean,
    ply: number,
  ): void {
    const base = (keyLo & this.clusterMask) * CLUSTER_SIZE;
    let replaceIdx = base;
    let replaceScore = 1 << 30;
    const gen = this.generation;

    for (let i = 0; i < CLUSTER_SIZE; i++) {
      const idx = base + i;
      const m = this.meta[idx];
      const entryBound = m & 3;

      if (entryBound === BOUND_NONE) {
        replaceIdx = idx;
        break;
      }

      if (this.keyLo[idx] === keyLo && this.keyHi[idx] === keyHi) {
        const oldDepth = this.depth[idx];
        const oldGen = m >>> 3;
        const canOverwrite =
          bound === BOUND_EXACT ||
          depth + 4 >= oldDepth ||
          oldGen !== gen;
        if (!canOverwrite) return;
        const keptMove = move !== 0 ? move : this.move[idx];
        this.move[idx] = keptMove;
        this.score[idx] = score === SCORE_NONE ? SCORE_NONE : scoreToTT(score, ply);
        this.staticEval[idx] = staticEval;
        this.depth[idx] = depth;
        this.meta[idx] = (bound & 3) | (isPv ? 4 : 0) | (gen << 3);
        return;
      }

      const oldGen = m >>> 3;
      const ageDiff = (gen - oldGen) & 31;
      const val = this.depth[idx] - ageDiff * 8;
      if (val < replaceScore) {
        replaceScore = val;
        replaceIdx = idx;
      }
    }

    this.keyLo[replaceIdx] = keyLo;
    this.keyHi[replaceIdx] = keyHi;
    this.move[replaceIdx] = move;
    this.score[replaceIdx] = score === SCORE_NONE ? SCORE_NONE : scoreToTT(score, ply);
    this.staticEval[replaceIdx] = staticEval;
    this.depth[replaceIdx] = depth;
    this.meta[replaceIdx] = (bound & 3) | (isPv ? 4 : 0) | (gen << 3);
  }

  /** 统计千分比占用率（抽样前 1000 槽，UCI hashfull 规范） */
  hashfull(): number {
    const sample = Math.min(1000, this.entryCount);
    let used = 0;
    const gen = this.generation;
    for (let i = 0; i < sample; i++) {
      const m = this.meta[i];
      if ((m & 3) !== BOUND_NONE && (m >>> 3) === gen) used++;
    }
    return Math.round((used * 1000) / sample);
  }
}

// ============================================================================
// 9. 搜索启发式历史表 (history.ts)
// ============================================================================

// 搜索启发式历史表（参考 Pikafish）：
//   - Main Butterfly History（按 color, from, to）
//   - Capture History（按 movedPiece, to, capturedType）
//   - Continuation History（1-ply & 2-ply，按压缩 14 棋子编号节省内存且保持高速）
//   - CounterMove Table
//   - Killer Moves（每层 2 个）
//   - Correction History（基于 pawnKey 修正静态评估）

export const MAX_HISTORY = 16384;
export const MAX_CORR_HIST = 1024;
const CORR_SIZE = 16384;
const CORR_MASK = CORR_SIZE - 1;

/** 将 0..15 的棋子编号压缩到 0..13（跳过 0 和 8） */
const PIECE_TO_14 = new Int8Array([-1, 0, 1, 2, 3, 4, 5, 6, -1, 7, 8, 9, 10, 11, 12, 13]);
const P14_SQ = 14 * BOARD_SIZE; // 1260

function updateGravity(arr: Int16Array, idx: number, bonus: number, limit: number): void {
  const clamped = bonus > limit ? limit : bonus < -limit ? -limit : bonus;
  const cur = arr[idx];
  arr[idx] = cur + clamped - Math.trunc((cur * Math.abs(clamped)) / limit);
}

export class HistoryTables {
  private readonly mainHist = new Int16Array(2 * BOARD_SIZE * BOARD_SIZE);
  private readonly capHist = new Int16Array(14 * BOARD_SIZE * 8);
  /** 1-ply 延续历史：[prevIdx * 1260 + curIdx] ≈ 3.17 MB */
  private readonly contHist1 = new Int16Array(P14_SQ * P14_SQ);
  /** 2-ply 延续历史：[prev2Idx * 1260 + curIdx] ≈ 3.17 MB */
  private readonly contHist2 = new Int16Array(P14_SQ * P14_SQ);
  private readonly counterMoves = new Int32Array(14 * BOARD_SIZE);
  private readonly killers = new Int32Array(MAX_PLY * 2);
  private readonly corrHist = new Int16Array(2 * CORR_SIZE);

  clear(): void {
    this.mainHist.fill(0);
    this.capHist.fill(0);
    this.contHist1.fill(0);
    this.contHist2.fill(0);
    this.counterMoves.fill(NO_MOVE);
    this.killers.fill(NO_MOVE);
    this.corrHist.fill(0);
  }

  /** 每次新搜索前衰减主历史与杀手着法，保留有益长期经验 */
  newSearch(): void {
    for (let i = 0; i < this.mainHist.length; i++) {
      this.mainHist[i] >>= 1;
    }
    this.killers.fill(NO_MOVE);
  }

  private pSqIndex(piece: number, sq: number): number {
    const p14 = PIECE_TO_14[piece];
    return p14 < 0 ? -1 : p14 * BOARD_SIZE + sq;
  }

  // ---- Main History ----
  getMain(color: Color, move: number): number {
    return this.mainHist[color * 8100 + moveFrom(move) * 90 + moveTo(move)];
  }

  updateMain(color: Color, move: number, bonus: number): void {
    updateGravity(this.mainHist, color * 8100 + moveFrom(move) * 90 + moveTo(move), bonus, MAX_HISTORY);
  }

  // ---- Capture History ----
  getCapture(movedPiece: number, to: number, captured: number): number {
    const p14 = PIECE_TO_14[movedPiece];
    if (p14 < 0) return 0;
    return this.capHist[(p14 * BOARD_SIZE + to) * 8 + pieceType(captured)];
  }

  updateCapture(movedPiece: number, to: number, captured: number, bonus: number): void {
    const p14 = PIECE_TO_14[movedPiece];
    if (p14 < 0) return;
    updateGravity(this.capHist, (p14 * BOARD_SIZE + to) * 8 + pieceType(captured), bonus, MAX_HISTORY);
  }

  // ---- Continuation History (1-ply & 2-ply) ----
  getQuietScore(
    color: Color,
    movedPiece: number,
    move: number,
    prev1Piece: number,
    prev1To: number,
    prev2Piece: number,
    prev2To: number,
  ): number {
    const from = moveFrom(move);
    const to = moveTo(move);
    let score = this.mainHist[color * 8100 + from * 90 + to];
    const curIdx = this.pSqIndex(movedPiece, to);
    if (curIdx >= 0) {
      if (prev1Piece !== 0) {
        const p1 = this.pSqIndex(prev1Piece, prev1To);
        if (p1 >= 0) score += this.contHist1[p1 * P14_SQ + curIdx];
      }
      if (prev2Piece !== 0) {
        const p2 = this.pSqIndex(prev2Piece, prev2To);
        if (p2 >= 0) score += this.contHist2[p2 * P14_SQ + curIdx];
      }
    }
    return score;
  }

  updateQuiet(
    color: Color,
    movedPiece: number,
    move: number,
    bonus: number,
    prev1Piece: number,
    prev1To: number,
    prev2Piece: number,
    prev2To: number,
  ): void {
    const to = moveTo(move);
    this.updateMain(color, move, bonus);
    const curIdx = this.pSqIndex(movedPiece, to);
    if (curIdx >= 0) {
      if (prev1Piece !== 0) {
        const p1 = this.pSqIndex(prev1Piece, prev1To);
        if (p1 >= 0) updateGravity(this.contHist1, p1 * P14_SQ + curIdx, bonus, MAX_HISTORY);
      }
      if (prev2Piece !== 0) {
        const p2 = this.pSqIndex(prev2Piece, prev2To);
        if (p2 >= 0) updateGravity(this.contHist2, p2 * P14_SQ + curIdx, bonus, MAX_HISTORY);
      }
    }
  }

  // ---- CounterMove ----
  getCounterMove(prevPiece: number, prevTo: number): number {
    if (prevPiece === 0) return NO_MOVE;
    const idx = this.pSqIndex(prevPiece, prevTo);
    return idx >= 0 ? this.counterMoves[idx] : NO_MOVE;
  }

  setCounterMove(prevPiece: number, prevTo: number, move: number): void {
    if (prevPiece === 0) return;
    const idx = this.pSqIndex(prevPiece, prevTo);
    if (idx >= 0) this.counterMoves[idx] = move;
  }

  // ---- Killer Moves ----
  getKiller(ply: number, slot: 0 | 1): number {
    return this.killers[ply * 2 + slot];
  }

  addKiller(ply: number, moveKeyOnly: number): void {
    const base = ply * 2;
    if (this.killers[base] !== moveKeyOnly) {
      this.killers[base + 1] = this.killers[base];
      this.killers[base] = moveKeyOnly;
    }
  }

  // ---- Correction History ----
  correctEval(color: Color, pawnKeyLo: number, rawEval: number): number {
    const c = this.corrHist[color * CORR_SIZE + (pawnKeyLo & CORR_MASK)];
    return rawEval + (c >> 5);
  }

  updateCorrection(color: Color, pawnKeyLo: number, diff: number, depth: number): void {
    const weight = Math.min(16, depth + 1);
    const bonus = Math.max(-128, Math.min(128, diff * weight));
    updateGravity(this.corrHist, color * CORR_SIZE + (pawnKeyLo & CORR_MASK), bonus, MAX_CORR_HIST);
  }
}

// ============================================================================
// 10. 分阶段懒着法排序器（MovePicker） (movepick.ts)
// ============================================================================

// 分阶段懒着法排序器（参考 Pikafish MovePicker）。
// 按 ply 预分配缓冲池，零堆分配，只在需要时局部选出当前最高分着法。

// 主搜索阶段
const STAGE_TT = 0;
const STAGE_GEN_CAPTURES = 1;
const STAGE_GOOD_CAPTURES = 2;
const STAGE_KILLER_1 = 3;
const STAGE_KILLER_2 = 4;
const STAGE_COUNTERMOVE = 5;
const STAGE_GEN_QUIETS = 6;
const STAGE_QUIETS = 7;
const STAGE_BAD_CAPTURES = 8;

// 逃将阶段
const STAGE_EVASION_TT = 10;
const STAGE_EVASION_GEN = 11;
const STAGE_EVASION_PICK = 12;

// QSearch 阶段
const STAGE_Q_TT = 20;
const STAGE_Q_GEN_CAPTURES = 21;
const STAGE_Q_CAPTURES = 22;

const STAGE_DONE = 99;

/** MVV-LVA 基础评分 */
function mvvLva(attacker: number, victim: number): number {
  return SEE_VALUES[pieceType(victim)] * 16 - SEE_VALUES[pieceType(attacker)];
}

/** 局部选择排序：把 [cur, end) 中最高分的着法交换到 cur 并返回 */
function pickBest(moves: Int32Array, scores: Int32Array, cur: number, end: number): number {
  let bestIdx = cur;
  let bestScore = scores[cur];
  for (let i = cur + 1; i < end; i++) {
    if (scores[i] > bestScore) {
      bestScore = scores[i];
      bestIdx = i;
    }
  }
  const m = moves[bestIdx];
  if (bestIdx !== cur) {
    moves[bestIdx] = moves[cur];
    scores[bestIdx] = scores[cur];
    moves[cur] = m;
    scores[cur] = bestScore;
  }
  return m;
}

export class MovePickerPool {
  private readonly moves = new Int32Array(MAX_PLY * MAX_MOVES);
  private readonly scores = new Int32Array(MAX_PLY * MAX_MOVES);
  /** 独立坏吃子缓冲区，避免与安静着法写入区间冲突 */
  private readonly badMoves = new Int32Array(MAX_PLY * 64);
  private readonly badCount = new Uint8Array(MAX_PLY);
  private readonly badCur = new Uint8Array(MAX_PLY);
  private readonly stage = new Uint8Array(MAX_PLY);
  private readonly base = new Int32Array(MAX_PLY);
  private readonly cur = new Int32Array(MAX_PLY);
  private readonly end = new Int32Array(MAX_PLY);
  private readonly ttKey = new Int32Array(MAX_PLY);
  private readonly killer1 = new Int32Array(MAX_PLY);
  private readonly killer2 = new Int32Array(MAX_PLY);
  private readonly counterKey = new Int32Array(MAX_PLY);
  private readonly skipQuiets = new Uint8Array(MAX_PLY);

  // 记录上 1 / 2 步的棋子与目标格（避免重复查询）
  private readonly prev1Piece = new Int8Array(MAX_PLY);
  private readonly prev1To = new Int8Array(MAX_PLY);
  private readonly prev2Piece = new Int8Array(MAX_PLY);
  private readonly prev2To = new Int8Array(MAX_PLY);

  initMain(pos: Position, hist: HistoryTables, ply: number, ttMove: number, inCheck: boolean): void {
    const b = ply * MAX_MOVES;
    this.base[ply] = b;
    this.cur[ply] = b;
    this.end[ply] = b;
    this.badCount[ply] = 0;
    this.badCur[ply] = 0;
    this.skipQuiets[ply] = 0;

    const tk = ttMove !== NO_MOVE && pos.isPseudoLegal(ttMove) ? moveKey(ttMove) : NO_MOVE;
    this.ttKey[ply] = tk;

    const p1m = pos.lastMove(1);
    const p1p = pos.lastMovedPiece(1);
    const p1t = p1m !== NO_MOVE ? moveTo(p1m) : -1;
    const p2m = pos.lastMove(2);
    const p2p = pos.lastMovedPiece(2);
    const p2t = p2m !== NO_MOVE ? moveTo(p2m) : -1;
    this.prev1Piece[ply] = p1p;
    this.prev1To[ply] = p1t;
    this.prev2Piece[ply] = p2p;
    this.prev2To[ply] = p2t;

    if (inCheck) {
      this.killer1[ply] = NO_MOVE;
      this.killer2[ply] = NO_MOVE;
      this.counterKey[ply] = NO_MOVE;
      this.stage[ply] = tk !== NO_MOVE ? STAGE_EVASION_TT : STAGE_EVASION_GEN;
    } else {
      const k1 = hist.getKiller(ply, 0);
      const k2 = hist.getKiller(ply, 1);
      const cm = p1p !== 0 ? hist.getCounterMove(p1p, p1t) : NO_MOVE;
      this.killer1[ply] = k1 !== tk ? k1 : NO_MOVE;
      this.killer2[ply] = k2 !== tk && k2 !== k1 ? k2 : NO_MOVE;
      this.counterKey[ply] = cm !== tk && cm !== k1 && cm !== k2 ? cm : NO_MOVE;
      this.stage[ply] = tk !== NO_MOVE ? STAGE_TT : STAGE_GEN_CAPTURES;
    }
  }

  initQSearch(pos: Position, ply: number, ttMove: number, inCheck: boolean): void {
    const b = ply * MAX_MOVES;
    this.base[ply] = b;
    this.cur[ply] = b;
    this.end[ply] = b;
    this.badCount[ply] = 0;
    this.badCur[ply] = 0;
    this.skipQuiets[ply] = 0;

    const tk = ttMove !== NO_MOVE && pos.isPseudoLegal(ttMove) ? moveKey(ttMove) : NO_MOVE;
    this.ttKey[ply] = tk;
    this.killer1[ply] = NO_MOVE;
    this.killer2[ply] = NO_MOVE;
    this.counterKey[ply] = NO_MOVE;
    this.prev1Piece[ply] = pos.lastMovedPiece(1);
    const p1m = pos.lastMove(1);
    this.prev1To[ply] = p1m !== NO_MOVE ? moveTo(p1m) : -1;
    this.prev2Piece[ply] = 0;
    this.prev2To[ply] = -1;

    if (inCheck) {
      this.stage[ply] = tk !== NO_MOVE ? STAGE_EVASION_TT : STAGE_EVASION_GEN;
    } else {
      this.stage[ply] = tk !== NO_MOVE ? STAGE_Q_TT : STAGE_Q_GEN_CAPTURES;
    }
  }

  /** 通知排序器跳过后续安静着法（用于 LMP / Futility） */
  setSkipQuiets(ply: number): void {
    this.skipQuiets[ply] = 1;
  }

  /** 当前阶段（用于判断是否处于安静着法阶段） */
  isQuietStage(ply: number): boolean {
    const s = this.stage[ply];
    return s === STAGE_QUIETS || s === STAGE_KILLER_1 || s === STAGE_KILLER_2 || s === STAGE_COUNTERMOVE;
  }

  next(pos: Position, hist: HistoryTables, ply: number): number {
    const moves = this.moves;
    const scores = this.scores;
    const base = this.base[ply];

    while (true) {
      const st = this.stage[ply];
      switch (st) {
        case STAGE_TT: {
          this.stage[ply] = STAGE_GEN_CAPTURES;
          return pos.completeMove(this.ttKey[ply]);
        }

        case STAGE_GEN_CAPTURES: {
          const end = generateMoves(pos, moves, base, GEN_CAPTURES);
          for (let i = base; i < end; i++) {
            const m = moves[i];
            const moved = pos.board[moveFrom(m)];
            const cap = moveCaptured(m);
            scores[i] = mvvLva(moved, cap) + (hist.getCapture(moved, moveTo(m), cap) >> 3);
          }
          this.cur[ply] = base;
          this.end[ply] = end;
          this.badCount[ply] = 0;
          this.badCur[ply] = 0;
          this.stage[ply] = STAGE_GOOD_CAPTURES;
          continue;
        }

        case STAGE_GOOD_CAPTURES: {
          while (this.cur[ply] < this.end[ply]) {
            const m = pickBest(moves, scores, this.cur[ply]++, this.end[ply]);
            if (moveKey(m) === this.ttKey[ply]) continue;
            if (seeGe(pos, m, 0)) {
              return m;
            }
            const bc = this.badCount[ply];
            if (bc < 64) {
              this.badMoves[ply * 64 + bc] = m;
              this.badCount[ply] = bc + 1;
            }
          }
          this.stage[ply] = STAGE_KILLER_1;
          continue;
        }

        case STAGE_KILLER_1: {
          this.stage[ply] = STAGE_KILLER_2;
          if (this.skipQuiets[ply]) {
            this.stage[ply] = STAGE_BAD_CAPTURES;
            continue;
          }
          const k1 = this.killer1[ply];
          if (k1 !== NO_MOVE && pos.isPseudoLegal(k1) && pos.board[moveTo(k1)] === 0) {
            return pos.completeMove(k1);
          }
          continue;
        }

        case STAGE_KILLER_2: {
          this.stage[ply] = STAGE_COUNTERMOVE;
          if (this.skipQuiets[ply]) {
            this.stage[ply] = STAGE_BAD_CAPTURES;
            continue;
          }
          const k2 = this.killer2[ply];
          if (k2 !== NO_MOVE && pos.isPseudoLegal(k2) && pos.board[moveTo(k2)] === 0) {
            return pos.completeMove(k2);
          }
          continue;
        }

        case STAGE_COUNTERMOVE: {
          this.stage[ply] = STAGE_GEN_QUIETS;
          if (this.skipQuiets[ply]) {
            this.stage[ply] = STAGE_BAD_CAPTURES;
            continue;
          }
          const cm = this.counterKey[ply];
          if (cm !== NO_MOVE && pos.isPseudoLegal(cm) && pos.board[moveTo(cm)] === 0) {
            return pos.completeMove(cm);
          }
          continue;
        }

        case STAGE_GEN_QUIETS: {
          if (this.skipQuiets[ply]) {
            this.stage[ply] = STAGE_BAD_CAPTURES;
            continue;
          }
          const end = generateMoves(pos, moves, base, GEN_QUIETS);
          const color = pos.turn;
          const p1p = this.prev1Piece[ply];
          const p1t = this.prev1To[ply];
          const p2p = this.prev2Piece[ply];
          const p2t = this.prev2To[ply];
          for (let i = base; i < end; i++) {
            const m = moves[i];
            scores[i] = hist.getQuietScore(color, pos.board[moveFrom(m)], m, p1p, p1t, p2p, p2t);
          }
          this.cur[ply] = base;
          this.end[ply] = end;
          this.stage[ply] = STAGE_QUIETS;
          continue;
        }

        case STAGE_QUIETS: {
          if (this.skipQuiets[ply]) {
            this.stage[ply] = STAGE_BAD_CAPTURES;
            continue;
          }
          while (this.cur[ply] < this.end[ply]) {
            const m = pickBest(moves, scores, this.cur[ply]++, this.end[ply]);
            const mk = moveKey(m);
            if (mk === this.ttKey[ply] || mk === this.killer1[ply] || mk === this.killer2[ply] || mk === this.counterKey[ply]) {
              continue;
            }
            return m;
          }
          this.stage[ply] = STAGE_BAD_CAPTURES;
          continue;
        }

        case STAGE_BAD_CAPTURES: {
          const bc = this.badCur[ply];
          if (bc < this.badCount[ply]) {
            this.badCur[ply] = bc + 1;
            return this.badMoves[ply * 64 + bc];
          }
          this.stage[ply] = STAGE_DONE;
          return NO_MOVE;
        }

        // ---- 逃将阶段 ----
        case STAGE_EVASION_TT: {
          this.stage[ply] = STAGE_EVASION_GEN;
          return pos.completeMove(this.ttKey[ply]);
        }

        case STAGE_EVASION_GEN: {
          const end = generateMoves(pos, moves, base, GEN_ALL);
          const color = pos.turn;
          const p1p = this.prev1Piece[ply];
          const p1t = this.prev1To[ply];
          const p2p = this.prev2Piece[ply];
          const p2t = this.prev2To[ply];
          for (let i = base; i < end; i++) {
            const m = moves[i];
            const cap = moveCaptured(m);
            if (cap !== 0) {
              scores[i] = 1_000_000 + mvvLva(pos.board[moveFrom(m)], cap);
            } else {
              scores[i] = hist.getQuietScore(color, pos.board[moveFrom(m)], m, p1p, p1t, p2p, p2t);
            }
          }
          this.cur[ply] = base;
          this.end[ply] = end;
          this.stage[ply] = STAGE_EVASION_PICK;
          continue;
        }

        case STAGE_EVASION_PICK: {
          while (this.cur[ply] < this.end[ply]) {
            const m = pickBest(moves, scores, this.cur[ply]++, this.end[ply]);
            if (moveKey(m) === this.ttKey[ply]) continue;
            return m;
          }
          this.stage[ply] = STAGE_DONE;
          return NO_MOVE;
        }

        // ---- QSearch 阶段 ----
        case STAGE_Q_TT: {
          this.stage[ply] = STAGE_Q_GEN_CAPTURES;
          // 仅在 TT 着法是吃子时优先返回（安静 TT 着法不进入 QSearch 吃子链）
          const to = moveTo(this.ttKey[ply]);
          if (pos.board[to] !== 0) return pos.completeMove(this.ttKey[ply]);
          continue;
        }

        case STAGE_Q_GEN_CAPTURES: {
          const end = generateMoves(pos, moves, base, GEN_CAPTURES);
          for (let i = base; i < end; i++) {
            const m = moves[i];
            const moved = pos.board[moveFrom(m)];
            const cap = moveCaptured(m);
            scores[i] = mvvLva(moved, cap) + (hist.getCapture(moved, moveTo(m), cap) >> 3);
          }
          this.cur[ply] = base;
          this.end[ply] = end;
          this.stage[ply] = STAGE_Q_CAPTURES;
          continue;
        }

        case STAGE_Q_CAPTURES: {
          while (this.cur[ply] < this.end[ply]) {
            const m = pickBest(moves, scores, this.cur[ply]++, this.end[ply]);
            if (moveKey(m) === this.ttKey[ply]) continue;
            return m;
          }
          this.stage[ply] = STAGE_DONE;
          return NO_MOVE;
        }

        default:
          return NO_MOVE;
      }
    }
  }
}

// ============================================================================
// 11. 主搜索引擎（PVS + QSearch + 剪枝/延伸 + MultiPV） (search.ts)
// ============================================================================

// WenFish 主搜索引擎（参考 Pikafish / Stockfish 核心搜索架构）：
//   - 迭代加深 + 渐进渴望窗口 + MultiPV
//   - PVS（主变搜索）+ QSearch（静态搜索 + Delta + SEE 剪枝）
//   - 置换表（TT）+ 杀棋距离归一化
//   - RFP / Razoring / Null Move Pruning / IIR / Check Extension
//   - LMR / LMP / Futility / SEE Pruning / Mate Distance Pruning
//   - 历史启发 + 1/2-ply 延续历史 + 惩罚衰减（History Malus）+ Correction History
//   - 精确重复局面与长将判负识别

export interface SearchLimits {
  depth?: number;
  movetime?: number;
  nodes?: number;
  wtime?: number;
  btime?: number;
  winc?: number;
  binc?: number;
  multiPV?: number;
}

export interface SearchOutput {
  bestmove: number;
  lines: string[];
  nodes: number;
  depth: number;
  score: number;
}

// 预计算 LMR 对数缩减表：LMR[depth][moveIndex]（适度温和，避免在战术密集的象棋中剪盲）
const LMR_TABLE: Int8Array[] = Array.from({ length: 64 }, (_, d) => {
  const row = new Int8Array(64);
  for (let m = 1; m < 64; m++) {
    row[m] = d >= 1 ? Math.max(0, Math.floor(0.55 + (Math.log(d) * Math.log(m)) / 2.6)) : 0;
  }
  return row;
});

const QUIET_TRIED_CAP = 64;
const CAP_TRIED_CAP = 32;

interface PvCandidate {
  move: number;
  score: number;
  pv: number[];
}

export class Searcher {
  readonly tt: TranspositionTable;
  readonly hist = new HistoryTables();
  private readonly picker = new MovePickerPool();

  // 每层静态评估与 PV 三角表（预分配零 GC）
  private readonly evalStack = new Int16Array(MAX_PLY + 4);
  private readonly pvLen = new Int16Array(MAX_PLY + 4);
  private readonly pvTable = new Int32Array((MAX_PLY + 4) * (MAX_PLY + 4));
  private readonly triedQuiets = new Int32Array(MAX_PLY * QUIET_TRIED_CAP);
  private readonly triedCaps = new Int32Array(MAX_PLY * CAP_TRIED_CAP);

  // 搜索运行状态
  private nodes = 0;
  private selDepth = 0;
  private stopped = false;
  private startTime = 0;
  private hardTimeMs = 0;
  private nodeLimit = 0;
  private maxDepth = 64;
  private excludedRootMoves = new Set<number>();

  constructor(hashSizeMB: number = 16) {
    this.tt = new TranspositionTable(hashSizeMB);
  }

  newGame(): void {
    this.tt.clear();
    this.hist.clear();
    clearEvalHash();
  }

  setHashSize(sizeMB: number): void {
    this.tt.resize(sizeMB);
  }

  private checkStop(): void {
    if (this.stopped) return;
    if (this.nodeLimit > 0 && this.nodes >= this.nodeLimit) {
      this.stopped = true;
      return;
    }
    if (this.hardTimeMs > 0 && Date.now() - this.startTime >= this.hardTimeMs) {
      this.stopped = true;
    }
  }

  private pvIdx(ply: number, offset: number): number {
    return ply * (MAX_PLY + 4) + offset;
  }

  private recordPv(ply: number, move: number): void {
    const base = this.pvIdx(ply, 0);
    const childBase = this.pvIdx(ply + 1, 0);
    this.pvTable[base] = move;
    const childLen = this.pvLen[ply + 1];
    for (let i = 0; i < childLen; i++) {
      this.pvTable[base + 1 + i] = this.pvTable[childBase + i];
    }
    this.pvLen[ply] = childLen + 1;
  }

  private extractPv(ply: number): number[] {
    const len = this.pvLen[ply];
    const base = this.pvIdx(ply, 0);
    const out: number[] = [];
    for (let i = 0; i < len; i++) out.push(this.pvTable[base + i]);
    return out;
  }

  private formatInfo(depth: number, multipv: number, score: number, pv: number[], boundFlag?: 'lowerbound' | 'upperbound'): string {
    const elapsed = Math.max(1, Date.now() - this.startTime);
    const nps = Math.round((this.nodes * 1000) / elapsed);
    const mate = scoreToMate(score);
    const scoreText = mate !== null ? `mate ${mate}` : `cp ${score}`;
    const bound = boundFlag ? ` ${boundFlag}` : '';
    const pvStr = pv.map(moveToUci).join(' ');
    return `info depth ${depth} seldepth ${Math.max(depth, this.selDepth)} multipv ${multipv} score ${scoreText}${bound} nodes ${this.nodes} nps ${nps} hashfull ${this.tt.hashfull()} time ${elapsed} pv ${pvStr}`;
  }

  /** 对单个根局面执行完整搜索，返回 UCI 行与最佳着法 */
  search(pos: Position, limits: SearchLimits, onInfo?: (line: string) => void): SearchOutput {
    this.tt.newSearch();
    this.hist.newSearch();
    this.evalStack.fill(SCORE_NONE);
    this.pvLen.fill(0);
    this.nodes = 0;
    this.selDepth = 0;
    this.stopped = false;
    this.startTime = Date.now();

    const multiPV = Math.max(1, Math.min(20, limits.multiPV ?? 1));
    this.maxDepth = limits.depth ? Math.max(1, Math.min(MAX_PLY - 4, limits.depth)) : MAX_PLY - 4;
    this.nodeLimit = limits.nodes && limits.nodes > 0 ? limits.nodes : 0;

    // 计算时间上限
    if (limits.movetime && limits.movetime > 0) {
      this.hardTimeMs = Math.max(1, limits.movetime - (limits.movetime > 50 ? 15 : 0));
    } else if (limits.wtime !== undefined || limits.btime !== undefined) {
      const myTime = (pos.turn === 0 ? limits.wtime : limits.btime) ?? 0;
      const myInc = (pos.turn === 0 ? limits.winc : limits.binc) ?? 0;
      if (myTime > 0) {
        const alloc = Math.floor(myTime / 28 + myInc * 0.7);
        this.hardTimeMs = Math.max(20, Math.min(Math.floor(myTime * 0.45), alloc));
      } else {
        this.hardTimeMs = 0;
      }
    } else {
      this.hardTimeMs = 0;
    }

    // 对超深且无显式时间/节点限制的请求加宽裕节点保护，避免浏览器 Worker 挂死
    if (this.hardTimeMs === 0 && this.nodeLimit === 0 && this.maxDepth >= 14) {
      this.nodeLimit = 15_000_000;
    }

    // 统计全部合法着法，避免无着法时或着法数小于 multiPV 时异常
    const legalRootCount = this.countLegalRootMoves(pos);
    const lines: string[] = [];
    if (legalRootCount === 0) {
      return { bestmove: NO_MOVE, lines: ['bestmove (none)'], nodes: 0, depth: 0, score: -SCORE_MATE };
    }

    const actualMultiPV = Math.min(multiPV, legalRootCount);
    let bestMove = NO_MOVE;
    let bestScore = 0;
    let completedDepth = 0;
    const prevScores = new Int16Array(actualMultiPV);
    let lastCompleted: PvCandidate[] = [];

    for (let depth = 1; depth <= this.maxDepth; depth++) {
      this.excludedRootMoves.clear();
      const roundCandidates: PvCandidate[] = [];
      let roundAborted = false;

      for (let pvIdx = 0; pvIdx < actualMultiPV; pvIdx++) {
        this.selDepth = 0;
        let score: number;
        let alpha = -SCORE_INF;
        let beta = SCORE_INF;
        let delta = 28;

        // 仅在单主变或高深度非极值时使用渴望窗口（降低 MultiPV 复杂度）
        if (depth >= 5 && pvIdx === 0 && !isMateScore(prevScores[pvIdx]) && Math.abs(prevScores[pvIdx]) < SCORE_REP_WIN - 100) {
          alpha = Math.max(-SCORE_INF, prevScores[pvIdx] - delta);
          beta = Math.min(SCORE_INF, prevScores[pvIdx] + delta);
        }

        while (true) {
          score = this.negamax(pos, alpha, beta, depth, false, 0, true, false);
          if (this.stopped && depth > 1) {
            roundAborted = true;
            break;
          }
          if (score <= alpha) {
            beta = (alpha + beta) >> 1;
            alpha = Math.max(-SCORE_INF, score - delta);
            delta = delta * 2;
            if (delta > 800) {
              alpha = -SCORE_INF;
              beta = SCORE_INF;
            }
          } else if (score >= beta) {
            beta = Math.min(SCORE_INF, score + delta);
            delta = delta * 2;
            if (delta > 800) {
              alpha = -SCORE_INF;
              beta = SCORE_INF;
            }
          } else {
            break;
          }
        }

        if (roundAborted) break;

        const pv = this.extractPv(0);
        if (pv.length === 0) {
          roundAborted = true;
          break;
        }
        roundCandidates.push({ move: pv[0], score, pv });
        this.excludedRootMoves.add(moveKey(pv[0]));
        prevScores[pvIdx] = score;
      }

      if (roundAborted) break;

      // 按分数降序排列各主变
      roundCandidates.sort((a, b) => b.score - a.score);
      lastCompleted = roundCandidates;
      completedDepth = depth;
      bestMove = roundCandidates[0].move;
      bestScore = roundCandidates[0].score;

      for (let i = 0; i < roundCandidates.length; i++) {
        const line = this.formatInfo(depth, i + 1, roundCandidates[i].score, roundCandidates[i].pv);
        lines.push(line);
        onInfo?.(line);
      }

      // 只有 1 个合法着法或已找到绝对最短杀棋（1 步杀）时可提前结束
      if (actualMultiPV === 1 && ((legalRootCount === 1 && depth >= 4) || bestScore >= SCORE_MATE - 1)) break;

      // 如果已经找到短杀且没有显式更高 depth 要求，或者仅剩极少时间则停止
      if (this.hardTimeMs > 0) {
        const elapsed = Date.now() - this.startTime;
        // 预测下一层时间消耗通常大于当前 2.2 倍，过半就优雅停止避免超时
        if (elapsed >= this.hardTimeMs * 0.65 && depth >= 2) break;
      }
      if (this.stopped) break;
    }

    if (bestMove === NO_MOVE && lastCompleted.length > 0) {
      bestMove = lastCompleted[0].move;
      bestScore = lastCompleted[0].score;
    }

    const bestLine = `bestmove ${moveToUci(bestMove)}`;
    lines.push(bestLine);
    return { bestmove: bestMove, lines, nodes: this.nodes, depth: completedDepth, score: bestScore };
  }

  private countLegalRootMoves(pos: Position): number {
    this.picker.initMain(pos, this.hist, 0, NO_MOVE, pos.currentInCheck);
    let cnt = 0;
    let m: number;
    while ((m = this.picker.next(pos, this.hist, 0)) !== NO_MOVE) {
      if (pos.makeMove(m)) {
        cnt++;
        pos.unmakeMove();
      }
    }
    return cnt;
  }

  private negamax(
    pos: Position,
    alpha: number,
    beta: number,
    depth: number,
    cutNode: boolean,
    ply: number,
    rootNode: boolean,
    skipNull: boolean,
  ): number {
    const pvNode = rootNode || beta - alpha > 1;
    const inCheck = pos.currentInCheck;

    this.pvLen[ply] = 0;
    if (ply > this.selDepth) this.selDepth = ply;

    // 定期检测时间/节点限制
    if ((this.nodes & 2047) === 0) {
      this.checkStop();
      if (this.stopped && !rootNode) return SCORE_DRAW;
    }

    if (ply >= MAX_PLY - 2) {
      return inCheck ? SCORE_DRAW : evaluate(pos);
    }

    // 重复局面与长将判负
    if (!rootNode) {
      const rep = pos.repetitionStatus(ply);
      if (rep !== REP_NONE) {
        if (rep === REP_LOSS) return SCORE_REP_LOSS + ply;
        if (rep === REP_WIN) return SCORE_REP_WIN - ply;
        return SCORE_DRAW;
      }

      // 六十回合自然限着（先排除已被将死可能：仅在非被将时快速判和）
      if (pos.halfmove >= 120 && !inCheck) {
        return SCORE_DRAW;
      }

      // 杀棋距离剪枝
      const mateAlpha = -SCORE_MATE + ply;
      const mateBeta = SCORE_MATE - ply - 1;
      if (alpha < mateAlpha) alpha = mateAlpha;
      if (beta > mateBeta) beta = mateBeta;
      if (alpha >= beta) return alpha;
    }

    // 深度耗尽进入静态搜索（被将军时先延伸 1 层逃将，防止水平线盲区）
    if (depth <= 0 && !inCheck) {
      return this.qsearch(pos, alpha, beta, ply);
    }
    if (depth <= 0) depth = 1;

    this.nodes++;

    // ---- 1. 置换表探测 ----
    const origAlpha = alpha;
    const ttRes = this.tt.probe(pos.keyLo, pos.keyHi, ply);
    const ttHit = !rootNode && ttRes.hit;
    const ttMove = ttRes.hit ? ttRes.move : NO_MOVE;

    if (ttHit && !pvNode && ttRes.depth >= depth && ttRes.score !== SCORE_NONE) {
      const ts = ttRes.score;
      if (
        ttRes.bound === BOUND_EXACT ||
        (ttRes.bound === BOUND_LOWER && ts >= beta) ||
        (ttRes.bound === BOUND_UPPER && ts <= alpha)
      ) {
        // 避免 TT 假性掩盖重复/长将判断：仅在非边界敏感局面直接返回
        return ts;
      }
    }

    // ---- 2. 静态评估（+ Correction History） ----
    let rawEval = SCORE_NONE;
    let staticEval = SCORE_NONE;
    if (!inCheck) {
      if (ttRes.hit && ttRes.staticEval !== SCORE_NONE) {
        rawEval = ttRes.staticEval;
      } else {
        rawEval = evaluate(pos);
      }
      staticEval = this.hist.correctEval(pos.turn, pos.pawnKeyLo, rawEval);
    }
    this.evalStack[ply] = staticEval;
    const improving =
      !inCheck && ply >= 2 && this.evalStack[ply - 2] !== SCORE_NONE && staticEval > this.evalStack[ply - 2];

    // ---- 3. 节点级前向剪枝（非 PV、非根、非被将） ----
    if (!pvNode && !inCheck && Math.abs(beta) < SCORE_REP_WIN - 100) {
      // 反向无望裁剪（Reverse Futility Pruning）
      if (depth <= 5) {
        const margin = depth * (improving ? 95 : 128);
        if (staticEval - margin >= beta) {
          return staticEval;
        }
      }

      // Razoring：低深度明显落后于 alpha 时用 QSearch 快速确认
      if (depth <= 2 && staticEval + 280 + depth * 220 <= alpha) {
        const qScore = this.qsearch(pos, alpha, alpha + 1, ply);
        if (qScore <= alpha) return qScore;
      }

      // 空着裁剪（Null Move Pruning；高深度附带验证搜索避免漏杀与 zugzwang）
      if (
        !skipNull &&
        depth >= 3 &&
        staticEval >= beta &&
        pos.hasAttackers() &&
        pos.lastMove(1) !== NO_MOVE
      ) {
        const r = 2 + (depth >> 2) + Math.min(2, Math.trunc((staticEval - beta) / 260));
        pos.makeNullMove();
        const nullScore = -this.negamax(pos, -beta, -beta + 1, depth - 1 - r, !cutNode, ply + 1, false, true);
        pos.unmakeNullMove();
        if (this.stopped) return SCORE_DRAW;
        if (nullScore >= beta) {
          if (nullScore >= SCORE_REP_WIN - MAX_PLY) return beta;
          if (depth < 10) return nullScore;
          const verifyScore = this.negamax(pos, beta - 1, beta, depth - 1 - r, false, ply, false, true);
          if (verifyScore >= beta) return verifyScore;
        }
      }
    }

    // 内部迭代降深（IIR）
    if (!rootNode && depth >= 4 && ttMove === NO_MOVE && !inCheck) {
      depth--;
    }

    // ---- 4. 遍历着法 ----
    const prev1Move = pos.lastMove(1);
    const prev1Piece = pos.lastMovedPiece(1);
    const prev1To = prev1Move !== NO_MOVE ? moveTo(prev1Move) : -1;
    const prev2Move = pos.lastMove(2);
    const prev2Piece = pos.lastMovedPiece(2);
    const prev2To = prev2Move !== NO_MOVE ? moveTo(prev2Move) : -1;

    const k1 = this.hist.getKiller(ply, 0);
    const k2 = this.hist.getKiller(ply, 1);
    const cm = prev1Piece !== 0 ? this.hist.getCounterMove(prev1Piece, prev1To) : NO_MOVE;

    const qBase = ply * QUIET_TRIED_CAP;
    const cBase = ply * CAP_TRIED_CAP;
    let quietCount = 0;
    let capCount = 0;

    this.picker.initMain(pos, this.hist, ply, ttMove, inCheck);

    let bestScore = -SCORE_INF;
    let bestMove = NO_MOVE;
    let legalMoves = 0;
    let move: number;
    const color = pos.turn;

    while ((move = this.picker.next(pos, this.hist, ply)) !== NO_MOVE) {
      const mk = moveKey(move);
      if (rootNode && this.excludedRootMoves.has(mk)) continue;

      const isCapture = moveCaptured(move) !== 0;
      const movedPiece = pos.board[moveFrom(move)];
      const isSpecialQuiet = !isCapture && (mk === k1 || mk === k2 || mk === cm);

      // 在 makeMove 之前计算一些剪枝需要的预判值（仅在非根且非被将且已有合法着法时）
      if (!rootNode && !pvNode && !inCheck && legalMoves > 0 && Math.abs(alpha) < SCORE_REP_WIN - 100 && bestScore > -SCORE_REP_WIN + 100) {
        if (!isCapture && !isSpecialQuiet) {
          // LMP（晚期着法剪枝，保留将军着法防止误剪杀棋）
          const lmpLimit = improving ? 5 + depth * depth : 3 + depth * depth;
          if (depth <= 4 && legalMoves >= lmpLimit && !pos.givesCheck(move)) {
            continue;
          }
          // Futility Pruning（静态无望剪枝，保留将军着法防止误剪杀棋）
          if (depth <= 4 && staticEval + 160 + depth * 140 <= alpha && !pos.givesCheck(move)) {
            continue;
          }
        }
        // 低深度 SEE 剪枝（避免剪掉将军着法）
        if (depth <= 5 && !pos.givesCheck(move)) {
          const threshold = isCapture ? -100 * depth : -45 * depth * depth;
          if (!seeGe(pos, move, threshold)) continue;
        }
      }

      if (!pos.makeMove(move)) continue;
      legalMoves++;

      const givesCheck = pos.currentInCheck;
      // 将军延伸（控制上限防止连续将军分支深度爆炸）
      const ext = givesCheck && ply < this.maxDepth + 6 && ply < MAX_PLY - 6 ? 1 : 0;
      const newDepth = depth - 1 + ext;

      let score: number;
      if (legalMoves === 1) {
        score = -this.negamax(pos, -beta, -alpha, newDepth, false, ply + 1, false, false);
      } else {
        // LMR（晚期着法缩减）
        let r = 0;
        if (depth >= 3 && legalMoves >= 3 && !isCapture && !inCheck && !givesCheck) {
          const dIdx = depth < 64 ? depth : 63;
          const mIdx = legalMoves < 64 ? legalMoves : 63;
          r = LMR_TABLE[dIdx][mIdx];
          if (!pvNode && depth >= 4) r++;
          if (!improving) r++;
          if (cutNode) r++;
          if (isSpecialQuiet) r--;
          const hScore = this.hist.getQuietScore(color, movedPiece, move, prev1Piece, prev1To, prev2Piece, prev2To);
          r -= Math.round(hScore / 4500);
          if (r < 0) r = 0;
          if (r >= newDepth) r = newDepth - 1;
        }

        // 零窗口探索
        score = -this.negamax(pos, -alpha - 1, -alpha, newDepth - r, true, ply + 1, false, false);

        // 若缩减搜索超过 alpha，以全深度零窗口重搜
        if (score > alpha && r > 0) {
          score = -this.negamax(pos, -alpha - 1, -alpha, newDepth, !cutNode, ply + 1, false, false);
        }

        // 若 PV 节点且落入 (alpha, beta)，以全窗口重搜
        if (score > alpha && score < beta) {
          score = -this.negamax(pos, -beta, -alpha, newDepth, false, ply + 1, false, false);
        }
      }

      pos.unmakeMove();

      if (this.stopped && !rootNode) return SCORE_DRAW;
      if (this.stopped && rootNode && legalMoves > 1) return bestScore;

      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
        if (score > alpha) {
          alpha = score;
          if (pvNode) this.recordPv(ply, move);

          if (alpha >= beta) {
            // Beta 截断：更新杀手着法、回应表与历史启发（Bonus + Malus）
            const bonus = Math.min(2000, depth * depth * 12);
            if (!isCapture) {
              this.hist.addKiller(ply, mk);
              if (prev1Piece !== 0) {
                this.hist.setCounterMove(prev1Piece, prev1To, mk);
              }
              this.hist.updateQuiet(color, movedPiece, move, bonus, prev1Piece, prev1To, prev2Piece, prev2To);
              for (let i = 0; i < quietCount; i++) {
                const qm = this.triedQuiets[qBase + i];
                const qp = pos.board[moveFrom(qm)];
                this.hist.updateQuiet(color, qp, qm, -bonus, prev1Piece, prev1To, prev2Piece, prev2To);
              }
            } else {
              this.hist.updateCapture(movedPiece, moveTo(move), moveCaptured(move), bonus);
              for (let i = 0; i < capCount; i++) {
                const cmv = this.triedCaps[cBase + i];
                this.hist.updateCapture(pos.board[moveFrom(cmv)], moveTo(cmv), moveCaptured(cmv), -bonus);
              }
            }
            break;
          }
        }
      }

      if (!isCapture && quietCount < QUIET_TRIED_CAP) {
        this.triedQuiets[qBase + quietCount++] = move;
      } else if (isCapture && capCount < CAP_TRIED_CAP) {
        this.triedCaps[cBase + capCount++] = move;
      }
    }

    // 中国象棋中无合法着法（将死或困毙）均为负！
    if (legalMoves === 0) {
      return -SCORE_MATE + ply;
    }

    // ---- 5. 写入置换表与评估修正历史（跳过路径依赖的长将分值，避免跨分支污染） ----
    const isRepScore = Math.abs(bestScore) >= SCORE_REP_WIN - MAX_PLY && !isMateScore(bestScore);
    if (!this.stopped && !isRepScore && !(rootNode && this.excludedRootMoves.size > 0)) {
      let bound: number;
      if (bestScore <= origAlpha) bound = BOUND_UPPER;
      else if (bestScore >= beta) bound = BOUND_LOWER;
      else bound = BOUND_EXACT;

      this.tt.store(pos.keyLo, pos.keyHi, bestMove, bestScore, rawEval, depth, bound, pvNode, ply);

      // 非被将、无明显战术大波动时更新 Correction History
      if (
        !inCheck &&
        (bestMove === NO_MOVE || moveCaptured(bestMove) === 0) &&
        Math.abs(bestScore) < SCORE_REP_WIN - 100 &&
        staticEval !== SCORE_NONE &&
        ((bound === BOUND_EXACT) ||
          (bound === BOUND_LOWER && bestScore > staticEval) ||
          (bound === BOUND_UPPER && bestScore < staticEval))
      ) {
        this.hist.updateCorrection(color, pos.pawnKeyLo, bestScore - staticEval, depth);
      }
    }

    return bestScore;
  }

  /** 静态搜索：处理战术吃子与逃将，避免水平线效应 */
  private qsearch(pos: Position, alpha: number, beta: number, ply: number): number {
    if ((this.nodes & 2047) === 0) {
      this.checkStop();
      if (this.stopped) return SCORE_DRAW;
    }
    this.pvLen[ply] = 0;
    if (ply > this.selDepth) this.selDepth = ply;

    const inCheck = pos.currentInCheck;
    if (ply >= MAX_PLY - 2) {
      return inCheck ? SCORE_DRAW : evaluate(pos);
    }

    const rep = pos.repetitionStatus(ply);
    if (rep !== REP_NONE) {
      if (rep === REP_LOSS) return SCORE_REP_LOSS + ply;
      if (rep === REP_WIN) return SCORE_REP_WIN - ply;
      return SCORE_DRAW;
    }

    this.nodes++;

    // TT 探测
    const origAlpha = alpha;
    const ttRes = this.tt.probe(pos.keyLo, pos.keyHi, ply);
    const ttMove = ttRes.hit ? ttRes.move : NO_MOVE;
    if (ttRes.hit && ttRes.score !== SCORE_NONE) {
      if (
        ttRes.bound === BOUND_EXACT ||
        (ttRes.bound === BOUND_LOWER && ttRes.score >= beta) ||
        (ttRes.bound === BOUND_UPPER && ttRes.score <= alpha)
      ) {
        return ttRes.score;
      }
    }

    let standPat = -SCORE_INF;
    let rawEval = SCORE_NONE;
    if (!inCheck) {
      rawEval = ttRes.hit && ttRes.staticEval !== SCORE_NONE ? ttRes.staticEval : evaluate(pos);
      standPat = this.hist.correctEval(pos.turn, pos.pawnKeyLo, rawEval);
      if (standPat >= beta) return standPat;
      if (standPat > alpha) alpha = standPat;
    }

    this.picker.initQSearch(pos, ply, ttMove, inCheck);

    let bestScore = inCheck ? -SCORE_INF : standPat;
    let bestMove = NO_MOVE;
    let legalMoves = 0;
    let move: number;

    while ((move = this.picker.next(pos, this.hist, ply)) !== NO_MOVE) {
      if (!inCheck) {
        const cap = moveCaptured(move);
        // Delta Pruning：即使白吃该子也无法接近 alpha，剪枝
        if (
          cap !== 0 &&
          alpha > -SCORE_REP_WIN + 100 &&
          standPat + SEE_VALUES[pieceType(cap)] + 200 < alpha
        ) {
          continue;
        }
        // 静态交换亏本吃子剪枝
        if (!seeGe(pos, move, 0)) continue;
      }

      if (!pos.makeMove(move)) continue;
      legalMoves++;

      const score = -this.qsearch(pos, -beta, -alpha, ply + 1);
      pos.unmakeMove();

      if (this.stopped) return SCORE_DRAW;

      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
        if (score > alpha) {
          alpha = score;
          if (alpha >= beta) {
            if (!this.stopped && (Math.abs(bestScore) < SCORE_REP_WIN - MAX_PLY || isMateScore(bestScore))) {
              this.tt.store(pos.keyLo, pos.keyHi, bestMove, bestScore, rawEval, 0, BOUND_LOWER, false, ply);
            }
            return bestScore;
          }
        }
      }
    }

    if (inCheck && legalMoves === 0) {
      return -SCORE_MATE + ply;
    }

    if (!this.stopped && (Math.abs(bestScore) < SCORE_REP_WIN - MAX_PLY || isMateScore(bestScore))) {
      const bound = bestScore <= origAlpha ? BOUND_UPPER : BOUND_EXACT;
      this.tt.store(pos.keyLo, pos.keyHi, bestMove, bestScore, rawEval, 0, bound, false, ply);
    }

    return bestScore;
  }
}

// ============================================================================
// 12. UCI 协议适配器 (uci.ts)
// ============================================================================

// WenFish UCI 协议适配器。
// 支持：uci / isready / ucinewgame / setoption / position / go / eval / perft / quit。
// 输出格式与现有 @xq/engine 的 parseInfo / parseSearch 完全兼容。

export const ENGINE_NAME = 'WenFish 1.0';
export const ENGINE_AUTHOR = 'Xiangqi Team';

export class UCIEngine {
  private readonly pos: Position;
  private readonly searcher: Searcher;
  private readonly output: (line: string) => void;
  private multiPV = 1;

  constructor(output: (line: string) => void = () => {}) {
    this.output = output;
    initEval();
    this.pos = Position.fromFen(INITIAL_FEN);
    this.searcher = new Searcher(16);
  }

  newGame(): void {
    this.searcher.newGame();
  }

  execute(rawCommand: string): void {
    const line = rawCommand.trim();
    if (!line) return;
    const tokens = line.split(/\s+/);
    const cmd = tokens[0];

    switch (cmd) {
      case 'uci':
        this.output(`id name ${ENGINE_NAME}`);
        this.output(`id author ${ENGINE_AUTHOR}`);
        this.output('option name Hash type spin default 16 min 1 max 256');
        this.output('option name MultiPV type spin default 1 min 1 max 20');
        this.output('option name Threads type spin default 1 min 1 max 1');
        this.output('uciok');
        break;

      case 'isready':
        this.output('readyok');
        break;

      case 'ucinewgame':
        this.searcher.newGame();
        break;

      case 'setoption':
        this.handleSetOption(tokens);
        break;

      case 'position':
        this.handlePosition(tokens);
        break;

      case 'go':
        this.handleGo(tokens);
        break;

      case 'eval': {
        const s = evaluate(this.pos);
        this.output(`info string static eval (stm): ${s} cp, fen: ${this.pos.toFen()}`);
        break;
      }

      case 'perft': {
        const d = Math.max(0, Math.min(6, Number(tokens[1] ?? 1) || 1));
        const t0 = Date.now();
        const nodes = perft(this.pos, d);
        this.output(`info string perft(${d}) = ${nodes} (${Date.now() - t0} ms)`);
        break;
      }

      case 'quit':
      case 'stop':
        break;

      default:
        break;
    }
  }

  private handleSetOption(tokens: string[]): void {
    const nameIdx = tokens.indexOf('name');
    const valIdx = tokens.indexOf('value');
    if (nameIdx < 0) return;
    const nameEnd = valIdx >= 0 ? valIdx : tokens.length;
    const name = tokens.slice(nameIdx + 1, nameEnd).join(' ').toLowerCase();
    const val = valIdx >= 0 ? tokens.slice(valIdx + 1).join(' ') : '';

    if (name === 'multipv') {
      const n = Number(val);
      if (Number.isFinite(n)) this.multiPV = Math.max(1, Math.min(20, Math.floor(n)));
    } else if (name === 'hash') {
      const n = Number(val);
      if (Number.isFinite(n)) this.searcher.setHashSize(n);
    }
  }

  private handlePosition(tokens: string[]): void {
    let idx = 1;
    let fen = INITIAL_FEN;
    if (tokens[idx] === 'startpos') {
      idx++;
    } else if (tokens[idx] === 'fen') {
      idx++;
      const fenParts: string[] = [];
      while (idx < tokens.length && tokens[idx] !== 'moves') {
        fenParts.push(tokens[idx++]);
      }
      if (fenParts.length > 0) fen = fenParts.join(' ');
    }

    this.pos.setFen(fen);

    if (tokens[idx] === 'moves') {
      idx++;
      while (idx < tokens.length) {
        const key = uciToMoveKey(tokens[idx++]);
        if (key === NO_MOVE) break;
        const mv = this.pos.completeMove(key);
        if (!this.pos.isPseudoLegal(mv) || !this.pos.makeMove(mv)) {
          break;
        }
      }
    }
  }

  private handleGo(tokens: string[]): void {
    const limits: SearchLimits = { multiPV: this.multiPV };
    for (let i = 1; i < tokens.length; i++) {
      const k = tokens[i];
      const next = tokens[i + 1];
      if (k === 'depth' && next !== undefined) {
        limits.depth = Number(next);
        i++;
      } else if (k === 'movetime' && next !== undefined) {
        limits.movetime = Number(next);
        i++;
      } else if (k === 'nodes' && next !== undefined) {
        limits.nodes = Number(next);
        i++;
      } else if (k === 'wtime' && next !== undefined) {
        limits.wtime = Number(next);
        i++;
      } else if (k === 'btime' && next !== undefined) {
        limits.btime = Number(next);
        i++;
      } else if (k === 'winc' && next !== undefined) {
        limits.winc = Number(next);
        i++;
      } else if (k === 'binc' && next !== undefined) {
        limits.binc = Number(next);
        i++;
      } else if (k === 'multipv' && next !== undefined) {
        limits.multiPV = Number(next);
        i++;
      }
    }

    const res = this.searcher.search(this.pos, limits, (line) => this.output(line));
    this.output(res.lines[res.lines.length - 1]);
  }
}

// ============================================================================
// 13. 客户端封装与难度档位（支持浏览器 Web Worker 与 Self-Worker 自动注册）
// ============================================================================

export interface PvLine {
  multipv: number;
  depth: number;
  /** 以走子方视角的分数（厘兵）；将杀时为 ±(30000 - 步数) */
  score: number;
  mate: number | null;
  pv: string[];
}

export interface AnalyzeResult {
  bestmove: string | null;
  lines: PvLine[];
}

export interface Level {
  id: number;
  name: string;
  desc: string;
  depth?: number;
  movetime?: number;
  multipv: number;
  /** 与最佳着法分差在该范围内的候选可以被随机选中 */
  tolerance: number;
}

export const LEVELS: Level[] = [
  { id: 1, name: '入门', desc: '刚学会走子', depth: 1, multipv: 8, tolerance: 400 },
  { id: 2, name: '初级', desc: '会基本杀法', depth: 3, multipv: 5, tolerance: 160 },
  { id: 3, name: '中级', desc: '业余爱好者', depth: 6, multipv: 3, tolerance: 60 },
  { id: 4, name: '高级', desc: '业余强手', depth: 10, multipv: 2, tolerance: 20 },
  { id: 5, name: '大师', desc: '每步约 1 秒', movetime: 1000, multipv: 1, tolerance: 0 },
  { id: 6, name: '特级', desc: '每步约 3 秒', movetime: 3000, multipv: 1, tolerance: 0 },
];

type Pending = { resolve: (lines: string[]) => void; reject: (e: Error) => void };

export function parseInfo(line: string): PvLine | null {
  if (!line.startsWith('info ') || !line.includes(' pv ')) return null;
  const t = line.split(' ');
  const get = (k: string) => {
    const i = t.indexOf(k);
    return i >= 0 ? t[i + 1] : undefined;
  };
  const si = t.indexOf('score');
  if (si < 0) return null;
  const kind = t[si + 1];
  const val = Number(t[si + 2]);
  const mate = kind === 'mate' ? val : null;
  const score = mate !== null ? (mate > 0 ? 30000 - mate : -30000 - mate) : val;
  return {
    multipv: Number(get('multipv') ?? 1),
    depth: Number(get('depth') ?? 0),
    score,
    mate,
    pv: t.slice(t.indexOf('pv') + 1),
  };
}

/** 从搜索输出中提取每个 multipv 的最后一条（最深）结果 */
export function parseSearch(lines: string[]): AnalyzeResult {
  const best = new Map<number, PvLine>();
  let bestmove: string | null = null;
  for (const l of lines) {
    const info = parseInfo(l);
    if (info && !l.includes(' bound ') && !l.includes('lowerbound') && !l.includes('upperbound')) {
      best.set(info.multipv, info);
    }
    if (l.startsWith('bestmove')) {
      const m = l.split(' ')[1];
      bestmove = m && m !== '(none)' ? m : null;
    }
  }
  return { bestmove, lines: [...best.values()].sort((a, b) => a.multipv - b.multipv) };
}

export interface EngineClientOptions {
  /** 自定义 Worker 工厂（如 Vite 下传 () => new Worker(new URL('./wenfish.ts', import.meta.url), { type: 'module' })） */
  createWorker?: () => Worker;
  /** 或直接指定单独部署的 wenfish.js URL */
  workerUrl?: string | URL;
}

/**
 * 浏览器主线程异步客户端。
 * 默认把本文件作为 ES Module Worker 加载（修改本文件后主线程与 Worker 自动同步生效）。
 * 提醒：单线程下每次搜索必须有界，不要发送 go infinite。
 */
export class EngineClient {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private seq = 0;
  private pending = new Map<number, Pending>();
  private queue: Promise<unknown> = Promise.resolve();
  onProgress?: (loaded: number, total: number) => void;
  onDownload?: (active: boolean) => void;

  private readonly createWorkerFn?: () => Worker;
  private readonly workerUrl?: string | URL;

  constructor(opts?: EngineClientOptions | string) {
    if (typeof opts === 'object' && opts !== null) {
      this.createWorkerFn = opts.createWorker;
      this.workerUrl = opts.workerUrl;
    }
  }

  init(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = new Promise<void>((resolve, reject) => {
      const w = this.createWorkerFn
        ? this.createWorkerFn()
        : new Worker(this.workerUrl ?? new URL(import.meta.url), { type: 'module' });
      this.worker = w;
      w.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'download') this.onDownload?.(m.active);
        else if (m.type === 'progress') this.onProgress?.(m.loaded, m.total);
        else if (m.type === 'ready') resolve();
        else if (m.type === 'result') {
          this.pending.get(m.id)?.resolve(m.lines);
          this.pending.delete(m.id);
        } else if (m.type === 'error') {
          const err = new Error(m.message);
          if (m.id !== undefined && this.pending.has(m.id)) {
            this.pending.get(m.id)!.reject(err);
            this.pending.delete(m.id);
          } else {
            reject(err);
          }
        }
      };
      w.onerror = (e) => reject(new Error(e.message || '引擎加载失败'));
      w.postMessage({ type: 'init' });
    });
    this.ready.catch(() => {
      this.ready = null;
      this.worker?.terminate();
      this.worker = null;
    });
    return this.ready;
  }

  /** 串行执行一批 UCI 命令，返回输出行 */
  run(commands: string[]): Promise<string[]> {
    const task = this.queue.then(async () => {
      await this.init();
      const id = ++this.seq;
      return new Promise<string[]>((resolve, reject) => {
        this.pending.set(id, { resolve, reject });
        this.worker!.postMessage({ type: 'run', id, commands });
      });
    });
    this.queue = task.catch(() => undefined);
    return task;
  }

  private positionCmd(fen: string, moves: string[]) {
    return `position fen ${fen}${moves.length ? ' moves ' + moves.join(' ') : ''}`;
  }

  async analyze(
    fen: string,
    moves: string[],
    opts: { depth?: number; movetime?: number; multipv?: number },
  ): Promise<AnalyzeResult> {
    const go = opts.movetime ? `go movetime ${opts.movetime}` : `go depth ${opts.depth ?? 12}`;
    const lines = await this.run([
      `setoption name MultiPV value ${opts.multipv ?? 1}`,
      this.positionCmd(fen, moves),
      go,
    ]);
    return parseSearch(lines);
  }

  /** 按难度选一步棋 */
  async bestMove(fen: string, moves: string[], level: Level): Promise<string | null> {
    const r = await this.analyze(fen, moves, {
      depth: level.depth,
      movetime: level.movetime,
      multipv: level.multipv,
    });
    if (!r.lines.length || level.tolerance <= 0) return r.bestmove;
    const top = r.lines[0].score;
    // 必杀或被杀时不放水
    if (Math.abs(top) > 20000) return r.bestmove;
    const cands = r.lines.filter((l) => top - l.score <= level.tolerance && l.pv.length);
    const weights = cands.map((l) => Math.exp(-(top - l.score) / Math.max(1, level.tolerance / 2)));
    let x = Math.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < cands.length; i++) {
      x -= weights[i];
      if (x <= 0) return cands[i].pv[0];
    }
    return r.bestmove;
  }

  newGame(): Promise<string[]> {
    return this.run(['ucinewgame', 'isready']);
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    this.ready = null;
  }
}

// ============================================================================
// 14. Self-Worker 自动入口（仅在浏览器 Dedicated Web Worker 中生效）
// ============================================================================

const __isDedicatedWorker =
  typeof WorkerGlobalScope !== 'undefined' &&
  typeof self !== 'undefined' &&
  self instanceof WorkerGlobalScope &&
  !('document' in self);

if (__isDedicatedWorker) {
  const ctx = self as unknown as DedicatedWorkerGlobalScope;
  let workerEngine: UCIEngine | null = null;
  let workerOut: string[] = [];

  const ensureWorkerEngine = (): UCIEngine => {
    if (!workerEngine) {
      workerEngine = new UCIEngine((line) => workerOut.push(line));
    }
    return workerEngine;
  };

  ctx.onmessage = (e: MessageEvent) => {
    const msg = e.data;
    try {
      if (msg.type === 'init') {
        ensureWorkerEngine();
        ctx.postMessage({ type: 'download', active: false });
        ctx.postMessage({ type: 'ready' });
      } else if (msg.type === 'run') {
        const eng = ensureWorkerEngine();
        workerOut = [];
        for (const c of msg.commands as string[]) eng.execute(c);
        ctx.postMessage({ type: 'result', id: msg.id, lines: workerOut });
        workerOut = [];
      }
    } catch (err) {
      ctx.postMessage({
        type: 'error',
        id: msg.id,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };
}
