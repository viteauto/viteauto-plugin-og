import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  target: 'es2020',
  platform: 'node',
  splitting: false,
  external: ['vite', 'satori', '@resvg/resvg-js'],
  // satori 元素用极简 jsx 工厂（h）生成，避免引入 React 运行时
  // tsup 9 中 esbuildOptions 为回调函数，直接修改 esbuild 选项对象
  esbuildOptions: (options) => {
    options.jsx = 'transform'
    options.jsxFactory = 'h'
    options.jsxFragment = 'Fragment'
  },
})
