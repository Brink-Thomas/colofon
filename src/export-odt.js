// Writes an OpenDocument Text file with real headings, footnotes, captions, comments, formulas
// and indexes. Fonts, sizes and spacing are measured from the CSS theme in a hidden page.
import { zipSync, strToU8 } from 'fflate'
import { renderDocument, isOn } from './render.js'
import { fullCss, safeCss } from './themes.js'

const x = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const NS = Object.entries({
  office: 'urn:oasis:names:tc:opendocument:xmlns:office:1.0', style: 'urn:oasis:names:tc:opendocument:xmlns:style:1.0',
  text: 'urn:oasis:names:tc:opendocument:xmlns:text:1.0', table: 'urn:oasis:names:tc:opendocument:xmlns:table:1.0',
  draw: 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0', fo: 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0',
  svg: 'urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0', meta: 'urn:oasis:names:tc:opendocument:xmlns:meta:1.0',
  xlink: 'http://www.w3.org/1999/xlink', dc: 'http://purl.org/dc/elements/1.1/', loext: 'urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0',
}).map(([k, v]) => `xmlns:${k}="${v}"`).join(' ')
const XML = '<?xml version="1.0" encoding="UTF-8"?>\n'

const MM = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, px: 25.4 / 96, pc: 25.4 / 6 }
const toMm = (v) => { const m = /^([\d.]+)(mm|cm|in|pt|px|pc)?$/.exec(v); return m ? +m[1] * (MM[m[2]] || 0) : null }
const SIZES = { a3: [297, 420], a4: [210, 297], a5: [148, 210], b5: [176, 250], letter: [215.9, 279.4], legal: [215.9, 355.6] }

