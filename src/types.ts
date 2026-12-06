export interface OgFontEntry {
  /** 字体名称，会传给 satori 作为 font-family */
  name: string
  /** 字体文件路径（ttf / otf / woff 均可） */
  path: string
  /** 字重，默认 400 */
  weight?: number
  /** 字体样式，默认 normal */
  style?: 'normal' | 'italic'
}

export interface LoadedFont {
  name: string
  data: ArrayBuffer
  weight: number
  style: 'normal' | 'italic'
}

/** satori 接受的极简元素结构（与 React 元素同构，仅取 type / props） */
export interface SatoriElement {
  type: string
  props: Record<string, unknown>
}

/** 传给模板函数的页面上下文 */
export interface OgPageContext {
  title: string
  description: string
  /** 相对输出目录的页面路径，如 blog/foo.html */
  path: string
}

export type OgTemplate = (ctx: OgPageContext) => SatoriElement

export type PathFilter = string | RegExp | Array<string | RegExp>

export interface AutoOgOptions {
  /** 图片宽度，默认 1200 */
  width?: number
  /** 图片高度，默认 630 */
  height?: number
  /** 相对构建输出目录的输出子目录，默认 'og' */
  outputDir?: string
  /** 站点域名，用于拼接 og:image 绝对 URL，必填，如 https://example.com */
  baseUrl: string
  /** 覆盖构建输出目录（相对项目根目录或绝对路径），默认取 vite 的 build.outDir */
  outDir?: string
  /** 自定义模板函数，接收 { title, description, path }，返回 satori 元素 */
  template?: OgTemplate
  /** 背景色，默认 '#ffffff' */
  background?: string
  /** 文字颜色，默认 '#111827' */
  foreground?: string
  /** 强调色（装饰条 / 站点名），默认 '#6366f1' */
  accent?: string
  /** 站点名称，显示在图片角落 */
  siteName?: string
  /** logo 图片路径，可选 */
  logo?: string
  /** 中文字体列表；未配置时插件会自动探测系统中文字体 */
  fonts?: OgFontEntry[]
  /** 是否自动探测系统字体（无 CJK 字体时回退拉丁字体），默认 true */
  autoDetectFont?: boolean
  /** twitter:card 注入值，默认 'summary_large_image'，传 false 关闭注入 */
  twitterCard?: string | false
  /**
   * 内容缓存：基于页面元数据与渲染配置的内容哈希，未变化的页面在重建时直接复用
   * 已生成的 PNG（watch / 多次构建大幅提速）。缓存清单存于
   * node_modules/.cache/viteauto-plugin-og/。默认 true，传 false 关闭。
   */
  cache?: boolean
  /** 同时把 satori 生成的 SVG 保存到 PNG 同目录（.svg 后缀），便于调试模板 */
  saveSvg?: boolean
  /** 静默模式：只输出警告与错误（适合 CI），报告不打印。默认 false */
  quiet?: boolean
  /** 页面路径过滤（相对 outDir 的路径），支持字符串或正则 */
  include?: PathFilter
  /** 排除的页面路径 */
  exclude?: PathFilter
  /** 并发生成数量，默认 4 */
  concurrency?: number
  /** 只打印将要生成的内容，不实际写文件 */
  dryRun?: boolean
}

export interface ResolvedAutoOgOptions {
  width: number
  height: number
  outputDir: string
  baseUrl: string
  outDir: string | null
  template: OgTemplate | null
  background: string
  foreground: string
  accent: string
  siteName: string
  logo: string | null
  fonts: OgFontEntry[]
  autoDetectFont: boolean
  twitterCard: string | false
  cache: boolean
  saveSvg: boolean
  quiet: boolean
  include: Array<string | RegExp>
  exclude: Array<string | RegExp>
  concurrency: number
  dryRun: boolean
}

export type PageStatus = 'generated' | 'skipped' | 'failed' | 'dry-run'

export interface PageReport {
  /** 相对 outDir 的页面路径 */
  path: string
  status: PageStatus
  /** 生成的图片绝对路径（generated 时存在） */
  imagePath?: string
  /** og:image 注入的 URL */
  imageUrl?: string
  /** 命中内容缓存，直接复用了上一次的 PNG */
  cached?: boolean
  error?: string
}
