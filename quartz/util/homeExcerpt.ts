import type { RootContent } from "hast"
import type { QuartzPluginData } from "../plugins/vfile"

// Read the original paragraphs, not the flattened description used by other surfaces.
// A heading, code sample or callout label is not the opening sentence of an article.
function inlineText(node: RootContent): string {
  if (node.type === "text") return node.value
  if (node.type !== "element" || node.properties.hidden) return ""
  if (node.tagName === "br") return "\n"
  if (["pre", "script", "style", "template", "svg", "sup", "ol", "ul"].includes(node.tagName))
    return ""
  const text = node.children.map(inlineText).join("")
  // Keep inline names like `openai`, but not file paths or shell invocations.
  if (node.tagName === "code" && !/^[\p{L}\d_-]+$/u.test(text)) return " "
  return text
}

function* paragraphs(nodes: RootContent[]): Generator<string> {
  for (const node of nodes) {
    if (node.type !== "element" || node.properties.hidden) continue
    if (/\b(callout-title|transclude|footnotes)\b/.test(String(node.properties.className))) continue
    if (node.tagName === "p" || node.tagName === "li") yield inlineText(node)
    else if (["blockquote", "div", "section", "ul", "ol"].includes(node.tagName))
      yield* paragraphs(node.children)
  }
}

const command =
  /^(?:[$#>{[<`]|\w+\s*=|(?:sudo|export|npm|npx|bunx?|git|curl|pip|const|import|function)\s)/i

function firstProse(paragraph: string, title: string, explicit = false) {
  for (const line of paragraph.split(/\r?\n/)) {
    let text = line
      .replace(/(?:https?:\/\/|www\.)[^\s，。！？；）]+/gi, "")
      .replace(/\s+/g, " ")
      .trim()
    if (title && text.toLowerCase().startsWith(title.toLowerCase())) {
      const rest = text.slice(title.length)
      if (!rest || /^\s*[:：|｜·—。]/.test(rest)) text = rest.replace(/^[\s:：|｜·—。]+/, "")
    }
    if (!text || /^(?:[\w-]+\.)+[a-z]{2,}(?:[/:?#]\S*)?$/i.test(text) || command.test(text))
      continue
    if (!explicit) {
      text = text.split(/(?<=[。！？])|(?<=[.!?])\s/, 1)[0]
      // Skip labels and sentence fragments left by removed links and commands.
      if (/[:：,，]$/.test(text)) continue
      if (
        (text.match(/\p{Script=Han}/gu)?.length ?? 0) < 4 &&
        !/(?:\p{L}+\s+){3}\p{L}+/u.test(text)
      )
        continue
    }
    return text.length > 140 ? `${text.slice(0, 140).trimEnd()}…` : text
  }
}

export function homeExcerpt(post: QuartzPluginData): string | undefined {
  const title = (post.frontmatter?.title ?? post.slug?.split("/").at(-1) ?? "").trim()
  const explicit = firstProse(post.frontmatter?.description ?? "", title, true)
  if (explicit) return explicit
  if (!post.htmlAst) return firstProse(post.description ?? "", title)
  for (const paragraph of paragraphs(post.htmlAst.children)) {
    const text = firstProse(paragraph, title)
    if (text) return text
  }
}
