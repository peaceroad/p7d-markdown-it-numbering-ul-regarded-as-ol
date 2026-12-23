// Deterministic comparisons kept out of the default, short regression run.
import assert from 'node:assert/strict'
import MarkdownIt from 'markdown-it'
import attrs from 'markdown-it-attrs'
import plugin from '../index.js'
import { checkStructure } from './check-structure.js'

function make(options, attributes, first = false) {
  const md = new MarkdownIt(attributes
    ? { html: true, breaks: true, linkify: true, typographer: true }
    : { html: true })
  if (attributes && first) md.use(attrs, attributes)
  if (options) md.use(plugin, options)
  if (attributes && !first) md.use(attrs, attributes)
  return md
}

const plain = make()
const standard = make({})
const numbered = [
  standard,
  make({ alwaysMarkerSpan: true, hasListStyleNone: true }),
  make({ useCounterStyle: true, alwaysMarkerSpan: true, hasListStyleNone: true })
]

function parse(md, source) {
  const env = {}
  const tokens = md.parse(source, env)
  checkStructure(tokens, source)
  return { tokens, html: md.renderer.render(tokens, md.options, env) }
}

function report(name, count, configurations) {
  assert.ok(count > 0)
  console.log(name + ' — ' + count + ' distinct inputs × ' + configurations + ' configurations')
}

function gaps(mask, index) {
  return mask & (1 << index) ? '\n\n' : '\n'
}

function indent(source, pad) {
  return source.replaceAll('\n', '\n' + pad).replace(/ +$/gm, '')
}

function* plainLists() {
  const blocks = [
    '孫', '孫\n続き', '孫\n\n補足\n\n追記', '孫\\\n改行', '孫\n\n> 引用\n>\n> 二段落目',
    '孫\n\n~~~js\nx = 7\n~~~', '孫\n\n    コード', '孫\n\n|列|\n|---|\n|表|', '孫の [資料][id]',
    '孫\n---', '孫 {.inner}', '孫 <em>テスト</em>', '孫\n\n# 小見出し',
    '孫\n\n**太字** と [リンク](/foo)\n\n追記', '孫\n\n例\n\n{.note #foot}', '孫\n\n<div>例</div>',
    '孫\n\nア、子の本文\n（イ）通常の行', '孫\n\nmail@example.org (c)'
  ]
  for (const [a, b, c] of ['---', '*+-', '+++']) {
    for (const pad of ['  ', '    ']) {
      const deep = pad + pad
      for (const block of blocks) {
        for (let mask = 0; mask < 32; mask++) {
          const gap = i => gaps(mask, i)
          yield a + ' 親' + gap(0) + pad + b + ' 子' + gap(1) + deep + c + ' ' +
            indent(block, deep + '  ') + gap(2) + deep + c + ' 孫2' + gap(3) +
            pad + b + ' 子2' + gap(4) + a + ' 親2' + (block.includes('[id]') ? '\n\n[id]: /doc' : '')
        }
      }
    }
  }

  for (const [a, b, c] of triples(['-', '*', '+'])) {
    for (const pad of ['  ', '\t']) {
      const deep = pad + pad
      const src = [
        a + ' 親', '', pad + '親の第2段落', '', pad + '親の第3段落', '',
        pad + b + ' 子', '', deep + '子の第2段落', '', deep + '子の第3段落', '',
        deep + c + ' 孫', '', deep + '  孫の第2段落', '', deep + '  孫の第3段落',
        deep + c + ' 孫2', '', deep + '子の末尾', pad + b + ' 子2', '', pad + '親の末尾', a + ' 親2'
      ].join('\n')
      yield src
      yield '> ' + src.replaceAll('\n', '\n> ')
    }
  }
}

function* triples(values) {
  for (const parent of values) {
    for (const child of values) {
      for (const grandchild of values) yield [parent, child, grandchild]
    }
  }
}

function checkOrdinaryLists() {
  const inputs = new Set(plainLists())
  const withAttrs = make(null, {})
  const modes = [
    [plain, standard],
    [withAttrs, make({}, {}, true)],
    [withAttrs, make({ descriptionList: true }, {}, true)],
    [withAttrs, make({ descriptionList: true, enableLiteralNumberingFix: true }, {})]
  ]
  const publicTokens = ts => JSON.stringify(ts, (key, value) => key.startsWith('_') ? undefined : value)
  for (const src of inputs) {
    for (const [host, pluginMd] of modes) {
      const expected = parse(host, src)
      const actual = parse(pluginMd, src)
      assert.ok(expected.tokens.some(t => t.tag === 'ul' && t.level >= 4), src)
      assert.equal(actual.html, expected.html, src)
      assert.equal(publicTokens(actual.tokens), publicTokens(expected.tokens), src)
    }
  }
  report('Ordinary lists vs markdown-it', inputs.size, modes.length)
}

