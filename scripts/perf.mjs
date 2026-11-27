// Performance check. Measures start-up, navigations, interactions and scrolling on whatever budget the page has open,
// unthrottled and with 4x CPU throttling, prints a table, and throws when a row is far over its goal (see SLACK).
// Run it on a production build, with the demo budget open (a fresh profile gets one by itself):
//   npm run build && npx vite preview --port 5198 --strictPort
//   playwright-cli open http://localhost:5198/ --persistent && playwright-cli run-code --filename=scripts/perf.mjs
// (run-code evaluates this file as one `async page => {}` expression: no imports, no top-level statements.)
// oxlint-disable-next-line no-unused-expressions
async (page) => {
  // ms. `resp`: input to the frame that shows the response. `content`: click to the frame that shows the new screen's data.
  const TARGETS = { interaction: { 1: 50, 4: 100 }, content: 150, cold: 300, total: 400, longtask: 50 }
  const RATES = [1, 4]
  const origin = page.url().match(/^https?:\/\/[^/]+/)[0]
  const pathname = () => page.url().slice(origin.length).split(/[?#]/)[0]
  const cdp = await page.context().newCDPSession(page)

  // ---------- in-page instrumentation ----------
  await page.addInitScript(() => {
    if (window.__perf) return
    const P = (window.__perf = { calls: [], pushes: [], long: [], vts: [], events: [], pending: new Map(), frames: null })
    // every engine request, timed by its id against the worker's reply
    const post = Worker.prototype.postMessage
    const seen = new WeakSet()
    Worker.prototype.postMessage = function (msg, ...rest) {
      if (msg && typeof msg === 'object' && msg.id && msg.name) {
        P.pending.set(msg.id, { name: msg.name, t0: performance.now() })
        if (!seen.has(this)) {
          seen.add(this)
          this.addEventListener('message', ({ data }) => {
            if (data?.type === 'push') P.pushes.push({ name: data.name, t: performance.now() })
            const p = (data?.type === 'reply' || data?.type === 'error') && P.pending.get(data.id)
            if (!p) return
            P.pending.delete(data.id)
            P.calls.push({ name: p.name, t0: p.t0, end: performance.now() })
          })
        }
      }
      return post.call(this, msg, ...rest)
    }
    new PerformanceObserver((l) => l.getEntries().forEach((e) => P.long.push({ t: e.startTime, ms: e.duration }))).observe({ type: 'longtask', buffered: true })
    new PerformanceObserver((l) => l.getEntries().forEach((e) => P.events.push({ t: e.startTime, ms: e.duration }))).observe({ type: 'event', durationThreshold: 16, buffered: true })
    const start = document.startViewTransition
    if (start)
      document.startViewTransition = function (cb) {
        const vt = start.call(this, cb)
        const now = () => performance.now()
        const rec = { start: now(), dom: vt.updateCallbackDone.then(now, now), done: vt.finished.then(now, now) }
        rec.ready = vt.ready.then(now, (e) => ((rec.skipped = String(e)), now()))
        P.vts.push(rec)
        return vt
      }
    // ms from `t0` until `cond()` holds and a frame showing it has been produced
    P.until = (cond, t0, timeout = 15000) =>
      new Promise((resolve) => {
        const stop = () => (observer.disconnect(), clearInterval(poll), clearTimeout(timer))
        const check = () => {
          let ok = false
          try { ok = !!cond() } catch { /* not there yet */ }
          if (!ok) return
          stop()
          requestAnimationFrame(() => {
            const ch = new MessageChannel() // a task queued from rAF runs after that frame's style, layout and paint
            ch.port1.onmessage = () => resolve(performance.now() - t0)
            ch.port2.postMessage(0)
          })
        }
        const observer = new MutationObserver(check)
        observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
        const poll = setInterval(check, 25)
        const timer = setTimeout(() => (stop(), resolve(-1)), timeout)
        check()
      })
    // start-up: the first frame with budget rows that carry amounts
    P.started = P.until(() => !!document.querySelector('main [data-category] [data-amount]'), 0, 60000)
    P.idle = async (quiet = 200) => {
      for (let since = performance.now(); performance.now() - since < quiet; ) {
        await new Promise((r) => setTimeout(r, 40))
        if (P.pending.size) since = performance.now()
      }
    }
    // Wait for the next real input, then time `cond` from that input's timestamp.
    P.arm = () => {
      const cond = window.__perfCond
      P.calls.length = P.long.length = P.vts.length = P.events.length = 0
      P.armed = new Promise((resolve) => {
        const types = ['pointerdown', 'keydown', 'wheel']
        const on = async (e) => {
          if (!e.isTrusted) return
          types.forEach((t) => removeEventListener(t, on, true))
          const t0 = e.timeStamp
          // inside a view transition the page is not drawn until the transition is ready, however early the DOM changed
          const resp = Math.max(await P.until(cond, t0), ...(await Promise.all(P.vts.map((v) => v.ready))).map((t) => t - t0))
          const ends = await Promise.all(P.vts.map((v) => v.done))
          const total = ends.length ? Math.max(...ends) - t0 : resp
          await P.idle()
          await new Promise((r) => setTimeout(r, 120)) // event-timing and long-task entries arrive late
          const settled = P.calls.length ? Math.max(...P.calls.map((c) => c.end)) - t0 : 0
          resolve({ resp, total: Math.max(total, resp), settled, skipped: P.vts.find((v) => v.skipped)?.skipped, calls: P.calls.length, long: Math.max(0, ...P.long.filter((l) => l.t + l.ms > t0).map((l) => l.ms)), inp: Math.max(0, ...P.events.filter((x) => x.t >= t0 - 1).map((x) => x.ms)) })
        }
        types.forEach((t) => addEventListener(t, on, true))
      })
    }
    P.watchFrames = () => {
      const f = (P.frames = { gaps: [], on: true })
      P.long.length = 0
      let last = performance.now()
      const tick = (now) => {
        f.gaps.push(now - last)
        last = now
        if (f.on) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    }
  })

  const rows = []
  const fails = []
  const fmt = (n) => (n < 0 ? 'timeout' : String(Math.round(n)))
  let rate = 1
  // `over`: misses its goal. `FAIL`: more than SLACK times the goal, which is what makes the run fail. The goals are tight enough
  // that a busy machine (and every 4x row on a big budget) lands a little over; the slack keeps this useful as a tripwire.
  const SLACK = 1.5
  let over = 0
  const record = (name, cls, value, target, extra = '') => {
    const state = value >= 0 && value <= target ? 'ok' : value >= 0 && value <= target * SLACK ? 'over' : 'FAIL'
    rows.push([name, cls, `${rate}x`, fmt(value), String(target), state, extra])
    if (state === 'over') over++
    if (state === 'FAIL') fails.push(`${name} (${rate}x): ${fmt(value)}ms > ${target}ms`)
  }
  const quiet = () => page.evaluate(() => __perf.idle())

  // Bring the element into view, let that scroll settle, then click its centre. `locator.click()` scrolls and clicks in one go,
  // and the scroll event that follows closes the picker the click just opened.
  const tap = async (locator) => {
    await locator.scrollIntoViewIfNeeded()
    await page.waitForTimeout(150)
    const box = await locator.boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }

  /** Time one input: `trigger` performs it, `cond` (runs in the page) says when its response is on screen. */
  async function act(trigger, cond) {
    await quiet()
    await page.evaluate(`window.__perfCond = ${cond}; __perf.arm()`)
    await trigger()
    return page.evaluate(() => __perf.armed)
  }
  async function interaction(name, trigger, cond) {
    const r = await act(trigger, cond).catch((e) => {
      throw new Error(`${name} (${rate}x): ${e.message}`)
    })
    record(name, 'interaction', Math.max(r.resp, r.inp), TARGETS.interaction[rate], `settled ${fmt(r.settled)}, ${r.calls} calls, long ${fmt(r.long)}`)
    return r
  }

  // what "this screen's data is on screen" means, per screen
  // (the address changes before the screen does, so each of these looks for something only that screen draws)
  const content = {
    budget: () => !!document.querySelector('main [role=table][aria-label="Budget categories"] [data-category] [data-amount]'),
    accounts: () => !!document.querySelector('main [role=table][aria-label=Transactions] [data-cell]') && !document.querySelector('main [class*=skeleton]'),
    reports: () => document.querySelector('main h1')?.textContent === 'Reports' && !!document.querySelector('main article') && !document.querySelector('main [class*=skeleton]'),
    schedules: () => document.querySelectorAll('main [role=table][aria-label=Schedules] [role=row]').length > 1,
    payees: () => document.querySelectorAll('main [role=table][aria-label=Payees] [role=row]').length > 1,
    rules: () => document.querySelectorAll('main [role=table][aria-label=Rules] [role=row]').length > 1,
    tags: () => document.querySelector('main h1')?.textContent === 'Tags' && !document.querySelector('main [class*=skeleton]'),
    settings: () => document.querySelector('main h1')?.textContent === 'Settings' && !!document.querySelector('main [role=switch]'),
  }
  const primary = ['budget', 'accounts', 'reports', 'schedules']
  async function nav(to, cold) {
    let trigger = () => page.click(`nav[aria-label=Main] a[href="/${to}"]`)
    if (!primary.includes(to)) {
      await page.click('nav[aria-label=Main] button')
      const item = page.locator(`[role=menu] [role=menuitem][href="/${to}"]`)
      await item.waitFor()
      await page.waitForTimeout(250) // the menu's own entrance
      trigger = () => item.click()
    }
    const from = pathname().split('/')[1]
    const r = await act(trigger, content[to])
    record(`${from} > ${to}`, cold ? 'nav cold' : 'nav cached', r.resp, cold ? TARGETS.cold : TARGETS.content, `total ${fmt(r.total)}, settled ${fmt(r.settled)}, ${r.calls} calls, long ${fmt(r.long)}${r.skipped ? `, transition skipped: ${r.skipped}` : ''}`)
    if (!cold) record(`${from} > ${to} (with animation)`, 'nav total', r.total, TARGETS.total)
  }

  async function scroll(name, path) {
    if (pathname() !== path) await page.goto(origin + path)
    await page.waitForFunction(content[path.slice(1)])
    await quiet()
    await page.mouse.move(800, 600)
    await page.evaluate(() => __perf.watchFrames())
    for (let i = 0; i < 40; i++) {
      await page.mouse.wheel(0, i < 30 ? 300 : -450)
      await page.waitForTimeout(16)
    }
    await page.waitForTimeout(300)
    const r = await page.evaluate(() => {
      __perf.frames.on = false
      const gaps = __perf.frames.gaps.slice(2)
      return { long: Math.max(0, ...__perf.long.map((l) => l.ms)), worst: Math.max(0, ...gaps), slow: gaps.filter((g) => g > 34).length, frames: gaps.length }
    })
    record(`scroll ${name}`, 'scroll', r.long, TARGETS.longtask, `worst frame ${fmt(r.worst)}, ${r.slow}/${r.frames} frames over 34ms`)
    await page.evaluate(() => scrollTo(0, 0))
  }

  async function startup() {
    await page.goto(origin + '/budget')
    await page.waitForFunction(content.budget, null, { timeout: 60000 })
    await quiet()
    await cdp.send('Emulation.setCPUThrottlingRate', { rate })
    await page.reload()
    await page.waitForFunction(content.budget, null, { timeout: 60000 })
    const s = await page.evaluate(async () => {
      const shown = await __perf.started
      await __perf.idle()
      const end = (name) => __perf.calls.find((c) => c.name === name)?.end ?? 0
      const first = (name) => __perf.calls.find((c) => c.name === name)?.t0 ?? 0
      const [n] = performance.getEntriesByType('navigation')
      const fcp = performance.getEntriesByType('paint').find((p) => p.name === 'first-contentful-paint')?.startTime ?? 0
      const queries = __perf.calls.filter((c) => !['api-browser/init', 'load-prefs', 'load-budget', 'get-server-url'].includes(c.name))
      return { html: n.responseEnd, fcp, script: n.domContentLoadedEventEnd, initSent: first('api-browser/init'), init: end('api-browser/init'), loaded: end('load-budget'), firstQueries: Math.max(0, ...queries.filter((c) => c.end < shown).map((c) => c.end)), shown, calls: __perf.calls.length }
    })
    rows.push(['start-up: reload to budget rows', 'start', `${rate}x`, fmt(s.shown), '-', '', `html ${fmt(s.html)}, splash ${fmt(s.fcp)}, scripts run ${fmt(s.script)}, engine init ${fmt(s.initSent)}-${fmt(s.init)}, budget loaded ${fmt(s.loaded)}, queries before rows done ${fmt(s.firstQueries)}, ${s.calls} engine calls`])
  }

  // ---------- the run ----------
  await page.waitForFunction(() => !!document.querySelector('nav[aria-label=Main]') || document.body.innerText.includes('Try the demo budget'), null, { timeout: 60000 })
  const demo = page.getByRole('button', { name: 'Try the demo budget', exact: true })
  if (await demo.isVisible().catch(() => false)) {
    await demo.click()
    await page.waitForFunction(content.budget, null, { timeout: 120000 })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  const mod = 'ControlOrMeta'

  for (rate of RATES) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    await startup()

    // first visits (cold data, lazy chunk), then the same again cached
    for (const to of ['accounts', 'reports', 'schedules', 'payees', 'rules', 'tags', 'settings', 'budget']) await nav(to, to !== 'budget')
    for (const to of ['accounts', 'budget', 'reports', 'schedules', 'payees', 'rules', 'tags', 'settings', 'accounts', 'budget']) await nav(to, false)

    // budget
    const next = await act(() => page.click('button[aria-label="Next month"]'), `() => document.querySelector('main h1')?.textContent !== ${JSON.stringify(await page.textContent('main h1'))} && !!document.querySelector('main [data-category] [data-amount]')`)
    record('budget: next month', 'nav cold', next.resp, TARGETS.cold, `total ${fmt(next.total)}`)
    await page.click('button[aria-label="Previous month"]')
    await quiet()
    const cell = page.locator('main [data-category] [data-amount] button').nth(3)
    const before = (await cell.textContent()) ?? ''
    await interaction('budget: open a cell', () => tap(cell), () => document.activeElement?.matches('[data-amount] input'))
    await interaction('budget: type in a cell', () => page.keyboard.type('7'), () => document.activeElement?.value === '7')
    await page.keyboard.type('31.25')
    await interaction('budget: commit a cell', () => page.keyboard.press('Enter'), () => [...document.querySelectorAll('main [data-category] [data-amount] button')][3]?.textContent?.includes('731.25'))
    await tap(cell)
    await page.keyboard.type(before)
    await page.keyboard.press('Enter')
    await interaction('budget: open a row menu', async () => (await page.locator('main [data-category]').nth(3).hover(), tap(page.locator('main [data-category] button[aria-label^="Actions for"]').nth(3))), () => !!document.querySelector('[role=menu]'))
    await page.keyboard.press('Escape')
    await interaction('budget: open a balance popover', () => tap(page.locator('main [data-category] button[aria-label^="Balance of"]').nth(3)), () => !!document.querySelector('[role=dialog]'))
    await page.keyboard.press('Escape')
    await interaction('command bar: open', () => page.keyboard.press(`${mod}+k`), () => !!document.querySelector('[aria-label="Command bar"] input'))
    await interaction('command bar: type', () => page.keyboard.type('g'), () => document.activeElement?.value === 'g' && !!document.querySelector('[aria-label="Command bar"] [role=option]'))
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    const priv = await page.evaluate(() => document.documentElement.hasAttribute('data-privacy'))
    await interaction('privacy mode: toggle', () => page.keyboard.press(`${mod}+Shift+p`), `() => document.documentElement.hasAttribute('data-privacy') === ${!priv}`)
    await page.keyboard.press(`${mod}+Shift+p`)
    await scroll('budget', '/budget')

    // transactions
    await nav('accounts', false)
    await interaction('transactions: toggle cleared', () => tap(page.locator('main button[aria-pressed]').nth(2)), `() => document.querySelectorAll('main button[aria-pressed]')[2]?.getAttribute('aria-pressed') === ${JSON.stringify(String((await page.locator('main button[aria-pressed]').nth(2).getAttribute('aria-pressed')) !== 'true'))}`)
    await tap(page.locator('main button[aria-pressed]').nth(2))
    await interaction('transactions: select a row', () => tap(page.locator('main [role=row] label:has(input[aria-label^="Select "])').nth(3)), () => !!document.querySelector('[role=toolbar][aria-label$="selected"]'))
    await tap(page.locator('main [role=row] label:has(input[aria-label^="Select "])').nth(3))
    await interaction('transactions: open view menu', () => page.click('button[aria-label="View options"]'), () => !!document.querySelector('[role=menu]'))
    await page.keyboard.press('Escape')
    await interaction('transactions: open payee picker', () => tap(page.locator('main [data-cell$=":payee"]').nth(2)), () => !!document.querySelector('[role=listbox] [role=option]'))
    await interaction('transactions: type in payee picker', () => page.keyboard.type('m'), () => document.activeElement?.value === 'm')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await interaction('transactions: open category picker', () => tap(page.locator('main [data-cell$=":category"]').nth(2)), () => !!document.querySelector('[role=listbox] [role=option]'))
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    const note = (await page.locator('main [data-cell$=":notes"]').nth(2).textContent()) ?? ''
    await interaction('transactions: open notes cell', () => tap(page.locator('main [data-cell$=":notes"]').nth(2)), () => document.activeElement?.matches('main [role=row] input'))
    await page.keyboard.press(`${mod}+a`)
    await interaction('transactions: type in notes cell', () => page.keyboard.type('p'), () => document.activeElement?.value === 'p')
    await page.keyboard.type('erf check')
    await interaction('transactions: commit notes', () => page.keyboard.press('Enter'), () => document.querySelectorAll('main [data-cell$=":notes"]')[2]?.textContent === 'perf check')
    await page.keyboard.press('Escape')
    await quiet()
    await tap(page.locator('main [data-cell$=":notes"]').nth(2))
    await page.keyboard.press(`${mod}+a`)
    await page.keyboard.press('Backspace')
    await page.keyboard.type(note)
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    await quiet()
    await page.click('input[aria-label="Search transactions"]')
    await interaction('transactions: type in search', () => page.keyboard.type('a'), () => document.activeElement?.value === 'a')
    await page.keyboard.press('Backspace')
    await quiet()
    await scroll('transactions', '/accounts')
    await scroll('payees', '/payees')
    await scroll('rules', '/rules')
    await scroll('schedules', '/schedules')

    // theme
    await page.goto(origin + '/settings')
    await page.waitForFunction(content.settings)
    await page.click('button[aria-label="Theme"], [aria-label="Theme"] button')
    await page.waitForTimeout(250)
    const theme = await page.evaluate(() => document.documentElement.dataset.theme)
    const other = theme === 'dark' ? 'Light' : 'Dark'
    await interaction('theme: switch', () => page.getByRole('option', { name: other, exact: true }).click(), `() => document.documentElement.dataset.theme === ${JSON.stringify(other.toLowerCase())}`)
    await page.evaluate(() => localStorage.removeItem('theme'))
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  await cdp.detach()

  const head = ['what', 'class', 'cpu', 'ms', 'goal', '', 'detail']
  const widths = head.map((_, i) => Math.max(head[i].length, ...rows.map((r) => r[i].length)))
  const table = [head, ...rows].map((r) => r.map((c, i) => (i === 3 || i === 4 ? c.padStart(widths[i]) : c.padEnd(widths[i]))).join('  ').trimEnd()).join('\n')
  const summary = `${fails.length} failed, ${over} over their goal, ${rows.length - fails.length - over - RATES.length} ok`
  if (fails.length) throw new Error(`${summary}\n${table}`)
  return `${summary}\n${table}`
}
