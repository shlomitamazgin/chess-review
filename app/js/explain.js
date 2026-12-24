// Turns engine lines into a short Hebrew explanation. Wording is gender neutral on purpose.
import { Chess } from '../vendor/chess.js'
import { VALUE, fromUci, mateChange, winFor } from './classify.js'

export const LABEL = {
  brilliant: 'מבריק', great: 'נהדר', best: 'הכי טוב', excellent: 'מצוין', good: 'טוב', book: 'מהלך ספר', forced: 'מהלך יחיד',
  inaccuracy: 'אי-דיוק', miss: 'פספוס', mistake: 'טעות', blunder: 'טעות גסה',
}
export const TAG_LABEL = {
  allowedMate: 'אפשור מט', missedMate: 'פספוס מט', lostMaterial: 'איבוד חומר', missedMaterial: 'פספוס זכייה בחומר', positional: 'טעות עמדתית',
}
const THE = { p: 'הרגלי', n: 'הפרש', b: 'הרץ', r: 'הצריח', q: 'המלכה', k: 'המלך' }
const A = { p: 'רגלי', n: 'פרש', b: 'רץ', r: 'צריח', q: 'מלכה', k: 'מלך' }
const FIG = { N: '♞', B: '♝', R: '♜', Q: '♛', K: '♚' }

export const ltr = s => `\u2066${s}\u2069`
export const pretty = san => ltr(san.replace(/[NBRQK]/g, c => FIG[c]))

export function evalText(line) {
  if (line.over) return line.win === 50 ? '½' : line.win ? '1-0' : '0-1'
  if (line.mate != null) return (line.mate < 0 ? '-' : '') + 'M' + Math.abs(line.mate)
  return (line.cp > 0 ? '+' : '') + (line.cp / 100).toFixed(1)
}

export function sanLine(fen, uci, max = 6) {
  const c = new Chess(fen), out = []
  for (const u of uci.slice(0, max)) { try { out.push(c.move(fromUci(u)).san) } catch { break } }
  return out
}

/** Net material the side to move wins along a line, read at the last quiet point, plus the captures made. */
export function materialSwing(fen, uci, max = 8) {
  const c = new Chess(fen), me = c.turn()
  const moves = []
  for (const u of uci.slice(0, max)) { try { moves.push(c.move(fromUci(u))) } catch { break } }
  let diff = 0, net = 0
  const captures = []
  moves.forEach((m, i) => {
    const sign = m.color === me ? 1 : -1
    if (m.captured) { diff += sign * VALUE[m.captured]; captures.push({ by: m.color === me ? 'me' : 'them', piece: m.captured, san: m.san }) }
    if (m.promotion) diff += sign * (VALUE[m.promotion] - 1)
    const next = moves[i + 1]
    if (next ? !next.captured : !m.captured) net = diff
  })
  return { net, captures }
}

/** Enemy pieces that the piece on `square` attacks and that are worth winning. */
export function forkTargets(fen, square) {
  const c = new Chess(fen), p = c.get(square)
  if (!p) return []
  const enemy = p.color === 'w' ? 'b' : 'w'
  return c.board().flat().filter(q => q && q.color === enemy && q.type !== 'p' && c.attackers(q.square, p.color).includes(square)
    && (q.type === 'k' || VALUE[q.type] > VALUE[p.type] || !c.attackers(q.square, enemy).length)).map(q => q.type)
}

/** The most valuable piece `by` took that was not evened out by an equal capture the other way. */
function biggest(captures, by) {
  const other = captures.filter(x => x.by !== by).map(x => VALUE[x.piece])
  return captures.filter(x => {
    if (x.by !== by) return false
    const i = other.indexOf(VALUE[x.piece])
    if (i >= 0) other.splice(i, 1)
    return i < 0
  }).sort((a, b) => VALUE[b.piece] - VALUE[a.piece])[0]
}

/** One plain reason for the engine's move, when there is an obvious one. */
function idea(fen, uci) {
  if (!uci) return ''
  const c = new Chess(fen), m = c.move(fromUci(uci))
  if (m.san.startsWith('O-O')) return ' ההצרחה מכניסה את המלך למקום בטוח.'
  if (!m.captured && forkTargets(c.fen(), m.to).length > 1) return ' המהלך העדיף מאיים על שני כלים בבת אחת.'
  if (m.captured) return ` המהלך העדיף לוקח ${A[m.captured]}.`
  if ('nb'.includes(m.piece) && m.from[1] === (m.color === 'w' ? '1' : '8')) return ' המהלך העדיף מפתח כלי.'
  if (m.san.includes('+')) return ' המהלך העדיף נותן שח.'
  return ''
}

