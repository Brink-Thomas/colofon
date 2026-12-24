// Daily words, streak, timer and the small reward for reaching the goal.
import { h, popover, toast } from './ui.js'
import { store } from './platform.js'

const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const back = (n) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - n); return d }
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
export const goal = () => store.get('goal', 300)
const all = () => store.get('words', {})
export const today = () => all()[day()] || 0

/** Days in a row with the goal reached. Today only counts once it is reached, and never breaks the row. */
export function streak(words = all(), g = goal()) {
  let n = 0
  for (let i = 0; i < 4000; i++) { if ((words[day(back(i))] || 0) >= g) n++; else if (i) break }
  return n
}
/** Called with the size of the whole document. Counts what was written since the last call. */
export function track(P, total) {
  if (P.counted == null) { P.counted = total; return }
  const delta = total - P.counted
  P.counted = total
  if (!delta) return
  const words = all(), k = day(), was = words[k] || 0
  words[k] = Math.max(0, was + delta)
  store.set('words', words)
  if (was < goal() && words[k] >= goal() && store.get('party') !== k) {
    store.set('party', k)
    const s = streak()
    toast(s > 1 ? `Goal reached: ${words[k]} words. That makes ${s} days in a row.` : `Goal reached: ${words[k]} words today.`)
    confetti()
  }
}

const ring = (part, size, width) => {
  const r = (size - width) / 2, c = 2 * Math.PI * r
  const t = document.createElement('template')
  t.innerHTML = `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${width}"/><circle class="on" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${width}" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.min(1, part))}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`
  return t.content.firstChild
}
export const goalButton = () => {
  const n = today(), g = goal()
  return h('button', { class: 'goal' + (n >= g ? ' done' : ''), title: `${n} of ${g} words today`, 'aria-label': `${n} of ${g} words today`, onclick: (e) => goalPanel(e.currentTarget) }, ring(n / g, 20, 3.5), h('span', {}, n.toLocaleString()))
}
function goalPanel(anchor) {
  const words = all(), g = goal(), n = today(), s = streak()
  const days = Array.from({ length: 14 }, (_, i) => back(13 - i))
  const max = Math.max(g, ...days.map((d) => words[day(d)] || 0))
  const input = h('input', { class: 'f', type: 'number', min: 10, max: 10000, step: 10, value: g, 'aria-label': 'Daily goal in words', onchange: () => { const v = Math.round(+input.value); if (v >= 1) { store.set('goal', v); dispatchEvent(new Event('goal')) } } })
  popover(anchor, h('div', { class: 'stats' },
    h('div', { class: 'big' }, ring(n / g, 76, 8), h('div', {}, h('b', {}, n.toLocaleString()), h('span', {}, n >= g ? 'words today. Goal reached.' : `words today, ${(g - n).toLocaleString()} to go`), h('span', { class: 'streak' }, s ? `${s} ${s === 1 ? 'day' : 'days'} in a row` : 'Reach your goal to start a streak'))),
    h('div', { class: 'bars', role: 'img', 'aria-label': 'Words per day over the last two weeks', style: `--goal:${(g / max) * 100}%` }, days.map((d) => { const w = words[day(d)] || 0; return h('div', { class: w >= g ? 'hit' : '', title: `${d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}: ${w} words` }, h('i', { style: `height:${(w / max) * 100}%` }), h('small', {}, d.toLocaleDateString(undefined, { weekday: 'narrow' }))) })),
    h('label', { class: 'line' }, 'Daily goal', input)), { className: 'wide' })
}

/* Timer: 25 minutes of writing, 5 minutes of rest */
let end = 0, kind = 'write', tick = 0
export const timerButton = (redraw) => {
  const left = Math.max(0, end - Date.now())
  const full = (kind === 'write' ? store.get('focusMinutes', 25) : 5) * 60000
  const label = end ? `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}` : ''
  return h('button', { class: 'timer' + (end ? ' on' : ''), title: end ? (kind === 'write' ? 'Writing. Click to stop' : 'Break. Click to stop') : `Start ${store.get('focusMinutes', 25)} minutes of writing`, 'aria-label': 'Timer', onclick: () => { if (end) stop(redraw); else start('write', redraw) } }, end ? [ring(1 - left / full, 20, 3.5), h('span', {}, label)] : clock())
}
const clock = () => { const t = document.createElement('template'); t.innerHTML = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v5l3 2M9 2h6M12 5a8 8 0 1 0 0 16 8 8 0 0 0 0-16z"/></svg>'; return t.content.firstChild }
function stop(redraw) { end = 0; clearInterval(tick); redraw() }
function start(k, redraw) {
  kind = k
  end = Date.now() + (k === 'write' ? store.get('focusMinutes', 25) : 5) * 60000
  clearInterval(tick)
  tick = setInterval(() => {
    if (Date.now() >= end) {
      chime()
      const was = kind
      stop(redraw)
      toast(was === 'write' ? 'Time’s up. Take five minutes away from the screen.' : 'Break’s over.', was === 'write' ? ['Start break', () => start('rest', redraw)] : ['Write again', () => start('write', redraw)])
    } else redraw()
  }, 1000)
  redraw()
}
function chime() {
  try {
    const a = new AudioContext()
    ;[523, 659, 784].forEach((f, i) => { const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + i * 0.16; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9); o.connect(g).connect(a.destination); o.start(t); o.stop(t + 1) })
  } catch { /* no sound available */ }
}

function confetti() {
  if (calm()) return
  const c = h('canvas', { class: 'confetti' })
  c.width = innerWidth
  c.height = innerHeight
  document.body.append(c)
  const x = c.getContext('2d')
  const colors = [getComputedStyle(document.documentElement).getPropertyValue('--ui-accent').trim(), '#ffc928', '#f2789f', '#4aa8ff']
  const bits = Array.from({ length: 110 }, (_, i) => ({ x: innerWidth * (i % 2 ? 0.1 : 0.9), y: innerHeight * 0.85, vx: (i % 2 ? 1 : -1) * (3 + Math.random() * 9), vy: -9 - Math.random() * 11, r: Math.random() * 6, w: 5 + Math.random() * 6, c: colors[i % 4] }))
  let f = 0
  const step = () => {
    x.clearRect(0, 0, c.width, c.height)
    for (const b of bits) { b.x += b.vx; b.y += b.vy; b.vy += 0.38; b.vx *= 0.985; b.r += 0.16; x.save(); x.translate(b.x, b.y); x.rotate(b.r); x.globalAlpha = Math.max(0, 1 - f / 110); x.fillStyle = b.c; x.fillRect(-b.w / 2, -b.w / 4, b.w, b.w / 2); x.restore() }
    if (++f < 110) requestAnimationFrame(step); else c.remove()
  }
  step()
}
