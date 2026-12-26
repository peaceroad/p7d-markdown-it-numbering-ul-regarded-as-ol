# Markdown-it Numbering UL Developer Guide

## Working Style

- Always run `npm test` locally and keep the suite green. Reports show *H* (actual) vs *C* (expected). Do not add CI workflows.
- For performance changes, run `npm run perf`. Confirm identical HTML and tokens before timing. Alternate execution order and measure the affected rules and full parse separately. Include ordinary prose bullets, a deep list surrounded by prose, many nested siblings and descriptions with and without attributes. Vary the number of repeated and distinct class lines per description. When timings fluctuate, measure the same implementation twice and count the work avoided. Keep timing thresholds out of tests.
- **Code hygiene**: remove debugging logs, unused code, and stray comments. Make files read top-to-bottom logically.
- **Design principles**
  - DRY - centralise shared logic.
  - Encapsulation - access `listTypes.json` only through `src/types-utility.js`.
  - Performance - avoid needless `O(n^2)` passes; precompute maps when possible.
  - Maintainability - name functions clearly and comment only when the flow is non-obvious.

## Reviewing conversions

- `npm test` runs fixtures and the focused suites in `test/list-structure.js`, `test/nested-boundaries.js` and `test/description-attributes.js`. They share block checks with `test/combinations.js` through `test/check-structure.js`. The fixture count includes repeated inputs under different configurations. Report distinct inputs separately when comparing modes.
- For attribute changes run `npm run test:all`. The default suites use `@peaceroad/markdown-it-attrs` and `npm run test:upstream` repeats them with `markdown-it-attrs`. Register one host per parser. Compare each with its own control under the same options and registration order. See [the compatibility checks](docs/plans/attrs-compatibility.md).
- Run `npm run test:combinations` for the larger deterministic comparisons. Rebase indentation before comparing native and shorthand lists. Check counters and labels independently of paragraph visibility. Include tabs in quotes and a dedent where the next number starts its own list.
- Compare plain markdown-it, the plugin defaults and the specific option that can change the result. Keep host settings and companion plugins fixed. Check the exact HTML, the owning `li` or `dd`, and the sequence implied by `ol[start]` and direct `li[value]`. Include the rendered labels when spans are enabled.
- For nesting changes, compare `- - 1.` with `- - ①` and a child under a parent with text. Each explicit outer bullet must survive. Only the innermost bullet immediately before a native number can be flattened.
- When reviewing marker display, exercise the default, `alwaysMarkerSpan` and `useCounterStyle` with competing span and style options. HTML assertions can verify roles and hidden labels. Record browser and assistive technology checks separately.
- Hide native markers in `css/default.css` only for lists with their own marker spans. In a browser, check a native `ol[role=list]` with a custom child, a span list with an overridden role, a heading and a marker-only item. Check the first and wrapped lines when `一、` precedes `（十一）`.
- Run `npm run example` to regenerate the offline `example/preview.html`. Derive the marker catalog from `compiledTypes()` and `getSymbolForNumber()` in `src/types-utility.js`. Keep hand-written nesting and description cases in `example/samples.js`. Check wrapped text, native child numbering and the HTML with CSS on and off in a browser. Scope `css/default.css` to `.numbering-lists` and `css/counter-styles.css` to `.numbering-counters`. Ship the stylesheets in the package, exclude `example/` and keep the generated preview out of Git.

## Runtime Files

| File | Responsibility |
| --- | --- |
| `index.js` | registers the processing pipeline |
| `listTypes.json` | canonical marker definitions |
| `src/types-utility.js` | marker detection, attributes, caches |
| `src/list-helpers.js` | list boundaries, batched token replacements and marker numbers |
| `src/preprocess-literal-lists.js` | optional paragraph interruption for indented decimal lists |
| `src/phase0-description-list.js` | description list matching and block conversion |
| `src/attribute-helpers.js` | attribute inheritance, explicit writes, ordered-list targets and class merging |
| `src/description-list-attrs.js` | description attribute recognition, delegation, break restoration and migration |
| `src/phase1-analyze.js` | list discovery + marker analysis |
| `src/phase2-convert.js` | convert / flatten lists |
| `src/phase3-attributes.js` | attach type/role/class/data-* |
| `src/phase4-html-blocks.js` | keep a final HTML block separate from the closing list tag |
| `src/phase5-spans.js` | marker span generation (custom markers + `alwaysMarkerSpan`) |

