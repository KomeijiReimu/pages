import { FullSlug, resolveRelative } from "../../util/path"
import type { SearchHit } from "../../util/search/protocol"
import { searchDocuments, resetSearchClient } from "./searchClient"

const searchDebounceMs = 140
const numSearchResults = 8
const numTagResults = 5

// Match the original string like the worker: lowercasing İ would shift every
// subsequent position. Escape all punctuation before matching literal phrases.
function highlightedText(text: string, query: string): DocumentFragment {
  const fragment = document.createDocumentFragment()
  if (!query) {
    fragment.append(text)
    return fragment
  }
  const terms = [...new Set([query, ...query.split(/\s+/u)])]
    .sort((a, b) => b.length - a.length)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  let cursor = 0
  for (const match of text.matchAll(new RegExp(terms.join("|"), "giu"))) {
    const span = document.createElement("span")
    span.className = "highlight"
    span.textContent = match[0]
    fragment.append(text.slice(cursor, match.index), span)
    cursor = match.index + match[0].length
  }
  fragment.append(text.slice(cursor))
  return fragment
}

function queryParts(query: string) {
  query = query.trim()
  if (!query.startsWith("#")) return { text: query, tag: undefined }
  const [tag, ...words] = query.slice(1).trim().split(/\s+/)
  return { text: words.join(" "), tag }
}

