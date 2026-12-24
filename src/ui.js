// Small DOM helpers: elements, menus, popovers, dialogs and messages.
import { place } from './editor.js'

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k in el && !/^(list|form|style|width|height)$/.test(k) && !k.startsWith('aria')) el[k] = v
    else el.setAttribute(k, v === true && !k.startsWith('aria') ? '' : v)
  }
  for (const k of kids.flat(9)) if (k != null && k !== false) el.append(k)
  if (tag === 'button' && !props?.type) el.type = 'button'
  return el
}
if (typeof HTMLElement !== 'undefined' && !('ariaSelected' in HTMLElement.prototype)) { /* attributes are set above */ }

const P = {
  bold: 'M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z', italic: 'M14 5h-4M14 19h-4M13 5l-2 14M10 5h7M7 19h7', strike: 'M5 12h14M16 7.5C15.4 6 14 5 12 5c-2.500 0-4 1.300-4 3 0 1 .5 1.800 1.500 2.400M8 16c.5 1.800 2 3 4.200 3 2.500 0 4.100-1.300 4.100-3.200 0-.7-.2-1.300-.6-1.800',
  code: 'm8 7-5 5 5 5M16 7l5 5-5 5', link: 'M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1-1', comment: 'M4 5h16v11H11l-4 4v-4H4z',
  outline: 'M4 5h16v14H4zM9 5v14', panel: 'M4 5h16v14H4zM15 5v14', open: 'M3 18V6h6l2 2h8v3M3 18l3-7h16l-3 7z', add: 'M12 5v14M5 12h14', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4.500 4.500',
  footnote: 'M4 8h9M4 13h9M4 18h9M17 5l2-1v7', table: 'M4 5h16v14H4zM4 10h16M4 14.500h16M10 5v14', image: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.500 9h.01', cite: 'M9 7c-3 1-4 3-4 6v4h5v-5H7c0-2 1-3 2-3.500zM19 7c-3 1-4 3-4 6v4h5v-5h-3c0-2 1-3 2-3.500z', math: 'M18 5H6l6 7-6 7h12',
  focus: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', export: 'M12 15V4M8 8l4-4 4 4M5 14v6h14v-6', command: 'M5 7l5 5-5 5M12 17h7', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', more: 'M5 12h.01M12 12h.01M19 12h.01', grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01', close: 'M6 6l12 12M18 6 6 18', check: 'm5 12 5 5L19 7',
}
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  s.setAttribute('viewBox', '0 0 24 24')
  s.setAttribute('aria-hidden', 'true')
  s.setAttribute('class', 'icon icon-' + name)
  const p = document.createElementNS(s.namespaceURI, 'path')
  p.setAttribute('d', P[name])
  s.append(p)
  return s
}

let openPop = null
export function popover(anchor, content, { onclose, className = '' } = {}) {
  openPop?.close()
  const el = h('div', { class: 'popover ' + className }, content)
  document.body.append(el)
  const ref = anchor || { getBoundingClientRect: () => new DOMRect(innerWidth / 2, innerHeight / 3, 1, 1) }
  const move = () => place(el, ref)
  move()
  const out = (e) => { if (!el.contains(e.target)) self.close() }
  const key = (e) => { if (e.key === 'Escape') self.close() }
  const self = { el, close() { if (openPop !== self) return; openPop = null; removeEventListener('pointerdown', out, true); removeEventListener('keydown', key); onclose?.(); el.remove() } }
  openPop = self
  setTimeout(() => { if (openPop === self) { addEventListener('pointerdown', out, true); addEventListener('keydown', key) } })
  return self
}
export function menu(anchor, items) {
  const pop = popover(anchor, h('div', { class: 'menu-items', role: 'menu' }, items.filter((x, i, a) => x || (i && a[i - 1])).map((it) => (it === null || it === undefined ? h('hr') : h('button', { role: 'menuitem', onclick: () => { pop.close(); it[1]() } }, h('span', {}, it[4] ? h('i', { class: 'dot', 'data-accent': it[4] }) : null, it[0]), it[2] ? icon('check') : it[3] ? h('kbd', {}, it[3]) : null)))), { className: 'menu' })
  const btns = [...pop.el.querySelectorAll('button')]
  btns[0]?.focus({ preventScroll: true })
  pop.el.addEventListener('keydown', (e) => {
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (d) { e.preventDefault(); btns[(btns.indexOf(document.activeElement) + d + btns.length) % btns.length].focus() }
  })
  return pop
}
let toastTimer
export function toast(message, action) {
  let t = document.getElementById('toast')
  if (!t) document.body.append((t = h('div', { id: 'toast', role: 'status' })))
  t.replaceChildren(h('span', {}, message), action ? h('button', { onclick: () => { t.className = ''; action[1]() } }, action[0]) : '')
  t.className = 'on'
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { t.className = '' }, action ? 12000 : 5000)
}
/** Resolves with the chosen button's value, or null. */
export function ask(title, text, buttons, body) {
  return new Promise((resolve) => {
    const d = h('dialog', {}, h('h2', {}, title), text && h('p', {}, text), body, h('div', { class: 'row end' }, buttons.map(([label, value, primary]) => h('button', { class: primary ? 'primary' : 'plain', onclick: () => { d.returnValue = 'x'; resolve(typeof value === 'function' ? value() : value); d.close() } }, label))))
    d.addEventListener('close', () => { resolve(null); d.remove() })
    document.body.append(d)
    d.showModal()
  })
}
