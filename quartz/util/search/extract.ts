import type { Element, Root, RootContent } from "hast"
import type { SearchDocument } from "./protocol"

const blocks = new Set([
  "p",
  "div",
  "section",
  "article",
  "li",
  "ul",
  "ol",
  "table",
  "tr",
  "pre",
  "blockquote",
  "details",
  "summary",
  "dl",
  "dt",
  "dd",
  "figcaption",
  "hr",
])
const containers = new Set(["td", "th"])
type Block = { node: Element; start: number; index?: number }
type Output = Pick<SearchDocument, "paragraphs" | "headings"> & { parts: string[] }

export function extractSearchDocument(
  tree: Root,
  metadata: Pick<SearchDocument, "slug" | "title" | "tags">,
): SearchDocument {
  const output: Output = { parts: [], paragraphs: [], headings: [] }
  walkSearchTree(tree, output)
  const { parts, paragraphs, headings } = output
  return { ...metadata, text: parts.join(""), paragraphs, headings }
}

// Only mark the private render clone, before embeds replace their source links.
export function markSearchBlocks(tree: Root) {
  walkSearchTree(tree)
}

// Both emitters number blocks on their first non-blank text. The render pass
// needs neither a copy of the article text nor the shard's offset tables.
function walkSearchTree(tree: Root, output?: Output) {
  let next = 0
  let length = 0
  let domLength = 0
  let last = ""
  const append = (value: string) => {
    output?.parts.push(value)
    length += value.length
    last = value.at(-1) ?? last
  }
  const text = (raw: string, block?: Block) => {
    // The HTML parser normalizes line endings before the browser counts offsets.
    const value = raw.replace(/\r\n?/g, "\n")
    if (block && block.index === undefined && /\S/u.test(value)) {
      block.index = next++
      if (!output) block.node.properties["data-qs"] = block.index.toString(36)
    }
    if (!output) return
    if (block?.index !== undefined && value) {
      const previous = output.paragraphs.at(-1)
      if (previous?.block === block.index && previous.end === length) previous.end += value.length
      else {
        const offset = domLength - block.start
        output.paragraphs.push({
          start: length,
          end: length + value.length,
          block: block.index,
          ...(offset && { offset }),
        })
      }
    }
    append(value)
    domLength += value.length
  }
  const newline = () => {
    if (length && last !== "\n") append("\n")
  }
  const visit = (node: RootContent, parent?: Block, embedded = false): void => {
    if (node.type === "text") return text(node.value, parent)
    if (node.type !== "element") return
    const { tagName, properties, children } = node
    if (
      ["script", "style", "template"].includes(tagName) ||
      (properties.hidden != null && properties.hidden !== false)
    )
      return
    const classes = properties.className
    const transclude =
      tagName === "blockquote" &&
      (Array.isArray(classes) || typeof classes === "string") &&
      classes.includes("transclude")
    const before = domLength
    const heading = /^h[1-6]$/.test(tagName)
    const boundary = blocks.has(tagName) || heading
    if (boundary) newline()
    const start = length
    const inside = embedded || !!transclude
    const block = inside
      ? undefined
      : boundary || containers.has(tagName)
        ? { node, start: domLength }
        : parent
    if (tagName === "br") text("\n", block)
    // Unhydrated code already holds the raw source. Highlighted code has
    // adjacent line elements whose textContent alone loses the line breaks.
    const lines =
      tagName === "code" && parent?.node.tagName === "pre"
        ? children.filter(
            (child) =>
              child.type === "element" &&
              ("dataLine" in child.properties || "data-line" in child.properties),
          )
        : []
    if (lines.length) {
      lines.forEach((line, i) => {
        if (i) text("\n", block)
        visit(line, block)
      })
    } else {
      for (const child of children) visit(child, block, inside)
    }
    // Preserve the searchable source link but never target an expanded copy.
    if (transclude) domLength = before
    const end = length
    if (heading && !inside && typeof properties.id === "string")
      output?.headings.push({ id: properties.id, start, end })
    if (boundary) newline()
    else if (tagName === "td" || tagName === "th") append("\t")
  }
  for (const child of tree.children) visit(child)
}
