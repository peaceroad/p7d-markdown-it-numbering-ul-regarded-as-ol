// ListTypes.json related utilities and marker processing

import types from '../listTypes.json' with { type: 'json' }

// Browser list counters use signed 32-bit values for ol[start] and li[value].
export const MAX_LIST_VALUE = 2147483647
export const MIN_LIST_VALUE = -2147483648

const escapeRegExp = (string) => {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const VALID_HTML_TYPES = new Set(['1', 'a', 'A', 'i', 'I'])
const VALID_SPACE_MODES = new Set(['half', 'both', 'none_or_both'])

const validateListTypes = (config) => {
  if (!config || config.schemaVersion !== 1) {
    throw new Error('listTypes.json must declare schemaVersion: 1')
  }
  if (!Array.isArray(config.types) || !Array.isArray(config.patternGroups)) {
    throw new Error('listTypes.json must contain types and patternGroups arrays')
  }

  const patternNames = new Set()
  for (const group of config.patternGroups) {
    if (!group || typeof group.name !== 'string' || !group.name || patternNames.has(group.name)) {
      throw new Error(`Invalid or duplicate pattern group: ${group?.name ?? ''}`)
    }
    if (!Array.isArray(group.patterns) || group.patterns.length === 0) {
      throw new Error(`Pattern group ${group.name} must contain patterns`)
    }
    patternNames.add(group.name)
    for (const pattern of group.patterns) {
      if (typeof pattern?.prefix !== 'string' || typeof pattern?.suffix !== 'string') {
        throw new Error(`Pattern group ${group.name} must use string prefix/suffix values`)
      }
      if (pattern.space !== undefined && !VALID_SPACE_MODES.has(pattern.space)) {
        throw new Error(`Pattern group ${group.name} has invalid space mode: ${pattern.space}`)
      }
    }
  }

  const typeNames = new Set()
  for (const type of config.types) {
    if (!type || typeof type.name !== 'string' || !type.name || typeNames.has(type.name)) {
      throw new Error(`Invalid or duplicate list type: ${type?.name ?? ''}`)
    }
    typeNames.add(type.name)

    const hasSymbols = Array.isArray(type.symbols)
    const hasRange = Array.isArray(type.range)
    const isNumeric = type.numeric === true
    if (Number(hasSymbols) + Number(hasRange) + Number(isNumeric) !== 1) {
      throw new Error(`List type ${type.name} must define exactly one of symbols, range, or numeric: true`)
    }
    if (type.numeric !== undefined && type.numeric !== true) {
      throw new Error(`List type ${type.name} numeric must be true when present`)
    }
    if (type.fullwidthDigits !== undefined && (!isNumeric || type.fullwidthDigits !== true)) {
      throw new Error(`List type ${type.name} fullwidthDigits requires a numeric type and true`)
    }
    if (!Number.isInteger(type.start)) {
      throw new Error(`List type ${type.name} must define an integer start value`)
    }
    if (typeof type.pattern !== 'string' || !patternNames.has(type.pattern)) {
      throw new Error(`List type ${type.name} references an unknown pattern group`)
    }
    if (type.htmlType !== undefined && !VALID_HTML_TYPES.has(type.htmlType)) {
      throw new Error(`List type ${type.name} has invalid htmlType: ${type.htmlType}`)
    }
    if (type.contextSequence !== undefined && type.contextSequence !== true) {
      throw new Error(`List type ${type.name} contextSequence must be true when present`)
    }
    if (type.contextSequence && !hasSymbols) {
      throw new Error(`List type ${type.name} contextSequence requires symbols`)
    }
    if (hasSymbols) {
      if (type.symbols.length === 0 || type.symbols.some(symbol => typeof symbol !== 'string' || !symbol)) {
        throw new Error(`List type ${type.name} must contain non-empty string symbols`)
      }
      if (new Set(type.symbols).size !== type.symbols.length) {
        throw new Error(`List type ${type.name} contains duplicate symbols`)
      }
    }
    if (hasRange) {
      if (type.range.length !== 2 ||
          type.range.some(value => typeof value !== 'string' || Array.from(value).length !== 1)) {
        throw new Error(`List type ${type.name} range must contain two single Unicode characters`)
      }
      if (type.range[0].codePointAt(0) > type.range[1].codePointAt(0)) {
        throw new Error(`List type ${type.name} range must be ascending`)
      }
    }
  }
}

validateListTypes(types)

// Precompiled common regexes to avoid recreating them repeatedly
const ROMAN_DIGITS = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
  [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']
]
const ROMAN_LIKE_REGEX = /^[IVX]+\.?$/i
const LATIN_LETTER_REGEX = /^[a-z]$/i
const MARKER_FALLBACK_REGEX = /^(\S+)/
const PURE_PREFIX_REMOVAL_REGEX = /^[\(（]+/

const suffixChars = new Set()
for (const group of types.patternGroups) {
  for (const { suffix } of group.patterns) {
    for (const ch of suffix) suffixChars.add(ch)
  }
}
const SUFFIX_CHAR_CLASS = [...suffixChars].map(escapeRegExp).join('')
const SUFFIX_CLASS_FOR_REGEX = SUFFIX_CHAR_CLASS.length > 0 ? `[${SUFFIX_CHAR_CLASS}]` : "\\."

const MARKER_SUFFIX_REGEX = new RegExp(`^(\\S+?${SUFFIX_CLASS_FOR_REGEX})`)
const PURE_SUFFIXES_REMOVAL_REGEX = new RegExp(`${SUFFIX_CLASS_FOR_REGEX}+$`)

const extractSequenceMarker = (content) => {
  // A later delimiter in the body (e.g. ア、書類（案） 確認) belongs to the text.
  const trimmed = content.trimStart()
  const match = trimmed.match(MARKER_SUFFIX_REGEX) || trimmed.match(MARKER_FALLBACK_REGEX)
  return match ? match[1] : trimmed
}

const extractSequencePureSymbol = (marker) => (
  marker.replace(PURE_SUFFIXES_REMOVAL_REGEX, '').replace(PURE_PREFIX_REMOVAL_REGEX, '')
)

// Prefer consecutive runs, then the smallest total distance from an
// ascending sequence. Repeated symbols provide no evidence about order.
// The earliest first position breaks ties (ア → gojuon, イ → iroha).
const matchContextSequence = (symbols) => {
  let best = null
  let bestDistance = Infinity
  let bestStart = Infinity
  for (const type of _CONTEXT_SEQUENCE_TYPES) {
    const indexes = type.symbolIndexMap
    const start = indexes.get(symbols[0])
    if (start === undefined) continue
    let previous = start
    let distance = 0
    for (let i = 1; i < symbols.length; i++) {
      const current = indexes.get(symbols[i])
      if (current === undefined) {
        distance = Infinity
        break
      }
      if (current !== previous) distance += Math.abs(current - previous - 1)
      if (distance > bestDistance) break
      previous = current
    }
    if (distance < bestDistance || (distance === bestDistance && distance !== Infinity && start < bestStart)) {
      best = type
      bestDistance = distance
      bestStart = start
    }
  }
  return best ? { type: best.name } : null
}

const matchesRoman = (marker, symbol) =>
  ROMAN_LIKE_REGEX.test(marker) && marker.replace(/\.$/, '').toUpperCase() === symbol

export const detectSequencePattern = (allContents) => {
  if (!allContents?.length) return null

  const firstMarker = extractSequenceMarker(allContents[0])
  const first = extractSequencePureSymbol(firstMarker)
  const contextual = _CONTEXT_SEQUENCE_SYMBOLS.has(first)
  const roman = _UPPER_ROMAN_TYPE?.symbols
  let mayBeRoman = allContents.length <= roman?.length && matchesRoman(firstMarker, roman[0])
  let mayBeLatin = allContents.length >= 2 && LATIN_LETTER_REGEX.test(first)
  if (!contextual && !mayBeRoman && !mayBeLatin) return null

  // Only overlapping symbol tables need the whole sequence. Latin and Roman
  // candidates can be discarded as soon as they stop matching.
  const pureSymbols = contextual ? [first] : null
  const lower = mayBeLatin && first === first.toLowerCase()
  let clearLatin = mayBeLatin && !ROMAN_LIKE_REGEX.test(first)
  for (let i = 1; i < allContents.length; i++) {
    const marker = extractSequenceMarker(allContents[i])
    if (mayBeRoman) mayBeRoman = matchesRoman(marker, roman[i])
    if (contextual || mayBeLatin) {
      const symbol = extractSequencePureSymbol(marker)
      if (contextual) pureSymbols.push(symbol)
      if (mayBeLatin) {
        // A later letter can settle an ambiguous prefix such as i, i or i, x.
        mayBeLatin = LATIN_LETTER_REGEX.test(symbol) && (symbol === symbol.toLowerCase()) === lower
        if (mayBeLatin && !clearLatin && !ROMAN_LIKE_REGEX.test(symbol)) clearLatin = true
      }
    }
    if (!contextual && !mayBeRoman && !mayBeLatin) return null
  }

  if (contextual) {
    const match = matchContextSequence(pureSymbols)
    if (match) return match
  }
  if (mayBeRoman) return { type: 'upper-roman' }
  if (mayBeLatin && clearLatin) return { type: lower ? 'lower-latin' : 'upper-latin' }
  return null
}

// Enhanced marker type detection with context awareness
export const detectMarkerType = (content, allContents = null) => {
  let contextResult = null
  if (Array.isArray(allContents) && allContents.length > 0) {
    contextResult = detectSequencePattern(allContents)
  }
  return detectMarkerTypeWithContext(content, contextResult)
}

export const detectMarkerTypeWithContext = (content, contextResult = null) => {
  if (!content || typeof content !== 'string') {
    return { type: null, marker: null }
  }

  const trimmed = content.trim()
  const match = trimmed && matchMarker(trimmed, contextResult?.type)
  return match || { type: null, marker: null }
}

/**
 * Get the symbol for a specific number in a marker type
 * @param {string} markerType - The marker type name (e.g., 'katakana-iroha', 'lower-roman')
 * @param {number|bigint} number - Resolved ordinal
 * @param {string} [source] Original marker, to preserve emoji keycap presentation
 * @returns {string|null} The symbol for that number, or null if not found
 */
export const getSymbolForNumber = (markerType, number, source = '') => {
  const typeInfo = _TYPE_INFO_BY_NAME.get(markerType)
  if (!typeInfo || (typeof number === 'bigint' && !typeInfo.numeric)) return null

  // For symbol-based types
  if (typeInfo.symbols) {
    const index = number - typeInfo.start
    if (index >= 0 && index < typeInfo.symbols.length) {
      const symbol = typeInfo.symbols[index]
      return source?.includes('\uFE0F\u20E3') ? symbol.replace('\u20E3', '\uFE0F\u20E3') : symbol
    }
  }
  
  if (typeInfo.numeric) {
    const digits = String(number)
    return typeInfo.fullwidthDigits
      ? digits.replace(/[0-9]/g, digit => '０１２３４５６７８９'[digit])
      : digits
  }

  // Roman input uses the configured spelling table. A native counter can
  // continue beyond it when markers repeat or an attribute overrides start.
  if (typeInfo.htmlType === 'i' || typeInfo.htmlType === 'I') {
    if (!Number.isInteger(number) || number < 1 || number > 3999) return null
    let symbol = ''
    for (const [value, digits] of ROMAN_DIGITS) {
      while (number >= value) {
        symbol += digits
        number -= value
      }
    }
    return typeInfo.htmlType === 'I' ? symbol : symbol.toLowerCase()
  }

  // Native Latin list types continue as z, aa, ab, matching HTML ordered-list
  // numbering rather than walking into unrelated Unicode code points.
  if (typeInfo.htmlType === 'a' || typeInfo.htmlType === 'A') {
    let value = number - typeInfo.start + 1
    if (!Number.isInteger(value) || value <= 0) return null
    let symbol = ''
    while (value > 0) {
      value--
      symbol = String.fromCharCode(97 + (value % 26)) + symbol
      value = Math.floor(value / 26)
    }
    return typeInfo.htmlType === 'A' ? symbol.toUpperCase() : symbol
  }

  // Finite code-point ranges must stop at their declared endpoint.
  if (typeInfo.range) {
    const firstCodePoint = typeInfo.range[0].codePointAt(0)
    const targetCodePoint = firstCodePoint + number - typeInfo.start
    if (targetCodePoint < firstCodePoint ||
        targetCodePoint > typeInfo.range[1].codePointAt(0)) {
      return null
    }
    return String.fromCodePoint(targetCodePoint)
  }
  
  return null
}

function markerClassName(type, prefix, suffix, opt) {
  const base = `ol-${type.name}`
  if (!type.htmlType || !opt.addMarkerStyleToClass) return base
  const left = prefix === '(' ? 'round' : prefix === '（' ? 'fullround' : null
  const right = suffix === ')' ? 'round' : suffix === '）' ? 'fullround' : null
  return left || right ? `${base}-with-${left || 'none'}-${right || 'none'}` : base
}

export const getTypeAttributes = (markerType, markerInfo = null, opt = {}) => {
  const type = _TYPE_INFO_BY_NAME.get(markerType)
  if (!type) return { type: '1', class: 'ol-decimal', suffix: '.' }

  const prefix = markerInfo?.prefix
  const suffix = markerInfo?.suffix ?? '.'
  const result = {
    type: type.htmlType || null,
    class: markerClassName(type, prefix, suffix, opt),
    suffix,
    customMarker: !type.htmlType,
    start: type.start
  }
  if (result.customMarker) result.role = 'list'
  if (prefix) result.prefix = prefix
  if (type.symbols) result.symbols = type.symbols
  return result
}

export const usesNativeListMarker = (markerType) => {
  const type = _TYPE_INFO_BY_NAME.get(markerType)
  return !type || !!type.htmlType
}

// The parser removes padding after matching. Only check the boundary here.
const createPatternTail = ({ prefix, suffix, space }) => {
  if (space === 'half') return '(?=[ \t])'
  if (space === 'both') return '(?=[ \t　])'
  if (!suffix) return prefix ? '(?=[ \t　]|$)' : '(?=[ \t　]|\\\\?\\n|$)'
  return space === 'none_or_both' || /[^\u0000-\u00ff]/.test(suffix) ? '' : '(?=[ \t　])'
}

// Each group is shared by all types that use its prefix, suffix and spacing.
const PATTERN_GROUP_MAP = new Map(types.patternGroups.map(group => [
  group.name,
  group.patterns.map(pattern => ({
    prefix: pattern.prefix,
    suffix: pattern.suffix,
    before: '^(' + escapeRegExp(pattern.prefix),
    after: escapeRegExp(pattern.suffix) + ')' + createPatternTail(pattern)
  }))
]))

const getRangePattern = (type) => {
  if (type.numeric) return type.fullwidthDigits ? '[０-９]+' : '\\d+'
  const start = type.range[0].codePointAt(0)
  const end = type.range[1].codePointAt(0)
  return `[\\u{${start.toString(16)}}-\\u{${end.toString(16)}}]`
}

const COMPILED_TYPES = types.types.map(type => {
  const patterns = []
  const group = PATTERN_GROUP_MAP.get(type.pattern)
  const symbolIndexMap = type.symbols ? new Map() : null
  const addPatterns = (symbolPattern, symbolIndex) => {
    for (const { before, after, prefix, suffix } of group) {
      patterns.push({
        regex: new RegExp(before + symbolPattern + after, 'u'),
        prefix,
        suffix,
        symbolIndex
      })
    }
  }
  if (type.symbols) {
    for (const [i, symbol] of type.symbols.entries()) {
      symbolIndexMap.set(symbol, i)
      // Both 1 + U+20E3 and 1 + U+FE0F + U+20E3 denote the same keycap.
      addPatterns(escapeRegExp(symbol).replace('\u20E3', '\uFE0F?\u20E3'), i)
    }
  } else {
    addPatterns(getRangePattern(type), 0)
  }
  return { name: type.name, patterns, symbolIndexMap }
})

export const compiledTypes = () => COMPILED_TYPES

const _TYPE_INFO_BY_NAME = new Map(types.types.map(type => [type.name, type]))
const _UPPER_ROMAN_TYPE = _TYPE_INFO_BY_NAME.get('upper-roman')
const _CONTEXT_SEQUENCE_TYPES = COMPILED_TYPES.filter(type => _TYPE_INFO_BY_NAME.get(type.name).contextSequence)
const _CONTEXT_SEQUENCE_SYMBOLS = new Set(
  _CONTEXT_SEQUENCE_TYPES.flatMap(type => [...type.symbolIndexMap.keys()])
)

const addCandidate = (buckets, codePoint, entry) => {
  const candidates = buckets.get(codePoint)
  if (candidates) candidates.push(entry)
  else buckets.set(codePoint, [entry])
}

const indexBySymbol = (buckets, entry) => {
  const { type, symbolIndex } = entry
  if (type.symbols) {
    addCandidate(buckets, type.symbols[symbolIndex].codePointAt(0), entry)
    return
  }
  const [first, last] = type.numeric ? (type.fullwidthDigits ? ['０', '９'] : ['0', '9']) : type.range
  const end = last.codePointAt(0)
  for (let code = first.codePointAt(0); code <= end; code++) {
    addCandidate(buckets, code, entry)
  }
}

const _FLATTENED_PATTERNS_BY_LEAD = (() => {
  const buckets = new Map()
  // Explicit symbols (including Roman numerals) precede ranges and numbers.
  for (const symbolsOnly of [true, false]) {
    for (const compiled of COMPILED_TYPES) {
      const type = _TYPE_INFO_BY_NAME.get(compiled.name)
      if (!!type.symbols !== symbolsOnly) continue
      for (const pattern of compiled.patterns) {
        const entry = { ...pattern, type }
        if (entry.prefix) addCandidate(buckets, entry.prefix.codePointAt(0), entry)
        else indexBySymbol(buckets, entry)
      }
    }
  }

  // A shared prefix such as "(" alone barely narrows the search. Only skip
  // past it when every candidate has that prefix, preserving mixed priorities.
  for (const [lead, entries] of buckets) {
    const prefix = entries[0].prefix
    if (!prefix || !entries.every(entry => entry.prefix === prefix)) continue
    const bySymbol = new Map()
    for (const entry of entries) indexBySymbol(bySymbol, entry)
    buckets.set(lead, { prefix, bySymbol })
  }
  return buckets
})()

// A non-marker first character rules out the entire bullet list before
// collecting the other items for sequence detection.
export const mayStartMarker = content =>
  _FLATTENED_PATTERNS_BY_LEAD.has(content.trimStart().codePointAt(0))

const matchMarker = (text, preferredType) => {
  const bucket = _FLATTENED_PATTERNS_BY_LEAD.get(text.codePointAt(0))
  if (!bucket) return null
  const candidates = Array.isArray(bucket)
    ? bucket
    : bucket.bySymbol.get(text.codePointAt(bucket.prefix.length))
  if (!candidates) return null

  // Try the list-wide interpretation first, then fall back to normal priority.
  if (preferredType) {
    for (const entry of candidates) {
      if (entry.type.name !== preferredType) continue
      const match = matchRegexEntry(text, entry)
      if (match) return match
    }
  }
  for (const entry of candidates) {
    if (entry.type.name === preferredType) continue
    const match = matchRegexEntry(text, entry)
    if (match) return match
  }
  return null
}

const matchRegexEntry = (text, entry) => {
  const result = entry.regex.exec(text)
  if (!result) return null

  const marker = result[1]
  const { type, prefix, suffix } = entry
  let number
  if (type.symbols) {
    number = type.start + entry.symbolIndex
  } else if (type.numeric) {
    // An unspaced digit after a fullwidth dot usually belongs to a
    // decimal, date or version. Keep the entire number in the item text.
    if (type.fullwidthDigits && suffix === '．' && /[0-9０-９]/.test(text[marker.length])) return null
    const digits = marker.slice(prefix.length, marker.length - suffix.length)
    number = parseInt(type.fullwidthDigits ? digits.normalize('NFKC') : digits, 10)
    if (number > MAX_LIST_VALUE) return null
  } else {
    number = type.start + marker.codePointAt(prefix.length) - type.range[0].codePointAt(0)
  }
  return { type: type.name, marker, number, prefix, suffix }
}
