import { readFile, writeFile, mkdir, readdir, access } from 'node:fs/promises'
import { constants as FS_CONSTANTS } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import type { Plugin, ResolvedConfig } from 'vite'
import type {
  AutoOgOptions,
  LoadedFont,
  OgFontEntry,
  PageReport,
  ResolvedAutoOgOptions,
} from './types'
import { extractMeta, injectOgImageMeta, isLocalOgImage, type ExtractedMeta } from './extract'
import {
  CHINESE_FONT_WARNING,
  detectSystemChineseFont,
  detectLatinFont,
  loadFonts,
} from './font'
import { renderPage } from './render'

const PLUGIN_NAME = 'viteauto-plugin-og'
const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
}

/* ---------------- 终端着色（无依赖） ---------------- */
const c = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  gray: '\x1b[90m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
}

function log(msg: string, quiet?: boolean) {
  if (!quiet) console.log(`${c.cyan}[${PLUGIN_NAME}]${c.reset} ${msg}`)
}
function logWarn(msg: string) {
  console.warn(`${c.yellow}[${PLUGIN_NAME}][警告]${c.reset} ${msg}`)
}
function logError(msg: string) {
  console.error(`${c.red}[${PLUGIN_NAME}][错误]${c.reset} ${msg}`)
}

/* ---------------- 工具函数 ---------------- */

async function fileExists(p: string): Promise<boolean> {
  try {
    await access(p, FS_CONSTANTS.F_OK)
    return true
  } catch {
    return false
  }
}

function posixRel(from: string, to: string): string {
  return path.relative(from, to).split(path.sep).join('/')
}

function joinUrl(...parts: string[]): string {
  return parts
    .map((p, i) => (i === 0 ? p.replace(/\/+$/, '') : p.replace(/^\/+|\/+$/g, '')))
    .filter((p) => p !== '')
    .join('/')
}

function sha1(text: string): string {
  return createHash('sha1').update(text).digest('hex')
}

function normalizeFilter(f: AutoOgOptions['include']): Array<string | RegExp> {
  if (!f) return []
  return (Array.isArray(f) ? f : [f]) as Array<string | RegExp>
}

/** include / exclude 匹配相对 outDir 的页面路径（同时尝试带前导 / 的形式） */
function matchFilter(pagePath: string, filters: Array<string | RegExp>): boolean {
  const candidates = [pagePath, `/${pagePath}`]
  return filters.some((f) =>
    typeof f === 'string'
      ? candidates.some((p) => p.toLowerCase().includes(f.toLowerCase()))
      : candidates.some((p) => {
          f.lastIndex = 0
          return f.test(p)
        }),
  )
}

