// Phase 2: Token Conversion
// Convert bullet_list to ordered_list based on Phase1 analysis, simplify nesting in default mode

import { applyTokenReplacements, buildListCloseIndexMap, createBlock, createMarkerInfo, hasBlankLineAfter } from './list-helpers.js'
import { inheritAttributes } from './attribute-helpers.js'

/**
 * Convert tokens based on list information
 * @param {Array} tokens - Token array
 * @param {Array} listInfos - List information analyzed in Phase1
 * @param {Object} opt - Options
 * @param {Object} [closeMap] - List boundaries from Phase 1
 * @param {Array} [counterParagraphs] - Visible marker paragraphs to check after inline attributes
 * @returns {boolean} Whether the analyzed stream contains an ordered list
 */
export function convertLists(tokens, listInfos, opt, closeMap, counterParagraphs) {
  const edits = []
  let hasOrderedList = false
  // Phase 1 visits parents first. Work backwards so a parent sees child
  // splits before deciding whether gaps between its blocks make it loose.
  for (let i = listInfos.length - 1; i >= 0; i--) {
    const listInfo = listInfos[i]
    if (listInfo.looseAfterSplit) showDirectParagraphs(tokens, listInfo, closeMap.closeByOpen)
    if (listInfo.shouldConvert) {
      convertBulletToOrdered(tokens, listInfo, counterParagraphs)
      hasOrderedList = true
    } else if (listInfo.originalType === 'ordered_list_open') {
      hasOrderedList = true
    } else if (!opt.unremoveUlNest && startsWithOrderedList(tokens, listInfo.startIndex + 1)) {
      closeMap ??= buildListCloseIndexMap(tokens)
      const start = listInfo.startIndex
      const end = closeMap.closeByOpen[start]
      if (!end) continue
      const items = collectFlatteningItems(tokens, start, end, closeMap.closeByOpen)
      if (!items) continue
      const source = edits.length && edits.at(-1).start < end
        ? mergeChildren(tokens, start, end, items, edits) : tokens
      const parent = listInfos[listInfo.parentIndex]
      edits.push({ start, end, tokens: flattenList(source, tokens[start], tokens[end], items, parent) })
    }
  }

  applyTokenReplacements(tokens, edits.reverse())
  return hasOrderedList
}

function showDirectParagraphs(tokens, list, closeByOpen) {
  tokens[list.startIndex]._isLoose = list.isLoose = true
  const level = list.level + 2
  for (const item of list.items) {
    for (let i = item.startIndex + 1; i < item.endIndex; i++) {
      const token = tokens[i]
      if (closeByOpen[i]) i = closeByOpen[i]
      else if (token.level === level && token.tag === 'p') token.hidden = false
    }
  }
}

// Only "- 1." on the same line is shorthand. A separate bullet or an
// unverified source location must preserve the original list hierarchy.
function startsWithOrderedList(tokens, itemOpen) {
  const child = tokens[itemOpen + 1]
  if (child?.type !== 'ordered_list_open' || child._convertedFromBullet) return false
  const line = tokens[itemOpen].map?.[0]
  return Number.isInteger(line) && line === child.map?.[0]
}

/**
 * Convert bullet_list to ordered_list
 */
function convertBulletToOrdered(tokens, listInfo, counterParagraphs) {
  const { startIndex, endIndex, markerInfo, items = [] } = listInfo

  const open = tokens[startIndex]
  const close = tokens[endIndex]
  if (!open || !close) return

  if (open.type === 'bullet_list_open') {
    open.type = 'ordered_list_open'
    open.tag = 'ol'
    open._convertedFromBullet = true
  }
  if (close.type === 'bullet_list_close') {
    close.type = 'ordered_list_close'
    close.tag = 'ol'
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    const inline = tokens[item.inlineIndex]
    const marker = markerInfo.markers[i].marker
    // Consume only the source marker found in this exact paragraph.
    const body = inline.content.trimStart().slice(marker.length)
    // A marker on its own line can end with a Markdown hard break.
    inline.content = /^[ \t　]*\n/.test(body) ? body : body.replace(/^[ \t　]+/, '')
    if (counterParagraphs) {
      const paragraph = tokens[item.inlineIndex - 1]
      const end = tokens[item.inlineIndex + 1]
      if (!paragraph.hidden && end?.type === 'paragraph_close') {
        counterParagraphs.push(paragraph, inline, end)
      }
    }
  }
}

