import { FullSlug, getAllSegmentPrefixes, resolveRelative } from "../util/path"
import { KomeiSectionCopy, isKomeiSystemSlug, komeijireimuConfig } from "../komeijireimu.config"
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"

type Options = {
  variant?: "cloud" | "directory"
  limit?: number
}

type TagItem = {
  tag: string
  count: number
}

function collectTags(allFiles: QuartzComponentProps["allFiles"]): TagItem[] {
  const counts = new Map<string, number>()

  for (const file of allFiles) {
    if (isKomeiSystemSlug(file.slug)) continue

    // A note tagged with two siblings still appears only once under their parent.
    const tags = (file.frontmatter?.tags ?? []).flatMap(getAllSegmentPrefixes)
    for (const tag of new Set(tags)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }

  return Array.from(counts, ([tag, count]) => ({ tag, count })).sort((left, right) => {
    if (right.count !== left.count) return right.count - left.count
    return left.tag.localeCompare(right.tag)
  })
}

export default ((opts?: Options) => {
  const TagCloud: QuartzComponent = ({ allFiles, fileData }: QuartzComponentProps) => {
    const variant = opts?.variant ?? "cloud"
    const allTags = collectTags(allFiles)
    const limit =
      opts?.limit ?? (variant === "cloud" ? komeijireimuConfig.blog.tagCloudLimit : undefined)
    const tags = allTags.slice(0, limit)
    const copy: KomeiSectionCopy =
      variant === "directory"
        ? komeijireimuConfig.homepage.sections.tags.directory
        : komeijireimuConfig.homepage.sections.tags.cloud
    const hasPageTitle = variant === "directory" && Boolean(fileData.frontmatter?.title)

    return (
      <section
        class={`komei-tag-cloud-section komei-tag-cloud--${variant}`}
        aria-labelledby="komei-tags-title"
      >
        {hasPageTitle && (
          <span id="komei-tags-title" hidden>
            {copy.title}
          </span>
        )}
        <div class="komei-section-heading">
          {(!hasPageTitle || copy.eyebrow || copy.description) && (
            <div>
              {copy.eyebrow && <p>{copy.eyebrow}</p>}
              {!hasPageTitle && <h2 id="komei-tags-title">{copy.title}</h2>}
              {copy.description && <span>{copy.description}</span>}
            </div>
          )}
          {allTags.length > 0 && (
            <div class="komei-section-heading__meta" aria-label="标签摘要">
              {variant === "cloud" && tags.length < allTags.length ? (
                <a href={resolveRelative(fileData.slug!, "tags/index" as FullSlug)}>
                  全部 {allTags.length} 个标签
                </a>
              ) : (
                <span>共 {allTags.length} 个</span>
              )}
            </div>
          )}
        </div>
        <div class="komei-tag-cloud">
          {tags.length > 0 ? (
            <div class="komei-tag-cloud__items">
              {tags.map(({ tag, count }) => (
                <a
                  class="internal komei-tag-pill"
                  href={resolveRelative(fileData.slug!, `tags/${tag}` as FullSlug)}
                >
                  <span>#{tag}</span>
                  <strong>{count}</strong>
                </a>
              ))}
            </div>
          ) : (
            <p class="komei-empty-state">{komeijireimuConfig.homepage.sections.tags.empty}</p>
          )}
        </div>
      </section>
    )
  }

  return TagCloud
}) satisfies QuartzComponentConstructor<Options | undefined>
