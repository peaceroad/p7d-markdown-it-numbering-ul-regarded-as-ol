// Common helper functions for list processing

export const createBlock = (source, type, tag, nesting, level) => {
  const token = new source.constructor(type, tag, nesting)
  token.level = level
  token.block = true
  if (Array.isArray(source.map)) token.map = source.map.slice()
  return token
}

/**
 * Apply disjoint replacements in source order without shifting the document
 * after every edit. Other core rules may hold a reference to the token array.
 */
export function applyTokenReplacements(tokens, replacements) {
  if (!replacements.length) return

  // Shrinking edits can write directly over already consumed tokens. If an
  // edit grows, preserve the unread suffix before writing into its range.
  const start = replacements[0].start
  const grows = replacements.some(edit => edit.tokens.length > edit.end - edit.start + 1)
  const source = grows ? tokens.slice(start) : tokens
  const offset = grows ? start : 0
  const end = source.length + offset
  let read = start
  let write = start
  for (const edit of replacements) {
    for (; read < edit.start; read++) tokens[write++] = source[read - offset]
    for (const token of edit.tokens) tokens[write++] = token
    read = edit.end + 1
  }
  for (; read < end; read++) tokens[write++] = source[read - offset]
  tokens.length = write
}

const QUOTE_ENDS_IN_BLANK = Symbol('quoteEndsInBlank')

/**
 * List and item opens occupy distinct positions. Their closing token can
 * never be at index zero, so the default value also means "unclosed".
 * @param {Array} tokens - Token array
 * @param {string} [source] - Original lines for ambiguous quote endings
 * @returns {{ closeByOpen: Int32Array, hasNestedHtmlBlock: boolean }}
 */
export function buildListCloseIndexMap(tokens, source) {
  const closeByOpen = new Int32Array(tokens.length)
  const bulletStack = []
  const orderedStack = []
  const listItemStack = []
  let hasNestedHtmlBlock = false
  let quoteDepth = 0
  let shorthandDepth = 0
  let lines

  for (let i = 0; i < tokens.length; i++) {
    const type = tokens[i]?.type
    if (type === 'bullet_list_open') {
      bulletStack.push(i)
      continue
    }
    if (type === 'bullet_list_close') {
      if (bulletStack.length > 0) {
        closeByOpen[bulletStack.pop()] = i
        if (bulletStack.length < shorthandDepth) shorthandDepth = 0
      }
      continue
    }
    if (type === 'ordered_list_open') {
      // Only shorthand needs to re-evaluate gaps after block parsing.
      if (!shorthandDepth && bulletStack.length && i === bulletStack.at(-1) + 2) {
        shorthandDepth = bulletStack.length
      }
      orderedStack.push(i)
      continue
    }
    if (type === 'ordered_list_close') {
      if (orderedStack.length > 0) {
        closeByOpen[orderedStack.pop()] = i
      }
      continue
    }
    if (type === 'list_item_open') {
      listItemStack.push(i)
      continue
    }
    if (type === 'list_item_close') {
      if (listItemStack.length > 0) {
        closeByOpen[listItemStack.pop()] = i
      }
    } else if (type === 'blockquote_open') {
      quoteDepth++
      const { map } = tokens[i]
      // An empty quote may absorb the separating blank in its map. Inside
      // another quote that blank still carries the outer '>' markers.
      if (source && shorthandDepth && map && map[1] > map[0] + 1) {
        lines ??= source.split('\n')
        const last = lines[map[1] - 1]
        if (last !== undefined && /^[>\t ]*$/.test(last) &&
            last.replace(/[ \t]/g, '').length < quoteDepth) tokens[i][QUOTE_ENDS_IN_BLANK] = true
      }
    } else if (type === 'blockquote_close') {
      quoteDepth--
    } else if (type === 'html_block' && tokens[i].level > 0) {
      hasNestedHtmlBlock = true
    }
  }

  return { closeByOpen, hasNestedHtmlBlock }
}

// Block maps can include trailing blanks on the item itself. An empty
// item has no mapped block, so only its own marker line counts as content.
export function hasBlankLineAfter(tokens, previous, next) {
  const start = tokens[next].map?.[0]
  if (start === undefined) return false
  let level = Infinity
  for (let i = previous.close - 1; i >= previous.open; i--) {
    const token = tokens[i]
    if (token.level > level) continue
    // The outer map includes a final quote marker, table delimiter or
    // Setext underline that the last inline's map can omit.
    if (token.type === 'blockquote_close' || token.type === 'table_close' ||
        token.type === 'heading_close') level = token.level
    if (!token.map) continue
    const empty = token.type === 'list_item_open' && tokens[i + 1]?.type === 'list_item_close'
    if (empty) return start > token.map[0] + 1
    return start > token.map[1] || (start === token.map[1] && token[QUOTE_ENDS_IN_BLANK] === true)
  }
  return false
}

// Re-evaluate after splitting or combining lists. An all-1 sequence restarts
// at each list boundary, even when spans display the resolved numbers.
export function createMarkerInfo(markers, itemCount = markers.length) {
  if (!markers.length) return null
  const type = markers[0].type
  const allNumbersIdentical = markers.every(marker => marker.originalNumber === 1)
  if (allNumbersIdentical) {
    for (let i = 0; i < markers.length; i++) markers[i].number = i + 1
  }
  return {
    markers,
    type,
    isConsistent: markers.length === itemCount && markers.every(marker => marker.type === type),
    count: markers.length,
    allNumbersIdentical
  }
}
