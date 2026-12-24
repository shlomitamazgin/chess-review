// chess.com public API and on-device storage.
const API = 'https://api.chess.com/pub/player/'

async function getJson(url) {
  let r
  // no-cache: always ask whether something newer exists; a finished game must not hide behind a stale copy.
  try { r = await fetch(url, { cache: 'no-cache' }) } catch { throw new Error('אין חיבור ל-chess.com. המשחקים השמורים עדיין זמינים.') }
  if (r.status === 404) throw new Error('שם המשתמש לא נמצא ב-chess.com.')
  if (r.status === 429) throw new Error('chess.com מבקש להמתין. כדאי לנסות שוב בעוד דקה.')
  if (!r.ok) throw new Error(`chess.com החזיר שגיאה (${r.status}).`)
  return r.json()
}

const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'])
export const REASON = {
  checkmated: 'מט', resigned: 'כניעה', timeout: 'זמן', abandoned: 'נטישה', agreed: 'הסכמה', repetition: 'חזרה',
  stalemate: 'פט', insufficient: 'אין די חומר', '50move': '50 מהלכים', timevsinsufficient: 'זמן',
}
function trim(g, user) {
  const color = g.white.username.toLowerCase() === user ? 'w' : 'b'
  const mine = color === 'w' ? g.white : g.black, other = color === 'w' ? g.black : g.white
  const outcome = mine.result === 'win' ? 'win' : DRAWS.has(mine.result) ? 'draw' : 'loss'
  return {
    uuid: g.uuid, user, url: g.url, pgn: g.pgn, end: g.end_time, timeClass: g.time_class, timeControl: g.time_control,
    color, outcome, reason: outcome === 'win' ? other.result : mine.result,
    white: { name: g.white.username, rating: g.white.rating }, black: { name: g.black.username, rating: g.black.rating },
    official: g.accuracies || null,
  }
}

const usable = (games, user) => games.filter(g => g.rules === 'chess' && g.pgn && / 1\. |\n1\. /.test(g.pgn)).map(g => trim(g, user))

/** This month's games in a single request, for spotting a game that has just ended. */
export async function fetchRecent(user) {
  const r = await fetch(`${API}${encodeURIComponent(user)}/games/${new Date().toISOString().slice(0, 7).replace('-', '/')}`, { cache: 'no-cache' })
  return r.ok ? usable((await r.json()).games, user) : []
}

/** Newest finished standard games, walking back through the monthly archives one request at a time. */
export async function fetchGames(username, want = 50) {
  const user = username.trim().toLowerCase()
  const { archives } = await getJson(`${API}${encodeURIComponent(user)}/games/archives`)
  const out = []
  for (const url of archives.reverse()) {
    const { games } = await getJson(url)
    out.push(...usable(games, user))
    if (out.length >= want) break
  }
  return out.sort((a, b) => b.end - a.end).slice(0, want)
}

let dbPromise
const db = () => dbPromise ??= new Promise((ok, fail) => {
  const r = indexedDB.open('chess-review', 1)
  r.onupgradeneeded = () => { r.result.createObjectStore('games', { keyPath: 'uuid' }); r.result.createObjectStore('reviews') }
  r.onsuccess = () => ok(r.result)
  r.onerror = () => fail(r.error)
})
async function tx(store, mode, fn) {
  const t = (await db()).transaction(store, mode), req = fn(t.objectStore(store))
  return new Promise((ok, fail) => { t.oncomplete = () => ok(req?.result); t.onerror = t.onabort = () => fail(t.error) })
}
export const loadGames = async user => (await tx('games', 'readonly', s => s.getAll())).filter(g => g.user === user).sort((a, b) => b.end - a.end)
export const saveGames = games => tx('games', 'readwrite', s => { games.forEach(g => s.put(g)) })
export const saveReview = (uuid, review) => tx('reviews', 'readwrite', s => s.put(review, uuid))
export async function loadReviews() {
  const [keys, values] = await Promise.all([tx('reviews', 'readonly', s => s.getAllKeys()), tx('reviews', 'readonly', s => s.getAll())])
  return new Map(keys.map((k, i) => [k, values[i]]))
}

export const settings = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('cr-' + k)) ?? d } catch { return d } },
  set: (k, v) => localStorage.setItem('cr-' + k, JSON.stringify(v)),
}
