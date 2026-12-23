// Convert **Term** bullets after inline pairing and before attribute processing.
import { applyTokenReplacements, createBlock } from './list-helpers.js'
import { inheritAttributes, mergeAttributes, prepareItemAttributes } from './attribute-helpers.js'
import {
  appendParagraph, appendFollowingAttributes, hasMeaningfulDescriptionContent,
  OWN_DL, prepareTerm, readAttributeLine
} from './description-list-attrs.js'

// A cheap prefilter for a bullet list, shared with the pre-inline pass.
export function startsWithTerm(tokens, index) {
  return tokens[index + 2]?.type === 'paragraph_open' && tokens[index + 3]?.content?.startsWith('**')
}

export function processDescriptionList(tokens, opt) {
  const replacements = []
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type !== 'bullet_list_open') continue
    const edit = convertDescriptionList(tokens, i, opt)
    if (!edit) continue
    replacements.push(edit)
    i = edit.end
  }
  applyTokenReplacements(tokens, replacements)
}

// Match every direct item and locate the closing boundary in one walk.
// No tokens are changed until the entire list has qualified.
function matchDescriptionList(tokens, listStart, opt) {
  const level = tokens[listStart].level
  const items = []
  let open = -1
  for (let i = listStart + 1; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.level === level) {
      return token.type === 'bullet_list_close' && items.length && open === -1
        ? { end: i, items } : null
    }
    if (token.level !== level + 1) continue
    if (token.type === 'list_item_open') {
      open = i
      continue
    }
    if (token.type !== 'list_item_close' || open < 0) return null

    const firstPara = open + 1
    const paragraph = tokens[firstPara]
    const inline = tokens[firstPara + 1]
    if (paragraph.type !== 'paragraph_open' || paragraph.level !== level + 2 ||
        inline?.type !== 'inline' || tokens[firstPara + 2]?.type !== 'paragraph_close') return null
    const dlCheck = matchTerm(inline, opt)
    if (!dlCheck) return null
    // Only the first description block can qualify the item, even when a
    // hard break puts that block in the same paragraph as the term.
    const hasBody = dlCheck.explicitBreakDescription
      ? hasMeaningfulDescriptionContent(inline, opt, dlCheck.descriptionStart)
      : hasDescriptionBlock(tokens, firstPara, i, dlCheck, opt)
    if (!hasBody) return null
    items.push({ open, close: i, firstPara, dlCheck })
    open = -1
  }
  return null
}

const DESCRIPTION_BLOCKS = new Set([
  'bullet_list_open', 'ordered_list_open', 'blockquote_open', 'fence', 'code_block', 'table_open'
])

const hasDescriptionBlock = (tokens, firstPara, end, dlCheck, opt) => {
  const start = firstPara + 3
  if (start >= end) return false
  const next = tokens[start]
  const term = tokens[firstPara]
  if (next.level !== term.level) return false
  if (next.type === 'paragraph_open') {
    return hasMeaningfulDescriptionContent(tokens[start + 1], opt)
  }
  if (!DESCRIPTION_BLOCKS.has(next.type)) return false
  if (next.type === 'blockquote_open' && tokens[start + 1]?.type === 'blockquote_close') return false
  if ((next.type === 'fence' || next.type === 'code_block') && !next.content.trim()) return false

  // A block can interrupt a paragraph with no separator. markdown-it trims
  // trailing spaces before this rule, so check the original term line.
  if (dlCheck.breakBeforeBlock) return true
  if (!term.map || !next.map) return false
  if (next.map[0] > term.map[1]) return true
  if (typeof opt._source !== 'string') return false
  opt._sourceLines ??= opt._source.split('\n')
  return opt._sourceLines[term.map[1] - 1]?.endsWith('  ') ?? false
}