// An attribute on the item may have been the paragraph's last visible text.
// Preserve breaks, inline markup and attributes on the paragraph itself.
export function hideEmptyCounterParagraphs(paragraphs) {
  for (let i = 0; i < paragraphs.length; i += 3) {
    const open = paragraphs[i]
    const inline = paragraphs[i + 1]
    if (!open.attrs?.length && inline.children?.every(t => t.type === 'text' && !t.content)) {
      open.hidden = paragraphs[i + 2].hidden = true
    }
  }
}

// Child edits lie entirely inside an item. Copy them in source order and
// rebase just the enclosing boundaries, leaving the document index intact.
function mergeChildren(tokens, start, end, items, edits) {
  const local = []
  let read = start
  function copyUntil(stop) {
    while (edits.length && edits.at(-1).start < stop) {
      const child = edits.pop()
      for (; read < child.start; read++) local.push(tokens[read])
      for (const token of child.tokens) local.push(token)
      read = child.end + 1
    }
    for (; read < stop; read++) local.push(tokens[read])
    return local.length
  }
  for (const item of items) {
    item.open = copyUntil(item.open)
    item.innerListOpen = item.open + 1
    for (const range of item.ranges) {
      range.open = copyUntil(range.open)
      range.close = copyUntil(range.close)
    }
    item.innerListClose = copyUntil(item.innerListClose)
    item.close = copyUntil(item.close)
  }
  copyUntil(end + 1)
  return local
}

function collectFlatteningItems(tokens, start, end, closeByOpen) {
  const items = []
  for (let open = start + 1; open < end; open++) {
    if (tokens[open].type !== 'list_item_open') return null
    // Even one item with visible content before its list prevents flattening.
    if (!startsWithOrderedList(tokens, open)) return null
    const close = closeByOpen[open]
    const innerListOpen = open + 1
    const innerListClose = closeByOpen[innerListOpen]
    if (!close || close >= end || !innerListClose || innerListClose >= close) return null

    const ranges = collectListItemRanges(tokens, innerListOpen, innerListClose, closeByOpen)
    const info = tokens[innerListOpen]._markerInfo
    if (!ranges.length || info?.markers?.length !== ranges.length) return null
    const marker = info.markers[0]
    if (items.length && marker.type !== items[0].marker.type) return null
    const mappedSplit = ranges.length > 1 && !!tokens[ranges[0].open].map && !!tokens[ranges[1].open].map
    items.push({ open, close, innerListOpen, innerListClose, ranges, marker, mappedSplit })
    open = close
  }
  return items.length ? items : null
}

// Decide once before rebasing any blocks. A gap before the first remaining
// child belongs to the parent. Later gaps belong to the child list alone.
function flattenedListIsLoose(tokens, items) {
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (i && hasBlankLineAfter(tokens, items[i - 1], item.open)) return true

    const parent = item.ranges[0]
    if (item.mappedSplit) {
      if (hasBlankLineAfter(tokens, parent, item.ranges[1].open)) return true
    } else if (tokens[item.innerListOpen]._isLoose) return true

    // A heading followed by a quote can make the list loose without a
    // paragraph that would have exposed it during marker analysis.
    if (hasBlockGap(tokens, parent)) return true
    if (item.innerListClose + 1 < item.close && hasBlockGap(tokens, item)) return true
  }
  return false
}

// The original list can be loose solely because of a gap elsewhere. Check
// the blocks belonging to this item before moving it to a different list.
function hasBlockGap(tokens, range) {
  const level = tokens[range.open].level + 1
  let previous = -1
  for (let i = range.open + 1; i < range.close; i++) {
    const token = tokens[i]
    if (token.level !== level || token.nesting < 0) continue
    if (previous !== -1 && hasBlankLineAfter(tokens, { open: previous, close: i }, i)) return true
    previous = i
  }
  return false
}

function childrenAreLoose(tokens, ranges) {
  for (let i = 1; i < ranges.length; i++) {
    if (i > 1 && hasBlankLineAfter(tokens, ranges[i - 1], ranges[i].open)) return true
    if (hasBlockGap(tokens, ranges[i])) return true
  }
  return false
}

