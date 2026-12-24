import { Chess } from '../vendor/chess.js'
import { parseGame, reviewGame, terminalLine } from './classify.js'
import { explain } from './explain.js'
import { giveUp, started, starting, strong } from './strong.js'

const ENGINE_URL = 'vendor/stockfish/stockfish-19-lite-single.js'
export const DEPTH = { fast: 12, normal: 15, deep: 18 }
// The first pass gives a readable review within seconds; the full pass then replaces it.
const QUICK = 10
export const REVIEW_VERSION = 4

/** Turns engine lines into the stored review. Needs no engine, so rule changes also reach older reviews. */
export function buildReview(parsed, evals, book) {
  const review = reviewGame(parsed, evals, book)
  review.moves.forEach((m, i) => Object.assign(m, { san: parsed.moves[i].san, clock: parsed.moves[i].clock }, explain({
    fen: parsed.fens[i], fenAfter: parsed.fens[i + 1], before: evals[i], after: evals[i + 1], move: parsed.moves[i], cls: m.cls, opening: m.opening, prevMove: parsed.moves[i - 1],
  })))
  return { version: REVIEW_VERSION, evals, ...review }
}

/** One Stockfish worker. analyse() calls must not overlap. */
export class Engine {
  constructor(url = ENGINE_URL) {
    this.worker = new Worker(url)
    this.worker.onmessage = e => this.onLine?.(String(e.data))
    this.ready = new Promise((ok, fail) => {
      const timer = setTimeout(() => fail(new Error('המנוע לא נטען')), 45000)
      this.worker.onerror = e => { clearTimeout(timer); fail(new Error('המנוע לא נטען')); this.fail?.(new Error(e.message || 'המנוע נעצר')) }
      this.onLine = l => { if (l.startsWith('uciok')) { clearTimeout(timer); ok() } }
    })
    this.ready.catch(() => {})
    this.worker.postMessage('uci')
  }

  async analyse(fen, depth, multipv = 2, movetime = 6000) {
    const over = terminalLine(new Chess(fen))
    if (over) return [over]
    await this.ready
    const sign = fen.split(' ')[1] === 'w' ? 1 : -1
    return new Promise((ok, fail) => {
      const lines = []
      // A silently dead engine must not hang the queue. Ticks, not clock time: a sleeping phone does not tick.
      let ticks = 0
      const watch = setInterval(() => { if (++ticks > 40) this.fail?.(new Error('המנוע הפסיק להגיב')) }, 1000)
      this.fail = e => { clearInterval(watch); this.fail = null; fail(e) }
      this.onLine = l => {
        if (l.startsWith('bestmove')) { clearInterval(watch); this.fail = null; lines.length ? ok(lines.filter(Boolean)) : fail(new Error('המנוע לא החזיר תוצאה')); return }
        const m = /^info depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+) (?!lowerbound|upperbound).*? pv (.+)$/.exec(l)
        if (m) lines[m[2] - 1] = { [m[3]]: sign * m[4], depth: +m[1], pv: m[5].trim().split(/\s+/).slice(0, 10) }
      }
      this.worker.postMessage(`setoption name MultiPV value ${multipv}`)
      this.worker.postMessage(`position fen ${fen}`)
      this.worker.postMessage(`go depth ${depth} movetime ${movetime}`)
    })
  }
  stop() { this.worker.postMessage('stop') }
  quit() { this.worker.terminate() }
}

