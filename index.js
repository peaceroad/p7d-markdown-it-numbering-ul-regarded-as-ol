import { startsWithTerm, processDescriptionList } from './src/phase0-description-list.js'
import { prepareOrderedAttributes, finishAttributeTargets } from './src/attribute-helpers.js'
import { moveParagraphAttributesToDL } from './src/description-list-attrs.js'
import { analyzeListStructure } from './src/phase1-analyze.js'
import { convertLists, hideEmptyCounterParagraphs } from './src/phase2-convert.js'
import { addAttributes } from './src/phase3-attributes.js'
import { processHtmlBlocks } from './src/phase4-html-blocks.js'
import { generateSpans } from './src/phase5-spans.js'
import { registerLiteralLists } from './src/preprocess-literal-lists.js'
import { buildListCloseIndexMap } from './src/list-helpers.js'

const INSTALL_FLAG = Symbol.for('@peaceroad/markdown-it-numbering-ul-regarded-as-ol/installed')

const DEFAULT_OPTIONS = Object.freeze({
  descriptionList: false,
  descriptionListWithDiv: false,
  descriptionListDivClass: '',
  descriptionListAttrs: 'delegate',
  unremoveUlNest: false,
  alwaysMarkerSpan: false,
  markerSpanClass: 'li-num',
  hasListStyleNone: false,
  omitMarkerMetadata: false,
  useCounterStyle: false,
  addMarkerStyleToClass: false,
  enableLiteralNumberingFix: false
})

const mditNumberingUl = (md, option) => {
  if (md[INSTALL_FLAG]) {
    throw new Error('@peaceroad/markdown-it-numbering-ul-regarded-as-ol is already registered on this markdown-it instance')
  }

  const opt = { ...DEFAULT_OPTIONS }
  for (const [name, value] of Object.entries(option ?? {})) {
    if (value === undefined || !Object.hasOwn(DEFAULT_OPTIONS, name)) continue
    if (typeof DEFAULT_OPTIONS[name] === 'boolean' && typeof value !== 'boolean') {
      throw new TypeError(name + ' must be a boolean')
    }
    opt[name] = value
  }

  const normalizedMarkerSpanClass = typeof opt.markerSpanClass === 'string'
    ? opt.markerSpanClass.trim()
    : ''
  opt.markerSpanClass = normalizedMarkerSpanClass || 'li-num'
  opt.descriptionListDivClass = typeof opt.descriptionListDivClass === 'string'
    ? opt.descriptionListDivClass.trim()
    : ''
  if (opt.descriptionListAttrs !== 'delegate' &&
      opt.descriptionListAttrs !== 'parse' &&
      opt.descriptionListAttrs !== false) {
    throw new Error('descriptionListAttrs must be "delegate", "parse", or false')
  }
  const orderedLists = Symbol('orderedLists')
  const pendingAttrs = Symbol('pendingAttrs')
  const pendingSpans = Symbol('pendingSpans')
  const pendingCounters = Symbol('pendingCounters')
  const descriptionListEnabled = opt.descriptionList || opt.descriptionListWithDiv

  const activeCoreRule = name =>
    md.core.ruler.__rules__?.find(rule => rule.name === name && rule.enabled)?.fn

  // A bullet whose first paragraph starts with ** cannot supply a number
  // or be flattened. Still inspect its descendants for lists and HTML.
  const needsListProcessing = (token, i, tokens) => {
    if (token.type === 'bullet_list_open') {
      return !descriptionListEnabled || !startsWithTerm(tokens, i)
    }
    return token.type === 'ordered_list_open' || (token.type === 'html_block' && token.level > 0)
  }

  const listProcessor = (state) => {
    const tokens = state.tokens
    if (!tokens.some(needsListProcessing)) return

    // Child edits are folded into their parents before the document changes.
    const closeMap = buildListCloseIndexMap(tokens, opt.unremoveUlNest ? undefined : state.src)
    const listInfos = analyzeListStructure(tokens, closeMap)
    const counterParagraphs = opt.useCounterStyle ? [] : null
    const hasOrderedList = convertLists(tokens, listInfos, opt, closeMap, counterParagraphs)
    if (counterParagraphs?.length) state[pendingCounters] = counterParagraphs

    // Flattening changes indices. Subsequent phases use metadata on live tokens.
    if (hasOrderedList) {
      state[orderedLists] = true
      if (addAttributes(tokens, opt)) state[pendingSpans] = true
    }
    if (closeMap.hasNestedHtmlBlock) processHtmlBlocks(state)
  }

  if (opt.enableLiteralNumberingFix) registerLiteralLists(md)
  // Reference definitions are real blocks for list tightness. Keep their maps
  // until flattening is complete, then let the host strip them before inline.
  const listAnchor = activeCoreRule('strip_references') ? 'strip_references' : 'inline'
  md.core.ruler.before(listAnchor, 'numbering_ul_phases', listProcessor)

  // strong-ja can finish emphasis pairing in a core rule. When installed
  // later, it inserts that rule directly after inline, before this one.
  const emphasisRule = activeCoreRule('strong_ja_token_postprocess')
    ? 'strong_ja_token_postprocess' : 'inline'
  const parserRule = descriptionListEnabled ? 'numbering_dl_parser' : 'numbering_ol_parser'
  const attrsRule = descriptionListEnabled ? 'numbering_dl_attrs' : 'numbering_ol_attrs'
  md.core.ruler.after(emphasisRule, parserRule, state => {
    if (!descriptionListEnabled && !state[orderedLists]) return
    const attrs = activeCoreRule('curly_attributes')
    if (!descriptionListEnabled && !attrs) return
    const options = { ...opt, _attrsRule: attrs, _md: md, _source: state.src }
    if (descriptionListEnabled) processDescriptionList(state.tokens, options)
    if (attrs && state[orderedLists]) prepareOrderedAttributes(state.tokens, options)
    if (options._pendingAttrs) state[pendingAttrs] = options._pendingAttrs
  })

  // markdown-it-attrs installs before linkify in either registration order.
  // Finish before text_join can merge the consumed attribute token with text.
  md.core.ruler.before('text_join', attrsRule, state => {
    const pending = state[pendingAttrs]
    if (!pending) return
    delete state[pendingAttrs]
    finishAttributeTargets(pending)
    if (descriptionListEnabled) moveParagraphAttributesToDL(state.tokens, pending)
  })

  // Finish markers after attribute rules have consumed text and set counters.
  if (opt.useCounterStyle) {
    md.core.ruler.before('text_join', 'numbering_ul_counters', state => {
      const paragraphs = state[pendingCounters]
      if (!paragraphs) return
      delete state[pendingCounters]
      hideEmptyCounterParagraphs(paragraphs)
    })
  } else {
    md.core.ruler.before('text_join', 'numbering_ul_spans', state => {
      if (!state[pendingSpans]) return
      delete state[pendingSpans]
      generateSpans(state.tokens, opt)
    })
  }

  // Mark installation only after validation and rule registration succeed. In
  // particular, invalid options must not poison an otherwise reusable instance.
  Object.defineProperty(md, INSTALL_FLAG, {
    value: true,
    configurable: false
  })
}

export default mditNumberingUl
