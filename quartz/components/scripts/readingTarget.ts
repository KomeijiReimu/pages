import { parseSearchHash, textStamp } from "../../util/search/location"

type Hit = NonNullable<ReturnType<typeof parseSearchHash>>

// Visit only the selected block. Lazy code starts as one text node; after
// hydration each group and each highlighted line has an implicit line break.
function matchRange(block: HTMLElement, hit: Hit): Range | undefined {
  const range = block.ownerDocument.createRange()
  let offset = 0
  function visit(node: Node): boolean {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node as Text
      const next = offset + text.length
      if (offset <= hit.start && hit.start < next) range.setStart(text, hit.start - offset)
      if (offset < hit.end && hit.end <= next) {
        range.setEnd(text, hit.end - offset)
        return true
      }
      offset = next
    } else if (node instanceof Element) {
      if (node.matches("script, style, template, [hidden], blockquote.transclude")) return false
      if (node.tagName === "BR") offset++
      const rows =
        node.hasAttribute("data-komei-chunk-body") ||
        node.firstElementChild?.hasAttribute("data-line")
      for (const child of node.childNodes) {
        if (rows && child !== node.firstChild) offset++
        if (visit(child)) return true
      }
    }
    return false
  }
  const source = block.querySelector(":scope > code > [data-komei-chunk-body]") ?? block
  if (
    visit(source) &&
    range.startContainer.nodeType === Node.TEXT_NODE &&
    !range.collapsed &&
    textStamp(range.toString()) === hit.stamp
  )
    return range
}

export function anchorId(raw: string) {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw // Malformed percent escapes remain literal IDs.
  }
}

// The restore owns both its visual cue and any late code-node replacements.
// Re-measure on bounded layout corrections, but never reset a reader's selection.
export function readingTarget(doc: Document, hash: string, signal: AbortSignal) {
  const id = anchorId(hash.slice(1))
  const hit = parseSearchHash(hash)
  let target: HTMLElement | null = null
  let range: Range | undefined
  let observer: MutationObserver | undefined
  const highlight = "quartz-hit"
  const paint = () => {
    if (!target) return
    if (range && typeof Highlight !== "undefined" && CSS.highlights) {
      CSS.highlights.set(highlight, new Highlight(range))
      target.dataset.readingTarget = "text"
    } else {
      target.dataset.readingTarget = "block"
    }
  }
  signal.addEventListener("abort", () => {
    observer?.disconnect()
    if (target?.dataset.readingTarget === "text") CSS.highlights.delete(highlight)
    if (target) delete target.dataset.readingTarget
  })

  return () => {
    if (!target) {
      // A real author-supplied ID always takes precedence over the search format.
      target = doc.getElementById(id)
      if (!target && hit) {
        const block = doc.querySelector<HTMLElement>(
          `.article-title[data-qs="${hit.block}"], article [data-qs="${hit.block}"]`,
        )
        if (block) range = matchRange(block, hit)
        const heading = hit.heading && doc.getElementById(anchorId(hit.heading))
        target = range ? block : heading || block
        if (range && block?.matches("pre[data-komei-code-lazy]")) {
          observer = new MutationObserver(() => {
            if (!range?.collapsed) return
            range = matchRange(block, hit)
            paint()
          })
          observer.observe(block, { childList: true, subtree: true })
        }
      }
      if (!target) return
      for (let el: HTMLElement | null = target; el; el = el.parentElement) {
        if (el.matches(".callout.is-collapsible.is-collapsed")) {
          el.classList.remove("is-collapsed")
          const content = el.querySelector<HTMLElement>(".callout-content")
          if (content) content.style.gridTemplateRows = "1fr"
        }
        if (el instanceof HTMLDetailsElement) el.open = true
      }
      paint()
      const scroller = target.matches("pre")
        ? target.querySelector("code")
        : target.closest(".table-container")
      const rect = range?.getClientRects()[0]
      if (scroller && rect) {
        const box = scroller.getBoundingClientRect()
        if (rect.left < box.left || rect.right > box.right)
          scroller.scrollLeft += rect.left - box.left - box.width / 4
      }
    }
    return range?.getClientRects()[0]?.top ?? target.getBoundingClientRect().top
  }
}
