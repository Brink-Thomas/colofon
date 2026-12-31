import paged from '../node_modules/pagedjs/dist/paged.polyfill.min.js?raw'
import mathCss from 'temml/dist/Temml-Local.css?raw'
import printCss from './print.css?raw'
import webCss from './web.css?raw'
import { PROBE, viewCss } from './pages.js'
import { renderDocument, esc } from './render.js'
import { fullCss, flatten, safeCss } from './themes.js'
import { fontsFor } from './fonts.js'
import { columnsOf, BREAKS, COLUMNS } from './columns.js'
import { reviewCss, reviewJs } from './review/index.js'

// Paged.js can mistake the line ends between blocks for content, and then leave headings alone at the foot of a page.
const BLOCK = 'p|h[1-6]|ul|ol|li|figure|figcaption|table|thead|tbody|tr|t[hd]|blockquote|pre|div|nav|section|header|hr'
const tighten = (html) => html.replace(new RegExp(`(</(?:${BLOCK})>|<(?:ul|ol|table|thead|tbody|tr|blockquote|section|nav|div|hr)\\b[^>]*>)\\s*\\n\\s*`, 'g'), '$1')

// It honors "keep with next" for one step only. Runs such as heading + heading, or heading +
// caption + table, are therefore grouped into one block that moves as a whole.
function group(html, chaptersBreak) {
  const main = new DOMParser().parseFromString(`<main>${html}</main>`, 'text/html').querySelector('main')
  const head = (e) => e && /^H[1-6]$/.test(e.localName.toUpperCase()) && !(chaptersBreak && e.localName === 'h1')
  const cap = (e) => e?.classList.contains('table-caption')
  for (let e = main.firstElementChild; e; e = e.nextElementSibling) {
    if (!head(e) && !cap(e)) continue
    const run = [e]
    let n = e.nextElementSibling
    while (head(n)) { run.push(n); n = n.nextElementSibling }
    if (cap(n)) { run.push(n); n = n.nextElementSibling }
    let whole = false
    if (n && (n.localName === 'figure' || n.localName === 'pre' || n.matches('.math-block') || (n.localName === 'table' && n.rows.length < 20))) { run.push(n); whole = true }
    if (run.length < 2) continue
    const box = main.ownerDocument.createElement('div')
    box.className = whole ? 'keep' : 'keep keep-next'
    e.before(box)
    box.append(...run)
    e = box
  }
  return main.innerHTML
}

// Keep Temml's layout rules, drop the font files it would try to load from disk.
export const MATH_CSS = mathCss.replace(/@font-face\s*\{[^}]*\}/g, '').replace(/font-family:\s*"Cambria Math"[^;]*;/, '')