function setupSearch(searchElement: Element, currentSlug: FullSlug) {
  const container = searchElement.querySelector<HTMLDialogElement>("dialog.search-container")
  const searchButton = searchElement.querySelector<HTMLButtonElement>(".search-button")
  const closeButton = searchElement.querySelector<HTMLButtonElement>(".search-close")
  const searchBar = searchElement.querySelector<HTMLInputElement>(".search-bar")
  const searchLayout = searchElement.querySelector<HTMLElement>(".search-layout")
  if (!container || !searchButton || !closeButton || !searchBar || !searchLayout) return () => {}
  const root = document.documentElement
  const viewport = window.visualViewport
  const results = document.createElement("div")
  results.className = "results-container"
  results.setAttribute("aria-live", "polite")
  const preview =
    searchLayout.dataset.preview === "true" ? document.createElement("div") : undefined
  if (preview) preview.className = "preview-container"
  searchLayout.replaceChildren(results, ...(preview ? [preview] : []))

  let epoch = 0
  let querySequence = 0
  let disposed = false
  let composing = false
  let debounce: number | undefined
  let currentHover: HTMLAnchorElement | null = null
  let returnTo: HTMLElement | null = null
  let currentQuery = ""
  let hits = new WeakMap<HTMLAnchorElement, SearchHit>()

  function invalidate() {
    epoch++
    querySequence++
    window.clearTimeout(debounce)
  }

  function clearResults() {
    if (container!.open && searchLayout!.contains(document.activeElement))
      searchBar!.focus({ preventScroll: true })
    currentHover = null
    hits = new WeakMap()
    results.replaceChildren()
    preview?.replaceChildren()
    searchLayout!.setAttribute("aria-busy", "false")
  }

  // Mobile keyboards often resize only the visual viewport, not 100dvh.
  function fitViewport() {
    if (!viewport) return
    container!.style.setProperty("--search-height", `${viewport.height}px`)
    container!.style.setProperty("--search-top", `${viewport.offsetTop}px`)
  }

  function hideSearch(restoreFocus = true) {
    if (!container!.classList.contains("active")) return
    invalidate()
    composing = false
    viewport?.removeEventListener("resize", fitViewport)
    viewport?.removeEventListener("scroll", fitViewport)
    container!.classList.remove("active")
    root.removeAttribute("data-search-open")
    searchButton!.setAttribute("aria-expanded", "false")
    if (container!.open) container!.close()
    searchBar!.value = ""
    currentQuery = ""
    clearResults()
    searchLayout!.classList.remove("display-results")
    if (restoreFocus) {
      const target = returnTo?.isConnected && returnTo.checkVisibility() ? returnTo : searchButton!
      target.focus({ preventScroll: true })
    }
    returnTo = null
  }

  function showSearch(tags = false, opener?: HTMLElement) {
    if (root.hasAttribute("data-search-open")) return
    document.dispatchEvent(new CustomEvent("komei:close-drawer", { detail: {} }))
    const active = document.activeElement
    returnTo = opener ?? (active instanceof HTMLElement && active !== document.body ? active : null)
    invalidate()
    clearResults()
    currentQuery = tags ? "#" : ""
    searchBar!.value = currentQuery
    searchLayout!.classList.remove("display-results")
    fitViewport()
    container!.showModal()
    container!.classList.add("active")
    root.setAttribute("data-search-open", "")
    searchButton!.setAttribute("aria-expanded", "true")
    viewport?.addEventListener("resize", fitViewport)
    viewport?.addEventListener("scroll", fitViewport)
    searchBar!.focus({ preventScroll: true })
    if (tags) queueSearch()
  }

  function statusCard(title: string, description: string, retry = false) {
    clearResults()
    const card = document.createElement(retry ? "button" : "div")
    card.className = "result-card no-match"
    if (card instanceof HTMLButtonElement) {
      card.type = "button"
      card.setAttribute("role", "button")
      card.addEventListener("click", () => {
        resetSearchClient()
        queueSearch()
        searchBar!.focus({ preventScroll: true })
      })
    } else card.setAttribute("role", "status")
    const heading = document.createElement("h3")
    heading.textContent = title
    const message = document.createElement("p")
    message.textContent = description
    card.append(heading, message)
    results.append(card)
  }

  function selectResult(card: HTMLAnchorElement) {
    const hit = hits.get(card)
    if (!hit || !results.contains(card) || disposed || currentHover === card) return
    currentHover?.classList.remove("focus")
    currentHover = card
    card.classList.add("focus")
    if (!preview) return
    const { text } = queryParts(currentQuery)
    const url = new URL(card.href)
    url.hash = ""
    const inner = document.createElement("div")
    inner.className = "preview-inner"
    const title = document.createElement("h2")
    const original = document.createElement("a")
    original.href = url.href
    original.draggable = false
    original.title = "打开原文"
    original.append(highlightedText(hit.title, text))
    title.append(original)
    inner.append(title)

    // Slice before splitting paragraphs: offsets include the original newlines.
    const matches = text ? hit.matches : undefined
    let paragraph = document.createElement("p")
    const appendContext = (context: string) => {
      for (const [index, part] of context.split(/\n{2,}/).entries()) {
        if (index) {
          inner.append(paragraph)
          paragraph = document.createElement("p")
        }
        if (part) paragraph.append(matches ? part : highlightedText(part, text))
      }
    }
    let cursor = 0
    for (const { start, end, hash } of matches ?? []) {
      appendContext(hit.preview.slice(cursor, start))
      const link = document.createElement("a")
      url.hash = hash
      link.href = url.href
      link.className = "highlight"
      link.draggable = false
      link.title = "在正文中查看"
      link.textContent = hit.preview.slice(start, end)
      paragraph.append(link)
      cursor = end
    }
    appendContext(hit.preview.slice(cursor))
    if (paragraph.hasChildNodes()) inner.append(paragraph)
    preview.replaceChildren(inner)
    preview.scrollTop = 0
  }

  function resultCard(hit: SearchHit) {
    const { text, tag } = queryParts(currentQuery)
    const card = document.createElement("a")
    card.className = "result-card"
    const url = new URL(resolveRelative(currentSlug, hit.slug as FullSlug), location.toString())
    if (text) url.hash = hit.primary ?? (hit.anchor ? encodeURIComponent(hit.anchor) : "")
    card.href = url.toString()
    const title = document.createElement("h3")
    title.className = "card-title"
    title.append(highlightedText(hit.title, text))
    const folders = hit.slug.split("/").slice(0, -1)
    if (folders[0] === "notes" && folders.length > 1) folders.shift()
    else if (folders[0] === "notes") folders[0] = "专题"
    else if (folders[0] === "posts") folders[0] = "随笔"
    if (folders.length) {
      const path = document.createElement("span")
      path.className = "card-path"
      path.title = folders.join(" / ")
      const parent = folders.pop()!
      if (folders.length) {
        const ancestors = document.createElement("span")
        ancestors.textContent = folders.join(" / ")
        path.append(ancestors, " / ")
      }
      path.append(parent)
      card.append(path)
    }
    card.append(title)
    if (tag !== undefined && !text && hit.tags.length) {
      const tags = document.createElement("ul")
      tags.className = "tags"
      for (const value of hit.tags.slice(0, numTagResults)) {
        const li = document.createElement("li")
        const p = document.createElement("p")
        p.textContent = `#${value}`
        if (value.toLowerCase().includes(tag.toLowerCase())) p.className = "match-tag"
        li.append(p)
        tags.append(li)
      }
      card.append(tags)
    }
    const description = document.createElement("p")
    description.className = "card-description"
    // A hit near the end of a document can be the last word of its 200-character
    // snippet. Start the mobile excerpt close to the precise primary occurrence.
    const primary = hit.matches?.find((match) => match.hash === hit.primary)
    if (primary) {
      const before = [...hit.preview.slice(0, primary.start)]
      const lead = before.slice(-14).join("")
      const excerpt = lead + hit.preview.slice(primary.start, primary.end + 180)
      if (before.length > 14) description.append("…")
      description.append(highlightedText(excerpt, text))
    } else description.append(highlightedText(hit.snippet, text))
    card.append(description)
    hits.set(card, hit)
    card.addEventListener("mouseenter", () => {
      if (!preview?.contains(document.activeElement)) selectResult(card)
    })
    card.addEventListener("focus", () => selectResult(card))
    return card
  }

  function onResultClick(event: MouseEvent) {
    if (!(event.target instanceof Element)) return
    const link = event.target.closest("a[href]")
    if (preview?.contains(event.target)) {
      const selection = window.getSelection()
      if (
        (!link || event.detail > 0) &&
        selection &&
        !selection.isCollapsed &&
        selection.containsNode(preview, true)
      ) {
        event.preventDefault()
        event.stopPropagation() // Don't let the SPA router navigate after dragging to copy.
        return
      }
      if (!link) {
        const first = event.target.closest("p")?.querySelector("a.highlight")
        first?.dispatchEvent(new MouseEvent("click", event))
        return
      }
    }
    if (link && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey)
      hideSearch(false)
  }

  async function runSearch(query: string, instance: number, sequence: number) {
    const isCurrent = () =>
      !disposed &&
      epoch === instance &&
      querySequence === sequence &&
      container!.classList.contains("active")
    try {
      const found = await searchDocuments(query, numSearchResults)
      if (!isCurrent()) return
      clearResults()
      if (!found.length) statusCard("没有找到结果。", "换个关键词再试试？")
      else {
        results.append(...found.map(resultCard))
        selectResult(results.firstElementChild as HTMLAnchorElement)
      }
    } catch {
      if (!isCurrent()) return
      statusCard("搜索暂时不可用。", "请检查网络，点击这里重试。", true)
    }
  }

  function queueSearch() {
    if (!container!.open) return
    window.clearTimeout(debounce)
    const sequence = ++querySequence
    const instance = epoch
    currentQuery = searchBar!.value
    clearResults()
    const hasQuery = currentQuery.trim() !== ""
    searchLayout!.classList.toggle("display-results", hasQuery)
    if (!hasQuery || composing) return
    statusCard("正在搜索…", "请稍候。")
    searchLayout!.setAttribute("aria-busy", "true")
    const query = currentQuery
    debounce = window.setTimeout(() => void runSearch(query, instance, sequence), searchDebounceMs)
  }

  function shortcutHandler(event: KeyboardEvent) {
    if (event.key !== "Tab" && (event.isComposing || composing)) return
    const open = container!.open
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault()
      event.stopImmediatePropagation()
      if (open) hideSearch()
      else showSearch(event.shiftKey)
      return
    }
    if (!open) return
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopImmediatePropagation()
      hideSearch()
      return
    }
    const cards = [...results.querySelectorAll<HTMLAnchorElement>("a.result-card:not(.no-match)")]
    const active = document.activeElement
    if (event.key === "Tab") {
      event.preventDefault()
      if (active instanceof HTMLAnchorElement && results.contains(active)) selectResult(active)
      const links = preview?.offsetWidth
        ? [...preview.querySelectorAll<HTMLAnchorElement>("a[href]")]
        : []
      // Tab explores the selected note (or all cards on mobile). Keep a closed
      // loop even before a query, during loading, and on empty/error screens.
      const stops: HTMLElement[] = [searchBar!]
      if (links.length && currentHover) stops.push(currentHover, ...links)
      else stops.push(...cards)
      const retry = results.querySelector("button")
      if (retry) stops.push(retry)
      stops.push(closeButton!)
      const index = stops.findIndex((stop) => stop === active)
      const next = index < 0 ? 0 : (index + (event.shiftKey ? -1 : 1) + stops.length) % stops.length
      stops[next].focus()
      return
    }
    if (!cards.length || active instanceof HTMLButtonElement) return
    if (event.key === "Enter") {
      if (active instanceof HTMLAnchorElement && searchLayout!.contains(active)) return
      const target = currentHover ?? cards[0]
      event.preventDefault()
      target.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          shiftKey: event.shiftKey,
          altKey: event.altKey,
        }),
      )
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      const selected = preview?.contains(active) ? currentHover : active
      const activeIndex = cards.findIndex((card) => card === selected)
      const backwards = event.key === "ArrowUp"
      const next =
        activeIndex < 0 ? (backwards ? cards.length - 1 : 0) : activeIndex + (backwards ? -1 : 1)
      if (next < 0 || next >= cards.length) searchBar!.focus()
      else cards[next].focus()
    }
  }

  const onButton = () => showSearch(false, searchButton)
  const onInput = () => queueSearch()
  const onCompositionStart = () => {
    composing = true
    invalidate()
    clearResults()
  }
  const onCompositionEnd = () => {
    composing = false
    queueSearch()
  }
  const onOutside = (event: MouseEvent) => {
    if (event.target === container) hideSearch()
  }
  const onCancel = (event: Event) => {
    event.preventDefault()
    if (!composing) hideSearch()
  }
  const onClose = () => {
    if (!container.open) hideSearch()
  }
  const onDismiss = () => hideSearch()
  const onNavigate = () => hideSearch(false)
  const onRestore = (event: PageTransitionEvent) => {
    if (event.persisted) onNavigate()
  }
  const lifecycle = new AbortController()
  const options = { signal: lifecycle.signal }
  searchButton.addEventListener("click", onButton, options)
  closeButton.addEventListener("click", onDismiss, options)
  searchBar.addEventListener("input", onInput, options)
  searchBar.addEventListener("compositionstart", onCompositionStart, options)
  searchBar.addEventListener("compositionend", onCompositionEnd, options)
  searchLayout.addEventListener("click", onResultClick, options)
  container.addEventListener("click", onOutside, options)
  container.addEventListener("cancel", onCancel, options)
  container.addEventListener("close", onClose, options)
  document.addEventListener("keydown", shortcutHandler, { ...options, capture: true })
  document.addEventListener("prenav", onNavigate, options)
  for (const name of ["popstate", "hashchange", "pagehide"]) {
    window.addEventListener(name, onNavigate, options)
  }
  window.addEventListener("pageshow", onRestore, options)
  return () => {
    disposed = true
    lifecycle.abort()
    hideSearch(false)
  }
}

let cleanups: Array<() => void> = []
function cleanupSearch() {
  for (const cleanup of cleanups) cleanup()
  cleanups = []
}

document.addEventListener("nav", (event: CustomEventMap["nav"]) => {
  cleanupSearch()
  for (const element of document.getElementsByClassName("search")) {
    cleanups.push(setupSearch(element, event.detail.url))
  }
  window.addCleanup(cleanupSearch)
})
