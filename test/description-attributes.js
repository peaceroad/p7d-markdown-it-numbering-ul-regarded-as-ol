import assert from 'node:assert/strict'
import MarkdownIt from 'markdown-it'
import attrs, { useUpstream } from './attrs.js'
import plugin from '../index.js'

function parser(mode, first, filter = {}, withDiv = false) {
  const md = new MarkdownIt()
  if (first === true) md.use(attrs, filter)
  md.use(plugin, { descriptionList: true, descriptionListAttrs: mode, descriptionListWithDiv: withDiv })
  if (first === false) md.use(attrs, filter)
  return md
}

const owners = (md, source) => md.parse(source, {}).filter(t => t.nesting === 1 && t.attrs?.length)
const names = token => token.attrs.map(([name]) => name.toLowerCase())
function check(token, tag, id) {
  assert.equal(token.tag, tag)
  assert.equal(token.attrGet('id'), id)
  assert.equal(new Set(names(token)).size, token.attrs.length)
  assert.equal(Object.hasOwn(token, 'attrSet'), false)
}

// Compare one block, adjacent blocks, lines, paragraphs and multiple items.
for (const md of [
  parser('parse'), parser('delegate', true), parser('delegate', false),
  parser('parse', true), parser('parse', false)
]) {
  const intro = '- **項目**\\\n  本文'
  for (const tail of [
    '\n  {#a #b}', '\n  {#a} {#b}', '\n  {#a}\n  {#b}', '\n  {#a}\\\n  {#b}',
    '\n  {#a}\n\n{#b}', '\n\n{#a}\n{#b}', '\n\n{#a}\n\n{#b}',
    '\n\n{ID=a id=b}', '\n\n{#b id=""}', '\n\n{#b id="not valid"}',
    '\n  {#a ID=x #b}', '\n\n{id=a Id=x id=b}'
  ]) {
    assert.equal(md.render(intro + tail), md.render(intro + '\n  {#b}'), tail)
  }
  const second = '\n- **別項**\\\n  別の説明\n  {#b}'
  assert.equal(md.render(intro + '\n  {#a}' + second), md.render(intro + second))

  for (const spec of ['{#a #b}', '{#a ID=b}', '{id=a Id=x #b}', '{ID=a} {#b}']) {
    const source = '- **{名前}** ' + spec + '\\\n  説明'
    assert.ok(md.render(source).includes('<dt id="b">{名前}</dt>'), source)
    check(owners(md, source)[0], 'dt', 'b')
  }
  const one = '- **用語** {.a .a #one class="b a" .c title=old TITLE=new}\\\n  説明'
  const term = owners(md, one)[0]
  check(term, 'dt', 'one')
  assert.equal(term.attrGet('class'), 'a b c')
  assert.equal(term.attrGet('title'), 'new')
  const list = owners(md, intro + '\n  {.a .a #a title=before style="color:red"}\n\n' +
    '{.b .a ID=b title=after style="color:blue"}')[0]
  check(list, 'dl', 'b')
  assert.equal(list.attrGet('class'), 'a b')
  assert.equal(list.attrGet('title'), 'after')
  assert.equal(list.attrGet('style'), 'color:blue')
  const separate = owners(md, '- **用語** {#same}\\\n  説明\n\n{#same}')
  assert.deepEqual(separate.map(t => [t.tag, t.attrGet('id')]), [['dl', 'same'], ['dt', 'same']])

  for (const [item, tag] of [['- 子', 'ul'], ['- ③ 子', 'ol'], ['- **子**\\\n    本文', 'dl']]) {
    const base = '- **親**\n\n  ' + item + '\n\n  '
    for (const sep of [' ', '\n  ', '\n\n  ']) {
      const src = base + '{#old .a .a}' + sep + '{ID=child .b .a}\n\n{#outer}'
      const [outer, child] = owners(md, src)
      check(outer, 'dl', 'outer')
      check(child, tag, 'child')
      assert.ok(child.attrGet('class').endsWith('a b'))
      assert.doesNotMatch(md.render(src), /<p><\/p>/)
    }
  }
}

