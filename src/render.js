// Markdown → finished HTML: numbering, contents, notes, references and maths.
// Used by the viewer, the PDF export, the web page export and the ODT export.
import temml from 'temml'
import { md, splitFrontMatter } from './md.js'
import { Bibliography } from './bib.js'

export const LABELS = {
  en: { toc: 'Contents', lof: 'List of figures', lot: 'List of tables', bib: 'References', fig: 'Figure', tab: 'Table', notes: 'Notes', supervisor: 'Supervisor' },
  nl: { toc: 'Inhoudsopgave', lof: 'Lijst van figuren', lot: 'Lijst van tabellen', bib: 'Literatuurlijst', fig: 'Figuur', tab: 'Tabel', notes: 'Noten', supervisor: 'Promotor' },
  fr: { toc: 'Table des matières', lof: 'Table des figures', lot: 'Liste des tableaux', bib: 'Bibliographie', fig: 'Figure', tab: 'Tableau', notes: 'Notes', supervisor: 'Promoteur' },
  de: { toc: 'Inhaltsverzeichnis', lof: 'Abbildungsverzeichnis', lot: 'Tabellenverzeichnis', bib: 'Literaturverzeichnis', fig: 'Abbildung', tab: 'Tabelle', notes: 'Anmerkungen', supervisor: 'Betreuung' },
}
export const labelsFor = (lang) => LABELS[(lang || 'en').slice(0, 2).toLowerCase()] || LABELS.en
export const isOn = (v, dflt) => (v == null || v === '' ? dflt : /^(true|yes|on|1)$/i.test(String(v)))

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function mathHTML(tex, display) {
  try {
    return temml.renderToString(tex, { displayMode: display, throwOnError: true, annotate: false })
  } catch (e) {
    return `<code class="math-error" title="${esc(e.message)}">${esc(tex)}</code>`
  }
}

/**
 * source: the text of one file, or { meta, chapters: [text, …], include: [index, …] } for a project.
 * Chapters that are left out still count, so chapter 3 on its own is still chapter 3.
 * opts.notes: 'foot' (print: note sits inline and is floated) or 'end' (web: list at the end)
 * opts.comments: keep highlights and remarks
 * opts.image: (src) => string, maps image paths to something loadable
 */
