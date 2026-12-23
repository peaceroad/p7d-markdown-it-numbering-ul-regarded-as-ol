// A conservative subset of the host syntax. Only shorthand names can be
// joined across lines without changing key spelling or quoted values.
export const SHORTHAND = /^\{[.#][\p{L}\p{M}\p{N}_-]+(?: +[.#][\p{L}\p{M}\p{N}_-]+)*\}$/u

// Fold ASCII letters in attribute names only. Values, including IDs and
// class names, are case-sensitive. A class may span many source paragraphs.
const htmlName = name => /[A-Z]/.test(name) ? name.replace(/[A-Z]/g, ch => ch.toLowerCase()) : name
const HTML_SPACE = /[\t\n\f\r ]+/
const isValidId = value => value && !HTML_SPACE.test(value)

function addClasses(classes, value) {
  if (HTML_SPACE.test(value)) {
    for (const cls of value.split(HTML_SPACE)) if (cls) classes.add(cls)
  } else if (value) classes.add(value)
  return classes
}

// Generated list attributes win over earlier rules. Preserve the first
// inherited value, join classes and keep the marker-hiding style last.
export function inheritAttributes(token, attrs) {
  if (!attrs?.length) return
  if (!token.attrs) token.attrs = []
  let classes
  const byName = attrs.length > 8 ? new Map(token.attrs.map(pair => [pair[0], pair])) : null
  for (const [key, value] of attrs) {
    const name = htmlName(key)
    const existing = byName ? byName.get(name) : token.attrs.find(attr => attr[0] === name)
    if (!existing) {
      const pair = [name, value]
      token.attrs.push(pair)
      byName?.set(name, pair)
    } else if (name === 'class') {
      classes ??= addClasses(new Set(), existing[1])
      addClasses(classes, value)
    } else if (name === 'style' && value !== existing[1]) {
      existing[1] = value.trimEnd().replace(/;?$/, ';') + ' ' + existing[1]
    }
  }
  if (classes) token.attrs.find(attr => attr[0] === 'class')[1] = [...classes].join(' ')
}

// Reused item tokens can already carry VALUE or ID before conversion.
export function normalizeInheritedAttributes(token) {
  const attrs = token.attrs
  if (!attrs?.some(([key]) => /[A-Z]/.test(key))) return
  token.attrs = null
  inheritAttributes(token, attrs)
}

// Explicit attributes are applied in source order after host filtering.
export function mergeAttributes(token, attrs) {
  if (!attrs?.length) return
  const values = new Map()
  let classes
  for (const [key, value] of token.attrs?.length ? token.attrs.concat(attrs) : attrs) {
    const name = htmlName(key)
    if (name === 'class') {
      addClasses(classes ??= new Set(), value)
    } else if (name === 'id' && !isValidId(value)) continue
    values.set(name, value)
  }
  if (classes) values.set('class', [...classes].join(' '))
  token.attrs = values.size ? [...values] : null
}

// Most tokens inherit the same method. Create an adapter only when that
// method or its ownership changes, even for a list with many attributes.
function adaptSetter(set, own) {
  return {
    set, own,
    write(key, value) {
      const name = htmlName(key)
      if (name === 'class') this.attrJoin(name, value)
      else if (name !== 'id' || isValidId(value)) set.call(this, name, value)
    }
  }
}

function restoreSetter(adapter, token) {
  if (token.attrSet !== adapter.write) return
  if (adapter.own) token.attrSet = adapter.set
  else delete token.attrSet
}

// The host filters before calling attrSet. For mixed-case names it would
// otherwise collapse "#a ID=b #c" to [id=c, ID=b], losing source order.
// Adapt only the target of this group, never the shared Token prototype.
export function prepareTarget(token, raw, opt, direct = false) {
  if (direct && token.attrs) normalizeInheritedAttributes(token)
  // Migrated classes are already combined once on their final owner.
  if (direct && (raw.includes('.') || /class/i.test(raw))) {
    const pending = pendingAttrs(opt)
    pending.classTargets ??= new Set()
    pending.classTargets.add(token)
  }
  if (!/[A-Z#]|id/.test(raw)) return
  if (opt._usesBraces && !raw.includes('=') && SHORTHAND.test(raw)) return
  const pending = pendingAttrs(opt)
  const targets = pending.restoreSetters ??= new Map()
  if (targets.has(token)) return
  const own = Object.hasOwn(token, 'attrSet')
  const adapter = pending.adapter
  if (!adapter || adapter.set !== token.attrSet || adapter.own !== own) {
    pending.adapter = adaptSetter(token.attrSet, own)
  }
  token.attrSet = pending.adapter.write
  targets.set(token, pending.adapter)
}

export function pendingAttrs(opt) {
  return opt._pendingAttrs ??= { migrate: false }
}

// markdown-it-attrs exposes neither its delimiters nor a standalone recognizer.
// Check only ambiguous isolated text, with fresh tokens and no document state.
// A filtered attribute can consume the line even when it leaves no attributes.
export function probeLine(text, opt) {
  const state = new opt._md.core.State(text, opt._md, {})
  const inline = new state.Token('inline', '', 0)
  const child = new state.Token('text', '', 0)
  inline.content = child.content = text
  inline.children = [child]
  inline.level = 1
  state.tokens.push(new state.Token('paragraph_open', 'p', 1), inline,
    new state.Token('paragraph_close', 'p', -1))
  opt._attrsRule(state)
  return !child.content.trim()
}

export function usesBraces(opt) {
  // A three-character, empty group identifies the default delimiters without
  // feeding a dummy name or value to the host's attribute filters.
  return opt._usesBraces ??= probeLine('{ }', opt)
}

// A successful custom line already tells us the outer characters. If the
// first candidate is ordinary prose, try the other common single-character
// pair once. An unknown pair must still allow arbitrary delimiters.
export function customDelimiterSample(opt) {
  if (opt._attrSample === undefined) opt._attrSample = probeLine('[ ]', opt) ? '[ ]' : null
  return opt._attrSample
}

// The host's end-of-block search skips balanced formatting, images and
// breaks. Stop at the last meaningful top-level text, or at inline code.
export function prepareParagraphAttributes(open, children, opt, end = children?.length) {
  for (let i = end - 1; i >= 0; i--) {
    const child = children[i]
    if (child.type === 'code_inline' || child.type === 'math_inline') return
    if (child.type !== 'text' || child.level || !child.content.trim()) continue
    const raw = attributeSuffix(child.content, opt)
    if (raw) prepareTarget(open, raw, opt, true)
    // An inline suffix on a link, emphasis or image can disappear before
    // the host looks for a block suffix on an earlier text token.
    const prev = children[i - 1]
    if (prev?.nesting !== -1 && prev?.type !== 'image') return
    if (usesBraces(opt) && !child.content.startsWith('{')) return
  }
}

function attributeSuffix(text, opt, checkLine = false) {
  // A lowercase list attribute can expose a mixed-case item attribute.
  if (text.length < 3) return
  if (!opt._usesBraces && !opt._attrSample && !checkLine && !/[A-Z.#]|id|class/.test(text)) return
  const sample = usesBraces(opt) ? '{ }' : customDelimiterSample(opt)
  if (!sample) return text
  if (text[text.length - 1] !== sample[sample.length - 1]) return
  const start = text.indexOf(sample[0])
  if (start >= 0) return text.slice(start)
}

// A complete group after a soft break goes to the nearest list. The host
// then checks the preceding text for an independent item suffix.
export function prepareItemAttributes(item, inline, list, opt) {
  const children = inline.children
  const last = children?.at(-1)
  if (last?.type !== 'text') return
  const soft = children.at(-2)?.type === 'softbreak'
  const raw = attributeSuffix(last.content, opt, soft)
  if (!raw) return
  const line = soft && raw === last.content
  if (line && list) prepareTarget(list, raw, opt, true)
  if (!item) return
  // With unknown or multi-character delimiters the ends alone do not
  // establish a whole group. Keep both possible targets in that case.
  if (!line || (!opt._usesBraces && opt._attrSample?.length !== 3)) {
    prepareTarget(item, raw, opt, true)
  }
  if (!line) return
  const previous = children.at(-3)
  if (previous?.type !== 'text') return
  const local = attributeSuffix(previous.content, opt)
  if (local) prepareTarget(item, local, opt, true)
}

// Track live owners after inline parsing and description-list conversion.
// Only the host chooses where an attribute lands. Prepare possible targets
// without reparsing values or moving any attribute between elements.
export function prepareOrderedAttributes(tokens, opt) {
  const opens = []
  let nearestList
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.nesting > 0) {
      opens[token.level] = token
      // For an item's soft break the host searches backwards for the
      // most recent list opener, even if a nested list has already closed.
      if (token.type === 'ordered_list_open') nearestList = token
      else if (token.type === 'bullet_list_open') nearestList = null
      continue
    }
    if (token.type === 'ordered_list_close' && tokens[i + 1]?.type === 'paragraph_open') {
      const inline = tokens[i + 2]
      if (inline?.children?.length === 1) {
        const raw = attributeSuffix(inline.content, opt)
        if (raw) prepareTarget(opens[token.level], raw, opt, true)
      }
    }
    if (token.type !== 'inline') continue
    const item = tokens[i - 2]
    if (item?.type === 'list_item_open') {
      const ordered = opens[item.level - 1]?.type === 'ordered_list_open'
      if (ordered || nearestList) prepareItemAttributes(ordered ? item : null, token, nearestList, opt)
      continue
    }

    // A soft break in a later block can target the outermost consecutive
    // closing tag, including an li or ol outside a quote.
    const children = token.children
    if (children?.at(-2)?.type !== 'softbreak' || children.at(-1)?.type !== 'text') continue
    let end = i + 1
    while (tokens[end + 1]?.nesting === -1) end++
    const close = tokens[end]
    if (close?.type !== 'ordered_list_close' && !(close?.type === 'list_item_close' &&
        opens[close.level - 1]?.type === 'ordered_list_open')) continue
    const raw = attributeSuffix(children.at(-1).content, opt)
    if (raw) prepareTarget(opens[close.level], raw, opt, true)
  }
}

export function finishAttributeTargets({ restoreSetters, classTargets }) {
  restoreSetters?.forEach(restoreSetter)
  if (classTargets) {
    for (const token of classTargets) {
      const classes = token.attrGet('class')
      if (classes && HTML_SPACE.test(classes)) {
        token.attrSet('class', [...addClasses(new Set(), classes)].join(' '))
      }
    }
  }
}
