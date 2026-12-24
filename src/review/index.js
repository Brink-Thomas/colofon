// Review, on Colofon's side: writing the website's files and putting comments into the chapters.
import fn from './function.js?raw'
import pageJs from './page.js?raw'
import anchorJs from './anchor.js?raw'
export { default as reviewCss } from './page.css?raw'
import { SKIP } from './anchor.js'

export const INBOX = 'reviews/inbox.json'
export const GUARD = 'functions/_middleware.js'
export const reviewJs = () => pageJs.replace('__SKIP__', JSON.stringify(SKIP)).replace('__ANCHOR__', () => anchorJs.replace(/^export const SKIP.*$/m, '').replace(/^export /gm, '')).replace(/<\/script/gi, '<\\/script')
export const guardFile = ({ team, aud, repo, branch, open }) => fn.replace('__SETTINGS__', () => JSON.stringify({ team, aud, repo, branch, open: !!open }))

/**
 * The inbox after collecting. A collected comment has to stay until a page holds it in its text, and
 * the page before that one may still be open somewhere, so it goes when a second page is built.
 */
export function tidyInbox(text, taken, page) {
  const { items = [], built, ...rest } = JSON.parse(text)
  const at = new Date().toISOString()
  const left = items.filter((x) => !(page && x.done && built && x.done < built)).map((x) => (!x.done && taken.includes(x.id) ? { ...x, done: at } : x))
  return JSON.stringify({ ...rest, built: page ? at : built, items: left }, null, 1)
}

/** Team name and application tag, from the address of Cloudflare's login page or from the two typed one after the other. */
export function readAccess(text) {
  const team = /([a-z0-9-]+)\.cloudflareaccess\.com/i.exec(text)?.[1]?.toLowerCase()
  const aud = /(?:^|[^0-9a-f])([0-9a-f]{64})(?![0-9a-f])/i.exec(text)?.[1]?.toLowerCase()
  return team && aud ? { team, aud } : null
}
