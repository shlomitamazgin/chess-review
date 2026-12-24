import { Chess } from '../vendor/chess.js'
import { CLASSES, ERRORS, fromUci, mateChange, parseGame, terminalLine, toUci, winFor, winWhite, VALUE } from './classify.js'
import { LABEL, TAG_LABEL, evalText, explain, ltr, pretty, sanLine } from './explain.js'
import { REVIEW_VERSION, ReviewQueue, buildReview } from './engine.js'
import { REASON, fetchGames, fetchRecent, loadGames, loadReviews, saveGames, saveReview, settings } from './data.js'
import { ReviewBoard } from './board.js'
import { loadStrong, onMobileData, removeStrong, strong } from './strong.js'
import { play, soundFor, unlock } from './sound.js'

const app = document.getElementById('app')
const $ = (s, el = app) => el.querySelector(s)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`)
const COLOR = { brilliant: '#1baca6', great: '#5b8baf', best: '#81b64c', excellent: '#81b64c', good: '#95b776', book: '#a88865', forced: '#96af8b', inaccuracy: '#e0aa1b', miss: '#ee6b55', mistake: '#e58f2a', blunder: '#fa412d' }
const GLYPH = { brilliant: '!!', great: '!', best: '★', excellent: '✦', good: '✓', book: '▤', forced: '→', inaccuracy: '?!', miss: '✕', mistake: '?', blunder: '??' }
const badge = c => `<span class="badge" style="background:${COLOR[c]}" aria-hidden="true">${GLYPH[c]}</span>`
const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`
const I = { back: 'M9 5l7 7-7 7', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4', chart: 'M5 20V11M12 20V4M19 20v-6', sync: 'M20 11a8 8 0 10-2 6M20 4v7h-7', first: 'M18 5l-7 7 7 7M6 5v14', prev: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', key: 'M5 5l7 7-7 7M18 5v14', flip: 'M7 20V5M3 9l4-4 4 4M17 4v15M13 15l4 4 4-4' }
const TIME = { bullet: 'בולט', blitz: 'בליץ', rapid: 'ראפיד', daily: 'יומי' }
const PHASE = { opening: 'פתיחה', middlegame: 'אמצע משחק', endgame: 'סיום' }
const pct = x => x == null ? '—' : x.toFixed(1)

const S = { user: settings.get('user', ''), games: [], reviews: new Map(), syncing: false, error: '', fresh: null }
let queue, view = null

function toast(text) {
  const t = document.getElementById('toast')
  t.textContent = text; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2800)
}
const openingName = o => o ? o.replace(/^\S+ /, '') : ''
const mySide = (g, r) => g.color === 'w' ? r.white : r.black
const opponent = g => g.color === 'w' ? g.black : g.white
const dateOf = g => new Date(g.end * 1000).toLocaleDateString('he-IL', { day: 'numeric', month: 'short' })
const clockText = s => s == null ? '' : s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

// ---------- sync ----------
const needsWork = id => { const r = S.reviews.get(id); return !r || r.quick || (queue.strongUp && r.engine !== 'full') }
function engineChanged() {
  if (strong.state === 'ready') queue.strongUp ? queueMissing() : queue.prepareStrong()
  view?.refresh?.()
}
function queueMissing() {
  if (settings.get('auto', true)) queue.add(S.games.filter(g => needsWork(g.uuid)))
}
/** Looks for a game that has just ended and puts it ahead of everything else. */
async function checkNew() {
  if (!S.user || document.hidden || checkNew.busy) return
  checkNew.busy = true
  try {
    const user = S.user, known = new Set(S.games.map(g => g.uuid)), newest = S.games[0]?.end || 0
    const found = (await fetchRecent(user)).filter(g => !known.has(g.uuid) && g.end >= newest).sort((a, b) => a.end - b.end)
    if (user !== S.user || !found.length) return
    await saveGames(found)
    S.games = await loadGames(user); S.fresh = found.at(-1).uuid
    found.slice(-5).forEach(g => queue.prioritise(g))
    queueMissing(); view?.refresh?.()
    if (location.hash.startsWith('#/g/')) toast('משחק חדש נוסף לרשימה')
  } catch { /* offline: the next check tries again */ } finally { checkNew.busy = false }
}
async function sync(quiet) {
  if (S.syncing) return
  S.syncing = true; S.error = ''; view?.refresh?.()
  const user = S.user
  try {
    const games = await fetchGames(user, settings.get('count', 50))
    if (user !== S.user) return
    await saveGames(games)
    S.games = await loadGames(user)
    if (!quiet) toast('הרשימה מעודכנת')
  } catch (e) { S.error = e.message } finally { S.syncing = false }
  queueMissing(); view?.refresh?.()
}

// ---------- screens ----------
function setup() {
  app.innerHTML = `<form class="setup"><img src="icons/192.png" alt=""><h1>סקירת משחקים</h1>
    <p class="dim">כל המשחקים שלך מ-chess.com, עם הסבר לכל מהלך. בלי סיסמה, רק שם משתמש.</p>
    <input type="text" class="ltr" name="user" aria-label="שם משתמש ב-chess.com" placeholder="שם משתמש" autocapitalize="none" autocomplete="username" autocorrect="off" spellcheck="false" required>
    <button class="primary wide">הצגת המשחקים שלי</button><p class="error" role="alert"></p></form>`
  $('form').onsubmit = async e => {
    e.preventDefault()
    const b = $('button'), name = $('input').value.trim().toLowerCase()
    if (!name) return
    b.disabled = true; b.textContent = 'מחפש משחקים…'; $('.error').textContent = ''
    try {
      const games = await fetchGames(name, settings.get('count', 50))
      if (!games.length) throw new Error('לא נמצאו משחקים שהסתיימו למשתמש הזה.')
      await saveGames(games)
      S.user = name; settings.set('user', name); S.games = await loadGames(name)
      queueMissing(); location.hash = '#/'; route()
    } catch (err) { $('.error').textContent = err.message; b.disabled = false; b.textContent = 'הצגת המשחקים שלי' }
  }
}

