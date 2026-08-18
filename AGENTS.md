# Markdown-it Numbering UL Developer Guide

## Working Style

- **Test-driven**: always run `npm test` and keep the suite green. Test reports show *H* (actual) vs *C* (expected).
- **Code hygiene**: remove debugging logs, unused code, and stray comments. Make files read top-to-bottom logically.
- **Design principles**
  - DRY - centralise shared logic.
  - Encapsulation - access `listTypes.json` only through `src/types-utility.js`.
  - Performance - avoid needless `O(n^2)` passes; precompute maps when possible.
  - Maintainability - name functions clearly and comment only when the flow is non-obvious.

## Runtime Files (core only)

| File | Responsibility |
| --- | --- |
| `index.js` | registers the processing pipeline |
| `listTypes.json` | canonical marker definitions |
| `src/types-utility.js` | marker detection, attributes, caches |
| `src/list-helpers.js` | shared close-index and marker-number helpers |
| `src/preprocess-literal-lists.js` | rewrites "literal" nested ordered lists |
| `src/phase0-description-list.js` | description list conversion |
| `src/phase1-analyze.js` | list discovery + marker analysis |
| `src/phase2-convert.js` | convert / flatten lists |
| `src/phase3-attributes.js` | attach type/role/class/data-* |
| `src/phase4-html-blocks.js` | normalise HTML blocks inside lists |
| `src/phase5-spans.js` | marker span generation (custom markers + `alwaysMarkerSpan`) |

## Core Rules (registered in `index.js`)

1. **`numbering_dl_parser` (before `inline`)**
   - Runs `processDescriptionList` to rewrite bullet `**Term**` patterns into `<dl>/<dt>/<dd>` (optionally wrapped in `<div>`).

2. **`numbering_ul_phases` (after `numbering_dl_parser`)**
   - Runs the list pipeline: literal list normalisation, analysis, conversion, attribute attachment, HTML block normalisation, and optional marker spans.

3. **`numbering_dl_attrs` (after `curly_attributes`)**
   - Runs `moveParagraphAttributesToDL` only when description lists are enabled.

## Pipeline Flow (inside `numbering_ul_phases`)

1. **Literal ordered-list normalisation - `normalizeLiteralOrderedLists`**
   Runs when `enableLiteralNumberingFix` is enabled (default: `false`; opt-in with `true`). Markdown-it only emits nested `<ol>` when the child numbering starts at `1`. This normaliser scans paragraph content (after the first line) and splits it into literal segments and plain text, creates real `ordered_list` tokens with `_literalList` / `_literalTight` hints, preserves inline attributes, and merges immediately-following markdown-it `<ol>` tokens so each item ends up with a single child `<ol>`.
   The normaliser short-circuits when no literal list hints are present in the token stream. Literal detection validates original source indentation against the parent list marker width and accepts up to 3 extra indentation spaces (marker width + 0–3). Lines indented beyond that (code blocks) are left intact. When `token.map` or source lines are unavailable, literal recovery fails closed and leaves the paragraph unchanged.
   Each synthetic list tracks `_literalStartLine` / `_literalLastLine` so later passes can decide whether blank lines existed between literal fragments and markdown-it generated lists; fabricated paragraphs stay tight unless the source truly had a gap. Generated list/list_item/paragraph tokens inherit `map` data when available to preserve map-aware behavior downstream.

2. **Phase 1 - `analyzeListStructure`**
   Walks the token stream, collects every list (top-level plus nested), and builds `listInfo` objects. It also writes metadata onto tokens to avoid index drift after mutations:
   - list open tokens: `_markerInfo`, `_shouldConvert` (bullet only), `_isLoose`.
   - list item open tokens: `_firstParagraphIsLoose`.
   This metadata is the source of truth for later phases.

3. **Phase 2 - `convertLists` + `simplifyNestedBulletLists`**
   - Converts eligible `bullet_list` instances into `ordered_list`, removes marker text from inline tokens, and stores `_markerInfo` on list tokens.
   - Returns whether the analyzed stream contains an ordered list so Phase 3/5 gates reuse the conversion pass instead of rescanning `listInfos`.
   - Flattens `ul > li > ol` scaffolding (the "- 1." pattern) only when every `li` starts with a direct child inner list (no visible content before that list). Trailing sibling content after the inner list is preserved and merged into the flattened item.
   - During flattening we merge marker metadata from parent/child lists, honour `_literalList` so synthetic lists keep their numbering, and fix tight/loose states directly using `_literalTight`, `_literalLastLine`, token `map` data (when available), or list-level `_isLoose` as a fallback when maps are missing.
   - Independent flattening candidates are collected from right to left and applied with one token-array rebuild per nesting round. Ancestors of an edited candidate are deferred until the next round so close-index maps remain valid without reverting to one full scan per sibling list.
   - `_parentIsLoose` propagation uses a list stack in one final token-stream pass.

