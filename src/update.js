// Updates without a new installation. The interface is one HTML file; the desktop shell runs the
// newest one it has. If a new one fails to start, the shell goes back to the built-in one by itself.
import { http, dec, native, desktop, store } from './platform.js'

export const VERSION = __VERSION__
export const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false }

export function readUpdate(text) {
  let u
  try { u = JSON.parse(text) } catch { u = null }
  if (u?.format !== 'colofon-update' || !/^\d+\.\d+\.\d+$/.test(u.version) || typeof u.html !== 'string' || !/^<!doctype html>/i.test(u.html)) throw new Error('This is not a Colofon update file.')
  return u
}
/** Takes effect at the next start of the page. */
export async function install(u) {
  const shell = await native('shell_info')
  if (u.shell > shell.api) throw new Error(`Version ${u.version} also changes the program itself. Run its installer once; your documents and settings stay.`)
  await native('ui_install', { version: u.version, html: u.html })
}
export const started = () => ((window.colofonReady = true), desktop ? native('ui_ok').catch(() => {}) : null)

const repo = () => store.get('updateRepo')
/** Looks at the latest release of the repository that builds Colofon. */
export async function check(token) {
  if (!repo()) return null
  const ask = (url, accept, auth) => http('GET', url, { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28', ...(auth ? { Authorization: 'Bearer ' + auth } : {}) }, null, 180)
  const url = `${store.get('updateApi', 'https://api.github.com')}/repos/${repo()}/releases/latest`
  let auth = null
  let r = await ask(url, 'application/vnd.github+json')
  if (r.status !== 200 && token) { auth = token; r = await ask(url, 'application/vnd.github+json', auth) }
  if (r.status === 404) throw new Error(`No release found at ${repo()}. If that repository is private, your GitHub token must be allowed to read it.`)
  if (r.status !== 200) throw new Error(`GitHub answered with error ${r.status}.`)
  const rel = JSON.parse(dec(r.bytes))
  const version = rel.tag_name.replace(/^v/, '')
  if (!newer(version, VERSION)) return null
  const asset = (end) => rel.assets.find((a) => a.name.toLowerCase().endsWith(end))
  const load = async (a) => { const f = await ask(a.url, 'application/octet-stream', auth); if (f.status !== 200) throw new Error('The update could not be downloaded.'); return f.bytes }
  return {
    version, notes: rel.body || '',
    async apply() {
      const shell = await native('shell_info')
      const small = asset('.colofon-update')
      if (small) {
        const u = readUpdate(dec(await load(small)))
        if (u.shell <= shell.api) { await install(u); return 'reload' }
      }
      const setup = shell.os === 'windows' && asset('setup.exe')
      if (!setup) throw new Error('This version changes the program itself. Download its installer from the release page on GitHub.')
      const { bytesToB64 } = await import('./platform.js')
      await native('run_setup', { data: bytesToB64(await load(setup)) })
      return 'exit'
    },
  }
}
