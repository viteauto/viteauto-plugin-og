export interface ExtractedMeta {
  title: string
  description: string
  ogTitle: string
  ogDescription: string
  /** 已存在的 og:image content，无则为 null */
  ogImage: string | null
}

const META_TAG_RE = /<meta\b[^>]*>/gi
const TITLE_TAG_RE = /<title[^>]*>([\s\S]*?)<\/title>/i
const ATTR_RE = /([:@\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+))/g

const ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
  '&#39;': "'",
  '&nbsp;': ' ',
}

export function decodeEntities(text: string): string {
  if (!text) return ''
  return text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&[a-z#0-9]+;/gi, (entity) => ENTITY_MAP[entity.toLowerCase()] ?? entity)
}

function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  ATTR_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = ATTR_RE.exec(tag)) !== null) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '')
  }
  return attrs
}

/**
 * 从 HTML 中提取 <head> 元数据。
 * 解析失败（无 <head> / 无 <title>）返回 null，由调用方决定跳过。
 */
export function extractMeta(html: string): ExtractedMeta | null {
  const headMatch = /<head[\s>]/i.exec(html)
  if (!headMatch) return null
  const headStart = headMatch.index
  const headEnd = /<\/head>/i.exec(html)
  const head = html.slice(headStart, headEnd ? headEnd.index : html.length)

  const result: ExtractedMeta = {
    title: '',
    description: '',
    ogTitle: '',
    ogDescription: '',
    ogImage: null,
  }

  const titleMatch = TITLE_TAG_RE.exec(head)
  if (titleMatch) {
    result.title = decodeEntities(titleMatch[1]).trim()
  }

  META_TAG_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = META_TAG_RE.exec(head)) !== null) {
    const attrs = parseAttributes(m[0])
    const name = attrs['name']
    const property = attrs['property']
    if (property === 'og:title') result.ogTitle = (attrs['content'] ?? '').trim()
    else if (property === 'og:description') result.ogDescription = (attrs['content'] ?? '').trim()
    else if (property === 'og:image') result.ogImage = (attrs['content'] ?? '').trim()
    else if (name === 'description' && !result.description) result.description = (attrs['content'] ?? '').trim()
  }

  if (!result.title && !result.description && !result.ogTitle && !result.ogDescription && !result.ogImage) {
    return null
  }
  return result
}

/**
 * 判断已存在的 og:image 是否指向本地文件：
 * - 无协议（相对路径 / 根路径 / data URI）→ 本地
 * - 绝对 URL 且以 baseUrl 开头 → 本地
 * - 其他绝对 URL → 外部图（同样视为用户自定义，不覆盖）
 */
export function isLocalOgImage(content: string, baseUrl: string): boolean {
  if (!content) return false
  if (/^https?:\/\//i.test(content)) {
    const normalized = baseUrl.replace(/\/+$/, '').toLowerCase()
    return content.toLowerCase().startsWith(normalized)
  }
  return true
}

export interface InjectedImageUrls {
  ogImage: string
  twitterImage: string
}

export interface InjectOgImageOptions extends InjectedImageUrls {
  /** twitter:card 值，null/undefined 表示不注入 */
  twitterCard?: string | null
  /** og:image:width / og:image:height */
  imageWidth?: number
  imageHeight?: number
}

/**
 * 移除已有的 og:image / twitter:image meta（避免重复注入），
 * 然后把新的标准 OG / Twitter meta 注入到 </head> 之前。
 * 已存在的 twitter:card 不会被覆盖（尊重用户自定义）。
 */
export function injectOgImageMeta(html: string, opts: InjectOgImageOptions): string {
  const cleaned = html.replace(META_TAG_RE, (tag) => {
    const attrs = parseAttributes(tag)
    const prop = attrs['property'] ?? ''
    const name = attrs['name']
    // og:image 及其衍生字段（og:image:width / og:image:height / og:image:alt）
    // 统一移除，保证重复运行时不会叠加出重复 meta
    if (prop === 'og:image' || prop.startsWith('og:image:') || name === 'twitter:image') return ''
    return tag
  })

  const hasTwitterCard = /<meta\b[^>]*name=["']?twitter:card["']?/i.test(cleaned)

  const lines: string[] = []
  lines.push(`  <meta property="og:image" content="${opts.ogImage}">`)
  if (opts.imageWidth) lines.push(`  <meta property="og:image:width" content="${opts.imageWidth}">`)
  if (opts.imageHeight) lines.push(`  <meta property="og:image:height" content="${opts.imageHeight}">`)
  lines.push(`  <meta name="twitter:image" content="${opts.twitterImage}">`)
  if (opts.twitterCard && !hasTwitterCard) {
    lines.push(`  <meta name="twitter:card" content="${opts.twitterCard}">`)
  }
  const block = `${lines.join('\n')}\n`

  if (/<\/head>/i.test(cleaned)) {
    return cleaned.replace(/<\/head>/i, `${block}</head>`)
  }
  // 极端情况：没有 </head>，直接追加到末尾
  return `${cleaned}\n${block}`
}
