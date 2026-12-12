// A bookmark needs neither the search term nor a running search worker.
// Detect a stale index before highlighting unrelated text at the same offset.
export function textStamp(text: string): string {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  }
  return (hash >>> 0).toString(36)
}

export function searchHash(
  block: string,
  start: number,
  length: number,
  text: string,
  heading?: string,
): string {
  const fallback = heading ? `:${encodeURIComponent(heading)}` : ""
  return `#qs:${block}:${start}:${length}:${textStamp(text)}${fallback}`
}

export function parseSearchHash(hash: string) {
  const hit = /^#qs:([0-9a-z]+):(\d+):([1-9]\d*):([0-9a-z]+)(?::(.+))?$/.exec(hash)
  if (!hit) return
  const start = Number(hit[2])
  const end = start + Number(hit[3])
  if (!Number.isSafeInteger(end)) return
  return { block: hit[1], start, end, stamp: hit[4], heading: hit[5] }
}