// Check the targets before the host writes. The final HTML alone cannot
// reveal a setter installed on the wrong element and then restored.
for (const first of [true, false]) {
  for (const [left, right] of [['{', '}'], ['[', ']']]) {
    const config = { leftDelimiter: left, rightDelimiter: right }
    const group = value => left + value + right
    const md = parser('delegate', first, config)
    const host = md.core.ruler.__rules__.find(r => r.name === 'curly_attributes').fn
    const inspect = src => {
      let probes = 0
      let targets
      md.core.ruler.at('curly_attributes', state => {
        if (state.src === src) {
          targets = state.tokens.filter(t => Object.hasOwn(t, 'attrSet')).map(t => t.tag)
        } else probes++
        host(state)
      })
      const tokens = md.parse(src, {})
      assert.ok(tokens.every(t => !Object.hasOwn(t, 'attrSet')))
      assert.ok(probes <= 3, 'isolated probes: ' + probes)
      return { targets, tokens }
    }
    const items = Array.from({ length: 32 }, (_, i) => '- ③ Entry No.' + i)
    assert.deepEqual(inspect(items.join('\n')).targets, [])
    const terms = Array.from({ length: 32 }, (_, i) => '- **Term**\\\n  Entry No.' + i)
    assert.deepEqual(inspect(terms.join('\n')).targets, [])
    const list = inspect(items.join('\n') + '\n' + group('START=8'))
    assert.deepEqual(list.targets, ['ol'])
    assert.equal(list.tokens[0].attrGet('start'), '8')
    const item = inspect('- ③ 本文\n  追記 ' + group('VALUE=9'))
    assert.deepEqual(item.targets, ['li'])
    assert.equal(item.tokens[1].attrGet('value'), '9')
    const both = inspect('- ③ 本文 ' + group('VALUE=9') + '\n  ' + group('START=8'))
    assert.deepEqual(both.targets, ['ol', 'li'])
    assert.equal(both.tokens[0].attrGet('start'), '8')
    assert.equal(both.tokens[1].attrGet('value'), '9')
    const ordinary = inspect('- ③ 本文 ' + group('VALUE=9') + '\n  ただの続き')
    assert.deepEqual(ordinary.targets, [])

    // A following paragraph for the native child is consumed by the host.
    // Only the next separate attribute paragraph needs its own setter.
    const child = '- **語**\n\n  - ③ 子\n\n  ' + group('START=8')
    assert.deepEqual(inspect(child).targets, ['ol'])
    const more = inspect(child + '\n\n  ' + group('START=4'))
    assert.deepEqual(more.targets, ['ol', 'p'])
    assert.equal(more.tokens.find(t => t.tag === 'ol').attrGet('start'), '4')
  }
}

// A paragraph with text ends the child's run of attribute paragraphs.
// Its own suffix and the final description attributes have separate owners.
for (const first of [true, false]) {
  for (const [left, right] of [['{', '}'], ['[', ']'], ['BEGIN', 'END']]) {
    const md = parser('delegate', first, { leftDelimiter: left, rightDelimiter: right })
    const group = value => left + value + right
    const prefix = '- **親**\n\n  - ③ 子\n\n  ' + group('#child START=5') + '\n\n  '
    for (const body of ['本文', '*注* です']) {
      const src = prefix + body + ' ' + group('#here') + '\n  ' + group('.one') + '\n  ' + group('#outer .two')
      const [outer, child, local] = owners(md, src)
      check(outer, 'dl', 'outer')
      check(child, 'ol', 'child')
      check(local, 'p', 'here')
      assert.equal(outer.attrGet('class'), 'one two')
      assert.equal(child.attrGet('start'), '5')
      assert.deepEqual(local.map, [6, 7])
    }
  }
}

// An earlier inline rule can leave empty text after an attribute. Keep
// real spaces and breaks intact. Outside a generated description, upstream
// still requires a single child in a paragraph following a list.
for (const first of [true, false]) {
  const md = parser('delegate', first)
  const reference = parser('delegate', first)
  md.core.ruler.before('numbering_dl_parser', 'trailing_text', state => {
    for (const token of state.tokens) {
      if (token.type === 'inline' && token.content.endsWith('}')) {
        token.children.push(new state.Token('text', '', 0))
      }
    }
  })
  const group = '{#first ID=last .tag .tag START=8}'
  const term = '- **親**\\\n  本文'
  const inputs = [
    term + '\n  ' + group, term + '\n\n' + group,
    term + '\n\n  - ③ 子\n\n  ' + group, term + '\n  {{名前}}'
  ]
  if (!useUpstream) inputs.push(
    '- ③ 子\n' + group, '- ③ 子\n\n' + group,
    '- ① 親\n- ③ 次 ' + group.replace('START', 'VALUE'),
    '- ③ 親\n\n  補足\n  ' + group
  )
  for (const src of inputs) {
    assert.equal(md.render(src), reference.render(src), src)
    assert.ok(md.parse(src, {}).every(t => !Object.hasOwn(t, 'attrSet')))
  }
}