function gameRow(g) {
  const r = S.reviews.get(g.uuid), o = opponent(g), p = queue.progress(g.uuid)
  let side = '<span class="pill">בתור</span>'
  if (r) { const m = mySide(g, r); side = `<strong>${pct(m.accuracy)}</strong><span class="pill">${m.counts.blunder + m.counts.mistake + m.counts.miss} טעויות</span>` }
  else if (queue.failed.has(g.uuid)) side = '<span class="pill">נכשל, אפשר לפתוח שוב</span>'
  else if (queue.current?.uuid === g.uuid) side = `<span class="pill">${Math.round(p * 100)}%</span><div class="bar"><i style="width:${p * 100}%"></i></div>`
  else if (!queue.has(g.uuid)) side = '<span class="pill">לסקירה</span>'
  return `<a class="game" href="#/g/${g.uuid}" data-id="${g.uuid}"><span class="res ${g.outcome}" title="${{ win: 'ניצחון', loss: 'הפסד', draw: 'תיקו' }[g.outcome]}">${{ win: '+', loss: '−', draw: '=' }[g.outcome]}</span>
    <span><b class="ltr">${esc(o.name)}</b> <span class="dim small">(${o.rating})</span><span class="sub">${TIME[g.timeClass] || ''} · ${REASON[g.reason] || ''} · ${dateOf(g)}${r?.opening ? ` · <span class="ltr">${esc(openingName(r.opening))}</span>` : ''}</span></span>
    <span class="acc">${side}</span></a>`
}
function list() {
  const draw = () => {
    const done = S.games.filter(g => S.reviews.has(g.uuid)).length
    const quick = S.games.some(g => needsWork(g.uuid))
    const loading = strong.state === 'loading' && strong.progress ? ` מוריד את המנוע החזק, פעם אחת בלבד: ${strong.progress}%.` : ''
    const fresh = S.games.find(g => g.uuid === S.fresh)
    const status = S.error || (S.syncing ? 'בודק אם יש משחקים חדשים…' : done < S.games.length ? `${done} מתוך ${S.games.length} סקירות מוכנות. השאר בדרך, כל עוד האפליקציה פתוחה.` : quick ? 'כל הסקירות מוכנות. מדייק אותן ברקע.' : `כל ${done} המשחקים נותחו.`)
    app.innerHTML = `<header><h1>המשחקים שלי</h1>
      <button class="icon" data-a="sync" aria-label="עדכון משחקים" ${S.syncing ? 'disabled' : ''}>${icon(I.sync)}</button>
      <a class="icon" href="#/trends" aria-label="הדפוסים שלי" style="color:inherit">${icon(I.chart)}</a>
      <a class="icon" href="#/settings" aria-label="הגדרות" style="color:inherit">${icon(I.gear)}</a></header>
      <div class="status" role="status">${esc(status + loading)}</div>${fresh ? `<div class="pad" style="padding-bottom:0"><a class="fresh" href="#/g/${fresh.uuid}"><span><b>המשחק האחרון שלך</b><br>נגד <span class="ltr">${esc(opponent(fresh).name)}</span></span><span>${S.reviews.has(fresh.uuid) ? 'לסקירה' : 'כמעט מוכן'}</span></a></div>` : ''}${S.games.map(gameRow).join('')}`
    $('[data-a=sync]').onclick = () => { checkNew(); sync() }
  }
  draw()
  return { refresh: draw, progress: id => { const el = $(`[data-id="${id}"]`), g = S.games.find(x => x.uuid === id); if (el && g) el.outerHTML = gameRow(g) } }
}

function graph(r, ply) {
  const n = r.evals.length, x = i => (i / Math.max(1, n - 1) * 300).toFixed(1), y = i => (100 - winWhite(r.evals[i][0])).toFixed(1)
  const pts = r.evals.map((_, i) => `${x(i)},${y(i)}`).join(' ')
  const dots = r.moves.map((m, i) => ['brilliant', 'great', 'miss', 'mistake', 'blunder'].includes(m.cls) ? `<ellipse cx="${x(i + 1)}" cy="${y(i + 1)}" rx="2.4" ry="5" fill="${COLOR[m.cls]}"/>` : '').join('')
  return `<svg class="graph" viewBox="0 0 300 100" preserveAspectRatio="none" role="img" aria-label="גרף היתרון לאורך המשחק"><polygon points="0,100 ${pts} 300,100" fill="#f3f1ee"/><line x1="0" x2="300" y1="50" y2="50" stroke="#8a857e" stroke-width="1" vector-effect="non-scaling-stroke"/>${dots}${ply == null ? '' : `<line class="cursor" x1="${x(ply)}" x2="${x(ply)}" y1="0" y2="100" stroke="#81b64c" stroke-width="2.5" vector-effect="non-scaling-stroke"/>`}</svg>`
}

