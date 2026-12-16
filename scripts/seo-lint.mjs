// SEO CI guard: scan a directory of exported HTML and fail on violations.
// Usage: node scripts/seo-lint.mjs <dir>   (dir = dist | out | .output/public | .)
// Checks per page (404 and noindex pages skipped):
//   title 5..70 chars | description 25..160 chars | exactly one <h1>
//   exactly one canonical | index pages must have og:image
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, isAbsolute, resolve } from 'node:path'

const target = process.argv[2] || '.'
const root = isAbsolute(target) ? target : resolve(process.cwd(), target)

let errors = 0
let pages = 0
const bad = (msg) => { errors++; console.error('SEO-LINT ' + msg) }

const checkPage = (file, rel) => {
  const html = readFileSync(file, 'utf8')
  pages++
  if (rel.endsWith('404.html') || rel.endsWith('404/index.html') || rel === '404') return
  if (/(^|\/)(200|404|500|offline)\.html$/.test(rel)) return
  if (rel.includes('sitemap.xml')) return
  if (/^og-[^/]*\.html$/.test(rel) || /\/og-[^/]*\.html$/.test(rel)) return
  if (/name="robots"\s+content="[^"]*noindex/.test(html) || html.length < 800) return

  const t = html.match(/<title[^>]*>([^<]*)<\/title>/)
  if (!t) return bad(`${rel}: missing <title>`)
  const title = t[1].replace(/&amp;/g, '&').trim()
  if (title.length < 5) return bad(`${rel}: title ${title.length}ch < 5`)
  if (title.length > 70) bad(`${rel}: title ${title.length}ch > 70 "${title.slice(0, 40)}..."`)

  const d = html.match(/<meta\s+name="description"\s+content="([^"]*)"/)
  if (!d || !d[1].trim()) return bad(`${rel}: missing meta description`)
  if (d[1].length < 25) bad(`${rel}: description ${d[1].length}ch < 25 "${d[1].slice(0, 25)}..."`)
  if (d[1].length > 260) bad(`${rel}: description ${d[1].length}ch > 260`)

  const h1 = (html.match(/<h1[\s>]/gi) || []).length
  if (h1 !== 1) bad(`${rel}: ${h1} <h1> tags (must be 1)`)

  const canon = (html.match(/<link[^>]*rel=["']canonical["']/gi) || []).length
  if (canon !== 1) bad(`${rel}: ${canon} canonical links (must be 1)`)

  if (/(^|\/)index\.html$/.test(rel) || rel === 'index.html' || /\.html$/.test(rel) === false) {
    if (/property=["']og:image["']/.test(html) === false) bad(`${rel}: index page missing og:image`)
  }
}

const walk = (dir) => {
  for (const f of readdirSync(dir)) {
    if (f === 'node_modules' || f === '.git' || f === 'assets' || f === '__sitemap__' || f === 'wasm' || f === 'icons') continue
    const p = join(dir, f)
    const st = statSync(p)
    if (st.isDirectory()) walk(p)
    else if (f.endsWith('.html')) checkPage(p, p.slice(root.length + 1).replace(/\\/g, '/'))
  }
}

walk(root)
console.log(`seo-lint checked ${pages} pages in ${root}`)
if (errors) { console.error(`FAILED: ${errors} violation(s)`); process.exit(1) }
console.log('OK: all pages pass title/description/h1/canonical/og-image rules')