## Rule order in `index.js`

On dependency upgrades, check `activeCoreRule` against the installed host. It reads the internal `md.core.ruler.__rules__` array. The list and emphasis anchors are selected at installation, while `curly_attributes` is resolved per parse. Verify the active order and the resulting output in both companion plugin orders.

1. **`numbering_literal` (block, opt-in)**
   - In paragraph lookahead, allow a native ordered marker to start a child list. Leave token creation to markdown-it.

2. **`numbering_ul_phases` (core, before `strip_references` when active, otherwise before `inline`)**
   - Analyze, retag and flatten lists, set attributes and process HTML blocks. Record whether any list needs spans on the current state. To test upstream changes, register the test hook before this rule. Keep `reference_definition` tokens available for map comparisons, then let the host strip them. Test definitions with and without surrounding blank lines.

3. **`numbering_dl_parser` or `numbering_ol_parser` (core, after `inline`)**
   - Use the DL rule name when description lists are enabled. When `strong_ja_token_postprocess` is active, inspect the repaired tokens after that rule. Check the parsed emphasis and break tokens before attribute processing. Split the existing children into the term and description. Never run the inline parser a second time. Prepare trailing description attributes only for matched lists.
   - With `curly_attributes` and ordered lists, locate potential `ol` and `li` targets in the live token stream after DL conversion. The host selects the actual owner. Test a soft break after an item, a later paragraph and a quote. After returning from a child list, the host can still target the last list opener. Compare with a blank line before the attribute.

4. **`numbering_dl_attrs` or `numbering_ol_attrs` (before `text_join`)**
   - Run after `curly_attributes` in either registration order and before `text_join` can merge consumed text. Restore token-local setters and deduplicate classes before reading counters. For description lists, restore saved `inline.content` and protected breaks by token identity before any early return, even with `descriptionListAttrs: false`. If only paragraphs following generated lists can supply attributes, retain each first inline token and skip the scan when all still have content. An empty inline permits the scan. Verify ownership and consumption separately before removing a paragraph.

5. **`numbering_ul_spans` or `numbering_ul_counters` (before `text_join`, after DL migration)**
   - In span mode, run Phase 5 only if Phase 3 requested spans in this render. Read final HTML counter values after attribute filtering. In CSS mode, revisit only the visible marker paragraphs recorded in Phase 2. An attribute consumed by the item may leave its paragraph empty. Preserve paragraph attributes and explicit breaks.

## Pipeline Flow

Check the live tokens before processing lists. An earlier rule may insert a list. When description lists are enabled, a leading `**` paragraph cannot be numbered or flattened, but descendants may still need processing. Description-list conversion, flattening and marker-only insertions pass disjoint edits in source order to `applyTokenReplacements`. Preserve the `state.tokens` array object.

