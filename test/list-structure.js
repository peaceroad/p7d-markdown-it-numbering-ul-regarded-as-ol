import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import mdit from 'markdown-it'
import attrs, { useUpstream } from './attrs.js'
import deflist from 'markdown-it-deflist'
import strongJa from '@peaceroad/markdown-it-strong-ja'
import cjkBreaks from '@peaceroad/markdown-it-cjk-breaks-mod'
import plugin from '../index.js'
import { processHtmlBlocks } from '../src/phase4-html-blocks.js'
import { compiledTypes, getSymbolForNumber, getTypeAttributes } from '../src/types-utility.js'
import { checkStructure } from './check-structure.js'

const md = mdit({ html: true }).use(plugin)
const raw = mdit({ html: true })
const spans = mdit().use(plugin, { alwaysMarkerSpan: true })

// An outer bullet starts a shorthand only on the same source line as the number.
const keepLists = mdit({ html: true }).use(plugin, { unremoveUlNest: true })
for (const src of [
  '-\n  1. 子甲\n  2. 子乙',
  '- 1. 甲\n-\n  2. 乙\n  3. 丙',
  '- [ref]: /url\n  1. 甲\n  2. 乙\n\n[ref]',
  '> -\n>   1) 甲\n>   2) 乙'
]) {
  assert.equal(md.render(src), keepLists.render(src), src)
  checkStructure(md.parse(src, {}), src)
}
for (const block of ['# heading', '<div>本文</div>', '> 引用', '~~~\n  ~~~']) {
  const short = '- 1. 親\n  ' + block + '\n- 2. 次'
  assert.equal(md.render(short), md.render(short.replaceAll('\n  ', '\n     ')), short)
}

for (const [input, numbers] of [
  ['1. First\n1. Second', [1, 2]],
  ['- 1. First\n    1. Child\n    1. Another\n- 5. Next', [1, 1, 2, 5]],
  ['- 1. First\n    5. Child\n- 2. Next', [1, 5, 2]],
  ['1. First\n1. Restart\n3. Third', [1, 1, 3]]
]) {
  const actual = Array.from(spans.render(input).matchAll(/>(\d+)\.<\/span>/g), m => Number(m[1]))
  assert.deepEqual(actual, numbers, input)
}

const mixed = '- 1. Number\n- - a. Letter'
assert.equal(md.render(mixed), mdit().use(plugin, { unremoveUlNest: true }).render(mixed))
for (const depth of [2, 3]) {
  const src = '- '.repeat(depth) + '1. Parent\n' + '- '.repeat(depth) + '2. Next'
  const tokens = md.parse(src, {})
  checkStructure(tokens, src)
  assert.equal(tokens[0].type, 'bullet_list_open')
  assert.equal(tokens.filter(t => t.type === 'ordered_list_open').length, 2)
  assert.equal(tokens.filter(t => t.type === 'bullet_list_open').length, depth === 2 ? 1 : 3)
}
assert.equal(md.render('- - 1. 甲\n- - 2. 乙'),
  '<ul>\n<li>\n<ol type="1" class="ol-decimal" data-marker-suffix=".">\n<li>甲</li>\n</ol>\n</li>\n' +
  '<li>\n<ol type="1" start="2" class="ol-decimal" data-marker-suffix=".">\n<li>乙</li>\n</ol>\n</li>\n</ul>\n')
assert.equal(md.render('- Parent\n  - 1. First\n  - 2. Next'), md.render('- Parent\n  1. First\n  2. Next'))
const restart = '- 3. Parent\n    1. Restart\n\n  Tail\n- 4. Next'
const restartTokens = md.parse(restart, {})
checkStructure(restartTokens, restart)
assert.deepEqual(restartTokens.filter(t => t.type === 'ordered_list_open').map(t => t.attrGet('start')), ['3', null])
assert.deepEqual(restartTokens.filter(t => t.type === 'inline').map(t => t.content), ['Parent', 'Restart', 'Tail', 'Next'])

const versions = '- 1. 1.2.3 の変更点\n- 1. 2.0.0 の変更点'
assert.equal(md.render(versions), md.render('1. 1.2.3 の変更点\n1. 2.0.0 の変更点'))
const filenames = '- - a. a.txt\n- - b. b.txt'
assert.equal(md.render(filenames), mdit().use(plugin, { unremoveUlNest: true }).render(filenames))
assert.match(md.render(filenames), /<li>a\.txt<\/li>/)
// A second, explicit bullet starts a list of its own. Converting that list
// must not promote any of its items into the outer bullet list.
const grouped = '- - ① 親\n  - ① 子甲\n  - ② 子乙\n- - ⑤ 次'
assert.equal(md.render(grouped),
  '<ul>\n<li>\n<ol role="list" class="ol-circled-decimal">\n' +
  '<li><span class="li-num" aria-hidden="true">①</span> 親</li>\n' +
  '<li value="1"><span class="li-num" aria-hidden="true">①</span> 子甲</li>\n' +
  '<li><span class="li-num" aria-hidden="true">②</span> 子乙</li>\n</ol>\n</li>\n' +
  '<li>\n<ol role="list" start="5" class="ol-circled-decimal">\n' +
  '<li><span class="li-num" aria-hidden="true">⑤</span> 次</li>\n</ol>\n</li>\n</ul>\n')
checkStructure(md.parse(grouped, {}), grouped)

// Ruling out the parent's first marker must leave its descendants eligible.
const unnumbered = '- 通常の項目\n  - （ア）子\n    - 🆉 孫\n- ② 本文'
const mixedLevels = md.parse(unnumbered, {})
checkStructure(mixedLevels, unnumbered)
assert.equal(mixedLevels[0].type, 'bullet_list_open')
assert.deepEqual(mixedLevels.filter(t => t.type === 'ordered_list_open').map(t => t._markerInfo.type),
  ['katakana', 'filled-squared-upper-latin'])
assert.match(md.render(unnumbered), /<li>② 本文<\/li>/)

const counter = mdit().use(plugin, { useCounterStyle: true })
for (const [src, values, kind, type] of [
  ['- ア、甲\n- ア、乙\n- ウ、丙', [1, 1, 3], 'katakana'],
  ['- ア、甲\n- イ、乙\n- エ、丙', [1, 2, 4], 'katakana'],
  ['- イ、甲\n- ロ、乙\n- ニ、丙', [1, 2, 4], 'katakana-iroha'],
  ['- ① 甲\n- ① 乙\n- ③ 丙', [1, 1, 3], 'circled-decimal'],
  ['- (1) 甲\n- (1) 乙\n- (3) 丙', [1, 1, 3], 'decimal'],
  ['- ⑳ 甲\n- ⑳ 乙', [20, 20], 'circled-decimal'],
  ['- a. 甲\n- i. 乙\n- k. 丙', [1, 9, 11], 'lower-latin', 'a'],
  ['- i. 甲\n- i. 乙\n- j. 丙', [9, 9, 10], 'lower-latin', 'a'],
  ['- i. 甲\n- j. 乙\n- i. 丙', [9, 10, 9], 'lower-latin', 'a'],
  ['- (I) 甲\n- (V) 乙\n- (Z) 丙', [9, 22, 26], 'upper-latin', 'A'],
  ['- i. 甲\n- v. 乙\n- x. 丙', [1, 5, 10], 'lower-roman', 'i'],
  ['- i. 甲\n- ii. 乙\n- iii. 丙', [1, 2, 3], 'lower-roman', 'i']
]) {
  for (const parser of [md, counter]) {
    const tokens = parser.parse(src, {})
    assert.equal(tokens[0].attrGet('class'), 'ol-' + kind, src)
    if (type) assert.equal(tokens[0].attrGet('type'), parser === md ? type : null, src)
    let next = Number(tokens[0].attrGet('start') ?? 1)
    const actual = tokens.filter(t => t.type === 'list_item_open').map(t => {
      const n = Number(t.attrGet('value') ?? next)
      next = n + 1
      return n
    })
    assert.deepEqual(actual, values, src)
  }
}
const labels = (parser, src) => Array.from(parser.render(src).matchAll(/aria-hidden="true">([^<]*)<\/span>/g), m => m[1])
for (const [first, second] of [['i.', 'ii.'], ['a)', 'b)'], ['(i)', '(ii)'], ['ア、', 'イ、'], ['①', '②']]) {
  const input = '- ' + first + '\t甲\n- ' + second + '\t乙'
  assert.equal(spans.render(input), spans.render(input.replaceAll('\t', ' ')), input)
}
assert.equal(counter.render('- ①\n\n  補足\n- ② 次'),
  '<ol class="ol-circled-decimal">\n<li>\n<p>補足</p>\n</li>\n<li>\n<p>次</p>\n</li>\n</ol>\n')
assert.match(counter.render('- ①  \n  補足\n- ② 次'), /<li><br>\n補足<\/li>/)
const markedCounter = mdit().use(plugin, { useCounterStyle: true })
markedCounter.core.ruler.before('numbering_ul_phases', 'keep_marker_attributes', state => {
  state.tokens.find(t => t.type === 'paragraph_open').attrSet('id', 'anchor')
})
assert.match(markedCounter.render('- ①\n\n  補足\n- ② 次'), /<p id="anchor"><\/p>\n<p>補足<\/p>/)
assert.match(md.render('- ①\n\n  補足\n- ② 次'), /<p><span [^>]+>①<\/span><\/p>/)

// Attribute-only marker paragraphs can become empty after curly_attributes.
for (const first of [true, false]) {
  for (const allowedAttributes of [[], ['class']]) {
    const parser = mdit()
    if (first) parser.use(attrs, { allowedAttributes })
    parser.use(plugin, { useCounterStyle: true })
    if (!first) parser.use(attrs, { allowedAttributes })
    const source = '- ① {#first}\n\n  補足\n- ② 次'
    const expected = counter.render(source.replace(' {#first}', ''))
    assert.equal(parser.render(source), allowedAttributes.length ? expected : expected.replace('<li>', '<li id="first">'))
    const tokens = parser.parse(source, {})
    checkStructure(tokens, source)
    assert.deepEqual(tokens.filter(t => t.tag === 'p').map(t => t.hidden), [true, true, false, false, false, false])
    assert.match(parser.render('- ①  \n  {#first}\n\n  補足'), /<p><br>\n<\/p>/)
    assert.match(parser.render('- ① ![図](x) {#first}\n\n  補足'), /<p><img src="x" alt="図"><\/p>/)
  }
}

for (const breaks of [false, true]) {
  const parser = mdit({ breaks }).use(plugin)
  const hard = parser.render('- ①  \n  　本文\n- ② 次')
  assert.match(hard, /①<\/span><br>\n　本文<\/li>/)
  const soft = parser.render('- ①\n  　本文\n- ② 次')
  assert.ok(soft.includes('①</span>' + (breaks ? '<br>' : '') + '\n　本文</li>'))
  assert.match(parser.render('- ア、甲\n- イ、乙'), /ア<\/span> 甲<\/li>/)
}
assert.match(md.render('- <div>\n  　　日本語\n  </div>'), /\n　　日本語\n/)

for (const parser of [md, spans, counter]) {
  for (const src of ['1.\n\n2. 乙', '1. 甲\n2.\n\n3. 丙', '1) 甲\n2)\n\n3) 丙', '1. 甲\n2.\n3. 丙']) {
    const shorthand = src.replace(/^(\d)/gm, '- $1')
    assert.equal(parser.render(shorthand), parser.render(src), shorthand)
  }
}

for (const input of ['- 1️⃣ 甲\n- 2️⃣ 乙', '- 1️⃣ 甲\n- 1️⃣ 乙']) {
  assert.deepEqual(labels(md, input), ['1️⃣', '2️⃣'])
}
assert.deepEqual(labels(md, '- 1⃣ 甲\n- 2⃣ 乙'), ['1⃣', '2⃣'])
assert.deepEqual(labels(md, '- 1️⃣ 甲\n- 3⃣ 乙'), ['1️⃣', '3⃣'])
assert.equal(md.render('- 1️ 甲'), raw.render('- 1️ 甲'))
assert.equal(md.render('- 1️⃣甲'), raw.render('- 1️⃣甲'))
for (const src of [
  '- １．５倍\n- １．２倍',
  '- ２０２６．１２．２０\n- ２０２６．１２．２１',
  '- １．２．３ の変更点',
  '- １．5倍\n- ２．通常'
]) {
  for (const parser of [md, spans, counter]) assert.equal(parser.render(src), raw.render(src), src)
}
assert.deepEqual(labels(md, '- １． ２０２６年\n- ２．　２０２７年の予定'), ['１', '２'])
assert.deepEqual(labels(md, '- １、２０２６年\n- ２、２０２７年'), ['１', '２'])
assert.deepEqual(labels(md, '- （１）２０２６年'), ['（１）'])
assert.match(md.render('- ①\\\n  本文\n- ② 次'), /①<\/span><br>\n本文/)
assert.equal(md.render('- ①\\本文'), raw.render('- ①\\本文'))
const wideNumbers = '- １９．十九\n- ２１．二十一\n- １２３．百二十三'
assert.deepEqual(labels(md, wideNumbers), ['１９', '２１', '１２３'])
assert.match(md.render(wideNumbers), /start="19"[\s\S]*?value="21"[\s\S]*?value="123"/)
assert.deepEqual(labels(md, '- （２１）甲\n- （２２）乙'), ['（２１）', '（２２）'])
assert.equal(md.render('- ９００７１９９２５４７４０９９３．大'), raw.render('- ９００７１９９２５４７４０９９３．大'))
assert.deepEqual(labels(md, Array(21).fill('- １．本文').join('\n')).slice(-2), ['２０', '２１'])