// A native decimal marker takes three columns. An extended marker is
// inline content and therefore adds no columns to the Markdown bullet.
const kinds = ['bullet', 'native', 'short', 'circled']
const symbols = '①②③④⑤'
function marker(kind, n, native, split = false) {
  if (kind === 'bullet') return '- '
  if (kind === 'circled') return '- ' + symbols[n - 1] + ' '
  const prefix = kind === 'short' && !native ? '- ' : ''
  return prefix + n + (split ? ') ' : '. ')
}

function width(kind, mark) {
  return kind === 'circled' ? 2 : mark.length
}

function checkSplits() {
  const inputs = new Map()
  for (const types of triples(kinds)) {
    if (!types.includes('short')) continue
    for (let split = 0; split < 8; split++) {
      if (types.some((t, i) => (split & (1 << i)) && (t === 'bullet' || t === 'circled'))) continue
      for (let mask = 0; mask < 32; mask++) {
        function build(native, level = 0, pad = '') {
          const kind = types[level]
          const first = marker(kind, 1, native)
          const second = marker(kind, 2, native, split & (1 << level))
          const name = '親子孫'[level]
          const child = level === 2 ? '' : gaps(mask, level) +
            build(native, level + 1, pad + ' '.repeat(width(kind, first)))
          return pad + first + name + '甲' + child + gaps(mask, 4 - level) + pad + second + name + '乙'
        }
        inputs.set(build(false), build(true))
      }
    }
  }
  for (const [src, native] of inputs) compareShorthand(src, native)
  report('Mixed lists and delimiter changes', inputs.size, numbered.length)
}

function compareShorthand(src, native) {
  const blocks = ts => ts.filter(t => t.nesting).map(t => [t.type, t.level, t.hidden, t.map])
  for (const md of numbered) {
    const actual = parse(md, src)
    const expected = parse(md, native)
    assert.equal(actual.html, expected.html, src)
    assert.deepEqual(blocks(actual.tokens), blocks(expected.tokens), src)
  }
}

function checkCounters() {
  const rows = [[1, 1, 1], [1, 1, 3], [3, 5, 2], [1, 2, 2]]
  const inputs = new Map()
  for (const types of triples(kinds)) {
    for (const sequences of triples(rows)) {
      function build(native, level = 0, pad = '') {
        const kind = types[level]
        return sequences[level].map((n, i) => {
          const mark = marker(kind, n, native)
          const text = pad + mark + '親子孫'[level] + (i + 1)
          if (i !== 1 || level === 2) return text
          // Only a 1 can interrupt a paragraph without the recovery option.
          const gap = sequences[level + 1][0] === 1 ? '\n' : '\n\n'
          return text + gap + build(native, level + 1, pad + ' '.repeat(width(kind, mark)))
        }).join('\n')
      }
      inputs.set(build(false), { types, sequences, native: build(true) })
    }
  }

  for (const [src, { native, types, sequences }] of inputs) {
    for (const md of numbered) {
      const { tokens, html } = parse(md, src)
      if (src !== native) assert.equal(html, md.render(native), src)
      const stack = []
      const labels = []
      let lists = 0
      for (const t of tokens) {
        if (t.tag === 'ul' || t.tag === 'ol') {
          if (t.nesting < 0) {
            assert.equal(stack.pop().index, 3, src)
            continue
          }
          const kind = types[lists]
          const numbers = sequences[lists++]
          assert.equal(t.tag, kind === 'bullet' ? 'ul' : 'ol', src)
          stack.push({ kind, numbers, index: 0, next: Number(t.attrGet('start') ?? 1) })
        }
        if (t.type !== 'list_item_open') continue
        const list = stack.at(-1)
        const item = list.index++
        if (list.kind === 'bullet') continue
        const value = Number(t.attrGet('value') ?? list.next)
        const expected = list.numbers.every(v => v === 1) ? item + 1 : list.numbers[item]
        assert.equal(value, expected, src)
        list.next = value + 1
        if (md === numbered[2]) continue
        if (list.kind === 'circled') labels.push(symbols[value - 1])
        else if (md === numbered[1]) labels.push(value + '.')
      }
      assert.equal(lists, 3, src)
      const rendered = [...html.matchAll(/<span class="li-num" aria-hidden="true">([^<]*)<\/span>/g)]
      assert.deepEqual(rendered.map(m => m[1]), labels, src)
    }
  }
  report('Independent starts, restarts and spans', inputs.size, numbered.length)
}