4. **Phase 3 - `addAttributes`**
   Applies `type`, `role`, `class`, `data-marker-*`, `start`, and `value` attributes to every ordered list and list item. Uses the stored `_markerInfo` plus `types-utility.js`.
   List attributes and direct `li[value]` normalization share one stack-based token-stream pass.

5. **Phase 4 - `processHtmlBlocks`**
   Dedents HTML blocks nested inside lists, trims unnecessary blank lines, and standardises closing tags.

6. **Phase 5 - `generateSpans`**
   Inserts `<span class="li-num">...</span>` markers (with `aria-hidden`) for custom-marker lists by default, and for all markers when `alwaysMarkerSpan` is true. If a marker entry lacks a `marker` string, span content is rebuilt from number + marker type.
   Only lists that need spans are tracked, and their first inline children are handled in one token-stream pass rather than rescanning every ordered-list subtree.

## Loose vs Tight Lists

- Tight/loose classification follows markdown-it exactly:
  - A blank line between items makes the entire list loose.
  - Multiple paragraphs or block-level content inside a list item also force loose output.
- Phase 1 uses `paragraph_open.hidden` to detect loose lists, caches the result on list tokens as `_isLoose`, and hides first paragraphs for tight lists at level 0.
- When flattening `- 1.` patterns:
  - If `token.map` is available, blank lines between items are detected via line numbers.
  - If `token.map` is missing (tokens constructed manually, cloned without `map`, or stripped by upstream plugins), the flattener falls back to list `_isLoose` and `paragraph.hidden`.
- Mapless fallback can render `- 1.` lists with blank lines as tight (no `<p>` wrappers). Avoid stripping `map` data or set `unremoveUlNest: true` if exact loose rendering is required.
- Values (`start`, `value`) are only emitted when numbering skips, repeats, or decreases.

## Marker & Attribute Notes

- `types-utility.js` wraps every interaction with `listTypes.json`. Do **not** access the JSON directly from other phases.
- `listTypes.json` uses schema version 1 and is validated at module initialization. Each type declares exactly one human-editable source (`numeric: true`, explicit `symbols`, or a continuous Unicode `range`), plus its pattern group. Native HTML types declare `htmlType`; overlapping list-wide sequences opt in with `contextSequence: true`. See `docs/list-types-schema.md`.
- Marker detection caches in `types-utility.js` are module-scoped and immutable after init: `PATTERN_GROUP_MAP`, `COMPILED_TYPES`, `_TYPE_INFO_BY_NAME`, `_UPPER_ROMAN_TYPE`, `_CONTEXT_SEQUENCE_TYPES`, `_CONTEXT_SEQUENCE_SYMBOLS`, `_COMPILED_BY_NAME`, per-type `symbolIndexMap`, and `_FLATTENED_PATTERNS_BY_LEAD`. The flattened matcher preserves symbol-table-before-range priority without retaining duplicate partition arrays. `detectSequencePattern` rejects non-contextual first markers before allocating whole-list arrays and keeps a raw-marker array only for Roman candidates; `detectMarkerType` then narrows candidates by leading code point and tests only the relevant compiled regex subset.
- For repeated ambiguous context-sequence markers, prefer the sequence where the repeated symbol occurs earliest (`ア` selects gojuon; `イ` selects iroha); type order is the final tiebreaker. Native Latin span symbols continue after `z` as `aa`, while finite custom ranges stop at their declared endpoint.
- Custom markers (circled digits, kana, etc.) omit the `type` attribute, emit `role="list"`, and optionally `style="list-style: none;"` when `hasListStyleNone` is enabled.
- `alwaysMarkerSpan` also forces `role="list"` / optional `list-style: none` handling even for standard marker types unless `useCounterStyle` is enabled.
- `markerSpanClass` is normalised with `trim()`. Empty/whitespace-only values fall back to `li-num`.
- When `useCounterStyle` is enabled, marker spans and `role/style` marker-hiding attributes are intentionally skipped even if other span/style options are enabled.
- No post-`curly_attributes` migration runs for list flattening. Attr placement follows `markdown-it-attrs` default nearest-block behavior in both flattened and non-flattened output.
- Baseline `markdown-it-attrs` list attachment behavior is documented in `docs/markdown-it-attrs-list-behavior.md`; keep plugin behavior aligned unless an explicit option says otherwise.

## Description Lists