const longAlphabet = Array(26).fill('- i. 甲').concat('- j. 乙').join('\n')
assert.equal(md.parse(longAlphabet, {})[0].attrGet('type'), 'a')
assert.deepEqual(labels(spans, '- i. 甲\n- i. 乙\n- j. 丙'), ['i.', 'i.', 'j.'])
// Preserve the input when the browser cannot represent a start or value.
for (const n of ['2147483648', '9007199254740991', '9007199254740993', '9'.repeat(310)]) {
  for (const src of ['- ' + n + '. item', '- (2) first\n- (' + n + ') second']) {
    for (const parser of [md, spans, counter]) assert.equal(parser.render(src), raw.render(src))
  }
}
for (const src of ['- 2147483647. 甲\n- 2147483648. 乙', '- １．甲\n- ２１４７４８３６４８．乙']) {
  for (const parser of [md, spans, counter]) assert.equal(parser.render(src), raw.render(src))
}
assert.match(md.render('- (0002147483647) valid'), /start="2147483647"/)
assert.deepEqual(labels(md, '- ２１４７４８３６４７．甲'), ['２１４７４８３６４７'])

assert.deepEqual(labels(md, '- ア、甲\n- ア、乙\n- ウ、丙'), ['ア', 'ア', 'ウ'])
assert.deepEqual(labels(md, '- （ア） 項目A\n- （イ） 項目B'), ['（ア）', '（イ）'])
assert.deepEqual(labels(md, '- (α) A\n- (β) B'), ['(α)', '(β)'])
assert.deepEqual(labels(md, '- ①\n  甲\n- ②\n  乙'), ['①', '②'])
// After flattening there is one list. A gap in any direct item affects
// every sibling, including those before it, but not nested lists or quotes.
const paragraphVisibility = ts => ts.filter(t => t.tag === 'p').map(t => [t.type, t.level, t.hidden])
for (const [short, native] of [
  ['- 1. 甲\n- 1) 乙', '1. 甲\n1) 乙'],
  ['- 1. 甲\n\n- 3) 乙\n- 4) 丙\n- 1. 丁', '1. 甲\n\n3) 乙\n4) 丙\n1. 丁'],
  ['- 1) 甲\n- 1) 乙\n- 1. 丙\n\n- 1. 丁', '1) 甲\n1) 乙\n1. 丙\n\n1. 丁'],
  ['- 1. 甲\n\n     補足\n- 1) 乙\n- 1) 丙', '1. 甲\n\n   補足\n1) 乙\n1) 丙'],
  ['- 1. 親\n     - 子\n- 2) 次', '1. 親\n   - 子\n2) 次'],
  ['- 1. 親\n     - 1. 子甲\n\n     - 1. 子乙\n- 2. 次', '1. 親\n   1. 子甲\n\n   1. 子乙\n2. 次'],
  ['- 1. 親\n     - 1. 子甲\n\n     - 1) 子乙\n- 2. 次', '1. 親\n   1. 子甲\n\n   1) 子乙\n2. 次'],
  ['- 1. 親\n     - 1. 子\n          - 1. 孫\n- 2. 次\n     - 1. 末', '1. 親\n   1. 子\n      1. 孫\n2. 次\n   1. 末'],
  ['- 1. 親\n     - 1. 子\n- 本文', '- 1. 親\n     1. 子\n- 本文'],
  ['- 1. # 題\n     [r]: /link\n- 2. [次][r]', '1. # 題\n   [r]: /link\n2. [次][r]'],
  ['- 1. 次\n- 2. > 引用\n\n     [r]: /link', '1. 次\n2. > 引用\n\n   [r]: /link'],
  ['> - 1. # 題\n>      [r]: /link\n> - 2. [次][r]', '> 1. # 題\n>    [r]: /link\n> 2. [次][r]'],
  ['- 1. 親\n\n     補足\n- 2. 次', '1. 親\n\n   補足\n2. 次'],
  ['- 1. 甲\n- 2. 乙\n\n     - 子', '1. 甲\n2. 乙\n\n   - 子'],
  ['- 1. 甲\n- 2. 乙\n\n     > 引用\n- 3. 丙', '1. 甲\n2. 乙\n\n   > 引用\n3. 丙'],
  ['- 1. ### 題\n\n     > 引用\n- 2. 次', '1. ### 題\n\n   > 引用\n2. 次'],
  ['- 1. 題\n     ---\n- 2. 次', '1. 題\n   ---\n2. 次'],
  ['- 1. 題\n     ===\n- 2. 次', '1. 題\n   ===\n2. 次'],
  ['- 1. 題\n     ---\n\n- 2. 次', '1. 題\n   ---\n\n2. 次'],
  ['- 1. 先\n- 2. 題\n     ---\n     > 引用', '1. 先\n2. 題\n   ---\n   > 引用'],
  ['- 1. 親\n  ### 題\n\n  > 引用\n- 2. 次', '1. 親\n   ### 題\n\n   > 引用\n2. 次'],
  ['- 1. 親\n     - 子\n\n       追記\n- 2. 次', '1. 親\n   - 子\n\n     追記\n2. 次'],
  ['- 1. 親\n    1. 子甲\n\n    2. 子乙\n- 2. 次', '1. 親\n   1. 子甲\n\n   2. 子乙\n2. 次'],
  ['- 1. > 引用\n     >\n- 2. 次', '1. > 引用\n   >\n2. 次'],
  ['- 1. | 列 |\n     |---|\n- 2. 次', '1. | 列 |\n   |---|\n2. 次']
]) {
  const tokens = md.parse(short, {})
  checkStructure(tokens, short)
  assert.deepEqual(paragraphVisibility(tokens), paragraphVisibility(raw.parse(native, {})), short)
  assert.equal(md.render(short), md.render(native), short)
  assert.equal(spans.render(short), spans.render(native), short)
}
assert.equal(md.render('- 1. > 引用\n- 2. 次'), md.render('1. > 引用\n2. 次'))

// A child split puts the gap between two direct blocks of the parent.
for (const [parent, sibling, indent] of [
  ['1. 親', '2. 次', '   '], ['- 親', '- 次', '  '], ['- ① 親', '- ② 次', '  ']
]) {
  for (const gap of ['\n', '\n\n']) {
    for (const delimiter of ['.', ')']) {
      const inner = bullet => indent + bullet + '1. 甲' + gap + indent + bullet + '2' + delimiter + ' 乙'
      const group = bullet => parent + '\n' + inner(bullet)
      for (const reversed of [false, true]) {
        const list = bullet => reversed ? sibling + '\n' + group(bullet) : group(bullet) + '\n' + sibling
        const short = list('- ')
        const native = list('')
        const tokens = md.parse(short, {})
        checkStructure(tokens, short)
        assert.deepEqual(paragraphVisibility(tokens), paragraphVisibility(raw.parse(native, {})), short)
        assert.equal(tokens[0]._isLoose, gap === '\n\n' && delimiter === ')', short)
        for (const parser of [md, spans, counter]) assert.equal(parser.render(short), parser.render(native), short)
      }
    }
  }
}
const splitInQuote = '- 親\n  > - 1. 甲\n  >\n  > - 2) 乙\n- 次'
assert.equal(md.render(splitInQuote), md.render(splitInQuote.replaceAll('> - ', '> ')))
assert.match(md.render(splitInQuote), /<li>次<\/li>/)
// After an empty number, a paragraph following a blank line can still
// belong to the outer bullet. Flattening must keep that paragraph inside.
assert.equal(md.render('- 1.\n\n     補足\n- 2. 次'), md.render('1. 補足\n\n2. 次'))
const split = '- 1. 甲\n- 1. 乙\n\n- 1) 丙\n- 1) 丁\n- 8. 戊'
assert.deepEqual(labels(spans, split), ['1.', '2.', '1)', '2)', '8.'])
assert.deepEqual(md.parse(split, {}).filter(t => t.type === 'ordered_list_open').map(t => t.map),
  [[0, 3], [3, 5], [5, 6]])
assert.equal(keepLists.render(split).match(/<ul>/g).length, 1)
assert.deepEqual(labels(spans, '- ア、甲\n- （イ）乙'), ['ア、', '（イ）'])
assert.deepEqual(labels(spans, '- a. 甲\n- b) 乙'), ['a.', 'b)'])
for (const parser of [md, spans, counter, mdit().use(attrs).use(plugin), mdit().use(plugin).use(attrs)]) {
  const short = '- 1. 甲 {.first}\n- 1) 乙 {.second}\n\n{.last}'
  assert.equal(parser.render(short), parser.render(short.replaceAll('- 1', '1')))
  const nested = '- 親\n  - 1. 子\n  - 1) 次'
  assert.equal(parser.render(nested), parser.render('- 親\n  1. 子\n  1) 次'))
}
assert.match(md.render('- 1. # heading\n\n     追加\n- 2. 次'), /<h1>heading<\/h1>\n<p>追加<\/p>/)
assert.match(md.render('- 1. 親\n\n    - 子\n- 2. 次'), /<p>親<\/p>\n<ul>/)
assert.deepEqual(labels(md, Array(22).fill('- ① example').join('\n')).slice(-3), ['⑳', '21', '22'])
const hiddenMarkers = mdit({ html: true }).use(plugin, { alwaysMarkerSpan: true, hasListStyleNone: true })
for (const body of ['', '~~~\n   code\n   ~~~', '<div>html</div>', '- inner', '> quote']) {
  const src = '1. ' + body + '\n2. next'
  const tokens = hiddenMarkers.parse(src, {})
  checkStructure(tokens, src)
  assert.deepEqual(labels(hiddenMarkers, src), ['1.', '2.'], src)
  assert.equal(tokens[2].type, 'inline', src)
  assert.equal(tokens[2].level, 2, src)
}

for (const input of [
  '- a. First\n\n  b. Note\n\n- Plain',
  '- Plain\n\n  a. Note\n\n- b. Second',
  '- - inner\n\n  a. Note\n- b. Second',
  '- # a. Heading\n- b. Second'
]) assert.equal(md.render(input), raw.render(input), input)

const multi = '- ① 申請\n\n  ② は補足\n\n- ③ 承認'
assert.equal(md.render(multi),
  '<ol role="list" class="ol-circled-decimal">\n<li>\n' +
  '<p><span class="li-num" aria-hidden="true">①</span> 申請</p>\n<p>② は補足</p>\n</li>\n' +
  '<li value="3">\n<p><span class="li-num" aria-hidden="true">③</span> 承認</p>\n</li>\n</ol>\n')

for (const enabled of [false, true]) {
  const parser = mdit().use(plugin, { enableLiteralNumberingFix: enabled })
  const child = '- 1. 親A\n    5. 子\n- 2. 親B'
  assert.equal(parser.render(child),
    '<ol type="1" class="ol-decimal" data-marker-suffix=".">\n<li>親A\n' +
    '<ol type="1" start="5" class="ol-decimal" data-marker-suffix=".">\n<li>子</li>\n</ol>\n' +
    '</li>\n<li>親B</li>\n</ol>\n')
  const gap = '- 1. Parent\n    2. Child\n    1. Again\n- 5. Next'
  const parsed = parser.parse(gap, {})
  checkStructure(parsed, gap)
  const lists = parsed.filter(t => t.type === 'ordered_list_open')
  assert.deepEqual(lists.map(t => t._markerInfo.markers.map(m => m.number)), [[1, 5], [2, 1]])
  assert.deepEqual(lists.map(t => t.map), [[0, 4], [1, 3]])
  assert.match(parser.render(gap), /<li value="5">Next<\/li>/)

  // The fifth space makes this a continuation of the paragraph in "1. Parent".
  for (const input of [
    '- 1. Parent\n     2. Child\n- 5. Next',
    '- Top\n  - Parent\n      2. Child\n- Next',
    '> - Top\n>   - Parent\n>       2. Child'
  ]) {
    const tokens = parser.parse(input, {})
    checkStructure(tokens, input)
    const added = tokens.filter(t => t.type === 'ordered_list_open').length -
      md.parse(input, {}).filter(t => t.type === 'ordered_list_open').length
    assert.equal(added, enabled ? 1 : 0, input)
    assert.ok(parser.render(input).includes(enabled ? 'start="2"' : '2. Child'), input)
  }
  const code = '- Top\n  - Parent\n        2. Code'
  assert.equal(parser.render(code), raw.render(code))
}

const recovered = mdit({ html: true }).use(plugin, { enableLiteralNumberingFix: true })

// Only the plugin-created cuts are guarded. A native "1." is already a block.
for (const src of [
  '- 親 <em>備考\n    2. 参照</em>',
  '- 親 <span class="x"><b>注\n    2) 例</b></span>',
  '- 親\n    2. <EM>項目\n    3. 補足</EM>',
  '> - 親 <a href="/link">\n>     2. 参照</a>',
  '- 親\n    2. 子甲\n       補足\n    3. 子乙',
  '- 親\n    2. 子甲\n    3. 子乙\n       補足'
]) assert.equal(recovered.render(src), raw.render(src), src)