1. **Paragraph interruption with `registerLiteralLists`**
   Install only with `enableLiteralNumberingFix: true` (default `false`). Use the block ruler’s `paragraph` alternative chain in silent mode. Only interrupt inside a list item, after its paragraph’s first line. A candidate needs 1–9 ASCII digits, `.` or `)`, spaces or tabs, and item text. Extended markers always require a Markdown bullet, including `②`, `ア、`, `（ア）`, `i.` and `(i)`. Test each with and without a bullet under both option values.
   Use the host’s block state for columns, tab stops, quote prefixes and nesting limits. Accept 0–3 extra columns relative to the parent content and 1–4 columns of padding. For subsequent deeper numbers outside that window, accept only exact alignment with an open item's content column. Check for possible document-wide reference definitions even in subsequent indented blocks. Both setext headings and paragraphs may probe the same line. Cache a decision only for the active block state and paragraph. Keep probes free of token or environment changes. Later map stripping cannot undo a block-level decision.
   Preserve paragraphs with explicit breaks at a cut, ambiguous continuations, mixed literal and extended markers, possible multiline inline markup or tag-like HTML in either HTML mode. Use a URI autolink as a positive control. Verify a following `1.`, `1)`, bullet, quote, fence, paragraph and dedented sibling against native list structure. See [literal recovery](docs/enable-literal-numbering-fix.md). Use `md.helpers` for link destinations and titles and `scanDelims` for emphasis direction. Avoid running the inline rules during a silent probe.

2. **Phase 1 - `analyzeListStructure`**
   Build one `closeByOpen` index for lists and items. Zero denotes a missing close. The same pass flags nested HTML blocks. List tokens carry `_markerInfo`, `_shouldConvert` (bullet only) and `_isLoose`.

   Only a leading direct paragraph can supply a marker. Stop collecting marker text if an item lacks that paragraph or `mayStartMarker` rejects the first item's leading code point. A positive result still requires full sequence and marker checks. Continue analyzing descendants, paragraph visibility and shorthand flattening. When changing the lookup, nest the forms from `example/markers.js` under an ordinary bullet. Include a parenthesized child and a supplementary character such as `🆉` in a grandchild.

3. **Phase 2 - `convertLists`**
   - Retag eligible bullet lists, remove the inline markers identified in Phase 1 and check the remaining bullets for flattening candidates. Preserve hard and soft breaks immediately after a marker and leading U+3000 spaces on the following line.
   - Return whether the analyzed stream contains an ordered list, which gates Phase 3.
   - Flatten the `- 1.` shorthand only if every outer item starts with a native ordered list **on the same source line**. Require both start lines. A standalone bullet and a reference definition before a list must preserve the original siblings. Set `_convertedFromBullet` after both retagging and flattening so a parent cannot promote the same list again. Keep any separate outer `ul` and preserve trailing blocks, including a paragraph after an empty numbered item and a blank line.
   - Preserve outer list and item boundaries, maps and attributes. Promote only the first inner marker of each item and rebase the promoted content's levels. Keep remaining ordered items in a child list with its own marker sequence and source range. Leave incompatible marker types nested. Never remove markers again while flattening.
   - Split native shorthand at a change from `.` to `)` or vice versa. Preserve each group’s source range and determine loose paragraphs, counters and spans independently. Keep an upstream outer ID on the first group only. Extended markers still use whole-list type matching.
   - Traverse the analyzed lists in reverse order. Fold child edits into an eligible parent with `mergeChildren` and rebase only its local item boundaries. An ineligible parent leaves the child edits intact. Apply disjoint edits once. Test a blank line between child items with matching and different delimiters, since two separate child lists can make their parent loose.
   - When a first item is promoted, re-evaluate gaps in its children. The gap from the parent to the first child belongs to the parent. Change only direct paragraphs, preserving deeper block structure.

4. **Phase 3 - `addAttributes`**
   - Set ordered-list attributes from `_markerInfo` and `types-utility.js`. Merge upstream classes and styles. Normalize direct `li[value]` in the same stack-based pass and report whether Phase 5 needs spans.
   - Reuse the numbers that produced `start` and `value` in this pass. A first number other than 1 takes precedence over an inherited `start`. Track the source sequence separately from the HTML counter because an upstream `value` can change only the latter. Compare mixed-case inherited names with lowercase ones. An unrelated `{.note}` must not change the selected start or item value.
   - With an upstream `start="5"`, check `①, ①` → `⑤, ⑥`, `③, ④` → `③, ④` and `①, ③` → `①, ③`. Phase 5 must still read the final attributes after filtering.