/** Read paper size, margins and page numbers from the @page rules. The last rule wins, as in CSS. */
export function pageSetup(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const s = { w: 210, h: 297, margin: [20, 20, 20, 20], header: null, footer: null }
  const re = /@page\s*\{/g
  let m
  while ((m = re.exec(css))) {
    let d = 1, i = re.lastIndex
    while (i < css.length && d) { if (css[i] === '{') d++; else if (css[i] === '}') d--; i++ }
    const block = css.slice(re.lastIndex, i - 1)
    for (const b of block.matchAll(/@(top|bottom)-(left|center|right)\s*\{([^}]*)\}/g)) {
      const c = /content\s*:\s*([^;]+)/.exec(b[3])?.[1] || ''
      const kind = /counter\(page\)/.test(c) ? 'page' : /string\(/.test(c) ? 'chapter' : null
      const slot = b[1] === 'top' ? 'header' : 'footer'
      if (kind) s[slot] = { kind, align: { left: 'start', center: 'center', right: 'end' }[b[2]], total: /counter\(pages\)/.test(c), italic: /italic/.test(b[3]) }
      else if (s[slot] && /none|normal/.test(c)) s[slot] = null
    }
    const own = block.replace(/@[\w-]+\s*\{[^}]*\}/g, '')
    for (const [, k, v] of own.matchAll(/([\w-]+)\s*:\s*([^;]+)/g)) {
      const val = v.trim().toLowerCase()
      if (k === 'size') {
        const parts = val.split(/\s+/)
        const named = parts.find((p) => SIZES[p])
        const nums = parts.map(toMm).filter(Boolean)
        let [w, h] = named ? SIZES[named] : nums.length ? [nums[0], nums[1] || nums[0]] : [s.w, s.h]
        if (parts.includes('landscape')) [w, h] = [h, w]
        Object.assign(s, { w, h })
      } else if (k === 'margin') {
        const p = val.split(/\s+/).map(toMm)
        if (p.every((n) => n != null)) s.margin = [p[0], p[1] ?? p[0], p[2] ?? p[0], p[3] ?? p[1] ?? p[0]]
      } else if (/^margin-(top|right|bottom|left)$/.test(k)) {
        const n = toMm(val)
        if (n != null) s.margin[['top', 'right', 'bottom', 'left'].indexOf(k.slice(7))] = n
      }
    }
  }
  return s
}
const printRule = (css, sel, what) => new RegExp(sel + '[^{}]*\\{[^}]*' + what).test(css.replace(/\/\*[\s\S]*?\*\//g, ''))

/* ---------- Measuring the theme ---------- */

async function measure(css, lang) {
  const f = document.createElement('iframe')
  f.style.cssText = 'position:fixed;left:-9999px;width:800px;height:600px;visibility:hidden'
  document.body.append(f)
  const doc = f.contentDocument
  doc.open()
  doc.write(`<!doctype html><html lang="${x(lang)}"><style>${safeCss(css)}</style><main class="doc"><h1>x</h1><h2>x</h2><h3>x</h3><h4>x</h4><h5>x</h5><h6>x</h6><p id="p">x <a href="#">x</a> <code>x</code></p><blockquote><p>x</p></blockquote><pre><code>x</code></pre><figure><figcaption>x</figcaption></figure><p class="table-caption">x</p><table><tr><th>x</th><td>x</td></tr></table><p class="ref">x</p><ul><li><p>x</p></li></ul><nav class="toc"><p class="toc-1">x</p></nav><header class="titlepage"><p class="title">x</p><p class="subtitle">x</p><p class="author">x</p></header></main></html>`)
  doc.close()
  const q = (sel, box = sel) => {
    const el = doc.querySelector('.doc ' + sel)
    const c = f.contentWindow.getComputedStyle(el)
    const b = f.contentWindow.getComputedStyle(doc.querySelector('.doc ' + box))
    const px = parseFloat(c.fontSize)
    return {
      font: c.fontFamily.split(',')[0].replace(/["']/g, '').trim(), stack: c.fontFamily, size: px * 0.75,
      lead: (parseFloat(c.lineHeight) || px * 1.3) * 0.75, bold: +c.fontWeight >= 600, italic: c.fontStyle === 'italic',
      align: c.textAlign, color: hex(c.color), top: parseFloat(b.marginTop) * 0.75, bottom: parseFloat(b.marginBottom) * 0.75,
      left: (parseFloat(b.marginLeft) + parseFloat(b.paddingLeft)) * 0.75, indent: parseFloat(c.textIndent) * 0.75,
      hyphens: (c.hyphens || c.webkitHyphens) === 'auto', upper: c.textTransform === 'uppercase', underline: c.textDecorationLine?.includes('underline'),
    }
  }
  const s = { body: q('#p'), quote: q('blockquote p', 'blockquote'), pre: q('pre'), code: q('p code'), link: q('p a'), figcap: q('figcaption'), tabcap: q('.table-caption'), td: q('td'), th: q('th'), ref: q('.ref'), li: q('li p'), toc: q('.toc-1'), title: q('.title'), subtitle: q('.subtitle'), author: q('.author') }
  for (let i = 1; i <= 6; i++) s['h' + i] = q('h' + i)
  f.remove()
  return s
}
const hex = (c) => { const m = c.match(/[\d.]+/g); return !m || !/^rgb/.test(c) ? '#000000' : '#' + m.slice(0, 3).map((n) => Math.round(n).toString(16).padStart(2, '0')).join('') }

// Tells LibreOffice what to fall back on when a font is not installed.
const generic = (f) => (/mono|courier|consol|menlo/i.test(f) ? 'modern' : /sans|arial|calibri|helvet|inter|segoe|system-ui/i.test(f) ? 'swiss' : 'roman')

/* ---------- Writing ---------- */

const pt = (n) => `${(Math.round(n * 100) / 100) || 0}pt`
const textProps = (s, extra = '') => `<style:text-properties style:font-name="${x(s.font)}" fo:font-size="${pt(s.size)}" fo:font-weight="${s.bold ? 'bold' : 'normal'}" fo:font-style="${s.italic ? 'italic' : 'normal'}" fo:color="${s.color}"${s.upper ? ' fo:text-transform="uppercase"' : ''} ${s.hyphens ? 'fo:hyphenate="true" fo:hyphenation-remain-char-count="3" fo:hyphenation-push-char-count="3"' : 'fo:hyphenate="false"'}${extra}/>`
const ALIGN = { justify: 'justify', center: 'center', right: 'end', end: 'end' }
const paraProps = (s, extra = '') => `<style:paragraph-properties fo:margin-top="${pt(s.top)}" fo:margin-bottom="${pt(s.bottom)}" fo:margin-left="${pt(s.left)}" fo:text-indent="${pt(s.indent)}" fo:text-align="${ALIGN[s.align] || 'start'}" style:line-height-at-least="${pt(s.lead)}" ${extra}/>`
const style = (name, display, s, { para = '', parent = '', attrs = '' } = {}) =>
  `<style:style style:name="${name}" style:display-name="${display}" style:family="paragraph"${parent ? ` style:parent-style-name="${parent}"` : ''} ${attrs}>${paraProps(s, para)}${textProps(s)}</style:style>`

async function imageInfo(src) {
  const m = /^data:([\w/+.-]+)(?:;[\w=-]+)*?(;base64)?,(.*)$/s.exec(src)
  if (!m) return null
  const bytes = m[2] ? Uint8Array.from(atob(m[3]), (c) => c.charCodeAt(0)) : strToU8(decodeURIComponent(m[3]))
  const img = new Image()
  img.src = src
  await img.decode().catch(() => {})
  return { bytes, type: m[1], w: img.naturalWidth || 640, h: img.naturalHeight || 400 }
}

export async function odt({ source, bib, css, images = (s) => s, titlePage = true }) {
  const { html, meta, toc, labels } = renderDocument(source, { bib, titlePage, notes: 'foot', comments: true, image: images })
  const all = fullCss(meta, css)
  const S = await measure(all, meta.lang || 'en')
  const P = pageSetup(all)
  const textW = P.w - P.margin[1] - P.margin[3]
  const [lang, land] = (meta.lang || 'en').split(/[-_]/)
  const country = (land || { en: 'GB', nl: 'NL', fr: 'FR', de: 'DE' }[lang] || 'none').toUpperCase()
  const body = new DOMParser().parseFromString(`<main>${html}</main>`, 'text/html').querySelector('main')

  const badge = body.querySelector('.pagelogo img')
  body.querySelector('.pagelogo')?.remove()
  const files = {}
  const manifest = []
  const auto = [] // automatic styles made on the way
  const count = { note: 0, obj: 0, img: 0, frame: 0, table: 0, ann: 0 }
  const pics = new Map()
  for (const img of [badge, ...body.querySelectorAll('img')].filter(Boolean)) {
    const src = img.getAttribute('src')
    if (!pics.has(src)) pics.set(src, await imageInfo(src))
  }

  const frame = (img, maxMm, pct, wide) => {
    const info = pics.get(img.getAttribute('src'))
    if (!info) return `<text:span>[${x(img.getAttribute('alt') || img.getAttribute('src'))}]</text:span>`
    if (!info.path) {
      info.path = `Pictures/image${++count.img}.${{ 'image/svg+xml': 'svg', 'image/jpeg': 'jpg' }[info.type] || info.type.split('/')[1]}`
      files[info.path] = info.bytes
      manifest.push([info.path, info.type])
    }
    const w = wide ? Math.min(maxMm, wide) : pct ? (maxMm * pct) / 100 : Math.min(maxMm, info.w * MM.px)
    return `<draw:frame draw:style-name="Fr" draw:name="Image${++count.frame}" text:anchor-type="as-char" svg:width="${w.toFixed(2)}mm" svg:height="${((w * info.h) / info.w).toFixed(2)}mm"><draw:image xlink:href="${info.path}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad" draw:mime-type="${info.type}"/><svg:title>${x(img.getAttribute('alt'))}</svg:title></draw:frame>`
  }
  const formula = (el) => {
    const name = `Object ${++count.obj}`
    const clone = el.cloneNode(true)
    for (const n of [clone, ...clone.querySelectorAll('*')]) for (const a of ['class', 'style']) n.removeAttribute(a)
    // LibreOffice would show spacing-only nodes as question marks.
    clone.querySelectorAll('mpadded').forEach((n) => { const r = n.ownerDocument.createElementNS(n.namespaceURI, 'mrow'); r.append(...n.childNodes); n.replaceWith(r) })
    // LibreOffice drops the bar, hat or arrow of a formula marked as an accent, so leave that mark out.
    clone.querySelectorAll('[accent], [accentunder]').forEach((n) => { n.removeAttribute('accent'); n.removeAttribute('accentunder') })
    // Its bars sit on the ascender line, far above a small letter; an underscore set above ends up snug.
    clone.querySelectorAll('mover > mo:last-child').forEach((n) => { if (!/^[‾ˉ¯]$/.test(n.textContent)) return
      const bar = n.ownerDocument.createElementNS(n.namespaceURI, 'mtext')
      bar.textContent = '_'
      n.replaceWith(bar) })
    files[`${name}/content.xml`] = strToU8(XML + new XMLSerializer().serializeToString(clone))
    manifest.push([`${name}/`, 'application/vnd.oasis.opendocument.formula'], [`${name}/content.xml`, 'text/xml'])
    return `<draw:frame draw:style-name="FrMath" draw:name="Formula${count.obj}" text:anchor-type="as-char"><draw:object xlink:href="./${name}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>`
  }
  const annotate = (el) => {
    const thread = JSON.parse(el.dataset.thread || '[]')
    if (!thread.length) return `<text:span text:style-name="Tmark">${inline(el)}</text:span>`
    const marks = thread.map((c) => {
      const name = `comment${++count.ann}`
      const date = /^\d{4}-\d\d-\d\d/.test(c.date) ? c.date.replace(' ', 'T') + (c.date.length > 10 ? ':00' : 'T00:00:00') : ''
      return [`<office:annotation office:name="${name}"><dc:creator>${x(c.author || '')}</dc:creator>${date ? `<dc:date>${date}</dc:date>` : ''}<text:p>${x(c.text)}</text:p></office:annotation>`, `<office:annotation-end office:name="${name}"/>`]
    })
    return marks.map((m) => m[0]).join('') + inline(el) + marks.map((m) => m[1]).join('')
  }

  const SPAN = { em: 'Ti', i: 'Ti', strong: 'Tb', b: 'Tb', s: 'Ts', code: 'Tcode', sup: 'Tsup' }
  function inline(el) {
    let out = ''
    for (const n of el.childNodes) {
      if (n.nodeType === 3) { out += x(n.data.replace(/\s+/g, ' ')); continue }
      if (n.nodeType !== 1) continue
      const tag = n.localName
      if (tag === 'br') out += '<text:line-break/>'
      else if (tag === 'math') out += formula(n)
      else if (tag === 'img') out += frame(n, textW)
      else if (tag === 'mark') out += annotate(n)
      else if (n.classList.contains('footnote')) out += `<text:note text:id="ftn${++count.note}" text:note-class="footnote"><text:note-citation>${count.note}</text:note-citation><text:note-body><text:p text:style-name="Footnote">${inline(n)}</text:p></text:note-body></text:note>`
      else if (n.classList.contains('refnum')) out += x(n.textContent) + '<text:tab/>'
      else if (n.classList.contains('secnum') || tag === 'input') continue
      else if (tag === 'a') out += `<text:a xlink:type="simple" xlink:href="${x(n.getAttribute('href'))}"${/^#/.test(n.getAttribute('href')) ? ' text:style-name="Plain" text:visited-style-name="Plain"' : ''}>${inline(n)}</text:a>`
      else if (SPAN[tag]) out += `<text:span text:style-name="${SPAN[tag]}">${inline(n)}</text:span>`
      else out += inline(n)
    }
    return out
  }
  const mark = (id, content) => (id ? `<text:bookmark-start text:name="${x(id)}"/>${content}<text:bookmark-end text:name="${x(id)}"/>` : content)
  const p = (name, content, id) => `<text:p text:style-name="${name}">${mark(id, content)}</text:p>`
  const caption = (el, name, seq, id) => {
    const label = el.querySelector('.label')
    const n = /(\d+)/.exec(label.textContent)[1]
    label.remove()
    return `<text:p text:style-name="${name}">${mark(id, `<text:span text:style-name="Tb">${labels[seq === 'Figure' ? 'fig' : 'tab']} <text:sequence text:ref-name="ref${seq}${n}" text:name="${seq}" text:formula="ooow:${seq}+1" style:num-format="1">${n}</text:sequence>.</text:span>${inline(el)}`)}</text:p>`
  }
  const breaks = { before: false }
  const INLINE = new Set(['a', 'em', 'strong', 's', 'code', 'cite', 'span', 'mark', 'sup', 'math', 'img', 'br', 'input'])

  function list(el, depth, top) {
    const tag = el.classList.contains('tasks') ? 'Ltask' : el.localName === 'ol' ? 'Lnum' : 'Lbul'
    let out = `<text:list${` text:style-name="${tag}"`}${top ? ` xml:id="list${count.frame++}" text:continue-numbering="false"` : ''}>`
    ;[...el.children].forEach((li, i) => {
      const start = !i && +el.getAttribute('start')
      const box = [...li.children].find((c) => c.localName === 'input')
      const lead = box ? (box.hasAttribute('checked') ? '☑ ' : '☐ ') : ''
      out += `<text:list-item${start ? ` text:start-value="${start}"` : ''}>`
      // Tight items hold text directly; wrap each run of it in a paragraph.
      let run = li.ownerDocument.createElement('span')
      let first = lead
      const flush = () => { if (run.textContent.trim() || run.children.length) { out += p('List_20_Contents', first + inline(run)); first = '' } run = li.ownerDocument.createElement('span') }
      for (const c of [...li.childNodes]) {
        if (c === box) continue
        if (c.nodeType === 3 || INLINE.has(c.localName)) run.append(c)
        else { flush(); if (c.localName === 'p') { out += p('List_20_Contents', first + inline(c)); first = '' } else out += block(c, depth + 1) }
      }
      flush()
      out += '</text:list-item>'
    })
    return out + '</text:list>'
  }
  function table(el) {
    const rows = [...el.querySelectorAll('tr')]
    const cols = Math.max(...rows.map((r) => r.children.length))
    const len = Array.from({ length: cols }, (_, i) => Math.min(60, Math.max(6, ...rows.map((r) => (r.children[i]?.textContent.length || 0) + 3))))
    const sum = len.reduce((a, b) => a + b, 0)
    const w = Math.min(textW, sum * S.td.size * 0.5 * MM.pt + cols * 4)
    const t = `Table${++count.table}`
    auto.push(`<style:style style:name="${t}" style:family="table"><style:table-properties style:width="${w.toFixed(1)}mm" table:align="center" fo:margin-bottom="16pt" style:may-break-between-rows="true"/></style:style>`)
    len.forEach((l, i) => auto.push(`<style:style style:name="${t}.${i}" style:family="table-column"><style:table-column-properties style:column-width="${((w * l) / sum).toFixed(2)}mm"/></style:style>`))
    const row = (r, ri) => '<table:table-row>' + Array.from({ length: cols }, (_, i) => {
      const c = r.children[i]
      const a = c && /text-align:\s*(\w+)/.exec(c.getAttribute('style') || '')?.[1]
      const edge = ri === 0 ? 'Chead' : ri === rows.length - 1 ? 'Clast' : 'Cmid'
      return `<table:table-cell table:style-name="${edge}" office:value-type="string">${p((ri === 0 ? 'Table_20_Heading' : 'Table_20_Contents') + ({ right: '_right', center: '_center' }[a] || ''), c ? inline(c) : '')}</table:table-cell>`
    }).join('') + '</table:table-row>'
    return `<table:table table:name="${t}" table:style-name="${t}">${len.map((_, i) => `<table:table-column table:style-name="${t}.${i}"/>`).join('')}<table:table-header-rows>${row(rows[0], 0)}</table:table-header-rows>${rows.slice(1).map((r, i) => row(r, i + 1)).join('')}</table:table>`
  }
  function index(nav, title) {
    const kind = nav.classList.contains('lof') ? 'lof' : nav.classList.contains('lot') ? 'lot' : 'toc'
    const [el, src] = {
      toc: ['table-of-content', `<text:table-of-content-source text:outline-level="${+meta['toc-depth'] || 3}" text:use-index-marks="false">`],
      lof: ['illustration-index', '<text:illustration-index-source text:caption-sequence-name="Figure" text:caption-sequence-format="text">'],
      lot: ['table-index', '<text:table-index-source text:caption-sequence-name="Table" text:caption-sequence-format="text">'],
    }[kind]
    const parts = '<text:index-entry-text/><text:index-entry-tab-stop style:type="right" style:leader-char="."/><text:index-entry-page-number/><text:index-entry-link-end/>'
    const templates = kind === 'toc'
      ? [1, 2, 3, 4, 5, 6].map((l) => `<text:table-of-content-entry-template text:outline-level="${l}" text:style-name="Contents_20_${Math.min(l, 3)}"><text:index-entry-link-start/><text:index-entry-chapter/><text:index-entry-span> </text:index-entry-span>${parts}</text:table-of-content-entry-template>`).join('')
      : `<text:${el}-entry-template text:style-name="Contents_20_1"><text:index-entry-link-start/>${parts}</text:${el}-entry-template>`
    const head = p('Contents_20_Heading', x(title))
    const rows = [...nav.querySelectorAll('p')].map((e) => {
      const a = e.querySelector('a')
      const num = a.querySelector('.secnum')?.textContent || ''
      const id = decodeURIComponent(a.getAttribute('href').slice(1))
      const label = kind === 'toc' ? num : `${labels[kind === 'lof' ? 'fig' : 'tab']} ${num}.`
      return `<text:p text:style-name="Contents_20_${Math.min(3, +/toc-(\d)/.exec(e.className)[1])}"><text:a xlink:type="simple" xlink:href="#${x(id)}" text:style-name="Plain" text:visited-style-name="Plain">${label ? x(label) + ' ' : ''}${inline(a.querySelector('.t'))}<text:tab/><text:bookmark-ref text:reference-format="page" text:ref-name="${x(id)}">1</text:bookmark-ref></text:a></text:p>`
    }).join('')
    const name = { toc: 'Contents1', lof: 'Figures1', lot: 'Tables1' }[kind]
    return `<text:${el} text:name="${name}" text:protected="false">${src}<text:index-title-template text:style-name="Contents_20_Heading">${x(title)}</text:index-title-template>${templates}</text:${el}-source><text:index-body><text:index-title text:name="${name}_Head">${head}</text:index-title>${rows}</text:index-body></text:${el}>`
  }
  function block(el, depth = 0) {
    const tag = el.localName
    if (el.nodeType !== 1) return ''
    if (el.classList.contains('titlepage')) {
      const ps = [...el.querySelectorAll('p')]
      const logos = [...el.querySelectorAll('.logo')].map((i) => frame(i, textW, 0, parseFloat(i.style.width)))
      const row = logos.length ? `<text:p text:style-name="${logos.length > 1 ? 'Logos' : 'Logo'}${ownTitlePage ? '_first' : ''}">${logos.join('<text:tab/>')}</text:p>` : ''
      return row + ps.map((q, i) => p((q.className === 'title' ? 'Title' : q.className === 'subtitle' ? 'Subtitle' : 'Title_20_Details') + (i === 0 && !row ? '_first' : '') + (i === ps.length - 1 && ownTitlePage ? '_last' : ''), inline(q))).join('')
    }
    if (el.classList.contains('listhead')) { const nav = el.nextElementSibling; const out = index(nav, el.textContent); nav.remove(); return out }
    if (/^h[1-6]$/.test(tag)) {
      const l = +tag[1]
      const plain = numbered && el.classList.contains('unnumbered')
      const first = breaks.before; breaks.before = false
      return `<text:h text:style-name="Heading_20_${l}${first ? '_break' : ''}" text:outline-level="${l}"${plain ? ' text:is-list-header="true"' : ''}>${mark(el.id, inline(el).trim())}</text:h>`
    }
    if (el.classList.contains('pagebreak')) { breaks.before = true; return '' }
    if (el.classList.contains('columnbreak')) return '' // an ODT has one column
    let brk = ''
    if (breaks.before) { breaks.before = false; brk = '<text:p text:style-name="PageBreak"/>' }
    if (el.classList.contains('math-block')) return brk + p('Formula', inline(el))
    if (tag === 'p') return brk + (el.classList.contains('table-caption') ? caption(el, 'Table_20_Caption', 'Table', el.id) : p(el.classList.contains('ref') ? 'Bibliography' : 'Text_20_body', inline(el), el.id))
    if (tag === 'ul' || tag === 'ol') return brk + list(el, depth, !depth)
    if (tag === 'blockquote') return brk + [...el.children].map((c) => (c.localName === 'p' ? p('Quotations', inline(c)) : block(c, depth))).join('')
    if (tag === 'pre') return brk + el.textContent.replace(/\n$/, '').split('\n').map((l) => p('Preformatted_20_Text', x(l).replace(/\t/g, '<text:tab/>').replace(/ {2,}|^ /g, (m) => `<text:s text:c="${m.length}"/>`))).join('') + p('Small_20_Gap', '')
    if (tag === 'hr') return brk + p('Horizontal_20_Line', '')
    if (tag === 'table') return brk + table(el)
    if (tag === 'figure') {
      const img = el.querySelector('img')
      const cap = el.querySelector('figcaption')
      return brk + p('Figure', frame(img, textW, parseFloat(/width:\s*([\d.]+)%/.exec(img.getAttribute('style') || '')?.[1]) || 0)) + (cap ? caption(cap, 'Figure_20_Caption', 'Figure', el.id) : '')
    }
    return brk + [...el.children].map((c) => block(c, depth)).join('')
  }

  const numbered = isOn(meta.numbered, false)
  const hasTitle = !!body.querySelector('.titlepage')
  const ownTitlePage = hasTitle && printRule(all, '\\.titlepage', 'break-after:\\s*page')
  const chapters = printRule(all, '\\.doc h1', 'break-before:\\s*page')
  let content = ''
  for (let el = body.firstElementChild; el; el = el.nextElementSibling) content += block(el)

  /* styles.xml */
  const small = (s, k) => ({ ...s, size: s.size * k, lead: s.size * k * 1.35 })
  const flat = (s, o) => ({ ...s, top: 0, bottom: 0, left: 0, indent: 0, ...o })
  const fonts = [...new Map(Object.values(S).map((s) => [s.font, s.stack])).entries()]
  const family = (stack) => stack.split(',').map((f) => f.replace(/["']/g, '').trim()).filter((f) => !/^(serif|sans-serif|monospace|system-ui|ui-\w+|math)$/.test(f)).map((f) => `'${x(f)}'`).join(', ')
  const newPage = 'fo:break-before="page" '
  const heads = [1, 2, 3, 4, 5, 6].map((l) => {
    const s = S['h' + l]
    const lvl = `style:default-outline-level="${l}" style:next-style-name="Text_20_body" style:class="text"`
    const top = l === 1 && chapters ? { ...s, top: 50 } : s
    return style(`Heading_20_${l}`, `Heading ${l}`, top, { para: `fo:keep-with-next="always" ${l === 1 && chapters ? newPage : ''}`, attrs: lvl }) +
      `<style:style style:name="Heading_20_${l}_break" style:display-name="Heading ${l} new page" style:family="paragraph" style:parent-style-name="Heading_20_${l}"><style:paragraph-properties fo:break-before="page"/></style:style>`
  }).join('')
  const outline = '<text:outline-style style:name="Outline">' + [1, 2, 3, 4, 5, 6].map((l) => `<text:outline-level-style text:level="${l}" style:num-format="${numbered ? '1' : ''}"${numbered && l > 1 ? ` text:display-levels="${l}"` : ''}><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="${numbered ? 'space' : 'nothing'}"/></style:list-level-properties></text:outline-level-style>`).join('') + '</text:outline-style>'
  const right = `<style:tab-stops><style:tab-stop style:position="${textW}mm" style:type="right"/></style:tab-stops>`
  const tocStyle = (l) => { const s = flat(S.toc, { top: l === 1 ? S.toc.top : 0, left: (l - 1) * 16, align: 'left', hyphens: false }); return style(`Contents_20_${l}`, `Contents ${l}`, s).replace(/(<style:paragraph-properties[^>]*)\/>/, `$1>${right.replace(`${textW}mm`, `${(textW - s.left * MM.pt).toFixed(1)}mm`)}</style:paragraph-properties>`) }
  const cen = 'center'
  const titleAlign = ownTitlePage ? cen : 'left'
  const T = { Title: { ...S.title, align: titleAlign, top: ownTitlePage ? 110 : 0, bottom: 10 }, Subtitle: { ...S.subtitle, align: titleAlign, bottom: 30 }, 'Title_20_Details': { ...S.author, align: titleAlign, indent: 0, bottom: 6 } }
  const titles = Object.entries(T).map(([n, s]) => {
    const d = n.replace('_20_', ' ')
    const master = 'style:master-page-name="First_20_Page"'
    return style(n, d, { ...s, hyphens: false }) +
      `<style:style style:name="${n}_first" style:display-name="${d} first" style:family="paragraph" style:parent-style-name="${n}" ${ownTitlePage ? master : ''}><style:paragraph-properties fo:margin-top="${ownTitlePage ? '40mm' : '0mm'}" style:page-number="auto"/></style:style>` +
      `<style:style style:name="${n}_last" style:display-name="${d} last" style:family="paragraph" style:parent-style-name="${n}"><style:paragraph-properties fo:margin-top="60mm" fo:break-after="page"/></style:style>`
  }).join('')
  const tdS = flat(S.td, { hyphens: false })
  const thS = flat(S.th, { hyphens: false })
  const cellAligns = (n, d, s) => style(n, d, s) + style(n + '_right', d + ' right', { ...s, align: 'right' }) + style(n + '_center', d + ' center', { ...s, align: cen })
  // The logo and the running text share one line, each at its own tab stop.
  const badgeH = badge ? parseFloat(badge.style.height) : 0
  const badgeInfo = badge && pics.get(badge.getAttribute('src'))
  const badgeXml = badgeInfo ? frame(badge, textW, 0, (badgeH * badgeInfo.w) / badgeInfo.h) : ''
  if (badgeXml && !P.header) P.header = { kind: 'none', align: 'center' }
  const field = (slot) => {
    const c = P[slot]
    if (!c) return ''
    const inner = c.kind === 'none' ? '' : c.kind === 'page' ? '<text:page-number text:select-page="current">1</text:page-number>' + (c.total ? ' / <text:page-count>1</text:page-count>' : '') : '<text:chapter text:display="number-and-name" text:outline-level="1"/>'
    const cells = { start: '', center: '', end: '' }
    cells[c.align] = inner
    if (slot === 'header' && badgeXml) cells[{ left: 'start', center: 'center', right: 'end' }[meta['logo-pages']]] = badgeXml
    return `<style:${slot}><text:p text:style-name="${slot === 'header' ? 'Header' : 'Footer'}">${cells.start}<text:tab/>${cells.center}<text:tab/>${cells.end}</text:p></style:${slot}>`
  }
  const edgeTabs = `<style:tab-stops><style:tab-stop style:position="${textW / 2}mm" style:type="center"/><style:tab-stop style:position="${textW}mm" style:type="right"/></style:tab-stops>`
  const hf = (slot) => style(slot === 'header' ? 'Header' : 'Footer', slot === 'header' ? 'Header' : 'Footer', flat(small(S.body, 0.85), { align: 'left', italic: !!P[slot]?.italic, hyphens: false })).replace(/(<style:paragraph-properties[^>]*)\/>/, `$1>${edgeTabs}</style:paragraph-properties>`)
  const headH = badgeXml ? Math.max(12, badgeH + 4) : 12
  const gap = 8
  const layout = (name, h, f) => `<style:page-layout style:name="${name}"><style:page-layout-properties fo:page-width="${P.w}mm" fo:page-height="${P.h}mm" style:print-orientation="${P.w > P.h ? 'landscape' : 'portrait'}" fo:margin-top="${Math.max(5, P.margin[0] - (h ? headH : 0))}mm" fo:margin-right="${P.margin[1]}mm" fo:margin-bottom="${P.margin[2] - (f ? 12 : 0)}mm" fo:margin-left="${P.margin[3]}mm"><style:footnote-sep style:width="0.5pt" style:distance-before-sep="2mm" style:distance-after-sep="2mm" style:line-style="solid" style:adjustment="left" style:rel-width="25%" style:color="#000000"/></style:page-layout-properties>` +
    (h ? `<style:header-style><style:header-footer-properties fo:min-height="${headH}mm" svg:height="${headH}mm" fo:margin-bottom="${badgeXml ? 3 : gap}mm" style:dynamic-spacing="false"/></style:header-style>` : '') +
    (f ? `<style:footer-style><style:header-footer-properties fo:min-height="12mm" svg:height="12mm" fo:margin-top="${gap}mm" style:dynamic-spacing="false"/></style:footer-style>` : '') + '</style:page-layout>'
  const bullets = ['•', '–', '•', '–', '•', '–']
  const lvl = (l) => `<style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="${l * 6}mm" fo:text-indent="-6mm" fo:margin-left="${l * 6}mm"/></style:list-level-properties>`
  const lists = '<text:list-style style:name="Lbul" style:display-name="Bullets">' + bullets.map((b, i) => `<text:list-level-style-bullet text:level="${i + 1}" text:bullet-char="${b}">${lvl(i + 1)}</text:list-level-style-bullet>`).join('') + '</text:list-style>' +
    '<text:list-style style:name="Lnum" style:display-name="Numbers">' + ['1', 'a', 'i', '1', 'a', 'i'].map((f, i) => `<text:list-level-style-number text:level="${i + 1}" style:num-format="${f}" style:num-suffix=".">${lvl(i + 1)}</text:list-level-style-number>`).join('') + '</text:list-style>' +
    '<text:list-style style:name="Ltask" style:display-name="Tasks">' + bullets.map((_, i) => `<text:list-level-style-number text:level="${i + 1}" style:num-format=""><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="nothing" fo:margin-left="${i * 6}mm"/></style:list-level-properties></text:list-level-style-number>`).join('') + '</text:list-style>'
  const locale = `fo:language="${x(lang)}" fo:country="${x(country)}"`
  const capNext = 'fo:keep-with-next="always" '

  const stylesXml = `${XML}<office:document-styles ${NS} office:version="1.3"><office:font-face-decls> ${fonts.map(([f, stack]) => `<style:font-face style:name="${x(f)}" svg:font-family="${family(stack) || `'${x(f)}'`}" style:font-family-generic="${generic(f)}"/>`).join('')}</office:font-face-decls><office:styles>` +
    `<style:default-style style:family="paragraph"><style:paragraph-properties style:tab-stop-distance="12mm"/><style:text-properties ${locale} style:font-name="${x(S.body.font)}" fo:font-size="${pt(S.body.size)}"/></style:default-style>` +
    `<style:default-style style:family="graphic"><style:graphic-properties/></style:default-style>` +
    style('Standard', 'Standard', flat(S.body), { attrs: 'style:class="text"' }) +
    style('Text_20_body', 'Text body', S.body, { parent: 'Standard', para: 'fo:orphans="2" fo:widows="2" ' }) + heads + titles +
    style('Quotations', 'Quotations', { ...S.quote, bottom: S.body.bottom, top: 0 }) +
    style('Preformatted_20_Text', 'Preformatted Text', flat(S.pre), { para: 'fo:background-color="#f2f2f2" ' }) +
    style('Small_20_Gap', 'Small Gap', flat({ ...S.body, size: 4, lead: 8 })) + style('PageBreak', 'Page Break', flat({ ...S.body, size: 2, lead: 2 }), { para: newPage }) +
    style('Horizontal_20_Line', 'Horizontal Line', flat({ ...S.body, size: 4, lead: 8, bottom: 12 }), { para: 'fo:border-bottom="0.5pt solid #000000" fo:margin-right="50mm" ' }).replace(/fo:margin-left="[^"]*"/, 'fo:margin-left="50mm"') +
    style('Figure', 'Figure', flat(S.body, { align: cen, top: 14 }), { para: capNext }) +
    style('Figure_20_Caption', 'Figure Caption', { ...S.figcap, left: 0, bottom: 16 }) + style('Table_20_Caption', 'Table Caption', { ...S.tabcap, left: 0 }, { para: capNext }) +
    style('Formula', 'Formula', flat(S.body, { align: cen, top: S.body.size * 0.8, bottom: S.body.size * 0.8 })) +
    cellAligns('Table_20_Contents', 'Table Contents', tdS) + cellAligns('Table_20_Heading', 'Table Heading', thS) +
    style('List_20_Contents', 'List Contents', { ...S.li, left: 0, indent: 0 }) + style('Bibliography', 'Bibliography', { ...S.ref }) +
    style('Footnote', 'Footnote', flat(small(S.body, 0.85), { left: 12, indent: -12, align: 'left' })) +
    style('Contents_20_Heading', 'Contents Heading', { ...S.h1, top: chapters ? 50 : S.h1.top }, { para: capNext + (chapters || printRule(all, '\\.listhead', 'break-before:\\s*page') ? newPage : '') }) +
    [1, 2, 3].map(tocStyle).join('') + hf('header') + hf('footer') +
    `<style:style style:name="Ti" style:display-name="Emphasis" style:family="text"><style:text-properties fo:font-style="italic"/></style:style><style:style style:name="Tb" style:display-name="Strong Emphasis" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style><style:style style:name="Ts" style:display-name="Strikethrough" style:family="text"><style:text-properties style:text-line-through-style="solid"/></style:style><style:style style:name="Tsup" style:display-name="Superscript" style:family="text"><style:text-properties style:text-position="super 65%"/></style:style><style:style style:name="Tmark" style:display-name="Highlight" style:family="text"><style:text-properties fo:background-color="#ffe27a"/></style:style><style:style style:name="Plain" style:display-name="Plain Link" style:family="text"/><style:style style:name="Tcode" style:display-name="Source Text" style:family="text"><style:text-properties style:font-name="${x(S.code.font)}" fo:font-size="${pt(S.code.size)}"/></style:style><style:style style:name="Internet_20_link" style:display-name="Internet link" style:family="text"><style:text-properties fo:color="${S.link.color}"${S.link.underline ? ' style:text-underline-style="solid"' : ''}/></style:style>` +
    outline + lists + '<text:notes-configuration text:note-class="footnote" style:num-format="1" text:start-value="0" text:footnotes-position="page" text:start-numbering-at="document"/>' +
    `</office:styles><office:automatic-styles>${layout('Main', P.header, P.footer)}${layout('First', null, null)}</office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="Main">${field('header')}${field('footer')}</style:master-page><style:master-page style:name="First_20_Page" style:display-name="First Page" style:page-layout-name="First" style:next-style-name="Standard"/></office:master-styles></office:document-styles>`

  const logoTabs = `<style:tab-stops><style:tab-stop style:position="${textW}mm" style:type="right"/></style:tab-stops>`
  for (const [n, a] of [['Logo', ownTitlePage ? 'center' : 'start'], ['Logos', 'start']]) for (const first of [false, true]) auto.push(`<style:style style:name="${n}${first ? '_first' : ''}" style:family="paragraph" style:parent-style-name="Standard"${first ? ' style:master-page-name="First_20_Page"' : ''}><style:paragraph-properties fo:text-align="${a}" fo:margin-bottom="10mm">${logoTabs}</style:paragraph-properties></style:style>`)
  const cellStyle = (n, b) => `<style:style style:name="${n}" style:family="table-cell"><style:table-cell-properties fo:padding="1mm" fo:padding-left="2.5mm" fo:padding-right="2.5mm" ${b}/></style:style>`
  const contentXml = `${XML}<office:document-content ${NS} office:version="1.3"><office:automatic-styles>${auto.join('')}` +
    cellStyle('Chead', 'fo:border-top="1pt solid #000000" fo:border-bottom="0.5pt solid #000000"') + cellStyle('Cmid', 'fo:border="none"') + cellStyle('Clast', 'fo:border-bottom="1pt solid #000000"') +
    '<style:style style:name="Fr" style:family="graphic"><style:graphic-properties style:vertical-pos="top" style:vertical-rel="baseline" fo:border="none"/></style:style><style:style style:name="FrMath" style:family="graphic"><style:graphic-properties style:vertical-pos="middle" style:vertical-rel="text" fo:border="none" fo:padding="0mm"/></style:style>' +
    `</office:automatic-styles><office:body><office:text><text:sequence-decls><text:sequence-decl text:display-outline-level="0" text:name="Figure"/><text:sequence-decl text:display-outline-level="0" text:name="Table"/></text:sequence-decls>${content}</office:text></office:body></office:document-content>`
  const metaXml = `${XML}<office:document-meta ${NS} office:version="1.3"><office:meta><meta:generator>Colofon</meta:generator><dc:title>${x(meta.title)}</dc:title><dc:creator>${x(meta.author)}</dc:creator><meta:initial-creator>${x(meta.author)}</meta:initial-creator><dc:language>${x(lang)}-${x(country)}</dc:language></office:meta></office:document-meta>`
  // Ask LibreOffice to fill in page numbers of links when it opens the file.
  const settings = `${XML}<office:document-settings ${NS} xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0" office:version="1.3"><office:settings><config:config-item-set config:name="ooo:configuration-settings"><config:config-item config:name="FieldAutoUpdate" config:type="boolean">true</config:config-item></config:config-item-set></office:settings></office:document-settings>`

  const type = 'application/vnd.oasis.opendocument.text'
  const man = `${XML}<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="${type}"/>${[['content.xml', 'text/xml'], ['styles.xml', 'text/xml'], ['meta.xml', 'text/xml'], ['settings.xml', 'text/xml'], ...manifest].map(([f, t]) => `<manifest:file-entry manifest:full-path="${f}" manifest:media-type="${t}"/>`).join('')}</manifest:manifest>`
  return zipSync({
    mimetype: [strToU8(type), { level: 0 }],
    'META-INF/manifest.xml': strToU8(man), 'content.xml': strToU8(contentXml), 'styles.xml': strToU8(stylesXml), 'meta.xml': strToU8(metaXml), 'settings.xml': strToU8(settings), ...files,
  })
}