const escaped = mdit().use(plugin, { enableLiteralNumberingFix: true })
const htmlNote = '- 親 <em>備考\n    2. 参照</em>'
assert.equal(escaped.render(htmlNote), mdit().render(htmlNote))
assert.match(recovered.render('- 親 <em>備考</em>\n\n  説明\n    2. 子'), /<ol [^>]*start="2"/)
assert.match(recovered.render('- 親 <https://example.org>\n    2. 子'), /<ol [^>]*start="2"/)

// Extended markers only acquire list semantics in explicit Markdown bullets.
for (const [first, second, type] of [
  ['ア、子の長い項目', 'イ、別の長い項目', 'katakana'],
  ['ア、 子甲', 'イ、 子乙', 'katakana'],
  ['ア、　子甲', 'イ、　子乙', 'katakana'],
  ['ア）子甲', 'イ）子乙', 'katakana'],
  ['（ア）子甲', '（イ）子乙', 'katakana'],
  ['（ア） 子甲', '（イ） 子乙', 'katakana'],
  ['（ア）[書類](/a) 確認', '（イ）[提出](/b) 手順', 'katakana'],
  ['イ、書類（仮） 確認', 'ロ、提出', 'katakana-iroha'],
  ['② 子甲', '③ 子乙', 'circled-decimal'],
  ['一、 子甲', '二、 子乙', 'japanese-informal'],
  ['１． 子甲', '２． 子乙', 'fullwidth-decimal'],
  ['a. 子甲', 'b. 子乙', 'lower-latin'],
  ['i. 子甲', 'ii. 子乙', 'lower-roman'],
  ['(i) 子甲', '(ii) 子乙', 'lower-roman'],
  ['(2) 子甲', '(3) 子乙', 'decimal']
]) {
  const bare = '- 親\n    ' + first + '\n    ' + second
  for (const parser of [md, recovered]) {
    assert.equal(parser.render(bare), raw.render(bare), bare)
    for (const bullet of ['-', '*', '+']) {
      const input = '- 親\n    ' + bullet + ' ' + first + '\n    ' + bullet + ' ' + second
      const tokens = parser.parse(input, {})
      checkStructure(tokens, input)
      assert.equal(tokens[0].type, 'bullet_list_open')
      const ordered = tokens.filter(t => t.type === 'ordered_list_open')
      assert.equal(ordered.length, 1, input)
      assert.equal(ordered[0].attrGet('class'), 'ol-' + type, input)
    }
  }
}

for (const src of ['- (i)abc\n- (ii)def', '- ア)子甲\n- イ)子乙', '- ①子甲\n- ②子乙']) {
  assert.equal(recovered.render(src), raw.render(src), src)
}
for (const mark of ['ア、', 'ア）', '（ア）', 'ア．']) {
  for (const text of ['書類（案） 確認', '[申請](/a) 手続き', 'ver. 1.0', '本文、 補足']) {
    const source = ['ア', 'イ', 'ウ'].map(k => '- ' + mark.replace('ア', k) + text).join('\n')
    const list = md.parse(source, {})[0]
    assert.equal(list.attrGet('class'), 'ol-katakana', source)
    assert.deepEqual(list._markerInfo.markers.map(m => m.number), [1, 2, 3], source)
  }
}
assert.deepEqual(labels(md, '- ア、書類（案） 確認\n- ア、提出\n- ア、完了'), ['ア', 'イ', 'ウ'])

for (const [marker, number, suffix] of [
  ['2. ', 2, '.'], ['2) ', 2, ')'], ['02. ', 2, '.'], ['2.\t', 2, '.'],
  ['0. ', 0, '.'], ['123456789. ', 123456789, '.']
]) {
  const input = '- 親\n    ' + marker + '子'
  assert.equal(md.render(input), raw.render(input), input)
  const tokens = recovered.parse(input, {})
  checkStructure(tokens, input)
  const list = tokens.find(t => t.type === 'ordered_list_open')
  assert.equal(list.markup, suffix, input)
  assert.equal(list._markerInfo.markers[0].number, number, input)
}
for (const item of ['1234567890. 子', '2.　子', '2.子']) {
  const input = '- 親\n    ' + item
  assert.equal(recovered.render(input), raw.render(input), input)
}

for (const src of [
  '- 親\n    2. 子甲\n    a. 子乙',
  '- 親\n    2. 子甲\n    （イ）子乙',
  '- 親\n    ② 子甲\n    3) 子乙',
  '- 親\\\n    2. 子甲',
  '- 親  \n    2. 子甲',
  '- 親\n    2. 子甲  \n    補足',
  '- [手順](guide.md "目次\n    2. 申請")',
  '- [例](/doc "題(補足)\n    2. 参照")',
  '- [例](/doc(v2) "題\n    2. 参照")',
  '- **親の **注\n    2. 参照** 一覧**',
  '- *親 *注\n    2. 参照* 一覧*',
  '- 親\n    2. **甲 **乙\n    3. 丙** 丁**',
  '- ![絵](/img "図(1)\n    2. 説明")',
  '- 親 <!-- 下書き\n    2. 未公開\n    -->',
  '- 親\n    ② 子甲\n    1. 子乙',
  '- 親\n    ① 子甲\n    2. 子乙',
  '- 説明 \x60開始\n  2. 本文\n  終了\x60',
  '- 説明 **開始\n  2. 本文\n  終了**',
  '- 説明 _開始\n  2. 本文\n  終了_',
  '- 説明 ~~開始\n  2. 本文\n  終了~~',
  '- 説明 [開始\n  2. 本文\n  終了](/url)',
  '- 親\n  2. [開始\n  3. 本文\n  終了](/url)'
]) assert.equal(recovered.render(src), md.render(src), src)
assert.match(recovered.render('- 親  \n    補足\n    2. 子甲'), /親<br>\n補足\n<ol [^>]*start="2"/)
assert.match(recovered.render('- **親**\n  2. [子](/my_url)\n  3. \x60code\x60'), /<ol [^>]*start="2"/)

// The host determines whether a number immediately following a definition
// can start a new list. This changed between markdown-it 15.1 and 15.2.
for (const separator of ['\n', '\n\n']) {
  for (const number of ['1.', '2.']) {
    const input = '- [q]: /url' + separator + '  ' + number + ' [q]'
    const expected = raw.parse(input, {})
    for (const parser of [md, recovered]) {
      const result = parser.parse(input, {})
      assert.deepEqual(result.map(t => t.type), expected.map(t => t.type), input)
      assert.match(parser.render(input), /<a href="\/url">q<\/a>/, input)
    }
  }
}
// A recovered item must not turn text into a document-wide reference definition.
for (const child of [
  '  2. [注]: /x', '  2. 子\n  3) [注]: /x', '  2. > [注]: /x',
  '  2. - [注]: /x', '  2. [注]: /x\n  3. 次',
  '    2. 子\n\n       [注]: /x', '    2. 子\n       1. 孫\n       2. [注]: /x',
  '    2. 子\n       > 引用\n       3. [注]: /x', '    2. 子\n       # 見出し\n       [注]: /x'
]) {
  const input = '- 親\n' + child + '\n\n[注]: /y\n\n[注]'
  const env = {}
  assert.equal(recovered.render(input, env), md.render(input), input)
  assert.equal(env.references['注'].href, '/y')
}
for (const hr of ['***', '* * *', '___', '_ _ _', '- - -']) {
  const start = '- 親\n  2. 子\n  3. 次'
  assert.equal(recovered.render(start + '\n  ' + hr), recovered.render(start + '\n  * * *'))
}
for (const src of ['- 親\n  2. 子\n  ---', '- 親\n  2. 子\n  ===']) {
  assert.equal(recovered.render(src), md.render(src))
}
for (const body of ['[子](/x)', '[子](/x(v2) "図(1)")', '**強調** と *注*', '計算 10 * 2', '\x60*\x60 の意味', '\x60\x60a \x60*b\x60\x60']) {
  const input = '- 親\n  2. ' + body + '\n  3. 次'
  assert.match(recovered.render(input), /<ol [^>]*start="2"/, input)
}

// Let the normal inline rule handle continuation spaces and code-span newlines.
for (const breaks of [false, true]) {
  const parser = mdit({ breaks }).use(plugin, { descriptionList: true })
  const baseline = mdit({ breaks })
  for (const body of ['例 \x60a\n    b\x60', '説明\n  　字下げ', '　先頭\n  次', '説明  \n    次']) {
    const src = '- **用語**\n\n  ' + body
    const expected = parser.render(src)
    for (const sep of ['\\\n', '  \n', '\n\n']) {
      const input = '- **用語**' + sep + '  ' + body
      assert.equal(parser.render(input), expected, input)
      const codes = p => p.parse(input, {}).flatMap(t => t.children || [])
        .filter(t => t.type === 'code_inline').map(t => t.content)
      assert.deepEqual(codes(parser), codes(baseline))
    }
  }
  assert.match(parser.render('- **用語**\\\n  例 \x60a\n    b\x60'), /<code>a   b<\/code>/)
  assert.match(parser.render('- **用語**\\\n  説明\n  　字下げ'), /\n　字下げ<\/p>/)
  assert.match(parser.render('- **\x60**\x60 の仕様**\\\n  説明'), /<dt><code>\*\*<\/code> の仕様<\/dt>/)
  assert.equal(parser.render('- **前** と **後**\\\n  説明'), baseline.render('- **前** と **後**\\\n  説明'))
}

// Interpret the term with the host's configured inline rules, exactly once.
for (const order of ['plain', 'first', 'last']) {
  const parser = mdit()
  if (order === 'first') parser.use(strongJa)
  parser.use(plugin, { descriptionList: true })
  if (order === 'last') parser.use(strongJa)
  const baseline = order === 'plain' ? mdit() : mdit().use(strongJa)
  for (const br of ['  \n', '\\\n', '\n\n']) {
    for (const term of ['用語 *英語*', '*英語* 用語', '語 [a**b](/ref)', '語 \x60**\x60', '「用語」', '語 \\*\\* 例']) {
      const src = '- **' + term + '**' + br + '  説明'
      const expected = baseline.renderInline('**' + term + '**').replace(/^<strong>|<\/strong>$/g, '')
      assert.equal(parser.render(src), '<dl>\n<dt>' + expected + '</dt>\n<dd>\n<p>説明</p>\n</dd>\n</dl>\n', src)
      const termTokens = parser.parse(src, {}).find(t => t.type === 'inline').children
      assert.equal(termTokens[0].level, 0, src)
      assert.ok(termTokens.every(t => t.level >= 0))
    }
    for (const term of ['**前** と **後**', '***語***', '**語** 説明', '**前** **後**']) {
      const src = '- ' + term + br + '  説明'
      assert.equal(parser.render(src), baseline.render(src), src)
    }
  }
}

function withCompanions(order) {
  const parser = mdit()
  for (const rule of order) {
    if (rule === 's') parser.use(strongJa)
    if (rule === 'a') parser.use(attrs)
    if (rule === 'p') parser.use(plugin, { descriptionList: true })
    if (rule === 'c') parser.use(cjkBreaks, { either: true, normalizeSoftBreaks: true })
  }
  return parser
}

// A standalone attribute paragraph must disappear once the native list owns it.
function checkStepTarget(parser, order) {
  const tokens = parser.parse('3. First\n4. Next\n\n{#steps start=8}', {})
  const targets = tokens.filter(t => t.type === 'ordered_list_open' || (t.type === 'paragraph_open' && !t.hidden))
  assert.deepEqual(targets.map(t => [t.tag, t.attrGet('id'), t.attrGet('start')]), [['ol', 'steps', '8']], order)
}

// This Japanese punctuation boundary requires strong-ja's core repair.
const repairedTerm = '- **A*「見本」*日本**\\\n  説明'
const companionOrders = ['asp', 'aps', 'pas', 'psa', 'sap', 'spa']
assert.equal(mdit().use(plugin, { descriptionList: true }).render(repairedTerm), mdit().render(repairedTerm))
for (const order of ['sp', 'ps', ...companionOrders]) {
  const parser = withCompanions(order)
  assert.match(parser.render(repairedTerm), /<dt>A<em>「見本」<\/em>日本<\/dt>/, order)
  if (order.includes('a')) {
    checkStepTarget(parser, order)
    const withId = repairedTerm.replace('日本**', '日本** {#term}')
    assert.match(parser.render(withId), /<dt id="term">A<em>「見本」<\/em>日本<\/dt>/, order)

    const body = '- **語**\\\n  {name} の *例*'
    const tagged = parser.parse(body + '\n  {#group}', {})
    assert.equal(tagged[0].attrGet('id'), 'group', order)
    const description = tokens => tokens.filter(t => t.type === 'inline').at(-1)
    assert.deepEqual(description(tagged), description(parser.parse(body, {})), order)

    // With the fork, a new parent item ends the child's claim on attributes.
    // Upstream 5.0.1 can instead target the last list it opened.
    if (!useUpstream) {
      const base = '- ① 親\n  - ① 子\n- ② 次'
      for (const gap of ['\n', '\n\n']) {
        const input = base + gap + '{#steps start=8}'
        const tokens = parser.parse(input, {})
        const lists = tokens.filter(t => t.type === 'ordered_list_open')
        assert.deepEqual(lists.map(t => [t.attrGet('id'), t.attrGet('start')]), [['steps', '8'], [null, null]], order)
        assert.deepEqual(labels(parser, input), ['⑧', '①', '⑨'], order)
        assert.doesNotMatch(parser.render(input), /<p[ >]/, order)
      }
    }

    // A child list owns its attribute paragraph even when another rule adds
    // an empty text token. An unrelated attribute on the parent cannot change it.
    for (const marker of ['- ', '- ③ ']) {
      const src = '- **親**\n\n  ' + marker + '子\n\n  {#a ID=b #child START=8 start=6 START=4}'
      for (const suffix of ['', '\n\n{#outer}']) {
        const tokens = parser.parse(src + suffix, {})
        checkStructure(tokens, src + suffix)
        const child = tokens.find(t => t.attrGet('id') === 'child')
        assert.equal(child?.tag, marker === '- ' ? 'ul' : 'ol', order)
        assert.equal(child.attrGet('start'), '4', order)
        assert.equal(tokens[0].attrGet('id'), suffix ? 'outer' : null, order)
        assert.equal(tokens.filter(t => t.type === 'paragraph_open').length, 1, order)
        if (child.tag === 'ol') assert.match(parser.render(src + suffix), /④<\/span> 子/, order)
      }
    }
  }
}

