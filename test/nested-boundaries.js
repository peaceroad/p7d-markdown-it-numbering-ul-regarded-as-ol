import assert from 'node:assert/strict'
import MarkdownIt from 'markdown-it'
import attrs from 'markdown-it-attrs'
import plugin from '../index.js'
import { checkStructure } from './check-structure.js'

const plain = new MarkdownIt({ html: true })
const standard = new MarkdownIt({ html: true }).use(plugin)
const spans = new MarkdownIt({ html: true }).use(plugin, { alwaysMarkerSpan: true })
const counters = new MarkdownIt({ html: true }).use(plugin, { useCounterStyle: true })
const fixed = new MarkdownIt({ html: true }).use(plugin, { enableLiteralNumberingFix: true })

// Each bit adds a blank before a sibling at exactly one level. Verify
// paragraph ownership independently of the rendered HTML.
for (let mask = 0; mask < 8; mask++) {
  const gap = depth => mask & (1 << depth) ? '\n\n' : '\n'
  const src = '- 親\n  - 子\n    - 孫' + gap(2) + '    - 孫乙' + gap(1) + '  - 子乙' + gap(0) + '- 親乙'
  const tokens = standard.parse(src, {})
  checkStructure(tokens, src)
  assert.equal(standard.render(src), plain.render(src), src)
  for (const token of tokens.filter(t => t.tag === 'p')) {
    assert.equal(token.hidden, !(mask & (1 << (token.level / 2 - 1))), src)
  }
}

for (const src of [
  '- 親\n  - 子\n    - 孫\n\n      補足\n\n      追記\n\n    子へ戻る\n\n  親へ戻る\n- 次',
  '- 親\n  - 子\n    -\n    - 末\n  - 子乙\n- 次',
  '- 親\n\t- 子\n\t\t- 孫\n\t\t- 孫乙\n\t- 子乙\n- 次',
  '- 親\n  - 子\n    - > 引用\n      >\n      > - 引用内\n\n    > 引用へ戻る',
  '> - 親\n>   - 子\n>     - 孫\n>\n>       補足\n>   - 子乙',
  '- 親\n  - 子\n    - 孫\n\n      ~~~\n      本文\n      ~~~\n\n    子の続き',
  '- 親\n  - 子\n    - 孫\n\n      | 項目 |\n      | --- |\n      | 表 |',
  '- 親\n  - 子\n    - [リンク][ref]\n\n      [ref]: /docs\n- 次'
]) {
  const tokens = standard.parse(src, {})
  checkStructure(tokens, src)
  assert.ok(tokens.filter(t => t.type === 'bullet_list_open').length >= 3, src)
  assert.equal(standard.render(src), plain.render(src), src)
}

const html = '- 親\n  - 子\n    - 孫\n\n      <div>\n      本文\n      </div>'
assert.equal(standard.render(html), plain.render(html).replace('</div></li>', '</div>\n</li>'))

// An empty quote can include an unmarked blank in its source map. A
// literal quote marker on the final line is still part of the quote.
for (const body of ['>', '>\n>', '> >', '> 引用\n>', '> 引用\n>\n>', '> - 子\n>   >', '- >']) {
  for (const wrap of ['', '> ', '> > ']) {
    for (const gap of ['\n', '\n\n']) {
      const source = (prefix, indent) => wrap + prefix + '1. 先\n' + wrap + indent +
        body.replaceAll('\n', '\n' + wrap + indent) + gap.replace('\n\n', '\n' + wrap.trimEnd() + '\n') +
        wrap + prefix + '2. 次'
      const short = source('- ', '     ')
      const native = source('', '   ')
      for (const md of [standard, spans, counters]) {
        assert.equal(md.render(short), md.render(native), short)
        checkStructure(md.parse(short, {}), short)
      }
    }
  }
}

for (const prefix of ['- 親\n  ', '1. 親\n   ', '- ① 親\n  ']) {
  const indent = prefix.split('\n')[1]
  for (const blank of [true, false]) {
    const nested = bullet => {
      const quote = indent + ' '.repeat(bullet.length + 3) + '>'
      return prefix + bullet + '1. 甲\n' + quote + '\n' + (blank ? '' : quote) +
        '\n' + indent + bullet + '2) 乙'
    }
    assert.equal(standard.render(nested('- ')), standard.render(nested('')))
  }
}

// Exact alignment of grandchildren uses the block parser's tab stops.
for (const [prefix, indent] of [['', 8], ['> ', 6], ['> > ', 6]]) {
  const list = (a, b, width) => prefix + '- 親\n' + prefix + '  ' + a + '.\t子\n' +
    prefix + ' '.repeat(width) + b + '. 孫\n' + prefix + '  3. 子乙'
  const input = list(2, 3, indent)
  const shape = ts => ts.map(t => [t.type, t.level, t.map, t.hidden, t.content])
  assert.deepEqual(shape(fixed.parse(input, {})), shape(plain.parse(list(1, 1, indent), {})), input)
  assert.deepEqual(fixed.parse(input, {}).filter(t => t.tag === 'ol' && t.nesting === 1)
    .map(t => t.attrGet('start')), ['2', '3'])
  const off = list(2, 3, indent + 1)
  assert.equal(fixed.render(off), standard.render(off), off)
}

// A link definition after a possible cut must not escape an indented block.
const ref = '- 親\n  - 子\n    2. 孫\n\n        [x]: /link\n\n[x]'
assert.equal(fixed.render(ref), standard.render(ref))
assert.match(fixed.render(ref), /<pre><code>\[x\]: \/link/)

for (const first of [true, false]) {
  const md = new MarkdownIt()
  if (first) md.use(attrs)
  md.use(plugin)
  if (!first) md.use(attrs)
  const src = '- 親 {#parent}\n  - 子 {#child}\n    - 孫 {#leaf}\n    - 次'
  assert.equal(md.render(src), new MarkdownIt().use(attrs).render(src))
}
