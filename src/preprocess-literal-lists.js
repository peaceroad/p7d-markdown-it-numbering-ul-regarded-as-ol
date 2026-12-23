// Let a native ordered marker other than 1 interrupt a list item's paragraph.
// markdown-it still parses every list, block, indentation change and delimiter.
import { detectMarkerType } from './types-utility.js'

const DECIMAL = /^([0-9]{1,9}[.)])([ \t]+)/
const BLOCK_START = /^(?:(?:[-+*]|0{0,8}1[.)])[ \t]+|>|#{1,6}(?:[ \t]|$)|~{3,}|\x60{3,})/
// A run of hyphens may be a setext underline. Let the host keep that decision.
const THEMATIC_BREAK = /^([*_])(?:[ \t]*\1){2,}[ \t]*$/
// An element can span a cut even when each tag fits on a single line.
// Keep the same boundaries with HTML enabled or escaped. Allow URI autolinks.
const HTML_TAG_HINT = /<\/?[a-z][a-z0-9-]*(?=[\s/>]|$)/i

const hasHardBreak = line => line.endsWith('\\') || line.endsWith('  ')

// A ')' can be part of a destination or a quoted title. Require the host
// helpers to reach the outer closing parenthesis on this same line.
function linkEnd(line, pos, helpers) {
  const end = line.length
  while (line[pos] === ' ' || line[pos] === '\t') pos++
  if (line[pos] === ')') return pos + 1
  const dest = helpers.parseLinkDestination(line, pos, end)
  if (!dest.ok) return -1
  pos = dest.pos
  while (line[pos] === ' ' || line[pos] === '\t') pos++
  if (pos > dest.pos && line[pos] !== ')') {
    const title = helpers.parseLinkTitle(line, pos, end)
    if (!title.ok) return -1
    pos = title.pos
    while (line[pos] === ' ' || line[pos] === '\t') pos++
  }
  return line[pos] === ')' ? pos + 1 : -1
}

// Silent block probes must not run inline rules or alter the document env.
function mayCrossInlineBoundary(line, md) {
  if (!/[\x60*_~\[\]<]/.test(line)) return false
  if (HTML_TAG_HINT.test(line) ||
      line.lastIndexOf('<!--') > line.lastIndexOf('-->') ||
      line.lastIndexOf('<') > line.lastIndexOf('>')) return true
  let inline
  const runs = []
  let brackets = 0
  let ticks = 0
  const marks = /\\.|\x60+|\*+|_+|~{2,}|[\[\]]/g
  let match
  while ((match = marks.exec(line))) {
    const run = match[0]
    if (run.startsWith('\\')) continue
    if (run[0] === '\x60') {
      if (!ticks) ticks = run.length
      else if (ticks === run.length) ticks = 0
      continue
    }
    if (ticks) continue
    if (run === '[') {
      brackets++
    } else if (run === ']') {
      if (--brackets < 0) return true
      if (line[marks.lastIndex] === '(') {
        const end = linkEnd(line, marks.lastIndex + 1, md.helpers)
        if (end < 0) return true
        marks.lastIndex = end
      }
    } else {
      // Two identical runs can both open emphasis. Check their direction
      // using markdown-it's own whitespace and punctuation rules.
      inline ??= new md.inline.State(line, md, {}, [])
      const delim = inline.scanDelims(match.index, run[0] !== '_')
      if (delim.can_close && runs.at(-1) === run) runs.pop()
      else if (delim.can_open) runs.push(run)
      else if (delim.can_close) return true
    }
  }
  return ticks !== 0 || brackets !== 0 || runs.length !== 0
}

function lineText(state, line) {
  return state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line])
}

// Changing the content column can turn later indented code into a definition,
// even after a blank line, a quote or a nested list. Bound the scan to this item.
function mayExposeReference(state, start, end) {
  for (let line = start; line < end; line++) {
    if (state.isEmpty(line)) continue
    const indent = state.sCount[line] - state.blkIndent
    if (indent < 0) break
    const text = lineText(state, line)
    // Even the shortest marker ("2. ") moves the content three columns.
    if (indent < 3 && !DECIMAL.test(text)) break
    if (text.includes(']:')) return true
  }
  return false
}

function isSafeInterrupt(state, start, end, hasReferences) {
  if (hasReferences && mayExposeReference(state, start, end)) return false
  for (let line = state.line; line < start; line++) {
    const text = lineText(state, line)
    if ((line === start - 1 && hasHardBreak(text)) || mayCrossInlineBoundary(text, state.md)) return false
    if (line > state.line && detectMarkerType(text).marker) return false
  }

  // Inspect the contiguous run once. Don't turn part of a mixed paragraph
  // or a possible code example into a list.
  const contentColumns = []
  for (let line = start; line < end && !state.isEmpty(line); line++) {
    const text = lineText(state, line)
    const indent = state.sCount[line] - state.blkIndent
    if (line !== start && (BLOCK_START.test(text) || THEMATIC_BREAK.test(text))) break
    const marker = text.match(DECIMAL)
    // A dedented number can already interrupt this paragraph as an outer sibling.
    if (marker && indent < 0 && state.sCount[line] >= 0) break
    if (!marker || indent < 0 || !text.slice(marker[0].length).trim() ||
        hasHardBreak(text) || mayCrossInlineBoundary(text, state.md)) return false
    // Outside the parent's window, only accept exact alignment with the
    // text of an open item. A further indent might be a code example.
    const column = state.sCount[line]
    while (contentColumns.length && contentColumns.at(-1) > column) contentColumns.pop()
    if (indent > 3 && contentColumns.at(-1) !== column) return false
    let col = column + state.bsCount[line] + marker[1].length
    const first = col
    for (const ch of marker[2]) col += ch === '\t' ? 4 - col % 4 : 1
    if (col - first > 4) return false
    contentColumns.push(col - state.bsCount[line])
  }
  return true
}

export function registerLiteralLists(md) {
  // Both setext-heading and paragraph lookahead can visit the same line.
  // Cache one answer per current paragraph without mutating silent state.
  const decisions = new WeakMap()
  md.block.ruler.before('paragraph', 'numbering_literal', (state, start, end, silent) => {
    if (!silent || state.parentType !== 'paragraph' || state.listIndent < 0 || !state.blkIndent ||
        start <= state.line || state.sCount[start] < state.blkIndent ||
        state.level + 2 >= md.options.maxNesting) return false
    const pos = state.bMarks[start] + state.tShift[start]
    const first = state.src.charCodeAt(pos)
    if (first < 48 || first > 57 || !DECIMAL.test(lineText(state, start))) return false
    const cached = decisions.get(state)
    if (cached?.line === state.line && cached.indent === state.blkIndent && cached.end === end) {
      return cached.start === start && cached.accept
    }
    const hasReferences = cached?.hasReferences ?? state.src.includes(']:')
    const accept = isSafeInterrupt(state, start, end, hasReferences)
    decisions.set(state, { line: state.line, indent: state.blkIndent, end, start, accept, hasReferences })
    return accept
  }, { alt: ['paragraph'] })
}