- `processDescriptionList` runs in a dedicated core rule before `inline`, so list analysis always sees already-converted `<dl>` structures.
- Conversion is all-or-nothing per bullet list: every direct `li` must match DL term/description requirements, and the first direct child block in each `li` must be the `**Term**` paragraph (nested descendants do not qualify). If any `li` does not match (for example HTML-block-only item, blank item, nested-list-first item, or non-term paragraph), the list stays `<ul>` unchanged.
- Strict DL trigger rules:
  - Explicit-break form: the term line must end with `␠␠` (two+ ASCII spaces) or trailing `\`, and the first description text must be on the next line.
  - Blank-line form: first paragraph is term-only (`**Term**`, optionally followed by one or more valid `{...}` attr blocks), and description starts in the next direct paragraph/list block.
  - Same-line form (`- **Term** Description`) is not converted to `<dl>`.
  - Same-line backslash form (`- **Term**\ Description`) is also not converted because the hard break marker must be followed by a real newline.
- Attributes collected by markdown-it-attrs on the original `<p>` get moved to the generated `<dl>` (or wrapper `<div>` when `descriptionListWithDiv` is true).
- `descriptionListAttrs` controls `**Term** {.attrs}` and trailing DL attrs:
  - `'delegate'` (default): keep raw attr blocks for `markdown-it-attrs` to parse/filter; fail fast when DL attrs are used without `markdown-it-attrs`.
  - `'parse'`: legacy built-in parser.
  - `false`: do not treat term-line attrs as DL syntax and do not run the post-attrs DL migration. Any remaining attr syntax follows the active parser's normal nearest-block behavior.
- Legacy inline attribute parsing for `descriptionListAttrs: 'parse'` accepts:
  - `.class` / `#id`
  - boolean attrs (`{foo}`)
  - key-value attributes with double quotes, single quotes, or unquoted values (`key="v"`, `key='v'`, `key=v`)
- In delegate mode, prefer a single attr block (`**Term** {.a #id data-x=1}`); adjacent leading attr blocks are normalized for compatibility.
- A trailing attr-only line at the end of description content is treated as list-level attrs and moved to `<dl>` (markdown-it-attrs compatible behavior).
- Attr-like braces are treated as description text only when the active parser chain does not parse them as attributes. Note: with `markdown-it-attrs`, forms like `{foo}` may be interpreted as boolean attributes.
- Generated `dl/dt/dd/div/p` tokens inherit `map` from the source list/paragraph tokens when available so source-line behavior remains consistent.
- Post-inline DL attribute migration processes inner and later description lists first. Its temporary metadata keeps relative offsets plus token references; consumed carrier ranges are recorded and removed with one in-place compaction so nested attributes cannot move onto the parent `<dl>` and dense sibling lists do not trigger repeated array shifts.
- Rendering uses markdown-it's default renderer; any needed attributes must be set on tokens (no custom renderer overrides).
- `descriptionListDivClass` is normalised with `trim()`. Empty/whitespace-only values do not emit a `class` attribute.

## HTML Blocks Inside Lists

- Markdown-it produces `html_block` tokens for `<div>`, `<table>`, etc. Phase 4 fixes indentation, removes redundant blank lines, and ensures the closing tags align with surrounding list markup.

## Debugging Tips

- Use `node debug/dump_tokens.mjs <testfile> <index>` or `node debug/dump_listinfos.mjs <testfile> <index>` when you need to inspect tokens or Phase 1 `listInfo` output.
- Literal nested list normalisation emits `_literalList`, `_literalTight`, and `_literalLastLine`. When diagnosing tight/loose or merge issues, print those flags to confirm whether the normaliser created or altered a list.
- Useful flags on list and list-item tokens: `_markerInfo`, `_shouldConvert`, `_isLoose`, `_firstParagraphIsLoose`, `_parentIsLoose`.

## Caveats / Known Constraints

- Literal detection only runs on paragraph lines after the first line in a list item and uses raw source marker-width indentation (marker width + 0–3 spaces). Lines indented beyond that are treated as code blocks or plain text and are not converted. Mapless token streams do not run literal recovery because the raw-source indentation guard cannot verify the candidate lines.
- In mixed-indent paragraphs, if marker-like lines appear both within the literal window (marker width + 0–3) and at deeper code-block indentation (>= marker width + 4), literal normalization skips that paragraph to avoid partial conversion surprises.
- Default is `enableLiteralNumberingFix: false`; treat enabling it by default as a breaking-output change and validate with corpus-level diffs.
- When `token.map` is unavailable, flattened `- 1.` lists cannot detect blank lines between items, so tight/loose output may differ from mapful runs.
- Token metadata is attached to list tokens; if you clone or replace tokens, copy `_markerInfo`, `_shouldConvert`, `_isLoose`, and `_parentIsLoose` as needed.
- Flattening will **not** trigger when a parent `li` has visible text before the nested list. When debugging a case that still shows `<ul>` wrappers, confirm that the outer `li` has no inline content or paragraphs ahead of the literal child list.
- The plugin intentionally fails fast if registered twice on the same `markdown-it` instance; do not stack multiple `.use(mditNumberingUl, ...)` calls on one instance. The installation sentinel is set only after validation and rule registration succeed, so an invalid first setup may be corrected and retried on the same instance.
- The debug scripts are ES modules (`node debug/...mjs`). Run them with `node` (>=18) or via `npm` scripts to avoid `require`-related errors.
- Runtime currently relies on JSON import attributes (`import ... with { type: 'json' }`). Consumer environments must support this syntax (modern Node / compatible bundlers).
- Phase 3 normalizes direct `li[value]` attributes while traversing the token stream for list attributes, avoiding a separate full-stream or per-list-subtree pass.
