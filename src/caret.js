// The cursor. Browsers draw a hairline that is easy to lose on a large screen, so the editor
// draws its own: wider, in the accent color, and gliding instead of jumping.
import { TextSelection } from '@tiptap/pm/state'
import { h } from './ui.js'

export function createCaret(editor, scroller, { typewriter }) {
  const coarse = matchMedia('(pointer: coarse)')
  const bar = h('div', { class: 'caret', hidden: true, 'aria-hidden': 'true' })
  scroller.append(bar)
  let side = 1, lastY = null, move = null, timer = 0
  const at = (pos, s) => { try { return editor.view.coordsAtPos(pos, s) } catch { return null } }

  const draw = () => {
    const { view, state } = editor
    const s = state.selection
    const show = !coarse.matches && view.hasFocus() && s instanceof TextSelection && s.empty && !view.dom.hidden
    scroller.classList.toggle('own-caret', !coarse.matches)
    if (!show) { bar.hidden = true; return }
    // Where a line wraps, one position has two places: the end of a line and the start of the next.
    let c = at(s.head, 1)
    const before = at(s.head, -1)
    if (c && before && Math.abs(before.top - c.top) > 4) {
      const want = side === 'click' ? move : side === 'line' ? move : null
      if (side === -1 || (want != null && Math.abs((before.top + before.bottom) / 2 - want) < Math.abs((c.top + c.bottom) / 2 - want))) c = before
    }
    if (!c) { bar.hidden = true; return }
    const box = scroller.getBoundingClientRect()
    const fresh = bar.hidden
    bar.hidden = false
    const height = Math.max(16, c.bottom - c.top)
    if (fresh) bar.classList.add('jump')
    bar.style.height = height + 'px'
    bar.style.transform = `translate(${Math.round(c.left - box.left + scroller.scrollLeft) - 1}px, ${c.top - box.top + scroller.scrollTop}px)`
    if (fresh) { void bar.offsetWidth; bar.classList.remove('jump') }
    // Solid while typing, blinking when idle.
    bar.classList.remove('idle')
    clearTimeout(timer)
    timer = setTimeout(() => bar.classList.add('idle'), 500)
    lastY = (c.top + c.bottom) / 2
    if (typewriter() && side !== 'click') {
      const target = c.top - box.top + scroller.scrollTop - scroller.clientHeight * 0.42
      if (Math.abs(scroller.scrollTop - target) > 2) scroller.scrollTo({ top: target, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    }
  }
  let frame = 0
  const later = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw) }

  editor.view.dom.addEventListener('keydown', (e) => {
    side = 1
    if (e.key === 'End') side = -1
    if (lastY != null && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { side = 'line'; const line = bar.offsetHeight * 1.35; move = lastY + (e.key === 'ArrowUp' ? -line : line) }
  }, true)
  editor.view.dom.addEventListener('pointerdown', (e) => { side = 'click'; move = e.clientY; later() })
  editor.view.dom.addEventListener('pointerup', later)
  editor.on('transaction', later)
  editor.on('focus', later)
  editor.on('blur', later)
  new ResizeObserver(later).observe(editor.view.dom)
  addEventListener('resize', later)
  return { draw: later }
}
