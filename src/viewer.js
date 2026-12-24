// Reading only: opens files from the device, or ?src=address-of-a-file.md or …/colofon.json
import './viewer.css'
import webCss from './web.css?raw'
import { renderDocument } from './render.js'
import { loadProject, loadSingle, CONFIG } from './project.js'
import { fullCss, safeCss } from './themes.js'
import { fontsFor } from './fonts.js'
import { MATH_CSS } from './export-html.js'
import { localImages, metaImages, isImage } from './images.js'

const $ = (id) => document.getElementById(id)
const el = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text ?? '', className: cls || '' })
const style = document.head.appendChild(el('style'))
style.textContent = webCss

async function show(p, image) {
  const map = {}
  for (const c of p.chapters) for (const n of localImages(c.body)) map[n] = await image(n)
  for (const n of metaImages(p.meta)) map[n] = await image(n)
  const out = renderDocument(p.source, { bib: p.allBib, comments: true, image: (s) => { try { s = decodeURI(s) } catch { /* keep */ } return map[s.replace(/^\.\//, '')] || s } })
  const css = fullCss(p.meta, p.css)
  style.textContent = fontsFor(css, out.html) + MATH_CSS + safeCss(css) + webCss
  document.documentElement.lang = p.meta.lang || 'en'
  $('page').innerHTML = out.html
  document.body.classList.add('reading')
  document.title = $('name').textContent = p.title
  $('toc').hidden = !out.toc.length
  $('toc').onclick = () => sheet(out.toc.filter((t) => t.level < 4).map((t) => { const a = el('a'); a.href = '#' + t.id; a.innerHTML = (t.num ? t.num + ' ' : '') + t.html; a.style.paddingLeft = 4 + (t.level - 1) * 18 + 'px'; a.onclick = () => $('sheet').close(); return a }))
  const marks = [...$('page').querySelectorAll('mark.comment')].filter((m) => m.dataset.thread !== '[]')
  $('notes').hidden = !marks.length
  $('notes').textContent = `${marks.length} comment${marks.length > 1 ? 's' : ''}`
  $('notes').onclick = () => sheet(marks.map((m) => { const a = el('a'); a.href = '#'; a.append(el('q', m.textContent), el('br'), el('small', JSON.parse(m.dataset.thread).map((c) => `${c.author || 'Comment'}: ${c.text}`).join('  •  '))); a.onclick = (e) => { e.preventDefault(); $('sheet').close(); m.scrollIntoView({ block: 'center' }) }; return a }))
  marks.forEach((m) => { m.onclick = () => sheet(JSON.parse(m.dataset.thread).map((c) => { const d = el('p'); d.append(el('b', c.author), ' ', el('small', c.date), el('br'), c.text); return d })) })
  scrollTo(0, 0)
}
function sheet(kids) { $('sheet').replaceChildren(...kids); $('sheet').showModal() }
$('sheet').onclick = (e) => { if (e.target === $('sheet')) $('sheet').close() }

const b64 = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob) })
const base = (n) => n.split(/[/\\]/).pop()
async function files(list) {
  const by = Object.fromEntries([...list].map((f) => [f.name, f]))
  const get = async (n) => by[base(n)]?.text() ?? null
  const mds = Object.keys(by).filter((n) => /\.(md|markdown|txt)$/i.test(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  if (!mds.length) return sheet([el('p', 'Select at least one Markdown file.')])
  const p = by[CONFIG] ? await loadProject(get, await by[CONFIG].text())
    : mds.length > 1 ? await loadProject(get, JSON.stringify({ meta: {}, chapters: mds })) : await loadSingle(get, mds[0])
  await show(p, async (n) => (by[base(n)] && isImage(n) ? b64(by[base(n)]) : ''))
}
const pick = () => { const i = Object.assign(document.createElement('input'), { type: 'file', multiple: true }); i.onchange = () => files(i.files).catch((e) => sheet([el('p', e.message)])); i.click() }
$('open').onclick = $('pick').onclick = pick
addEventListener('dragover', (e) => e.preventDefault())
addEventListener('drop', (e) => { e.preventDefault(); files(e.dataTransfer.files).catch((x) => sheet([el('p', x.message)])) })

const src = new URLSearchParams(location.search).get('src')
if (src) {
  const url = new URL(src, location.href)
  const at = (n) => new URL(n.split('/').map(encodeURIComponent).join('/'), url)
  const get = async (n) => { const r = await fetch(at(n)); return r.ok ? r.text() : null }
  const name = decodeURIComponent(base(url.pathname))
  ;(async () => {
    const first = await get(name)
    if (first == null) throw new Error('That document could not be loaded.')
    await show(name === CONFIG ? await loadProject(get, first) : await loadSingle(get, name), async (n) => { const r = await fetch(at(n)); return r.ok ? b64(await r.blob()) : '' })
  })().catch((e) => sheet([el('p', e.message)]))
}
