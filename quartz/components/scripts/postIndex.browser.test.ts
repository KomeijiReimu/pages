import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { createServer } from "node:http"
import test from "node:test"
import { promisify } from "node:util"
import { build } from "esbuild"
import { createElement } from "preact"
import { renderToString } from "preact-render-to-string"
import { createTestDirectory } from "../../test/helpers/temp"
import type { FullSlug } from "../../util/path"
import type { QuartzComponentProps } from "../types"

// Real SSR and client scripts, synthetic posts only. No site build or preview needed.
// POST_INDEX_BROWSER=1 bun run test quartz/components/scripts/postIndex.browser.test.ts
test(
  "archive pages share SPA scroll history without replacing the initial SSR list",
  { skip: process.env.POST_INDEX_BROWSER !== "1", timeout: 180_000 },
  async (t) => {
    const cache = await createTestDirectory(t, "pi-")
    const ssr = await build({
      entryPoints: ["quartz/components/PostIndex.tsx"],
      bundle: true,
      write: false,
      platform: "node",
      format: "esm",
      plugins: [
        {
          name: "ssr-fixtures",
          setup(builder) {
            builder.onLoad({ filter: /\.inline\.ts$/ }, () => ({ contents: 'export default ""' }))
            builder.onResolve({ filter: /^[^./]/ }, ({ path }) => ({
              path: import.meta.resolve(path),
              external: true,
            }))
          },
        },
      ],
    })
    const { default: PostIndex } = (await import(
      `data:text/javascript;base64,${Buffer.from(ssr.outputFiles[0].text).toString("base64")}`
    )) as typeof import("../PostIndex")
    const allFiles = Array.from({ length: 23 }, (_, i) => {
      const date = new Date(2025, 5, 25 - i)
      return {
        slug: `${i % 2 ? "posts" : "notes/projects/sub"}/entry-${i}` as FullSlug,
        frontmatter: { title: `Note ${i}`, tags: ["fixture"] },
        dates: { created: date, modified: date, published: date },
      }
    })
    const render = (variant: "all" | "essays") =>
      renderToString(
        createElement(PostIndex({ variant, pageSize: 10 }), {
          allFiles,
          fileData: { slug: (variant === "all" ? "posts/all/index" : "posts/index") as FullSlug },
          cfg: { defaultDateType: "created" } as QuartzComponentProps["cfg"],
          ctx: {} as QuartzComponentProps["ctx"],
          children: [],
          tree: { type: "root" },
          externalResources: { css: [], js: [], additionalHead: [] },
        }),
      )
    const archive = render("all")
    const essays = render("essays")
    assert.equal(archive.match(/<article /g)?.length, 10)
    assert.match(archive, /__category">项目<\/span>/)
    assert.match(archive, /__category">随笔<\/span>/)
    assert.doesNotMatch(essays, /__category/)

    const client = await build({
      stdin: {
        contents: 'import "./postIndex.inline"; import "./spa.inline"',
        resolveDir: import.meta.dirname,
      },
      bundle: true,
      write: false,
      format: "iife",
      platform: "browser",
    })
    let archiveRequests = 0
    const server = createServer((req, res) => {
      const path = new URL(req.url!, "http://fixture").pathname
      if (path === "/client.js") {
        res.setHeader("content-type", "text/javascript")
        res.end(client.outputFiles[0].text)
        return
      }
      const isArchive = path === "/posts/all/"
      if (isArchive) archiveRequests++
      const isNote = path.includes("entry-")
      res.setHeader("content-type", "text/html; charset=utf-8")
      res.end(`<!doctype html><html><head><title>${path}</title>
        <style data-persist>body,h3{margin:0}article{height:148px}#intro{height:520px}#tail{height:1100px}</style>
        <script data-persist defer src="/client.js"></script></head>
        <body data-slug="${path.slice(1)}" ${isNote ? 'data-note-page="true" data-note-title-merged="true"' : ""}>
        <div id="quartz-root"><div id="intro"></div><div id="old"></div>
        ${isArchive ? archive : path === "/posts/" ? essays : "article"}<div id="tail"></div>
        <!--${isArchive || isNote ? "x".repeat(185_000) : ""}--></div>
        <script>window.firstSSR = document.querySelector('article')</script></body></html>`)
    })
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
    const address = server.address()
    assert.ok(address && typeof address !== "string")
    const origin = `http://127.0.0.1:${address.port}`
    const run = promisify(execFile)
    const browser = async (...args: string[]) => {
      const result = await run(
        "agent-browser",
        ["--session", `post-index-${process.pid}`, "--headed", "false", ...args],
        {
          timeout: 45_000,
          env: { ...process.env, TMPDIR: cache, AGENT_BROWSER_RESTORE_SAVE: "never" },
        },
      )
      return result.stdout.trim()
    }
    const wait = (condition: string) => browser("wait", "--fn", condition)
    const atPage = (page: number, y?: number) =>
      wait(
        `document.querySelector('[aria-current="page"]')?.textContent === '${page}' &&
        document.querySelector('article a')?.textContent === 'Note ${(page - 1) * 10}' &&
        ${y === undefined ? "true" : `Math.abs(scrollY - ${y}) <= 1`}`,
      )
    const turn = (label: string) =>
      browser(
        "eval",
        `Array.from(document.querySelectorAll('nav button')).find(b=>b.textContent==='${label}').click()`,
      )
    try {
      await browser("open", `${origin}/posts/all/?source=test#old`)
      await browser("set", "viewport", "760", "800")
      await atPage(1)
      assert.equal(await browser("eval", "firstSSR === document.querySelector('article')"), "true")
      await browser("eval", "dispatchEvent(new WheelEvent('wheel')); scrollTo(0,1450)")
      await turn("下一页")
      await atPage(2)
      assert.equal(await browser("get", "url"), `${origin}/posts/all/?source=test&page=2`)
      const top = Number(
        await browser(
          "eval",
          "document.querySelector('[data-komei-archive-year]').getBoundingClientRect().top",
        ),
      )
      assert.ok(top >= 70 && top <= 180, `Year heading at ${top}px`)
      assert.equal(
        await browser("get", "text", "article:first-of-type .komei-post-archive-item__category"),
        "项目",
      )
      await browser("eval", "scrollTo(0,910); document.querySelector('article a').click()")
      await wait(
        "document.body.dataset.notePage==='true' && document.body.dataset.noteTitleMerged==='true'",
      )
      await browser("eval", "scrollTo(0,460)")
      await browser("back")
      await atPage(2, 910)
      await wait(
        "!document.body.hasAttribute('data-note-page') && !document.body.hasAttribute('data-note-title-merged')",
      )
      await browser("back")
      await atPage(1, 1450)
      await browser("forward")
      await atPage(2, 910)
      assert.equal(archiveRequests, 2, "page changes should reuse the current archive")
      await browser("forward")
      await wait("document.body.dataset.notePage==='true' && scrollY===460")
      await browser("back")
      await atPage(2, 910)
      await browser("reload")
      await atPage(2, 910)
      await turn("上一页")
      await atPage(1)
      assert.equal(await browser("get", "url"), `${origin}/posts/all/?source=test`)
      await browser("open", `${origin}/posts/all/?page=2`)
      await atPage(2, 0)
      await browser("open", `${origin}/posts/all/?page=2.5`)
      await atPage(1)
      await browser("open", `${origin}/posts/all/?page=999`)
      await atPage(3)
      assert.equal(await browser("get", "count", "article"), "3")
      await browser("open", `${origin}/posts/?page=2`)
      await browser("eval", "scrollTo(0,1500)")
      await wait("document.querySelectorAll('article').length === 11")
      assert.equal(await browser("get", "count", "[data-komei-archive-year]"), "1")
    } finally {
      await browser("close")
      await new Promise<void>((done) => server.close(() => done()))
    }
  },
)