function flattenList(tokens, source, lastClose, items, parent) {
  const result = []
  let from = 0
  for (let i = 1; i <= items.length; i++) {
    // Native "." and ")" lists have independent counters and paragraph
    // visibility. A blank between groups belongs to neither group.
    if (i < items.length && items[i].marker.suffix === items[from].marker.suffix) continue
    // A blank between the new lists is now a gap between direct blocks of
    // the same parent item, including when that parent needs no conversion.
    if (i < items.length && parent && !parent.isLoose && !parent.looseAfterSplit &&
        hasBlankLineAfter(tokens, items[i - 1], items[i].open)) parent.looseAfterSplit = true
    const split = from > 0 || i < items.length
    const outer = from === 0 ? source : createBlock(source, 'ordered_list_open', 'ol', 1, source.level)
    const close = i === items.length ? lastClose : createBlock(lastClose, 'ordered_list_close', 'ol', -1, source.level)
    if (split) {
      const first = tokens[items[from].open].map[0]
      const last = i < items.length ? tokens[items[i].open].map[0] : tokens[items[i - 1].open].map[1]
      outer.map = [first, last]
      outer._isLoose = false
    }
    appendFlattenedList(result, tokens, outer, close, split ? items.slice(from, i) : items)
    from = i
  }
  return result
}

function appendFlattenedList(result, tokens, outer, close, items) {
  const firstList = tokens[items[0].innerListOpen]
  outer.type = 'ordered_list_open'
  outer.tag = 'ol'
  outer.markup = firstList.markup
  outer._shouldConvert = true
  outer._convertedFromBullet = true
  if (items[0].ranges.length === 1) inheritAttributes(outer, firstList.attrs)
  outer._markerInfo = createMarkerInfo(items.map(item => item.marker))
  result.push(outer)
  const loose = outer._isLoose || flattenedListIsLoose(tokens, items)
  outer._isLoose = loose

  for (const item of items) {
    const parent = item.ranges[0]
    const extraStart = item.innerListClose + 1
    const itemOpen = tokens[item.open]
    const sourceItem = tokens[parent.open]
    itemOpen.info = sourceItem.info
    itemOpen.markup = sourceItem.markup
    inheritAttributes(itemOpen, sourceItem.attrs)
    result.push(itemOpen)
    appendBlocks(result, tokens, parent.open + 1, parent.close, loose, itemOpen.level - sourceItem.level)
    if (item.ranges.length > 1) appendNestedList(result, tokens, item)
    if (extraStart < item.close) {
      appendBlocks(result, tokens, extraStart, item.close, loose)
    }
    tokens[item.close].markup = itemOpen.markup
    result.push(tokens[item.close])
  }

  close.type = 'ordered_list_close'
  close.tag = 'ol'
  close.markup = outer.markup
  result.push(close)
}

function appendBlocks(result, tokens, start, end, loose, shift = 0) {
  const blockLevel = tokens[end].level + shift + 1
  for (let i = start; i < end; i++) {
    const token = tokens[i]
    token.level += shift
    // Only direct paragraphs belong to this item. Preserve paragraph
    // visibility inside blockquotes, nested lists and other containers.
    if (token.level === blockLevel &&
        (token.type === 'paragraph_open' || token.type === 'paragraph_close')) {
      token.hidden = !loose
    }
    result.push(token)
  }
}

function collectListItemRanges(tokens, listOpen, listClose, closeByOpen) {
  const ranges = []
  const itemLevel = (tokens[listOpen].level ?? 0) + 1
  for (let i = listOpen + 1; i < listClose; i++) {
    const token = tokens[i]
    if (token.type !== 'list_item_open' || token.level !== itemLevel) return []
    const close = closeByOpen[i]
    if (!close || close >= listClose) return []
    ranges.push({ open: i, close })
    i = close
  }
  return ranges
}

function appendNestedList(result, tokens, item) {
  // The remaining items already have the correct depth under the promoted
  // parent. Reuse their tokens so plugin metadata and inline children survive.
  const open = tokens[item.innerListOpen]
  const markers = open._markerInfo.markers.slice(1)
  // The old start belonged to the promoted item. Phase 3 derives the new
  // start from the first remaining marker, including a restart at 1.
  if (open.attrs) open.attrs = open.attrs.filter(([name]) => name.toLowerCase() !== 'start')
  open._markerInfo = createMarkerInfo(markers)
  const start = item.ranges[1].open
  const firstMap = tokens[start].map
  if (open.map && firstMap) open.map = [firstMap[0], open.map[1]]
  const tighten = item.mappedSplit && open._isLoose && !childrenAreLoose(tokens, item.ranges)
  if (tighten) open._isLoose = false
  result.push(open)
  for (let i = start; i <= item.innerListClose; i++) {
    const token = tokens[i]
    if (tighten && token.level === open.level + 2 &&
        (token.type === 'paragraph_open' || token.type === 'paragraph_close')) {
      token.hidden = true
    }
    result.push(token)
  }
}
