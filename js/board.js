import { Chessboard, COLOR, INPUT_EVENT_TYPE, BORDER_TYPE } from '../vendor/cm-chessboard/src/Chessboard.js'
import { Arrows, ARROW_TYPE } from '../vendor/cm-chessboard/src/extensions/arrows/Arrows.js'
import { Markers, MARKER_TYPE } from '../vendor/cm-chessboard/src/extensions/markers/Markers.js'
import { Chess } from '../vendor/chess.js'

const HIGHLIGHT = { class: 'marker-hl', slice: 'markerSquare' }

export class ReviewBoard {
  constructor(el, badge, flipped) {
    Object.assign(this, { el, badge, flipped })
    this.board = new Chessboard(el, {
      orientation: flipped ? COLOR.black : COLOR.white,
      assetsUrl: 'vendor/cm-chessboard/assets/',
      style: { cssClass: 'review-theme', borderType: BORDER_TYPE.none, animationDuration: matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 200, pieces: { file: '../../../pieces.svg' } },
      extensions: [{ class: Markers, props: { autoMarkers: null } }, { class: Arrows }],
    })
  }

  /** Fast tapping must not leave the pieces behind: while one change is drawn, only the newest target waits. */
  async goTo(fen, animate) {
    this.next = { fen, animate }
    if (this.drawing) return
    this.drawing = true
    while (this.next && !this.gone) {
      const { fen, animate } = this.next
      this.next = null
      await this.board.setPosition(fen, animate)
    }
    this.drawing = false
  }

  set(fen, { animate = true, last, color, glyph, arrow } = {}) {
    this.goTo(fen, animate)
    this.board.removeMarkers(); this.board.removeArrows()
    this.el.style.setProperty('--hl', color || '#f7c631')
    for (const sq of last || []) this.board.addMarker(HIGHLIGHT, sq)
    if (arrow) this.board.addArrow(ARROW_TYPE.success, arrow.slice(0, 2), arrow.slice(2, 4))
    this.badge.textContent = glyph && last ? glyph : ''
    if (glyph && last) {
      let x = last[1].charCodeAt(0) - 97, y = 8 - last[1][1]
      if (this.flipped) { x = 7 - x; y = 7 - y }
      // Sits on the square's top right corner, nudged inwards at the board edge.
      this.badge.style.left = Math.min(96.5, (x + 1) * 12.5 - 1) + '%'
      this.badge.style.top = Math.max(3.5, y * 12.5 + 1) + '%'
      this.badge.style.background = color
    }
  }

  /** Lets `color` play one legal move from `fen`; pass null to switch input off. */
  input(color, fen, onMove) {
    if (this.board.isMoveInputEnabled()) this.board.disableMoveInput()
    if (!color) return
    this.board.enableMoveInput(e => {
      const chess = new Chess(fen)
      if (e.type === INPUT_EVENT_TYPE.moveInputStarted) {
        const legal = chess.moves({ square: e.squareFrom, verbose: true })
        for (const m of legal) this.board.addMarker(MARKER_TYPE.dot, m.to)
        return legal.length > 0
      }
      if (e.type === INPUT_EVENT_TYPE.validateMoveInput) {
        this.board.removeMarkers(MARKER_TYPE.dot)
        try { const m = chess.move({ from: e.squareFrom, to: e.squareTo, promotion: 'q' }); setTimeout(() => onMove(m)); return true } catch { return false }
      }
      if (e.type === INPUT_EVENT_TYPE.moveInputCanceled) this.board.removeMarkers(MARKER_TYPE.dot)
    }, color)
  }

  flip(flipped) { this.flipped = flipped; return this.board.setOrientation(flipped ? COLOR.black : COLOR.white) }
  destroy() { this.gone = true; this.board.destroy() }
}