// Insert CJK at each position. Compare host-owned behavior in the same order.
const cjkTerm = '- **A*「見本」*日本** {#term}\\\n  本文&#10;abc\n  次  \n  続き {#local}\n  {#group}'
const nestedSteps = '- **親**\n\n  - ① 手順\n    - ① 子\n  - ② 次\n\n  {#steps start=8}\n\n{#outer}'
for (const base of companionOrders) {
  for (let i = 0; i <= base.length; i++) {
    const order = base.slice(0, i) + 'c' + base.slice(i)
    const parser = withCompanions(order)
    const controlOrder = order.replace('p', '')
    const control = withCompanions(controlOrder)
    checkStepTarget(control, controlOrder)
    checkStepTarget(parser, order)

    // Preserve the decoded LF and the hard break. CJK removes only the soft break.
    assert.equal(parser.render(cjkTerm), '<dl id="group">\n<dt id="term">A<em>「見本」</em>日本</dt>\n' +
      '<dd>\n<p id="local">本文\nabc次<br>\n続き</p>\n</dd>\n</dl>\n', order)
    const body = control.render('*例*文\nabc')
    assert.equal(parser.render('- **語**\\\n  *例*文\n  abc'),
      '<dl>\n<dt>語</dt>\n<dd>\n' + body + '</dd>\n</dl>\n', order)

    const tokens = parser.parse(nestedSteps, {})
    checkStructure(tokens, nestedSteps)
    assert.equal(tokens[0].attrGet('id'), 'outer', order)
    const lists = tokens.filter(t => t.type === 'ordered_list_open')
    assert.deepEqual(lists.map(t => [t.attrGet('id'), t.attrGet('start')]), [['steps', '8'], [null, null]], order)
    assert.deepEqual(labels(parser, nestedSteps), ['⑧', '①', '⑨'], order)
  }
}

const noEmphasis = mdit().disable('emphasis')
const strongTerm = '- **語**\\\n  説明'
assert.equal(noEmphasis.use(plugin, { descriptionList: true }).render(strongTerm), mdit().disable('emphasis').render(strongTerm))
const once = mdit().use(plugin, { descriptionList: true })
let calls = 0
once.inline.ruler.before('text', 'count_term', (state, silent) => {
  if (!silent && state.pos === 0) calls++
  return false
})
assert.match(once.render('- **用語 *英語***\\\n  説明'), /^<dl>/)
assert.equal(calls, 1)
// Extra checks must be independent of the number of ordinary items.
// Count the active attrs rule, including isolated probes, without timing it.
for (const delimiters of [undefined, { leftDelimiter: '[', rightDelimiter: ']' }]) {
  const parser = mdit().use(plugin, { descriptionList: true }).use(attrs, delimiters)
  const rule = parser.core.ruler.__rules__.find(r => r.name === 'curly_attributes').fn
  let runs = 0
  let paragraphs = 0
  parser.core.ruler.at('curly_attributes', state => {
    runs++
    paragraphs = state.tokens.filter(t => t.type === 'paragraph_open').length
    rule(state)
  })
  const src = Array.from({ length: 32 }, (_, i) => delimiters
    ? '- **用語** [.term]\\\n  [名前] の説明\n  [.group]'
    : '- **用語** {#id' + i + ' title="語' + i + '"}\\\n  {名前} の説明' + i + '。\n  {.one}\n  {.two}'
  ).join('\n')
  const html = parser.render(src)
  assert.equal((html.match(/<dt /g) || []).length, 32)
  assert.equal(paragraphs, 32)
  if (delimiters) {
    assert.match(html, /^<dl class="group">\n<dt class="term">用語<\/dt>/)
    assert.ok(html.includes('<p>[名前] の説明</p>'))
    assert.ok(runs <= 4)
  } else {
    assert.match(html, /^<dl class="one two">/)
    assert.match(html, /<dt id="id31" title="語31">用語<\/dt>/)
    assert.ok(html.includes('<p>{名前} の説明31。</p>'))
    assert.ok(runs <= 2)
  }
}

for (const name of ['a', '文']) {
  const only = '- **語**\\\n  {' + name + '}'
  assert.match(mdit().use(plugin, { descriptionList: true }).use(attrs).render(only), /^<ul>/)
  assert.match(mdit().use(plugin, { descriptionList: true, descriptionListAttrs: false }).render(only), /^<dl>/)
}

// A successful custom attribute identifies the outer characters of the
// configured delimiter pair. Ordinary descriptions need no further probes.
for (const [left, right] of [['[', ']'], ['{{', '}}'], ['BEGIN', 'END']]) {
  const parser = mdit().use(attrs, { leftDelimiter: left, rightDelimiter: right })
    .use(plugin, { descriptionList: true })
  const input = Array.from({ length: 64 }, (_, i) =>
    '- **語** ' + left + '.term' + right + '\\\n  説明の本文' + i + '\n  ' + left + '.list' + right
  ).join('\n')
  const trailing = input.replaceAll(' ' + left + '.term' + right, '')
  const rule = parser.core.ruler.__rules__.find(r => r.name === 'curly_attributes').fn
  let probes = 0
  parser.core.ruler.at('curly_attributes', state => {
    if (state.src === input || state.src === trailing) {
      assert.equal(state.tokens.filter(t => t.type === 'paragraph_open').length, 64)
    }
    else probes++
    rule(state)
  })
  const html = parser.render(input)
  assert.match(html, /^<dl class="list">/)
  assert.equal(html.match(/<dt class="term">語<\/dt>/g).length, 64)
  assert.ok(probes <= 3, left + ' ' + probes)
  probes = 0
  assert.equal(parser.render(trailing), html.replaceAll(' class="term"', ''))
  assert.ok(probes <= 2, left + ' ' + probes)
}

// The term keeps its original inline boundary until the host has read
// attributes. Only a suffix outside the strong pair can target the dt.
for (const first of [true, false]) {
  for (const mode of ['delegate', 'parse', false]) {
    for (const [left, right] of [['{', '}'], ['[', ']'], ['BEGIN', 'END']]) {
      const delimiters = { leftDelimiter: left, rightDelimiter: right, allowedAttributes: ['id'] }
      const parser = mdit({ linkify: true, typographer: true })
      if (first) parser.use(attrs, delimiters)
      parser.use(plugin, { descriptionList: true, descriptionListAttrs: mode })
      if (!first) parser.use(attrs, delimiters)
      const literal = left + '名前' + right
      const id = left + '#inner' + right
      for (const br of ['\\\n', '  \n', '\n\n']) {
        const input = '- **' + literal + '**' + br + '  引数の名前'
        assert.ok(parser.render(input).includes('<dt>' + literal + '</dt>'))
        const term = '項目 ' + id + ' *注*'
        const source = '- **' + term + '**' + br + '  説明'
        const tokens = parser.parse(source, {})
        assert.ok(parser.render(source).includes('<dt>項目 ' + id + ' <em>注</em></dt>'))
        assert.deepEqual(tokens.find(t => t.type === 'inline').children.map(t => t.level), [0, 0, 1, 0])
        if (mode === false || (mode === 'parse' && left !== '{')) continue
        const marked = input.replace('**' + br, '** ' + left + '#term' + right + br)
        assert.ok(parser.render(marked).includes('<dt id="term">' + literal + '</dt>'))
      }
      const link = '- **[資料](url)' + id + ' ' + literal + '**\\\n  説明'
      assert.ok(parser.render(link).includes('<dt><a href="url" id="inner">資料</a> ' + literal + '</dt>'))
    }
  }
}

// A core rule may have inserted text on either side of the original term.
{
  const parser = mdit({ linkify: true }).use(plugin, { descriptionList: true }).use(attrs)
  parser.core.ruler.before('numbering_dl_attrs', 'decorate_term', state => {
    const inline = state.tokens.find(t => t.type === 'inline')
    const text = content => Object.assign(new state.Token('text', '', 0), { content })
    inline.children = [text('「'), ...inline.children, text('」')]
  })
  const html = parser.render('- **https://example.org {名前}**\\\n  例')
  assert.ok(html.includes('<dt>「<a href="https://example.org">https://example.org</a> {名前}」</dt>'))
}

// All attribute paragraphs following a nested list belong to that child
// until a real paragraph intervenes or the indentation changes.
for (const withDiv of [true, false]) {
  for (const [left, right] of [['{', '}'], ['[', ']'], ['BEGIN', 'END']]) {
    const options = { descriptionList: true, descriptionListWithDiv: withDiv }
    const group = name => left + name + right
    const delimiters = { leftDelimiter: left, rightDelimiter: right }
    const parsers = [
      mdit().use(attrs, delimiters).use(plugin, options),
      mdit().use(plugin, options).use(attrs, delimiters)
    ]
    if (left === '{') parsers.push(mdit().use(plugin, { ...options, descriptionListAttrs: 'parse' }))
    const child = '- **親**\n\n  - **子**\\\n    説明\n\n  '
    for (const parser of parsers) {
      for (const body of ['', '\n\n  続き']) {
        const suffix = body + '\n\n' + group('.outer')
        const input = child + group('.first') + '\n\n  ' + group('.second') + suffix
        const expected = parser.render(child + group('.first .second') + suffix)
        assert.match(expected, /^<dl class="outer">[\s\S]+<dl class="first second">/)
        assert.equal(parser.render(input), expected, input)
        checkStructure(parser.parse(input, {}), input)
      }
    }
    for (const mode of ['delegate', 'parse']) {
      for (const first of [true, false]) {
        const parser = mdit()
        const filter = { ...delimiters, allowedAttributes: ['id'] }
        if (first) parser.use(attrs, filter)
        parser.use(plugin, { ...options, descriptionListAttrs: mode })
        if (!first) parser.use(attrs, filter)
        parsers.push(parser)
      }
    }
    for (const parser of parsers) {
      for (const item of ['- 子', '1. 子', '- 1. 子', '- ① 子', '- **子**\\\n    説明']) {
        const prefix = '- **親**\n\n  ' + item + '\n\n  '
        for (const body of ['', '\n\n  続き ' + group('#local')]) {
          const suffix = body + '\n\n' + group('#parent')
          const expected = parser.render(prefix + group('.red .blue #child') + suffix)
          assert.match(expected, /^<dl id="parent">[\s\S]*?<(?:ol|ul|dl) [^>]*id="child">/)
          assert.doesNotMatch(expected, /<p[^>]*><\/p>/)
          for (const gap of ['\n  ', '\n\n  ']) {
            const input = prefix + group('.red') + gap + group('.blue') + '\n\n  ' + group('#child') + suffix
            assert.equal(parser.render(input), expected, input)
            checkStructure(parser.parse(input, {}), input)
          }
        }
      }
    }
  }
}

