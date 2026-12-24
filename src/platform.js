// Everything that differs between the desktop app and a plain browser tab.
import { invoke, isTauri } from '@tauri-apps/api/core'

export const desktop = isTauri()
export const bytesToB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s) }
export const b64ToBytes = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0))
export const enc = (s) => new TextEncoder().encode(s)
export const dec = (b) => new TextDecoder().decode(b)

export const store = {
  get(k, d = null) { try { return JSON.parse(localStorage.getItem('colofon.' + k)) ?? d } catch { return d } },
  set(k, v) { try { localStorage.setItem('colofon.' + k, JSON.stringify(v)); return true } catch { return false } },
}

export const fs = {
  read: async (p) => b64ToBytes(await invoke('read_file', { path: p })),
  readOr: async (p) => { try { return await fs.read(p) } catch { return null } },
  write: (p, bytes) => invoke('write_file', { path: p, data: bytesToB64(typeof bytes === 'string' ? enc(bytes) : bytes) }),
  mtime: (p) => invoke('mtime', { path: p }),
}
const sep = (p) => (p.includes('\\') && !p.includes('/') ? '\\' : '/')
export const dirOf = (p) => p.slice(0, Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')))
export const baseOf = (p) => p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1)
export const stemOf = (n) => n.replace(/\.(md|markdown|txt)$/i, '')
export const join = (dir, rel) => dir + sep(dir) + rel.replace(/^\.\//, '').replaceAll('/', sep(dir))

export async function pickOpen(filters) {
  const { open } = await import('@tauri-apps/plugin-dialog')
  return open({ multiple: false, filters })
}
export async function pickSave(defaultPath, name, ext) {
  const { save } = await import('@tauri-apps/plugin-dialog')
  return save({ defaultPath, filters: [{ name, extensions: [ext] }] })
}
export async function pickFolder(defaultPath) {
  const { open } = await import('@tauri-apps/plugin-dialog')
  return open({ directory: true, defaultPath: defaultPath || undefined })
}
export function pickBrowser(accept, multiple = false) {
  return new Promise((resolve) => {
    const i = Object.assign(document.createElement('input'), { type: 'file', accept, multiple })
    i.onchange = () => resolve([...i.files])
    i.oncancel = () => resolve([])
    i.click()
  })
}

const MIME = { md: 'text/markdown', html: 'text/html', odt: 'application/vnd.oasis.opendocument.text', bib: 'text/plain', css: 'text/css' }
/** In a browser, saving means downloading. Inside claude.ai the page has to ask the host to do it. */
export async function download(filename, data) {
  const host = window.claude?.use ? await window.claude.use('downloads') : null
  const blob = new Blob([data], { type: MIME[filename.split('.').pop()] || 'application/octet-stream' })
  if (host) return host.save({ filename, data: blob })
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: filename })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}

export async function http(method, url, headers = {}, body, timeout) {
  if (desktop) {
    const r = await invoke('http', { method, url, headers, body: body == null ? null : bytesToB64(typeof body === 'string' ? enc(body) : body), timeout: timeout ?? null })
    return { status: r.status, header: (k) => r.headers[k.toLowerCase()], bytes: b64ToBytes(r.body) }
  }
  const r = await fetch(url, { method, headers, body })
  return { status: r.status, header: (k) => r.headers.get(k), bytes: new Uint8Array(await r.arrayBuffer()) }
}
export const openLink = (url) => (desktop ? invoke('open_link', { url }) : window.open(url, '_blank', 'noopener'))
export const native = invoke
