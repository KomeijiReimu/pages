import assert from "node:assert/strict"
import test from "node:test"
import { SearchEngine } from "./engine"
import { searchKeys } from "./encoder"
import { isSearchHit, type SearchDocument } from "./protocol"

function doc(slug: string, title: string, text: string, tags: string[] = []): SearchDocument {
  return {
    slug,
    title,
    text,
    tags,
    paragraphs: [{ start: 0, end: text.length, block: 0 }],
    headings: [],
  }
}

test("substring search verifies candidates before ranking and limiting them", () => {
  // All pairs occur in each decoy, but the requested word never does.
  const decoys = Array.from({ length: 120 }, (_, i) => doc(`noise/${i}`, "sl-li-im", "sl li im"))
  const corpus = [
    ...decoys,
    doc("in-body", "Install", "oh-my-opencode-slim@latest"),
    doc("standalone", "Readme", "A slim volume"),
    doc("compound", "opencode+omo-slim", "安装到/tools/oh-my-opencode-SLIM@latest"),
    doc("prefix", "Slim guide", "A quick start"),
    doc("exact", "SLIM", "A quick start"),
  ]
  const engine = new SearchEngine(corpus)
  for (const query of ["slim", " SLIM ", "sLiM"]) {
    const hits = engine.search(query)
    assert.deepEqual(
      hits.slice(0, 3).map((h) => h.slug),
      ["exact", "prefix", "compound"],
    )
    assert.deepEqual(new Set(hits.map((h) => h.slug)), new Set(corpus.slice(-5).map((d) => d.slug)))
    assert.equal(hits.length, 5)
    assert.ok(hits.every(isSearchHit))
    assert.equal(engine.search(query, 1)[0].slug, "exact")
    const hit = hits[2]
    const primary = hit.matches![hit.primaryIndex!]
    assert.equal(primary.hash, hit.primary)
    assert.equal(hit.preview.slice(primary.start, primary.end), "SLIM")
    assert.equal(hits[0].primary, undefined, "a title-only match has no invented body range")
  }
  assert.equal(engine.search("sl", 500).length, 100)
  assert.equal(engine.search("sl", NaN).length, 8)
  assert.deepEqual(engine.search("slimm"), [])
})

test("literal fragments of technical identifiers, paths, symbols and mixed scripts round-trip", () => {
  const samples = [
    "opencode+omo-slim",
    "oh-my-opencode-slim@latest",
    "pkg/slim.min.js",
    "aSlimThing",
    "前缀“SLIM”配置",
    "(slim)",
    "ABC_SLIM_FOO",
    "v2.4.1:8080",
    "a[C++]b",
    "user@example.org",
    "foo#bar",
    "obj?.items[0]",
    "AWS_SECRET_NAME",
    "D:\\code\\test.ts",
    "x.*+?$^(){}|y",
    "🧭İ😀Slim",
    "日文テスト",
    "리눅스",
    "a𠀀b",
    "aΣςb",
    "eﬀort",
    "jsonc",
    "alpha\nbeta",
  ]
  const corpus = samples.map((sample, i) => doc(`${i}`, "", sample))
  const engine = new SearchEngine(corpus)
  const queries = new Set<string>()
  for (const sample of samples) {
    const chars = [...sample]
    for (let i = 0; i < chars.length; i++) {
      for (const len of [1, 2, 4, chars.length]) {
        const q = chars.slice(i, i + len).join("")
        if (!q.startsWith("#") && !/\s/u.test(q)) queries.add(q)
      }
    }
  }
  for (const q of queries) {
    const literal = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu")
    const expected = corpus
      .filter((d) => literal.test(d.text))
      .map((d) => d.slug)
      .sort()
    const actual = engine.search(q, 100)
    assert.deepEqual(actual.map((d) => d.slug).sort(), expected, q)
    assert.ok(
      actual.every((hit) => isSearchHit(hit) && hit.primary && literal.test(hit.preview)),
      q,
    )
  }
})

test("AND spans title and text, keeps tag filters exact and prefers real CJK phrases", () => {
  const docs = [
    doc("setup", "opencode+omo-slim", "配置参考\n/tools/config.json", ["Tools/Editor"]),
    doc("alt", "设置", "slim\n配置", ["Tools"]),
    doc("parts", "中文", "文字主题示例"),
    ...Array.from({ length: 12 }, (_, i) => doc(`weak/${i}`, "主题之外", "主机与题目\n中间文")),
    doc("literal", "about", "中文输入法"),
  ]
  const engine = new SearchEngine(docs)
  const slugs = (q: string) =>
    engine
      .search(q, 100)
      .map((h) => h.slug)
      .sort()
  assert.deepEqual(slugs("配置  SLIM"), ["alt", "setup"])
  assert.deepEqual(slugs("omo\tjson"), ["setup"])
  assert.deepEqual(slugs("slim 配置 不存在"), [])
  assert.deepEqual(slugs("slim配置"), [])
  assert.deepEqual(slugs("配置/slim"), [])
  assert.deepEqual(slugs("s配l"), [])
  assert.deepEqual(slugs("置题"), [])
  assert.deepEqual(slugs("#tool"), ["alt", "setup"])
  assert.deepEqual(slugs("#editor"), ["setup"])
  assert.deepEqual(slugs("#tools slim"), ["alt"])
  assert.deepEqual(slugs("#TOOLS/EDITOR slim 配置"), ["setup"])
  assert.deepEqual(slugs("#other slim"), [])
  assert.deepEqual(slugs("#"), [])
  assert.deepEqual(slugs("   "), [])
  assert.deepEqual(slugs("中文"), ["literal", "parts"])
  assert.deepEqual(slugs("中文 主题"), ["parts"])
  assert.deepEqual(
    slugs("中间文 主题"),
    docs
      .slice(3, -1)
      .map((d) => d.slug)
      .sort(),
  )
  assert.equal(engine.search("中文")[0].slug, "parts")
})

test("a very long unbroken token uses bounded keys and remains searchable in the middle", () => {
  const text = "a".repeat(32000) + "NeedleInside" + "b".repeat(32000)
  assert.ok(searchKeys(text).length < 40)
  const hit = new SearchEngine([doc("long", "", text)]).search("NeedleInside")[0]
  assert.match(hit.primary!, /^#qs:0:32000:12:/)
  assert.match(hit.snippet, /NeedleInside/)
})

test("exact and prefix tags outrank substring matches before the result cap", () => {
  const engine = new SearchEngine([
    ...Array.from({ length: 10 }, (_, i) => doc(`django-${i}`, "", "slim", ["django"])),
    doc("prefix", "", "slim", ["GoLang"]),
    doc("exact", "", "slim", ["Tools", "go"]),
  ])
  assert.deepEqual(
    engine.search("#GO", 2).map((hit) => hit.slug),
    ["exact", "prefix"],
  )
  assert.deepEqual(
    engine.search("#go slim").map((hit) => hit.slug),
    ["exact"],
  )
})
