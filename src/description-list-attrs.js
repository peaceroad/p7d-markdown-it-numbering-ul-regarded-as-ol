// Work with complete inline text lines. Only the built-in mode parses values.
import { createBlock } from './list-helpers.js'
import {
  SHORTHAND, customDelimiterSample, lastChildIndex, mergeAttributes, pendingAttrs,
  prepareParagraphAttributes, prepareTarget, probeLine, usesBraces
} from './attribute-helpers.js'

export const OWN_DL = Symbol('numberingDescriptionList')
const PENDING_ATTRS = Symbol('descriptionAttributes')
const ATTR_CARRIER = Symbol('descriptionAttributeCarrier')
const FOLLOWING_ATTRS = Symbol('followingDescriptionAttributes')

const ATTR_TOKEN_REGEX = /\s*(?:([.#])([\p{L}\p{M}\p{N}_-]+)|([\p{L}\p{M}\p{N}_:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\s"'{}]+)))?)/uy
const ATTR_BLOCK = /[ \t]*\{((?:[^{}"]|"[^"]*")+)\}/y
const BUILTIN_BLOCK = /[ \t]*\{((?:[^{}"']|"[^"]*"|'[^']*')+)\}/y

// Without a companion, recognize attribute syntax for the missing-plugin
// diagnostic. Only the built-in parser needs to collect name/value pairs.
function readAttributes(attrStr, attrs) {
  let cursor = 0

  while (cursor < attrStr.length) {
    ATTR_TOKEN_REGEX.lastIndex = cursor
    const match = ATTR_TOKEN_REGEX.exec(attrStr)
    if (!match) {
      // Allow only trailing whitespace; otherwise reject as invalid attr syntax.
      if (/^\s*$/.test(attrStr.slice(cursor))) {
        break
      }
      return false
    }
    cursor = ATTR_TOKEN_REGEX.lastIndex
    const [, prefix, symbol, name, doubleQuoted, singleQuoted, unquoted] = match
    const value = doubleQuoted ?? singleQuoted ?? unquoted
    if (!attrs) {
      // Bare Japanese text in braces stays text without an active parser.
      if (name && value === undefined && /[^\x00-\x7f]/.test(name)) return false
    } else if (prefix) attrs.push([prefix === '.' ? 'class' : 'id', symbol])
    else attrs.push([name, value ?? ''])
  }
  return cursor > 0
}

const ensureDelegateAttrsAvailable = (opt) => {
  if (opt?.descriptionListAttrs === 'delegate' && !opt._attrsRule) {
    throw new Error('descriptionListAttrs: "delegate" requires markdown-it-attrs when description-list attributes are used. Use md.use(markdownItAttrs) or set descriptionListAttrs: "parse".')
  }
}

function mayContainAttributes(text, opt) {
  if (text.length < 3) return false
  if (!opt._attrsRule || usesBraces(opt)) return text.startsWith('{') && text.endsWith('}')
  // The host uses one delimiter pair. A confirmed line gives us two
  // necessary characters, even for delimiters such as BEGIN and END.
  const sample = opt._attrSample
  return !sample || (text[0] === sample[0] && text.at(-1) === sample.at(-1))
}

function consumesLine(text, opt) {
  if (!opt._attrsRule || !mayContainAttributes(text, opt)) return false

  // Only cache recognition, never parsed attributes or tokens. Options here
  // live for one parse, including all nested description lists.
  const seen = opt._attrLines ??= new Map()
  const cached = seen.get(text)
  if (cached !== undefined) return cached
  const consumed = probeLine(text, opt)
  if (consumed) opt._attrSample ??= text
  else if (!opt._usesBraces) customDelimiterSample(opt)
  seen.set(text, consumed)
  return consumed
}

// Recognize a complete line. Adjacent brace groups are equivalent to a single
// group only if the host actually uses braces. Keep other delimiters intact.
export function readAttributeLine(text, opt, mode = opt.descriptionListAttrs) {
  if (mode === false || text.length < 3) return null
  const delegate = mode === 'delegate' && opt._attrsRule
  if (delegate && !usesBraces(opt)) {
    return consumesLine(text, opt) ? { rawBlock: text } : null
  }
  if (!text.startsWith('{') || !text.endsWith('}')) return null
  const attrs = mode === 'parse' ? [] : null
  const block = attrs ? BUILTIN_BLOCK : ATTR_BLOCK
  let groups
  let offset = 0
  while (offset < text.length) {
    block.lastIndex = offset
    const match = block.exec(text)
    if (!match) {
      return delegate && consumesLine(text, opt) ? { rawBlock: text } : null
    }
    offset = block.lastIndex
    if (!delegate && !readAttributes(match[1], attrs)) return null
    if (!attrs && (offset < text.length || groups)) {
      groups ??= []
      groups.push(match[1].trim())
    }
  }
  if (attrs) return { attrs }
  const rawBlock = groups ? '{' + groups.join(' ') + '}' : text
  // ATTR_BLOCK already paired quotes and excluded nested delimiters.
  // Probe only the cases in which the host can still reject this group.
  if (delegate && (rawBlock.length <= 3 || rawBlock[1] === '"' || rawBlock.includes('\\')) &&
      !consumesLine(rawBlock, opt)) return null
  return { rawBlock }
}

export function hasMeaningfulDescriptionContent(inline, opt, start = 0) {
  const children = inline?.children
  if (!children || start >= children.length) return false
  // A trailing attribute can identify custom delimiters before we start
  // probing the ordinary text of every item in the list.
  const fromEnd = children.length > start + 1 && opt.descriptionListAttrs === 'delegate' &&
    opt._attrsRule && !opt._attrSample && !usesBraces(opt)
  for (let i = start; i < children.length; i++) {
    const child = children[fromEnd ? children.length - 1 - (i - start) : i]
    if (child.type === 'softbreak' || child.type === 'hardbreak') continue
    if (child.type !== 'text') return true
    const line = child.content.trim()
    if (!line) continue
    if (readAttributeLine(line, opt)) continue
    if (opt.descriptionListAttrs === 'delegate' || !consumesLine(line, opt)) return true
  }
  return false
}

// Read lines from the already paired inline tokens. Raw source is needed
// only to find the surviving body's end and preserve escaped backslashes.
function readAttributeTail(inline, opt, mode = opt.descriptionListAttrs) {
  if (mode === false) return null
  const { children, content } = inline
  let lines
  let index = lastChildIndex(children) + 1
  let end = content.length
  while (index > 0) {
    const text = children[--index]
    if (text.type !== 'text') break
    const separator = index ? children[--index] : null
    if (separator && separator.type !== 'softbreak' && separator.type !== 'hardbreak') break
    const line = text.content.trim()
    const group = readAttributeLine(line, opt, mode)
    if (!group) break
    lines ??= []
    group.text = text
    group.separator = separator
    group.index = index
    lines.push(group)
    end = separator ? content.lastIndexOf('\n', end - 1) : 0
    if (end < 0) return null
  }
  if (!lines) return null
  let body = content.slice(0, end)
  if (body.endsWith('\\')) {
    let i = body.length - 1
    while (i >= 0 && body[i] === '\\') i--
    if ((body.length - i - 1) % 2) body = body.slice(0, -1)
  } else if (body.endsWith(' ')) {
    while (content[end - 1] === ' ') end--
    body = content.slice(0, end)
  }
  if (lines.length > 1) lines.reverse()
  return { body, lines }
}

function shortenParagraph(open, inline, close, tail) {
  inline.content = tail.body
  if (!tail.body) return
  for (const token of [open, inline, close]) {
    if (token.map) token.map = [token.map[0], token.map[1] - tail.lines.length]
  }
}

function rebaseTerm(children, start, end) {
  for (let i = start; i < end; i++) children[i].level--
}

export function prepareTerm(dt, inline, children, { term, open, close, leadingAttrs }, opt) {
  const suffix = leadingAttrs?.rawBlock
  inline.content = term
  // Without an external suffix, unwrapping **{name}** would expose the
  // term itself to the host's end-of-block rule. Keep the original pair
  // so real inline attributes on links and code still work inside it.
  if (!suffix && opt._attrsRule && (term.includes('}') || !usesBraces(opt))) {
    inline.children = children.slice(open, close + 1)
    const pending = pendingAttrs(opt)
    pending.terms ??= []
    pending.terms.push([inline, children[open], children[close]])
    return
  }
  rebaseTerm(children, open + 1, close)
  inline.children = children.slice(open + 1, close)
  if (suffix) {
    ensureDelegateAttrsAvailable(opt)
    prepareTarget(dt, suffix, opt, true)
    const attr = new inline.constructor('text', '', 0)
    attr.content = ' ' + suffix
    inline.content += attr.content
    inline.children.push(attr)
  }
}

// Claim the whole run at the list's original level before the parent can
// treat its last paragraph as a trailing attribute of the description.
// Keep the host's filters for attributes following any kind of list.
export function appendFollowingAttributes(out, tokens, end, opt, owner = out[0]) {
  if (opt.descriptionListAttrs === false || tokens[end + 1]?.type !== 'paragraph_open') return end
  const level = tokens[end].level
  if (tokens[end + 1].level !== level) return end
  if (!opt._attrsRule && opt.descriptionListAttrs !== 'parse') return end
  const mode = opt._attrsRule ? 'delegate' : 'parse'
  const attrs = mode === 'parse' ? [] : null
  const native = owner.type !== 'dl_open'
  const start = end
  while (tokens[end + 1]?.type === 'paragraph_open' && tokens[end + 1].level === level) {
    const paragraph = tokens[end + 1]
    const inline = tokens[end + 2]
    const close = tokens[end + 3]
    if (inline?.type !== 'inline' || close?.type !== 'paragraph_close') break
    // Only a whole paragraph can belong to the preceding list. If it
    // starts with prose, leave its suffix for the enclosing description.
    const first = inline.children[0]
    const mixed = inline.children.length > 1 &&
      (first.type !== 'text' || !mayContainAttributes(first.content.trim(), opt))
    const tail = mixed ? null : readAttributeTail(inline, opt, mode)
    // A companion can add a text child before attrs runs. Its list rule
    // then leaves the paragraph in place and its block rule consumes the text.
    if (end === start && opt._attrsRule && !opt._pendingAttrs?.migrate &&
        (!native || (tail && !tail.body))) {
      const pending = pendingAttrs(opt)
      pending.following ??= []
      pending.following.push(inline)
    }
    if (!tail || tail.body) break
    if (attrs) {
      for (const line of tail.lines) attrs.push(...line.attrs)
    } else {
      // The host consumes only the first paragraph after a ul or ol.
      if (native && end !== start) pendingAttrs(opt).migrate = true
      if (owner.level !== level) {
        paragraph.level = close.level = owner.level
        inline.level = owner.level + 1
      }
      out.push(paragraph, inline, close)
      paragraph[FOLLOWING_ATTRS] = owner
      delegateListAttributes(out, paragraph, inline, close, tail, opt)
      if (!paragraph[PENDING_ATTRS]) {
        // A single fallback value can be normalized when it is merged.
        // Multiple writes must retain their order on either possible target.
        const firstNative = native && end === start
        if (!firstNative || /\s/.test(inline.content)) prepareTarget(paragraph, inline.content, opt)
        if (firstNative && owner.type === 'bullet_list_open') prepareTarget(owner, inline.content, opt, true)
      }
    }
    end += 3
  }
  if (attrs) mergeAttributes(owner, attrs)
  return end
}

// The host checks only the raw paragraph's ends after a list or table.
// Keep its children available for local attributes. Protect the surviving
// text after splitting off attribute lines, which can expose a soft break.
function protectBody(inline, afterBlock, opt) {
  if (!opt._attrsRule) return
  if (afterBlock && mayContainAttributes(inline.content, opt) &&
      (opt.descriptionListAttrs === 'delegate' || !consumesLine(inline.content, opt))) {
    const pending = pendingAttrs(opt)
    pending.bodies ??= []
    pending.bodies.push([inline, inline.content])
    inline.content = ''
  }
  if (inline.children.length < 2) return
  const index = lastChildIndex(inline.children)
  const last = inline.children[index]
  const separator = inline.children[index - 1]
  if (separator?.type !== 'softbreak' || last?.type !== 'text' ||
      !mayContainAttributes(last.content, opt)) return
  separator.type = 'hardbreak'
  const pending = pendingAttrs(opt)
  pending.breaks ??= []
  pending.breaks.push([separator, last])
}

export function appendParagraph(out, open, inline, close, final, listAttrs, opt) {
  // Tight-list suppression belongs to the original li, not to the new dd.
  open.hidden = close.hidden = false
  const previous = out.at(-1)?.type
  out.push(open, inline, close)
  if (!opt._attrsRule && !inline.content.endsWith('}')) return
  const afterList = previous === 'bullet_list_close' || previous === 'ordered_list_close'
  const afterTable = previous === 'table_close'
  const tail = readAttributeTail(inline, opt)
  if (tail && !tail.body) {
    // A generated child already had the chance to claim this paragraph.
    // With no active parser, keep it outside the child as ordinary text.
    if (previous === 'dl_close' && !opt._attrsRule) return
    if (afterTable && opt._attrsRule) {
      // The fork keeps a multi-line group as a paragraph and applies
      // the last line to it. Upstream consumes the paragraph instead.
      if (tail.lines.length > 1) prepareTarget(open, tail.lines.at(-1).text.content, opt, true)
      return
    }
    if (afterList) return
  }
  const start = tail?.lines[0].index
  const hasLocalSuffix = opt._attrsRule && opt.descriptionListAttrs !== false &&
    prepareParagraphAttributes(open, inline.children, opt, start)
  if (!tail) return protectBody(inline, afterList || afterTable, opt)
  if (!!start !== !!tail.body) return
  if (opt.descriptionListAttrs === 'parse') {
    const attrs = final ? listAttrs : []
    for (const line of tail.lines) attrs.push(...line.attrs)
    if (!final) {
      if (opt._attrsRule && tail.body) {
        // Let the host apply the earlier inline suffix before merging these lines.
        const pending = pendingAttrs(opt)
        pending.paragraphAttrs ??= []
        pending.paragraphAttrs.push([open, attrs])
        pending.classTargets?.delete(open) // The merge also deduplicates classes.
      } else mergeAttributes(open, attrs)
    } else if (!tail.body) {
      out.length -= 3
      return
    }
    inline.children.length = start
    shortenParagraph(open, inline, close, tail)
  } else {
    ensureDelegateAttrsAvailable(opt)
    delegateLines(out, open, inline, close, tail, opt, final, hasLocalSuffix)
    // The retained attribute line already has a hard break. Only the
    // raw paragraph after a list or table can still need protection.
    if (!hasLocalSuffix && !afterList && !afterTable) return
  }
  protectBody(inline, afterList || afterTable, opt)
}

const joinBraceGroups = lines => '{' + lines.map(line => line.rawBlock.slice(1, -1)).join(' ') + '}'

function delegateListAttributes(out, open, inline, close, tail, opt) {
  const { lines } = tail
  // The host's list rule requires a single text child. Only standard
  // braces can be combined safely. Give other delimiters separate targets.
  if (lines.length > 1 && !opt._usesBraces) {
    return delegateLines(out, open, inline, close, tail, opt, true)
  }
  const first = lines[0]
  inline.content = first.text.content = lines.length === 1 ? first.rawBlock : joinBraceGroups(lines)
  if (inline.children.length !== 1) inline.children = [first.text]
}

function delegateLines(out, open, inline, close, tail, opt, final, hasLocalSuffix) {
  let { lines } = tail
  pendingAttrs(opt).migrate = true
  // Delegate simple classes and IDs together. Keep the source lines for
  // map updates and for restoring the text if the host leaves it alone.
  if (lines.length > 1 && opt._usesBraces && lines.every(line => SHORTHAND.test(line.rawBlock))) {
    inline.children.length = lines[1].index
    lines = [{ ...lines[0], rawBlock: joinBraceGroups(lines) }]
  }
  // A local attribute on the body needs its own target.
  const first = lines[0]
  const keepFirst = tail.body ? !hasLocalSuffix : lines.length === 1
  const keptLines = keepFirst ? 1 : 0
  open[PENDING_ATTRS] = { inline, close, tail, lines, final, keptLines, previous: open.attrs }
  if (keepFirst) {
    first.text.content = first.rawBlock
    if (first.separator) {
      first.breakType = first.separator.type
      first.separator.type = 'hardbreak'
    }
    first.target = open
    open.attrs = null
    prepareTarget(open, first.rawBlock, opt)
    if (lines.length === 1) return
  }

  // A trailing break would hide the body's own suffix from markdown-it-attrs.
  inline.children.length = keepFirst ? lines[1].index : first.index
  for (let i = keptLines; i < lines.length; i++) {
    const line = lines[i]
    const target = createBlock(open, 'paragraph_open', 'p', 1, open.level)
    target[ATTR_CARRIER] = true
    prepareTarget(target, line.rawBlock, opt)
    const group = createBlock(inline, 'inline', '', 0, inline.level)
    group.content = line.text.content = line.rawBlock
    group.children = [line.text]
    line.target = target
    line.group = group
    out.push(target, group, createBlock(close, 'paragraph_close', 'p', -1, open.level))
  }
}

function isEmptyInline(inline) {
  return inline?.type === 'inline' &&
    inline.children?.every(child => child.type === 'text' && !child.content.trim())
}

function isAttributeParagraph(tokens, index, owner) {
  const paragraph = tokens[index]
  if (paragraph?.type !== 'paragraph_open' || paragraph.level !== owner.level ||
      tokens[index + 2]?.type !== 'paragraph_close') return false
  const target = paragraph[FOLLOWING_ATTRS]
  if (target && target !== owner) return false
  if (owner.type !== 'dl_open' && !target && !paragraph[ATTR_CARRIER]) return false
  // A custom delimiter group has a placeholder followed by one paragraph
  // per line. Collect them in the same run as subsequent attribute blocks.
  const pending = paragraph[PENDING_ATTRS]
  if (pending) return target && pending.lines.every(line => !line.text.content)
  const inline = tokens[index + 1]
  // A recognized line may have lost all attributes to the host's filters.
  return isEmptyInline(inline) && (paragraph.attrs?.length || target || paragraph[ATTR_CARRIER])
}

function finishParagraph(open, pending, list) {
  const { inline, close, tail, lines, final, keptLines, previous } = pending
  const target = open[FOLLOWING_ATTRS]
  const first = lines[0]
  if (first.breakType) first.separator.type = first.breakType
  if ((!target && !list) || lines.some(line => line.text.content)) {
    // Restore unclaimed text after linkify and typographer have run.
    if (keptLines) open.attrs = previous
    for (let i = keptLines; i < lines.length; i++) {
      const line = lines[i]
      if (line.separator) inline.children.push(line.separator)
      for (const child of line.group.children) inline.children.push(child)
    }
    if (lines !== tail.lines) {
      first.text.content = tail.lines[0].rawBlock
      for (let i = 1; i < tail.lines.length; i++) {
        const line = tail.lines[i]
        inline.children.push(line.separator, line.text)
      }
    }
    return false
  }

  if (keptLines) {
    // Linkify can shift the separator. Strong-ja can append empty text
    // to the consumed line. Leave any later visible tokens intact.
    const { children } = inline
    const start = children.lastIndexOf(first.separator ?? first.text)
    if (start !== -1) {
      if (lastChildIndex(children) <= start) children.length = start
      else children.splice(start, children[start + 1] === first.text ? 2 : 1)
    }
  }
  const attrs = final && !target ? list.attrs : []
  for (const line of lines) {
    if (line.target.attrs) attrs.push(...line.target.attrs)
  }
  if (keptLines) open.attrs = previous
  if (target) mergeAttributes(target, attrs)
  else if (!final) mergeAttributes(open, attrs)
  shortenParagraph(open, inline, close, tail)
  return final && !tail.body
}

// Compact only consumed paragraphs and collect classes once per generated dl.
// Other rules (e.g. markdown-it-deflist) also emit dl tokens.
export function moveParagraphAttributesToDL(tokens, pending = {}) {
  const { migrate = true, terms, bodies, breaks, following } = pending
  if (pending.paragraphAttrs) {
    for (const [open, attrs] of pending.paragraphAttrs) mergeAttributes(open, attrs)
  }
  if (terms) {
    // Core rules can replace the array or add tokens around the term.
    for (const [inline, open, close] of terms) {
      const { children } = inline
      const start = children.indexOf(open)
      const end = children.lastIndexOf(close)
      if (start < 0 || end <= start) continue
      rebaseTerm(children, start + 1, end)
      children.splice(end, 1)
      children.splice(start, 1)
    }
  }
  if (bodies) {
    for (const [inline, content] of bodies) inline.content = content
  }
  if (breaks) {
    for (const [separator, text] of breaks) {
      separator.type = text.content ? 'softbreak' : 'text'
      if (!text.content) separator.content = '\n'
    }
  }
  if (!migrate && !following?.some(isEmptyInline)) return
  const stack = []
  let write = 0
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.type === 'paragraph_open') {
      // The host can consume a paragraph after a table. Discard our
      // temporary targets even when that original paragraph is gone.
      if (token[ATTR_CARRIER]) {
        i += 2
        continue
      }
      const pending = token[PENDING_ATTRS]
      if (pending) {
        delete token[PENDING_ATTRS]
        if (!finishParagraph(token, pending, stack.at(-1))) {
          tokens[write++] = token
          tokens[write++] = pending.inline
          tokens[write++] = pending.close
        }
        i += 2
        continue
      }
    } else if (token.type === 'dl_open') {
      stack.push(token[OWN_DL] ? { open: token, attrs: [] } : null)
    }
    if (write !== i) tokens[write] = token
    write++
    let list
    if (token.type === 'dl_close') {
      list = stack.pop()
    } else if ((token.type === 'bullet_list_close' || token.type === 'ordered_list_close') &&
        tokens[i + 1]?.[FOLLOWING_ATTRS]) {
      list = { open: tokens[i + 1][FOLLOWING_ATTRS], attrs: [] }
    }
    if (!list) continue
    while (isAttributeParagraph(tokens, i + 1, list.open)) {
      if (tokens[i + 1].attrs) list.attrs.push(...tokens[i + 1].attrs)
      i += 3
    }
    mergeAttributes(list.open, list.attrs)
  }
  tokens.length = write
}