/** ctx: {fen, fenAfter, before, after, move, cls, opening} -> {text, tag} */
export function explain({ fen, fenAfter, before, after, move, cls, opening, prevMove }) {
  const best = before[0], reply = after[0], me = move.color, sign = me === 'w' ? 1 : -1
  if (reply.over && reply.win !== 50) return { text: 'מט! המשחק הוכרע.' }
  if (cls === 'book') return { text: opening ? `מהלך מוכר מהתאוריה: ${ltr(opening.replace(/^\S+ /, ''))}.` : 'מהלך מוכר מתאוריית הפתיחות.' }
  if (cls === 'forced') return { text: 'זה המהלך החוקי היחיד בעמדה.' }
  if (cls === 'brilliant') return { text: 'הקרבת חומר שעובדת: גם אם היריב לוקח, העמדה נשארת טובה.' }

  const mate = best.pv?.[0] === move.uci ? null : mateChange(best, reply, me)
  if (mate?.kind === 'slower') return { text: `המהלך עדיין מנצח, אבל מאריך את הדרך: היה מט ב-${mate.was}, ועכשיו צריך עוד ${mate.now === 1 ? 'מהלך אחד' : `${mate.now} מהלכים`}.` }
  if (mate?.kind === 'sooner') return { text: `המט נגד הצד הזה התקרב: היה אפשר להחזיק עד מט ב-${mate.was}, ועכשיו זה מט ב-${mate.now}.` }
  if (mate?.kind === 'missed') return { tag: 'missedMate', text: `היה כאן מט ב-${mate.was}.` }

  const error = ['inaccuracy', 'miss', 'mistake', 'blunder'].includes(cls)
  const played = materialSwing(fen, [move.uci, ...(reply.pv || [])])
  const ideal = materialSwing(fen, best.pv || [])
  if (!error) {
    if (reply.mate != null && reply.mate * sign > 0) return { text: `מהלך שמוביל למט ב-${Math.abs(reply.mate)}.` }
    const fork = forkTargets(fenAfter, move.to)
    if (move.captured && prevMove?.captured && prevMove.to === move.to) return { text: cls === 'good' ? 'לקיחה בחזרה סבירה, אבל היה מהלך מדויק יותר.' : 'לקיחה בחזרה, בדיוק כמו שצריך.' }
    if (!move.captured && fork.length > 1 && played.net >= 0) return { text: `${THE[move.piece]} ${move.piece === 'q' ? 'מאיימת' : 'מאיים'} בבת אחת על ${fork.slice(0, 2).map(t => THE[t]).join(' ועל ')}.` }
    if (cls === 'great') return { text: 'המהלך היחיד ששומר על העמדה. כל מהלך אחר היה פחות טוב בהרבה.' }
    if (move.captured && played.net >= 1 && cls !== 'good') return { text: `לקיחה שמרוויחה חומר (${A[move.captured]}).` }
    return { text: { best: 'זה המהלך שגם המנוע היה בוחר.', excellent: 'כמעט זהה בערכו למהלך הטוב ביותר.', good: 'מהלך סביר, אבל היה מהלך מדויק יותר.' }[cls] }
  }
  if (reply.mate != null && reply.mate * sign < 0 && !(best.mate != null && best.mate * sign < 0))
    return { tag: 'allowedMate', text: `המהלך מאפשר ליריב מט ב-${Math.abs(reply.mate)}.` }
  const lost = biggest(played.captures, 'them')
  if (played.net <= -1 && ideal.net - played.net >= 2 && lost) {
    const first = sanLine(fenAfter, reply.pv, 1)[0]
    return { tag: 'lostMaterial', text: `אחרי ${pretty(first)} הולך לאיבוד חומר (${A[lost.piece]}).` }
  }
  const won = biggest(ideal.captures, 'me')
  if (ideal.net - played.net >= 2 && ideal.net >= 1 && won) return { tag: 'missedMaterial', text: `הייתה כאן הזדמנות לזכות בחומר (${A[won.piece]}).` }
  const a = Math.round(winFor(best, me)), b = Math.round(winFor(reply, me))
  return { tag: 'positional', text: `העמדה נחלשת: סיכויי ההצלחה יורדים מ-${a}% ל-${b}%.${idea(fen, best.pv?.[0])}` }
}
