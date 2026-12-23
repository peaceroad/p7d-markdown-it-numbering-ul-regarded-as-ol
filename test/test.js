import assert from 'assert'
import fs from 'fs'
import path from 'path'
import mdit from 'markdown-it'
import mditNumberingUl from '../index.js'
import mditAttrs from 'markdown-it-attrs'
import mditDeflist from 'markdown-it-deflist'
import mditStrongJa from '@peaceroad/markdown-it-strong-ja'
import { detectMarkerType, detectSequencePattern, getSymbolForNumber } from '../src/types-utility.js'
import { moveParagraphAttributesToDL } from '../src/description-list-attrs.js'
import { addAttributes } from '../src/phase3-attributes.js'
import { checkStructure } from './check-structure.js'
import './list-structure.js'
import './description-attributes.js'
import './nested-boundaries.js'

let __dirname = path.dirname(new URL(import.meta.url).pathname)
const isWindows = (process.platform === 'win32')
if (isWindows) {
  __dirname = __dirname.replace(/^\/+/, '').replace(/\//g, '\\')
}

assert.throws(
  () => {
    const md = mdit({ html: true }).use(mditNumberingUl)
    md.use(mditNumberingUl)
  },
  /already registered on this markdown-it instance/,
  'duplicate plugin registration must fail fast'
)

assert.throws(
  () => mdit({ html: true }).use(mditNumberingUl, { descriptionListAttrs: true }),
  /descriptionListAttrs must be "delegate", "parse", or false/,
  'descriptionListAttrs must reject ambiguous boolean values'
)

for (const key of [
  'descriptionList', 'descriptionListWithDiv', 'unremoveUlNest', 'alwaysMarkerSpan',
  'hasListStyleNone', 'omitMarkerMetadata', 'useCounterStyle', 'addMarkerStyleToClass',
  'enableLiteralNumberingFix'
]) {
  const parser = mdit()
  assert.throws(() => parser.use(mditNumberingUl, { [key]: 'false' }), new RegExp(key))
  assert.doesNotThrow(() => parser.use(mditNumberingUl, { [key]: false }))
}
// A shared configuration can include metadata such as the benchmark name.
const sharedConfig = mdit().use(mditNumberingUl, { name: 'example', enableLiteralNumberingFix: undefined })
assert.equal(sharedConfig.render('- Parent\n    2. Child'), mdit().render('- Parent\n    2. Child'))

const reusableAfterInvalidSetup = mdit({ html: true })
assert.throws(
  () => reusableAfterInvalidSetup.use(mditNumberingUl, { descriptionListAttrs: true }),
  /descriptionListAttrs must be "delegate", "parse", or false/
)
assert.doesNotThrow(
  () => reusableAfterInvalidSetup.use(mditNumberingUl),
  'a failed first setup must not mark the markdown-it instance as installed'
)
assert.strictEqual(
  reusableAfterInvalidSetup.render('- 1. recovered\n'),
  '<ol type="1" class="ol-decimal" data-marker-suffix=".">\n<li>recovered</li>\n</ol>\n'
)
assert.throws(
  () => reusableAfterInvalidSetup.use(mditNumberingUl, { descriptionListAttrs: true }),
  /already registered on this markdown-it instance/,
  'an installed plugin must report duplicate registration before validating later options'
)

for (const preset of ['default', 'commonmark']) {
  assert.strictEqual(
    mdit(preset, { html: true }).use(mditNumberingUl).render('- 1. one\n- 2. two\n'),
    '<ol type="1" class="ol-decimal" data-marker-suffix=".">\n' +
      '<li>one</li>\n' +
      '<li>two</li>\n' +
      '</ol>\n',
    `${preset} preset should keep the numbered-list pipeline available`
  )
}
assert.strictEqual(
  mdit('zero', { html: true }).use(mditNumberingUl).render('- 1. one\n- 2. two\n'),
  '<p>- 1. one\n- 2. two</p>\n',
  'zero preset should register safely and remain a no-op without list tokens'
)

assert.deepStrictEqual(
  detectSequencePattern(['ア． one', 'ア． two', 'ア． three']),
  { type: 'katakana' },
  'repeated ア markers should prefer gojuon order over their late iroha position'
)

assert.deepStrictEqual(
  detectSequencePattern(['イ． one', 'イ． two', 'イ． three']),
  { type: 'katakana-iroha' },
  'repeated イ markers should still prefer iroha where イ is the first symbol'
)

assert.strictEqual(
  detectSequencePattern(['1. one', '2. two', '3. three']),
  null,
  'unambiguous numeric markers should skip sequence classification'
)

assert.deepStrictEqual(detectSequencePattern(['I. one', 'J. two']), { type: 'upper-latin' })
assert.deepStrictEqual(detectSequencePattern(['i. one', 'ii. two']), { type: 'upper-roman' })
assert.deepStrictEqual(detectSequencePattern(Array(100).fill('イ． item')), { type: 'katakana-iroha' })
assert.deepStrictEqual(detectSequencePattern(['i. one', 'x. two', 'j. three']), { type: 'lower-latin' })
const brokenSequence = ['i. one', '2. two', 'unused']
Object.defineProperty(brokenSequence, 2, {
  get() { assert.fail('a failed Latin and Roman sequence must stop at the mismatch') }
})
assert.strictEqual(detectSequencePattern(brokenSequence), null)

assert.strictEqual(getSymbolForNumber('lower-latin', 27), 'aa')
assert.strictEqual(getSymbolForNumber('upper-latin', 28), 'AB')
assert.strictEqual(getSymbolForNumber('circled-upper-latin', 27), null)
assert.strictEqual(getSymbolForNumber('filled-squared-upper-latin', 26), '🆉')
assert.strictEqual(getSymbolForNumber('filled-squared-upper-latin', 27), null)
assert.strictEqual(detectMarkerType('🆉 item').type, 'filled-squared-upper-latin')
assert.strictEqual(detectMarkerType('① item').type, 'circled-decimal')
assert.strictEqual(detectMarkerType('①').type, 'circled-decimal')
assert.strictEqual(detectMarkerType('①item').type, null)

for (const [content, sequence, type, number] of [
  ['（イ） 説明', ['（イ） 説明', '（ウ） 続き'], 'katakana', 2],
  ['（イ） 説明', ['（イ） 説明', '（ロ） 続き'], 'katakana-iroha', 1],
  ['(i) one', ['(i) one', '(j) two'], 'lower-latin', 9],
  ['(i) one', null, 'lower-roman', 1],
  ['ii. two', ['i. one', 'ii. two'], 'lower-roman', 2],
  ['(123) item', null, 'decimal', 123]
]) {
  const marker = detectMarkerType(content, sequence)
  assert.strictEqual(marker.type, type, content)
  assert.strictEqual(marker.number, number, content)
}
assert.strictEqual(detectMarkerType('(123)item').type, null)
assert.strictEqual(detectMarkerType('（').type, null)

for (const [types, options, needsSpans] of [
  [['decimal', 'lower-roman'], {}, false],
  [['decimal', 'circled-decimal', 'upper-latin'], {}, true],
  [['decimal'], { alwaysMarkerSpan: true }, true],
  [['circled-decimal'], { alwaysMarkerSpan: true, useCounterStyle: true }, false]
]) {
  const tokens = types.map((type, level) => ({
    type: 'ordered_list_open', level, _markerInfo: { type, markers: [{ number: 1 }] }
  }))
  assert.strictEqual(addAttributes(tokens, options), needsSpans)
  assert.ok(tokens.every(token => token.attrs.some(([key]) => key === 'class')))
}

assert.strictEqual(
  mdit({ html: true })
    .use(mditNumberingUl, { alwaysMarkerSpan: true })
    .render('- ア．one\n- ア．two\n- ア．three\n'),
  '<ol role="list" class="ol-katakana" data-marker-suffix="．">\n' +
    '<li><span class="li-num" aria-hidden="true">ア．</span> one</li>\n' +
    '<li><span class="li-num" aria-hidden="true">イ．</span> two</li>\n' +
    '<li><span class="li-num" aria-hidden="true">ウ．</span> three</li>\n' +
    '</ol>\n',
  'repeated ア markers should render as a gojuon sequence'
)

assert.strictEqual(
  mdit({ html: true })
    .use(mditNumberingUl)
    .render('- 🅰 A\n- 🆉 Z\n'),
  '<ol role="list" class="ol-filled-squared-upper-latin">\n' +
    '<li><span class="li-num" aria-hidden="true">🅰</span> A</li>\n' +
    '<li value="26"><span class="li-num" aria-hidden="true">🆉</span> Z</li>\n' +
    '</ol>\n',
  'filled squared Latin markers should include the complete A-Z Unicode range'
)

assert.doesNotThrow(
  () => mdit({ html: true })
    .use(mditNumberingUl, { descriptionList: true })
    .render('- **Term**\n\n  Description\n'),
  'default delegate mode should not require markdown-it-attrs when no DL attrs are used'
)

assert.throws(
  () => mdit({ html: true })
    .use(mditNumberingUl, { descriptionList: true })
    .render('- **Term** {.term}\n\n  Description\n'),
  /descriptionListAttrs: "delegate" requires markdown-it-attrs/,
  'default delegate mode must fail fast when DL attrs are used without markdown-it-attrs'
)

assert.strictEqual(
  mdit({ html: true })
    .use(mditAttrs, { allowedAttributes: ['class'], allowedAttributeValues: ['ok'] })
    .use(mditNumberingUl, { descriptionList: true })
    .render('- **Term** {.ok onclick="alert(1)"}\n\n  Description\n'),
  '<dl>\n<dt class="ok">Term</dt>\n<dd>\n<p>Description</p>\n</dd>\n</dl>\n',
  'delegate mode should let markdown-it-attrs filter description-list term attrs'
)

assert.strictEqual(
  mdit({ html: true })
    .use(mditAttrs)
    .use(mditNumberingUl, { descriptionList: true, descriptionListAttrs: false })
    .render('- **Term** {.term}\n\n  Description\n'),
  '<ul>\n<li class="term">\n<p><strong>Term</strong></p>\n<p>Description</p>\n</li>\n</ul>\n',
  'descriptionListAttrs: false should not treat term attrs as DL syntax'
)

const nestedDescriptionListSource =
  '- **Outer**\n\n' +
  '  Description\n\n' +
  '  - **Inner**  \n' +
  '    Inner description\n' +
  '    {.inner}\n'
const nestedDescriptionListHtml =
  '<dl>\n' +
  '<dt>Outer</dt>\n' +
  '<dd>\n' +
  '<p>Description</p>\n' +
  '<dl class="inner">\n' +
  '<dt>Inner</dt>\n' +
  '<dd>\n' +
  '<p>Inner description</p>\n' +
  '</dd>\n' +
  '</dl>\n' +
  '</dd>\n' +
  '</dl>\n'

for (const attrsFirst of [true, false]) {
  const md = mdit({ html: true })
  if (attrsFirst) md.use(mditAttrs)
  md.use(mditNumberingUl, { descriptionList: true })
  if (!attrsFirst) md.use(mditAttrs)
  assert.strictEqual(
    md.render(nestedDescriptionListSource),
    nestedDescriptionListHtml,
    `nested description-list attrs must stay on the inner DL when attrs is loaded ${attrsFirst ? 'first' : 'last'}`
  )
}

function checkBatchedEdits(md, rule) {
  let original
  let spliceCalls = 0
  md.core.ruler.before(rule, 'capture_' + rule, state => {
    original = state.tokens
    original.splice = (...args) => {
      spliceCalls++
      return Array.prototype.splice.call(original, ...args)
    }
  })
  md.core.ruler.after(rule, 'verify_' + rule, state => {
    delete original.splice
    assert.strictEqual(state.tokens, original, rule + ' must preserve the token array')
    assert.strictEqual(spliceCalls, 0, rule + ' must batch sibling edits without splicing the document')
  })
}

const nestedSpanMd = mdit().use(mditNumberingUl, { alwaysMarkerSpan: true })
const spanNumbers = source => Array.from(
  nestedSpanMd.render(source).matchAll(/<span class="li-num" aria-hidden="true">(\d+)\.<\/span>/g),
  match => Number(match[1])
)
assert.deepStrictEqual(
  spanNumbers('1. 3. inner\n   4. second\n2. outer\n'), [1, 3, 4, 2],
  'a parent marker belongs to the parent item before the nested list'
)
assert.deepStrictEqual(spanNumbers('1.\n2. outer\n'), [1, 2], 'empty items keep their own marker')

const denseLiteralMd = mdit().use(mditNumberingUl, { enableLiteralNumberingFix: true })
checkBatchedEdits(denseLiteralMd, 'numbering_ul_phases')
const denseLiteralSource = Array.from({ length: 32 }, (_, i) =>
  `- Parent ${i}\n    2. Child ${i}\n\n    1. Next ${i}`
).join('\n')
const denseLiteralHtml = denseLiteralMd.render(denseLiteralSource)
assert.strictEqual((denseLiteralHtml.match(/<ol type="1" start="2"/g) || []).length, 32)
assert.strictEqual((denseLiteralHtml.match(/<li value="1">\n<p>Next \d+<\/p>/g) || []).length, 32)
assert.deepStrictEqual(
  denseLiteralMd.parse('- Parent\n    2. first\n\n  tail\n    3. second\n', {})
    .filter(token => token.type === 'ordered_list_open').map(token => token.attrGet('start')),
  ['2', '3'],
  'a later paragraph in the same item can introduce a second literal list'
)

const denseDescriptionListCount = 32
const denseDescriptionListSource = Array.from(
  { length: denseDescriptionListCount },
  (_, index) => `- **Term ${index}**  \n  Description ${index}\n  {.dl-${index}}`
).join('\n\nseparator\n\n') + '\n'
const denseDescriptionListMd = mdit({ html: true })
  .use(mditAttrs)
  .use(mditNumberingUl, { descriptionList: true })
checkBatchedEdits(denseDescriptionListMd, 'numbering_dl_parser')
denseDescriptionListMd.disable('numbering_dl_attrs')
const denseDescriptionListEnv = {}
const denseDescriptionListTokens = denseDescriptionListMd.parse(
  denseDescriptionListSource,
  denseDescriptionListEnv
)
const denseDescriptionListTokenArray = denseDescriptionListTokens
let denseDescriptionListSplices = 0
denseDescriptionListTokens.splice = (...args) => {
  denseDescriptionListSplices++
  return Array.prototype.splice.call(denseDescriptionListTokens, ...args)
}
try {
  moveParagraphAttributesToDL(denseDescriptionListTokens)
} finally {
  delete denseDescriptionListTokens.splice
}
assert.strictEqual(
  denseDescriptionListTokens,
  denseDescriptionListTokenArray,
  'dense DL attr migration must preserve the state.tokens array object'
)
assert.strictEqual(
  denseDescriptionListSplices,
  0,
  'dense DL attr migration must compact carriers without repeated token-array splices'
)
const denseDescriptionListHtml = denseDescriptionListMd.renderer.render(
  denseDescriptionListTokens,
  denseDescriptionListMd.options,
  denseDescriptionListEnv
)
assert.strictEqual(
  (denseDescriptionListHtml.match(/<dl class="dl-\d+">/g) || []).length,
  denseDescriptionListCount,
  'dense DL attr migration must preserve every carrier attribute'
)
assert.ok(
  !denseDescriptionListHtml.includes('{.dl-'),
  'dense DL attr migration must remove every consumed carrier paragraph'
)

assert.strictEqual(
  mdit({ html: true })
    .use(mditNumberingUl, { descriptionList: true, descriptionListAttrs: 'parse' })
    .render(nestedDescriptionListSource),
  nestedDescriptionListHtml,
  'nested description-list attrs must stay on the inner DL in legacy parse mode'
)

for (const attrsFirst of [true, false]) {
  const md = mdit({ html: true })
  if (attrsFirst) md.use(mditAttrs)
  md.use(mditNumberingUl, { descriptionList: true, descriptionListAttrs: false })
  if (!attrsFirst) md.use(mditAttrs)
  assert.strictEqual(
    md.render(nestedDescriptionListSource),
    '<dl>\n' +
      '<dt>Outer</dt>\n' +
      '<dd>\n' +
      '<p>Description</p>\n' +
      '<dl>\n' +
      '<dt>Inner</dt>\n' +
      '<dd>\n' +
      '<p class="inner">Inner description\n</p>\n' +
      '</dd>\n' +
      '</dl>\n' +
      '</dd>\n' +
      '</dl>\n',
    `descriptionListAttrs: false must leave nested attrs to markdown-it-attrs when attrs is loaded ${attrsFirst ? 'first' : 'last'}`
  )
}

// Test configuration helper
const createTestConfig = (name, options, testFiles) => ({
  name,
  md: mdit({ html: true }).use(mditNumberingUl, options),
  testFiles
})

const createAttrsIntegrationConfig = (name, options, testFiles) => ([
  {
    name: `${name} with attrs (attrs loaded first)`,
    md: mdit({ html: true }).use(mditAttrs).use(mditNumberingUl, options),
    testFiles
  },
  {
    name: `${name} with attrs (attrs loaded last)`,
    md: mdit({ html: true }).use(mditNumberingUl, options).use(mditAttrs),
    testFiles
  }
])

const stripTokenMaps = (tokens) => {
  if (!Array.isArray(tokens)) {
    return
  }
  for (const token of tokens) {
    if (!token) {
      continue
    }
    if (token.map) {
      token.map = null
    }
    if (token.children && token.children.length > 0) {
      stripTokenMaps(token.children)
    }
  }
}

// Simulate environments where token.map data is stripped by upstream processing.
const createMaplessTestConfig = (name, options, testFiles) => {
  const md = mdit({ html: true }).use(mditNumberingUl, options)
  md.core.ruler.before('numbering_ul_phases', 'strip_maps', (state) => {
    stripTokenMaps(state.tokens)
    return true
  })
  return { name, md, testFiles }
}

const fencedMarkers = '~~~\n' + '  2. example\n'.repeat(1000) + '~~~\n\n'
for (const [source, count] of [
  [fencedMarkers + '- Parent\n  continuation text\n', 0],
  ['- 親\n    ② 子甲\n    ③ 子乙\n', 0],
  [fencedMarkers + '- Parent\n    2. Child\n- Other\n    3. Next\n', 2]
]) {
  const tokens = []
  denseLiteralMd.block.parse(source, denseLiteralMd, {}, tokens)
  assert.equal(tokens.filter(t => t.type === 'ordered_list_open').length, count)
}

assert.strictEqual(
  mdit({ html: true })
    .use(mditNumberingUl, { enableLiteralNumberingFix: true })
    .render('> - Parent\n>     2. Child\n'),
  '<blockquote>\n<ul>\n<li>Parent\n<ol type="1" start="2" class="ol-decimal" data-marker-suffix=".">\n<li>Child</li>\n</ol>\n</li>\n</ul>\n</blockquote>\n',
  'literal numbering fix should validate raw indentation after blockquote markers'
)

assert.strictEqual(
  createMaplessTestConfig('literal numbering fix mapless safety', { enableLiteralNumberingFix: true }, [])
    .md
    .render('- Parent\n    2. Child\n'),
  denseLiteralMd.render('- Parent\n    2. Child\n'),
  'clearing maps after block parsing must preserve a validated native list'
)

assert.strictEqual(
  mdit({ html: true })
    .use(mditNumberingUl)
    .render('- 1. First\n\nseparator\n\n- 1. Parent\n      - 1. Child\n'),
  '<ol type="1" class="ol-decimal" data-marker-suffix=".">\n' +
    '<li>First</li>\n' +
    '</ol>\n' +
    '<p>separator</p>\n' +
    '<ol type="1" class="ol-decimal" data-marker-suffix=".">\n' +
    '<li>Parent\n' +
    '<ol type="1" class="ol-decimal" data-marker-suffix=".">\n' +
    '<li>Child</li>\n' +
    '</ol>\n' +
    '</li>\n' +
    '</ol>\n',
  'batched flattening must handle independent siblings and deferred ancestors'
)

const denseFlatteningMd = mdit({ html: true }).use(mditNumberingUl)
checkBatchedEdits(denseFlatteningMd, 'numbering_ul_phases')
denseFlatteningMd.render(
  Array.from({ length: 32 }, (_, index) => `- 1. Item ${index}\n\nseparator ${index}\n`).join('\n')
)

assert.strictEqual(
  mdit({ html: true })
    .use(mditNumberingUl)
    .render('- 3. Three\n- 5. Five\n- 5. Five again\n- 4. Four\n'),
  '<ol type="1" start="3" class="ol-decimal" data-marker-suffix=".">\n' +
    '<li>Three</li>\n' +
    '<li value="5">Five</li>\n' +
    '<li value="5">Five again</li>\n' +
    '<li value="4">Four</li>\n' +
    '</ol>\n',
  'single-pass value normalization must preserve skips, repeats, and decreases'
)

// Test configurations (explicit order: default -> options -> attrs variants -> other plugins)
const testConfigs = [
  // Default configuration (literal numbering fix disabled / legacy-compatible)
  createTestConfig('default configuration (literal fix disabled)', {}, [
    'examples-default-1.txt',
    'examples-default-2-samesymbol.txt',
    'examples-default-3.txt',
    'examples-default-4.txt',
    'examples-default-5minimal-nested-tests.txt',
    'examples-default-6parentheses.txt',
    'examples-default-7nested-level-loose-tight-edge-cases.txt',
    'examples-default-11fullwidth-joint.txt',
    'examples-default-12space-handling.txt',
    'examples-default-13-class-attributes.txt',
    'examples-default-16-container-lists.txt',
    'examples-default-15-default-ul.txt',
    'examples-option-mapful.txt',
    'examples-option-literal-numbering-fix-disabled.txt'
  ]),
  createTestConfig('literal numbering fix enabled (opt-in)', { enableLiteralNumberingFix: true }, [
    'examples-default-14-repeated-numbers.txt',
    'examples-option-literal-numbering-fix.txt',
    'examples-option-literal-numbering-indent.txt'
  ]),
  createMaplessTestConfig('mapless configuration (token.map stripped)', {}, [
    'examples-option-mapless.txt'
  ]),
  // Integration: default literal numbering fix disabled with attrs (attrs loaded first/last)
  {
    name: 'default literal numbering fix disabled with attrs (attrs loaded first)',
    md: mdit({ html: true }).use(mditAttrs).use(mditNumberingUl),
    testFiles: ['examples-option-literal-numbering-attrs-disabled.txt']
  },
  {
    name: 'default literal numbering fix disabled with attrs (attrs loaded last)',
    md: mdit({ html: true }).use(mditNumberingUl).use(mditAttrs),
    testFiles: ['examples-option-literal-numbering-attrs-disabled.txt']
  },
  // Integration: explicit literal numbering fix enabled with attrs (attrs loaded first/last)
  {
    name: 'literal numbering fix enabled with attrs (attrs loaded first)',
    md: mdit({ html: true }).use(mditAttrs).use(mditNumberingUl, { enableLiteralNumberingFix: true }),
    testFiles: ['examples-option-literal-numbering-attrs.txt']
  },
  {
    name: 'literal numbering fix enabled with attrs (attrs loaded last)',
    md: mdit({ html: true }).use(mditNumberingUl, { enableLiteralNumberingFix: true }).use(mditAttrs),
    testFiles: ['examples-option-literal-numbering-attrs.txt']
  },
  // Integration: numbered lists with attrs (attrs loaded first)
  {
    name: 'numbered lists with attrs (attrs loaded first)',
    md: mdit({ html: true }).use(mditAttrs).use(mditNumberingUl),
    testFiles: ['examples-default-9with-attrs.txt']
  },
  // Run specific integration / attrs-last checks immediately after default
  {
    name: 'numbered lists with attrs (attrs loaded last)',
    md: mdit({ html: true }).use(mditNumberingUl).use(mditAttrs),
    testFiles: ['examples-default-9with-attrs.txt']
  },
  {
    name: 'with other plugins (deflist and strong-ja)',
    md: mdit({ html: true }).use(mditDeflist).use(mditStrongJa).use(mditNumberingUl, { descriptionList: true }),
    testFiles: ['examples-default-10-with-other-plugin.txt']
  },

  // Integration: description list with attrs (attrs loaded first/last)
  {
    name: 'description list with attrs (attrs loaded first)',
    md: mdit({ html: true }).use(mditAttrs).use(mditNumberingUl, { descriptionList: true }),
    testFiles: ['examples-option-descriptionlist-default.txt', 'examples-option-descriptionlist-escape.txt']
  },
  {
    name: 'description list with attrs (attrs loaded last)',
    md: mdit({ html: true }).use(mditNumberingUl, { descriptionList: true }).use(mditAttrs),
    testFiles: ['examples-option-descriptionlist-default.txt', 'examples-option-descriptionlist-escape.txt']
  },
  ...createAttrsIntegrationConfig('unremoveUlNest option', { unremoveUlNest: true }, [
    'examples-option-unremoveulnest-attrs.txt'
  ]),
  ...createAttrsIntegrationConfig('alwaysMarkerSpan option', { alwaysMarkerSpan: true }, [
    'examples-option-alwaysmarkerspan-attrs.txt'
  ]),
  ...createAttrsIntegrationConfig('hasListStyleNone option', { hasListStyleNone: true }, [
    'examples-option-hasliststylenone-attrs.txt'
  ]),
  ...createAttrsIntegrationConfig('addMarkerStyleToClass option', { addMarkerStyleToClass: true }, [
    'examples-option-add-marker-style-attrs.txt'
  ]),
  ...createAttrsIntegrationConfig('useCounterStyle option', { useCounterStyle: true }, [
    'examples-option-usecounterstyle-attrs.txt'
  ]),
  ...createAttrsIntegrationConfig('useCounterStyle priority over span/style options', {
    useCounterStyle: true,
    alwaysMarkerSpan: true,
    hasListStyleNone: true,
    markerSpanClass: 'custom-marker'
  }, [
    'examples-option-usecounterstyle-attrs.txt'
  ]),
  ...createAttrsIntegrationConfig('omit marker metadata option', { omitMarkerMetadata: true }, [
    'examples-option-omit-marker-metadata-attrs.txt'
  ]),
  ...createAttrsIntegrationConfig('markerSpanClass option', { alwaysMarkerSpan: true, markerSpanClass: 'custom-marker' }, [
    'examples-option-markerspanclass-attrs.txt'
  ]),
  ...createAttrsIntegrationConfig('markerSpanClass empty option', { alwaysMarkerSpan: true, markerSpanClass: '' }, [
    'examples-option-alwaysmarkerspan-attrs.txt'
  ]),
  ...createAttrsIntegrationConfig('markerSpanClass whitespace option', { alwaysMarkerSpan: true, markerSpanClass: '   ' }, [
    'examples-option-alwaysmarkerspan-attrs.txt'
  ]),
  ...createAttrsIntegrationConfig('markerSpanClass non-string option', { alwaysMarkerSpan: true, markerSpanClass: 123 }, [
    'examples-option-alwaysmarkerspan-attrs.txt'
  ]),
  ...createAttrsIntegrationConfig('description list with div option', { descriptionList: true, descriptionListWithDiv: true }, [
    'examples-option-descriptionlist-with-div-attrs.txt'
  ]),
  ...createAttrsIntegrationConfig('description list with div only option', { descriptionListWithDiv: true }, [
    'examples-option-descriptionlist-with-div-only-attrs.txt'
  ]),
  ...createAttrsIntegrationConfig('description list with div class option', { descriptionList: true, descriptionListWithDiv: true, descriptionListDivClass: 'di' }, [
    'examples-option-descriptionlist-with-div-class-attrs.txt'
  ]),
  ...createAttrsIntegrationConfig('description list with blank div class option', { descriptionList: true, descriptionListWithDiv: true, descriptionListDivClass: '   ' }, [
    'examples-option-descriptionlist-with-div-attrs.txt'
  ]),
  ...createAttrsIntegrationConfig('description list with non-string div class option', { descriptionList: true, descriptionListWithDiv: true, descriptionListDivClass: 123 }, [
    'examples-option-descriptionlist-with-div-attrs.txt'
  ]),
  // Option-specific tests (each uses the plugin with particular options)
  createTestConfig('description list with div', { descriptionList: true, descriptionListWithDiv: true, descriptionListAttrs: 'parse' }, [
    'examples-option-descriptionlist-with-di.txt'
  ]),
  createTestConfig('description list with div only', { descriptionListWithDiv: true }, [
    'examples-option-descriptionlist-with-div-only.txt'
  ]),
  createTestConfig('description list with div class', { descriptionList: true, descriptionListWithDiv: true, descriptionListDivClass: 'di', descriptionListAttrs: 'parse' }, [
    'examples-option-descriptionlist-with-di-class.txt'
  ]),
  createTestConfig('description list with blank div class', { descriptionList: true, descriptionListWithDiv: true, descriptionListDivClass: '   ', descriptionListAttrs: 'parse' }, [
    'examples-option-descriptionlist-with-di-class-empty.txt'
  ]),
  createTestConfig('description list with non-string div class', { descriptionList: true, descriptionListWithDiv: true, descriptionListDivClass: 123, descriptionListAttrs: 'parse' }, [
    'examples-option-descriptionlist-with-di-class-nonstring.txt'
  ]),
  createTestConfig('unremoveUlNest option', { unremoveUlNest: true }, [
    'examples-option-unremoveulnest.txt'
  ]),
  createTestConfig('alwaysMarkerSpan option', { alwaysMarkerSpan: true }, [
    'examples-option-alwaysmarkerspan.txt'
  ]),
  createTestConfig('hasListStyleNone option', { hasListStyleNone: true }, [
    'examples-option-hasliststylenone.txt'
  ]),
  createTestConfig('addMarkerStyleToClass option', { addMarkerStyleToClass: true }, [
    'examples-option-add-marker-style.txt'
  ]),
  createTestConfig('useCounterStyle option', { useCounterStyle: true }, [
    'examples-option-usecounterstyle.txt'
  ]),
  createTestConfig('useCounterStyle priority over span/style options', {
    useCounterStyle: true,
    alwaysMarkerSpan: true,
    hasListStyleNone: true,
    markerSpanClass: 'custom-marker'
  }, [
    'examples-option-usecounterstyle-priority.txt'
  ]),
  createTestConfig('omit marker metadata option', { omitMarkerMetadata: true }, [
    'examples-option-omit-marker-metadata.txt'
  ]),
  createTestConfig('markerSpanClass option', { alwaysMarkerSpan: true, markerSpanClass: 'custom-marker' }, [
    'examples-option-markerspanclass.txt'
  ]),
  createTestConfig('markerSpanClass empty option', { alwaysMarkerSpan: true, markerSpanClass: '' }, [
    'examples-option-markerspanclass-empty.txt'
  ]),
  createTestConfig('markerSpanClass whitespace option', { alwaysMarkerSpan: true, markerSpanClass: '   ' }, [
    'examples-option-markerspanclass-whitespace.txt'
  ]),
  createTestConfig('markerSpanClass non-string option', { alwaysMarkerSpan: true, markerSpanClass: 123 }, [
    'examples-option-markerspanclass-nonstring.txt'
  ]),

  // (attrs tests moved earlier)
]

// Parse test file
const parseTestFile = (filePath) => {
  const content = fs.readFileSync(filePath, 'utf-8').trim()
  const blocks = content.split(/\r?\n*\[Markdown\]\r?\n/)
  const tests = []

  for (let i = 1; i < blocks.length; i++) {
    const parts = blocks[i].split(/\r?\n+\[HTML[^\]]*?\]\r?\n/)
    tests.push({
      markdown: parts[0],
      html: (parts[1] || '') + '\n'
    })
  }

  return tests
}

// Run tests
let allTestsPassed = true
let totalTests = 0
let failedTests = 0

for (const config of testConfigs) {
  console.log(`\nRunning ${config.name} tests...`)

  for (const testFile of config.testFiles) {
    console.log(`\n  File: ${testFile}`)
    const filePath = path.join(__dirname, testFile)
    const tests = parseTestFile(filePath)

    for (let i = 0; i < tests.length; i++) {
      totalTests++
      const testNum = i + 1
      console.log(`    Test ${testNum} >>>`)

      const env = {}
      const tokens = config.md.parse(tests[i].markdown, env)
      checkStructure(tokens, tests[i].markdown)
      const result = config.md.renderer.render(tokens, config.md.options, env)

      try {
        assert.strictEqual(result, tests[i].html)
      } catch(e) {
        allTestsPassed = false
        failedTests++
        console.log('    incorrect: ')
        console.log('    H: ' + result + '    C: ' + tests[i].html)
      }
    }
  }
}

if (allTestsPassed) {
  console.log('\n✓ All tests passed')
  process.exit(0)
} else {
  console.log(`\n✗ ${failedTests} of ${totalTests} tests failed`)
  process.exit(1)
}
