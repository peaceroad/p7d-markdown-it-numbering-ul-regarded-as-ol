// Phase 1: List Structure Analysis and Marker Detection
// Analyze only, no token conversion
import { detectMarkerTypeWithContext, detectSequencePattern, mayStartMarker } from './types-utility.js'
import { createMarkerInfo, buildListCloseIndexMap } from './list-helpers.js'

/**
 * Collect list information from token array
 * @param {Array} tokens - markdown-it token array
 * @param {Object} [closeMap] - List boundaries for the current token stream
 * @returns {Array} Flat array of list information (including nested lists)
 */
export function analyzeListStructure(tokens, closeMap = buildListCloseIndexMap(tokens)) {
  const listInfos = []

  // Start at any container level. Each root collects its own descendants.
  for (let i = 0; i < tokens.length; i++) {
    const type = tokens[i]?.type
    if (type === 'bullet_list_open' || type === 'ordered_list_open') {
      i = analyzeList(tokens, i, closeMap, listInfos).endIndex
    }
  }
  return listInfos
}

function analyzeList(tokens, startIndex, closeMap, listInfos) {
  const listToken = tokens[startIndex]
  const endIndex = closeMap.closeByOpen[startIndex] || tokens.length - 1
  const level = listToken.level || 0
  const originalType = listToken.type
  const items = []
  const direct = {
    listIndex: listInfos.length,
    paragraphLevel: level + 2,
    hasVisibleParagraph: false,
    contents: originalType === 'bullet_list_open' ? [] : null
  }

  // Register the parent before recursing so conversion receives document order.
  const listInfo = { startIndex, endIndex, level, originalType, items }
  listInfos.push(listInfo)
  for (let i = startIndex + 1; i < endIndex; i++) {
    if (tokens[i].type !== 'list_item_open') continue
    const itemEnd = closeMap.closeByOpen[i] || tokens.length - 1
    items.push(analyzeListItem(tokens, i, itemEnd, closeMap, listInfos, direct))
    i = itemEnd
  }

  const isLoose = direct.hasVisibleParagraph
  listToken._isLoose = isLoose

  const markerInfo = extractMarkerInfo(tokens, listToken, items, direct.contents)
  const shouldConvert = originalType === 'bullet_list_open' && !!markerInfo?.isConsistent

  if (markerInfo) {
    listToken._markerInfo = markerInfo
  }
  if (originalType === 'bullet_list_open') {
    listToken._shouldConvert = shouldConvert
  }

  listInfo.isLoose = isLoose
  listInfo.markerInfo = markerInfo
  listInfo.shouldConvert = shouldConvert
  return listInfo
}

function analyzeListItem(tokens, startIndex, endIndex, closeMap, listInfos, direct) {
  // Only the leading direct paragraph can supply this item's marker.
  const inlineIndex = startIndex + 2
  const first = tokens[startIndex + 1]
  const inline = tokens[inlineIndex]
  const content = inlineIndex < endIndex && first.type === 'paragraph_open' &&
    first.level === direct.paragraphLevel && inline.type === 'inline' &&
    inline.level === direct.paragraphLevel + 1 ? inline.content : ''
  // Every item must supply a marker. A leading list or quote rules out
  // conversion, but its descendants still need analysis.
  if (direct.contents) {
    if (!content || (!direct.contents.length && !mayStartMarker(content))) direct.contents = null
    else direct.contents.push(content)
  }

  for (let i = startIndex + 1; i < endIndex; i++) {
    const token = tokens[i]
    if (token.type === 'paragraph_open' && token.level === direct.paragraphLevel && !token.hidden) {
      direct.hasVisibleParagraph = true
    } else if (token.type === 'bullet_list_open' || token.type === 'ordered_list_open') {
      const child = analyzeList(tokens, i, closeMap, listInfos)
      // A split inside a quote or another container cannot loosen this list.
      if (token.level === direct.paragraphLevel) child.parentIndex = direct.listIndex
      i = child.endIndex
    }
  }
  return { startIndex, endIndex, content, inlineIndex: content ? inlineIndex : -1 }
}

/**
 * Extract marker information
 */
function extractMarkerInfo(tokens, listToken, items, allContents) {
  if (listToken.type === 'bullet_list_open' && !allContents?.length) return null
  const markers = []
  if (listToken.type === 'ordered_list_open') {
    const itemLevel = (listToken.level || 0) + 1
    for (const { startIndex } of items) {
      const token = tokens[startIndex]
      if (token.level !== itemLevel) continue
      const itemNumber = token.info ? parseInt(token.info, 10) : markers.length + 1
      markers.push({
        number: itemNumber,
        originalNumber: itemNumber,
        prefix: '',
        suffix: listToken.markup || token.markup || '.',
        type: 'decimal'
      })
    }
  } else {
    const context = detectSequencePattern(allContents)
    for (const content of allContents) {
      const marker = detectMarkerTypeWithContext(content, context)
      if (!marker.type) return null

      // Keep explicit restarts. Only a whole sequence of first markers counts up.
      marker.originalNumber = marker.number
      markers.push(marker)
    }
  }

  return createMarkerInfo(markers, items.length)
}
