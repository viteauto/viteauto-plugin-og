import { h } from './jsx'
import type { OgPageContext, SatoriElement } from './types'

export interface DefaultTemplateTheme {
  background: string
  foreground: string
  accent: string
  /** satori 字体族名（取自加载的第一个字体） */
  fontFamily: string
  siteName?: string
  logoDataUrl?: string
}

/**
 * 内置默认模板：
 * - 顶部 accent 色装饰条
 * - 主标题 64px，最多 3 行，超出省略
 * - 副标题 28px，降不透明度，最多 2 行
 * - 底部角落显示 siteName 与 logo
 * - 四周留白充足
 */
export function defaultTemplate(
  ctx: OgPageContext,
  theme: DefaultTemplateTheme,
): SatoriElement {
  const { title, description } = ctx

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        background: theme.background,
        color: theme.foreground,
        fontFamily: theme.fontFamily,
      }}
    >
      <div
        style={{
          display: 'flex',
          flexShrink: 0,
          width: '100%',
          height: 14,
          background: theme.accent,
        }}
      />
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          flexGrow: 1,
          justifyContent: 'center',
          padding: '64px 84px',
        }}
      >
        <div
          style={{
            display: 'flex',
            fontSize: 64,
            fontWeight: 700,
            lineHeight: 1.25,
            lineClamp: 3,
          }}
        >
          {title}
        </div>
        {description ? (
          <div
            style={{
              display: 'flex',
              marginTop: 28,
              fontSize: 28,
              lineHeight: 1.6,
              opacity: 0.65,
              lineClamp: 2,
            }}
          >
            {description}
          </div>
        ) : null}
      </div>
      <div
        style={{
          display: 'flex',
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 84px 56px',
        }}
      >
        <div
          style={{
            display: 'flex',
            fontSize: 26,
            fontWeight: 600,
            color: theme.accent,
          }}
        >
          {theme.siteName}
        </div>
        {theme.logoDataUrl ? (
          <img
            src={theme.logoDataUrl}
            width={52}
            height={52}
            style={{ borderRadius: 12 }}
          />
        ) : null}
      </div>
    </div>
  )
}