function report(g) {
  let lock
  const wake = async () => { try { lock = await navigator.wakeLock?.request('screen') } catch { /* optional */ } }
  const draw = () => {
    const r = S.reviews.get(g.uuid)
    const head = `<header><a class="icon" href="#/" aria-label="חזרה לרשימה" style="color:inherit">${icon(I.back)}</a><h1>סקירת המשחק</h1><a class="small" href="${esc(g.url)}" target="_blank" rel="noopener">chess.com</a></header>`
    const names = `<div class="name ltr">${esc(g.white.name)}</div><div class="name ltr">${esc(g.black.name)}</div>`
    if (!r) {
      const p = queue.progress(g.uuid), failed = queue.failed.has(g.uuid)
      app.innerHTML = `${head}<div class="pad"><div class="card"><div class="vs">${names}</div></div><div class="card" style="text-align:center"><h2>${failed ? 'הניתוח נכשל' : 'מנתח את המשחק'}</h2>
        ${failed ? '<button class="primary">ניסיון נוסף</button>' : `<div class="bar" role="progressbar" aria-valuenow="${Math.round(p * 100)}"><i style="width:${p * 100}%"></i></div><p class="dim"><span class="pc">${Math.round(p * 100)}</span>% · כדאי להשאיר את המסך פתוח</p>`}</div></div>`
      if (failed) $('.primary').onclick = () => { queue.prioritise(g); draw() }
      return
    }
    if (!r.quick) lock?.release?.()
    const rows = CLASSES.filter(c => c !== 'forced' || r.white.counts[c] + r.black.counts[c]).map(c => `<tr><td>${badge(c)} ${LABEL[c]}</td><td style="color:${COLOR[c]}">${r.white.counts[c]}</td><td style="color:${COLOR[c]}">${r.black.counts[c]}</td></tr>`).join('')
    const phases = Object.keys(PHASE).map(p => `<tr><td>${PHASE[p]}</td><td>${pct(r.white.phases[p])}</td><td>${pct(r.black.phases[p])}</td></tr>`).join('')
    app.innerHTML = `${head}<div class="pad"><div class="card">${graph(r)}</div>
      <div class="card"><div class="vs">${names}<div><span class="num w">${pct(r.white.accuracy)}</span></div><div><span class="num b">${pct(r.black.accuracy)}</span></div></div>
      <p class="dim small" style="text-align:center;margin:8px 0 0">${r.quick ? 'דיוק ראשוני, מתעדכן בעוד רגע' : 'דיוק'}${g.official ? ` · ב-chess.com: <span class="ltr">${pct(g.official.white)} / ${pct(g.official.black)}</span>` : ''}</p></div>
      <div class="card"><table><thead><tr><th>מהלכים</th><th>לבן</th><th>שחור</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="card"><table><thead><tr><th>דיוק לפי שלב</th><th>לבן</th><th>שחור</th></tr></thead><tbody>${phases}</tbody></table>
      <p class="small dim" style="margin:8px 4px 0">מנוע: <span class="ltr">Stockfish 19${r.engine === 'full' ? '' : ' Lite'}</span> · עומק ${r.depth}</p>
      ${r.opening ? `<p class="small dim" style="margin:8px 4px 0">פתיחה: <span class="ltr">${esc(openingName(r.opening))}</span></p>` : ''}</div></div>
      <div class="foot"><button class="primary wide">התחלת הסקירה</button></div>`
    $('.foot button').onclick = () => { location.hash = `#/g/${g.uuid}/1` }
  }
  if (S.fresh === g.uuid) S.fresh = null
  if (needsWork(g.uuid)) { queue.prioritise(g); wake() }
  draw()
  return {
    refresh: draw, close: () => lock?.release?.(),
    progress: id => { if (id !== g.uuid || !$('.pc')) return; const p = Math.round(queue.progress(id) * 100); $('.pc').textContent = p; $('.bar i').style.width = p + '%' },
  }
}