// An item with a custom setter must keep its implementation, even between
// two items using the inherited method.
{
  const md = parser('delegate', true)
  let original
  const writes = []
  md.core.ruler.before('numbering_dl_parser', 'custom_item', state => {
    const item = state.tokens.filter(t => t.type === 'list_item_open')[1]
    const set = item.attrSet
    original = item.attrSet = function (name, value) {
      writes.push([name, value])
      set.call(this, name, value)
    }
  })
  const src = '- ① 甲 {ID=a}\n- ② 乙 {ID=b #next}\n- ③ 丙 {ID=c}'
  const items = md.parse(src, {}).filter(t => t.type === 'list_item_open')
  assert.deepEqual(items.map(t => t.attrGet('id')), ['a', 'next', 'c'])
  assert.deepEqual(writes, [['id', 'b'], ['id', 'next']])
  assert.equal(items[1].attrSet, original)
  assert.ok(!Object.hasOwn(items[0], 'attrSet') && !Object.hasOwn(items[2], 'attrSet'))
}

// The first description paragraph must contain text or inline markup of its
// own. A later block cannot turn an attribute-only paragraph into a body.
for (const md of [
  parser('parse'), parser('parse', true), parser('parse', false),
  parser('delegate', true, { allowedAttributes: ['id'] }), parser('delegate', false),
  parser(false, true)
]) {
  for (const sep of ['\\\n', '  \n', '\n\n']) {
    const term = '- **語**' + sep + '  '
    for (const next of ['本文', '- 子', '> 引用']) {
      const first = term + '{.note}\n\n  ' + next
      assert.match(md.render(first), /^<ul>/, first)
      assert.match(md.render('- **前**\\\n  説明\n' + first), /^<ul>/, first)
    }
    assert.match(md.render(term + '本文\n\n  {.note}\n\n  続き'), /^<dl>/)
    assert.match(md.render(term + '{.note}\n  本文'), /<p>\{\.note\}\n本文<\/p>/)
    assert.match(md.render(term + '\\{.note}\n\n  続き'), /<p>\{\.note\}<\/p>/)
  }
}
assert.match(parser(false).render('- **語**\\\n  {.note}\n\n  本文'), /<p>\{\.note\}<\/p>/)
assert.match(parser('delegate', false, { leftDelimiter: '[', rightDelimiter: ']' })
  .render('- **語**\\\n  [.note]\n\n  本文'), /^<ul>/)

