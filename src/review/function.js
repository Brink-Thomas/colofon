// Written by Colofon. It guards the web page and receives the comments of reviewers.
// Runs on Cloudflare Pages as functions/_middleware.js, for every address of the site.
const SETTINGS = __SETTINGS__
const FILE = 'reviews/inbox.json'
const ISSUER = `https://${SETTINGS.team}.cloudflareaccess.com`

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } })
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const text = (b) => new TextDecoder().decode(b)

let keys = null
async function publicKeys(fresh) {
  if (!keys || fresh || Date.now() - keys.at > 3600000) {
    const r = await fetch(ISSUER + '/cdn-cgi/access/certs')
    if (!r.ok) throw new Error('certs ' + r.status)
    keys = { at: Date.now(), list: (await r.json()).keys }
  }
  return keys.list
}

/** The e-mail address Cloudflare Access verified, or null. A header alone is never believed: the signature must fit. */
export async function whoIs(request) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion') || /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(request.headers.get('Cookie') || '')?.[1]
  const part = (token || '').split('.')
  if (part.length !== 3) return null
  try {
    const head = JSON.parse(text(bytes(part[0]))), claims = JSON.parse(text(bytes(part[1])))
    if (head.alg !== 'RS256') return null
    let jwk = (await publicKeys()).find((k) => k.kid === head.kid)
    if (!jwk && Date.now() - keys.at > 30000) jwk = (await publicKeys(true)).find((k) => k.kid === head.kid)
    if (!jwk) return null
    const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
    if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes(part[2]), new TextEncoder().encode(part[0] + '.' + part[1])))) return null
    const now = Date.now() / 1000
    if (claims.iss !== ISSUER || ![].concat(claims.aud).includes(SETTINGS.aud)) return null
    if (!(claims.exp > now) || (claims.nbf && claims.nbf > now + 60)) return null
    return typeof claims.email === 'string' && claims.email.includes('@') ? claims.email.toLowerCase().slice(0, 120) : null
  } catch (e) {
    console.error('sign-in check failed', e && e.message)
    return null
  }
}

/* The comments wait in one file of the repository until Colofon collects them */
async function github(env, method, body) {
  const path = `https://api.github.com/repos/${SETTINGS.repo}/contents/${FILE}`
  return fetch(method === 'GET' ? `${path}?ref=${encodeURIComponent(SETTINGS.branch)}` : path, {
    method,
    headers: { Authorization: 'Bearer ' + env.GITHUB_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Colofon-Reviews' },
    body: body && JSON.stringify(body),
  })
}
async function load(env) {
  const r = await github(env, 'GET')
  if (r.status === 404) return { items: [], sha: undefined }
  if (!r.ok) throw new Error('GitHub ' + r.status)
  const f = await r.json()
  return { items: JSON.parse(text(bytes(f.content.replace(/\s/g, '')))).items || [], sha: f.sha }
}
async function change(env, who, edit) {
  for (let i = 0; i < 6; i++) {
    const { items, sha } = await load(env)
    const next = edit(items)
    if (!next) return items
    const data = new TextEncoder().encode(JSON.stringify({ items: next }, null, 1))
    let s = ''
    for (const b of data) s += String.fromCharCode(b)
    // [CI Skip]: a comment alone does not need the site to be built again.
    const r = await github(env, 'PUT', { message: `[CI Skip] Review by ${who}`, content: btoa(s), sha, branch: SETTINGS.branch })
    if (r.ok) return next
    if (r.status !== 409 && r.status !== 422) throw new Error('GitHub ' + r.status)
    await new Promise((ok) => setTimeout(ok, 150 + Math.random() * 400 * (i + 1)))
  }
  throw new Error('busy')
}

const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').slice(0, max) : '')

async function reviews(request, env, who) {
  if (!SETTINGS.open) return json({ me: who, closed: true, items: [], error: 'closed' }, request.method === 'GET' ? 200 : 403)
  if (!env.GITHUB_TOKEN) return json({ me: who, error: 'setup' }, 503)
  try {
    if (request.method === 'GET') return json({ me: who, items: (await load(env)).items })
    const origin = request.headers.get('Origin')
    if (origin && origin !== new URL(request.url).origin) return json({ error: 'origin' }, 403)
    if (request.method === 'POST') {
      if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) return json({ error: 'type' }, 415)
      const b = await request.json().catch(() => null)
      const item = b && { id: crypto.randomUUID(), by: who, at: new Date().toISOString(), text: str(b.text, 4000).trim(), chapter: str(b.chapter, 200), quote: str(b.quote, 3000), before: str(b.before, 200), after: str(b.after, 200), on: str(b.on, 400) || undefined }
      if (!item || !item.text) return json({ error: 'empty' }, 400)
      const items = await change(env, who, (all) => {
        if (all.filter((x) => x.by === who && !x.done).length >= 500) throw new Error('full')
        // Collected comments are only kept until the page has been rebuilt with them.
        return [...all.filter((x) => !x.done || Date.now() - Date.parse(x.done) < 172800000), item]
      })
      return json({ me: who, id: item.id, items })
    }
    if (request.method === 'DELETE') {
      const id = new URL(request.url).searchParams.get('id')
      return json({ me: who, items: await change(env, who, (all) => (all.some((x) => x.id === id && x.by === who && !x.done) ? all.filter((x) => x.id !== id) : null)) })
    }
    return json({ error: 'method' }, 405)
  } catch (e) {
    console.error(e && e.message)
    return json({ me: who, error: /GitHub 40[13]/.test(e.message) ? 'token' : e.message === 'full' ? 'full' : 'later' }, 502)
  }
}

export async function onRequest({ request, env, next }) {
  const who = await whoIs(request)
  const url = new URL(request.url)
  if (!who) {
    if (url.pathname === '/api/reviews') return json({ error: 'signin' }, 401)
    return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Not open</title><body style="font:17px/1.5 system-ui;max-width:32rem;margin:15vh auto;padding:0 20px"><h1 style="font-size:26px">This page is private</h1><p>You are not signed in through Cloudflare Access, or this address is not protected by it yet.</p><p>If you own this site: protect this exact address with Cloudflare Access, and check the login address you entered in Colofon under Sync.</p>', { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } })
  }
  if (url.pathname === '/api/reviews') return reviews(request, env, who)
  const page = await next()
  const out = new Response(page.body, page)
  out.headers.set('Cache-Control', 'private, no-cache')
  out.headers.set('X-Robots-Tag', 'noindex')
  return out
}