/** Reviews games one after another; the game on screen always goes first. */
export class ReviewQueue extends EventTarget {
  constructor({ book, save, depth, get }) {
    super()
    Object.assign(this, { book, save, depth, get, queue: [], partial: new Map(), current: null, engines: null, failed: new Set() })
  }
  /** Loads the engines ahead of time, so a new game does not wait for them. */
  warm() {
    // Two single-threaded engines keep a phone responsive while roughly halving the wait.
    return this.engines ??= Array.from({ length: (navigator.hardwareConcurrency || 2) >= 4 ? 2 : 1 }, () => new Engine())
  }
  /**
   * Starts the full engine beside the running queue, which switches over only once it answers.
   * It needs a few hundred MB, so a second one runs only where memory is known to be plentiful.
   */
  async prepareStrong() {
    if (this.strong || !strong.url) return
    starting(); this.proven = false
    const mine = this.strong = Array.from({ length: navigator.deviceMemory >= 8 && navigator.hardwareConcurrency >= 8 ? 2 : 1 }, () => new Engine(strong.url))
    try {
      await Promise.all(mine.map(e => e.ready))
      if (this.strong === mine) this.strongUp = true
    } catch (e) {
      console.warn('full engine did not start', e)
      if (this.strong === mine) { this.dropStrong(); giveUp() }
    }
    this.emit('engine')
  }
  dropStrong() { this.strong?.forEach(e => e.quit()); this.strong = null; this.strongUp = false }
  stopAll() { for (const e of [...this.engines || [], ...this.strong || []]) e.stop() }
  /** Pauses the reviews so a position on screen gets the engine to itself; resume() lets them go on. */
  async pause() {
    if (!this.held) {
      this.held = new Promise(r => { this.resume = () => { this.held = null; this.resume = () => {}; r() } })
      if (this.current) { this.queue.unshift(this.current); this.interrupted = true; this.stopAll() }
    }
    while (this.reviewing) await new Promise(r => setTimeout(r, 15))
  }
  resume() {}
  /** Answers one position with the strongest engine that is up. A newer question cuts the older one short. */
  async think(fen, multipv = 1, movetime = 1200) {
    const mine = this.asked = Symbol()
    await this.pause()
    if (this.thinking) { this.stopAll(); await this.thinking.catch(() => {}) }
    if (this.asked !== mine) return null
    const run = async () => {
      if (this.strongUp) {
        try { return await this.strong[0].analyse(fen, 22, multipv, movetime) }
        catch (e) { console.warn('full engine failed', e); this.dropStrong(); giveUp(); this.emit('engine') }
      }
      return this.warm()[0].analyse(fen, 20, multipv, movetime)
    }
    const job = this.thinking = run()
    try { return await job } finally { if (this.thinking === job) this.thinking = null }
  }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })) }
  add(games) {
    for (const g of games) if (!this.has(g.uuid) && !this.failed.has(g.uuid)) this.queue.push(g)
    this.pump()
  }
  has(uuid) { return this.current?.uuid === uuid || this.queue.some(g => g.uuid === uuid) }
  prioritise(game) {
    this.failed.delete(game.uuid)
    this.front = game.uuid
    if (this.current?.uuid === game.uuid) return
    this.queue = [game, ...this.queue.filter(g => g.uuid !== game.uuid)]
    if (this.current) { this.queue.splice(1, 0, this.current); this.interrupted = true; this.stopAll() }
    this.pump()
  }
  clear() { this.queue = []; this.interrupted = true; this.stopAll(); this.partial.clear() }
  /** The game on screen first, then a quick pass for every game that has none, then the full passes. */
  take() {
    let i = this.queue.findIndex(g => g.uuid === this.front)
    if (i < 0) i = this.queue.findIndex(g => !this.get(g.uuid))
    return this.queue.splice(Math.max(0, i), 1)[0]
  }
  progress(uuid) { const p = this.partial.get(uuid); return p ? p.evals.filter(Boolean).length / p.evals.length : 0 }

  async pump() {
    if (this.running) return
    this.running = true
    while (this.queue.length) {
      if (this.held) { await this.held; continue }
      const game = this.current = this.take()
      this.interrupted = false
      this.reviewing = true
      try {
        const review = await this.review(game).finally(() => { this.reviewing = false })
        if (review) { await this.save(game.uuid, review); this.partial.delete(game.uuid); this.queue = this.queue.filter(g => g.uuid !== game.uuid); if (review.quick) this.queue.unshift(game); this.emit('done', { uuid: game.uuid }) }
      } catch (err) {
        console.error('review failed', game.uuid, err)
        if (this.using && this.strong) {
          // The full engine broke down: carry on with the light one instead of losing the game.
          this.dropStrong(); giveUp(); this.partial.delete(game.uuid); this.queue.unshift(game)
          this.current = null; this.emit('engine')
          continue
        }
        this.failed.add(game.uuid)
        this.engines?.forEach(e => e.quit()); this.engines = null
        this.emit('failed', { uuid: game.uuid, message: err.message })
      }
      this.current = null
    }
    this.running = false
    this.emit('idle')
  }

  async review(game) {
    const quick = !this.get(game.uuid), full = !quick && !!this.strongUp
    const engines = full ? this.strong : this.warm()
    this.using = full
    const parsed = parseGame(game.pgn), n = parsed.fens.length, depth = quick ? QUICK : DEPTH[this.depth()]
    let p = this.partial.get(game.uuid)
    if (!p || p.depth !== depth || p.full !== full) this.partial.set(game.uuid, p = { depth, full, evals: Array(n).fill(null) })
    const share = Math.ceil(n / engines.length)
    // Each engine takes a consecutive stretch so its hash table stays useful.
    const jobs = await Promise.allSettled(engines.map(async (engine, k) => {
      for (let i = k * share; i < Math.min(n, (k + 1) * share); i++) {
        if (this.interrupted) return
        if (p.evals[i]) continue
        const lines = await engine.analyse(parsed.fens[i], depth)
        if (this.interrupted) return // stopped early, so the result is too shallow to keep
        p.evals[i] = lines
        if (full && !this.proven) { this.proven = true; started() }
        this.emit('progress', { uuid: game.uuid, value: this.progress(game.uuid) })
      }
    }))
    const bad = jobs.find(j => j.status === 'rejected')
    if (bad) throw bad.reason
    if (p.evals.some(e => !e)) return null
    return { ...buildReview(parsed, p.evals, this.book), quick, engine: full ? 'full' : 'lite', depth }
  }
}
