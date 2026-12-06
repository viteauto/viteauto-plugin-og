import satori from 'satori'
import { Resvg } from '@resvg/resvg-js'
import type { LoadedFont, OgPageContext, SatoriElement } from './types'
import { defaultTemplate, type DefaultTemplateTheme } from './template'

export interface RenderPageOptions {
  ctx: OgPageContext
  width: number
  height: number
  fonts: LoadedFont[]
  fontFamily: string
  background: string
  foreground: string
  accent: string
  siteName?: string
  logoDataUrl?: string
  /** 自定义模板，未提供则使用内置默认模板 */
  template: ((ctx: OgPageContext) => SatoriElement) | null
}

export interface RenderPageResult {
  svg: string
  png: Buffer
}

/** satori 元素 → SVG → PNG Buffer（SVG 一并返回，便于 saveSvg 调试） */
export async function renderPage(options: RenderPageOptions): Promise<RenderPageResult> {
  const {
    ctx,
    width,
    height,
    fonts,
    fontFamily,
    background,
    foreground,
    accent,
    siteName,
    logoDataUrl,
    template,
  } = options

  const theme: DefaultTemplateTheme = {
    background,
    foreground,
    accent,
    fontFamily,
    siteName,
    logoDataUrl,
  }

  const element = template ? template(ctx) : defaultTemplate(ctx, theme)

  const svg = await satori(element, {
    width,
    height,
    // satori 的 weight 是字面量联合类型，运行时只要求为数字
    fonts: fonts as unknown as NonNullable<Parameters<typeof satori>[1]>['fonts'],
  })

  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    shapeRendering: 2, // geometricPrecision
    textRendering: 2, // geometricPrecision
    imageRendering: 0, // optimizeQuality
  })

  const png = Buffer.from(resvg.render().asPng())
  return { svg, png }
}