/** 递归收集 outDir 下所有 .html 文件 */
async function findHtmlFiles(dir: string): Promise<string[]> {
  const out: string[] = []
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...(await findHtmlFiles(full)))
    } else if (/\.html?$/i.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

/** /blog/foo.html -> blog-foo.png；根 index.html -> index.png */
function pagePathToImageName(pageRel: string): string {
  const base = pageRel.replace(/\.html?$/i, '').replace(/\//g, '-')
  return `${base || 'index'}.png`
}

/**
 * 消除文件名冲突：a-b.html 与 a/b.html 都会得到 a-b.png，
 * 冲突时对后者追加页面路径的短哈希，保证一一对应。
 */
function dedupeImageNames(
  pageRels: string[],
): Map<string, string> {
  const nameCount = new Map<string, number>()
  const result = new Map<string, string>()
  for (const pageRel of pageRels) {
    const name = pagePathToImageName(pageRel)
    const seen = nameCount.get(name) ?? 0
    nameCount.set(name, seen + 1)
    if (seen === 0) {
      result.set(pageRel, name)
    } else {
      // 冲突：追加短哈希（首个重名页也一并加，保持规则一致）
      result.set(pageRel, `${name.replace(/\.png$/, '')}-${sha1(pageRel).slice(0, 8)}.png`)
    }
  }
  return result
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let cursor = 0
  const runners = Array.from(
    { length: Math.max(1, Math.min(limit, items.length)) },
    async () => {
      while (cursor < items.length) {
        const idx = cursor++
        await worker(items[idx], idx)
      }
    },
  )
  await Promise.all(runners)
}

async function loadLogoDataUrl(logoPath: string): Promise<string | null> {
  try {
    const buf = await readFile(logoPath)
    const ext = path.extname(logoPath).toLowerCase()
    const mime = MIME_BY_EXT[ext] ?? 'image/png'
    return `data:${mime};base64,${buf.toString('base64')}`
  } catch {
    logWarn(`logo 文件读取失败：${logoPath}，将在图片中省略 logo`)
    return null
  }
}

/* ---------------- 内容缓存 ---------------- */

interface CacheEntry {
  hash: string
  imageRel: string
}
type CacheManifest = Record<string, CacheEntry>

function cacheManifestPath(root: string, outDir: string): string {
  return path.join(
    root,
    'node_modules/.cache/viteauto-plugin-og',
    `${sha1(`${root}|${outDir}`).slice(0, 12)}.json`,
  )
}

async function loadCacheManifest(file: string): Promise<CacheManifest> {
  try {
    return JSON.parse(await readFile(file, 'utf-8')) as CacheManifest
  } catch {
    return {}
  }
}

/* ---------------- 配置合并 ---------------- */

export function resolveOptions(user: AutoOgOptions): ResolvedAutoOgOptions {
  return {
    width: user.width ?? 1200,
    height: user.height ?? 630,
    outputDir: user.outputDir ?? 'og',
    baseUrl: user.baseUrl,
    outDir: user.outDir ?? null,
    template: user.template ?? null,
    background: user.background ?? '#ffffff',
    foreground: user.foreground ?? '#111827',
    accent: user.accent ?? '#6366f1',
    siteName: user.siteName ?? '',
    logo: user.logo ?? null,
    fonts: Array.isArray(user.fonts) ? user.fonts : user.fonts ? [user.fonts as OgFontEntry] : [],
    autoDetectFont: user.autoDetectFont ?? true,
    twitterCard: user.twitterCard ?? 'summary_large_image',
    cache: user.cache ?? true,
    saveSvg: user.saveSvg ?? false,
    quiet: user.quiet ?? false,
    include: normalizeFilter(user.include),
    exclude: normalizeFilter(user.exclude),
    concurrency: user.concurrency ?? 4,
    dryRun: user.dryRun ?? false,
  }
}

/* ---------------- 插件主入口 ---------------- */

export function viteAutoOgPlugin(userOptions: AutoOgOptions): Plugin {
  const options = resolveOptions(userOptions)
  let viteConfig: ResolvedConfig | undefined

  return {
    name: PLUGIN_NAME,
    enforce: 'post',
    apply: 'build',

    configResolved(config) {
      viteConfig = config
    },

    async closeBundle() {
      if (!viteConfig) return
      const config = viteConfig
      const root = config.root ?? process.cwd()
      const outDir = path.resolve(root, options.outDir ?? config.build?.outDir ?? 'dist')
      const t0 = Date.now()

      if (!options.baseUrl) {
        logError('缺少必填配置 baseUrl（站点域名，如 https://example.com），本次跳过 OG 图生成')
        return
      }

      const htmlFiles = await findHtmlFiles(outDir)
      const reports: PageReport[] = []

      /* ---------- 字体准备 ---------- */
      let fontEntries: OgFontEntry[] = options.fonts
      if (fontEntries.length === 0 && options.autoDetectFont) {
        const detected = await detectSystemChineseFont()
        if (detected) {
          fontEntries = [detected]
          log(`未配置 fonts，自动使用系统中文字体：${detected.path}`, options.quiet)
        } else {
          logWarn(CHINESE_FONT_WARNING)
          const latin = await detectLatinFont()
          if (latin) {
            fontEntries = [latin]
            log(`已回退使用西文字体（无中文字形）：${latin.path}`, options.quiet)
          }
        }
      }

      if (fontEntries.length === 0) {
        logWarn(CHINESE_FONT_WARNING)
        logError('未加载任何字体，satori 无法渲染文字，本次跳过 OG 图生成')
        return
      }

      let fonts: LoadedFont[] = []
      try {
        fonts = await loadFonts(fontEntries)
      } catch (err) {
        logError(err instanceof Error ? err.message : String(err))
        logError('字体加载失败，本次跳过 OG 图生成')
        return
      }
      const fontFamily = fonts[0]?.name ?? 'sans-serif'

      /* ---------- logo 准备 ---------- */
      const logoDataUrl = options.logo
        ? await loadLogoDataUrl(path.resolve(root, options.logo))
        : null

      /* ---------- 缓存签名（全局渲染要素） ---------- */
      const fontsSig = sha1(
        fontEntries.map((f) => `${f.name}|${f.path}|${f.weight ?? 400}|${f.style ?? 'normal'}`).join('&&'),
      )
      const logoSig = logoDataUrl ? sha1(logoDataUrl) : 'none'
      const templateSig = options.template ? sha1(options.template.toString()) : 'default'
      const globalSig = sha1(
        JSON.stringify([
          options.width,
          options.height,
          options.background,
          options.foreground,
          options.accent,
          options.siteName,
          fontsSig,
          logoSig,
          templateSig,
        ]),
      )

      /* ---------- 页面解析与过滤 ---------- */
      interface Task {
        pageRel: string
        htmlPath: string
        html: string
        title: string
        description: string
        imageRel: string
        imagePath: string
        imageUrl: string
        cacheKey: string
      }
      const tasks: Task[] = []

      for (const htmlPath of htmlFiles) {
        const pageRel = posixRel(outDir, htmlPath)
        if (options.exclude.length > 0 && matchFilter(pageRel, options.exclude)) {
          reports.push({ path: pageRel, status: 'skipped' })
          continue
        }
        if (options.include.length > 0 && !matchFilter(pageRel, options.include)) {
          reports.push({ path: pageRel, status: 'skipped' })
          continue
        }

        let html: string
        try {
          html = await readFile(htmlPath, 'utf-8')
        } catch (err) {
          reports.push({
            path: pageRel,
            status: 'failed',
            error: `读取失败：${err instanceof Error ? err.message : String(err)}`,
          })
          continue
        }

        let meta: ExtractedMeta | null = null
        try {
          meta = extractMeta(html)
        } catch {
          meta = null
        }
        if (!meta) {
          reports.push({ path: pageRel, status: 'skipped' })
          logWarn(`HTML 解析失败（未找到 <head> 或元数据），跳过该页面：${pageRel}`)
          continue
        }

        // 已有 og:image 且指向本地文件 → 用户自定义图，跳过避免覆盖
        if (meta.ogImage && isLocalOgImage(meta.ogImage, options.baseUrl)) {
          reports.push({ path: pageRel, status: 'skipped' })
          continue
        }

        const title = meta.ogTitle || meta.title || options.siteName || pageRel
        const description = meta.ogDescription || meta.description

        // og:image URL：baseUrl + vite base（子路径部署）+ 图片相对路径
        const siteBase =
          typeof config.base === 'string' && config.base.startsWith('/') ? config.base : '/'
        const imageRelBase = options.outputDir.replace(/^\/+|\/+$/g, '')
        const cacheKey = sha1(
          JSON.stringify([globalSig, pageRel, title, description, imageRelBase]),
        )
        tasks.push({
          pageRel,
          htmlPath,
          html,
          title,
          description,
          imageRel: '', // 名称消歧后填充
          imagePath: '',
          imageUrl: '',
          cacheKey,
        })
      }

      // 文件名消歧（a-b.html 与 a/b.html 冲突）
      const nameMap = dedupeImageNames(tasks.map((t) => t.pageRel))
      for (const task of tasks) {
        task.imageRel = `${options.outputDir.replace(/^\/+|\/+$/g, '')}/${nameMap.get(task.pageRel)}`
        task.imagePath = path.join(outDir, task.imageRel)
        const siteBase =
          typeof config.base === 'string' && config.base.startsWith('/') ? config.base : '/'
        task.imageUrl = joinUrl(options.baseUrl, siteBase, task.imageRel)
      }

      const skippedCount = reports.filter((r) => r.status === 'skipped').length

      /* ---------- dryRun：只打印映射 ---------- */
      if (options.dryRun) {
        log(`${c.bold}dryRun 模式：以下内容将被生成（不写文件）${c.reset}`, options.quiet)
        for (const task of tasks) {
          console.log(
            `  ${c.gray}·${c.reset} ${task.pageRel} ${c.gray}->${c.reset} ${c.green}${task.imagePath}${c.reset} ${c.gray}(${task.title || '无标题'})${c.reset}`,
          )
        }
        log(
          `共扫描 ${htmlFiles.length} 个页面，dryRun 计划生成 ${tasks.length} 张，跳过 ${skippedCount} 个`,
          options.quiet,
        )
        return
      }

      /* ---------- 内容缓存清单 ---------- */
      const manifestFile = cacheManifestPath(root, outDir)
      const manifest = options.cache ? await loadCacheManifest(manifestFile) : {}

      if (options.cache && config.build?.watch && tasks.length > 0) {
        log('watch 模式：内容未变化的页面将命中缓存，直接复用已生成的 PNG', options.quiet)
      }

      /* ---------- 并发生成 ---------- */
      const renderStart = Date.now()
      await runWithConcurrency(tasks, options.concurrency, async (task) => {
        try {
          const cached = manifest[task.pageRel]
          const cacheHit =
            options.cache && cached && cached.hash === task.cacheKey
              ? await fileExists(path.join(outDir, cached.imageRel))
              : false

          if (cacheHit) {
            task.imageRel = cached.imageRel
            task.imagePath = path.join(outDir, cached.imageRel)
            const siteBase =
              typeof config.base === 'string' && config.base.startsWith('/') ? config.base : '/'
            task.imageUrl = joinUrl(options.baseUrl, siteBase, task.imageRel)
          } else {
            const result = await renderPage({
              ctx: { title: task.title, description: task.description, path: task.pageRel },
              width: options.width,
              height: options.height,
              fonts,
              fontFamily,
              background: options.background,
              foreground: options.foreground,
              accent: options.accent,
              siteName: options.siteName,
              logoDataUrl: logoDataUrl ?? undefined,
              template: options.template,
            })

            await mkdir(path.dirname(task.imagePath), { recursive: true })
            await writeFile(task.imagePath, result.png)
            if (options.saveSvg) {
              await writeFile(task.imagePath.replace(/\.png$/, '.svg'), result.svg, 'utf-8')
            }
            manifest[task.pageRel] = { hash: task.cacheKey, imageRel: task.imageRel }
          }

          const updatedHtml = injectOgImageMeta(task.html, {
            ogImage: task.imageUrl,
            twitterImage: task.imageUrl,
            twitterCard: options.twitterCard === false ? null : options.twitterCard,
            imageWidth: options.width,
            imageHeight: options.height,
          })
          if (updatedHtml !== task.html) {
            await writeFile(task.htmlPath, updatedHtml, 'utf-8')
          }

          reports.push({
            path: task.pageRel,
            status: 'generated',
            imagePath: task.imagePath,
            imageUrl: task.imageUrl,
            cached: cacheHit,
          })
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          reports.push({ path: task.pageRel, status: 'failed', error: message })
        }
      })
      const renderMs = Date.now() - renderStart

      /* ---------- 保存缓存清单 ---------- */
      if (options.cache) {
        try {
          await mkdir(path.dirname(manifestFile), { recursive: true })
          await writeFile(manifestFile, JSON.stringify(manifest, null, 2), 'utf-8')
        } catch {
          /* 缓存写入失败不影响构建 */
        }
      }

      /* ---------- 统计报告 ---------- */
      const generated = reports.filter((r) => r.status === 'generated')
      const cachedCount = generated.filter((r) => r.cached).length
      const freshCount = generated.length - cachedCount
      const skippedFinal = reports.filter((r) => r.status === 'skipped')
      const failed = reports.filter((r) => r.status === 'failed')
      const totalMs = Date.now() - t0

      const printReport = () => {
        log(`${c.bold}Open Graph 分享卡片生成报告${c.reset}`)
        console.log(`  共扫描页面：${htmlFiles.length}`)
        console.log(
          `  成功生成：${c.green}${generated.length}${c.reset} 张（其中 ${c.gray}缓存复用 ${cachedCount} 张${c.reset}）`,
        )
        console.log(`  跳过（已有自定义 og:image / 被过滤 / 解析失败）：${skippedFinal.length} 个`)
        console.log(`  失败：${failed.length > 0 ? c.red : ''}${failed.length}${c.reset} 个`)
        for (const f of failed) {
          console.log(`    ${c.red}✗ ${f.path}${c.reset}：${f.error}`)
        }
        const avg = freshCount > 0 ? Math.round(renderMs / freshCount) : 0
        console.log(
          `  总耗时：${(totalMs / 1000).toFixed(2)}s（生成阶段 ${(renderMs / 1000).toFixed(2)}s，平均每张 ${avg}ms）`,
        )
        console.log(`  输出目录：${c.green}${path.resolve(outDir, options.outputDir)}${c.reset}`)
      }

      if (options.quiet) {
        // quiet：只报失败与异常情况
        if (failed.length > 0 || freshCount > 0) printReport()
      } else {
        printReport()
      }
    },
  }
}

/** 类型辅助函数：在 vite.config.ts 中书写配置时获得完整提示 */
export function defineAutoOgOptions(options: AutoOgOptions): AutoOgOptions {
  return options
}

export default viteAutoOgPlugin
