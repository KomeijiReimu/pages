export const cjkCharacter = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af\u{20000}-\u{2a6df}]/u
const tokenBoundary = new RegExp(`(${cjkCharacter.source})|\\s+`, "u")

// Keep each captured CJK character and punctuation such as C++ and [.
export function searchEncoder(str: string): string[] {
  return str.toLowerCase().split(tokenBoundary).filter(Boolean)
}

// These are candidate keys, not matches. Single characters keep short queries
// searchable; adjacent pairs narrow longer identifiers without enumerating all
// their substrings (a single URL or code token can be thousands of characters).
export function searchKeys(value: string): string[] {
  const keys = new Set<string>()
  for (const word of new Set(searchEncoder(value))) {
    const folded = word.toUpperCase()
    for (let i = 0; i < folded.length; i++) {
      keys.add(folded[i])
      if (i) keys.add(folded.slice(i - 1, i + 1))
    }
  }
  return [...keys]
}

export const literal = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

// Rank both the results and the visible tags on a card before either is capped.
export function tagRank(value: string, term: string) {
  const tag = value.toLowerCase()
  return tag === term ? 0 : tag.startsWith(term) ? 1 : tag.includes(term) ? 2 : Infinity
}

export function phrasePattern(query: string) {
  return new RegExp(query.split(/\s+/u).map(literal).join("\\s+"), "iu")
}

export function highlightPattern(query: string) {
  const words = query.split(/\s+/u)
  const terms = [...new Set(words)].sort((a, b) => b.length - a.length).map(literal)
  // Paragraphs, table cells and code lines must keep separate DOM targets.
  if (words.length > 1) terms.unshift(words.map(literal).join("[^\\S\\r\\n\\t]+"))
  return new RegExp(terms.join("|"), "giu")
}

export function parseSearchQuery(raw: string): { query: string; tag?: string; tagsOnly: boolean } {
  const text = raw.trim()
  if (!text.startsWith("#")) return { query: text, tagsOnly: false }
  const [tag, ...rest] = text.slice(1).trim().split(/\s+/u)
  return rest.length
    ? { query: rest.join(" "), tag: tag.toLowerCase(), tagsOnly: false }
    : { query: tag, tagsOnly: true }
}
