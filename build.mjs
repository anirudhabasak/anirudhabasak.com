// Turns posts/*.md into a static site in dist/.
//   npm run build            publishable site
//   npm run dev              local preview, includes drafts, rebuilds on save
//   npm run new "A title"    starts a new post
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import { Marked } from 'marked'

process.chdir(path.dirname(fileURLToPath(import.meta.url)))

const SITE = {
  name: 'Anirudha Basak',
  url: 'https://anirudhabasak.com',
  intro: 'Raw thoughts, noted down as they come. I used to write [Bank On Basak](https://www.bankonbasak.com).',
  description: 'Raw thoughts, noted down as they come.',
}
const dev = process.argv.includes('--dev')

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const plain = html => html.replace(/<span class="def"[^>]*>.*?<\/span>/gs, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
const bareUrl = url => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
const fullUrl = url => (/^(https?:|mailto:)/.test(url) ? url : 'https://' + url)

// ---------- Markdown, plus three extras: ==highlight==, [[jargon|meaning]], ```annotate ----------

let glossary = {}
let root = ''
let defs = 0

const asset = src => (/^images\//.test(src) ? root + src : src)

// Straight quotes to curly ones. Code is left alone.
const curl = s => s
  .replace(/"(?=[\s.,;:!?)\]]|$)/g, '”').replace(/(^|[\s([—–])"/g, '$1“').replace(/"/g, '”')
  .replace(/(^|[\s([—–“])'(?=\S)/g, '$1‘').replace(/'/g, '’')

const md = new Marked({
  walkTokens(t) {
    if (t.type === 'text' && !t.tokens && !t.raw.startsWith('http')) t.text = curl(t.text)
  },
  extensions: [
    {
      name: 'highlight', level: 'inline',
      start: s => s.indexOf('=='),
      tokenizer(s) {
        const m = /^==(?=\S)(.+?)==/.exec(s)
        if (m) return { type: 'highlight', raw: m[0], tokens: this.lexer.inlineTokens(m[1]) }
      },
      renderer(t) { return `<mark>${this.parser.parseInline(t.tokens)}</mark>` },
    },
    {
      name: 'jargon', level: 'inline',
      start: s => s.indexOf('[['),
      tokenizer(s) {
        const m = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/.exec(s)
        if (m) return { type: 'jargon', raw: m[0], term: m[1].trim(), meaning: m[2]?.trim() }
      },
      renderer({ term, meaning }) {
        meaning ??= glossary[term.toLowerCase()]
        if (!meaning) throw new Error(`[[${term}]] has no meaning. Write [[${term}|what it means]], or add it to posts/glossary.json.`)
        const id = `def-${++defs}`
        return `<span class="term" tabindex="0" aria-describedby="${id}">${esc(term)}</span><span class="def" role="tooltip" id="${id}">${esc(curl(meaning))}</span>`
      },
    },
  ],
  renderer: {
    link({ href, text, tokens }) {
      const label = text === href ? esc(bareUrl(href)) : this.parser.parseInline(tokens)
      return `<a href="${esc(href)}">${label}</a>`
    },
    image({ href, text, title }) {
      const img = `<img src="${esc(asset(href))}" alt="${esc(text)}">`
      return title ? `${img}<span class="caption">${esc(title)}</span>` : img
    },
    code({ text, lang }) { return lang === 'annotate' ? annotate(text) : false },
  },
})

// Positions are percentages of the picture, "across,down". The arrows are drawn in site/blog.js.
function annotate(text) {
  let src, alt = '', pad = '', notes = ''
  for (const line of text.split('\n').filter(l => l.trim())) {
    const bad = () => new Error(`Can't read this line in an annotate block: "${line}"`)
    const m = /^\s*(\w+):\s*(.+)$/.exec(line)
    if (!m) throw bad()
    const [, key, value] = m
    if (key === 'image') src = value.trim()
    else if (key === 'alt') alt = value.trim()
    else if (key === 'room') {
      const r = /^(left|right|top|bottom)\s+(\d+)/.exec(value)
      if (!r) throw bad()
      pad += `padding-${r[1]}:${r[2]}%;`
    } else if (key === 'note') {
      const n = /^([\d.]+),\s*([\d.]+)\s*(?:->\s*([\d.]+),\s*([\d.]+)\s*)?\|\s*(.+)$/.exec(value)
      if (!n) throw bad()
      const [, x, y, tx, ty, words] = n
      notes += `<span class="note" style="left:${x}%;top:${y}%"${tx ? ` data-to="${tx},${ty}"` : ''}>${esc(curl(words))}</span>`
    } else if (key === 'brace') {
      const b = /^([\d.]+)-([\d.]+),\s*([\d.]+)\s*\|\s*(.+)$/.exec(value)
      if (!b) throw bad()
      const [, x1, x2, y, words] = b
      notes += `<span class="note under" style="left:${(+x1 + +x2) / 2}%;top:${y}%" data-brace="${x1},${x2},${y}">${esc(curl(words))}</span>`
    } else throw bad()
  }
  if (!src) throw new Error('An annotate block needs an "image:" line.')
  return `<figure class="annotated" style="${pad}"><img src="${esc(asset(src))}" alt="${esc(alt)}">${notes}</figure>\n`
}

// ---------- Posts ----------

function readPost(file) {
  const raw = fs.readFileSync(`posts/${file}`, 'utf8').replace(/\r\n/g, '\n')
  const m = /^---\n(.*?)\n---\n?(.*)$/s.exec(raw)
  if (!m) throw new Error(`posts/${file} must start with a --- block holding at least a date.`)
  const post = { slug: file.replace(/\.md$/, ''), links: [], body: m[2] }
  for (const line of m[1].split('\n')) {
    const kv = /^(\s*)([^:]+):\s*(.*)$/.exec(line)
    if (!kv) continue
    if (kv[1]) post.links.push([kv[2].trim(), kv[3].trim()])
    else if (kv[2] !== 'links') post[kv[2].trim()] = kv[3].trim().replace(/^"(.*)"$/, '$1')
  }
  if (!/^[a-z0-9-]+$/.test(post.slug)) throw new Error(`posts/${file}: use only a-z, 0-9 and - in the file name, since it becomes the URL.`)
  if (!/^\d{4}-\d\d-\d\d$/.test(post.date || '') || isNaN(new Date(post.date))) throw new Error(`posts/${file} needs a date like 2026-12-26.`)
  post.draft = post.draft === 'true'
  if (post.title) post.title = curl(post.title)
  return post
}

const render = (post, at) => { root = at; return md.parse(post.body) }
const niceDate = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const time = p => `<time datetime="${p.date}">${niceDate(p.date)}</time>${p.draft ? ' · draft' : ''}`

function page({ title, description, at, url, body, type = 'website' }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="${type}">
<meta property="og:url" content="${SITE.url}${url}">
<link rel="canonical" href="${SITE.url}${url}">
<link rel="icon" href="${at}favicon.svg" type="image/svg+xml">
<link rel="alternate" type="application/rss+xml" title="${esc(SITE.name)}" href="${at}feed.xml">
<link rel="stylesheet" href="${at}blog.css">
<script src="${at}blog.js" defer></script>
</head>
<body>
${body}
</body>
</html>
`
}

function build() {
  glossary = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync('posts/glossary.json', 'utf8'))).map(([k, v]) => [k.toLowerCase(), v]))
  defs = 0
  const posts = fs.readdirSync('posts').filter(f => f.endsWith('.md')).map(readPost)
    .filter(p => dev || !p.draft)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.order || 0) - (a.order || 0) || a.slug.localeCompare(b.slug))

  const files = {}
  const items = []
  const feed = []

  for (const p of posts) {
    const html = render(p, '../')
    const text = plain(html)
    const short = text.length > 60 ? text.slice(0, 60).replace(/\s\S*$/, '') + '…' : text
    p.summary ||= text.length > 155 ? text.slice(0, 155).replace(/\s\S*$/, '') + '…' : text
    const links = p.links.map(([k, u]) => `<li>${esc(k)}: <a href="${esc(fullUrl(u))}">${esc(bareUrl(u))}</a></li>`).join('')

    files[`${p.slug}/index.html`] = page({
      title: `${p.title || short} · ${SITE.name}`, description: p.summary, at: '../', url: `/${p.slug}/`, type: 'article',
      body: `<header class="top"><a href="../">${esc(SITE.name)}</a></header>
<main>
<article>
${p.title ? `<h1 style="view-transition-name:${p.slug}-title">${esc(p.title)}</h1>` : ''}
<div class="meta">${time(p)}${links ? `<ul>${links}</ul>` : ''}</div>
<div class="prose">
${html}</div>
</article>
</main>
<footer><a href="../">All posts</a><a href="../feed.xml">RSS</a></footer>`,
    })

    items.push(p.title
      ? `<li><h2 style="view-transition-name:${p.slug}-title"><a href="${p.slug}/"><span class="sweep">${esc(p.title)}</span></a></h2><p class="meta">${time(p)}</p></li>`
      : `<li class="thought"><div class="prose">${render(p, '')}</div><p class="meta"><a href="${p.slug}/">${time(p)}</a></p></li>`)

    // Feed readers have no stylesheet, so meanings sit in brackets and pictures need full addresses.
    const feedHtml = html.replace(/<span class="def"[^>]*>(.*?)<\/span>/gs, ' ($1)').replaceAll('src="../', `src="${SITE.url}/`)
    feed.push(`<item><title>${esc(p.title || short)}</title><link>${SITE.url}/${p.slug}/</link><guid>${SITE.url}/${p.slug}/</guid><pubDate>${new Date(p.date).toUTCString()}</pubDate><description>${esc(feedHtml)}</description></item>`)
  }

  files['index.html'] = page({
    title: SITE.name, description: SITE.description, at: '', url: '/',
    body: `<main class="home">
<header><h1>${esc(SITE.name)}</h1><div class="intro">${md.parse(SITE.intro)}</div></header>
<ul class="posts">
${items.join('\n')}
</ul>
</main>
<footer><a href="feed.xml">RSS</a></footer>`,
  })
  files['404.html'] = page({
    title: `Not found · ${SITE.name}`, description: 'Page not found.', at: '/', url: '/404.html',
    body: `<main class="home"><header><h1>Nothing here</h1><div class="intro"><p>That page doesn’t exist, or it moved. <a href="/">See all posts</a>.</p></div></header></main>`,
  })
  files['feed.xml'] = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>${esc(SITE.name)}</title><link>${SITE.url}/</link><description>${esc(SITE.description)}</description>${feed.join('')}</channel></rss>\n`

  // Everything rendered without an error, so it's now safe to replace the old output.
  fs.rmSync('dist', { recursive: true, force: true })
  fs.cpSync('site', 'dist', { recursive: true })
  fs.cpSync('posts/images', 'dist/images', { recursive: true })
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(`dist/${name}`), { recursive: true })
    fs.writeFileSync(`dist/${name}`, content)
  }
  console.log(`Built ${posts.length} posts into dist/`)
}

// ---------- Commands ----------

function newPost(title) {
  const slug = title.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  if (!slug) throw new Error('Give it a title: npm run new "A title"')
  const now = new Date()
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-')
  fs.writeFileSync(`posts/${slug}.md`, `---\ntitle: ${title}\ndate: ${date}\ndraft: true\n---\n\n`, { flag: 'wx' })
  console.log(`Started posts/${slug}.md`)
}

function serve() {
  const attempt = () => { try { build() } catch (e) { console.error(`\n${e.message}\n`) } }
  attempt()
  let timer
  for (const dir of ['posts', 'site']) fs.watch(dir, { recursive: true }, () => { clearTimeout(timer); timer = setTimeout(attempt, 100) })
  const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.xml': 'application/xml', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }
  const base = path.resolve('dist')
  http.createServer((req, res) => {
    let file
    try { file = path.join(base, decodeURIComponent(req.url.split('?')[0])) } catch { file = base }
    if (file.endsWith(path.sep)) file += 'index.html'
    let code = 200
    if (!(file.startsWith(base + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile())) { file = path.join(base, '404.html'); code = 404 }
    res.writeHead(code, { 'content-type': types[path.extname(file)] || 'application/octet-stream' })
    fs.createReadStream(file).pipe(res)
  }).listen(4000, '127.0.0.1', () => console.log('Preview at http://localhost:4000'))
}

const newAt = process.argv.indexOf('--new')
try {
  if (newAt > 0) newPost(process.argv.slice(newAt + 1).join(' '))
  else if (dev) serve()
  else build()
} catch (e) {
  console.error(e.code === 'EEXIST' ? 'A post with that title already exists.' : e.message)
  process.exit(1)
}
