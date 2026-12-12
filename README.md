# plugin-og

[![CI](https://github.com/viteauto/viteauto-plugin-og/actions/workflows/ci.yml/badge.svg)](https://github.com/viteauto/viteauto-plugin-og/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/plugin-og.svg)](https://www.npmjs.com/package/plugin-og)
[![license](https://img.shields.io/npm/l/plugin-og.svg)](https://github.com/viteauto/viteauto-plugin-og/blob/main/LICENSE)

在 **Vite 构建期** 自动为静态站点的每个 HTML 页面生成 Open Graph 分享卡片 PNG。

> 本项目由 **ViteAuto** 组织维护，是 ViteAuto 生态中的构建期工具之一。
> 包名：`plugin-og`（当前），`@viteauto/plugin-og` / `viteauto-plugin-og` 为后续发布的同源名称。

- 纯 Node 运行：使用 `satori` 把 HTML/CSS 渲染为 SVG，再用 `@resvg/resvg-js` 转 PNG，**不使用 Puppeteer / Playwright / 任何无头浏览器**
- 产物是静态 PNG，图片生成、元数据提取、HTML 回写全部在 `closeBundle` 钩子内完成
- 插件本身零运行时依赖，前端产物不包含任何 JS 代码
- 自动探测系统中文字体，中文开箱即用

## 目录结构

```
plugin-og/
├── package.json          # 包声明（peerDependencies: vite / satori / @resvg/resvg-js）
├── tsconfig.json         # TypeScript 配置（自定义 JSX 工厂 h）
├── tsup.config.ts        # tsup 打包配置（ESM + d.ts）
├── src/
│   ├── index.ts          # 插件主入口：钩子注册、配置合并、页面扫描、并发、回写、报告
│   ├── extract.ts        # HTML <head> 元数据提取与 og:image / twitter:image 注入
│   ├── render.ts         # satori → SVG → Resvg → PNG
│   ├── template.tsx      # 内置默认模板（极简 JSX 工厂，无 React 依赖）
│   ├── jsx.ts            # h() 工厂与最小 JSX 类型声明
│   ├── font.ts           # 字体加载（fs.readFile → ArrayBuffer）与系统中文字体探测
│   └── types.ts          # 全部 TypeScript 类型
└── dist/                 # 构建产物（npm 发布内容）
    ├── index.js
    └── index.d.ts
```

## 安装

`satori`、`@resvg/resvg-js`、`vite` 是 peerDependencies，需要安装在你的站点项目里（构建期依赖，不会打进浏览器产物）：

```bash
npm i -D plugin-og satori @resvg/resvg-js vite
```

在 `vite.config.ts` 中启用：

```ts
import { defineConfig } from 'vite'
import viteAutoOg from 'plugin-og'

export default defineConfig({
  plugins: [
    viteAutoOg({
      baseUrl: 'https://example.com',  // 必填
      siteName: '我的站点',
    }),
  ],
})
```

执行 `npm run build` 后，`dist/og/` 下会出现与页面路径对应的 PNG，例如 `dist/blog/foo.html` → `dist/og/blog-foo.png`，同时 HTML 的 `<head>` 中会被注入标准 meta（自动叠加 Vite `base` 子路径）：

```html
<meta property="og:image" content="https://example.com/og/blog-foo.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:image" content="https://example.com/og/blog-foo.png">
<meta name="twitter:card" content="summary_large_image">
```

## 内容缓存（watch 提速）

插件基于「页面元数据 + 全部渲染要素（尺寸 / 颜色 / 字体 / logo / 模板函数）」的内容哈希做增量缓存：内容未变化的页面在重建时直接复用上一次的 PNG（实测 3 页全命中仅 ~0.09s）。缓存清单存放在 `node_modules/.cache/plugin-og/`，不会污染构建产物；改标题、换配色、换字体、改模板都会精准失效对应页面。`cache: false` 可关闭。

## 配置项

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `baseUrl` | `string` | **必填** | 站点域名，用于拼接 `og:image` 绝对 URL，如 `https://example.com`；自动叠加 Vite `base` 子路径 |
| `outDir` | `string` | vite `build.outDir` | 覆盖构建输出目录（相对项目根或绝对路径），可脱离 vite 流程处理任意静态目录 |
| `width` | `number` | `1200` | 图片宽度 |
| `height` | `number` | `630` | 图片高度 |
| `outputDir` | `string` | `'og'` | 相对 `build.outDir` 的输出子目录 |
| `template` | `(ctx: { title, description, path }) => SatoriElement` | 内置模板 | 自定义模板函数，返回 satori 元素 |
| `background` | `string` | `'#ffffff'` | 背景色 |
| `foreground` | `string` | `'#111827'` | 主文字颜色 |
| `accent` | `string` | `'#6366f1'` | 强调色（顶部装饰条、站点名） |
| `siteName` | `string` | `''` | 显示在图片角落的站点名称 |
| `logo` | `string` | — | logo 图片路径（相对项目根目录），显示在右下角 |
| `fonts` | `OgFontEntry[]` | 自动探测 | 字体数组：`{ name, path, weight?, style? }` |
| `autoDetectFont` | `boolean` | `true` | 关闭后不再探测系统字体，完全以 `fonts` 为准 |
| `twitterCard` | `string \| false` | `'summary_large_image'` | 注入的 `twitter:card` 值，传 `false` 不注入；已有 `twitter:card` 时不会覆盖 |
| `cache` | `boolean` | `true` | 内容缓存：页面元数据与渲染配置未变化的页面重建时直接复用 PNG，watch 场景大幅提速 |
| `saveSvg` | `boolean` | `false` | 同时保存 satori 生成的 `.svg` 到输出目录，便于调试模板 |
| `quiet` | `boolean` | `false` | 静默模式：只输出警告/错误；全部命中缓存时连报告也不打印（CI 友好） |
| `include` | `string \| RegExp \| (string \| RegExp)[]` | — | 只处理匹配的页面路径（相对 `outDir`，如 `blog/foo.html`） |
| `exclude` | `string \| RegExp \| (string \| RegExp)[]` | — | 排除匹配的页面路径 |
| `concurrency` | `number` | `4` | 并发生成数量，避免 CPU 打满 |
| `dryRun` | `boolean` | `false` | 只打印将要生成的内容，不写任何文件 |

字符串过滤采用路径子串匹配（不区分大小写），正则按页面路径匹配。

## 完整示例

```ts
import path from 'node:path'
import { defineConfig } from 'vite'
import viteAutoOg from 'plugin-og'

export default defineConfig({
  plugins: [
    viteAutoOg({
      baseUrl: 'https://www.asoe.cn',
      width: 1200,
      height: 630,
      outputDir: 'og',
      background: '#0f172a',
      foreground: '#f8fafc',
      accent: '#38bdf8',
      siteName: '科技酱',
      logo: 'public/logo.png',
      include: [/^blog\//],
      exclude: 'draft.html',
      concurrency: 4,
      fonts: [
        {
          name: 'NotoSansSC',
          path: path.resolve('assets/fonts/NotoSansSC-Regular.ttf'),
          weight: 400,
        },
      ],
    }),
  ],
})
```

## 中文字体配置（重要）

satori 默认字体不包含中文，直接渲染中文会出现乱码（方块）。插件按以下顺序处理字体：

1. **配置了 `fonts`**：构建期用 `fs.readFile` 逐个读取字体文件并转成 `ArrayBuffer` 传给 satori：

   ```ts
   fonts: [
     { name: 'MyFont', path: '/absolute/path/SourceHanSansSC-Regular.otf', weight: 400 },
     { name: 'MyFont', path: '/absolute/path/SourceHanSansSC-Bold.otf', weight: 700 },
   ]
   ```

   `name` 是字体族名（模板里 `fontFamily` 会默认使用第一个字体的 `name`），`weight` 默认 `400`，`style` 默认 `'normal'`。文件不存在时会输出明确错误并跳过本次生成，**不会中断构建**。

2. **未配置 `fonts`**：自动探测常见系统中文字体，按顺序取第一个存在的：

   | 系统 | 候选路径 |
   | --- | --- |
   | Windows | `C:/Windows/Fonts/Deng.ttf`、`C:/Windows/Fonts/simhei.ttf`、`C:/Windows/Fonts/msyh.ttc`、`C:/Windows/Fonts/simsun.ttc` |
   | macOS | `/System/Library/Fonts/PingFang.ttc`、`Hiragino Sans GB.ttc`、`/Library/Fonts/Arial Unicode.ttf` |
   | Linux | `/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc`、`/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc`、文泉驿系列 |

   > 注意：部分 `.ttc`（TrueType Collection）字体可能无法被 satori 的字体解析器读取，建议优先显式指定 `.ttf` / `.otf` / `.woff` 文件（如思源黑体、阿里巴巴普惠体、Noto Sans SC 的单文件版本）。

3. **完全找不到字体**：终端输出醒目中文警告

   > 未找到中文字体，生成的图片可能出现乱码，请在配置中通过 fonts 指定字体文件路径

   随后自动回退探测西文字体（Arial / Segoe UI / Helvetica / DejaVu Sans）——纯英文站点可正常出图；若连西文字体也没有，则跳过本次生成并在报告中说明。构建始终不会中断。

## 测试

```bash
npm test          # 生成 PNG、注入标准 meta、跳过已有 og:image、缓存与 dryRun 断言
npm run test:pack # npm pack 真实 tarball → 全新目录 vite build → 断言非空 PNG
```

测试显式使用随仓库提交的开源字体 `tests/fonts/DejaVuSans.ttf`（许可证见同目录 `LICENSE-DejaVu.txt`），CI 全新检出环境无需系统字体即可完成端到端渲染断言。

## 更新记录

### 0.2.2

- CI 补齐 `npm test` 与 `npm pack` 冒烟（Node 20.x / 22.x 矩阵），并断言构建产物为非空 PNG
- 测试字体随仓库提交，CI 显式校验可读

### 0.2.1

- npm 首次公开发布版本（经 npm 分阶段发布审核后上线），内容与 0.2.0 一致
- `npm i -D plugin-og` 即可安装

### 0.2.0

- 修复页面图片同名冲突导致相互覆盖、URL 注入错位的问题（短哈希消歧）
- 新增内容缓存（默认开启），watch / 重复构建仅重画变化页
- 支持 Vite `base` 子路径部署，`og:image` URL 自动拼上 base
- 注入标准化 meta：`og:image:width` / `og:image:height` / `twitter:card`（不覆盖已有 twitter:card）
- 无中文字体时回退西文字体；无任何字体时快速失败并给出明确原因，不再逐页抛难懂错误
- 新增 `outDir`（任意静态目录）、`saveSvg`（调试）、`quiet`（CI）、`autoDetectFont` 选项
- 导出 `defineAutoOgOptions` 类型辅助函数

### 0.1.0

- 首个版本：closeBundle 扫描、satori + resvg 渲染、中文字体探测、默认模板、中文报告

## 自定义模板

模板函数只需返回 satori 可接受的元素对象 `{ type, props }`，无需引入 React：

```ts
viteAutoOg({
  baseUrl: 'https://example.com',
  template: ({ title, description, path }) => ({
    type: 'div',
    props: {
      style: {
        width: '100%', height: '100%', display: 'flex',
        alignItems: 'center', justifyContent: 'center',
        background: '#0f172a', color: '#f8fafc', fontSize: 56,
        fontFamily: 'NotoSansSC',
      },
      children: title,
    },
  }),
})
```

satori 的 CSS 子集要求：含多个子元素的容器必须设置 `display: 'flex'`；文字省略可用 `lineClamp`。内置模板已包含顶部装饰条、64px 三行截断标题、28px 两行截断副标题、角落站点名与 logo。

## 跳过规则

- 页面已有 `<meta property="og:image">` 且指向本地文件（相对路径、根路径、`data:`、或以 `baseUrl` 开头的绝对 URL，包括本插件上一次注入的 URL）→ 跳过，不覆盖用户自定义图，重复构建幂等。
- 指向外部域名的 `og:image` 会被替换：插件移除旧的 `og:image` / `twitter:image`，注入新生成的绝对 URL。
- `<head>` 缺失或元数据无法解析 → 输出警告并跳过该页面。
- 单个页面生成失败 → 记录错误后继续处理其他页面，不中断构建。

## 页面与文件名映射

`a/b.html → og/a-b.png`、`index.html → og/index.png`。当不同页面映射出同名文件时（如 `a-b.html` 与 `a/b.html` 都得到 `a-b.png`），插件自动对冲突页追加页面路径短哈希（`a-b-d57d5064.png`），保证一一对应、互不覆盖，注入的 URL 也随之同步。

## 终端报告

构建结束后输出中文统计：

```
[plugin-og] Open Graph 分享卡片生成报告
  共扫描页面：12
  成功生成：10 张
  跳过（已有自定义 og:image / 被过滤 / 解析失败）：2 个
  失败：0 个
  总耗时：2.62s（生成阶段 2.54s，平均每张 1271ms）
  输出目录：d:\project\dist\og
```

`dryRun: true` 时只列出「页面 → 图片绝对路径」映射，不写 PNG、不改写 HTML。

## 开发

```bash
npm install
npm run build       # tsup 打包到 dist/
npm run typecheck   # tsc --noEmit
```

## 许可证

MIT
