// Jargon: hover, focus or tap a term to see its meaning.
{
  let open = null
  const hide = () => {
    open?.term.classList.remove('open')
    open?.def.classList.remove('open')
    open = null
  }
  const show = term => {
    if (open?.term === term) return
    hide()
    const def = document.getElementById(term.getAttribute('aria-describedby'))
    // Measured on the body, so a parent's position never matters.
    document.body.append(def)
    const line = term.getClientRects()[0]
    const width = document.documentElement.clientWidth
    const left = Math.max(16, Math.min(line.left, width - def.offsetWidth - 16))
    const above = line.top - def.offsetHeight - 8
    def.style.left = `${left + scrollX}px`
    def.style.top = `${(above > 8 ? above : line.bottom + 8) + scrollY}px`
    def.classList.add('open')
    term.classList.add('open')
    open = { term, def }
  }
  for (const term of document.querySelectorAll('.term')) {
    term.addEventListener('pointerenter', e => e.pointerType === 'mouse' && show(term))
    term.addEventListener('pointerleave', e => e.pointerType === 'mouse' && hide())
    term.addEventListener('focus', () => show(term))
    term.addEventListener('blur', hide)
    term.addEventListener('click', () => show(term))
  }
  document.addEventListener('click', e => e.target.closest('.term') || hide())
  document.addEventListener('keydown', e => e.key === 'Escape' && hide())
  addEventListener('resize', hide)
}

// Annotated pictures: draw a curved arrow from each note to its target, and braces.
{
  const draw = figure => {
    const w = figure.clientWidth, h = figure.clientHeight
    if (!w || !h) return
    let d = ''
    const f = n => n.toFixed(1)
    for (const note of figure.querySelectorAll('.note')) {
      if (note.dataset.to) {
        const [tx, ty] = note.dataset.to.split(',').map((v, i) => v / 100 * (i ? h : w))
        const cx = parseFloat(note.style.left) / 100 * w, cy = parseFloat(note.style.top) / 100 * h
        const dx = tx - cx, dy = ty - cy
        // Bow upwards whichever way the arrow points.
        const bend = dx >= 0 ? .22 : -.22
        const mx = cx + dx / 2 + dy * bend, my = cy + dy / 2 - dx * bend
        // Leave the note from its edge, heading for the bend.
        const ax = mx - cx, ay = my - cy
        const k = Math.min((note.offsetWidth / 2 + 8) / Math.abs(ax || 1e-6), (note.offsetHeight / 2 + 6) / Math.abs(ay || 1e-6), .9)
        const turn = Math.atan2(ty - my, tx - mx)
        const head = side => `${f(tx - 11 * Math.cos(turn + side))} ${f(ty - 11 * Math.sin(turn + side))}`
        d += `M${f(cx + ax * k)} ${f(cy + ay * k)}Q${f(mx)} ${f(my)} ${f(tx)} ${f(ty)}M${head(.5)}L${f(tx)} ${f(ty)}L${head(-.5)}`
      }
      if (note.dataset.brace) {
        const [a, b, c] = note.dataset.brace.split(',').map(Number)
        const x1 = a / 100 * w, x2 = b / 100 * w, y = c / 100 * h, m = (x1 + x2) / 2
        d += `M${f(x1)} ${f(y - 7)}q1 7 9 7L${f(m - 8)} ${f(y)}q7 0 8 8q1 -8 8 -8L${f(x2 - 9)} ${f(y)}q8 0 9 -7`
      }
    }
    let svg = figure.querySelector('svg')
    if (!svg) {
      svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('aria-hidden', 'true')
      svg.append(document.createElementNS('http://www.w3.org/2000/svg', 'path'))
      figure.append(svg)
    }
    svg.firstChild.setAttribute('d', d)
  }
  const watch = new ResizeObserver(entries => entries.forEach(e => draw(e.target)))
  const figures = document.querySelectorAll('.annotated')
  figures.forEach(f => watch.observe(f))
  document.fonts?.ready.then(() => figures.forEach(draw))
}

// Light and dark: follows the device until the button is used, then remembers.
for (const button of document.querySelectorAll('.theme')) {
  button.addEventListener('click', () => {
    const root = document.documentElement
    const now = root.dataset.mode || (getComputedStyle(root).colorScheme.replace('light dark', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))
    root.dataset.mode = now === 'dark' ? 'light' : 'dark'
    try { localStorage.setItem('theme', root.dataset.mode) } catch {}
  })
}

// Email: ask work or personal first. Without this script the link is a plain mailto.
for (const link of document.querySelectorAll('[data-dialog]')) {
  const dialog = document.getElementById(link.dataset.dialog)
  link.addEventListener('click', e => { e.preventDefault(); dialog.showModal() })
  dialog.addEventListener('click', e => {
    const box = dialog.getBoundingClientRect()
    const outside = e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom
    if (e.target === dialog && outside) dialog.close()
  })
}

// Photos side by side: draw a line from the caption up to what it names.
{
  const draw = cell => {
    const w = cell.clientWidth, h = cell.clientHeight, img = cell.querySelector('img'), words = cell.querySelector('.hand')
    if (!w || !img.clientHeight) return
    const [tx, ty] = cell.dataset.point.split(',').map((v, i) => v / 100 * (i ? img.clientHeight : w))
    const x = w / 2 + 34, y = words.offsetTop + 6, mx = tx + 4, my = y - (y - ty) * .25, a = Math.atan2(ty - my, tx - mx)
    const head = s => `${tx - 10 * Math.cos(a + s)} ${ty - 10 * Math.sin(a + s)}`
    let svg = cell.querySelector('svg')
    if (!svg) {
      svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('aria-hidden', 'true')
      svg.append(document.createElementNS('http://www.w3.org/2000/svg', 'path'))
      cell.append(svg)
    }
    svg.firstChild.setAttribute('d', `M${x} ${y}Q${mx} ${my} ${tx} ${ty}M${head(.5)}L${tx} ${ty}L${head(-.5)}`)
  }
  const watch = new ResizeObserver(entries => entries.forEach(e => draw(e.target)))
  document.querySelectorAll('.photos [data-point]').forEach(c => watch.observe(c))
}

// The watch keeps Indian time and beats six times a second, like the real one.
for (const watch of document.querySelectorAll('.watch')) {
  const part = name => watch.querySelector(`.${name} img`)
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const tick = () => {
    const ist = new Date(Date.now() + 5.5 * 36e5)
    const s = ist.getUTCSeconds() + Math.floor(ist.getUTCMilliseconds() / 1000 * 6) / 6
    const m = ist.getUTCMinutes() + s / 60
    part('second').style.transform = `rotate(${s * 6}deg)`
    part('minute').style.transform = `rotate(${m * 6}deg)`
    part('hour').style.transform = `rotate(${(ist.getUTCHours() % 12 + m / 60) * 30}deg)`
    watch.querySelector('.date').textContent = ist.getUTCDate()
  }
  let timer
  tick()
  new IntersectionObserver(([e]) => {
    clearInterval(timer)
    if (e.isIntersecting) { tick(); timer = setInterval(tick, still ? 1000 : 1000 / 6) }
  }).observe(watch)
  document.addEventListener('click', e => watch.classList.toggle('near', watch.contains(e.target) && !watch.classList.contains('near')))
}
