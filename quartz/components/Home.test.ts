import assert from "node:assert/strict"
import test from "node:test"
import { runInNewContext } from "node:vm"
import { build, transform } from "esbuild"
import type { Element } from "hast"
import { h } from "preact"
import { renderToString } from "preact-render-to-string"
import { komeijireimuConfig } from "../komeijireimu.config"
import { homeExcerpt } from "../util/homeExcerpt"
import type { QuartzPluginData } from "../plugins/vfile"
import HomeHero from "./HomeHero"
import HomeGallery from "./HomeGallery"
import HomeModules from "./HomeModules"
import type { QuartzComponentProps } from "./types"

// Keep the page's actual timeline script as text, as in the Quartz component loader.
const bundle = await build({
  entryPoints: [new URL("./PostCards.tsx", import.meta.url).pathname],
  loader: { ".inline.ts": "text" },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
})
const { default: PostCards } = (await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`
)) as typeof import("./PostCards")
const Timeline = PostCards({ variant: "timeline", limit: 2 })
const props = {
  cfg: { baseUrl: "blog.invalid", locale: "zh-CN", defaultDateType: "modified" },
  fileData: { slug: "index" },
  allFiles: [],
} as unknown as QuartzComponentProps

test("Hero links lead to the actual recent section, even when empty, and the topic directory", () => {
  const hero = renderToString(h(HomeHero(), props))
  const empty = renderToString(h(Timeline, props))
  assert.match(hero, /href="#recent-updates"[^>]*>查看最近更新</)
  assert.match(hero, /href="\.\/categories\/"[^>]*>按专题阅读</)
  assert.match(hero, /--komei-hero-bg-mobile: url\(&quot;\/static\/home\/hero-mobile\.webp&quot;\)/)
  assert.match(empty, /id="recent-updates"/)
  assert.match(empty, /href="\.\/posts\/all\/"[^>]*>全部文章/)
  assert.doesNotMatch(empty, /data-step=|komei-recent-rail/)
})

test("recent cards show newest date, bounded count, topic or essay and authored descriptions", () => {
  const allFiles = ["posts/旧文", "posts/近况", "notes/运维/Linux/网络", "notes/运维/index"].map(
    (slug, index) => ({
      slug,
      dates: { modified: new Date(Date.UTC(2026, 0, index + 1)) },
      frontmatter: { title: slug.split("/").at(-1), description: `摘要 ${index}` },
      description: "not the body",
    }),
  ) as QuartzPluginData[]
  const html = renderToString(h(Timeline, { ...props, allFiles }))
  assert.match(html, /2 篇.*最近更新.*datetime="2026-01-03/)
  assert.match(html, /运维<\/span>.*摘要 2.*随笔<\/span>.*摘要 1/)
  assert.doesNotMatch(html, /旧文|not the body/)
  assert.match(html, /aria-controls="komei-recent-rail"/)
})

function element(tagName: string, ...children: (Element | string)[]): Element {
  return {
    type: "element",
    tagName,
    properties: {},
    children: children.map((node) =>
      typeof node === "string" ? { type: "text", value: node } : node,
    ),
  }
}

test("home summaries skip headings, code, commands, link-only lines and callout labels", () => {
  const post: QuartzPluginData = {
    frontmatter: { title: "笔记标题", tags: [], description: "笔记标题" },
    description: "笔记标题 github.com/example/repo npm install example",
    htmlAst: {
      type: "root",
      children: [
        element("h1", "不应复述小标题"),
        element("p", "github.com/example/repo"),
        element("p", element("a", "https://example.org")),
        element("p", "位于 ", element("code", "~/.config/file"), "。"),
        element("pre", element("code", "this is not natural prose")),
        element("p", "npm run start -- --flag"),
        {
          ...element("div", element("p", "这是一条提示")),
          properties: { className: ["callout-title"] },
        },
        element("blockquote", element("p", "这才是", element("strong", "第一句"), "。第二句。")),
      ],
    },
  }
  assert.equal(homeExcerpt(post), "这才是第一句。")
  assert.equal(post.description, "笔记标题 github.com/example/repo npm install example")
  assert.equal(homeExcerpt({ ...post, htmlAst: { type: "root", children: [] } }), undefined)
  assert.equal(
    homeExcerpt({ frontmatter: { title: "主题", tags: [], description: "主题：简短介绍。" } }),
    "简短介绍。",
  )
})

test("playlist thumbnails stay separate from full covers and gallery hints reuse the same photo", () => {
  const html = renderToString(h(HomeModules(), props))
  assert.match(html, /<ol [^>]*data-expanded="true"/)
  assert.equal(html.match(/aria-pressed="true"/g)?.length, 1)
  for (const track of komeijireimuConfig.homepage.music.tracks) {
    assert.ok(html.includes(`data-cover="${track.cover}"`))
    assert.ok(html.includes(`src="${track.thumbnail}"`))
  }
  const galleryPhotos = [
    { src: "./sample.webp", alt: "春日", width: 800, height: 600 },
  ] as QuartzComponentProps["galleryPhotos"]
  const gallery = renderToString(h(HomeGallery(), { ...props, galleryPhotos }))
  assert.equal(gallery.match(/sample\.webp/g)?.length, 1)
  assert.match(gallery, /<figure[^>]*>.*aria-label="查看大图：春日".*komei-media-cue/)
})

test("timeline responds to keyboard, buttons and native touch scrolling, then detaches on navigation", async () => {
  const { code } = await transform(Timeline.afterDOMLoaded as string, { loader: "ts" })
  const previous = Object.assign(new EventTarget(), { disabled: false })
  const next = Object.assign(new EventTarget(), { disabled: false })
  const controls = {
    hidden: true,
    querySelector: (s: string) => (s.includes("prev") ? previous : next),
  }
  const style = new Map<string, string>()
  let resize!: () => void
  let cleanup!: () => void
  let calls = 0
  const rail = Object.assign(new EventTarget(), {
    dataset: {},
    parentElement: { style: { setProperty: style.set.bind(style) }, toggleAttribute() {} },
    scrollLeft: 0,
    scrollWidth: 1200,
    clientWidth: 360,
    querySelectorAll: () => [0, 300, 600, 900].map((offsetLeft) => ({ offsetLeft })),
    scrollTo({ left, behavior }: ScrollToOptions) {
      calls++
      assert.equal(behavior, "instant")
      rail.scrollLeft = left!
      rail.dispatchEvent(new Event("scroll"))
    },
  })
  const document = Object.assign(new EventTarget(), {
    querySelector: (s: string) => (s.includes("controls") ? controls : rail),
  })
  runInNewContext(code, {
    document,
    window: {
      addCleanup: (fn: () => void) => (cleanup = fn),
      matchMedia: () => ({ matches: true }),
    },
    AbortController,
    ResizeObserver: class {
      constructor(fn: () => void) {
        resize = fn
      }
      observe() {}
      disconnect() {}
    },
  })
  document.dispatchEvent(new Event("nav"))
  document.dispatchEvent(new Event("nav"))
  assert.equal(calls, 0)
  assert.equal(previous.disabled, true)
  assert.equal(next.disabled, false)
  next.dispatchEvent(new Event("click"))
  assert.equal(calls, 1)
  assert.equal(rail.scrollLeft, 300)
  rail.dispatchEvent(Object.assign(new Event("pointerdown"), { pointerType: "touch" }))
  rail.scrollLeft = 450
  rail.dispatchEvent(new Event("scroll"))
  assert.equal(style.get("--rail-start"), "37.5%")
  assert.equal(style.get("--rail-span"), "0.3")
  const press = (key: string) =>
    rail.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { key }))
  assert.equal(press("Tab"), true)
  assert.equal(press("ArrowRight"), false)
  assert.equal(rail.scrollLeft, 600)
  press("End")
  assert.equal(rail.scrollLeft, 840)
  assert.equal(next.disabled, true)
  press("ArrowLeft")
  assert.equal(rail.scrollLeft, 600)
  press("Home")
  assert.equal(rail.scrollLeft, 0)
  rail.clientWidth = 1200
  resize()
  assert.equal(controls.hidden, true)
  assert.equal(press("ArrowRight"), true)
  cleanup()
  next.dispatchEvent(new Event("click"))
  assert.equal(calls, 5)
})
