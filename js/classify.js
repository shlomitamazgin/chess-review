// Pure review logic: win chances, accuracy and move classification. No DOM, no engine.
// An engine "line" is {cp|mate, pv:[uci]} from White's point of view, or {over:true, win} for a finished game.
import { Chess } from '../vendor/chess.js'

export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
export const CLASSES = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'forced', 'inaccuracy', 'miss', 'mistake', 'blunder']
export const ERRORS = ['inaccuracy', 'miss', 'mistake', 'blunder']
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

export const bookKey = fen => fen.split(' ').slice(0, 3).join(' ')
export const toUci = m => m.from + m.to + (m.promotion || '')
export const fromUci = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })
const clamp = (x, a, b) => Math.max(a, Math.min(b, x))

/** White's expected score, 0-100. */
export function winWhite(line) {
  if (line.over) return line.win
  if (line.mate != null) return line.mate > 0 ? 100 : 0
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamp(line.cp, -1500, 1500))) - 1)
}
export const winFor = (line, color) => color === 'w' ? winWhite(line) : 100 - winWhite(line)

/**
 * Accuracy of a set of moves from the win chance each one gave away. chess.com's formula is private; this
 * one was fitted to 54 of its published scores (tools/fit.mjs) and lands within about 3.5 points on average.
 */
export function accuracyOf(drops) {
  if (!drops.length) return null
  const kept = drops.reduce((s, d) => s + 100 * Math.exp(-0.1 * Math.max(0, d)), 0) / drops.length
  return clamp(1.214 * kept - 19.9, 0, 100)
}

/** A finished position needs no engine. Returns null while the game goes on. */
export function terminalLine(chess) {
  if (chess.isCheckmate()) return { over: true, win: chess.turn() === 'w' ? 0 : 100, pv: [] }
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return { over: true, win: 50, pv: [] }
  return null
}

export function parseGame(pgn) {
  const c = new Chess()
  c.loadPgn(pgn)
  const headers = c.getHeaders()
  const moves = c.history({ verbose: true })
  const start = moves[0]?.before || headers.FEN || START
  const clocks = new Map(c.getComments().map(x => [x.fen, clockSeconds(x.comment ?? '')]))
  return {
    headers,
    fens: [start, ...moves.map(m => m.after)],
    moves: moves.map(m => ({ san: m.san, uci: toUci(m), color: m.color, from: m.from, to: m.to, piece: m.piece, captured: m.captured, clock: clocks.get(m.after) ?? null })),
  }
}
export function clockSeconds(comment) {
  const m = /\[%clk (\d+):(\d+):([\d.]+)\]/.exec(comment)
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : null
}

/** What the side to move wins by exchanging on `square` (static exchange evaluation, legal moves only). */
export function exchangeGain(chess, square) {
  const target = chess.get(square)
  if (!target || target.type === 'k') return 0
  const caps = chess.moves({ verbose: true }).filter(m => m.to === square && m.captured)
  if (!caps.length) return 0
  const m = caps.sort((a, b) => VALUE[a.piece] - VALUE[b.piece])[0]
  chess.move(m)
  const gain = VALUE[target.type] - exchangeGain(chess, square)
  chess.undo()
  return Math.max(0, gain)
}

/** True if the moved piece itself is offered for at least two points more than it took. */
export function isSacrifice(fenAfter, move) {
  const c = new Chess(fenAfter), p = c.get(move.to)
  if (!p || p.color !== move.color || p.type === 'p' || p.type === 'k') return false
  return exchangeGain(c, move.to) - (move.captured ? VALUE[move.captured] : 0) >= 2
}

/** Moves until `color` mates, 0 when it is already mate, null when no mate is in sight. */
export function mateFor(line, color) {
  if (line.over) return line.win === (color === 'w' ? 100 : 0) ? 0 : null
  return line.mate != null && line.mate > 0 === (color === 'w') ? Math.abs(line.mate) : null
}
/**
 * Win chances cannot tell a mate in 2 from a mate in 5, so forced mates are compared by length.
 * Returns {kind: slower|missed|sooner, was, now}, or null when the move kept the shortest mate.
 */
