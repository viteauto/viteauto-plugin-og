import { readFile, access } from 'node:fs/promises'
import { constants as FS_CONSTANTS } from 'node:fs'
import type { LoadedFont, OgFontEntry } from './types'

const F_OK = FS_CONSTANTS.F_OK

const SYSTEM_FONT_CANDIDATES = [
  // Windows（优先 ttf，兼容性最好）
  'C:/Windows/Fonts/Deng.ttf',
  'C:/Windows/Fonts/simhei.ttf',
  'C:/Windows/Fonts/msyh.ttc',
  'C:/Windows/Fonts/simsun.ttc',
  // macOS
  '/System/Library/Fonts/PingFang.ttc',
  '/System/Library/Fonts/Hiragino Sans GB.ttc',
  '/Library/Fonts/Arial Unicode.ttf',
  // Linux
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/truetype/wqy/wqy-microhei.ttc',
  '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
]

export const CHINESE_FONT_WARNING =
  '未找到中文字体，生成的图片可能出现乱码，请在配置中通过 fonts 指定字体文件路径'

const LATIN_FONT_CANDIDATES = [
  // Windows
  'C:/Windows/Fonts/arial.ttf',
  'C:/Windows/Fonts/segoeui.ttf',
  // macOS
  '/System/Library/Fonts/Supplemental/Arial.ttf',
  '/System/Library/Fonts/Helvetica.ttc',
  // Linux
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
]

/** 纯拉丁字符站点回退用的西文字体探测 */
export async function detectLatinFont(): Promise<OgFontEntry | null> {
  for (const p of LATIN_FONT_CANDIDATES) {
    if (await fileExists(p)) {
      return { name: 'auto-latin', path: p, weight: 400 }
    }
  }
  return null
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await access(p, F_OK)
    return true
  } catch {
    return false
  }
}

function toArrayBuffer(buf: Buffer): ArrayBuffer {
  return buf.buffer.slice(
    buf.byteOffset,
    buf.byteOffset + buf.byteLength,
  ) as ArrayBuffer
}

/** 探测常见系统中文字体，返回第一个存在的候选 */
export async function detectSystemChineseFont(): Promise<OgFontEntry | null> {
  for (const p of SYSTEM_FONT_CANDIDATES) {
    if (await fileExists(p)) {
      return { name: 'auto-cjk', path: p, weight: 400 }
    }
  }
  return null
}

/**
 * 加载用户配置或探测到的字体为 ArrayBuffer。
 * 字体文件不存在时抛出明确错误（含路径），由上层统一处理。
 */
export async function loadFonts(entries: OgFontEntry[]): Promise<LoadedFont[]> {
  const loaded: LoadedFont[] = []
  for (const entry of entries) {
    let buf: Buffer
    try {
      buf = await readFile(entry.path)
    } catch {
      throw new Error(
        `字体文件不存在：${entry.path}，请检查 fonts 配置中的路径是否正确`,
      )
    }
    loaded.push({
      name: entry.name,
      data: toArrayBuffer(buf),
      weight: entry.weight ?? 400,
      style: entry.style ?? 'normal',
    })
  }
  return loaded
}
