import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { classNames } from "../util/lang"
import { htmlToJsx } from "../util/jsx"
import type { Root } from "hast"
import { visit } from "unist-util-visit"

// Move, don't recreate: the source heading owns the permalink, inline markup and search offset.
export function takeNoteTitle(tree: Root, title?: string) {
  if (!title) return
  const index = tree.children.findIndex(
    (node) => node.type !== "comment" && (node.type !== "text" || node.value.trim() !== ""),
  )
  const heading = tree.children[index]
  if (heading?.type !== "element" || heading.tagName !== "h1") return
  let text = ""
  visit(heading, "text", (node) => {
    text += node.value
  })
  if (text.trim() !== title.trim()) return
  tree.children.splice(index, 1)
  return heading
}

const ArticleTitle: QuartzComponent = ({
  fileData,
  displayClass,
  noteTitle,
}: QuartzComponentProps) => {
  const title = fileData.frontmatter?.title
  if (noteTitle) {
    const { className } = noteTitle.properties
    const heading = {
      ...noteTitle,
      properties: {
        ...noteTitle.properties,
        className: [
          classNames(displayClass, "article-title"),
          ...(Array.isArray(className) ? className : []),
        ],
      },
    }
    return htmlToJsx(fileData.filePath!, heading)
  }
  if (title) {
    return <h1 class={classNames(displayClass, "article-title")}>{title}</h1>
  } else {
    return null
  }
}

ArticleTitle.css = `
.article-title {
  margin: 2rem 0 0 0;
}
`

export default (() => ArticleTitle) satisfies QuartzComponentConstructor
