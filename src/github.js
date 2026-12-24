// Sync and version history through a GitHub repository, using GitHub's web API, so nothing
// else needs to be installed. Every sync is one ordinary git commit.
import { diff3Merge } from 'node-diff3'
import { http, enc, dec, bytesToB64, b64ToBytes } from './platform.js'

const quote = (p) => p.split('/').map(encodeURIComponent).join('/')
export async function blobSha(bytes) {
  // The separator is a zero byte. Written into the script it would not survive being inlined in HTML.
  const head = enc(`blob ${bytes.length}`)
  const all = new Uint8Array(head.length + 1 + bytes.length)
  all.set(head)
  all.set(bytes, head.length + 1)
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', all))].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export class GitHub {
  constructor({ repo, branch = 'main', api = 'https://api.github.com', token }, request = http) {
    Object.assign(this, { repo, branch, request, root: `${api}/repos/${repo}` })
    this.auth = { Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28' }
  }
  async call(method, path, body, accept = 'application/vnd.github+json') {
    let r
    try { r = await this.request(method, this.root + path, { ...this.auth, Accept: accept, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body && JSON.stringify(body)) }
    catch { throw new Error('GitHub can’t be reached. Your work is saved on this computer.') }
    if (r.status === 401) throw new Error('GitHub no longer accepts this token. Make a new one under Sync.')
    if (r.status === 403 || r.status === 429) throw new Error(+r.header('x-ratelimit-remaining') === 0 ? 'GitHub asks to slow down. Try again in an hour.' : 'This token may not write to the repository. It needs “Contents: read and write”.')
    if (r.status >= 500) throw new Error(`GitHub has a problem right now (error ${r.status}).`)
    r.json = () => JSON.parse(dec(r.bytes))
    return r
  }
  async must(method, path, body) {
    const r = await this.call(method, path, body)
    if (r.status >= 300) throw new Error(`GitHub: ${r.json().message || r.status}`)
    return r.json()
  }
  async info() {
    const r = await this.call('GET', '')
    if (r.status === 404) throw new Error(`No repository “${this.repo}” that this token can see.`)
    if (r.status >= 300) throw new Error(`GitHub: ${r.status}`)
    return r.json()
  }
  /** Latest commit and its files, or null while the repository is empty. */
  async head() {
    const r = await this.call('GET', `/git/ref/heads/${quote(this.branch)}`)
    if (r.status === 404 || r.status === 409) return null
    if (r.status >= 300) throw new Error(`GitHub: ${r.json().message}`)
    return this.at(r.json().object.sha)
  }
  /** One commit and its files. */
  async at(commit) {
    const tree = (await this.must('GET', `/git/commits/${commit}`)).tree.sha
    const list = await this.must('GET', `/git/trees/${tree}?recursive=1`)
    return { commit, tree, files: Object.fromEntries(list.tree.filter((t) => t.type === 'blob').map((t) => [t.path, t.sha])) }
  }
  async blob(sha) { return b64ToBytes((await this.must('GET', `/git/blobs/${sha}`)).content.replace(/\s/g, '')) }
  /** Makes this branch, starting where another one is now. Leaves it alone when it exists. */
  async branchFrom(commit) {
    const r = await this.call('POST', '/git/refs', { ref: 'refs/heads/' + this.branch, sha: commit })
    if (r.status >= 300 && r.status !== 422) throw new Error(`GitHub: ${r.json().message}`)
  }
  /** What another branch has that this one lacks, and the commit where they parted. */
  async compare(other) {
    const c = await this.must('GET', `/compare/${quote(this.branch)}...${quote(other)}`)
    return { base: c.merge_base_commit.sha, files: (c.files || []).map((f) => f.filename) }
  }
  /** Returns the new commit, or null when someone else pushed in the meantime. */
  async commit(head, files, message, { link = {}, parents = [] } = {}) {
    if (!head) {
      // An empty repository has to get its first file another way.
      const [name, bytes] = Object.entries(files)[0]
      const r = await this.call('PUT', `/contents/${quote(name)}`, { message, content: bytesToB64(bytes), branch: this.branch })
      if (r.status >= 300) throw new Error(`GitHub: ${r.json().message}`)
      head = await this.head()
      if (Object.keys(files).length === 1) return head.commit
    }
    const tree = Object.entries(link).map(([path, sha]) => ({ path, mode: '100644', type: 'blob', sha }))
    for (const [path, bytes] of Object.entries(files)) tree.push({ path, mode: '100644', type: 'blob', sha: (await this.must('POST', '/git/blobs', { content: bytesToB64(bytes), encoding: 'base64' })).sha })
    const made = tree.length ? (await this.must('POST', '/git/trees', { base_tree: head.tree, tree })).sha : head.tree
    const commit = (await this.must('POST', '/git/commits', { message, tree: made, parents: [head.commit, ...parents] })).sha
    const r = await this.call('PATCH', `/git/refs/heads/${quote(this.branch)}`, { sha: commit, force: false })
    if (r.status === 422 || r.status === 409) return null
    if (r.status >= 300) throw new Error(`GitHub: ${r.json().message}`)
    return commit
  }
  async versions(path, page = 1) {
    const r = await this.call('GET', `/commits?sha=${encodeURIComponent(this.branch)}&per_page=30&page=${page}${path ? '&path=' + encodeURIComponent(path) : ''}`)
    if (r.status === 409 || r.status === 404) return []
    return r.json().map((c) => ({ sha: c.sha, message: c.commit.message, date: c.commit.author.date, author: c.commit.author.name }))
  }
  async fileAt(sha, path) {
    const r = await this.call('GET', `/contents/${quote(path)}?ref=${sha}`, null, 'application/vnd.github.raw+json')
    return r.status === 200 ? r.bytes : null
  }
}

/** Changes one JSON or text file straight on a branch. edit(text or null) → text, or null for no change. */
export async function editFile(gh, path, message, edit) {
  for (let i = 0; i < 6; i++) {
    const head = await gh.head()
    const old = head?.files[path] ? dec(await gh.blob(head.files[path])) : null
    const text = await edit(old)
    if (text == null || text === old) return
    if (await gh.commit(head, { [path]: enc(text) }, message)) return
  }
  throw new Error('Someone else keeps saving at the same time. Try again in a moment.')
}

/**
 * Makes the review branch show what the draft branch holds now. The drafts' files are linked, not
 * copied, and both branches become parents, so the history shows what was put in review and when.
 */
export async function putInReview(drafts, review, { wanted, make, message }) {
  for (let i = 0; i < 4; i++) {
    const [from, to] = [await drafts.head(), await review.head()]
    const link = Object.fromEntries(Object.entries(from.files).filter(([p, sha]) => wanted(p) && to.files[p] !== sha))
    const files = {}
    for (const [p, text] of Object.entries(await make(to.files))) if (text != null) files[p] = enc(text)
    if (await review.commit(to, files, message, { link, parents: [from.commit] })) return Object.keys(link)
  }
  throw new Error('Someone else keeps saving at the same time. Try again in a moment.')
}

/* ---------- Merging ---------- */

/** Both sides changed a text. Returns the merged text, or null when they touched the same paragraph. */
export function mergeText(mine, base, theirs) {
  const parts = diff3Merge(mine.split('\n'), base.split('\n'), theirs.split('\n'), { excludeFalseConflicts: true })
  return parts.some((p) => p.conflict) ? null : parts.flatMap((p) => p.ok).join('\n')
}
/** colofon.json is merged by meaning: title page fields one by one, and chapters added on either side. */
export function mergeConfig(mine, base, theirs) {
  let m, b, t
  try { m = JSON.parse(mine); b = JSON.parse(base || '{}'); t = JSON.parse(theirs) } catch { return null }
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y)
  const fields = (a, o = {}, c = {}) => {
    const out = { ...a }
    for (const k of new Set([...Object.keys(o), ...Object.keys(c)])) if (same(a?.[k], o[k]) && !same(c[k], o[k])) { if (c[k] === undefined) delete out[k]; else out[k] = c[k] }
    return out
  }
  const old = b.chapters || []
  let list = (m.chapters || []).filter((n) => !(old.includes(n) && !t.chapters?.includes(n)))
  if (same(m.chapters, old)) list = t.chapters || []
  else (t.chapters || []).forEach((n, i, all) => { if (!old.includes(n) && !list.includes(n)) list.splice(i ? list.indexOf(all[i - 1]) + 1 || list.length : 0, 0, n) })
  const { meta: mm, chapters: _a, ...mr } = m, { meta: bm, chapters: _b, ...br } = b, { meta: tm, chapters: _c, ...tr } = t
  return JSON.stringify({ ...fields(mr, br, tr), meta: fields(mm, bm, tm), chapters: list }, null, 2) + '\n'
}
const stamp = () => new Date().toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '')
export const copyName = (name) => name.replace(/(\.[^./]+)?$/, (ext) => ` (other version ${stamp()})${ext}`)
export const safePath = (p) => !/^[/\\]|^[a-z]:|(^|[/\\])\.{1,2}([/\\]|$)|(^|\/)\.git/i.test(p)