for (const withDiv of [true, false]) {
  const standalone = mdit().use(plugin, {
    descriptionList: true, descriptionListWithDiv: withDiv, descriptionListAttrs: 'parse'
  })
  const delegated = mdit().use(plugin, { descriptionList: true, descriptionListWithDiv: withDiv }).use(attrs)
  const numbered = '- **親**\n\n  - ③ 子\n\n  {.red}\n\n  {start=8 #child}\n\n{#parent}'
  for (const parser of [standalone, delegated]) {
    const html = parser.render(numbered)
    assert.equal(html, parser.render(numbered.replace('.red}\n\n  {start', '.red start')))
    assert.match(html, /^<dl id="parent">[\s\S]*<ol [^>]*start="8"[^>]*id="child">/)
    assert.deepEqual(labels(parser, numbered), ['⑧'])
  }
  for (const descriptionListAttrs of ['delegate', 'parse']) {
    const parser = mdit().use(plugin, { descriptionList: true, descriptionListWithDiv: withDiv, descriptionListAttrs })
      .use(attrs, { allowedAttributeValues: ['child', 'local', 'parent'] })
    const input = numbered.replace('\n\n{#parent}', '\n\n  続き {#local}\n\n{#parent}')
    const html = parser.render(input)
    assert.match(html, /^<dl id="parent">[\s\S]*<ol [^>]*start="3"[^>]*id="child">/)
    assert.match(html, /<\/ol>\n<p id="local">続き<\/p>/)
    assert.doesNotMatch(html, /\bred\b|<p><\/p>/)
    assert.deepEqual(labels(parser, input), ['③'])
  }
  for (const input of [
    '- **語**\\\n  本文\n  {.first}\n\n{.a} {.b}\n{.c}\n\n{#group}',
    '- **親**\\\n  - **子**\\\n    詳細\n    {.child}\n\n{.outer}',
    '- **親**\n\n  - **子**\\\n    詳細\n\n  {#child}\n\n{#outer}'
  ]) {
    assert.equal(standalone.render(input), delegated.render(input), input)
    checkStructure(standalone.parse(input, {}), input)
  }
  const intro = '- **語**\\\n  本文\n\n'
  const quoted = "- **語** {title='a}b'}\\\n  本文\n  {data-note='c{d'}"
  const quotedHtml = standalone.render(quoted)
  assert.match(quotedHtml, /^<dl data-note="c\{d">/)
  assert.match(quotedHtml, /<dt title="a\}b">語<\/dt>/)
  const childWithoutAttrs = '- **親**\n\n  - **子**\\\n    説明\n\n  {.note}'
  assert.match(mdit().use(plugin, { descriptionList: true }).render(childWithoutAttrs),
    /<\/dl>\n<p>\{\.note\}<\/p>/)
  for (const text of ['{例} を使う {#local}', '続き\n{.local}', '{{変数}}', '続き\n\n{.unrelated}']) {
    assert.equal(standalone.render(intro + text), standalone.render(intro) + mdit().render(text))
  }
  const parser = mdit().use(plugin, { descriptionList: true, descriptionListWithDiv: withDiv })
  for (const parent of ['- 親', '- a. 親', '1. 親', '- 1. 親']) {
    const indent = ' '.repeat(parent.indexOf('親'))
    const src = parent + '\n' + indent + '- **用語**\\\n' + indent + '  説明'
    checkStructure(parser.parse(src, {}), src)
    assert.match(parser.render(src), /<dl>[\s\S]*<dt>用語<\/dt>\n<dd>\n<p>説明<\/p>/, src)
  }
  const two = '- 親\n  - **子**\\\n    説明\n- 親2\n  - **子2**\\\n    説明'
  assert.equal(parser.render(two).match(/<dl>/g).length, 2)
}

// Two consecutive attribute-only lines are ambiguous across attrs releases.
// The child item and its list must follow the host, even after flattening.
{
  const tail = '\n    {.child-item}\n{.nested-list}'
  const item = useUpstream ? '<li class="child-item">Child\n</li>' : '<li>Child\n{.child-item}</li>'
  assert.equal(mdit().use(attrs).render('- Child' + tail), '<ul class="nested-list">\n' + item + '\n</ul>\n')
  const child = '<ol type="a" start="2" class="ol-lower-latin nested-list" data-marker-suffix=".">\n' + item + '\n</ol>'
  for (const unremoveUlNest of [true, false]) {
    for (const parser of [
      mdit().use(attrs).use(plugin, { unremoveUlNest }),
      mdit().use(plugin, { unremoveUlNest }).use(attrs)
    ]) {
      const html = parser.render('- 1. Parent\n    - b. Child' + tail)
      assert.ok(html.includes(child), html)
    }
  }
}

for (const order of ['before', 'after']) {
  for (const withDiv of [false, true]) {
    const make = (mode = 'delegate', filter) => {
      const parser = mdit()
      if (order === 'before') parser.use(attrs, filter)
      parser.use(plugin, { descriptionList: true, descriptionListWithDiv: withDiv, descriptionListAttrs: mode })
      if (order === 'after') parser.use(attrs, filter)
      return parser
    }
    const parser = make()

    for (const br of ['  \n', '\\\n', '\n\n']) {
      const base = '- **語**' + br + '  説明'
      for (const mode of ['delegate', 'parse']) {
        const d = make(mode)
        const expected = d.render(base + '\n  {.x}')
        assert.equal(d.render(base + '\\\n  {.x}'), expected)
        assert.equal(d.render(base + '  \n  {.x}'), expected)
        assert.match(d.render(base + '\n  {文 属性}'), /^<dl 文="" 属性="">/)
        assert.match(d.render(base + '\n  {.日本語}'), /^<dl class="日本語">/)
        assert.match(d.render(base + '\n  {data-和文="例"}'), /^<dl data-和文="例">/)
        assert.match(d.render(base + '\n  - 子\n\n  続き\n  {.末}'), /^<dl class="末">/)
        assert.match(d.render(base + '\n\n  {.中}\n\n  続き'), /<p class="中"><\/p>\n<p>続き<\/p>/)
        assert.match(d.render('- **語** {#見出し}' + br + '  説明'), /<dt id="見出し">語<\/dt>/)
        assert.match(d.render(base + '\n  {.x}\n\n  続き'), /<p class="x">説明<\/p>\n<p>続き<\/p>/)
        assert.match(d.render(base + '\n  {.x}\n\n  続き\n  {.y}'), /^<dl class="y">[\s\S]*<p class="x">説明<\/p>/)
      }
      const stacked = base + ' {.local}\n  {.group}'
      assert.match(parser.render(stacked), /^<dl class="group">[\s\S]*<p class="local">説明<\/p>/)
      assert.match(make('delegate', { allowedAttributes: ['id'] }).render(stacked), /<p>説明<\/p>/)
      assert.match(parser.render(base + ' {.local}\n  {.more}\n\n  続き'), /<p class="local more">説明<\/p>/)
      const options = { linkify: true, typographer: true }
      const custom = { leftDelimiter: '[', rightDelimiter: ']' }
      const host = mdit(options).use(attrs, custom)
      const linked = mdit(options)
      if (order === 'before') linked.use(attrs, custom)
      linked.use(plugin, { descriptionList: true, descriptionListWithDiv: withDiv })
      if (order === 'after') linked.use(attrs, custom)
      for (const tail of ['{title="a@example.org"}', '{title="(c)"}', '{title="a@example.org"}\n{title="(c)"}']) {
        for (const body of ['本文', '本文 {.local}']) {
          const content = body + '\n' + tail
          const src = '- **語**' + br + '  ' + content.replaceAll('\n', '\n  ')
          assert.ok(linked.render(src).includes(host.render(content).trim()), src)
        }
      }
      const alternate = make('delegate', { leftDelimiter: '[', rightDelimiter: ']' })
      assert.match(alternate.render(base + '\n  {.x}'), /<p>説明\n\{\.x\}<\/p>/)
      assert.equal(alternate.render(base + ' [.local]\n  [.group]'), parser.render(stacked))
      const filtered = make('delegate', { allowedAttributes: ['id'] })
      assert.equal(filtered.render(base + '\n  {.日本語}'), filtered.render(base))
      for (const value of ['A *B*', 'A \x60B\x60', '[A](/ref)']) {
        const line = '{title="' + value + '"}'
        const input = base + '\n  ' + line + '\n- **別**\\\n  定義\n  {.other}'
        const html = parser.render(input)
        assert.match(html, /^<dl class="other">/)
        assert.ok(html.includes('<p>説明\n' + mdit().renderInline(line) + '</p>'), html)
        assert.ok(html.endsWith('</dl>\n'))
        const mixed = input.replace('\n- **別**', '\n  {.group}\n- **別**')
        assert.equal(parser.render(mixed), html.replace('class="other"', 'class="group other"'))
        checkStructure(parser.parse(mixed, {}), mixed)
        checkStructure(parser.parse(input, {}), input)
      }
    }
    assert.match(parser.render('- ***term1* and *term2* combined**\n\n  説明'),
      /<dt><em>term1<\/em> and <em>term2<\/em> combined<\/dt>/)
    for (const term of ['** 語**', '**語 **', '**　語　**', '** **']) {
      const src = '- ' + term + '\\\n  説明'
      assert.equal(parser.render(src), mdit().render(src))
    }
    for (const list of ['- 項目', '1. 項目']) {
      const src = '- **用語**\n  ' + list
      assert.match(parser.render(src), /^<ul>/)
      for (const sep of ['  \n', '\\\n', '\n\n']) {
        assert.match(parser.render('- **用語**' + sep + '  ' + list), /^<dl>/)
      }
    }
    assert.match(parser.render('- **用語**\n\n  {.only}'), /^<ul>/)
    for (const br of ['  \n', '\\\n', '\n\n']) {
      const src = '- **用語**' + br + '  本文'
      for (const mode of ['delegate', 'parse']) {
        const d = make(mode)
        const html = d.render(src + '\n\n  {.x}')
        assert.match(html, /^<dl class="x">/)
        assert.doesNotMatch(html, /<p[^>]*><\/p>/)
        assert.match(d.render(src + '\n\n  詳細\n  {.x}\n\n{.y}'), /^<dl class="x y">/)
        assert.match(d.render(src + '\n  {.x}\n\n{.y}'), /^<dl class="x y">/)

        const lines = src + '\n  {.x}\n  {.y}'
        for (const innerBreak of ['\\\n', '  \n']) {
          assert.equal(d.render(src + '\n  {.x}' + innerBreak + '  {.y}'), d.render(lines))
        }
        const tokens = d.parse(lines, {})
        checkStructure(tokens, lines)
        assert.equal(d.render(lines), d.render(src + '\n  {.x .y}'))
        assert.match(d.render(lines), /^<dl class="x y">/)
        const start = br === '\n\n' ? 2 : 1
        assert.deepEqual(tokens.find(t => t.type === 'paragraph_open').map, [start, start + 1])
        const close = tokens.find(t => t.type === 'paragraph_close')
        if (br !== '\n\n') assert.deepEqual(close.map, [start, start + 1])
        assert.deepEqual(tokens.find(t => t.type === 'inline' && t.content === '本文').map, [start, start + 1])
      }
      const filtered = make('delegate', { allowedAttributes: ['id'] })
      assert.equal(filtered.render(src + '\n  {.ignore}'), filtered.render(src))
    }
    for (const extra of [undefined, { allowedAttributes: ['id'] }]) {
      const d = make('delegate', extra)
      const input = '- **語**\\\n  {.C++}'
      assert.equal(d.render(input), mdit().use(attrs, extra).render(input))
      assert.equal(d.render('- **語**\\\n  本文\n  {.a} {.b}'), d.render('- **語**\\\n  本文\n  {.a .b}'))
      assert.equal(d.render('- **語**\\\n  本文\n  {.a}{.b}'), d.render('- **語**\\\n  本文\n  {.a .b}'))
    }
    for (const mode of ['delegate', 'parse']) {
      const d = make(mode)
      assert.equal(d.render('- **語**\\\n  本文\n  {.a} {.b}\n  {.c}'), d.render('- **語**\\\n  本文\n  {.a .b .c}'))
      assert.match(d.render('- **語**\\\n  {.a} {.b}'), /^<ul>/)
    }
    assert.match(parser.render('- **語** {.C++}\\\n  定義'), /<dt class="C\+\+">語<\/dt>/)
    assert.match(parser.render('- **語**\\\n  定義\n  {title="a}b"}'), /^<dl title="a}b">/)
    const brackets = make('delegate', { leftDelimiter: '[', rightDelimiter: ']' })
    const external = '- **語**\\\n  本文\n\n'
    assert.equal(brackets.render(external + '　[.group]'), brackets.render(external + '[.group]'))
    const named = make('delegate', { leftDelimiter: 'BEGIN', rightDelimiter: 'END' })
    assert.equal(named.render(external + 'BEGIN.groupEND'), parser.render(external + '{.group}'))
    assert.equal(named.render('- **語** BEGIN.termEND\\\n  本文 BEGIN.localEND\n  BEGIN.groupEND'),
      parser.render('- **語** {.term}\\\n  本文 {.local}\n  {.group}'))
    const textLine = 'BEGINfooEND を使う BEGIN#localEND'
    for (const prefix of ['- **語**\\\n  説明\n  ', '- **語**\n\n  - 子\n\n  ', '- **語**\n\n  | 列 |\n  |---|\n\n  ']) {
      const expected = parser.render(prefix + '{foo} を使う {#local}').replace('{foo}', 'BEGINfooEND')
      assert.equal(named.render(prefix + textLine), expected)
    }
    const filtered = make('parse', { allowedAttributes: ['id'] })
    assert.equal(filtered.render(external + '{.omit}\n\n{#id}'), parser.render(external + '{#id}'))
    const inside = '- **用語** {.term #term}\\\n  本文 {.local}\n  {.group}'
    const delegated = make('delegate', { allowedAttributes: ['id'] })
    assert.match(filtered.render(inside), /^<dl class="group">[\s\S]*<dt class="term" id="term">/)
    assert.match(delegated.render(inside), /^<dl>[\s\S]*<dt id="term">/)
    for (const d of [filtered, delegated]) assert.match(d.render(inside), /<p>本文<\/p>/)
    assert.match(filtered.render('- **語**\n\n  - 子\n\n  {名前} を使う {#local}'),
      /<\/ul>\n<p id="local">\{名前\} を使う<\/p>/)
    assert.equal(parser.render(external + '続く段落 {.local}'), parser.render(external) + '<p class="local">続く段落</p>\n')
    assert.match(brackets.render('- **語** {.a} {.b}\\\n  説明'), /^<ul>/)
    assert.match(brackets.render('- **語** [.term]\\\n  説明\n  [.x]\n  [.y]'), /^<dl class="x y">[\s\S]*<dt class="term">語<\/dt>/)
    assert.match(brackets.render('- **語**\\\n  説明\n  {.a} {.b}'), /説明\n\{\.a\} \{\.b\}/)
    assert.match(brackets.render('- **語**\\\n  説明\n  {.x}\n  [.y]'), /^<dl class="y">[\s\S]*<p>説明\n\{\.x\}<\/p>/)
    assert.match(brackets.render('- **語**\\\n  説明\n  [.x]\n  {.y}'), /<p>説明\n\[\.x\]\n\{\.y\}<\/p>/)
    for (const list of ['- 子', '1. 子', '- ① 子', '- **子**\\\n    内容']) {
      const base = '- **語**\n\n  ' + list + '\n\n  '
      for (const filter of [undefined, { allowedAttributes: ['id'] }]) {
        const d = make('delegate', filter)
        const outer = base.trimEnd() + '\n\n'
        const combined = d.render(outer + '{.a .b #group}')
        assert.match(combined, /^<dl [^>]*id="group"/)
        assert.equal(d.render(outer + '{.a}\n\n{.b} {#group}'), combined)
        for (const sep of [' ', '', '\n', '\\\n', '  \n']) {
          const input = outer + '{.a}' + sep + '{.b #group}'
          assert.equal(d.render(input), combined, input)
          checkStructure(d.parse(input, {}), input)
        }
        for (const [left, right] of [['[', ']'], ['{{', '}}'], ['BEGIN', 'END']]) {
          const custom = make('delegate', { ...filter, leftDelimiter: left, rightDelimiter: right })
          // A multi-line group and the following single line share the same dl.
          const grouped = outer + left + '.a' + right + '\n' + left + '.b' + right + '\n\n' + left + '#group' + right
          assert.equal(custom.render(grouped), combined, grouped)
          checkStructure(custom.parse(grouped, {}), grouped)
          const child = left + '#child' + right
          assert.equal(custom.render(grouped.replace(outer, base + child + '\n\n')),
            d.render(base + '{#child}\n\n{.a .b #group}'))
          for (const prefix of [base, outer]) {
            const expected = custom.render(prefix + left + '.a .b #note' + right)
            const input = prefix + left + '.a' + right + '\n' + (prefix === base ? '  ' : '') + left + '.b #note' + right
            assert.equal(custom.render(input), expected, input)
            checkStructure(custom.parse(input, {}), input)
          }
        }
      }
      for (const literal of ['{{変数}}', '{#}']) {
        const input = base + literal + '\n  {.after}'
        const html = parser.render(input)
        assert.match(html, /^<dl class="after">/)
        assert.ok(html.includes('<p>' + literal + '</p>'), html)
        checkStructure(parser.parse(input, {}), input)
      }
      for (const filter of [undefined, { allowedAttributes: ['id'] }]) {
        const d = make('delegate', filter)
        for (const text of ['{{変数}}', '{名前} を使う {#local}', '{名前} と *強調* {.local}']) {
          const expected = mdit().use(attrs, filter).render(text)
          for (const tail of ['', '\n  {#group}']) {
            const src = base + text + tail
            const html = d.render(src)
            assert.ok(html.includes(expected + '</dd>'), html)
            assert.equal(html.startsWith('<dl id="group">'), !!tail)
            const tokens = d.parse(src, {})
            assert.equal(tokens.filter(t => t.type === 'inline').at(-1).content, text)
            checkStructure(tokens, src)
          }
        }
        const expected = d.render(base + '{.a .b #child}')
        assert.match(expected, /^<dl>/)
        assert.match(expected, /<(?:ul|ol|dl) [^>]*id="child"/)
        for (const sep of [' ', '', '\n  ', '\\\n  ', '  \n  ']) {
          const input = base + '{.a}' + sep + '{.b #child}'
          assert.equal(d.render(input), expected, input)
          checkStructure(d.parse(input, {}), input)
        }
      }
    }
    const template = '- **語**\\\n  説明\n  {{変数}}\n  {.group}'
    assert.match(parser.render(template), /^<dl class="group">[\s\S]*<p>説明\n\{\{変数\}\}<\/p>/)
    for (const sep of ['\\\n', '  \n', '\n\n']) {
      const input = '- **語**' + sep + '  説明\n  {{変数}}\n  {.group}'
      const builtin = make('parse')
      assert.equal(builtin.render(input), parser.render(input), input)
      checkStructure(builtin.parse(input, {}), input)
    }
    for (const block of ['- 子', '1. 子', '- ① 子', '| 列 |\n  |---|']) {
      for (const body of ['{{変数}}', '{名前} を使う {#local}']) {
        const input = '- **語**\n\n  ' + block + '\n\n  ' + body + '\n  {.group}'
        const builtin = make('parse')
        assert.equal(builtin.render(input), parser.render(input), input)
        const tokens = builtin.parse(input, {})
        assert.equal(tokens.filter(t => t.type === 'inline').at(-1).content, body)
        checkStructure(tokens, input)
        const disabled = make(false).render(input)
        assert.ok(disabled.includes(body.split(' ')[0]), disabled)
        assert.match(disabled, /^<dl>/)
      }
    }

    // With two attribute lines, the fork keeps the first in a paragraph
    // while upstream assigns it to the table. Preserve the host's choice.
    for (const filter of [undefined, { allowedAttributes: ['id'] }]) {
      const body = '| A | B |\n| --- | --- |\n| 1 | 2 |\n\n{.one}\n{.two}'
      const first = '- **表**\n\n  ' + body.replaceAll('\n', '\n  ')
      const pair = first + '\n- **次**\\\n  説明'
      const input = pair + '\n  {.next}'
      const d = make('delegate', filter)
      const expected = mdit().use(attrs, filter).render(body)
      assert.ok(d.render(first).includes('<dd>\n' + expected + '</dd>'))
      const html = d.render(input)
      assert.ok(html.startsWith(filter ? '<dl>' : '<dl class="next">'))
      assert.ok(html.includes('<dd>\n' + expected + '</dd>'))
      assert.match(html, /<dt>次<\/dt>\n<dd>\n<p>説明<\/p>/)
      checkStructure(d.parse(input, {}), input)
      const mixed = first.replace('{.two}', '{#first ID=last .tag .tag}')
      for (const mode of ['delegate', 'parse']) {
        const md = make(mode, filter)
        const canonical = useUpstream ? first : first.replace('{.two}', filter ? '{#first}' : '{#last .tag}')
        assert.equal(md.render(mixed), md.render(canonical), mixed)
        checkStructure(md.parse(mixed, {}), mixed)
      }
      const table = '- **語**\n\n  | 列 |\n  |---|\n\n  '
      for (const text of ['{{変数}}', '{名前} を説明 {#local}', '{名前} と *強調* {#local}']) {
        const expected = mdit().use(attrs, filter).render(text)
        const src = table + text
        assert.ok(d.render(src).includes('</table>\n' + expected), src)
        assert.equal(d.parse(src, {}).filter(t => t.type === 'inline').at(-1).content, text)
      }
      for (const line of ['{名前} を説明', '{{変数}}', '{名前} と *強調*']) {
        const source = table + line + '\n  {.x #group}'
        const output = d.render(source)
        assert.match(output, /^<dl [^>]*id="group"/)
        assert.equal(output.includes('class="x"'), !filter)
        assert.ok(output.includes('<table>\n'), output)
        assert.ok(output.includes('<p>' + mdit().renderInline(line) + '</p>'), output)
        checkStructure(d.parse(source, {}), source)
      }
    }
    const multi = make('parse').render('- **用語** {.a} {.b}\\\n  本文')
    assert.match(multi, /<dt class="a b">用語<\/dt>/)
    const lineMaps = parser.parse('- **用語**\\\n  本文\n  {.x}', {})
      .filter(t => ['dt_open', 'dd_open', 'paragraph_open', 'inline'].includes(t.type))
      .map(t => t.map)
    assert.deepEqual(lineMaps, [[0, 1], [0, 1], [1, 3], [1, 2], [1, 2]])
  }
}

