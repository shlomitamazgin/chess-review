// The full Stockfish 19 network: fetched once, kept on the device, handed to the engine as a local file.
import { settings } from './data.js'

const DIR = 'vendor/stockfish/', NAME = 'stockfish-19-single', CACHE = 'chess-engine-19.0.2'
export const SIZE = 99169054
export const strong = { state: 'off', progress: 0, url: null } // off | waiting | loading | ready | failed

/** On mobile data the download waits, where the browser can tell. */
export const onMobileData = () => { const c = navigator.connection; return !!c && (c.type === 'cellular' || c.saveData === true) }

async function stored() {
  try { return await (await caches.open(CACHE)).match(NAME + '.wasm') } catch { return null }
}
async function download(onChange) {
  const r = await fetch(DIR + NAME + '.wasm', { cache: 'no-store' })
  if (!r.ok) throw new Error('engine download ' + r.status)
  const reader = r.body.getReader(), parts = []
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value); got += value.length
    const p = Math.floor(got / SIZE * 100)
    if (p !== strong.progress) { strong.progress = p; onChange() }
  }
  const blob = new Blob(parts, { type: 'application/wasm' })
  if (blob.size !== SIZE) throw new Error('engine file incomplete')
  try {
    for (const k of await caches.keys()) if (k.startsWith('chess-engine-') && k !== CACHE) await caches.delete(k)
    await (await caches.open(CACHE)).put(NAME + '.wasm', new Response(blob, { headers: { 'content-type': 'application/wasm' } }))
  } catch (e) { console.warn('engine not stored, it will be fetched again next time', e) }
  return blob
}

export async function loadStrong(onChange, evenOnMobileData = false) {
  if (!settings.get('strong', true) || strong.state === 'loading' || strong.state === 'ready') return
  // Two launches in a row that died while starting it mean the phone lacks the memory.
  if (settings.get('strong-tries', 0) >= 2) { strong.state = 'failed'; return onChange() }
  strong.state = 'loading'; strong.progress = 0; onChange()
  try {
    let blob = await (await stored())?.blob()
    if (blob?.size !== SIZE) {
      if (onMobileData() && !evenOnMobileData) { strong.state = 'waiting'; return onChange() }
      blob = await download(onChange)
    }
    if (!settings.get('strong', true)) { strong.state = 'off'; return onChange() }
    strong.url = DIR + NAME + '.js#' + encodeURIComponent(URL.createObjectURL(blob))
    strong.state = 'ready'
  } catch (e) { console.warn('full engine unavailable', e); strong.state = 'waiting' }
  onChange()
}
export function giveUp() { strong.state = 'failed'; strong.url = null }
export async function removeStrong() {
  strong.state = 'off'; strong.url = null
  settings.set('strong-tries', 0)
  try { await caches.delete(CACHE) } catch { /* nothing stored */ }
}
export const starting = () => settings.set('strong-tries', settings.get('strong-tries', 0) + 1)
export const started = () => settings.set('strong-tries', 0)