export function mateChange(before, after, me) {
  const them = me === 'w' ? 'b' : 'w'
  const was = mateFor(before, me), now = mateFor(after, me)
  if (was != null) {
    if (now == null) return { kind: 'missed', was }
    return now > was - 1 ? { kind: 'slower', was, now } : null
  }
  const theirs = mateFor(before, them), left = mateFor(after, them)
  return theirs != null && left != null && left < theirs ? { kind: 'sooner', was: theirs, now: left } : null
}
/** True when the played move is worth as much as the engine's own choice. */
function asGood(best, after, me) {
  const sign = me === 'w' ? 1 : -1
  if (best.cp != null && after.cp != null) return (after.cp - best.cp) * sign >= -5
  return Math.abs(winFor(best, me) - winFor(after, me)) < 0.01
}

export function classify({ before, after, move, prevMove, prevDrop, inBook, legalMoves, sacrifice }) {
  const best = before[0], second = before[1], me = move.color
  const wBest = winFor(best, me)
  const isBest = best.pv?.[0] === move.uci
  const drop = isBest ? 0 : Math.max(0, wBest - winFor(after[0], me))
  const wAfter = winFor(after[0], me)
  const mate = isBest ? null : mateChange(best, after[0], me)
  let cls
  if (inBook) cls = 'book'
  else if (legalMoves === 1) cls = 'forced'
  else if (mate && drop < 10) cls = mate.kind === 'missed' && mate.was <= 5 ? 'miss' : 'good'
  else if (drop < 2) {
    const wSecond = second ? winFor(second, me) : wBest
    // Taking the piece that just moved is the obvious reply, not a find.
    const obvious = move.captured && prevMove?.to === move.to
    if (sacrifice() && wAfter >= 50 && wSecond < 90) cls = 'brilliant'
    else if (isBest && wBest - wSecond >= 10 && wSecond < 90 && wAfter >= 40 && !obvious) cls = 'great'
    else cls = isBest || asGood(best, after[0], me) ? 'best' : 'excellent'
  } else if (drop < 5) cls = 'good'
  else if (drop < 10) cls = 'inaccuracy'
  // The opponent just erred and the chance was let go, without ending up worse than before it.
  else if (prevDrop >= 10 && wAfter >= wBest - prevDrop - 5) cls = 'miss'
  else cls = drop < 20 ? 'mistake' : 'blunder'
  return { cls, drop }
}

export function phaseOf(fen, ply) {
  let material = 0
  for (const ch of fen.split(' ')[0].toLowerCase()) if ('nbrq'.includes(ch)) material += VALUE[ch]
  if (material <= 24) return 'endgame'
  return ply < 20 ? 'opening' : 'middlegame'
}

/** game = parseGame(...), evals = one array of engine lines per position. */
export function reviewGame(game, evals, book) {
  let opening = null, bookOpen = true
  const moves = []
  game.moves.forEach((m, i) => {
    const fenAfter = game.fens[i + 1]
    const entry = book[bookKey(fenAfter)]
    bookOpen = bookOpen && entry !== undefined
    if (bookOpen && entry) opening = entry
    const { cls, drop } = classify({
      before: evals[i], after: evals[i + 1], move: m, prevMove: game.moves[i - 1], prevDrop: moves[i - 1]?.drop ?? 0,
      inBook: bookOpen, legalMoves: new Chess(game.fens[i]).moves().length, sacrifice: () => isSacrifice(fenAfter, m),
    })
    moves.push({ cls, drop, opening: cls === 'book' ? opening : undefined, color: m.color, phase: phaseOf(game.fens[i], i) })
  })
  const side = color => {
    const mine = moves.filter(m => m.color === color)
    const phases = {}
    for (const p of ['opening', 'middlegame', 'endgame']) {
      phases[p] = accuracyOf(mine.filter(m => m.phase === p).map(m => m.drop))
    }
    return {
      accuracy: accuracyOf(mine.map(m => m.drop)), phases,
      counts: Object.fromEntries(CLASSES.map(c => [c, mine.filter(m => m.cls === c).length])),
    }
  }
  return { opening, moves, white: side('w'), black: side('b') }
}
