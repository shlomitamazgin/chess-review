import test from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from '../app/vendor/chess.js'
import * as C from '../app/js/classify.js'
import { explain, materialSwing, forkTargets } from '../app/js/explain.js'

const cp = (v, ...pv) => ({ cp: v, pv })
const mv = (o = {}) => ({ uci: 'e2e4', color: 'w', from: 'e2', to: 'e4', piece: 'p', ...o })
const run = (before, after, o = {}) => C.classify({
  before, after, move: mv(o.move), prevDrop: 0, inBook: false, legalMoves: 20, sacrifice: () => false, ...o.ctx,
}).cls

test('win chance is symmetric and mate is decisive', () => {
  assert.equal(C.winWhite(cp(0)), 50)
  assert.ok(Math.abs(C.winWhite(cp(120)) + C.winWhite(cp(-120)) - 100) < 1e-9)
  assert.equal(C.winFor({ mate: -2 }, 'b'), 100)
})
test('classification bands', () => {
  assert.equal(run([cp(30, 'e2e4'), cp(25)], [cp(30)]), 'best')
  assert.equal(run([cp(30, 'd2d4')], [cp(20)]), 'excellent')
  assert.equal(run([cp(30, 'd2d4')], [cp(-5)]), 'good')
  assert.equal(run([cp(30, 'd2d4')], [cp(-50)]), 'inaccuracy')
  assert.equal(run([cp(30, 'd2d4')], [cp(-130)]), 'mistake')
  assert.equal(run([cp(30, 'd2d4')], [cp(-600)]), 'blunder')
})
test('black errors are measured from the black side', () => {
  assert.equal(run([cp(0, 'd7d5')], [cp(600)], { move: { color: 'b' } }), 'blunder')
  assert.equal(run([cp(0, 'd7d5')], [cp(10)], { move: { color: 'b' } }), 'excellent')
})
test('special classes', () => {
  assert.equal(run([cp(200, 'e2e4'), cp(0)], [cp(200)]), 'great')
  assert.equal(run([cp(200, 'e2e4'), cp(0)], [cp(200)], { move: { captured: 'q' }, ctx: { prevMove: { to: 'e4' } } }), 'best')
  assert.equal(run([cp(200, 'e2e4'), cp(180)], [cp(200)], { ctx: { sacrifice: () => true } }), 'brilliant')
  assert.equal(run([cp(400, 'd2d4')], [cp(20)], { ctx: { prevDrop: 30 } }), 'miss')
  assert.equal(run([cp(400, 'd2d4')], [cp(-500)], { ctx: { prevDrop: 30 } }), 'blunder')
  assert.equal(run([cp(0, 'd2d4')], [cp(0)], { ctx: { legalMoves: 1 } }), 'forced')
  assert.equal(run([cp(0, 'd2d4')], [cp(0)], { ctx: { inBook: true } }), 'book')
})
test('exchange evaluation: protected and hanging pieces', () => {
  assert.equal(C.exchangeGain(new Chess('4k3/8/8/3r4/8/8/8/3QK3 w - - 0 1'), 'd5'), 5)
  assert.equal(C.exchangeGain(new Chess('4k3/8/4p3/3r4/8/8/8/3QK3 w - - 0 1'), 'd5'), 0)
})
test('sacrifice detection', () => {
  const c = new Chess('rnbqkbnr/ppp2ppp/3p4/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4')
  const sac = c.move('Bxf7+')
  assert.equal(C.isSacrifice(c.fen(), sac), true)
  const d = new Chess(), e4 = d.move('e4')
  assert.equal(C.isSacrifice(d.fen(), e4), false)
})
test('material swing ignores even trades and sees a lost piece', () => {
  assert.equal(materialSwing('4k3/8/4p3/3n4/8/2N5/8/4K3 w - - 0 1', ['c3d5', 'e6d5', 'e1e2']).net, 0)
  assert.equal(materialSwing('4k3/8/8/3n4/8/2N5/8/4K3 w - - 0 1', ['c3d5', 'e8d7']).net, 3)
})
test('fork is found', () => {
  assert.deepEqual(forkTargets('r3k3/2N5/8/8/8/8/8/4K3 b - - 0 1', 'c7').sort(), ['k', 'r'])
})
test('explanations carry the right tag', () => {
  const fen = '4k3/8/8/3n4/8/2N5/8/4K3 w - - 0 1', c = new Chess(fen), m = c.move('Ke2')
  const r = explain({ fen, fenAfter: c.fen(), before: [cp(300, 'c3d5', 'e8d7')], after: [cp(-400, 'd5c3', 'e2e3', 'c3d5')], move: { ...m, uci: 'e1e2' }, cls: 'blunder' })
  assert.equal(r.tag, 'lostMaterial')
  const mate = explain({ fen, fenAfter: c.fen(), before: [{ mate: 2, pv: ['c3d5'] }], after: [cp(0, 'e8e7')], move: { ...m, uci: 'e1e2' }, cls: 'miss' })
  assert.equal(mate.tag, 'missedMate')
})
test('parses clocks, and a whole game reviews end to end', () => {
  const g = C.parseGame('[White "a"]\n[Black "b"]\n\n1. f3 {[%clk 0:09:58.5]} 1... e5 {[%clk 0:09:50]} 2. g4 {[%clk 0:09:40]} 2... Qh4# {[%clk 0:09:45]} 0-1')
  assert.equal(g.moves[0].clock, 598.5)
  assert.equal(g.moves[3].clock, 585)
  const evals = [[cp(30, 'e2e4'), cp(25, 'd2d4')], [cp(-60, 'e7e5'), cp(-50, 'd7d5')], [cp(-70, 'g1h3'), cp(-80, 'e2e3')], [{ mate: -1, pv: ['d8h4'] }, cp(-100, 'd7d5')], [C.terminalLine(new Chess(g.fens[4]))]]
  const r = C.reviewGame(g, evals, {})
  assert.equal(r.moves[2].cls, 'blunder')
  assert.ok(['best', 'great'].includes(r.moves[3].cls))
  assert.ok(r.black.accuracy > r.white.accuracy)
})
test('accuracy: perfect is 100, worse play scores lower, never leaves 0-100', () => {
  assert.equal(C.accuracyOf([0, 0, 0]), 100)
  assert.ok(C.accuracyOf([0, 2, 4]) > C.accuracyOf([0, 2, 30]))
  assert.equal(C.accuracyOf([90, 90]), 0)
  assert.equal(C.accuracyOf([]), null)
})
test('an even queen trade is not reported as a lost queen', () => {
  // White wins the f7 pawn and queens come off.
  const fen = '3q2k1/5p2/8/8/8/8/5Q2/5RK1 b - - 0 1', c = new Chess(fen), m = c.move('Kh8')
  const r = explain({ fen, fenAfter: c.fen(), before: [cp(400, 'd8e7', 'f2e3')], after: [cp(900, 'f2f7', 'd8d4', 'f7f2', 'd4f2', 'f1f2', 'h8g7')], move: { ...m, uci: 'g8h8' }, cls: 'inaccuracy' })
  assert.ok(!r.text.includes('מלכה'), r.text)
})
test('each kind of move picks its own sound', async () => {
  const { soundFor, SOUNDS } = await import('../app/js/sound.js')
  const want = { e4: 'move', Nxe5: 'capture', 'O-O': 'castle', 'Qxf7+': 'check', 'e8=Q': 'promote', 'Qh4#': 'end' }
  for (const [san, name] of Object.entries(want)) { assert.equal(soundFor(san), name); assert.ok(SOUNDS[name]) }
})
test('forced mates are judged by their length', () => {
  const m2 = { mate: 2, pv: ['a1a8'] }, opts = { move: { uci: 'b1b2' } }
  assert.equal(run([m2], [{ mate: 1, pv: [] }], opts), 'best')
  assert.equal(run([m2], [{ mate: 2, pv: [] }], opts), 'good')
  assert.equal(run([m2], [{ mate: 3, pv: [] }], opts), 'good')
  assert.equal(run([m2], [cp(1200)], opts), 'miss')
  assert.equal(run([{ mate: -2, pv: ['a8a1'] }], [{ mate: -2, pv: [] }], { move: { uci: 'b8b7', color: 'b' } }), 'good')
  assert.equal(run([{ mate: -4, pv: ['a1a2'] }], [{ mate: -1, pv: [] }], opts), 'good')
  assert.equal(run([{ mate: 1, pv: ['a1a8'] }], [{ over: true, win: 100 }], opts), 'best')
})
test('a clearly weaker winning move is not called best', () => {
  assert.equal(run([cp(2600, 'a1a8')], [cp(1600)], { move: { uci: 'b1b2' } }), 'excellent')
})
test('slower mate is explained', () => {
  const fen = '7k/8/8/8/8/8/R7/1R4K1 w - - 0 1', c = new Chess(fen), m = c.move('Rb3')
  const r = explain({ fen, fenAfter: c.fen(), before: [{ mate: 2, pv: ['a2a7'] }], after: [{ mate: 2, pv: [] }], move: { ...m, uci: 'b1b3' }, cls: 'good' })
  assert.match(r.text, /מט ב-2.*2 מהלכים/)
})