// Use the host's actual emphasis pairing, including links, escapes and code.
// markdown-it leaves empty text tokens on both sides of a strong pair.
function matchTerm(inline, opt) {
  const { content, children } = inline
  if (!content.startsWith('**') || !children?.length) return null
  let open = 0
  while (children[open]?.type === 'text' && !children[open].content) open++
  if (children[open]?.type !== 'strong_open' || children[open].level !== 0) return null

  let close = open + 1
  for (; close < children.length; close++) {
    const token = children[close]
    if (token.type === 'strong_close' && token.level === 0) break
    if (token.type === 'softbreak' || token.type === 'hardbreak') return null
  }
  if (close === children.length || close === open + 1) return null

  let suffix = ''
  let next = close + 1
  while (children[next]?.type === 'text') suffix += children[next++].content
  const newline = content.indexOf('\n')
  const explicit = newline !== -1
  if (explicit ? children[next]?.type !== 'hardbreak' : next !== children.length) return null
  let line = explicit ? content.slice(0, newline) : content
  const backslash = line.endsWith('\\')
  if (explicit && !backslash && !line.endsWith('  ')) return null
  if (backslash) {
    line = line.slice(0, -1)
    if (!explicit && suffix.endsWith('\\')) suffix = suffix.slice(0, -1)
  }
  // Verify the raw first line too. An inline code span or link may have
  // swallowed the first newline before the first visible hard break.
  line = line.trimEnd()
  suffix = suffix.trimEnd()
  const end = line.length - suffix.length - 2
  if (end <= 2 || !line.endsWith('**' + suffix) || /\s/.test(content[2]) || /\s/.test(line[end - 1])) return null
  const leadingAttrs = suffix ? readAttributeLine(suffix.trimStart(), opt) : null
  if (suffix && !leadingAttrs) return null
  return {
    term: content.slice(2, end), open, close, leadingAttrs,
    explicitBreakDescription: explicit ? content.slice(newline + 1) : '',
    descriptionStart: next + 1, breakBeforeBlock: backslash
  }
}

// Match a whole list before making edits. Rejected lists may still contain
// convertible descendants, so the caller continues at the next token.
function convertDescriptionList(tokens, listStart, opt) {
  if (!startsWithTerm(tokens, listStart)) return null
  const match = matchDescriptionList(tokens, listStart, opt)
  if (!match) return null

  const source = tokens[listStart]
  const dlOpen = createBlock(source, 'dl_open', 'dl', 1, source.level)
  inheritAttributes(dlOpen, source.attrs)
  dlOpen[OWN_DL] = true
  const newTokens = [dlOpen]
  const listAttrs = opt.descriptionListAttrs === 'parse' ? [] : null
  for (const item of match.items) {
    appendDescriptionItem(newTokens, tokens, item, dlOpen, listAttrs, opt)
  }
  newTokens.push(createBlock(tokens[match.end], 'dl_close', 'dl', -1, source.level))
  mergeAttributes(dlOpen, listAttrs)
  const end = appendFollowingAttributes(newTokens, tokens, match.end, opt)
  return { start: listStart, end, tokens: newTokens }
}

