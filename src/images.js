export const isImage = (p) => /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(p)
/** Logos are named in the document details rather than in the text. */
export const metaImages = (meta) => [meta.logo, meta.logo2].filter((p) => p && !/^[a-z][\w+.-]+:|^[/\\]/i.test(p) && !p.split(/[/\\]/).includes('..') && isImage(p))
/** Images a document refers to by a path inside its own folder. */
export function localImages(text) {
  const out = new Set()
  for (const m of text.matchAll(/!\[[^\n]*?\]\((?:<([^>\n]+)>|([^)\s]+))\)/g)) {
    let p = m[1] || m[2]
    if (/^[a-z][\w+.-]+:|^[/\\]/i.test(p)) continue
    try { p = decodeURI(p) } catch { /* keep as written */ }
    p = p.replace(/^\.\//, '')
    if (!p.split(/[/\\]/).includes('..') && isImage(p)) out.add(p)
  }
  return [...out]
}
