// The Markdown download of a ported runbook (the old dialog's "Markdown" format, for manual customisation). The old
// generator saved its template output before converting it to HTML; the ports write HTML, so this turns that HTML
// back into the same kind of Markdown: headings, paragraphs, nested lists, tables, quotes, fenced code, rules, and
// the form fields as the raw HTML the old templates had. It only handles the elements the ports write.

interface Node { tag: string; attrs: string; children: (Node | string)[] }

const VOID = new Set(['br', 'hr', 'img', 'meta']);

function parse(html: string): Node {
  const root: Node = { tag: 'root', attrs: '', children: [] };
  const stack: Node[] = [root];
  for (const token of html.match(/<[^>]+>|[^<]+/g) ?? []) {
    const top = stack[stack.length - 1]!;
    const close = /^<\/(\w+)/.exec(token);
    const open = /^<(\w+)([^>]*?)\/?>$/.exec(token);
    if (close) {
      const at = stack.map(node => node.tag).lastIndexOf(close[1]!.toLowerCase());
      if (at > 0) stack.length = at;
    } else if (open && !token.startsWith('<!')) {
      const node: Node = { tag: open[1]!.toLowerCase(), attrs: open[2] ?? '', children: [] };
      top.children.push(node);
      if (!VOID.has(node.tag) && !token.endsWith('/>')) stack.push(node);
    } else if (!token.startsWith('<')) {
      top.children.push(token);
    }
  }
  return root;
}

const decode = (text: string) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const text = (node: Node | string): string => typeof node === 'string' ? node : node.children.map(text).join('');
const attr = (node: Node, name: string) => new RegExp(`${name}="([^"]*)"`).exec(node.attrs)?.[1] ?? '';

/** Inline content: text, emphasis, code, links, images, line breaks, and form fields kept as HTML. */
function inline(nodes: (Node | string)[]): string {
  return nodes.map(node => {
    if (typeof node === 'string') return decode(node);
    const inner = inline(node.children);
    switch (node.tag) {
      case 'strong': return `**${inner}**`;
      case 'em': return `*${inner}*`;
      case 'code': return `\`${inner}\``;
      case 'a': return `[${inner}](${attr(node, 'href')})`;
      case 'img': return `![${attr(node, 'alt')}](${attr(node, 'src')})`;
      case 'br': return '  \n';
      case 'span': return `<span${node.attrs}>${inner}</span>`;
      default: return inner;
    }
  }).join('');
}

function list(node: Node, depth: number, ordered: boolean): string {
  const items = node.children.filter((child): child is Node => typeof child !== 'string' && child.tag === 'li');
  return items.map((item, i) => {
    const nested = item.children.filter((child): child is Node => typeof child !== 'string' && (child.tag === 'ul' || child.tag === 'ol'));
    const own = inline(item.children.filter(child => typeof child === 'string' || (child.tag !== 'ul' && child.tag !== 'ol')));
    return `${'  '.repeat(depth)}${ordered ? `${i + 1}.` : '-'} ${own}\n${nested.map(child => list(child, depth + 1, child.tag === 'ol')).join('')}`;
  }).join('');
}

function table(node: Node): string {
  const rows: string[][] = [];
  const walk = (n: Node) => {
    for (const child of n.children) {
      if (typeof child === 'string') continue;
      if (child.tag === 'tr') rows.push(child.children.filter((cell): cell is Node => typeof cell !== 'string').map(cell => inline(cell.children).replace(/\|/g, '\\|')));
      else walk(child);
    }
  };
  walk(node);
  if (!rows.length) return '';
  const [head, ...body] = rows;
  return [`| ${head!.join(' | ')} |`, `|${head!.map(() => '---').join('|')}|`, ...body.map(row => `| ${row.join(' | ')} |`)].join('\n') + '\n';
}

function blocks(nodes: (Node | string)[]): string {
  return nodes.map(node => {
    if (typeof node === 'string') return node.trim() ? `${decode(node.trim())}\n\n` : '';
    switch (node.tag) {
      case 'h1': case 'h2': case 'h3': case 'h4': return `${'#'.repeat(Number(node.tag[1]))} ${inline(node.children)}\n\n`;
      case 'p': return `${inline(node.children)}\n\n`;
      case 'ul': case 'ol': return `${list(node, 0, node.tag === 'ol')}\n`;
      case 'table': return `${table(node)}\n`;
      case 'hr': return '---\n\n';
      case 'blockquote': return blocks(node.children).trimEnd().split('\n').map(line => line ? `> ${line}` : '>').join('\n') + '\n\n';
      case 'pre': return `\`\`\`\n${decode(text(node)).replace(/\n$/, '')}\n\`\`\`\n\n`;
      case 'div': case 'section': case 'header': case 'footer': case 'body': case 'html': return blocks(node.children);
      case 'head': case 'style': case 'title': return '';
      default: return `${inline([node])}\n\n`;
    }
  }).join('');
}

/** The runbook's Markdown, from its HTML (the page around the body is left out, as the old Markdown had none). */
export function runbookMarkdown(html: string): string {
  const body = /<div class="container">([\s\S]*)<\/div><footer/.exec(html)?.[1] ?? html;
  return blocks(parse(body).children).replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
