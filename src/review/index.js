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

/** Team name and application tag, from the address of Cloudflare's login page or from the two typed one after the other. */
export function readAccess(text) {
  const team = /([a-z0-9-]+)\.cloudflareaccess\.com/i.exec(text)?.[1]?.toLowerCase()
  const aud = /(?:^|[^0-9a-f])([0-9a-f]{64})(?![0-9a-f])/i.exec(text)?.[1]?.toLowerCase()
  return team && aud ? { team, aud } : null
}
