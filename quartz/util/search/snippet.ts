import { parseSearchQuery } from "./encoder"
import { searchHash } from "./location"
import type { SearchDocument, SearchHit } from "./protocol"

const literal = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

export function searchHit(doc: SearchDocument, raw: string): SearchHit {
  const { query, tagsOnly } = parseSearchQuery(raw)
  // Match the original UTF-16 string: lowercasing can change offsets (e.g. İ).
  // The encoder's individual CJK characters are for recall, not navigation.
  const terms = [...new Set([query, ...query.split(/\s+/u)])].sort((a, b) => b.length - a.length)
  const pattern = new RegExp(terms.map(literal).join("|"), "giu")
  const match =
    tagsOnly || !query
      ? null
      : (new RegExp(literal(query), "iu").exec(doc.text) ??
        (terms.length > 1 ? pattern.exec(doc.text) : null))
  const at = match?.index ?? 0
  const paragraph = doc.paragraphs.find((p) => p.start <= at && p.end > at)
  const window = (size: number) => {
    let start = Math.max(0, at - Math.floor(size / 4))
    if (paragraph && at - paragraph.start < size / 2) start = paragraph.start
    const end = Math.min(doc.text.length, start + size)
    start = Math.max(0, Math.min(start, end - size))
    const trimmed = doc.text.slice(start, end).trimStart()
    return { start: end - trimmed.length, text: trimmed.trimEnd() }
  }
  const preview = window(900)
  const hit: SearchHit = {
    slug: doc.slug,
    title: doc.title,
    tags: doc.tags,
    snippet: window(200).text,
    preview: preview.text,
  }
  if (!match) return hit

  const matches: NonNullable<SearchHit["matches"]> = []
  let paragraphIndex = 0
  let headingIndex = -1
  const add = (start: number, text: string) => {
    const end = start + text.length
    while (doc.headings[headingIndex + 1]?.start <= start) headingIndex++
    while (doc.paragraphs[paragraphIndex]?.end <= start) paragraphIndex++
    const heading = doc.headings[headingIndex]
    const p = doc.paragraphs[paragraphIndex]
    if (start === at) hit.anchor = heading?.id
    const headingHash =
      heading?.id && end <= heading.end ? `#${encodeURIComponent(heading.id)}` : undefined
    let hash = headingHash
    if (p?.block !== undefined && p.start <= start && end <= p.end) {
      hash = searchHash(
        p.block.toString(36),
        (p.offset ?? 0) + start - p.start,
        text.length,
        text,
        heading?.id,
      )
    }
    if (!hash) return
    // Cards retain native heading links; preview links distinguish each occurrence.
    if (start === at || !hit.primary) hit.primary = headingHash ?? hash
    if (end <= preview.start + preview.text.length)
      matches.push({ start: start - preview.start, end: end - preview.start, hash })
  }
  // Reserve the primary phrase before matching individual words either side.
  const scan = (start: number, end: number) => {
    pattern.lastIndex = 0
    for (const m of doc.text.slice(start, end).matchAll(pattern)) add(start + m.index, m[0])
  }
  scan(preview.start, at)
  add(at, match[0])
  scan(at + match[0].length, preview.start + preview.text.length)
  if (matches.length) hit.matches = matches
  return hit
}
