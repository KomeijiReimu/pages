import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { createElement } from "preact"
import { renderToString } from "preact-render-to-string"
import type { QuartzComponent, QuartzComponentProps } from "./types"
import type { FilePath, FullSlug } from "../util/path"

// Exercise the actual SSR components; no CLI cache, browser or private content required.
const bundle = await build({
  stdin: {
    contents: `export { default as Categories } from "./CategoryOverview"
      export { default as TagCloud } from "./TagCloud"
      export { default as TagContent } from "./pages/TagContent"
      export { default as Breadcrumbs } from "./Breadcrumbs"
      export { default as TopNav } from "./TopNav"`,
    resolveDir: import.meta.dirname,
  },
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
  loader: { ".scss": "text" },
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
const { Categories, TagCloud, TagContent, Breadcrumbs, TopNav } = (await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`
)) as {
  Categories: typeof import("./CategoryOverview").default
  TagCloud: typeof import("./TagCloud").default
  TagContent: typeof import("./pages/TagContent").default
  Breadcrumbs: typeof import("./Breadcrumbs").default
  TopNav: typeof import("./TopNav").default
}

function page(slug: string, title: string, tags: string[] = []) {
  return {
    slug: slug as FullSlug,
    filePath: `${slug}.md` as FilePath,
    frontmatter: { title, tags },
  }
}

const allFiles = [
  page("index", "首页"),
  page("categories/index", "专题"),
  page("notes/projects/index", "目录 & 专题-A"),
  page("notes/projects/main", "独立主笔记"),
  page("notes/projects/deep/index", "下层目录"),
  page("notes/projects/deep/page", "深层笔记"),
  page("notes/projects/empty/index", "空目录"),
  page("notes/notes/page", "普通笔记"),
  page("notes/notes/sub/main", "仅子目录有家族"),
]
const ctx = {
  documentFamilies: new Map(
    ["notes/projects", "notes/notes/sub"].map((folder) => [
      folder,
      { mainSlug: `${folder}/main` as FullSlug, mainTitle: "独立主笔记", description: "测试" },
    ]),
  ),
} as QuartzComponentProps["ctx"]

function render(component: QuartzComponent, slug: string, files = allFiles) {
  const fileData = files.find((file) => file.slug === slug)!
  const tree = { type: "root", children: [] }
  return renderToString(
    createElement(component, {
      allFiles: files,
      ctx: { ...ctx },
      fileData,
      cfg: { locale: "zh-CN" } as QuartzComponentProps["cfg"],
      children: [],
      tree,
      externalResources: { css: [], js: [], additionalHead: [] },
    }),
  )
}

function links(html: string, slug: string) {
  return [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs, body]) => ({
    path: new URL(attrs.match(/\bhref="([^"]*)"/)?.[1] ?? "", `https://blog.example/${slug}.html`)
      .pathname,
    text: body.replace(/<[^>]+>/g, ""),
    attrs,
  }))
}

for (const variant of ["cards", "directory"] as const) {
  test(`${variant}: only links to family directories use their actual title and badge`, () => {
    const slug = variant === "cards" ? "index" : "categories/index"
    const html = render(Categories({ variant }), slug)
    assert.match(html, /id="komei-categories-title"[^>]*>专题</)
    assert.match(html, /aria-label="专题摘要"/)
    const entries = links(html, slug)
    const cards = entries.filter((entry) => entry.attrs.includes("komei-category-card"))
    assert.equal(cards.length, 2)
    assert.match(
      cards.find((c) => c.path === "/notes/projects/")!.text,
      /目录 &amp; 专题-A.*笔记家族 · 2 篇/,
    )
    const ordinary = cards.find((c) => c.path === "/notes/notes/")!.text
    assert.match(ordinary, /笔记.*2 篇/)
    assert.doesNotMatch(ordinary, /笔记家族/)
    assert.doesNotMatch(html, /独立主笔记|空目录/)
    const children = entries.filter((entry) => entry.attrs.includes("komei-category-child"))
    if (variant === "cards") {
      assert.equal(children.length, 0)
    } else {
      assert.equal(children.length, 2)
      const child = children.find((entry) => entry.path === "/notes/projects/deep/")!
      const nested = children.find((entry) => entry.path === "/notes/notes/sub/")!
      assert.match(child.text, /下层目录.*1 篇/)
      assert.match(nested.text, /sub.*笔记家族 · 1 篇/)
    }
  })
}