export const breaksChapters = (css) => /\.doc h1[^{}]*\{[^}]*break-before:\s*page/.test(css.replace(/\/\*[\s\S]*?\*\//g, ''))
const page = (meta, css, body, extra = '') => `<!doctype html>
<html lang="${esc(meta.lang || 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(meta.title || 'Document')}</title>${meta.author ? `<meta name="author" content="${esc(meta.author)}">` : ''}
<style>${safeCss(css)}</style>${extra}</head><body${extra.includes('PagedConfig') ? ' class="doc"' : ''}>${body}</body></html>`

// Paged.js drops rules for screens, so the look of the preview travels outside its reach.
const SCREEN = `@media screen {
  body { background: var(--desk, #dcdce0); }
  .pagedjs_pages { display: flex; flex-direction: column; align-items: center; gap: 18px; padding: 18px 0; }
  .pagedjs_page { background: #fff; box-shadow: 0 1px 3px #0003, 0 8px 24px #0001; flex: none; }
}`

/**
 * A page that lays itself out as sheets of paper. Used for the preview, the PDF and the page view.
 * view: { chapter, blank } for the page view: the chapter being edited, and empty sheets in front.
 */
export function printPage({ source, bib, css, images = (s) => s, comments = false, titlePage = true, view = false }) {
  let { html, meta } = renderDocument(source, { bib, titlePage, notes: 'foot', image: images, comments, view: !!view })
  if (view?.blank) html = '<div class="viewblank">&nbsp;</div>'.repeat(view.blank) + html
  const styles = flatten(fullCss(meta, css, printCss + (view ? '\n.doc .viewblank { break-after: page; }' : '')) + (titlePage && (meta.title || meta.logo) && meta['logo-pages'] ? `\n@page :first { @top-${meta['logo-pages']} { content: none; } }` : ''))
  // The stylesheet goes to Paged.js as one <style>; the fonts stay outside, so it need not parse them.
  const boot = `<script>
window.PagedConfig = { auto: false }
// A headless browser prints as soon as the page has loaded. A frame that is still being written
// holds that moment back until the layout is done. The title tells the app whether that worked.
const finalTitle = document.title
document.title = 'COLOFON-UNFINISHED'
// Not in the preview: its sandbox forbids it, and nothing prints there by itself.
const hold = parent === window && document.documentElement.appendChild(document.createElement('iframe'))
if (hold) {
  hold.style.display = 'none'
  hold.contentDocument.open()
  hold.contentDocument.write('<p>')
}
const release = () => { if (hold) { hold.contentDocument.close(); hold.remove() } }
</script><script>${paged.replace(/<\/script/gi, '<\\/script')}</script><script>
addEventListener('DOMContentLoaded', async () => {
  const say = (m) => { if (parent !== window) parent.postMessage(m, '*') }
  try {
    await Promise.all([...document.fonts].map((f) => f.load().catch(() => {})))
    const flow = await window.PagedPolyfill.preview()
    document.documentElement.dataset.done = flow.total
    document.title = finalTitle
    release()
    say({ colofon: 'pages', total: flow.total })
    ${view ? `say({ colofon: 'probe', pages: ${PROBE} })` : ''}
    if (document.documentElement.dataset.autoprint === '1') setTimeout(() => print(), 300)
  } catch (e) { say({ colofon: 'error', message: String(e && e.message || e) }); release() }
})
addEventListener('message', (e) => { if (e.data === 'print') print() })
</script>`
  const fonts = `<style data-pagedjs-ignore>${fontsFor(styles, html)}\n${MATH_CSS}${SCREEN}${BREAKS}${columnsOf(styles) > 1 ? COLUMNS : ''}${view ? viewCss(view.chapter) : ''}</style>`
  return page(meta, styles, `<main class="doc">${tighten(group(html, breaksChapters(styles)))}</main>`, fonts + boot).replace('<html ', '<html data-autoprint="0" ')
}

/** One self-contained file that reads well on a phone. */
/** What reviewers wrote and what followed it. The author's own notes to self stay out of the page. */
const forReviewers = (thread) => { const i = thread.findIndex((c) => c.author.includes('@')); return i < 0 ? null : thread.slice(i) }

/** review: the names of the chapter files, for a page on which reviewers can comment */
export function webPage({ source, bib, css, images = (s) => s, comments = false, titlePage = true, review = null }) {
  const { html, meta } = renderDocument(source, { bib, titlePage, notes: 'end', image: images, comments: comments || (review && forReviewers), sections: review })
  const styles = [fullCss(meta, css), webCss, review && reviewCss].filter(Boolean).join('\n')
  if (review) return page(meta, fontsFor(styles, html) + MATH_CSS + styles, `<main class="doc">${html}</main><script>${reviewJs()}</script>`, '<meta name="robots" content="noindex">').replace('<html ', `<html data-built="${Date.now()}" `)
  return page(meta, fontsFor(styles, html) + MATH_CSS + styles, `<main class="doc">${html}</main>`, `<meta name="robots" content="noindex">` + (comments ? `<script>
document.addEventListener('click', (e) => { const m = e.target.closest('mark.comment'); if (!m) return
  alert(JSON.parse(m.dataset.thread).map((c) => (c.author ? c.author + ': ' : '') + c.text).join('\\n\\n')) })
</script>` : ''))
}