5. **Phase 4 - `processHtmlBlocks`**
   markdown-it has already removed list indentation. Preserve the remaining whitespace, including inside multiline attributes and elements styled with `white-space`. Only add a missing newline immediately before `list_item_close`.

6. **Description lists after `inline`**
   `phase0-description-list.js` matches terms on the parsed inline children after Phases 1–4. Finish [description list attribute processing](#description-lists) before generating marker spans.

7. **Phase 5 - `generateSpans`**
   Insert `<span class="li-num">...</span>` markers with `aria-hidden` for custom markers by default, or all markers with `alwaysMarkerSpan`. Reconstruct the symbol from the resolved number and type when available, using the decimal ordinal if auto-numbering exceeds the symbol table. Keep both sides of paired parentheses. Follow final `ol[start]`, `ol[reversed]` and direct `li[value]` with a counter per list. A reversed list without `start` begins at its direct item count. Test overrides with and without filters. Check the first nonempty child for a break before adding a separator space.
   Use the leading paragraph or heading of the item for the marker. If it has no leading inline of its own, batch-insert a marker-only inline directly in the item. Never attach a parent's marker to a descendant.

## Loose vs Tight Lists

- Preserve markdown-it paragraph visibility in ordinary lists. When flattening the `- 1.` shorthand, apply these rules.
  - Decide tightness for the entire resulting ordered list before changing levels. A blank line between items or between direct blocks of any item makes all direct item paragraphs visible, including earlier and later siblings. Check a heading followed by a blank line and a quote even if that item has no direct paragraph.
  - A gap before the first child belongs to the parent list. A gap inside one child list affects only that list. If changing delimiters splits a child list, a blank line between the groups makes the direct parent loose. Test ordinary parents as well as shorthand, and check that a quote stops propagation. A trailing quote marker, table delimiter or Setext underline is part of its block. An empty quote can absorb an unmarked blank in its map. Compare `>` followed by `>` with `>` followed by a blank, including inside another quote.
- To compare `- 1.` with `1.`, remove the outer bullet and reduce continuation indentation by the same width. First verify that markdown-it assigns the same content to the intended items. For equivalent inputs, compare exact HTML under the same plugin settings and check both paragraph tokens by owner, level and `hidden`. Test both sibling orders and keep child and quote paragraphs independent.
- A bare number followed by a blank line can change block ownership. In `- 1.\n\n     補足\n- 2. 次`, the outer bullet owns `補足` even though the inner numbered item is empty. Preserve that paragraph inside the promoted item. Removing the bullet can put it outside the list. Count this as a structural difference when comparing forms.
- Phase 1 records visible direct paragraphs as `_isLoose`. Compare four and five spaces of child indentation with a gap before the first child and another gap between children.
- When flattening `- 1.` patterns:
  - If `token.map` is available, use `hasBlankLineAfter` for sibling gaps. A mapped empty item contributes its marker line even when its map extends across blank lines.
  - If an outer item or its first ordered list lacks `token.map`, leave the nesting intact. When only later block maps are missing, use the available paragraph visibility and list looseness. A heading or HTML block alone does not force a visible paragraph.
- A first number other than 1 sets `start`. Use `value` when an item differs from the next expected number. Rebuild marker metadata from the direct items after each split or merge. All-1 sequences resolve to consecutive numbers for both native output and spans. In mixed sequences, preserve every explicit restart, including adjacent identical markers.

## Marker & Attribute Notes

- `types-utility.js` wraps every interaction with `listTypes.json`. Do **not** access the JSON directly from other phases.
- `listTypes.json` uses schema version 1 and is validated at module initialization. Each type declares exactly one human-editable source (`numeric: true`, explicit `symbols`, or a continuous Unicode `range`), plus its pattern group. Native HTML types declare `htmlType`; overlapping list-wide sequences opt in with `contextSequence: true`. See `docs/list-types-schema.md`.
- Compile prefix, suffix and spacing patterns once per group in `types-utility.js`. Keep module-level lookups read-only after initialization. Match by leading code point, looking past a shared prefix only if every candidate has that prefix. Try the list-wide type first, then preserve explicit-symbol priority over ranges and numbers.
- Accept a tab wherever marker padding permits an ASCII space. With fullwidth separators such as `、`, `．` and `）`, the text can start immediately. Keep fullwidth decimal markers followed by `．` and an unspaced digit as text to protect decimals, dates and versions. Stop at the first separator when interpreting the sequence. Parentheses and links in the body must not change the numbering order.
- `detectSequencePattern` stores the full symbol sequence only for overlapping tables. Latin and Roman candidates are checked incrementally. Keep a same-case Latin candidate across gaps, restarts and lists longer than 26 items. A later `j` resolves `i, i, j` and `i, x, j` as Latin. Keep `i, v, x` and `i, ii, iii` Roman. Stop once no interpretation remains possible.
- On an `ol` or direct `li`, the last accepted explicit attribute overrides generated or earlier values. Preserve the original spelling through host filtering. Compare `{START=8 start=4}` and `{VALUE=9}` with lowercase-only and value filters. Check both registration orders, ordinary bullets, custom delimiters, counter styles and nested lists with and without DL processing.
- The nine-digit limit applies to literal recovery. Explicit ASCII and fullwidth decimal markers can be longer. Keep numbers above `2147483647` in the item text. For spans, read the first case-insensitive HTML `start`, `value` and `reversed` after filtering. Ignore out-of-range overrides and stop automatic counting at the signed 32-bit bounds. Check the native display as well as the DOM properties, especially for invalid reversed starts.
- Accept keycaps with and without U+FE0F and preserve the source variant in spans.
- For overlapping symbol sequences, minimize the sum of absolute deviations from a step of one, ignoring duplicates. Prefer the earlier first symbol on ties (`ア` selects gojuon, `イ` selects iroha), then declaration order. Native Latin span symbols continue after `z` as `aa`. Roman input ends at XXX. Roman spans continue to 3999.
- Custom markers (circled digits, kana, etc.) omit the `type` attribute, emit `role="list"`, and optionally `style="list-style: none;"` when `hasListStyleNone` is enabled.
- `alwaysMarkerSpan` also forces `role="list"` / optional `list-style: none` handling even for standard marker types unless `useCounterStyle` is enabled.
- `markerSpanClass` is normalised with `trim()`. Empty/whitespace-only values fall back to `li-num`.
- When `useCounterStyle` is enabled, marker spans and `role/style` marker-hiding attributes are intentionally skipped even if other span/style options are enabled. Keep the optional `css/counter-styles.css` selectors and symbol tables aligned with the type utilities. The generated data attributes represent the first marker only. Hide an empty paragraph left by a CSS-only marker unless the paragraph has attributes. Preserve explicit line breaks.
- Preserve each host's choice after flattening. When the source returns to a parent item, the fork can target the parent while upstream 5.0.1 can target the last child. Test a blank line before the group as a control. For `{name} text {VALUE=8}` on a continuation line, check which host applies the suffix to the item and compare its displayed number. See [list attribute examples](docs/markdown-it-attrs-list-behavior.md).

## Description Lists

- `processDescriptionList` runs after `inline`. Require a single outer `strong` pair for the entire term and verify its raw first-line boundary. Test emphasis at both edges, code, links, separate strong runs, disabled emphasis and both registration orders with `strong-ja`. Use `**A*「見本」*日本**` to exercise the optional core repair with both plugin orders. Keep the default path free of extra dependencies.
- Conversion is all-or-nothing per bullet list: every direct `li` must match DL term/description requirements, and the first direct child block in each `li` must be the `**Term**` paragraph (nested descendants do not qualify). If any `li` does not match (for example HTML-block-only item, blank item, nested-list-first item, or non-term paragraph), the list stays `<ul>` unchanged.
- Strict DL trigger rules:
  - Explicit-break form: the term line must end with `␠␠` (two+ ASCII spaces) or trailing `\`, and the description must start on the next line. If it starts with a block, verify the original line ending because the block parser trims trailing spaces.
  - Blank-line form: first paragraph is term-only (`**Term**`, optionally followed by one or more valid `{...}` attr blocks), and description starts in a direct paragraph, list, nonempty blockquote, fenced or indented code block, or table. Verify both explicit breaks and blank lines for blocks that can interrupt paragraphs.
  - Same-line form (`- **Term** Description`) is not converted to `<dl>`.
  - Same-line backslash form (`- **Term**\ Description`) is also not converted because the hard break marker must be followed by a real newline.
- Leave escaped delimiters and code spans inside the term intact. Reuse the children after the real `hardbreak` for explicit-break descriptions. Rebase the levels inside the unwrapped term. Compare backslash, two-space and blank-line forms with multiline code spans and U+3000 indentation. Preserve continuation whitespace for the inline parser. With a wrapper div, increase the levels of the entire pair and its descendants. An empty term or whitespace immediately inside either `**` delimiter invalidates the entire candidate list. Once a list qualifies, preserve every subsequent block inside each `<dd>`, including fences, headings, HTML and blockquote wrappers.
- If a parent fails, keep scanning its nested bullets. If it qualifies, convert a child while appending the parent's blocks. Let the child claim all consecutive attribute paragraphs at its level before processing the next parent paragraph. Test a blank line between two child attribute paragraphs, followed by parent text or a dedented parent ID.
- Term attributes belong to `<dt>` and list attributes to `<dl>` even when `descriptionListWithDiv` wraps each pair in a `<div>`. Trim `descriptionListDivClass` and omit an empty class. Set attributes on tokens and use markdown-it's default renderer.
- Keep `{name}` inside `**{name}**` as term text. With `curly_attributes` active and no delegated suffix, defer unwrapping the outer `strong` pair when the term contains `}` or the host uses custom delimiters. Unwrap plain terms immediately with standard braces, even for short descriptions. Preserve attributes on links inside the term and a real suffix outside it.

### Choosing `descriptionListAttrs`

Enable description lists with `descriptionList` or `descriptionListWithDiv`. The attribute mode alone does not enable conversion.

- Keep `'delegate'` (default) when using `markdown-it-attrs` or writing descriptions without attributes. Fail fast if a term or a trailing attribute line inside a description requires delegation and the rule is unavailable.
- Use `'parse'` for trusted Markdown that needs standalone description-list attributes. The built-in reader bypasses `allowedAttributes` and `allowedAttributeValues` wherever it consumes syntax, even with `markdown-it-attrs` installed. Test `.class`, `#id`, Japanese names, boolean attributes and values such as `key=v`, `key="v"` and `title='a}b'`.
- Use `false` to disable term attribute syntax and list attribute migration. A term with a suffix like `{.term}` then fails the term-only check. An active `markdown-it-attrs` rule still processes ordinary attributes.

