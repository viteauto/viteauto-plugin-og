import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { constants as FS_CONSTANTS } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const fontPath = path.join(root, 'tests/fonts/DejaVuSans.ttf')
const tmp = path.join(root, 'tests/.tmp-pack')

await access(fontPath, FS_CONSTANTS.R_OK)
await rm(tmp, { recursive: true, force: true })
await mkdir(path.join(tmp, 'node_modules/plugin-og'), { recursive: true })

/* ---------- 1. npm pack 真实产物 ---------- */
const packOutput = execFileSync('npm', ['pack', '--json', '--pack-destination', tmp], {
  cwd: root,
  encoding: 'utf-8',
  shell: process.platform === 'win32',
})
const [pkg] = JSON.parse(packOutput)
assert.equal(pkg.name, 'plugin-og')
assert.ok(pkg.filename.endsWith('.tgz'))
console.log(`✓ npm pack: ${pkg.filename}`)

await writeFile(
  path.join(tmp, 'package.json'),
  JSON.stringify({ name: 'pack-smoke', private: true, version: '1.0.0', type: 'module' }, null, 2),
)
execFileSync(
  'npm',
  ['install', path.join(tmp, pkg.filename), '--ignore-scripts', '--no-audit', '--no-fund', '--omit=peer'],
  {
    cwd: tmp,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  },
)

/* ---------- 2. 全新目录用 tarball 跑真实 vite build ---------- */
await writeFile(
  path.join(tmp, 'index.html'),
  '<!doctype html><html><head><title>Pack Smoke</title><meta name="description" content="tarball install smoke"></head><body></body></html>',
)
await writeFile(
  path.join(tmp, 'vite.config.mjs'),
  `import { defineConfig } from 'vite'
import viteAutoOg from 'plugin-og'

export default defineConfig({
  plugins: [viteAutoOg({
    baseUrl: 'https://example.com',
    siteName: 'Pack Smoke',
    fonts: [{ name: 'ci-font', path: ${JSON.stringify(fontPath)}, weight: 400 }],
    quiet: true,
  })],
})
`,
)

execFileSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build'], {
  cwd: tmp,
  stdio: 'inherit',
})

/* ---------- 3. 断言构建产物 PNG 非空 ---------- */
const png = await readFile(path.join(tmp, 'dist/og/index.png'))
assert.ok(png.length > 1000, `PNG 过小（${png.length} 字节）`)
assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', '不是有效 PNG')
const html = await readFile(path.join(tmp, 'dist/index.html'), 'utf-8')
assert.ok(html.includes('property="og:image" content="https://example.com/og/index.png"'))
console.log(`✓ npm pack 冒烟通过：非空 PNG ${png.length} 字节`)

await rm(tmp, { recursive: true, force: true })
