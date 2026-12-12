import assert from "node:assert/strict"
import test from "node:test"
import { h } from "preact"
import { renderToString } from "preact-render-to-string"
import type { Root } from "hast"
import ArticleTitle, { takeNoteTitle } from "./ArticleTitle"
import type { QuartzComponentProps } from "./types"
import { element } from "../util/search/fixtures"
import { markSearchBlocks } from "../util/search/extract"

const text = (value: string) => ({ type: "text" as const, value })

test("a duplicate opening H1 becomes the article title with its original link and search block", () => {
  const heading = element(
    "h1",
    [
      text("终端 "),
      element("em", [text("Zellij")]),
      element("a", [], { role: "anchor", href: "#终端-zellij" }),
    ],
    { id: "终端-zellij", className: ["accent"] },
  )
  const intro = element("p", [text("介绍")])
  const tree: Root = { type: "root", children: [text("\n"), heading, intro] }
  markSearchBlocks(tree)
  const title = "终端 Zellij"
  const noteTitle = takeNoteTitle(tree, title)
  const props = {
    noteTitle,
    fileData: { frontmatter: { title }, filePath: "notes/test.md" },
  } as QuartzComponentProps
  const html = renderToString(h(ArticleTitle(), props))
  assert.match(html, /<h1[^>]*class="article-title accent"/)
  assert.match(html, /id="终端-zellij"/)
  assert.match(html, /data-qs="0"/)
  assert.match(html, /<em>Zellij<\/em>/)
  assert.match(html, /href="#终端-zellij"/)
  assert.equal(tree.children.includes(heading), false)
  assert.equal(intro.properties["data-qs"], "1")
})

test("a distinct, lower-level or later heading remains in the body", () => {
  const same = element("h1", [text("Title")])
  for (const first of [
    element("p", [text("Intro")]),
    element("h2", [text("Title")]),
    element("h1", [text("title")]),
  ]) {
    const tree: Root = { type: "root", children: [first, same] }
    assert.equal(takeNoteTitle(tree, "Title"), undefined)
    assert.deepEqual(tree.children, [first, same])
  }
})
