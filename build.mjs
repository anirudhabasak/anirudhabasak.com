// Turns posts/*.md into a static site in dist/.
//   npm run build            publishable site
//   npm run dev              local preview, includes drafts, rebuilds on save
//   npm run new "A title"    starts a new post
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { Marked } from 'marked'

process.chdir(path.dirname(fileURLToPath(import.meta.url)))

const SITE = {
  name: 'Anirudha Basak',
  url: 'https://anirudhabasak.com',
  tagline: 'Thinking out loud.',
  now: 'Currently building [fuzz](https://askfuzz.ai).',
  pages: [['About', 'about'], ['Travel', 'travel'], ['What I use', 'uses']],
  socials: [['X', 'https://x.com/bankonbasak'], ['LinkedIn', 'https://www.linkedin.com/in/anirudhabasak/']],
  analytics: 'dca95e84052a484f88536c7b9988d776', // Cloudflare Web Analytics: no cookies. The token is public by design.
  email: [['Work', 'anirudha@askfuzz.ai'], ['Personal', 'anirudha@bankonbasak.com']],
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

// Width and height let the page hold a space for each picture before it loads.
function picture(src, alt) {
  let size = ''
  if (/^images\//.test(src)) {
    if (!fs.existsSync(`posts/${src}`)) throw new Error(`There's no picture at posts/${src}.`)
    const b = fs.readFileSync(`posts/${src}`)
    if (b.toString('latin1', 12, 16) === 'VP8 ') size = ` width="${b.readUInt16LE(26) & 0x3fff}" height="${b.readUInt16LE(28) & 0x3fff}"`
    else if (b.toString('latin1', 1, 4) === 'PNG') size = ` width="${b.readUInt32BE(16)}" height="${b.readUInt32BE(20)}"`
  }
  return `<img src="${esc(asset(src))}" alt="${esc(alt)}"${size} loading="lazy">`
}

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
      // A link that starts with / stays on this site, and looks different.
      if (href.startsWith('/')) return `<a class="inside" href="${esc(root + href.slice(1).replace(/\/?$/, '/'))}">${label}</a>`
      return `<a href="${esc(href)}">${label}</a>`
    },
    image({ href, text, title }) {
      const img = picture(href, text)
      return title ? `${img}<span class="caption">${esc(title)}</span>` : img
    },
    code({ text, lang }) { return (blocks[lang] ?? (() => false))(text) },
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
  return `<figure class="annotated" style="${pad}">${picture(src, alt)}${notes}</figure>\n`
}

// Pictures side by side, one per line: file | handwritten caption | description | optional "across,down" the caption points to
function photos(text) {
  const cells = text.split('\n').filter(l => l.trim()).map(line => {
    const [src, words, alt, point] = line.split('|').map(s => s.trim())
    if (!alt) throw new Error(`Each photos line needs three parts, "file | caption | description": "${line}"`)
    return `<div${/^[\d.]+,[\d.]+$/.test(point || '') ? ` data-point="${point}"` : ''}>${picture(src, alt)}<span class="hand">${esc(curl(words))}</span></div>`
  })
  return `<figure class="photos">${cells.join('')}</figure>\n`
}