test("new topics grow past one row and use published child names or note titles as previews", () => {
  const files = [
    ...allFiles,
    page("notes/new/branch/index", "真实子目录"),
    page("notes/new/branch/deep/one", "下层笔记一"),
    page("notes/new/branch/deep/two", "下层笔记二"),
    page("notes/flat/one", "真实笔记标题"),
    page("notes/empty/index", "仅占位"),
  ]
  const home = render(Categories(), "index", files)
  assert.match(home, /4 组/)
  assert.match(home, /真实子目录/)
  assert.match(home, /真实笔记标题/)
  assert.doesNotMatch(home, /仅占位|下层笔记一/)
  const slug = "categories/index"
  const entries = links(render(Categories({ variant: "directory" }), slug, files), slug)
  const branch = entries.find((entry) => entry.path === "/notes/new/branch/")!
  assert.match(branch.text, /真实子目录.*2 篇/)
  assert.ok(!entries.some((entry) => entry.path === "/notes/new/branch/deep/"))
})

test("tag directory counts each note once per prefix and lists articles without repeating totals", () => {
  const files = [
    page("index", "首页"),
    page("tags/index", "标签"),
    page("tags/web", "标签：web"),
    page("posts/one", "第一篇", ["web/css", "web/html"]),
    page("posts/two", "第二篇", ["web"]),
  ]
  const home = render(TagCloud({ limit: 1 }), "index", files)
  assert.match(home, /#web<\/span><strong>2<\/strong>/)
  assert.match(home, /全部 3 个标签/)
  assert.doesNotMatch(home, /#web\/css/)
  const cloud = render(TagCloud({ variant: "directory" }), "tags/index", files)
  assert.match(cloud, /共 3 个/)
  assert.match(cloud, /#web\/css/)
  const groups = render(TagContent({ numPages: 1 }), "tags/index", files)
  assert.doesNotMatch(groups, /总共有|此标签下有|显示前/)
  assert.match(groups, /查看更多1篇笔记/)
  assert.match(groups, /href="\.\.\/tags\/web\/css"/)
  assert.match(groups, /href="\.\.\/posts\/one"/)
  const detail = render(TagContent(), "tags/web", files)
  assert.match(detail, /此标签下有2条笔记/)
  assert.match(detail, /第一篇/)
  assert.match(detail, /第二篇/)
})

test("only ancestor links to published families are marked, even on deep articles", () => {
  const component = Breadcrumbs({ rootName: "首页" })
  for (const [slug, expected] of [
    ["notes/projects/main", "/notes/projects/"],
    ["notes/projects/deep/page", "/notes/projects/"],
    ["notes/notes/sub/main", "/notes/notes/sub/"],
    ["notes/notes/page", ""],
    ["notes/projects/index", ""],
  ]) {
    const crumbs = links(render(component, slug), slug)
    const marked = crumbs.filter((c) => c.text.includes("笔记家族"))
    assert.deepEqual(
      marked.map((c) => c.path),
      expected ? [expected] : [],
    )
    assert.equal(crumbs.find((c) => c.path === "/notes/")?.text, "笔记目录")
    assert.doesNotMatch(crumbs.at(-1)!.text, /笔记家族/)
  }
})

test("top navigation keeps the routes and order, with the topic tooltip on its actual link", () => {
  const slug = "notes/projects/deep/page"
  const nav = links(render(TopNav(), slug).split('class="komei-top-nav__links"')[1], slug)
  assert.deepEqual(
    nav.map((n) => [n.text, n.path]),
    [
      ["首页", "/"],
      ["专题", "/categories/"],
      ["文章", "/posts/"],
      ["标签", "/tags/"],
      ["关于", "/about/"],
    ],
  )
  assert.match(nav[1].attrs, /title="按主题阅读笔记"/)
})
