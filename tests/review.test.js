import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { baseExtensions, makeParser, toMarkdown, schemaFor, newId } from '../src/schema.js'
import { collect } from '../src/review/collect.js'
import { threadKey } from '../src/review/anchor.js'
import { renderDocument } from '../src/render.js'

const parse = makeParser(schemaFor(baseExtensions()))
const item = (o) => ({ id: 'i' + Math.random(), by: 'an.peeters@howest.be', at: '2026-12-24T10:00:00Z', text: 'Why?', chapter: 'a.md', quote: '', before: '', after: '', ...o })
const run = (files, items, all) => { const r = collect(Object.entries(files).map(([name, t]) => ({ name, doc: parse(t) })), items, newId, all); const out = { ...files }; for (const { name, tr } of r.steps) { tr.doc.check(); out[name] = toMarkdown(tr.doc) } return { out, taken: r.taken } }
const tidy = (s) => s.replace(/\(2026-12-24 \d\d:\d\d\)/g, '(D)')

test('a comment lands on its words, across bold and citations', () => {
  const { out } = run({ 'a.md': '# Een\n\nThe **quick** brown [@x] fox.\n' }, [item({ quote: 'quick brown fox', before: 'EenThe' })])
  assert.equal(tidy(out['a.md']), '# Een\n\nThe {==**quick** brown [@x] fox==}{>>an.peeters@howest.be (D): Why?<<}.\n')
})
test('repeated words are told apart by what is around them', () => {
  const { out } = run({ 'a.md': 'the cat and the dog and the bird\n' }, [item({ quote: 'the', before: 'thecatand', after: 'dogand' })])
  assert.match(out['a.md'], /^the cat and \{==the==\}/)
})
test('nothing is lost: gone words, whole text, code, unknown chapter, several paragraphs', () => {
  const { out, taken } = run({ 'a.md': '# Een\n\nOne two.\n\nThree four.\n\n```\ncode here\n```\n' }, [item({ quote: 'vanished words', text: 'A' }), item({ text: 'B' }), item({ quote: 'code here', text: 'C' }), item({ chapter: 'zz.md', text: 'D' }), item({ quote: 'two. Three', text: 'E' })])
  const t = tidy(out['a.md'])
  assert.equal(taken.length, 5)
  assert.match(t, /# \{==Een==\}\{>>[^<]*On “vanished words”: A<<\}\{>>[^<]*: B<<\}\{>>[^<]*On “code here”: C<<\}\{>>[^<]*: D<<\}/)
  assert.match(t, /One \{==two\.==\}\{>>[^<]*: E<<\}/)
})
test('replies join their thread, also when it was collected before or trimmed on the page', () => {
  const first = item({ quote: 'One', text: 'First' })
  const reply = item({ on: first.id, quote: 'One', text: 'Reply' })
  const { out } = run({ 'a.md': 'One two.\n' }, [first, reply])
  assert.match(tidy(out['a.md']), /\{==One==\}\{>>[^<]*First<<\}\{>>[^<]*Reply<<\} two/)
  const later = run({ 'a.md': run({ 'a.md': 'One two.\n' }, [first]).out['a.md'] }, [reply], [{ ...first, done: 'x' }, reply])
  assert.match(tidy(later.out['a.md']), /First<<\}\{>>an\.peeters@howest\.be \(D\): Reply<<\}/)
  const doc = 'x {==One==}{>>Thomas (2026-12-01 10:00): note to self<<}{>>an@h.be (2026-12-02 10:00): Seen<<} two\n'
  const byKey = run({ 'a.md': doc }, [item({ on: 'key:' + threadKey([{ author: 'an@h.be', date: '2026-12-02 10:00', text: 'Seen' }]), text: 'More' })])
  assert.match(byKey.out['a.md'], /Seen<<\}\{>>[^<]*: More<<\}/)
})
test('a comment can’t break the file', () => {
  const nasty = 'a <<} {==x==} | # b\n\n- c {>> `d` $e$'
  for (const src of ['Some words here.\n', '| a | b |\n| --- | --- |\n| words | d |\n']) {
    const { out } = run({ 'a.md': src }, [item({ quote: 'words', text: nasty })])
    const again = parse(out['a.md'])
    assert.equal(toMarkdown(again), out['a.md'])
    const seen = []
    again.descendants((n) => { const m = n.marks.find((k) => k.type.name === 'comment'); if (m) seen.push([n.text, m.attrs.thread]) })
    assert.equal(seen.length, 1); assert.equal(seen[0][0], 'words'); assert.equal(seen[0][1].length, 1); assert.match(seen[0][1][0].text, /- c/)
  }
})
test('the page names its chapters and keeps private remarks out', () => {
  const src = { meta: {}, chapters: ['{==x==}{>>Me (2026-01-01): secret<<} y\n', 'z\n'] }
  const f = (t) => (t.some((c) => c.author.includes('@')) ? t : null)
  const { html } = renderDocument(src, { comments: f, sections: ['a.md', 'b "2".md'] })
  assert.ok(!html.includes('secret') && !html.includes('</mark>') && html.includes('data-ch="b &quot;2&quot;.md"'))
})