// Emit directly into the list buffer. Revisit only potential nested terms.
const appendDescriptionItem = (out, tokens, item, dlOpen, listAttrs, opt) => {
  const { open, close, firstPara, dlCheck } = item
  const parentLevel = dlOpen.level
  const pairLevel = parentLevel + (opt.descriptionListWithDiv ? 2 : 1)
  const paragraph = tokens[firstPara]

  // Only the first line starts a fresh paragraph. Subsequent indentation may
  // belong to a code span or be meaningful Japanese whitespace.
  const descStart = dlCheck.explicitBreakDescription.replace(/^[ \t]+/, '')

  if (opt.descriptionListWithDiv) {
    const divOpen = createBlock(tokens[open], 'div_open', 'div', 1, parentLevel + 1)
    const divClass = opt.descriptionListDivClass
    if (divClass) {
      divOpen.attrs = [['class', divClass]]
    }
    out.push(divOpen)
  }

  const dtOpen = createBlock(paragraph, 'dt_open', 'dt', 1, pairLevel)
  if (paragraph.map) dtOpen.map[1] = paragraph.map[0] + 1
  inheritAttributes(dtOpen, tokens[open].attrs)
  mergeAttributes(dtOpen, dlCheck.leadingAttrs?.attrs)
  out.push(dtOpen)

  const sourceInline = tokens[firstPara + 1]
  const dtInline = descStart ? new paragraph.constructor('inline', '', 0) : sourceInline
  dtInline.block = true
  dtInline.level = pairLevel + 1
  if (dtOpen.map) dtInline.map = dtOpen.map.slice()
  prepareTerm(dtOpen, dtInline, sourceInline.children, dlCheck, opt)
  out.push(dtInline, createBlock(dtOpen, 'dt_close', 'dt', -1, pairLevel))

  const ddOpen = createBlock(tokens[open], 'dd_open', 'dd', 1, pairLevel)
  if (ddOpen.map && paragraph.map) {
    ddOpen.map[0] = descStart ? paragraph.map[0] + 1 : tokens[firstPara + 3]?.map?.[0] ?? paragraph.map[1]
  }
  out.push(ddOpen)

  // First paragraph in dd (if description exists)
  if (descStart) {
    const pOpen = createBlock(paragraph, 'paragraph_open', 'p', 1, pairLevel + 1)
    if (pOpen.map) pOpen.map[0]++

    sourceInline.level = pairLevel + 2
    sourceInline.content = descStart
    sourceInline.children = sourceInline.children.slice(dlCheck.descriptionStart)
    if (pOpen.map) sourceInline.map = pOpen.map.slice()
    const pClose = createBlock(pOpen, 'paragraph_close', 'p', -1, pairLevel + 1)
    appendParagraph(out, pOpen, sourceInline, pClose, firstPara + 3 === close, listAttrs, opt)
  }

  let childList
  for (let i = firstPara + 3; i < close; i++) {
    const token = tokens[i]
    // Let the child claim its whole run of attribute paragraphs before
    // interpreting any remaining paragraphs as part of this description.
    if (token.type === 'bullet_list_open') {
      const nested = convertDescriptionList(tokens, i, opt)
      if (nested) {
        for (const child of nested.tokens) {
          if (opt.descriptionListWithDiv) child.level++
          out.push(child)
        }
        i = nested.end
        continue
      }
    }
    if (token.level === paragraph.level) {
      if (token.type === 'bullet_list_open' || token.type === 'ordered_list_open') {
        childList = token
      } else if (childList && (token.type === 'bullet_list_close' || token.type === 'ordered_list_close')) {
        out.push(token)
        i = appendFollowingAttributes(out, tokens, i, opt, childList)
        if (opt.descriptionListWithDiv) token.level++
        childList = undefined
        continue
      }
    }
    if (childList?.type === 'bullet_list_open' && token.type === 'inline' &&
        token.level === paragraph.level + 3 && tokens[i - 2]?.type === 'list_item_open' &&
        opt._attrsRule && opt.descriptionListAttrs !== false) {
      prepareItemAttributes(tokens[i - 2], token, childList, opt)
    }
    if (token.type === 'paragraph_open' && token.level === paragraph.level &&
        tokens[i + 1]?.type === 'inline' && tokens[i + 2]?.type === 'paragraph_close') {
      if (opt.descriptionListWithDiv) {
        token.level++
        tokens[i + 1].level++
        tokens[i + 2].level++
      }
      appendParagraph(out, token, tokens[i + 1], tokens[i + 2], i + 3 === close, listAttrs, opt)
      i += 2
      continue
    }
    if (opt.descriptionListWithDiv) token.level++
    out.push(token)
  }

  out.push(createBlock(ddOpen, 'dd_close', 'dd', -1, pairLevel))

  if (opt.descriptionListWithDiv) {
    out.push(createBlock(tokens[open], 'div_close', 'div', -1, parentLevel + 1))
  }
}