// One thing per tile: file | name | where or what it's for | optional link
function things(text) {
  const tiles = text.split('\n').filter(l => l.trim()).map(line => {
    const [src, name, note, url] = line.split('|').map(s => s.trim())
    if (!note) throw new Error(`Each things line needs "file | name | note": "${line}"`)
    const inner = `<span class="tile">${picture(src, '')}</span><b>${esc(curl(name))}</b><small>${esc(curl(note))}</small>`
    return `<li>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener" aria-label="${esc(name)}, official store">${inner}<i aria-hidden="true"><span>Buy </span>↗</i></a>` : inner}</li>`
  })
  return `<ul class="things">${tiles.join('')}</ul>\n`
}

// One trip per line, newest first: year | place | optional note
function trips(text) {
  const years = new Map()
  for (const line of text.split('\n').filter(l => l.trim())) {
    const [year, place, note = ''] = line.split('|').map(s => s.trim())
    if (!place) throw new Error(`Each trips line needs "year | place": "${line}"`)
    years.set(year, [...(years.get(year) || []), `<li><span>${esc(curl(place))}</span><small>${esc(curl(note))}</small></li>`])
  }
  return `<div class="trips">${[...years].map(([year, rows]) => `<section><h2>${esc(year)}</h2><ul>${rows.join('')}</ul></section>`).join('')}</div>\n`
}

// A short clip: file | handwritten caption | description. The still has the same name, ending in .webp.
function video(text) {
  const [src, words, alt] = text.split('|').map(s => s.trim())
  if (!alt) throw new Error('A video block needs "file | caption | description".')
  const still = src.replace(/\.mp4$/, '.webp')
  const [, w, h] = /width="(\d+)" height="(\d+)"/.exec(picture(still, '')) || []
  return `<figure class="clip"><video src="${esc(asset(src))}" poster="${esc(asset(still))}" width="${w}" height="${h}" aria-label="${esc(alt)}" playsinline controls preload="none"></video><span class="hand">${esc(curl(words))}</span></figure>\n`
}

const note = text => `<aside class="aside">${md.parseInline(text)}</aside>\n`

const blocks = { annotate, photos, things, trips, video, note }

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
  post.page = post.page === 'true'
  if (!post.page && (!/^\d{4}-\d\d-\d\d$/.test(post.date || '') || isNaN(new Date(post.date)))) throw new Error(`posts/${file} needs a date like 2026-12-26.`)
  post.draft = post.draft === 'true'
  if (post.title) post.title = curl(post.title)
  return post
}

const themeButton = `<button class="theme" type="button" aria-label="Switch between light and dark"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="moon" d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/><g class="sun"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></g></svg></button>`

const nav = at => `<nav>${SITE.pages.map(([label, slug]) => `<a href="${at}${slug}/">${esc(label)}</a>`).join('')}</nav>`

const icons = {
  X: '<path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>',
  LinkedIn: '<path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/>',
  Email: '<path fill-rule="evenodd" d="M3 3.5h18A2.5 2.5 0 0 1 23.5 6v12a2.5 2.5 0 0 1-2.5 2.5H3A2.5 2.5 0 0 1 .5 18V6A2.5 2.5 0 0 1 3 3.5zm-.5 4.3V18a.5.5 0 0 0 .5.5h18a.5.5 0 0 0 .5-.5V7.8l-8.2 6.3a2.1 2.1 0 0 1-2.600 0zm1.1-2.3 8.1 6.9a.5.5 0 0 0 .6 0l8.1-6.9z"/>',
}
const icon = (label, attrs) => `<li><a ${attrs} aria-label="${esc(label)}" title="${esc(label)}"><svg viewBox="0 0 24 24" aria-hidden="true">${icons[label]}</svg></a></li>`

// The watch is a private joke, so it carries no label. Its hands are set in site/blog.js.
const footer = at => `<footer>
<ul class="socials">
${SITE.socials.map(([label, url]) => icon(label, `href="${esc(url)}" rel="me"`)).join('\n')}
${icon('Email', `href="mailto:${esc(SITE.email[1][1])}" data-dialog="email"`)}
</ul>
<div class="watch" aria-hidden="true"><div class="face">
<img src="${at}watch/base.webp" alt=""><span class="date"></span>
${['hour', 'minute', 'second'].map(h => `<div class="${h}"><img src="${at}watch/${h}.webp" alt=""></div>`).join('')}
</div></div>
</footer>
<dialog id="email" aria-labelledby="email-title">
<h2 id="email-title">Work or personal?</h2>
${SITE.email.map(([label, address]) => `<div class="address"><p>${esc(label)}<span>${esc(address)}</span></p><p class="open"><a href="https://mail.google.com/mail/?view=cm&amp;fs=1&amp;to=${encodeURIComponent(address)}" target="_blank" rel="noopener">Open Gmail</a><a href="mailto:${esc(address)}">Mail app</a></p></div>`).join('\n')}
<form method="dialog"><button class="close">Close</button></form>
</dialog>`

const render = (post, at) => { root = at; return md.parse(post.body).replace('<p>{end}</p>', '<p class="end">{end}</p>') }
const niceDate = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const time = p => `<time datetime="${p.date}">${niceDate(p.date)}</time>${p.draft ? ' · draft' : ''}`

function page({ title, description, at, url, body, type = 'website', image = 'share/home.png', date }) {
  if (!fs.existsSync(`site/${image}`)) throw new Error(`There's no share picture at site/${image}.`)
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="author" content="${esc(SITE.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="${type}">
<meta property="og:url" content="${SITE.url}${url}">
<meta property="og:site_name" content="${esc(SITE.name)}">
<meta property="og:image" content="${SITE.url}/${image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">${date ? `\n<meta property="article:published_time" content="${date}">\n<meta property="article:author" content="${esc(SITE.name)}">` : ''}
<link rel="canonical" href="${SITE.url}${url}">
<link rel="icon" href="${at}favicon.svg" type="image/svg+xml">
<link rel="icon" href="${at}favicon.png" type="image/png" sizes="48x48">
<link rel="apple-touch-icon" href="${at}apple-touch-icon.png">
<link rel="alternate" type="application/rss+xml" title="${esc(SITE.name)}" href="${at}feed.xml">
<script>try{const t=localStorage.getItem('theme');if(t==='dark'||t==='light')document.documentElement.dataset.mode=t}catch{}</script>
<link rel="stylesheet" href="${at}blog.css">
<script src="${at}blog.js" defer></script>
${dev ? '' : `<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "${SITE.analytics}"}'></script>\n`}</head>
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
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.order || 0) - (a.order || 0) || a.slug.localeCompare(b.slug))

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
      title: `${p.title || short} · ${SITE.name}`, description: p.summary, at: '../', url: `/${p.slug}/`, type: 'article', image: p.share || undefined, date: p.date,
      body: `<header class="top"><a href="../">${esc(SITE.name)}</a>${nav('../')}${themeButton}</header>
<main>
<article${p.slug === 'about' ? ' class="about"' : ''}>
${p.title ? `<h1 style="view-transition-name:${p.slug}-title">${esc(p.title)}</h1>` : ''}
<div class="meta">${p.page ? '' : time(p)}${links ? `<ul>${links}</ul>` : ''}</div>
<div class="prose">
${html}</div>
</article>
</main>
${footer('../')}`,
    })

    // Standing pages like /travel are reached by links, not listed as posts.
    if (p.page) continue

    items.push(p.title
      ? `<li><h2 style="view-transition-name:${p.slug}-title"><a href="${p.slug}/"><span class="sweep">${esc(p.title)}</span></a></h2><p class="meta">${time(p)}</p></li>`
      : `<li class="thought"><div class="prose">${render(p, '')}</div><p class="meta"><a href="${p.slug}/">${time(p)}</a></p></li>`)

    // Feed readers have no stylesheet, so meanings sit in brackets and pictures need full addresses.
    const feedHtml = html.replace(/<span class="def"[^>]*>(.*?)<\/span>/gs, ' ($1)').replaceAll('src="../', `src="${SITE.url}/`)
    feed.push(`<item><title>${esc(p.title || short)}</title><link>${SITE.url}/${p.slug}/</link><guid>${SITE.url}/${p.slug}/</guid><pubDate>${new Date(p.date).toUTCString()}</pubDate><description>${esc(feedHtml)}</description></item>`)
  }

  files['index.html'] = page({
    title: SITE.name, description: SITE.tagline, at: '', url: '/',
    body: `<header class="top">${nav('')}${themeButton}</header>
<main class="home">
<header>
<h1>${esc(SITE.name)}</h1>
<p class="tagline">${esc(SITE.tagline)}</p>
<p class="now">${md.parseInline(SITE.now)}</p>
</header>
${items.length ? `<ul class="posts">\n${items.join('\n')}\n</ul>` : ''}
</main>
${footer('')}`,
  })
  files['404.html'] = page({
    title: `Not found · ${SITE.name}`, description: 'Page not found.', at: '/', url: '/404.html',
    body: `<header class="top"><a href="/">${esc(SITE.name)}</a>${nav('/')}${themeButton}</header><main class="home"><header><h1>Nothing here</h1><div class="intro"><p>That page doesn’t exist, or it moved. <a href="/">See all posts</a>.</p></div></header></main>
${footer('/')}`,
  })
  files['feed.xml'] = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>${esc(SITE.name)}</title><link>${SITE.url}/</link><description>${esc(SITE.tagline)}</description>${feed.join('')}</channel></rss>\n`

  for (const [name, html] of Object.entries(files)) {
    for (const [, slug] of html.matchAll(/class="inside" href="(?:\.\.\/)?([^"]*)\/"/g)) {
      if (!files[`${slug}/index.html`]) throw new Error(`${name} links to /${slug}, which doesn't exist.`)
    }
  }

  // Stamp every local file with its contents, so a browser never mixes an old design with a new page.
  const stamps = {}
  const stamp = file => (stamps[file] ??= [`site/${file}`, `posts/${file}`].filter(f => fs.existsSync(f)).map(f => '?v=' + createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 8))[0] ?? '')
  for (const name of Object.keys(files).filter(f => f.endsWith('.html'))) {
    files[name] = files[name].replace(/((?:src|href|poster)=")((?:\.\.\/|\/)?)([\w/-]+\.(?:css|js|svg|png|webp|mp4))"/g, (all, attr, up, file) => `${attr}${up}${file}${stamp(file)}"`)
  }

  files['sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['', ...posts.map(p => `${p.slug}/`)].map(u => `<url><loc>${SITE.url}/${u}</loc></url>`).join('')}</urlset>\n`
  files['robots.txt'] = `User-agent: *\nAllow: /\n\nSitemap: ${SITE.url}/sitemap.xml\n`

  // Everything rendered without an error, so it's now safe to replace the old output.
  fs.rmSync('dist', { recursive: true, force: true })
  fs.cpSync('site', 'dist', { recursive: true })
  if (fs.existsSync('posts/images')) fs.cpSync('posts/images', 'dist/images', { recursive: true })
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
  const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.xml': 'application/xml', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4' }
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
