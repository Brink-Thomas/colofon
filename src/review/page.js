// The reviewer's side: select words, comment on them. Works with a mouse and with a finger.
(() => {
  const SKIP = __SKIP__
  __ANCHOR__
  const built = +document.documentElement.dataset.built
  const main = document.querySelector('main.doc')
  const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (v != null && v !== false) e.setAttribute(k, v === true ? '' : v) } e.append(...kids.flat().filter((x) => x != null && x !== false)); return e }
  const keep = { get: (k) => { try { return localStorage.getItem('review.' + k) } catch { return null } }, set: (k, v) => { try { v ? localStorage.setItem('review.' + k, v) : localStorage.removeItem('review.' + k) } catch { /* private window */ } } }
  const wide = matchMedia('(min-width: 1000px)')
  let me = '', items = [], state = 'loading', draft = null, active = null, picked = null

  /* Text of one chapter, letter by letter, with the place of every letter */
  const chapters = new Map()
  for (const s of main.querySelectorAll('section[data-ch]')) {
    const at = []
    let text = ''
    const w = document.createTreeWalker(s, 4)
    while (w.nextNode()) { const n = w.currentNode; if (n.parentElement.closest(SKIP)) continue; for (let i = 0; i < n.data.length; i++) if (!/\s/.test(n.data[i])) { text += n.data[i]; at.push([n, i]) } }
    chapters.set(s.dataset.ch, { s, text, at })
  }
  const index = () => { for (const c of chapters.values()) { c.at = []; const w = document.createTreeWalker(c.s, 4); while (w.nextNode()) { const n = w.currentNode; if (n.parentElement.closest(SKIP)) continue; for (let i = 0; i < n.data.length; i++) if (!/\s/.test(n.data[i])) c.at.push([n, i]) } } }

  /** What is selected, as something that can be found again. */
  function read() {
    const sel = getSelection()
    if (!sel.rangeCount || sel.isCollapsed) return null
    const r = sel.getRangeAt(0)
    const home = (n) => (n.nodeType === 1 ? n : n.parentElement)?.closest('section[data-ch]')
    const sec = home(r.startContainer) || home(r.endContainer)
    if (!sec) return null
    const c = chapters.get(sec.dataset.ch)
    let from = -1, to = -1
    for (let i = 0; i < c.at.length; i++) { const [n, o] = c.at[i]; if (r.comparePoint(n, o) >= 0 && r.comparePoint(n, o + 1) <= 0) { if (from < 0) from = i; to = i } else if (from >= 0) break }
    if (from < 0) return null
    const words = (a, b) => { let t = ''; for (let i = a; i <= b; i++) { const [n, o] = c.at[i], p = c.at[i - 1]; if (i > a && (p[0] !== n ? /^\s/.test(n.data.slice(0, o + 1)) || /\s$/.test(p[0].data) || p[0].parentElement.closest('p,li,td,th,h1,h2,h3,h4,pre,figcaption') !== n.parentElement.closest('p,li,td,th,h1,h2,h3,h4,pre,figcaption') : o - p[1] > 1)) t += ' '; t += n.data[o] } return t }
    return { chapter: sec.dataset.ch, quote: words(from, to).slice(0, 3000), before: c.text.slice(Math.max(0, from - 60), from), after: c.text.slice(to + 1, to + 61), rect: r.getBoundingClientRect() }
  }
  /** Put a <mark> around found words, piece by piece where they cross other elements. */
  function paint(t, id, cls) {
    const c = chapters.get(t.chapter)
    if (!c) return []
    const i = find(c.text, t.quote, t.before, t.after)
    if (i < 0) return []
    const n = t.quote.replace(/\s+/g, '').length
    const runs = []
    for (const [node, o] of c.at.slice(i, i + n)) { const last = runs[runs.length - 1]; if (last && last.node === node) last.to = o + 1; else runs.push({ node, from: o, to: o + 1 }) }
    // Spaces between two marked pieces belong to the mark as well.
    runs.forEach((r, k) => { if (k && !r.node.data.slice(0, r.from).trim()) r.from = 0; if (k < runs.length - 1 && !r.node.data.slice(r.to).trim()) r.to = r.node.data.length })
    const marks = runs.map(({ node, from, to }) => { const r = document.createRange(); r.setStart(node, from); r.setEnd(node, to); const m = el('mark', { class: 'comment ' + cls, 'data-for': id }); r.surroundContents(m); return m })
    index()
    return marks
  }
  const wipe = () => { main.querySelectorAll('mark[data-for]').forEach((m) => { const p = m.parentNode; m.replaceWith(...m.childNodes); p.normalize() }); index() }

  /* Threads: the ones already in the document, and the ones still on their way */
  function threads() {
    const list = []
    main.querySelectorAll('mark.comment[data-thread]').forEach((m) => {
      const t = JSON.parse(m.dataset.thread)
      if (t.length) list.push({ id: 'key:' + threadKey(t), quote: m.textContent, chapter: m.closest('section[data-ch]')?.dataset.ch || '', marks: [m], notes: t.map((c) => ({ by: c.author, at: c.date, text: c.text })) })
    })
    const open = items.filter((x) => !x.done || Date.parse(x.done) > built)
    for (const x of open.filter((y) => !y.on)) list.push({ id: x.id, quote: x.quote, chapter: x.chapter, before: x.before, after: x.after, marks: x.quote ? paint(x, x.id, 'new') : [], notes: [{ ...x, mine: x.by === me && !x.done }] })
    for (const x of open.filter((y) => y.on)) {
      // The first comment may have moved from the inbox into the text since this reply was written.
      const parent = items.find((y) => y.id === x.on)
      const t = list.find((y) => y.id === x.on || (parent && y.notes.some((c) => c.by === parent.by && c.text.endsWith(parent.text.replace(/\s+/g, ' ')))))
      if (t) t.notes.push({ ...x, mine: x.by === me && !x.done })
      else list.push({ id: x.id, quote: x.quote, chapter: x.chapter, marks: x.quote ? paint(x, x.id, 'new') : [], notes: [{ ...x, mine: x.by === me && !x.done }] })
    }
    return list.sort((a, b) => (a.marks[0] && b.marks[0] ? (a.marks[0].compareDocumentPosition(b.marks[0]) & 4 ? -1 : 1) : a.marks[0] ? 1 : b.marks[0] ? -1 : 0))
  }

  const MESSAGES = { signin: 'Your sign-in has expired. Reload the page to sign in again. What you typed is kept.', setup: 'Comments are not set up yet: the owner still has to add the GITHUB_TOKEN secret in Cloudflare.', token: 'Comments can’t be saved: the owner’s GitHub token is no longer valid.', closed: 'The author has closed this review, so this was not sent.', full: 'You have reached the limit of 500 open comments.', later: 'That didn’t work just now. Try again in a moment. What you typed is kept.' }
  async function api(method, body, query = '') {
    let r
    try { r = await fetch('/api/reviews' + query, { method, redirect: 'manual', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) }) } catch { throw new Error('No connection. What you typed is kept.') }
    // Cloudflare answers with a redirect to its login page once the session is over.
    if (r.type === 'opaqueredirect' || r.status === 401) throw new Error(MESSAGES.signin)
    const d = await r.json().catch(() => ({ error: 'later' }))
    if (!r.ok) throw new Error(MESSAGES[d.error] || MESSAGES.later)
    me = d.me
    items = d.items
    state = d.closed ? 'closed' : 'ready'
    return d
  }
  let old = false
  async function refresh() {
    // Drawing again would drop the words someone is just selecting.
    if (draft?.busy || !getSelection().isCollapsed) return
    const was = JSON.stringify([items, state])
    try { await api('GET') } catch (e) { if (state === 'loading') state = e.message }
    if (JSON.stringify([items, state]) !== was) old = true
    if (old && getSelection().isCollapsed) { old = false; draw() }
  }

  /* Screen */
  const count = el('button', { class: 'rv-count', onclick: () => sheet(!document.body.classList.contains('rv-open')) })
  const name = el('span', { class: 'rv-title' }, document.title)
  const bar = el('header', { class: 'rv-bar' }, name, count)
  const panel = el('aside', { class: 'rv-panel', 'aria-label': 'Comments' })
  const act = el('div', { class: 'rv-act', hidden: true, role: 'toolbar' }, el('button', { class: 'rv-go', onpointerdown: (e) => e.preventDefault(), onclick: () => begin() }, 'Comment'), el('button', { onpointerdown: (e) => e.preventDefault(), onclick: () => mark() }, 'Highlight'))
  document.body.prepend(bar)
  document.body.append(panel, act)
  const sheet = (on) => { document.body.classList.toggle('rv-open', on); if (!on && !draft) active = null }
  const when = (s) => { const d = new Date(/T/.test(s) ? s : (s || '').replace(' ', 'T')); return isNaN(d) ? s || '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }

  let timer
  document.addEventListener('selectionchange', () => { clearTimeout(timer); timer = setTimeout(offer, getSelection().isCollapsed ? 350 : 180) })
  addEventListener('scroll', () => { if (!act.hidden && !matchMedia('(pointer: coarse)').matches) offer() }, { passive: true })
  function offer() {
    if (state !== 'ready' || document.activeElement?.closest?.('.rv-panel')) { act.hidden = true; return }
    picked = read()
    act.hidden = !picked
    if (!picked) return
    // On a phone the system puts its own menu beside the selection, so ours stays at the bottom.
    if (matchMedia('(pointer: coarse)').matches) { act.classList.add('low'); act.style.cssText = ''; return }
    act.classList.remove('low')
    const { rect } = picked
    act.style.left = Math.max(8, Math.min(innerWidth - act.offsetWidth - 8, rect.left + rect.width / 2 - act.offsetWidth / 2)) + 'px'
    act.style.top = (rect.top > 110 ? rect.top - act.offsetHeight - 8 : rect.bottom + 8) + 'px'
  }
  function begin(general) {
    const { rect: _, ...p } = general ? { chapter: '', quote: '', before: '', after: '' } : picked
    draft = { ...p, text: keep.get('draft') || '' }
    act.hidden = true
    getSelection().removeAllRanges()
    active = null
    sheet(true)
    draw()
    const area = panel.querySelector('.rv-new textarea')
    area?.focus({ preventScroll: true })
    panel.querySelector('.rv-new')?.scrollIntoView({ block: 'nearest' })
  }
  async function mark() { const { rect: _, ...p } = picked; act.hidden = true; getSelection().removeAllRanges(); await send({ ...p, text: 'Highlighted' }) }
  async function send(body, area) {
    if (area) area.disabled = true
    if (draft) draft.busy = true
    try { const d = await api('POST', body); active = body.on || d.id; if (!body.on) { draft = null; keep.set('draft', '') } say(''); draw(); return true }
    catch (e) { if (draft) draft.busy = false; if (area) area.disabled = false; say(e.message); return false }
  }
  const alertBox = el('p', { class: 'rv-alert', role: 'alert', hidden: true })
  document.body.append(alertBox)
  const say = (m) => { alertBox.textContent = m; alertBox.hidden = !m; clearTimeout(say.t); if (m) say.t = setTimeout(() => { alertBox.hidden = true }, 9000) }

  function focusThread(id, scroll) {
    active = id
    sheet(true)
    draw()
    const card = panel.querySelector('.rv-card.on')
    card?.scrollIntoView({ block: 'nearest' })
    if (scroll) main.querySelector('mark.rv-on')?.scrollIntoView({ block: wide.matches ? 'center' : 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  let shown = []
  function draw() {
    // Never throw away a reply that is being typed.
    const typing = [...panel.querySelectorAll('textarea')].filter((a) => a.value).map((a) => [a.dataset.id, a.value, document.activeElement === a, a.selectionStart])
    const y = panel.scrollTop
    wipe()
    shown = threads()
    main.querySelectorAll('mark.rv-on').forEach((m) => m.classList.remove('rv-on'))
    for (const t of shown) for (const m of t.marks) { m.classList.toggle('rv-on', t.id === active); m.onclick = (e) => { if (getSelection().isCollapsed) { e.stopPropagation(); focusThread(t.id) } } }
    if (draft?.quote) paint(draft, 'draft', 'rv-draft')
    count.textContent = shown.length === 1 ? '1 comment' : `${shown.length} comments`
    const compose = draft && el('div', { class: 'rv-new' }, el('b', {}, draft.quote ? 'New comment' : 'About the whole text'), draft.quote ? el('blockquote', {}, draft.quote.length > 180 ? draft.quote.slice(0, 180) + '…' : draft.quote) : null, box('new', 'Your comment', (a) => send({ ...draft, text: a.value }, a), 'Send', () => { draft = null; keep.set('draft', ''); draw() }, draft.text))
    panel.replaceChildren(
      el('div', { class: 'rv-head' }, el('b', {}, 'Comments'), el('button', { class: 'rv-x', 'aria-label': 'Close', onclick: () => sheet(false) }, '×')),
      ...[compose].filter(Boolean),
      ...(state === 'ready' ? [draft ? null : el('p', { class: 'rv-hint' }, shown.length ? 'Select words in the text to add another.' : 'Select words in the text, then choose Comment.'), draft ? null : el('button', { class: 'rv-line', onclick: () => begin(true) }, 'Comment on the whole text')].filter(Boolean) : [el('p', { class: 'rv-hint' }, state === 'loading' ? 'Loading…' : state === 'closed' ? 'The author has closed this review. You can still read the text.' : state)]),
      ...shown.map((t) => el('div', { class: 'rv-card' + (t.id === active ? ' on' : ''), onclick: (e) => { if (active !== t.id && !e.target.closest('button, textarea')) focusThread(t.id, true) } },
        t.quote ? el('blockquote', {}, t.quote.length > 110 ? t.quote.slice(0, 110) + '…' : t.quote) : null,
        t.quote && !t.marks.length ? el('small', { class: 'rv-gone' }, 'The author has changed these words since.') : null,
        t.notes.map((c) => el('div', { class: 'rv-note' }, el('div', {}, el('b', {}, c.by || 'Author'), ' ', el('small', {}, when(c.at)), c.mine ? el('button', { class: 'rv-del', onclick: async () => { try { await api('DELETE', null, '?id=' + encodeURIComponent(c.id)); draw() } catch (e) { say(e.message) } } }, 'Delete') : null), el('p', {}, c.text))),
        state === 'ready' && t.id === active ? box(t.id, 'Reply', (a) => send({ on: t.id, chapter: t.chapter, quote: t.quote, before: t.before || '', after: t.after || '', text: a.value }, a), 'Reply') : null)),
      me ? el('p', { class: 'rv-me' }, 'This is the text of ' + when(new Date(built).toISOString()) + '. Signed in as ' + me + '. The author and other reviewers see this address with your comments. ', el('a', { href: '/cdn-cgi/access/logout' }, 'Sign out')) : '')
    for (const [id, v, on, at] of typing) { const a = [...panel.querySelectorAll('textarea')].find((x) => x.dataset.id === id); if (a && !a.value) { a.value = v; if (on) { a.focus({ preventScroll: true }); a.setSelectionRange(at, at) } } }
    panel.scrollTop = y
  }
  function box(id, label, done, verb, cancel, value = '') {
    const a = el('textarea', { rows: 3, placeholder: label, 'aria-label': label, 'data-id': id, maxlength: 4000 })
    a.value = value
    a.oninput = () => { if (id === 'new') { draft.text = a.value; keep.set('draft', a.value) } }
    const go = async () => { if (a.value.trim()) { const v = a.value; a.value = ''; if (!(await done({ get value() { return v }, set disabled(x) { a.disabled = x } }))) a.value = v } else a.focus() }
    a.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go() } }
    return el('div', { class: 'rv-box' }, a, el('div', {}, el('button', { class: 'rv-go', onclick: go }, verb), cancel ? el('button', { onclick: cancel }, 'Cancel') : null))
  }
  draw()
  if (wide.matches) sheet(true)
  refresh()
  setInterval(() => { if (document.visibilityState === 'visible') refresh() }, 60000)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh() })
})()
