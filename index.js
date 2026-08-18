// Main plugin entry point - simplified workflow
import { processDescriptionList, moveParagraphAttributesToDL } from './src/phase0-description-list.js'
import { analyzeListStructure } from './src/phase1-analyze.js'
import { convertLists } from './src/phase2-convert.js'
import { addAttributes } from './src/phase3-attributes.js'
import { processHtmlBlocks } from './src/phase4-html-blocks.js'
import { generateSpans } from './src/phase5-spans.js'
import { normalizeLiteralOrderedLists } from './src/preprocess-literal-lists.js'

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

  const opt = {
    ...DEFAULT_OPTIONS,
    ...option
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
  opt._hasMarkdownItAttrs = false
  const descriptionListEnabled = !!(opt.descriptionList || opt.descriptionListWithDiv)

  const addRuleAfter = (ruler, afterName, ruleName, fn) => {
    try {
      ruler.after(afterName, ruleName, fn)
    } catch {
      ruler.push(ruleName, fn)
    }
  }
  const hasRule = (ruler, ruleName) => {
    const rules = ruler?.__rules__
    return Array.isArray(rules) && rules.some(rule => rule?.name === ruleName && rule.enabled !== false)
  }

  const dlProcessor = (state) => {
    if (!descriptionListEnabled) {
      return
    }

    if (opt.descriptionListAttrs === 'delegate') {
      opt._hasMarkdownItAttrs = hasRule(md.core.ruler, 'curly_attributes')
      try {
        processDescriptionList(state.tokens, opt)
      } finally {
        opt._hasMarkdownItAttrs = false
      }
    } else {
      processDescriptionList(state.tokens, opt)
    }
  }

  const listProcessor = (state) => {
    const tokens = state.tokens
    let hasAnyList = false
    let hasNestedHtmlBlock = false
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]
      const type = token?.type
      if (!hasAnyList && (type === 'bullet_list_open' || type === 'ordered_list_open')) {
        hasAnyList = true
      }
      if (!hasNestedHtmlBlock && type === 'html_block' && token.level > 0) {
        hasNestedHtmlBlock = true
      }
      if (hasAnyList && hasNestedHtmlBlock) {
        break
      }
    }
    if (!hasAnyList) {
      return
    }

    // Normalize literal nested ordered lists (markdown-it only creates nested lists when they start at 1)
    if (opt.enableLiteralNumberingFix) {
      normalizeLiteralOrderedLists(tokens, opt, state)
    }

    // ===== PHASE 1: List Structure Analysis =====
    // Analyze marker detection and structure without token conversion
    const listInfos = analyzeListStructure(tokens)

    // ===== PHASE 2: Token Conversion =====
    // Convert bullet_list to ordered_list based on Phase1 analysis
    // Note: simplifyNestedBulletLists removes tokens, changing indices
    const hasOrderedList = convertLists(tokens, listInfos, opt)

    // ===== PHASE 3: Add Attributes =====
    // Add type, class, data-* attributes to converted lists
    // Use markerInfo stored on list tokens (safe after Phase2 mutations)
    if (hasOrderedList) {
      addAttributes(tokens, opt)
    }

    // ===== PHASE 4: HTML Block Processing =====
    // Remove indents from HTML blocks in lists and normalize line breaks
    if (hasNestedHtmlBlock) {
      processHtmlBlocks(state)
    }

    // ===== PHASE 5: Span Generation =====
    // Generate marker spans for custom markers or in alwaysMarkerSpan mode
    if (hasOrderedList && !opt.useCounterStyle) {
      generateSpans(tokens, opt)
    }

  }

  md.core.ruler.before('inline', 'numbering_dl_parser', dlProcessor)
  md.core.ruler.after('numbering_dl_parser', 'numbering_ul_phases', listProcessor)

  // Description list: Move paragraph attributes to dl and add custom renderers
  if (descriptionListEnabled && opt.descriptionListAttrs !== false) {
    // Move paragraph attributes to dl (after inline and any attribute plugins)
    const dlAttrProcessor = (state) => {
      moveParagraphAttributesToDL(state.tokens)
    }

    addRuleAfter(md.core.ruler, 'curly_attributes', 'numbering_dl_attrs', dlAttrProcessor)
  }

  // Mark installation only after validation and rule registration succeed. In
  // particular, invalid options must not poison an otherwise reusable instance.
  Object.defineProperty(md, INSTALL_FLAG, {
    value: true,
    configurable: false
  })
}

export default mditNumberingUl