// Keep native block ownership equivalent. An empty first number followed
// by a blank and text can belong to different blocks in the two syntaxes.
function checkBlockEndings() {
  const inputs = new Map()
  const endings = [
    '>', '>\n>', '>\n\n>', '> 引用\n>', '> >', '> >\n> >', '> - 子\n>   >', '- >', '- 子\n  >',
    '- 子\n  -', '-', '1.', '①', '章\n---', '章\n===', '### 題', '~~~\n例\n~~~',
    '| 列 |\n| --- |', '<div>例</div>', '[x]: /link', '- 1. 子\n     - 1. 孫\n\n     - 2) 孫'
  ]
  for (const block of endings) {
    for (const [parent, prefix, end] of [['', '', ''], ['- 親\n', '  ', '\n- 末'], ['1. 親\n', '   ', '\n2. 末']]) {
      for (const quoted of [false, true]) {
        for (const suffix of ['.', ')']) {
          for (let mask = 0; mask < 4; mask++) {
            const build = bullet => {
              const pad = ' '.repeat(bullet.length + 3)
              const pair = bullet + '1. 先' + gaps(mask, 0) + pad + indent(block, pad) +
                gaps(mask, 1) + bullet + '2' + suffix + ' 次'
              const src = parent + prefix + indent(pair, prefix) + end
              return quoted ? '> ' + src.replaceAll('\n', '\n> ').replace(/ +$/gm, '') : src
            }
            inputs.set(build('- '), build(''))
          }
        }
      }
    }
  }
  for (const [src, native] of inputs) compareShorthand(src, native)
  report('Final blocks, quotes and sibling gaps', inputs.size, numbered.length)
}

function checkIndentation() {
  const recovery = make({ enableLiteralNumberingFix: true })
  const inputs = new Set()
  const shape = ts => ts.map(t => [t.type, t.level, t.map, t.hidden, t.content])
  for (const prefix of ['', '> ', '> > ']) {
    for (const marker of ['2.', '2)', '20.', '1234)', '999999999.']) {
      for (const padding of [' ', '  ', '   ', '    ', '     ', '\t', ' \t', '\t ']) {
        for (let delta = -1; delta <= 4; delta++) {
          const lead = ' '.repeat(2 + delta)
          const first = lead.length + marker.length
          let column = first
          // The active blockquote adjusts the block state's tab offset.
          for (const char of padding) column += char === '\t' ? 4 - (column + (prefix ? 2 : 0)) % 4 : 1
          for (const extra of [0, 1]) {
            const src = prefix + '- 親\n' + prefix + lead + marker + padding + '子\n' +
              prefix + ' '.repeat(column + extra) + '3. 孫'
            inputs.add(src)
            const actual = parse(recovery, src)
            // A dedent terminates the bullet. The decimal then owns its
            // own paragraph and the next number can still interrupt it.
            if (delta > 3 || column - first > 4 || (delta >= 0 && extra && column + extra > 5)) {
              assert.equal(actual.html, standard.render(src), src)
              continue
            }
            const control = src.replace(marker, '1'.padStart(marker.length - 1, '0') + marker.at(-1))
              .replace('3. 孫', '1. 孫')
            assert.deepEqual(shape(actual.tokens), shape(plain.parse(control, {})), src)
          }
        }
      }
    }
  }
  report('Decimal recovery at indentation boundaries', inputs.size, 1)
}

function orderedAttributeSources(left, right) {
  const list = left + 'start=5 START=7 Start=8 CLASS=wide .wide .note' + right
  const item = left + 'value=4 VALUE=6 Value=9' + right
  const inputs = new Map()
  for (const kind of ['native', 'short', 'circled']) {
    const body = marker(kind, 3) + '甲\n' + marker(kind, 5) + '乙 ' + item
    const baseClass = kind === 'circled' ? 'ol-circled-decimal' : 'ol-decimal'
    for (const gap of ['\n', '\n\n']) {
      const src = body + gap + list
      inputs.set(src, baseClass)
      inputs.set('- **親**\n\n  ' + indent(src, '  '), baseClass)
    }
  }
  return inputs
}

