// The pane draws its own scroll window, so its header stays in place and only
// the part under it moves. The surface does not say how tall a tree is once
// laid out, so this estimates the rows of a drawn tree, to know where the
// window may stop. It errs tall: a little empty space at the end is better than
// a last row out of reach. Pure, no `$`.

type Node = unknown

const textOf = (node: Node): string => {
  if (node === null || node === undefined || node === false || node === true) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object') {
    const el = node as { props?: { children?: Node; label?: string } }

    return textOf(el.props?.children) || (el.props?.label ?? '')
  }

  return ''
}

const childrenOf = (node: Node): Node[] => {
  const el = node as { props?: { children?: Node } }
  const kids = el.props?.children

  return (Array.isArray(kids) ? kids.flat(Infinity as 1) : [kids]).filter(k => k !== null && k !== undefined && k !== false && k !== true && k !== '')
}

const space = (v: unknown): number => (typeof v === 'number' ? v : v === 'xs' || v === 'sm' ? 1 : v === 'md' ? 1 : v === 'lg' || v === 'xl' ? 2 : 0)

/**
 * Rows a drawn tree takes at `columns` wide, roughly. `buttonRows` is how tall
 * a Button draws: 1 on the terminal, more where it is a native button.
 */
export const estimateRows = (node: Node, columns: number, buttonRows = 1): number => {
  if (node === null || node === undefined || node === false || node === true || node === '') return 0
  if (Array.isArray(node)) return node.reduce((n: number, child) => n + estimateRows(child, columns, buttonRows), 0)
  if (typeof node === 'string' || typeof node === 'number') return Math.max(1, Math.ceil(String(node).length / Math.max(1, columns)))
  const el = node as { type?: string; props?: Record<string, unknown> }
  const props = el.props ?? {}
  if (props.display === 'none' || props.position === 'absolute') return 0
  switch (el.type) {
    case 'Text': {
      const wraps = props.wrap === undefined || props.wrap === 'wrap'
      const rows = wraps ? Math.max(1, Math.ceil(textOf(node).length / Math.max(1, columns))) : 1

      return typeof props.maxLines === 'number' ? Math.min(rows, props.maxLines) : rows
    }
    case 'Button':
      return buttonRows
    case 'Svg':
      return Math.max(1, Math.ceil((typeof props.height === 'number' ? props.height : 16) / 18))
    case 'Box': {
      const kids = childrenOf(node)
      const pad = space(props.paddingY) * 2 + space(props.paddingTop) + space(props.paddingBottom) + space(props.padding) * 2
      const inner = Math.max(1, columns - space(props.paddingX) * 2 - space(props.paddingLeft) - space(props.paddingRight) - space(props.padding) * 2)
      if (props.flexDirection === 'row') return pad + kids.reduce((n: number, k) => Math.max(n, estimateRows(k, inner, buttonRows)), 0)
      const gap = space(props.gap ?? props.rowGap)
      const rows = kids.map(k => estimateRows(k, inner, buttonRows)).filter(n => n > 0)

      return pad + rows.reduce((n, r) => n + r, 0) + gap * Math.max(0, rows.length - 1)
    }
    default:
      return 1
  }
}

/** Where the window may stop: the last offset that still shows rows. */
export const lastOffset = (bodyRows: number, windowRows: number): number => Math.max(0, bodyRows - windowRows + 1)

/** The window's next offset after a move of `by` rows, kept between the top and `max`. */
export const nextOffset = (current: number, by: number, max: number): number => Math.max(0, Math.min(max, Math.min(current, max) + by))
