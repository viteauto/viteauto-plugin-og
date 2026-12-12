import assert from 'node:assert/strict'
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { constants as FS_CONSTANTS } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import viteAutoOg from '../dist/index.js'

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const fontPath = path.join(root, 'tests/fonts/DejaVuSans.ttf')

async function exists(p) {
  try {
    await access(p, FS_CONSTANTS.F_OK)
    return true
  } catch {
    return false
  }
}

function assertPng(buf, label) {
  assert.ok(buf.length > 1000, `${label}: PNG 过小（${buf.length} 字节）`)
  assert.equal(
    buf.subarray(0, 8).toString('hex'),
    '89504e470d0a1a0a',
    `${label}: 不是有效 PNG 文件`,
  )
}

const plugins = (outDir, extra = {}) => {
  const plugin = viteAutoOg({
    baseUrl: 'https://example.com',
    siteName: 'CI 测试站',
    fonts: [{ name: 'ci-font', path: fontPath, weight: 400 }],
    quiet: true,
    ...extra,
  })
  plugin.configResolved({
    command: 'build',
    root,
    base: '/',
    build: { outDir: path.relative(root, outDir) },
  })
  return plugin
}

/* ---------- 0. 字体可读（CI 全新检出环境） ---------- */
await access(fontPath, FS_CONSTANTS.R_OK)
assert.ok((await readFile(fontPath)).byteLength > 100_000, '测试字体文件异常')
console.log('✓ 已提交字体可读：tests/fonts/DejaVuSans.ttf')

/* ---------- 1. 真实生成 PNG + 标准 meta 注入 + 跳过自定义图 ---------- */
const dir = path.join(root, 'tests/.tmp-run')
await rm(dir, { recursive: true, force: true })
await mkdir(dir, { recursive: true })
await writeFile(
  path.join(dir, 'index.html'),
  '<!doctype html><html><head><title>CI OG Test</title><meta name="description" content="CI smoke of plugin-og"></head><body></body></html>',
)
await writeFile(
  path.join(dir, 'custom.html'),
  '<!doctype html><html><head><title>Custom Cover</title><meta property="og:image" content="/assets/cover.png"></head><body></body></html>',
)

await plugins(dir).closeBundle()

const png = await readFile(path.join(dir, 'og/index.png'))
assertPng(png, 'index.png')
assert.equal(await exists(path.join(dir, 'og/custom.png')), false, '已有本地 og:image 的页面应跳过')

const html = await readFile(path.join(dir, 'index.html'), 'utf-8')
for (const fragment of [
  'property="og:image" content="https://example.com/og/index.png"',
  'property="og:image:width" content="1200"',
  'property="og:image:height" content="630"',
  'name="twitter:image" content="https://example.com/og/index.png"',
  'name="twitter:card" content="summary_large_image"',
]) {
  assert.ok(html.includes(fragment), `HTML 缺少注入：${fragment}`)
}
console.log('✓ 生成非空 PNG、注入标准 meta、跳过已有 og:image')

/* ---------- 2. 缓存命中 + 幂等（重复运行不叠加 meta） ---------- */
await plugins(dir).closeBundle()
const html2 = await readFile(path.join(dir, 'index.html'), 'utf-8')
assert.equal((html2.match(/property="og:image"/g) ?? []).length, 1, 'og:image 重复注入')
assert.equal((html2.match(/name="twitter:card"/g) ?? []).length, 1, 'twitter:card 重复注入')
assertPng(await readFile(path.join(dir, 'og/index.png')), 'cache-hit index.png')
console.log('✓ 缓存命中与重复运行幂等')

/* ---------- 3. dryRun 不写文件 ---------- */
const dryDir = path.join(root, 'tests/.tmp-dryrun')
await rm(dryDir, { recursive: true, force: true })
await mkdir(dryDir, { recursive: true })
await writeFile(
  path.join(dryDir, 'index.html'),
  '<!doctype html><html><head><title>Dry Run</title></head><body></body></html>',
)
await plugins(dryDir, { dryRun: true }).closeBundle()
assert.equal(await exists(path.join(dryDir, 'og')), false, 'dryRun 不应写图片')
console.log('✓ dryRun 不写文件')

await rm(dir, { recursive: true, force: true })
await rm(dryDir, { recursive: true, force: true })
console.log('npm test 全部通过')
