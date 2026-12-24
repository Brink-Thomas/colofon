import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
globalThis.window = globalThis
const { GitHub, syncRepo, blobSha, mergeText, mergeConfig, safePath } = await import('../src/github.js')
const enc = (s) => new TextEncoder().encode(s), dec = (b) => new TextDecoder().decode(b)

/** Just enough of GitHub's API, including its behavior for empty repositories and lost races. */
function server() {
  const S = { blobs: {}, trees: {}, commits: {}, ref: null, race: null }
  const id = (o) => createHash('sha1').update(JSON.stringify(o)).digest('hex')
  const blob = (b) => { const s = createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex'); S.blobs[s] = b; return s }
  const commit = (tree, parents, message) => { const sha = id([tree, parents, message, Object.keys(S.commits).length]); S.commits[sha] = { tree, parents, message }; return sha }
  S.files = () => Object.fromEntries(Object.entries(S.trees[S.commits[S.ref].tree]).map(([p, s]) => [p, dec(S.blobs[s])]))
  S.push = (files, message = 'x') => { const t = { ...(S.ref ? S.trees[S.commits[S.ref].tree] : {}) }; for (const p in files) t[p] = blob(enc(files[p])); const k = id(t); S.trees[k] = t; S.ref = commit(k, S.ref ? [S.ref] : [], message) }
  S.request = async (method, url, _h, body) => {
    const path = decodeURIComponent(url.replace('https://api.github.com/repos/o/r', ''))
    const j = body && JSON.parse(body)
    const ok = (o, status = 200) => ({ status, header: () => null, bytes: enc(JSON.stringify(o)) })
    let m
    if (path.startsWith('/git/') && !S.ref) return ok({ message: 'Git Repository is empty.' }, 409)
    if (path === '/git/ref/heads/main') return ok({ object: { sha: S.ref } })
    if ((m = /^\/git\/commits\/(\w+)$/.exec(path))) return ok({ tree: { sha: S.commits[m[1]].tree } })
    if ((m = /^\/git\/trees\/(\w+)\?/.exec(path))) return ok({ tree: Object.entries(S.trees[m[1]]).map(([p, sha]) => ({ path: p, sha, type: 'blob' })) })
    if ((m = /^\/git\/blobs\/(\w+)$/.exec(path))) return ok({ content: Buffer.from(S.blobs[m[1]]).toString('base64') })
    if (path === '/git/blobs') return ok({ sha: blob(Buffer.from(j.content, 'base64')) }, 201)
    if (path === '/git/trees') { const t = { ...S.trees[j.base_tree] }; j.tree.forEach((x) => (t[x.path] = x.sha)); const k = id(t); S.trees[k] = t; return ok({ sha: k }, 201) }
    if (path === '/git/commits') return ok({ sha: commit(j.tree, j.parents, j.message) }, 201)
    if (path === '/git/refs/heads/main') { if (S.race) { const f = S.race; S.race = null; f() } if (S.commits[j.sha].parents[0] !== S.ref) return ok({ message: 'Update is not a fast forward' }, 422); S.ref = j.sha; return ok({}) }
    if ((m = /^\/contents\/(.+)$/.exec(path)) && method === 'PUT') { S.push({ [m[1]]: dec(Buffer.from(j.content, 'base64')) }, j.message); return ok({}, 201) }
    throw new Error('unexpected ' + method + ' ' + path)
  }
  return S
}
function computer(S, files) {
  const disk = new Map(Object.entries(files).map(([k, v]) => [k, enc(v)])), known = {}
  const c = { disk, known, text: (n) => disk.has(n) && dec(disk.get(n)), set: (n, t) => disk.set(n, enc(t)),
    sync: (o = {}) => syncRepo(new GitHub({ repo: 'o/r', token: 't' }, S.request), { read: async (n) => disk.get(n) ?? null, write: async (n, b) => { disk.set(n, b) } }, { local: [...disk.keys()], wanted: (p) => !p.startsWith('docs/'), known, message: () => 'm', ...o }) }
  return c
}
const LONG = '# A\n\none\n\ntwo\n\nthree\n'

test('blob names match git', async () => assert.equal(await blobSha(enc('hello\n')), 'ce013625030ba8dba906f756967f9e9ca394464a'))
test('first sync into an empty repository, then a second computer', async () => {
  const S = server(), a = computer(S, { 'a.md': LONG, 'b é.md': 'b\n' })
  await a.sync({ extra: { 'docs/index.html': async () => '<p>' } })
  assert.deepEqual(S.files(), { 'a.md': LONG, 'b é.md': 'b\n', 'docs/index.html': '<p>' })
  const b = computer(S, {}); const r = await b.sync()
  assert.deepEqual(r.received.sort(), ['a.md', 'b é.md']); assert.equal(b.disk.has('docs/index.html'), false)
  const before = S.ref; await a.sync(); await b.sync(); assert.equal(S.ref, before, 'no empty commits')
})
test('edits to different paragraphs are merged', async () => {
  const S = server(), a = computer(S, { 'a.md': LONG }); await a.sync(); const b = computer(S, {}); await b.sync()
  a.set('a.md', LONG.replace('one', 'ONE')); b.set('a.md', LONG.replace('three', 'THREE'))
  await a.sync(); const r = await b.sync(); await a.sync()
  assert.deepEqual(r.merged, ['a.md']); assert.equal(a.text('a.md'), '# A\n\nONE\n\ntwo\n\nTHREE\n'); assert.equal(b.text('a.md'), a.text('a.md')); assert.equal(S.files()['a.md'], a.text('a.md'))
})
test('edits to the same paragraph keep both versions', async () => {
  const S = server(), a = computer(S, { 'a.md': LONG }); await a.sync(); const b = computer(S, {}); await b.sync()
  a.set('a.md', LONG.replace('one', 'A')); b.set('a.md', LONG.replace('one', 'B')); await a.sync()
  const r = await b.sync(); assert.equal(r.conflicts.length, 1)
  assert.match(b.text('a.md'), /B/); assert.match(b.text(r.conflicts[0]), /A/); assert.match(S.files()[r.conflicts[0]], /A/)
  await a.sync(); assert.match(a.text('a.md'), /B/)
})
test('a push that arrives first is taken in, not overwritten', async () => {
  const S = server(), a = computer(S, { 'a.md': LONG }); await a.sync()
  a.set('a.md', LONG.replace('one', 'A')); S.race = () => S.push({ 'a.md': LONG.replace('three', 'Z') })
  await a.sync(); assert.equal(S.files()['a.md'], '# A\n\nA\n\ntwo\n\nZ\n'); assert.equal(a.text('a.md'), S.files()['a.md'])
})
test('typing during a sync is not overwritten', async () => {
  const S = server(), a = computer(S, { 'a.md': LONG }); await a.sync(); S.push({ 'a.md': LONG.replace('three', 'Z') })
  const req = S.request; S.request = async (...x) => { if (x[1].includes('/git/blobs/')) a.set('a.md', LONG.replace('one', 'typed')); return req(...x) }
  const gh = new GitHub({ repo: 'o/r', token: 't' }, S.request); void gh
  const b = computer(S, {}); b.disk = a.disk
  const r = await syncRepo(gh, { read: async (n) => a.disk.get(n) ?? null, write: async (n, x) => { a.disk.set(n, x) } }, { local: ['a.md'], wanted: () => true, known: a.known, message: () => 'm' })
  assert.equal(r.again, true); assert.match(a.text('a.md'), /typed/)
  S.request = req; await a.sync(); assert.equal(a.text('a.md'), '# A\n\ntyped\n\ntwo\n\nZ\n')
})
test('a file deleted here is not deleted there, and does not come back', async () => {
  const S = server(), a = computer(S, { 'a.md': LONG, 'b.md': 'b' }); await a.sync(); a.disk.delete('b.md'); await a.sync(); await a.sync()
  assert.equal(a.disk.has('b.md'), false); assert.equal(S.files()['b.md'], 'b')
})
test('project settings merge by meaning', () => {
  const f = (o) => JSON.stringify(o)
  const base = { format: 1, meta: { title: 'T', lang: 'en' }, chapters: ['1.md', '2.md', '3.md'] }
  const r = JSON.parse(mergeConfig(f({ ...base, meta: { title: 'Mine', lang: 'en' }, chapters: ['2.md', '1.md', '3.md', 'm.md'] }), f(base), f({ ...base, meta: { title: 'T', lang: 'nl', author: 'X' }, chapters: ['1.md', 't.md', '2.md'] })))
  assert.deepEqual(r.meta, { title: 'Mine', lang: 'nl', author: 'X' }); assert.deepEqual(r.chapters, ['2.md', '1.md', 't.md', 'm.md'])
  assert.equal(mergeText('a', 'b', 'c'), null)
})
test('dangerous paths are refused', () => { for (const p of ['../x.md', '/etc/x.md', 'a/../../x.md', 'C:\\x.md', '.git/config', 'a/.git/x', '..\\x.md']) assert.equal(safePath(p), false, p); assert.ok(safePath('images/a b.png')) })
