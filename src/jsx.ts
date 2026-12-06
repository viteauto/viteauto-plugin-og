/**
 * 极简 JSX 工厂：生成与 React 元素同构的纯对象（{ type, props }），
 * satori 只读取这两个字段，因此无需引入 React 运行时。
 * 与 tsup.config.ts / tsconfig.json 中的 jsxFactory: 'h' 配合使用。
 */
declare global {
  namespace JSX {
    type Element = { type: string; props: Record<string, unknown> }
    interface ElementChildrenAttribute {
      children?: unknown
    }
    interface IntrinsicElements {
      [elem: string]: Record<string, unknown>
    }
  }
}

export function h(
  type: string,
  props?: Record<string, unknown>,
  ...children: unknown[]
): { type: string; props: Record<string, unknown> } {
  const flat = children.flat(Infinity).filter(
    (c) => c !== undefined && c !== null && c !== false && c !== true,
  )
  return {
    type,
    props: {
      ...(props ?? {}),
      children: flat.length === 0 ? undefined : flat.length === 1 ? flat[0] : flat,
    },
  }
}

export function Fragment(props?: { children?: unknown }): unknown {
  return props?.children
}
