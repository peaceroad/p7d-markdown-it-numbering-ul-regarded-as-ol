// Phase 3: Attribute Addition
// Add type, class, and data-* attributes to ordered lists

import { inheritAttributes, normalizeInheritedAttributes } from './attribute-helpers.js'
import { getTypeAttributes } from './types-utility.js'

const WHITESPACE_SUFFIX_REGEX = /^[ \u3000]+$/

/**
 * Add attributes to lists
 * @param {Array} tokens - Token array
 * @param {Object} opt - Options
 * @returns {boolean} Whether any ordered list needs marker spans
 */
export function addAttributes(tokens, opt) {
  const orderedListStack = []
  let needsSpans = false

  // Add list attributes and normalize direct list-item values in one pass.
  // Keeping a small stack avoids rescanning every ordered-list subtree for its
  // direct items, which otherwise becomes O(tokens * nesting depth).
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]

    if (token.type === 'ordered_list_open') {
      const context = prepareOrderedList(token, opt)
      if (context.needsSpan) needsSpans = true
      orderedListStack.push(context)
      continue
    }
    if (token.type === 'ordered_list_close') {
      orderedListStack.pop()
      continue
    }
    if (token.type !== 'list_item_open' || orderedListStack.length === 0) {
      continue
    }

    const context = orderedListStack[orderedListStack.length - 1]
    if (token.level === context.level + 1) {
      updateListItemValue(token, context)
    }
  }
  return needsSpans
}

function prepareOrderedList(token, opt) {
  const info = token._markerInfo
  const first = info?.markers?.[0]
  const { type, class: className, prefix, suffix } = getTypeAttributes(info?.type, first, opt)
  const needsSpan = !!info && !opt.useCounterStyle && (opt.alwaysMarkerSpan || !type)
  const previous = token.attrs
  const attrs = []
  if (needsSpan) {
    attrs.push(['role', 'list'])
    if (opt.hasListStyleNone) attrs.push(['style', 'list-style: none;'])
  } else if (!opt.useCounterStyle) {
    attrs.push(['type', type])
  }

  // A generated start wins over an inherited one. Keep the number for
  // the item counter instead of parsing the attribute we just wrote.
  const firstNumber = first?.originalNumber ?? first?.number ?? 1
  if (firstNumber !== 1) attrs.push(['start', String(firstNumber)])
  attrs.push(['class', className])
  if (!opt.omitMarkerMetadata) {
    if (prefix) attrs.push(['data-marker-prefix', prefix])
    if (suffix && !WHITESPACE_SUFFIX_REGEX.test(suffix)) attrs.push(['data-marker-suffix', suffix])
  }
  token.attrs = attrs
  inheritAttributes(token, previous)
  let start = firstNumber
  if (firstNumber === 1 && previous?.length) {
    const inherited = parseInt(token.attrGet('start'), 10)
    if (!Number.isNaN(inherited)) start = inherited
  }

  return {
    needsSpan,
    level: token.level,
    markers: info?.allNumbersIdentical ? null : info?.markers,
    markerIndex: 0,
    markerExpectedValue: start,
    normalizedExpectedValue: start
  }
}

function updateListItemValue(token, context) {
  // An upstream value can change the HTML counter independently of the
  // source sequence. Locate it only once, even at an explicit restart.
  let valueIndex = -1
  if (token.attrs) {
    normalizeInheritedAttributes(token)
    valueIndex = token.attrIndex('value')
  }
  let explicit
  if (context.markers) {
    const number = context.markers[context.markerIndex++]?.number
    if (number !== undefined && number !== context.markerExpectedValue) {
      explicit = number
      token.attrs ??= []
      if (valueIndex === -1) valueIndex = token.attrs.length
      token.attrs[valueIndex] = ['value', String(number)]
    }
    context.markerExpectedValue = (number === undefined ? context.markerExpectedValue : number) + 1
  }

  if (valueIndex !== -1) {
    const itemValue = explicit ?? parseInt(token.attrs[valueIndex][1], 10)
    if (itemValue === context.normalizedExpectedValue) {
      token.attrs.splice(valueIndex, 1)
      if (!token.attrs.length) token.attrs = null
    } else {
      context.normalizedExpectedValue = itemValue
    }
  }
  context.normalizedExpectedValue++
}