function moves(g, startPly, startRetry) {
  let r = S.reviews.get(g.uuid)
  const game = parseGame(g.pgn), n = game.moves.length
  let ply = Math.min(n, Math.max(0, startPly)), flipped = g.color === 'b', mode = 'game', line = null, token = 0
  const isKey = i => ['brilliant', 'great', 'miss', 'mistake', 'blunder'].includes(r.moves[i - 1]?.cls)
  app.innerHTML = `<div class="review"><header><a class="icon" href="#/g/${g.uuid}" aria-label="חזרה לסיכום" style="color:inherit">${icon(I.back)}</a><h1><span class="ltr">${esc(opponent(g).name)}</span></h1>
    <button class="icon" data-a="flip" aria-label="היפוך הלוח">${icon(I.flip)}</button></header>
    <div class="coach" aria-live="polite"></div><div class="pl" data-p="top"></div>
    <div class="boardrow"><div class="evalbar"><i></i></div><div class="board"><div class="cb"></div><span class="badge sqbadge"></span></div></div>
    <div class="pl" data-p="bottom"></div><div class="actions"></div>
    <div class="gwrap">${graph(r, ply)}</div>
    <div class="strip">${game.moves.map((m, i) => `${i % 2 ? '' : `<span>${i / 2 + 1}.</span>`}<button data-ply="${i + 1}" style="${['good', 'excellent', 'best', 'book', 'forced'].includes(r.moves[i].cls) ? '' : `color:${COLOR[r.moves[i].cls]}`}">${pretty(m.san)}</button>`).join('')}</div>
    <nav class="nav"><button data-a="first" aria-label="להתחלה">${icon(I.first)}</button><button data-a="prev" aria-label="מהלך קודם">${icon(I.prev)}</button><button data-a="next" aria-label="מהלך הבא">${icon(I.next)}</button><button data-a="key" aria-label="לרגע המכריע הבא">${icon(I.key)}</button><button data-a="report" aria-label="סיכום">${icon(I.chart)}</button></nav></div>`
  const board = new ReviewBoard($('.cb'), $('.sqbadge'), flipped)

  const coach = (top, text) => { $('.coach').innerHTML = `<div class="top">${top}</div><p>${text}</p>`; $('.coach').scrollTop = 0 }
  const actions = list => {
    $('.actions').innerHTML = list.map((a, i) => `<button class="${a.go ? 'go' : ''}" data-i="${i}">${a.label}</button>`).join('')
    $('.actions').querySelectorAll('button').forEach(b => b.onclick = list[b.dataset.i].run)
  }
  const bar = w => { $('.evalbar').classList.toggle('flip', flipped); $('.evalbar i').style.height = w + '%' }
  const players = () => {
    for (const [pos, c] of [['top', flipped ? 'w' : 'b'], ['bottom', flipped ? 'b' : 'w']]) {
      const p = c === 'w' ? g.white : g.black
      let clock = null
      for (let i = ply - 1; i >= 0 && clock == null; i--) if (game.moves[i].color === c) clock = game.moves[i].clock
      $(`[data-p=${pos}]`).innerHTML = `<i class="dot ${c}"></i><b class="ltr">${esc(p.name)}</b><span class="dim">${p.rating}</span>${clock == null || g.timeClass === 'daily' ? '' : `<span class="clock ltr">${clockText(clock)}</span>`}`
    }
  }

  const paint = () => app.querySelectorAll('.strip [data-ply]').forEach((b, i) => { const c = r.moves[i].cls; b.style.color = ['good', 'excellent', 'best', 'book', 'forced'].includes(c) ? '' : COLOR[c] })
  let heard = null
  function show(animate = true) {
    // Sound follows real steps only, not redraws of the same position.
    if (animate && heard !== ply) play(ply ? soundFor(game.moves[ply - 1].san) : 'move')
    heard = ply
    const latest = S.reviews.get(g.uuid)
    if (latest !== r) { r = latest; paint() }
    token++; mode = 'game'; board.input(null); queue.resume()
    const m = game.moves[ply - 1], v = r.moves[ply - 1], ev = r.evals[ply][0], best = ply ? r.evals[ply - 1][0].pv?.[0] : null
    const wrong = m && best && best !== m.uci && ['good', ...ERRORS].includes(v.cls)
    board.set(game.fens[ply], { animate, last: m && [m.from, m.to], cls: v?.cls, color: COLOR[v?.cls], glyph: GLYPH[v?.cls], arrow: wrong ? best : null })
    bar(winWhite(ev)); players()
    if (!m) coach('עמדת הפתיחה', 'החצים למטה מתקדמים מהלך-מהלך. הכפתור עם הקו מדלג לרגע המכריע הבא.')
    else {
      const who = m.color === g.color ? '' : '<span class="small" style="color:#6b665f">היריב</span>'
      const bestSan = wrong ? sanLine(game.fens[ply - 1], [best])[0] : null
      coach(`${badge(v.cls)}<span>${pretty(m.san)} · ${LABEL[v.cls]}</span>${who}<span class="ev ltr">${evalText(ev)}</span>`,
        esc(v.text) + (bestSan ? ` <b>עדיף היה ${pretty(bestSan)}.</b>` : ''))
    }
    const a = []
    if (wrong && ERRORS.includes(v.cls) && m.color === g.color) a.push({ label: 'ניסיון חוזר', go: true, run: retry })
    if (wrong) a.push({ label: 'ההמשך הטוב', run: () => playLine(ply - 1, r.evals[ply - 1][0].pv) })
    if (wrong) a.push({ label: 'תשובות היריב', run: () => explore(game.fens[ply - 1], m.color, null, r.evals[ply - 1]) })
    else if (ev.pv?.length && !ev.over) a.push({ label: 'ההמשך הצפוי', run: () => playLine(ply, ev.pv) }, ...(m ? [{ label: 'מה אם…', run: () => explore(game.fens[ply], m.color, [m.from, m.to]) }] : []))
    actions(a)
    $('.gwrap').innerHTML = graph(r, ply)
    $('.strip .on')?.classList.remove('on')
    const cur = $(`.strip [data-ply="${ply}"]`), strip = $('.strip')
    cur?.classList.add('on')
    strip.scrollTo({ left: cur ? cur.offsetLeft - strip.offsetLeft - strip.clientWidth / 2 + cur.offsetWidth / 2 : 0, behavior: 'smooth' })
    history.replaceState(null, '', `#/g/${g.uuid}/${ply}`)
  }

  function playLine(from, pv) {
    token++; mode = 'line'; board.input(null)
    const c = new Chess(game.fens[from]), steps = [{ fen: c.fen() }]
    for (const u of pv) { try { const m = c.move(fromUci(u)); steps.push({ fen: c.fen(), m }) } catch { break } }
    line = { steps, i: 1, from }
    showLine()
  }
  function showLine() {
    const { steps, i, from } = line, s = steps[i]
    if (line.heard !== i) play(s.m ? soundFor(s.m.san) : 'move')
    line.heard = i; heard = null
    board.set(s.fen, { animate: true, last: s.m && [s.m.from, s.m.to], color: '#81b64c' })
    bar(winWhite(r.evals[from][0]))
    coach(`<span>המשך המנוע</span><span class="ev ltr">${evalText(r.evals[from][0])}</span>`, ltr(steps.slice(1).map((x, k) => k + 1 === i ? `<b style="background:#d8ebc4;border-radius:4px;padding:0 3px">${pretty(x.m.san)}</b>` : pretty(x.m.san)).join(' ')))
    const side = steps[0].fen.split(' ')[1]
    actions([{ label: 'חזרה למשחק', go: true, run: () => show() }, ...(s.m && !terminalLine(new Chess(s.fen)) ? [{ label: 'תשובות היריב', run: () => explore(s.fen, side, [s.m.from, s.m.to]) }] : [])])
  }

  /**
   * "What if": the person plays the other side's moves and the engine answers each one for `side`.
   * Every node is a position waiting for the person's move; earlier ones stay reachable with the arrows.
   */
  let ex = null
  async function explore(fen, side, last, known) {
    const my = ++token
    mode = 'explore'; heard = null; board.input(null)
    ex = { side, nodes: [], i: -1 }
    if (fen.split(' ')[1] !== side) return waitFor({ fen, last }, my)
    board.set(fen, { last, color: '#81b64c' })
    coach('<span>תשובות היריב</span>', 'המנוע בוחר מהלך…'); actions([{ label: 'חזרה למשחק', go: true, run: () => show() }])
    await reply(fen, null, my, known)
  }
  const sideName = c => c === 'w' ? 'הלבן' : 'השחור'
  const failed = my => { if (my === token) { coach('<span>תשובות היריב</span>', 'המנוע לא הצליח לענות. אפשר לנסות שוב.'); actions([{ label: 'חזרה למשחק', go: true, run: () => show() }]) } }

  /** The engine's answer in `fen`; `theirs` is the move the person just made, with the node it came from. */
  async function reply(fen, theirs, my, known) {
    try {
      const since = Date.now(), lines = known || await queue.think(fen, 1) // the review's own choice, when it made one
      if (my !== token || !lines) return
      const best = lines[0], m = new Chess(fen).move(fromUci(best.pv[0]))
      await new Promise(r => setTimeout(r, Math.max(0, 450 - (Date.now() - since))))
      if (my !== token) return
      play(soundFor(m.san))
      let judged = ''
      if (theirs?.node.lines) {
        const them = m.color === 'w' ? 'b' : 'w', was = theirs.node.lines[0]
        const lost = winFor(was, them) - winFor(best, them), quicker = mateChange(was, best, them)?.kind === 'sooner'
        judged = theirs.node.lines[0].pv[0] === theirs.uci ? 'זו התשובה החזקה ביותר. ' : lost >= 10 ? `זו טעות של ${sideName(them)}. ` : lost >= 5 || quicker ? 'הייתה תשובה טובה יותר. ' : 'תשובה סבירה. '
      }
      const after = { ...best, pv: best.pv.slice(1), ...(best.mate != null ? { mate: best.mate - Math.sign(best.mate) } : {}) }
      const over = terminalLine(new Chess(m.after))
      const why = explain({ fen, fenAfter: m.after, before: lines, after: [over || after], move: { ...m, uci: best.pv[0] }, cls: 'best', prevMove: theirs && { to: theirs.uci.slice(2, 4), captured: theirs.captured } }).text
      const dull = why.startsWith('זה המהלך שגם')
      const next = sanLine(m.after, after.pv, 4).map(pretty).join(' ')
      ex.nodes.splice(ex.i + 1)
      waitFor({ fen: m.after, last: [m.from, m.to], ev: over || best, text: `${theirs ? `על ${pretty(theirs.san)} עונים ` : ''}<b>${pretty(m.san)}</b>. ${theirs ? '' : `עכשיו אפשר לשחק בשביל ${sideName(m.color === 'w' ? 'b' : 'w')}, על הלוח או בכפתורים, ולראות איך עונים. `}${judged}${dull ? '' : esc(why) + ' '}${next ? `המשך צפוי: ${ltr(next)}` : ''}` }, my)
    } catch (e) { console.warn(e); failed(my) }
  }

  async function waitFor(node, my) {
    ex.nodes.push(node); ex.i = ex.nodes.length - 1
    return render(node, my)
  }
  async function render(node, my) {
    const them = ex.side === 'w' ? 'b' : 'w', over = terminalLine(new Chess(node.fen))
    board.set(node.fen, { animate: true, last: node.last, color: '#81b64c' })
    const draw = () => {
      const ev = over || node.lines?.[0] || node.ev
      if (ev) bar(winWhite(ev))
      const intro = over ? '' : node.text ? '' : `אפשר לשחק עכשיו כל מהלך של ${sideName(them)}, והמנוע יראה איך עונים. `
      coach(`<span>${over ? 'סוף' : `תור ${sideName(them)}: מה הוא משחק?`}</span>${ev ? `<span class="ev ltr">${evalText(ev)}</span>` : ''}`, intro + (node.text || ''))
      actions([{ label: 'סיום', go: true, run: () => show() }, ...(node.lines || []).map(l => ({ label: pretty(sanLine(node.fen, l.pv, 1)[0]), run: () => mine(new Chess(node.fen).move(fromUci(l.pv[0]))) }))])
    }
    // The person may move at once; the likely answers appear as buttons when they are ready.
    const mine = m => {
      const now = ++token
      board.input(null); play(soundFor(m.san))
      board.set(m.after, { last: [m.from, m.to], color: '#b3afa9' })
      const end = terminalLine(new Chess(m.after))
      ex.nodes.splice(ex.i + 1)
      if (end) { bar(winWhite(end)); coach(`<span>${pretty(m.san)}</span>`, end.win === 50 ? 'תיקו.' : 'מט. המהלך הזה מנצח עבור היריב.'); actions([{ label: 'חזרה למשחק', go: true, run: () => show() }]); return }
      coach(`<span>${pretty(m.san)}</span>`, 'חושב על תשובה…')
      actions([{ label: 'חזרה למשחק', go: true, run: () => show() }])
      reply(m.after, { san: m.san, uci: toUci(m), captured: m.captured, node }, now)
    }
    draw()
    if (over) return
    board.input(them, node.fen, mine)
    if (node.lines) return
    try {
      const lines = await queue.think(node.fen, 3, 1000)
      if (lines) node.lines = lines
      if (my === token && lines) draw()
    } catch (e) { console.warn(e) }
  }

  function retry() {
    const my = ++token; mode = 'retry'
    const fen = game.fens[ply - 1], before = r.evals[ply - 1][0], best = before.pv[0], me = game.moves[ply - 1].color
    const ask = (text, hint) => {
      board.set(fen, { animate: true, last: hint ? [best.slice(0, 2)] : null, color: '#5b8baf' }); bar(winWhite(before))
      coach('<span>איזה מהלך עדיף כאן?</span>', text)
      actions([{ label: 'רמז', run: () => ask('הכלי המסומן הוא זה שצריך לזוז.', true) }, { label: 'הצגת הפתרון', run: () => playLine(ply - 1, before.pv) }, { label: 'ביטול', run: () => show() }])
      board.input(me, fen, answer)
    }
    const answer = async m => {
      const uci = toUci(m)
      board.input(null); heard = null
      play(soundFor(m.san))
      const good = exact => {
        setTimeout(() => play('right'), 160)
        board.set(m.after, { last: [m.from, m.to], cls: exact ? 'best' : 'good', color: COLOR.best, glyph: exact ? '★' : '✓' })
        coach(`${badge(exact ? 'best' : 'good')}<span>${pretty(m.san)}</span>`, exact ? 'בדיוק! זה המהלך הטוב ביותר.' : `מהלך טוב. המנוע מעדיף במעט את ${pretty(sanLine(fen, [best])[0])}.`)
        actions([{ label: 'חזרה למשחק', go: true, run: () => show() }, { label: 'ההמשך הטוב', run: () => playLine(ply - 1, before.pv) }, ...(terminalLine(new Chess(m.after)) ? [] : [{ label: 'תשובות היריב', run: () => explore(m.after, me, [m.from, m.to]) }])])
      }
      if (uci === best) return good(true)
      if (uci === game.moves[ply - 1].uci) return play('wrong'), ask('זה המהלך ששוחק במשחק. כדאי לחפש מהלך אחר.')
      board.set(m.after, { last: [m.from, m.to], color: '#b3afa9' }); coach(`<span>${pretty(m.san)}</span>`, 'בודק את המהלך…'); actions([])
      try {
        const [ev] = await queue.think(m.after, 1, 1500) || []
        if (my !== token || !ev) return
        const mate = mateChange(before, ev, me)
        if (mate?.kind === 'slower') return play('wrong'), ask(`${pretty(m.san)} עדיין מנצח, אבל יש מט מהיר יותר: מט ב-${mate.was}.`)
        if (mate?.kind === 'missed') return play('wrong'), ask(`${pretty(m.san)} מפספס מט ב-${mate.was}. אפשר לנסות שוב.`)
        winFor(before, me) - winFor(ev, me) < 5 ? good(false) : (play('wrong'), ask(`${pretty(m.san)} עדיין לא מספיק טוב (${ltr(evalText(ev))}). אפשר לנסות שוב.`))
      } catch { if (my === token) ask('הבדיקה נכשלה. אפשר לנסות שוב.') }
    }
    ask(`במשחק שוחק ${pretty(game.moves[ply - 1].san)}. אפשר לגרור כלי או להקיש עליו.`)
  }

  const step = d => {
    if (mode === 'explore') {
      const node = ex.nodes[ex.i + d]
      if (node) { ex.i += d; play('move'); render(node, ++token) }
      return
    }
    if (mode === 'line') { const i = line.i + d; if (i >= 0 && i < line.steps.length) { line.i = i; showLine() } return }
    const p = Math.min(n, Math.max(0, ply + d)); if (p !== ply || mode !== 'game') { ply = p; show() }
  }
  const act = {
    prev: () => step(-1), next: () => step(1), first: () => { ply = 0; show() },
    key: () => { for (let i = ply + 1; i <= n; i++) if (isKey(i)) { ply = i; return show() } toast('אין עוד רגעים מכריעים במשחק') },
    report: () => { location.hash = `#/g/${g.uuid}` },
    flip: async () => { flipped = !flipped; await board.flip(flipped); players(); mode === 'line' ? showLine() : mode === 'explore' && ex.nodes[ex.i] ? render(ex.nodes[ex.i], ++token) : show(false) },
  }
  app.querySelectorAll('[data-a]').forEach(b => b.onclick = act[b.dataset.a])
  $('.strip').onclick = e => { const b = e.target.closest('[data-ply]'); if (b) { ply = +b.dataset.ply; show() } }
  $('.gwrap').onclick = e => { const b = $('.graph').getBoundingClientRect(); ply = Math.round(Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)) * n); show() }
  const keys = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); step(d) } }
  addEventListener('keydown', keys)
  show(false)
  if (startRetry && ERRORS.includes(r.moves[ply - 1]?.cls)) retry()
  if (needsWork(g.uuid)) queue.prioritise(g)
  return { refresh: () => { if (mode === 'game' && S.reviews.get(g.uuid) !== r) show(false) }, close: () => { token++; queue.resume(); removeEventListener('keydown', keys); board.destroy() } }
}