// Descriptions may start with a native block when the term has a real separator.
for (const withDiv of [false, true]) {
  const parser = mdit().use(plugin, { descriptionList: true, descriptionListWithDiv: withDiv })
  for (const block of ['> 引用', '~~~js\n  x()\n  ~~~', '| A | B |\n  | - | - |\n  | a | b |']) {
    const first = '- **用語**'
    const term = first + '\n\n  ' + block
    const expected = parser.render(term)
    assert.match(expected, /<dt>用語<\/dt>\n<dd>\n<(blockquote|pre|table)>/)
    for (const sep of ['\\\n', '  \n', '\n\n']) {
      const src = first + sep + '  ' + block
      assert.equal(parser.render(src), expected, src)
      checkStructure(parser.parse(src, {}), src)
    }
    assert.match(parser.render(first + '\n  ' + block), /^<ul>/)
  }
  for (const block of ['>', '~~~\n  ~~~']) {
    assert.match(parser.render('- **用語**\n\n  ' + block), /^<ul>/)
  }
  assert.match(parser.render('- **用語**\n\n      code'), /<dd>\n<pre><code>code\n<\/code><\/pre>/)
}

// The active attribute parser determines whether any description text survives.
for (const attrsFirst of [false, true]) {
  for (const delimiters of [
    undefined, { leftDelimiter: '[', rightDelimiter: ']' }, { leftDelimiter: '{{', rightDelimiter: '}}' },
    { leftDelimiter: 'BEGIN', rightDelimiter: 'END' }
  ]) {
    const host = mdit({ breaks: true }).use(attrs, delimiters)
    const only = delimiters ? delimiters.leftDelimiter + '.note' + delimiters.rightDelimiter : '{.C++}'
    const literal = delimiters ? '{メモ}' : '{{変数}}'
    for (const mode of ['delegate', false]) {
      const parser = mdit({ breaks: true })
      if (attrsFirst) parser.use(attrs, delimiters)
      parser.use(plugin, { descriptionList: true, descriptionListAttrs: mode })
      if (!attrsFirst) parser.use(attrs, delimiters)
      for (const sep of ['\\\n', '  \n', '\n\n']) {
        const base = '- **語**' + sep + '  '
        for (const prefix of ['', '- **最初**\\\n  説明\n']) {
          const input = prefix + base + only
          assert.equal(parser.render(input), host.render(input), input)
        }
        for (const text of [literal, '本文\n  ' + literal]) {
          const input = base + text
          const html = parser.render(input)
          assert.match(html, /^<dl>/, input)
          assert.ok(html.includes(text.replace('\n  ', '<br>\n')), html)
          checkStructure(parser.parse(input, {}), input)
        }
      }
    }
  }
}

const externalDL = '用語\n: 解説\n\n{.box}'
for (const src of [externalDL, '用語\n: 解説\n\n    {.box}']) {
  const expected = mdit().use(deflist).use(attrs).render(src)
  assert.equal(mdit().use(plugin, { descriptionList: true }).use(deflist).use(attrs).render(src), expected)
  assert.equal(mdit().use(deflist).use(attrs).use(plugin, { descriptionList: true }).render(src), expected)
}
const manyClasses = Array.from({ length: 128 }, (_, i) => '- **語**\\\n  文\n  {.c' + i + ' .common}').join('\n')
const merged = mdit().use(plugin, { descriptionList: true, descriptionListAttrs: 'parse' }).parse(manyClasses, {})[0]
assert.deepEqual(merged.attrGet('class').split(' '), ['c0', 'common', ...Array.from({ length: 127 }, (_, i) => 'c' + (i + 1))])

// The opt-in only changes whether the paragraph can end. The native block
// parser must own the entire following list, including deeper blocks.
for (const block of [
  '  2. 子\n     1. 孫\n  3. 次',
  '  2. 子\n     1) 孫',
  '  2. 子\n     - 孫',
  '    2. 子甲\n       - 孫\n    3. 子乙',
  '  2. 子\n     > 引用',
  '  2. > 引用',
  '  2. # 見出し',
  '  2. 子\n     ~~~\n     code\n     ~~~',
  '  2. 子\n\n     補足',
  '  2. 子\n\n         コード'
]) {
  const src = '- 親\n' + block
  const native = '- 親\n\n' + block
  const nested = (parser, input) => parser.render(input).match(/<ol[\s\S]*<\/ol>/)?.[0]
  checkStructure(recovered.parse(src, {}), src)
  assert.ok(nested(md, native), native)
  assert.equal(nested(recovered, src), nested(md, native), src)
}
for (const src of [
  '段落\n2. 文章', '> 引用\n> 2. 文章', '- 親\n  > 引用\n  > 2. 文章',
  '- 親\n    2. 項目\n  続き', '- 親\n  2. 子\n  a. 文字', '- 親\n    2. 子\n      3. コード',
  '- 親\n  ~~~\n  2. コード\n  ~~~', '- 親\n\n      2. コード'
]) assert.equal(recovered.render(src), md.render(src), src)
const disabled = mdit().use(plugin, { enableLiteralNumberingFix: true }).disable('numbering_literal')
assert.equal(disabled.render('- 親\n  2. 子'), md.render('- 親\n  2. 子'))

const outerOrdered = '1. 親\n   2. 子\n2. 次'
assert.equal(recovered.render(outerOrdered), recovered.render('1. 親\n   1. 子\n2. 次')
  .replace('<li>親\n<ol type="1"', '<li>親\n<ol type="1" start="2"'))
