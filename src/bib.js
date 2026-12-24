// A small BibTeX reader and two reference styles: author–date (APA 7) and numbered (IEEE).
const ACCENTS = { "'": '\u0301', '`': '\u0300', '^': '\u0302', '"': '\u0308', '~': '\u0303', c: '\u0327', v: '\u030C', '=': '\u0304', '.': '\u0307', u: '\u0306', H: '\u030B', k: '\u0328', r: '\u030A' }
const LETTERS = { ss: 'ß', o: 'ø', O: 'Ø', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å', l: 'ł', L: 'Ł', i: 'i', j: 'j' }

export function detex(s = '') {
  return s
    .replace(/\\(['`^"~=.])\s*\{?\\?([A-Za-z])\}?/g, (_, a, l) => (l + ACCENTS[a]).normalize('NFC'))
    .replace(/\\([cvuHkr])(?:\s*\{([A-Za-z])\}|\s+([A-Za-z]))/g, (_, a, l, m) => ((l || m) + ACCENTS[a]).normalize('NFC'))
    .replace(/\\(ss|ae|AE|oe|OE|aa|AA|[oOlLij])(?![A-Za-z])\s*(?:\{\})?/g, (_, l) => LETTERS[l])
    .replace(/\\(?:emph|textit|textbf|texttt|url)\s*/g, '')
    .replace(/\\([&%$#_{}])/g, '$1')
    .replace(/[{}]/g, '').replace(/~/g, '\u00A0').replace(/---/g, '—').replace(/--/g, '–')
    .replace(/\s+/g, ' ').trim()
}

export function parseBib(text = '') {
  const entries = {}
  const strings = { jan: '1', feb: '2', mar: '3', apr: '4', may: '5', jun: '6', jul: '7', aug: '8', sep: '9', oct: '10', nov: '11', dec: '12' }
  let i = 0
  const ws = () => { while (/\s/.test(text[i] || '')) i++ }
  function value() {
    let out = ''
    for (;;) {
      ws()
      if (text[i] === '{') {
        let d = 1, s = ++i
        while (i < text.length && d) { if (text[i] === '\\') i++; else if (text[i] === '{') d++; else if (text[i] === '}') d--; i++ }
        out += text.slice(s, i - 1)
      } else if (text[i] === '"') {
        let d = 0, s = ++i
        while (i < text.length && !(text[i] === '"' && !d)) { if (text[i] === '\\') i++; else if (text[i] === '{') d++; else if (text[i] === '}') d--; i++ }
        out += text.slice(s, i++)
      } else {
        const m = /^[^\s,}#]+/.exec(text.slice(i, i + 200))
        if (!m) return out
        i += m[0].length
        out += strings[m[0].toLowerCase()] ?? m[0]
      }
      ws()
      if (text[i] !== '#') return out
      i++
    }
  }
  while ((i = text.indexOf('@', i)) >= 0) {
    const head = /^@\s*(\w+)\s*[{(]\s*/.exec(text.slice(i, i + 100))
    if (!head) { i++; continue }
    const start = i
    i += head[0].length
    const type = head[1].toLowerCase()
    if (type === 'comment' || type === 'preamble') continue
    let key = null
    if (type !== 'string') {
      const k = /^([^\s,}]+)\s*,?/.exec(text.slice(i, i + 300))
      if (!k) continue
      key = k[1]
      i += k[0].length
    }
    const fields = {}
    for (;;) {
      ws()
      const f = /^([\w-]+)\s*=\s*/.exec(text.slice(i, i + 100))
      if (!f) break
      i += f[0].length
      const name = f[1].toLowerCase()
      fields[name === 'type' ? 'type_' : name] = value()
      ws()
      if (text[i] === ',') i++
    }
    ws()
    if (text[i] === '}' || text[i] === ')') i++
    if (type === 'string') Object.assign(strings, Object.fromEntries(Object.entries(fields).map(([a, b]) => [a.toLowerCase(), b])))
    else entries[key] = { key, type, raw: text.slice(start, i), ...fields }
  }
  return entries
}

function names(s = '') {
  const parts = []
  let d = 0, last = 0
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '{') d++
    else if (s[i] === '}') d--
    else if (!d && /^\s+and\s+/i.test(s.slice(i, i + 8))) { parts.push(s.slice(last, i)); i += /^\s+and\s+/i.exec(s.slice(i))[0].length - 1; last = i + 1 }
  }
  parts.push(s.slice(last))
  return parts.map((p) => p.trim()).filter(Boolean).map((p) => {
    if (/^others$/i.test(p)) return { others: true }
    if (/^\{.*\}$/.test(p)) return { family: detex(p), given: '' }
    if (p.includes(',')) {
      const [family, ...g] = p.split(',').map(detex)
      return { family, given: g.at(-1) || '' }
    }
    const w = detex(p).split(' ')
    let k = w.length - 1
    while (k > 1 && /^[a-zà-ÿ]/.test(w[k - 1])) k--
    return { family: w.slice(k).join(' '), given: w.slice(0, k).join(' ') }
  })
}
const initials = (g) => g.split(/[\s.]+/).filter(Boolean).map((x) => x.split('-').map((y) => y[0].toUpperCase() + '.').join('-')).join(' ')
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const it = (s) => (s ? `<em>${esc(s)}</em>` : '')

const WORDS = {
  en: { nd: 'n.d.', and: '&', andText: 'and', ed: 'Ed.', eds: 'Eds.', in: 'In', phd: 'Doctoral dissertation', ma: 'Master’s thesis', p: 'p.', pp: 'pp.', iphd: 'Ph.D. dissertation', ima: 'M.S. thesis', iba: 'B.S. thesis', accessed: 'Accessed', available: 'Available' },
  nl: { nd: 'z.d.', and: '&', andText: 'en', ed: 'Red.', eds: 'Reds.', in: 'In', phd: 'Proefschrift', ma: 'Masterscriptie', p: 'p.', pp: 'pp.', iphd: 'proefschrift', ima: 'masterproef', iba: 'bachelorproef', accessed: 'Geraadpleegd', available: 'Beschikbaar' },
  fr: { nd: 's. d.', and: 'et', andText: 'et', ed: 'dir.', eds: 'dir.', in: 'Dans', phd: 'Thèse de doctorat', ma: 'Mémoire de maîtrise', p: 'p.', pp: 'p.', iphd: 'thèse de doctorat', ima: 'mémoire de master', iba: 'mémoire de bachelier', accessed: 'Consulté', available: 'Disponible' },
  de: { nd: 'o. J.', and: '&', andText: 'und', ed: 'Hrsg.', eds: 'Hrsg.', in: 'In', phd: 'Dissertation', ma: 'Masterarbeit', p: 'S.', pp: 'S.', iphd: 'Dissertation', ima: 'Masterarbeit', iba: 'Bachelorarbeit', accessed: 'Zugriff', available: 'Verfügbar' },
}

const yearOf = (e) => detex(e.year || (e.date || '').slice(0, 4))
const linkOf = (e) => {
  const doi = detex(e.doi || '').replace(/^https?:\/\/(dx\.)?doi\.org\//, '')
  const url = doi ? 'https://doi.org/' + doi : (e.url || '').replace(/[{}\\]/g, '').trim()
  return /^https?:\/\//.test(url) ? `<a href="${esc(url)}">${esc(url)}</a>` : ''
}

export class Bibliography {
  constructor(text, { style = 'ieee', lang = 'en' } = {}) {
    this.entries = parseBib(text)
    this.style = style
    this.w = WORDS[lang.slice(0, 2)] || WORDS.en
    this.cited = []
    this.suffix = {}
  }

  static parseCite(raw) {
    return raw.split(';').map((s) => {
      const m = /^\s*(-?)@([\w][\w:.#$%&+?<>~/-]*)\s*,?\s*(.*?)\s*$/.exec(s)
      if (!m) return null
      return { suppress: !!m[1], key: m[2].replace(/[.:]+$/, ''), loc: m[3] }
    }).filter(Boolean)
  }

  /** Collect every citation first: numbers and a/b suffixes depend on the whole document. */
  collect(raws) {
    for (const raw of raws) for (const c of Bibliography.parseCite(raw))
      if (this.entries[c.key] && !this.cited.includes(c.key)) this.cited.push(c.key)
    const groups = {}
    for (const k of this.sorted()) (groups[this.short(this.entries[k]) + yearOf(this.entries[k])] ||= []).push(k)
    this.suffix = {}
    for (const g of Object.values(groups)) if (g.length > 1) g.forEach((k, i) => (this.suffix[k] = String.fromCharCode(97 + i)))
  }

  people(e) { return names(e.author || e.editor || '') }

  short(e) {
    const p = this.people(e)
    if (!p.length) return detex(e.organization || e.institution || e.title || e.key)
    if (p.length === 1) return p[0].family
    if (p.length === 2 && !p[1].others) return `${p[0].family} ${this.w.and} ${p[1].family}`
    return `${p[0].family} et al.`
  }

  year(k) { return (yearOf(this.entries[k]) || this.w.nd) + (this.suffix[k] || '') }

  citeHTML(raw) {
    const parts = Bibliography.parseCite(raw).map(({ suppress, key, loc }) => {
      const e = this.entries[key]
      if (!e) return `<span class="missing">${esc('@' + key + '?')}</span>`
      const l = loc ? ', ' + esc(loc) : ''
      if (this.style === 'ieee') return `<a href="#ref-${esc(key)}">[${this.cited.indexOf(key) + 1}${l}]</a>`
      return `<a href="#ref-${esc(key)}">${suppress ? '' : esc(this.short(e)) + ', '}${esc(this.year(key))}${l}</a>`
    })
    if (this.style === 'ieee') {
      const cs = Bibliography.parseCite(raw).map((c, i) => ({ n: this.entries[c.key] && !c.loc ? this.cited.indexOf(c.key) + 1 : null, html: parts[i] }))
      if (cs.every((c) => c.n)) cs.sort((a, b) => a.n - b.n)
      const out = []
      for (let i = 0; i < cs.length; i++) {
        let j = i
        while (cs[i].n && cs[j + 1]?.n === cs[j].n + 1) j++
        if (j - i >= 2) { out.push(cs[i].html + '–' + cs[j].html); i = j } else out.push(cs[i].html)
      }
      return out.join(', ')
    }
    return this.style === 'ieee' ? parts.join(', ') : `(${parts.join('; ')})`
  }

  sorted() {
    if (this.style === 'ieee') return this.cited
    const id = (k) => { const e = this.entries[k]; return (this.people(e).map((p) => (p.family || '') + ' ' + (p.given || '')).join(' ') || detex(e.title || k)) + ' ' + yearOf(e) + ' ' + detex(e.title || '') }
    return [...this.cited].sort((a, b) => id(a).localeCompare(id(b)))
  }

  listHTML() {
    return this.sorted().map((k, i) => {
      const e = this.entries[k]
      const body = this.style === 'ieee' ? `<span class="refnum">[${i + 1}]</span>${this.ieee(e)}` : this.apa(e)
      return `<p class="ref" id="ref-${esc(k)}">${body}</p>`
    }).join('\n')
  }

  apa(e) {
    const w = this.w
    const list = (ps) => {
      const n = ps.filter((p) => !p.others).map((p) => (p.given ? `${p.family}, ${initials(p.given)}` : p.family))
      if (n.length > 20) return n.slice(0, 19).join(', ') + ', … ' + n.at(-1)
      if (ps.some((p) => p.others)) return n.join(', ') + ', et al.'
      return n.length > 1 ? n.slice(0, -1).join(', ') + `, ${w.and} ` + n.at(-1) : n[0] || ''
    }
    const t = detex(e.title)
    const eds = names(e.editor)
    let who = list(names(e.author))
    if (!who && eds.length) who = `${list(eds)} (${eds.length > 1 ? w.eds : w.ed})`
    if (!who) who = detex(e.organization || e.institution)
    const dot = (s) => (s ? s.replace(/[.\s]+$/, '') + '. ' : '')
    const stop = (h) => (/[.?!](<\/em>)?$/.test(h) ? h + ' ' : h + '. ')
    const year = `(${esc(this.year(e.key))}). `
    const pages = detex(e.pages)
    const ppl = pages ? `${/[–-]/.test(pages) ? w.pp : w.p} ${pages.replace(/(\d)-(\d)/, '$1–$2')}` : ''
    const edition = e.edition ? ` (${detex(e.edition)}${/^\d+$/.test(e.edition) ? 'th' : ''} ed.)`.replace(/\b1th/, '1st').replace(/\b2th/, '2nd').replace(/\b3th/, '3rd') : ''
    let title, src = ''
    if (e.type === 'article') {
      title = esc(t)
      const vol = detex(e.volume), no = detex(e.number || e.issue)
      src = [it(detex(e.journal || e.journaltitle)), vol ? it(vol) + (no ? `(${esc(no)})` : '') : no ? `(${esc(no)})` : '', esc(pages.replace(/(\d)-(\d)/, '$1–$2'))].filter(Boolean).join(', ')
    } else if (['inproceedings', 'conference', 'incollection', 'inbook'].includes(e.type)) {
      title = esc(t)
      const edNames = eds.filter((p) => !p.others).map((p) => `${initials(p.given)} ${p.family}`.trim())
      const ed = e.author && edNames.length ? esc((edNames.length > 1 ? edNames.slice(0, -1).join(', ') + ` ${w.and} ` + edNames.at(-1) : edNames[0]) + ` (${eds.length > 1 ? w.eds : w.ed}), `) : ''
      src = `${w.in} ${ed}${it(detex(e.booktitle))}${ppl ? ` (${esc(ppl)})` : ''}${e.publisher ? '. ' + esc(detex(e.publisher)) : ''}`
    } else if (/thesis$/.test(e.type)) {
      const kind = detex(e.type === 'thesis' && e.type_ ? e.type_ : '') || (e.type === 'phdthesis' ? w.phd : w.ma)
      title = `${it(t)} [${esc([kind, detex(e.school || e.institution)].filter(Boolean).join(', '))}]`
    } else {
      title = it(t) + esc(edition)
      src = esc(detex(e.publisher || e.howpublished?.replace(/\\url\{.*?\}/, '') || (e.author ? e.institution || e.organization : '') || ''))
    }
    const link = linkOf(e)
    // Without anyone to name, the title takes the author's place.
    if (!who) return stop(title) + year + (src ? stop(src) : '') + link
    return esc(dot(who)) + year + stop(title) + (src ? stop(src) : '') + link
  }

  /** IEEE Reference Guide: templates per source type. Fields that are missing are left out. */
  ieee(e) {
    const f = (k) => detex(e[k])
    const range = (s) => s.replace(/(\d)\s*[-–—]+\s*(\d)/g, '$1–$2')
    const join = (ps) => {
      const n = ps.filter((p) => !p.others).map((p) => `${initials(p.given || '')} ${p.family}`.trim())
      if (!n.length) return ''
      // Up to six names are written out.
      if (n.length > 6 || ps.some((p) => p.others)) return `${n[0]} et al.`
      return n.length > 2 ? `${n.slice(0, -1).join(', ')}, ${this.w.andText} ${n.at(-1)}` : n.join(` ${this.w.andText} `)
    }
    const authors = names(e.author), eds = names(e.editor)
    const edNames = join(eds) && `${join(eds)}, ${eds.length > 1 || eds.some((p) => p.others) ? this.w.eds : this.w.ed}`
    const title = f('title').replace(/\.$/, '')
    const quoted = `“${esc(title)}${/[?!]$/.test(title) ? '' : ','}”`
    const year = yearOf(e) || this.w.nd
    const when = (day) => { const m = month(e); return [m && day && dayOf(e) ? `${m} ${dayOf(e)},` : m, year].filter(Boolean).join(' ') }
    const n = f('edition')
    const edition = !n ? '' : /^\d+$/.test(n) ? `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th'} ed.` : /\bed\b/.test(n) ? n : n + ' ed.'
    const place = f('address') || f('location'), press = f('publisher')
    const imprint = [place, press].filter(Boolean).join(': ')
    const pages = range(f('pages'))
    const pp = pages && (/[–,]/.test(pages) ? 'pp. ' : 'p. ') + pages
    const vol = f('volume') && 'vol. ' + f('volume'), no = (f('number') || f('issue')) && 'no. ' + range(f('number') || f('issue'))
    const doi = f('doi').replace(/^https?:\/\/(dx\.)?doi\.org\//, '')
    const url = (e.url || '').replace(/[{}\\]/g, '').trim()
    const seen = accessed(e.urldate)
    const web = /^https?:\/\//.test(url) ? `${seen ? `${this.w.accessed}: ${seen}. ` : ''}[Online]. ${this.w.available}: <a href="${esc(url)}">${esc(url)}</a>` : ''
    const list = (...xs) => xs.filter(Boolean).join(', ')
    const end = (h) => h.replace(/(”|<\/em>)?$/, (q) => q) + (/[.?!](”|<\/em>)?$/.test(h) ? '' : '.')
    const E = (x) => (x ? esc(x) : '')
    // A title in quotation marks carries its own comma.
    const after = (rest) => (rest ? `${quoted} ${rest}` : `“${esc(title)}${/[?!]$/.test(title) ? '' : '.'}”`)
    const doiPart = doi && `doi: <a href="https://doi.org/${esc(doi)}">${esc(doi)}</a>`
    const arxiv = /arxiv/i.test(e.eprinttype || e.archiveprefix || '') ? f('eprint') : /arXiv[:.]\s*(\d{4}\.\d{4,5}(v\d+)?)/i.exec([e.journal, e.publisher, e.number, e.doi, e.note].join(' '))?.[1]

    let lead = join(authors), body
    const t = e.type
    if (arxiv && !e.booktitle && (t !== 'article' || /arxiv/i.test(e.journal || e.journaltitle || '') || !(e.journal || e.journaltitle))) {
      body = after(list(E(year), 'arXiv:' + esc(arxiv.replace(/^arXiv:/i, ''))))
      return end(list(E(lead), body))
    }
    if (t === 'article') {
      const journal = f('shortjournal') || f('journal') || f('journaltitle')
      body = after(list(it(journal), E(vol), E(no), E(pp) || (f('eid') && 'Art. no. ' + E(f('eid'))), E(when(false)), doiPart))
    } else if (['inproceedings', 'conference'].includes(t)) {
      body = after(list(`${this.w.in.toLowerCase()} ${it(f('booktitle'))}`, E(f('series')), E(f('venue') || place), E(when(false)), E(pp), doiPart))
    } else if (['incollection', 'inbook'].includes(t)) {
      const inn = list(`${this.w.in.toLowerCase()} ${it(f('booktitle'))}`, E(vol), E(edition), E(edNames))
      body = after(imprint ? `${end(inn)} ${list(E(imprint), E(year), f('chapter') && 'ch. ' + E(f('chapter')), E(pp), doiPart)}` : list(inn, E(year), f('chapter') && 'ch. ' + E(f('chapter')), E(pp), doiPart))
    } else if (/thesis$/.test(t)) {
      const phd = t === 'phdthesis' || /ph\.?d|doct|proefschrift/i.test(e.type_ || '')
      const own = e.type_ && !/^(phd|masters?|mathesis|bathesis|phdthesis)( ?thesis)?$/i.test(e.type_) ? f('type_') : ''
      body = after(list(E(own || (phd ? this.w.iphd : /^ba/i.test(e.type_ || '') ? this.w.iba : this.w.ima)), E(f('department')), E(f('school') || f('institution')), E(place), E(year), doiPart))
    } else if (['techreport', 'report'].includes(t)) {
      body = after(list(E(f('institution') || press), E(place), (f('number') && 'Rep. ' + E(f('number').replace(/^(tech\.? )?rep(ort)?\.? /i, ''))), E(when(false)), doiPart))
    } else if (t === 'standard') {
      body = list(it(title), E(f('number')), E(f('institution') || f('organization') || press), E(place), E(when(true)), doiPart)
      lead = ''
    } else if (t === 'patent') {
      body = after(list(`${/patent/i.test(f('number')) ? '' : 'Patent '}${E(f('number'))}`, E(when(true))))
    } else if (['online', 'electronic', 'www', 'webpage'].includes(t) || (t === 'misc' && url && !press && !doi)) {
      const site = f('organization') || (f('howpublished').startsWith('http') ? '' : f('howpublished')) || (t === 'misc' ? '' : press)
      const head = [lead && end(E(lead)), `“${esc(title)}${/[?!]$/.test(title) ? '' : '.'}”`, site && end(E(site)), yearOf(e) && end(E(when(true)))].filter(Boolean).join(' ')
      return `${head} ${web || doiPart || ''}`.trim()
    } else {
      // Books, manuals, proceedings, datasets, software
      if (!lead && edNames) lead = edNames
      const head = list(it(title), E(vol), E(edition), authors.length && E(edNames))
      const tail = list(E(imprint || f('organization') || f('howpublished')), E(year), doiPart)
      body = `${end(head)} ${tail}`
    }
    if (!lead && t !== 'standard') lead = f('organization') && !body.includes(E(f('organization'))) ? f('organization') : ''
    const ref = end(list(E(lead), body))
    return web && !doi ? `${ref} ${web}` : ref
  }
}

const MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.']
const dateOf = (e) => /^\d{4}-(\d\d)(?:-(\d\d))?/.exec(e.date || '')
function month(e) {
  const m = dateOf(e)?.[1] || detex(e.month || '')
  if (/^\d+$/.test(m)) return MONTHS[m - 1] || ''
  const i = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m.slice(0, 3).toLowerCase())
  return i < 0 ? m : MONTHS[i]
}
const dayOf = (e) => +(dateOf(e)?.[2] || detex(e.day || '')) || ''
function accessed(d) {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(d || '')
  return m ? `${MONTHS[m[2] - 1]} ${+m[3]}, ${m[1]}` : detex(d || '')
}