/* The guard on Cloudflare */
const AUD = 'a'.repeat(64)
const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url')
async function site(open = true) {
  const mk = () => crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
  const good = await mk(), evil = await mk()
  const jwk = { ...(await crypto.subtle.exportKey('jwk', good.publicKey)), kid: 'k1' }
  const f = join(mkdtempSync(join(tmpdir(), 'rv')), 'f.mjs')
  writeFileSync(f, readFileSync('src/review/function.js', 'utf8').replace('__SETTINGS__', JSON.stringify({ team: 't', aud: AUD, repo: 'o/r', branch: 'main', open })))
  const { onRequest } = await import(pathToFileURL(f).href)
  const S = { file: null, v: 0, race: 0, status: 0, messages: [] }
  globalThis.fetch = async (u, o = {}) => {
    if (u === 'https://t.cloudflareaccess.com/cdn-cgi/access/certs') return Response.json({ keys: [jwk] })
    assert.ok(u.startsWith('https://api.github.com/repos/o/r/contents/reviews/inbox.json'))
    assert.equal(o.headers.Authorization, 'Bearer gh')
    if (S.status) return new Response('{}', { status: S.status })
    if (o.method === 'GET') return S.file ? Response.json({ sha: 's' + S.v, content: Buffer.from(S.file).toString('base64').replace(/(.{60})/g, '$1\n') }) : new Response('{}', { status: 404 })
    const b = JSON.parse(o.body)
    if (S.race) { S.race--; return new Response('{}', { status: 409 }) }
    if ((S.file ? 's' + S.v : undefined) !== b.sha) return new Response('{}', { status: 409 })
    S.file = Buffer.from(b.content, 'base64').toString(); S.v++; S.messages.push(b.message)
    return Response.json({})
  }
  const now = Math.floor(Date.now() / 1000)
  const token = async (claims = {}, { key = good, head = {} } = {}) => { const p = b64({ alg: 'RS256', kid: 'k1', ...head }) + '.' + b64({ iss: 'https://t.cloudflareaccess.com', aud: [AUD], exp: now + 600, email: 'An@Howest.be', ...claims }); return p + '.' + Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key.privateKey, Buffer.from(p))).toString('base64url') }
  const call = (path, { jwt, cookie, method = 'GET', body, headers = {}, env = { GITHUB_TOKEN: 'gh' } } = {}) => onRequest({ request: new Request('https://x.pages.dev' + path, { method, headers: { ...(jwt ? { 'Cf-Access-Jwt-Assertion': jwt } : {}), ...(cookie ? { Cookie: 'a=b; CF_Authorization=' + cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body) }), env, next: async () => new Response('THESIS') })
  return { S, token, call, evil, now }
}
test('without a real sign-in nobody sees anything', async () => {
  const { token, call, evil, now } = await site()
  const good = await token()
  assert.equal(await (await call('/', { jwt: good })).text(), 'THESIS')
  assert.equal((await call('/', { cookie: good })).status, 200)
  const bad = { none: undefined, junk: 'a.b.c', 'other key': await token({}, { key: evil }), expired: await token({ exp: now - 1 }), 'no expiry': await token({ exp: undefined }), 'other site': await token({ aud: ['b'.repeat(64)] }), 'other team': await token({ iss: 'https://evil.cloudflareaccess.com' }), 'no e-mail': await token({ email: undefined }), 'alg none': b64({ alg: 'none', kid: 'k1' }) + '.' + good.split('.')[1] + '.', altered: good.split('.')[0] + '.' + b64({ ...JSON.parse(Buffer.from(good.split('.')[1], 'base64url')), email: 'x@y.z' }) + '.' + good.split('.')[2] }
  for (const [n, jwt] of Object.entries(bad)) for (const path of ['/', '/index.html', '/api/reviews']) { const r = await call(path, { jwt }); assert.ok([401, 403].includes(r.status), n + path); assert.ok(!(await r.text()).includes('THESIS')) }
})
test('comments carry the verified address, survive a race, and only their writer deletes them', async () => {
  const { S, token, call } = await site()
  const an = await token(), bo = await token({ email: 'bo@h.be' })
  S.race = 2
  const r = await (await call('/api/reviews', { jwt: an, method: 'POST', body: { text: ' Héllo “x” ', quote: 'q', chapter: 'a.md', by: 'fake@x.y', email: 'fake@x.y' } })).json()
  assert.equal(r.items[0].by, 'an@howest.be'); assert.equal(r.items[0].text, 'Héllo “x”'); assert.match(S.messages[0], /^\[CI Skip\]/)
  await call('/api/reviews', { jwt: bo, method: 'POST', body: { text: 'two' } })
  assert.equal((await (await call('/api/reviews?id=' + r.id, { jwt: bo, method: 'DELETE' })).json()).items.length, 2)
  assert.equal((await (await call('/api/reviews?id=' + r.id, { jwt: an, method: 'DELETE' })).json()).items.length, 1)
  assert.equal((await call('/api/reviews', { jwt: an, method: 'POST', body: { text: 'x' }, headers: { Origin: 'https://evil.com' } })).status, 403)
  assert.equal((await call('/api/reviews', { jwt: an, method: 'POST', body: { text: ' ' } })).status, 400)
  S.status = 401; assert.equal((await (await call('/api/reviews', { jwt: an })).json()).error, 'token')
  assert.equal((await (await call('/api/reviews', { jwt: an, env: {} })).json()).error, 'setup')
})
test('the function keeps what it does not know', async () => {
  const { S, token, call } = await site()
  S.file = JSON.stringify({ built: 'b', items: [{ id: '1', by: 'q', text: 't', done: '2020-01-01' }] }); S.v = 1
  await call('/api/reviews', { jwt: await token(), method: 'POST', body: { text: 'x' } })
  const f = JSON.parse(S.file); assert.equal(f.built, 'b'); assert.equal(f.items.length, 2)
})
test('a closed review can be read but not written', async () => {
  const { S, token, call } = await site(false)
  const an = await token()
  assert.equal((await (await call('/api/reviews', { jwt: an, method: 'POST', body: { text: 'x' } })).json()).closed, true); assert.equal(S.file, null)
})