const shallow = mdit({ maxNesting: 4 }).use(plugin, { enableLiteralNumberingFix: true })
assert.equal(shallow.render('- 親\n  2. 子'), md.render('- 親\n  2. 子'))

const shortIndent = '- 1. 親\n\n    2. 子\n    3. 子乙\n- 2. 次'
const fullIndent = shortIndent.replaceAll('\n    ', '\n     ')
for (const parser of [md, recovered, spans, counter]) {
  assert.equal(parser.render(shortIndent), parser.render(fullIndent))
  const loose = shortIndent.replace('子\n', '子\n\n')
  assert.equal(parser.render(loose), parser.render(loose.replaceAll('\n    ', '\n     ')))
}
assert.match(md.render(shortIndent), /<p>親<\/p>\n<ol [^>]+>\n<li>子<\/li>\n<li>子乙<\/li>/)
assert.match(md.render(shortIndent.replace('子\n', '子\n\n')), /<p>子<\/p>[\s\S]*<p>子乙<\/p>/)

// Native list maps include the blank line before a following paragraph.
for (const [source, maps, numbers] of [
  ['- Parent\n    2. First\n    3) Second', [[1, 2], [2, 3]], [[2], [3]]],
  ['- Parent\n    2. First\n   3. Second\n\n  Tail\n    4. Third', [[1, 4], [5, 6]], [[2, 3], [4]]],
  ['- Parent\n    2. First\n   3. Second\n  1. Again\n     2. Deep', [[1, 5], [4, 5]], [[2, 3, 1], [2]]],
  ['- Parent\n     2. First\n    3. Second\n   4) Third\n  5) Fourth', [[1, 3], [3, 5]], [[2, 3], [4, 5]]]
]) {
  const tokens = recovered.parse(source, {})
  checkStructure(tokens, source)
  const lists = tokens.filter(t => t.type === 'ordered_list_open')
  assert.deepEqual(lists.map(t => t.map), maps, source)
  assert.deepEqual(lists.map(t => t._markerInfo.markers.map(m => m.number)), numbers, source)
}

const siblings = '- Top\n' + Array.from({ length: 64 }, (_, i) =>
  '  - Parent ' + i + '\n      2. First\n      1. Next').join('\n')
const siblingTokens = recovered.parse(siblings, {})
checkStructure(siblingTokens, siblings)
assert.deepEqual(siblingTokens.filter(t => t.type === 'ordered_list_open').map(t => t.map),
  Array.from({ length: 64 }, (_, i) => [3 * i + 2, 3 * i + 4]))

// Rewriting markup after block parsing must not merge separate lists.
const adjacent = mdit().use(plugin, { enableLiteralNumberingFix: true })
adjacent.core.ruler.before('numbering_ul_phases', 'same_delimiter', state => {
  for (const token of state.tokens) {
    if (token.markup === ')') token.markup = '.'
  }
})
const fragments = '- Parent\n    2. First\n    1. Next\n    1) Last\n       3. Deep'
const joined = adjacent.parse(fragments, {})
checkStructure(joined, fragments)
assert.deepEqual(joined.filter(t => t.type === 'ordered_list_open').map(t => t.map), [[1, 3], [3, 5], [4, 5]])

const annotated = mdit().use(plugin, { enableLiteralNumberingFix: true })
annotated.core.ruler.before('numbering_ul_phases', 'annotate_paragraph', state => {
  const paragraph = state.tokens.find(t => t.type === 'paragraph_open')
  paragraph.attrSet('id', 'parent')
  paragraph.meta = { note: 'saved' }
})
const paragraphs = annotated.parse('- Parent\n    2. First\n\n  Tail', {}).filter(t => t.type === 'paragraph_open')
assert.deepEqual(paragraphs.map(t => t.attrGet('id')), ['parent', null, null])
assert.deepEqual(paragraphs.map(t => t.meta?.note), ['saved', undefined, undefined])

for (const [first, second] of [['2.', '3.'], ['20.', '30.'], ['2)', '3)']]) {
  for (const extra of [1, 2, 3]) {
    const child = '  ' + first + ' 子甲\n' + ' '.repeat(2 + extra) + second + ' 子乙'
    const src = '- 親\n' + child
    const tokens = recovered.parse(src, {})
    checkStructure(tokens, src)
    const items = tokens.filter(t => t.type === 'list_item_open')
    assert.equal(items.length, 3, src)
    assert.equal(items[2].level - items[1].level, extra >= first.length + 1 ? 2 : 0, src)
  }
}
for (const child of ['    2. 子甲\n    1. 子乙\n\n    2. 子丙', '    2. 子甲\n    1. 子乙\n    2. 子丙']) {
  const nested = (parser, src) => parser.render(src).match(/<ol[\s\S]*<\/ol>/)[0]
  assert.equal(nested(recovered, '- 親\n' + child), nested(md, '- 親\n\n' + child))
}
assert.equal(recovered.render('- 親 <em>備考</em>\n    2. 子'), raw.render('- 親 <em>備考</em>\n    2. 子'))

for (const [prefix, indent] of [
  ['-   ', '      '], ['-  1.  ', '       '], ['> -   ', '>       '],
  ['- ', ' \t '], ['-\t', '\t  '], ['-   ', '\t ']
]) {
  const src = prefix + '親\n' + indent + '2. 子'
  assert.match(recovered.render(src), /<ol [^>]*start="2"[^>]*>\n<li>子<\/li>/, src)
  assert.equal(recovered.render(prefix + '親\n' + indent + '    2. 子'),
    md.render(prefix + '親\n' + indent + '    2. 子'), src)
}

const codePadding = '- 親\n  2.     コード'
assert.equal(recovered.render(codePadding), md.render(codePadding))
const tabPadding = '- 親\n  2.\t子甲\n     3. 子乙'
assert.equal(recovered.render(tabPadding), recovered.render('- 親\n  2. 子甲\n  3. 子乙'))

for (const markers of ['2.', '20.', '22)']) {
  const indent = ' '.repeat(4 + markers.length + 1)
  const body = '    ' + markers + ' 子\n' + indent + '3. 孫\n' + indent + '4. 孫乙\n    5' + markers.at(-1) + ' 次'
  const source = '- 親\n' + body
  const list = s => recovered.render(s).match(/<ol[\s\S]*<\/ol>/)?.[0]
  assert.equal(list(source), list('- 親\n\n' + body))
  assert.equal(recovered.parse(source, {}).filter(t => t.type === 'ordered_list_open').length, 2)
}
const deep = '- Parent\n  2. Child\n     3. Deep'
const deepTokens = recovered.parse(deep, {})
checkStructure(deepTokens, deep)
assert.deepEqual(deepTokens.filter(t => t.type === 'ordered_list_open').map(t => t.map), [[1, 3], [2, 3]])
assert.deepEqual(deepTokens.filter(t => t.type === 'list_item_open').map(t => t.map), [[0, 3], [1, 3], [2, 3]])
assert.deepEqual(deepTokens.filter(t => t.type === 'inline').map(t => t.map), [[0, 1], [1, 2], [2, 3]])

for (const attrsFirst of [false, true]) {
  const dl = mdit()
  if (attrsFirst) dl.use(attrs)
  dl.use(plugin, { descriptionListWithDiv: true })
  if (!attrsFirst) dl.use(attrs)
  const desc = '  *word*, [link](/x), `code`'
  const term = '- **Term** {.term}'
  const expected = dl.render(term + '\n\n' + desc)
  assert.match(expected, /<em>word<\/em>, <a href="\/x">link<\/a>, <code>code<\/code>/)
  for (const br of ['  \n', '\\\n']) {
    const input = term + br + desc
    assert.equal(dl.render(input), expected)
    checkStructure(dl.parse(input, {}), input)
  }
  const sameLine = '- **Term** on the same line  \n  next'
  assert.equal(dl.render(sameLine), raw.render(sameLine))
  const nested = '- **Outer**\n\n  First\n\n  - **Inner**\\\n    Second\n    {.inner}'
  checkStructure(dl.parse(nested, {}), nested)
  assert.match(dl.render(nested), /<dl class="inner">/)
}

for (const tag of ['pre', 'textarea', 'script', 'style']) {
  const input = '- Item\n\n  <' + tag + '>\n    indented\n  </' + tag + '>'
  const htmlBlock = parser => parser.parse(input, {}).find(t => t.type === 'html_block').content.trimEnd()
  assert.equal(htmlBlock(md), htmlBlock(raw), tag)
}

for (const input of [
  '- <div style="white-space: pre">\n    甲\n      乙\n  </div>\n- 次',
  '- <div title="A\n    B">本文</div>\n- 次',
  '- 親\n  - 子\n\n    <div>\n        A\n    </div>\n'
]) assert.equal(md.render(input), raw.render(input), input)
for (const level of [2, 3]) {
  const block = { type: 'html_block', level, content: '  <div>\n \n\n\t one\n    two\n　　three\n  </div>' }
  const expected = block.content + '\n'
  processHtmlBlocks({ tokens: [{ type: 'list_item_open', level: 1 }, block, { type: 'list_item_close' }] })
  assert.equal(block.content, expected)
}

for (const body of ['**強調**', '*斜体*', '~~削除~~', '[リンク](/link)', '\x60例\x60', '<em>文</em>']) {
  assert.ok(md.render('- ① ' + body).includes('①</span> ' + raw.renderInline(body)), body)
}