export function renderDocument(source, { bib = '', notes = 'end', comments = false, image = (s) => s, titlePage = true } = {}) {
  const files = typeof source === 'string' ? [splitFrontMatter(source)] : source.chapters.map(splitFrontMatter)
  const meta = typeof source === 'string' ? files[0].meta : source.meta
  const included = (i) => !source.include || source.include.includes(i)
  const L = labelsFor(meta.lang)
  let env = {}
  const refs = new Bibliography(bib, { style: meta.citations || 'ieee', lang: meta.lang || 'en' })

  const footnotes = []
  const cites = []
  let counting = true
  const walk = (ts) => {
    for (const t of ts) {
      if (t.type === 'citation' && counting) cites.push(t.content)
      if (t.type === 'footnote') { t.meta = { tokens: md.parseInline(t.content, {}) }; walk(t.meta.tokens) }
      if (t.children && t.type !== 'image') walk(t.children)
    }
  }
  const parsed = files.map((f, i) => {
    const e = {}
    const tokens = md.parse(f.body, e)
    counting = included(i)
    walk(tokens)
    return { tokens, env: e }
  })
  refs.collect(cites)

  const R = Object.create(md.renderer)
  R.rules = { ...md.renderer.rules }
  const r = R.rules
  const inner = (ts) => R.render(ts, md.options, env)
  r.math_inline = (t, i) => mathHTML(t[i].content, false)
  r.math_block = (t, i) => `<div class="math-block">${mathHTML(t[i].content, true)}</div>\n`
  r.citation = (t, i) => `<cite class="citation">${refs.citeHTML(t[i].content)}</cite>`
  r.footnote = (t, i) => {
    const html = inner(t[i].meta?.tokens || [])
    footnotes.push(html)
    const n = footnotes.length
    if (notes === 'foot') return `<span class="footnote">${html}</span>`
    return `<sup class="fnref" id="fnref-${n}"><a href="#fn-${n}">${n}</a></sup>`
  }
  const threads = []
  r.comment_open = (t, i) => {
    if (!comments) return ''
    threads.push(t[i].meta.thread)
    return `<mark class="comment" data-thread="${esc(JSON.stringify(t[i].meta.thread))}" data-n="${threads.length}">`
  }
  r.comment_close = () => (comments ? '</mark>' : '')
  r.directive = (t, i) => (t[i].info === 'pagebreak' ? '<div class="pagebreak"></div>\n' : `<!--${t[i].info}-->`)
  r.image = (t, i) => `<img src="${esc(image(t[i].attrGet('src')))}" alt="${esc(R.renderInlineAsText(t[i].children, md.options, env))}">`

  const numbered = isOn(meta.numbered, false)
  const counters = [0, 0, 0, 0, 0, 0]
  const toc = [], figs = [], tabs = [], ids = new Set()
  let nFig = 0, nTab = 0
  const slug = (s) => {
    const base = s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'section'
    let id = /^\d/.test(base) ? 's-' + base : base, n = 2
    while (ids.has(id)) id = `${base}-${n++}`
    ids.add(id)
    return id
  }
  // Contents entries hold neither notes nor comments.
  const plain = (kids) => R.renderInline(kids.filter((k) => !['footnote', 'comment_open', 'comment_close', 'link_open', 'link_close', 'hardbreak'].includes(k.type)), md.options, env)
  r.heading_open = (t, i) => {
    const level = +t[i].tag[1]
    const id = slug(R.renderInlineAsText(t[i + 1].children, md.options, env))
    let num = ''
    if (numbered && !t[i].meta?.unnumbered) {
      counters[level - 1]++
      counters.fill(0, level)
      num = counters.slice(0, level).join('.').replace(/^(0\.)+/, '')
    }
    toc.push({ level, id, num, html: plain(t[i + 1].children) })
    return `<h${level} id="${id}"${num ? '' : ' class="unnumbered"'}>${num ? `<span class="secnum">${num}</span> ` : ''}`
  }
  r.figure_open = (t, i) => {
    const m = t[i].meta
    const has = t[i + 1].children.length
    const n = has ? ++nFig : 0
    if (n) figs.push({ n, id: `fig-${n}`, html: plain(t[i + 1].children) })
    return `<figure${n ? ` id="fig-${n}"` : ''}><img src="${esc(image(m.src))}"${m.width ? ` style="width:${m.width}%"` : ''} alt="${esc(R.renderInlineAsText(t[i + 1].children, md.options, env))}">` +
      (n ? `<figcaption><span class="label">${L.fig} ${n}.</span> ` : '')
  }
  r.figure_close = (t, i) => (t[i - 1].children.length ? '</figcaption>' : '') + '</figure>\n'
  r.paragraph_open = (t, i, o, e, s) => {
    if (t[i].meta?.caption) {
      const n = ++nTab
      tabs.push({ n, id: `tab-${n}`, html: plain(t[i + 1].children) })
      return `<p class="table-caption" id="tab-${n}"><span class="label">${L.tab} ${n}.</span> `
    }
    return s.renderToken(t, i, o)
  }
  const std = (t, i, o, e, s) => s.renderToken(t, i, o)
  r.bullet_list_open = (t, i, o, e, s) => (t[i].meta?.tasks ? '<ul class="tasks">\n' : std(t, i, o, e, s))
  r.list_item_open = (t, i, o, e, s) => (t[i].meta?.inTasks ? `<li class="task"><input type="checkbox" disabled${t[i].meta.checked ? ' checked' : ''}> ` : std(t, i, o, e, s))

  let html = ''
  const chapters = parsed.map((c, i) => {
    env = c.env
    const was = [toc, figs, tabs, footnotes, threads].map((a) => [a, a.length])
    const start = { heads: [...counters], figures: nFig, tables: nTab }
    const out = inner(c.tokens)
    if (included(i)) html += out + '\n'
    else was.forEach(([a, n]) => { a.length = n })
    return start
  })

  const list = (items, cls) => `<nav class="${cls}">` + items.join('') + '</nav>\n'
  const tocLevels = +meta['toc-depth'] || 3
  const parts = {
    toc: () => `<h1 class="listhead unnumbered">${L.toc}</h1>` + list(toc.filter((h) => h.level <= tocLevels).map((h) => `<p class="toc-${h.level}"><a href="#${h.id}">${h.num ? `<span class="secnum">${h.num}</span> ` : ''}<span class="t">${h.html}</span></a></p>`), 'toc'),
    lof: () => `<h1 class="listhead unnumbered">${L.lof}</h1>` + list(figs.map((f) => `<p class="toc-1"><a href="#${f.id}"><span class="secnum">${f.n}</span> <span class="t">${f.html}</span></a></p>`), 'toc lof'),
    lot: () => `<h1 class="listhead unnumbered">${L.lot}</h1>` + list(tabs.map((f) => `<p class="toc-1"><a href="#${f.id}"><span class="secnum">${f.n}</span> <span class="t">${f.html}</span></a></p>`), 'toc lot'),
    bib: () => `<section class="references"><h1 class="unnumbered" id="references">${L.bib}</h1>${refs.listHTML()}</section>\n`,
  }
  const hasBib = html.includes('<!--bib-->')
  if (refs.cited.length || hasBib) toc.push({ level: 1, id: 'references', num: '', html: L.bib })
  if (!hasBib && refs.cited.length) html += '<!--bib-->'
  const hasNotes = notes === 'end' && footnotes.length
  html = html.replace(/<!--(toc|lof|lot|bib)-->/g, (_, k) => parts[k]())

  if (hasNotes)
    html += `<section class="notes"><h2 class="unnumbered">${L.notes}</h2><ol>${footnotes.map((f, i) => `<li id="fn-${i + 1}">${f} <a class="back" href="#fnref-${i + 1}" aria-label="Back">↩</a></li>`).join('')}</ol></section>`

  if (titlePage && meta.title) html = titleHTML(meta, L) + html
  return { html, meta, toc, threads, labels: L, chapters, parts, refs, figs, tabs }
}

export function titleHTML(meta, L = labelsFor(meta.lang)) {
  const line = (k, pre = '') => (meta[k] ? `<p class="${k}">${pre}${esc(meta[k])}</p>` : '')
  return `<header class="titlepage">${line('institution')}${line('faculty')}<div class="titles"><p class="title">${esc(meta.title)}</p>${line('subtitle')}</div>${line('author')}${line('supervisor', L.supervisor + ': ')}${line('degree')}${line('date')}</header>\n`
}