Check the following with `allowedAttributes: ['id']` in both registration orders.

```md
- **Term** {.term #id}\
  Body {.local}
  {.group}
```

- With `'delegate'`, only `dt#id` keeps an attribute. With `'parse'`, expect `dt#id.term` and `dl.group`. Both filter out `.local` on the paragraph.
- Move `{.group}` to a separate paragraph after a blank line at the list's own indentation. The companion now filters it out in both modes.
- Repeat both placements with `'parse'` alone. Keep `dl.group` and the literal text `Body {.local}`. Check following attribute paragraphs on both nested and outer lists.

### Recognizing and moving attributes

- Keep upstream inheritance separate from explicit description attributes. For one target, the last accepted single value wins. Merge classes in order without duplicates. Fold ASCII case in attribute names only after filtering. Test `{#a ID=b #c}`, adjacent groups, separate lines and paragraphs. Leave IDs on separate elements alone.
- Check the attribute suffix independently of body text. Standard shorthand such as `{.Term #ID}` needs no `attrSet` override. For mixed-case keys or invalid IDs, limit any override to the target token. Share a temporary setter only between tokens with the same original method and ownership. For standard delimiters, check that a list-only attribute after a soft break leaves the item setter alone and that a preceding item suffix is still handled. Restore the original method only if the override is still installed. Preserve any replacement installed by a later rule.
- Keep both paragraph tokens directly under a generated `dd` visible after headings, rules and fences. Preserve nested tightness. Check a local suffix such as `{#a ID=b #c .x .x}` before trailing emphasis, a link or an image, with and without attributes on that inline element. Ordinary continuation text and inline code stop the host's search.
- Use the same reader for term and trailing attribute lines. Treat adjacent brace groups as one block when using braces. For delegation, identify standard braces lazily with `{ }`. When no custom group has been recognized, the empty `[ ]` probe can identify square brackets once per parse. Keep unknown delimiters eligible until a group matches. Probe ambiguous lines with the active `curly_attributes` rule on fresh paragraph tokens and an isolated core state. Cache recognition only for this parse. Leave values and filtering to the actual host pass. Never run the full inline or core parser again.
- Preserve the whole bullet list if the first description paragraph of any item contains only recognized attributes, even with a later paragraph, list or quote. A standalone attribute paragraph in the middle retains its own target. Compare hard breaks, blank lines and escaped braces. Test `{foo}`, `{.C++}`, filtered attributes, custom delimiters, `breaks: true` and `descriptionListAttrs: false`. The active parser determines which lines are text.
- Collect trailing attribute lines on the last direct paragraph of a description for `<dl>`. Earlier paragraphs retain their attributes. Use the actual inline softbreak/hardbreak tokens between lines, including backslashes between two groups. Drop the separating break only after consumption. Keep escaped backslashes. Compare explicit breaks and blank lines, including Japanese classes and IDs.
- Inside a description, `delegateLines` can combine consecutive lines for one target only with standard braces and a `SHORTHAND` match on every group. A local suffix on the body still needs its own target. Restore the original lines and separators if the host leaves the group unconsumed. In both plugin orders, end a description with `本文 {#local}\n  {.one #a}\n  {.two .one #b}`. Expect `p#local` and `dl#b.one.two`.
- Keep `dt` maps on the term line. Start `dd` maps at the first description block or line. Shorten paragraph, inline and mapped close ranges by the number of source lines consumed, including lines filtered out, even when delegated as one group.
- In `appendFollowingAttributes`, only a whole attribute paragraph can belong to the preceding child. If the first inline child rules out an attribute line, leave the paragraph's suffix for `appendParagraph`. Follow `- ③ 子` with a separate `{#child START=5}` paragraph, then `*注* です {#here}\n  {.one}\n  {#outer .two}`. Check that `ol#child` starts at 5, the map of `p#here` covers just the body line and `dl#outer` receives both classes.
- For attribute-only paragraphs after a list, `delegateListAttributes` gives the host a single text child for a single group or combined standard braces. Keep successive custom groups separate. Record the exact child `ul` or `ol` before adjusting wrapper levels. Migrate to a `dl` only if this plugin generated it. Track foreign lists such as `markdown-it-deflist`.
- Test a single `{#child START=4}` paragraph after a direct list in a `dd`, with and without a separate outer ID. Check all six registration orders of strong-ja, the active attribute plugin and this plugin. With strong-ja 0.12.0, a separate `{#steps start=8}` paragraph after a native ordered list must set both attributes on the list and disappear, including when strong-ja runs before upstream attrs.
- Insert cjk-breaks-mod at each position in those six orders. With `either` and `normalizeSoftBreaks` enabled, distinguish a line feed from `&#10;`, a soft break and a hard break in the description. Compare emphasis and list attribute targets with the same companion order without this plugin. Check the parent and child numbers independently in a nested list inside a `dd`.
- Reuse the real paragraph when possible, including for `{name} text` before a separate attribute line. In `lastChildIndex`, skip only trailing empty text tokens. Preserve spaces and breaks. Compare the surviving inline tokens with the same body without the attribute, especially after emphasis with strong-ja. Restore the transformed children of unclaimed groups. Test email addresses and `(c)` with `linkify` and `typographer` enabled.
- After a table, compare two consecutive attribute lines with the same input under the active host alone. Normalize any surviving paragraph's accepted attributes. Discard temporary paragraphs even if the table rule consumed their owner.
- Keep live content in its original paragraph, including `続く段落 {.local}` after a list. Check `inline.children` after delegation. Raw `inline.content` can still contain consumed syntax, and filters can remove all attributes. Collect accepted attributes in source order, merge classes once per list and compact the array once. Check scaling with distinct and repeated classes.
- Inside a converted description, shield text after a child list or table from the host's block attribute rules and restore the raw source. Test `{{variable}}` and `{name} in text {#local}` with and without a following attribute line. Keep the ID on the paragraph and delegate real list and table attributes normally.
- Custom delimiters can contain letters. Test `BEGIN.termEND`, attribute-only descriptions, filtered lines and text between groups after a soft break. Use the edges of a confirmed group only to exclude impossible candidates in this parse. Count probes, temporary paragraphs and `attrSet` overrides during delegation, including lists without term attributes. With plain body text and two trailing shorthand class lines in standard braces, expect one real paragraph per description and no temporary paragraphs.
- When `'parse'` and the host are both active, protect the remaining text after removing built-in attributes. Check `{{variable}}` after a child list, a table and a soft break.
- Test adjacent braces and consecutive attribute lines after a nested `ul`, `ol` or generated `dl`, then return to the outer indentation. With `[` and `]` as delimiters, `[.a]\n[.b]\n\n[#group]` following the outer list should set its classes and ID without leaving an empty paragraph. Repeat with only `id` allowed, with a separate child ID, and in both plugin orders.
- Test blank lines between attribute-only paragraphs following direct child lists. Stop at body text or a change of level. Use the host filters for these paragraphs whenever `markdown-it-attrs` is active. Test standalone `parse` too, including an explicit `start` in a later paragraph and its rendered label.