// Attribute filters and the final HTML counter decide which number is visible.
// Compare with native lists: 5.0.1 targets the last list opener, while
// newer rules may use the list containing the current item.
const listHost = mdit().use(attrs)
function targetsParent(src) {
  const lists = listHost.parse(src + '\n{.target}', {}).filter(t => t.tag === 'ol' || t.tag === 'ul')
  const owners = lists.filter(t => t.attrGet('class') === 'target')
  assert.equal(owners.length, 1)
  return owners[0] === lists[0]
}
const parentAfterOrdered = targetsParent('1. 親\n   1. 子\n2. 次')
const parentAfterBullet = targetsParent('1. 親\n   - 子\n2. 次')
const bulletAfterOrdered = targetsParent('- 親\n  1. 子\n- 次')
for (const order of ['before', 'after']) {
  const make = (options = {}, attrsOptions) => {
    const parser = mdit()
    if (order === 'before') parser.use(attrs, attrsOptions)
    parser.use(plugin, options)
    if (order === 'after') parser.use(attrs, attrsOptions)
    return parser
  }
  assert.match(make().render('- ① {#first}'), /①<\/span><\/li>/)
  const numbered = make()
  // Exercise the no-blank-line variants of the nested list fixtures.
  for (const [first, next, group] of [
    ['- 1. Parent {.parent-item}\n    - a. Child one {.child-red}\n    - b. Child two {.child-blue}',
      '- 2. Another parent', '{.parent-list data-level="1"}'],
    ['- a. Top level alpha {.top-item}\n    - 1. Nested decimal\n    - 2. Second nested',
      '- b. Second alpha', '{.main-alpha}']
  ]) {
    const src = first + '\n' + next + '\n' + group
    const explicit = parentAfterOrdered
      ? first + '\n' + next + '\n\n' + group
      : first + '\n    ' + group + '\n' + next
    assert.equal(numbered.render(src), numbered.render(explicit), src)
    checkStructure(numbered.parse(src, {}), src)
  }
  const reversed = '- ① 甲\n- ② 乙\n- ③ 丙\n{reversed}'
  assert.deepEqual(labels(numbered, reversed), ['③', '②', '①'])
  assert.deepEqual(labels(numbered, reversed.replace('{reversed}', '{reversed start=7}')), ['⑦', '⑥', '⑤'])
  assert.deepEqual(labels(numbered, reversed.replace('乙', '乙 {value=8}')), ['③', '⑧', '⑦'])
  const nested = reversed.replace('甲', '甲\n  - ① 子\n  - ② 子')
  const reverseParent = ['③', '①', '②', '②', '①']
  assert.deepEqual(labels(numbered, nested), parentAfterOrdered ? reverseParent : ['①', '②', '①', '②', '③'])
  assert.deepEqual(labels(numbered, nested.replace('{reversed}', '\n{reversed}')), reverseParent)
  assert.deepEqual(labels(make({}, { allowedAttributes: ['class'] }), reversed), ['①', '②', '③'])
  const all = make({ alwaysMarkerSpan: true })
  assert.deepEqual(labels(all, '1. 甲\n2. 乙\n{reversed=false}'), ['2.', '1.'])
  assert.deepEqual(labels(all, '- i. 甲\n- i. 乙\n- i. 丙\n{start=29}'), ['xxix.', 'xxx.', 'xxxi.'])
  assert.deepEqual(labels(all, '- I. 甲\n- I. 乙\n{start=3999}'), ['MMMCMXCIX.', '4000.'])
  const source = '- ① 甲\n- ② 乙\n- ③ 丙'
  const mixed = source.replace('乙', '乙 {VaLuE=5}') + '\n{START=8 ReVeRsEd}'
  assert.deepEqual(labels(numbered, mixed), ['⑧', '⑤', '④'])
  assert.deepEqual(labels(make({}, { allowedAttributes: ['class'] }), mixed), ['①', '②', '③'])
  // Explicit names are folded after the host's filters. The final accepted
  // value overrides generated attributes in either order and at any depth.
  assert.deepEqual(labels(numbered, source + '\n{START=8 start=4}'), ['④', '⑤', '⑥'])
  assert.deepEqual(labels(numbered, '- ③ 甲\n- ④ 乙\n{START=8}'), ['⑧', '⑨'])
  for (const options of [{}, { descriptionList: true }, { useCounterStyle: true }]) {
    const parser = make(options)
    const src = '- ③ 甲\n- ⑤ 乙 {value=6 VALUE=7 value=9}\n\n' +
      '{start=4 START=7 start=8 CLASS=wide .wide .note #x ID=y #z}'
    const tokens = parser.parse(src, {})
    const ol = tokens[0]
    const li = tokens.filter(t => t.type === 'list_item_open')[1]
    assert.equal(ol.attrGet('start'), '8')
    assert.equal(ol.attrGet('class'), 'ol-circled-decimal wide note')
    assert.equal(ol.attrGet('id'), 'z')
    assert.equal(li.attrGet('value'), '9')
    for (const t of [ol, li]) {
      assert.equal(t.attrs.length, new Set(t.attrs.map(([k]) => k.toLowerCase())).size)
      assert.ok(!Object.hasOwn(t, 'attrSet'))
    }
    if (!options.useCounterStyle) assert.deepEqual(labels(parser, src), ['⑧', '⑨'])
  }
  const nestedStart = '- ③ 親\n  - ⑤ 子\n- ④ 次'
  const startLabels = parentAfterOrdered ? ['⑧', '⑤', '⑨'] : ['③', '⑧', '④']
  assert.deepEqual(labels(numbered, nestedStart + '\n{START=8}'), startLabels)
  assert.deepEqual(labels(numbered, nestedStart + '\n\n{START=8}'), ['⑧', '⑤', '⑨'])
  assert.deepEqual(labels(numbered, '- 親\n  - ⑤ 子\n- 次\n{START=8}'), bulletAfterOrdered ? ['⑤'] : ['⑧'])
  assert.deepEqual(labels(numbered, '- ③ 親\n  - 子\n- ④ 次\n{START=8}'), parentAfterBullet ? ['⑧', '⑨'] : ['③', '④'])
  const attributed = nestedStart + '\n{START=8 CLASS=wide .wide #a ID=b #c}'
  const lists = numbered.parse(attributed, {}).filter(t => t.type === 'ordered_list_open')
  const owner = lists[parentAfterOrdered ? 0 : 1]
  assert.equal(owner.attrGet('start'), '8')
  assert.equal(owner.attrGet('id'), 'c')
  assert.equal(owner.attrGet('class'), 'ol-circled-decimal wide')
  assert.ok(lists.every(t => !Object.hasOwn(t, 'attrSet') && t.attrs.every(([k]) => k === k.toLowerCase())))
  assert.deepEqual(labels(numbered, attributed), startLabels)
  for (const tail of ['補足\n  {START=8}', '> 引用\n  > {START=8}']) {
    assert.deepEqual(labels(numbered, '- ③ 甲\n- ④ 乙\n\n  ' + tail), ['⑧', '⑨'])
  }
  assert.deepEqual(labels(numbered, '- ③ 甲\n- ⑤ 乙\n\n  補足\n  {VALUE=9}\n- ⑥ 丙'), ['③', '⑨', '⑩'])
  assert.deepEqual(labels(numbered, '- ③ 甲\n- ⑤ 乙\n\n  補足 {VALUE=9}\n- ⑥ 丙'), ['③', '⑤', '⑥'])
  const shiftedUpper = '- ③ 甲\n- ⑤ 乙 {VALUE=9}\n\n{START=8}'
  const nestedUpper = '- **親**\n\n  ' + shiftedUpper.replaceAll('\n', '\n  ')
  for (const md of [numbered, make({ descriptionList: true })]) {
    assert.deepEqual(labels(md, shiftedUpper), ['⑧', '⑨'])
    assert.deepEqual(labels(md, nestedUpper), ['⑧', '⑨'])
  }
  assert.deepEqual(labels(make({}, { allowedAttributes: ['start', 'value'] }), shiftedUpper), ['③', '⑤'])
  assert.deepEqual(labels(make({}, { allowedAttributeValues: ['7'] }),
    '- ③ 甲\n- ④ 乙\n{start=4 START=7 start=8}'), ['⑦', '⑧'])
  const custom = make({}, { leftDelimiter: '[', rightDelimiter: ']' })
  assert.deepEqual(labels(custom, '- ③ 甲\n- ⑤ 乙 [VALUE=9]\n[START=8]'), ['⑧', '⑨'])
  // A line can start with a literal group but end in an item suffix.
  for (const [leftDelimiter, rightDelimiter] of [['{', '}'], ['[', ']'], ['BEGIN', 'END']]) {
    const group = value => leftDelimiter + value + rightDelimiter
    const prefix = '- ① 親\n- ③ 次\n  ' + group('name') + ' 説明 '
    const input = prefix + group('VALUE=8 #first ID=last .tag .tag')
    for (const filtered of [false, true]) {
      const config = { leftDelimiter, rightDelimiter }
      if (filtered) config.allowedAttributes = ['id', 'class', 'value']
      const md = make({}, config)
      const canonical = useUpstream ? '- ① 親\n- ③ 次\n  ' + group('name')
        : prefix + group(filtered ? '#first .tag' : 'value=8 #last .tag')
      assert.equal(md.render(input), md.render(canonical), input)
      assert.deepEqual(labels(md, input), ['①', useUpstream || filtered ? '③' : '⑧'])
      checkStructure(md.parse(input, {}), input)
    }
  }
  assert.match(numbered.render('3. 甲\n4. 乙\n\n{START=8 TYPE=A}'), /^<ol type="A" start="8"/)
  for (const value of ['2147483648', '-2147483649', '9007199254740991', '"　8"']) {
    assert.deepEqual(labels(numbered, source + '\n{start=' + value + '}'), ['①', '②', '③'])
    assert.deepEqual(labels(numbered, source + '\n{reversed START=' + value + '}'), ['③', '②', '①'])
    assert.deepEqual(labels(numbered, source.replace('甲', '甲 {VALUE=' + value + '}')), ['①', '②', '③'])
  }
  assert.deepEqual(labels(numbered, source + '\n{start=2147483646}'), ['2147483646', '2147483647', '2147483647'])
  assert.deepEqual(labels(numbered, source + '\n{start=-2147483647 reversed}'), ['-2147483647', '-2147483648', '-2147483648'])
  assert.deepEqual(labels(numbered, source + '\n{start=+8x}'), ['⑧', '⑨', '⑩'])
  const explicit = '- ① 甲\n- ③ 乙 {value=9}\n- ④ 丙'
  assert.deepEqual(labels(numbered, explicit), ['①', '⑨', '⑩'])
  assert.match(numbered.render(explicit), /<li value="9"><span[^>]*>⑨<\/span> 乙/)
  const shifted = '- ① 甲\n- ② 乙\n{start=5}'
  assert.deepEqual(labels(numbered, shifted), ['⑤', '⑥'])
  assert.deepEqual(labels(make({}, { allowedAttributes: ['class'] }), explicit), ['①', '③', '④'])
  assert.deepEqual(labels(make({}, { allowedAttributes: ['class'] }), shifted), ['①', '②'])
  assert.deepEqual(labels(make({ alwaysMarkerSpan: true }), '- a. 甲\n- b. 乙 {value=27}'), ['a.', 'aa.'])
  assert.deepEqual(labels(numbered, '- ① 親\n  - ① 子 {value=4}\n- ② 次'), ['①', '④', '②'])
}

// Existing HTML values affect the rendered counter even when the source
// markers stay consecutive. A jump can make an existing value redundant.
const numbered = mdit().use(plugin)
numbered.core.ruler.before('numbering_ul_phases', 'upstream_values', state => {
  const items = state.tokens.filter(t => t.type === 'list_item_open')
  for (const [idx, value] of ['8', '9', '50', '50'].entries()) {
    items[idx].attrSet('class', 'keep')
    items[idx].attrSet('value', value)
  }
})
const numberedItems = numbered.parse('1. A\n2. B\n10. C\n3. D', {}).filter(t => t.type === 'list_item_open')
assert.deepEqual(numberedItems.map(t => t.attrGet('value')), ['8', null, null, '3'])
assert.ok(numberedItems.every(t => t.attrGet('class') === 'keep'))

// Earlier core rules can use HTML names in any ASCII case. A class added
// later must not change the winning start, item value or role.
for (const config of [null, {}, { allowedAttributes: ['class'] }]) {
  const md = mdit().use(plugin, { descriptionList: true })
  if (config) md.use(attrs, config)
  md.core.ruler.before('numbering_ul_phases', 'prior_names', state => {
    const list = state.tokens[0]
    list.attrSet('START', '8')
    list.attrSet('CLASS', 'prior prior　word prior')
    list.attrSet('ROLE', 'group')
    state.tokens.filter(t => t.type === 'list_item_open').at(-1).attrSet('VALUE', '10')
  })
  const src = '- ③ 甲\n- ⑤ 乙'
  for (const tail of ['', '\n\n{.note}', '\n\n{title=note}']) {
    const input = src + tail
    assert.deepEqual(labels(md, input), ['③', '⑤'], input)
    const ol = md.parse(input, {})[0]
    assert.equal(ol.attrGet('role'), 'list')
    const extra = config && tail.includes('.note') ? ' note' : ''
    assert.equal(ol.attrGet('class'), 'ol-circled-decimal prior prior　word' + extra)
    assert.doesNotMatch(md.render(input), / (?:START|VALUE|ROLE|CLASS)=/)
  }
  assert.deepEqual(labels(md, '- ① 甲\n- ① 乙'), ['⑧', '⑩'])
  assert.deepEqual(labels(md, '- ① 甲\n- ② 乙'), ['①', '⑩'])
  assert.deepEqual(labels(md, src + ' {value=7}\n\n{start=4}'),
    config && !config.allowedAttributes ? ['④', '⑦'] : ['③', '⑤'])
}

// Inherit the start only when the source has no explicit non-one start.
const started = mdit().use(plugin, { alwaysMarkerSpan: true })
started.core.ruler.before('numbering_ul_phases', 'prior_start', state => {
  state.tokens[0].attrSet('start', '5')
})
assert.deepEqual(labels(started, '- ① 甲\n- ① 乙'), ['⑤', '⑥'])
assert.deepEqual(labels(started, '- ③ 甲\n- ④ 乙'), ['③', '④'])
assert.deepEqual(labels(started, '- ① 甲\n- ③ 乙'), ['①', '③'])

const marked = mdit().use(plugin, { hasListStyleNone: true })
marked.core.ruler.before('numbering_ul_phases', 'upstream_attrs', state => {
  const first = state.tokens[0]
  first.attrSet('id', 'keep')
  first.attrSet('data-note', 'note')
  first.attrSet('class', 'upstream')
  first.attrSet('style', 'color: blue')
})
assert.equal(marked.render(split).match(/id="keep"/g).length, 1)
for (const src of ['- a. first', '- 1. first', '1. first', '- ① first']) {
  const list = marked.parse(src, {})[0]
  assert.equal(list.attrGet('id'), 'keep')
  assert.equal(list.attrGet('data-note'), 'note')
  assert.match(list.attrGet('class'), /\bupstream\b/)
  assert.match(list.attrGet('class'), /\bol-/)
  assert.match(list.attrGet('style'), /color: blue/)
  if (src.includes('①')) assert.match(list.attrGet('style'), /list-style: none/)
  assert.equal(new Set(list.attrs.map(([name]) => name)).size, list.attrs.length)
}

// Check the optional CSS against the same definitions used for marker spans.
const css = readFileSync(new URL('../css/counter-styles.css', import.meta.url), 'utf8')
const styles = new Map([...css.matchAll(/@counter-style p7d-([\w-]+)\s*\{([^}]+)\}/g)]
  .map(([, name, body]) => [name, body]))
for (const { name } of compiledTypes()) {
  const info = getTypeAttributes(name)
  assert.ok(css.includes('ol.' + info.class + ' '), name)
  if (info.type) continue
  const style = styles.get(name)
  const symbols = [...style.matchAll(/"(\S+)"/g)].map(match => match[1])
  assert.ok(symbols.length, name)
  for (const [i, symbol] of symbols.entries()) {
    assert.equal(symbol, getSymbolForNumber(name, i + info.start), name)
  }
  if (name === 'fullwidth-decimal') {
    assert.match(style, /system:\s*numeric;/)
    assert.equal(symbols.length, 10)
  } else {
    assert.ok(style.includes(info.start ? 'system: fixed;' : 'system: fixed 0;'), name)
    assert.equal(getSymbolForNumber(name, symbols.length + info.start), null, name)
  }
}

// Keep the published examples executable, including the exact break syntax.
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const description = mdit().use(plugin, { descriptionList: true })
for (const block of readme.matchAll(/^\x60{3}\n(\[Markdown\][\s\S]*?)^\x60{3}/gm)) {
  const parser = block.index > readme.indexOf('## Examples: Description Lists') ? description : md
  for (const pair of block[1].split('[Markdown]\n').slice(1)) {
    const [input, expected] = pair.split('\n[HTML]\n')
    assert.equal(parser.render(input).trim(), expected.replace(/<!--[\s\S]*?-->/g, '').trim(), input)
  }
}