// After the host has handled inline markup, an attribute group must still
// be plain text. An ampersand can be written literally in a quoted value.
for (const md of [parser('parse'), parser('delegate', true), parser('parse', false)]) {
  for (const value of ['A *B*', 'A &amp; B']) {
    const group = '{title="' + value + '"}'
    assert.match(md.render('- **用語** ' + group + '\\\n  本文'), /^<ul>/)
    const body = md.render('- **用語**\\\n  本文\n  ' + group)
    assert.match(body, /^<dl>\n<dt>用語<\/dt>\n<dd>\n<p>本文\n\{title=/)
  }
  assert.match(md.render('- **用語** {title="A & B"}\\\n  本文'), /<dt title="A &amp; B">/)
}

// Reusing a tight item's paragraph tokens must not hide attributes in a dd.
for (const div of [true, false]) {
  for (const md of [
    parser('parse', undefined, {}, div), parser('parse', true, {}, div),
    parser('delegate', true, {}, div), parser('delegate', false, {}, div)
  ]) {
    for (const block of ['## 節', '***', '~~~\n  x\n  ~~~']) {
      const src = '- **語**\\\n  本文\n  ' + block + '\n  補足\n  {#sub}\n  ## 例\n  - 子'
      const tokens = md.parse(src, {})
      const sub = tokens.find(t => t.attrGet('id') === 'sub')
      check(sub, 'p', 'sub')
      assert.deepEqual(tokens.filter(t => t.tag === 'p').map(t => t.hidden),
        [false, false, false, false, true, true], src)
      assert.match(md.render(src), /<p id="sub">補足<\/p>\n<h2>例<\/h2>\n<ul>\n<li>子<\/li>/)
    }
  }
}

// Some attrs versions skip trailing inline markup when locating a suffix.
// Only normalize attributes the active host would apply to the paragraph.
const host = new MarkdownIt().use(attrs)
for (const first of [true, false]) {
  for (const mode of ['delegate', 'parse']) {
    const md = parser(mode, first)
    const body = '本文 {#a ID=b #c .x .x}'
    const prefix = '- **用語**\\\n  ' + body + '\n  '
    for (const end of [
      '*注*', '**注**', '[注](/note)', '![注](note.png)',
      '*注*{.note}', '[注](/note){.note}', '![注](note.png){.note}'
    ]) {
      const src = prefix + end
      const earlier = src + '\n  {.last}\n\n  続き'
      const filtered = parser(mode, first, { allowedAttributeValues: ['a', 'b'] })
      if (!useUpstream) {
        const content = body + '\n' + host.renderInline(end)
        const wrap = html => '<dl>\n<dt>用語</dt>\n<dd>\n' + html + '</dd>\n</dl>\n'
        assert.equal(md.render(src), wrap('<p>' + content + '</p>\n'))
        assert.equal(md.render(earlier), wrap('<p class="last">' + content + '</p>\n<p>続き</p>\n'))
        assert.ok(filtered.render(src).includes(body))
        continue
      }
      const [p] = owners(md, src)
      check(p, 'p', 'c')
      assert.equal(p.attrGet('class'), 'x')
      if (end.endsWith('{.note}')) assert.ok(md.render(src).includes('class="note"'))
      const [combined] = owners(md, earlier)
      check(combined, 'p', 'c')
      assert.equal(combined.attrGet('class'), 'x last')
      check(owners(filtered, src)[0], 'p', 'b')
    }
    for (const end of ['追記', '\x60注\x60']) {
      assert.ok(md.render(prefix + end).includes('本文 {#a ID=b #c .x .x}'))
    }
  }
}

// A suffix on the body precedes the attribute lines of the same paragraph.
// On the final paragraph those lines instead belong to the description list.
const withSuffix = '- **用語**\\\n  本文 {.first #one title=before}\n  {.second #two title=after}'
const continued = withSuffix + '\n\n  続き'
assert.ok(parser('parse').render(continued).includes(
  '<p class="second" id="two" title="after">本文 {.first #one title=before}</p>'))
for (const first of [true, false]) {
  const parsed = parser('parse', first)
  assert.equal(parsed.render(continued), '<dl>\n<dt>用語</dt>\n<dd>\n' +
    '<p class="first second" id="two" title="after">本文</p>\n<p>続き</p>\n</dd>\n</dl>\n')
  const [outer, local] = owners(parsed, withSuffix)
  check(outer, 'dl', 'two')
  check(local, 'p', 'one')
  assert.equal(outer.attrGet('class'), 'second')
  assert.equal(local.attrGet('class'), 'first')

  const ids = '- **語**\n\n  甲 {#a}\n  {#b}\n\n  乙 {#c}\n  {#d}\n\n  続き'
  assert.deepEqual(owners(parsed, ids).map(t => [t.tag, t.attrGet('id')]), [['p', 'b'], ['p', 'd']])

  const filtered = parser('parse', first, {
    allowedAttributes: ['id', 'class'], allowedAttributeValues: ['one', 'first']
  }, true)
  const nested = '- **親**\n\n  - **子**\n\n    子の本文 {.first .omit #one title=omit}\n' +
    '    {.second #two}\n    {.first .third ID=last id=""}\n\n    - 補足'
  const [child] = owners(filtered, nested)
  check(child, 'p', 'last')
  assert.equal(child.attrGet('class'), 'first second third')
  assert.equal(child.attrGet('title'), null)
  assert.deepEqual(child.map, [4, 5])
}

for (const first of [true, false]) {
  // Shorthand can use the host's original setters even when values look
  // like attribute names. Keep the written lines if the host declines.
  const simple = parser('delegate', first)
  const rule = simple.core.ruler.__rules__.find(r => r.name === 'curly_attributes').fn
  const unclaimed = '- **語**\\\n  本文\n  {.one}\\\n  {#二}'
  let inspected = 0
  simple.core.ruler.at('curly_attributes', state => {
    if (state.src === unclaimed) return
    if (state.tokens[0]?.type === 'dl_open') {
      inspected++
      assert.ok(state.tokens.every(t => !Object.hasOwn(t, 'attrSet')))
    }
    rule(state)
  })
  const short = '- **語** {.Term #ID}\\\n  本文 {#local}\n  {.one #a}\n  {.two .one #b}'
  assert.equal(simple.render(short), '<dl class="one two" id="b">\n<dt class="Term" id="ID">語</dt>\n' +
    '<dd>\n<p id="local">本文</p>\n</dd>\n</dl>\n')
  assert.match(simple.render('- **語**\n\n  - 子\n\n  {#child}'), /<ul id="child">/)
  assert.equal(inspected, 2)
  assert.equal(simple.render(unclaimed), parser(false).render(unclaimed))

  const md = parser('delegate', first, {
    allowedAttributes: ['id', 'class'], allowedAttributeValues: ['ok', 'one']
  }, true)
  const source = '- **用語** {#ok ID=one #bad .one .one}\\\n  本文\n  {#ok}\n\n{ID=one}\n\n{#bad}'
  const [list, term] = owners(md, source)
  check(list, 'dl', 'ok')
  check(term, 'dt', 'ok')
  assert.equal(term.attrGet('class'), 'one')
  const multiline = '- **語**\\\n  本文\n  {.one #ok}\n  {.one #bad}\n  {.omit}'
  assert.equal(md.render(multiline), md.render('- **語**\\\n  本文\n  {.one #ok}'))
  const paragraph = md.parse(multiline, {}).find(t => t.type === 'paragraph_open')
  assert.deepEqual(paragraph.map, [1, 2])
  for (const [left, right] of [['[', ']'], ['BEGIN', 'END']]) {
    const custom = parser('delegate', first, { leftDelimiter: left, rightDelimiter: right })
    const block = text => left + text + right
    const src = '- **親** ' + block('#a ID=name') + '\n\n  - 子\n\n  ' +
      block('#old') + '\n  ' + block('ID=child') + '\n\n' + block('#outer')
    const [outer, dt, child] = owners(custom, src)
    check(outer, 'dl', 'outer')
    check(dt, 'dt', 'name')
    check(child, 'ul', 'child')
    const mixed = parser('parse', first, { leftDelimiter: left, rightDelimiter: right })
    const local = '- **語**\n\n  本文 ' + block('#one') + '\n  {#two}\n\n  続き'
    check(owners(mixed, local)[0], 'p', 'two')
  }
  // Preserve unrelated markup and the host's ordinary attribute policy.
  const plain = '- 普通 {#a ID=b}\n- 本文 {.c .c}'
  const ordinary = parser('delegate', first)
  assert.equal(ordinary.render(plain), new MarkdownIt().use(attrs).render(plain))
  const incoming = parser('delegate', first)
  incoming.core.ruler.before('numbering_dl_parser', 'prior_attrs', state => {
    const item = state.tokens.find(t => t.type === 'list_item_open')
    item.attrSet('ID', 'prior')
    item.attrSet('CLASS', 'prior')
    item.attrSet('data-source', 'keep')
  })
  const [prior] = owners(incoming, '- **用語**\\\n  説明')
  check(prior, 'dt', 'prior')
  assert.equal(prior.attrGet('class'), 'prior')
  const [result] = owners(incoming, '- **用語** {#first ID=final .prior .next}\\\n  説明')
  check(result, 'dt', 'final')
  assert.equal(result.attrGet('class'), 'prior next')
  assert.equal(result.attrGet('data-source'), 'keep')

  const customSetter = parser('delegate', first)
  let replacement
  customSetter.core.ruler.after('numbering_dl_parser', 'replace_setter', state => {
    const term = state.tokens.find(t => t.type === 'dt_open')
    replacement = term.attrSet.bind(term)
    term.attrSet = replacement
  })
  assert.equal(owners(customSetter, '- **語** {#a ID=b}\\\n  本文')[0].attrSet, replacement)
}

for (const first of [true, false]) {
  for (const mode of ['delegate', 'parse']) {
    for (const div of [false, true]) {
      const md = parser(mode, first, {}, div)
      const group = '{#old ID=new .a .a}'
      const term = '- **用語**\n\n  '
      for (const suffix of ['', '\n  {.outer}']) {
        const body = term + '本文 ' + group + suffix
        assert.ok(md.render(body).includes('<p id="new" class="a">本文</p>'), body)
      }
      for (const marker of ['- ', '1. ', '- ① ']) {
        const item = term + marker + '子 ' + group
        assert.ok(md.render(item).includes('<li id="new" class="a">'), item)
        const list = term + marker + '子\n  ' + group
        const child = owners(md, list).find(t => t.tag === 'ul' || t.tag === 'ol')
        check(child, marker === '- ' ? 'ul' : 'ol', 'new')
        assert.equal(child.attrGet('class').split(' ').filter(c => c === 'a').length, 1)
        const many = list + '\n\n  {#last .b .a}'
        const merged = owners(md, many).find(t => t.tag === child.tag)
        check(merged, child.tag, 'last')
        assert.ok(merged.attrGet('class').endsWith('a b'))
      }
      const host = new MarkdownIt().use(attrs)
      const disabled = parser(false, first, {}, div)
      const ordinary = '- 子 ' + group
      assert.equal(md.render(ordinary), host.render(ordinary))
      assert.ok(disabled.render(term + ordinary).includes(host.render(ordinary)))
    }
  }
}