// The host filters the original spelling before a later accepted value can
// replace a generated or earlier attribute. Compare both registration orders.
function checkOrderedAttributes() {
  let count = 0
  const filters = [
    [{}, '8', '9', ' wide note'],
    [{ allowedAttributes: ['start', 'value', 'class'] }, '5', '4', ' wide note'],
    [{ allowedAttributeValues: ['7', '6', 'wide'] }, '7', '6', ' wide'],
    [{ allowedAttributes: ['title'] }, '3', '5', '']
  ]
  const modes = [
    {}, { descriptionList: true }, { descriptionListWithDiv: true, descriptionListAttrs: 'parse' },
    { descriptionList: true, descriptionListAttrs: false }, { useCounterStyle: true }
  ]
  for (const [left, right] of [['{', '}'], ['[', ']'], ['BEGIN', 'END']]) {
    const inputs = orderedAttributeSources(left, right)
    count += inputs.size
    for (const [filter, start, value, classes] of filters) {
      const config = { ...filter, leftDelimiter: left, rightDelimiter: right }
      for (const options of modes) {
        for (const md of [make(options, config), make(options, config, true)]) {
          for (const [src, baseClass] of inputs) {
            const { tokens } = parse(md, src)
            const ol = tokens.find(t => t.type === 'ordered_list_open')
            const li = tokens.findLast(t => t.type === 'list_item_open')
            assert.equal(ol.attrGet('start'), start, src)
            assert.equal(li.attrGet('value'), value, src)
            assert.equal(ol.attrGet('class'), baseClass + classes, src)
            for (const t of [ol, li]) {
              const names = t.attrs.map(([name]) => name.toLowerCase())
              assert.equal(names.length, new Set(names).size, src)
              assert.ok(!Object.hasOwn(t, 'attrSet'), src)
            }
          }
        }
      }
    }
  }
  report('Ordered attribute overrides', count, filters.length * modes.length * 2)
}

function checkDescriptions() {
  const inputs = new Set()
  let count = 0
  for (const [left, right] of [['{', '}'], ['[', ']'], ['BEGIN', 'END']]) {
    const attr = value => left + value + right
    const modes = [['delegate', {}], ['delegate', { allowedAttributes: ['id'] }]]
    if (left === '{') modes.push(['parse', null], ['parse', {}], ['parse', { allowedAttributes: ['id'] }])
    for (const [descriptionListAttrs, attributes] of modes) {
      for (const descriptionListWithDiv of [true, false]) {
        const options = { descriptionList: true, descriptionListWithDiv, descriptionListAttrs }
        const delimiters = attributes && { ...attributes, leftDelimiter: left, rightDelimiter: right }
        const md = make(options, delimiters)
        const reversed = attributes && make(options, delimiters, true)
        for (const src of descriptionSources(attr)) {
          inputs.add(src)
          count++
          const { tokens, html } = parse(md, src)
          if (reversed) {
            const other = parse(reversed, src)
            assert.equal(html, other.html, src)
            assert.equal(JSON.stringify(tokens), JSON.stringify(other.tokens), src)
          }
          const leaf = src.includes('- **' + attr('名前')) ? 'dl' : src.includes('- 紙') ? 'ul' : 'ol'
          const expected = ['dl#list1', 'dt#first', 'dl#list2', 'dt#second', leaf + '#list3']
          if (leaf === 'dl') {
            expected.push('dt#third')
            assert.ok(html.includes(attr('名前')), src)
          }
          const tagged = tokens.filter(t => t.attrGet('id') !== null)
          assert.deepEqual(tagged.map(t => t.tag + '#' + t.attrGet('id')), expected, src)
          for (const n of [1, 2, 3]) {
            const classes = tagged[(n - 1) * 2].attrGet('class') ?? ''
            assert.equal(classes.split(' ').includes('c' + n), !attributes?.allowedAttributes, src)
          }
          assert.ok(!html.includes('<p></p>'), src)
          if (src.includes('子の末尾')) {
            assert.ok(html.includes('子の末尾') && html.includes('親の末尾'), src)
          }
        }
      }
    }
  }
  console.log('Description ownership — ' + inputs.size + ' distinct inputs, ' + count + ' cases')
}

function* descriptionSources(attr) {
  for (const br of ['\\\n', '  \n', '\n\n']) {
    const term = '- **' + attr('名前') + '** ' + attr('#third') + br + '      紙'
    for (const leaf of ['- 紙', '1. 紙', '- 1. 紙', '- ③ 紙', term]) {
      for (const gap of ['\n', '\n\n']) {
        const suffix = (pad, n) => '\n\n' + pad + attr('.c' + n) + gap + pad + attr('#list' + n)
        for (const resume of [false, true]) {
          const src = '- **親** ' + attr('#first') + br + '  - **子** ' + attr('#second') + br +
            '    ' + leaf + suffix('    ', 3) + (resume ? '\n\n    子の末尾' : '') +
            suffix('  ', 2) + (resume ? '\n\n  親の末尾' : '') + suffix('', 1)
          yield src
          yield '> ' + src.replaceAll('\n', '\n> ')
        }
      }
    }
  }
}

checkOrdinaryLists()
checkSplits()
checkCounters()
checkBlockEndings()
checkIndentation()
checkOrderedAttributes()
checkDescriptions()
