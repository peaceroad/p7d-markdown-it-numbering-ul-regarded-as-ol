// Phase 5: Span Generation
// Convert markers to span for custom markers and alwaysMarkerSpan mode

import { applyTokenReplacements } from './list-helpers.js'
import { getSymbolForNumber, MAX_LIST_VALUE, MIN_LIST_VALUE, usesNativeListMarker } from './types-utility.js'

// HTML keeps the first occurrence, even if later names differ only in case.
function htmlAttribute(token, name) {
  return token.attrs?.find(([key]) => key.length === name.length && key.toLowerCase() === name)?.[1]
}

function counterValue(token, attr, fallback) {
  const value = htmlAttribute(token, attr)
  if (value === undefined) return fallback
  // HTML accepts an integer prefix after ASCII whitespace only.
  const match = /^[\t\n\f\r ]*([+-]?\d+)/.exec(value)
  if (!match) return fallback
  const number = Number(match[1])
  return number >= MIN_LIST_VALUE && number <= MAX_LIST_VALUE ? number : fallback
}

/**
 * Generate marker spans
 * @param {Array} tokens - Token array
 * @param {Object} opt - Options
 */
export function generateSpans(tokens, opt) {
  if (opt.useCounterStyle) {
    return
  }
  const spanClass = opt.markerSpanClass || 'li-num'
  const contextsByItemLevel = []
  const insertions = []

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.type === 'ordered_list_open') {
      const markerInfo = token._markerInfo
      if (markerInfo && (opt.alwaysMarkerSpan || !usesNativeListMarker(markerInfo.type))) {
        const reversed = htmlAttribute(token, 'reversed') !== undefined
        contextsByItemLevel[token.level + 1] = {
          markerInfo, markerIndex: 0, step: reversed ? -1 : 1,
          next: counterValue(token, 'start', reversed ? markerInfo.markers.length : 1)
        }
      }
    } else if (token.type === 'ordered_list_close') {
      contextsByItemLevel[token.level + 1] = undefined
    } else if (token.type === 'list_item_open') {
      const context = contextsByItemLevel[token.level]
      if (!context) continue
      const marker = context.markerInfo.markers[context.markerIndex++]
      if (!marker) continue

      // A quote, nested list or code block has no leading inline owned by
      // this item. Give the marker its own inline before the first block.
      const first = tokens[i + 1]
      const startsWithText = first?.type === 'paragraph_open' || first?.type === 'heading_open'
      let inline = startsWithText ? tokens[i + 2] : first
      if (inline?.type !== 'inline') {
        inline = new token.constructor('inline', '', 0)
        inline.level = token.level + 1
        inline.block = true
        inline.children = []
        if (token.map) inline.map = [token.map[0], Math.min(token.map[0] + 1, token.map[1])]
        insertions.push({ start: i + 1, end: i, tokens: [inline] })
      }
      const number = counterValue(token, 'value', context.next)
      context.next = Math.max(MIN_LIST_VALUE, Math.min(MAX_LIST_VALUE, number + context.step))
      addMarkerSpanToInline(inline, marker, context.markerInfo.type, number, opt, spanClass)
    }
  }
  applyTokenReplacements(tokens, insertions)
}

function addMarkerSpanToInline(token, marker, type, number, opt, spanClass) {
  // Once a finite symbol table is exhausted, display the resolved ordinal
  // instead of repeating the original first symbol.
  const symbol = getSymbolForNumber(type, number, marker.marker) ?? String(number)
  const suffix = opt.alwaysMarkerSpan || marker.prefix ? marker.suffix : ''
  const markerContent = (marker.prefix || '') + symbol + (suffix || '')

  const TokenClass = token.constructor
  const spanOpen = new TokenClass('span_open', 'span', 1)
  spanOpen.attrSet('class', spanClass)
  spanOpen.attrSet('aria-hidden', 'true')

  const text = new TokenClass('text', '', 0)
  text.level = 1
  text.content = markerContent

  const spanClose = new TokenClass('span_close', 'span', -1)
  token.children ??= []
  const first = token.children.find(child => child.type !== 'text' || child.content)
  if (first && first.type !== 'softbreak' && first.type !== 'hardbreak') {
    const space = new TokenClass('text', '', 0)
    space.content = ' '
    token.children.unshift(spanOpen, text, spanClose, space)
  } else {
    token.children.unshift(spanOpen, text, spanClose)
  }
}
