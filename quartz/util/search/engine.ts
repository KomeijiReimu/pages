import FlexSearch from "flexsearch"
import {
  cjkCharacter,
  literal,
  parseSearchQuery,
  phrasePattern,
  searchEncoder,
  searchKeys,
  tagRank,
} from "./encoder"
import {
  assertManifest,
  assertShard,
  fetchAsset,
  type SearchDocument,
  type SearchManifest,
} from "./protocol"
import { searchHit } from "./snippet"

export class SearchEngine {
  private index = new FlexSearch.Index({ encode: searchKeys, tokenize: "strict" })

  constructor(private documents: SearchDocument[]) {
    // A query can mention the title and a word that only occurs in the body.
    documents.forEach((doc, id) => this.index.add(id, `${doc.title}\n${doc.text}`))
  }

  search(raw: string, limit = 8) {
    const { query, tag, tagsOnly } = parseSearchQuery(raw)
    if (!query) return []
    const max = Number.isFinite(limit) ? Math.max(1, Math.min(100, Math.floor(limit))) : 8
    if (tagsOnly) {
      const term = query.toLowerCase()
      return this.documents
        .map((doc) => ({ doc, rank: Math.min(...doc.tags.map((tag) => tagRank(tag, term))) }))
        .filter(({ rank }) => rank < Infinity)
        .sort((a, b) => a.rank - b.rank)
        .slice(0, max)
        .map(({ doc }) => searchHit(doc, raw))
    }

    // Verify candidates on the same unmodified strings used by the highlighter.
    // Apply the limit *after* verification: common fragments can fill every slot.
    const phrase = phrasePattern(query)
    const words = query.split(/\s+/u)
    const terms = [...new Set(words)].map((term) => new RegExp(literal(term), "iu"))
    const ranked: { doc: SearchDocument; rank: number }[] = []
    const candidates = this.index.search(query, { limit: this.documents.length })
    const partial: SearchDocument[] = []
    for (const id of candidates) {
      const doc = this.documents[Number(id)]
      if (tag && !doc.tags.some((value) => value.toLowerCase() === tag)) continue
      const title = phrase.exec(doc.title)
      if (title) {
        ranked.push({
          doc,
          rank: title[0].length === doc.title.length ? 0 : title.index === 0 ? 1 : 2,
        })
      } else if (words.length > 1 && terms.every((term) => term.test(doc.title))) {
        ranked.push({ doc, rank: 3 })
      } else if (phrase.test(doc.text)) {
        ranked.push({ doc, rank: 4 })
      } else if (
        words.length > 1 &&
        terms.every((term) => term.test(doc.title) || term.test(doc.text))
      ) {
        ranked.push({ doc, rank: 5 })
      } else if (words.length === 1 && !ranked.length) partial.push(doc)
    }
    // Preserve the existing CJK character fallback only when no literal match
    // exists. Unordered character matches must never displace a real phrase.
    if (!ranked.length && partial.length) {
      const tokens = searchEncoder(query)
      if (tokens.length > 1 && tokens.every((token) => cjkCharacter.test(token))) {
        for (const doc of partial) {
          if (
            tokens.every((token) => doc.title.includes(token)) ||
            tokens.every((token) => doc.text.includes(token))
          )
            ranked.push({ doc, rank: 6 })
        }
      }
    }
    return ranked
      .sort((a, b) => a.rank - b.rank)
      .slice(0, max)
      .map(({ doc }) => searchHit(doc, raw))
  }
}

export async function loadSearchEngine(
  manifest: SearchManifest,
  manifestUrl: string,
  fetcher: typeof fetch = fetch,
) {
  assertManifest(manifest)
  const documents: SearchDocument[] = []
  const slugs = new Set<string>()
  for (const shard of manifest.shards) {
    const bytes = await fetchAsset(shard, manifestUrl, fetcher)
    const data: unknown = JSON.parse(new TextDecoder().decode(bytes))
    assertShard(data, manifest, shard.documents)
    for (const doc of data.documents) {
      if (slugs.has(doc.slug)) throw new Error("Duplicate search document")
      slugs.add(doc.slug)
      documents.push(doc)
    }
  }
  if (documents.length !== manifest.documents) throw new Error("Incomplete search corpus")
  return new SearchEngine(documents)
}
