import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdir, readFile, stat, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname, resolve, sep } from "node:path"
import test from "node:test"
import { promisify } from "node:util"
import { createTestDirectory, linkQuartzWorkspace } from "../../test/helpers/temp"

const run = promisify(execFile)

// Opt-in: builds the actual Quartz bundle and emitter from public synthetic Markdown only.
// SEARCH_UI_BROWSER=1 bun run test quartz/components/scripts/search.browser.test.ts
test(
  "search UI: production bundle, Worker and emitted public fixtures",
  { skip: process.env.SEARCH_UI_BROWSER !== "1", timeout: 420_000 },
  async (t) => {
    const cache = await createTestDirectory(t, "pg-ui-")
    await linkQuartzWorkspace(cache)
    const content = resolve(cache, "content")
    const output = resolve(cache, "public")
    await mkdir(content, { recursive: true })
    await writeFile(
      `${content}/index.md`,
      "---\ntitle: Search fixture\n---\nPublic search verification.\n",
    )
    await writeFile(
      `${content}/large.md`,
      `---\ntitle: Large reference\ntags: [reference]\n---\n# Opening\n\n${"Public explanatory text. ".repeat(8500)}\n\n## Tail Landing\n\nTailword9111 中文尾部 C++ [ bracket.\n\n\`\`\`text\n${"code filler\n".repeat(1000)}giantCodeTail9111\n\`\`\`\n`,
    )
    await writeFile(
      `${content}/english.md`,
      "---\ntitle: English reference\ntags: [reference]\n---\nEnglish searchable material.\n\n## Another Landing\n\nTailword9111 second result.\n",
    )
    await writeFile(
      `${content}/package-guide.md`,
      "---\ntitle: opencode+omo-slim\n---\n" +
        "Package installation background.\n\n".repeat(80) +
        "InstallProbe9111\n\n```text\n/tools/oh-my-opencode-slim@latest\n```\n\n" +
        "Additional usage notes.\n\n".repeat(35),
    )
    await writeFile(
      `${content}/body-only.md`,
      "---\ntitle: A short description\n---\nA slim volume.\n",
    )
    await writeFile(
      `${content}/short-lines.md`,
      `---\ntitle: Short code lines\n---\n\n\`\`\`text\n${"abc\n".repeat(520)}pkg-TailVisibleX@latest\n\`\`\`\n`,
    )
    await writeFile(
      `${content}/literal.md`,
      `---\ntitle: ${JSON.stringify('<img src=x onerror="window.searchInjected=1"> Literal')}\ntags: [${JSON.stringify('<svg onload="window.searchInjected=1">')}]\n---\nLiteral C++ [ punctuation. Escaped &lt;script&gt;window.searchInjected=1&lt;/script&gt; text.\n`,
    )
    const rawAnchors = [
      { id: "A%20B", query: "PercentAnchorNeedle" },
      { id: "#lead", query: "HashAnchorNeedle" },
      { id: "中文标题", query: "ChineseAnchorNeedle" },
      { id: "section:part", query: "ColonAnchorNeedle" },
    ]
    await writeFile(
      `${content}/anchors.md`,
      `---\ntitle: Raw anchor fixtures\n---\n${rawAnchors
        .map(
          ({ id, query }) =>
            `<div style="height:1200px"></div>\n\n<h2 id="${id}">${query}</h2>\n\nPublic heading target.\n`,
        )
        .join("\n")}\n<div style="height:1200px"></div>\n`,
    )
    await mkdir(`${content}/notes/索引/章节`, { recursive: true })
    await mkdir(`${content}/posts`)
    for (const slug of ["notes/索引/章节/entry", "posts/entry", "standalone"]) {
      await writeFile(
        `${content}/${slug}.md`,
        `---\ntitle: 同名文章\ndate: 2025-01-02\n---\n${"前文".repeat(100)} İ PathProbe9111\n`,
      )
    }
    const repeated = "TwinNeedle9111"
    // Both matches fit in one preview, but wrap many lines apart in the same paragraph.
    await writeFile(
      `${content}/notes/positions.md`,
      `---\ntitle: Reading positions\n---\n# Reading positions\n\nStartEdge9111\n\n` +
        "Introductory paragraph.\n\n".repeat(35) +
        `${"正文开头".repeat(65)} ${repeated} ${"同段间隔".repeat(90)} ${repeated}\n\n` +
        `\`\`\`text\n${"sample line\n".repeat(240)}DeepCode9111\n${"more code\n".repeat(80)}\`\`\`\n\n` +
        "EndEdge9111\n",
    )
    await run(
      "bun",
      ["run", "build", "-d", content, "-o", output, "--include-gitignored", "--concurrency=1"],
      {
        timeout: 180_000,
        maxBuffer: 8_000_000,
        cwd: cache,
        env: {
          ...process.env,
          TMPDIR: cache,
          NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --preserve-symlinks --preserve-symlinks-main`,
        },
      },
    )
    const largePageBytes = (await stat(`${output}/large.html`)).size
    assert.ok(largePageBytes > 160_000)

    let failManifest = false
    let delaySearch = false
    const requests: Array<{ path: string; destination: string | undefined }> = []
    const server = createServer(async (req, res) => {
      const path = decodeURIComponent(new URL(req.url!, "http://fixture").pathname)
      requests.push({ path, destination: req.headers["sec-fetch-dest"] })
      if (path === "/static/search/manifest.json" && failManifest) {
        res.writeHead(503).end("temporary test outage")
        return
      }
      if (delaySearch && path.startsWith("/static/search/")) {
        await new Promise((done) => setTimeout(done, 650))
      }
      let file = resolve(output, `.${path === "/" ? "/index.html" : path}`)
      if (file !== output && !file.startsWith(output + sep)) {
        res.writeHead(403).end()
        return
      }
      try {
        if (!extname(file)) file += ".html"
        let body = await readFile(file)
        if (path === "/short-lines" && req.headers["sec-fetch-dest"] === "document") {
          const script = `<script>
            window.requestIdleCallback = function lowIdleBudget(callback) {
              return setTimeout(() => callback({didTimeout: false, timeRemaining: () => 1}), 0)
            }
            window.cancelIdleCallback = id => clearTimeout(id)
          </script>`
          body = Buffer.from(body.toString().replace(/<head\b[^>]*>/i, `$&${script}`))
        }
        const type = {
          ".html": "text/html",
          ".js": "text/javascript",
          ".css": "text/css",
          ".json": "application/json",
        }[extname(file)]
        res.setHeader("content-type", type ?? "application/octet-stream")
        res.setHeader("content-length", body.length)
        res.end(body)
      } catch {
        res.writeHead(404).end()
      }
    })
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
    const address = server.address()
    assert.ok(address && typeof address !== "string")
    const origin = `http://127.0.0.1:${address.port}`
    const session = `search-ui-${process.pid}`
    const browser = async (...args: string[]) => {
      const options = {
        timeout: 40_000,
        maxBuffer: 4_000_000,
        env: { ...process.env, TMPDIR: cache, AGENT_BROWSER_RESTORE_SAVE: "never" },
      }
      let result
      try {
        result = await run(
          "agent-browser",
          ["--session", session, "--headed", "false", ...args],
          options,
        )
      } catch (error) {
        const state = await run(
          "agent-browser",
          [
            "--session",
            session,
            "eval",
            `JSON.stringify({
              url: location.href,
              visibilityState: document.visibilityState,
              scrollY,
              innerHeight,
              hasHighlight: CSS.highlights?.has('quartz-hit'),
              code: [...document.querySelectorAll('article pre')].map(pre => {
                const {top, height} = pre.getBoundingClientRect()
                const lines = [...pre.querySelectorAll('[data-komei-chunk-body] [data-line]')]
                return {
                  top, height,
                  chunks: pre.dataset.komeiCodeChunkCount,
                  hydratedChunks: pre.dataset.komeiHydratedChunks,
                  hydratedLines: lines.length,
                  deepLineTop: lines.find(line => line.textContent === 'DeepCode9111')?.getBoundingClientRect().top,
                }
              }),
              ui: document.querySelector('.search-container')?.outerHTML,
            })`,
          ],
          options,
        ).catch(() => undefined)
        console.error(state?.stdout)
        throw error
      }
      return result.stdout
    }
    const evaluate = (code: string) => browser("eval", `(() => { ${code} })()`)
    const wait = (code: string) => browser("wait", "--fn", code)
    const check = (code: string, message: string) =>
      evaluate(`if (!(${code})) throw Error(${JSON.stringify(message)}); return true`)
    const open = async () => {
      await browser("open", origin + "/")
      await wait(
        "typeof window.spaNavigate === 'function' && document.querySelector('.results-container')",
      )
      await browser("set", "viewport", "1440", "1000")
      await browser("press", "Control+k")
    }
    const fill = (value: string) => browser("fill", ".search-container.active .search-bar", value)
    const settled = () =>
      wait(
        "document.querySelector('.search-container.active .search-layout')?.getAttribute('aria-busy') === 'false' && document.querySelector('.search-container.active a.result-card')",
      )
    const primary = async (query: string) => {
      await fill(query)
      await settled()
      const [href]: string[] = JSON.parse(
        await evaluate("return [document.querySelector('a.result-card').href]"),
      )
      assert.ok(href.startsWith(origin + "/notes/positions#qs:"), href)
      return href
    }
    // Measure the rendered word, not the heading, paragraph, code block or a marker added by search.
    const landed = (word: string, href: string, occurrence = 0, edge?: "start" | "end") =>
      wait(`(() => {
        const article = document.querySelector('article.popover-hint')
        if (!article || location.href !== ${JSON.stringify(href)} ||
            document.querySelector('.search-container.active, .komei-page-is-entering')) return false
        const header = document.querySelector('.page header')
        const inset = header && ['sticky', 'fixed'].includes(getComputedStyle(header).position)
          ? Math.max(0, header.getBoundingClientRect().bottom) : 0
        const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT)
        const word = ${JSON.stringify(word)}
        let skip = ${occurrence}
        for (let node; node = walker.nextNode();) {
          let at = -1
          while ((at = node.data.indexOf(word, at + 1)) !== -1) {
            if (skip-- > 0) continue
            const range = document.createRange()
            range.setStart(node, at)
            range.setEnd(node, at + word.length)
            const rect = range.getBoundingClientRect()
            if (!rect.height || rect.top < inset || rect.bottom > innerHeight) return false
            const ratio = (rect.top + rect.height / 2 - inset) / (innerHeight - inset)
            const edge = ${JSON.stringify(edge)}
            if (edge === 'start') return scrollY <= 2 && ratio <= 0.35
            if (edge === 'end') return document.scrollingElement.scrollHeight - innerHeight - scrollY <= 2 && ratio >= 0.35
            return ratio >= 0.30 && ratio <= 0.40
          }
        }
        return false
      })()`)
    const empty = () =>
      check(
        "!document.querySelector('.results-container')?.textContent.trim() && !document.querySelector('.preview-container')?.textContent.trim()",
        "stale results/preview must remain empty",
      )
    const tabTo = async (selector: string, backwards = false) => {
      await browser("press", backwards ? "Shift+Tab" : "Tab")
      await check(
        `document.activeElement.matches(${JSON.stringify(selector)})`,
        `focus should be on ${selector}`,
      )
    }
    try {
      await t.test(
        "large pages preview without HTML fetch, literal and multilingual queries, safe text",
        async () => {
          requests.length = 0
          await open()
          assert.equal(requests.filter((r) => r.path.startsWith("/static/search/")).length, 0)
          await tabTo(".search-close")
          await tabTo(".search-bar")
          await tabTo(".search-close", true)
          await tabTo(".search-bar", true)
          const beforeSearch = requests.length
          await fill("Tailword9111")
          await settled()
          await check(
            "document.querySelector('.preview-container').textContent.includes('Tailword9111')",
            "large-page tail has preview",
          )
          await check(
            "[...document.querySelectorAll('a.result-card')].some(a => a.pathname === '/large' && a.hash.startsWith('#qs:'))",
            "body hit below Tail Landing has a precise link, not the preceding heading",
          )
          await browser("hover", "a.result-card:last-child")
          await check(
            "document.querySelector('a.result-card:last-child').classList.contains('focus')",
            "hover selects preview",
          )
          await browser("press", "ArrowDown")
          await check(
            "document.activeElement === document.querySelector('a.result-card')",
            "first ArrowDown focuses first result",
          )
          await browser("press", "ArrowDown")
          await check(
            "document.activeElement === document.querySelector('a.result-card:last-child') && document.activeElement.classList.contains('focus') && document.querySelector('.preview-inner h2').textContent === document.activeElement.querySelector('h3').textContent",
            "arrow focus and preview stay in sync",
          )
          for (const query of ["中文尾部", "English", "C++", "[", "giantCodeTail9111"]) {
            await fill(query)
            await settled()
            await check(
              "document.querySelector('.preview-container .preview-inner')?.textContent.length > 0",
              "query has text preview",
            )
            await check(
              `[...document.querySelectorAll('.preview-inner .highlight')].some(el => el.textContent.toLowerCase() === ${JSON.stringify(query.toLowerCase())})`,
              "literal query highlighted safely",
            )
          }
          await fill("Literal")
          await settled()
          await check(
            "!window.searchInjected && !document.querySelector('.search-layout img, .search-layout svg, .search-layout script') && document.querySelector('.card-title').textContent.includes('<img')",
            "untrusted title remains literal text",
          )
          await fill("#reference")
          await settled()
          await check(
            "document.querySelector('.result-card .tags')?.textContent.includes('#reference')",
            "tag chips retained",
          )
          await fill("#<svg")
          await settled()
          await check(
            "!window.searchInjected && !document.querySelector('.search-layout svg') && document.querySelector('.result-card .tags')?.textContent.includes('<svg')",
            "untrusted tag remains literal text",
          )
          await fill("#reference Tailword9111")
          await settled()
          await check(
            "document.querySelector('.preview-container .highlight')?.textContent.toLowerCase() === 'tailword9111'",
            "tag query highlights content",
          )
          await evaluate(`document.addEventListener('click', event => {
            if (event.ctrlKey && event.target.closest('a.result-card')) event.preventDefault()
          }, {capture:true,once:true});
          document.querySelector('a.result-card').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,ctrlKey:true}));return true`)
          await check(
            "!!document.querySelector('.search-container.active')",
            "modifier click keeps search open",
          )
          assert.deepEqual(
            requests
              .slice(beforeSearch)
              .filter(
                (r) =>
                  r.destination === "empty" &&
                  !r.path.startsWith("/static/search/") &&
                  !r.path.startsWith("/static/contentIndex"),
              ),
            [],
          )
          assert.equal(
            requests.slice(beforeSearch).filter((r) => r.destination === "document").length,
            0,
          )
          await browser("set", "viewport", "390", "844")
          await check(
            "getComputedStyle(document.querySelector('.preview-container')).display === 'none' && document.querySelector('.search-space').getBoundingClientRect().width <= innerWidth",
            "existing mobile layout preserved",
          )
          await evaluate(
            "document.querySelector('.search-bar').dispatchEvent(new CompositionEvent('compositionstart')); return true",
          )
          await fill("中文尾部")
          await empty()
          await evaluate(
            "document.querySelector('.search-bar').dispatchEvent(new CompositionEvent('compositionend')); return true",
          )
          await settled()
          await browser("press", "Escape")
          await browser("press", "Control+Shift+k")
          await check(
            "document.querySelector('.search-container.active .search-bar').value === '#'",
            "tag shortcut retained",
          )
          await wait(
            "document.querySelector('.search-container.active .search-layout')?.getAttribute('aria-busy') === 'false'",
          )
          await check(
            "!document.querySelector('.search-container.active .results-container').textContent.includes('没有找到')",
            "a bare # starts a tag search without reporting a failed lookup",
          )
        },
      )
      await t.test(
        "a merged article title keeps both the heading link and exact preview hit",
        async () => {
          await open()
          await fill("Reading positions")
          await settled()
          await check(
            `document.querySelector('a.result-card').hash === '#reading-positions' &&
            document.querySelector('.preview-inner a.highlight').hash.startsWith('#qs:')`,
            "original permalink and per-word range",
          )
          await browser("click", ".preview-inner a.highlight")
          await wait(`(() => {
          const title = document.querySelector('h1.article-title#reading-positions[data-qs]')
          const [range] = CSS.highlights.get('quartz-hit') ?? []
          return title && document.querySelectorAll('#reading-positions').length === 1 &&
            !document.querySelector('article > h1') && range?.toString() === 'Reading positions' &&
            title.contains(range.startContainer)
        })()`)
        },
      )
      await t.test("mobile empty state, folder labels and visible primary excerpts", async () => {
        await open()
        await browser("set", "viewport", "390", "844")
        await fill("UnmatchedQuery9111")
        await wait("document.querySelector('.no-match')?.textContent.includes('没有找到')")
        await tabTo(".search-close")
        await tabTo(".search-bar")
        await fill("PathProbe9111")
        await settled()
        await check(
          `(() => {
            const cards = [...document.querySelectorAll('a.result-card')]
            const path = slug => cards.find(card => decodeURIComponent(card.pathname) === slug)?.querySelector('.card-path')?.textContent
            return cards.length === 3 && path('/notes/索引/章节/entry') === '索引 / 章节' &&
              path('/posts/entry') === '随笔' && path('/standalone') === undefined &&
              cards.every(card => {
                const excerpt = card.querySelector('.card-description')
                const hit = excerpt.querySelector('.highlight')
                return hit?.textContent === 'PathProbe9111' && hit.getBoundingClientRect().height > 0 &&
                  hit.getBoundingClientRect().bottom <= excerpt.getBoundingClientRect().bottom + 1 &&
                  excerpt.clientHeight <= 4 * parseFloat(getComputedStyle(excerpt).lineHeight) + 1
              })
          })()`,
          "show the containing folder without invented root labels or clipped primary hits",
        )
        await browser("click", ".search-close")
        await check(
          "!document.documentElement.hasAttribute('data-search-open') && !document.querySelector('dialog[open]') && document.activeElement.matches('.search-button')",
          "explicit close unlocks the page and restores the trigger",
        )
      })
      await t.test(
        "raw heading IDs round-trip once through extractor, Worker and UI navigation",
        async () => {
          for (const { id, query } of rawAnchors) {
            await open()
            await fill(query)
            await settled()
            await check(
              `new URL(document.querySelector('a.result-card').href).hash === ${JSON.stringify("#" + encodeURIComponent(id))} && decodeURIComponent(new URL(document.querySelector('a.result-card').href).hash.slice(1)) === ${JSON.stringify(id)}`,
              `raw heading ID preserved in result URL: ${id}`,
            )
            await browser("click", "a.result-card")
            await wait(
              `document.body.dataset.slug === 'anchors' && decodeURIComponent(location.hash.slice(1)) === ${JSON.stringify(id)} && !!document.getElementById(${JSON.stringify(id)})`,
            )
            await landed(query, origin + "/anchors#" + encodeURIComponent(id))
            console.log(
              "Raw anchor landed:",
              id,
              await evaluate(
                `return {hash:location.hash,decoded:decodeURIComponent(location.hash.slice(1)),id:document.getElementById(${JSON.stringify(id)}).id,top:document.getElementById(${JSON.stringify(id)}).getBoundingClientRect().top}`,
              ),
            )
          }
        },
      )
      await t.test(
        "slim ranks a compound title first and links to just the word in code",
        async () => {
          await open()
          for (const query of ["omo InstallProbe9111", "SLIM", "slim"]) {
            await fill(query)
            await settled().catch((cause) => {
              throw new Error(`Expected results for ${query}`, { cause })
            })
            await check(
              `document.querySelector('a.result-card').pathname === '/package-guide' &&
              document.querySelector('.card-title').textContent === 'opencode+omo-slim'`,
              `${query}: the compound title should rank first`,
            )
            if (query === "omo InstallProbe9111") {
              await check(
                `document.querySelector('.card-title .highlight')?.textContent === 'omo' &&
                document.querySelector('.preview-inner a.highlight')?.textContent === 'InstallProbe9111'`,
                "combine a title-only term with a body-only term beyond the opening preview",
              )
            } else {
              await check(
                `document.querySelector('.card-title .highlight')?.textContent === 'slim' &&
                [...document.querySelectorAll('a.result-card')].some(a => a.pathname === '/body-only')`,
                `${query}: highlight the title substring and retain the standalone body match`,
              )
            }
          }
          const [href]: string[] = JSON.parse(
            await evaluate(`const link = document.querySelector('.preview-inner a.highlight')
            if (link?.textContent !== 'slim' || !link.parentElement.textContent.includes('/tools/oh-my-opencode-slim@latest'))
              throw Error('Expected a clickable slim inside the package path')
            return [link.href]`),
          )
          assert.ok(href.startsWith(origin + "/package-guide#qs:"), href)
          await browser("click", ".preview-inner a.highlight")
          await wait(`(() => {
          const [range] = CSS.highlights.get('quartz-hit') ?? []
          return range?.toString() === 'slim' && range.startContainer.parentElement.closest('article pre code')
        })()`).catch((cause) => {
            throw new Error("Expected only slim to be highlighted in the package code", { cause })
          })
          await landed("slim", href)
        },
      )
      await t.test("desktop Tab order and recovery from an oversized paste", async () => {
        await open()
        await fill("slim")
        await settled()
        await check(
          "document.activeElement.matches('.search-bar') && document.querySelectorAll('a.result-card').length === 2",
          "start the two-result focus cycle at the search input",
        )
        const secondCard = "a.result-card:nth-child(2).focus"
        const stops = [
          "a.result-card:first-child.focus",
          ".preview-inner h2 a[href$='/package-guide']",
          ".preview-inner a.highlight[href*='/package-guide#qs:']",
          secondCard,
          ".preview-inner h2 a[href$='/body-only']",
          ".preview-inner a.highlight[href*='/body-only#qs:']",
          ".search-close",
          ".search-bar",
        ]
        for (const stop of stops) {
          await tabTo(stop)
          if (stop === secondCard) {
            await check(
              `document.querySelector('.preview-inner h2').textContent === document.activeElement.querySelector('h3').textContent &&
                document.querySelector('.preview-inner a.highlight')?.href === document.activeElement.href`,
              "the second card must update both preview title and hit before leaving the card",
            )
          }
        }
        for (const stop of stops.slice(0, -1).reverse()) await tabTo(stop, true)
        await tabTo(".search-bar", true)

        await evaluate(`const input = document.querySelector('.search-container.active .search-bar')
          input.value = 'slim, '.repeat(10000)
          input.dispatchEvent(new Event('input', {bubbles: true}))
          return true`)
        await wait(
          "document.querySelector('.search-container.active .results-container')?.textContent.includes('请缩短关键词')",
        )
        await check(
          "!document.querySelector('.results-container :is(button, [role=button], a.result-card)')",
          "an oversized paste must clear previous results without offering a retry",
        )
        await fill("slim")
        await settled()
        await check(
          `document.querySelector('a.result-card').pathname === '/package-guide' &&
            !document.querySelector('.results-container').textContent.includes('请缩短关键词')`,
          "shortening the pasted query must restore normal search results",
        )
      })
      await t.test("desktop preview reveals a deep code hit without outer scroll", async () => {
        await open()
        const pageY = Number(await evaluate("return window.scrollY"))
        await fill("TailVisibleX")
        await settled()
        await check(
          `(() => {
            const preview = document.querySelector('.preview-container')
            const link = preview.querySelector('a.highlight')
            if (link?.textContent !== 'TailVisibleX' || !link.hash.startsWith('#qs:') ||
                link.href !== document.querySelector('a.result-card.focus')?.href) return false
            const rect = link.getBoundingClientRect()
            const box = preview.getBoundingClientRect()
            return rect.height > 0 && rect.width > 0 && rect.top >= Math.max(0, box.top) &&
              rect.bottom <= Math.min(innerHeight, box.bottom) && rect.left >= Math.max(0, box.left) &&
              rect.right <= Math.min(innerWidth, box.right)
          })()`,
          "the initial preview must show the full TailVisibleX link without any interaction",
        )
        await check(
          `window.scrollY === ${pageY} && [...document.querySelectorAll('.search-container.active, .search-space, .search-layout, .results-container')].every(el => el.scrollTop === 0)`,
          "revealing the primary hit must scroll only the preview",
        )
      })
      await t.test("preview links distinguish repeated words in one paragraph", async () => {
        await open()
        const first = await primary(repeated)
        const links: string[] = JSON.parse(
          await evaluate(
            "return [...document.querySelectorAll('.preview-inner a.highlight')].map(a => a.href)",
          ),
        )
        assert.equal(links.length, 2)
        assert.equal(links[0], first)
        const second = links[1]
        assert.ok(second.startsWith(origin + "/notes/positions#qs:"))
        assert.notEqual(second, first)
        await check(
          "document.querySelector('.preview-inner h2 a, .preview-inner a:has(h2)')?.href === location.origin + '/notes/positions'",
          "preview title links to the original article",
        )
        await evaluate(`let native = false
          window.addEventListener('click', event => {
            native = !event.defaultPrevented
            event.preventDefault()
          }, {once:true})
          document.querySelector('.preview-inner a.highlight').dispatchEvent(
            new MouseEvent('click', {bubbles:true, cancelable:true, ctrlKey:true}))
          if (!native || !document.querySelector('.search-container.active')) throw Error('modified preview click intercepted')
          return true`)
        await browser("click", ".preview-inner a.highlight:last-of-type")
        await landed(repeated, second, 1)
        await browser("press", "Control+k")
        await primary(repeated)
        await browser("click", ".preview-inner a.highlight:first-of-type")
        await landed(repeated, first)

        await browser("press", "Control+k")
        await primary(repeated)
        await browser("press", "ArrowDown")
        const focused = `document.activeElement.matches('.preview-inner a.highlight') && document.activeElement.href === ${JSON.stringify(second)}`
        for (let i = 0; i < 3; i++) {
          await browser("press", "Tab")
          if (JSON.parse(await evaluate(`return ${focused}`))) break
        }
        await check(focused, "Tab reaches the second preview hit")
        await browser("press", "Enter")
        await landed(repeated, second, 1)

        await browser("open", origin + "/")
        await browser("open", second)
        await landed(repeated, second, 1)
      })
      await t.test("mobile card and Enter use the primary word and deep code line", async () => {
        await open()
        await browser("set", "viewport", "390", "844")
        const first = await primary(repeated)
        await browser("click", "a.result-card")
        await landed(repeated, first)
        await wait(
          "document.querySelector('.reading-tools__entry:not(:disabled)')?.checkVisibility()",
        )
        await browser("click", ".reading-tools__entry")
        await wait("document.querySelector('html[data-reader-drawer-open] .reading-drawer[open]')")
        await browser("press", "Control+k")
        await check(
          `document.querySelectorAll('dialog[open]').length === 1 &&
            document.querySelector('html[data-search-open] .search-container:modal') &&
            !document.documentElement.hasAttribute('data-reader-drawer-open') &&
            !document.querySelector('.reading-drawer[open]') && document.activeElement.matches('.search-bar')`,
          "Ctrl+K hands exclusive focus from the reading drawer to search",
        )
        await browser("press", "Escape")
        await check(
          `!document.querySelector('dialog[open]') && !document.documentElement.hasAttribute('data-search-open') &&
            document.body.style.position !== 'fixed' && getComputedStyle(document.documentElement).overflowY !== 'hidden'`,
          "closing search releases both scroll locks",
        )
        await browser("set", "viewport", "1440", "1000")
        await browser("press", "Control+k")
        const code = await primary("DeepCode9111")
        const highlightedCode = (selector: string) =>
          wait(`(() => {
            const [range] = CSS.highlights.get('quartz-hit') ?? []
            if (range?.toString() !== 'DeepCode9111' ||
                !range.startContainer.parentElement.closest(${JSON.stringify(selector)})) return false
            const rect = range.getBoundingClientRect()
            const ratio = (rect.top + rect.height / 2) / innerHeight
            return rect.height > 0 && ratio >= 0.30 && ratio <= 0.40
          })()`)
        await browser("press", "Enter")
        await highlightedCode("pre code")
        await landed("DeepCode9111", code)

        // Require a fresh jump into the hydrated line, not a leftover cue or scroll position.
        await wait(`!CSS.highlights.has('quartz-hit') &&
          [...document.querySelectorAll('[data-komei-chunk-body] [data-line]')].some(line => line.textContent === 'DeepCode9111')`)
        await evaluate("window.scrollBy(0, 240); return true")
        await browser("press", "Control+k")
        assert.equal(await primary("DeepCode9111"), code)
        await browser("press", "Enter")
        await highlightedCode("[data-komei-chunk-body] [data-line]")
        await wait("!CSS.highlights.has('quartz-hit')")
      })
      await t.test("SPA search after resize hydrates code on a low idle budget", async () => {
        await browser("open", origin + "/short-lines")
        await wait(`typeof window.spaNavigate === 'function' && document.querySelector('.results-container') &&
          document.querySelector('article pre[data-komei-code-lazy][data-komei-hydrated-chunks]')`)
        await check(
          "window.requestIdleCallback.name === 'lowIdleBudget'",
          "the short-lines document must install the low idle budget before the bundle runs",
        )
        await browser("press", "Control+k")
        const href = await primary("DeepCode9111")
        try {
          await evaluate(`const card = document.querySelector('a.result-card')
            window.__searchSpaSource = document
            window.dispatchEvent(new Event('resize'))
            card.click()
            return true`)
          await wait(
            `location.href === ${JSON.stringify(href)} && document.body.dataset.slug === 'notes/positions'`,
          )
          await check(
            "window.__searchSpaSource === document",
            "the search click must use SPA navigation, not a full document reload",
          )
          await wait(`([...document.querySelectorAll('article [data-komei-chunk-body] [data-line]')]
            .some(line => line.textContent === 'DeepCode9111'))`)
          await landed("DeepCode9111", href)
        } finally {
          await evaluate("return delete window.__searchSpaSource")
        }
      })
      await t.test("hits at the document edges stop at the natural scroll limits", async () => {
        for (const edge of ["start", "end"] as const) {
          await open()
          await browser("set", "viewport", "1440", "1800")
          const word = edge === "start" ? "StartEdge9111" : "EndEdge9111"
          const href = await primary(word)
          await browser("press", "Enter")
          await landed(word, href, 0, edge)
        }
      })
      await t.test(
        "initialization failure is not no-match and supports explicit retry",
        async () => {
          failManifest = true
          await open()
          await fill("Tailword9111")
          await wait(
            "document.querySelector('.results-container [role=button]')?.textContent.includes('重试')",
          )
          await check(
            "!document.querySelector('.results-container').textContent.includes('没有找到')",
            "failure is not empty results",
          )
          await tabTo(".results-container [role=button]")
          await tabTo(".search-close")
          await tabTo(".search-bar")
          await tabTo(".search-close", true)
          await tabTo(".results-container [role=button]", true)
          failManifest = false
          await browser("press", "Enter")
          await settled()
          await check("document.activeElement.matches('.search-bar')", "retry restores input focus")
        },
      )
      await t.test(
        "late initialization cannot overwrite newer query, closed/reopened UI or SPA navigation",
        async () => {
          delaySearch = true
          await open()
          await fill("Tailword9111")
          await wait(
            "document.querySelector('.search-layout').getAttribute('aria-busy') === 'true'",
          )
          await tabTo(".search-close")
          await tabTo(".search-bar")
          await browser("wait", "180")
          await fill("English")
          await settled()
          await check(
            "[...document.querySelectorAll('.card-title')].every(e=>e.textContent.includes('English'))",
            "new query wins",
          )
          await open()
          await fill("Tailword9111")
          await browser("wait", "180")
          await browser("press", "Escape")
          await browser("press", "Control+k")
          await browser("wait", "2500")
          await empty()
          await fill("English")
          await settled()
          await open()
          await fill("Tailword9111")
          await browser("wait", "180")
          await evaluate("void spaNavigate(new URL('/english',location.href));return true")
          await wait("document.body.dataset.slug === 'english'")
          await browser("wait", "2500")
          await empty()
          await browser("press", "Control+k")
          await fill("Tailword9111")
          await settled()
          await evaluate("document.querySelector('.search-bar').focus(); return true")
          await browser("press", "Enter")
          await wait("!document.querySelector('.search-container.active')")
          await check("location.pathname !== '/'", "Enter immediately activates a result")
        },
      )
    } finally {
      await browser("close").catch(() => {})
      await new Promise<void>((done) => server.close(() => done()))
    }
  },
)
