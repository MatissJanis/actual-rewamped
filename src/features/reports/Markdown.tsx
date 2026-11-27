import type { ReactNode } from 'react'

// A small Markdown renderer for dashboard notes: headings, paragraphs, nested lists, blockquotes, tables,
// rules, code, bold, italic, strikethrough and links. Everything becomes React nodes, so no HTML from a
// note (or from an imported dashboard) is ever injected, and images are shown as their alt text rather than fetched.
// ponytail: CommonMark's edge cases (lazy continuation, reference links, setext headings) are not handled.

function inline(text: string): ReactNode[] {
  return text.split(/(!\[[^\]]*\]\([^)]*\)|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*\s][^*]*\*|_[^_\s][^_]*_|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g).map((part, i) => {
    const image = /^!\[([^\]]*)\]\(/.exec(part)
    if (image) return image[1] ? `[image: ${image[1]}]` : '[image]'
    if (part.startsWith('**') && part.length > 4) return <strong key={i}>{inline(part.slice(2, -2))}</strong>
    if (part.startsWith('~~') && part.length > 4) return <del key={i}>{inline(part.slice(2, -2))}</del>
    if ((part.startsWith('*') || part.startsWith('_')) && part.length > 2 && part.endsWith(part[0])) return <em key={i}>{inline(part.slice(1, -1))}</em>
    if (part.startsWith('`') && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part)
    if (link) return /^https?:\/\//i.test(link[2]) ? <a key={i} href={link[2]} target="_blank" rel="noreferrer noopener">{inline(link[1])}</a> : link[1]
    return part
  })
}

const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/
const rule = /^\s*([-*_])(\s*\1){2,}\s*$/
const divider = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
const indent = (line: string) => line.length - line.trimStart().length

function blocks(lines: string[]): ReactNode[] {
  const out: ReactNode[] = []
  let i = 0
  const take = (while_: (line: string) => boolean) => {
    const from = i
    while (i < lines.length && while_(lines[i])) i++
    return lines.slice(from, i)
  }
  while (i < lines.length) {
    const line = lines[i]
    const key = out.length
    if (!line.trim()) i++
    else if (/^\s*```/.test(line)) {
      i++
      out.push(<pre key={key}><code>{take((l) => !/^\s*```/.test(l)).join('\n')}</code></pre>)
      i++
    } else if (/^\s*#{1,6}\s/.test(line)) {
      const [, marks, text] = /^\s*(#{1,6})\s+(.*?)\s*#*$/.exec(line)!
      out.push(marks.length <= 2 ? <h3 key={key}>{inline(text)}</h3> : <h4 key={key}>{inline(text)}</h4>)
      i++
    } else if (rule.test(line)) {
      out.push(<hr key={key} />)
      i++
    } else if (/^\s*>/.test(line)) {
      out.push(<blockquote key={key}>{blocks(take((l) => /^\s*>/.test(l)).map((l) => l.replace(/^\s*>\s?/, '')))}</blockquote>)
    } else if (line.includes('|') && i + 1 < lines.length && divider.test(lines[i + 1])) {
      const head = cells(line)
      const align = cells(lines[i + 1]).map((c) => (c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : undefined))
      i += 2
      const rows = take((l) => l.includes('|') && !!l.trim()).map(cells)
      out.push(
        <div key={key} role="region" aria-label="Table" tabIndex={0} style={{ overflowX: 'auto' }}>
          <table>
            <thead><tr>{head.map((c, j) => <th key={j} style={{ textAlign: align[j] }}>{inline(c)}</th>)}</tr></thead>
            <tbody>{rows.map((r, k) => <tr key={k}>{head.map((_, j) => <td key={j} style={{ textAlign: align[j] }}>{inline(r[j] ?? '')}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      )
    } else if (item.test(line)) {
      // a list runs while lines are items or indented under one; deeper lines belong to the item above them
      const base = indent(line)
      const ordered = /\d/.test(item.exec(line)![2])
      const body = take((l) => !!l.trim() && (item.test(l) || indent(l) > base) && indent(l) >= base)
      const items: { text: string; rest: string[] }[] = []
      for (const l of body) {
        const m = item.exec(l)
        if (m && indent(l) === base) items.push({ text: m[3], rest: [] })
        else items[items.length - 1]?.rest.push(l)
      }
      const List = ordered ? 'ol' : 'ul'
      out.push(
        <List key={key}>
          {items.map((it, k) => {
            const cut = Math.min(...it.rest.map(indent))
            return <li key={k}>{inline(it.text)}{it.rest.length > 0 && blocks(it.rest.map((l) => l.slice(cut)))}</li>
          })}
        </List>,
      )
    } else {
      const para = take((l, ) => !!l.trim() && !/^\s*(#{1,6}\s|>|```)/.test(l) && !item.test(l) && !rule.test(l))
      // a line that only looks like a block start (a lone "|" row, say) still has to be consumed
      if (!para.length) para.push(lines[i++])
      out.push(<p key={key}>{para.map((l, j) => [j > 0 && <br key={`b${j}`} />, ...inline(l.trim())])}</p>)
    }
  }
  return out
}

export function Markdown({ text }: { text: string }) {
  return blocks(text.replace(/\r\n?/g, '\n').split('\n'))
}