## Debugging Tips

- Use `node debug/dump_tokens.mjs <testfile> <index>` or `node debug/dump_listinfos.mjs <testfile> <index>` when you need to inspect tokens or Phase 1 `listInfo` output.
- Inspect native `list_item_open.info`, `markup` and `map` for optional paragraph interruption. Useful flags on list tokens include `_markerInfo`, `_shouldConvert`, `_isLoose` and `_convertedFromBullet`.

## Caveats / Known Constraints

- Default is `enableLiteralNumberingFix: false`; treat enabling it by default as a breaking-output change and validate with corpus-level diffs.
- Preserve `token.map` when the `- 1.` shorthand should be flattened. Without matching start lines the wrapper stays in the output.
- Token metadata is attached to list tokens; if you clone or replace tokens, copy `_markerInfo`, `_shouldConvert`, `_isLoose` and `_convertedFromBullet` as needed.
- Flattening will **not** trigger when a parent `li` has visible text before the nested list. When debugging a case that still shows `<ul>` wrappers, confirm that the outer `li` has no inline content or paragraphs ahead of the literal child list.
- Validate known boolean options at registration. Reject `"false"` as a string, treat `undefined` as omitted and ignore unrelated configuration fields such as the performance runner’s `name`. Test a retry on the same instance after a validation failure.
- The plugin intentionally fails fast if registered twice on the same `markdown-it` instance; do not stack multiple `.use(mditNumberingUl, ...)` calls on one instance. The installation sentinel is set only after validation and rule registration succeed, so an invalid first setup may be corrected and retried on the same instance.
- Run the ES module debug scripts with Node or the npm scripts. The runtime imports JSON with `with { type: 'json' }`, so check syntax support in the actual Node or bundler version.