function trends() {
  const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null
  const draw = () => {
    const rows = S.games.map(g => ({ g, r: S.reviews.get(g.uuid) })).filter(x => x.r)
    const head = `<header><a class="icon" href="#/" aria-label="חזרה לרשימה" style="color:inherit">${icon(I.back)}</a><h1>הדפוסים שלי</h1></header>`
    if (!rows.length) { app.innerHTML = head + '<p class="pad dim">הנתונים יופיעו כאן אחרי שהמשחק הראשון ינותח.</p>'; return }
    const mine = rows.flatMap(({ g, r }) => r.moves.map((m, i) => ({ ...m, g, ply: i + 1 })).filter(m => m.color === g.color))
    const serious = mine.filter(m => ['miss', 'mistake', 'blunder'].includes(m.cls))
    const bar = (label, value, max, text) => `<div class="row"><span>${label}</span><div class="bar"><i style="width:${max ? value / max * 100 : 0}%"></i></div><b class="ltr">${text}</b></div>`
    const phase = p => avg(rows.map(({ g, r }) => mySide(g, r).phases[p]).filter(x => x != null))
    const tags = Object.keys(TAG_LABEL).map(t => [t, serious.filter(m => m.tag === t).length]).sort((a, b) => b[1] - a[1])
    const low = m => { const base = parseInt(m.g.timeControl); return m.g.timeClass !== 'daily' && m.clock != null && m.clock < base * 0.15 }
    const timed = mine.filter(m => m.g.timeClass !== 'daily' && m.clock != null), pressed = timed.filter(low), calm = timed.filter(m => !low(m))
    const rate = a => a.length ? a.filter(m => ['miss', 'mistake', 'blunder'].includes(m.cls)).length / a.length * 100 : 0
    const open = {}
    for (const { g, r } of rows) if (r.opening) { const k = openingName(r.opening).split(':')[0]; (open[k] ??= []).push({ acc: mySide(g, r).accuracy, pts: { win: 1, draw: .5, loss: 0 }[g.outcome] }) }
    const openings = Object.entries(open).sort((a, b) => b[1].length - a[1].length).slice(0, 6)
    const practice = serious.filter(m => m.drop >= 15).slice(0, 10)
    app.innerHTML = `${head}<div class="pad">
      <div class="card" style="text-align:center"><span class="num" style="font-size:34px;font-weight:800">${pct(avg(rows.map(({ g, r }) => mySide(g, r).accuracy)))}</span><br><span class="dim">דיוק ממוצע ב-${rows.length} משחקים · ${(serious.length / rows.length).toFixed(1)} טעויות למשחק</span></div>
      <div class="card"><h2>דיוק לפי שלב</h2>${Object.keys(PHASE).map(p => bar(PHASE[p], phase(p) || 0, 100, pct(phase(p)))).join('')}</div>
      <div class="card"><h2>סוגי הטעויות</h2>${tags.map(([t, k]) => bar(TAG_LABEL[t], k, tags[0][1], k)).join('')}</div>
      ${pressed.length >= 10 ? `<div class="card"><h2>לחץ זמן</h2>${bar('זמן נמוך', rate(pressed), 30, rate(pressed).toFixed(0) + '%')}${bar('שאר המשחק', rate(calm), 30, rate(calm).toFixed(0) + '%')}<p class="dim small">אחוז המהלכים שהיו טעות. זמן נמוך: פחות מ-15% מהזמן ההתחלתי.</p></div>` : ''}
      ${openings.length ? `<div class="card"><h2>פתיחות</h2><table><thead><tr><th>פתיחה</th><th>משחקים</th><th>נקודות</th><th>דיוק</th></tr></thead><tbody>${openings.map(([k, a]) => `<tr><td class="small"><span class="ltr">${esc(k)}</span></td><td>${a.length}</td><td>${Math.round(avg(a.map(x => x.pts)) * 100)}%</td><td>${pct(avg(a.map(x => x.acc)))}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${practice.length ? `<div class="card" style="padding:14px 0 0"><h2 style="padding:0 14px">תרגול מהטעויות שלי</h2>${practice.map(m => `<a class="game" href="#/g/${m.g.uuid}/${m.ply}/retry">${badge(m.cls)}<span><b>${pretty(m.san)}</b> נגד <span class="ltr">${esc(opponent(m.g).name)}</span><span class="sub">${TAG_LABEL[m.tag] || ''} · מהלך ${Math.ceil(m.ply / 2)} · ${dateOf(m.g)}</span></span><span class="pill">תרגול</span></a>`).join('')}</div>` : ''}</div>`
  }
  draw()
  return { refresh: draw }
}

function options() {
  const seg = (key, def, opts) => `<div class="seg" data-k="${key}">${opts.map(([v, l]) => `<button data-v='${JSON.stringify(v)}' class="${settings.get(key, def) === v ? 'on' : ''}">${l}</button>`).join('')}</div>`
  const draw = () => {
    app.innerHTML = `<header><a class="icon" href="#/" aria-label="חזרה לרשימה" style="color:inherit">${icon(I.back)}</a><h1>הגדרות</h1></header><div class="pad">
      <div class="card"><h2>עומק הניתוח</h2>${seg('depth', 'normal', [['fast', 'מהיר'], ['normal', 'רגיל'], ['deep', 'מעמיק']])}<p class="dim small">עמוק יותר פירושו מדויק יותר, אבל איטי יותר וצורך יותר סוללה. חל על משחקים שעוד לא נותחו.</p></div>
      <div class="card"><label class="check"><input type="checkbox" data-k="strong" ${settings.get('strong', true) ? 'checked' : ''}> המנוע החזק ביותר</label>
        <p class="dim small" style="margin:0">Stockfish 19 המלא. הורדה חד-פעמית של 99MB. ${{ off: '', ready: '<b>פעיל.</b>', loading: `מוריד… ${strong.progress}%`, waiting: 'ממתין לחיבור Wi-Fi או לרשת יציבה.', failed: 'אין במכשיר מספיק זיכרון, ולכן פועלת הגרסה הקלה.' }[strong.state]}</p>
        ${strong.state === 'waiting' ? '<button class="secondary wide" data-a="dl" style="margin-top:10px">להוריד עכשיו</button>' : ''}</div>
      <div class="card"><h2>כמה משחקים אחרונים להביא</h2>${seg('count', 50, [[20, '20'], [50, '50'], [100, '100'], [200, '200']])}</div>
      <div class="card"><label class="check"><input type="checkbox" data-k="auto" ${settings.get('auto', true) ? 'checked' : ''}> ניתוח אוטומטי של כל משחק חדש</label>
      <label class="check"><input type="checkbox" data-k="sound" ${settings.get('sound', true) ? 'checked' : ''}> צלילי מהלכים</label></div>
      <div class="card"><p style="margin-top:0">משתמש: <b class="ltr">${esc(S.user)}</b></p><button class="secondary wide" data-a="switch">החלפת משתמש</button></div>
      <p class="dim small">הניתוח נעשה במכשיר שלך עם Stockfish 19 (GPL-3.0). הסיווגים והדיוק דומים לאלה של chess.com, אך לא זהים. האפליקציה אינה קשורה ל-chess.com.</p></div>`
    app.querySelectorAll('.seg button').forEach(b => b.onclick = () => {
      const k = b.parentElement.dataset.k; settings.set(k, JSON.parse(b.dataset.v)); draw(); if (k === 'count') sync(true)
    })
    $('[data-k=sound]').onchange = e => { settings.set('sound', e.target.checked); play('move') }
    $('[data-k=strong]').onchange = async e => {
      settings.set('strong', e.target.checked)
      if (e.target.checked) { settings.set('strong-tries', 0); if (strong.state === 'failed') strong.state = 'off'; loadStrong(engineChanged) }
      else { queue.clear(); await removeStrong(); queue.dropStrong(); queueMissing(); draw() }
    }
    if ($('[data-a=dl]')) $('[data-a=dl]').onclick = () => loadStrong(engineChanged, true)
    $('[data-k=auto]').onchange = e => { settings.set('auto', e.target.checked); e.target.checked ? queueMissing() : queue.clear() }
    $('[data-a=switch]').onclick = () => { queue.clear(); S.user = ''; S.games = []; settings.set('user', ''); location.hash = '#/'; route() }
  }
  draw()
  return { refresh: draw }
}

// ---------- routing ----------
function route() {
  view?.close?.(); view = null
  scrollTo(0, 0)
  if (!S.user) return setup()
  const [, page, id, ply, extra] = location.hash.split('/')
  const g = page === 'g' && S.games.find(x => x.uuid === id)
  if (g) upgrade(g)
  if (g) view = ply != null && S.reviews.has(id) ? moves(g, +ply || 0, extra === 'retry') : report(g)
  else view = page === 'trends' ? trends() : page === 'settings' ? options() : list()
}

/** Applies the current rules to a review saved by an earlier version, from its stored engine lines. */
function upgrade(g) {
  const old = S.reviews.get(g.uuid)
  if (!old || old.version >= REVIEW_VERSION) return
  try {
    const fresh = { ...old, ...buildReview(parseGame(g.pgn), old.evals, S.book) }
    S.reviews.set(g.uuid, fresh)
    return saveReview(g.uuid, fresh)
  } catch (e) { console.warn('review will be redone', e); S.reviews.delete(g.uuid) }
}
/** The rest follow quietly, one at a time, so opening the app never waits for them. */
async function upgradeAll() {
  let changed = false
  for (const g of [...S.games]) {
    if (!(S.reviews.get(g.uuid)?.version < REVIEW_VERSION)) continue
    await upgrade(g); changed = true
    await new Promise(r => setTimeout(r, 60))
  }
  if (changed) view?.refresh?.()
}

async function start() {
  const [book, reviews] = await Promise.all([fetch('data/book.json').then(r => r.json()), loadReviews()])
  for (const [k, v] of reviews) if (v.version >= 3 && v.evals) S.reviews.set(k, v)
  queue = new ReviewQueue({ book, depth: () => settings.get('depth', 'normal'), get: id => S.reviews.get(id), save: async (id, r) => { S.reviews.set(id, r); await saveReview(id, r) } })
  queue.addEventListener('progress', e => view?.progress?.(e.detail.uuid))
  for (const t of ['done', 'failed']) queue.addEventListener(t, () => view?.refresh?.())
  if (S.user) S.games = await loadGames(S.user)
  queue.warm()
  addEventListener('hashchange', route)
  // Browsers allow audio only after a touch.
  addEventListener('pointerdown', unlock, { passive: true })
  S.book = book
  route()
  queue.addEventListener('engine', engineChanged)
  checkNew().then(() => S.user && sync(true)).finally(() => { upgradeAll(); loadStrong(engineChanged) })
  const retry = () => { if (strong.state === 'waiting' && !onMobileData()) loadStrong(engineChanged) }
  addEventListener('online', retry); navigator.connection?.addEventListener?.('change', retry)
  // Coming back from a game: look at once, then every few seconds for a while, then once a minute.
  let since = Date.now(), last = Date.now()
  const back = () => { if (!document.hidden) { since = last = Date.now(); checkNew() } }
  document.addEventListener('visibilitychange', back)
  addEventListener('pageshow', back); addEventListener('online', back)
  setInterval(() => { if (!document.hidden && Date.now() - last >= (Date.now() - since < 180000 ? 8000 : 60000)) { last = Date.now(); checkNew() } }, 2000)
  navigator.storage?.persist?.()
  if ('serviceWorker' in navigator && location.hostname !== '127.0.0.1' && location.hostname !== 'localhost') navigator.serviceWorker.register('sw.js').catch(e => console.warn('offline mode unavailable', e))
}
start().catch(e => { console.error(e); app.innerHTML = `<p class="pad error">האפליקציה לא נטענה: ${esc(e.message)}</p>` })
