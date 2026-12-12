import assert from "node:assert/strict"
import test from "node:test"
import type { Root } from "hast"
import { SearchEngine } from "./engine"
import { extractSearchDocument, markSearchBlocks } from "./extract"
import { element } from "./fixtures"
import { searchHash } from "./location"
import { isSearchHit } from "./protocol"
import { searchHit } from "./snippet"

const text = (value: string) => ({ type: "text" as const, value })
const metadata = { slug: "test", title: "titleonly", tags: ["foo"] }

test("render clone and read-only extraction agree across inline, nested and embedded content", () => {
  const source = element("p", [text("source-link")])
  const nested = element("p", [text("foo")], { id: "original" })
  const item = element("li", [
    text("İ😀"),
    element("span", [text("hidden")], { hidden: true }),
    element("br", []),
    text("fo"),
    element("em", [text("o")]),
    nested,
    text("foo"),
  ])
  const cells = [element("th", [text("foo")]), element("td", [text("foo")])]
  const clone: Root = {
    type: "root",
    children: [
      element("blockquote", [source], { className: ["transclude"] }),
      item,
      element("tr", cells),
    ],
  }
  const tree = structuredClone(clone)
  const doc = extractSearchDocument(tree, metadata)
  assert.deepEqual(tree, clone)
  markSearchBlocks(clone)
  assert.match(doc.text, /source-link/)
  assert.doesNotMatch(doc.text, /hidden/)
  assert.equal(searchHit(doc, "source-link").primary, undefined)
  assert.equal(source.properties["data-qs"], undefined)
  assert.deepEqual(
    [item, nested, ...cells].map((node) => node.properties["data-qs"]),
    ["0", "1", "2", "3"],
  )
  assert.equal(nested.properties.id, "original")
  const hit = searchHit(doc, "foo")
  assert.deepEqual(
    hit.matches?.map((m) => m.hash),
    [
      searchHash("0", 4, 3, "foo"),
      searchHash("1", 0, 3, "foo"),
      searchHash("0", 10, 3, "foo"),
      searchHash("2", 0, 3, "foo"),
      searchHash("3", 0, 3, "foo"),
    ],
  )
  assert.equal(hit.primary, hit.matches?.[0].hash)
  assert.ok(hit.matches?.every((m) => hit.preview.slice(m.start, m.end) === "foo"))
})

test("trimmed preview keeps independent words and repeated phrases in their own sections", () => {
  const tree: Root = {
    type: "root",
    children: [
      element("p", [text("   foo")]),
      element("h2", [text("First")], { id: "章:1" }),
      element("p", [text("İ😀 FOO "), element("strong", [text("bar")]), text(" foo bar")]),
      element("h2", [text("Foo bar")], { id: "章:2" }),
      element("blockquote", [text("bar   ")]),
    ],
  }
  const doc = extractSearchDocument(tree, metadata)
  const hit = searchHit(doc, "#foo foo bar")
  assert.equal(hit.anchor, "章:1")
  assert.equal(hit.primary, searchHash("2", 4, 7, "FOO bar", "章:1"))
  assert.equal(hit.matches?.[0].start, 0)
  assert.equal(hit.matches?.at(-1)?.end, hit.preview.length)
  assert.deepEqual(
    hit.matches?.map((m) => hit.preview.slice(m.start, m.end)),
    ["foo", "FOO bar", "foo bar", "Foo bar", "bar"],
  )
  assert.deepEqual(
    hit.matches?.map((m) => m.hash),
    [
      searchHash("0", 3, 3, "foo"),
      hit.primary,
      searchHash("2", 12, 7, "foo bar", "章:1"),
      searchHash("3", 0, 7, "Foo bar", "章:2"),
      searchHash("4", 0, 3, "bar", "章:2"),
    ],
  )
  assert.equal(searchHit(doc, "First").primary, `#${encodeURIComponent("章:1")}`)
  assert.equal(isSearchHit(hit), true)
  const first = hit.matches![0]
  for (const matches of [
    [first, first],
    [{ ...first, start: 0.5 }],
    [{ ...first, end: 0 }],
    [{ ...first, end: hit.preview.length + 1 }],
    [{ ...first, hash: "missing-prefix" }],
  ])
    assert.equal(isSearchHit({ ...hit, matches }), false)
  assert.equal(isSearchHit({ ...hit, primary: "" }), false)
})

test("repeated heading words get distinct preview links but retain the native card link", () => {
  const id = "章:Case[2]"
  const native = `#${encodeURIComponent(id)}`
  const tree: Root = { type: "root", children: [element("h2", [text("foo 😀 foo")], { id })] }
  const doc = extractSearchDocument(tree, metadata)
  const hit = searchHit(doc, "foo")
  assert.equal(hit.anchor, id)
  assert.equal(hit.primary, native)
  assert.deepEqual(hit.matches, [
    { start: 0, end: 3, hash: searchHash("0", 0, 3, "foo", id) },
    { start: 7, end: 10, hash: searchHash("0", 7, 3, "foo", id) },
  ])
  const legacy = searchHit({ ...doc, paragraphs: [{ start: 0, end: 10 }] }, "foo")
  assert.equal(legacy.primary, native)
  assert.deepEqual(
    legacy.matches?.map((m) => m.hash),
    [native, native],
  )
})

test("raw and highlighted code use identical UTF-16 line offsets and literal punctuation", () => {
  const prefix = "😀 first\n" + "line\n".repeat(250)
  const last = "C++ ["
  const lines = (prefix + last)
    .split("\n")
    .map((line) => element("span", [text(line)], { dataLine: "" }))
  for (const children of [[text(prefix + last)], lines]) {
    const tree: Root = { type: "root", children: [element("pre", [element("code", children)])] }
    const hit = searchHit(extractSearchDocument(tree, metadata), last)
    assert.equal(hit.primary, searchHash("0", prefix.length, last.length, last))
    assert.equal(hit.matches?.length, 1)
    assert.equal(hit.matches?.[0].start, hit.preview.indexOf(last))
    assert.equal(hit.matches?.[0].end, hit.preview.length)
  }
})

test("tag-only, title-only and token-only recall do not invent body locations", () => {
  const tree: Root = {
    type: "root",
    children: [element("h2", [text("foo")], { id: "foo" }), element("p", [text("中间文")])],
  }
  const engine = new SearchEngine([extractSearchDocument(tree, metadata)])
  for (const query of ["#foo", "titleonly", "中文"]) {
    const [hit] = engine.search(query)
    assert.ok(hit, query)
    assert.equal(hit.primary, undefined)
    assert.equal(hit.matches, undefined)
    assert.equal(hit.anchor, undefined)
  }
})
