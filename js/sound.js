// Original wooden-board sounds, synthesised on the device: no audio files.
import { settings } from './data.js'

let ctx, noise
export function unlock() {
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return
  ctx ??= new AC()
  // Phones suspend audio when the app goes to the background.
  if (ctx.state !== 'running') ctx.resume().catch(() => {})
}

/** One knock of wood on wood: a filtered click over a short, falling body tone. */
function knock(c, out, t, { pitch = 210, gain = 0.8, bright = 1900, length = 0.075 } = {}) {
  if (!noise || noise.sampleRate !== c.sampleRate) {
    noise = c.createBuffer(1, Math.ceil(c.sampleRate * 0.1), c.sampleRate)
    const d = noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  const n = c.createBufferSource(), f = c.createBiquadFilter(), ng = c.createGain()
  n.buffer = noise; f.type = 'bandpass'; f.frequency.value = bright; f.Q.value = 0.9
  ng.gain.setValueAtTime(gain, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.028)
  n.connect(f).connect(ng).connect(out); n.start(t); n.stop(t + 0.04)
  for (const [ratio, level] of [[1, 0.75], [2.6, 0.28]]) {
    const o = c.createOscillator(), g = c.createGain()
    o.frequency.setValueAtTime(pitch * ratio * 1.25, t); o.frequency.exponentialRampToValueAtTime(pitch * ratio, t + 0.02)
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain * level, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + length / ratio ** 0.5)
    o.connect(g).connect(out); o.start(t); o.stop(t + length + 0.02)
  }
}
function tone(c, out, t, freq, length = 0.16, gain = 0.22) {
  const o = c.createOscillator(), g = c.createGain()
  o.type = 'triangle'; o.frequency.value = freq
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + length)
  o.connect(g).connect(out); o.start(t); o.stop(t + length + 0.02)
}

export const SOUNDS = {
  move: (c, o, t) => knock(c, o, t),
  capture: (c, o, t) => { knock(c, o, t, { pitch: 330, bright: 3200, gain: 0.95, length: 0.05 }); knock(c, o, t + 0.035, { pitch: 190, gain: 0.85 }) },
  castle: (c, o, t) => { knock(c, o, t); knock(c, o, t + 0.11, { pitch: 235 }) },
  check: (c, o, t) => { knock(c, o, t, { pitch: 260, bright: 2600 }); tone(c, o, t + 0.02, 740, 0.13) },
  promote: (c, o, t) => { knock(c, o, t); [523, 659, 784].forEach((f, i) => tone(c, o, t + 0.05 + i * 0.07, f)) },
  end: (c, o, t) => { knock(c, o, t, { pitch: 170, gain: 0.95 }); [392, 494, 587].forEach(f => tone(c, o, t + 0.09, f, 0.55, 0.13)) },
  right: (c, o, t) => { tone(c, o, t, 660, 0.12); tone(c, o, t + 0.09, 880, 0.22) },
  wrong: (c, o, t) => { tone(c, o, t, 235, 0.14); tone(c, o, t + 0.11, 185, 0.22) },
}

export const soundFor = san => /#/.test(san) ? 'end' : /\+/.test(san) ? 'check' : /=/.test(san) ? 'promote' : san.startsWith('O-O') ? 'castle' : /x/.test(san) ? 'capture' : 'move'

export function play(name) {
  if (!name || !settings.get('sound', true)) return
  unlock()
  if (!ctx) return
  // A fresh limiter per sound keeps overlapping knocks from clipping.
  const out = ctx.createDynamicsCompressor()
  out.connect(ctx.destination)
  SOUNDS[name](ctx, out, ctx.currentTime + 0.005)
  setTimeout(() => out.disconnect(), 1500)
}