/**
 * io:     { read(name) → bytes|null, write(name, bytes) }
 * local:  names of this document's files
 * wanted: (path) → whether a file that only exists on GitHub belongs to this document
 * known:  { [path]: sha both sides last agreed on }, updated in place
 */
export async function syncRepo(gh, io, { local, wanted, known, message, extra = {}, always }) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const head = await gh.head()
    const remote = head?.files || {}
    const push = {}, write = {}, next = {}, seen = {}
    const result = { sent: [], received: [], merged: [], conflicts: [], remote }
    for (const name of new Set([...local, ...Object.keys(remote).filter((p) => safePath(p) && (p in known || wanted(p)))])) {
      const mine = await io.read(name)
      const L = mine && (await blobSha(mine)), R = remote[name], B = known[name]
      seen[name] = L
      if (!L && !R) continue
      if (L === R) { next[name] = L; continue }
      if (!L) { if (R !== B && wanted(name)) { write[name] = await gh.blob(R); next[name] = R; result.received.push(name) } else next[name] = B; continue }
      if (!R || R === B) { push[name] = mine; next[name] = L; result.sent.push(name); continue }
      if (L === B) { write[name] = await gh.blob(R); next[name] = R; result.received.push(name); continue }
      if (name === 'zotero.bib') { push[name] = mine; next[name] = L; continue }
      const theirs = await gh.blob(R)
      let merged = null
      if (/\.(md|markdown|txt|css|bib|json)$/i.test(name)) {
        const base = B ? await gh.blob(B).then(dec, () => null) : null
        if (name === 'colofon.json') merged = mergeConfig(dec(mine), base, dec(theirs))
        else if (base != null) merged = mergeText(dec(mine), base, dec(theirs))
      }
      if (merged != null) { const b = enc(merged); push[name] = write[name] = b; next[name] = await blobSha(b); result.merged.push(name) }
      else {
        const copy = copyName(name)
        push[name] = mine
        push[copy] = write[copy] = theirs
        next[name] = L
        next[copy] = R
        result.conflicts.push(copy)
      }
    }
    if (Object.keys(push).length || always) {
      for (const [name, make] of Object.entries(extra)) { const text = await make(remote); if (text == null) continue; const b = enc(text); if ((await blobSha(b)) !== remote[name]) push[name] = b }
      if (!head && !Object.keys(push).length) return result
      if (!(await gh.commit(head, push, message(result)))) continue // someone pushed first: look again
    }
    // Someone may have typed while this ran. Then leave the disk alone; the next round merges it.
    for (const name in write) if (name in seen && (await io.read(name).then((b) => b && blobSha(b))) !== seen[name]) return { ...result, received: [], merged: [], again: true }
    for (const [name, bytes] of Object.entries(write)) await io.write(name, bytes)
    for (const k in known) if (!(k in next)) delete known[k]
    Object.assign(known, next)
    return result
  }
  throw new Error('Another computer keeps saving at the same time. Try again in a moment.')
}
